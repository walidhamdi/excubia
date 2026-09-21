"""The multi-sensor generators: determinism, stream isolation, and sanity.

The single most important test here is `test_v3_current_is_unaffected`. Every
sensor in `sensors.py` exists only because it draws from its OWN stream; the
moment one of them perturbs `generate.py`'s generator, the CURRENT series
changes and v3's reproduction of threshold 0.7017017824875763 is gone. That is
not a regression you want to find later from a drifting number.

The per-sensor bounds are deliberately loose. They are not a claim that the
physics is right -- five of these sensors are invented and no test can make
them true. They catch the failures that are checkable: values off scale, a
sensor that never moves, a "normal-only" series that fabricates a fault.
"""

from __future__ import annotations

import numpy as np
import pytest

from excubia_ml.simulator.generate import MACHINES, generate
from excubia_ml.simulator.sensors import (
    GROUNDED,
    INVENTED,
    SENSORS,
    SPEC,
    STATE_NAMES,
    STREAM_ID,
    WEAK,
    duty_state,
    generate_sensor_arrays,
    timesteps,
)

SHORT = 4 * 3600.0
SENSOR_NAMES = sorted(SENSORS)
MACHINE = MACHINES[2]  # MA-SK-02


# --------------------------------------------------------------------------
# the one that matters
# --------------------------------------------------------------------------


def test_v3_current_is_unaffected() -> None:
    """Generating every new sensor must not move the CURRENT series.

    `bulk.generate_current_arrays` is pinned against `generate()` elsewhere;
    this asserts the new module cannot disturb either, which is what protects
    v3's threshold and artifact hash.
    """
    before = generate(SHORT)
    before_current = before.loc[before["sensor"] == "CURRENT", "value"].to_numpy()

    for spec in MACHINES:
        for sensor in SENSOR_NAMES:
            generate_sensor_arrays(spec, sensor, SHORT)

    after = generate(SHORT)
    after_current = after.loc[after["sensor"] == "CURRENT", "value"].to_numpy()
    np.testing.assert_array_equal(after_current, before_current)


def test_stream_ids_are_distinct() -> None:
    assert len(set(STREAM_ID.values())) == len(STREAM_ID)
    assert set(STREAM_ID) == set(SENSORS)


def test_every_machine_sensor_pair_is_its_own_stream() -> None:
    """24 pairs, 24 distinct series. A collision means a shared generator."""
    seen: dict[bytes, tuple[str, str]] = {}
    for spec in MACHINES:
        for sensor in SENSOR_NAMES:
            _, values, _ = generate_sensor_arrays(spec, sensor, 1800.0)
            key = values.tobytes()
            assert key not in seen, f"{spec.name}/{sensor} collides with {seen[key]}"
            seen[key] = (spec.name, sensor)


# --------------------------------------------------------------------------
# determinism
# --------------------------------------------------------------------------


@pytest.mark.parametrize("sensor", SENSOR_NAMES)
def test_same_seed_is_bit_identical(sensor) -> None:
    first = generate_sensor_arrays(MACHINE, sensor, 1800.0)
    second = generate_sensor_arrays(MACHINE, sensor, 1800.0)
    for a, b in zip(first, second):
        np.testing.assert_array_equal(a, b)


def test_unknown_sensor_raises_with_the_name() -> None:
    with pytest.raises(ValueError, match="NOT_A_SENSOR"):
        generate_sensor_arrays(MACHINE, "NOT_A_SENSOR", 600.0)


# --------------------------------------------------------------------------
# sampling contract, shared with generate.py
# --------------------------------------------------------------------------


@pytest.mark.parametrize("sensor", SENSOR_NAMES)
def test_dropouts_never_open_a_gap_over_five_seconds(sensor) -> None:
    """The invariant window acceptance depends on."""
    ts, _, _ = generate_sensor_arrays(MACHINE, sensor, SHORT)
    assert float(np.diff(ts).max()) <= 5.0


@pytest.mark.parametrize("sensor", SENSOR_NAMES)
def test_first_sample_is_always_kept(sensor) -> None:
    ts, _, _ = generate_sensor_arrays(MACHINE, sensor, SHORT)
    assert ts[0] == 0.0


@pytest.mark.parametrize("sensor", SENSOR_NAMES)
def test_dropout_rate_is_near_two_percent(sensor) -> None:
    ts, _, _ = generate_sensor_arrays(MACHINE, sensor, SHORT)
    kept = len(ts) / len(timesteps(SHORT))
    assert 0.96 < kept < 1.0


@pytest.mark.parametrize("sensor", SENSOR_NAMES)
def test_arrays_are_aligned(sensor) -> None:
    ts, values, states = generate_sensor_arrays(MACHINE, sensor, SHORT)
    assert len(ts) == len(values) == len(states)


@pytest.mark.parametrize("sensor", SENSOR_NAMES)
def test_machine_state_never_claims_peak(sensor) -> None:
    """PEAK is a CURRENT-derived label. Stamping it on humidity is a lie."""
    _, _, states = generate_sensor_arrays(MACHINE, sensor, SHORT)
    assert set(np.unique(states)) <= {0, 1, 2}
    assert len(STATE_NAMES) == 3


