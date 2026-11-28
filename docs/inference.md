# RoadVision AI inference

The inference engine combines three ResNet18 classifiers
using weighted probability fusion and a Faster R-CNN V2
object detector.

## Configuration

Model checkpoints are stored separately from source code.
The deployment configuration records checkpoint filenames,
SHA-256 hashes, fusion weights and inference thresholds.

## Python usage

```python
from src.inference import RoadVisionEngine

engine = RoadVisionEngine(
    model_dir="models",
    config_path="configs/deployment.json",
    device="cpu"
)

result = engine.analyze_road_image("road.jpg")
```

Initialize the engine once and reuse it across requests.

## Output

The response contains image dimensions, classification scores,
class labels, bounding boxes, model agreement and inference
latency. Coordinates refer to EXIF-oriented input pixels.

## Limitations

Model scores are not established as calibrated probabilities.
Agreement between the models does not establish correctness.
The system is an academic prototype and cannot certify road
safety.

## Dependencies

The requirements file records versions from the development
environment. Compatible PyTorch and Torchvision builds must
be installed for the target CPU or GPU platform.
