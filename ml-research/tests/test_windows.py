import numpy as np
import pandas as pd
import pytest

from excubia_ml.windows import (
    EXPECTED_POINTS,
    MAX_GAP_SECONDS,
    MIN_POINTS,
    STEP_SECONDS,
    WINDOW_SECONDS,
    window_stats,
)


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


def test_constants_match_the_spec():
    assert (
        WINDOW_SECONDS,
        STEP_SECONDS,
        EXPECTED_POINTS,
        MIN_POINTS,
        MAX_GAP_SECONDS,
    ) == (
        60.0, 10.0, 30, 25, 5.0
    )


def test_schema_is_exact():
    ts, values = steady()
    stats = window_stats(series(ts=ts, values=values))
    assert list(stats.columns) == [
        "machine", "sensor", "window_start", "window_end", "n_points",
        "mean", "std", "min", "max", "range", "slope",
    ]


def test_windows_advance_by_the_step():
    ts, values = steady()
    stats = window_stats(series(ts=ts, values=values))
    starts = stats["window_start"].to_numpy()
    assert np.allclose(np.diff(starts), STEP_SECONDS)


def test_window_end_is_start_plus_window():
    ts, values = steady()
    stats = window_stats(series(ts=ts, values=values))
    assert np.allclose(stats["window_end"] - stats["window_start"], WINDOW_SECONDS)


def test_final_window_accepts_an_observed_tail_within_max_gap():
    ts = np.arange(30, dtype=float) * 2.0
    stats = window_stats(series(ts=ts, values=ts.copy()))

    assert len(stats) == 1
    assert stats.iloc[0]["window_start"] == 0.0
    assert stats.iloc[0]["n_points"] == 30


def test_last_window_can_end_after_the_final_observation():
    ts, values = steady()
    stats = window_stats(series(ts=ts, values=values))

    final_window = stats.iloc[-1]
    assert final_window["window_end"] > ts[-1]
    assert final_window["window_end"] - ts[-1] <= MAX_GAP_SECONDS


def test_windows_with_too_few_points_are_rejected():
    # 10 s spacing gives 6 points per 60 s window, well under MIN_POINTS.
    ts = np.arange(60, dtype=float) * 10.0
    stats = window_stats(series(ts=ts, values=np.full(60, 3.0)))
    assert stats.empty


def test_windows_crossing_an_internal_gap_are_rejected():
    ts = np.concatenate([np.arange(40) * 2.0, 110.0 + np.arange(80) * 2.0])
    stats = window_stats(series(ts=ts, values=np.full(len(ts), 3.0)))
    starts = set(stats["window_start"])

    # Pins acceptance when the observed tail is within MAX_GAP_SECONDS.
    assert 20.0 in starts
    # Pins rejection when the window has an unobserved tail over the limit.
    assert 30.0 not in starts
    # Pins rejection when the window has an unobserved head over the limit.
    assert 100.0 not in starts
    # Pins acceptance of the first fully observed window after a hole.
    assert 110.0 in starts


def timestamps_with_one_internal_gap(internal_gap):
    """25 points in a single 60 s window: head and tail within MAX_GAP.

    One internal interval is `internal_gap`; every other interval is smaller.
    last_start == first_ts, so window_stats considers only start=0.
    """
    n_head = 13
    n_tail = MIN_POINTS - n_head
    head = np.linspace(0.0, 6.0, n_head)
    tail = np.linspace(float(head[-1]) + internal_gap, 55.0, n_tail)
    return np.concatenate([head, tail])


def test_window_with_an_internal_gap_just_over_the_limit_is_rejected():
    ts = timestamps_with_one_internal_gap(MAX_GAP_SECONDS + 0.01)
    assert len(ts) >= MIN_POINTS
    assert float(ts[0] - 0.0) <= MAX_GAP_SECONDS
    assert float(WINDOW_SECONDS - ts[-1]) <= MAX_GAP_SECONDS
    assert np.diff(ts).max() == pytest.approx(MAX_GAP_SECONDS + 0.01)

    stats = window_stats(series(ts=ts, values=np.full(len(ts), 3.0)))
    assert stats.empty


