# Excubia ML Learning System

A curriculum built from your own project, for going from software engineer to ML
engineer — with data reasoning as the spine, not pandas syntax.

**Your original files were not touched.** Everything here lives under
`learning/`. `notebooks/`, `src/` and `tests/` are exactly as you left them.

---

## The files

| File | What it is | When to read it |
|---|---|---|
| [`LEARNING_MAP.md`](LEARNING_MAP.md) | The dependency graph (L0–L16) and where your project already sits on it | First. It explains why the order is what it is |
| [`CURRICULUM.md`](CURRICULUM.md) | 78 lessons across 17 levels, each with a core question, an Excubia lab and a mastery gate | Second, then as a reference |
| [`notes/EMPIRICAL_FINDINGS.md`](notes/EMPIRICAL_FINDINGS.md) | Everything I measured on your actual parquet and your saved model | Read this one properly. It is the evidence behind every claim elsewhere |
| [`GAPS_TO_FILL.md`](GAPS_TO_FILL.md) | What is missing, ranked by expected damage to your project | When deciding what to fix first |
| [`GLOSSARY.md`](GLOSSARY.md) | Terms with simple + technical definitions, an Excubia example, and the common misconception | Look up as needed. Entries marked ⚑ are misconceptions live in your project today |
| [`RESEARCH_SOURCES.md`](RESEARCH_SOURCES.md) | Primary sources with verdicts and confidence levels | When you want to check a claim, or cite one |
| [`MISTAKES.md`](MISTAKES.md) | Your conceptual error log, plus 6 pre-seeded predictions | After every lesson |
| [`PROGRESS.md`](PROGRESS.md) | Lesson status, mastery gates, spaced-repetition schedule | After every lesson |

Working directories: `labs/` for exercise code, `data/` for practice datasets,
`notes/` for analysis.

---

## How a lesson works

1. **I teach one concept** — concept, intuition, why it matters, a real example,
   the mathematics with every variable defined, before/after data, a Python
   implementation, failure modes, leakage risks, and trade-offs.
2. **I ask you questions** before you write any code.
3. **You do an exercise.** I will not show you the solution unless you ask.
4. **I evaluate your reasoning**, not just your answer.
5. **I push back.** "I removed the outliers" gets "why?" — every time.
6. **We connect it to Excubia** and to a realistic interview question.
7. **The mastery gate decides** whether we move on.

Old concepts come back inside later lessons without being announced as reviews.
That is deliberate.

---

## Ground rules

**Prerequisites are enforced.** If you ask to jump to XGBoost, neural networks
or transformers, I will tell you which prerequisite is missing and why. The
evidence for that judgement is measured, not assumed — see
[`EMPIRICAL_FINDINGS.md`](notes/EMPIRICAL_FINDINGS.md).

**You justify every decision.** Not "I filled NaNs with the mean" but why mean
rather than median, what it does to the variance, and where the imputer was
fitted.

**Nothing is correct until it is verified.** Assertions, before/after
statistics, row counts, schema checks, distribution checks. Every claim in this
workspace was measured on your data or traced to a primary source, and where
the two disagreed I said so.

**Difficult concepts get a Tunisian Arabic explanation** when that helps.

---

## Setup

There is no `pyproject.toml` in this folder — it is a partial slice of your
repo, so `uv sync` will not work here. For labs:

```bash
uv run --with "pandas>=2.2.3" --with "numpy>=2.1" --with pyarrow \
       --with scikit-learn --with joblib --with matplotlib python <script>
```

Or create a venv once:

```bash
uv venv learning/.venv
uv pip install --python learning/.venv pandas numpy pyarrow scikit-learn joblib matplotlib
```

To reproduce anything in `EMPIRICAL_FINDINGS.md`, run from the repo root so
`src/excubia_ml` resolves (`sys.path.insert(0, 'src')`).

---

## Three things worth knowing before we start

**1. Your protocol instincts are good.** Locking the threshold from training
scores before looking at eval, refusing to interpolate telemetry holes, building
`feature_matrix()` as a single validated door after an audit caught a leak,
writing a fidelity suite that reports "a green cell is not a claim that the
simulator is realistic" — that is better discipline than most production ML
work. This curriculum is not remedial.

**2. The gap is upstream of where you are strong.** You are solid from dataset
design onward and thin on profiling, distributions, and feature analysis. That
is why 2 of your 8 features turned out to be exact duplicates of others, and why
a z-score is being applied to a trimodal variable. You built a careful protocol
on a feature space nobody had looked at.

**3. Two of the most useful findings came from things being wrong.** A research
pass concluded your 0.70 threshold was impossible — measuring your actual data
showed it was real, and revealed *why*: the alert line sits at 88% of the
score's usable range, leaving almost no headroom between the worst healthy
window and a genuine fault. And my own first guess at fixing the missed
stuck-sensor fault (add a `std/mean` ratio feature) simply did not work; what
worked was a two-line physics rule with zero false alarms on 38,141 windows.

Being wrong in a way you can measure is the whole method.

---

## Start

When you are ready:

> **START LESSON 1**

Lesson 1 is **L0.1 — What is one row?** We will use
`training_features.parquet`, and by the end you will be able to state the grain
and key of an unfamiliar table and explain why getting it wrong invalidates
every number computed downstream.
