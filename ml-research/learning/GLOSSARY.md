# GLOSSARY

Every entry: **simple** → **technical** → **example (from Excubia where
possible)** → **related** → **common misconception**.

Grows as we teach. Terms marked ⚑ are ones where the common misconception is
present in your current project or docs.

---

## Grain & dataset design

### Grain (unit of analysis)
**Simple:** what one row means.
**Technical:** the set of attributes that uniquely identifies a row; the level
of aggregation at which the table is defined.
**Example:** in `training_features.parquet` the grain is
`(machine, sensor, window_start)` — one accepted 60 s CURRENT window. It is
**not** one MQTT reading, and it is **not** one machine.
**Related:** [unit of prediction], [primary key], [overlap].
**Misconception ⚑:** that the grain is obvious. Getting it wrong makes every
downstream count, metric, and confidence interval wrong at once.

### Unit of prediction
**Simple:** what one model output refers to.
**Technical:** the entity to which a single prediction is attached, which may
differ from the unit of observation.
**Example:** Excubia observes readings (2 s) but predicts on windows (60 s,
stepped 10 s). One score per window, forever — never one verdict per day.
**Related:** [grain], [episode].
**Misconception:** that observation and prediction share a grain. Windowing is
precisely the operation that separates them.

### Overlap
**Simple:** consecutive rows sharing raw data.
**Technical:** with window length `L` and step `s`, adjacent windows share
`(L−s)/L` of their observations.
**Example:** 60 s / 10 s ⇒ **83% overlap**; each raw reading contributes to 6
windows.
**Related:** [effective sample size], [L1.4 duplicate leakage], [episode].
**Misconception ⚑:** that 12,954 eval windows are 12,954 independent trials.
They are not, so a binomial confidence interval on the false-alarm rate is far
too narrow.

### Episode
**Simple:** one real-world event, however many windows it spans.
**Technical:** a contiguous interval of ground truth, the unit at which
recall and lead time must be computed.
**Example:** a 50 s overcurrent plateau produces **10 alerting windows** — that
is one episode, not ten faults.
**Related:** [range-based precision/recall], [debounce], [point adjustment].
**Misconception ⚑:** counting windows as events. It inflates both true and
false positives.

---

## Data quality

### Validity vs accuracy
**Simple:** validity = the value is *possible*; accuracy = the value is *true*.
**Technical:** validity is conformance to a defined format, type, range or
domain. Accuracy is correspondence to the real-world state being measured.
**Example:** a CURRENT reading of 7.5 A is **valid** (in range, right dtype,
on the mA grid). Whether the machine actually drew 7.5 A is **accuracy**, and no
amount of schema checking can tell you.
**Related:** [data quality dimensions], [physical constraint check].
**Misconception:** that validation tooling measures data quality. It measures
validity and consistency. Accuracy needs an external reference — a second
sensor, a physical law, a calibration record.

### Structural fidelity ⚑
**Simple:** the simulated data has the right *shape*.
**Technical:** agreement between simulated and real data on distributional and
structural properties — modality, periodicity, idle share, quantisation.
**Example:** your Tier-1 battery, 5/5 on all three machines.
**Related:** [reality gap], [sim-to-real].
**Misconception ⚑:** that passing means the simulator is realistic. Your own
`tier1.py` docstring says it best: *"necessary, not sufficient."* Structural
fidelity says nothing about **failure physics** — a simulator can match every
marginal and still model breakage wrongly.

---

## Missing data

### MCAR / MAR / MNAR
**Simple:** three reasons data goes missing.
**Technical:** with response indicator `R`, **MCAR**: `P(R|Y) = P(R)`. **MAR**:
`P(R|Y_obs, Y_mis) = P(R|Y_obs)`. **MNAR**: neither.
**Example:** Excubia drops 2% of readings uniformly at random — MCAR *by
construction in the simulator*. Real telemetry dropout rarely is: comms loss
correlated with load, or a sensor blanking *because* the value went extreme,
is MNAR.
**Related:** [ignorability], [missingness indicator].
**Misconception:** that MAR means "missing randomly." MAR means missingness is
conditionally independent of the **unobserved** values given the **observed**
ones — it is explicitly allowed to depend on observed variables. Also: **MAR vs
MNAR cannot be tested from the data.** You argue for it; you never measure it.

