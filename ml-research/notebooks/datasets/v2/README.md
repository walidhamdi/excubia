# Dataset v2

Seeded normal-only CURRENT for the three dump machines. Physics lives in
`excubia_ml.simulator.generate`; this tree is the v1-shaped skin.

## Build

From the repo root (so `excubia_ml` is on the path):

```
uv run python datasets/v2/build.py
uv run python datasets/v2/validate.py
```

`build.py` writes CURRENT-only `training_features.parquet` (KO-WH-01 + MA-SK-01),
`eval_set.parquet` (MA-SK-02), and `baseline.json` (train machines only). Those
three files are gitignored. `validate.py` writes `dataset_v2_report.md`.

## Copy onto the monorepo

Copy this `datasets/v2/` folder as-is. After the TypeScript simulator is live,
run `queries/*.sql` against Postgres; they are placeholders until then.

Do not mix VIBRATION into the CURRENT parquet. Do not edit `tier1.py` to make
the scoreboard pass.
