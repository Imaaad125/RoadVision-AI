"""Multi-label classification metrics used by the master experiment table."""
import numpy as np
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score


def calculate_metrics(y, pred):
    """Calculate Cell 137 metrics for the four damage classes and NO_DAMAGE."""
    y, pred = np.asarray(y), np.asarray(pred)
    if y.ndim != 2 or y.shape[1] != 5 or y.shape != pred.shape or not len(y):
        raise ValueError("Expected non-empty, matching (N, 5) arrays")
    if not np.isin(y, [0, 1]).all() or not np.isin(pred, [0, 1]).all():
        raise ValueError("Labels and predictions must be binary")
    true_damage = y[:, :4].any(axis=1)
    predicted_damage = pred[:, :4].any(axis=1)
    tp = int(np.sum(true_damage & predicted_damage))
    fp = int(np.sum(~true_damage & predicted_damage))
    fn = int(np.sum(true_damage & ~predicted_damage))
    return {
        "Macro_F1": float(f1_score(y, pred, average="macro", zero_division=0)),
        "Micro_F1": float(f1_score(y, pred, average="micro", zero_division=0)),
        "Subset_accuracy": float(accuracy_score(y, pred)),
        "Macro_precision": float(precision_score(y, pred, average="macro", zero_division=0)),
        "Macro_recall": float(recall_score(y, pred, average="macro", zero_division=0)),
        "Damage_recall": tp / max(tp + fn, 1),
        "Damage_precision": tp / max(tp + fp, 1),
        "False_alarms": fp,
        "Missed_damage": fn,
        "Contradictions": int(np.sum((pred[:, 4] == 1) & predicted_damage)),
        "Empty_predictions": int(np.sum(pred.sum(axis=1) == 0)),
    }
