# PROGRESS

Started: 2026-09-01. Updated after every lesson.

## Status legend

| Mark | Meaning |
|---|---|
| ⬜ | Not started |
| 🟨 | Taught, gate not yet passed |
| 🟩 | Gate passed |
| 🟥 | Gate failed once — scheduled for re-test |
| 🔁 | Due for spaced review |

---

## Level status

| Level | Lessons | Status | Gate passed | Next review |
|---|---|---|---|---|
| L0 Unit of analysis | 3 | ⬜ | — | — |
| L1 Profiling & EDA | 4 | ⬜ | — | — |
| L2 Data quality | 4 | ⬜ | — | — |
| L3 Missing data | 5 | ⬜ | — | — |
| L4 Outliers & robust stats | 5 | ⬜ | — | — |
| L5 Distributions & transforms | 4 | ⬜ | — | — |
| L6 Categorical/text/dates | 5 | ⬜ | — | — |
| L7 Time series | 6 | ⬜ | — | — |
| L8 Feature engineering | 5 | ⬜ | — | — |
| L9 Dataset design | 4 | ⬜ | — | — |
| L10 Splitting & leakage | 6 | ⬜ | — | — |
| L11 Cross-validation | 4 | ⬜ | — | — |
| L12 Models | 5 | ⬜ | — | — |
| L13 Thresholds | 4 | ⬜ | — | — |
| L14 Evaluation & error analysis | 5 | ⬜ | — | — |
| L15 Pipelines & reproducibility | 4 | ⬜ | — | — |
| L16 Production | 5 | ⬜ | — | — |

**Total: 0 / 78 lessons.**

---

## Baseline assessment (from folder analysis, before teaching)

This is my read of where you already are, so we do not waste time on what you
know. It will be corrected by your actual answers — first-lesson performance
overrides this table.

### Already strong — will be tested, not taught

| Concept | Evidence in your work |
|---|---|
| Feature contracts as code | `feature_matrix()` — four sequential gates, import-time disjointness assert |
| No-imputation discipline | `windows.py` rejects windows rather than interpolating, and says why |
| Threshold protocol | p99 locked from train scores **before** eval was inspected |
| Determinism as a testable property | byte-identical parquet across runs, seeded fixtures |
| Falsifiable data-quality gates | Tier-1: 23 justified thresholds, exit code 1 on failure |
| Boundary testing | ±0.01 s on every gap rule |
| Epistemic honesty in reporting | "A green cell is not a claim that the simulator is realistic" |

That last one is rarer than the technical items. Keep it.

### Known gaps — measured, not guessed

| Gap | Evidence | Lesson |
|---|---|---|
| Never profiled the feature distributions | `mean` is trimodal; nothing in the repo notices | L1.2 |
| Never checked feature redundancy | matrix rank 7 of 8; `corr(mean, deviation) = 1.0` exactly | L1.3, L8.2 |
| Z-score applied to a multimodal variable | `deviation` is affine in `mean` and therefore free of information | L5.1 |
| Never fitted a baseline model | no rolling z-score, no 9 A comparison, anywhere in the repo | L12.1 |
| No cross-validation | zero splitters used | L11 |
| No episode-level metrics | 12,954 overlapping windows treated as independent | L0.2, L14.2 |
| Split is weaker than believed | eval p50 0.4242 vs train 0.4234 — near-vacuous | L10.3 |
| Features cannot see cycle period | 23 s → 29 s moves FA by 0.16 pp | L7.5, L8.1 |
| Modelling step has no tests at all | `grep` for `.fit(` finds only a docstring | L15 |

---

## Open questions I will re-ask without warning

Spaced repetition works by surprise, so these will surface inside later lessons
rather than as announced reviews.

| Concept | First taught | Re-ask at | Re-ask again |
|---|---|---|---|
| *(populated as lessons complete)* | | | |

---

## Walkthroughs — mesurés sur données réelles

Les documents de [`walkthroughs/`](walkthroughs/) ne remplacent pas le
curriculum : ils lui donnent des portes de sortie sur des chiffres réels.

| Niveau | Porte désormais disponible |
|---|---|
| L10 Splitting & leakage | `eval_set` de v1 est un sur-ensemble de `train` à 44,7 % — expliquer pourquoi la borne MA-SK-02 n'est pas négociable |
| L11 Cross-validation | pourquoi la LOGO ne peut PAS estimer le rappel ici (2 plis sur 3 sans positif), et ce qu'elle mesure quand même |
| L13 Thresholds | [`03_the_threshold_is_the_model.md`](walkthroughs/03_the_threshold_is_the_model.md) — même modèle, précision 1,000 ou 0,238 selon le seuil seul |
| L14 Evaluation | [`02_first_real_evaluation.md`](walkthroughs/02_first_real_evaluation.md) — ROC-AUC 0,9934 à côté d'une précision de 0,238 |
| L15 Reproducibility | [`01_reproducible_training.md`](walkthroughs/01_reproducible_training.md) — pourquoi le seuil se reproduit et pas le sha256 |

## Session log

| Date | Lesson | Result | Notes |
|---|---|---|---|
| 2026-09-01 | — | Curriculum built | Folder analysed, 3 research agents, data profiled and model re-run |
| 2026-09-21 | — | Première évaluation réelle | CLI `excubia-train`/`excubia-evaluate`. Sur v1, la règle en place bat le modèle (PR-AUC 0,9826 contre 0,9522). 4 constats de `EMPIRICAL_FINDINGS.md` ne transfèrent pas. Tests 187 → 221 |
