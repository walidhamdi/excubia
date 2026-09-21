"""The HTTP surface. Eight numbers in, one score out.

The whole product contract is `POST /v1/score`; `/health` and `/v1/meta` exist
to make the caller's failure handling and version pinning possible. Nothing
here trains, windows, or reads a database — NestJS owns all of that.
"""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, Field

from .columns import FEATURE_COLUMNS
from .scoring import ModelRefused, detector

@asynccontextmanager
async def lifespan(api: FastAPI):
    # Best effort. A refusal here must NOT stop the process from binding its
    # port: otherwise `/health` cannot report why the model is unavailable and
    # the caller sees a connection refused instead of a diagnosable 503.
    try:
        detector.load()
    except Exception as exc:  # noqa: BLE001 - surfaced through /health
        api.state.load_error = str(exc)
    yield


app = FastAPI(
    title="Excubia ML sidecar",
    version="1.0.0",
    summary="Isolation Forest scoring for CURRENT windows",
    lifespan=lifespan,
)


class ScoreRequest(BaseModel):
    """One 60-second window, already compressed to eight features.

    `extra="forbid"` is load-bearing. Without it a typo in the caller —
    `deltaLag1` instead of `delta_lag1` — would be silently ignored, the field
    would take a default, and the window would be scored against a feature the
    caller never sent. With it, the same typo is a 422 the caller cannot miss.
    """

    model_config = ConfigDict(extra="forbid")

    mean: float
    std: float
    min: float
    max: float
    range: float
    slope: float
    deviation: float = Field(
        description="(window mean - baseline mean) / baseline std, "
        "against that machine's OWN frozen baseline."
    )
    delta_lag1: float = Field(
        description="This window's mean minus the previous ACCEPTED window's "
        "mean. A rejected window must not advance the lag."
    )


class ScoreResponse(BaseModel):
    anomaly_score: float
    threshold: float
    alert: bool
    model: str
    model_version: str
    sensor: str
    feature_columns: list[str]


def score(body: ScoreRequest) -> ScoreResponse:
    """Score one window. Importable and callable without an HTTP server."""
    try:
        result = detector.score_features(body.model_dump())
    except ModelRefused as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    return ScoreResponse(**result)


@app.get("/health")
def health(response: Response) -> dict[str, Any]:
    """503 until the model is loaded — this is what makes fail-closed work.

    The Nest client treats any non-200 as "no score for this window", writes
    the window with a null score, and moves on. That behaviour is only correct
    if this endpoint refuses to say OK while the model is missing.
    """
    ok = detector.ready()
    if not ok:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return {
        "status": "ok" if ok else "unavailable",
        "model_loaded": ok,
        "model_version": detector.model_version if ok else None,
        "error": getattr(app.state, "load_error", None) if not ok else None,
    }


@app.get("/v1/meta")
def meta() -> dict[str, Any]:
    if not detector.ready():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "model not loaded")
    return detector.meta


@app.post("/v1/score", response_model=ScoreResponse)
def score_endpoint(body: ScoreRequest) -> ScoreResponse:
    return score(body)


@app.post("/v1/score/batch", response_model=list[ScoreResponse])
def score_batch(bodies: list[ScoreRequest]) -> list[ScoreResponse]:
    """Needed by the parity harness, which replays ~13k windows.

    Cheap to add now, awkward to retrofit once a caller exists.
    """
    return [score(b) for b in bodies]


@app.get("/v1/playback")
def playback() -> list[dict[str, Any]]:
    """Held-out machine, scored. Demo and teaching only — not a production path."""
    if not detector.ready():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "model not loaded")
    return detector.eval_playback


@app.get("/")
def root() -> dict[str, Any]:
    return {
        "service": "excubia-ml",
        "contract": "POST /v1/score",
        "feature_columns": list(FEATURE_COLUMNS),
        "docs": "/docs",
    }
