"""Seeded normal-only generation for sensors other than CURRENT.

WHY THIS IS A SEPARATE MODULE AND NOT AN EXTENSION OF `generate.py`.
`_generate_machine` draws every sensor from ONE `Generator` in a fixed
interleaved order. Adding a sensor to that loop shifts every subsequent draw,
which regenerates the CURRENT series and destroys the v3 determinism evidence
-- the 36h tier reproducing threshold 0.7017017824875763 and artifact
sha256 cf3beec6... byte for byte. So every sensor here gets its own stream:

    np.random.default_rng([spec.seed, STREAM_ID[sensor]])

Independent by construction. `generate.py` and `MACHINES` are not touched, and
the 187 tests that pin their shape keep passing unmodified.

A welcome consequence of owning the stream: there is no prior draw order to
reproduce, so these generators are VECTORIZED from the start rather than
per-sample loops. Generation is seconds, not minutes.

HOW HONEST EACH SENSOR IS. Read `Physics.provenance` before using any of this.
Only VIBRATION has measured backing. Five of these sensors are physics chosen
by the author because the repository defines nothing -- no unit, no band, no
handler. A parquet file full of plausible numbers is indistinguishable from a
measured one unless it says otherwise, so every artifact built from this module
carries the label through. See docs/sensor-data-provenance.md.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from scipy.signal import lfilter

from excubia_ml.simulator.generate import (
    CADENCE_SECONDS,
    CYCLE_PERIOD_SECONDS,
    DROPOUT_RATE,
    MAX_INTERNAL_GAP_SECONDS,
    OFF_SECONDS,
    RUNNING_SECONDS,
    SHIFT_SECONDS,
    STANDBY_SECONDS,
    MachineSpec,
)

# Machine state, NOT sensor state. `generate._label_state` promotes RUNNING to
# PEAK when the CURRENT reading is 5-9 A; stamping that onto a humidity reading
# would be a lie, so these generators never emit PEAK.
STATE_NAMES = ("RUNNING", "OFF", "STANDBY")
RUNNING_CODE, OFF_CODE, STANDBY_CODE = 0, 1, 2

DUTY_PERIOD = RUNNING_SECONDS + OFF_SECONDS + STANDBY_SECONDS

#: Per-sensor RNG stream id. Distinct integers -> independent streams from each
#: other AND from `generate.py`'s `default_rng(spec.seed)`.
STREAM_ID: dict[str, int] = {
    "VIBRATION": 11,
    "TEMPERATURE": 12,
    "PRESSURE": 13,
    "HUMIDITY": 14,
    "SPEED": 15,
    "SOUND": 16,
    "FORCE": 17,
    "TOWER": 18,
}

GROUNDED = "GROUNDED"
SPEC = "SPEC"
WEAK = "WEAK"
INVENTED = "INVENTED"


@dataclass(frozen=True)
class Physics:
    """One sensor's normal-operation model, and how much it can be trusted."""

    name: str
    unit: str | None
    provenance: str
    justification: str

    running_mean: float
    running_noise: float
    idle_mean: float
    idle_noise: float

    #: Amplitude of the 23 s machine cycle, 0 for sensors that do not see it.
    cycle_amplitude: float = 0.0
    #: Peak-to-peak swing of the 2 h shift driver. Every sensor needs a
    #: multi-hour level driver or its hourly means are flat, which is both
    #: unrealistic and an automatic failure of check_multi_hour_structure.
    #:
    #: These are sized RELATIVE TO THE DUTY-CYCLE SWING, not as a fixed
    #: percentage. check_multi_hour_structure compares hourly-level std to
    #: within-hour std, so a sensor whose running/idle contrast dominates
    #: its variance needs a proportionally larger shift term to show any
    #: multi-hour structure at all. CURRENT scores 0.89 against a 0.5 bar;
    #: a driver under ~10% of the running level scores below 0.3. Shift-to-
    #: shift variation is real (product mix, operator, tool age), so this is
    #: realism, not curve-fitting -- but it IS a choice, and it is why these
    #: numbers are what they are.
    shift_delta: float = 0.0

    quantize_decimals: int = 3
    clip_lo: float = -np.inf
    clip_hi: float = np.inf

    #: Set for sensors whose generator is not the common duty-cycle shape.
    model: str = "duty"
    extra: dict = field(default_factory=dict)


