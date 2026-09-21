# CURRICULUM

Levels follow [`LEARNING_MAP.md`](LEARNING_MAP.md) (L0–L16), not the draft
numbering in the brief. Two changes were forced by the material:

- **L0 (unit of analysis) is new** and sits before everything.
- **L6 (categorical/text) is nearly orphaned by your project** — Excubia has no
  categorical features at all. It stays in the curriculum because you are
  becoming an ML engineer generally, but it is taught on external datasets and
  explicitly flagged as career-driven rather than project-driven.

Each lesson is taught with the full structure you asked for — concept,
intuition, why it matters, real example, mathematics, before/after, Python,
failure modes, leakage risks, trade-offs, interview questions, exercise,
mastery test. That structure is the *teaching format*; this file is the *plan*.

**Pace:** one lesson per session. A lesson is 45–90 minutes including the
exercise. No lesson is marked complete until its mastery gate is passed.

---

## Reading the tables

| Column | Meaning |
|---|---|
| **Core question** | The reasoning question the lesson trains, not the API it covers |
| **Excubia lab** | Where this lives in your actual project |
| **Gate** | What you must be able to do before the next lesson unlocks |

---

## LEVEL 0 — Unit of analysis

*Why first: every downstream error in your project traces to a grain decision.*

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 0.1 | What is one row? | Grain, entity, primary key, observation vs prediction unit | A row is a 60 s window, not an MQTT reading. Find the composite key of `training_features.parquet` | State the grain and key of 3 unfamiliar tables |
| 0.2 | Overlap and independence | When are rows *not* independent samples? | 60 s window / 10 s step = 83% overlap. 12,954 eval rows are **not** 12,954 trials | Compute the effective sample size; explain why a binomial CI on your FA rate is wrong |
| 0.3 | Time as a first-class column | Event time vs ingestion time vs processing time | Your code uses device `timestamp`, not `createdAt` — find where, and why it matters | Given a schema, identify every time column and classify it |

**Dataset 1** — *Simple tabular cleaning.* A 5,000-row sales extract with an
ambiguous grain (order? line item? shipment?). You must determine the grain
before touching anything.

---

## LEVEL 1 — Profiling & EDA

*Why here: you cannot write a quality rule for a distribution you have not seen.*

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 1.1 | Systematic profiling | What do I run on a table I have never seen, in what order? | Write `profile.py` for your own parquet; rediscover the 13.87% idle share yourself | Profile an unseen table and list 5 findings in 10 minutes |
| 1.2 | Distribution shape | Unimodal? Skewed? Multimodal? Bounded? | **Discover that `mean` is trimodal** (0.05 / 3.2 / 4.4 A) and explain what that does to `deviation` | Given a histogram, name the shape and one modelling consequence |
| 1.3 | Correlation & redundancy | Which columns are duplicates in disguise? | **Discover `range ≡ max − min` and `corr(mean, deviation) = 1.0000000000`** yourself | Compute matrix rank of a design matrix and interpret it |
| 1.4 | Visual EDA that earns its place | Which plot answers which question? | Plot window `mean` over 36 h; identify shift changes, idle blocks, transitions | Choose the right plot for 5 stated questions |

---

## LEVEL 2 — Data quality

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 2.1 | The seven dimensions | Completeness, validity, consistency, accuracy, uniqueness, timeliness, integrity — how do they differ? | Classify each Tier-1 fidelity check by dimension | Given 10 defects, assign the correct dimension to each |
| 2.2 | The 500 °C problem | Corrupted / sensor fault / real extreme / unit error — how do I *investigate*? | Your 12 A injected plateau: which of the four is it, and how would you tell without labels? | Produce an investigation plan, not an answer |
| 2.3 | Schema & constraint validation | What must be true of every row, always? | Write a `pandera`/Great-Expectations suite for `training_features.parquet` | A suite that fails loudly on 3 corruptions you inject |
| 2.4 | Validation as code, not as notebook | Where do checks live so they run forever? | `feature_matrix()` is already this. Extend it: add a monotonic-timestamp assertion (`windows.py` has none) | Ship a check into the repo with a test |

