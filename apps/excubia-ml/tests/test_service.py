"""Sidecar scoring contract — same Isolation Forest as the notebook."""

import pytest

from service.app import ScoreRequest, score
from service.scoring import OVERCURRENT_LAB, detector


@pytest.fixture(scope="module")
def loaded_detector():
    if not detector.ready():
        detector.load()
    return detector


def test_healthy_window_stays_below_threshold(loaded_detector):
    body = ScoreRequest(
        mean=3.28,
        std=0.61,
        min=2.4,
        max=4.1,
        range=1.7,
        slope=0.0,
        deviation=0.04,
        delta_lag1=0.05,
    )
    data = score(body)
    assert data.anomaly_score < data.threshold
    assert data.alert is False
    assert data.feature_columns == [
        "mean",
        "std",
        "min",
        "max",
        "range",
        "slope",
        "deviation",
        "delta_lag1",
    ]


def test_overcurrent_lab_flags(loaded_detector):
    result = loaded_detector.score_features(OVERCURRENT_LAB)
    assert result["alert"] is True
    assert result["anomaly_score"] >= result["threshold"]


def test_playback_is_held_out_machine(loaded_detector):
    assert len(loaded_detector.eval_playback) > 100
    assert loaded_detector.eval_playback[0].keys() >= {"hours", "mean", "score", "alert"}
