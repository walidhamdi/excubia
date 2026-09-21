# Notebooks

Hands-on walkthroughs for the Excubia ML pipeline.

| Notebook | Guide | Purpose |
|---|---|---|
| [`01_train_first_model_v2.ipynb`](01_train_first_model_v2.ipynb) | [`01_train_first_model_v2.md`](01_train_first_model_v2.md) | First Isolation Forest on dataset v2 simulated normal — pipeline smoke test for developers |

## Run

From the repo root:

```powershell
uv sync
uv run jupyter notebook notebooks/01_train_first_model_v2.ipynb
```

Build the dataset first if parquet is missing:

```powershell
uv run python datasets/v2/build.py
uv run python datasets/v2/validate.py
```

Generated model artifacts land in `datasets/v2/artifacts/` (gitignored).

## Developer demo UI

A FastAPI sidecar replays scored windows and exposes `POST /v1/score` — the
same contract Nest/React would call:

```powershell
uv run uvicorn service.app:app --host 127.0.0.1 --port 8000
```

See [`service/README.md`](../service/README.md). How Nest and React should wire the detector: [`docs/ml-isolation-forest-integration.md`](../docs/ml-isolation-forest-integration.md).
