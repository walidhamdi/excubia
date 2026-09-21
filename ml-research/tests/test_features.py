import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

import excubia_ml.features as features_module
from excubia_ml.features import (
    FEATURE_COLUMNS,
    FORBIDDEN_COLUMNS,
    add_features,
    feature_matrix,
    fit_baseline,
    load_baseline,
    save_baseline,
)


def stats(machine="MA-SK-01", sensor="CURRENT", means=(3.0, 3.5, 4.0)):
    n = len(means)
    return pd.DataFrame(
        {
            "machine": machine,
            "sensor": sensor,
            "window_start": np.arange(n, dtype=float) * 10.0,
            "window_end": np.arange(n, dtype=float) * 10.0 + 60.0,
            "n_points": 30,
            "mean": list(means),
            "std": 0.1,
            "min": [m - 0.2 for m in means],
            "max": [m + 0.2 for m in means],
            "range": 0.4,
            "slope": 0.0,
        }
    )


def test_feature_columns_are_exactly_the_eight_in_order():
    assert FEATURE_COLUMNS == (
        "mean", "std", "min", "max", "range", "slope", "deviation", "delta_lag1"
    )


def test_forbidden_columns_are_the_metadata_ones():
    assert FORBIDDEN_COLUMNS == ("window_start", "window_end", "n_points")


def test_feature_and_forbidden_lists_are_disjoint():
    assert not set(FEATURE_COLUMNS) & set(FORBIDDEN_COLUMNS)


def test_baseline_is_keyed_by_machine_and_sensor():
    baseline = fit_baseline(stats(), machines=["MA-SK-01"])
    assert list(baseline) == ["MA-SK-01|CURRENT"]
    assert baseline["MA-SK-01|CURRENT"]["mean"] == pytest.approx(3.5)


def test_baseline_ignores_machines_not_named():
    frame = pd.concat([stats(), stats(machine="MA-SK-02")], ignore_index=True)
    baseline = fit_baseline(frame, machines=["MA-SK-01"])
    assert list(baseline) == ["MA-SK-01|CURRENT"]


def test_baseline_roundtrips_byte_identically(tmp_path: Path):
    baseline = fit_baseline(stats(), machines=["MA-SK-01"])
    first, second = tmp_path / "a.json", tmp_path / "b.json"
    save_baseline(baseline, first)
    save_baseline(load_baseline(first), second)
    assert first.read_bytes() == second.read_bytes()


def test_deviation_is_z_scored_against_the_frozen_baseline():
    frame = stats()
    baseline = {"MA-SK-01|CURRENT": {"mean": 3.0, "std": 0.5}}
    featured = add_features(frame, baseline)
    # The first row is dropped (no delta_lag1), so means are 3.5 and 4.0.
    assert featured["deviation"].tolist() == pytest.approx([1.0, 2.0])


def test_deviation_is_not_recomputed_from_the_input():
    # A baseline deliberately far from the data must still be the one used.
    baseline = {"MA-SK-01|CURRENT": {"mean": 0.0, "std": 1.0}}
    featured = add_features(stats(), baseline)
    assert featured["deviation"].tolist() == pytest.approx([3.5, 4.0])


def test_delta_lag1_is_the_difference_of_consecutive_window_means():
    baseline = {"MA-SK-01|CURRENT": {"mean": 3.0, "std": 1.0}}
    featured = add_features(stats(), baseline)
    assert featured["delta_lag1"].tolist() == pytest.approx([0.5, 0.5])


def test_non_finite_deviation_is_dropped_without_relinking_lag():
    frame = stats(means=(0.0, 1.0, 1e308, 2.0))
    baseline = {"MA-SK-01|CURRENT": {"mean": 0.0, "std": 1e-10}}

    featured = add_features(frame, baseline)

    assert featured["mean"].tolist() == [1.0, 2.0]
    assert np.isfinite(featured[["deviation", "delta_lag1"]].to_numpy()).all()
    assert featured["delta_lag1"].tolist() == pytest.approx([1.0, 2.0 - 1e308])


