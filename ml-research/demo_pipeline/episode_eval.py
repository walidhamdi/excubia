"""Episode-level evaluation of the v3 models. The report this produces is the
deliverable; the window-level numbers the old harness prints are not.

WHY THIS FILE EXISTS. `fault_harness.py` reports a window-level confusion
matrix over three hand-placed episodes. Three problems make it unusable for a
slide:

  1. Its headline `accuracy` (0.9376) is computed on a set that is 94.5%
     negatives. A detector that alerted on nothing would score 94.5% on the
     same set. The same run reports recall 0.0228 next to it.
  2. Three episodes cannot support a recall figure. Recall out of 3 has a
     resolution of 33 percentage points.
  3. It anchors episodes at `iloc[[800, 1600, 2400]]` into a sorted parquet,
     so rebuilding the dataset silently moves them -- its output has already
     drifted from the numbers recorded in the v2 manifest (10/12 and 7/720
     today against 10/10 and 22/725 recorded).

It also re-keys a donor baseline onto the eval machine via `setdefault`
(`fault_harness.py:29-35`), which is the train/serve skew `datasets/v2/build.py`
removed deliberately and which `ml-baseline.service.ts` measures at 0.97% ->
2.60% false alarms. Here the baseline is fit on MA-SK-02's own CLEAN series,
which is what the serving path does.

WHAT IS MEASURED.
  * Episode recall per fault type -- an episode counts as detected if ANY
    window overlapping it alerts. 50 episodes per type, so resolution is 2 pts.
  * Detection latency -- episode start to the end of the first alerting
    window, i.e. when an operator would actually know. Median and p90.
  * False-alarm clusters on clean held-out data, as clusters per machine per
    day. Adjacent alerting windows are merged, because at a 10 s step on a 60 s
    window one event produces up to six overlapping alerts and counting those
    as six false alarms flatters nothing and confuses everyone.
  * Window-level FPR, labelled as such. It is a pipeline check (the threshold
    is a train p99, so ~1% is arithmetic, not skill), never a KPI.
  * Precision as a function of ASSUMED episode prevalence, with the arithmetic
    shown. Precision is not measurable without a base rate, and inventing one
    silently is how a slide lies.

ALL THREE TIERS ARE SCORED AGAINST THE SAME EVAL SERIES AND THE SAME EPISODES.
Otherwise the size ablation would compare models on different exams.

Run from the ml-research repo root:
    PYTHONPATH=src:demo_pipeline .venv/bin/python demo_pipeline/episode_eval.py
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from excubia_ml.features import add_features, feature_matrix, fit_baseline
from excubia_ml.simulator.bulk import STATE_NAMES, generate_current_arrays
from excubia_ml.simulator.generate import MACHINES
from excubia_ml.windows import WINDOW_SECONDS
from excubia_ml.windows_fast import window_stats_series

from build_dataset_v3 import DATA_ROOT, TIERS

EVAL_MACHINE = "MA-SK-02"
# Fixed, independent of any training tier, so every model sits the same exam.
EVAL_HORIZON = 500_600.0
EPISODES_PER_FAULT = 50
ANCHOR_SEED = 4242
GUARD_SECONDS = 120.0

RUNNING_CODES = tuple(
    index for index, name in enumerate(STATE_NAMES) if name in ("RUNNING", "PEAK")
)

# Same shapes and magnitudes as fault_harness.py:42-62.
FAULTS = {
    "OverCurrent (step 12 A, 50 s)": {"kind": "step", "duration": 50.0, "level": 12.0},
    "BearingWear (ramp +2.5 A, 2 h)": {"kind": "ramp", "duration": 7200.0, "delta": 2.5},
    "SensorFailure (stuck 3.5 A, 120 s)": {"kind": "stuck", "duration": 120.0, "level": 3.5},
}

# Candidate flatline rule from the v2 manifest. Measured here, NOT part of the
# model and not proposed for this model -- its home is beside classifyCurrent.
FLATLINE_RULE = "(mean > 1.0) & (std < 0.10)"

# Operating points for the threshold sweep. p99 is what ships (it is the
# protocol v2 established); the rest exist because "44 false alarms per
# machine per day" is a fact a reader will immediately want an answer to,
# and the answer is a threshold choice, not a better model.
SWEEP_QUANTILES = (0.99, 0.995, 0.999, 0.9995, 0.9999)


def choose_anchors(ts, states, count, duration, rng) -> np.ndarray:
    """Non-overlapping episode starts, each beginning while the machine runs.

    The series is cut into `count` equal slots and one anchor is drawn per
    slot, so episodes cannot overlap by construction rather than by rejection
    sampling. Starting inside a RUNNING block matters: a 12 A step injected
    while the machine is OFF is not an overcurrent fault, it is a physically
    impossible reading, and detecting it would prove nothing.
    """
    running = np.isin(states, RUNNING_CODES)
    low = float(ts[0]) + WINDOW_SECONDS
    high = float(ts[-1]) - duration - GUARD_SECONDS - WINDOW_SECONDS
    slot = (high - low) / count
    if slot <= duration + GUARD_SECONDS:
        raise ValueError(
            f"horizon too short for {count} episodes of {duration}s "
            f"(slot {slot:.0f}s <= {duration + GUARD_SECONDS:.0f}s)"
        )

    anchors = []
    for index in range(count):
        start = low + index * slot
        stop = start + slot - duration - GUARD_SECONDS
        first = int(np.searchsorted(ts, start, side="left"))
        last = int(np.searchsorted(ts, stop, side="right"))
        candidates = np.flatnonzero(running[first:last]) + first
        if len(candidates) == 0:
            raise ValueError(f"no RUNNING sample in slot {index}")
        anchors.append(float(ts[rng.choice(candidates)]))
    return np.array(anchors, dtype=float)


def inject(values, ts, anchors, spec) -> np.ndarray:
    """Apply one fault shape at every anchor. Same maths as fault_harness."""
    out = values.copy()
    duration = spec["duration"]
    for start in anchors:
        mask = (ts >= start) & (ts < start + duration)
        if spec["kind"] == "step":
            out[mask] = spec["level"]
        elif spec["kind"] == "stuck":
            out[mask] = spec["level"]
        else:  # ramp
            out[mask] += spec["delta"] * (ts[mask] - start) / duration
    return out


def featured_windows(ts, values, baseline) -> pd.DataFrame:
    stats = window_stats_series(ts, values, machine=EVAL_MACHINE)
    return add_features(stats, baseline)


def alert_clusters(starts: np.ndarray) -> int:
    """Overlapping alerting windows are one event, not six."""
    if len(starts) == 0:
        return 0
    ordered = np.sort(starts)
    return 1 + int((np.diff(ordered) > WINDOW_SECONDS).sum())


def episode_metrics(frame, scores, threshold, anchors, duration) -> dict:
    alerts = scores >= threshold
    window_start = frame["window_start"].to_numpy(dtype=float)
    window_end = frame["window_end"].to_numpy(dtype=float)

    detected = 0
    latencies: list[float] = []
    for start in anchors:
        stop = start + duration
        # Half-open overlap between [window_start, window_end) and [start, stop).
        overlapping = (window_start < stop) & (window_end > start)
        hit = overlapping & alerts
        if hit.any():
            detected += 1
            latencies.append(float(window_end[hit].min() - start))

    return {
        "episodes": len(anchors),
        "detected": detected,
        "episode_recall": round(detected / len(anchors), 4),
        "median_latency_s": round(float(np.median(latencies)), 1) if latencies else None,
        "p90_latency_s": round(float(np.percentile(latencies, 90)), 1) if latencies else None,
        "windows_overlapping_episodes": int(
            sum(
                ((window_start < a + duration) & (window_end > a)).sum() for a in anchors
            )
        ),
        "alerting_windows": int(alerts.sum()),
    }


def flatline_hits(frame: pd.DataFrame) -> np.ndarray:
    return (frame["mean"].to_numpy() > 1.0) & (frame["std"].to_numpy() < 0.10)


def flatline_episode_recall(frame, anchors, duration) -> dict:
    hits = flatline_hits(frame)
    window_start = frame["window_start"].to_numpy(dtype=float)
    window_end = frame["window_end"].to_numpy(dtype=float)
    detected = sum(
        bool((((window_start < a + duration) & (window_end > a)) & hits).any())
        for a in anchors
    )
    return {
        "episodes": len(anchors),
        "detected": detected,
        "episode_recall": round(detected / len(anchors), 4),
        "firing_windows": int(hits.sum()),
    }


def build_evaluation_set() -> dict:
    """The clean series, the episodes, and the four featured frames."""
    spec = next(s for s in MACHINES if s.name == EVAL_MACHINE)
    ts, values, states = generate_current_arrays(spec, EVAL_HORIZON)

    stats = window_stats_series(ts, values, machine=EVAL_MACHINE)
    baseline = fit_baseline(stats, machines=[EVAL_MACHINE])

    rng = np.random.default_rng(ANCHOR_SEED)
    anchors = {
        name: choose_anchors(ts, states, EPISODES_PER_FAULT, cfg["duration"], rng)
        for name, cfg in FAULTS.items()
    }

    frames = {"__clean__": add_features(stats, baseline)}
    for name, cfg in FAULTS.items():
        frames[name] = featured_windows(ts, inject(values, ts, anchors[name], cfg), baseline)

    return {
        "ts": ts,
        "baseline": baseline,
        "anchors": anchors,
        "frames": frames,
        "matrices": {key: feature_matrix(frame) for key, frame in frames.items()},
        "horizon_days": EVAL_HORIZON / 86_400.0,
    }


def evaluate_tier(tier: str, data: dict, data_root: Path) -> dict:
    artifacts = data_root / tier / "artifacts"
    manifest = json.loads((artifacts / "manifest.json").read_text())
    model = joblib.load(artifacts / "isolation_forest_current.joblib")
    threshold = float(manifest["threshold"])

    clean = data["frames"]["__clean__"]
    clean_scores = -model.score_samples(data["matrices"]["__clean__"])
    clean_alerts = clean_scores >= threshold
    clusters = alert_clusters(clean["window_start"].to_numpy()[clean_alerts])
    clusters_per_day = clusters / data["horizon_days"]

    per_fault = {}
    for name, cfg in FAULTS.items():
        frame = data["frames"][name]
        scores = -model.score_samples(data["matrices"][name])
        per_fault[name] = episode_metrics(
            frame, scores, threshold, data["anchors"][name], cfg["duration"]
        )

    return {
        "tier": tier,
        "model_version": manifest["model_version"],
        "n_train_windows": manifest["n_train_windows"],
        "threshold": threshold,
        "simulated_days_per_machine": manifest["simulated_days_per_machine"],
        "clean_eval": {
            "machine": EVAL_MACHINE,
            "windows": int(len(clean)),
            "days": round(data["horizon_days"], 2),
            "alerting_windows": int(clean_alerts.sum()),
            "window_level_fpr": round(float(clean_alerts.mean()), 6),
            "false_alarm_clusters": clusters,
            "false_alarm_clusters_per_day": round(clusters_per_day, 2),
        },
        "per_fault": per_fault,
        "precision_by_assumed_prevalence": precision_table(per_fault, clusters_per_day),
    }


def threshold_sweep(tier: str, data: dict, data_root: Path) -> dict:
    """Recall and false-alarm rate across alert quantiles, for ONE model.

    The threshold is re-derived from TRAIN scores at each quantile, never from
    the eval set -- moving the cut to flatter a held-out number is precisely
    the thing the threshold protocol exists to prevent. What changes here is
    the operating point, not the model: the same forest, read at a different
    cut.
    """
    artifacts = data_root / tier / "artifacts"
    manifest = json.loads((artifacts / "manifest.json").read_text())
    model = joblib.load(artifacts / "isolation_forest_current.joblib")

    train = pd.read_parquet(data_root / tier / "training_features.parquet")
    train_scores = -model.score_samples(feature_matrix(train))
    del train

    clean = data["frames"]["__clean__"]
    clean_scores = -model.score_samples(data["matrices"]["__clean__"])
    fault_scores = {
        name: -model.score_samples(data["matrices"][name]) for name in FAULTS
    }

    rows = []
    for quantile in SWEEP_QUANTILES:
        threshold = float(np.quantile(train_scores, quantile))
        alerts = clean_scores >= threshold
        clusters = alert_clusters(clean["window_start"].to_numpy()[alerts])
        row = {
            "alert_quantile": quantile,
            "threshold": round(threshold, 6),
            "window_level_fpr": round(float(alerts.mean()), 6),
            "false_alarm_clusters_per_day": round(clusters / data["horizon_days"], 2),
        }
        for name, cfg in FAULTS.items():
            metrics = episode_metrics(
                data["frames"][name],
                fault_scores[name],
                threshold,
                data["anchors"][name],
                cfg["duration"],
            )
            row[name] = {
                "episode_recall": metrics["episode_recall"],
                "median_latency_s": metrics["median_latency_s"],
            }
        rows.append(row)

    return {
        "tier": tier,
        "model_version": manifest["model_version"],
        "shipped_quantile": manifest["alert_quantile"],
        "note": (
            "Same model at every row. Only the cut moves. p99 is what ships; "
            "the lower rows show what an operating point chosen for alert "
            "budget rather than for protocol would cost in recall."
        ),
        "rows": rows,
    }


def precision_table(per_fault: dict, clusters_per_day: float) -> dict:
    """Precision is a function of how often faults actually happen.

    TP/day = prevalence * recall ; FP/day = false-alarm clusters/day.
    Reported across three prevalences rather than asserting one, because the
    base rate is an assumption about the customer's plant, not a measurement
    of the model.
    """
    detectable = {
        name: metrics["episode_recall"]
        for name, metrics in per_fault.items()
        if metrics["episode_recall"] > 0
    }
    mean_recall = float(np.mean(list(detectable.values()))) if detectable else 0.0

    table = {}
    for label, per_day in (("1 per day", 1.0), ("1 per week", 1 / 7), ("1 per month", 1 / 30)):
        true_positives = per_day * mean_recall
        denominator = true_positives + clusters_per_day
        table[label] = {
            "assumed_episodes_per_day": round(per_day, 4),
            "true_positives_per_day": round(true_positives, 4),
            "false_alarms_per_day": round(clusters_per_day, 4),
            "precision": round(true_positives / denominator, 4) if denominator else None,
        }
    table["_note"] = (
        "Recall averaged over the fault types the model actually detects "
        f"({', '.join(sorted(detectable))}). SensorFailure is excluded because "
        "its recall is 0 -- including it would drag an average that is already "
        "not a like-for-like mix of real plant faults."
    )
    return table


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tier", choices=sorted(TIERS), action="append")
    parser.add_argument("--data-root", type=Path, default=DATA_ROOT)
    parser.add_argument("--out", type=Path, default=None)
    parser.add_argument("--sweep-tier", default="1m", choices=sorted(TIERS))
    args = parser.parse_args()

    data = build_evaluation_set()
    tiers = args.tier or ["36h", "100k", "1m"]
    results = [evaluate_tier(tier, data, args.data_root) for tier in tiers]

    # The flatline rule, measured against the same episodes. Model-independent.
    stuck_name = next(n for n in FAULTS if n.startswith("SensorFailure"))
    largest_train = pd.read_parquet(args.data_root / "1m" / "training_features.parquet")
    flatline = {
        "rule": FLATLINE_RULE,
        "status": "NOT part of any model. Measured only.",
        "firings_on_1m_train_windows": int(flatline_hits(largest_train).sum()),
        "n_train_windows": int(len(largest_train)),
        "firings_on_clean_eval_windows": int(flatline_hits(data["frames"]["__clean__"]).sum()),
        "n_clean_eval_windows": int(len(data["frames"]["__clean__"])),
        "stuck_episodes": flatline_episode_recall(
            data["frames"][stuck_name],
            data["anchors"][stuck_name],
            FAULTS[stuck_name]["duration"],
        ),
    }

    report = {
        "eval_machine": EVAL_MACHINE,
        "eval_horizon_seconds": EVAL_HORIZON,
        "eval_horizon_days": round(EVAL_HORIZON / 86_400.0, 2),
        "episodes_per_fault": EPISODES_PER_FAULT,
        "anchor_seed": ANCHOR_SEED,
        "tiers": results,
        "threshold_sweep": threshold_sweep(args.sweep_tier, data, args.data_root),
        "flatline_rule": flatline,
    }
    text = json.dumps(report, indent=2)
    if args.out:
        args.out.write_text(text + "\n", encoding="utf-8")
    print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
