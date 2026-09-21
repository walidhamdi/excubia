"""`bulk.generate_current_arrays` must equal `generate()`'s CURRENT rows exactly.

This is the gate the whole v3 dataset rests on. The bulk path exists only to
avoid materialising dicts; the instant it produces a different number, every
downstream figure is measuring a different simulator than the one the v2 model
and the committed golden vectors came from.
"""

from __future__ import annotations

import numpy as np
import pytest

from excubia_ml.simulator.bulk import (
    STATE_NAMES,
    generate_current_arrays,
    timesteps,
)
from excubia_ml.simulator.generate import MACHINES, generate

SHORT = 4 * 3600.0


@pytest.fixture(scope="module")
def reference() -> "dict":
    frame = generate(SHORT)
    current = frame.loc[frame["sensor"] == "CURRENT"]
    return {
        name: current.loc[current["machine"] == name].sort_values("ts")
        for name in (spec.name for spec in MACHINES)
    }


@pytest.mark.parametrize("spec", MACHINES, ids=[spec.name for spec in MACHINES])
def test_timestamps_match_generate(spec, reference) -> None:
    ts, _, _ = generate_current_arrays(spec, SHORT)
    expected = reference[spec.name]["ts"].to_numpy(dtype=float)
    assert ts.shape == expected.shape
    np.testing.assert_array_equal(ts, expected)


@pytest.mark.parametrize("spec", MACHINES, ids=[spec.name for spec in MACHINES])
def test_values_are_bit_identical(spec, reference) -> None:
    """Not `allclose`. A single ULP means a different RNG stream."""
    _, values, _ = generate_current_arrays(spec, SHORT)
    expected = reference[spec.name]["value"].to_numpy(dtype=float)
    np.testing.assert_array_equal(values, expected)


@pytest.mark.parametrize("spec", MACHINES, ids=[spec.name for spec in MACHINES])
def test_state_labels_match(spec, reference) -> None:
    _, _, codes = generate_current_arrays(spec, SHORT)
    labels = np.array([STATE_NAMES[code] for code in codes], dtype=object)
    expected = reference[spec.name]["state"].to_numpy()
    np.testing.assert_array_equal(labels, expected)


def test_vibration_draws_are_not_optional() -> None:
    """The discarded VIBRATION draws are load-bearing.

    KO-WH-01 has no VIBRATION and MA-SK-01 does. If the vibration draws were
    skipped, a three-sensor machine would produce the same CURRENT series as a
    one-sensor machine with the same seed. Pinning the difference here means a
    future 'optimisation' that drops them fails loudly rather than silently
    regenerating the dataset.
    """
    one_sensor = next(s for s in MACHINES if s.sensors == ("CURRENT",))
    three_sensor = next(s for s in MACHINES if "VIBRATION" in s.sensors)

    probe = type(one_sensor)(
        name="PROBE", seed=three_sensor.seed, sensors=("CURRENT",)
    )
    _, with_vibration, _ = generate_current_arrays(three_sensor, SHORT)
    _, without_vibration, _ = generate_current_arrays(probe, SHORT)

    assert not np.array_equal(with_vibration, without_vibration)


def test_dropouts_never_open_a_gap_over_five_seconds() -> None:
    """The invariant `window_stats` acceptance depends on."""
    for spec in MACHINES:
        ts, _, _ = generate_current_arrays(spec, SHORT)
        assert float(np.diff(ts).max()) <= 5.0


def test_first_sample_is_always_kept() -> None:
    for spec in MACHINES:
        ts, _, _ = generate_current_arrays(spec, SHORT)
        assert ts[0] == 0.0


def test_timesteps_grid_matches_the_generator() -> None:
    grid = timesteps(SHORT)
    assert grid[0] == 0.0
    assert grid[-1] == SHORT
    np.testing.assert_array_equal(np.diff(grid), np.full(len(grid) - 1, 2.0))
