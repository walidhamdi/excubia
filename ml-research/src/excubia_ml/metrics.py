"""Les metriques, et les trois corrections que le comptage naif ne fait pas.

Une fenetre n'est pas un essai independant, un jour calendaire n'est pas un
jour observe, et six fenetres qui se recouvrent ne sont pas six alarmes. Sans
ces trois corrections, les chiffres sont faux dans le sens flatteur — ce qui
est la mauvaise direction pour se tromper sur un detecteur.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
from scipy import stats
from sklearn.metrics import average_precision_score, roc_auc_score

WINDOW_SECONDS = 60.0
STEP_SECONDS = 10.0


# ───────────────────────── taille d'echantillon ──────────────────────────

def effective_n(n_windows: int, window_s: float = WINDOW_SECONDS,
                step_s: float = STEP_SECONDS) -> int:
    """Nombre de blocs INDEPENDANTS derriere n fenetres.

    Les fenetres durent 60 s et glissent de 10 s : 83 % de recouvrement. Deux
    fenetres voisines partagent cinq sixiemes de leurs donnees ; les traiter
    comme deux observations gonfle n d'un facteur 6, et donc retrecit tout
    intervalle de confiance d'un facteur 2,45.

    Mesure sur v1 : l'autocorrelation de rang 1 de `mean` vaut 0,947.
    """
    return max(1, int(round(n_windows * step_s / window_s)))


def covered_days(window_starts: np.ndarray, step_s: float = STEP_SECONDS) -> float:
    """Jours REELLEMENT observes, et non l'etendue du calendrier.

    MA-SK-02 couvre 4,17 jours calendaires, dont 2,31 de trous — un seul de
    28,1 h. Rapporter les fausses alarmes a l'etendue calendaire divise le
    taux par 2,2 : on annonce deux fois moins d'alarmes qu'il n'y en aura.
    """
    return float(len(window_starts) * step_s / 86400.0)


def alert_clusters(window_starts: np.ndarray,
                   gap_s: float = WINDOW_SECONDS) -> int:
    """Des fenetres alarmantes qui se recouvrent sont UN evenement.

    Un defaut de 20 s produit jusqu'a six fenetres alarmantes. Pour un
    operateur c'est une alarme, pas six. Porte de `demo_pipeline/episode_eval.py`.
    """
    if len(window_starts) == 0:
        return 0
    ordered = np.sort(np.asarray(window_starts, dtype=float))
    return 1 + int((np.diff(ordered) > gap_s).sum())


# ────────────────────────── intervalles ──────────────────────────────────

def jeffreys_ci(k: int, n: int, alpha: float = 0.05) -> tuple[float, float]:
    """Intervalle de Jeffreys — Beta(k+1/2, n-k+1/2).

    Choisi parce qu'il reste defini a k = n, cas ou l'intervalle de Wald rend
    [1,0 ; 1,0] : « 100 % de rappel, sans incertitude », sur cinq episodes.
    """
    if n == 0:
        return (float("nan"), float("nan"))
    lo = 0.0 if k == 0 else float(stats.beta.ppf(alpha / 2, k + 0.5, n - k + 0.5))
    hi = 1.0 if k == n else float(stats.beta.ppf(1 - alpha / 2, k + 0.5, n - k + 0.5))
    return (round(lo, 4), round(hi, 4))


def wilson_ci(k: int, n: int, alpha: float = 0.05) -> tuple[float, float]:
    """Wilson — pour les taux sur grand n, ici toujours n EFFECTIF."""
    if n == 0:
        return (float("nan"), float("nan"))
    z = float(stats.norm.ppf(1 - alpha / 2))
    p = k / n
    d = 1 + z**2 / n
    centre = (p + z**2 / (2 * n)) / d
    half = z * np.sqrt(p * (1 - p) / n + z**2 / (4 * n**2)) / d
    return (round(max(0.0, centre - half), 5), round(min(1.0, centre + half), 5))


# ─────────────────────────── fenetre ─────────────────────────────────────

def window_metrics(y_true: np.ndarray, scores: np.ndarray,
                   threshold: float) -> dict:
    y = np.asarray(y_true).astype(int)
    s = np.asarray(scores, dtype=float)
    pred = s >= threshold

    tp = int((pred & (y == 1)).sum())
    fp = int((pred & (y == 0)).sum())
    fn = int((~pred & (y == 1)).sum())
    n_neg = int((y == 0).sum())

    precision = tp / (tp + fp) if (tp + fp) else float("nan")
    recall = tp / (tp + fn) if (tp + fn) else float("nan")

    # Rappel atteignable a ZERO fausse alarme : sans seuil, donc incomparable
    # a rien d'autre que la separabilite du detecteur lui-meme.
    normal_max = s[y == 0].max() if n_neg else -np.inf
    ceiling = float((s[y == 1] > normal_max).sum() / max(1, (y == 1).sum()))

    return {
        "n": int(len(y)), "n_fault": int((y == 1).sum()), "n_normal": n_neg,
        "prevalence": round(float(y.mean()), 6),
        "threshold": round(float(threshold), 6),
        "tp": tp, "fp": fp, "fn": fn,
        "precision": round(precision, 4) if tp + fp else None,
        "recall": round(recall, 4) if tp + fn else None,
        "f1": round(2 * precision * recall / (precision + recall), 4)
              if (tp + fp) and (tp + fn) and (precision + recall) else None,
        "pr_auc": round(float(average_precision_score(y, s)), 4),
        # ═══ POURQUOI ROC-AUC EST IMPRIME MAIS ETIQUETE TROMPEUR ═══
        # A 0,36 % de prevalence, les 252 fausses alarmes qui detruisent la
        # precision (0,179) ne deplacent le FPR que de 1,64 point — invisible
        # sur une courbe ROC. Meme modele, memes scores : ROC dit « excellent »,
        # PR dit « une alerte sur six est vraie ».
        "roc_auc": round(float(roc_auc_score(y, s)), 4),
        "roc_auc_note": "trompeur a cette prevalence — lire pr_auc et precision",
        "fp_rate": round(fp / n_neg, 5) if n_neg else None,
        # L'intervalle garde la PROPORTION mesuree sur les fenetres, mais la
        # rapporte au nombre de blocs independants. Passer `fp` brut serait une
        # erreur d'unite — le numerateur est en fenetres, le denominateur en
        # blocs, et avec assez de fausses alarmes on obtient p > 1.
        "fp_rate_ci95_on_effective_n": (
            wilson_ci(int(round((fp / n_neg) * effective_n(n_neg))), effective_n(n_neg))
            if n_neg else (float("nan"), float("nan"))
        ),
        "recall_at_zero_fa": round(ceiling, 4),
        "normal_max_score": round(float(normal_max), 6) if n_neg else None,
        "fault_median_score": round(float(np.median(s[y == 1])), 6) if (y == 1).any() else None,
    }


# ─────────────────────────── episode ─────────────────────────────────────

def episode_metrics(frame: pd.DataFrame, scores: np.ndarray, threshold: float,
                    episode_col: str = "episode_id",
                    fault_col: str = "is_fault") -> dict:
    """Un episode detecte = AU MOINS UNE fenetre au-dessus du seuil.

    C'est la definition de la production, pas une commodite :
    `FaultEpisodeRegistry.observe()` rend `opened` une seule fois puis
    `ongoing`. Une alerte par episode fait exactement un ordre de reparation.
    """
    alerts = np.asarray(scores, dtype=float) >= threshold
    faults = frame[fault_col].to_numpy().astype(bool)
    ids = frame[episode_col].to_numpy()

    episodes = pd.unique(ids[faults])
    episodes = np.array([e for e in episodes if pd.notna(e)])

    detected, per_episode = 0, {}
    for ep in episodes:
        member = faults & (ids == ep)
        hit = bool((member & alerts).any())
        detected += hit
        per_episode[str(ep)] = {
            "windows": int(member.sum()),
            "alerting": int((member & alerts).sum()),
            "detected": hit,
        }

    n_ep = len(episodes)
    lo, hi = jeffreys_ci(detected, n_ep)

    # ═══ LE REFUS ═══
    # Un rappel sans son intervalle est une affirmation sans sa force. Sur
    # cinq episodes, « 100 % » couvre en realite [0,62 ; 1,00] — un chiffre
    # qu'on ne presenterait pas de la meme facon s'il etait ecrit en entier.
    if n_ep and (np.isnan(lo) or np.isnan(hi)):
        raise ValueError("rappel par episode sans intervalle : refus d'emettre")

    return {
        "n_episodes": n_ep,
        "detected": detected,
        "episode_recall": round(detected / n_ep, 4) if n_ep else None,
        "episode_recall_ci95_jeffreys": (lo, hi),
        "ci_note": f"Jeffreys sur n={n_ep}. Large parce que n est petit, pas par prudence.",
        "per_episode": per_episode,
    }


def false_alarm_profile(frame: pd.DataFrame, scores: np.ndarray, threshold: float,
                        fault_col: str = "is_fault") -> dict:
    """Fausses alarmes : en fenetres, en grappes, et par jour OBSERVE."""
    alerts = np.asarray(scores, dtype=float) >= threshold
    normal = ~frame[fault_col].to_numpy().astype(bool)
    fp_mask = alerts & normal
    starts = frame["window_start"].to_numpy(dtype=float)

    days = covered_days(starts[normal])
    clusters = alert_clusters(starts[fp_mask])
    return {
        "fp_windows": int(fp_mask.sum()),
        "fp_clusters": clusters,
        "covered_days": round(days, 3),
        "calendar_days": round(float((starts.max() - starts.min()) / 86400.0), 3) if len(starts) else None,
        "fp_clusters_per_machine_day": round(clusters / days, 2) if days else None,
        "note": ("jours OBSERVES, non calendaires : les trous de telemetrie "
                 "sont retires. Les grappes fusionnent les fenetres alarmantes "
                 "distantes de moins de 60 s."),
    }


def lead_times(frame: pd.DataFrame, scores: np.ndarray, threshold: float,
               episode_starts: dict[str, float] | None = None,
               episode_col: str = "episode_id",
               fault_col: str = "is_fault") -> dict:
    """Delai entre le debut d'un episode et la premiere fenetre qui alerte.

    Mesure a la FIN de la fenetre : c'est l'instant ou elle se ferme, donc le
    premier ou un operateur pourrait savoir.

    ═══ LE PLANCHER, A LIRE AVANT LE CHIFFRE ═══
    Une fenetre de 60 s sur un pas de 10 s ne PEUT PAS alerter avant ~60 s.
    Tout ecart inferieur a 10 s entre deux detecteurs fenetres est un pas de
    grille, pas une difference. Et la regle a seuils, en production, s'applique
    a chaque trame (~2 s) : le chemin ML est structurellement ~58 s plus lent.
    """
    alerts = np.asarray(scores, dtype=float) >= threshold
    faults = frame[fault_col].to_numpy().astype(bool)
    ids = frame[episode_col].to_numpy()
    ends = frame["window_end"].to_numpy(dtype=float)
    starts = frame["window_start"].to_numpy(dtype=float)

    out = {}
    for ep in pd.unique(ids[faults]):
        if pd.isna(ep):
            continue
        member = faults & (ids == ep)
        t0 = (episode_starts or {}).get(str(ep))
        approx = t0 is None
        if approx:
            t0 = float(starts[member].min())
        hit = member & alerts
        out[str(ep)] = {
            "lead_time_s": round(float(ends[hit].min() - t0), 1) if hit.any() else None,
            "episode_start_is_approximate": approx,
        }
    values = [v["lead_time_s"] for v in out.values() if v["lead_time_s"] is not None]
    return {
        "per_episode": out,
        "median_lead_time_s": round(float(np.median(values)), 1) if values else None,
        "floor_s": WINDOW_SECONDS,
        "floor_note": ("une fenetre de 60 s ne peut pas alerter plus tot ; "
                       "la regle a seuils, elle, s'applique a chaque trame (~2 s)"),
    }
