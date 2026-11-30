# Backend

FastAPI loads the four verified checkpoints at startup and serves health, readiness, model metadata and prediction endpoints. Predictions combine a multi-label ResNet18 fusion with a Faster R-CNN V2 detector. Image uploads are content-validated before inference, and the service admits one active prediction per worker.

Use the [local setup](../README.md#run-locally), [API contract](../docs/api.md) and [Docker and production settings](../DEPLOYMENT.md).