### Missingness indicator
**Simple:** a column recording that a value was absent.
**Technical:** a binary feature marking missingness, retained after imputation.
**Example:** Excubia's `n_points` carries this information (how many of ~30
expected readings arrived) — and it is on the **forbidden** list. Whether that
is right is a genuine open question.
**Related:** [MNAR], [training/serving skew].
**Misconception:** that imputing removes the problem. Imputation destroys the
mask unless you keep it. Under MNAR the mask can be the strongest feature you
have.

---

## Outliers & robust statistics

### Outlier vs anomaly vs error vs signal ⚑
**Simple:** four different things that all look like "a weird number."
**Technical:** a **data error** is a corrupted measurement; a **rare event** is
a real but uncommon state; an **anomaly** is a departure from a learned normal
model; the **target signal** is the anomaly you are paid to find.
**Example:** in Excubia, a PEAK-band reading at 6 A is a *rare-but-normal
event* (10.5% of running samples). A stuck 3.5 A trace is a *data error*. A
bearing ramp is the *target signal*.
**Related:** [novelty detection], [contextual anomaly].
**Misconception ⚑:** that outliers should be removed. In an anomaly-detection
project the outlier **is** the product. Deletion destroys the label.

### Breakdown point
**Simple:** how much bad data an estimator tolerates before it lies.
**Technical:** the smallest fraction of observations that, when replaced, can
carry the estimate arbitrarily far.
**Example:** mean and standard deviation: **0%**. Median and MAD: **50%**.
Excubia's `deviation` uses mean and std.
**Related:** [masking], [MAD], [MCD].
**Misconception:** that a large sample protects you. One point is enough.

### Masking / swamping
**Simple:** outliers hiding each other; good points wrongly accused.
**Technical:** **masking** — outliers so distort the fitted model that they
escape detection. **Swamping** — they distort it enough that clean points are
flagged.
**Example (memorise this one):** the values `6.27, 6.34, 6.25, 63.1, 6.28`. The
classical z-score of 63.1 is **1.79** — under any 3σ rule. The robust z-score
is **1277**.
**Related:** [breakdown point], [MAD].
**Misconception:** "iterate: remove outliers, recompute, repeat." With a
*cluster* of outliers the first pass finds none and the loop terminates
immediately.

### MAD (Median Absolute Deviation)
**Simple:** a standard deviation that outliers cannot break.
**Technical:** `MAD = 1.4826 · median|xᵢ − median(x)|`. The constant is
`1/Φ⁻¹(0.75) = 1/0.674490`, which makes MAD consistent for σ under normality.
**Example:** recomputing Excubia's `deviation` with median/MAD is exercise L4.3.
**Related:** [breakdown point], [Hampel filter].
**Misconception:** three of them. (1) It is *Median* Absolute Deviation, not
*Mean* — the mean version has 0% breakdown. (2) Raw MAD without 1.4826 is
≈0.6745σ, so using it as σ makes thresholds ~48% too tight. (3) **MAD is
exactly 0 whenever more than half a window is constant** — precisely the
stuck-sensor case — giving `inf` or `NaN`. Always guard with an epsilon.

### The n < 11 bound
**Simple:** on small samples, a 3σ rule can never fire.
**Technical:** the sample z-score is algebraically bounded by
`|z| ≤ (n−1)/√n`. For `n = 5` that is 1.789; the bound first exceeds 3 at
`n = 11`.
**Example:** Excubia windows hold ~30 points — comfortable, but not by much.
**Related:** [masking].
**Misconception:** that 3σ is a universal rule. On short windows it is a
mathematical no-op.

---

## Transformations

