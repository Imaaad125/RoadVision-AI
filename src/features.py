"""Handcrafted road image descriptors adapted from the research notebook."""

import numpy as np
from PIL import Image
from skimage.feature import hog, local_binary_pattern

CLASSES = ("D00", "D10", "D20", "D40", "NO_DAMAGE")


def extract_hog(image_path):
    """Return the original 8,100-dimensional HOG descriptor."""
    with Image.open(image_path) as image:
        gray = np.array(image.convert("L").resize((128, 128)))
    return hog(
        gray,
        orientations=9,
        pixels_per_cell=(8, 8),
        cells_per_block=(2, 2),
        block_norm="L2-Hys",
    )


def extract_lbp(image_path):
    """Return the 448-dimensional spatial uniform LBP descriptor."""
    with Image.open(image_path) as image:
        gray = np.asarray(
            image.convert("L").resize((256, 256), Image.Resampling.BILINEAR),
            dtype=np.uint8,
        )

    feature_vector = []
    for P, R in [(8, 1), (16, 2)]:
        lbp = local_binary_pattern(gray, P=P, R=R, method="uniform")
        for row in range(4):
            for col in range(4):
                cell = lbp[row * 64:(row + 1) * 64, col * 64:(col + 1) * 64]
                histogram = np.bincount(
                    cell.astype(np.int64).ravel(), minlength=P + 2
                ).astype(np.float32)
                histogram /= histogram.sum() + 1e-8
                feature_vector.extend(histogram.tolist())

    features = np.asarray(feature_vector, dtype=np.float32)
    assert features.shape == (448,)
    assert np.isfinite(features).all()
    return features


def labels_to_vector(labels):
    """Encode comma-separated labels in the experimental class order."""
    active_labels = {label.strip() for label in str(labels).split(",")}
    return np.asarray([int(name in active_labels) for name in CLASSES], dtype=np.int64)
