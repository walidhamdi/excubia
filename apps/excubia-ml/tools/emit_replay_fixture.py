"""Emit the full-series replay fixture for the TypeScript ring buffer.

    PYTHONPATH=<repo>/ml-research/src python tools/emit_replay_fixture.py

The golden vectors prove one window at a time. This proves the EMISSION
SCHEDULE — that windows come out every 10 s, in the right order, and that the
tail of a series is not silently lost. A buffer that emits every 12 s passes
every single golden-vector assertion and is still wrong.

MA-SK-02 is used because it is the machine the model never saw. Its 63 473 raw
CURRENT samples produce 12 955 accepted windows, of which 12 954 are scorable —
the first has no lag-1 predecessor. That 12 954 is the same number the model
manifest records as `n_eval_windows`, which is what makes this fixture a check
on the whole chain rather than on itself.

Output is ~1 MB of JSON, committed on purpose: regenerating it requires Python,
pandas and the research slice, none of which the Nest test suite has.
"""

from __future__ import annotations

import json
from pathlib import Path

from excubia_ml.features import add_features, fit_baseline
from excubia_ml.simulator.generate import generate
from excubia_ml.windows import window_stats

MACHINE = "MA-SK-02"
OUT = (
    Path(__file__).resolve().parents[2]
    / "excubia-server"
    / "src"
    / "ml"
    / "replay-ma-sk-02.json"
)


def main() -> int:
    readings = generate()
    current = readings.loc[
        (readings["sensor"] == "CURRENT") & (readings["machine"] == MACHINE)
    ]
    stats = window_stats(current)
    baseline = fit_baseline(stats, machines=[MACHINE])
    featured = add_features(stats, baseline)

    payload = {
        "machine": MACHINE,
        "baseline": baseline[f"{MACHINE}|CURRENT"],
        "ts": [float(x) for x in current["ts"].to_numpy()],
        "values": [float(x) for x in current["value"].to_numpy()],
        "expected_window_count": int(len(stats)),
        "expected_scored_count": int(len(featured)),
        "window_starts_head": [float(x) for x in stats["window_start"].to_numpy()[:5]],
        "window_starts_tail": [float(x) for x in stats["window_start"].to_numpy()[-5:]],
        # Sums rather than the full column: 13 000 rows of eight floats would
        # be a 10 MB fixture to catch what two sums already catch. A drift in
        # any single window moves them.
        "checksum_mean_sum": float(stats["mean"].sum()),
        "checksum_slope_sum": float(stats["slope"].sum()),
    }

    # allow_nan=False: bare `NaN` is not valid JSON and `JSON.parse` refuses it,
    # so the TypeScript suite would fail to start rather than fail a test.
    OUT.write_text(json.dumps(payload, allow_nan=False), encoding="utf-8")
    print(
        f"{OUT}  ({len(payload['ts'])} samples -> "
        f"{payload['expected_window_count']} windows, "
        f"{OUT.stat().st_size / 1e6:.2f} MB)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
