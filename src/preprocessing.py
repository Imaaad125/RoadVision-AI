"""Pascal VOC annotation parsing adapted from the detection notebook."""
from pathlib import Path
import xml.etree.ElementTree as ET

import numpy as np

CLASS_TO_ID = {"D00": 1, "D10": 2, "D20": 3, "D40": 4}


def parse_annotation(xml_path, image_size):
    """Return validated xyxy boxes (float32) and foreground labels (int64)."""
    width, height = image_size
    boxes, labels = [], []
    for obj in ET.parse(Path(xml_path)).getroot().findall("object"):
        name = obj.findtext("name")
        if name not in CLASS_TO_ID:
            raise ValueError(f"Unknown class: {name}")
        bbox = obj.find("bndbox")
        if bbox is None:
            raise ValueError(f"Missing bounding box in {xml_path}")
        xmin, ymin, xmax, ymax = [float(bbox.findtext(k)) for k in
                                  ("xmin", "ymin", "xmax", "ymax")]
        if not (0 <= xmin < xmax <= width and 0 <= ymin < ymax <= height):
            raise ValueError(f"Invalid bounding box in {xml_path}")
        boxes.append([xmin, ymin, xmax, ymax])
        labels.append(CLASS_TO_ID[name])
    return np.asarray(boxes, dtype=np.float32).reshape(-1, 4), np.asarray(labels, dtype=np.int64)
