"""Inject the three canonical faults on held-out MA-SK-02 and measure how the
trained IsolationForest responds. Mirrors notebook cells 41-42 (fault helpers +
Path A production-like injection) and reports per-fault detection rate plus an
overall confusion matrix vs. normal windows.

Run from the ml-research repo root:
    PYTHONPATH=src .venv/bin/python demo_pipeline/fault_harness.py
"""

from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from excubia_ml.features import add_features, feature_matrix, load_baseline
from excubia_ml.simulator.generate import generate
from excubia_ml.windows import window_stats

REPO = Path(__file__).resolve().parents[1]
DATA_DIR = REPO / "notebooks" / "datasets" / "v2"
ARTIFACT_DIR = DATA_DIR / "artifacts"
DEMO_MACHINE = "MA-SK-02"


def scoring_baseline(baseline: dict, eval_machines: list[str]) -> dict:
    donors = {key.split("|", 1)[1]: value for key, value in baseline.items()}
    scoring = dict(baseline)
    for machine in eval_machines:
        for sensor, stats in donors.items():
            scoring.setdefault(f"{machine}|{sensor}", stats)
    return scoring


def score_windows(model, frame: pd.DataFrame) -> np.ndarray:
    return -model.score_samples(feature_matrix(frame))


def inject_overcurrent_step(current, *, machine, start_ts, duration_s=50.0, level_a=12.0):
    out = current.copy()
    mask = (out["machine"] == machine) & (out["ts"] >= start_ts) & (out["ts"] < start_ts + duration_s)
    out.loc[mask, "value"] = level_a
    return out


def inject_bearing_ramp(current, *, machine, start_ts, duration_s=7200.0, delta_a=2.5):
    out = current.copy()
    mask = (out["machine"] == machine) & (out["ts"] >= start_ts) & (out["ts"] < start_ts + duration_s)
    ts = out.loc[mask, "ts"].to_numpy(dtype=float)
    ramp = delta_a * (ts - start_ts) / duration_s
    out.loc[mask, "value"] = out.loc[mask, "value"].to_numpy(dtype=float) + ramp
    return out


def inject_stuck_sensor(current, *, machine, start_ts, duration_s=120.0, stuck_a=3.5):
    out = current.copy()
    mask = (out["machine"] == machine) & (out["ts"] >= start_ts) & (out["ts"] < start_ts + duration_s)
    out.loc[mask, "value"] = stuck_a
    return out


def windows_for_episode(current, baseline, *, machine, start_ts, end_ts):
    stats = window_stats(current.loc[current["machine"] == machine])
    featured = add_features(stats, scoring_baseline(baseline, [machine]))
    return featured.loc[
        (featured["window_start"] >= start_ts) & (featured["window_start"] <= end_ts)
    ].copy()


def main() -> int:
    manifest = json.loads((ARTIFACT_DIR / "manifest.json").read_text())
    threshold = float(manifest["threshold"])
    model = joblib.load(ARTIFACT_DIR / "isolation_forest_current.joblib")
    baseline = load_baseline(DATA_DIR / "baseline.json")

    # Normal baseline for MA-SK-02 (the true-negative pool).
    eval_set = pd.read_parquet(DATA_DIR / "eval_set.parquet")
    normal_scores = -model.score_samples(feature_matrix(eval_set))
    normal_alerts = int((normal_scores >= threshold).sum())

    readings = generate()
    current_normal = readings.loc[readings["sensor"] == "CURRENT"].copy()

    anchors = eval_set.sort_values("window_start").iloc[[800, 1600, 2400]]
    oc_start = float(anchors.iloc[0]["window_start"]) + 15.0
    bw_start = float(anchors.iloc[1]["window_start"]) + 15.0
    sf_start = float(anchors.iloc[2]["window_start"]) + 15.0

    episodes = {
        "OverCurrent (step 12A, 50s)": windows_for_episode(
            inject_overcurrent_step(current_normal, machine=DEMO_MACHINE, start_ts=oc_start),
            baseline, machine=DEMO_MACHINE, start_ts=oc_start - 60, end_ts=oc_start + 60,
        ),
        "BearingWear (ramp +2.5A, 2h)": windows_for_episode(
            inject_bearing_ramp(current_normal, machine=DEMO_MACHINE, start_ts=bw_start),
            baseline, machine=DEMO_MACHINE, start_ts=bw_start, end_ts=bw_start + 7200,
        ),
        "SensorFailure (stuck 3.5A, 120s)": windows_for_episode(
            inject_stuck_sensor(current_normal, machine=DEMO_MACHINE, start_ts=sf_start),
            baseline, machine=DEMO_MACHINE, start_ts=sf_start - 10, end_ts=sf_start + 130,
        ),
    }

    per_fault = {}
    total_fault_windows = 0
    total_detected = 0
    for name, frame in episodes.items():
        scores = score_windows(model, frame)
        alerts = scores >= threshold
        n = len(frame)
        n_alert = int(alerts.sum())
        total_fault_windows += n
        total_detected += n_alert
        per_fault[name] = {
            "windows": n,
            "detected": n_alert,
            "detection_rate": round(n_alert / n, 4) if n else 0.0,
            "max_score": round(float(scores.max()), 4),
            "threshold": round(threshold, 4),
        }

    # Confusion matrix: faults = positives, normal eval = negatives.
    tp = total_detected
    fn = total_fault_windows - total_detected
    fp = normal_alerts
    tn = len(eval_set) - normal_alerts
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    fpr = fp / (fp + tn) if (fp + tn) else 0.0
    accuracy = (tp + tn) / (tp + tn + fp + fn) if (tp + tn + fp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0

    report = {
        "threshold": round(threshold, 4),
        "per_fault": per_fault,
        "normal_windows": len(eval_set),
        "normal_false_alerts": normal_alerts,
        "confusion_matrix": {"tp": tp, "fn": fn, "fp": fp, "tn": tn},
        "metrics": {
            "recall_on_faults": round(recall, 4),
            "precision": round(precision, 4),
            "false_positive_rate": round(fpr, 4),
            "accuracy": round(accuracy, 4),
            "f1": round(f1, 4),
        },
    }
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
