"""`excubia-train` — entrainer un modele, de facon reproductible.

Le protocole anti-fuite est ecrit ici comme FLUX DE CONTROLE, pas comme
consigne : ce module ne charge jamais le fichier d'evaluation. Pas
« le charge sans s'en servir » — ne l'importe pas du tout. `evaluate` est un
autre processus, qui lit un artefact deja ecrit.

    uv run excubia-train --dataset v1-real --sensor CURRENT \\
        --out artifacts/v4-current-real-v1 --model-version v4-current-real-v1
"""

from __future__ import annotations

import argparse
from pathlib import Path

import joblib
import numpy as np

from .. import manifest as mf
from ..datasets import load_spec, load_train
from ..features import FEATURE_COLUMNS, feature_matrix

#: Jeux de features nommes. Tout ce qui n'est pas `all8` casse le contrat de
#: service : `service/columns.py`, `window-features.ts` et les vecteurs temoins
#: lisent huit colonnes DANS CET ORDRE.
FEATURE_SETS = {
    "all8": FEATURE_COLUMNS,
    "no-redundant6": tuple(c for c in FEATURE_COLUMNS if c not in ("range", "deviation")),
    "no-deviation7": tuple(c for c in FEATURE_COLUMNS if c != "deviation"),
}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="excubia-train")
    ap.add_argument("--dataset", required=True)
    ap.add_argument("--sensor", required=True)
    ap.add_argument("--features", default="all8", choices=sorted(FEATURE_SETS))
    ap.add_argument("--alert-quantile", type=float, default=0.99)
    ap.add_argument("--n-estimators", type=int, default=200)
    ap.add_argument("--max-samples", type=int, default=256)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--model-version", default=None)
    ap.add_argument("--assert-threshold", type=float, default=None,
                    help="echoue si le seuil obtenu differe (porte de determinisme)")
    ap.add_argument("--assert-score-digest", default=None)
    a = ap.parse_args(argv)

    from sklearn.ensemble import IsolationForest

    spec = load_spec(a.dataset)
    train = load_train(spec, a.sensor)
    columns = FEATURE_SETS[a.features]

    if a.features == "all8":
        matrix = feature_matrix(train)
    else:
        # Hors du contrat de service : on le dit fort plutot que de laisser
        # un modele a 6 features partir vers un sidecar qui en attend 8.
        print(f"!! jeu de features '{a.features}' ({len(columns)} colonnes) — "
              f"HORS CONTRAT DE SERVICE, non publiable en l'etat")
        matrix = train[list(columns)].to_numpy(dtype=float)
        if not np.isfinite(matrix).all():
            raise SystemExit("features non finies")

    model = IsolationForest(
        n_estimators=a.n_estimators, max_samples=a.max_samples,
        random_state=a.seed, n_jobs=-1,
    ).fit(matrix)

    train_scores = -model.score_samples(matrix)
    threshold = float(np.quantile(train_scores, a.alert_quantile))

    # ═══ L'EVALUATION N'EST PAS CHARGEE ICI ═══
    # Il n'existe pas d'option `--threshold-source eval`. L'absence de
    # l'option est le protocole : un seuil choisi en regardant l'evaluation
    # rend un chiffre qui ne veut plus rien dire.

    a.out.mkdir(parents=True, exist_ok=True)
    version = a.model_version or f"{spec.name}-{a.sensor.lower()}-{a.features}"
    artifact = a.out / f"isolation_forest_{a.sensor.lower()}.joblib"
    joblib.dump(model, artifact)

    probe = matrix[:1000]
    man = mf.build(
        model=model, model_version=version, sensor=a.sensor, threshold=threshold,
        alert_quantile=a.alert_quantile, feature_columns=columns,
        train_machines=sorted(train["machine"].unique()),
        artifact_path=artifact, probe=probe,
        n_train_windows=len(train),
        trained_on="real" if spec.name.startswith("v1") else "synthetic",
        provenance_warning=(
            spec.notes + " Aucun chiffre de rappel n'accompagne ce modele tant "
            "qu'une evaluation n'a pas ete lancee (`excubia-evaluate`)."
        ),
        dataset={
            "name": spec.name, "windower": spec.windower,
            "train_file_sha256": mf.sha256_of(spec.train_file),
        },
    )
    mf.validate(man, artifact, model=model,
                wire_columns=FEATURE_COLUMNS if a.features == "all8" else None)
    mf.write(man, a.out / "manifest.json")

    print(f"modele        : {version}")
    print(f"fenetres      : {len(train)} ({a.features}, {len(columns)} colonnes)")
    print(f"seuil (q={a.alert_quantile}) : {threshold!r}")
    print(f"score_digest  : {man['score_digest'][:16]}…")
    print(f"artefact      : {artifact}  sha256 {man['artifact_sha256'][:16]}…")

    failed = False
    if a.assert_threshold is not None:
        ok = threshold == a.assert_threshold
        print(f"porte seuil   : {'OK' if ok else 'ECHEC'} "
              f"(attendu {a.assert_threshold!r})")
        failed |= not ok
    if a.assert_score_digest and man["score_digest"] != a.assert_score_digest:
        print("porte digest  : ECHEC")
        failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
