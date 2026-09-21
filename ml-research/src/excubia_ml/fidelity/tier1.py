"""Tier 1 fidelity: structural checks that need no real-machine trace.

Necessary, not sufficient. Passing all five does not make a dataset realistic —
only the Tier 3 transfer test decides that. Failing any one of them means the
dataset is definitely not realistic, which is worth knowing cheaply.

No threshold here may depend on how long the recording is. A metric that
improves because someone recorded for longer measures the recording, not the
data.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import pandas as pd

from excubia_ml.windows import MAX_GAP_SECONDS

# Two percent of a week is about three and a half hours. Below that there is no
# shift structure to speak of, only noise. A real two-shift machine with breaks
# and a weekend idles far more than this, so the bar stays conservative.
MIN_IDLE_SHARE = 0.02
# An OFF machine is not drawing cutting current; at this system's ~3 A running
# level that puts OFF below ~0.3 A, which is idle/standby draw, not a labelled
# lie. Do not invent a tighter number.
MAX_OFF_TO_RUNNING_RATIO = 0.10
# Documented PEAK band: <5 → RUNNING, 5–9 → PEAK, ≥9 → OVERCURRENT.
# 5 inclusive, 9 exclusive. Matching docs/sensors-and-faults.md.
PEAK_LOW_AMPERES = 5.0
PEAK_HIGH_AMPERES = 9.0

# Cut cycles on this equipment are seconds to a minute long, so a period beyond
# sixty samples is not a cut cycle at the cadences this dump records. This bounds
# the PRIMARY peak only; see MAX_ACF_COMPUTED_LAG.
MAX_ACF_LAG = 60
# The peak must clear the autocorrelation's own sampling noise, which runs at
# roughly 1/sqrt(n) for a segment of n observations. At MIN_SEGMENT_OBSERVATIONS
# that noise is about 0.04, so this threshold sits more than three standard
# errors out.
MIN_ACF_PEAK = 0.15
# A peak must RISE by this much over the previous lag. A monotonically decaying
# AR(1) autocorrelation wiggles by roughly 1/sqrt(n) from sampling noise, which
# would manufacture local maxima if bare local-maximality were the test.
MIN_ACF_PROMINENCE = 0.05
# 18 is the period at which a sinusoid's own ACF rise, 1 - cos(2π / P), equals
# MIN_ACF_PROMINENCE. Shorter lags keep this unscaled floor; longer lags follow
# sinusoid geometry so a smooth cycle remains reachable through MAX_ACF_LAG.
_PROMINENCE_SCALE_LAG = 18
# A genuine repeating cycle also correlates at twice its period. Cadence jitter
# and cycle-length variation smear that harmonic, so allow 10% on its position.
HARMONIC_LAG_TOLERANCE = 0.1
# Harmonics attenuate: the same decay that damps the fundamental damps the
# harmonic further, so it is held to roughly half the primary floor.
MIN_ACF_HARMONIC_PEAK = 0.08
# The harmonic of a primary peak at MAX_ACF_LAG lands near twice that lag, so the
# autocorrelation has to be computed past the primary search range. Computing
# only MAX_ACF_LAG lags put the harmonic window of every primary lag above
# MAX_ACF_LAG / 2.2 outside the array, which made those lags unqualifiable
# however clean their periodicity.
MAX_ACF_COMPUTED_LAG = math.ceil((2.0 + 2.0 * HARMONIC_LAG_TOLERANCE) * MAX_ACF_LAG)
# White noise draws a qualifying peak-plus-harmonic by chance when the segment is
# short. Measured against the lag arrangement above, 10 000 draws per length: 14%
# of draws qualify at 4 * MAX_ACF_LAG observations, 1.3% at 400, 0.1% here (18 in
# 20 000 across two runs, about one segment in 1100), none at 1000.
#
# So this is a deliberate floor, not a measured zero, and the residual rate is
# accepted rather than chased. Raising it to 1000 would buy a lower rate at the
# cost of reachability: at this dump's ~2.3 s cadence that demands some 37
# minutes of uninterrupted RUNNING, and a machine that stops between orders might
# never produce a single qualifying segment. A check that can never pass is the
# worse failure of the two, and a quantified one-in-1100 chance pass on one of
# five checks a human reads is tolerable. Being a multiple of the lag range, the
# floor also scales with the range searched rather than with how long anyone
# happened to record.
MIN_SEGMENT_OBSERVATIONS = 10 * MAX_ACF_LAG

# The ratio is a standard deviation across hour buckets; on three or fewer
# buckets it is whichever bucket happens to be extreme. Four hours is also the
# shortest span over which a shift pattern could show at all.
MIN_HOUR_BUCKETS = 4
# At this dump's ~2 s cadence a hundred observations is about three minutes.
# Below that the within-hour standard deviation is itself noise and can be
# arbitrarily small, which inflates the ratio without measuring anything.
MIN_HOUR_OBSERVATIONS = 100
# The statistic compares how far the hourly LEVEL moves against the spread
# WITHIN an hour. Requiring a half means the hourly level must shift by at least
# half the within-hour spread; below that, hour-to-hour differences are buried in
# the cut cycle and no reader could tell a shift pattern from noise. For scale, a
# machine whose shifts draw 2.4 A and 3.6 A against a within-hour spread near
# 0.85 A scores about 0.7.
MIN_SHIFT_SPREAD_RATIO = 0.5

# Fewer levels than this cannot establish a grid: the smallest observed gap is
# as likely to be an accident of a near-constant signal as a hardware step. A
# real current trace crosses hundreds of ADC codes over any operating period.
MIN_GRID_LEVELS = 10
# The current sensor in this system reports to at best three decimal places, so
# a spacing finer than a tenth of that step is float64 noise, not an ADC.
MIN_ADC_RESOLUTION = 1e-4
# The float64 image of a 0.1 mA (1e-4 A) decimal grid undershoots the exact step
# by ~1e-16 A relative; a relative tolerance of 1e-9 is six orders above that
# error and six orders below the next coarser decimal grid (1e-3 A), so honest
# four-decimal hardware passes and a 1 mA grid still fails the floor.
ADC_RESOLUTION_RTOL = 1e-9
# How far a gap may sit from a whole number of steps, measured in steps. The
# float64 round trip of decimal ADC readings costs well under 1e-9 steps, so
# this is generous for representation error while still rejecting off-grid data.
GRID_STEP_TOLERANCE = 1e-3
# A floor on the step size has no ceiling on how coarse the grid may be: values
# from round(x, 1) sit on a clean tenth-amp grid and satisfy every other clause,
# which is quantization four orders coarser than the hardware this check is named
# for. So the observed range must also cover this many grid codes. A real current
# sensor reporting to three decimals across a 1-5 A operating range crosses
# thousands of codes, making a hundred conservative while still rejecting a
# tenth-amp grid. Codes are counted on the value axis, so nothing here depends on
# how long the recording is.
MIN_GRID_CODE_SPAN = 100
# Above this share of off-grid gaps there is no grid to report. A genuine ADC
# trace puts every gap on a whole number of steps with room to spare, so past a
# hundredth the smallest gap is a stray difference and quoting it as a resolution
# would read as a measurement of hardware that is not there. Wording only: a
# single off-grid gap already fails the check.
NO_GRID_OFF_GRID_SHARE = 0.01


@dataclass(frozen=True)
class CheckResult:
    name: str
    passed: bool
    measured: str
    expected: str
    detail: str


def _current(frame: pd.DataFrame) -> pd.DataFrame:
    return frame[frame["sensor"] == "CURRENT"].dropna(subset=["value"])


def _running(frame: pd.DataFrame) -> pd.DataFrame:
    """Cycle and shift structure are properties of running operation.

    Including idle samples would let a machine pass the periodicity check on the
    strength of its on/off pattern alone.
    """
    current = _current(frame)
    return current[current["state"] == "RUNNING"]


def check_load_variation(frame: pd.DataFrame) -> CheckResult:
    """Normal-but-high load must graze the documented PEAK band.

    Width of the RUNNING envelope is reported so a later real-machine recording
    can set a bar; it does not decide the verdict today.
    """
    current = _current(frame)
    values = current["value"].to_numpy(dtype=float)
    finite = values[np.isfinite(values)]
    peak_share = (
        float(np.mean((finite >= PEAK_LOW_AMPERES) & (finite < PEAK_HIGH_AMPERES)))
        if len(finite)
        else 0.0
    )

    expected = (
        "PEAK share > 0 (readings in the documented 5–9 A band). Width is "
        "reported, not required."
    )
    detail = (
        "A machine whose load never grazes the PEAK band the threshold file "
        "reserves for normal-but-high operation has no load variation. The RUNNING "
        "envelope width is shown so a later real-machine recording can set a bar; "
        "it does not decide the verdict today."
    )

    running = current[current["state"] == "RUNNING"]["value"].to_numpy(dtype=float)
    running_finite = running[np.isfinite(running)]
    if len(running_finite) == 0:
        return CheckResult(
            name="load_variation",
            passed=False,
            measured=(
                f"no RUNNING rows, so no envelope to quote; PEAK share {peak_share:.4f}"
            ),
            expected=expected,
            detail=detail,
        )

    width = float(np.percentile(running_finite, 99) - np.percentile(running_finite, 1))
    fraction = width / PEAK_LOW_AMPERES
    return CheckResult(
        name="load_variation",
        passed=peak_share > 0.0,
        measured=(
            f"PEAK share {peak_share:.4f}; RUNNING p99-p1 {width:.4f} A "
            f"({fraction:.3f} of 0-5 A band, provisional)"
        ),
        expected=expected,
        detail=detail,
    )


def _autocorrelation(values: np.ndarray, max_lag: int) -> np.ndarray:
    centered = values - values.mean()
    denominator = float(np.dot(centered, centered))
    if denominator == 0.0:
        return np.zeros(max_lag)
    return np.array(
        [float(np.dot(centered[:-lag], centered[lag:]) / denominator)
         for lag in range(1, max_lag + 1)]
    )


def _longest_running_segment(frame: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    """The longest stretch of RUNNING observations with no gap over MAX_GAP_SECONDS.

    Filtering to RUNNING and autocorrelating the concatenated result would treat
    observations minutes of idle time apart as adjacent, so a cycle detected
    across such a splice would be an artefact of the concatenation.
    """
    running = _running(frame).sort_values("ts")
    timestamps = running["ts"].to_numpy(dtype=float)
    values = running["value"].to_numpy(dtype=float)
    if len(timestamps) == 0:
        return timestamps, values

    breaks = np.flatnonzero(np.diff(timestamps) > MAX_GAP_SECONDS) + 1
    starts = np.concatenate(([0], breaks))
    ends = np.concatenate((breaks, [len(timestamps)]))
    best = int(np.argmax(ends - starts))
    span = slice(int(starts[best]), int(ends[best]))
    return timestamps[span], values[span]


def _local_maxima(acf: np.ndarray) -> dict[int, float]:
    """Lag -> correlation for every strict local maximum the ACF can resolve.

    Lag 1 and the last computed lag are excluded because local-maximality is
    undecidable there: neither has a neighbour on both sides.
    """
    return {
        index + 1: float(acf[index])
        for index in range(1, len(acf) - 1)
        if acf[index] > acf[index - 1] and acf[index] > acf[index + 1]
    }


def _harmonic_peak(maxima: dict[int, float], lag: int) -> tuple[int, float] | None:
    """The strongest peak near twice `lag`, if the ACF holds one."""
    target = 2 * lag
    candidates = [
        (harmonic_lag, correlation)
        for harmonic_lag, correlation in maxima.items()
        if abs(harmonic_lag - target) <= HARMONIC_LAG_TOLERANCE * target
        and correlation >= MIN_ACF_HARMONIC_PEAK
    ]
    return max(candidates, key=lambda candidate: candidate[1]) if candidates else None


def _required_rise(lag: int) -> float:
    """Prominence floor at `lag`: never above MIN_ACF_PROMINENCE, scaled down
    past period 18 so a sinusoid's own rise remains reachable."""
    sinusoid_rise = 1.0 - math.cos(2.0 * math.pi / lag)
    rise_at_scale_lag = 1.0 - math.cos(2.0 * math.pi / _PROMINENCE_SCALE_LAG)
    return min(
        MIN_ACF_PROMINENCE,
        MIN_ACF_PROMINENCE * sinusoid_rise / rise_at_scale_lag,
    )


