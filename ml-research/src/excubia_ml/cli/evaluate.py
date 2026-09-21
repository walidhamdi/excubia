"""`excubia-evaluate` — mesurer un detecteur, et les autres a cote de lui.

Tous les detecteurs passent par UNE fonction de metriques et UN seuil calcule
de la meme facon. C'est la seule maniere pour que le tableau final compare les
detecteurs et non les protocoles de mesure.

Exemple :

    uv run excubia-evaluate --dataset v1-real --sensor CURRENT \\
        --model ../apps/excubia-ml/models/v2-current-20260825 \\
        --baseline incumbent,abs-deviation,rolling-z,flatline
"""

from __future__ import annotations

import argparse
import json
import platform
import subprocess
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from ..datasets import load_spec, load_train, load_eval
from ..detectors import (
    AbsDeviationDetector, FlatlineRuleDetector, IsolationForestDetector,
    RollingZDetector, ThresholdRuleDetector,
)
from ..metrics import (
    episode_metrics, false_alarm_profile, lead_times, window_metrics,
)

BASELINES = {
    "incumbent": ThresholdRuleDetector,
    "abs-deviation": AbsDeviationDetector,
    "rolling-z": RollingZDetector,
    "flatline": FlatlineRuleDetector,
}

DEFAULT_SWEEP = (0.99, 0.995, 0.999, 0.9999)


def _eval_rows(spec, sensor, machines, classes, guard_s):
    frame = load_eval(spec, sensor)
    if not spec.labelled:
        raise SystemExit(
            f"{spec.name} n'a pas d'etiquettes : aucun rappel n'y est calculable. "
            f"Seul v1-real en porte."
        )
    # ═══ LA BORNE NON NEGOCIABLE ═══
    # `eval_set` de v1 est un SUR-ENSEMBLE de `training_features` : 26 092 de
    # ses 58 332 lignes ont servi a l'entrainement, soit 44,7 %. Evaluer sans
    # cette borne mesure la memoire du modele.
    frame = frame[frame["machine"].isin(machines)]
    frame = frame[frame["eval_class"].isin(classes)]
    if guard_s:
        keep = frame["sec_since_episode_end"].fillna(1e9) > guard_s
        frame = frame[keep]
    return frame.reset_index(drop=True)


def _threshold(detector, train_frame, q, shipped=None):
    """Seuil = quantile q des scores d'ENTRAINEMENT. Jamais d'evaluation.

    Il n'existe volontairement aucune option pour le calculer sur l'evaluation :
    l'absence de l'option EST le protocole.

    Deux exceptions, toutes deux explicites :
      - un detecteur BINAIRE se compare a 0,5 ; un quantile sur {0,1} rend 0,0,
        c'est-a-dire « tout alerte », et le detecteur parait catastrophique
        alors que c'est la mesure qui est absurde ;
      - `shipped` impose le seuil du manifeste, pour mesurer un modele TEL
        QU'IL EST DEPLOYE et non tel qu'on le recalibrerait.
    """
    if shipped is not None:
        return float(shipped)
    if getattr(detector, "binary", False):
        return 0.5
    native = getattr(detector, "native_threshold", None)
    if native is not None:
        return float(native)
    return float(np.quantile(detector.score(train_frame), q))


def _measure(detector, ev_frame, train_frame, q, episode_starts, shipped=None):
    thr = _threshold(detector, train_frame, q, shipped)
    scores = detector.score(ev_frame)
    y = ev_frame["is_fault"].to_numpy().astype(int)
    return {
        "detector": detector.name,
        "alert_quantile": None if (shipped is not None or getattr(detector, "binary", False)) else q,
        "threshold_source": ("manifeste (tel que deploye)" if shipped is not None
                             else "0.5 (detecteur binaire)" if getattr(detector, "binary", False)
                             else f"natif : {getattr(detector, 'native_threshold')} (seuil produit)"
                             if getattr(detector, "native_threshold", None) is not None
                             else f"quantile {q} des scores d'entrainement"),
        "window": window_metrics(y, scores, thr),
        "episode": episode_metrics(ev_frame, scores, thr),
        "false_alarms": false_alarm_profile(ev_frame, scores, thr),
        "lead_time": lead_times(ev_frame, scores, thr, episode_starts),
    }


