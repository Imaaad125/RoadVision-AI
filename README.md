# RoadVision AI

RoadVision AI is an academic computer vision project for recognizing road damage in images and localizing damage with bounding boxes. The experiments cover classical machine learning, deep learning, and model fusion. The team consolidated 30 experimental configurations.

## Live demonstration

**[Launch RoadVision AI](https://roadvision-ai-sage.vercel.app/)**

Upload a road image to explore damage classification and bounding-box predictions in the deployed web application.

## Experimental results

Both selected models were evaluated on the original 431-image test set. See the [evaluation notes](docs/README.md) and [metrics CSV](results/selected-test-metrics.csv).

| Task | Selected approach | Reported metrics |
| --- | --- | --- |
| Classification (test set) | Three-model fusion | Macro F1 0.5562, micro F1 0.6494, damage recall 0.6826 |
| Object detection | Faster R-CNN V2 | mAP@0.50 0.3510, mAP@0.50:0.95 0.1330 |

The classification scores show room for improvement in performance averaged across classes and in damage recall. The lower detection score across stricter overlap thresholds indicates a limitation in localization precision. These are experimental results. Dataset splits, training settings, and evaluation artifacts still need to be documented for reproducibility. Performance on new roads, cameras, and conditions remains unverified.

## Application

The deployed application uses React and Tailwind CSS for the interface and FastAPI for the inference service.

## Repository map

| Directory | Purpose |
| --- | --- |
| [frontend](frontend/) | Web interface |
| [backend](backend/) | Inference API |
| [src](src/) | Reusable machine learning code |
| [notebooks](notebooks/) | Experiment notebook directory |
| [models](models/) | Model artifact documentation |
| [data](data/) | Dataset documentation and local storage guidance |
| [results](results/) | Aggregate test metrics |
| [docs](docs/) | Evaluation methodology and limitations |
| [report](report/) | Academic report materials |
