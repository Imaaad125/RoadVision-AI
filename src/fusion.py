"""Weighted ResNet18 soft voting and consistent multi-label decisions."""
import numpy as np


def make_predictions(probabilities, thresholds):
    """Threshold four damage scores; derive NO_DAMAGE instead of thresholding it."""
    scores = np.asarray(probabilities)
    thresholds = np.asarray(thresholds, dtype=np.float64)
    if scores.ndim != 2 or scores.shape[1] != 4 or thresholds.shape not in [(), (4,)]:
        raise ValueError("Expected (N, 4) scores and a scalar or four thresholds")
    if not np.isfinite(scores).all() or not np.isfinite(thresholds).all():
        raise ValueError("Scores and thresholds must be finite")
    damage = (scores >= thresholds).astype(np.int64)
    return np.column_stack([damage, (damage.sum(axis=1) == 0).astype(np.int64)])


def fuse_classification_probabilities(model_probabilities, config):
    """Combine five-output probabilities using the Cell 128 fusion rule."""
    models = config["models"]
    weights = np.asarray([item["weight"] for item in models], dtype=np.float64)
    if not len(weights) or not np.isfinite(weights).all() or (weights < 0).any() or not np.isclose(weights.sum(), 1.0):
        raise ValueError("Fusion weights must be nonnegative and sum to one")
    combined = None
    for item in models:
        scores = np.asarray(model_probabilities[item["version"]], dtype=np.float64)
        if scores.ndim != 2 or scores.shape[1] != 5 or not np.isfinite(scores).all() or (scores < 0).any() or (scores > 1).any():
            raise ValueError("Each component must supply finite (N, 5) probabilities")
        if combined is None:
            combined = np.zeros_like(scores)
        if scores.shape != combined.shape:
            raise ValueError("Component predictions must have matching shapes")
        combined += float(item["weight"]) * scores
    thresholds = np.asarray(config["thresholds"], dtype=np.float64)
    if thresholds.shape != (4,):
        raise ValueError("Fusion requires four damage thresholds")
    return combined, make_predictions(combined[:, :4], thresholds)
