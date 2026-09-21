# RESEARCH_SOURCES

Primary sources only. Date checked: **2026-09-01**. Confidence reflects whether
the source text was actually retrieved or only its metadata.

---

## 0. One disputed claim, settled by measurement

A research pass concluded that the project's threshold documentation was wrong —
that `-score_samples` cannot reach 0.70 on normal data, that a real train p99
lands at 0.53–0.63, and that a 0.70 threshold would therefore fire **zero**
alerts. It reached that conclusion from seven synthetic scenarios, including a
"telemetry-shaped" one.

**Measured on your actual data, that conclusion is wrong — and the reason it is
wrong is itself the most useful finding in this document.**

```
Excubia train scores  : p50 0.4234   p95 0.6565   p99 0.7017   max 0.7215
manifest threshold    : 0.7017017824875763   ← identical to the measured p99
iid Gaussian (n=25908, d=8): p50 0.4421   p99 0.5454   max 0.6129
```

Both are correct. On unimodal Gaussian data p99 really is ≈0.545. Your data is
**not unimodal** — it is trimodal (idle 0.05 A, low shift 3.2 A, high shift
4.4 A) with sparse state-transition windows between the modes. Those transition
windows are genuinely isolated points, and they push the upper tail far higher
than any Gaussian cloud can reach.

**What this exposes, which neither the docs nor the research noticed:**

```
typical healthy window        0.4234
train p99  = THRESHOLD        0.7017   ← 87.9% of the way to the score ceiling
worst healthy window          0.7215
practical saturation ceiling  0.7256   (a point at 1e9 in all 8 dimensions)
OverCurrent 12 A plateau      0.7337
```

The alert line sits near the top of the score's usable range. The gap between
the **worst healthy window** and a **12 A overcurrent plateau** is about 0.012,
on a scale where a typical healthy window sits at 0.42. The state-transition
windows have consumed almost the entire upper tail, leaving the detector almost
no headroom to separate real faults from normal operation.

Arithmetic check: `c(256) = 10.2448`, and `s = 0.7017` implies an average path
length of **5.24 splits** against an average of 10.24 — the threshold demands a
point isolate in roughly half the normal path length.

**Lesson: never accept a distributional claim about your scores from a
synthetic reproduction. Measure on your data.** Both the docs and the research
were reasoning about a distribution neither had profiled.

---

## A. Isolation Forest

| # | Claim | Verdict | Source | Confidence |
|---|---|---|---|---|
| A1 | Score is `s(x,n) = 2^(−E(h(x))/c(n))` | **CONFIRMED** | Liu, Ting & Zhou, "Isolation Forest," ICDM 2008, Eq. 2 — https://cs.nju.edu.cn/zhouzh/zhouzh.files/publication/icdm08b.pdf | High |
| A2 | `c(n) = 2H(n−1) − 2(n−1)/n`, average path length of an unsuccessful BST search | **CONFIRMED** | Same, Eq. 1 | High |
| A3 | Range `0 < s ≤ 1`; `s → 0.5` when `E(h) → c(n)` | **CONFIRMED** | Same, §3 | High |
| A4 | The paper's own anomaly contour is **s ≥ 0.6** | **CONFIRMED** | Same, Figure 3 caption | High |
| A5 | `score_samples` is the exact negation of the paper's `s` — no shift, no offset | **CONFIRMED** | sklearn `_iforest.py`: `_compute_score_samples` returns `2 ** (-depths/denominator)`; `_score_samples` returns its negative | High |
| A6 | `decision_function = score_samples − offset_`; `contamination='auto'` ⇒ `offset_ = −0.5` | **CONFIRMED** | sklearn source + docs; measured `offset_ = −0.5` on your model | High |
| A7 | **When training without anomalies, raise `max_samples`** | **CONFIRMED** | ICDM 2008 §5: AUC on Http rose 0.9919 → 0.9997 going from ψ=256 to ψ=8192 when trained anomaly-free | High |
| A8 | Axis-parallel splits create "ghost regions"; Extended Isolation Forest fixes it with random-slope hyperplanes | **CONFIRMED** | Hariri, Carrasco Kind & Brunner, arXiv:1811.02141; journal version IEEE TKDE 33(4), 2021 — https://arxiv.org/abs/1811.02141 | High |
| A9 | Isolation Forest is scale-invariant | **CONFIRMED for affine transforms only** | Splits are drawn uniformly on `[min, max]` of the selected feature, so any per-axis affine map is equivariant. Verified: ×1000 and StandardScaler give bit-identical scores. **Not** invariant to `log1p`, column reordering, or large additive offsets (sklearn casts to float32) | High |

