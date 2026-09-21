"""Build the v3 datasets: three size tiers from the same seeded simulator.

The tiers exist to answer one question honestly -- does training on 39x more
windows change what this detector can see? With `max_samples=256` and 200
trees the forest ever only fits ~51k sampled points no matter how large the
pool is, so the expected answer is "no, and here is the measurement".

    36h   129,600 s  -> ~25,908 train windows   (reproduces v2 exactly)
    100k  500,600 s  -> ~100,000 train windows
    1m  5,000,600 s  -> ~1,000,000 train windows  (~57.9 simulated days/machine)

WHICH WINDOWER EACH TIER USES, and why it is not an arbitrary choice:

  36h  -> `windows.window_stats`, the reference implementation. This tier's job
          is to reproduce threshold 0.7017017824875763 exactly. Evidence of
          determinism must not rest on the rewrite it is meant to validate.
  100k
  1m   -> `windows_fast.window_stats_fast`. 26x faster (67 s -> 3 s per million
          windows), bit-identical on mean/std/min/max/range, and agreeing with
          the reference on slope to under 1e-9 relative. No prior number exists
          at these sizes to reproduce.

THE SPLIT IS BY MACHINE AND IS NOT NEGOTIABLE. Train on KO-WH-01 and MA-SK-01,
hold out MA-SK-02. A random split would leak: windows overlap by 83% (60 s
window, 10 s step), so adjacent rows are near-duplicates and the same machine
shares a baseline, a shift pattern and a seed. Held-out *machine* asks the
question that matters -- does normal on a box the forest never saw still read
as normal?

Each side fits its own baseline, exactly as `train_model.py:42-53` and
`datasets/v2/build.py` do. Scoring a machine against a donor baseline moves the
false-alarm rate from 0.97% to 2.60% (measured; see ml-baseline.service.ts).

Run from the ml-research repo root:
    PYTHONPATH=src .venv/bin/python demo_pipeline/build_dataset_v3.py --tier 36h
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import pandas as pd

from excubia_ml.features import add_features, fit_baseline, save_baseline
from excubia_ml.simulator.bulk import generate_current_arrays
from excubia_ml.simulator.generate import MACHINES
from excubia_ml.windows import window_stats
from excubia_ml.windows_fast import window_stats_fast

REPO = Path(__file__).resolve().parents[1]
DATA_ROOT = REPO / "notebooks" / "datasets" / "v3"

TRAIN_MACHINES = ["KO-WH-01", "MA-SK-01"]
EVAL_MACHINES = ["MA-SK-02"]

# tier -> (horizon seconds, use the reference windower)
TIERS: dict[str, tuple[float, bool]] = {
    "36h": (129_600.0, True),
    "100k": (500_600.0, False),
    "1m": (5_000_600.0, False),
}


def machine_windows(spec, horizon: float, reference: bool) -> pd.DataFrame:
    """Accepted CURRENT windows for one machine."""
    ts, values, _states = generate_current_arrays(spec, horizon)
    if reference:
        frame = pd.DataFrame(
            {"machine": spec.name, "sensor": "CURRENT", "ts": ts, "value": values}
        )
        return window_stats(frame)
    return window_stats_fast(
        pd.DataFrame(
            {"machine": spec.name, "sensor": "CURRENT", "ts": ts, "value": values}
        )
    )


def build(tier: str, out_root: Path = DATA_ROOT) -> dict:
    horizon, reference = TIERS[tier]
    out_dir = out_root / tier
    out_dir.mkdir(parents=True, exist_ok=True)

    started = time.perf_counter()

    # One machine at a time: the raw series never all coexist.
    per_machine: dict[str, pd.DataFrame] = {}
    for spec in MACHINES:
        per_machine[spec.name] = machine_windows(spec, horizon, reference)

    # `fit_baseline` scopes to the named machines and groups by (machine,
    # sensor), so fitting per machine and merging is identical to fitting on
    # the concatenation -- without holding the concatenation.
    baseline: dict = {}
    for name in TRAIN_MACHINES + EVAL_MACHINES:
        baseline |= fit_baseline(per_machine[name], machines=[name])

    # Likewise `add_features`: `deviation` is per row and `delta_lag1` never
    # crosses a machine boundary, so per-machine is the same answer.
    # MACHINES order is already the (machine, sensor) sort order the reference
    # path produces, and row order matters -- `max_samples=256` subsampling is
    # seeded, so a different order is a different fit.
    featured = pd.concat(
        [add_features(per_machine[spec.name], baseline) for spec in MACHINES],
        ignore_index=True,
    )
    del per_machine

    train = featured.loc[featured["machine"].isin(TRAIN_MACHINES)].reset_index(drop=True)
    eval_set = featured.loc[featured["machine"].isin(EVAL_MACHINES)].reset_index(drop=True)

    train.to_parquet(out_dir / "training_features.parquet", index=False, engine="pyarrow")
    eval_set.to_parquet(out_dir / "eval_set.parquet", index=False, engine="pyarrow")
    save_baseline(baseline, out_dir / "baseline.json")

    report = {
        "tier": tier,
        "horizon_seconds": horizon,
        "horizon_days": round(horizon / 86_400.0, 2),
        "windower": "window_stats (reference)" if reference else "window_stats_fast",
        "train_machines": TRAIN_MACHINES,
        "eval_machines": EVAL_MACHINES,
        "n_train_windows": int(len(train)),
        "n_eval_windows": int(len(eval_set)),
        "per_machine": {
            name: int((featured["machine"] == name).sum())
            for name in TRAIN_MACHINES + EVAL_MACHINES
        },
        "build_seconds": round(time.perf_counter() - started, 1),
        "out_dir": str(out_dir),
    }
    (out_dir / "build_report.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8"
    )
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tier", choices=sorted(TIERS), action="append")
    parser.add_argument("--out-root", type=Path, default=DATA_ROOT)
    args = parser.parse_args()

    tiers = args.tier or ["36h", "100k", "1m"]
    for tier in tiers:
        print(json.dumps(build(tier, args.out_root), indent=2), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