### Z-score ⚑
**Simple:** how many standard deviations from the mean.
**Technical:** `(x − μ)/σ`, a location-scale standardisation.
**Example ⚑:** Excubia's `deviation = (mean − μ)/σ` with μ, σ frozen per
machine. Because they are constants, `deviation` is an **affine function of
`mean`** — measured correlation **1.000000000000**. It carries zero independent
information.
**Related:** [multimodality], [robust z-score], [rank deficiency].
**Misconception ⚑:** that a z-score measures unusualness. It does so only for a
unimodal, roughly symmetric distribution. Excubia's window `mean` is
**trimodal**, so the "centre" sits in a valley where almost no data lives.

### Multimodality
**Simple:** the data has more than one typical value.
**Technical:** a density with multiple local maxima, usually from mixed
operating regimes.
**Example:** Excubia's window `mean` has modes at 0.05 A (idle, 13.9% of
windows), 3.2 A (low shift) and 4.4 A (high shift).
**Related:** [z-score], [conditioning], [mixture].
**Misconception:** that a power transform fixes it. Box-Cox and Yeo-Johnson
reduce skew; they cannot merge modes. Multimodality is a **segmentation**
problem — condition on the regime instead.

### Scale invariance ⚑
**Simple:** rescaling a feature does not change the answer.
**Technical:** an estimator is invariant if its output is unchanged under a
transformation class.
**Example:** Isolation Forest draws split values uniformly on `[min, max]` of
the chosen feature, so it is invariant to any **per-axis affine** map. Verified:
multiplying a column by 1000 gives bit-identical scores.
**Related:** [monotone transform], [float32].
**Misconception ⚑:** that "trees are scale-invariant" means all transforms are
free. Invariance holds for **affine** maps only — `log1p` changes scores, column
reordering changes them (it changes the RNG draw order), and sklearn casts `X`
to **float32**, so large additive offsets silently lose precision. Centre raw
telemetry anyway.

---

## Leakage

### Data leakage
**Simple:** the model saw something it will not have at prediction time.
**Technical (Kaufman, Rosset, Perlich & Stitelman 2012):** *"the introduction of
information about the data mining target, which should not be legitimately
available to mine from."*
**Example:** training on `window_start` — the audit that produced
`feature_matrix()`.
**Related:** [the 8 types], [fit/transform], [no-time-machine requirement].
**Misconception:** that leakage means "test data in the training set." That is
one of eight types.

### The eight types (Kapoor & Narayanan 2023)
**L1** no clean separation — **L1.1** no test set · **L1.2** preprocessing on
train+test · **L1.3** feature selection on train+test · **L1.4** duplicates.
**L2** illegitimate features. **L3** test set not from the distribution of
interest — **L3.1** temporal · **L3.2** non-independence · **L3.3** sampling
bias.
**Excubia ⚑:** machine-disjoint splitting addresses **L3.2** for the machine
axis. **L1.4** (83% overlapping near-duplicates), **L3.1** (time is not ordered
within a machine), and **L2** are unaddressed or unstated.

### No-time-machine requirement
**Simple:** a feature must be knowable before the thing it predicts.
**Technical:** every feature must carry information from a time strictly
earlier than the target — and often *sufficiently* earlier, to exclude the
event's immediate trigger.
**Example:** a 60 s window ending at the moment of failure may contain the
failure, not a warning of it. Predictive maintenance needs a **blackout gap**
between feature window and event.
**Related:** [temporal leakage], [lead time].
**Misconception:** that "before" is enough. Immediately-before is often the
event itself.

### fit / transform / fit_transform
**Simple:** learn on train, apply everywhere.
**Technical:** `fit` estimates parameters; `transform` applies them;
`fit_transform` does both and must touch **training data only**.
**Example:** `fit_baseline(stats, machines=TRAIN_MACHINES)` is the `fit`.
Removing that one argument turns `build.py` into a textbook leak with no other
change.
**Related:** [Pipeline], [L1.2].
**Misconception ⚑:** that sklearn's `TargetEncoder` behaves like the others.
For it, `fit_transform(X, y) ≠ fit(X, y).transform(X)` — `fit_transform` runs
internal cross-fitting, and using `fit().transform()` on training data
reintroduces exactly the leakage the class exists to prevent.

