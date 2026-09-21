# Isolation Forest — how to use the demo and how Nest/React implement it

**Audience:** Excubia Nest and frontend developers  
**Product rule:** Isolation Forest **is** the detector. There is no 9 A current
threshold in the live product path.  
**SHADOW** only means: the same `alert` boolean, but technicians are not paged
until you promote to ACTIVE.

**MQTT is not the model input.** Train offline on windowed normal data; live,
Nest turns ticks into **60 s windows**, then **8 numbers**, then one score per
window — not one score for a whole sequence. Details in [§2](#2-offline-train-vs-live-mqtt--what-is-actually-the-model-input).

Demo UI: [http://127.0.0.1:8000/](http://127.0.0.1:8000/) (see [service/README.md](../service/README.md)).  
Notebook: [notebooks/01_train_first_model_v2.md](../notebooks/01_train_first_model_v2.md).

---

## 1. What each layer owns

```text
┌─────────────┐     ┌──────────────────┐     ┌─────────────────────┐     ┌──────────┐
│ Jetson MQTT │ --> │ NestJS           │ --> │ Python sidecar      │ --> │ React    │
│ CURRENT     │     │ 60 s window      │     │ Isolation Forest    │     │ display  │
│ 2 s cadence │     │ 8 features       │     │ POST /v1/score      │     │ alert    │
└─────────────┘     └──────────────────┘     └─────────────────────┘     └──────────┘
                           │                           │
                           │ persist window            │ persist score
                           ▼                           ▼
                    Event / readings              scores table
```

| Layer | Owns | Does **not** own |
|---|---|---|
| **Jetson** | MQTT payload (`value`, `timestamp`) | Features, scores, UI |
| **NestJS** | Buffer 60 s / 10 s step, build the 8 features, HTTP to sidecar, persist, technician workflow when ACTIVE | sklearn / `fit()` |
| **Python sidecar** | `feature_matrix` + Isolation Forest + locked threshold | MQTT, React, paging |
| **React** | Draw mean + score, show `alert` | Running the model |

The browser in the demo never trains. Production React never trains either.

---

## 2. Offline train vs live MQTT — what is actually the model input?

This is the part that is easy to mix up. **You do not send MQTT readings into
Isolation Forest.** You also do **not** send the whole 60 s sequence of amperes.
You send **eight numbers** that summarize that sequence.

### Two phases (they never mix)

| Phase | When | Data | What happens |
|---|---|---|---|
| **Train (offline)** | Once, in this ML repo / later on a job | Days of **normal** CURRENT, windowed the same way | `fit(X_train)` on ~25k rows × 8 columns. Lock `THRESHOLD` = train p99. Save the forest. **No MQTT. No alerts.** |
| **Score (live)** | Forever, in production | New MQTT CURRENT ticks | Nest builds **one new window every 10 s**, POSTs 8 numbers, gets `score` + `alert`. **No `fit()`.** |

The live model only answers: *does this 60 s look like the normal envelope we
learned offline?*

```text
OFFLINE (once)
  parquet of healthy windows  →  IsolationForest.fit()  →  frozen MODEL + THRESHOLD

LIVE (every ~10 s)
  MQTT ticks  →  60 s buffer  →  8 features  →  MODEL.score()  →  alert yes/no
```

Retrain is a **new offline job** on more normal data (real SHADOW recordings
later). You do not retrain on live alerts.

### One MQTT message is not a window

A typical CURRENT event is one point:

```text
{ "machine": "MA-SK-02", "sensor": "CURRENT", "value": 3.21, "timestamp": 1710000042 }
```

Cadence is **2 seconds**. Isolation Forest does not see this JSON.

Nest keeps a **per-machine ring buffer** of recent CURRENT points. After 60 s
you have ~30 points. That list is **not** posted to `/v1/score`.

### How a window is built (sliding, overlapping)

```text
time (s)     0    10    20    30    40    50    60    70    80
MQTT ticks   *  *  *  *  *  *  *  *  *  *  *  *  *  *  *  *  *

Window A     [=========== 60 s ===========]     score #1 at t=60
Window B          [=========== 60 s ===========] score #2 at t=70
Window C               [=========== 60 s ===========] score #3 at t=80
```

| Rule | Value | Why |
|---|---|---|
| Length | **60 s** | Several 23 s cut cycles fit in one window |
| Step | **10 s** | New score ~every 10 s (not every 2 s MQTT tick) |
| Overlap | **50 s / 83%** | Consecutive windows share most ticks |
| Points | ~30, accept if ≥ 25 | 2 s cadence; dropouts allowed if gaps ≤ 5 s |

So: **input to the detector is one window at a time**, not the entire machine
history, and not a raw sequence of 30 amperes.

### From 30 readings to 8 numbers (this is the real model input)

Nest compresses the 60 s of CURRENT into the same eight features used at train
time:

```text
30 amperes in [t, t+60)     NOT sent to the forest
        │
        ▼  mean, std, min, max, range, slope
           + deviation (vs frozen baseline)
           + delta_lag1 (vs previous window mean)
        │
        ▼
  x = [3.10, 0.61, 2.4, 4.1, 1.7, 0.001, 0.04, 0.05]     THIS is POSTed
        │
        ▼  IsolationForest.score_samples
  anomaly_score = 0.42
  alert = (0.42 >= 0.70) → false
```

The forest always sees a point in **R⁸**, whether that row came from yesterday’s
parquet or from MQTT five seconds ago.

### What “an alert” means (not a whole sequence)

| Question | Answer |
|---|---|
| One MQTT tick can raise an alert by itself? | **No.** Need a full accepted 60 s window. |
| Do we score the whole day as one sequence? | **No.** One score **per window**, forever. |
| Do we send the 30 raw amperes to Python? | **No.** Only the 8 stats. |
| If 5 windows in a row alert, is that 5 faults? | **No.** They overlap. Treat as **one episode** (debounce in Nest). |

Live timeline:

```text
t=0..60s   first window ready → POST /v1/score → alert false  (Quiet)
t=10..70s  next window        → POST /v1/score → alert false
...
t=100..160s window looks weird → POST /v1/score → alert TRUE  (FLAG this window)
t=110..170s still overlapping → may also TRUE  → same physical event, debounce
```

React charts a **stream of window scores**, not a single “sequence verdict.”

### Tiny example (numbers)

1. Offline: train on 25,908 healthy windows. Threshold = **0.7017**.
2. Live: Nest has 29 CURRENT samples from 12:00:00 to 12:01:00, mean 3.10 A.
3. Nest POSTs the 8 features. Sidecar returns `score=0.42`, `alert=false`.
4. Ten seconds later a new window (12:00:10–12:01:10) is scored independently.
5. If current jumps to ~12 A for 50 s, several overlapping windows will get
   `alert=true`. Nest should merge those into **one** technician event.

---

## 3. How to use the demo UI

Start from the ML repo root:

```powershell
uv sync
uv run python datasets/v2/build.py
uv run uvicorn service.app:app --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000/

### Left — playback (what the live screen will feel like)

This replays held-out machine **MA-SK-02** (healthy simulated CURRENT). In
production Nest will push a new window every ~10 s instead of **Play**.

1. Click **Play**. The black cursor walks the 36 h timeline.
2. Read the five numbers **together**:

| Field | Typical healthy | Meaning |
|---|---|---|
| Hours | 0–36 | Position on the replay |
| Window mean | ~3.1 A | Average CURRENT in that 60 s |
| Anomaly score | ~0.42 | How isolated this window is vs trained normal |
| Threshold | ~0.70 | Train p99 — locked before eval |
| Alert | `false` | `score >= threshold` |

3. Green **Quiet** = typical healthy (median on v2 sits near 0.42).
4. **Red ticks** = windows that crossed the line. On this healthy replay that is
   usually the **1% p99 tail** (false alarms by construction), not a fault.
5. Pause / Reset / Speed are demo-only.

**How to read the chart**

- Blue line — CURRENT window mean (amperes)
- Orange line — anomaly score (higher = more anomalous)
- Dashed line — threshold (~0.70)
- Red ticks — `alert === true`

Do not judge health from the **maximum** orange peak in a long stretch. Use the
**current** score vs threshold, or the **median**. Max of hundreds of healthy
windows almost always kisses p99.

### Right — what React will call

The frontend (and Nest) send **eight window features**, get **score + alert**.

**Healthy check**

1. Leave typical values (mean ~3.3, deviation ~0, …).
2. Click **Score this window**.
3. Expect `"alert": false` and a score around 0.4x.

**Fault check**

1. Click **Inject OverCurrent lab**.
2. Fields jump to `mean=10`, `max=13`, `deviation=15`, …
3. Expect something like:

```json
{
  "anomaly_score": 0.7026,
  "threshold": 0.7017,
  "alert": true,
  "label": "OverCurrent (feature lab)"
}
```

That `alert: true` **is** the product decision. React turns the banner red.
In ACTIVE, Nest starts the technician workflow from the same boolean.

You can edit the eight boxes by hand and click **Score this window** — same
`POST /v1/score` Nest will use.

---

## 4. End-to-end process (production)

```mermaid
flowchart LR
  subgraph edge [Jetson]
    MQTT[MQTT CURRENT every 2s]
  end
  subgraph nest [NestJS]
    Buf[Window buffer 60s / 10s step]
    Feat[Compute 8 features]
    SaveW[Persist readings]
    SaveS[Persist score row]
    Mode{SHADOW?}
    Page[Technician workflow]
  end
  subgraph py [Python sidecar]
    Score[POST /v1/score]
    IF[Isolation Forest]
  end
  subgraph ui [React]
    Draw[Chart mean + score]
    Flag[Alert banner]
  end
  MQTT --> Buf --> Feat --> Score --> IF
  IF --> SaveS
  Buf --> SaveW
  SaveS --> Draw --> Flag
  SaveS --> Mode
  Mode -->|yes| Draw
  Mode -->|no ACTIVE| Page
```

Sequence for one window:

```mermaid
sequenceDiagram
  participant J as Jetson
  participant N as NestJS
  participant S as Sidecar
  participant D as scores table
  participant R as React

  J->>N: CURRENT value + timestamp
  Note over N: Keep last 60s, step 10s<br/>CURRENT only, no interpolation
  N->>N: mean std min max range slope<br/>deviation vs frozen baseline<br/>delta_lag1 vs previous window
  N->>S: POST /v1/score {8 numbers}
  S->>S: feature_matrix + IsolationForest
  S-->>N: {anomaly_score, threshold, alert}
  N->>D: insert score row + modelVersion
  R->>D: poll or websocket
  R->>R: draw line, banner if alert
  alt SHADOW
    N-->>N: do not page, do not create repairOrder
  else ACTIVE
    N->>N: start technician / validation flow
  end
```

---

## 5. What the Nest developer implements

### 5.1 Windowing (same as `excubia_ml.windows`)

See [§2](#2-offline-train-vs-live-mqtt--what-is-actually-the-model-input) for why
MQTT ticks are buffered and not sent raw.

| Parameter | Value |
|---|---|
| Sensor | `CURRENT` only |
| Window | 60 seconds |
| Step | 10 seconds |
| Cadence | 2 s → ~30 points per window |
| Accept | ≥ 25 points, no gap > 5 s |
| Time | Device `timestamp` (epoch seconds), not `createdAt` |

Do **not** interpolate holes. Drop the window if it fails the accept rules.

### 5.2 The eight features (exact names and order)

```text
mean, std, min, max, range, slope, deviation, delta_lag1
```

| Feature | Nest computes |
|---|---|
| `mean` `std` `min` `max` `range` | Stats of CURRENT amperes in the window |
| `slope` | Linear fit vs **real timestamps** (A/s), not row index |
| `deviation` | `(mean - baseline_mean) / baseline_std` for this `machine\|CURRENT` |
| `delta_lag1` | `mean` minus previous accepted window mean (same machine) |

Baseline is **frozen per machine × CURRENT** from that machine’s SHADOW / train
period. Do not recompute it on every window. First window of a series has no
`delta_lag1` — skip scoring that row (same as `add_features`).

Never send `windowStart`, `windowEnd`, or `n_points` into the model.

### 5.3 Call the sidecar

`POST {SIDECAR}/v1/score`

Request:

```json
{
  "mean": 3.28,
  "std": 0.61,
  "min": 2.4,
  "max": 4.1,
  "range": 1.7,
  "slope": 0.0,
  "deviation": 0.04,
  "delta_lag1": 0.05
}
```

Response:

```json
{
  "anomaly_score": 0.43,
  "threshold": 0.7017,
  "alert": false,
  "model": "IsolationForest",
  "sensor": "CURRENT",
  "feature_columns": ["mean", "std", "min", "max", "range", "slope", "deviation", "delta_lag1"]
}
```

Treat `alert` as the product flag: `anomaly_score >= threshold`.

Also useful: `GET /v1/meta` (threshold, feature list, `mode` hint) and `GET /health`.

### 5.4 Persist

Suggested row (names can follow Prisma conventions):

| Column | Why |
|---|---|
| `machineId` | Split and UI |
| `windowStart` | Timeline |
| `anomalyScore` | Chart |
| `threshold` | Chart dashed line (or join from model version) |
| `alert` | Banner + ACTIVE workflow |
| `modelVersion` | Lineage when you retrain |
| `sensorType` | Always `CURRENT` for this model |

### 5.5 SHADOW vs ACTIVE

Same sidecar, same `alert`.

| Mode | Nest does |
|---|---|
| **SHADOW** | Persist + let React show it. **No** page, **no** `repairOrder` from this flag |
| **ACTIVE** | Same persist + start the existing technician / validation-request flow |

Windows overlap ~83% (60 s window, 10 s step). Debounce before creating work:
e.g. require N consecutive `alert=true` or merge into one episode. Do not open
one order per window.

### 5.6 Nest checklist

- [ ] Buffer CURRENT only (do not mix VIBRATION)
- [ ] 60 s / 10 s / min 25 points / max gap 5 s / no interpolation
- [ ] Eight features, `slope` on timestamps, frozen baseline, skip first `delta_lag1`
- [ ] `POST /v1/score`, persist response
- [ ] React reads scores table (or websocket)
- [ ] SHADOW: display only
- [ ] ACTIVE: debounce → technician workflow
- [ ] Fail closed if sidecar is down (log, no silent fake scores)

---

## 6. What the React developer implements

Copy the demo layout:

1. Time series: mean (A) + anomaly score
2. Horizontal line at `threshold`
3. Marker when `alert` is true
4. Banner: Quiet vs FLAG

Data source: the **scores table** (or a Nest `GET /machines/:id/ml-scores`), not
parquet, not sklearn.

Do **not** run Isolation Forest in the browser. Do **not** POST raw MQTT JSON.

---

## 7. Demo endpoints (local sidecar only)

| Method | Path | Use |
|---|---|---|
| GET | `/` | This UI |
| GET | `/health` | Sidecar up |
| GET | `/v1/meta` | Threshold, columns |
| GET | `/v1/playback` | Pre-scored MA-SK-02 points for the chart |
| POST | `/v1/score` | **Production contract** |
| POST | `/v1/demo/overcurrent` | Teaching only — lab fault vector |

Playback and overcurrent-lab are **not** required in production Nest. Only
`/v1/score` (+ health/meta) is.

---

## 8. What not to do

- Run sklearn inside Nest or React
- Send a single MQTT reading as if it were a window
- Mix VIBRATION (0–1 score) into the CURRENT vector
- Treat `anomaly_score` as a probability (`0.70` ≠ 70% chance of fault)
- Page technicians in SHADOW
- Create one `repairOrder` per overlapping window
- Retrain (`fit`) on live alerts — train on **normal** only, offline

---

## 9. One sentence for the team

Buffer CURRENT into 60 s windows every 10 s, compress each window to eight
features, `POST /v1/score`; if `alert` is true show a flag (debounce overlaps).
In SHADOW do not page; in ACTIVE that flag **is** the product alarm. Do not send
raw MQTT or the full ampere sequence to the forest.
