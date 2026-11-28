import numpy as np
import pytest

from src.preprocessing import parse_annotation
from src.evaluation import calculate_metrics
from src.fusion import fuse_classification_probabilities, make_predictions


def test_voc_annotation(tmp_path):
    xml = tmp_path / "road.xml"
    xml.write_text("<annotation><object><name>D40</name><bndbox><xmin>2</xmin><ymin>3</ymin><xmax>10</xmax><ymax>12</ymax></bndbox></object></annotation>")
    boxes, labels = parse_annotation(xml, (20, 20))
    np.testing.assert_array_equal(boxes, [[2, 3, 10, 12]])
    np.testing.assert_array_equal(labels, [4])
    with pytest.raises(ValueError):
        parse_annotation(xml, (5, 5))
    xml.write_text("<annotation/>")
    boxes, labels = parse_annotation(xml, (20, 20))
    assert boxes.shape == (0, 4) and labels.shape == (0,)


def test_consistency_and_fusion():
    probs = {"V1": np.array([[.6, .1, .2, .2, .9], [.1, .1, .1, .1, .2]]),
             "V2": np.array([[.4, .1, .2, .2, .8], [.1, .1, .1, .1, .4]])}
    config = {"models": [{"version": "V1", "weight": .5}, {"version": "V2", "weight": .5}],
              "thresholds": [.5, .4, .5, .45]}
    scores, pred = fuse_classification_probabilities(probs, config)
    np.testing.assert_allclose(scores, (probs["V1"] + probs["V2"]) / 2)
    np.testing.assert_array_equal(pred, [[1, 0, 0, 0, 0], [0, 0, 0, 0, 1]])
    with pytest.raises(ValueError):
        make_predictions(np.ones((2, 5)), .5)


def test_metrics_damage_errors():
    y = np.array([[1, 0, 0, 0, 0], [0, 0, 0, 0, 1], [0, 1, 0, 0, 0]])
    p = np.array([[1, 0, 0, 0, 0], [1, 0, 0, 0, 0], [0, 0, 0, 0, 1]])
    metrics = calculate_metrics(y, p)
    assert metrics["False_alarms"] == metrics["Missed_damage"] == 1
    assert metrics["Damage_recall"] == metrics["Damage_precision"] == .5
    assert metrics["Contradictions"] == metrics["Empty_predictions"] == 0
    assert metrics["Subset_accuracy"] == pytest.approx(1/3)
