"""Les metriques, et surtout les trois corrections qu'elles portent."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from excubia_ml.metrics import (
    alert_clusters, covered_days, effective_n, episode_metrics,
    false_alarm_profile, jeffreys_ci, wilson_ci, window_metrics,
)


def test_overlapping_alerts_are_one_event():
    """Six fenetres qui se recouvrent = une alarme, pas six."""
    assert alert_clusters(np.array([0.0, 10, 20, 30, 40, 50])) == 1
    assert alert_clusters(np.array([0.0, 10, 5000, 5010])) == 2
    assert alert_clusters(np.array([])) == 0


def test_effective_n_divides_by_the_overlap():
    """60 s de fenetre sur 10 s de pas : une fenetre sur six est independante."""
    assert effective_n(15334) == 2556
    assert effective_n(6) == 1
    assert effective_n(0) == 1


def test_covered_days_counts_observation_not_calendar():
    """Deux fenetres separees d'un mois font 20 s observees, pas 30 jours."""
    starts = np.array([0.0, 2_592_000.0])
    assert covered_days(starts) == pytest.approx(2 * 10 / 86400)


def test_jeffreys_stays_finite_at_k_equals_n():
    """C'est la raison du choix : Wald rendrait [1,0 ; 1,0] sur 5/5."""
    lo, hi = jeffreys_ci(5, 5)
    assert hi == 1.0
    assert 0.5 < lo < 0.7          # ~0,62
    lo2, _ = jeffreys_ci(2, 2)
    assert lo2 < lo                # moins d'episodes => intervalle plus large


def test_jeffreys_widens_as_n_shrinks():
    widths = [jeffreys_ci(n, n)[1] - jeffreys_ci(n, n)[0] for n in (2, 5, 20)]
    assert widths == sorted(widths, reverse=True)


def test_wilson_is_defined_at_zero():
    lo, hi = wilson_ci(0, 2556)
    assert lo == 0.0 and 0 < hi < 0.01


def _frame(n_normal=100, n_fault=5):
    n = n_normal + n_fault
    return pd.DataFrame({
        "machine": ["M"] * n,
        "sensor": ["CURRENT"] * n,
        "window_start": np.arange(n, dtype=float) * 10.0,
        "window_end": np.arange(n, dtype=float) * 10.0 + 60.0,
        "n_points": [30] * n,
        "is_fault": [False] * n_normal + [True] * n_fault,
        "episode_id": [None] * n_normal + ["ep-1"] * n_fault,
    })


def test_episode_recall_always_carries_its_interval():
    frame = _frame()
    scores = np.concatenate([np.zeros(100), np.ones(5)])
    out = episode_metrics(frame, scores, threshold=0.5)
    assert out["n_episodes"] == 1
    assert out["detected"] == 1
    assert out["episode_recall_ci95_jeffreys"][0] < 1.0, \
        "un rappel de 1/1 ne doit pas se presenter comme certain"


def test_one_alerting_window_detects_the_whole_episode():
    """La definition de la production : `observe()` rend `opened` UNE fois."""
    frame = _frame()
    scores = np.zeros(105)
    scores[102] = 1.0                       # une seule fenetre de l'episode
    assert episode_metrics(frame, scores, 0.5)["detected"] == 1


def test_roc_auc_and_precision_disagree_at_low_prevalence():
    """Le point pedagogique, verrouille par un test.

    Un detecteur peut afficher un ROC-AUC quasi parfait ET une precision
    mediocre. Si ce test tombe, c'est que la metrique a change de sens.
    """
    rng = np.random.default_rng(0)
    y = np.array([0] * 2000 + [1] * 10)
    scores = np.concatenate([rng.normal(0, 1, 2000), rng.normal(4, 0.3, 10)])
    scores[:60] = 5.0                       # 60 faux positifs tres bien classes
    out = window_metrics(y, scores, threshold=3.0)
    assert out["roc_auc"] > 0.95
    assert out["precision"] < 0.5
    assert "trompeur" in out["roc_auc_note"]


def test_false_alarm_profile_clusters_and_uses_observed_days():
    frame = _frame(n_normal=100, n_fault=0)
    scores = np.zeros(100)
    scores[10:16] = 1.0                     # six fenetres contigues
    out = false_alarm_profile(frame, scores, 0.5)
    assert out["fp_windows"] == 6
    assert out["fp_clusters"] == 1
    # arrondi a 3 decimales dans le rapport : c'est un champ d'affichage.
    # La valeur exacte est testee sur `covered_days` lui-meme, plus haut.
    assert out["covered_days"] == pytest.approx(100 * 10 / 86400, abs=5e-4)
