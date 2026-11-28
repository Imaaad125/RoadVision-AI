# Models

| Task | Selected approach | Reported evaluation |
| --- | --- | --- |
| Road damage classification | Three-model fusion | Test macro F1 0.5562, micro F1 0.6494, damage recall 0.6826 |
| Road damage localization | Faster R-CNN V2 | mAP@0.50 0.3510, mAP@0.50:0.95 0.1330 |

## Reproducibility details to verify

- **Classification:** component models, fusion rule and weights, decision thresholds, label mapping, and test split identifier.
- **Detection:** exact architecture variant, input transforms, label mapping, evaluation split, and evaluator settings.

For each selected run, record the experiment ID, software versions, configuration, and checkpoint provenance once verified against the source records. Keep weights in approved storage and configure local paths outside Git. See the [notebook review inventory](../notebooks/README.md) for migration status.
