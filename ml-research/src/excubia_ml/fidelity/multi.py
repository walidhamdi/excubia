"""Tier-1 style realism checks for sensors other than CURRENT.

WHY NOT JUST CALL `run_tier1`. `tier1._current` (:138) hard-filters the frame
to `sensor == "CURRENT"`, and three of its five checks carry constants
calibrated in amperes -- `PEAK_LOW_AMPERES = 5.0`, `MAX_OFF_TO_RUNNING_RATIO`
tuned "at this system's ~3 A running level", `MIN_ADC_RESOLUTION = 1e-4`.
Pointed at VIBRATION it fails three of five, not because the data is wrong but
because the yardstick is in the wrong unit. Reporting that as 2/5 would be
worse than reporting nothing.

So: the two checks that are genuinely unitless -- cycle periodicity (an ACF)
and multi-hour structure (a std ratio) -- are reused from `tier1` verbatim by
relabelling the series. The three band-dependent ones get per-sensor
equivalents here. `tier1.py` is not modified; its 839-line test file keeps
passing untouched.

THE OUTPUT IS ALLOWED TO SAY "NOT APPLICABLE". `check_load_variation` asks
whether load grazes a documented normal-but-high band. HUMIDITY has no such
band, and no amount of configuration invents one. A check that cannot apply is
reported as N/A with the reason, never silently counted as a pass -- a 5/5 that
includes three checks that never ran is a worse artifact than an honest 2/2.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from excubia_ml.fidelity.tier1 import (
    CheckResult,
    check_cycle_periodicity,
    check_multi_hour_structure,
)
from excubia_ml.simulator.sensors import SENSORS


@dataclass(frozen=True)
class SensorFidelity:
    """Per-sensor yardsticks. `None` means the check does not apply."""

    #: Documented normal-but-elevated band, as CURRENT's 5-9 A PEAK is.
    high_band: tuple[float, float] | None
    high_band_note: str
    #: Max median(idle)/median(running). Meaningless when idle is not lower.
    max_idle_ratio: float | None
    idle_note: str
    #: Quantization floor and minimum distinct codes across the range.
    min_resolution: float
    min_code_span: int
    expects_cycle: bool
    cycle_note: str
    expects_shift: bool
    shift_note: str


FIDELITY: dict[str, SensorFidelity] = {
    "VIBRATION": SensorFidelity(
        high_band=None,
        high_band_note=(
            "0.5-0.8 is WARNING, which RAISES an event -- it is not a "
            "normal-but-high band the way CURRENT's 5-9 A PEAK is. Normal-only "
            "data must never reach it, so there is nothing to graze."
        ),
        max_idle_ratio=0.30,
        idle_note="idle 0.05 against running 0.199 is 0.25",
        min_resolution=1e-4,
        min_code_span=100,
        expects_cycle=True,
        cycle_note="shares the 23 s machine cycle",
        expects_shift=True,
        shift_note="shift-coupled level",
    ),
    "TEMPERATURE": SensorFidelity(
        high_band=None,
        high_band_note="never:true in SENSOR_BAND_SPEC -- no band is defined at all",
        max_idle_ratio=None,
        idle_note=(
            "thermal mass means idle does not drop below running within one "
            "260 s idle window; a ratio test would measure the duty cycle, "
            "not the sensor"
        ),
        min_resolution=0.05,
        min_code_span=50,
        expects_cycle=False,
        cycle_note="a 20-minute lag filters the 23 s cycle out entirely",
        expects_shift=True,
        shift_note="daily ambient swing",
    ),
    "PRESSURE": SensorFidelity(
        high_band=None,
        high_band_note="never:true in SENSOR_BAND_SPEC -- no band is defined at all",
        max_idle_ratio=None,
        idle_note="idle pressure is HIGHER than running (no actuator draw)",
        min_resolution=0.005,
        min_code_span=50,
        expects_cycle=True,
        cycle_note="actuation dip each cycle",
        expects_shift=True,
        shift_note="compressor duty",
    ),
    "HUMIDITY": SensorFidelity(
        high_band=None,
        high_band_note="no band defined anywhere in the repo",
        max_idle_ratio=None,
        idle_note="ambient, deliberately not coupled to the duty cycle",
        min_resolution=0.05,
        min_code_span=50,
        expects_cycle=False,
        cycle_note="ambient humidity does not follow a 23 s machine cycle",
        expects_shift=True,
        shift_note="daily swing",
    ),
    "SPEED": SensorFidelity(
        high_band=None,
        high_band_note="no band defined anywhere in the repo",
        max_idle_ratio=0.10,
        idle_note="the feed is stopped when idle, so idle is a true zero",
        min_resolution=0.005,
        min_code_span=100,
        expects_cycle=True,
        cycle_note="feed modulates with the cycle",
        expects_shift=True,
        shift_note="shift-coupled feed rate",
    ),
    "SOUND": SensorFidelity(
        high_band=None,
        high_band_note="no band defined anywhere in the repo",
        max_idle_ratio=None,
        idle_note=(
            "dB is logarithmic; a ratio of decibel values is not a physical "
            "quantity, so the idle/running ratio test is meaningless here"
        ),
        min_resolution=0.05,
        min_code_span=100,
        expects_cycle=True,
        cycle_note="tracks feed rate",
        expects_shift=True,
        shift_note="tracks shift-coupled feed",
    ),
    "FORCE": SensorFidelity(
        high_band=None,
        high_band_note="no band defined anywhere in the repo",
        max_idle_ratio=0.10,
        idle_note="no crimp force between cycles",
        min_resolution=0.5,
        min_code_span=100,
        expects_cycle=True,
        cycle_note="one crimp per cycle",
        expects_shift=True,
        shift_note="tool wear rising through each shift",
    ),
    "TOWER": SensorFidelity(
        high_band=(34.0, 66.0),
        high_band_note=(
            "orange 34-66 is genuinely normal-but-elevated: it sets the machine "
            "IDLE and raises no ticket. Only red (>66) does."
        ),
        max_idle_ratio=None,
        idle_note="the stack light stays green when the machine is idle",
        min_resolution=0.5,
        min_code_span=25,
        expects_cycle=False,
        cycle_note="a stack light does not follow the 23 s cycle",
        expects_shift=False,
        shift_note="no multi-hour driver; excursions are autocorrelated noise",
    ),
}


def _na(name: str, reason: str) -> CheckResult:
    return CheckResult(
        name=name,
        passed=False,
        measured="N/A",
        expected="not applicable to this sensor",
        detail=reason,
    )


def _as_current(frame: pd.DataFrame, sensor: str) -> pd.DataFrame:
    """Relabel one sensor as CURRENT so tier1's unitless checks can see it.

    Only used for the checks that carry no unit -- an autocorrelation and a
    ratio of standard deviations. Relabelling for an ampere-calibrated check
    would silently compare a humidity reading against 5 A.
    """
    scoped = frame[frame["sensor"] == sensor].copy()
    scoped["sensor"] = "CURRENT"
    return scoped


def check_band_usage(frame: pd.DataFrame, sensor: str) -> CheckResult:
    """Does the series reach the documented normal-but-elevated band?"""
    config = FIDELITY[sensor]
    if config.high_band is None:
        return _na("band usage", config.high_band_note)

    low, high = config.high_band
    values = frame.loc[frame["sensor"] == sensor, "value"].to_numpy(dtype=float)
    finite = values[np.isfinite(values)]
    share = float(np.mean((finite >= low) & (finite < high))) if len(finite) else 0.0
    return CheckResult(
        name="band usage",
        passed=share > 0.0,
        measured=f"{share:.2%} of readings in [{low}, {high})",
        expected=f"share > 0 in the documented {low}-{high} band",
        detail=config.high_band_note,
    )


def check_idle_separation(frame: pd.DataFrame, sensor: str) -> CheckResult:
    config = FIDELITY[sensor]
    if config.max_idle_ratio is None:
        return _na("idle separation", config.idle_note)

    scoped = frame[frame["sensor"] == sensor]
    running = scoped.loc[scoped["state"] == "RUNNING", "value"].to_numpy(dtype=float)
    idle = scoped.loc[scoped["state"] != "RUNNING", "value"].to_numpy(dtype=float)
    if len(running) == 0 or len(idle) == 0:
        return _na("idle separation", "no idle or no running samples in this frame")

    running_median = float(np.median(running))
    ratio = float(np.median(idle)) / running_median if running_median else np.inf
    return CheckResult(
        name="idle separation",
        passed=ratio <= config.max_idle_ratio,
        measured=f"median(idle)/median(running) = {ratio:.3f}",
        expected=f"<= {config.max_idle_ratio}",
        detail=config.idle_note,
    )


def check_quantization(frame: pd.DataFrame, sensor: str) -> CheckResult:
    """A real sensor reports on a grid, with enough codes to be a measurement."""
    config = FIDELITY[sensor]
    values = frame.loc[frame["sensor"] == sensor, "value"].to_numpy(dtype=float)
    finite = np.unique(values[np.isfinite(values)])
    if len(finite) < 2:
        return CheckResult(
            "quantization", False, f"{len(finite)} distinct values",
            "a grid with at least 2 levels", "a constant series is not a measurement",
        )

    step = float(np.min(np.diff(finite)))
    span = (finite[-1] - finite[0]) / step if step else 0.0
    passed = step >= config.min_resolution and span >= config.min_code_span
    return CheckResult(
        name="quantization",
        passed=passed,
        measured=f"step {step:g}, {span:.0f} codes across the range",
        expected=f"step >= {config.min_resolution:g}, >= {config.min_code_span} codes",
        detail="grid step and code span, calibrated per sensor rather than in amperes",
    )


def run_sensor_checks(frame: pd.DataFrame, sensor: str) -> list[CheckResult]:
    """All five checks for one sensor, with N/A reported as N/A."""
    if sensor not in FIDELITY:
        raise ValueError(f"no fidelity config for {sensor!r}")
    config = FIDELITY[sensor]
    relabelled = _as_current(frame, sensor)

    results = [
        check_band_usage(frame, sensor),
        check_idle_separation(frame, sensor),
        check_quantization(frame, sensor),
    ]

    if config.expects_cycle:
        results.append(check_cycle_periodicity(relabelled))
    else:
        results.append(_na("cycle periodicity", config.cycle_note))

    if config.expects_shift:
        results.append(check_multi_hour_structure(relabelled))
    else:
        results.append(_na("multi-hour structure", config.shift_note))

    return results


def summarize(results: list[CheckResult]) -> dict:
    """Applicable / passed / not-applicable, counted separately on purpose."""
    applicable = [r for r in results if r.measured != "N/A"]
    passed = [r for r in applicable if r.passed]
    return {
        "applicable": len(applicable),
        "passed": len(passed),
        "not_applicable": len(results) - len(applicable),
        "verdict": f"{len(passed)}/{len(applicable)} applicable checks passed",
        "checks": [
            {
                "name": r.name,
                "status": "N/A" if r.measured == "N/A" else ("PASS" if r.passed else "FAIL"),
                "measured": r.measured,
                "expected": r.expected,
            }
            for r in results
        ],
    }


def frame_for(sensor: str, machine: str, ts, values, states) -> pd.DataFrame:
    """Reading-shaped frame from `generate_sensor_arrays` output."""
    from excubia_ml.simulator.sensors import STATE_NAMES

    return pd.DataFrame(
        {
            "machine": machine,
            "sensor": sensor,
            "ts": ts,
            "created_at": "",
            "state": [STATE_NAMES[code] for code in states],
            "value": values,
        }
    )


__all__ = [
    "FIDELITY",
    "SensorFidelity",
    "check_band_usage",
    "check_idle_separation",
    "check_quantization",
    "frame_for",
    "run_sensor_checks",
    "summarize",
    "SENSORS",
]
