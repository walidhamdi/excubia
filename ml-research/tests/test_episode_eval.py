"""The episode metric definitions, pinned.

These are the numbers that go on a slide, so the definitions behind them are
tested against hand-built cases rather than trusted. The expensive parts
(generation, scoring) are not exercised here -- only the arithmetic that turns
alerts into a recall figure.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

# `demo_pipeline` est sur le chemin via `pythonpath` dans pyproject.toml.
# Avant, ce fichier l'y mettait lui-meme par `sys.path.insert` — ce qui
# marchait depuis pytest et nulle part ailleurs.
from episode_eval import (
    EPISODES_PER_FAULT,
    FAULTS,
    RUNNING_CODES,
    alert_clusters,
    choose_anchors,
    episode_metrics,
    flatline_hits,
    inject,
)
from excubia_ml.simulator.bulk import STATE_NAMES  # noqa: E402
from excubia_ml.windows import WINDOW_SECONDS  # noqa: E402


def frame_for(starts):
    starts = np.asarray(starts, dtype=float)
    return pd.DataFrame({"window_start": starts, "window_end": starts + WINDOW_SECONDS})


# --------------------------------------------------------------------------
# clustering
# --------------------------------------------------------------------------


def test_no_alerts_is_no_clusters():
    assert alert_clusters(np.array([])) == 0


def test_overlapping_windows_are_one_event():
    """60 s windows at a 10 s step: six alerts, one underlying event."""
    assert alert_clusters(np.array([0.0, 10.0, 20.0, 30.0, 40.0, 50.0])) == 1


def test_separated_alerts_are_separate_events():
    assert alert_clusters(np.array([0.0, 10.0, 5000.0, 5010.0])) == 2


def test_exactly_touching_windows_do_not_merge():
    # window [0,60) and [60,120) share no instant, so they are two events.
    assert alert_clusters(np.array([0.0, 60.0])) == 1
    assert alert_clusters(np.array([0.0, 60.01])) == 2


# --------------------------------------------------------------------------
# episode recall and latency
# --------------------------------------------------------------------------


def test_one_alerting_window_detects_the_episode():
    frame = frame_for([0.0, 10.0, 20.0])
    scores = np.array([0.0, 1.0, 0.0])
    out = episode_metrics(frame, scores, 0.5, np.array([15.0]), 50.0)
    assert out["detected"] == 1
    assert out["episode_recall"] == 1.0


def test_no_alerting_window_is_a_miss_not_an_error():
    frame = frame_for([0.0, 10.0, 20.0])
    scores = np.zeros(3)
    out = episode_metrics(frame, scores, 0.5, np.array([15.0]), 50.0)
    assert out["detected"] == 0
    assert out["episode_recall"] == 0.0
    assert out["median_latency_s"] is None


def test_an_alert_outside_the_episode_does_not_count():
    """The decisive case: a false alarm elsewhere must not score as a catch."""
    frame = frame_for([0.0, 10_000.0])
    scores = np.array([0.0, 1.0])
    out = episode_metrics(frame, scores, 0.5, np.array([15.0]), 50.0)
    assert out["detected"] == 0


def test_overlap_is_half_open_on_both_sides():
    # Episode [100, 150). Window [40,100) ends exactly at the start -> no overlap.
    out = episode_metrics(frame_for([40.0]), np.array([1.0]), 0.5, np.array([100.0]), 50.0)
    assert out["detected"] == 0
    # Window [150,210) starts exactly at the end -> no overlap.
    out = episode_metrics(frame_for([150.0]), np.array([1.0]), 0.5, np.array([100.0]), 50.0)
    assert out["detected"] == 0
    # Window [90,150) genuinely overlaps.
    out = episode_metrics(frame_for([90.0]), np.array([1.0]), 0.5, np.array([100.0]), 50.0)
    assert out["detected"] == 1


def test_latency_is_measured_to_the_end_of_the_first_alerting_window():
    """When an operator would know, not when the fault started."""
    frame = frame_for([0.0, 10.0, 20.0])
    scores = np.array([0.0, 0.0, 1.0])
    out = episode_metrics(frame, scores, 0.5, np.array([15.0]), 50.0)
    # window [20,80) is the first alert -> 80 - 15 = 65
    assert out["median_latency_s"] == 65.0


def test_recall_counts_episodes_not_windows():
    """Two episodes, one with five alerting windows, one with none -> 50%."""
    frame = frame_for([0.0, 10.0, 20.0, 30.0, 40.0, 100_000.0])
    scores = np.array([1.0, 1.0, 1.0, 1.0, 1.0, 0.0])
    out = episode_metrics(frame, scores, 0.5, np.array([15.0, 100_010.0]), 50.0)
    assert out["detected"] == 1
    assert out["episode_recall"] == 0.5
    assert out["alerting_windows"] == 5


# --------------------------------------------------------------------------
# anchors
# --------------------------------------------------------------------------


def synthetic_series(duration=200_000.0):
    ts = np.arange(0.0, duration, 2.0)
    running = np.full(len(ts), STATE_NAMES.index("RUNNING"), dtype=np.int8)
    # punch in idle blocks so "starts while running" is a real constraint
    idle = (ts % 1660.0) >= 1400.0
    running[idle] = STATE_NAMES.index("OFF")
    return ts, running


def test_anchors_start_while_the_machine_is_running():
    ts, states = synthetic_series()
    rng = np.random.default_rng(1)
    anchors = choose_anchors(ts, states, 20, 50.0, rng)
    for a in anchors:
        assert states[int(np.searchsorted(ts, a))] in RUNNING_CODES


def test_anchors_never_overlap():
    ts, states = synthetic_series()
    rng = np.random.default_rng(1)
    anchors = np.sort(choose_anchors(ts, states, 20, 50.0, rng))
    assert (np.diff(anchors) > 50.0).all()


def test_anchor_selection_is_seeded():
    ts, states = synthetic_series()
    a = choose_anchors(ts, states, 10, 50.0, np.random.default_rng(7))
    b = choose_anchors(ts, states, 10, 50.0, np.random.default_rng(7))
    np.testing.assert_array_equal(a, b)


def test_too_short_a_horizon_raises_rather_than_crowding_episodes():
    ts, states = synthetic_series(duration=10_000.0)
    with pytest.raises(ValueError, match="horizon too short"):
        choose_anchors(ts, states, EPISODES_PER_FAULT, 7200.0, np.random.default_rng(1))


# --------------------------------------------------------------------------
# injection + flatline rule
# --------------------------------------------------------------------------


def test_step_injection_is_bounded_to_the_episode():
    ts = np.arange(0.0, 200.0, 2.0)
    values = np.full(len(ts), 3.3)
    out = inject(values, ts, np.array([100.0]), FAULTS["OverCurrent (step 12 A, 50 s)"])
    assert (out[(ts >= 100.0) & (ts < 150.0)] == 12.0).all()
    assert (out[ts < 100.0] == 3.3).all()
    assert (out[ts >= 150.0] == 3.3).all()


def test_stuck_injection_flattens_the_signal():
    ts = np.arange(0.0, 400.0, 2.0)
    values = 3.2 + 0.85 * np.sin(ts)
    out = inject(values, ts, np.array([100.0]), FAULTS["SensorFailure (stuck 3.5 A, 120 s)"])
    window = out[(ts >= 100.0) & (ts < 220.0)]
    assert window.std() == 0.0
    assert (window == 3.5).all()


def test_ramp_injection_grows_from_zero():
    ts = np.arange(0.0, 8000.0, 2.0)
    values = np.full(len(ts), 3.0)
    out = inject(values, ts, np.array([0.0]), FAULTS["BearingWear (ramp +2.5 A, 2 h)"])
    assert out[0] == pytest.approx(3.0)
    assert out[np.searchsorted(ts, 7198.0)] == pytest.approx(3.0 + 2.5, abs=0.01)


def test_flatline_rule_ignores_idle_windows():
    """`mean > 1.0` is what stops the rule firing on every OFF block.

    An idle window is also flat. Without the magnitude term the rule would
    alert on normal shutdowns constantly.
    """
    frame = pd.DataFrame({"mean": [0.05, 3.5, 3.5], "std": [0.001, 0.001, 0.9]})
    np.testing.assert_array_equal(flatline_hits(frame), [False, True, False])