### Distribution-disjoint vs group-disjoint ⚑
**Simple:** different machines is not the same as different data.
**Technical:** a split is group-disjoint if no entity appears on both sides;
it is distribution-disjoint if the held-out data is actually drawn differently.
**Example ⚑:** Excubia's three machines are the same generator with different
seeds. Their window-mean statistics agree to four decimals
(3.213214 / 3.212632 / 3.212452). The split is group-disjoint and the
distributions are identical — so the test cannot fail.
**Related:** [GroupKFold], [reality gap].
**Misconception ⚑:** that a correct split procedure licenses a generalisation
claim. Ask instead: *what would have to be true for this test to fail?*

---

## Isolation Forest

### Isolation Forest
**Simple:** anomalies are easy to separate, so they need fewer random cuts.
**Technical:** an ensemble of random binary trees; the score is
`s(x,n) = 2^(−E(h(x))/c(n))` where `E(h(x))` is the mean path length and
`c(n) = 2H(n−1) − 2(n−1)/n` is the average path length of an unsuccessful BST
search.
**Example:** `c(256) = 10.2448`. Your threshold `s = 0.7017` corresponds to
`E(h) = 5.24` splits — a point isolating in roughly *half* the average path.
**Related:** [path length], [max_samples], [Extended Isolation Forest].
**Misconception ⚑:** that the score is a probability. `0.70` is not a 70%
chance of fault. The paper's own anomaly contour is **s ≥ 0.6**.

### `max_samples` ⚑
**Simple:** how many points each tree sees.
**Technical:** the subsample size ψ; default 256. Subsampling is the mechanism
that controls **swamping** and **masking**, not a speed optimisation.
**Misconception ⚑:** that 256 is always right. The original paper states that
**when training without anomalies** — exactly your case — a *larger* ψ restores
detection performance (AUC 0.9919 → 0.9997 going 256 → 8192 on Http). For a
normal-only model, `max_samples` should be tuned, not defaulted.

### `contamination` ⚑
**Simple:** sklearn's guess at how dirty your training data is.
**Technical:** sets `offset_`, the cut used by `predict`. With `'auto'`,
`offset_ = −0.5`.
**Example ⚑:** on your data `predict()` flags **18.2% of train and 18.5% of
eval** as outliers — versus 1.0% at your locked threshold. At a 10 s step that
would page a technician roughly every 50 seconds, forever.
**Related:** [novelty detection], [threshold].
**Misconception ⚑:** that `contamination` is a serving threshold. It presumes
the training set *is* polluted at that rate, which contradicts normal-only
training. Never ship `predict()`.

### Novelty vs outlier detection
**Simple:** clean training data vs dirty training data.
**Technical:** **outlier detection** is unsupervised — training data contains
outliers. **Novelty detection** is semi-supervised — training data is clean and
you ask whether a *new* point is aberrant.
**Example:** Excubia trains on normal-only data, so it is doing **novelty
detection**. That is why `contamination` is conceptually wrong for it.
**Misconception:** that training on "healthy" periods guarantees clean data.
Real industrial "normal" almost always contains undocumented incidents.

### Ghost regions / axis-parallel bias
**Simple:** the forest's idea of "normal" has square corners.
**Technical:** splits are axis-parallel, so score contours are diamond- or
cross-shaped rather than elliptical. Points on-axis score lower than
equidistant points on the diagonal.
**Related:** [Extended Isolation Forest].
**Example ⚑:** your stuck-sensor fault lives in a region with **0 of 25,908**
training points, and the forest still ranks it only at the 86th–91st
percentile — because isolation tracks **local density**, not distance from the
observed boundary. 12.64% of training windows sit at `std < 0.05` (all idle),
so a split near `std ≈ 0` lands the fault in a crowd.
**Misconception ⚑:** that being outside the training range makes a point
detectable.

---

## Thresholds & evaluation

### Alert budget
**Simple:** how many alarms per day you can actually afford.
**Technical:** the operational constraint that determines the threshold, rather
than the reverse.
**Example:** Excubia's p99 at a 10 s step is roughly one alert every 17 minutes
per machine.
**Related:** [base-rate fallacy], [alert fatigue].
**Misconception ⚑:** that p99 is an accuracy statement. It is a budget.

