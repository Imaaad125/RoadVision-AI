"""RoadVision AI HTTP API."""

import json
import os

from pathlib import Path
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import JSONResponse

import logging

from fastapi.middleware.cors import CORSMiddleware


import math

from io import BytesIO
from threading import Lock

from PIL import Image, UnidentifiedImageError
from fastapi import File, Form, HTTPException, UploadFile

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_UPLOAD_PIXELS = 25_000_000

ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}



API_VERSION = "1.0.0"

PROJECT_ROOT = Path(__file__).resolve().parents[1]

DEFAULT_CONFIG_PATH = (
    PROJECT_ROOT / "configs" / "deployment.json"
)



MAX_REQUEST_BYTES = 11 * 1024 * 1024

DEFAULT_CORS_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173"
)

logger = logging.getLogger(__name__)


class RequestSizeLimitMiddleware:
    """Limit prediction request bodies before multipart parsing."""

    def __init__(self, app, max_bytes=MAX_REQUEST_BYTES):

        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope, receive, send):

        is_prediction = (
            scope["type"] == "http"
            and scope.get("method") == "POST"
            and scope.get("path", "").rstrip("/") == "/predict"
        )

        if not is_prediction:

            await self.app(scope, receive, send)
            return

        headers = dict(scope.get("headers", []))

        content_length = headers.get(b"content-length")

        if content_length is not None:

            try:

                declared_size = int(content_length)

                if declared_size < 0:
                    raise ValueError("Negative body size.")

            except ValueError:

                response = JSONResponse(
                    status_code=400,
                    content={"detail": "Invalid Content-Length."}
                )

                await response(scope, receive, send)
                return

            if declared_size > self.max_bytes:

                response = JSONResponse(
                    status_code=413,
                    content={
                        "detail": "Request exceeds the 11 MiB body limit."
                    }
                )

                await response(scope, receive, send)
                return

        # Also enforce the limit on streamed requests
        # and requests without a Content-Length header.

        body = bytearray()

        while True:

            message = await receive()

            if message["type"] == "http.disconnect":
                return

            chunk = message.get("body", b"")

            if len(body) + len(chunk) > self.max_bytes:

                response = JSONResponse(
                    status_code=413,
                    content={
                        "detail": "Request exceeds the 11 MiB body limit."
                    }
                )

                await response(scope, receive, send)
                return

            body.extend(chunk)

            if not message.get("more_body", False):
                break

        request_body = bytes(body)
        body.clear()

        delivered = False

        async def replay_receive():

            nonlocal delivered

            if not delivered:

                delivered = True

                return {
                    "type": "http.request",
                    "body": request_body,
                    "more_body": False
                }

            return await receive()

        await self.app(scope, replay_receive, send)


def get_cors_origins():
    """Return explicitly allowed frontend origins."""

    configured = os.environ.get("ROADVISION_CORS_ORIGINS")

    if configured is None:
        return list(DEFAULT_CORS_ORIGINS)

    origins = [
        origin.strip()
        for origin in configured.split(",")
        if origin.strip()
    ]

    if "*" in origins:
        raise ValueError("Wildcard CORS origins are not supported.")

    return origins