SENSORS: dict[str, Physics] = {
    "VIBRATION": Physics(
        name="VIBRATION",
        unit="g",
        provenance=GROUNDED,
        justification=(
            "datasets/v1/dataset_v1_report.md measured mean 0.199 / std 0.0335 over "
            "~1.2M real readings on MA-SK-01 and MA-SK-02. Note the value is an "
            "on-device model's anomaly_score, not accelerometer g -- the unit is "
            "cosmetic. Normal-only, so it stays well under the 0.5 WARNING line."
        ),
        running_mean=0.199,
        running_noise=0.028,
        idle_mean=0.05,
        idle_noise=0.004,
        cycle_amplitude=0.02,
        shift_delta=0.035,
        quantize_decimals=3,
        clip_lo=0.0,
        clip_hi=1.0,
    ),
    "TEMPERATURE": Physics(
        name="TEMPERATURE",
        unit="degC",
        provenance=WEAK,
        justification=(
            "No range is defined anywhere in the repo. SENSOR_BAND_SPEC declares "
            "unit degC and never:true (temperature never alerts). The only numbers "
            "that exist are a 47.3 degC test fixture and sensor-snapshot-builder.ts's "
            "hardcoded reference 55, which that file's own header calls technical "
            "debt. Hot target 55 is anchored to that reference; ambient 22 and the "
            "40-minute thermal time constant are chosen -- 30-60 min is typical for "
            "motor and gearbox mass, and at 20 min the signal oscillates more "
            "than a machine of this size plausibly would. NOTE what the thermal "
            "lag actually produces: with only 260 s of idle per 1660 s duty "
            "cycle the machine never returns to ambient, it settles into a "
            "47-56 degC band. That is the physically correct answer, not a bug "
            "-- idle_mean is the temperature it decays TOWARD, not one it reaches."
        ),
        running_mean=55.0,
        running_noise=0.25,
        idle_mean=22.0,
        idle_noise=0.15,
        quantize_decimals=1,
        clip_lo=-20.0,
        clip_hi=150.0,
        model="thermal",
        # tau: first-order time constant. ambient_swing: daily site variation.
        extra={"tau_seconds": 2400.0, "ambient_swing": 6.0},
    ),
    "PRESSURE": Physics(
        name="PRESSURE",
        unit="bar",
        provenance=INVENTED,
        justification=(
            "Nothing in the repo defines a range; SENSOR_BAND_SPEC gives unit bar "
            "and never:true. 6 bar is ordinary shop compressed-air supply, dipping "
            "on each actuation and recovering, with compressor duty as the slow "
            "driver. Plausible for this class of machine, measured on nothing."
        ),
        running_mean=6.0,
        running_noise=0.03,
        idle_mean=6.2,
        idle_noise=0.015,
        cycle_amplitude=0.25,
        shift_delta=0.45,
        quantize_decimals=2,
        clip_lo=0.0,
        clip_hi=12.0,
    ),
    "HUMIDITY": Physics(
        name="HUMIDITY",
        unit="%RH",
        provenance=INVENTED,
        justification=(
            "Enum value only -- no unit, band, handler or generator anywhere. "
            "35-55 %RH is an ordinary indoor shop floor. Deliberately NOT coupled "
            "to the duty cycle: ambient humidity does not care whether the machine "
            "is running, and pretending it does would manufacture a correlation."
        ),
        running_mean=45.0,
        running_noise=0.6,
        idle_mean=45.0,
        idle_noise=0.6,
        shift_delta=0.0,
        quantize_decimals=1,
        clip_lo=0.0,
        clip_hi=100.0,
        model="ambient",
        extra={"daily_swing": 10.0},
    ),
    "SPEED": Physics(
        name="SPEED",
        unit="m/min",
        provenance=INVENTED,
        justification=(
            "Enum value only. 2.5 m/min wire feed is plausible for a harness "
            "machine. Idle is a true zero -- the feed is stopped, not slow -- with "
            "only a sensor noise floor, clipped at 0 so it can never read negative."
        ),
        running_mean=2.5,
        running_noise=0.08,
        idle_mean=0.0,
        idle_noise=0.02,
        cycle_amplitude=0.15,
        shift_delta=0.4,
        quantize_decimals=2,
        clip_lo=0.0,
        clip_hi=20.0,
    ),
    "SOUND": Physics(
        name="SOUND",
        unit="dBA",
        provenance=INVENTED,
        justification=(
            "Enum value only. 55 dBA idle background against 78 dBA running is an "
            "ordinary shop-floor contrast. Shares the 23 s cycle phase with SPEED "
            "because machine noise does track feed rate, but it is not computed "
            "from SPEED -- they are independent streams that happen to agree in "
            "shape."
        ),
        running_mean=78.0,
        running_noise=1.2,
        idle_mean=55.0,
        idle_noise=0.8,
        cycle_amplitude=2.0,
        shift_delta=5.0,
        quantize_decimals=1,
        clip_lo=0.0,
        clip_hi=140.0,
    ),
    "FORCE": Physics(
        name="FORCE",
        unit="N",
        provenance=INVENTED,
        justification=(
            "Enum value only. 2200 N crimp force is plausible for wire-harness "
            "terminals. The slow driver is tool wear rising through each 2 h shift "
            "and resetting -- a sawtooth, not a sine, because a tool change resets "
            "it rather than easing it back."
        ),
        running_mean=2200.0,
        running_noise=40.0,
        idle_mean=0.0,
        idle_noise=8.0,
        cycle_amplitude=150.0,
        shift_delta=260.0,
        quantize_decimals=0,
        clip_lo=0.0,
        clip_hi=6000.0,
        model="wear",
    ),
    "TOWER": Physics(
        name="TOWER",
        unit=None,
        provenance=SPEC,
        justification=(
            "sensor-thresholds.ts cuts 0-100 at <=33 green / 34-66 orange / >66 "
            "red, and the simulator's nominal green band is 0-25. On the wire the "
            "tower is three booleans; the 0-100 scalar is the simulator-side "
            "representation (device-contract.ts:87-95) and is what gets windowed. "
            "Normal-only data, so it sits green with occasional orange excursions "
            "and never goes red."
        ),
        running_mean=15.0,
        running_noise=4.0,
        idle_mean=10.0,
        idle_noise=3.0,
        quantize_decimals=0,
        clip_lo=0.0,
        clip_hi=100.0,
        model="tower",
        extra={"excursion_phi": 0.995, "excursion_scale": 9.0},
    ),
}


