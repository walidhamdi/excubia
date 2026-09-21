# MISTAKES

One entry per conceptual mistake. The point is to fix the *mental model*, not to
record a wrong answer. A mistake only leaves this file when you get the same
concept right twice, in different contexts, at least a week apart.

## Entry format

```
### M-NNN · <short name>
**Date:** | **Lesson:** | **Status:** open / closed
**What I said or did:**
**What is actually true:**
**Why my reasoning went wrong:** ← the important field
**The generalisation:**
**How to catch it next time:**
```

The fourth field is the one that matters. "I forgot" is never the real answer;
there is always a model underneath that produced the error.

---

## Open entries

*None yet — teaching has not started.*

---

## Pre-seeded entries from the folder analysis

These are not your mistakes yet. They are mistakes **present in the current
project** that you have not been asked about. Each is a live prediction: when
the matching lesson arrives, I will ask, and we will find out whether the
misconception is yours or just the code's. If you get it right, the entry is
deleted rather than closed.

---

### M-P01 · A z-score measures unusualness
**Predicted at:** L5.1 · **Status:** unverified

**The belief:** `deviation = (mean − μ) / σ` tells the model how unusual this
window's load is.

**What is actually true:** μ and σ are frozen constants per machine, so
`deviation` is an **affine function of `mean`**. Measured correlation:
1.000000000000. It adds exactly zero information to a model that already has
`mean`. Worse, the underlying distribution is trimodal (idle 0.05 A, low shift
3.2 A, high shift 4.4 A), so "distance from the mean in standard deviations" is
measured from a point in a **valley between modes** where almost no data lives.
`deviation = −2.24` does not mean "rare"; it means "idle", which is 13.9% of all
windows.

**Why the reasoning goes wrong:** z-scores are taught with a bell curve on the
board. The formula is remembered; the assumption it rests on (unimodal,
roughly symmetric, location-scale) is not. The formula still *computes* on any
input, so nothing complains.

**The generalisation:** a transformation that runs without error has not
thereby been validated. Every summary statistic encodes an assumption about
distribution shape. Look at the histogram before choosing the statistic.

**How to catch it next time:** before any centre-and-scale operation, plot the
variable. If it has more than one mode, a global z-score is the wrong tool —
condition on the mode instead.

---

### M-P02 · Held-out means generalisation-tested
**Predicted at:** L10.3 · **Status:** unverified

**The belief:** holding out MA-SK-02 by machine tests whether the model
generalises to a new machine — "that mimics deploying to a new box on the
factory floor."

**What is actually true:** all three machines come from the same generator with
the same physics constants, differing only in a seed. Their window-mean
statistics agree to four decimal places (3.213214 / 3.212632 / 3.212452). The
test therefore **cannot fail**. Measured: train p50 0.4234, eval p50 0.4242, FA
1.00% vs 0.97%. Training on one machine alone and scoring the other two gives
1.13% and 1.06%. Perturbing the eval machine by +15% load — an ordinary
difference between two real machines — nearly triples the alert rate to 2.60%.

**Why the reasoning goes wrong:** "machine-disjoint" is a property of the
**split procedure**. Generalisation is a property of the **distributions**. The
procedure is correct and the conclusion still does not follow. Doing the right
methodological thing feels like evidence, and it is easy to stop there.

**The generalisation:** a split is only as strong as the distribution shift it
actually contains. Always measure how different the held-out data is before
claiming what the held-out result proves.

**How to catch it next time:** ask "what would have to be true for this test to
fail?" If you cannot construct that scenario, the test proves nothing.

---

### M-P03 · A monotonic counter is dangerous because it isolates cleanly
**Predicted at:** L10.1 · **Status:** unverified

**The belief:** from `features.py:1-8` — `window_start` "is a monotonic counter
that an Isolation Forest isolates cleanly, producing credible and entirely
meaningless scores."

**What is actually true:** the guard is right; the stated mechanism is not.
Measured — a forest trained on `window_start` alone gives p50 0.5064 and p99
0.6416, versus 0.4234 / 0.7017 for the real model. A uniformly spaced counter is
the *least* isolable variable possible: uniform density means near-constant path
lengths and a **flatter** score distribution. The real harms are (a) dilution —
Isolation Forest picks split features uniformly at random, so every split spent
on a meaningless axis is a split not spent on a physical one, and (b) edge
artifacts — windows near the start and end of the recording pick up anomaly
score purely from their position in time.

