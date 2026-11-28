# RoadVision AI

RoadVision AI is an academic computer vision project for recognizing road damage in images and localizing damage with bounding boxes. The experiments cover classical machine learning, deep learning, and model fusion. The instructor approved the topic and the two-person team exception. The team consolidated 30 experimental configurations.

## Experimental results

| Task | Selected approach | Reported metrics |
| --- | --- | --- |
| Classification (test set) | Three-model fusion | Macro F1 0.5562, micro F1 0.6494, damage recall 0.6826 |
| Object detection | Faster R-CNN V2 | mAP@0.50 0.3510, mAP@0.50:0.95 0.1330 |

The classification scores show room for improvement in performance averaged across classes and in damage recall. The lower detection score across stricter overlap thresholds indicates a limitation in localization precision. These are experimental results. Dataset splits, training settings, and evaluation artifacts still need to be documented for reproducibility. Performance on new roads, cameras, and conditions remains unverified.

## Application plan

A React frontend styled with Tailwind CSS and a FastAPI backend are planned for implementation with Codex. The application is at the planning stage.

## Repository map

| Directory | Purpose |
| --- | --- |
| [frontend](frontend/) | Planned web interface |
| [backend](backend/) | Planned inference API |
| [src](src/) | Reusable machine learning code |
| [notebooks](notebooks/) | Reviewed experiment notebooks |
| [models](models/) | Model artifact documentation |
| [data](data/) | Dataset documentation and local storage guidance |
| [results](results/) | Reviewed experiment summaries and figures |
| [docs](docs/) | Technical notes and migration workflow |
| [report](report/) | Academic report materials |

See the [notebook and results migration plan](docs/migration.md) before staging experiment files.