**Dataset 2** — *Messy business data.* Mixed date formats, trailing whitespace
categories, currency strings, a duplicated join key.

---

## LEVEL 3 — Missing data

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 3.1 | Why values go missing | MCAR / MAR / MNAR — precise definitions, and why almost everyone misstates MAR | Your 2% dropout rate: which mechanism? Does the answer change if dropouts cluster during high load? | Classify 8 scenarios correctly and justify each |
| 3.2 | Deletion | Row vs column vs listwise; when deletion is unbiased and when it silently selects | You **reject** windows (< 25 points, gap > 5 s) rather than impute. Quantify how many windows that costs and whether the loss is uniform across states | Show whether your rejection rule is MCAR w.r.t. machine state |
| 3.3 | Imputation | Mean/median/mode, group-wise, model-based (MICE, KNN); why mean imputation shrinks variance | Why interpolating a telemetry hole would "hand the model a smooth trend that never happened" (`windows.py:3-5`) — make that argument quantitative | Impute the same column 4 ways; show the variance damage |
| 3.4 | Missingness as signal | Indicator features; when *the fact of* missingness predicts | Does dropout rate itself correlate with machine state? Should `n_points` be a feature? (It is currently **forbidden** — argue both sides) | Build a case for or against, with evidence |
| 3.5 | Imputation leakage | Where must the imputer be fitted? | Trace what would break if you imputed using statistics computed over train+eval | Diagram the correct fit/transform boundary |

**Dataset 3** — *Missing + duplicates + inconsistent categories,* with a
deliberately MNAR column.

---

## LEVEL 4 — Outliers & robust statistics

*The module where your project's core skill lives.*

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 4.1 | Four things that look identical | Data error vs rare-but-real vs anomaly vs the target signal | Your three injected faults are three different categories. Classify them | Given 10 extreme values, classify each and state the evidence you would need |
| 4.2 | Why z-score fails | Masking and swamping — the mean and std are themselves broken by the outliers | Apply 3σ to your trimodal `mean`. Watch it flag nothing useful | Demonstrate masking on a constructed example |
| 4.3 | Robust estimators | Median, MAD (and where 1.4826 comes from), IQR fences (and where 1.5 comes from), trimmed means | Recompute `deviation` using median/MAD instead of mean/std. Does the trimodality problem go away? (Predict first) | Derive the 1.4826 constant |
| 4.4 | Multivariate & model-based | Isolation Forest, LOF, Elliptic Envelope, One-Class SVM; novelty vs outlier detection | You already use one. Fit the other three on your data and compare | Explain which assumption each method makes about "normal" |
| 4.5 | Time-series anomalies | Point vs contextual vs collective anomalies; Hampel filter | Your stuck sensor is a **collective** anomaly. That is why a point method misses it | Classify your 3 faults by anomaly type |

**Dataset 4** — *Outliers + corrupted values,* where three extremes are errors,
two are real, and one is the thing you are trying to detect.

---

## LEVEL 5 — Distributions & transformations

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 5.1 | What a z-score assumes | Location-scale, unimodality; what it means when those fail | **The `deviation` audit.** Prove `deviation` is affine in `mean`, then decide what it should have been | Write the fix and defend it |
| 5.2 | Scalers | Standard, MinMax, Robust, Quantile, Power (Box-Cox / Yeo-Johnson) | Which models in your pipeline need scaling? (Trees: no. Prove it empirically on your own forest) | State scaling requirements for 6 model families |
| 5.3 | Multimodal data | Mixture structure; conditioning vs transforming | Should you model idle and running separately? Test it | Build a state-conditioned baseline and compare |
| 5.4 | Scaling leakage | `fit_transform(train)` vs `transform(test)` | Where in `build.py` is the baseline fitted, and on whom? | Break it deliberately, measure the optimism |

---

## LEVEL 6 — Categorical, text & dates *(career module, not project module)*

Excubia has zero categorical features. This level is taught on external data and
is the one place where the curriculum deliberately leaves your project.

