"""Slice reading series into fixed windows and compute raw statistics.

A window is accepted only if it is backed by real observations. Nothing is ever
interpolated: filling a telemetry hole would hand the model a smooth trend that
never happened.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

WINDOW_SECONDS = 60.0
STEP_SECONDS = 10.0
EXPECTED_POINTS = 30
MIN_POINTS = 25
MAX_GAP_SECONDS = 5.0

STAT_COLUMNS = [
    "machine",
    "sensor",
    "window_start",
    "window_end",
    "n_points",
    "mean",
    "std",
    "min",
    "max",
    "range",
    "slope",
]


def _accepted(
    chunk_ts: np.ndarray,
    window_start: float,
) -> bool:
    if len(chunk_ts) < MIN_POINTS:
        return False
    if len(chunk_ts) >= 2 and float(np.diff(chunk_ts).max()) > MAX_GAP_SECONDS:
        return False
    if float(chunk_ts[0] - window_start) > MAX_GAP_SECONDS:
        return False
    if float(window_start + WINDOW_SECONDS - chunk_ts[-1]) > MAX_GAP_SECONDS:
        return False
    return True


def _statistics(chunk_ts: np.ndarray, chunk_values: np.ndarray) -> dict[str, float]:
    elapsed = chunk_ts - chunk_ts[0]
    slope = float(np.polyfit(elapsed, chunk_values, 1)[0])
    return {
        "n_points": int(len(chunk_values)),
        "mean": float(chunk_values.mean()),
        "std": float(chunk_values.std(ddof=1)),
        "min": float(chunk_values.min()),
        "max": float(chunk_values.max()),
        "range": float(chunk_values.max() - chunk_values.min()),
        "slope": slope,
    }


def window_stats(frame: pd.DataFrame) -> pd.DataFrame:
    """One row of raw statistics per accepted window, per (machine, sensor)."""
    rows: list[dict[str, object]] = []
    usable = frame[
        np.isfinite(frame[["ts", "value"]].astype(float)).all(axis=1)
    ]

    for (machine, sensor), group in usable.groupby(["machine", "sensor"], sort=True):
        timestamps = group["ts"].to_numpy(dtype=float)
        values = group["value"].to_numpy(dtype=float)
        if len(timestamps) < MIN_POINTS:
            continue

        first_ts = float(timestamps[0])
        last_start = float(timestamps[-1]) + MAX_GAP_SECONDS - WINDOW_SECONDS
        index = 0
        while True:
            start = first_ts + index * STEP_SECONDS
            if start > last_start:
                break
            lo = int(np.searchsorted(timestamps, start, side="left"))
            hi = int(np.searchsorted(timestamps, start + WINDOW_SECONDS, side="left"))
            chunk_ts = timestamps[lo:hi]
            chunk_values = values[lo:hi]

            if _accepted(chunk_ts, start):
                rows.append(
                    {
                        "machine": machine,
                        "sensor": sensor,
                        "window_start": start,
                        "window_end": start + WINDOW_SECONDS,
                        **_statistics(chunk_ts, chunk_values),
                    }
                )
            index += 1

    return pd.DataFrame(rows, columns=STAT_COLUMNS)
