"""Automated RoadVision AI API tests.

The tests use an injected inference engine so that
checkpoint files and GPU hardware are not required.
"""

import time
import threading

from pathlib import Path
from io import BytesIO
from concurrent.futures import ThreadPoolExecutor

import pytest

from PIL import Image
from fastapi.testclient import TestClient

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

    monkeypatch.delenv(
        "ROADVISION_CORS_ORIGINS",
        raising=False
    )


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

    engine.delay = 0.05

    data = make_image()

    def send_request(index):

        response = upload(
            client,
            data,
            filename=f"road_{index}.jpg"
        )

        return response.status_code

    with ThreadPoolExecutor(max_workers=4) as executor:

        statuses = list(
            executor.map(send_request, range(4))
        )

    assert statuses == [200, 200, 200, 200]

    assert engine.calls == 4

    # The backend lock must prevent overlapping inference.

    assert engine.max_active == 1
    assert engine.active == 0
