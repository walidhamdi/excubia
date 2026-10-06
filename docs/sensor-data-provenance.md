# Sensor data provenance — what is measured, and what is invented

**Date:** 2026-09-21 · **Generator:** `excubia_ml.simulator.sensors`
**Datasets:** `ml-research/notebooks/datasets/v4/<SENSOR>/1m/`
**Fidelity checks:** `excubia_ml.fidelity.multi`

---

## Read this before using any of it

Eight sensors now have 1M-window datasets and are seeded into the database.
**Only one of them has a measured reference anywhere in this repository.**

A parquet file of plausible numbers is indistinguishable from a measured one
unless it says otherwise. So every dataset carries a `provenance` field, every
`build_report.json` repeats the warning, and this table is the authority.

| Sensor | Provenance | Basis |
|---|---|---|
| **VIBRATION** | `GROUNDED` | `datasets/v1/dataset_v1_report.md:79-89` — mean 0.199, std 0.0335 measured over ~1.2M real readings on MA-SK-01 and MA-SK-02 |
| **TOWER** | `SPEC` | `sensor-thresholds.ts` cuts 0–100 at ≤33 green / 34–66 orange / >66 red; simulator nominal green band 0–25 |
| **TEMPERATURE** | `WEAK` | No range defined. Unit `°C` declared with `never: true`. The only numbers in the repo are a `47.3 degC` test fixture and `sensor-snapshot-builder.ts`'s hardcoded `temperature: 55`, which that file's own header calls technical debt |
| **PRESSURE** | `INVENTED` | Unit `bar` declared, `never: true`, no range anywhere |
| **HUMIDITY** | `INVENTED` | Enum value only |
| **SPEED** | `INVENTED` | Enum value only |
| **SOUND** | `INVENTED` | Enum value only |
| **FORCE** | `INVENTED` | Enum value only |

`INVENTED` means: no unit, no band, no handler and no generator existed. The
physics below was **chosen by the author to be plausible for a wire-harness
machine**. It describes no real equipment. It is suitable for exercising a
pipeline, building a demo, or shaping a UI. It is **not** evidence about how
any Excubia machine behaves, and no figure derived from it should be quoted as
an observation.

Two further facts worth knowing:

- **VIBRATION is not a physical magnitude.** `extract.py:20` and the v1 report
  both record that `anomaly_score` is already an on-device model's output. The
  `unit: "g"` on the wire is cosmetic. "Realistic vibration" here means a
  realistic *score* distribution.
- **TEMPERATURE and PRESSURE never alert**, by product definition
  (`sensors-and-faults.md:18`, `SENSOR_BAND_SPEC` `never: true`). They are
  recorded and never ticketed. Fine for unsupervised data, but it means there
  is no threshold to anchor "normal" against.

---

## The physics, and why each number is what it is

All sensors share the existing duty cycle — RUNNING 1400 s → OFF 130 s →
STANDBY 130 s — and the 23 s machine cycle where it physically applies.

| Sensor | Unit | Idle | Running | Cycle | Multi-hour driver |
|---|---|---|---|---|---|
| VIBRATION | score | 0.05 | 0.199 ± 0.028 | ±0.02 | shift-coupled ±0.035 |
| TEMPERATURE | °C | decays toward 22 | rises toward 55 | — | 40 min thermal lag + 6 °C daily ambient |
| PRESSURE | bar | 6.2 | 6.0, −0.25 on actuation | ±0.25 | compressor duty ±0.45 |
| HUMIDITY | %RH | 45 | 45 (uncoupled) | — | 10 %RH daily swing |
| SPEED | m/min | 0.0 | 2.5 ± 0.08 | ±0.15 | shift-coupled ±0.4 |
| SOUND | dBA | 55 | 78 ± 1.2 | ±2 | shift-coupled ±5 |
| FORCE | N | 0 | 2200 ± 40 | ±150 | tool wear +260 per shift, sawtooth |
| TOWER | 0–100 | 10 | 10–25 green | — | autocorrelated orange excursions |

### Choices that are not arbitrary

**TEMPERATURE integrates load rather than following it.** A 40-minute
first-order lag (30–60 min is typical for motor and gearbox mass). The
consequence is worth stating plainly: with only 260 s of idle per 1660 s duty
cycle, **the machine never returns to ambient** — it settles into a 46–56 °C
band. `idle_mean: 22` is the temperature it decays *toward*, not one it
reaches. This is the one sensor here whose shape is genuinely different from
CURRENT rather than a rescaled copy of it, which is why `slope` and
`delta_lag1` carry real information for it.

**HUMIDITY is deliberately not coupled to the duty cycle.** Ambient humidity
does not care whether the machine is running. Coupling it would manufacture a
correlation that a model would then learn.

**Multi-hour drivers are sized relative to the duty-cycle swing, not as a fixed
percentage.** `check_multi_hour_structure` compares hourly-level std to
within-hour std; a sensor whose running/idle contrast dominates its variance
needs a proportionally larger shift term to show any multi-hour structure at
all. CURRENT scores 0.89 against a 0.5 bar. Shift-to-shift variation is real —
product mix, operator, tool age — so this is realism rather than curve-fitting,
but it *is* a choice and it is why these numbers are the size they are.

**Idle is never a frozen constant.** The pre-existing vibration generator used
a literal `0.05` while idle, giving zero variance. A real sensor reading a
still machine still has a noise floor, and a zero-variance baseline causes
`add_features` to silently drop every row that depends on it.

**Machine state is never promoted to PEAK.** `generate._label_state` labels a
row PEAK when the CURRENT reading is 5–9 A. Stamping that onto a humidity
reading would be a lie, so these generators emit only RUNNING / OFF / STANDBY.

