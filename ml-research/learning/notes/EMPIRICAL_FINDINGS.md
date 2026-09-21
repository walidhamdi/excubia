# Empirical findings — measured on your actual data, 2026-09-01

> ## ⚠️ MESURÉ SUR LE SIMULATEUR (dataset v2), PAS SUR L'USINE
>
> « Your actual data » désignait ici `notebooks/datasets/v2/` — la sortie du
> générateur NumPy seedé. **Aucun chiffre de ce document n'a vu une machine
> réelle.**
>
> Quatre de ses conclusions ne se transportent PAS à la télémétrie réelle,
> vérifié le 2026-09-21 sur `datasets/v1` :
>
> | Constat d'ici | Sur le réel |
> |---|---|
> | `mean` est trimodal (0,05 / 3,2 / 4,4 A) | **unimodal**, μ=3,003, σ=0,197 |
> | 13,87 % de fenêtres au repos | **0,00 %** sous 1 A |
> | les ~1 % de fausses alarmes sont des fenêtres de transition | pas de transitions : pas d'état OFF |
> | règle « capteur bloqué » à 0 faux positif sur 38 141 | **66 sur 15 334** (0,43 %) |
> | la séparation par machine est « presque vide » | écart de **2,3×** entre plis LOGO |
>
> Ce qui transporte : `range ≡ max − min`, `corr(mean, deviation) = 1,0`, rang
> 7 sur 8, et `contamination="auto"` inutilisable.
>
> Rien ici n'est faux. Il manquait simplement cette ligne en tête, et quatre
> constats ont été lus comme des propriétés de l'usine pendant trois semaines.
>
> Suite : [`../walkthroughs/04_improvement_experiments.md`](../walkthroughs/04_improvement_experiments.md).

Everything below was **run against your own parquet files and your saved
`isolation_forest_current.joblib`**, not inferred from the docs. Each claim
carries the command that produced it. These findings drive the curriculum.

Reproduction environment (no project venv exists in this folder):

```bash
uv run --with "pandas>=2.2.3" --with "numpy>=2.1" --with pyarrow \
       --with scikit-learn --with joblib python <script>
```

---

## 0. What this folder actually is

This is **not** a folder of learning documents. It is a partial slice of the
Excubia ML repository: 5 markdown files (~60 KB), 20 Python files, 2 parquet
datasets, 1 trained model, 8 test files.

Referenced but **missing** from this slice: `pyproject.toml`, `uv.lock`,
`service/` (the FastAPI sidecar), `docs/superpowers/specs/...` (the design spec
that `01_train_first_model_v2.md` cites as its authority), root `README.md`,
and `.git`. The three `queries/*.sql` files are `SELECT 1;` placeholders.

Consequence: `uv sync` cannot run here, and the design spec that the notebook
guide repeatedly appeals to (§4.2, §5.1, §5.3, §5.4, §5.5) cannot be checked.

---

## 1. The documented numbers are accurate

| Doc claim | Measured | Verdict |
|---|---|---|
| Train rows ~25,908 | **25,908** (12,954 × 2 machines) | ✅ exact |
| Eval rows ~12,954 | **12,954** | ✅ exact |
| Threshold 0.7017 | **0.7017017824875763** = train p99 exactly | ✅ exact |
| Typical healthy ~0.42 | train p50 **0.4234**, eval p50 **0.4242** | ✅ |
| Eval alert rate ~0.0097 | **0.009727** | ✅ |
| No missing values | 0 nulls, 0 duplicate rows | ✅ |
| `n_points` ≥ 25 | min 25, max 30, mean 29.39 | ✅ |

The pipeline does what the guide says it does. The problems below are
**conceptual**, not implementation bugs.

---

## 2. The 8 features are really ~6 features

Correlation and rank analysis on `training_features.parquet`:

```
max |range − (max − min)|          = 0.0          ← exact identity
corr(mean, deviation), per machine = 1.000000000000  ← exact identity
numerical rank of the 8×8 design   = 7 of 8 (last singular value exactly 0)
7th singular value                 = 0.024 (≈0)
first 3 PCs explain                = 96.2% of variance
corr(slope, delta_lag1)            = 0.725
corr(deviation, min) = 0.947,  corr(deviation, max) = 0.937
```

Two of the eight columns carry **zero** independent information:

- `range ≡ max − min` — an exact linear combination of two other features.
- `deviation ≡ (mean − μ) / σ` — an exact **affine** function of `mean`, since
  μ and σ are frozen constants per machine. Correlation is 1.000000000000.

This matters specifically for Isolation Forest, which picks a split feature
**uniformly at random**. Roughly half the available axes (`mean`, `deviation`,
`min`, `max`) encode the same "load level" direction, so about half of all
random splits are spent on load level. The forest is, in effect, mostly a
load-level detector wearing an 8-dimensional costume.

---

## 3. `deviation` z-scores a trimodal variable

Histogram of window `mean` (train):

