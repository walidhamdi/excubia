"""Emit the cross-language parity fixtures.

    PYTHONPATH=<repo>/ml-research/src python tools/emit_golden_vectors.py

Everything this writes comes from the REAL pipeline — `excubia_ml.windows`
and the same arithmetic `excubia_ml.features` uses — never from a value typed
by hand. A hand-computed fixture tests the person who typed it.

The output feeds two consumers that must never disagree:
  * `apps/excubia-ml/tests/test_golden_vectors.py` — guards the Python side
    against a refactor drifting away from the committed file.
  * `apps/excubia-server/src/ml/window-features.spec.ts` — the TypeScript
    re-implementation of the same eight numbers.

SERIALISATION WARNING. Floats go through a bare `json.dump`. Python writes the
shortest decimal that round-trips, so the JSON parses back to a bit-identical
IEEE-754 double in both languages. Reformatting these with `%.6f`, or piping
the file through a pretty-printer that rounds, DESTROYS the test silently: the
assertions still pass, at a tolerance that no longer proves anything.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

from excubia_ml.features import add_features, fit_baseline
from excubia_ml.simulator.generate import generate
from excubia_ml.windows import (
    MAX_GAP_SECONDS,
    MIN_POINTS,
    STEP_SECONDS,
    WINDOW_SECONDS,
    window_stats,
)

HERE = Path(__file__).resolve().parent
MODEL_DIR = HERE.parent / "models" / "v2-current-20260825"

# The TypeScript side reads the SAME bytes. Written by this one emitter so the
# two copies cannot drift; CI runs `git diff --exit-code` after regenerating,
# which turns any drift into a failed build rather than a silent divergence.
NEST_FIXTURE = (
    HERE.parents[1] / "excubia-server" / "src" / "ml" / "golden-vectors.json"
)

MACHINE = "GOLDEN"
SENSOR = "CURRENT"

# The held-out machine's own frozen baseline, from datasets/v2/baseline.json.
# Committed into the fixture so the TypeScript side needs no second source.
BASELINE = {"mean": 3.212457632106298, "std": 1.4125398178335935}


def _frame(ts: list[float], values: list[float]) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "machine": MACHINE,
            "sensor": SENSOR,
            "ts": np.asarray(ts, dtype=float),
            "created_at": np.asarray(ts, dtype=float),
            "state": "RUNNING",
            "value": np.asarray(values, dtype=float),
        }
    )


def _cycle(t: float) -> float:
    """The simulator's RUNNING shape, without the noise — deterministic."""
    return 3.2 + 0.85 * math.sin(2.0 * math.pi * t / 23.0)


def _steady(n: int, *, step: float = 2.0, t0: float = 0.0) -> tuple[list, list]:
    ts = [t0 + i * step for i in range(n)]
    return ts, [_cycle(t) for t in ts]


def _case(name: str, ts, values, *, note: str, previous_mean: float | None) -> dict:
    """Run one raw series through the real windower and record what came out."""
    stats = window_stats(_frame(ts, values))

    windows = []
    prev = previous_mean
    for row in stats.itertuples(index=False):
        deviation = (row.mean - BASELINE["mean"]) / BASELINE["std"]
        delta_lag1 = None if prev is None else row.mean - prev
        prev = row.mean
        scored = delta_lag1 is not None and math.isfinite(deviation)
        windows.append(
            {
                "window_start": row.window_start,
                "window_end": row.window_end,
                "n_points": int(row.n_points),
                "stats": {
                    "mean": row.mean,
                    "std": row.std,
                    "min": getattr(row, "min"),
                    "max": getattr(row, "max"),
                    "range": getattr(row, "range"),
                    "slope": row.slope,
                },
                # `null` marks "do not score this window" — the first of a
                # series has no lag-1 predecessor and must be skipped, not
                # filled with zero.
                "features": None
                if not scored
                else {
                    "mean": row.mean,
                    "std": row.std,
                    "min": getattr(row, "min"),
                    "max": getattr(row, "max"),
                    "range": getattr(row, "range"),
                    "slope": row.slope,
                    "deviation": deviation,
                    "delta_lag1": delta_lag1,
                },
            }
        )

    return {
        "id": name,
        "note": note,
        "input": {
            "ts": list(map(float, ts)),
            # NON FINI -> `null`. Python `json.dump` ecrit `NaN` nu par defaut,
            # ce qui n'est PAS du JSON valide : `JSON.parse` le refuse et la
            # suite TypeScript ne demarre meme pas. Le cote TS relit `null`
            # comme NaN. Le `allow_nan=False` du dump final fait echouer
            # bruyamment toute autre valeur non finie qui s'echapperait.
            "values": [float(v) if math.isfinite(v) else None for v in values],
            "baseline": BASELINE,
            "previous_window_mean": previous_mean,
        },
        "accepted_windows": windows,
    }


