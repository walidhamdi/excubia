"""Seeded Event-shaped readings for the v2 normal-only simulator."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone

import numpy as np
import pandas as pd

from excubia_ml.extract import READING_COLUMNS

CADENCE_SECONDS = 2.0
HORIZON_SECONDS = 36 * 3600.0
CYCLE_PERIOD_SECONDS = 23.0
CYCLE_AMPLITUDE_AMPERES = 0.85
CYCLE_NOISE_AMPERES = 0.04
SHIFT_LOW_AMPERES = 3.2
SHIFT_HIGH_AMPERES = 4.4
SHIFT_SECONDS = 7200.0
RUNNING_SECONDS = 1400.0
OFF_SECONDS = 130.0
STANDBY_SECONDS = 130.0
IDLE_MEAN_AMPERES = 0.05
IDLE_NOISE_AMPERES = 0.01
DROPOUT_RATE = 0.02
QUANTIZE_DECIMALS = 3
MAX_INTERNAL_GAP_SECONDS = 5.0

_PEAK_LOW_AMPERES = 5.0
_PEAK_HIGH_AMPERES = 9.0
_VIBRATION_RUNNING_MEAN = 0.15
_VIBRATION_RUNNING_AMPLITUDE = 0.05
_VIBRATION_RUNNING_NOISE = 0.02
_VIBRATION_IDLE = 0.05


@dataclass(frozen=True)
class MachineSpec:
    name: str
    seed: int
    sensors: tuple[str, ...]


MACHINES = (
    MachineSpec("KO-WH-01", 101, ("CURRENT",)),
    MachineSpec("MA-SK-01", 202, ("CURRENT", "VIBRATION", "TOWER")),
    MachineSpec("MA-SK-02", 303, ("CURRENT", "VIBRATION", "TOWER")),
)


def _created_at(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _block_state(t: float) -> str:
    position = t % (RUNNING_SECONDS + OFF_SECONDS + STANDBY_SECONDS)
    if position < RUNNING_SECONDS:
        return "RUNNING"
    if position < RUNNING_SECONDS + OFF_SECONDS:
        return "OFF"
    return "STANDBY"


def _shift(t: float) -> float:
    if int(np.floor(t / SHIFT_SECONDS)) % 2 == 0:
        return SHIFT_LOW_AMPERES
    return SHIFT_HIGH_AMPERES


def _label_state(block: str, current: float) -> str:
    if block == "RUNNING" and _PEAK_LOW_AMPERES <= current < _PEAK_HIGH_AMPERES:
        return "PEAK"
    return block


def _current_value(t: float, block: str, rng: np.random.Generator) -> float:
    if block == "RUNNING":
        raw = (
            _shift(t)
            + CYCLE_AMPLITUDE_AMPERES
            * np.sin(2.0 * np.pi * t / CYCLE_PERIOD_SECONDS)
            + rng.normal(0.0, CYCLE_NOISE_AMPERES)
        )
    else:
        raw = IDLE_MEAN_AMPERES + rng.normal(0.0, IDLE_NOISE_AMPERES)
    return round(float(raw), QUANTIZE_DECIMALS)


def _vibration_value(t: float, block: str, rng: np.random.Generator) -> float:
    if block == "RUNNING":
        raw = (
            _VIBRATION_RUNNING_MEAN
            + _VIBRATION_RUNNING_AMPLITUDE
            * np.sin(2.0 * np.pi * t / CYCLE_PERIOD_SECONDS)
            + rng.normal(0.0, _VIBRATION_RUNNING_NOISE)
        )
    else:
        raw = _VIBRATION_IDLE
    return round(float(np.clip(raw, 0.0, 1.0)), QUANTIZE_DECIMALS)


def _apply_dropouts(
    series: list[dict[str, object]], rng: np.random.Generator
) -> list[dict[str, object]]:
    kept: list[dict[str, object]] = []
    last_kept: float | None = None
    for row in series:
        t = float(row["ts"])
        if last_kept is not None:
            # Skip only when a 2% draw lands and the gap *after dropping this
            # sample* (next cadence keep) would still be ≤ 5.0 s. Using
            # `t - last_kept <= 5` alone would allow two consecutive drops and
            # a 6 s hole, which splits the ACF segment.
            gap_if_dropped = t + CADENCE_SECONDS - last_kept
            if rng.random() < DROPOUT_RATE and gap_if_dropped <= MAX_INTERNAL_GAP_SECONDS:
                continue
        last_kept = t
        kept.append(row)
    return kept


def _generate_machine(spec: MachineSpec, horizon_seconds: float) -> list[dict[str, object]]:
    rng = np.random.default_rng(spec.seed)
    times = np.arange(0.0, horizon_seconds + CADENCE_SECONDS * 0.5, CADENCE_SECONDS)
    candidates: dict[str, list[dict[str, object]]] = {sensor: [] for sensor in spec.sensors}

    for t in times:
        block = _block_state(float(t))
        current = _current_value(float(t), block, rng)
        state = _label_state(block, current)
        created_at = _created_at(float(t))
        for sensor in spec.sensors:
            if sensor == "CURRENT":
                value: float = current
            elif sensor == "VIBRATION":
                value = _vibration_value(float(t), block, rng)
            else:
                value = float("nan")
            candidates[sensor].append(
                {
                    "machine": spec.name,
                    "sensor": sensor,
                    "ts": float(t),
                    "created_at": created_at,
                    "state": state,
                    "value": value,
                }
            )

    rows: list[dict[str, object]] = []
    for sensor in spec.sensors:
        rows.extend(_apply_dropouts(candidates[sensor], rng))
    return rows


def generate(horizon_seconds: float | None = None) -> pd.DataFrame:
    if horizon_seconds is None:
        horizon_seconds = HORIZON_SECONDS
    records: list[dict[str, object]] = []
    for spec in MACHINES:
        records.extend(_generate_machine(spec, float(horizon_seconds)))
    frame = pd.DataFrame.from_records(records, columns=READING_COLUMNS)
    frame = frame.astype({"ts": "float64", "value": "float64"})
    return frame.sort_values(["machine", "sensor", "ts"], ignore_index=True)