**Note:** EIF is **not** in scikit-learn — issue #16517 remains open. Use
`sahandha/eif` or H2O.

**Teaching gotcha on A2:** `H(i) ≈ ln(i) + 0.5772` breaks at small `i`.
`H(1) = 1` exactly, so `c(2) = 1`, while the approximation gives 0.154. sklearn
hardcodes the small cases; a hand-rolled implementation will not.

---

## B. Thresholds

| # | Claim | Verdict | Source | Confidence |
|---|---|---|---|---|
| B1 | A training quantile is a principled serving threshold | **PARTIALLY TRUE** | No canonical source endorses it; the authoritative treatment is the critique. Siffer et al., "Anomaly Detection in Streams with Extreme Value Theory," KDD 2017 — https://www.eecs.yorku.ca/course_archive/2017-18/F/6412/reading/kdd17p1067.pdf | High |
| B2 | SPOT/DSPOT fit a Generalized Pareto Distribution to peaks-over-threshold; the only parameter is the risk `q` | **CONFIRMED** | Same | High |
| B3 | `contamination` is a poor serving threshold | **CONFIRMED** | It is a *training-set quantile*, and it presumes a polluted training set — contradicting normal-only training. **Measured on your model: `predict()` flags 18.2% of train and 18.5% of eval as outliers** | High |
| B4 | Conformal prediction gives distribution-free finite-sample coverage | **CONFIRMED** | Angelopoulos & Bates, arXiv:2107.07511 — https://arxiv.org/abs/2107.07511 | High |
| B5 | Under a low base rate, the false-alarm rate is the limiting factor | **CONFIRMED** | Axelsson, "The Base-Rate Fallacy and the Difficulty of Intrusion Detection," ACM TISSEC 3(3):186–205, 2000 — https://dl.acm.org/doi/10.1145/357830.357849 | Med (metadata only) |

**Your project's numbers:** 1% of windows at a 10 s step is roughly one alert
every 17 minutes per machine. Frame the threshold as an **alert budget** first.

---

## C. Evaluation on time series

| # | Claim | Verdict | Source | Confidence |
|---|---|---|---|---|
| C1 | Point-wise metrics mislead on ranges; use range-based precision/recall | **CONFIRMED** | Tatbul, Lee, Zdonik, Alam & Gottschlich, "Precision and Recall for Time Series," NeurIPS 2018 — https://arxiv.org/abs/1803.03639. Decomposes into existence, size, position, cardinality | High |
| C2 | The point-adjust protocol is broken — a **random** score reaches state of the art | **CONFIRMED** | Kim, Choi, Choi, Lee & Yoon, AAAI 2022 36(7):7194–7201 — https://ojs.aaai.org/index.php/AAAI/article/view/20680. Fix is **PA%K**, swept 0→100 and integrated | High |
| C3 | Common TSAD benchmarks are flawed (triviality, unrealistic density, mislabelled truth, run-to-failure bias) | **CONFIRMED** | Wu & Keogh, IEEE TKDE 35(3):2421–2429, 2023 — https://arxiv.org/abs/2009.13807 | High |
| C4 | Lead time / detection delay should be scored explicitly | **CONFIRMED** | Lavin & Ahmad, NAB, ICMLA 2015 — https://arxiv.org/abs/1510.03336. Sigmoidal window scoring rewards earlier detection. Known bias: structurally favours short predicted events | Med-High |
| C5 | PR curves beat ROC under extreme imbalance | **CONFIRMED, with nuance** | Davis & Goadrich, ICML 2006 — https://ftp.cs.wisc.edu/machine-learning/shavlik-group/davis.icml06.pdf. **Theorem 3.2**: dominance in ROC space ⟺ dominance in PR space, so ROC is not *wrong* — the issue is resolution. Also: **linear interpolation in PR space is incorrect** — use `average_precision_score`, never `auc()` on a PR curve | High |
| C6 | Corroboration on imbalance | **CONFIRMED** | Saito & Rehmsmeier, PLOS ONE 10(3):e0118432, 2015 | High |