def build_cases() -> list[dict]:
    cases: list[dict] = []

    ts, v = _steady(30)
    cases.append(
        _case(
            "steady-30-points",
            ts,
            v,
            note="The base translation: 30 samples, exact 2 s cadence, one window.",
            previous_mean=3.19,
        )
    )

    ts, v = _steady(30)
    cases.append(
        _case(
            "first-window-of-a-series",
            ts,
            v,
            note="No lag-1 predecessor. `features` is null — the window is NOT scored.",
            previous_mean=None,
        )
    )

    # --- the accept rules, at their exact boundaries -----------------------
    # Every comparison in `windows._accepted` is a STRICT `>`. Exactly 5.0 s
    # passes; 5.001 s does not. Getting `>` and `>=` the wrong way round flips
    # three of the four rules at once, and nothing else in the suite notices.
    #
    # A window at `start` is only EVALUATED once the series reaches
    # `start + WINDOW - MAX_GAP` (= start + 55). A series that stops earlier
    # yields no window at all, which would make an "accepted" case look
    # identical to a rejected one. Every series below therefore runs long
    # enough for the window under test to actually be judged.
    def _gap_series(gap: float) -> tuple[list, list]:
        ts = [2.0 * i for i in range(10)]           # 0 .. 18
        ts.append(ts[-1] + gap)                      # the gap under test
        ts += [ts[-1] + 2.0 * (i + 1) for i in range(18)]
        return ts, [_cycle(t) for t in ts]

    ts, v = _gap_series(5.0)
    cases.append(
        _case(
            "gap-exactly-5s-accepted",
            ts,
            v,
            note="Internal gap of exactly 5.0 s. ACCEPTED — the rule is `> 5.0`, not `>=`.",
            previous_mean=3.20,
        )
    )

    ts, v = _gap_series(5.001)
    cases.append(
        _case(
            "gap-5001ms-rejected",
            ts,
            v,
            note="Internal gap of 5.001 s. REJECTED. accepted_windows is empty.",
            previous_mean=3.20,
        )
    )

    # 24 samples spread over 57.5 s: long enough for the window to be judged,
    # every gap under 5 s, and still one point short of MIN_POINTS.
    ts = [2.5 * i for i in range(24)]
    cases.append(
        _case(
            "24-points-rejected",
            ts,
            [_cycle(t) for t in ts],
            note=f"Below MIN_POINTS={MIN_POINTS} but otherwise valid. REJECTED, never interpolated up.",
            previous_mean=3.20,
        )
    )

    # --- the leading edge --------------------------------------------------
    # Windows are anchored on the machine's FIRST timestamp, so window 0 always
    # starts exactly on a sample and can never test this rule. The lone sample
    # at t=0 sets the anchor; the rule is then exercised on window 1, [10, 70).
    def _leading_edge(first_after_start: float) -> tuple[list, list]:
        t0 = 10.0 + first_after_start
        ts = [0.0] + [t0 + 2.0 * i for i in range(28)]
        return ts, [_cycle(t) for t in ts]

    ts, v = _leading_edge(5.0)
    cases.append(
        _case(
            "leading-edge-exactly-5s-accepted",
            ts,
            v,
            note="Window 1 = [10, 70); its first sample sits exactly 5.0 s after the start. ACCEPTED. Window 0 is rejected on the internal gap.",
            previous_mean=3.20,
        )
    )

    ts, v = _leading_edge(5.001)
    cases.append(
        _case(
            "leading-edge-5001ms-rejected",
            ts,
            v,
            note="Same shape, first sample 5.001 s after the start. REJECTED — no window survives.",
            previous_mean=3.20,
        )
    )

    # --- the trailing edge -------------------------------------------------
    # Symmetric rule: `window_end - ts[-1] > 5.0` rejects. Window 0 = [0, 60);
    # the series stops at 55.0, leaving exactly 5.0 s of tail.
    ts = [2.0 * i for i in range(26)] + [55.0]
    cases.append(
        _case(
            "trailing-edge-exactly-5s-accepted",
            ts,
            [_cycle(t) for t in ts],
            note="Last sample 5.0 s before window_end. ACCEPTED.",
            previous_mean=3.20,
        )
    )

    # --- the half-open interval -------------------------------------------
    # `window_stats` slices with searchsorted(..., "left") on both ends, so the
    # window is [start, start+60). A sample landing exactly on start+60.0
    # belongs to the NEXT window. One-line off-by-one, invisible without a case.
    ts = [i * 2.0 for i in range(33)] + [60.0]
    ts = sorted(set(ts))
    ts += [66.0 + 2.0 * i for i in range(15)]
    v = [_cycle(t) for t in ts]
    cases.append(
        _case(
            "sample-exactly-at-window-end-belongs-to-next",
            ts,
            v,
            note="Interval is half-open [start, start+60). The sample at t=60.0 is NOT in window 0.",
            previous_mean=3.20,
        )
    )

    # --- the population that actually produces the alerts ------------------
    # Measured in learning/notes/EMPIRICAL_FINDINGS.md §4: alerting windows are
    # not a random 1% tail, they are windows straddling a RUNNING/OFF boundary.
    # Median std 2.179 and range 5.218 against 0.606 / 1.739 for quiet windows.
    ts = [i * 2.0 for i in range(30)]
    v = [_cycle(t) if t < 30.0 else 0.05 for t in ts]
    cases.append(
        _case(
            "running-to-off-straddle",
            ts,
            v,
            note="State-boundary window: high std, high range. This is what the 1% alert rate is made of.",
            previous_mean=3.21,
        )
    )

    ts, v = _steady(30)
    v = [0.05 for _ in ts]
    cases.append(
        _case(
            "idle-window",
            ts,
            v,
            note="Machine at rest. Strongly negative deviation, and it must NOT alert.",
            previous_mean=3.20,
        )
    )

    # --- the documented blind spot ----------------------------------------
    # Flat 3.5 A: std 0.004 against a training minimum of 0.0056. The forest
    # scores this at the 86th-91st percentile — it does NOT alert, 0/17 in the
    # measured injection. Pinning it here means nobody "fixes" the detector by
    # accident and silently changes what the model does.
    ts, v = _steady(30)
    v = [3.5 for _ in ts]
    cases.append(
        _case(
            "stuck-sensor-not-detected",
            ts,
            v,
            note="Flat line. The forest does NOT flag this (measured 0/17). Encoded so the gap stays visible.",
            previous_mean=3.20,
        )
    )

    ts, v = _steady(30)
    v = list(v)
    v[10] = float("nan")
    cases.append(
        _case(
            "nan-value-dropped",
            ts,
            v,
            note="Non-finite sample is dropped before windowing, by both sides. 29 points remain.",
            previous_mean=3.20,
        )
    )

    return cases