def check_cycle_periodicity(frame: pd.DataFrame) -> CheckResult:
    """A cutting machine repeats a cycle, so it correlates at the period and at
    twice it. AR(1) noise correlates at neither, and a lone bump only at one.

    The primary peak is looked for in lags 2..MAX_ACF_LAG while the last usable
    ACF lag is MAX_ACF_COMPUTED_LAG. Local-maximality needs a right-hand
    neighbour, so the ACF is computed one lag past that usable end.

    The period reported is the SMALLEST qualifying lag. Every integer multiple of
    a true period correlates as well as the period itself, so taking the
    strongest qualifying peak would report a multiple whenever noise happened to
    favour one — a 20 s cycle read as 40 s.
    """
    segment_ts, segment_values = _longest_running_segment(frame)
    expected = (
        f"a primary peak within lags 2..{MAX_ACF_LAG} whose rise meets the "
        f"prominence floor that scales with lag so a sinusoid remains reachable "
        f"through lag {MAX_ACF_LAG} (unscaled floor {MIN_ACF_PROMINENCE} through "
        f"lag {_PROMINENCE_SCALE_LAG}) with r > {MIN_ACF_PEAK}, plus a peak within "
        f"{2.0 - 2.0 * HARMONIC_LAG_TOLERANCE:.1f}x.."
        f"{2.0 + 2.0 * HARMONIC_LAG_TOLERANCE:.1f}x that lag with r >= "
        f"{MIN_ACF_HARMONIC_PEAK} (ACF usable through lag {MAX_ACF_COMPUTED_LAG}, "
        f"computed one past that for the neighbour)"
    )
    detail = (
        "A repeating cut cycle correlates at its period and again at twice it. "
        "A stationary AR(1) process shows neither peak, and a single correlated "
        "bump shows only the first."
    )

    if len(segment_values) < MIN_SEGMENT_OBSERVATIONS:
        return CheckResult(
            name="cycle_periodicity",
            passed=False,
            measured=(
                f"insufficient contiguous data: {len(segment_values)} observations "
                f"in the longest RUNNING segment, need {MIN_SEGMENT_OBSERVATIONS}"
            ),
            expected=expected,
            detail=detail,
        )

    # Lags are sample counts; the period a reader wants is in seconds.
    # Median stays pinned at the nominal interval under packet loss while the
    # mean climbs, so the pair a reader needs is median vs mean. The quoted
    # period stays lag * median.
    intervals = np.diff(segment_ts)
    cadence = float(np.median(intervals))
    if cadence <= 0.0:
        return CheckResult(
            name="cycle_periodicity",
            passed=False,
            measured=(
                f"unusable timestamps: median cadence {cadence:.6g} s in the "
                "longest RUNNING segment, so no lag can be read as a period"
            ),
            expected=expected,
            detail=detail,
        )

    expected = (
        f"{expected}; searching periods {2 * cadence:.1f}–"
        f"{MAX_ACF_LAG * cadence:.1f} s at median cadence {cadence:.3f} s"
    )

    acf = _autocorrelation(segment_values, MAX_ACF_COMPUTED_LAG + 1)
    maxima = _local_maxima(acf)
    best: tuple[int, float, int, float] | None = None

    for lag in sorted(maxima):
        if lag > MAX_ACF_LAG:
            break
        correlation = maxima[lag]
        if correlation - float(acf[lag - 2]) < _required_rise(lag):
            continue
        if correlation <= MIN_ACF_PEAK:
            continue
        harmonic = _harmonic_peak(maxima, lag)
        if harmonic is None:
            continue
        best = (lag, correlation, harmonic[0], harmonic[1])
        break

    if best is None:
        measured = "no ACF peak with a harmonic"
    else:
        lag, correlation, harmonic_lag, harmonic_correlation = best
        mean_cadence = float(np.mean(intervals))
        measured = (
            f"cycle period {lag * cadence:.1f} s (ACF lag {lag}, "
            f"r={correlation:.3f}; harmonic lag {harmonic_lag}, "
            f"r={harmonic_correlation:.3f}; median cadence {cadence:.3f} s, "
            f"mean cadence {mean_cadence:.3f} s)"
        )

    return CheckResult(
        name="cycle_periodicity",
        passed=best is not None,
        measured=measured,
        expected=expected,
        detail=detail,
    )