---

## D. Validation

| # | Claim | Verdict | Source | Confidence |
|---|---|---|---|---|
| D1 | Group-aware splitters exist and are required for dependent samples | **CONFIRMED** | sklearn CV guide — https://scikit-learn.org/stable/modules/cross_validation.html: *"we need to ensure that all the samples in the validation fold come from groups that are not represented at all in the paired training fold"* | High |
| D2 | `TimeSeriesSplit` has a **`gap`** parameter | **CONFIRMED** | Same. The most-ignored argument in the time-series API, and the one that matters when windows overlap 83% | High |
| D3 | Nested CV is required for unbiased performance when anything is selected | **CONFIRMED** | Cawley & Talbot, JMLR 11:2079–2107, 2010 — https://www.jmlr.org/papers/volume11/cawley10a/cawley10a.pdf | High |
| D4 | sklearn has a "Common pitfalls" page covering leakage | **CONFIRMED** | https://scikit-learn.org/stable/common_pitfalls.html — *"never call `fit` on the test data."* Worked example: leakage inflates MSE 0.90 → 62.80 | High |
| D5 | Rolling-origin / walk-forward validation | **CONFIRMED** | Hyndman & Athanasopoulos, *Forecasting: Principles and Practice* 3rd ed., §5.10 — https://otexts.com/fpp3/tscv.html | High |
| D6 | Feature selection must live inside the CV loop | **CONFIRMED** | sklearn common-pitfalls measured it on pure random data: selection before split → 0.76 accuracy; inside → 0.50. Original: Ambroise & McLachlan, PNAS 99(10):6562, 2002; ESL §7.10.2 | High |

**Gap in your design:** machine-grouped splitting controls the machine axis but
**not** the temporal axis. sklearn has no built-in combined splitter — it must
be written.

---

## E. Leakage

| # | Claim | Verdict | Source | Confidence |
|---|---|---|---|---|
| E1 | Canonical leakage taxonomy | **CONFIRMED** | Kaufman, **Rosset**, Perlich & Stitelman, "Leakage in Data Mining," ACM TKDD 6(4):15, 2012 — https://dl.acm.org/doi/10.1145/2382577.2382579. *"leakage is essentially the introduction of information about the data mining target, which should not be legitimately available to mine from."* Two branches: **features** and **training examples**. Introduces the **no-time-machine requirement** and **learn-predict separation** | High |
| E2 | Modern 8-type taxonomy | **CONFIRMED** | Kapoor & Narayanan, *Patterns* 4(9):100804, 2023 — https://arxiv.org/abs/2207.07048. 17 fields, 329 papers affected | High |
| E3 | Pipelines prevent leakage structurally | **CONFIRMED** | https://scikit-learn.org/stable/modules/compose.html — *"Pipelines help avoid leaking statistics from your test data into the trained model in cross-validation"* | High |

**The 8 types, verbatim:**

- **L1** Lack of clean train/test separation — **L1.1** no test set · **L1.2**
  preprocessing on train *and* test · **L1.3** feature selection on train *and*
  test · **L1.4** duplicates in datasets
