"""Guard the committed fixture against the Python side drifting away from it.

The same file is read by `apps/excubia-server/src/ml/window-features.spec.ts`.
If a refactor in `excubia_ml.windows` changes what the pipeline produces, this
fails here first — before the TypeScript side is blamed for a mismatch it did
not cause.

Regenerate with:
    PYTHONPATH=<repo>/ml-research/src python tools/emit_golden_vectors.py
"""

import json
import math
from pathlib import Path

import pytest

from service.scoring import OVERCURRENT_LAB, active_model_dir, detector

FIXTURE = active_model_dir() / "golden_vectors.json"

# `slope` gets a looser bound than everything else, and the reason is measured,
# not assumed: rebuilding dataset v2 under a different NumPy reproduced every
# column bit-for-bit EXCEPT slope, which moved by 1.388e-16 — one ULP.
# `np.polyfit` degree 1 goes through an lstsq on a column-scaled Vandermonde;
# the closed form is algebraically identical and not bitwise so.
#
# Do NOT loosen the others to match. A single 1e-6 blanket would hide a real
# bug in `mean` behind a known numerical quirk in `slope`.
SLOPE_ABS_TOL = 1e-9
STRICT_REL_TOL = 1e-12


@pytest.fixture(scope="module")
def fixture() -> dict:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def loaded():
    if not detector.ready():
        detector.load()
    return detector


def _close(name: str, got: float, want: float) -> bool:
    if name == "slope":
        return math.isclose(got, want, abs_tol=SLOPE_ABS_TOL)
    return math.isclose(got, want, rel_tol=STRICT_REL_TOL, abs_tol=1e-15)


def test_fixture_covers_every_accept_boundary(fixture):
    """Each rule in `windows._accepted` is `>` strict. Both sides of each."""
    ids = {c["id"] for c in fixture["cases"]}
    assert {
        "gap-exactly-5s-accepted",
        "gap-5001ms-rejected",
        "24-points-rejected",
        "leading-edge-exactly-5s-accepted",
        "leading-edge-5001ms-rejected",
        "trailing-edge-exactly-5s-accepted",
        "sample-exactly-at-window-end-belongs-to-next",
        "first-window-of-a-series",
    } <= ids


@pytest.mark.parametrize(
    "case_id,expected_windows",
    [
        ("gap-exactly-5s-accepted", 1),
        ("gap-5001ms-rejected", 0),
        ("24-points-rejected", 0),
        ("leading-edge-exactly-5s-accepted", 1),
        ("leading-edge-5001ms-rejected", 0),
        ("trailing-edge-exactly-5s-accepted", 1),
    ],
)
def test_boundary_cases_accept_or_reject_as_named(fixture, case_id, expected_windows):
    case = next(c for c in fixture["cases"] if c["id"] == case_id)
    assert len(case["accepted_windows"]) == expected_windows, case["note"]


def test_the_interval_is_half_open(fixture):
    """A sample landing exactly on `start + 60` belongs to the NEXT window."""
    case = next(
        c
        for c in fixture["cases"]
        if c["id"] == "sample-exactly-at-window-end-belongs-to-next"
    )
    first = case["accepted_windows"][0]
    assert first["window_start"] == 0.0
    assert first["window_end"] == 60.0
    ts_in_window = [t for t in case["input"]["ts"] if 0.0 <= t < 60.0]
    assert first["n_points"] == len(ts_in_window)
    assert 60.0 in case["input"]["ts"]


def test_first_window_of_a_series_is_not_scored(fixture):
    """No lag-1 predecessor means no `delta_lag1`, and no score — not a zero."""
    case = next(c for c in fixture["cases"] if c["id"] == "first-window-of-a-series")
    assert case["input"]["previous_window_mean"] is None
    assert all(w["features"] is None for w in case["accepted_windows"])


def test_fixture_still_matches_the_live_pipeline(fixture):
    """Replay every case through the real windower and compare, field by field."""
    pytest.importorskip("pandas")
    import sys

    research = Path(__file__).resolve().parents[3] / "ml-research" / "src"
    if not research.is_dir():
        pytest.skip(f"research slice not present at {research}")
    sys.path.insert(0, str(research))

    import numpy as np
    import pandas as pd
    from excubia_ml.windows import window_stats

    for case in fixture["cases"]:
        ts = np.asarray(case["input"]["ts"], dtype=float)
        values = np.asarray(case["input"]["values"], dtype=float)
        frame = pd.DataFrame(
            {
                "machine": "GOLDEN",
                "sensor": "CURRENT",
                "ts": ts,
                "created_at": ts,
                "state": "RUNNING",
                "value": values,
            }
        )
        rows = window_stats(frame)
        recorded = case["accepted_windows"]
        assert len(rows) == len(recorded), f"{case['id']}: window count moved"

        for row, want in zip(rows.itertuples(index=False), recorded):
            assert row.window_start == want["window_start"], case["id"]
            assert int(row.n_points) == want["n_points"], case["id"]
            for name, expected in want["stats"].items():
                got = float(getattr(row, name))
                assert _close(name, got, expected), (
                    f"{case['id']}.{name}: {got!r} != {expected!r}"
                )


def test_overcurrent_lab_literal_matches_the_fixture(fixture):
    """The constant in `scoring.py` cannot drift from the pipeline that made it."""
    assert OVERCURRENT_LAB == fixture["overcurrent_lab"]


def test_overcurrent_lab_actually_alerts(loaded):
    """A hand-built vector does not.

    A made-up 12 A plateau scores 0.636 and never crosses — at 10, 12 or 14 A
    alike, because outside the training envelope every tree isolates the point
    at the same depth and the score saturates. Only a window carrying the real
    std / range / delta_lag1 of a transition trips the detector, which is why
    this constant comes out of an injection and not out of someone's head.
    """
    result = loaded.score_features(OVERCURRENT_LAB)
    assert result["alert"] is True
    assert result["anomaly_score"] >= result["threshold"]


def test_the_stuck_sensor_blind_spot_is_pinned(fixture, loaded):
    """Measured 0/17. Pinned so it stays visible instead of being 'fixed'.

    Catching this fault with the forest would need roughly a 9% false-alarm
    rate. The right answer is a two-line rule next to `classifyCurrent`, not a
    lower threshold — so this assertion protects the threshold from being
    quietly lowered to make the symptom go away.
    """
    case = next(c for c in fixture["cases"] if c["id"] == "stuck-sensor-not-detected")
    window = case["accepted_windows"][0]
    assert window["stats"]["std"] < 0.01
    assert window["stats"]["range"] == 0.0
    assert loaded.score_features(window["features"])["alert"] is False


def test_idle_and_healthy_windows_do_not_alert(fixture, loaded):
    for case_id in ("steady-30-points", "idle-window"):
        case = next(c for c in fixture["cases"] if c["id"] == case_id)
        for window in case["accepted_windows"]:
            if window["features"]:
                assert loaded.score_features(window["features"])["alert"] is False
