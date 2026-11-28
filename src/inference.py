"""RoadVision AI classification and object detection inference."""

import hashlib
import json
import time
from pathlib import Path

import numpy as np
import torch

from PIL import Image, ImageOps
from torch import nn
from torchvision import transforms
from torchvision.models import resnet18
from torchvision.models.detection import fasterrcnn_resnet50_fpn
from torchvision.models.detection.faster_rcnn import FastRCNNPredictor
from torchvision.transforms import InterpolationMode


DAMAGE_CODES = ("D00", "D10", "D20", "D40")

DAMAGE_NAMES = {
    "D00": "Longitudinal crack",
    "D10": "Transverse crack",
    "D20": "Alligator crack",
    "D40": "Pothole",
    "NO_DAMAGE": "No damage predicted",
}

MAX_IMAGE_PIXELS = 25_000_000

DISCLAIMER = (
    "Academic prototype. Predictions may contain "
    "missed or incorrect detections. No predicted "
    "damage does not establish road safety."
)


def prepare_road_image(image_input):
    """Validate image dimensions and return oriented RGB pixels."""

    def convert(image):
        if image.width <= 0 or image.height <= 0:
            raise ValueError("Invalid image dimensions.")

        if image.width * image.height > MAX_IMAGE_PIXELS:
            raise ValueError("Image is too large.")

        return ImageOps.exif_transpose(image).convert("RGB")

    if isinstance(image_input, (str, Path)):
        path = Path(image_input)

        if not path.is_file():
            raise FileNotFoundError(f"Image not found: {path}")

        with Image.open(path) as image:
            return convert(image)

    if isinstance(image_input, Image.Image):
        return convert(image_input)

    raise TypeError("Expected an image path or PIL image.")


def verify_checkpoint(path, expected_hash):
    """Verify a checkpoint against its recorded SHA-256 hash."""

    path = Path(path)

    if not path.is_file():
        raise FileNotFoundError(f"Missing checkpoint: {path.name}")

    digest = hashlib.sha256()

    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)

    if digest.hexdigest() != expected_hash:
        raise ValueError(f"Checkpoint hash mismatch: {path.name}")


