# GAPS_TO_FILL

What a strong ML engineer would know that is absent from your folder. Ordered by
**expected damage to your project**, not by textbook order. Each gap names the
evidence that it is real here, not merely absent in general.

Three sources feed this: static analysis of all 20 Python files and 5 documents,
measurements on your own parquet and saved model, and web research against
primary sources.

---

## Tier 1 — Will break your project

### G1 · You have no way to know whether the detector works

**Evidence:** there is no recall, no precision, no PR curve, no lead time, and
no episode-level metric anywhere in the repo. The only number reported is a
false-alarm rate on normal-only data, which the guide itself correctly labels
"not a KPI."

**What is missing:** the entire evaluation canon for time-series anomaly
detection — and specifically the knowledge that the *standard* protocol is
broken. Kim et al. (AAAI 2022) showed that the near-universal **point-adjustment**
protocol lets a **random** anomaly score reach state-of-the-art scores. Wu &
Keogh (TKDE 2023) showed the common benchmarks are flawed enough to create "the
illusion of progress." You are about to enter this literature at exactly the
point where naive metrics mislead most.

**What you need:** range/episode-based precision and recall, detection latency,
false alarms per machine per week (the number an operations team will actually
veto on), and PR-AUC rather than ROC-AUC. At a 1% anomaly rate, ROC-AUC 0.95 can
mean single-digit precision.

**Curriculum:** L14.1–14.3.

---

### G2 · The 8 features are computed twice, in two languages, with no parity test

**Evidence:** `ml-isolation-forest-integration.md` §5.2 instructs the Nest
developer to compute the baseline "per machine × CURRENT from **that machine's**
SHADOW / train period." `build.py:17-24` does something different: the dict
comprehension re-keys both train baselines to `"CURRENT"`, they collide, **last
one wins**, and the eval machine silently inherits **MA-SK-01's** statistics. I
confirmed this numerically — eval `deviation` has mean −0.000132 and std
1.000551, which matches MA-SK-01's baseline exactly and not KO-WH-01's.

A Nest developer following the document would compute a different `deviation`
than training produced. Same feature name, two definitions, one network boundary
between them. `_scoring_baseline` has **zero test coverage**.

**What is missing:** training/serving skew as a named discipline. Google's Rules
of ML #29–#32 are directly on point: reuse code between training and serving,
or log serving features and train on those. Feature stores exist for precisely
this, and their defining capability is the point-in-time (AS-OF) join, not
caching.

**Curriculum:** L16.1.

---

### G3 · Serving windows are not the windows you trained on

**Evidence:** training windows are built offline from complete history, and on
dataset v2 **every single one is complete** — I verified that all 12,955
candidate windows are accepted and only the first is dropped (for `delta_lag1`).
Live, Nest builds a window every 10 s from a ring buffer, where the newest
window can be partial, and MQTT ticks can arrive late.

Your acceptance rules (≥25 points, no gap >5 s) exist for exactly this, but
they have **never fired on real data** — the simulator's dropout logic caps
consecutive drops at one, so the maximum realised gap is 4 s and the minimum
point count stays at 25. The rejection machinery is taught and tested but
completely unexercised.

**What is missing:** the distinction between the training distribution of the
features and the serving distribution. If late-arriving data makes serving
windows systematically sparser than training windows, `std`, `range`, and
`slope` all shift, and your frozen p99 threshold no longer means 1%.

**Curriculum:** L16.1, L9.1.

---

### G4 · The threshold is frozen, in-sample, and has no guarantee

**Evidence:** `THRESHOLD = np.quantile(train_scores, 0.99)` where `train_scores`
are scored on the **same 25,908 rows the forest was fit on**. There is no
calibration split. Locking before eval was the right instinct; the statistic
itself is weaker than it looks.

**What is missing:** three things. (a) In-sample quantiles are optimistically
low. (b) A quantile has no finite-sample coverage guarantee — **conformal
prediction** provides exactly that guarantee from a held-out calibration set.
(c) A static threshold drifts. **SPOT/DSPOT** (Siffer et al., KDD 2017) fits a
Generalized Pareto Distribution to peaks-over-threshold with the desired risk
`q` as the only parameter, and DSPOT handles drift. That is the direct,
citable upgrade path from train-p99.

I measured the practical consequence: a +15% load difference on the eval machine
— an ordinary difference between two real machines — moves the realised alarm
rate from 0.97% to 2.60%.

**Curriculum:** L13.1–13.3.

---

### G5 · No baseline model has ever been fitted

**Evidence:** `grep` for `.fit(`, `score_samples`, `contamination` across every
`.py` file in the repo returns **only a docstring**. The modelling step exists
solely in notebook cells. No rolling z-score, no comparison against the 9 A
rule, nothing.

**Why it matters:** you cannot claim Isolation Forest is the right choice
without the comparison, and I have already measured that the answer is
*mixed* — on the step overcurrent the 9 A rule fires too (ML adds nothing); on
the bearing ramp the rule stays silent and the forest alerts (ML wins); on the
stuck sensor both fail and a two-line rule beats both.

