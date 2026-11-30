# Research methodology and evaluation

## Methods and splits

The research consolidates 30 classification configurations. It compares handcrafted HOG and LBP features, learned ResNet18 representations and linear probes, PCA dimensionality reduction, and ensembles using random forests, gradient boosting, out-of-fold stacking and weighted fusion. The Faster R-CNN V2 detector uses a ResNet-50 FPN backbone. The [research notebook](../notebooks/RoadVision_AI_research.ipynb) records the experiment and evaluation steps.

The original RDD2020 Czech split contains 1,970 training, 428 validation and 431 test images. Expanded training uses 3,413 images. Validation informed model and checkpoint selection, including validation mAP@50:95 for the detector. The project selected the three-model fusion through its prior validation-based rule and deployment complexity before the final test comparison. The historical four-model fusion reached 57.22% Macro F1 on the original test set. A separate sensitivity check used a 413-image scene-filtered subset of the original test set. [Dataset attribution and storage](../data/README.md)

## Selected-model test results

| Model | Metric | Original test, 431 images |
| --- | --- | ---: |
| Three-model ResNet18 fusion | Macro F1 | 55.6207% |
| Three-model ResNet18 fusion | Micro F1 | 64.9431% |
| Three-model ResNet18 fusion | Exact match accuracy | 59.3968% |
| Three-model ResNet18 fusion | Damage recall | 68.2635% |
| Three-model ResNet18 fusion | Contradictory predictions | 0 |
| Faster R-CNN V2 | mAP@50 | 35.0998% |
| Faster R-CNN V2 | mAP@50:95 | 13.3019% |
| Faster R-CNN V2 | mAP@75 | 7.8215% |

Macro F1 averages F1 across labels. Micro F1 pools label decisions. Exact match requires every label decision for an image to agree with the reference. Damage recall counts the fraction of damaged images classified as damaged. Contradictions count cases where a damage label and `NO_DAMAGE` are both predicted. Detection mAP averages precision across classes at the indicated intersection-over-union threshold or range of thresholds.

The figures above come from the original advanced ensemble and Faster R-CNN V2 final-test exports. The [selected CSV](../results/selected-test-metrics.csv) records a rounded subset and its source filenames. The Model Lab uses these offline research results alongside separately fetched live API readiness and model metadata.

## Limitations and reproducibility

Near-duplicate scenes appeared across the original splits, and scene disjointness remains unverified. Class imbalance affects per-label estimates, and repeated access to the test set during research limits its independence as a final evaluation. Localization performance remains limited, particularly at stricter overlap thresholds. External evaluation on Algerian roads remains pending, and performance on new roads, cameras and conditions remains uncertain.

Classification and detection scores lack probability calibration. Predicted absence of damage cannot establish road safety. Model agreement still requires human review.

The original scientific figure and metric bundle is held for private review pending redistribution approval. The Faster R-CNN V2 training-history figure needs its numerical training and validation export before independent verification. Fully reproducing the experiments requires the exact split manifests, research dependency versions and original model and preprocessing artifacts. [Research notebook setup](../notebooks/README.md)