| # | Lesson | Core question | Gate |
|---|---|---|---|
| 6.1 | Categorical cleaning | Whitespace, case, synonyms, unseen categories at serving | Reconcile 3 spellings of the same 40 categories |
| 6.2 | Encoding | One-hot, ordinal, target encoding and why naive target encoding leaks | Implement cross-fitted target encoding from scratch |
| 6.3 | High cardinality | Frequency thresholds, grouping, hashing, embeddings | Handle a 50,000-level ID column |
| 6.4 | Dates & time zones | Parsing, DST, UTC discipline, cyclical encoding | Fix a table with 4 date formats and 2 time zones |
| 6.5 | Text cleaning basics | Normalisation, tokenisation, when text is a feature vs a key | Clean a free-text field into a usable category |

---

## LEVEL 7 — Time series

*Your dedicated telemetry track.*

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 7.1 | Sampling & cadence | Regular vs irregular; what a "2 s cadence" really guarantees | Measure your actual inter-arrival distribution. Is it 2.000 s? (Tier-1 reports mean 2.023 — why the gap?) | Explain the difference between median and mean cadence |
| 7.2 | Resampling & interpolation | `resample`, `asfreq`, `interpolate` — and the damage each does | Defend your no-interpolation rule against a colleague who wants a regular grid | Show what interpolation does to `std` and `slope` |
| 7.3 | Windowing | Length, step, alignment, overlap, edge effects | Your window origin is anchored per-machine (`windows.py:76-80`), not to a global grid. What breaks? | Re-window at 3 lengths; show how the FA profile moves |
| 7.4 | Lag & rolling features | `shift`, `rolling`, closed/center semantics, and exactly how look-ahead bias enters | `delta_lag1` uses `.diff()` on **row order** with `sort=False`. Construct the input that breaks it | Write a rolling feature that is provably causal |
| 7.5 | Stationarity & autocorrelation | ADF/KPSS, ACF/PACF, trend, seasonality | Read `tier1.py`'s ACF check and reimplement it. Then answer: **can your 8 features see cycle period at all?** | Prove the answer empirically (I measured: they cannot) |
| 7.6 | Sensor pathologies | Drift, dropout, quantisation, stuck-at, aliasing/Nyquist | Your simulator injects 3 of these deliberately. Find them in `generate.py` | Detect each pathology from data alone |

**Dataset 6** — *Time-series telemetry* with irregular sampling, a drifting
sensor, and one aliased signal.

---

## LEVEL 8 — Feature engineering

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 8.1 | Constructing features from a window | What can 30 numbers tell you? | Derive your 8 features from scratch; then propose 4 your set is missing (spectral, cycle-count, state-share, autocorrelation) | Justify each addition against a fault it would catch |
| 8.2 | Redundancy & rank | When is a feature free information vs noise? | **Prove your matrix has rank 7 of 8**; remove `range` and `deviation`; measure what changes | Compute and interpret effective rank |
| 8.3 | Why redundancy hurts Isolation Forest specifically | Random *uniform* feature selection means duplicated axes get duplicated weight | Count what fraction of random splits land on a load-level axis | Explain the mechanism without hand-waving |
| 8.4 | Feature selection | Filter / wrapper / embedded; why selection must live inside the CV loop | You have no selection step — design one that would not leak | Demonstrate the classic "wrong way to cross-validate" optimism |
| 8.5 | Domain features vs learned features | When a physics rule beats a model | **The stuck-sensor result:** the forest ranks it p86–p91 (≈9% FA to catch it); a two-line rule gets it at 0 FA on 38,141 windows | Argue when to use a rule and when to use a model |

---

## LEVEL 9 — Dataset design

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 9.1 | Unit of prediction | What does one prediction *mean* to the user? | One score per window, forever — not one verdict per day | Restate your product decision in grain terms |
| 9.2 | Labels & ground truth | Where do labels come from, and what do they actually mark? | `FaultInjectionEpisode` — episode boundaries vs window labels. How do you label a window that half-overlaps an episode? | Define a labelling rule and defend the boundary choice |
| 9.3 | Class imbalance | Prevalence, base rates, why accuracy is useless | Your future fault data will be ~0.1% positive. Compute what a 1% FA rate costs at that prevalence | Compute precision from prevalence + FA rate |
| 9.4 | Dataset documentation | Datasheets, metadata, versioning | You already have `dataset_metadata.json` — audit it against a datasheet standard | List what is missing |