def check_idle_states(frame: pd.DataFrame) -> CheckResult:
    """A real machine stops: OFF and STANDBY must both occur, at idle current."""
    current = _current(frame)
    states = current["state"]
    shares = states.value_counts(normalize=True) if len(states) else pd.Series(dtype=float)
    off = float(shares.get("OFF", 0.0))
    standby = float(shares.get("STANDBY", 0.0))
    shares_ok = off >= MIN_IDLE_SHARE and standby >= MIN_IDLE_SHARE

    expected = (
        f"both idle shares >= {MIN_IDLE_SHARE}; median OFF current / median "
        f"RUNNING current < {MAX_OFF_TO_RUNNING_RATIO:.2f}"
    )
    detail = (
        "Tool changes, shift breaks and weekends all produce idle time. Its "
        "absence means the normal envelope is missing most of normal. An OFF "
        "label at RUNNING amperes is a lie about state, not an idle period."
    )

    off_values = current.loc[current["state"] == "OFF", "value"].to_numpy(dtype=float)
    off_finite = off_values[np.isfinite(off_values)]
    running_values = current.loc[current["state"] == "RUNNING", "value"].to_numpy(dtype=float)
    running_finite = running_values[np.isfinite(running_values)]

    if len(off_finite) == 0:
        return CheckResult(
            name="idle_states",
            passed=False,
            measured=(
                f"OFF {off:.4f}, STANDBY {standby:.4f}; magnitude clause skipped "
                "(no OFF samples)"
            ),
            expected=expected,
            detail=detail,
        )

    running_median = float(np.median(running_finite)) if len(running_finite) else float("nan")
    if len(running_finite) == 0 or running_median == 0.0 or not math.isfinite(running_median):
        return CheckResult(
            name="idle_states",
            passed=False,
            measured=(
                f"OFF {off:.4f}, STANDBY {standby:.4f}; cannot form OFF/RUNNING "
                "median ratio (RUNNING median is 0 or non-finite)"
            ),
            expected=expected,
            detail=detail,
        )

    ratio = float(np.median(off_finite)) / running_median
    return CheckResult(
        name="idle_states",
        passed=shares_ok and ratio < MAX_OFF_TO_RUNNING_RATIO,
        measured=(
            f"OFF {off:.4f}, STANDBY {standby:.4f}; OFF/RUNNING median ratio "
            f"{ratio:.4f}"
        ),
        expected=expected,
        detail=detail,
    )