### Base-rate fallacy
**Simple:** at low prevalence, most alarms are false even with a good detector.
**Technical:** `P(anomaly | alert)` is dominated by the false-positive rate
when the base rate is small.
**Example:** at 0.1% prevalence and 1% FA, precision is under 10% even at
perfect recall.
**Related:** [PR-AUC].
**Misconception:** that a high true-positive rate implies a useful alarm.

### Point adjustment ⚑
**Simple:** "if we caught any part of the event, call the whole thing caught."
**Technical:** the near-universal protocol that marks an entire ground-truth
segment detected if any point in it is flagged.
**Misconception ⚑:** that it is a fair evaluation. Kim et al. (AAAI 2022)
showed a **random anomaly score** reaches state of the art under it. Use
**PA%K** swept 0→100, or range-based metrics. If any report you produce shows a
point-adjusted F1, treat it as meaningless.

### PR-AUC vs ROC-AUC
**Simple:** under heavy imbalance, use precision-recall.
**Technical:** Davis & Goadrich (ICML 2006) Theorem 3.2 — dominance in ROC space
holds **iff** it holds in PR space. So ROC is not *wrong*; the issue is
resolution, because ROC's x-axis compresses a catastrophic absolute
false-positive count into a negligible rate.
**Misconception:** two. (1) That ROC-AUC 0.95 is good news at 1% prevalence — it
can mean single-digit precision. (2) That you can compute PR-AUC with
`sklearn.metrics.auc` — **linear interpolation in PR space is incorrect**; use
`average_precision_score`.

### Lead time
**Simple:** how early you caught it.
**Technical:** the interval between first alert and the ground-truth event.
**Example ⚑:** on your bearing ramp the current peaks near 7 A, so the
incumbent 9 A rule **never fires** — while the forest alerts on 22 of 725
windows. That difference is the entire business case for the ML model, and I
verified it holds.
**Misconception:** that recall captures it. A detection 10 minutes early and
one 10 seconds early are the same to F1 and completely different to the
business.

---

## Production

### Training/serving skew
**Simple:** the model sees different data in production than in training.
**Technical:** a discrepancy between how features are computed offline and
online.
**Example ⚑:** Excubia's 8 features are computed in Python for training and
reimplemented in **TypeScript** for serving — and the integration doc's
description of the baseline already **contradicts** what `build.py` does. This
is your single largest production risk.
**Related:** [feature store], [point-in-time join].
**Misconception:** that reimplementing "the same logic" is safe. Google's Rules
of ML #32 exists precisely because two implementations diverge. Log serving
features and train on them, or share one implementation.

### Point-in-time (AS-OF) join
**Simple:** look up the feature value as it was *then*, not as it is now.
**Technical:** for each entity row with an event timestamp, return the feature
whose effective timestamp is the largest one **≤** that event time.
**Related:** [temporal leakage], [feature store].
**Misconception:** that a feature store is a cache. Its defining capability is
point-in-time correctness; a key-value store without AS-OF joins is a leakage
machine.

### Covariate shift vs concept drift ⚑
**Simple:** the inputs changed vs the rules changed.
**Technical:** **covariate shift** — `P(x)` changes, `P(y|x)` fixed. **Prior
probability (label) shift** — `P(y)` changes, `P(x|y)` fixed. **Concept
drift** — `P(y|x)` changes.
**Misconception ⚑:** that an unsupervised detector can detect concept drift.
Without labels you can observe covariate shift in the features and drift in the
**score distribution** — nothing more. Related: **DDM is supervised** (it
monitors classification error); **ADWIN** is the right tool for an unlabelled
score stream.

### PSI (Population Stability Index) ⚑
**Simple:** a number for how much a distribution moved.
**Misconception ⚑:** that 0.1 / 0.25 are statistical thresholds. They are
credit-scoring rules of thumb. The true critical value **decreases with sample
size** and **increases with bin count**, and PSI is **infinite** when a level
appears in one population and not the other. Do not hard-code 0.25.
