#!/usr/bin/env python3
"""
CONSTRUCTION DU JEU ISOLATION FOREST V1 — LECTURE SEULE des deux bases.

    python3 build.py            reconstruit datasets/v1/ a l'identique
    python3 build.py --dry-run  extrait et calcule, n'ecrit aucun fichier

Le modele n'apprend que du NORMAL. Aucune sortie du detecteur existant
(`Event.state`, `Event.priority`, `Machine.status`, `machineRegime`) n'entre
dans une feature : ce serait circulaire, puisque c'est ce detecteur que le
modele est cense depasser.

DEUX BASES, DEUX ROLES :
  - PostgreSQL `excubia`  -> la telemetrie (ce que la machine a emis)
  - SQLite du simulateur  -> la verite terrain (ce qui a ete injecte)
La seconde ne depend d'aucune decision applicative, c'est ce qui en fait une
reference. Voir queries/ pour les requetes et leurs pieges.

SECURITE. Aucune ecriture n'est emise vers quelque base que ce soit. Le SQLite
est ouvert en `mode=ro`, Postgres n'est atteint qu'en SELECT, et la machine
hote fait tourner DEUX conteneurs Postgres (`excubia-postgres` sur 5432 et
`ytaimgr-postgres`, sans rapport, sur 5433) : `preflight()` refuse de continuer
si la base atteinte ne s'appelle pas `excubia`.
"""
from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import os
import shlex
import sqlite3
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
from features import (  # noqa: E402
    EVAL_CLASSES, EXCLUSION_COLUMNS, FEATURE_COLUMNS, FORBIDDEN_COLUMNS,
    GROUND_TRUTH_COLUMNS, METADATA_COLUMNS,
)

ICI = Path(__file__).parent
QUERIES = ICI / "queries"

# ── Acces aux sources ───────────────────────────────────────────────────────
# Surchargeable par l'environnement pour rejouer ailleurs (autre hote, tunnel,
# psql local). La valeur par defaut correspond au poste de developpement.
PSQL = os.environ.get(
    "EXCUBIA_PSQL", "docker exec -i excubia-postgres psql -U excubia -d excubia")
SQLITE = Path(os.environ.get(
    "SIMULATOR_DB",
    ICI.parents[1] / "apps/jetson-simulator/api/prisma/jetson-simulator.db"))

# ── Parametres FIGES de v1 ──────────────────────────────────────────────────
# Toute modification produit un jeu different : creer v2, ne pas editer ceci.

# Borne d'extraction. Le simulateur publie en continu ; sans borne, une
# extraction rejouee demain renverrait plus de lignes qu'aujourd'hui et v1
# cesserait d'etre reproductible. 1786383535.443 = 2026-08-10 17:38:55 UTC,
# dernier releve present au moment de la construction de v1.
TS_CUTOFF = 1786383535.443

WINDOW = 60.0    # duree d'une fenetre, secondes
STEP = 10.0      # pas de glissement — recouvrement de 83 %
MIN_PTS = 25     # minimum de releves sur les ~30 attendus (cadence 2 s)
GAP_MAX = 5.0    # au-dela, la continuite du processus est rompue
GUARD = 20.0     # sillage exclu apres la fin d'un episode (voir plus bas)

# Modes de faute qui deplacent REELLEMENT le signal. `dropout` n'y figure pas :
# il supprime des emissions sans rien deplacer, c'est une panne de TELEMETRIE.
MACHINE_FAULTS = {"target", "drift", "spike"}

# Machines d'entrainement : celles qui n'ont JAMAIS porte d'episode injecte.
TRAIN_MACHINES = ["MA-SK-01", "KO-WH-01"]

# Periode NON TRACEE : deux campagnes du 7 aout anterieures a la creation de la
# table `FaultInjectionEpisode`. On sait qu'elles contiennent des pannes, on
# ignore lesquelles. Ni normal verifie, ni panne etiquetee — une troisieme
# categorie, et c'est la seule facon honnete de les traiter.
UNTRACKED_MACHINE = "MA-SK-02"
UNTRACKED = (dt.datetime(2026, 8, 7, 12, 0, tzinfo=dt.timezone.utc).timestamp(),
             dt.datetime(2026, 8, 7, 14, 0, tzinfo=dt.timezone.utc).timestamp())


def run_psql(sql: str, **vars_) -> pd.DataFrame:
    """Execute une requete en CSV. Aucune ecriture possible : SELECT seulement."""
    cmd = shlex.split(PSQL) + ["--csv", "-q", "-v", "ON_ERROR_STOP=1"]
    for k, v in vars_.items():
        cmd += ["-v", f"{k}={v}"]
    cmd += ["-f", "-"]
    r = subprocess.run(cmd, input=sql, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"psql a echoue :\n{r.stderr}")
    return pd.read_csv(io.StringIO(r.stdout))


