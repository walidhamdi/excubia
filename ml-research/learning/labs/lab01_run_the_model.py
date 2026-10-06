"""Lab 01 — run the production model and look at what it says.

    .venv/bin/python learning/labs/lab01_run_the_model.py

Three things, in order:
  1. load the exact model the sidecar serves (apps/excubia-ml/models/v3-current-1m)
  2. score every window of the held-out machine MA-SK-02 (normal data only)
  3. send one window to the LIVE sidecar on :8001 and check it gives the same number
"""

from __future__ import annotations

import json
import time
import urllib.request
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]  # ml-research/
MODEL_DIR = ROOT.parent / "apps/excubia-ml/models/v3-current-1m"
EVAL = ROOT / "notebooks/datasets/v3/1m/eval_set.parquet"
SIDECAR = "http://localhost:8001/v1/score"

manifest = json.loads((MODEL_DIR / "manifest.json").read_text())
model = joblib.load(MODEL_DIR / manifest["artifact"])
COLS = manifest["feature_columns"]
THRESHOLD = manifest["threshold"]

print(f"model      {manifest['model_version']}  ({manifest['model']}, {model.n_estimators} trees)")
print(f"features   {COLS}")
print(f"threshold  {THRESHOLD:.4f}   (alert when anomaly_score >= threshold)\n")

# --- 2. score the held-out machine -------------------------------------------
ev = pd.read_parquet(EVAL)
t0 = time.time()
# score_transform in the manifest: anomaly_score = -score_samples(X). Higher = stranger.
scores = -model.score_samples(ev[COLS].to_numpy())
print(f"scored {len(ev):,} windows of {ev['machine'].iloc[0]} in {time.time() - t0:.1f}s")

alerts = scores >= THRESHOLD
print(f"alerts     {alerts.sum():,} / {len(ev):,}  = {alerts.mean():.2%}   <- this data has NO faults")
print("score percentiles:")
for q in (0, 1, 25, 50, 75, 99, 100):
    print(f"   p{q:<3} {np.percentile(scores, q):.4f}")

ev = ev.assign(anomaly_score=scores)
show = ["window_start", "mean", "std", "min", "max", "slope", "delta_lag1", "anomaly_score"]
print("\nthe 3 most 'normal' windows:")
print(ev.nsmallest(3, "anomaly_score")[show].round(3).to_string(index=False))
print("\nthe 3 most 'abnormal' windows (still healthy data!):")
print(ev.nlargest(3, "anomaly_score")[show].round(3).to_string(index=False))

# --- 3. same window through the live HTTP sidecar ----------------------------
row = ev.iloc[0]
body = json.dumps({c: float(row[c]) for c in COLS}).encode()
req = urllib.request.Request(SIDECAR, body, {"Content-Type": "application/json"})
try:
    live = json.loads(urllib.request.urlopen(req, timeout=3).read())
    print(f"\nlive sidecar  anomaly_score={live['anomaly_score']:.6f}  alert={live['alert']}")
    print(f"local python  anomaly_score={row['anomaly_score']:.6f}")
except OSError as e:
    print(f"\nsidecar not reachable on :8001 ({e}) — start it with scripts/demo-up.sh")