---

## LEVEL 10 — Splitting & leakage *(major module)*

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 10.1 | The leakage question | "When this number was computed, what did it see?" | Apply to all 8 features + threshold + baseline | Audit an unfamiliar pipeline |
| 10.2 | Taxonomy | Target, train/test contamination, temporal, group/entity, duplicate, preprocessing, feature-selection, validation leakage | Map each type onto a concrete Excubia scenario | Name the type from a symptom |
| 10.3 | Group leakage | Entity-disjoint splits | **Your split is machine-disjoint but not distribution-disjoint.** Measured: eval p50 0.4242 vs train 0.4234 — near-vacuous | Design a split that would actually test transfer |
| 10.4 | Temporal leakage | Future information; why random splits lie on time series | Your split is by machine only — time is not respected within a machine. Does it matter here? | Construct a case where it would |
| 10.5 | Preprocessing leakage | `fit` / `transform` / `fit_transform` and why Pipelines exist | `fit_baseline(machines=TRAIN)` then **copied onto** MA-SK-02. Is that a leak? (It is not — but say precisely why) | Distinguish "leak" from "domain shift papered over" |
| 10.6 | Duplicate & near-duplicate leakage | 83% overlapping windows straddling a split boundary | Find the windows at your split seam | Quantify the contamination |

**Dataset 5** — *Realistic ML dataset with 6 planted leakage traps.* You must
find them before training. This is the module's capstone.

---

## LEVEL 11 — Cross-validation

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 11.1 | Why CV | Variance of a single split | Your single split gives one number with no error bar | Produce an interval, not a point |
| 11.2 | Choosing a splitter | KFold, Stratified, GroupKFold, StratifiedGroupKFold, TimeSeriesSplit, LeaveOneGroupOut | With 3 machines, `LeaveOneGroupOut` = 3 folds. Run it | Pick the right splitter for 8 described problems |
| 11.3 | Rolling-origin evaluation | Walk-forward / expanding window for temporal data | Build a walk-forward eval over your 36 h | Implement it without look-ahead |
| 11.4 | Nested CV | Separating selection from estimation | Where would hyperparameter choice go in your pipeline? | Explain the optimism nested CV removes |

---

## LEVEL 12 — Models

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 12.1 | Always fit a baseline first | What is the simplest thing that could work? | **You have never fitted one.** Build rolling z-score + the 9 A rule and compare honestly | Beat-or-report: state the result either way |
| 12.2 | Isolation Forest, properly | Path length, `c(n)`, the `2^(−E(h)/c(n))` score, subsampling, `max_samples=256` | Recompute a score by hand from path lengths | Derive the score formula |
| 12.3 | sklearn's API surface | `score_samples` vs `decision_function` vs `predict`; `offset_`; `contamination` | **Measured: `contamination="auto"` flags 18.2% of your healthy data.** Explain why | Explain each API's exact semantics |
| 12.4 | Axis-parallel limits | Why IF misses joint holes; Extended Isolation Forest | Your stuck sensor lives in a region with **0 of 25,908** training points and is still missed | Explain the density-vs-distance distinction |
| 12.5 | Alternatives | LOF, One-Class SVM, autoencoders, forecasting residuals | Fit two; compare on your three faults | Recommend one with evidence |

---

## LEVEL 13 — Thresholds & operating points

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 13.1 | Score → decision | A threshold is a business decision, not a statistic | Your p99 lock is good protocol. Say exactly what it buys | Defend p99 vs p95 in cost terms |
| 13.2 | Alert budget | Alerts/day/machine; alert fatigue | At 10 s step, 1% FA = one alert every ~17 min per machine. Is that shippable? | Compute the technician load |
| 13.3 | Threshold leakage | Tuning on eval | You locked before looking ✅ — reconstruct why that mattered | Show the optimism from tuning on test |
| 13.4 | Debouncing & episode logic | Overlapping windows → one event | Design the debounce Nest needs | Implement and test it |

