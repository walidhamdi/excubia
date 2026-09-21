"""Headless reproduction of notebooks/01_train_first_model_v2.ipynb.

Builds the v2 dataset, fits the IsolationForest exactly as the notebook does,
locks THRESHOLD at train p99, and writes the artifacts (joblib + manifest +
baseline copy) into datasets/v2/artifacts/. Emits a JSON summary on stdout.

Run from the ml-research repo root with `src` on the path:
    PYTHONPATH=src .venv/bin/python demo_pipeline/train_model.py
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import joblib
import numpy as np
from sklearn.ensemble import IsolationForest

from excubia_ml.features import (
    FEATURE_COLUMNS,
    add_features,
    feature_matrix,
    fit_baseline,
    load_baseline,
    save_baseline,
)
from excubia_ml.simulator.generate import generate
from excubia_ml.windows import window_stats

REPO = Path(__file__).resolve().parents[1]
DATA_DIR = REPO / "notebooks" / "datasets" / "v2"
ARTIFACT_DIR = DATA_DIR / "artifacts"

TRAIN_MACHINES = ["KO-WH-01", "MA-SK-01"]
EVAL_MACHINES = ["MA-SK-02"]
ALERT_QUANTILE = 0.99
HYPERPARAMS = dict(n_estimators=200, max_samples=256, random_state=42, n_jobs=-1)


def build_dataset() -> tuple:
    """Same split as datasets/v2/build.py: fit each side on its own windows."""
    readings = generate()
    current = readings.loc[readings["sensor"] == "CURRENT"].copy()
    stats = window_stats(current)
    baseline = fit_baseline(stats, machines=TRAIN_MACHINES)
    baseline |= fit_baseline(stats, machines=EVAL_MACHINES)
    featured = add_features(stats, baseline)
    train = featured.loc[featured["machine"].isin(TRAIN_MACHINES)].copy()
    eval_set = featured.loc[featured["machine"].isin(EVAL_MACHINES)].copy()
    save_baseline(baseline, DATA_DIR / "baseline.json")
    return train, eval_set, baseline


def main() -> int:
    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
    train, eval_set, baseline = build_dataset()

    X_train = feature_matrix(train)
    X_eval = feature_matrix(eval_set)

    model = IsolationForest(**HYPERPARAMS)
    model.fit(X_train)

    train_scores = -model.score_samples(X_train)
    eval_scores = -model.score_samples(X_eval)
    threshold = float(np.quantile(train_scores, ALERT_QUANTILE))

    train_alerts = train_scores >= threshold
    eval_alerts = eval_scores >= threshold
    train_fa = float(train_alerts.mean())
    eval_fa = float(eval_alerts.mean())

    artifact_path = ARTIFACT_DIR / "isolation_forest_current.joblib"
    joblib.dump(model, artifact_path)
    sha256 = hashlib.sha256(artifact_path.read_bytes()).hexdigest()

    manifest = {
        "model_version": "v2-current-demo",
        "model": "IsolationForest",
        "sensor": "CURRENT",
        "sklearn_version": __import__("sklearn").__version__,
        "artifact": "isolation_forest_current.joblib",
        "artifact_sha256": sha256,
        "train_machines": TRAIN_MACHINES,
        "eval_machines": EVAL_MACHINES,
        "feature_columns": list(FEATURE_COLUMNS),
        "hyperparameters": {
            "n_estimators": HYPERPARAMS["n_estimators"],
            "max_samples": HYPERPARAMS["max_samples"],
            "random_state": HYPERPARAMS["random_state"],
        },
        "score_transform": "-score_samples",
        "alert_quantile": ALERT_QUANTILE,
        "threshold": threshold,
        "n_train_windows": int(len(train)),
        "n_eval_windows": int(len(eval_set)),
        "train_alert_rate": train_fa,
        "eval_alert_rate": eval_fa,
    }
    (ARTIFACT_DIR / "manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )

    summary = {
        "artifact": str(artifact_path),
        "artifact_sha256": sha256,
        "threshold": round(threshold, 4),
        "n_train_windows": int(len(train)),
        "n_eval_windows": int(len(eval_set)),
        "train_alert_rate": round(train_fa, 4),
        "eval_alert_rate": round(eval_fa, 4),
        "train_score_p50": round(float(np.percentile(train_scores, 50)), 4),
        "train_score_p99": round(float(np.percentile(train_scores, 99)), 4),
        "eval_score_p50": round(float(np.percentile(eval_scores, 50)), 4),
        "eval_score_p99": round(float(np.percentile(eval_scores, 99)), 4),
    }
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
