"""Automated RoadVision AI API tests.

The tests use an injected inference engine so that
checkpoint files and GPU hardware are not required.
"""

import asyncio
import time
import threading

from pathlib import Path
from io import BytesIO
from concurrent.futures import ThreadPoolExecutor

import pytest

from PIL import Image
from fastapi.testclient import TestClient

from backend import admission
from backend.main import (
    create_app,
    MAX_UPLOAD_BYTES,
    MAX_UPLOAD_PIXELS,
    MAX_REQUEST_BYTES,
)


ROOT = Path(__file__).resolve().parents[1]

CONFIG_PATH = ROOT / "configs" / "deployment.json"


class MockInferenceEngine:

    device = "test"

    def __init__(self):

        self.calls = 0
        self.active = 0
        self.max_active = 0

        self.fail_next = False
        self.delay = 0

        self.lock = threading.Lock()

    def analyze_road_image(
        self,
        image,
        detection_threshold=None
    ):

        with self.lock:

            self.calls += 1
            self.active += 1

            self.max_active = max(
                self.max_active,
                self.active
            )

        try:

            if self.delay:
                time.sleep(self.delay)

            if self.fail_next:

                self.fail_next = False

                raise RuntimeError(
                    "Private simulated inference error"
                )

            return {
                "schema_version": "1.0",
                "image": {
                    "width": image.width,
                    "height": image.height
                },
                "detection": {
                    "display_threshold": detection_threshold
                },
                "test_engine": True
            }

        finally:

            with self.lock:
                self.active -= 1


@pytest.fixture(autouse=True)
def default_cors_environment(monkeypatch):

    for name in ("ROADVISION_CORS_ORIGINS", "ROADVISION_ENV", "ROADVISION_TRUSTED_PROXIES"):
        monkeypatch.delenv(name, raising=False)


@pytest.fixture
def engine():

    return MockInferenceEngine()


@pytest.fixture
def app(engine):

    return create_app(
        config_path=CONFIG_PATH,
        engine_factory=lambda: engine,
        load_models=True
    )


@pytest.fixture
def client(app):

    with TestClient(app) as test_client:
        yield test_client


def make_image(
    image_format="JPEG",
    size=(64, 48),
    mode="RGB"
):

    buffer = BytesIO()

    with Image.new(mode, size) as image:

        image.save(
            buffer,
            format=image_format
        )

    return buffer.getvalue()


def upload(
    client,
    data=None,
    threshold=None,
    filename="road.jpg",
    mime="image/jpeg"
):

    if data is None:
        data = make_image()

    form = {}

    if threshold is not None:
        form["detection_threshold"] = str(threshold)

    return client.post(
        "/predict",
        files={
            "file": (filename, data, mime)
        },
        data=form
    )


# ==========================================
# GENERAL API TESTS
# ==========================================

def test_root(client):

    response = client.get("/")

    assert response.status_code == 200
    assert response.json()["project"] == "RoadVision AI"


def test_health(client):

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_ready(client):

    response = client.get("/ready")

    assert response.status_code == 200
    assert response.json()["models_loaded"] is True


def test_models_unavailable():

    app = create_app(
        config_path=CONFIG_PATH,
        load_models=False
    )

    with TestClient(app) as client:

        assert client.get("/health").status_code == 200

        response = client.get("/ready")

        assert response.status_code == 503

        assert response.json()["models_loaded"] is False

        assert upload(client).status_code == 503


def test_model_information(client):

    response = client.get("/models")

    assert response.status_code == 200

    data = response.json()

    assert data["models_loaded"] is True

    assert data["classification"]["model_count"] == 3

    assert data["classification"]["fusion_weights"] == [
        0.5, 0.2, 0.3
    ]

    assert data["classification"]["damage_thresholds"] == [
        0.3, 0.4, 0.5, 0.45
    ]

    assert data["detection"]["default_display_threshold"] == 0.3


def test_openapi(client):

    response = client.get("/openapi.json")

    assert response.status_code == 200

    paths = response.json()["paths"]

    for endpoint in [
        "/", "/health", "/ready", "/models", "/predict"
    ]:

        assert endpoint in paths

    assert "multipart/form-data" in (
        paths["/predict"]["post"]
        ["requestBody"]["content"]
    )


