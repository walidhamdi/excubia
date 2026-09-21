# LEARNING_MAP — dependency graph

Built from analysis of the Excubia folder, not assumed in advance. The generic
"foundations → cleaning → EDA → …" chain in the brief is close, but three things
had to change once I read your material and measured your data:

1. **The unit of analysis comes first.** Your hardest concepts (windowing,
   overlap, machine-disjoint splits, episode metrics) all reduce to one
   question: *what is one row?* Nothing else can be taught correctly before it.
2. **Outliers and anomaly detection are not one topic.** Your project needs the
   distinction between *data error*, *rare-but-real event*, and *the target
   signal* on day one — because in Excubia the outlier **is** the product.
3. **Data leakage is not a late module.** It is a lens applied to every module
   from L3 onward, plus one dedicated deep-dive. Placing it after model training
   (as the brief's draft graph does) teaches it too late to prevent anything.

---

## The graph

```mermaid
flowchart TD
    L0["L0 · UNIT OF ANALYSIS<br/>grain · entity · row identity · time"]

    L1["L1 · PROFILING & EDA<br/>distributions · modality · correlation"]
    L2["L2 · DATA QUALITY<br/>7 dimensions · schema · constraints"]

    L3["L3 · MISSING DATA<br/>MCAR/MAR/MNAR · drop vs impute"]
    L4["L4 · OUTLIERS & ROBUST STATS<br/>error vs rare event vs signal"]
    L5["L5 · DISTRIBUTIONS & TRANSFORMS<br/>scaling · skew · multimodality"]
    L6["L6 · CATEGORICAL & TEXT<br/>encoding · cardinality · dates"]

    L7["L7 · TIME SERIES<br/>resampling · lags · rolling · stationarity"]
    L8["L8 · FEATURE ENGINEERING<br/>construction · redundancy · selection"]

    L9["L9 · DATASET DESIGN<br/>unit of prediction · windows · labels"]
    L10["L10 · SPLITTING & LEAKAGE<br/>group · temporal · preprocessing"]
    L11["L11 · CROSS-VALIDATION<br/>GroupKFold · TimeSeriesSplit · nested"]

    L12["L12 · MODELS<br/>baselines · Isolation Forest · alternatives"]
    L13["L13 · THRESHOLDS & OPERATING POINTS<br/>quantile lock · alert budget"]
    L14["L14 · EVALUATION & ERROR ANALYSIS<br/>episode metrics · PR · lead time"]

    L15["L15 · PIPELINES & REPRODUCIBILITY<br/>fit/transform · seeds · artifacts"]
    L16["L16 · PRODUCTION<br/>serving skew · monitoring · drift · retrain"]

    L0 --> L1 --> L2
    L2 --> L3
    L2 --> L4
    L1 --> L5
    L2 --> L6
    L0 --> L7
    L1 --> L7
    L3 --> L7
    L4 --> L8
    L5 --> L8
    L6 --> L8
    L7 --> L8
    L0 --> L9
    L8 --> L9
    L9 --> L10
    L10 --> L11
    L11 --> L12
    L12 --> L13
    L13 --> L14
    L14 --> L15
    L10 --> L15
    L15 --> L16
    L14 --> L16

    LEAK["⚠ LEAKAGE LENS<br/>applied inside L3–L16"]
    LEAK -.-> L3
    LEAK -.-> L5
    LEAK -.-> L8
    LEAK -.-> L10
    LEAK -.-> L13
    LEAK -.-> L16

    style L0 fill:#1f4e5f,color:#fff
    style L10 fill:#7a2d2d,color:#fff
    style LEAK fill:#7a2d2d,color:#fff
    style L4 fill:#4a3a6b,color:#fff
    style L14 fill:#4a3a6b,color:#fff
```

---

## Where your project already sits

This is the diagnosis that shapes the whole plan.

```
L0  ████░░░░░░  partial — you window correctly, but the consequences of the
                grain (overlap, correlation, episode metrics) are unowned
L1  ██░░░░░░░░  weak — no profiling step exists; the trimodality of `mean`
                and the exact rank deficiency of your 8 features went unnoticed
L2  ███████░░░  strong — `feature_matrix()` and Tier-1 fidelity are real
                data-quality engineering, better than most junior work
L3  █████░░░░░  partial — dropout handling is thoughtful (reject, never
                interpolate) but the missing-data *mechanism* is never named
L4  ████░░░░░░  partial — you detect anomalies but never separate
                "data error" from "rare real event" from "target signal"
L5  █░░░░░░░░░  absent — `deviation` z-scores a trimodal variable
L6  ░░░░░░░░░░  absent — no categoricals in this project (real gap for your career)
L7  ████░░░░░░  partial — windows and lag-1 exist; stationarity, ACF as a
                *feature*, resampling, and drift do not
L8  ███░░░░░░░  weak — 2 of 8 features are exact duplicates of others
L9  ███████░░░  strong — the window contract is well specified and tested
L10 ██████░░░░  good instincts, overclaimed result — split is machine-disjoint
                but not distribution-disjoint (measured: it is near-vacuous)
L11 ░░░░░░░░░░  absent — no cross-validation anywhere
L12 ███████░░░  strong on Isolation Forest, no baseline ever fitted
L13 ████████░░  strong — locking p99 before eval is genuinely good protocol
L14 ██░░░░░░░░  weak — no episode metrics, no PR curve, no lead time
L15 █████░░░░░  partial — seeds and artifacts yes, sklearn Pipeline no
L16 ███░░░░░░░  designed but not built — SHADOW mode planned, no drift detection
```

**The pattern:** you are strong from L9 onward and thin from L1 to L8. You built
a careful protocol on top of a feature space you never profiled. That is exactly
backwards from the order in which errors become expensive — and it is why the
curriculum starts at L0/L1 even though your instinct will be to skip them.

---

## Why each edge exists

| Edge | Why this must come first |
|---|---|
| L0 → L1 | You cannot profile a table until you know what one row *is*. Profiling 12,954 overlapping windows as if independent gives confidence intervals ~2.4× too narrow. |
| L1 → L2 | Quality rules are only writable once you have seen the distribution. Your `mean > 1.0 & std < 0.10` rule is unwritable without first seeing that region is empty. |
| L2 → L3, L4 | Missingness and outliers are *quality dimension violations*. Naming the dimension tells you which fix is legitimate. |
| L1 → L5 | Choosing a transform requires knowing modality and skew. The `deviation` mistake is precisely an L5 decision made without L1 evidence. |
| L0 → L7 | Time-series operations are grain operations. Resampling changes the row definition. |
| L3 → L7 | Rolling and lag features propagate gaps. Your "no interpolation" rule is a missing-data decision expressed as a windowing rule. |
| L4,L5,L6,L7 → L8 | Feature engineering composes all four. Correlation and rank checks (L1) prevent the redundancy your set has. |
| L0 + L8 → L9 | The unit of *prediction* may differ from the unit of *observation*. Reading → window is exactly this. |
| L9 → L10 | You cannot choose a split until you know the grain and the group key. Machine is the group; time is the order. |
| L10 → L11 | CV is repeated splitting. Doing it before you understand leakage produces optimistic garbage. |
| L11 → L12 | Model choice requires a validation scheme to compare against a baseline. You have no baseline yet. |
| L12 → L13 | A threshold is a function of a score distribution, which requires a fitted model. |
| L13 → L14 | Metrics are computed at an operating point. Reporting accuracy without one is meaningless. |
| L14 → L16 | Monitoring watches the metric you chose. Undefined metric → undefined monitoring. |
| L10 → L15 | Pipelines exist *because of* leakage. Teaching `fit`/`transform` before leakage teaches syntax without motive. |

---

## The leakage lens (crosses every module)

Leakage is not a stage; it is a question asked at each stage. The question is
always the same:

> **When this number was computed, what did it get to see?**

| Module | The leakage question there | Excubia instance |
|---|---|---|
| L3 Missing | Was the imputation value fitted on train only? | You drop rather than impute — leak-free by construction |
| L5 Transform | Was μ, σ fitted on train only? | `fit_baseline` is train-machines-only ✅ — but it is then **copied onto** the eval machine (`build.py`), which is a *different* subtlety, not a leak |
| L8 Features | Does any feature see the future or the label? | `delta_lag1` looks strictly backwards ✅; `slope` is within-window ✅ |
| L10 Split | Do the same entity's rows appear on both sides? | Machine-disjoint ✅ — but 83% window overlap means adjacent rows are near-duplicates |
| L11 CV | Is selection inside the fold? | No CV exists yet |
| L13 Threshold | Was it tuned on eval? | Locked from train p99 **before** eval ✅ — genuinely good |
| L16 Production | Does serving compute features the same way? | Nest reimplements the 8 features in TypeScript — the #1 training/serving skew risk in your system |

Three ✅ marks above are real, and better than most production systems. The
curriculum's job is to make you able to *derive* them, not just have them.

---

## The one prerequisite you cannot skip

If you ask to jump to XGBoost, deep learning, or transformers, the answer will
point here:

**L0 → L1 → L8 → L10.** Grain, profiling, feature redundancy, leakage.

A gradient-boosted tree on a rank-deficient feature space with an
undiagnosed multimodal target and a near-vacuous split will produce a better
number and a worse model. The measured evidence that this is your actual
situation is in [`notes/EMPIRICAL_FINDINGS.md`](notes/EMPIRICAL_FINDINGS.md).