class RoadVisionEngine:
    """Reusable inference engine independent of Colab state."""

    def __init__(self, model_dir, config_path, device=None):

        self.model_dir = Path(model_dir)

        self.config = json.loads(
            Path(config_path).read_text(encoding="utf-8")
        )

        self.device = torch.device(
            device or (
                "cuda" if torch.cuda.is_available() else "cpu"
            )
        )

        self.classification_config = self.config["classification"]
        self.detection_config = self.config["detection"]

        self.thresholds = np.asarray(
            self.classification_config["damage_thresholds"],
            dtype=np.float64
        )

        self.model_specs = self.classification_config["models"]

        weights = np.asarray(
            [spec["weight"] for spec in self.model_specs],
            dtype=np.float64
        )

        if (
            len(self.model_specs) != 3
            or not np.isfinite(weights).all()
            or (weights < 0).any()
            or not np.isclose(weights.sum(), 1.0)
        ):
            raise ValueError("Invalid classification fusion weights.")

        if (
            self.thresholds.shape != (4,)
            or not np.isfinite(self.thresholds).all()
            or (self.thresholds < 0).any()
            or (self.thresholds > 1).any()
        ):
            raise ValueError("Invalid classification thresholds.")

        normalize = transforms.Normalize(
            mean=[0.485, 0.456, 0.406],
            std=[0.229, 0.224, 0.225]
        )

        self.transforms = {

            224: transforms.Compose([
                transforms.Resize(
                    256,
                    interpolation=InterpolationMode.BILINEAR,
                    antialias=True
                ),
                transforms.CenterCrop((224, 224)),
                transforms.ToTensor(),
                normalize
            ]),

            384: transforms.Compose([
                transforms.Resize(
                    (384, 384),
                    interpolation=InterpolationMode.BILINEAR,
                    antialias=True
                ),
                transforms.ToTensor(),
                normalize
            ])
        }

        self.detection_transform = transforms.ToTensor()

        self.classifiers = {}

        self._load_classifiers()
        self._load_detector()


    def _load_classifiers(self):

        for spec in self.model_specs:

            path = self.model_dir / spec["checkpoint"]

            verify_checkpoint(path, spec["sha256"])

            model = resnet18(weights=None)

            in_features = model.fc.in_features

            if spec["dropout"] is None:

                model.fc = nn.Linear(in_features, 5)

            else:

                model.fc = nn.Sequential(
                    nn.Dropout(spec["dropout"]),
                    nn.Linear(in_features, 5)
                )

            state = torch.load(
                path,
                map_location="cpu",
                weights_only=True
            )

            model.load_state_dict(state, strict=True)

            model.requires_grad_(False)

            self.classifiers[spec["version"]] = (
                model.to(self.device).float().eval()
            )


    def _load_detector(self):

        cfg = self.detection_config

        path = self.model_dir / cfg["checkpoint"]

        verify_checkpoint(path, cfg["sha256"])

        model = fasterrcnn_resnet50_fpn(
            weights=None,
            weights_backbone=None,
            min_size=cfg["min_size"],
            max_size=cfg["max_size"],
            box_score_thresh=cfg["model_score_threshold"],
            box_nms_thresh=cfg["nms_threshold"],
            box_detections_per_img=cfg["max_detections_per_image"]
        )

        in_features = (
            model.roi_heads.box_predictor.cls_score.in_features
        )

        model.roi_heads.box_predictor = FastRCNNPredictor(
            in_features, cfg["num_classes"]
        )

        state = torch.load(
            path,
            map_location="cpu",
            weights_only=True
        )

        model.load_state_dict(state, strict=True)

        model.requires_grad_(False)

        self.detector = model.to(self.device).float().eval()


    def _synchronize(self):

        if self.device.type == "cuda":
            torch.cuda.synchronize(self.device)


    @torch.inference_mode()
    def classify(self, image):

        image = image.convert("RGB")

        batches = {

            resolution: transform(image).unsqueeze(0).to(self.device)

            for resolution, transform in self.transforms.items()
        }

        fused = np.zeros(5, dtype=np.float64)

        for spec in self.model_specs:

            logits = self.classifiers[spec["version"]](
                batches[spec["resolution"]]
            )

            probabilities = (
                torch.sigmoid(logits)[0].cpu().numpy()
            )

            fused += (
                float(spec["weight"])
                * probabilities.astype(np.float64)
            )

        if not np.isfinite(fused).all():
            raise RuntimeError("Non-finite classification scores.")

        predicted = fused[:4] >= self.thresholds

        classes = [
            code
            for code, active in zip(DAMAGE_CODES, predicted)
            if active
        ]

        scores = [

            {
                "class_code": code,
                "class_name": DAMAGE_NAMES[code],
                "score": float(fused[i]),
                "threshold": float(self.thresholds[i]),
                "predicted": bool(predicted[i])
            }

            for i, code in enumerate(DAMAGE_CODES)
        ]

        return {
            "model": self.classification_config["name"],
            "predicted_classes": classes or ["NO_DAMAGE"],
            "damage_predicted": bool(classes),
            "no_damage_predicted": not bool(classes),
            "class_scores": scores,
            "scores_calibrated": False
        }


    def _validate_threshold(self, threshold):

        if threshold is None:
            threshold = self.detection_config[
                "default_display_threshold"
            ]

        threshold = float(threshold)

        minimum = self.detection_config[
            "model_score_threshold"
        ]

        if (
            not np.isfinite(threshold)
            or not minimum <= threshold <= 1
        ):
            raise ValueError("Invalid detection display threshold.")

        return threshold


    @torch.inference_mode()
    def detect(self, image, threshold=None):

        threshold = self._validate_threshold(threshold)

        image = image.convert("RGB")

        width, height = image.size

        tensor = self.detection_transform(image).to(self.device)

        prediction = self.detector([tensor])[0]

        boxes = prediction["boxes"].cpu()
        scores = prediction["scores"].cpu()
        labels = prediction["labels"].cpu()

        if (
            boxes.ndim != 2
            or boxes.shape[1] != 4
            or not len(boxes) == len(scores) == len(labels)
            or not torch.isfinite(boxes).all()
            or not torch.isfinite(scores).all()
            or not ((scores >= 0) & (scores <= 1)).all()
            or not ((labels >= 1) & (labels <= 4)).all()
        ):
            raise RuntimeError("Invalid detector output.")

        if len(boxes):

            if not (
                (boxes[:, 2] > boxes[:, 0]).all()
                and (boxes[:, 3] > boxes[:, 1]).all()
                and (boxes >= -0.001).all()
                and (boxes[:, [0, 2]] <= width + 0.001).all()
                and (boxes[:, [1, 3]] <= height + 0.001).all()
            ):
                raise RuntimeError("Invalid bounding-box coordinates.")

        keep = scores >= threshold

        detections = []

        for box, score, label in zip(
            boxes[keep], scores[keep], labels[keep]
        ):

            class_id = int(label.item())

            code = DAMAGE_CODES[class_id - 1]

            detections.append({
                "class_id": class_id,
                "class_code": code,
                "class_name": DAMAGE_NAMES[code],
                "score": float(score.item()),
                "bbox": box.tolist()
            })

        counts = {

            code: sum(
                item["class_code"] == code
                for item in detections
            )

            for code in DAMAGE_CODES
        }

        return {
            "model": self.detection_config["name"],
            "display_threshold": threshold,
            "bbox_format": "xyxy",
            "coordinate_space": "EXIF-oriented RGB input pixels",
            "detection_count": len(detections),
            "detected_classes": [
                code for code in DAMAGE_CODES if counts[code]
            ],
            "class_counts": counts,
            "detections": detections
        }


    @torch.inference_mode()
    def analyze_road_image(self, image_input, detection_threshold=None):
        """Return a JSON-compatible combined inference response."""

        start = time.perf_counter()

        threshold = self._validate_threshold(detection_threshold)

        image = prepare_road_image(image_input)

        self._synchronize()

        classification_start = time.perf_counter()

        classification = self.classify(image)

        self._synchronize()

        classification_time = (
            time.perf_counter() - classification_start
        )

        detection_start = time.perf_counter()

        detection = self.detect(image, threshold)

        self._synchronize()

        detection_time = (
            time.perf_counter() - detection_start
        )

        classification_set = {
            code for code in classification["predicted_classes"]
            if code != "NO_DAMAGE"
        }

        detection_set = set(detection["detected_classes"])

        agreement = classification_set == detection_set

        response = {

            "schema_version": "1.0",

            "project": "RoadVision AI",

            "image": {
                "width": image.width,
                "height": image.height,
                "mode": "RGB"
            },

            "classification": classification,

            "detection": detection,

            "agreement": {
                "damage_presence_agreement": (
                    bool(classification_set) == bool(detection_set)
                ),
                "class_set_agreement": agreement,
                "classification_only_classes": sorted(
                    classification_set - detection_set
                ),
                "detection_only_classes": sorted(
                    detection_set - classification_set
                )
            },

            "summary": {
                "status": (
                    "damage_indicated"
                    if classification_set or detection_set
                    else "no_damage_indicated"
                ),
                "requires_review": not agreement,
                "safety_verified": False,
                "disclaimer": DISCLAIMER
            },

            "performance": {
                "device": str(self.device),
                "classification_seconds": round(classification_time, 4),
                "detection_seconds": round(detection_time, 4),
                "total_seconds": round(
                    time.perf_counter() - start, 4
                )
            }
        }

        json.dumps(response, allow_nan=False)

        return response