@pytest.mark.parametrize(
    "endpoint",
    ["/docs", "/redoc"]
)
def test_documentation(client, endpoint):

    assert client.get(endpoint).status_code == 200


def test_unknown_endpoint(client):

    assert client.get("/not-found").status_code == 404


# ==========================================
# IMAGE VALIDATION TESTS
# ==========================================

@pytest.mark.parametrize(
    "image_format,filename,mime",
    [
        ("JPEG", "road.jpg", "image/jpeg"),
        ("PNG", "road.png", "image/png"),
        ("WEBP", "road.webp", "image/webp"),
    ]
)
def test_valid_image(
    client, engine, image_format, filename, mime
):

    response = upload(
        client,
        make_image(image_format),
        filename=filename,
        mime=mime
    )

    assert response.status_code == 200

    data = response.json()

    assert data["image"] == {
        "width": 64,
        "height": 48
    }

    assert data["detection"]["display_threshold"] == 0.3

    assert engine.calls == 1


def test_missing_image(client, engine):

    assert client.post("/predict").status_code == 422
    assert engine.calls == 0


@pytest.mark.parametrize(
    "data",
    [b"", b"not a real image"]
)
def test_invalid_image(client, engine, data):

    assert upload(client, data).status_code == 400

    assert engine.calls == 0


def test_truncated_image(client, engine):

    data = make_image("PNG")[:40]

    assert upload(client, data).status_code == 400
    assert engine.calls == 0


def test_unsupported_format(client, engine):

    response = upload(
        client,
        make_image("GIF"),
        filename="road.gif",
        mime="image/gif"
    )

    assert response.status_code == 415
    assert engine.calls == 0


def test_animated_image(client, engine):

    buffer = BytesIO()

    with Image.new("RGB", (32, 32), "red") as frame1:

        with Image.new("RGB", (32, 32), "blue") as frame2:

            frame1.save(
                buffer,
                format="PNG",
                save_all=True,
                append_images=[frame2],
                duration=100,
                loop=0
            )

    response = upload(client, buffer.getvalue())

    assert response.status_code == 415
    assert engine.calls == 0


def test_oversized_file(client, engine):

    data = b"x" * (MAX_UPLOAD_BYTES + 1)

    assert upload(client, data).status_code == 413
    assert engine.calls == 0


def test_oversized_dimensions(client, engine):

    assert 5001 * 5000 > MAX_UPLOAD_PIXELS

    data = make_image(
        "PNG",
        size=(5001, 5000),
        mode="1"
    )

    assert upload(client, data).status_code == 413
    assert engine.calls == 0


# ==========================================
# THRESHOLD VALIDATION TESTS
# ==========================================

@pytest.mark.parametrize(
    "threshold",
    [-0.1, 0.01, 1.1, "nan", "inf", "invalid"]
)
def test_invalid_threshold(client, engine, threshold):

    response = upload(
        client,
        threshold=threshold
    )

    assert response.status_code == 422
    assert engine.calls == 0


@pytest.mark.parametrize(
    "threshold",
    [0.05, 0.65, 1.0]
)
def test_valid_threshold(client, threshold):

    response = upload(
        client,
        threshold=threshold
    )

    assert response.status_code == 200

    assert response.json()["detection"][
        "display_threshold"
    ] == threshold


# ==========================================
# REQUEST BODY LIMIT TESTS
# ==========================================

def test_oversized_request(client, engine):

    response = client.post(
        "/predict",
        content=b"x" * (MAX_REQUEST_BYTES + 1),
        headers={
            "Content-Type": "application/octet-stream"
        }
    )

    assert response.status_code == 413
    assert engine.calls == 0


def test_oversized_stream(client, engine):

    def stream():

        for _ in range(12):

            yield b"x" * (1024 * 1024)

    response = client.post(
        "/predict",
        content=stream(),
        headers={
            "Content-Type": "application/octet-stream"
        }
    )

    assert response.status_code == 413
    assert engine.calls == 0


# ==========================================
# CORS TESTS
# ==========================================

