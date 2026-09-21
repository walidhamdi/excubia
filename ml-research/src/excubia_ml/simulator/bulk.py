"""Memory-bounded CURRENT generation for large horizons.

`generate()` builds one dict per sample per sensor and materialises the whole
list before the DataFrame exists. At the horizons needed for a million windows
(~58 simulated days) that is ~11.5M dicts, which does not fit in the RAM
available on this machine.

This module produces the same CURRENT series into preallocated numpy arrays.
It is NOT a reimplementation of the physics: it calls `_current_value`,
`_vibration_value` and the dropout rule from `generate` directly, in the same
order, against one `Generator`. That order is the whole point --

    phase A: for every timestep, one `_current_value` draw, then one
             `_vibration_value` draw IF the machine has VIBRATION and the block
             is RUNNING (idle vibration is a constant and draws nothing);
    phase B: `_apply_dropouts` per sensor, in `spec.sensors` order.

CURRENT is first in `spec.sensors` for all three machines, so its dropout draws
are the first of phase B and are reachable without materialising VIBRATION or
TOWER rows. The vibration draws of phase A still have to be made and thrown
away: skipping them shifts the stream and every subsequent value changes.

`tests/test_bulk_generator.py` pins the result against `generate()` itself.
"""

from __future__ import annotations

import numpy as np

from excubia_ml.simulator.generate import (
    CADENCE_SECONDS,
    DROPOUT_RATE,
    MAX_INTERNAL_GAP_SECONDS,
    MachineSpec,
    _apply_dropouts,  # noqa: F401  (imported so the dropout rule stays one edit away)
    _block_state,
    _current_value,
    _label_state,
    _vibration_value,
)

# int8 codes instead of 2.5M python strings. `STATE_NAMES[code]` is the label
# `generate()` would have written.
STATE_NAMES = ("RUNNING", "OFF", "STANDBY", "PEAK")
_STATE_CODES = {name: index for index, name in enumerate(STATE_NAMES)}


def timesteps(horizon_seconds: float) -> np.ndarray:
    """The same grid `_generate_machine` walks."""
    return np.arange(
        0.0, float(horizon_seconds) + CADENCE_SECONDS * 0.5, CADENCE_SECONDS
    )


def generate_current_arrays(
    spec: MachineSpec, horizon_seconds: float
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """CURRENT readings for one machine, after dropouts.

    Returns `(ts, value, state_code)`, already filtered to the kept samples --
    i.e. exactly the rows `generate()` emits for `sensor == "CURRENT"` on this
    machine, in the same order.
    """
    rng = np.random.default_rng(spec.seed)
    times = timesteps(horizon_seconds)
    count = len(times)

    values = np.empty(count, dtype=np.float64)
    states = np.empty(count, dtype=np.int8)
    has_vibration = "VIBRATION" in spec.sensors

    # Phase A. One pass, both draws, nothing stored but CURRENT.
    for index in range(count):
        t = float(times[index])
        block = _block_state(t)
        current = _current_value(t, block, rng)
        values[index] = current
        states[index] = _STATE_CODES[_label_state(block, current)]
        if has_vibration:
            # Discarded. Present only to keep the generator stream aligned.
            _vibration_value(t, block, rng)

    # Phase B, CURRENT first. `rng.random()` is the LEFT operand of the `and`
    # in `_apply_dropouts`, so it is consumed once per row after the first
    # whatever the gap test decides -- the draw count does not depend on the
    # data, only on the row count.
    keep = np.ones(count, dtype=bool)
    last_kept: float | None = None
    for index in range(count):
        t = float(times[index])
        if last_kept is not None:
            gap_if_dropped = t + CADENCE_SECONDS - last_kept
            if (
                rng.random() < DROPOUT_RATE
                and gap_if_dropped <= MAX_INTERNAL_GAP_SECONDS
            ):
                keep[index] = False
                continue
        last_kept = t

    return times[keep], values[keep], states[keep]
