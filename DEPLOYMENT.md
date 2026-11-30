# RoadVision AI CPU backend

## Build

Build from the repository root for Linux x86_64.

```bash
docker build --platform linux/amd64 -t roadvision-backend:cpu .
```

The Python 3.13 image installs the pinned PyTorch and Torchvision CPU wheels
from the PyTorch CPU index and the remaining runtime requirements from PyPI.
The build runs `pip check` and exercises CPU non-maximum suppression and RoI
Align. The Docker build context allows only the runtime source, requirements
and deployment JSON.

If your HTTPS proxy requires an additional trusted CA, supply your host's
combined trust bundle through the optional BuildKit secret. It is mounted
only during package installation.

```bash
docker build --platform linux/amd64 \
  --secret id=package_ca_bundle,src=/etc/ssl/certs/ca-certificates.crt \
  -t roadvision-backend:cpu .
```

## Run with private checkpoints

Provide the four authorized checkpoint files listed in
`configs/deployment.json` in a private directory readable by the container
user (UID/GID 10001). The inference engine verifies their SHA-256 hashes
before loading. The host publishes port 18000 only on loopback in this example.

```bash
docker run --rm \
  --cpus=2 --memory=4g \
  -p 127.0.0.1:18000:8000 \
  --env-file .env.deploy.example \
  --mount type=bind,source=/absolute/path/to/models,target=/models,readonly \
  roadvision-backend:cpu
```

Set `ROADVISION_MODEL_DIR` to a different mount target if needed. The image
runs one Uvicorn worker and sets the OpenMP and MKL thread limits to two.
For a later public release, set `ROADVISION_ENV=production` and
`ROADVISION_CORS_ORIGINS` to the exact comma-separated HTTPS origins.
Production startup rejects missing origins, wildcards, HTTP origins,
and URLs with paths or credentials. Use HTTPS at the ingress and keep
environment secrets in the provider's secret store.

Use `GET /ready` to confirm that all models loaded before submitting images.
Normal startup exits if a checkpoint is missing or fails verification.
For local end-to-end use, set `VITE_API_BASE_URL=http://127.0.0.1:18000`
in `frontend/.env.local` and start Vite. [Frontend setup](frontend/README.md)

## Local diagnostics without checkpoints

To exercise HTTP wiring without loading an inference engine, override the
command with the existing application factory. This mode intentionally
returns HTTP 503 from `/ready` and for well-formed prediction uploads.

```bash
docker run --rm -p 127.0.0.1:18000:8000 roadvision-backend:cpu \
  python -c 'import os, uvicorn; from backend.main import create_app; uvicorn.run(create_app(load_models=False), host="0.0.0.0", port=int(os.environ["PORT"]), workers=1)'
```

`GET /health`, `GET /models` and `GET /openapi.json` should return HTTP 200.
`POST /predict` with no file should return HTTP 422. In this diagnostic mode,
the image content checks inside the inference handler are gated by readiness.
Use the existing API regression suite to exercise those checks with its
test-only engine.

## Probe configuration and sizing

| Probe | Endpoint | Purpose |
| --- | --- | --- |
| Docker health check | `/ready` | Marks a container healthy only after model loading. The startup grace period is 120 seconds. |
| Proposed cloud startup | `/ready` | Waits through checkpoint verification and loading. Use a separate startup window, initially 120 seconds, and calibrate it with measured cloud startup. |
| Proposed cloud readiness | `/ready` | Gates traffic on loaded models. |
| Proposed cloud liveness | `/health` | Checks that the API is responding after startup. |

The proposed Azure allocation is 2 vCPU and 4 GiB. Colab reported about
17.94 seconds of startup, 6.28–7.34 seconds mean warmed response time,
2.40 GiB peak process memory, and successful processing of a 25-megapixel
image. The benchmark loaded four checkpoints and completed seven CPU
predictions. Measure startup, memory and latency with real checkpoints inside
the intended container allocation before public deployment.

## Production request and cost controls

- Keep one Uvicorn worker. The Azure candidate uses 2 vCPU and 4 GiB
  with minimum replicas 0 and maximum replicas 1. The app holds one
  active prediction slot and rejects concurrent work before processing
  the body. A replica can cold-start from zero.
- The app limits each client to five admitted predictions per rolling
  minute and bounds its client history. This limit is per process and
  resets on restart. Use ingress rate limiting, aggregate budget
  controls, and monitoring for a public launch. CORS is not authentication.
- The image disables Uvicorn proxy headers so the app can see the direct
  peer. Leave `ROADVISION_TRUSTED_PROXIES` empty for the safe default.
  Shared ingress peers then share quota. Set explicit, verified ingress
  IPs or CIDRs only after confirming the ingress strips or appends the
  true client address to X-Forwarded-For and is the only path to the
  container. The app walks the chain from right to left and ignores
  forwarding headers from untrusted immediate peers. Keep Uvicorn proxy
  headers disabled when overriding the container command.
- Start with a 20-second upload deadline, 11 MiB multipart body ceiling,
  and 60-second frontend prediction deadline. Configure an ingress body
  limit and response deadline with enough margin for upload and measured
  inference. A browser or ingress timeout does not cancel an in-progress
  CPU prediction. The sync worker retains its slot until completion.
- Multipart parsing may use temporary upload files. Keep that storage
  ephemeral and excluded from log capture or persistent mounts. Keep logs
  limited to metadata and keep private checkpoints on a read-only mount.
- Verify actual cgroup settings and memory and latency under the intended
  allocation before release. The Azure sizing and scaling settings here
  describe a proposal.

## GitHub delivery

After licensing and publication approval, include the authorized checkpoints
with the source, notebook, approved figures, evaluation results and
documentation. Plan Git LFS tracking for `models/*.pth` and `models/*.pkl`, confirm the
repository's LFS quota and permissions, and verify the four checksums from
a fresh checkout. Keep weights in private mounted storage at runtime and
exclude them from Docker layers and frontend assets.

RoadVision AI is an academic prototype. Its predictions cannot establish
road safety.
