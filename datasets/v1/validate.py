#!/usr/bin/env python3
"""
VALIDATION INDEPENDANTE des fichiers produits.  `python3 validate.py`

Ce script ne fait pas confiance a build.py : il relit les parquet livres et
recalcule la verite terrain DIRECTEMENT depuis le SQLite du simulateur. Une
validation qui reutiliserait les objets intermediaires du build ne validerait
que sa propre coherence interne.

Sortie : un rapport, et un code de retour non nul si un controle echoue.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import sqlite3
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
from build import (  # noqa: E402
    GUARD, MACHINE_FAULTS, SQLITE, TRAIN_MACHINES, TS_CUTOFF, UNTRACKED,
    UNTRACKED_MACHINE,
)
from features import (  # noqa: E402
    EVAL_CLASSES, FEATURE_COLUMNS, FORBIDDEN_COLUMNS, METADATA_COLUMNS,
    feature_matrix, verified_normal,
)

ICI = Path(__file__).parent
echecs: list[str] = []


def check(nom: str, ok: bool, detail: str = "") -> None:
    marque = "\033[32mOK\033[0m" if ok else "\033[31mECHEC\033[0m"
    print(f"  {marque:<16}{nom}" + (f"   {detail}" if detail else ""))
    if not ok:
        echecs.append(nom)


def main() -> int:
    tr = pd.read_parquet(ICI / "training_features.parquet")
    ev = pd.read_parquet(ICI / "eval_set.parquet")
    bl = json.load(open(ICI / "baseline.json"))

    # Verite terrain relue a la source, avec les deux normalisations qui
    # avaient piege la premiere relecture d'audit.
    con = sqlite3.connect(f"file:{SQLITE}?mode=ro", uri=True)
    ep = pd.read_sql("SELECT id,matricule,sensorType,faultMode,startedAt,endedAt "
                     "FROM FaultInjectionEpisode WHERE endedAt IS NOT NULL", con)
    con.close()
    ep["sensorType"] = ep.sensorType.str.upper()
    ep["startedAt"] /= 1000.0
    ep["endedAt"] /= 1000.0
    mid = ev[ev.machine == UNTRACKED_MACHINE].machineId.iloc[0]

    print("\n── populations ──")
    for c in EVAL_CLASSES:
        print(f"  {c:<24}{int((ev.eval_class == c).sum()):>7}")
    print(f"  {'TOTAL':<24}{len(ev):>7}")
    check("classes mutuellement exclusives et exhaustives",
          int(ev.eval_class.isin(EVAL_CLASSES).all()) and
          sum((ev.eval_class == c).sum() for c in EVAL_CLASSES) == len(ev))
    check("REAL_FAULT et DROPOUT disjoints",
          int((ev.is_fault & ev.is_dropout).sum()) == 0)
    check("DROPOUT n'est pas compte comme panne",
          bool(((ev.faultMode == "dropout") == ev.is_dropout).all()) and
          bool((~ev[ev.is_dropout].is_fault).all()))
    check("is_fault <=> faultMode dans {target,drift,spike}",
          bool((ev.faultMode.isin(MACHINE_FAULTS) == ev.is_fault).all()))
    check("untracked et in_guard exclus du NORMAL verifie",
          int((verified_normal(ev) & (ev.untracked | ev.in_guard)).sum()) == 0)
    check("aucune fenetre etiquetee par defaut",
          int((ev.episodeId.notna() & (ev.eval_class == "VERIFIED_NORMAL")).sum()) == 0)

    print("\n── entrainement ──")
    print(f"  lignes {len(tr)}   machines {sorted(tr.machine.unique())}"
          f"   capteurs {sorted(tr.sensorType.unique())}")
    check("colonnes = metadonnees + features, rien d'autre",
          list(tr.columns) == METADATA_COLUMNS + FEATURE_COLUMNS,
          str(list(tr.columns)))
    check("aucune etiquette dans le fichier d'entrainement",
          not [c for c in tr.columns
               if c in ("is_fault", "is_dropout", "faultMode", "episodeId",
                        "eval_class", "untracked", "in_guard")])
    check("aucun champ interdit",
          not [c for c in tr.columns if c in FORBIDDEN_COLUMNS])
    check("machines d'entrainement conformes",
          sorted(tr.machine.unique()) == sorted(TRAIN_MACHINES))

    print("\n── separation train / eval ──")
    mach_panne = sorted(ev[ev.is_fault | ev.is_dropout].machine.unique())
    print(f"  machines a panne {mach_panne}")
    check("machines d'entrainement disjointes des machines a panne",
          not set(tr.machine) & set(mach_panne))
    check("aucun machineId d'entrainement ne porte d'episode",
          not set(tr.machineId) & {mid})
    ft = lambda t: dt.datetime.fromtimestamp(t, dt.timezone.utc)
    print(f"  train {ft(tr.windowStart.min()):%Y-%m-%d %H:%M} → "
          f"{ft(tr.windowEnd.max()):%Y-%m-%d %H:%M} UTC")
    print(f"  eval  {ft(ev.windowStart.min()):%Y-%m-%d %H:%M} → "
          f"{ft(ev.windowEnd.max()):%Y-%m-%d %H:%M} UTC")
    posterieurs = int((ep.startedAt > tr.windowEnd.max()).sum())
    print(f"  episodes posterieurs a la fin de l'entrainement : {posterieurs}/{len(ep)}")
    recouvre = len(set(tr.machineId + "|" + tr.sensorType + "|"
                       + tr.windowStart.round(3).astype(str))
                   & set(ev.machineId + "|" + ev.sensorType + "|"
                         + ev.windowStart.round(3).astype(str)))
    print(f"  ATTENTION : eval_set est un SUR-ENSEMBLE du train "
          f"({recouvre} fenetres communes, {100*recouvre/len(ev):.1f} % de l'eval).")
    print( "             Tout taux de fausse alarme doit etre calcule sur "
          f"{UNTRACKED_MACHINE} seule.")

    print("\n── chevauchement episode x fenetre (recalcule depuis le SQLite) ──")
    train_hits = 0
    for e in ep.sort_values("startedAt").itertuples():
        m = ((tr.machineId == mid) & (tr.sensorType == e.sensorType)
             & (tr.windowStart <= e.endedAt + GUARD) & (tr.windowEnd >= e.startedAt))
        recalc = int(((ev.machineId == mid) & (ev.sensorType == e.sensorType)
                      & (ev.windowStart <= e.endedAt) & (ev.windowEnd >= e.startedAt)).sum())
        marque = int((ev.episodeId == e.id).sum())
        train_hits += int(m.sum())
        etat = "OK" if recalc == marque else "ECART"
        print(f"  {e.id[:8]} {e.sensorType:<10}{e.faultMode:<8}"
              f"{ft(e.startedAt):%m-%d %H:%M:%S} +{e.endedAt-e.startedAt:5.1f}s  "
              f"train:{int(m.sum())}  recalcule:{recalc:<3} etiquete:{marque:<3} {etat}")
    check("aucune fenetre d'entrainement ne chevauche un episode", train_hits == 0)
    check("tous les episodes couverts par au moins une fenetre",
          all(int((ev.episodeId == e.id).sum()) > 0 for e in ep.itertuples()))

    print("\n── integrite numerique ──")
    X = feature_matrix(ev, label="eval_set")
    Xt = feature_matrix(tr, label="training_features")
    check("aucun NaN", int(pd.concat([X, Xt]).isna().sum().sum()) == 0)
    check("aucune valeur infinie",
          bool(np.isfinite(np.vstack([X.to_numpy(float), Xt.to_numpy(float)])).all()))
    cle = ev.machineId + "|" + ev.sensorType + "|" + ev.windowStart.round(3).astype(str)
    check("aucune fenetre en double", int(cle.duplicated().sum()) == 0,
          f"{int(cle.duplicated().sum())} doublons")
    check("toutes les fenetres ont >= 25 points", int(ev.n_points.min()) >= 25,
          f"min {int(ev.n_points.min())}")
    check("duree de fenetre constante",
          bool(np.allclose(ev.windowEnd - ev.windowStart, 60.0)))
    check("aucun releve posterieur a la borne d'extraction",
          float(ev.windowEnd.max()) <= TS_CUTOFF + 60.0)

    print("\n── baselines ──")
    combos = set(map(tuple, ev[["machineId", "sensorType"]].drop_duplicates().values))
    for b in bl["baselines"]:
        print(f"  {b['machine']:<9}{b['sensorType']:<10}mean={b['mean']:9.5f} "
              f"std={b['std']:8.5f} fenetres={b['n_windows']:<6}"
              f"releves={b['number_of_source_observations']}")
    check("une baseline par couple (machine, capteur) present dans eval",
          {(b["machineId"], b["sensorType"]) for b in bl["baselines"]} == combos)
    ecart = max(abs(ev[verified_normal(ev)
                       & (ev.machineId == b["machineId"])
                       & (ev.sensorType == b["sensorType"])]["mean"].mean() - b["mean"])
                for b in bl["baselines"])
    check("baseline = moyenne du NORMAL VERIFIE, au bit pres", ecart < 1e-9,
          f"ecart max {ecart:.2e}")
    check("CURRENT et VIBRATION jamais dans la meme baseline",
          len({b["sensorType"] for b in bl["baselines"]}) == 2
          and len(bl["baselines"]) == len(combos))

    print("\n── sillage residuel au-dela de la garde ──")
    vn = ev[verified_normal(ev)]
    apres = vn[vn.sec_since_episode_end.between(GUARD, 180.0, inclusive="neither")]
    print(f"  fenetres VERIFIED_NORMAL entre +{GUARD:.0f} s et +180 s d'une fin "
          f"d'episode : {len(apres)}")
    if len(apres):
        print(f"  |deviation| max sur ces fenetres : {apres.deviation.abs().max():.2f} sigma")
    propre = vn[~vn.sec_since_episode_end.between(0, 180.0)
                | vn.sec_since_episode_end.isna()]
    print(f"  |deviation| max sur le reste du NORMAL verifie : "
          f"{propre.deviation.abs().max():.2f} sigma")
    print(f"  la garde de {GUARD:.0f} s vaut UNE constante de temps AR(1) (phi=0,9, "
          "cadence 2 s),")
    print( "  qui laisse ~37 % de l'excursion. Elargir = passer GUARD a 60 s et "
          "reconstruire un v2.")

    print("\n── empreintes ──")
    for f in sorted(ICI.glob("*")):
        if f.is_file():
            print(f"  {hashlib.sha256(f.read_bytes()).hexdigest()[:16]}  "
                  f"{f.stat().st_size:>9,} o  {f.name}")

    print()
    if echecs:
        print(f"\033[31m{len(echecs)} controle(s) en echec :\033[0m "
              + "; ".join(echecs))
        return 1
    print("\033[32mTous les controles passent.\033[0m")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