def overcurrent_lab() -> dict:
    """A window that genuinely alerts — taken from the real injection.

    NOT hand-built. A hand-built 12 A vector scores 0.636 and does not cross
    the threshold at all: once the point is outside the training envelope every
    tree isolates it at the same depth and the score saturates. Only a window
    produced by injecting into the RAW series and re-windowing carries the
    std / range / delta_lag1 combination that actually trips the detector.
    """
    readings = generate()
    current = readings.loc[readings["sensor"] == "CURRENT"].copy()
    baseline = fit_baseline(window_stats(current), machines=["MA-SK-02"])

    machine, start_ts, duration, level = "MA-SK-02", 40_000.0, 50.0, 12.0
    mask = (
        (current["machine"] == machine)
        & (current["ts"] >= start_ts)
        & (current["ts"] < start_ts + duration)
    )
    current.loc[mask, "value"] = level

    stats = window_stats(current.loc[current["machine"] == machine])
    featured = add_features(stats, baseline)
    episode = featured.loc[
        (featured["window_start"] >= start_ts - WINDOW_SECONDS)
        & (featured["window_start"] <= start_ts + duration)
    ]
    if episode.empty:
        raise RuntimeError("injection produced no windows — check start_ts")

    # The most anomalous window of the episode, by raw departure from baseline.
    row = episode.loc[episode["deviation"].abs().idxmax()]
    return {
        "mean": float(row["mean"]),
        "std": float(row["std"]),
        "min": float(row["min"]),
        "max": float(row["max"]),
        "range": float(row["range"]),
        "slope": float(row["slope"]),
        "deviation": float(row["deviation"]),
        "delta_lag1": float(row["delta_lag1"]),
    }


