# Source code

| Module | Responsibility |
| --- | --- |
| `inference.py` | Verifies and loads deployment checkpoints, applies EXIF orientation, and runs classification and detection |
| `preprocessing.py` | Parses Pascal VOC-style XML annotations into class vectors and bounding boxes |
| `features.py` | Extracts HOG and LBP features and converts label sets to vectors |
| `fusion.py` | Combines classifier scores and applies multi-label decision thresholds |
| `evaluation.py` | Computes multi-label classification metrics |

The [research notebook](../notebooks/README.md) contains model fitting, PCA, ensemble experiments and evaluation workflows. The [inference notes](../docs/inference.md) describe the runtime pipeline.
