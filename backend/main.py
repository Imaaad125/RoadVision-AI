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
from urllib.parse import urlsplit

from PIL import Image, UnidentifiedImageError
from fastapi import File, Form, HTTPException, UploadFile

from backend.admission import (
    MAX_REQUEST_BYTES,
    OVERLOAD_DETAIL,
    OVERLOAD_RETRY_AFTER,
    PredictionAdmissionMiddleware,
    trusted_proxy_networks,
)

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_UPLOAD_PIXELS = 25_000_000

ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}



API_VERSION = "1.0.0"

PROJECT_ROOT = Path(__file__).resolve().parents[1]

DEFAULT_CONFIG_PATH = (
    PROJECT_ROOT / "configs" / "deployment.json"
)



DEFAULT_CORS_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173"
)

logger = logging.getLogger(__name__)


def get_cors_origins():
    """Return explicitly allowed frontend origins."""

    environment = os.environ.get("ROADVISION_ENV", "development")
    if environment not in ("development", "production"):
        raise ValueError("ROADVISION_ENV must be development or production.")
    production = environment == "production"
    configured = os.environ.get("ROADVISION_CORS_ORIGINS")
    if configured is None and not production:
        return list(DEFAULT_CORS_ORIGINS)

    origins = [origin.strip() for origin in (configured or "").split(",") if origin.strip()]
    if production and not origins:
        raise ValueError("Production requires explicit HTTPS CORS origins.")
    for origin in origins:
        try:
            parsed = urlsplit(origin)
            parsed.port
            valid = (
                parsed.scheme in (("https",) if production else ("https", "http"))
                and bool(parsed.hostname)
                and not any(character.isspace() for character in origin)
                and not any(character in origin for character in "*@?#")
                and not parsed.path
            )
        except ValueError:
            valid = False
        if not valid:
            raise ValueError("CORS origins must be explicit HTTP(S) origins without paths.")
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
        PredictionAdmissionMiddleware,
        proxies=trusted_proxy_networks(os.environ.get("ROADVISION_TRUSTED_PROXIES", ""))
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_cors_origins(),
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Accept"],
        expose_headers=["Retry-After"]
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


    # A canceled ASGI task can release its admission slot while a sync worker
    # still runs. This nonblocking guard covers the worker until it finishes.
    prediction_work = Lock()

    @app.post(
        "/predict", tags=["Prediction"],
        responses={
            408: {"description": "Upload deadline elapsed"},
            429: {
                "description": "Prediction quota or capacity exceeded",
                "headers": {"Retry-After": {"schema": {"type": "integer"}}},
            },
        },
    )
    def predict(
        file: UploadFile = File(...),
        detection_threshold: float | None = Form(None)
    ):
        """Analyze a road image using both trained models."""

        if not prediction_work.acquire(blocking=False):
            file.file.close()
            raise HTTPException(
                status_code=429, detail=OVERLOAD_DETAIL,
                headers={"Retry-After": str(OVERLOAD_RETRY_AFTER)},
            )

        try:
            engine = app.state.engine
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

                with image:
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
            prediction_work.release()
            file.file.close()


    return app


app = create_app()