# ---------------------------------------------------------------------------
# shared structure
# ---------------------------------------------------------------------------


def timesteps(horizon_seconds: float) -> np.ndarray:
    """The same 2 s grid `generate.py` walks."""
    return np.arange(
        0.0, float(horizon_seconds) + CADENCE_SECONDS * 0.5, CADENCE_SECONDS
    )


def duty_state(times: np.ndarray) -> np.ndarray:
    """RUNNING / OFF / STANDBY codes, vectorized `generate._block_state`."""
    position = np.mod(times, DUTY_PERIOD)
    states = np.full(len(times), STANDBY_CODE, dtype=np.int8)
    states[position < RUNNING_SECONDS] = RUNNING_CODE
    states[
        (position >= RUNNING_SECONDS) & (position < RUNNING_SECONDS + OFF_SECONDS)
    ] = OFF_CODE
    return states


def _shift_sign(times: np.ndarray) -> np.ndarray:
    """-1 / +1 alternating every SHIFT_SECONDS, matching CURRENT's shift."""
    return np.where(np.mod(np.floor(times / SHIFT_SECONDS), 2) == 0, -1.0, 1.0)


def _ar1(rng: np.random.Generator, count: int, phi: float, sigma: float) -> np.ndarray:
    """AR(1) with the requested STATIONARY sigma.

    The innovation is scaled by sqrt(1-phi^2) so `sigma` means the standard
    deviation of the series, not of the step. Getting this backwards is how a
    slow drift turns into a series that wanders off scale.
    """
    innovation = rng.standard_normal(count) * sigma * np.sqrt(1.0 - phi * phi)
    series = lfilter([1.0], [1.0, -phi], innovation)
    # Start from the stationary distribution rather than from 0, so the opening
    # minutes are not visibly quieter than the rest.
    series += rng.standard_normal() * sigma * np.power(phi, np.arange(count))
    return series


def _dropout_mask(rng: np.random.Generator, count: int) -> np.ndarray:
    """2% dropouts that never open a gap over MAX_INTERNAL_GAP_SECONDS.

    At a 2 s cadence, dropping one sample leaves a 4 s gap (allowed) and
    dropping two in a row would leave 6 s (not). The sequential rule in
    `generate._apply_dropouts` therefore alternates inside a run of candidates:
    drop, keep, drop, keep. Reproduced here as array arithmetic.
    """
    candidate = rng.random(count) < DROPOUT_RATE
    candidate[0] = False  # the first sample is always kept

    index = np.arange(count)
    run_start = candidate & ~np.concatenate(([False], candidate[:-1]))
    # Distance from the start of the current run of candidates.
    anchor = np.maximum.accumulate(np.where(run_start, index, -1))
    position = index - anchor
    keep = ~(candidate & (position % 2 == 0))
    keep[0] = True
    return keep


# ---------------------------------------------------------------------------
# the per-sensor models
# ---------------------------------------------------------------------------


def _duty_signal(
    physics: Physics, times: np.ndarray, running: np.ndarray, rng: np.random.Generator
) -> np.ndarray:
    """The common shape: a level that depends on duty, a cycle, a slow shift."""
    level = np.where(running, physics.running_mean, physics.idle_mean)
    noise_scale = np.where(running, physics.running_noise, physics.idle_noise)

    cycle = np.where(
        running,
        physics.cycle_amplitude
        * np.sin(2.0 * np.pi * times / CYCLE_PERIOD_SECONDS),
        0.0,
    )
    shift = np.where(running, 0.5 * physics.shift_delta * _shift_sign(times), 0.0)
    return level + cycle + shift + noise_scale * rng.standard_normal(len(times))