**Curriculum:** L12.1.

---

## Tier 2 — Will mislead your conclusions

### G6 · No profiling step exists, and it hid three real problems

**Evidence:** nothing in the repo computes a histogram, a correlation matrix, or
a rank. Consequently nobody noticed that `mean` is trimodal, that
`corr(mean, deviation) = 1.000000000000` exactly, or that the design matrix has
**rank 7 of 8** with the smallest singular value exactly zero (`range ≡ max −
min`) and the next one ≈ 0.024.

**Curriculum:** L1.1–1.3, L8.2.

---

### G7 · Missing-data theory is never named

**Evidence:** your dropout handling is genuinely good — reject, never
interpolate, and `windows.py` says why. But MCAR/MAR/MNAR appear nowhere, and
the mechanism is never argued.

**Why it matters here:** telemetry dropout is almost never MCAR. Comms loss
correlated with load, sensor saturation blanking, and maintenance blackouts are
MAR at best and often MNAR — the sensor drops out *because* the value went
extreme. Under MNAR, dropping affected windows is not neutral; it systematically
removes the windows most likely to contain the fault. **You would be discarding
your positives.**

Also absent: missingness as a feature. `fraction_valid_in_window` and
`time_since_last_valid` belong in your 8 features and are not there — and
`n_points`, which carries some of that information, is explicitly **forbidden**.

The precision to get right: MAR does *not* mean "missingness is random." It
means missingness is conditionally independent of the *unobserved* values given
the *observed* ones. And MAR vs MNAR is **not testable** from the data.

**Curriculum:** L3.1–3.4.

---

### G8 · Robust statistics are absent, and one fact would have changed your design

**Evidence:** `deviation` uses mean and standard deviation — both with 0%
breakdown. No median, no MAD, no IQR anywhere.

Two facts worth the module on their own:

- A sample z-score is algebraically bounded by `|z| ≤ (n−1)/√n`. **For n < 11, a
  3-sigma rule can never fire.** Your windows hold ~30 points, so this is close.
- **MAD = 0 whenever more than half a window is constant** — which is exactly
  your stuck-sensor case. The robust z-score becomes `inf` or `NaN`. Any
  MAD-based rule you write needs an epsilon guard.

**Curriculum:** L4.2–4.3.

---

### G9 · Your features cannot see the property Tier 1 works hardest to validate

**Evidence:** `check_cycle_periodicity` is the most mathematically elaborate
check in the codebase — ACF with a biased estimator, a prominence floor scaled
by sinusoid geometry, harmonic confirmation, smallest-qualifying-lag selection.
Meanwhile I measured that changing the cut cycle from 23 s to 29 s moves the
false-alarm rate by **0.16 percentage points**. `mean`, `std`, `min`, `max`, and
`range` over 60 s are near-invariant to cycle period.

You validate periodicity carefully and then throw it away. Any fault whose
signature is a timing change is invisible by construction.

Two further findings in the same area: `_running` matches `"RUNNING"` literally
and therefore **excludes `PEAK`**, so the periodicity check only ever sees
low-shift data; and integer-lag quantisation reports the true 23 s period as
**22.0 s** in the committed report, unexplained.

**What is missing:** spectral and autocorrelation features (dominant frequency,
band power, ACF peak height, cycle count, state-share), and `tsfresh` as the
standard tool — along with the warning that its FRESH filter uses the target and
must live inside the CV loop.

**Curriculum:** L7.5, L8.1.

---

### G10 · No cross-validation, anywhere

**Evidence:** zero splitters used. One split, one number, no error bar.

**What is missing:** `GroupKFold` / `LeaveOneGroupOut` (with 3 machines, LOGO
gives you 3 folds today), `TimeSeriesSplit` — and specifically its **`gap`**
parameter, which is the most-ignored argument in sklearn's time-series API and
the one that matters when consecutive windows overlap by 83%. Also rolling-origin
evaluation (Hyndman & Athanasopoulos §5.10) and nested CV.

**Curriculum:** L11.

---

### G11 · Leakage is understood as one thing, not eight

**Evidence:** your defences are real — `feature_matrix()`, train-only
`fit_baseline`, threshold locked before eval. But they are three specific habits,
not a framework.

Mapped onto Kapoor & Narayanan's taxonomy (*Patterns* 2023), your
machine-disjoint split addresses **L3.2** (non-independence) only. Unaddressed
or unstated: **L1.2** (preprocessing before split — your baseline *is* fitted
before the split, safely, but the reason is never written down), **L1.4**
(duplicates — 83% overlapping windows are near-duplicates and nothing checks the
split seam), **L2** (feature legitimacy at prediction time), **L3.1** (temporal
ordering — your split is by machine only; time is not respected within a
machine).

Four of eight, unguarded.

**Curriculum:** L10.1–10.6.

---

## Tier 3 — Career-level gaps

### G12 · The reality gap is not addressed