def eval_playback(limit: int = 400) -> list[dict]:
    """A slice of the held-out machine, for the demo chart and the contract test."""
    readings = generate()
    current = readings.loc[readings["sensor"] == "CURRENT"]
    stats = window_stats(current)
    baseline = fit_baseline(stats, machines=["MA-SK-02"])
    featured = add_features(stats, baseline)
    held = featured.loc[featured["machine"] == "MA-SK-02"].head(limit)
    t0 = float(held["window_start"].iloc[0])
    return [
        {
            "hours": (float(r.window_start) - t0) / 3600.0,
            "mean": float(r.mean),
            "window_start": float(r.window_start),
            "features": {
                "mean": float(r.mean),
                "std": float(r.std),
                "min": float(getattr(r, "min")),
                "max": float(getattr(r, "max")),
                "range": float(getattr(r, "range")),
                "slope": float(r.slope),
                "deviation": float(r.deviation),
                "delta_lag1": float(r.delta_lag1),
            },
        }
        for r in held.itertuples(index=False)
    ]


def main() -> int:
    payload = {
        "generator": {
            "model_version": "v2-current-20260825",
            "window_seconds": WINDOW_SECONDS,
            "step_seconds": STEP_SECONDS,
            "min_points": MIN_POINTS,
            "max_gap_seconds": MAX_GAP_SECONDS,
            "source": "excubia_ml.windows.window_stats + excubia_ml.features arithmetic",
        },
        "baseline": BASELINE,
        "overcurrent_lab": overcurrent_lab(),
        "cases": build_cases(),
    }
    body = json.dumps(payload, indent=2, allow_nan=False) + "\n"
    out = MODEL_DIR / "golden_vectors.json"
    out.write_text(body, encoding="utf-8")
    print(f"{out}  ({len(payload['cases'])} cases)")

    if NEST_FIXTURE.parent.is_dir():
        NEST_FIXTURE.write_text(body, encoding="utf-8")
        print(f"{NEST_FIXTURE}  (same bytes)")
    else:
        print(f"skipped {NEST_FIXTURE} — src/ml/ does not exist yet")

    playback = eval_playback()
    pb = MODEL_DIR / "eval_playback.json"
    pb.write_text(json.dumps(playback, indent=2) + "\n", encoding="utf-8")
    print(f"{pb}  ({len(playback)} rows)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