def check_multi_hour_structure(frame: pd.DataFrame) -> CheckResult:
    """Shift patterns and warm-up drift move the hourly level, not just the noise.

    The standard deviation of hourly means is compared against the typical
    within-hour standard deviation. A stationary process gives a ratio near zero
    however noisy it is, because its hourly means all land on the same level.
    Standard deviation is used rather than max-minus-min because a range grows
    with the number of hours observed, which would make the check depend on how
    long the recording is.

    Only hours holding enough observations count. A sparsely populated hour has a
    within-hour standard deviation that is noise, and dividing by it would make
    the ratio arbitrarily large.
    """
    running = _running(frame)
    expected = (
        f">= {MIN_SHIFT_SPREAD_RATIO} over >= {MIN_HOUR_BUCKETS} hours holding "
        f">= {MIN_HOUR_OBSERVATIONS} observations each"
    )
    detail = (
        "A flat multi-hour profile means no warm-up drift, no shift pattern, "
        "and no product-to-product load variation."
    )

    hour = (running["ts"] // 3600.0).astype(int)
    grouped = running.groupby(hour)["value"]
    counts = grouped.count()
    qualifying = counts.index[counts >= MIN_HOUR_OBSERVATIONS]

    if len(qualifying) < MIN_HOUR_BUCKETS:
        return CheckResult(
            name="multi_hour_structure",
            passed=False,
            measured=(
                f"insufficient hourly coverage: {len(qualifying)} of "
                f"{int(counts.size)} hours hold >= {MIN_HOUR_OBSERVATIONS} "
                f"observations, need {MIN_HOUR_BUCKETS}"
            ),
            expected=expected,
            detail=detail,
        )

    hourly_means = grouped.mean().loc[qualifying]
    within = float(grouped.std(ddof=1).loc[qualifying].median())
    ratio = float(hourly_means.std(ddof=1) / within) if within > 0.0 else 0.0

    return CheckResult(
        name="multi_hour_structure",
        passed=ratio >= MIN_SHIFT_SPREAD_RATIO,
        measured=(
            f"hourly-level std / within-hour std {ratio:.4f} over "
            f"{len(qualifying)} covered hours"
        ),
        expected=expected,
        detail=detail,
    )


def check_sensor_artifacts(frame: pd.DataFrame) -> CheckResult:
    """A real ADC puts its readings on a grid; a generator does not.

    The gaps between sorted distinct values are tested rather than the values
    themselves, so a grid with an offset — readings at 0.005 + k*0.01 — passes,
    as it should: real converters have offsets. Nothing here counts samples, so
    the verdict does not change when the recording gets longer.

    The grid must also be fine relative to the range it covers, or coarse
    quantization — round(x, 1), even round(x, 0) — would satisfy every other
    clause while sitting orders of magnitude away from ADC behaviour.
    """
    values = _current(frame)["value"].to_numpy(dtype=float)
    levels = np.unique(values)
    expected = (
        f"gaps on a grid of step >= {MIN_ADC_RESOLUTION} A, from "
        f">= {MIN_GRID_LEVELS} distinct values spanning "
        f">= {MIN_GRID_CODE_SPAN} grid codes"
    )
    detail = (
        "Real hardware reports discrete ADC steps, so its distinct values sit on "
        "a fine grid. Full float64 spacing, a grid too coarse to have come from "
        "a converter, or too little variation to show a grid at all, is a "
        "generator signature."
    )

    if len(levels) < MIN_GRID_LEVELS:
        return CheckResult(
            name="sensor_artifacts",
            passed=False,
            measured=(
                f"insufficient variation: {len(levels)} distinct values, "
                f"need {MIN_GRID_LEVELS} to infer a grid"
            ),
            expected=expected,
            detail=detail,
        )

    gaps = np.diff(levels)
    resolution = float(gaps.min())
    steps = gaps / resolution
    off_grid = int(np.count_nonzero(np.abs(steps - np.round(steps)) > GRID_STEP_TOLERANCE))
    code_span = float(levels[-1] - levels[0]) / resolution

    if off_grid > NO_GRID_OFF_GRID_SHARE * len(gaps):
        # Reporting a resolution here would dress the smallest stray gap up as a
        # hardware step; what is true is that no grid could be inferred.
        measured = (
            f"no grid could be inferred: {off_grid}/{len(gaps)} gaps off-grid "
            f"across {len(levels)} distinct values"
        )
    else:
        measured = (
            f"grid resolution {resolution:.6g} A spanning {code_span:.0f} codes, "
            f"{off_grid}/{len(gaps)} gaps off-grid, {len(levels)} distinct values"
        )

    return CheckResult(
        name="sensor_artifacts",
        passed=(
            resolution >= MIN_ADC_RESOLUTION * (1.0 - ADC_RESOLUTION_RTOL)
            and off_grid == 0
            and code_span >= MIN_GRID_CODE_SPAN
        ),
        measured=measured,
        expected=expected,
        detail=detail,
    )


def run_tier1(frame: pd.DataFrame) -> list[CheckResult]:
    """Run all five checks over ONE machine's readings.

    Callers must scope the frame to a single machine. Hour buckets are absolute
    epoch hours, so two machines recorded over the same days would land in the
    same buckets, and the autocorrelation would be computed across a series
    boundary. Both would be silently wrong rather than noisy, so the requirement
    is enforced rather than merely documented.
    """
    machines = sorted({str(machine) for machine in frame["machine"]})
    if len(machines) > 1:
        raise ValueError(
            f"run_tier1 needs one machine's readings, got {len(machines)}: "
            f"{', '.join(machines)}"
        )

    return [
        check_load_variation(frame),
        check_cycle_periodicity(frame),
        check_idle_states(frame),
        check_multi_hour_structure(frame),
        check_sensor_artifacts(frame),
    ]
