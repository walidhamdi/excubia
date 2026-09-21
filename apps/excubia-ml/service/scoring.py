"""Load the Isolation Forest, refuse to serve it if anything about it is off.

The refusals matter more than the scoring. A sidecar that loads a model it
cannot vouch for and answers 200 to every request is worse than one that will
not start: the first fails silently for months, the second fails at deploy.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Any, Mapping

import joblib
import numpy as np
import sklearn

from .columns import FEATURE_COLUMNS

DEFAULT_MODEL_DIR = (
    Path(__file__).resolve().parent.parent / "models" / "v2-current-20260825"
)


def active_model_dir() -> Path:
    """The directory this process would actually serve.

    Same precedence as `Detector.__init__`: ML_MODEL_DIR wins, else the
    default. Tests import this rather than DEFAULT_MODEL_DIR -- otherwise
    `pytest` validates v2-current-20260825 no matter which model is deployed,
    so running the suite after a version swap proves nothing about the
    directory being served.
    """
    return Path(os.getenv("ML_MODEL_DIR") or DEFAULT_MODEL_DIR)


class ModelRefused(RuntimeError):
    """The artefact on disk is not the one the manifest describes."""


class Detector:
    """One loaded model, its threshold, and the demo playback.

    Deliberately NOT a wrapper around `excubia_ml.features.feature_matrix`,
    despite that function documenting itself as the single door to `fit()`.
    Two reasons: it is a pandas API being handed one row at a time, and it
    prints a line on every call — one stdout line per score, forever. The
    single-door guarantee lives in `tests/test_column_order.py` instead, where
    it also covers the manifest, which an import could not.
    """

    def __init__(self, model_dir: Path | str | None = None) -> None:
        self._dir = Path(model_dir or os.getenv("ML_MODEL_DIR") or DEFAULT_MODEL_DIR)
        self._model: Any = None
        self._manifest: dict[str, Any] = {}
        self._playback: list[dict[str, Any]] = []

    # ---- lifecycle -------------------------------------------------------

    def ready(self) -> bool:
        return self._model is not None

    def load(self) -> None:
        manifest_path = self._dir / "manifest.json"
        if not manifest_path.is_file():
            raise ModelRefused(f"no manifest at {manifest_path}")
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

        artefact = self._dir / manifest["artifact"]
        digest = hashlib.sha256(artefact.read_bytes()).hexdigest()
        if digest != manifest["artifact_sha256"]:
            raise ModelRefused(
                f"{artefact.name} does not match its manifest: "
                f"{digest} != {manifest['artifact_sha256']}"
            )

        # REFUSE, not warn. Unpickling a tree ensemble under a different
        # scikit-learn succeeds and then returns different numbers — the
        # canonical case of a load that looks fine and silently is not.
        expected = manifest["sklearn_version"]
        if sklearn.__version__ != expected:
            raise ModelRefused(
                f"model was trained on scikit-learn {expected}, this process "
                f"has {sklearn.__version__}. Pin the version or ship a new model."
            )

        model = joblib.load(artefact)
        if model.n_features_in_ != len(FEATURE_COLUMNS):
            raise ModelRefused(
                f"model expects {model.n_features_in_} features, "
                f"the wire contract has {len(FEATURE_COLUMNS)}"
            )
        if tuple(manifest["feature_columns"]) != FEATURE_COLUMNS:
            raise ModelRefused(
                "manifest feature order differs from the wire contract: "
                f"{manifest['feature_columns']} != {list(FEATURE_COLUMNS)}"
            )

        self._model = model
        self._manifest = manifest
        self._playback = []

    # ---- what the model knows about itself -------------------------------

    @property
    def threshold(self) -> float:
        """Read from the manifest, never from the environment.

        An env var would let the threshold move without the model version
        moving with it, and `modelVersion` on every persisted score would stop
        identifying what produced that score.
        """
        return float(self._manifest["threshold"])

    @property
    def model_version(self) -> str:
        return str(self._manifest["model_version"])

    @property
    def meta(self) -> dict[str, Any]:
        m = self._manifest
        return {
            "model_version": self.model_version,
            "model": m["model"],
            "sensor": m["sensor"],
            "feature_columns": list(FEATURE_COLUMNS),
            "threshold": self.threshold,
            "alert_quantile": m["alert_quantile"],
            "sklearn_version": m["sklearn_version"],
            "score_transform": m["score_transform"],
            "train_machines": m["train_machines"],
            # Surfaced on the API on purpose. Anything consuming this service
            # should be able to discover, without reading a document, that the
            # model has never seen a real machine.
            "trained_on": m["trained_on"],
            "provenance_warning": m["provenance_warning"],
            # Les SEULS chiffres de detection qui existent, et ce ne sont pas
            # des chiffres de rappel : trois episodes construits a la main sur
            # des donnees synthetiques. La prose du manifest le dit, et elle est
            # servie telle quelle plutot que resumee en un pourcentage — un
            # « 32/752 » lisse en « 4 % » perdrait exactement ce qui compte.
            #
            # `.get()` et non `m[...]` : les manifests des versions successives
            # ne portent pas tous ces cles (`v2-current-demo` n'a pas de
            # `measured_detection`). Une cle absente doit donner « inconnu » en
            # bout de chaine, jamais un KeyError qui rendrait la version
            # inservable pour le seul affichage de ses metriques.
            "measured_detection": m.get("measured_detection"),
            "n_train_windows": m.get("n_train_windows"),
            "n_eval_windows": m.get("n_eval_windows"),
        }

    @property
    def eval_playback(self) -> list[dict[str, Any]]:
        """Held-out machine, scored — for the demo chart and the contract test."""
        if not self._playback:
            path = self._dir / "eval_playback.json"
            rows = json.loads(path.read_text(encoding="utf-8"))
            out = []
            for row in rows:
                scored = self.score_features(row["features"])
                out.append(
                    {
                        "hours": row["hours"],
                        "mean": row["mean"],
                        "window_start": row["window_start"],
                        "score": scored["anomaly_score"],
                        "alert": scored["alert"],
                    }
                )
            self._playback = out
        return self._playback

    # ---- scoring ---------------------------------------------------------

    def score_features(self, features: Mapping[str, float]) -> dict[str, Any]:
        if not self.ready():
            self.load()

        missing = [c for c in FEATURE_COLUMNS if c not in features]
        if missing:
            raise ValueError(f"missing features: {missing}")

        row = np.array([[float(features[c]) for c in FEATURE_COLUMNS]], dtype=float)
        if not np.isfinite(row).all():
            bad = [c for c, v in zip(FEATURE_COLUMNS, row[0]) if not np.isfinite(v)]
            raise ValueError(f"non-finite features: {bad}")

        # THE NEGATION. `score_samples` returns roughly -0.42 on a healthy
        # window and rises toward 0 as points get more normal — the opposite
        # direction to the threshold. Returning it unnegated yields
        # `alert=false` on every window forever, and looks perfectly healthy
        # from the outside. Recorded in the manifest as `score_transform`.
        anomaly_score = float(-self._model.score_samples(row)[0])

        return {
            "anomaly_score": anomaly_score,
            "threshold": self.threshold,
            "alert": anomaly_score >= self.threshold,
            "model": self._manifest["model"],
            "model_version": self.model_version,
            "sensor": self._manifest["sensor"],
            "feature_columns": list(FEATURE_COLUMNS),
        }


detector = Detector()


# A window that genuinely crosses the threshold, lifted from a real injection
# and re-windowed — see `tools/emit_golden_vectors.py:overcurrent_lab`.
#
# It is NOT hand-built, and hand-building one does not work: a made-up "12 A
# plateau" vector scores 0.636 and never alerts, at 10 A, 12 A or 14 A alike.
# Outside the training envelope every tree isolates the point at the same
# depth, so the score saturates below the threshold. Only a window carrying the
# real std / range / delta_lag1 combination of a transition trips the detector.
#
# `tests/test_golden_vectors.py` re-checks this against the fixture, so the
# literal cannot drift away from the pipeline that produced it.
OVERCURRENT_LAB: dict[str, float] = {
    "mean": 10.902724137931033,
    "std": 2.797156577880878,
    "min": 3.544,
    "max": 12.0,
    "range": 8.456,
    "slope": 0.09886802880589511,
    "deviation": 5.444282992049926,
    "delta_lag1": 1.2656551724137906,
}