- **L2** Model uses features that are not legitimate
- **L3** Test set not drawn from the distribution of interest — **L3.1**
  temporal leakage · **L3.2** non-independence between train and test ·
  **L3.3** sampling bias in the test distribution

**A refinement from Kaufman et al. that matters directly for predictive
maintenance:** features may need to be observable *"a sufficient period of time
prior"* to the target, to exclude anything that is an **immediate trigger** of
it. A 60 s window immediately preceding a failure may contain the failure
itself rather than an early warning. Impose an explicit blackout gap between
the feature window and the event.

---

## F. Distribution shift & drift

| # | Claim | Verdict | Source | Confidence |
|---|---|---|---|---|
| F1 | Precise definitions of covariate / prior-probability / concept shift | **CONFIRMED** | Moreno-Torres, Raeder, Alaiz-Rodríguez, Chawla & Herrera, "A unifying view on dataset shift in classification," *Pattern Recognition* 45(1):521–530, 2012. Covariate: `P(x)` changes, `P(y|x)` fixed. Prior-probability: `P(y)` changes, `P(x|y)` fixed. Concept: `P(y|x)` changes | Med-High |
| F2 | Drift taxonomy and real-vs-virtual drift | **CONFIRMED** | Gama, Žliobaitė, Bifet, Pechenizkiy & Bouchachia, *ACM Computing Surveys* 46(4):44, 2014 — https://dl.acm.org/doi/10.1145/2523813 | Med |
| F3 | PSI thresholds 0.1 / 0.25 are **rule of thumb, not statistics** | **CONFIRMED** | du Pisanie, Allison, Budde & Visagie, arXiv:2303.01227 — the PSI critical value *decreases with sample size* and *increases with bin count*; PSI is **infinite** when a level appears in one population and not the other | High |
| F4 | KS test caveats | **CONFIRMED** | scipy `ks_2samp` docs — assumes **continuous** distributions (quantised sensors violate this), is **most sensitive near the median and least in the tails** (backwards for anomaly detection), and any difference is "significant" at large n. Report the D statistic, not the p-value | Med-High |
| F5 | ADWIN gives rigorous false-positive/negative bounds and removes the window-size hyperparameter | **CONFIRMED** | Bifet & Gavaldà, SDM 2007 — https://www.cs.upc.edu/~gavalda/papers/adwin06.pdf. O(log W) memory | High |
| F6 | **DDM is supervised** and does not apply to an unlabelled detector | **CONFIRMED** | Gama et al., SBIA 2004. It monitors *classification error* and needs labels. Use ADWIN on the score stream instead | High |

**Framing correction for your project:** with no labels you cannot observe
label shift or concept drift. You can observe **covariate shift** in the 8
features and drift in the **score distribution**. Do not claim otherwise.

---

## G. Data quality, cleaning & missing data

