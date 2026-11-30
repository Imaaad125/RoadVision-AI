# Models

Obtain these four checkpoints from the project owner. Put the files together in a private directory and set `ROADVISION_MODEL_DIR` to it. For Docker, mount that directory read-only at `/models`. Startup verifies the SHA-256 of each file against the [deployment manifest](../configs/deployment.json).

| Checkpoint | Role | Bytes |
| --- | --- | ---: |
| `ResNet18_best.pth` | ResNet18 V1, fusion weight 0.50 | 44,796,299 |
| `ResNet18_V2_best.pth` | ResNet18 V2, fusion weight 0.20 | 44,796,747 |
| `ResNet18_V3_extended_best.pth` | ResNet18 V3 extended, fusion weight 0.30 | 44,797,963 |
| `FasterRCNN_V2_best.pth` | Faster R-CNN V2 detector | 165,811,525 |

Redistribution approval is pending. Use Git LFS for explicitly approved `.pth` and `.pkl` artifacts after approval. Keep model binaries outside Docker image layers and frontend public assets. Load serialized research artifacts only from a trusted, verified source. [Local setup](../README.md#run-locally) · [Docker execution](../DEPLOYMENT.md#run-with-private-checkpoints)
