"""Le registre de jeux de donnees tient-il sa promesse de noms canoniques ?

Ces tests existent parce que le garde-fou de `feature_matrix` selectionne PAR
NOM : si une colonne de contexte arrive sous un autre nom, le garde-fou cesse
de proteger sans qu'aucune erreur n'apparaisse.
"""

from __future__ import annotations

import pandas as pd
import pytest

from excubia_ml.datasets import (
    CIRCULAR_COLUMNS, CONTEXT_COLUMNS, REGISTRY, load_baseline_any,
    load_eval, load_spec, load_train,
)
from excubia_ml.features import FEATURE_COLUMNS, FORBIDDEN_COLUMNS

AVAILABLE = [n for n, s in REGISTRY.items() if s.exists()]


def test_registry_is_not_empty():
    assert AVAILABLE, "aucun jeu de donnees sur disque"


@pytest.mark.parametrize("name", AVAILABLE)
def test_canonical_names_whatever_the_generation(name):
    """v1 nomme `sensorType`/`windowStart`, v2/v3 `sensor`/`window_start`.

    Apres chargement, plus rien ne doit distinguer les deux.
    """
    spec = load_spec(name)
    frame = load_train(spec)
    for column in CONTEXT_COLUMNS:
        assert column in frame.columns, f"{name} : {column} absente"
    for column in FEATURE_COLUMNS:
        assert column in frame.columns, f"{name} : feature {column} absente"
    # Les noms de disque ne doivent PAS survivre au chargement.
    for disk_name in spec.columns.values():
        if disk_name not in CONTEXT_COLUMNS:
            assert disk_name not in frame.columns, f"{name} : {disk_name} non renommee"


@pytest.mark.parametrize("name", AVAILABLE)
def test_forbidden_columns_travel_under_canonical_names(name):
    """`FORBIDDEN_COLUMNS` doit etre PRESENTE, pas absente.

    C'est contre-intuitif et c'est le coeur du dispositif : ces colonnes
    voyagent avec le cadre parce que l'evaluation en a besoin, et
    `feature_matrix` les exclut nommement. Absentes, il n'exclut plus rien.
    """
    frame = load_train(load_spec(name))
    for column in FORBIDDEN_COLUMNS:
        assert column in frame.columns


@pytest.mark.parametrize("name", AVAILABLE)
def test_no_circular_column_survives(name):
    frame = load_train(load_spec(name))
    assert not (set(CIRCULAR_COLUMNS) & set(frame.columns))


@pytest.mark.parametrize("name", AVAILABLE)
def test_baseline_is_always_flat(name):
    """v1 range ses baselines dans une liste, v2/v3 dans un dictionnaire plat."""
    baseline = load_baseline_any(load_spec(name))
    assert baseline, f"{name} : baseline vide"
    for key, value in baseline.items():
        assert "|" in key, f"{name} : cle {key!r} hors format MACHINE|CAPTEUR"
        assert {"mean", "std"} <= set(value)


def test_v1_eval_is_a_superset_of_train():
    """Le piege que la borne d'evaluation existe pour eviter.

    Si ce test tombe un jour, c'est que v1 a ete reconstruit — et la borne
    `--eval-machines` doit etre reexaminee, pas supprimee.
    """
    spec = load_spec("v1-real")
    if not spec.exists():
        pytest.skip("datasets/v1 absent")
    train, evalset = load_train(spec), load_eval(spec)
    keys_t = set(zip(train["machine"], train["sensor"], train["window_start"]))
    keys_e = set(zip(evalset["machine"], evalset["sensor"], evalset["window_start"]))
    assert keys_t <= keys_e
    assert not (set(train["machine"]) & {"MA-SK-02"}), \
        "MA-SK-02 ne doit jamais figurer dans l'entrainement"


def test_unknown_dataset_names_the_known_ones():
    with pytest.raises(KeyError, match="v1-real"):
        load_spec("nope")


def test_check_rejects_a_frame_missing_its_context():
    """Un cadre sans colonne de contexte doit etre REFUSE, pas accepte."""
    spec = load_spec(AVAILABLE[0])
    frame = load_train(spec).drop(columns=["window_start"])
    from excubia_ml.datasets import _check
    with pytest.raises(ValueError, match="contexte"):
        _check(frame, spec, "test")