| # | Claim | Verdict | Source | Confidence |
|---|---|---|---|---|
| G1 | MCAR / MAR / MNAR definitions | **CONFIRMED** | Rubin, *Biometrika* 63(3):581–592, 1976; van Buuren, *Flexible Imputation of Missing Data* 2nd ed. §1.2 — https://stefvanbuuren.name/fimd/sec-MCAR.html | High |
| G2 | MAR is **not testable** from observed data; ignorability additionally requires parameter distinctness | **CONFIRMED** | Same. MCAR is partially testable; MAR vs MNAR is not identifiable | High |
| G3 | Mean imputation *"will underestimate the variance, disturb the relations between variables, bias almost any estimate other than the mean"* | **CONFIRMED** | van Buuren §1.3 — https://stefvanbuuren.name/fimd/sec-simplesolutions.html. Deterministic regression imputation is called *"probably the most dangerous of all methods"* | High |
| G4 | sklearn `IterativeImputer` is still **experimental** and returns a *single* imputation by default | **CONFIRMED** | https://scikit-learn.org/stable/modules/impute.html | High |
| G5 | Classical z-scores fail by masking and swamping; MAD's consistency constant is 1.4826 | **CONFIRMED** | Rousseeuw & Hubert, "Anomaly detection by robust statistics," *WIREs DMKD* 8(2):e1236, 2018 — https://arxiv.org/abs/1707.09752. Worked example: an outlier at 63.1 among values near 6.3 scores z = 1.79 and escapes a 3σ rule | High |
| G6 | `1.4826 = 1/Φ⁻¹(0.75)` | **CONFIRMED** (derivation) | `Φ⁻¹(0.75) = 0.674490`, `1/0.674490 = 1.482602`. Makes MAD consistent for σ under normality with a 50% breakdown point | High |
| G7 | A sample z-score is bounded by `|z| ≤ (n−1)/√n` — **a 3σ rule cannot fire for n < 11** | **CONFIRMED** (algebra) | Standard result; for n=5 the bound is 1.789 | High |
| G8 | Tukey's 1.5×IQR is a judgement constant, not a derivation | **CONFIRMED** | Tukey, *EDA*, 1977; the retrospective performance study is Hoaglin, Iglewicz & Tukey, *JASA* 81(396):991–999, 1986. Fences land at ≈2.698σ ⇒ ≈0.7% per-observation rate under normality; the *per-sample* rate grows with n | High / Med on the "never derived" claim |
| G9 | Hampel filter = sliding median + MAD, replacing only points that fail the test | **CONFIRMED** | Pearson, Neuvo, Astola & Gabbouj, "Generalized Hampel Filters," *EURASIP JASP* 2016:87 — https://asp-eurasipjournals.springeropen.com/articles/10.1186/s13634-016-0383-6 | High / Med on the t=3 default |
| G10 | sklearn distinguishes **outlier detection** (training data polluted) from **novelty detection** (training data clean) | **CONFIRMED** | https://scikit-learn.org/stable/modules/outlier_detection.html. **Your project is novelty detection**, which is why `contamination` is conceptually wrong for it | High |
| G11 | `QuantileTransformer` collapses outliers onto the range boundary | **CONFIRMED** | https://scikit-learn.org/stable/auto_examples/preprocessing/plot_all_scaling.html — *"will also automatically collapse any outlier by setting them to the a priori defined range boundaries"*. **Never place it upstream of an anomaly detector** | High |
| G12 | Box-Cox requires **strictly positive** data; Yeo-Johnson does not | **CONFIRMED** | https://scikit-learn.org/stable/modules/preprocessing.html | High |
| G13 | Trees are unaffected by scaling; distance- and penalty-based models are not | **CONFIRMED** | https://scikit-learn.org/stable/auto_examples/preprocessing/plot_scaling_importance.html — Wine + PCA + LogisticRegression: **35.19% unscaled → 96.30% scaled**. Note there are three *distinct* reasons (metric definition, penalty symmetry, optimiser conditioning) | High |
| G14 | sklearn's `TargetEncoder` uses **internal cross-fitting**, so `fit_transform ≠ fit().transform()` | **CONFIRMED** | https://scikit-learn.org/stable/modules/preprocessing.html. Shrinkage `S_i = λ_i·(n_iY/n_i) + (1−λ_i)·(n_Y/n)`, `λ_i = n_i/(m+n_i)`; `smooth='auto'` sets `m = σ_i²/τ²` (empirical Bayes). Its internal CV is a *random* KFold — temporally invalid for time series | High |

---

## H. Production ML