def test_window_with_an_internal_gap_just_under_the_limit_is_accepted():
    ts = timestamps_with_one_internal_gap(MAX_GAP_SECONDS - 0.01)
    assert len(ts) >= MIN_POINTS
    assert float(ts[0] - 0.0) <= MAX_GAP_SECONDS
    assert float(WINDOW_SECONDS - ts[-1]) <= MAX_GAP_SECONDS
    assert np.diff(ts).max() == pytest.approx(MAX_GAP_SECONDS - 0.01)

    stats = window_stats(series(ts=ts, values=np.full(len(ts), 3.0)))
    assert len(stats) == 1
    assert int(stats.iloc[0]["n_points"]) == len(ts)


def test_no_interpolation_n_points_counts_real_observations_only():
    spacings = np.resize(np.array([1.0, 1.0, 2.0, 3.0, 4.0]), 140)
    ts = np.concatenate(([0.0], np.cumsum(spacings)))
    values = np.full(len(ts), 3.0)
    stats = window_stats(series(ts=ts, values=values))

    assert not stats.empty
    for row in stats.itertuples(index=False):
        expected = np.count_nonzero((ts >= row.window_start) & (ts < row.window_end))
        assert row.n_points == expected


def test_statistics_are_correct_on_a_known_ramp():
    # 1 A/s ramp sampled every 2 s: slope must be 1.0, range 58.0.
    ts = np.arange(60, dtype=float) * 2.0
    stats = window_stats(series(ts=ts, values=ts.copy()))
    first = stats.iloc[0]
    assert first["slope"] == pytest.approx(1.0)
    assert first["min"] == pytest.approx(0.0)
    assert first["max"] == pytest.approx(58.0)
    assert first["range"] == pytest.approx(58.0)
    assert first["mean"] == pytest.approx(29.0)
    assert first["std"] == pytest.approx(17.6068, rel=1e-4)


def test_slope_uses_real_timestamps_not_row_index():
    values = np.arange(120, dtype=float)
    dense = window_stats(series(ts=np.arange(120, dtype=float), values=values))
    sparse = window_stats(series(ts=np.arange(120, dtype=float) * 2.0, values=values))
    assert dense.iloc[0]["slope"] == pytest.approx(1.0)
    assert sparse.iloc[0]["slope"] == pytest.approx(0.5)


def test_windows_never_span_two_machines():
    ts, values = steady()
    frame = pd.concat(
        [
            series(machine="MA-SK-01", ts=ts, values=values),
            series(machine="MA-SK-02", ts=ts, values=values + 10.0),
        ],
        ignore_index=True,
    )
    stats = window_stats(frame)
    assert set(stats["machine"]) == {"MA-SK-01", "MA-SK-02"}
    for machine, group in stats.groupby("machine"):
        expected = 3.0 if machine == "MA-SK-01" else 13.0
        assert group["mean"].to_numpy() == pytest.approx(expected)


def test_non_finite_timestamps_are_excluded():
    ts = np.append(np.arange(30, dtype=float) * 2.0, np.inf)
    values = np.append(ts[:-1], 999.0)

    stats = window_stats(series(ts=ts, values=values))

    assert len(stats) == 1
    assert stats.iloc[0]["n_points"] == 30
    assert stats.iloc[0]["max"] == pytest.approx(58.0)


def test_tower_rows_are_dropped_because_they_have_no_magnitude():
    ts, values = steady()
    frame = pd.concat(
        [
            series(ts=ts, values=values),
            series(sensor="TOWER", ts=ts, values=np.full(len(ts), np.nan)),
        ],
        ignore_index=True,
    )
    stats = window_stats(frame)
    assert set(stats["sensor"]) == {"CURRENT"}