**Why the reasoning goes wrong:** "leakage" and "useless feature" get collapsed
into one category because both are fixed by the same action (remove the column).
They have different symptoms and different severities, and the fix for one is
not always the fix for the other.

**The generalisation:** know the mechanism, not just the rule. A rule you cannot
derive will be misapplied at the first case that does not match the example you
memorised.

**How to catch it next time:** when you state a reason, ask whether you could
predict the *measurement* it implies. Here: "isolates cleanly" predicts a high
p99. The measurement says the opposite.

---

### M-P04 · The false-alarm rate is a random 1% tail
**Predicted at:** L14.4 · **Status:** unverified

**The belief:** at a p99 threshold, ~1% of healthy windows alert by
construction; these are unavoidable noise.

**What is actually true:** they are not noise and they are not random. Measured
on held-out data, alerting windows have median `std` 2.179 vs 0.606, median
`range` 5.218 vs 1.739, and median `delta_lag1` −0.691 vs −0.000. Exactly **0%**
of alerting windows are idle, versus 14.0% of non-alerting ones. The alerts are
the 60 s windows that **straddle a RUNNING → OFF transition** — an artifact
manufactured by fixed-length windowing over a state machine. More data will not
shrink them, and they will reproduce identically on real hardware.

**Why the reasoning goes wrong:** "1% by construction" is a true statement about
the *quantile*, and it is satisfying enough to stop the investigation. But the
quantile says how many, never which ones.

**The generalisation:** always segment your errors. An error rate is a summary;
the mechanism lives in the composition. "1% false alarms" and "1% false alarms,
all of them state transitions" call for completely different responses.

**How to catch it next time:** after computing any error rate, group the errors
by every available column and compare medians. Five minutes of work.

---

### M-P05 · If the model misses it, the model needs improving
**Predicted at:** L8.5 · **Status:** unverified

**The belief:** the stuck-sensor fault is missed, so the fix is better features
or a better model.

**What is actually true:** measured — the forest ranks stuck-sensor windows at
the 86th–91st percentile of training scores. Catching them requires dropping the
threshold to roughly a 9% false-alarm rate. Adding `cv = std/mean` does not
help (still 0/17). Dropping the redundant features does not help (still 0/17).
Meanwhile the region is *literally empty* in training — 0 of 25,908 windows have
`mean > 1.0 & std < 0.10` — and a two-condition rule catches the episode with
**0 false alarms across 38,141 healthy windows**.

**Why the reasoning goes wrong:** once a model is the centrepiece, every problem
gets framed as a model problem. Isolation Forest scores by *local density*, not
by distance from the observed boundary; a point just past the minimum of an axis
whose low end is densely populated (12.64% of windows have `std < 0.05`, all of
them idle) does not get isolated. That is a structural property, not a tuning
deficiency.

**The generalisation:** know what your detector is *constitutionally* unable to
see, and cover those cases with something else. Mature systems are hybrids: a
model for unknown-unknowns, explicit rules for known physics.

**How to catch it next time:** when a model misses something obvious, first ask
"is this region empty in training?" If yes and the model still misses it, the
failure is structural and no amount of tuning will fix it.

---

### M-P06 · The documented contract is the implemented contract
**Predicted at:** L16.1 · **Status:** unverified

**The belief:** `ml-isolation-forest-integration.md` §5.2 tells the Nest
developer that the baseline is "frozen per machine × CURRENT from **that
machine's** SHADOW / train period."

**What is actually true:** `build.py:17-24` does something else for the eval
machine. The dict comprehension re-keys both train baselines to `"CURRENT"`,
they collide, **last one wins**, and MA-SK-02 silently inherits **MA-SK-01's**
mean and std. A Nest developer following the document would compute a different
`deviation` than the training pipeline produced — the same feature name carrying
two different definitions on either side of the wire. This function has **zero
test coverage**.

**Why the reasoning goes wrong:** the document and the code were written at
different times by the same person, who knew what was meant. Prose does not fail
a test suite.

**The generalisation:** training/serving skew enters through *documentation*
more often than through code. Anything reimplemented on the other side of a
network boundary needs a parity test, not a paragraph.

**How to catch it next time:** for every feature computed in two languages,
write a test that feeds identical input to both and asserts identical output.

---

## Patterns to watch for

Once four or more entries are open, the recurring shapes go here. From the
pre-seeded set, one shape already repeats: **a correct procedure being taken as
evidence for a conclusion it does not support** (M-P02, M-P04, M-P05). Worth
watching.
