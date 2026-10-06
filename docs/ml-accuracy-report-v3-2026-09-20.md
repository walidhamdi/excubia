# v3-current-1m — accuracy report

**Date:** 2026-09-20 · **Model:** `v3-current-1m` · **Sensor:** CURRENT
**Artifact:** `apps/excubia-ml/models/v3-current-1m/isolation_forest_current.joblib`
`sha256 c28faa7b8d08525078830d3470917178c9b422ccd931c12afeb1040f92c5d2af`
**Reproduce:** `ml-research/demo_pipeline/{build_dataset_v3,train_model_v3,episode_eval}.py`
**Raw numbers:** `ml-research/notebooks/datasets/v3/episode_eval_report.json`

---

## Read this first

**Every number below comes from a seeded simulator. This model has never seen a
real Excubia machine.** "1,000,095 training windows" is 57.9 *simulated* days per
machine, not 58 days of plant data, and more draws from the same generator add no
information about real equipment. The fault figures come from synthetic injection
on a held-out machine, not from observed plant failures.

**No accuracy figure appears in this report.** The previous harness printed
93.8%. That was accuracy on an evaluation set that is ~94.5% negatives — a
detector that alerted on *nothing* scores about the same. The same run reported
4.3% recall. Accuracy on a rare-event problem measures the base rate, not the
detector. Use episode recall and false alarms per day.

## Train/eval split

| Machine | Seed | Role |
|---|---|---|
| `KO-WH-01` | 101 | **Train** |
| `MA-SK-01` | 202 | **Train** |
| `MA-SK-02` | 303 | **Eval — held out, never trained on** |

Split by machine, not randomly. Windows overlap 83% (60 s window, 10 s step), so
a random split puts near-duplicate rows on both sides and leaks. Held-out
*machine* asks the question that matters: does normal on a box the forest never
saw still read as normal?

`MA-SK-02` was never in any training set, at any tier. Its baseline is fit on its
own clean series — never borrowed from a training machine, which is a skew worth
0.97% → 2.60% false alarms when done wrong.

## Determinism

The pipeline was rebuilt from scratch, and at the 36-hour tier it reproduces the
deployed v2 model **exactly**:

- threshold `0.7017017824875763` — identical to the last bit
- artifact `sha256 cf3beec6…` — byte-identical to the deployed `v2-current-demo` joblib
- training and eval parquets compare equal row-for-row against the v2 dataset

Same seed, same recipe, same bytes. The larger tiers use a vectorized windower
(26× faster) that is bit-identical on mean/std/min/max/range and agrees with the
reference on slope to under 1e-9 relative.

---

## Headline results — `v3-current-1m`, threshold p99 = 0.6958

> **Update 2026-10-06 (EXCUBIA-25): the served operating point is now p99.9**
> (threshold `0.7059966853865126`, recomputed from the same train scores; set in
> `apps/excubia-ml/models/v3-current-1m/manifest.json`). Same artifact, no
> retrain: 7.6 false alarms/machine/day instead of 44.4, BearingWear 98% → 96%.
> The headline figures below are the p99 measurements as delivered. The stuck-
> sensor rule is now live server-side — see the SensorFailure section.

50 injected episodes per fault type on held-out `MA-SK-02`, seeded anchors, each
starting while the machine is running. An episode counts as detected if **any**
window overlapping it alerts.

| Fault | Episodes detected | Recall | Median latency |
|---|---|---|---|
| **OverCurrent** (step 12 A, 50 s) | **50 / 50** | **100%** | 8 s |
| **BearingWear** (ramp +2.5 A, 2 h) | **49 / 50** | **98%** | 17 min |
| **SensorFailure** (stuck 3.5 A, 120 s) | **0 / 50** | **0%** | never |

On 50,051 clean held-out windows (5.8 days):

- window-level false-positive rate **1.01%** — this is arithmetic, not skill: the
  threshold *is* the 99th percentile of training scores, so ~1% is what it was
  built to do. It is a pipeline check, never a KPI.
- **44.4 distinct false-alarm clusters per machine per day.** Adjacent alerting
  windows merged, because at a 10 s step one event produces up to six overlapping
  alerts. **This is the operational number.**

### What this means, plainly

