"""Vectorized twin of `windows.window_stats`, for million-window horizons.

`window_stats` walks one window at a time and calls `np.polyfit` on each, which
builds a Vandermonde matrix and runs an SVD least-squares per window. At a
million windows that single call dominates everything else in the pipeline.

This module computes the same eleven columns with array operations, in batches
so the gather matrix never exceeds a few tens of MB.

WHAT IS AND IS NOT BIT-IDENTICAL, because it decides where each is used:

  mean, std, min, max, range  -- bit-identical. The gather matrix is padded to a
    fixed width with 0.0 (sums), +inf (min) and -inf (max). Adding 0.0 is exact
    and numpy's pairwise summation puts the padding in the sequential remainder
    loop, so the padded row sums to the same float as the unpadded one.

  slope -- NOT bit-identical. `np.polyfit` solves via LAPACK SVD; this uses the
    closed form cov(t,v)/var(t). They agree to ~1e-15 relative, not to the last
    bit, and nothing can make an SVD and a covariance ratio agree exactly.

That last line is why the 36-hour reproduction tier is built with the ORIGINAL
`window_stats`: reproducing threshold 0.7017017824875763 exactly is the
determinism evidence, and it must not rest on a rewrite. The fast path is used
for the 100k and 1M tiers, where no prior number exists to reproduce.

`tests/test_windows_fast.py` pins both halves of that claim.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from excubia_ml.windows import (
    MAX_GAP_SECONDS,
    MIN_POINTS,
    STAT_COLUMNS,
    STEP_SECONDS,
    WINDOW_SECONDS,
)

# ~100k windows x 31 points x 8 bytes = ~25 MB per gather matrix.
DEFAULT_BATCH = 100_000


def _window_starts(timestamps: np.ndarray) -> np.ndarray:
    """The same start grid the reference loop walks.

    Reference: `start = first_ts + index * STEP`, stopping once
    `start > last_start`. Reproduced arithmetically rather than by iteration,
    with a boundary correction so float error cannot add or drop a window.
    """
    first_ts = float(timestamps[0])
    last_start = float(timestamps[-1]) + MAX_GAP_SECONDS - WINDOW_SECONDS
    if last_start < first_ts:
        return np.empty(0, dtype=np.float64)

    count = int(np.floor((last_start - first_ts) / STEP_SECONDS)) + 1
    while count > 0 and first_ts + (count - 1) * STEP_SECONDS > last_start:
        count -= 1
    while first_ts + count * STEP_SECONDS <= last_start:
        count += 1
    return first_ts + np.arange(count, dtype=np.float64) * STEP_SECONDS


def _batch(
    timestamps: np.ndarray,
    values: np.ndarray,
    starts: np.ndarray,
) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    """Acceptance mask and statistics for one batch of window starts."""
    lo = np.searchsorted(timestamps, starts, side="left")
    hi = np.searchsorted(timestamps, starts + WINDOW_SECONDS, side="left")
    counts = hi - lo

    width = int(counts.max()) if len(counts) else 0
    if width == 0:
        empty = np.zeros(len(starts), dtype=bool)
        return empty, {}

    offsets = np.arange(width)
    valid = offsets[None, :] < counts[:, None]
    # Clipped so the gather never runs off the end; every out-of-range slot is
    # masked by `valid` before it reaches a statistic.
    gather = np.clip(lo[:, None] + offsets[None, :], 0, len(timestamps) - 1)
    chunk_ts = timestamps[gather]
    chunk_values = values[gather]

    last_index = np.clip(counts - 1, 0, width - 1)
    rows = np.arange(len(starts))
    first_ts = chunk_ts[:, 0]
    last_ts = chunk_ts[rows, last_index]

    # --- acceptance, the four rules of `windows._accepted` -------------------
    enough = counts >= MIN_POINTS
    if width >= 2:
        pair_valid = valid[:, 1:] & valid[:, :-1]
        gaps = np.where(pair_valid, chunk_ts[:, 1:] - chunk_ts[:, :-1], -np.inf)
        no_hole = gaps.max(axis=1) <= MAX_GAP_SECONDS
    else:
        no_hole = np.ones(len(starts), dtype=bool)
    head_ok = (first_ts - starts) <= MAX_GAP_SECONDS
    tail_ok = (starts + WINDOW_SECONDS - last_ts) <= MAX_GAP_SECONDS
    accepted = enough & no_hole & head_ok & tail_ok

    # --- statistics ----------------------------------------------------------
    # Division by `counts` is safe: every row that reaches a statistic has
    # already been required to hold at least MIN_POINTS observations.
    safe = np.where(accepted, counts, 1).astype(np.float64)

    summed = np.where(valid, chunk_values, 0.0).sum(axis=1)
    mean = summed / safe
    deltas = np.where(valid, chunk_values - mean[:, None], 0.0)
    variance = (deltas * deltas).sum(axis=1) / np.maximum(safe - 1.0, 1.0)
    std = np.sqrt(variance)

    minimum = np.where(valid, chunk_values, np.inf).min(axis=1)
    maximum = np.where(valid, chunk_values, -np.inf).max(axis=1)

    elapsed = chunk_ts - first_ts[:, None]
    t_mean = np.where(valid, elapsed, 0.0).sum(axis=1) / safe
    t_dev = np.where(valid, elapsed - t_mean[:, None], 0.0)
    covariance = (t_dev * deltas).sum(axis=1)
    t_variance = (t_dev * t_dev).sum(axis=1)
    slope = np.divide(
        covariance,
        t_variance,
        out=np.zeros_like(covariance),
        where=t_variance != 0.0,
    )

    return accepted, {
        "window_start": starts,
        "window_end": starts + WINDOW_SECONDS,
        "n_points": counts,
        "mean": mean,
        "std": std,
        "min": minimum,
        "max": maximum,
        "range": maximum - minimum,
        "slope": slope,
    }


def window_stats_series(
    timestamps: np.ndarray,
    values: np.ndarray,
    machine: str,
    sensor: str = "CURRENT",
    batch: int = DEFAULT_BATCH,
) -> pd.DataFrame:
    """One row per accepted window for a single, already-sorted series."""
    timestamps = np.asarray(timestamps, dtype=np.float64)
    values = np.asarray(values, dtype=np.float64)
    if len(timestamps) < MIN_POINTS:
        return pd.DataFrame(columns=STAT_COLUMNS)

    starts = _window_starts(timestamps)
    pieces: list[pd.DataFrame] = []
    for begin in range(0, len(starts), batch):
        chunk = starts[begin : begin + batch]
        accepted, stats = _batch(timestamps, values, chunk)
        if not accepted.any():
            continue
        frame = pd.DataFrame({name: column[accepted] for name, column in stats.items()})
        frame.insert(0, "sensor", sensor)
        frame.insert(0, "machine", machine)
        pieces.append(frame)

    if not pieces:
        return pd.DataFrame(columns=STAT_COLUMNS)
    out = pd.concat(pieces, ignore_index=True)
    out["n_points"] = out["n_points"].astype(int)
    return out[STAT_COLUMNS]


def window_stats_fast(frame: pd.DataFrame, batch: int = DEFAULT_BATCH) -> pd.DataFrame:
    """Drop-in for `windows.window_stats`, same grouping and sort order."""
    usable = frame[np.isfinite(frame[["ts", "value"]].astype(float)).all(axis=1)]
    pieces: list[pd.DataFrame] = []
    for (machine, sensor), group in usable.groupby(["machine", "sensor"], sort=True):
        ordered = group.sort_values("ts", kind="mergesort")
        pieces.append(
            window_stats_series(
                ordered["ts"].to_numpy(dtype=float),
                ordered["value"].to_numpy(dtype=float),
                machine=machine,
                sensor=sensor,
                batch=batch,
            )
        )
    if not pieces:
        return pd.DataFrame(columns=STAT_COLUMNS)
    return pd.concat(pieces, ignore_index=True)[STAT_COLUMNS]