@pytest.mark.parametrize(
    "origin",
    [
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ]
)
def test_allowed_cors(client, origin):

    response = client.options(
        "/predict",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type"
        }
    )

    assert response.status_code == 200

    assert response.headers[
        "access-control-allow-origin"
    ] == origin


def test_disallowed_cors(client):

    response = client.options(
        "/predict",
        headers={
            "Origin": "https://untrusted.example",
            "Access-Control-Request-Method": "POST"
        }
    )

    assert response.status_code == 400

    assert (
        "access-control-allow-origin"
        not in response.headers
    )


def test_configurable_cors(monkeypatch):

    monkeypatch.setenv(
        "ROADVISION_CORS_ORIGINS",
        "https://roadvision.example"
    )

    app = create_app(
        config_path=CONFIG_PATH,
        load_models=False
    )

    with TestClient(app) as client:

        response = client.options(
            "/predict",
            headers={
                "Origin": "https://roadvision.example",
                "Access-Control-Request-Method": "POST"
            }
        )

        assert response.status_code == 200

        assert response.headers[
            "access-control-allow-origin"
        ] == "https://roadvision.example"


def test_wildcard_cors_rejected(monkeypatch):

    monkeypatch.setenv(
        "ROADVISION_CORS_ORIGINS",
        "*"
    )

    with pytest.raises(ValueError):

        create_app(
            config_path=CONFIG_PATH,
            load_models=False
        )


# ==========================================
# ERROR RECOVERY TEST
# ==========================================

def test_inference_error_recovery(client, engine):

    engine.fail_next = True

    response = upload(client)

    assert response.status_code == 500

    assert response.json() == {
        "detail": "Image analysis failed. Please try again."
    }

    assert "Private simulated inference error" not in (
        response.text
    )

    assert upload(client).status_code == 200

    assert client.get("/health").status_code == 200

    assert client.get("/ready").status_code == 200


# ==========================================
# ENGINE LIFECYCLE TEST
# ==========================================

def test_engine_lifecycle():

    engine = MockInferenceEngine()

    startup_calls = []

    def factory():

        startup_calls.append(True)

        return engine

    app = create_app(
        config_path=CONFIG_PATH,
        engine_factory=factory
    )

    with TestClient(app) as client:

        assert app.state.engine is engine

        for _ in range(3):

            assert upload(client).status_code == 200
            assert app.state.engine is engine

        assert len(startup_calls) == 1
        assert engine.calls == 3

    assert app.state.engine is None


# ==========================================
# CONCURRENT REQUEST TEST
# ==========================================

def test_concurrent_prediction_requests(client, engine):
    running = threading.Event()
    finish = threading.Event()
    original = engine.analyze_road_image

    def delayed(image, detection_threshold=None):
        running.set()
        assert finish.wait(5), "Test did not release inference"
        return original(image, detection_threshold)

    engine.analyze_road_image = delayed
    with ThreadPoolExecutor(max_workers=4) as pool:
        active = pool.submit(upload, client)
        try:
            assert running.wait(5)
            responses = list(pool.map(
                lambda _: client.post("/predict", headers={"Origin": "http://localhost:5173"}),
                range(3),
            ))
            assert all(response.status_code == 429 for response in responses)
            for response in responses:
                assert response.json()["detail"] == admission.OVERLOAD_DETAIL
                assert response.headers["Retry-After"] == "2"
                assert "Retry-After" in response.headers["Access-Control-Expose-Headers"]
            assert client.get("/health").status_code == 200
        finally:
            finish.set()
        assert active.result(timeout=5).status_code == 200

    assert upload(client).status_code == 200
    assert engine.calls == 2
    assert engine.max_active == 1


def test_prediction_quota_recovers_after_window(client, engine, monkeypatch):
    now = 100.0
    monkeypatch.setattr(admission, "monotonic", lambda: now)
    for _ in range(5):
        assert upload(client).status_code == 200
    now += 12.1
    rejected = upload(client)
    assert rejected.status_code == 429
    assert rejected.json()["detail"] == admission.RATE_LIMIT_DETAIL
    assert rejected.headers["Retry-After"] == "48"
    assert engine.calls == 5
    now += 48
    assert upload(client).status_code == 200