def preflight() -> None:
    """Verifier QUELLE base on atteint avant de lire quoi que ce soit."""
    d = run_psql("SELECT current_database() AS db, current_user AS usr, "
                 "version() AS v;")
    base, usr = d.db.iloc[0], d.usr.iloc[0]
    print(f"  PostgreSQL : base={base} utilisateur={usr}")
    print(f"               {d.v.iloc[0].split(',')[0]}")
    if base != "excubia":
        raise SystemExit(f"ARRET : base '{base}' atteinte, 'excubia' attendue.")
    if not SQLITE.exists():
        raise SystemExit(f"ARRET : SQLite simulateur introuvable — {SQLITE}")
    print(f"  SQLite     : {SQLITE} (mode=ro)")


def charger_episodes(mat2mid: dict[str, str]) -> pd.DataFrame:
    """Verite terrain, normalisee. Les deux pieges de stockage sont ici."""
    con = sqlite3.connect(f"file:{SQLITE}?mode=ro", uri=True)
    try:
        ep = pd.read_sql((QUERIES / "03_fault_episodes.sql").read_text(), con)
    finally:
        con.close()
    ep["sensorType"] = ep["sensorType"].str.upper()   # minuscules en base
    ep["startedAt"] = ep["startedAt"] / 1000.0        # millisecondes -> secondes
    ep["endedAt"] = ep["endedAt"] / 1000.0
    ep["machineId"] = ep["matricule"].map(mat2mid)
    orphelins = ep[ep.machineId.isna()]
    if len(orphelins):
        raise SystemExit(
            f"ARRET : {len(orphelins)} episode(s) dont le matricule jetson n'est "
            f"lie a aucune machine : {sorted(set(orphelins.matricule))}. "
            "Un episode sans machine ne peut pas etre rapproche de la telemetrie.")
    return ep


