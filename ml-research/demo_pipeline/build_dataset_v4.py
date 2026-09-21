"""Build 1M-window datasets for every sensor other than CURRENT.

Same definition as v3: horizon 5,000,600 s (57.9 simulated days) over two
train machines gives ~1,000,095 train windows, with MA-SK-02 held out for
~500,047 eval windows. CURRENT already has this as datasets/v3/1m.

ONE SENSOR AT A TIME, written and freed before the next begins. Eight sensors
held simultaneously would be ~1 GB of feature frames on a machine with about
that much free.

THE SPLIT IS THE SAME AND FOR THE SAME REASON. Train on KO-WH-01 and MA-SK-01,
hold out MA-SK-02. Windows overlap 83%, so a random split puts near-duplicates
on both sides; held-out machine asks whether normal on an unseen box still
reads as normal. Each side fits its own baseline -- scoring a machine against
a donor baseline moved false alarms from 0.97% to 2.60% when it was measured.

EVERY OUTPUT CARRIES ITS PROVENANCE. Only VIBRATION has measured backing.
Five of these sensors are physics chosen by the author because the repository
defines nothing for them. `build_report.json` states which, and why, next to
the numbers -- see docs/sensor-data-provenance.md.

    PYTHONPATH=src:demo_pipeline .venv/bin/python demo_pipeline/build_dataset_v4.py --sensor VIBRATION
"""

from __future__ import annotations

import argparse
import gc
import json
import time
from pathlib import Path

import pandas as pd

from excubia_ml.features import add_features, fit_baseline, save_baseline
from excubia_ml.fidelity.multi import frame_for, run_sensor_checks, summarize
from excubia_ml.simulator.generate import MACHINES
from excubia_ml.simulator.sensors import SENSORS, generate_sensor_arrays
from excubia_ml.windows_fast import window_stats_fast

REPO = Path(__file__).resolve().parents[1]
DATA_ROOT = REPO / "notebooks" / "datasets" / "v4"

TRAIN_MACHINES = ["KO-WH-01", "MA-SK-01"]
EVAL_MACHINES = ["MA-SK-02"]

#: Same horizon as v3's 1m tier, so window counts are directly comparable.
HORIZON_SECONDS = 5_000_600.0
#: Fidelity runs on a 36 h slice; the checks are about signal shape, and
#: 58 days of it would cost minutes to say the same thing.
FIDELITY_HORIZON = 36 * 3600.0


def machine_windows(spec, sensor: str, horizon: float) -> pd.DataFrame:
    ts, values, _states = generate_sensor_arrays(spec, sensor, horizon)
    return window_stats_fast(
        pd.DataFrame(
            {"machine": spec.name, "sensor": sensor, "ts": ts, "value": values}
        )
    )


def fidelity_for(sensor: str) -> dict:
    """Realism checks on the held-out machine, reported honestly.

    A sensor with two applicable checks reports 2/2, not 5/5. Counting a check
    that never ran as a pass is how a fidelity report stops meaning anything.
    """
    spec = next(s for s in MACHINES if s.name == EVAL_MACHINES[0])
    ts, values, states = generate_sensor_arrays(spec, sensor, FIDELITY_HORIZON)
    frame = frame_for(sensor, spec.name, ts, values, states)
    return summarize(run_sensor_checks(frame, sensor))


def build(sensor: str, horizon: float = HORIZON_SECONDS, out_root: Path = DATA_ROOT) -> dict:
    physics = SENSORS[sensor]
    out_dir = out_root / sensor / "1m"
    out_dir.mkdir(parents=True, exist_ok=True)

    started = time.perf_counter()

    per_machine = {
        spec.name: machine_windows(spec, sensor, horizon) for spec in MACHINES
    }

    # fit_baseline scopes to the named machines and groups by (machine, sensor),
    # so fitting per machine and merging is identical to fitting on the
    # concatenation -- without holding the concatenation.
    baseline: dict = {}
    for name in TRAIN_MACHINES + EVAL_MACHINES:
        baseline |= fit_baseline(per_machine[name], machines=[name])

    # MACHINES order is the (machine, sensor) sort order the reference windower
    # produces. Row order is load-bearing for any later seeded subsample.
    featured = pd.concat(
        [add_features(per_machine[spec.name], baseline) for spec in MACHINES],
        ignore_index=True,
    )
    del per_machine
    gc.collect()

    train = featured.loc[featured["machine"].isin(TRAIN_MACHINES)].reset_index(drop=True)
    eval_set = featured.loc[featured["machine"].isin(EVAL_MACHINES)].reset_index(drop=True)

    train.to_parquet(out_dir / "training_features.parquet", index=False, engine="pyarrow")
    eval_set.to_parquet(out_dir / "eval_set.parquet", index=False, engine="pyarrow")
    save_baseline(baseline, out_dir / "baseline.json")

    report = {
        "sensor": sensor,
        "unit": physics.unit,
        "provenance": physics.provenance,
        "provenance_justification": physics.justification,
        "provenance_warning": (
            f"{sensor} is labelled {physics.provenance}. "
            + (
                "Measured reference exists in the repository."
                if physics.provenance == "GROUNDED"
                else "No measured reference exists in this repository. These values "
                "were chosen by the author to be plausible; they describe no real "
                "machine and must not be quoted as observations."
            )
        ),
        "horizon_seconds": horizon,
        "simulated_days_per_machine": round(horizon / 86_400.0, 2),
        "train_machines": TRAIN_MACHINES,
        "eval_machines": EVAL_MACHINES,
        "n_train_windows": int(len(train)),
        "n_eval_windows": int(len(eval_set)),
        "per_machine": {
            name: int((featured["machine"] == name).sum())
            for name in TRAIN_MACHINES + EVAL_MACHINES
        },
        "value_summary": {
            "min": round(float(featured["min"].min()), 4),
            "max": round(float(featured["max"].max()), 4),
            "mean_of_window_means": round(float(featured["mean"].mean()), 4),
        },
        "baseline": baseline,
        "fidelity": fidelity_for(sensor),
        "generator": "excubia_ml.simulator.sensors.generate_sensor_arrays",
        "rng_note": (
            "Independent RNG stream default_rng([machine_seed, STREAM_ID]). "
            "generate.py's CURRENT stream is untouched, which is what keeps v3's "
            "threshold 0.7017017824875763 reproducible."
        ),
        "build_seconds": round(time.perf_counter() - started, 1),
        "out_dir": str(out_dir),
    }
    (out_dir / "build_report.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8"
    )

    del featured, train, eval_set
    gc.collect()
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sensor", choices=sorted(SENSORS), action="append")
    parser.add_argument("--horizon", type=float, default=HORIZON_SECONDS)
    parser.add_argument("--out-root", type=Path, default=DATA_ROOT)
    args = parser.parse_args()

    for sensor in args.sensor or sorted(SENSORS):
        report = build(sensor, args.horizon, args.out_root)
        print(
            json.dumps(
                {
                    k: report[k]
                    for k in (
                        "sensor", "provenance", "n_train_windows", "n_eval_windows",
                        "value_summary", "build_seconds",
                    )
                }
            ),
            flush=True,
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
