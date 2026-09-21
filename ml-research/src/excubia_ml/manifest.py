"""Construire un manifeste que le sidecar accepte — et le verifier ICI.

`Detector.load()` (apps/excubia-ml/service/scoring.py) REFUSE de charger un
modele dont le manifeste est incomplet ou incoherent. C'est une bonne chose,
mais le refus arrive au deploiement. Ce module rejoue les memes controles au
moment de la CONSTRUCTION : un manifeste invalide doit echouer la ou on peut
encore le corriger.
"""

from __future__ import annotations

import hashlib
import json
import platform
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

#: Lues par `Detector.load()` — leur absence empeche le chargement.
REQUIRED_BY_LOADER = ("artifact", "artifact_sha256", "sklearn_version", "feature_columns")

#: Lues par `Detector.meta` en acces DIRECT (KeyError, pas `.get()`).
REQUIRED_BY_META = (
    "model", "sensor", "threshold", "alert_quantile", "score_transform",
    "train_machines", "trained_on", "provenance_warning",
)


def sha256_of(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def score_digest(model, probe: np.ndarray) -> str:
    """Empreinte du COMPORTEMENT, pas des octets.

    Le sha256 d'un pickle depend de la version de joblib et des attributs
    picklés — pas de ce que le modele calcule. Deux constructions identiques
    de la meme recette ont deja produit `1386ceda…` et `cf3beec6…` tout en
    reproduisant le seuil 0.7017017824875763 au bit pres.

    Cette empreinte-la, elle, est portable : deux modeles qui s'accordent
    dessus rendent les memes scores sur toute entree que les arbres
    distinguent.
    """
    scores = -model.score_samples(probe)
    return hashlib.sha256(np.ascontiguousarray(scores, dtype="<f8").tobytes()).hexdigest()


def build(*, model, model_version, sensor, threshold, alert_quantile,
          feature_columns, train_machines, artifact_path, trained_on,
          provenance_warning, dataset, n_train_windows, probe,
          measured_detection=None, report_run_id=None) -> dict:
    import sklearn
    return {
        "model_version": model_version,
        "model": type(model).__name__,
        "sensor": sensor,
        "sklearn_version": sklearn.__version__,
        "artifact": artifact_path.name,
        "artifact_sha256": sha256_of(artifact_path),
        "score_digest": score_digest(model, probe),
        "score_probe": {"source": "train", "rows": int(len(probe)), "order": "file"},
        "hyperparameters": {
            k: v for k, v in model.get_params().items()
            if k in ("n_estimators", "max_samples", "random_state", "contamination")
        },
        "score_transform": "-score_samples",
        "score_transform_note": (
            "anomaly_score = -model.score_samples(X). Plus grand = plus anormal. "
            "predict() et decision_function() ne sont JAMAIS appeles : ils passent "
            "par contamination='auto', qui etiquette ~18 % des fenetres saines "
            "comme aberrantes."
        ),
        "feature_columns": list(feature_columns),
        "window": {
            "seconds": 60.0, "step_seconds": 10.0, "min_points": 25,
            "expected_points": 30, "max_gap_seconds": 5.0,
            "interval": "half-open [start, start+60)", "no_interpolation": True,
        },
        "alert_quantile": alert_quantile,
        "threshold": threshold,
        "threshold_note": (
            f"quantile {alert_quantile} des scores d'ENTRAINEMENT, fige avant "
            f"que l'evaluation soit scoree."
        ),
        "train_machines": list(train_machines),
        "n_train_windows": int(n_train_windows),
        "trained_on": trained_on,
        "provenance_warning": provenance_warning,
        "dataset": dataset,
        "build_env": {
            "python": platform.python_version(),
            "numpy": np.__version__,
            "sklearn": sklearn.__version__,
        },
        "built_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        **({"measured_detection": measured_detection} if measured_detection else {}),
        **({"report_run_id": report_run_id} if report_run_id else {}),
    }


def validate(manifest: dict, artifact_path: Path, model=None,
             wire_columns: tuple[str, ...] | None = None) -> None:
    """Rejoue chaque refus de `Detector.load()`, au moment de la construction."""
    missing = [k for k in (*REQUIRED_BY_LOADER, *REQUIRED_BY_META) if k not in manifest]
    if missing:
        raise ValueError(f"manifeste incomplet, le sidecar refusera : {missing}")

    actual = sha256_of(artifact_path)
    if actual != manifest["artifact_sha256"]:
        raise ValueError(
            f"sha256 discordant : manifeste {manifest['artifact_sha256'][:12]}… "
            f"contre fichier {actual[:12]}…"
        )

    import sklearn
    if manifest["sklearn_version"] != sklearn.__version__:
        raise ValueError(
            f"sklearn {manifest['sklearn_version']} dans le manifeste, "
            f"{sklearn.__version__} installe : depickler entre versions REUSSIT "
            f"et rend d'autres nombres."
        )

    n = len(manifest["feature_columns"])
    if model is not None and getattr(model, "n_features_in_", n) != n:
        raise ValueError(
            f"le modele attend {model.n_features_in_} features, le manifeste en "
            f"declare {n}"
        )

    if wire_columns is not None and tuple(manifest["feature_columns"]) != tuple(wire_columns):
        raise ValueError(
            "ordre de colonnes different du contrat de service :\n"
            f"  manifeste : {manifest['feature_columns']}\n"
            f"  contrat   : {list(wire_columns)}\n"
            "Le sidecar lit le vecteur par POSITION ; un ordre different donne "
            "des scores plausibles et faux."
        )


def write(manifest: dict, path: Path) -> None:
    path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
                    encoding="utf-8")