def ecrire_metadata(stats: dict) -> None:
    """Le contrat, lisible par machine. Genere ICI pour qu'il ne puisse pas
    decrire un jeu different de celui qui vient d'etre ecrit."""
    json.dump(dict(
        version="v1",
        source=dict(
            telemetry=dict(engine="PostgreSQL 16 / TimescaleDB", database="excubia",
                           table="Event", container="excubia-postgres",
                           query="queries/02_events.sql"),
            ground_truth=dict(engine="SQLite", path=str(SQLITE),
                              table="FaultInjectionEpisode", mode="ro",
                              query="queries/03_fault_episodes.sql"),
            machine_map=dict(
                query="queries/01_jetson_machine_map.sql",
                join="Jetson.matricule -> JetsonAssignment (unboundAt IS NULL) -> Machine.id",
                warning="Machine.matricule est un identifiant DIFFERENT du matricule jetson"),
            read_only=True),
        extraction_cutoff=dict(
            ts=TS_CUTOFF,
            utc=dt.datetime.fromtimestamp(TS_CUTOFF, dt.timezone.utc).isoformat(),
            rationale="le simulateur publie en continu ; sans borne, une extraction "
                      "rejouee renverrait plus de lignes que v1"),
        timestamp_field="Event.data.timestamp",
        timestamp_rationale="createdAt est l'heure d'INGESTION serveur ; l'ecart avec "
                            "l'emission atteint 136,5 s, soit plus qu'un intervalle de "
                            "publication. L'utiliser placerait des releves du mauvais "
                            "cote d'une frontiere d'episode.",
        signal_fields={"CURRENT": "data.value", "VIBRATION": "data.anomaly_score"},
        window=dict(seconds=WINDOW, step_seconds=STEP, min_points=MIN_PTS,
                    expected_points=30, max_gap_seconds=GAP_MAX, no_interpolation=True),
        FEATURE_COLUMNS=FEATURE_COLUMNS,
        METADATA_COLUMNS=METADATA_COLUMNS,
        GROUND_TRUTH_COLUMNS=GROUND_TRUTH_COLUMNS,
        EXCLUSION_COLUMNS=EXCLUSION_COLUMNS,
        eval_classes={c: stats[f"class_{c}"] for c in EVAL_CLASSES},
        eval_class_precedence=EVAL_CLASSES,
        exclusion_rules=dict(version="audit-2026-08-10", guard_seconds=GUARD, rules=[
            f"in_guard : chevauche [startedAt, endedAt + {GUARD:.0f} s] — garde "
            "asymetrique, un AR(1) n'anticipe pas",
            f"untracked : machine {UNTRACKED_MACHINE} et fenetre intersectant "
            "[2026-08-07T12:00Z, 2026-08-07T14:00Z]",
            f"fenetre franchissant un trou > {GAP_MAX:.0f} s rejetee",
            f"fenetre de moins de {MIN_PTS} points rejetee, jamais interpolee",
            "untracked et in_guard NE SONT PAS du normal — utiliser "
            "features.verified_normal(), pas ~is_fault"]),
        counts={k: v for k, v in stats.items() if k != "rejected"} | dict(
            rejected=stats["rejected"]),
        split=dict(strategy="par machine, jamais aleatoire",
                   train=TRAIN_MACHINES, evaluation=UNTRACKED_MACHINE,
                   eval_is_superset_of_train=True,
                   warning="eval_set contient les fenetres d'entrainement (44,7 %) : "
                           f"tout taux de fausse alarme doit etre calcule sur "
                           f"{UNTRACKED_MACHINE} seule. Et 7 episodes de panne machine "
                           "seulement : IC sur le rappel ~±30 %."),
        vibration_limitation=dict(
            field="data.anomaly_score",
            issue="deja la sortie d'un modele tournant sur le boitier",
            unknown=["version du modele edge", "seuil edge"],
            training_machines=1,
            consequence="VIBRATION n'est pas comparable a CURRENT : on entraine sur le "
                        "verdict d'un autre modele, non auditable et non reproductible."),
        forbidden_fields=FORBIDDEN_COLUMNS,
        dependencies=dict(python="3.12.3", pandas="3.0.5", numpy="2.5.2",
                          pyarrow="25.0.1", requirements="requirements.txt"),
    ), open(ICI / "dataset_metadata.json", "w"), indent=2, ensure_ascii=False)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true",
                    help="tout calculer sans ecrire de fichier")
    args = ap.parse_args()

    print("── sources ──")
    preflight()

    carte = run_psql((QUERIES / "01_jetson_machine_map.sql").read_text())
    mat2mid = dict(zip(carte.jetson_matricule, carte.machineId))
    print(f"  {len(mat2mid)} boitiers affectes a une machine")

    raw = run_psql((QUERIES / "02_events.sql").read_text(), ts_cutoff=TS_CUTOFF)
    stats = {"source_events": len(raw)}
    print(f"  {len(raw)} releves CURRENT/VIBRATION jusqu'a "
          f"{dt.datetime.fromtimestamp(TS_CUTOFF, dt.timezone.utc):%Y-%m-%d %H:%M:%S} UTC")

    ep = charger_episodes(mat2mid)
    print(f"  {len(ep)} episodes de faute injectee\n")

    def episodes_for(mid, st):
        return ep[(ep.machineId == mid) & (ep.sensorType == st)]

    def overlap(t0, t1, sub, guard=0.0):
        """Episode chevauchant la fenetre.

        Le garde n'etend la zone d'exclusion QU'APRES la fin. C'est
        volontairement asymetrique : un processus AR(1) n'anticipe pas, rien ne
        contamine les fenetres qui precedent l'injection, tandis que la
        relaxation contamine celles qui la suivent.
        """
        for e in sub.itertuples():
            if t0 <= e.endedAt + guard and t1 >= e.startedAt:
                return e
        return None

    # ── Fenetrage ───────────────────────────────────────────────────────────
    rejets = {"points<25": 0, "trou>5s": 0}
    lignes = []
    for (mid, st), g in raw.groupby(["machineId", "sensorType"], sort=True):
        g = g.sort_values("ts")
        ts, sig = g["ts"].to_numpy(), g["signal"].to_numpy()
        machine = g["machine"].iloc[0]
        sub = episodes_for(mid, st)
        t = ts[0]
        while t + WINDOW <= ts[-1]:
            t0, t1 = t, t + WINDOW
            i0 = np.searchsorted(ts, t0, "left")
            i1 = np.searchsorted(ts, t1, "right")
            wt, wv = ts[i0:i1], sig[i0:i1]
            t += STEP
            if len(wt) < MIN_PTS:
                # Presque toujours une fenetre qui tombe DANS un trou de
                # telemetrie, pas un defaut de qualite. Voir README.
                rejets["points<25"] += 1
                continue
            if len(wt) > 1 and np.max(np.diff(wt)) > GAP_MAX:
                # Un trou signifie que le runner s'est arrete : l'AR(1) repart
                # de sa moyenne, la continuite du processus est rompue.
                rejets["trou>5s"] += 1
                continue
            e_strict = overlap(t0, t1, sub)           # verite terrain
            e_guard = overlap(t0, t1, sub, GUARD)     # zone d'exclusion
            fins = [e.endedAt for e in sub.itertuples() if e.endedAt <= t0]
            lignes.append(dict(
                machineId=mid, machine=machine, sensorType=st,
                windowStart=t0, windowEnd=t1, n_points=len(wt),
                mean=float(wv.mean()), std=float(wv.std(ddof=1)),
                min=float(wv.min()), max=float(wv.max()),
                range=float(wv.max() - wv.min()),
                slope=float(np.polyfit(wt - wt[0], wv, 1)[0]),  # pente sur le TEMPS reel
                episodeId=e_strict.id if e_strict else None,
                faultMode=e_strict.faultMode if e_strict else None,
                in_guard=e_guard is not None,
                untracked=(machine == UNTRACKED_MACHINE
                           and t1 >= UNTRACKED[0] and t0 <= UNTRACKED[1]),
                sec_since_episode_end=(t0 - max(fins)) if fins else np.nan,
            ))

    df = pd.DataFrame(lignes)
    stats["candidate_windows"] = sum(rejets.values()) + len(df)
    stats["valid_windows"] = len(df)
    stats["rejected"] = rejets

    # ── Populations ─────────────────────────────────────────────────────────
    df["is_fault"] = df["faultMode"].isin(MACHINE_FAULTS)
    df["is_dropout"] = df["faultMode"] == "dropout"
    # NORMAL VERIFIABLE : ni episode, ni sillage, ni plage non tracee.
    df["is_normal"] = (~df["in_guard"]) & (~df["untracked"])

    # Classe d'evaluation, par PRECEDENCE. Une fenetre de panne est aussi
    # `in_guard` (la garde englobe l'episode) : REAL_FAULT doit l'emporter.
    df["eval_class"] = np.select(
        [df.is_fault, df.is_dropout, df.untracked, df.in_guard],
        ["REAL_FAULT", "DROPOUT", "UNTRACKED", "IN_GUARD"],
        default="VERIFIED_NORMAL")

    # ── Baseline : par machine x capteur, sur le NORMAL VERIFIE SEUL, FIGEE ──
    baseline = {}
    for (mid, st), g in df[df.is_normal].groupby(["machineId", "sensorType"]):
        baseline[f"{mid}|{st}"] = dict(
            machineId=mid, machine=g["machine"].iloc[0], sensorType=st,
            mean=float(g["mean"].mean()), std=float(g["mean"].std(ddof=1)),
            number_of_source_observations=int(g["n_points"].sum()),
            n_windows=int(len(g)),
            timestamp_range=[float(g.windowStart.min()), float(g.windowEnd.max())],
        )

    bmean = df.apply(lambda r: baseline[f"{r.machineId}|{r.sensorType}"]["mean"], axis=1)
    bstd = df.apply(lambda r: baseline[f"{r.machineId}|{r.sensorType}"]["std"], axis=1)
    df["deviation"] = (df["mean"] - bmean) / bstd
    # delta_lag1 : jamais a travers une frontiere machine ou capteur.
    df = df.sort_values(["machineId", "sensorType", "windowStart"])
    df["delta_lag1"] = df.groupby(["machineId", "sensorType"])["mean"].diff().fillna(0.0)

    train = df[df.is_normal & df.machine.isin(TRAIN_MACHINES)]
    train_out = train[METADATA_COLUMNS + FEATURE_COLUMNS].copy()
    eval_out = df[METADATA_COLUMNS + FEATURE_COLUMNS + GROUND_TRUTH_COLUMNS
                  + EXCLUSION_COLUMNS + ["eval_class"]].copy()

    stats.update(
        train_windows=len(train_out), eval_windows=len(eval_out),
        **{f"class_{c}": int((df.eval_class == c).sum()) for c in EVAL_CLASSES})

    if args.dry_run:
        print("── --dry-run : aucun fichier ecrit ──")
    else:
        train_out.to_parquet(ICI / "training_features.parquet", index=False)
        eval_out.to_parquet(ICI / "eval_set.parquet", index=False)
        json.dump(dict(version="v1", baselines=list(baseline.values()),
                       exclusion_rules_version="audit-2026-08-10",
                       timestamp_field="Event.data.timestamp"),
                  open(ICI / "baseline.json", "w"), indent=2)
        ecrire_metadata(stats)

    print("── resultat ──")
    print(f"  releves source          {stats['source_events']}")
    print(f"  fenetres candidates     {stats['candidate_windows']}")
    print(f"  fenetres valides        {stats['valid_windows']}")
    print(f"    rejet <25 points      {rejets['points<25']}")
    print(f"    rejet trou >5 s       {rejets['trou>5s']}")
    for c in EVAL_CLASSES:
        print(f"  {c:<22}{stats[f'class_{c}']}")
    print(f"  -> entrainement         {stats['train_windows']}")
    print(f"  -> evaluation           {stats['eval_windows']}")


if __name__ == "__main__":
    main()