---

## LEVEL 14 — Evaluation & error analysis

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 14.1 | Metric selection | Precision, recall, F, PR-AUC vs ROC-AUC under imbalance | Why ROC-AUC will flatter your detector | Choose and justify for 5 problems |
| 14.2 | Range-based metrics | Point-wise metrics mislead on overlapping windows; episode/range precision & recall | Implement episode-level recall on your injected faults | Compare point vs episode numbers |
| 14.3 | Lead time | Detection delay as the primary metric | Measure lead time on the bearing ramp vs the 9 A rule (**the ramp peaks ~7 A — the rule never fires**) | Produce a lead-time curve |
| 14.4 | Error analysis | Look at what you got wrong, by segment | Your alerts are **100% state-transition windows**. Discover that yourself | Segment errors and name the mechanism |
| 14.5 | Uncertainty | Confidence intervals with correlated samples | Your 12,954 windows are not 12,954 trials | Produce an honest interval |

**Dataset 7** — *Industrial anomaly detection,* end-to-end, graded on
reasoning quality rather than score.

---

## LEVEL 15 — Pipelines & reproducibility

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 15.1 | sklearn Pipeline & ColumnTransformer | Why composition prevents leakage structurally | Rewrite `build.py` + fit as one Pipeline | No manual `fit_transform` anywhere |
| 15.2 | Custom transformers | `BaseEstimator`, `TransformerMixin`, `get_feature_names_out` | Wrap `add_features` as a proper transformer | Passes `check_estimator` |
| 15.3 | Determinism | Seeds, versions, hashes | Your build is seeded ✅ — verify byte-identical output twice | Prove reproducibility |
| 15.4 | Artifacts & lineage | Model version, data version, manifest | Audit `manifest.json` (it lacks `eval_alert_rate`, which the guide says it has) | Design a complete manifest |

---

## LEVEL 16 — Production

| # | Lesson | Core question | Excubia lab | Gate |
|---|---|---|---|---|
| 16.1 | Training/serving skew | Same feature, two implementations | **Nest recomputes your 8 features in TypeScript.** This is your #1 production risk | Design a parity test |
| 16.2 | Shadow deployment | Measuring before acting | SHADOW vs ACTIVE is already in your design — say what evidence promotes it | Define the promotion criterion |
| 16.3 | Drift | Covariate, label, concept drift; PSI, KS caveats, ADWIN | Sensor drift is in your simulator. Detect it online | Build a drift monitor |
| 16.4 | Monitoring | What to log, what to alert on | Design the dashboard for a detector whose FA rate you cannot verify | Specify metrics and thresholds |
| 16.5 | Retraining | Triggers, guards, and never training on alerts | Your doc says "do not retrain on live alerts" — explain the failure mode it prevents | Design a retrain policy |

---

## Progressive datasets

| # | Dataset | Introduced at | New difficulty |
|---|---|---|---|
| 1 | Simple tabular | L0 | Ambiguous grain |
| 2 | Messy business data | L2 | Format chaos, dirty joins |
| 3 | Missing + dupes + categories | L3 | MNAR mechanism |
| 4 | Outliers + corruption | L4 | Errors vs real extremes |
| 5 | Leakage traps | L10 | 6 planted leaks |
| 6 | Time-series telemetry | L7 | Irregular sampling, drift, aliasing |
| 7 | Industrial anomaly detection | L14 | Everything, graded on reasoning |

For every dataset the loop is the same: **profile → identify → justify → clean →
validate → engineer → split → train → evaluate → explain.** The written
justification is worth more than the model.

---

## Fast track

If you want early wins on your project rather than strict order, this subset
delivers the most value soonest, and each item is grounded in a measured finding:

1. **L1.3** — feature redundancy (rank 7 of 8)
2. **L5.1** — the `deviation` audit
3. **L10.3** — how weak your split really is
4. **L12.1** — fit the baseline you never fitted
5. **L14.2** — episode-level metrics
6. **L8.5** — the stuck-sensor rule
7. **L16.1** — TypeScript/Python feature parity

Everything else is still required; this is the order that changes your project
fastest.
