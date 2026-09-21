"""The HTTP contract, and the refusals.

The refusals get more tests than the happy path on purpose. A sidecar that
serves a model it cannot vouch for, and answers 200 to everything, fails
silently for months; one that refuses to start fails at deploy, in front of
the person who caused it.
"""

import json
import shutil

import pytest
from fastapi.testclient import TestClient

from service.app import app
from service.scoring import Detector, ModelRefused, active_model_dir, detector


def manifest() -> dict:
    """The manifest of the dir actually being served.

    These tests used to pin v2-current-20260825's literals, which meant
    they passed no matter which model was deployed. Pinning against the
    active manifest keeps the contract -- the served numbers must match the
    artifact on disk -- while letting the suite validate a version swap.
    """
    return json.loads((active_model_dir() / "manifest.json").read_text())

HEALTHY = {
    "mean": 3.28,
    "std": 0.61,
    "min": 2.4,
    "max": 4.1,
    "range": 1.7,
    "slope": 0.0,
    "deviation": 0.04,
    "delta_lag1": 0.05,
}


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_health_reports_the_loaded_version(client):
    body = client.get("/health").json()
    assert body["status"] == "ok"
    assert body["model_loaded"] is True
    assert body["model_version"] == manifest()["model_version"]


def test_meta_publishes_the_threshold_and_the_provenance(client):
    meta = client.get("/v1/meta").json()
    # The threshold the service applies must be the one the artifact shipped
    # with -- never an environment override, never a rounded copy.
    assert meta["threshold"] == manifest()["threshold"]
    assert meta["feature_columns"] == list(HEALTHY)
    assert meta["score_transform"] == "-score_samples"
    # Anything consuming this service must be able to discover, without reading
    # a document, that the model has never seen a real machine.
    assert meta["trained_on"] == "synthetic"


def test_meta_carries_the_only_detection_numbers_that_exist(client):
    """The detection figures are served, and they are NOT a recall figure.

    A dashboard asked to show "model accuracy" will otherwise compute one from
    whatever it can reach. These three lines are the honest answer: three
    hand-built synthetic episodes, one of which the forest misses entirely.
    Served as the manifest's own prose, because "0/17 windows" carries the
    result and a rounded percentage does not.
    """
    meta = client.get("/v1/meta").json()

    detection = meta["measured_detection"]

    overcurrent = next(k for k in detection if k.startswith("overcurrent"))
    stuck = next(k for k in detection if "stuck" in k)

    # Something is caught...
    assert not str(detection[overcurrent]).startswith("0/")
    # ...and the one that is not caught says so in its first characters, so a
    # card renders the gap instead of averaging it away.
    assert str(detection[stuck]).startswith("0/")

    assert meta["n_train_windows"] == manifest()["n_train_windows"]
    assert meta["n_eval_windows"] == manifest()["n_eval_windows"]


def test_score_returns_the_documented_shape(client):
    body = client.post("/v1/score", json=HEALTHY).json()
    assert set(body) == {
        "anomaly_score",
        "threshold",
        "alert",
        "model",
        "model_version",
        "sensor",
        "feature_columns",
    }
    assert body["alert"] is False
    assert body["anomaly_score"] < body["threshold"]


def test_batch_scores_in_order(client):
    body = client.post("/v1/score/batch", json=[HEALTHY, HEALTHY]).json()
    assert len(body) == 2
    assert body[0]["anomaly_score"] == body[1]["anomaly_score"]


def test_a_misspelled_feature_is_rejected_not_defaulted(client):
    """`extra="forbid"` turns a caller typo into a 422 instead of a wrong score."""
    payload = dict(HEALTHY)
    payload["deltaLag1"] = payload.pop("delta_lag1")
    assert client.post("/v1/score", json=payload).status_code == 422


def test_a_missing_feature_is_rejected(client):
    payload = dict(HEALTHY)
    del payload["slope"]
    assert client.post("/v1/score", json=payload).status_code == 422


def test_metadata_columns_are_refused_as_features(client):
    """`window_start` must never reach the model, not even as an extra field."""
    payload = dict(HEALTHY, window_start=1_786_000_000.0)
    assert client.post("/v1/score", json=payload).status_code == 422


def test_non_finite_features_are_refused(client):
    payload = dict(HEALTHY, deviation=float("inf"))
    # FastAPI/pydantic rejects a non-finite float in JSON before we see it;
    # either way the window is refused rather than scored.
    assert client.post("/v1/score", content=json.dumps(payload).encode()).status_code in (
        400,
        422,
    )


# ---- the refusals that protect the numbers --------------------------------


def test_a_tampered_artefact_is_refused(tmp_path):
    """sha256 mismatch means the bytes are not the ones the manifest describes."""
    model_dir = tmp_path / "model"
    shutil.copytree(detector._dir, model_dir)
    artefact = model_dir / "isolation_forest_current.joblib"
    artefact.write_bytes(artefact.read_bytes() + b"\x00")

    with pytest.raises(ModelRefused, match="does not match its manifest"):
        Detector(model_dir).load()


def test_a_foreign_sklearn_version_is_refused(tmp_path):
    """Unpickling a tree ensemble across versions succeeds and returns other
    numbers. Refusing is the only safe reading of a version mismatch."""
    model_dir = tmp_path / "model"
    shutil.copytree(detector._dir, model_dir)
    manifest_path = model_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    manifest["sklearn_version"] = "0.24.2"
    manifest_path.write_text(json.dumps(manifest))

    with pytest.raises(ModelRefused, match="scikit-learn 0.24.2"):
        Detector(model_dir).load()


def test_a_reordered_manifest_is_refused(tmp_path):
    """Column order is positional in the model. A swapped pair scores every
    window wrongly while every request still returns 200."""
    model_dir = tmp_path / "model"
    shutil.copytree(detector._dir, model_dir)
    manifest_path = model_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    cols = manifest["feature_columns"]
    cols[0], cols[1] = cols[1], cols[0]
    manifest_path.write_text(json.dumps(manifest))

    with pytest.raises(ModelRefused, match="feature order"):
        Detector(model_dir).load()


def test_a_missing_manifest_is_refused(tmp_path):
    with pytest.raises(ModelRefused, match="no manifest"):
        Detector(tmp_path).load()