def test_duty_state_matches_the_generator_block_schedule() -> None:
    from excubia_ml.simulator.generate import _block_state

    times = timesteps(5000.0)
    codes = duty_state(times)
    expected = np.array([STATE_NAMES.index(_block_state(float(t))) for t in times])
    np.testing.assert_array_equal(codes, expected)


# --------------------------------------------------------------------------
# per-sensor value sanity
# --------------------------------------------------------------------------


@pytest.mark.parametrize("sensor", SENSOR_NAMES)
def test_values_stay_inside_the_declared_clip_range(sensor) -> None:
    physics = SENSORS[sensor]
    _, values, _ = generate_sensor_arrays(MACHINE, sensor, SHORT)
    assert values.min() >= physics.clip_lo
    assert values.max() <= physics.clip_hi


@pytest.mark.parametrize("sensor", SENSOR_NAMES)
def test_values_sit_on_the_declared_quantization_grid(sensor) -> None:
    physics = SENSORS[sensor]
    _, values, _ = generate_sensor_arrays(MACHINE, sensor, SHORT)
    np.testing.assert_array_equal(values, np.round(values, physics.quantize_decimals))


@pytest.mark.parametrize("sensor", SENSOR_NAMES)
def test_the_signal_actually_moves(sensor) -> None:
    """A constant series has a zero-variance baseline, and `add_features`
    silently drops every row that depends on one."""
    _, values, _ = generate_sensor_arrays(MACHINE, sensor, SHORT)
    assert float(values.std()) > 0.0


@pytest.mark.parametrize("sensor", SENSOR_NAMES)
def test_idle_is_not_a_frozen_constant(sensor) -> None:
    """Today's CURRENT-era vibration used a literal constant while idle.
    A real sensor reading a still machine still has a noise floor."""
    _, values, states = generate_sensor_arrays(MACHINE, sensor, SHORT)
    idle = values[states != 0]
    assert len(idle) > 100
    assert float(idle.std()) > 0.0


@pytest.mark.parametrize(
    "sensor", [name for name in SENSOR_NAMES if SENSORS[name].model == "duty"]
)
def test_duty_sensors_separate_running_from_idle(sensor) -> None:
    """Only for the duty-coupled model. HUMIDITY is ambient and TEMPERATURE
    has thermal mass, so neither is expected to separate.

    Separation is measured in units of the sensor's OWN noise, not as a
    percentage. A 0.2 bar sag on 6.2 bar shop air is 3% but nearly 7 sigma --
    plainly distinguishable, while a relative test would call it identical.
    """
    physics = SENSORS[sensor]
    _, values, states = generate_sensor_arrays(MACHINE, sensor, SHORT)
    running = values[states == 0].mean()
    idle = values[states != 0].mean()
    noise = max(physics.running_noise, physics.idle_noise)
    assert abs(running - idle) > 3.0 * noise


def test_vibration_matches_the_measured_reference() -> None:
    """datasets/v1 measured mean 0.199 / std 0.0335 on the running band."""
    _, values, states = generate_sensor_arrays(MACHINE, "VIBRATION", SHORT)
    running = values[states == 0]
    assert running.mean() == pytest.approx(0.199, abs=0.02)
    assert running.std() == pytest.approx(0.0335, abs=0.015)


def test_vibration_never_reaches_the_warning_band() -> None:
    """Normal-only data must not fabricate a fault. WARNING is >0.5."""
    _, values, _ = generate_sensor_arrays(MACHINE, "VIBRATION", SHORT)
    assert values.max() <= 0.5


def test_tower_never_reaches_red() -> None:
    """RED is >66 and creates a ticket. This is normal-only data."""
    _, values, _ = generate_sensor_arrays(MACHINE, "TOWER", SHORT)
    assert values.max() <= 66.0


def test_speed_is_never_negative() -> None:
    _, values, _ = generate_sensor_arrays(MACHINE, "SPEED", SHORT)
    assert values.min() >= 0.0


def test_temperature_integrates_load_rather_than_following_it() -> None:
    """The point of the thermal model: it is still moving after the duty
    cycle changed, so it does NOT separate running from idle the way a
    duty-coupled sensor does."""
    _, values, states = generate_sensor_arrays(MACHINE, "TEMPERATURE", SHORT)
    running = values[states == 0].mean()
    idle = values[states != 0].mean()
    assert abs(running - idle) < 5.0
    # ...but it is not flat either.
    assert values.max() - values.min() > 3.0


# --------------------------------------------------------------------------
# provenance
# --------------------------------------------------------------------------


@pytest.mark.parametrize("sensor", SENSOR_NAMES)
def test_every_sensor_declares_its_provenance(sensor) -> None:
    physics = SENSORS[sensor]
    assert physics.provenance in {GROUNDED, SPEC, WEAK, INVENTED}
    assert len(physics.justification) > 80, "a label without a reason is decoration"


def test_only_vibration_claims_measured_grounding() -> None:
    """If a second sensor ever claims GROUNDED, it needs a measured source to
    point at. This test is here to force that conversation."""
    grounded = [n for n, p in SENSORS.items() if p.provenance == GROUNDED]
    assert grounded == ["VIBRATION"]


def test_the_invented_five_are_labelled_as_such() -> None:
    invented = {n for n, p in SENSORS.items() if p.provenance == INVENTED}
    assert invented == {"PRESSURE", "HUMIDITY", "SPEED", "SOUND", "FORCE"}
