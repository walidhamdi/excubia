"""Feature construction and the single validated door to any model fit.

The 2026-08-22 pre-training audit found the v1 training file carried eleven
numeric columns, three of which are metadata. `window_start` in particular is a
monotonic counter that an Isolation Forest isolates cleanly, producing credible
and entirely meaningless scores. `feature_matrix` exists so that cannot happen
silently.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
from pandas.api.types import is_numeric_dtype

FEATURE_COLUMNS = (
    "mean",
    "std",
    "min",
    "max",
    "range",
    "slope",
    "deviation",
    "delta_lag1",
)

FORBIDDEN_COLUMNS = ("window_start", "window_end", "n_points")

# These columns travel with the frame because evaluation and reporting need
# them, so `feature_matrix` never selects by dtype — it selects by name. This
# assertion documents that the two tuples do not overlap at import time.
assert not set(FEATURE_COLUMNS) & set(FORBIDDEN_COLUMNS)

Baseline = dict[str, dict[str, float]]


def _key(machine: str, sensor: str) -> str:
    return f"{machine}|{sensor}"


def fit_baseline(stats: pd.DataFrame, machines: list[str]) -> Baseline:
    """Freeze per (machine, sensor) mean and std from the named machines only."""
    scoped = stats[stats["machine"].isin(machines)]
    baseline: Baseline = {}
    for (machine, sensor), group in scoped.groupby(["machine", "sensor"], sort=True):
        means = group["mean"].to_numpy(dtype=float)
        baseline[_key(machine, sensor)] = {
            "mean": float(means.mean()),
            "std": float(means.std(ddof=1)) if len(means) > 1 else 0.0,
        }
    return baseline


def save_baseline(baseline: Baseline, path: Path) -> None:
    path.write_text(
        json.dumps(baseline, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )


def load_baseline(path: Path) -> Baseline:
    return json.loads(path.read_text(encoding="utf-8"))


def add_features(stats: pd.DataFrame, baseline: Baseline) -> pd.DataFrame:
    """Add `deviation` and `delta_lag1`.

    Rows whose `delta_lag1` is undefined — the first window of each
    machine-sensor series — are dropped rather than filled. Rows with no
    baseline entry, or a zero-variance one, are dropped: a z-score needs a
    reference with spread.
    """
    frame = stats.copy()

    keys = frame["machine"].astype(str) + "|" + frame["sensor"].astype(str)
    reference_mean = pd.to_numeric(
        keys.map(lambda k: baseline.get(k, {}).get("mean")), errors="coerce"
    )
    reference_std = pd.to_numeric(
        keys.map(lambda k: baseline.get(k, {}).get("std")), errors="coerce"
    ).replace(0.0, np.nan)

    frame["deviation"] = (frame["mean"] - reference_mean) / reference_std
    frame["delta_lag1"] = frame.groupby(["machine", "sensor"], sort=False)[
        "mean"
    ].diff()

    finite = np.isfinite(
        frame[["deviation", "delta_lag1"]].to_numpy(dtype=float)
    ).all(axis=1)
    return frame.loc[finite].reset_index(drop=True)


def feature_matrix(frame: pd.DataFrame) -> np.ndarray:
    """The only permitted way to build an array for `fit()` or `predict()`."""
    overlapping = sorted(set(FEATURE_COLUMNS) & set(FORBIDDEN_COLUMNS))
    if overlapping:
        raise ValueError(f"feature and forbidden columns overlap: {overlapping}")

    missing = [c for c in FEATURE_COLUMNS if c not in frame.columns]
    if missing:
        raise ValueError(f"missing feature columns: {missing}")

    # Selection is by name and by name only. A frame carrying metadata is fine;
    # `fit(frame)` is what the audit caught, and this function is the answer.
    selected = frame[list(FEATURE_COLUMNS)]

    non_numeric = [c for c in FEATURE_COLUMNS if not is_numeric_dtype(selected[c])]
    if non_numeric:
        raise ValueError(f"features must be numeric, these are not: {non_numeric}")

    matrix = selected.to_numpy(dtype=float)
    if not np.isfinite(matrix).all():
        raise ValueError("features must be finite; found NaN or inf")

    print(f"feature_matrix: {matrix.shape[0]} rows x {matrix.shape[1]} features")
    return matrix