Your five Tier-1 checks verify that simulated data has the right *structure*,
and the module docstring is admirably honest that this is "necessary, not
sufficient." But structural fidelity says nothing about **failure physics**. A
simulator can match every marginal and every correlation and still omit the way
real machines actually break. A detector validated on simulated anomalies can
miss every real one.

The only test that counts is: train on sim, detect held-out **real** anomalies.
Your doc calls this Tier 3 and defers it. That deferral is the largest open risk
in the project, and it should be stated as such.

---

### G13 · Historian compression may have already corrupted your features

If real KOMAX data arrives via a process historian, it is almost certainly
**deadband/swinging-door compressed** and then linearly reconstructed on read.
Thornhill, Choudhury & Shah (*J. Process Control*, 2004) show this "interferes
with many types of data-driven analyses" and — usefully — give an algorithm to
**detect piecewise-linear compression during preprocessing**.

If your CURRENT tag is compressed, then `std`, `range`, and `slope` are
artifacts of the compressor, not the machine. This check should run before the
first real-data model.

Related and unaddressed: aliasing (a 25 Hz bearing fault sampled at 0.5 Hz folds
down and looks like slow drift), quantisation collapsing variance onto a lattice,
and **sensor drift vs process drift** — indistinguishable from one tag, and the
thing that will move your frozen threshold.

---

### G14 · Categorical, text, and date handling — absent, and genuinely absent

Excubia has no categorical features at all. This is the one part of the canon
your project cannot teach you: encoding, high cardinality, unseen categories at
serving, cross-fitted target encoding, date parsing and time zones.

One trap worth pre-loading: **never target-encode machine ID** in a
machine-disjoint design. Every test machine falls back to the global mean, so
the feature is useless at test time while inflating training performance.

**Curriculum:** L6, taught on external data.

---

### G15 · No pipeline abstraction, and no test on the modelling step

`build.py` is a hand-rolled sequence. There is no `sklearn.Pipeline`, no
`ColumnTransformer`, no custom transformer. More seriously, **nothing in the
test suite touches `fit`, `score_samples`, or the threshold** — the modelling
step could regress silently.

Also missing: unsupervised model selection. With no labels, how do you choose
`max_samples` or the window length? The honest answers are a small hand-labelled
set, ensembling over hyperparameters, or — and this is your best unused asset —
**selecting with injected anomalies from the simulator you already have.**

**Curriculum:** L15, L12.5.

---

### G16 · Data-quality dimensions are implicit

Your Tier-1 checks *are* data-quality engineering, and better than most. But the
vocabulary is missing, and one distinction is worth having: **validity** (the
value conforms to format and range — you can check this at scale) versus
**accuracy** (the value describes reality — you generally cannot check this
without an external reference). Most tooling only ever checks validity.

Also absent: schema validation as a library (`pandera`, Great Expectations),
Google's "Data Validation for ML" (Breck et al., MLSys 2019) and its key idea
that the schema is *inferred, versioned, and co-evolved* rather than written
once, and physical-constraint checks — dimensional analysis, conservation laws,
cross-sensor consistency — which are the only checks that catch accuracy
failures, because physics supplies the external reference a pure data pipeline
lacks.

---

## The five smallest fixes with the largest payoff

Ranked by (impact × confidence) ÷ effort. All are hours, not weeks.

| # | Fix | Where | Why |
|---|---|---|---|
| 1 | Assert timestamps are sorted | `windows.py:70` | `np.searchsorted` on unsorted input returns silent garbage. The Postgres queries that will feed this are still `SELECT 1;` with no `ORDER BY`. |
| 2 | Test `_scoring_baseline` | `build.py:17` | Zero coverage on the function whose last-wins collision decides which machine's baseline the eval set inherits. |
| 3 | Count rejected windows | `windows.py:88` | You cannot audit how much of a real dump was discarded. `extract.py` already does this properly with `SkipCounts` — the asymmetry is one layer deep. |
| 4 | Drop `range` and `deviation` | `features.py:19` | Both are exact functions of other columns. Measured: removing them leaves the false-alarm rate at 1.03% vs 1.01%. You lose nothing and stop spending random splits on duplicate axes. |
| 5 | Add the stuck-sensor rule | new | `(mean > 1.0) & (std < 0.10)` fires **0 times** on 38,141 healthy windows and catches the episode the forest ranks at only the 86th–91st percentile. |

---

## What I could not verify

Stated plainly so you do not over-trust this document:

- **The design spec is missing.** `01_train_first_model_v2.md` appeals to
  §4.2, §5.1, §5.3, §5.4 and §5.5 of
  `docs/superpowers/specs/2026-08-23-excubia-ml-fault-detection-design.md`,
  which is not in this folder. Every claim sourced to the spec is unchecked.
- **`service/` is missing**, so the serving contract in
  `ml-isolation-forest-integration.md` could not be tested against code.
- **Three of eight test files cannot run here** — `test_datasets_v2.py`,
  `test_simulator_handoff.py` and `test_service.py` all resolve paths into
  directories that do not exist in this slice.
- **No real machine data exists yet**, so every transfer claim is a prediction.