def test_untrusted_peers_cannot_change_rate_identity(app):
    with TestClient(app, client=("203.0.113.30", 45678)) as direct:
        codes = [
            direct.post("/predict", headers={"X-Forwarded-For": f"198.51.100.{n}"}).status_code
            for n in range(1, 7)
        ]
        assert codes == [422] * 5 + [429]


def test_trusted_proxy_uses_rightmost_untrusted_hop(monkeypatch):
    monkeypatch.setenv("ROADVISION_TRUSTED_PROXIES", "192.0.2.0/28")
    app = create_app(config_path=CONFIG_PATH, load_models=False)
    with TestClient(app, client=("192.0.2.2", 443)) as proxy:
        for n in range(1, 6):
            forwarded = f"198.51.100.{n}, 203.0.113.30, 192.0.2.3"
            assert proxy.post("/predict", headers={"X-Forwarded-For": forwarded}).status_code == 422
        limited = proxy.post("/predict", headers={"X-Forwarded-For": "198.51.100.99, 203.0.113.30"})
        assert limited.status_code == 429
        independent = proxy.post("/predict", headers={"X-Forwarded-For": "203.0.113.31"})
        assert independent.status_code == 422


@pytest.mark.parametrize("value", ["*", "0.0.0.0/0", "::/0", "invalid"])
def test_proxy_trust_rejects_catchall_and_invalid_values(value, monkeypatch):
    monkeypatch.setenv("ROADVISION_TRUSTED_PROXIES", value)
    with pytest.raises(ValueError, match="TRUSTED_PROXIES"):
        create_app(config_path=CONFIG_PATH, load_models=False)


@pytest.mark.parametrize("origin", [None, "", "http://localhost:5173", "https://example.test/path", "https://*.test"])
def test_production_requires_explicit_https_cors(origin, monkeypatch):
    monkeypatch.setenv("ROADVISION_ENV", "production")
    if origin is not None:
        monkeypatch.setenv("ROADVISION_CORS_ORIGINS", origin)
    with pytest.raises(ValueError, match="origins"):
        create_app(config_path=CONFIG_PATH, load_models=False)


def test_production_accepts_only_the_configured_origin(monkeypatch):
    monkeypatch.setenv("ROADVISION_ENV", "production")
    monkeypatch.setenv("ROADVISION_CORS_ORIGINS", "https://roadvision.example")
    app = create_app(config_path=CONFIG_PATH, load_models=False)
    with TestClient(app) as client:
        for origin, expected in [
            ("https://roadvision.example", 200),
            ("http://127.0.0.1:5173", 400),
            ("https://other.example", 400),
        ]:
            response = client.options("/predict", headers={
                "Origin": origin, "Access-Control-Request-Method": "POST",
            })
            assert response.status_code == expected
            assert ("Access-Control-Allow-Origin" in response.headers) == (expected == 200)


def test_upload_deadline_releases_slot_and_rejects_before_parsing():
    scope = {
        "type": "http", "method": "POST", "path": "/service/predict",
        "root_path": "/service", "client": ("203.0.113.20", 1234),
        "headers": [],
    }

    async def verify():
        started = asyncio.Event()
        downstream_calls = []

        async def app(scope, receive, send):
            downstream_calls.append((await receive())["body"])
            await send({"type": "http.response.start", "status": 204, "headers": []})
            await send({"type": "http.response.body", "body": b""})

        async def slow_receive():
            started.set()
            await asyncio.Event().wait()

        async def forbidden_receive():
            pytest.fail("An overloaded request reached body reading")

        async def quick_receive():
            return {"type": "http.request", "body": b"body"}

        async def status_with(receive):
            messages = []

            async def send(message):
                messages.append(message)

            await middleware(scope, receive, send)
            return messages[0]["status"]

        middleware = admission.PredictionAdmissionMiddleware(app, upload_timeout=0.1)
        admitted = asyncio.create_task(status_with(slow_receive))
        await started.wait()
        assert await status_with(forbidden_receive) == 429
        assert await admitted == 408
        assert downstream_calls == []
        assert await status_with(quick_receive) == 204
        assert downstream_calls == [b"body"]

    asyncio.run(verify())
