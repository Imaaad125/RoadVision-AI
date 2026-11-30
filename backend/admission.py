"""Bound prediction work before request buffering and multipart parsing."""

import asyncio
from collections import OrderedDict, deque
from ipaddress import ip_address, ip_network
from math import ceil
from threading import Lock
from time import monotonic

from fastapi.responses import JSONResponse

MAX_REQUEST_BYTES = 11 * 1024 * 1024
UPLOAD_TIMEOUT_SECONDS = 20
RATE_WINDOW_SECONDS = 60
PREDICTIONS_PER_WINDOW = 5
MAX_TRACKED_CLIENTS = 4096
MAX_FORWARD_HEADER_BYTES = 1024
MAX_FORWARD_HOPS = 16
OVERLOAD_DETAIL = "The analyzer is busy."
OVERLOAD_RETRY_AFTER = 2
RATE_LIMIT_DETAIL = "Prediction rate limit reached."


def trusted_proxy_networks(configured):
    """Validate an explicit list of the ingress peer IPs or networks."""
    try:
        networks = tuple(
            ip_network(value.strip(), strict=True)
            for value in configured.split(",")
            if value.strip()
        )
    except ValueError:
        raise ValueError("ROADVISION_TRUSTED_PROXIES must contain IP addresses or CIDRs.") from None
    if any(network.prefixlen == 0 for network in networks):
        raise ValueError("ROADVISION_TRUSTED_PROXIES cannot trust all peers.")
    return networks


def _address(value):
    # Zone identifiers do not describe a distinct public client.
    address = ip_address(value)
    if getattr(address, "scope_id", None):
        address = ip_address(address.packed)
    return getattr(address, "ipv4_mapped", None) or address


def _is_trusted(address, networks):
    return any(address in network for network in networks)


def _client_key(scope, networks):
    peer = scope.get("client")
    if not peer:
        return "unknown"
    try:
        address = _address(peer[0])
    except ValueError:
        return "unknown"
    if not _is_trusted(address, networks):
        return str(address)

    # Only consult the forwarding chain from an explicitly trusted TCP peer.
    # Work back from the ingress toward the first untrusted caller.
    headers = [value for name, value in scope.get("headers", ()) if name == b"x-forwarded-for"]
    if len(headers) != 1 or len(headers[0]) > MAX_FORWARD_HEADER_BYTES:
        return str(address)
    try:
        hops = headers[0].decode("ascii").split(",")
        if len(hops) > MAX_FORWARD_HOPS:
            return str(address)
        chain = [_address(part.strip()) for part in hops]
    except ValueError:
        return str(address)
    for hop in reversed(chain):
        if not _is_trusted(hop, networks):
            return str(hop)
    return str(address)


def _is_prediction(scope):
    if scope["type"] != "http" or scope.get("method") != "POST":
        return False
    path = scope.get("path", "")
    prefix = scope.get("root_path", "")
    if prefix and path.startswith(prefix + "/"):
        path = path[len(prefix):]
    return path.rstrip("/") == "/predict"


class PredictionAdmissionMiddleware:
    """One active upload or prediction, no waiting queue, bounded rate history."""

    def __init__(self, app, *, proxies=(), upload_timeout=UPLOAD_TIMEOUT_SECONDS):
        self.app = app
        self.proxies = proxies
        self.upload_timeout = upload_timeout
        self._clients = OrderedDict()
        self._active = False
        self._lock = Lock()

    def _admit(self, client):
        with self._lock:
            now = monotonic()
            window_start = now - RATE_WINDOW_SECONDS
            while self._clients:
                oldest = next(iter(self._clients.values()))
                if oldest[-1] > window_start:
                    break
                self._clients.popitem(last=False)

            requests = self._clients.get(client)
            if requests is not None:
                while requests and requests[0] <= window_start:
                    requests.popleft()
                if len(requests) >= PREDICTIONS_PER_WINDOW:
                    return RATE_LIMIT_DETAIL, max(1, ceil(requests[0] - window_start))

            if self._active:
                return OVERLOAD_DETAIL, OVERLOAD_RETRY_AFTER
            if requests is None:
                # Reject new keys if the map is full. Eviction could let a client
                # bypass its rate limit by flooding the map with other addresses.
                if len(self._clients) >= MAX_TRACKED_CLIENTS:
                    oldest = next(iter(self._clients.values()))
                    return OVERLOAD_DETAIL, max(1, ceil(oldest[-1] - window_start))
                requests = self._clients[client] = deque()

            requests.append(now)
            self._clients.move_to_end(client)
            self._active = True
        return None

    async def __call__(self, scope, receive, send):
        if not _is_prediction(scope):
            await self.app(scope, receive, send)
            return

        denied = self._admit(_client_key(scope, self.proxies))
        if denied:
            detail, retry_after = denied
            await JSONResponse(
                {"detail": detail}, status_code=429,
                headers={"Retry-After": str(retry_after)},
            )(scope, receive, send)
            return

        try:
            await self._handle_upload(scope, receive, send)
        finally:
            with self._lock:
                self._active = False

    async def _handle_upload(self, scope, receive, send):
        body_too_large = JSONResponse(
            {"detail": "Request exceeds the 11 MiB body limit."}, status_code=413,
        )
        lengths = [value for name, value in scope.get("headers", ()) if name == b"content-length"]
        if lengths:
            if len(lengths) != 1 or not lengths[0].isdigit() or len(lengths[0]) > 20:
                await JSONResponse(
                    {"detail": "Invalid Content-Length."}, status_code=400,
                )(scope, receive, send)
                return
            if int(lengths[0]) > MAX_REQUEST_BYTES:
                await body_too_large(scope, receive, send)
                return

        body = bytearray()
        try:
            async with asyncio.timeout(self.upload_timeout):
                while True:
                    message = await receive()
                    if message["type"] == "http.disconnect":
                        return
                    chunk = message.get("body", b"")
                    if len(body) + len(chunk) > MAX_REQUEST_BYTES:
                        await body_too_large(scope, receive, send)
                        return
                    body.extend(chunk)
                    if not message.get("more_body", False):
                        break
        except TimeoutError:
            await JSONResponse(
                {"detail": "Image upload timed out. Try again on a stable connection."}, status_code=408,
            )(scope, receive, send)
            return

        request_body = bytes(body)
        body.clear()
        delivered = False

        async def replay_receive():
            nonlocal delivered
            if not delivered:
                delivered = True
                return {"type": "http.request", "body": request_body, "more_body": False}
            return await receive()

        await self.app(scope, replay_receive, send)
