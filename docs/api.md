# RoadVision AI REST API

RoadVision AI combines a three-model ResNet18
classification ensemble and Faster R-CNN V2
object detection.

## Setup

Run the following commands from the repository root.

Install the backend dependencies:

```bash
python -m pip install -r requirements-backend.txt
```

The dependency files record the tested development
environment. Compatible PyTorch and Torchvision
builds must be available for the target platform.

Place the four trained checkpoints in the models
directory, as specified in configs/deployment.json.

The engine verifies checkpoint SHA-256 hashes
before loading model parameters.

## Start the backend

```bash
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

The models are loaded once during application startup.

Interactive API documentation:

http://127.0.0.1:8000/docs

## Environment variables

| Variable | Purpose |
|---|---|
| ROADVISION_MODEL_DIR | Model checkpoint directory |
| ROADVISION_CONFIG_PATH | Deployment configuration path |
| ROADVISION_DEVICE | Inference device: cpu or cuda |
| ROADVISION_CORS_ORIGINS | Comma-separated allowed frontend origins |

By default, the application permits local Vite frontend
origins on port 5173.

## Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | / | API information |
| GET | /health | Server health |
| GET | /ready | Model readiness |
| GET | /models | Model configuration |
| POST | /predict | Road image analysis |
| GET | /docs | Swagger UI |
| GET | /redoc | ReDoc documentation |
| GET | /openapi.json | OpenAPI specification |

## Image prediction

Send an image using multipart/form-data.

Required field:

- file: JPEG, PNG or WebP image.

Optional field:

- detection_threshold: number from 0.05 to 1.0.
- Default: 0.30.

Example:

```bash
curl -X POST http://127.0.0.1:8000/predict -F "file=@road.jpg"
```

Python example:

```python
import httpx

with open("road.jpg", "rb") as image:
    response = httpx.post(
        "http://127.0.0.1:8000/predict",
        files={"file": ("road.jpg", image, "image/jpeg")},
        data={"detection_threshold": 0.30},
        timeout=120.0,
    )

response.raise_for_status()
result = response.json()
print(result)
```

## Prediction response

The response contains:

- Original image dimensions after EXIF orientation.
- Multi-label classification predictions.
- Four damage class scores and decision thresholds.
- Bounding boxes and object detection scores.
- Detection counts by damage class.
- Agreement between the two model families.
- Model disagreement and review indicators.
- Inference device and processing time.

Bounding boxes use xyxy coordinates in oriented
input image pixels.

## Damage classes

| Code | Meaning |
|---|---|
| D00 | Longitudinal crack |
| D10 | Transverse crack |
| D20 | Alligator crack |
| D40 | Pothole |
| NO_DAMAGE | No damage predicted by classification |

## Input validation

- Maximum image file size: 10 MiB.
- Maximum prediction request body: 11 MiB.
- Maximum image size: 25 megapixels.
- Animated images are rejected.
- Unsupported and corrupted images are rejected.
- Prediction requests are serialized within each worker.

The application does not intentionally retain uploaded
images permanently.

## HTTP errors

| Status | Meaning |
|---|---|
| 400 | Invalid, corrupted or empty image |
| 413 | Request, file or image dimensions exceed limits |
| 415 | Unsupported or animated image |
| 422 | Missing file or invalid threshold |
| 500 | Internal inference failure |
| 503 | Models unavailable |

## Automated testing

```bash
python -m pip install -r requirements-dev.txt
python -m pytest tests/test_api.py -v
```

The API test suite uses an injected mock inference
engine. Trained checkpoints and GPU hardware are
not required to execute these API behavior tests.

## Limitations

This is an academic prototype.

Model scores are not established as calibrated
probabilities. Agreement between the models does
not guarantee correct predictions.

No predicted damage does not establish road safety.

The backend has been tested using a local Uvicorn
server and previously evaluated dataset images.
Public hosting, external network latency, production
load, authentication and real-world generalization
are not established by these tests.