def _thermal_signal(
    physics: Physics, times: np.ndarray, running: np.ndarray, rng: np.random.Generator
) -> np.ndarray:
    """Temperature does not follow load, it INTEGRATES it.

    A first-order lag toward a hot target while running and toward ambient
    while idle. This is the one sensor here whose shape is genuinely different
    from CURRENT rather than a rescaled copy of it: `slope` and `delta_lag1`
    carry real information because the signal is still moving long after the
    duty cycle changed.
    """
    tau = float(physics.extra["tau_seconds"])
    swing = float(physics.extra["ambient_swing"])

    ambient = physics.idle_mean + swing * np.sin(2.0 * np.pi * times / 86_400.0)
    target = np.where(running, physics.running_mean, ambient)

    alpha = float(np.exp(-CADENCE_SECONDS / tau))
    smoothed = lfilter([1.0 - alpha], [1.0, -alpha], target, zi=[target[0] * alpha])[0]

    noise = np.where(running, physics.running_noise, physics.idle_noise)
    return smoothed + noise * rng.standard_normal(len(times))


def _ambient_signal(
    physics: Physics, times: np.ndarray, running: np.ndarray, rng: np.random.Generator
) -> np.ndarray:
    """Site ambient: a daily cycle plus slow drift, indifferent to the machine."""
    swing = float(physics.extra["daily_swing"])
    daily = 0.5 * swing * np.sin(2.0 * np.pi * times / 86_400.0)
    drift = _ar1(rng, len(times), phi=0.9995, sigma=swing * 0.15)
    return physics.idle_mean + daily + drift + physics.idle_noise * rng.standard_normal(
        len(times)
    )


def _wear_signal(
    physics: Physics, times: np.ndarray, running: np.ndarray, rng: np.random.Generator
) -> np.ndarray:
    """Crimp force with tool wear rising through a shift and resetting."""
    wear = physics.shift_delta * (np.mod(times, SHIFT_SECONDS) / SHIFT_SECONDS)
    level = np.where(running, physics.running_mean + wear, physics.idle_mean)
    cycle = np.where(
        running,
        physics.cycle_amplitude * np.sin(2.0 * np.pi * times / CYCLE_PERIOD_SECONDS),
        0.0,
    )
    noise_scale = np.where(running, physics.running_noise, physics.idle_noise)
    return level + cycle + noise_scale * rng.standard_normal(len(times))


def _tower_signal(
    physics: Physics, times: np.ndarray, running: np.ndarray, rng: np.random.Generator
) -> np.ndarray:
    """A stack light that sits green and occasionally goes orange.

    Excursions need to be contiguous -- a tower that flickers orange for one
    2 s sample and back is not a thing that happens -- so the latent is a
    strongly autocorrelated AR(1) rather than per-sample noise. It never
    reaches red (>66): this is normal-only data.
    """
    phi = float(physics.extra["excursion_phi"])
    scale = float(physics.extra["excursion_scale"])

    base = np.where(running, physics.running_mean, physics.idle_mean)
    excursion = _ar1(rng, len(times), phi=phi, sigma=scale)
    jitter = np.where(running, physics.running_noise, physics.idle_noise)
    value = base + np.abs(excursion) + jitter * rng.standard_normal(len(times))
    # Hard ceiling below the red cut. Normal data must not fabricate a fault.
    return np.minimum(value, 60.0)


_MODELS = {
    "duty": _duty_signal,
    "thermal": _thermal_signal,
    "ambient": _ambient_signal,
    "wear": _wear_signal,
    "tower": _tower_signal,
}


def generate_sensor_arrays(
    spec: MachineSpec, sensor: str, horizon_seconds: float
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """One sensor's readings for one machine, after dropouts.

    Returns `(ts, value, state_code)` where `state_code` indexes STATE_NAMES
    and describes the MACHINE's duty state, not the sensor's alert band.
    """
    if sensor not in SENSORS:
        raise ValueError(
            f"no physics defined for {sensor!r}; known: {sorted(SENSORS)}"
        )
    physics = SENSORS[sensor]
    rng = np.random.default_rng([spec.seed, STREAM_ID[sensor]])

    times = timesteps(horizon_seconds)
    states = duty_state(times)
    running = states == RUNNING_CODE

    raw = _MODELS[physics.model](physics, times, running, rng)
    values = np.round(
        np.clip(raw, physics.clip_lo, physics.clip_hi), physics.quantize_decimals
    )

    keep = _dropout_mask(rng, len(times))
    return times[keep], values[keep], states[keep]