def create_app(
    config_path=None,
    engine_factory=None,
    model_dir=None,
    device=None,
    load_models=True
):
    """Create the API and manage the inference engine lifecycle."""

    config_path = Path(
        config_path
        or os.environ.get("ROADVISION_CONFIG_PATH")
        or DEFAULT_CONFIG_PATH
    )

    model_dir = Path(
        model_dir
        or os.environ.get("ROADVISION_MODEL_DIR")
        or PROJECT_ROOT / "models"
    )

    device = (
        device
        or os.environ.get("ROADVISION_DEVICE")
        or None
    )

    @asynccontextmanager
    async def lifespan(app):

        app.state.config = json.loads(
            config_path.read_text(encoding="utf-8")
        )

        app.state.engine = None
        app.state.model_loading_seconds = None

        try:

            if load_models:

                import time

                load_start = time.perf_counter()

                if engine_factory is not None:

                    app.state.engine = engine_factory()

                else:

                    from src.inference import RoadVisionEngine

                    app.state.engine = RoadVisionEngine(
                        model_dir=model_dir,
                        config_path=config_path,
                        device=device
                    )

                app.state.model_loading_seconds = round(
                    time.perf_counter() - load_start,
                    4
                )

            yield

        finally:

            app.state.engine = None

    app = FastAPI(

        title="RoadVision AI API",

        description=(
            "Road damage classification and object "
            "detection using ResNet18 fusion and "
            "Faster R-CNN V2. Academic prototype."
        ),

        version=API_VERSION,

        lifespan=lifespan,

        docs_url="/docs",

        redoc_url="/redoc"
    )


    app.add_middleware(
        RequestSizeLimitMiddleware,
        max_bytes=MAX_REQUEST_BYTES
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_cors_origins(),
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Accept"]
    )

    @app.get("/", tags=["General"])
    def root():

        return {

            "project": "RoadVision AI",

            "service": "Road damage recognition API",

            "version": API_VERSION,

            "documentation": "/docs",

            "health_endpoint": "/health",

            "readiness_endpoint": "/ready",

            "models_endpoint": "/models"
        }

    @app.get("/health", tags=["System"])
    def health():

        return {

            "status": "ok",

            "service": "RoadVision AI",

            "version": API_VERSION
        }

    @app.get("/ready", tags=["System"])
    def ready():

        engine = app.state.engine

        if engine is None:

            return JSONResponse(

                status_code=503,

                content={

                    "status": "not_ready",

                    "models_loaded": False
                }
            )

        return {

            "status": "ready",

            "models_loaded": True,

            "device": str(engine.device)
        }

    @app.get("/models", tags=["Models"])
    def models():

        config = app.state.config

        classification = config["classification"]

        detection = config["detection"]

        return {

            "models_loaded": (
                app.state.engine is not None
            ),

            "classification": {

                "name": classification["name"],

                "architecture": "ResNet18",

                "task": "Multi-label classification",

                "classes": classification["classes"],

                "model_count": len(
                    classification["models"]
                ),

                "fusion_weights": [

                    model["weight"]

                    for model in classification["models"]
                ],

                "damage_thresholds":
                    classification["damage_thresholds"]
            },

            "detection": {

                "name": detection["name"],

                "architecture": "Faster R-CNN",

                "backbone": "ResNet50-FPN",

                "task": "Object detection",

                "classes": [
                    "D00", "D10", "D20", "D40"
                ],

                "default_display_threshold":
                    detection["default_display_threshold"]
            },

            "limitations": {

                "academic_prototype": True,

                "scores_calibrated": False,

                "road_safety_certification": False
            }
        }


    # Serialize inference requests to avoid excessive
    # simultaneous CPU or GPU memory consumption.
    inference_lock = Lock()

    @app.post("/predict", tags=["Prediction"])
    def predict(
        file: UploadFile = File(...),
        detection_threshold: float | None = Form(None)
    ):
        """Analyze a road image using both trained models."""

        engine = app.state.engine

        try:

            if engine is None:

                raise HTTPException(
                    status_code=503,
                    detail="Inference models are not ready."
                )

            cfg = app.state.config["detection"]

            threshold = (
                cfg["default_display_threshold"]
                if detection_threshold is None
                else detection_threshold
            )

            if (
                not math.isfinite(threshold)
                or not cfg["model_score_threshold"] <= threshold <= 1
            ):

                raise HTTPException(
                    status_code=422,
                    detail="Invalid detection threshold."
                )

            # Read at most the permitted upload size plus one byte.
            data = file.file.read(MAX_UPLOAD_BYTES + 1)

            if not data:

                raise HTTPException(
                    status_code=400,
                    detail="Uploaded image is empty."
                )

            if len(data) > MAX_UPLOAD_BYTES:

                raise HTTPException(
                    status_code=413,
                    detail="Image exceeds the 10 MiB upload limit."
                )

            try:

                with Image.open(BytesIO(data)) as source_image:

                    if source_image.format not in ALLOWED_IMAGE_FORMATS:

                        raise HTTPException(
                            status_code=415,
                            detail="Supported formats: JPEG, PNG and WebP."
                        )

                    if source_image.width * source_image.height > MAX_UPLOAD_PIXELS:

                        raise HTTPException(
                            status_code=413,
                            detail="Image exceeds the 25 megapixel limit."
                        )

                    if getattr(source_image, "n_frames", 1) != 1:

                        raise HTTPException(
                            status_code=415,
                            detail="Animated images are not supported."
                        )

                    source_image.load()

                    image = source_image.copy()

            except Image.DecompressionBombError:

                raise HTTPException(
                    status_code=413,
                    detail="Image dimensions are too large."
                )

            except (UnidentifiedImageError, OSError, SyntaxError, ValueError):

                raise HTTPException(
                    status_code=400,
                    detail="Invalid or corrupted image."
                )

            # The verified inference engine handles RGB conversion,
            # EXIF orientation, classification and detection.

            try:

                with inference_lock:

                    result = engine.analyze_road_image(
                        image,
                        detection_threshold=threshold
                    )

            except Exception:

                logger.exception("Road image inference failed.")

                raise HTTPException(
                    status_code=500,
                    detail="Image analysis failed. Please try again."
                ) from None

            return result

        finally:

            file.file.close()


    return app


app = create_app()
