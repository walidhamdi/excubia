"""Le registre des jeux de donnees, et la seule porte pour les lire.

Excubia porte trois generations de jeux de donnees, et elles ne nomment pas
leurs colonnes pareil :

    v1 (reel)  machineId, machine, sensorType, windowStart, windowEnd, ...
    v2/v3      machine, sensor, window_start, window_end, ...

`feature_matrix()` survit a cet ecart parce qu'il selectionne les huit
features PAR NOM et que ces huit noms, eux, coincident. Rien d'autre ne
survit : tout regroupement, tout tri, toute jointure sur la fenetre casse en
passant d'une generation a l'autre.

La reponse n'est pas de semer des `.rename()` dans le code appelant — c'est
exactement ainsi qu'un ecart de nommage devient un ecart de resultats. Un
`DatasetSpec` decrit chaque jeu une fois, `load_*` rend toujours les memes
noms canoniques, et le reste du code ignore qu'il y a jamais eu deux
conventions.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, Mapping

import pandas as pd

from .features import FEATURE_COLUMNS, FORBIDDEN_COLUMNS

# Racine du depot : .../excubia/ml-research/src/excubia_ml/datasets.py
_REPO = Path(__file__).resolve().parents[3]

#: Les colonnes de contexte, sous leur nom canonique. Elles voyagent avec le
#: cadre parce que l'evaluation en a besoin, et `feature_matrix` les exclut
#: par nom — c'est la raison d'etre de `FORBIDDEN_COLUMNS`.
CONTEXT_COLUMNS = ("machine", "sensor", "window_start", "window_end", "n_points")

#: Verite terrain et exclusions. Presentes seulement si `spec.labelled`.
LABEL_COLUMNS = (
    "is_fault",
    "is_dropout",
    "fault_mode",
    "episode_id",
    "untracked",
    "in_guard",
    "sec_since_episode_end",
    "eval_class",
)

#: Colonnes qui ne doivent JAMAIS devenir des features parce qu'elles sont
#: l'etiquette, ou une fonction de l'etiquette. Reprises de
#: `datasets/v1/features.py`, qui les avait vues venir, et appliquees ici a
#: TOUS les jeux et non au seul v1.
CIRCULAR_COLUMNS = (
    "state", "priority", "status", "machineRegime",
    "label", "faultValue", "phi", "seed",
)


@dataclass(frozen=True)
class DatasetSpec:
    """Ce qu'il faut savoir d'un jeu de donnees pour le lire sans se tromper."""

    name: str
    root: Path
    #: canonique -> nom sur disque. Les identites sont omises.
    columns: Mapping[str, str]
    train_machines: tuple[str, ...]
    eval_machines: tuple[str, ...]
    sensors: tuple[str, ...]
    labelled: bool
    baseline_format: Literal["flat", "v1-list"]
    #: PROVENANCE, pas configuration. Voir la note ci-dessous.
    windower: str
    notes: str = ""
    extra_columns: tuple[str, ...] = field(default_factory=tuple)

    @property
    def train_file(self) -> Path:
        return self.root / "training_features.parquet"

    @property
    def eval_file(self) -> Path:
        return self.root / "eval_set.parquet"

    @property
    def baseline_file(self) -> Path:
        return self.root / "baseline.json"

    def exists(self) -> bool:
        return self.train_file.exists() and self.eval_file.exists()


# ═══ POURQUOI `windower` EST UN CHAMP ═══
#
# `datasets/v1/build.py` et `excubia_ml.windows` NE PRODUISENT PAS les memes
# fenetres :
#
#   | bord droit        | v1 : ferme [t0,t1]      | windows.py : ouvert [t0,t1)
#   | borne de boucle   | v1 : la fenetre tient   | windows.py : depassement <= 5 s
#   | bords avant/apres | v1 : aucun controle     | windows.py : rejet a > 5 s
#   | tri               | v1 : trie               | windows.py : NE TRIE PAS
#
# La regle du bord ouvert est epinglee par `golden_vectors.json` (cas
# `sample-exactly-at-window-end-belongs-to-next`) et reimplementee en
# TypeScript dans `window-features.ts`. Un modele entraine sur le parquet v1
# et servi par le chemin NestJS a donc un ecart entrainement/service REEL.
#
# Ce champ le rend visible et le fait voyager jusque dans le manifeste, au
# lieu de le laisser dormir dans un fichier que personne ne relit.

REGISTRY: dict[str, DatasetSpec] = {
    "v1-real": DatasetSpec(
        name="v1-real",
        root=_REPO / "datasets" / "v1",
        columns={
            "sensor": "sensorType",
            "window_start": "windowStart",
            "window_end": "windowEnd",
            "fault_mode": "faultMode",
            "episode_id": "episodeId",
        },
        train_machines=("KO-WH-01", "MA-SK-01"),
        eval_machines=("MA-SK-02",),
        sensors=("CURRENT", "VIBRATION"),
        labelled=True,
        baseline_format="v1-list",
        windower="datasets/v1/build.py — bord droit FERME, sans controle de bords, trie",
        extra_columns=("machineId",),
        notes=(
            "Le SEUL jeu etiquete du depot : telemetrie reelle, 6-10 aout 2026. "
            "eval_set est un SUR-ENSEMBLE de train (44,7 % de recouvrement) — "
            "toute evaluation DOIT etre bornee aux machines de `eval_machines`."
        ),
    ),
    "v2-synth": DatasetSpec(
        name="v2-synth",
        root=_REPO / "ml-research" / "notebooks" / "datasets" / "v2",
        columns={},
        train_machines=("KO-WH-01", "MA-SK-01"),
        eval_machines=("MA-SK-02",),
        sensors=("CURRENT",),
        labelled=False,
        baseline_format="flat",
        windower="excubia_ml.windows — bord droit OUVERT, controle de bords, NE TRIE PAS",
        notes="Simulateur seede, 36 h. Normal uniquement : aucune etiquette, donc aucun rappel calculable.",
    ),
}

for _tier in ("36h", "100k", "1m"):
    REGISTRY[f"v3-{_tier}"] = DatasetSpec(
        name=f"v3-{_tier}",
        root=_REPO / "ml-research" / "notebooks" / "datasets" / "v3" / _tier,
        columns={},
        train_machines=("KO-WH-01", "MA-SK-01"),
        eval_machines=("MA-SK-02",),
        sensors=("CURRENT",),
        labelled=False,
        baseline_format="flat",
        windower="excubia_ml.windows — bord droit OUVERT, controle de bords, NE TRIE PAS",
        notes=f"Simulateur seede, palier {_tier}. Normal uniquement.",
    )


def load_spec(name: str) -> DatasetSpec:
    try:
        return REGISTRY[name]
    except KeyError:
        raise KeyError(
            f"jeu de donnees inconnu : {name!r}. Connus : {sorted(REGISTRY)}"
        ) from None


def _canonicalise(frame: pd.DataFrame, spec: DatasetSpec) -> pd.DataFrame:
    rename = {disk: canon for canon, disk in spec.columns.items() if disk in frame.columns}
    return frame.rename(columns=rename)


def _check(frame: pd.DataFrame, spec: DatasetSpec, what: str) -> None:
    """Trois invariants, verifies a CHAQUE lecture.

    Ils tiennent la promesse de `feature_matrix` : celui-ci selectionne par nom,
    donc renommer une colonne de contexte en silence lui ferait perdre sa
    garantie sans qu'aucune erreur n'apparaisse.
    """
    missing = [c for c in FEATURE_COLUMNS if c not in frame.columns]
    if missing:
        raise ValueError(f"{spec.name}/{what} : features absentes : {missing}")

    absent_ctx = [c for c in FORBIDDEN_COLUMNS if c not in frame.columns]
    if absent_ctx:
        raise ValueError(
            f"{spec.name}/{what} : colonnes de contexte absentes sous leur nom "
            f"canonique : {absent_ctx}. Le garde-fou de `feature_matrix` les "
            f"exclut PAR NOM ; sans elles il ne protege plus de rien."
        )

    circular = [c for c in CIRCULAR_COLUMNS if c in frame.columns]
    if circular:
        raise ValueError(
            f"{spec.name}/{what} : colonnes circulaires presentes : {circular}. "
            f"Ce sont l'etiquette ou une fonction de l'etiquette."
        )


def load_train(spec: DatasetSpec, sensor: str | None = None) -> pd.DataFrame:
    frame = _canonicalise(pd.read_parquet(spec.train_file), spec)
    _check(frame, spec, "train")
    if sensor is not None:
        frame = frame.loc[frame["sensor"] == sensor].reset_index(drop=True)
    return frame


def load_eval(spec: DatasetSpec, sensor: str | None = None) -> pd.DataFrame:
    frame = _canonicalise(pd.read_parquet(spec.eval_file), spec)
    _check(frame, spec, "eval")
    if sensor is not None:
        frame = frame.loc[frame["sensor"] == sensor].reset_index(drop=True)
    return frame


def load_baseline_any(spec: DatasetSpec) -> dict[str, dict[str, float]]:
    """Rend la forme plate `{"MACHINE|CAPTEUR": {"mean": .., "std": ..}}`.

    v1 stocke une LISTE d'objets sous une cle `baselines`, v2/v3 stockent
    directement le dictionnaire plat. C'est le seul endroit du depot qui
    connaisse cette difference.
    """
    raw = json.loads(spec.baseline_file.read_text(encoding="utf-8"))
    if spec.baseline_format == "flat":
        return raw
    out: dict[str, dict[str, float]] = {}
    for row in raw["baselines"]:
        key = f"{row['machine']}|{row['sensorType']}"
        out[key] = {"mean": float(row["mean"]), "std": float(row["std"])}
    return out
