# Models

| Task | Selected model | Method |
| --- | --- | --- |
| Road damage classification | Three-model fusion | Weighted soft voting |
| Road damage localization | Faster R-CNN V2 | ResNet-50 FPN backbone with checkpoint selection based on validation mAP@0.50:0.95 |

See the [evaluation notes](../docs/README.md) and [test results](../results/selected-test-metrics.csv). Trained weights are stored separately from the repository.