def _render_md(report: dict) -> str:
    cfg, rows = report["config"], report["detectors"]
    L = [
        f"# Evaluation — {cfg['dataset']} / {cfg['sensor']}",
        "",
        f"**Genere le** {report['generated_at']} · "
        f"**machines d'evaluation** {', '.join(cfg['eval_machines'])} · "
        f"**classes** {', '.join(cfg['classes'])}",
        "",
        "## Lire ce tableau",
        "",
        "- `eval_set` de v1 est un sur-ensemble de `train` (44,7 % de recouvrement) ;",
        f"  l'evaluation est bornee a {', '.join(cfg['eval_machines'])}, qui n'a jamais servi a l'entrainement.",
        "- Le seuil de chaque detecteur est le **quantile de ses propres scores",
        "  d'ENTRAINEMENT**. Aucun seuil n'est choisi sur l'evaluation.",
        "- `recall@0FA` est sans seuil : le rappel atteignable a zero fausse alarme.",
        "  C'est la colonne qui compare les detecteurs sans arbitrer pour eux.",
        "- ROC-AUC est imprime mais trompeur a cette prevalence — lire PR-AUC.",
        "",
        "## Resultats",
        "",
        "| Detecteur | seuil | PR-AUC | Episodes | IC 95 % | Precision | Rappel | FP | grappes/j | recall@0FA |",
        "|---|---|---|---|---|---|---|---|---|---|",
    ]
    for r in rows:
        w, e, f = r["window"], r["episode"], r["false_alarms"]
        lo, hi = e["episode_recall_ci95_jeffreys"]
        L.append(
            f"| `{r['detector']}` | {w['threshold']} | **{w['pr_auc']}** | "
            f"{e['detected']}/{e['n_episodes']} | [{lo}, {hi}] | "
            f"{w['precision']} | {w['recall']} | {w['fp']} | "
            f"{f['fp_clusters_per_machine_day']} | {w['recall_at_zero_fa']} |"
        )
    w0 = rows[0]["window"]
    L += [
        "",
        f"Prevalence : **{w0['prevalence']:.4%}** — {w0['n_fault']} fenetres de "
        f"panne contre {w0['n_normal']} verifiees normales.",
        "",
        "## Les trois corrections que le comptage naif ne fait pas",
        "",
        f"1. **Grappes.** {rows[0]['false_alarms']['fp_windows']} fenetres alarmantes "
        f"font {rows[0]['false_alarms']['fp_clusters']} evenements : a 60 s de fenetre "
        "sur 10 s de pas, un defaut en allume jusqu'a six.",
        f"2. **Jours observes.** {rows[0]['false_alarms']['covered_days']} jours "
        f"reellement couverts, contre {rows[0]['false_alarms']['calendar_days']} "
        "calendaires. Les trous de telemetrie sont retires.",
        "3. **n effectif.** 83 % de recouvrement : les intervalles sont calcules "
        "sur les blocs independants, pas sur les fenetres.",
        "",
        "## Balayage du seuil",
        "",
        "| Detecteur | q | seuil | episodes | rappel fenetre | FP | grappes/jour |",
        "|---|---|---|---|---|---|---|",
    ]
    for s in report["sweep"]:
        L.append(
            f"| `{s['detector']}` | {s['alert_quantile']} | {s['window']['threshold']} | "
            f"{s['episode']['detected']}/{s['episode']['n_episodes']} | "
            f"{s['window']['recall']} | {s['window']['fp']} | "
            f"{s['false_alarms']['fp_clusters_per_machine_day']} |"
        )
    L += ["", "## Delai de detection", ""]
    for r in rows:
        lt = r["lead_time"]
        L.append(f"- `{r['detector']}` : mediane **{lt['median_lead_time_s']} s**")
    L += [
        "",
        f"> Plancher : {rows[0]['lead_time']['floor_s']} s. Une fenetre de 60 s ne "
        "peut pas alerter plus tot. La regle a seuils, en production, s'applique a "
        "chaque trame (~2 s) : le chemin ML est structurellement plus lent d'environ "
        "une fenetre.",
        "",
    ]
    return "\n".join(L)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="excubia-evaluate")
    ap.add_argument("--dataset", required=True)
    ap.add_argument("--sensor", required=True)
    ap.add_argument("--model", type=Path, help="repertoire d'un modele (manifest.json + joblib)")
    ap.add_argument("--baseline", default="incumbent,abs-deviation,rolling-z",
                    help=f"parmi {sorted(BASELINES)}, separes par des virgules")
    ap.add_argument("--eval-machines", default=None)
    ap.add_argument("--include-classes", default="REAL_FAULT,VERIFIED_NORMAL")
    ap.add_argument("--guard-seconds", type=float, default=0.0)
    ap.add_argument("--alert-quantile", type=float, default=0.99)
    ap.add_argument("--sweep", default=",".join(str(q) for q in DEFAULT_SWEEP))
    ap.add_argument("--out", type=Path, default=Path("reports"))
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)

    spec = load_spec(a.dataset)
    machines = (a.eval_machines.split(",") if a.eval_machines else list(spec.eval_machines))
    classes = a.include_classes.split(",")

    train = load_train(spec, a.sensor)
    ev = _eval_rows(spec, a.sensor, machines, classes, a.guard_seconds)

    print(f"jeu        : {spec.name} / {a.sensor}")
    print(f"fenetrage  : {spec.windower}")
    print(f"train      : {len(train)} fenetres, machines {sorted(train['machine'].unique())}")
    print(f"evaluation : {len(ev)} fenetres, machines {machines}")
    print(f"             {int(ev['is_fault'].sum())} en panne, "
          f"{int((~ev['is_fault'].astype(bool)).sum())} verifiees normales, "
          f"{ev.loc[ev['is_fault'].astype(bool), 'episode_id'].nunique()} episodes")
    if a.dry_run:
        return 0

    detectors = []
    shipped_thresholds: dict[str, float] = {}
    if a.model:
        import joblib
        manifest = json.loads((a.model / "manifest.json").read_text(encoding="utf-8"))
        model = joblib.load(a.model / manifest["artifact"])
        # Le modele dicte ses colonnes : un modele a 6 features score sur 6
        # features. Passer par `feature_matrix` (qui en impose 8) leverait —
        # ce qui vaut mieux qu'un score silencieusement faux, mais empecherait
        # de mesurer les variantes.
        det = IsolationForestDetector(
            model,
            name=f"iforest:{manifest['model_version']}",
            columns=tuple(manifest["feature_columns"]),
        )
        detectors.append(det)
        if "threshold" in manifest:
            shipped_thresholds[det.name] = float(manifest["threshold"])
        print(f"modele     : {manifest['model_version']} "
              f"(entraine sur {manifest.get('trained_on', '?')})")
    for key in [b for b in a.baseline.split(",") if b]:
        # L'incumbent a besoin de SON capteur : son seuil en depend.
        if key == "incumbent":
            detectors.append(ThresholdRuleDetector.for_sensor(a.sensor))
        else:
            detectors.append(BASELINES[key]())

    ep_starts = None
    rows = []
    for d in detectors:
        # Le modele livre est mesure DEUX FOIS : au seuil de son manifeste,
        # qui est ce qui tourne reellement, et recalibre sur l'entrainement
        # reel. L'ecart entre les deux est le resultat le plus instructif du
        # rapport, et il disparaitrait si on n'en gardait qu'un.
        shipped = shipped_thresholds.get(d.name)
        if shipped is not None:
            rows.append(_measure(d, ev, train, a.alert_quantile, ep_starts, shipped))
            recal = _measure(d, ev, train, a.alert_quantile, ep_starts)
            recal["detector"] = d.name + " (recalibre)"
            rows.append(recal)
        else:
            rows.append(_measure(d, ev, train, a.alert_quantile, ep_starts))
    sweep = [
        _measure(d, ev, train, q, ep_starts)
        for d in detectors
        if not getattr(d, "binary", False)
        and getattr(d, "native_threshold", None) is None
        for q in [float(x) for x in a.sweep.split(",") if x]
    ]

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "config": {
            "dataset": spec.name, "sensor": a.sensor,
            "eval_machines": machines, "classes": classes,
            "guard_seconds": a.guard_seconds,
            "alert_quantile": a.alert_quantile,
            "windower": spec.windower,
            "model": str(a.model) if a.model else None,
        },
        "environment": {
            "python": platform.python_version(),
            "numpy": np.__version__, "pandas": pd.__version__,
        },
        "detectors": rows,
        "sweep": sweep,
    }

    run_id = f"{spec.name}-{a.sensor}-{datetime.now(timezone.utc):%Y%m%d-%H%M%S}"
    out = a.out / run_id
    out.mkdir(parents=True, exist_ok=True)
    (out / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    (out / "report.md").write_text(_render_md(report), encoding="utf-8")
    print(f"\necrit : {out}/report.md")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