| # | Claim | Verdict | Source | Confidence |
|---|---|---|---|---|
| H1 | ML systems accrue *data-dependency* debt with no compiler analogue | **CONFIRMED** | Sculley et al., "Hidden Technical Debt in Machine Learning Systems," NeurIPS 2015 — https://proceedings.neurips.cc/paper_files/paper/2015/file/86df7dcfd896fcaf2674f757a2463eba-Paper.pdf. CACE, entanglement, correction cascades, undeclared consumers, pipeline jungles | High |
| H2 | Training/serving skew: log serving features and train on them; reuse code across both pipelines | **CONFIRMED** | Zinkevich, "Rules of Machine Learning," Rules #29–#32, #37 — https://developers.google.com/machine-learning/guides/rules-of-ml | High |
| H3 | A feature store's defining capability is the **point-in-time (AS-OF) join**, not caching | **CONFIRMED** | Feast — https://docs.feast.dev/getting-started/concepts/point-in-time-joins | High |
| H4 | Schemas should be **inferred, versioned, and co-evolved**, not written once | **CONFIRMED** | Breck, Polyzotis, Roy, Whang & Zinkevich, "Data Validation for Machine Learning," MLSys 2019 — https://mlsys.org/Conferences/2019/doc/2019/167.pdf | High |
| H5 | Data problems compound downstream and surface late, as model failures | **CONFIRMED** | Sambasivan et al., "Data Cascades in High-Stakes AI," CHI 2021 — https://dl.acm.org/doi/fullHtml/10.1145/3411764.3445518. 53 practitioners | High |
| H6 | Process historians apply swinging-door compression that *"interferes with many types of data-driven analyses"* — and it is detectable | **CONFIRMED** | Thornhill, Choudhury & Shah, *J. Process Control* 14(4):389–398, 2004 — https://discovery.ucl.ac.uk/438/. **Directly relevant to your future real-data ingest** | High |
| H7 | Evidently switches from hypothesis tests (n ≤ 1000) to distance metrics (n > 1000) because tests over-reject at scale | **CONFIRMED** | https://docs.evidentlyai.com/metrics/preset_data_drift. Wasserstein / Jensen-Shannon at threshold 0.1 | High |
| H8 | Datasheets and Model Cards | **CONFIRMED** | Gebru et al., *CACM* 64(12):86–92, 2021 — https://arxiv.org/abs/1803.09010; Mitchell et al., FAT\* 2019 — https://arxiv.org/abs/1810.03993 | High |

---

## I. Feature engineering

| # | Claim | Verdict | Source | Confidence |
|---|---|---|---|---|
| I1 | tsfresh's FRESH filter uses hypothesis tests with **Benjamini-Yekutieli** FDR control (valid under arbitrary dependency) | **CONFIRMED** | https://tsfresh.readthedocs.io/. Christ, Braun, Neuffer & Kempa-Liehr, *Neurocomputing* 307:72–77, 2018 | High |
| I2 | tsfresh is documented as unsuitable for *"highly irregular time series where equal time spacing assumptions may not hold"* | **CONFIRMED** | Same. Relevant given your dropouts | High |
| I3 | Curse of dimensionality: capturing fraction `r` of a `p`-dim hypercube needs edge length `r^(1/p)`; nearest/farthest distance ratio → 1 | **CONFIRMED** | Hastie, Tibshirani & Friedman, *ESL* §2.5 — https://hastie.su.domains/ElemStatLearn/. **This is the real justification for choosing Isolation Forest over distance-based detectors, and it is not in your notes** | High / Med on section number |

---

## Verify before citing

- **ESL §7.10.2's exact numbers** (5000 predictors, 50 samples, ~3% error) were
  stated from standard knowledge; the PDF was not retrieved.
- **ISO/IEC 25012's 15 characteristics** — names are consistent across secondary
  sources but the standard text is paywalled and blocks automated fetch. Prefer
  the freely verifiable **DAMA UK six dimensions** (completeness, uniqueness,
  timeliness, validity, accuracy, consistency).
- **Hampel `t = 3`** is the community default, not confirmed from the paper.
- **Axelsson (2000)** and the **Moreno-Torres (2012)** wording are from
  abstracts and secondary description; substance is high-confidence, exact
  quotations are not.