- **OverCurrent: the model works, and adds nothing.** The existing 9 A threshold
  rule already catches every one of these. Do not sell this as the ML win.
- **BearingWear: this is the entire business case, and it holds.** The ramp peaks
  near 7 A, so the 9 A rule stays silent through all 50 episodes. The model
  catches 49 of them, a median of 17 minutes in. That is the slide.
- **SensorFailure: the model cannot see it, and no amount of data will fix it.**
  See below.
- **At p99 the alert budget is not viable.** 44 false alarms per machine per day
  drowns 1 real fault. See the operating-point table.

## Precision depends on a base rate you have to assume

Precision is not measurable without knowing how often faults actually happen.
Rather than pick one silently, here is the arithmetic at three prevalences, using
mean recall over the fault types the model detects (99%) and 44.4 false alarms/day:

| Assumed fault rate | True positives/day | False alarms/day | Precision |
|---|---|---|---|
| 1 per day | 0.99 | 44.4 | **2.2%** |
| 1 per week | 0.14 | 44.4 | **0.3%** |
| 1 per month | 0.03 | 44.4 | **0.07%** |

Recall is excellent; precision at this threshold is not. That is a **threshold
choice, not a model defect** — and it is fixable without retraining.

## Operating points — same model, different cut

Threshold re-derived from train scores at each quantile. The model is identical
in every row.

| Quantile | Threshold | Window FPR | **False alarms/day** | OverCurrent | BearingWear | BW latency |
|---|---|---|---|---|---|---|
| p99 *(shipped 2026-09-20)* | 0.6958 | 1.01% | **44.4** | 100% | 98% | 17 min |
| p99.5 | 0.6998 | 0.46% | **28.5** | 100% | 98% | 18 min |
| **p99.9** *(served since EXCUBIA-25)* | **0.7060** | **0.10%** | **7.6** | **100%** | **96%** | 18 min |
| p99.95 | 0.7080 | 0.04% | **3.6** | 100% | 90% | 23 min |
| p99.99 | 0.7122 | 0.01% | **1.2** | 100% | 86% | 39 min |

**Recommendation: p99.9.** It cuts false alarms from 44/day to 7.6/day — a 5.8×
reduction — and costs 2 points of BearingWear recall (98% → 96%) with no change
to OverCurrent or latency. The shipped model uses p99 because that is the
protocol v2 established and the threshold is locked before eval is scored;
changing the operating point is a deliberate decision, made with this table, not
a tuning accident.

---

## Dataset size is not the lever — measured, not asserted

Three models, identical hyperparameters (`n_estimators=200`, `max_samples=256`,
`random_state=42`), evaluated on the **same** episodes and the same eval series.

| Train windows | Threshold | OverCurrent | BearingWear | SensorFailure | Window FPR | FA/day |
|---|---|---|---|---|---|---|
| 25,908 *(= v2)* | 0.7017 | 100% | 96% | 0% | 1.03% | 43.1 |
| 100,104 | 0.6984 | 100% | 96% | 0% | 0.99% | 44.2 |
| **1,000,095** | 0.6958 | **100%** | **98%** | **0%** | 1.01% | 44.4 |

**39× more data moved BearingWear recall by 2 points and nothing else.**

The reason is structural, not a tuning failure. With `max_samples=256` and 200
trees, an Isolation Forest fits at most 200 × 256 ≈ 51,000 sampled points no
matter how large the pool is. Growing the pool refines the empirical distribution
the subsamples are drawn from — visible here as the threshold estimate converging
(0.7017 → 0.6984 → 0.6958) — but it does not change what the detector is capable
of seeing. Fitting 1M rows took 1.1 seconds, which is the same fact from a
different angle.

**If asked "why is it more accurate now?", the honest answer is that it is not
materially more accurate — it is better characterised.** What changed is that the
numbers are now episode-level, measured over 150 episodes instead of 3, on a
machine the model never saw, with the false-alarm cost stated in alerts per day.

---

## Known limitation: SensorFailure (stuck sensor) — 0/50, by design of the model

A sensor frozen at 3.5 A is **invisible to this model and always will be.** 3.5 A
is dead centre of the healthy running band; the only tell is that the variance
collapses.