**Normal-only means normal-only.** VIBRATION never reaches the 0.5 WARNING
line; TOWER never reaches red (>66). Fabricating a fault inside data labelled
normal would poison every downstream measurement.

---

## RNG isolation — why v3 still reproduces

Each sensor draws from `np.random.default_rng([machine_seed, STREAM_ID])`,
independent of `generate.py`'s stream.

This is not tidiness. `_generate_machine` draws every sensor from one
`Generator` in a fixed interleaved order; adding a sensor to that loop shifts
every subsequent draw and regenerates the CURRENT series. That would have
destroyed v3's determinism evidence — the 36h tier reproducing threshold
`0.7017017824875763` and artifact `sha256 cf3beec6…` byte for byte. Both still
reproduce, and `tests/test_sensor_physics.py::test_v3_current_is_unaffected`
pins it.

A welcome side effect: with no prior draw order to reproduce, these generators
are vectorized rather than per-sample loops. All eight 1M datasets build in
about 56 seconds combined.

---

## What was produced

### Datasets — `ml-research/notebooks/datasets/v4/<SENSOR>/1m/`

Train on KO-WH-01 and MA-SK-01; **MA-SK-02 held out**, never trained on. Same
split discipline and same horizon (5,000,600 s ≈ 57.9 simulated days) as v3, so
window counts are directly comparable.

| Sensor | Provenance | Train windows | Eval windows | Observed min | max | mean |
|---|---|---|---|---|---|---|
| VIBRATION | GROUNDED | 1,000,099 | 500,047 | 0.014 | 0.378 | 0.176 |
| TOWER | SPEC | 1,000,105 | 500,054 | 0 | 60 | 21.4 |
| TEMPERATURE | WEAK | 1,000,100 | 500,049 | 46.1 | 56.0 | 49.8 |
| PRESSURE | INVENTED | 1,000,098 | 500,052 | 5.38 | 6.61 | 6.03 |
| HUMIDITY | INVENTED | 1,000,106 | 500,054 | 32.4 | 57.3 | 45.0 |
| SPEED | INVENTED | 1,000,097 | 500,049 | 0.00 | 3.20 | 2.11 |
| SOUND | INVENTED | 1,000,105 | 500,043 | 51.3 | 87.9 | 74.4 |
| FORCE | INVENTED | 1,000,099 | 500,051 | 0 | 2776 | 1965.5 |

**8,000,809 train and 4,000,399 eval windows**, 390 MB of parquet.

**No models were trained.** Each sensor would need its own threshold, baseline,
model directory and honest evaluation — and the sidecar serves exactly one
CURRENT model, with `MlBaseline` and `MlWindowScore` keyed to
`sensorType: CURRENT`.

### Fidelity — 24/24 applicable checks pass, 16 not applicable

`tier1.py` is calibrated in amperes: `_current()` hard-filters to CURRENT, and
three of its five checks carry ampere constants. Pointed at VIBRATION it fails
three of five — not because the data is wrong but because the yardstick is in
the wrong unit. `fidelity/multi.py` therefore reuses the two genuinely unitless
checks (an autocorrelation and a std ratio) and implements per-sensor
equivalents for the rest.

**A check that cannot apply is reported `N/A` with its reason, never counted as
a pass.** `check_load_variation` asks whether load grazes a documented
normal-but-high band; HUMIDITY has no such band and no configuration invents
one. A 5/5 that includes three checks which never ran is a worse artifact than
an honest 2/2.

| Sensor | Verdict | Not applicable |
|---|---|---|
| VIBRATION | 4/4 | 1 |
| SPEED | 4/4 | 1 |
| FORCE | 4/4 | 1 |
| PRESSURE | 3/3 | 2 |
| SOUND | 3/3 | 2 |
| TEMPERATURE | 2/2 | 3 |
| HUMIDITY | 2/2 | 3 |
| TOWER | 2/2 | 3 |

### Database

Seeded via `demo_pipeline/seed_sensors.py` over MQTT, so the real ingestion
path runs. Payload shapes match `device-contract.ts:67-115` exactly — note
`current` must carry **both** `rms` and `value`, because the gateway reads
`rms` while `datasets/v1/queries/02_events.sql` and the mobile app read `value`.

**All nine sensors are published interleaved by timestamp, not sensor by
sensor.** This is not cosmetic. A real Jetson emits every sensor it has every
2 s, so the event stream interleaves; draining one sensor's two hours before
starting the next produces a database whose recent history is single-sensor.
That is unfaithful to the device, and it is invisible in any view that reads
"the latest N events" — the dashboard fetches `/events?limit=50` globally
(`App.tsx:244`), so one sensor crowds out every other and the charts render
empty despite the rows existing. Pinned by
`tests/test_seed_payloads.py::test_schedule_is_ordered_by_time_not_by_sensor`.

`VIBRATION` and `TOWER` have real gateway handlers and receive classified
states (`NORMAL`, `GREEN`). **The other five fall through to
`mqtt-gateway.service.ts:131`'s default branch and land with `state='UNKNOWN'`
and `priority=0`.** That is what the gateway genuinely does with a sensor it
has no declared bands for. Giving them real states means adding entries to
`sensor-thresholds.ts`, which is a product decision rather than a data one.

---

## If you want this to stop being invented

In order of value:

1. **Record real telemetry for these sensors.** One shift of genuine data
   replaces every invented number above and turns five `INVENTED` labels into
   `GROUNDED` ones.
2. **Declare bands in `sensor-thresholds.ts`** for any sensor that should
   alert. Until then they are recorded and never ticketed, and the five
   unhandled ones cannot get a meaningful `state`.
3. **Decide whether TEMPERATURE's `55` reference is real.** It is currently a
   hardcoded constant that the file containing it flags as technical debt, and
   it is the sole anchor for this sensor's entire range.
