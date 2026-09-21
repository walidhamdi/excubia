"""Train one IsolationForest per v3 size tier and lock each threshold.

Hyperparameters are IDENTICAL to v2 -- n_estimators=200, max_samples=256,
random_state=42. That is deliberate and it is what makes the tier comparison
mean anything: the only variable across tiers is how many windows the pool
holds. Tuning `max_samples` to exploit the larger pool would answer a different
question and would stop the 36h tier from reproducing v2.

THRESHOLD PROTOCOL, unchanged from `train_model.py:66-73`: p99 of the TRAIN
scores, computed before the eval set is scored for anything. The eval alert
rate is then a consequence, not an input. Moving the threshold after seeing
eval numbers is how a held-out set quietly stops being held out.

Determinism gate: the 36h tier must come out at exactly
0.7017017824875763 -- v2's threshold to the last bit. If it does not, the
generation or windowing rewrite changed the data and nothing downstream is
comparable to the model currently in production.

Run from the ml-research repo root:
    PYTHONPATH=src .venv/bin/python demo_pipeline/train_model_v3.py --tier 1m
"""

from __future__ import annotations

import argparse
import hashlib
import json
import time
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.ensemble import IsolationForest

from excubia_ml.features import FEATURE_COLUMNS, feature_matrix
from excubia_ml.windows import (
    MAX_GAP_SECONDS,
    MIN_POINTS,
    EXPECTED_POINTS,
    STEP_SECONDS,
    WINDOW_SECONDS,
)

from build_dataset_v3 import DATA_ROOT, EVAL_MACHINES, TIERS, TRAIN_MACHINES

ALERT_QUANTILE = 0.99
HYPERPARAMS = dict(n_estimators=200, max_samples=256, random_state=42, n_jobs=-1)

# v2's threshold. The 36h tier reproduces it or the pipeline is not trustworthy.
V2_THRESHOLD = 0.7017017824875763

WINDOW_SPEC = {
    "seconds": WINDOW_SECONDS,
    "step_seconds": STEP_SECONDS,
    "min_points": MIN_POINTS,
    "expected_points": EXPECTED_POINTS,
    "max_gap_seconds": MAX_GAP_SECONDS,
    "interval": "half-open [start, start+60)",
    "no_interpolation": True,
}

SCORE_TRANSFORM_NOTE = (
    "anomaly_score = -model.score_samples(X). Higher = more anomalous. Serving "
    "code that returns score_samples() raw gets about -0.42 on every healthy "
    "window, compares it to the threshold, and emits alert=false forever - a "
    "detector switched off in silence that looks healthy. contamination is "
    "never used: predict() and decision_function() are not called, only "
    "score_samples()."
)


def train_tier(tier: str, data_root: Path = DATA_ROOT) -> dict:
    data_dir = data_root / tier
    train = pd.read_parquet(data_dir / "training_features.parquet")
    eval_set = pd.read_parquet(data_dir / "eval_set.parquet")
    build_report = json.loads((data_dir / "build_report.json").read_text())

    X_train = feature_matrix(train)
    X_eval = feature_matrix(eval_set)

    started = time.perf_counter()
    model = IsolationForest(**HYPERPARAMS)
    model.fit(X_train)
    fit_seconds = time.perf_counter() - started

    train_scores = -model.score_samples(X_train)
    threshold = float(np.quantile(train_scores, ALERT_QUANTILE))

    # Eval is scored only now, with the cut already locked.
    eval_scores = -model.score_samples(X_eval)
    train_alert_rate = float((train_scores >= threshold).mean())
    eval_alert_rate = float((eval_scores >= threshold).mean())

    artifact_dir = data_dir / "artifacts"
    artifact_dir.mkdir(parents=True, exist_ok=True)
    artifact_path = artifact_dir / "isolation_forest_current.joblib"
    joblib.dump(model, artifact_path)
    sha256 = hashlib.sha256(artifact_path.read_bytes()).hexdigest()

    horizon = TIERS[tier][0]
    manifest = {
        "model_version": f"v3-current-{tier}",
        "model": "IsolationForest",
        "sensor": "CURRENT",
        "sklearn_version": sklearn.__version__,
        "artifact": "isolation_forest_current.joblib",
        "artifact_sha256": sha256,
        "hyperparameters": {
            "n_estimators": HYPERPARAMS["n_estimators"],
            "max_samples": HYPERPARAMS["max_samples"],
            "random_state": HYPERPARAMS["random_state"],
            "contamination": "auto",
        },
        "score_transform": "-score_samples",
        "score_transform_note": SCORE_TRANSFORM_NOTE,
        "feature_columns": list(FEATURE_COLUMNS),
        "window": WINDOW_SPEC,
        "alert_quantile": ALERT_QUANTILE,
        "threshold": threshold,
        "threshold_note": (
            "p99 of TRAIN scores, locked before eval was scored. Derived from "
            "synthetic data - recompute on real SHADOW windows and ship as a "
            "new model_version before trusting it in production."
        ),
        "train_machines": TRAIN_MACHINES,
        "eval_machines": EVAL_MACHINES,
        "n_train_windows": int(len(train)),
        "n_eval_windows": int(len(eval_set)),
        "train_alert_rate": train_alert_rate,
        "eval_alert_rate": eval_alert_rate,
        "trained_on": "synthetic",
        "simulated_horizon_seconds": horizon,
        "simulated_days_per_machine": round(horizon / 86_400.0, 2),
        "windower": build_report["windower"],
        "fit_seconds": round(fit_seconds, 2),
    }
    (artifact_dir / "manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )

    summary = {
        "tier": tier,
        "n_train_windows": int(len(train)),
        "n_eval_windows": int(len(eval_set)),
        "threshold": threshold,
        "train_alert_rate": round(train_alert_rate, 6),
        "eval_alert_rate": round(eval_alert_rate, 6),
        "train_score_p50": round(float(np.percentile(train_scores, 50)), 6),
        "train_score_p99": round(float(np.percentile(train_scores, 99)), 6),
        "eval_score_p50": round(float(np.percentile(eval_scores, 50)), 6),
        "eval_score_p99": round(float(np.percentile(eval_scores, 99)), 6),
        "fit_seconds": round(fit_seconds, 2),
        "artifact_sha256": sha256,
    }
    if tier == "36h":
        summary["reproduces_v2_threshold"] = threshold == V2_THRESHOLD
        summary["v2_threshold"] = V2_THRESHOLD
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tier", choices=sorted(TIERS), action="append")
    parser.add_argument("--data-root", type=Path, default=DATA_ROOT)
    args = parser.parse_args()

    results = [train_tier(t, args.data_root) for t in (args.tier or ["36h", "100k", "1m"])]
    print(json.dumps(results, indent=2))

    gate = next((r for r in results if r["tier"] == "36h"), None)
    if gate is not None and not gate["reproduces_v2_threshold"]:
        print("\nDETERMINISM GATE FAILED: 36h tier did not reproduce v2", flush=True)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