```
 0.04 A  ████████████████████████████████████████  3,276   ← OFF / STANDBY idle
 3.10 A  ████████████████████████████████████████████████████████████  5,082  ┐ low shift
 3.21 A  ████████████████████████████████████████████████████████  4,774      ┘
 4.23 A  ████████████████████████████████████  3,097                          ┐ high shift
 4.34 A  █████████████████████████████████████████████████  4,195             │
 4.45 A  █████████████████████████████████████  3,177                         ┘
         (sparse transition windows in between)
```

`deviation` is a z-score of this. A z-score summarises "how many standard
deviations from centre" — a statement that means something for a unimodal,
roughly symmetric distribution. Here the "centre" (3.21 A) sits in a **valley
between modes**, and the resulting variable is bounded and lumpy:

```
deviation:  min −2.246   p5 −2.241   p14 −1.520   p15 −1.184   p50 +0.045   p95 +0.905   max +0.960
```

It is effectively a 3-level categorical variable pretending to be continuous.
`deviation = −2.24` does not mean "unusual" — it means "the machine is idle,"
which happens 13.9% of the time.

**Composition of normal:** 13.87% of training windows are idle (`mean` < 1 A),
4.56% are state-transition windows (`std` > 1.5). Train and eval agree to two
decimals (13.88% / 4.57%).

---

## 4. The 1% "false alarms" are not noise — they are transition windows

Splitting held-out eval windows by `alert`:

| | median `mean` | median `std` | median `range` | median `delta_lag1` |
|---|---|---|---|---|
| alert = False | 3.277 | 0.606 | 1.739 | −0.000 |
| **alert = True** | 2.886 | **2.179** | **5.218** | **−0.691** |

And: **0%** of alerting windows are idle windows, versus 14.0% of
non-alerting ones.

So the top 1% of scores is a *systematically identifiable subpopulation*: the
60 s windows that straddle a RUNNING → OFF transition. Fixed-length windowing
over a state machine manufactures these. They are an artifact of the
representation, not a property of the machine.

This changes what the "1% false-alarm rate" means. It is not a random 1% tail
you can shrink by collecting more data — it is a structural consequence of
windowing across state boundaries, and it will reproduce identically on real
hardware.

---

## 5. The held-out-machine split is close to vacuous

The three "machines" are the same generator with different seeds:

```
KO-WH-01  window-mean μ = 3.213214   σ = 1.412017
MA-SK-01  window-mean μ = 3.212632   σ = 1.411871
MA-SK-02  window-mean μ = 3.212452   σ = 1.412594
```

They differ in the fourth decimal place. Scoring confirms it:

```
train p50 0.4234  FA 1.00%
eval  p50 0.4242  FA 0.97%      ← "held-out machine"
```

Training on KO-WH-01 **alone** and scoring the other two gives FA 1.13% and
1.06%. The split is machine-disjoint but **not distribution-disjoint**.

What a genuinely different machine does to the same frozen model:

| Perturbation of MA-SK-02 | eval p50 | false-alarm rate |
|---|---|---|
| none (the project's actual test) | 0.4242 | **0.97%** |
| cycle period 23 s → 29 s | 0.4357 | 1.13% |
| noise ×1.3 (looser mechanics) | 0.5128 | 1.81% |
| +0.5 A sensor calibration offset | 0.5101 | 2.00% |
| +15% load (worn motor) | 0.5596 | **2.60%** |

A 15% load difference — utterly ordinary between two real machines — nearly
triples the alert rate. The guide's claim that the split "mimics deploying to
a new box on the factory floor" is **overclaimed**. It mimics deploying to the
same box on a different day.

**The periodicity result is the sharp one.** Changing the cut cycle from 23 s
to 29 s moves the false-alarm rate by 0.16 pp — essentially nothing. `mean`,
`std`, `min`, `max`, `range` over a 60 s window are near-invariant to cycle
period. Tier-1 fidelity spends an entire check (`cycle_periodicity`, with ACF
lags, prominence floors and harmonic peaks) validating a property that **the
feature vector cannot represent at all**. Any fault whose signature is a change
in cycle timing is invisible to this model by construction.

---

## 6. Fault injection reproduced — and one result contradicts the product stance

Injected on MA-SK-02 at t = 20,000 s, scored with the frozen model and the
locked 0.7017 threshold:

| Fault | windows | alerts | score p50 / max | 9 A rule fires? |
|---|---|---|---|---|
| OverCurrent step (12 A, 50 s) | 10 | **10/10 (100%)** | 0.733 / 0.734 | **yes** |
| BearingWear ramp (+2.5 A over 2 h) | 725 | 22/725 (3.0%) | 0.514 / 0.729 | **no** |
| SensorFailure stuck (flat 3.5 A, 120 s) | 17 | **0/17 (0%)** | 0.523 / 0.560 | no |

Read the third column together with the last one:

- **OverCurrent:** Isolation Forest catches it, and so does the incumbent 9 A
  threshold. ML adds nothing here.
- **BearingWear:** the ramp peaks around 7 A, so the 9 A rule stays silent —
  and the forest still alerts. **This is the entire business case for the ML
  model, and it holds up.**
- **Stuck sensor:** total miss.

---

## 7. Why the stuck sensor is missed — and why the obvious fix fails

The fault vector sits **outside the training range on two axes**:

```
std   = 0.004   train min 0.0056   → below every training window
range = 0.000   train min 0.022    → below every training window
```

And the joint region is *literally empty*:

```
train windows with mean > 1.0 AND std < 0.10  :  0  of  25,908
```

Yet the forest scores it 0.52–0.56, which ranks at the **86th–91st percentile**
of training scores. To alert on it you would have to move the threshold down to
roughly a **9% false-alarm rate**. Not viable.

The reason is the mechanism of the score. Isolation Forest measures how quickly
random axis-parallel splits separate a point, which tracks **local density**,
not distance from the observed boundary. 12.64% of training windows are idle
with `std` < 0.05, so a split near `std ≈ 0` lands the fault inside a dense
crowd of idle windows. Being just past the minimum of an axis whose low end is
densely populated does not isolate you.

I tested the natural feature-engineering fix — it **does not work**:

| Feature set | stuck alerts | healthy FA |
|---|---|---|
| baseline 8 | 0/17 | 1.01% |
| + `cv = std/mean` (9) | 0/17 | 0.92% |
| drop redundant `range`+`deviation` (6) | 0/17 | 1.03% |
| drop redundant + `cv` (7) | 0/17 | 0.93% |

What does work is a two-condition domain rule:

```python
stuck = (window["mean"] > 1.0) & (window["std"] < 0.10)
```

| | fires |
|---|---|
| 25,908 training windows | **0** (0.0000%) |
| 12,233 healthy eval windows | **0** (0.0000%) |
| the 17 stuck-episode windows | **7 (41%)** — one alert per episode is enough |

Zero false alarms on 38,141 healthy windows, and it catches the episode.

**The lesson:** an anomaly that is obvious to a human and provably absent from
the training data can still be invisible to a density-based, axis-parallel
detector — while a two-line physics rule catches it perfectly. The mature
answer is a **hybrid**: the forest for unknown-unknowns, explicit rules for
known physics. This directly qualifies the product stance in
`ml-isolation-forest-integration.md` ("Isolation Forest **is** the detector.
There is no 9 A current threshold in the live product path"). That is a
defensible product *simplification*, but it leaves a documented, reproducible
detection gap.

---

## 8. `contamination="auto"` would be a disaster in serving

```
offset_ = −0.5
sklearn predict() flags as outlier:  train 18.22%,  eval 18.54%
locked p99 threshold flags        :  train  1.00%,  eval  0.97%
```

The guide is right to ignore `predict()` — but the magnitude is worth seeing.
Using sklearn's built-in decision would page technicians on **one window in
five**, roughly every 50 seconds per machine, forever.

---

## 9. The `feature_matrix` docstring's stated mechanism is imprecise

`src/excubia_ml/features.py:1-8` says `window_start` "is a monotonic counter
that an Isolation Forest isolates cleanly, producing credible and entirely
meaningless scores."

Measured — a forest trained on `window_start` alone:

```
p50 = 0.5064   p99 = 0.6416
(the real 8-feature model: p50 = 0.4234, p99 = 0.7017)
```

A uniformly-spaced counter is the *least* isolable variable there is: uniform
density means near-constant path lengths, giving a **flatter** score
distribution, not sharper isolation. The guard is still correct and valuable —
never train on metadata — but the danger is different from the one stated. The
real harm is **dilution**: every random split spent on a meaningless axis is a
split not spent on a physical one, and windows near the start and end of the
recording pick up spurious anomaly scores purely from their position in time.

Worth teaching precisely, because "leakage" and "useless feature" are different
failure modes with different symptoms.

---

## 10. Implicit contracts with no test behind them

- **`window_stats` never sorts.** `src/excubia_ml/windows.py:70-84` calls
  `np.searchsorted` on `group["ts"]` as it arrives. On an unsorted frame this
  silently returns wrong slices rather than raising. The simulator happens to
  emit sorted output; a Postgres `SELECT` without `ORDER BY` would not. The
  `queries/*.sql` files that will eventually feed this are still `SELECT 1;`.
- **`delta_lag1` uses `.diff()` on row order**, not time order
  (`features.py:86-88`, `groupby(..., sort=False)`). Correct today only because
  windowing emits time-ordered rows per group.
- **Window origin is per-machine**, anchored to each machine's first timestamp
  (`windows.py:76-80`), not to a global grid — so windows from two machines are
  not aligned in wall-clock time.

None of these are bugs today. All three are the kind of implicit contract that
breaks silently when the data source changes — which is exactly what is planned
(Postgres, TypeScript simulator, real KOMAX recordings).
