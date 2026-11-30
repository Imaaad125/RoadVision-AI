# RoadVision AI

RoadVision AI is an academic prototype for classifying visible road damage and locating it in photographs. The React interface provides an Analyzer, an interactive Results view and a Model Lab. A FastAPI service runs a three-model ResNet18 fusion and a Faster R-CNN V2 detector on CPU. The project has been verified locally. Public deployment is pending.

Outputs are model scores and require human interpretation. A result of `NO_DAMAGE` or an empty detections list cannot establish road safety.

## Run locally

Use Linux x86_64, Python 3.13 and Node.js 22.12 or later for the verified CPU setup. Start from a checkout containing the frontend, backend and Docker configuration. Obtain the four authorized checkpoints through the project owner and keep them in a private directory. The [model manifest](configs/deployment.json) specifies the exact files and SHA-256 checksums.

Install CPU PyTorch first, then the application and test dependencies from the repository root.

```bash
python3.13 -m venv .venv
.venv/bin/python -m pip install --index-url https://download.pytorch.org/whl/cpu \
  'torch==2.14.1+cpu' 'torchvision==0.29.1+cpu'
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m pip check
```

Start the API with the path to your authorized checkpoint directory.

```bash
ROADVISION_MODEL_DIR=/absolute/path/to/checkpoints ROADVISION_DEVICE=cpu \
  OMP_NUM_THREADS=2 MKL_NUM_THREADS=2 \
  .venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 \
  --workers 1 --no-proxy-headers
```

Check readiness and start Vite from a second terminal at the repository root.

```bash
curl --fail http://127.0.0.1:8000/ready
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173`. The default API is `http://127.0.0.1:8000`. To use a different API, set `VITE_API_BASE_URL` in `frontend/.env.local` using [the example](frontend/.env.example) and restart Vite. The [Docker guide](DEPLOYMENT.md) covers the CPU image, read-only checkpoint mounts, probes, restricted CORS, trusted proxies and production resource settings.

## Architecture

| Path | Role |
| --- | --- |
| [frontend/](frontend/) | React interface, upload validation, oriented image overlays, JSON export and research dashboard |
| [backend/](backend/) | FastAPI endpoints, upload validation, request admission and model readiness |
| [src/](src/) | CPU inference, annotation preprocessing, HOG/LBP features, fusion and evaluation helpers |
| [configs/](configs/) | Deployment model identifiers, checksums, fusion weights and thresholds |
| [notebooks/](notebooks/) | Research implementation, experiment workflows and export steps |
| [data/](data/) | Dataset attribution and storage guidance |
| [models/](models/) | Loading instructions and deployment checkpoint inventory |
| [results/](results/) | Selected aggregate test metrics and backend verification record |
| [docs/](docs/) | Research methodology, limitations, API contract and inference details |
| [tests/](tests/) | API and research helper regressions |

The Analyzer submits an image through [the prediction API](docs/api.md). The backend validates and orients it before running both model families. The Results page uses the returned image dimensions and pixel coordinates to draw boxes, and retains the image in browser memory for threshold changes. Model Lab presents saved research metrics alongside live model readiness.

## Research results

The selected three-model fusion scored **55.6207% Macro F1** and **64.9431% Micro F1** on the original 431-image test split. Faster R-CNN V2 scored **35.0998% mAP@50** and **13.3019% mAP@50:95**. Classifier selection used the prior validation-based rule and deployment complexity. The four-model fusion scored higher on the original test split. [Methodology and limitations](docs/README.md) · [Selected test metrics](results/selected-test-metrics.csv) · [Dataset attribution](data/README.md)

## Verification

```bash
.venv/bin/python -m pytest
cd frontend
npm run typecheck
npm test
npm run build
```

Automated API and UI tests use fixtures. Live prediction requires the four verified checkpoints.
