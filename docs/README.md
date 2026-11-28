# Evaluation notes

The project consolidates 30 classification configurations. The reported classification and detection scores come from the original 431-image test set. A scene-filtered subset of 413 images was evaluated separately. Scene disjointness was not established, which limits conclusions about generalization to unseen roads.

The three-model classifier combines predictions through weighted soft voting. Macro F1 averages F1 across labels, and micro F1 pools label decisions. Damage recall measures the fraction of damaged images identified as damaged.

The Faster R-CNN V2 detector uses a ResNet-50 FPN backbone. Checkpoint selection used validation mAP@0.50:0.95. The test results report mean average precision at an intersection-over-union threshold of 0.50 and averaged across thresholds from 0.50 through 0.95.

See the [test metrics CSV](../results/selected-test-metrics.csv) for the selected scores.
