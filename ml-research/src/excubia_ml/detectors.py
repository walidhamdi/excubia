"""Un protocole unique pour tous les detecteurs.

La comparaison « la foret fait-elle mieux que la regle a 9 A ? » n'a de sens
que si les deux sont mesures par la MEME fonction. Tant que chaque detecteur
porte son propre calcul de score, la comparaison mesure autant les calculs que
les detecteurs.

D'ou ce module : chacun rend un vecteur de scores ou « plus grand = plus
anormal », et `metrics.py` ne sait rien d'autre d'eux.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

import numpy as np
import pandas as pd

from .features import FEATURE_COLUMNS, feature_matrix


class Detector(Protocol):
    name: str
    #: True quand le score ne prend que 0 ou 1. Un quantile n'a alors aucun
    #: sens : le p99 d'une regle qui se declenche sur 0,43 % des fenetres vaut
    #: 0,0, donc « tout alerte ». Ces detecteurs se comparent a 0,5.
    binary: bool

    def score(self, frame: pd.DataFrame) -> np.ndarray:
        """Plus grand = plus anormal. Toujours."""


@dataclass
class IsolationForestDetector:
    """Le modele du depot. `-score_samples`, jamais `predict`.

    `predict()` et `decision_function()` passent par `contamination`, qui vaut
    "auto" et etiquette ~18 % des fenetres saines comme aberrantes. Le seuil
    du manifeste est la seule frontiere valable.
    """

    model: object
    name: str = "isolation-forest"
    binary: bool = False
    columns: tuple[str, ...] = FEATURE_COLUMNS

    def score(self, frame: pd.DataFrame) -> np.ndarray:
        if tuple(self.columns) == tuple(FEATURE_COLUMNS):
            matrix = feature_matrix(frame)
        else:
            matrix = frame[list(self.columns)].to_numpy(dtype=float)
        return -self.model.score_samples(matrix)


@dataclass
class ThresholdRuleDetector:
    """La regle en place : `classifyCurrent` / `classifyVibration`.

    ═══ `max` ET NON `mean` ═══

    La regle du produit s'applique a CHAQUE lecture, pas a la fenetre. Son
    equivalent au grain de la fenetre est donc `max`, la seule statistique qui
    repond « une lecture a-t-elle depasse le seuil ? ».

    L'ecart n'est pas cosmetique : sur v1, `max >= 9` retrouve 52 des 56
    fenetres de panne, `mean >= 9` en retrouve 24. Mesurer l'incumbent sur
    `mean` diviserait par deux la reference et flatterait le modele d'autant.
    C'est la facon la plus facile de truquer une comparaison sans le vouloir.
    """

    column: str = "max"
    name: str = "incumbent-rule"
    binary: bool = False
    #: Le seuil du PRODUIT, dans l'unite du capteur. Cette regle a un seuil
    #: NATIF ; la mesurer a un quantile de ses scores d'entrainement, comme on
    #: le fait pour un modele qui n'en a pas, la desavantage sans raison — et
    #: desavantager la reference est la facon la plus commode de faire gagner
    #: le modele.
    #:
    #: **Il depend du capteur**, et l'oublier est une erreur silencieuse : un
    #: seuil de 9 A applique a la VIBRATION, dont les valeurs valent ~0,2,
    #: n'alerte jamais et fait afficher 0/2 episodes a une regle qui en trouve
    #: 2/2. Rien ne plante ; le tableau ment.
    native_threshold: float | None = None

    def score(self, frame: pd.DataFrame) -> np.ndarray:
        return frame[self.column].to_numpy(dtype=float)

    @classmethod
    def for_sensor(cls, sensor: str) -> "ThresholdRuleDetector":
        """Recopie de `SENSOR_THRESHOLDS`, la source etant le TypeScript.

        `apps/excubia-server/src/mqtt-gateway/sensor-thresholds.ts` :
            current   : peakBelow    = 9      -> `classifyCurrent` rend OVERCURRENT a >= 9
            vibration : anomalyAbove = 0.8    -> `classifyVibration` rend ANOMALY a > 0.8
        """
        thresholds = {"CURRENT": 9.0, "VIBRATION": 0.8}
        key = sensor.upper()
        if key not in thresholds:
            raise KeyError(
                f"aucun seuil produit connu pour {sensor!r} ; "
                f"connus : {sorted(thresholds)}"
            )
        return cls(native_threshold=thresholds[key],
                   name=f"incumbent-rule({key} {thresholds[key]})")


@dataclass
class AbsDeviationDetector:
    """|deviation| seul : l'ecart a la moyenne de reference, en ecarts-types.

    Temoin utile — une seule feature, aucun apprentissage. Si la foret ne le
    bat pas, ses sept autres features ne servent a rien.
    """

    name: str = "abs-deviation"
    binary: bool = False

    def score(self, frame: pd.DataFrame) -> np.ndarray:
        return np.abs(frame["deviation"].to_numpy(dtype=float))


@dataclass
class RollingZDetector:
    """z-score glissant CAUSAL sur la moyenne de fenetre.

    `shift(1)` avant le calcul : sans lui, la fenetre courante entre dans sa
    propre reference et le detecteur se compare a lui-meme. C'est une fuite
    temporelle, et elle ameliore les chiffres — ce qui la rend difficile a
    remarquer.
    """

    window: int = 30
    name: str = "rolling-z"
    binary: bool = False

    def score(self, frame: pd.DataFrame) -> np.ndarray:
        out = np.zeros(len(frame), dtype=float)
        means = frame["mean"]
        for _, idx in frame.groupby(["machine", "sensor"], sort=False).groups.items():
            series = means.loc[idx]
            past = series.shift(1)
            mu = past.rolling(self.window, min_periods=5).mean()
            sd = past.rolling(self.window, min_periods=5).std(ddof=1)
            z = ((series - mu) / sd.replace(0.0, np.nan)).abs()
            out[frame.index.get_indexer(idx)] = z.fillna(0.0).to_numpy()
        return out


@dataclass
class FlatlineRuleDetector:
    """Capteur bloque : `mean > 1.0 & std < seuil`.

    Mesure sur SYNTHETIQUE : 0 faux positif sur 38 141 fenetres saines.
    Mesure sur REEL (v1) : il se declenche sur ~0,43 % des fenetres saines.
    Le chiffre a retenir est le second.
    """

    std_max: float = 0.10
    mean_min: float = 1.0
    name: str = "flatline-rule"
    binary: bool = True

    def score(self, frame: pd.DataFrame) -> np.ndarray:
        hit = (frame["mean"].to_numpy(dtype=float) > self.mean_min) & (
            frame["std"].to_numpy(dtype=float) < self.std_max
        )
        return hit.astype(float)