Measured on the 310 windows falling entirely inside a stuck episode: `std` and
`range` are **exactly 0.000000** — a perfectly flat line. The smallest `std` in
the 1M-window training set is 0.004932 and the smallest `range` is 0.017, so
every stuck window sits *below the entire training distribution on both axes*.

And the forest still ranks them at only the **89.0th–91.2th percentile** of
training scores (raw scores 0.535–0.554 against a threshold of 0.696). To alert
on even the most extreme of them you would have to accept an **11.0% false-alarm
rate**. That is not a trade, it is a broken detector.

The failure is instructive: Isolation Forest scores by *local density*, not by
distance from the observed boundary. A point just past the low end of an axis
whose low end is densely populated — idle windows crowd the low-`std` region —
simply does not get isolated. Being off the edge of the training data is not the
same as being isolated, which is why "provably absent from training" and
"detected" are unrelated properties here.

This is a structural property of a density-based, axis-parallel detector, not a
deficiency to be tuned away. Feature engineering was tried previously (adding
`cv = std/mean`, dropping redundant axes) and left it at 0 detections. **The
threshold was not moved to manufacture a hit, and the gap is pinned as a
regression test** (`stuck-sensor-not-detected` in the golden vectors) so nobody
"fixes" the symptom by lowering the cut.

### The fix is a two-line rule, and it was measured

Not part of this model, and not proposed for it. Its home is beside
`classifyCurrent` in `apps/excubia-server/src/mqtt-gateway/sensor-thresholds.ts`.

```
stuck  =  (mean > 1.0) AND (std < 0.10)
```

| Measured on | Result |
|---|---|
| 1,000,095 training windows | **0 firings** |
| 50,051 clean held-out windows | **0 firings** |
| 50 stuck-sensor episodes | **50 / 50 detected (100%)** |

**Zero false positives on 1,050,146 healthy windows; every stuck episode caught.**
The mature architecture is a hybrid — the forest for unknown-unknowns, explicit
physics rules for known failure modes. ~~Implementing this rule is a separate piece
of work and is not included in this delivery.~~ **Implemented (EXCUBIA-25):**
`isStuckCurrent` in `sensor-thresholds.ts`, evaluated by the MQTT gateway on the
same 60 s / 10 s windows (independent of `ML_SCORING_ENABLED`); a stuck window
opens a `CURRENT_STUCK` episode → validation request + HIGH repair order
(`SENSOR_STUCK_CURRENT`).

Note that the existing `LivenessRegistry` does **not** cover this: it detects a
device going *silent*. A sensor stuck at a plausible 3.5 A keeps publishing every
2 s, so liveness sees a healthy device, `classifyCurrent(3.5)` returns `RUNNING`,
and nothing in the system notices.

---

## Deployment

`ML_MODEL_DIR` selects the version; the directory name *is* the version, so
rollback is a redeploy and nothing is overwritten in place.

- `v2-current-demo` and `v2-current-20260825` are **untouched** — verified by checksum.
- `apps/excubia-ml/Dockerfile` and `docker-compose.yml` now point at `v3-current-1m`.
- The sidecar's load-time refusals all pass for v3: artifact sha256, sklearn
  1.9.0, 8 features, feature order.
- An `MlBaseline` row for `v3-current-1m` has been seeded (copied from
  `v2-current-demo`; the machine has not changed, so its baseline has not either).
  **Without it, every window silently downgrades to `mode='BOOTSTRAP'` with a null
  score — rows keep arriving, health stays green, and scoring is off in all but
  name.**
- **SHADOW scoring stays on.** It is the mechanism that collects the real sensor
  data a future model gets trained on. Nothing here disables it.

## What would make the next model actually better

Not more synthetic windows. In order of value:

1. **Real SHADOW telemetry.** Every figure here is synthetic. The `MlWindowScore`
   table persists all 8 features per window specifically so retraining can use the
   service log directly.
2. **Recompute the threshold on real windows.** The current cut is the p99 of a
   simulator's scores.
3. **The flatline rule**, which closes a whole fault class the model cannot reach.
4. **Real fault labels.** There is still no observed-fault episode registry, so
   recall against genuine plant failures remains unmeasured.