def test_first_window_of_each_series_is_dropped():
    baseline = {"MA-SK-01|CURRENT": {"mean": 3.0, "std": 1.0}}
    featured = add_features(stats(), baseline)
    assert len(featured) == 2


def test_delta_lag1_never_crosses_a_machine_boundary():
    frame = pd.concat(
        [stats(means=(3.0, 3.1)), stats(machine="MA-SK-02", means=(90.0, 90.1))],
        ignore_index=True,
    )
    baseline = {
        "MA-SK-01|CURRENT": {"mean": 3.0, "std": 1.0},
        "MA-SK-02|CURRENT": {"mean": 90.0, "std": 1.0},
    }
    featured = add_features(frame, baseline)
    # One surviving row per machine, neither showing the 87 A jump between them.
    assert featured["delta_lag1"].abs().max() < 1.0


def test_delta_lag1_never_crosses_a_sensor_boundary():
    frame = pd.concat(
        [stats(means=(3.0, 3.1)), stats(sensor="VIBRATION", means=(0.2, 0.21))],
        ignore_index=True,
    )
    baseline = {
        "MA-SK-01|CURRENT": {"mean": 3.0, "std": 1.0},
        "MA-SK-01|VIBRATION": {"mean": 0.2, "std": 1.0},
    }
    featured = add_features(frame, baseline)
    assert featured["delta_lag1"].abs().max() < 1.0


def test_rows_without_a_baseline_entry_are_dropped():
    featured = add_features(stats(), baseline={})
    assert featured.empty


def test_rows_with_a_zero_variance_baseline_are_dropped():
    # A zero std cannot produce a z-score; the rows must go, not become inf.
    baseline = {"MA-SK-01|CURRENT": {"mean": 3.0, "std": 0.0}}
    assert add_features(stats(), baseline).empty


def test_feature_matrix_returns_the_eight_columns_in_order():
    baseline = {"MA-SK-01|CURRENT": {"mean": 3.0, "std": 1.0}}
    featured = add_features(stats(), baseline)
    matrix = feature_matrix(featured)
    assert matrix.shape == (2, 8)
    np.testing.assert_allclose(
        matrix, featured[list(FEATURE_COLUMNS)].to_numpy(dtype=float)
    )


def test_feature_matrix_ignores_metadata_columns_present_in_the_frame():
    # add_features keeps window_start/window_end/n_points for joining and
    # reporting. feature_matrix must never let them into the matrix.
    baseline = {"MA-SK-01|CURRENT": {"mean": 3.0, "std": 1.0}}
    featured = add_features(stats(), baseline)
    assert all(c in featured.columns for c in FORBIDDEN_COLUMNS)
    assert feature_matrix(featured).shape == (2, 8)


def test_feature_matrix_rejects_overlapping_feature_and_forbidden_columns(
    monkeypatch,
):
    monkeypatch.setattr(
        features_module,
        "FEATURE_COLUMNS",
        FEATURE_COLUMNS + ("window_start",),
    )

    with pytest.raises(ValueError, match="window_start"):
        feature_matrix(add_features(stats(), {
            "MA-SK-01|CURRENT": {"mean": 3.0, "std": 1.0}
        }))


def test_feature_matrix_rejects_a_missing_feature():
    baseline = {"MA-SK-01|CURRENT": {"mean": 3.0, "std": 1.0}}
    featured = add_features(stats(), baseline).drop(columns=["slope"])
    with pytest.raises(ValueError, match="missing"):
        feature_matrix(featured)


def test_feature_matrix_rejects_non_finite_values():
    baseline = {"MA-SK-01|CURRENT": {"mean": 3.0, "std": 1.0}}
    featured = add_features(stats(), baseline).copy()
    featured.loc[featured.index[0], "slope"] = np.inf
    with pytest.raises(ValueError, match="finite"):
        feature_matrix(featured)


def test_feature_matrix_rejects_a_non_numeric_feature():
    baseline = {"MA-SK-01|CURRENT": {"mean": 3.0, "std": 1.0}}
    featured = add_features(stats(), baseline).copy()
    featured["std"] = "high"
    with pytest.raises(ValueError, match="numeric"):
        feature_matrix(featured)
