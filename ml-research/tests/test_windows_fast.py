"""`window_stats_fast` must agree with `window_stats`, and the gap is documented.

Five of the six statistics are required to be bit-identical. `slope` is not and
cannot be: the reference runs `np.polyfit` (LAPACK SVD) and the fast path uses
cov(t,v)/var(t). The tolerance below is the honest size of that gap, not a
convenience.

The acceptance rules are the part where a naive vectorization goes wrong, so
every rejection fixture from `test_windows.py` is replayed through the fast
path here.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from excubia_ml.simulator.generate import MACHINES, generate
from excubia_ml.windows import MAX_GAP_SECONDS, MIN_POINTS, WINDOW_SECONDS, window_stats
from excubia_ml.windows_fast import window_stats_fast, window_stats_series

SHORT = 4 * 3600.0
EXACT = ("mean", "std", "min", "max", "range")


def series(machine="MA-SK-01", sensor="CURRENT", ts=None, values=None):
    return pd.DataFrame(
        {
            "machine": machine,
            "sensor": sensor,
            "ts": ts,
            "created_at": "2026-08-06 13:26:58.59",
            "state": "RUNNING",
            "value": values,
        }
    )


def steady(n=120, dt=2.0, level=3.0):
    ts = np.arange(n, dtype=float) * dt
    return ts, np.full(n, level)


def timestamps_with_one_internal_gap(internal_gap):
    n_head = 13
    n_tail = MIN_POINTS - n_head
    head = np.linspace(0.0, 6.0, n_head)
    tail = np.linspace(float(head[-1]) + internal_gap, 55.0, n_tail)
    return np.concatenate([head, tail])


@pytest.fixture(scope="module")
def simulated():
    frame = generate(SHORT)
    return frame.loc[frame["sensor"] == "CURRENT"].copy()


# --------------------------------------------------------------------------
# parity on real simulator output
# --------------------------------------------------------------------------


def test_same_windows_are_accepted(simulated) -> None:
    reference = window_stats(simulated)
    fast = window_stats_fast(simulated)
    assert len(fast) == len(reference)
    np.testing.assert_array_equal(
        fast["window_start"].to_numpy(), reference["window_start"].to_numpy()
    )
    np.testing.assert_array_equal(
        fast["machine"].to_numpy(), reference["machine"].to_numpy()
    )
    np.testing.assert_array_equal(
        fast["n_points"].to_numpy(), reference["n_points"].to_numpy()
    )


@pytest.mark.parametrize("column", EXACT)
def test_statistics_are_bit_identical(simulated, column) -> None:
    """Zero-padding a sum is exact; these must not drift by even one ULP."""
    reference = window_stats(simulated)
    fast = window_stats_fast(simulated)
    np.testing.assert_array_equal(
        fast[column].to_numpy(), reference[column].to_numpy()
    )


def test_slope_agrees_to_floating_point_noise(simulated) -> None:
    reference = window_stats(simulated)["slope"].to_numpy()
    fast = window_stats_fast(simulated)["slope"].to_numpy()
    scale = np.maximum(np.abs(reference), 1e-9)
    assert float(np.max(np.abs(fast - reference) / scale)) < 1e-9


def test_schema_and_order_match(simulated) -> None:
    reference = window_stats(simulated)
    fast = window_stats_fast(simulated)
    assert list(fast.columns) == list(reference.columns)


def test_batch_size_does_not_change_the_result(simulated) -> None:
    whole = window_stats_fast(simulated)
    split = window_stats_fast(simulated, batch=97)
    pd.testing.assert_frame_equal(whole, split)


# --------------------------------------------------------------------------
# the acceptance rules, replayed from test_windows.py
# --------------------------------------------------------------------------


def test_too_few_points_are_rejected() -> None:
    ts = np.arange(60, dtype=float) * 10.0
    assert window_stats_fast(series(ts=ts, values=np.full(60, 3.0))).empty


def test_internal_gap_just_over_the_limit_is_rejected() -> None:
    ts = timestamps_with_one_internal_gap(MAX_GAP_SECONDS + 0.01)
    assert window_stats_fast(series(ts=ts, values=np.full(len(ts), 3.0))).empty


def test_internal_gap_just_under_the_limit_is_accepted() -> None:
    ts = timestamps_with_one_internal_gap(MAX_GAP_SECONDS - 0.01)
    stats = window_stats_fast(series(ts=ts, values=np.full(len(ts), 3.0)))
    assert len(stats) == 1
    assert int(stats.iloc[0]["n_points"]) == len(ts)


def test_head_and_tail_gaps_match_the_reference() -> None:
    ts = np.concatenate([np.arange(40) * 2.0, 110.0 + np.arange(80) * 2.0])
    frame = series(ts=ts, values=np.full(len(ts), 3.0))
    starts = set(window_stats_fast(frame)["window_start"])
    assert starts == set(window_stats(frame)["window_start"])
    assert 20.0 in starts
    assert 30.0 not in starts
    assert 100.0 not in starts
    assert 110.0 in starts


def test_statistics_are_correct_on_a_known_ramp() -> None:
    """Mirrors `test_windows.py::test_statistics_are_correct_on_a_known_ramp`."""
    ts = np.arange(30, dtype=float) * 2.0
    values = 1.0 + 0.5 * ts
    stats = window_stats_series(ts, values, machine="M")
    row = stats.iloc[0]
    assert row["mean"] == pytest.approx(values.mean())
    assert row["min"] == pytest.approx(values.min())
    assert row["max"] == pytest.approx(values.max())
    assert row["range"] == pytest.approx(values.max() - values.min())
    assert row["slope"] == pytest.approx(0.5)


def test_slope_uses_real_timestamps_not_row_index() -> None:
    ts = np.arange(30, dtype=float) * 2.0
    values = 1.0 + 0.5 * ts
    row = window_stats_series(ts, values, machine="M").iloc[0]
    # 0.25 would be the answer if row index were used in place of elapsed time.
    assert row["slope"] == pytest.approx(0.5)
    assert row["slope"] != pytest.approx(0.25)


def test_windows_never_span_two_machines() -> None:
    ts, values = steady()
    both = pd.concat(
        [series(machine="A", ts=ts, values=values), series(machine="B", ts=ts, values=values)],
        ignore_index=True,
    )
    stats = window_stats_fast(both)
    assert set(stats["machine"]) == {"A", "B"}
    assert (stats["n_points"] <= len(ts)).all()


def test_non_finite_rows_are_excluded() -> None:
    ts, values = steady()
    values = values.copy()
    values[5] = np.nan
    frame = series(ts=ts, values=values)
    pd.testing.assert_frame_equal(window_stats_fast(frame), window_stats(frame))


def test_tower_rows_are_dropped_because_they_have_no_magnitude() -> None:
    ts, _ = steady()
    frame = series(sensor="TOWER", ts=ts, values=np.full(len(ts), np.nan))
    assert window_stats_fast(frame).empty


@pytest.mark.parametrize("spec", MACHINES, ids=[s.name for s in MACHINES])
def test_window_end_is_start_plus_window(spec, simulated) -> None:
    stats = window_stats_fast(simulated.loc[simulated["machine"] == spec.name])
    assert (
        stats["window_end"].to_numpy() - stats["window_start"].to_numpy()
        == WINDOW_SECONDS
    ).all()
