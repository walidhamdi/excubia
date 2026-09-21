"""
CONSTANTE AUTORITATIVE DES FEATURES, et la seule porte d'entree vers un `fit()`.

POURQUOI CE MODULE EXISTE. `training_features.parquet` contient onze colonnes
NUMERIQUES, dont trois qui ne sont pas des features : `windowStart`,
`windowEnd`, `n_points`. Les trois autres colonnes de metadonnees
(`machineId`, `machine`, `sensorType`) sont des chaines — un `fit()` sur le
DataFrame entier echouerait bruyamment sur elles, ce qui est le bon
comportement. Les trois numeriques, elles, PASSERAIENT EN SILENCE.

Et `windowStart` est un compteur monotone. Isolation Forest isolerait alors les
fenetres les plus anciennes et les plus recentes du jeu, ce qui produirait des
scores d'anomalie parfaitement credibles et entierement faux.

La regle est donc : AUCUN appel a `fit()` ou `score_samples()` ne recoit un
DataFrame. Il recoit la sortie de `feature_matrix()`, qui ne peut rendre que ces
huit colonnes-la, dans cet ordre-la.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

FEATURE_COLUMNS = [
    "mean",
    "std",
    "min",
    "max",
    "range",
    "slope",
    "deviation",
    "delta_lag1",
]

# Metadonnees techniques : identifient et situent la fenetre. Necessaires pour
# lire un resultat, interdites dans la matrice.
METADATA_COLUMNS = [
    "machineId",
    "machine",
    "sensorType",
    "windowStart",
    "windowEnd",
    "n_points",
]

# Verite terrain et regles d'exclusion. Presentes dans eval_set UNIQUEMENT.
GROUND_TRUTH_COLUMNS = ["is_fault", "is_dropout", "faultMode", "episodeId"]
EXCLUSION_COLUMNS = ["untracked", "in_guard", "sec_since_episode_end"]

# Les cinq populations d'evaluation, mutuellement exclusives.
#
# L'ordre est un ORDRE DE PRECEDENCE, pas un ordre d'affichage : une fenetre de
# panne est aussi `in_guard` (la garde englobe l'episode), et c'est REAL_FAULT
# qui doit l'emporter.
EVAL_CLASSES = ["REAL_FAULT", "DROPOUT", "UNTRACKED", "IN_GUARD", "VERIFIED_NORMAL"]

# Champs que le modele ne doit jamais voir : ce sont les sorties du detecteur a
# seuils existant, ou la configuration qui a genere la panne. Les uns rendraient
# l'apprentissage circulaire, les autres donneraient la reponse.
FORBIDDEN_COLUMNS = [
    "state", "priority", "status", "machineRegime", "label", "labelSource",
    "feedbackType", "faultValue", "baselineMax", "noise", "phi", "seed",
    "validationRequestId", "repairOrderId",
]


def feature_matrix(df: pd.DataFrame, *, label: str = "") -> pd.DataFrame:
    """Les huit features, et rien d'autre. A appeler avant TOUT `fit()`.

    Echoue fort plutot que de laisser passer : une colonne manquante, une
    colonne en trop, un type non numerique ou une valeur non finie arretent
    l'appel. Un jeu d'entrainement silencieusement corrompu coute bien plus cher
    qu'un plantage.
    """
    if not isinstance(df, pd.DataFrame):
        raise TypeError(
            f"feature_matrix attend un DataFrame, recu {type(df).__name__}. "
            "Ne jamais passer une matrice deja extraite : la selection se fait ICI."
        )

    manquantes = [c for c in FEATURE_COLUMNS if c not in df.columns]
    if manquantes:
        raise KeyError(f"features absentes du DataFrame : {manquantes}")

    interdites = [c for c in df.columns if c in FORBIDDEN_COLUMNS]
    if interdites:
        raise ValueError(
            f"champs interdits presents dans la source : {interdites}. "
            "Ce sont des sorties du detecteur existant ou la configuration de la "
            "panne — les apprendre serait circulaire."
        )

    X = df.loc[:, FEATURE_COLUMNS].copy()

    # Les trois assertions que l'audit a demandees, dans l'ordre.
    assert list(X.columns) == FEATURE_COLUMNS, (
        f"ordre des colonnes altere : {list(X.columns)}")
    assert X.shape[1] == len(FEATURE_COLUMNS), (
        f"{X.shape[1]} colonnes dans la matrice, {len(FEATURE_COLUMNS)} attendues")
    surplus = set(X.columns) - set(FEATURE_COLUMNS)
    assert not surplus, f"colonnes en trop : {sorted(surplus)}"

    non_num = [c for c in FEATURE_COLUMNS if not pd.api.types.is_numeric_dtype(X[c])]
    if non_num:
        raise TypeError(f"features non numeriques : {non_num}")

    fini = np.isfinite(X.to_numpy(dtype=float))
    if not fini.all():
        casses = [c for i, c in enumerate(FEATURE_COLUMNS) if not fini[:, i].all()]
        raise ValueError(f"valeurs NaN ou infinies dans : {casses}")

    quoi = f" [{label}]" if label else ""
    print(f"  matrice{quoi} : shape={X.shape}  colonnes={list(X.columns)}")
    return X


def verified_normal(df: pd.DataFrame) -> pd.Series:
    """Le NORMAL VERIFIABLE, seule population admissible comme reference.

    Exclut explicitement `untracked` (campagnes anterieures a la table
    d'episodes : on sait qu'elles contiennent des pannes, on ignore lesquelles)
    et `in_guard` (sillage de relaxation apres une panne : le signal n'est pas
    revenu a sa moyenne). Les traiter comme du normal ferait compter de vraies
    anomalies comme de fausses alarmes.
    """
    return df["eval_class"] == "VERIFIED_NORMAL"
