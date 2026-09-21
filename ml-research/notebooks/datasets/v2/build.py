"""Generate CURRENT windows, freeze a train-only baseline, write parquet."""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from excubia_ml.features import add_features, fit_baseline, save_baseline
from excubia_ml.simulator.generate import generate
from excubia_ml.windows import window_stats

TRAIN_MACHINES = ["KO-WH-01", "MA-SK-01"]
EVAL_MACHINES = ["MA-SK-02"]


# `_scoring_baseline` used to live here. It re-keyed `machine|sensor` down to
# `sensor` alone so that held-out machines would still get a `deviation`. Both
# train machines then collided under "CURRENT", the last one won, and MA-SK-02
# was scored against MA-SK-01's statistics.
#
# The training rows were never affected — `dict(baseline)` preserved the train
# keys and `setdefault` only ever added the eval one — so the model and its
# threshold are clean and needed no retraining. What the shortcut destroyed was
# the DEFINITION of `deviation`, and `ml-isolation-forest-integration.md` §5.2
# states a different one ("that machine's own period"). Two definitions of the
# same feature, on either side of a network boundary, is how training/serving
# skew gets in.
#
# Every machine is now fitted on its own windows. A machine with no baseline
# gets no entry, `add_features` drops its rows, and it is simply not scored —
# which is the correct answer, because a donor's baseline is a silent wrong one.


def _write_parquet(frame: pd.DataFrame, path: Path) -> None:
    ordered = frame.sort_values(["machine", "window_start"], kind="mergesort")
    ordered.reset_index(drop=True).to_parquet(path, index=False, engine="pyarrow")


def main(out_dir: Path) -> dict:
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    readings = generate()
    current = readings.loc[readings["sensor"] == "CURRENT"].copy()
    stats = window_stats(current)
    # Fitted separately, then merged: the split is what keeps the eval machine's
    # statistics out of the training baseline while still giving it its own.
    baseline = fit_baseline(stats, machines=TRAIN_MACHINES)
    baseline |= fit_baseline(stats, machines=EVAL_MACHINES)
    featured = add_features(stats, baseline)

    train = featured.loc[featured["machine"].isin(TRAIN_MACHINES)]
    eval_set = featured.loc[featured["machine"].isin(EVAL_MACHINES)]

    train_path = out_dir / "training_features.parquet"
    eval_path = out_dir / "eval_set.parquet"
    baseline_path = out_dir / "baseline.json"
    _write_parquet(train, train_path)
    _write_parquet(eval_set, eval_path)
    save_baseline(baseline, baseline_path)

    return {
        "training_features": train_path,
        "eval_set": eval_path,
        "baseline": baseline_path,
        "n_train": int(len(train)),
        "n_eval": int(len(eval_set)),
    }


if __name__ == "__main__":
    main(Path(__file__).resolve().parent)
