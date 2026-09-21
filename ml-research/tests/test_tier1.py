import gzip
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from excubia_ml.extract import SkipCounts
from excubia_ml.fidelity.report import main, render
from excubia_ml.fidelity.tier1 import (
    MAX_ACF_COMPUTED_LAG,
    MIN_ADC_RESOLUTION,
    MIN_GRID_CODE_SPAN,
    MIN_HOUR_OBSERVATIONS,
    MIN_SEGMENT_OBSERVATIONS,
    MIN_SHIFT_SPREAD_RATIO,
    CheckResult,
    _local_maxima,
    check_cycle_periodicity,
    check_idle_states,
    check_load_variation,
    check_multi_hour_structure,
    check_sensor_artifacts,
    run_tier1,
)


def frame_from(ts, values, states):
    return pd.DataFrame(
        {
            "machine": "MA-SK-01",
            "sensor": "CURRENT",
            "ts": np.asarray(ts, dtype=float),
            "created_at": "2026-08-06 13:26:58.59",
            "state": states,
            "value": np.asarray(values, dtype=float),
        }
    )


def simulator_like(n=12000):
    """Stationary AR(1) at ~3 A, always RUNNING — today's simulator.

    Seeded locally, like every fixture here: a shared generator would make each
    fixture's data depend on how many tests ran before it, so inserting a test
    would shift every later fixture.
    """
    rng = np.random.default_rng(1)
    ts = np.arange(n, dtype=float) * 2.0
    values = np.empty(n)
    values[0] = 3.0
    for i in range(1, n):
        values[i] = 3.0 + 0.9 * (values[i - 1] - 3.0) + rng.normal(0, 0.1)
    return frame_from(ts, values, ["RUNNING"] * n)


def machine_like(n=21600):
    """Cyclic cut load, real idle periods, shift-level steps, quantized to 0.01 A.

    Every gate is cleared with margin so that a fixture resting on a threshold
    cannot make an unrelated future edit look like a real failure: twelve hours
    of coverage against four required, 1350-observation running blocks against
    MIN_SEGMENT_OBSERVATIONS, and a high-shift sine that grazes the PEAK band.

    Idle blocks are hour-aligned and shift levels turn over on a whole number of
    them, so no running block straddles a level step and the reported period is
    the cut cycle rather than an artefact of the step.
    """
    rng = np.random.default_rng(2)
    ts = np.arange(n, dtype=float) * 2.0

    # Two-hour shift blocks draw different current: different product, different load.
    # High shift 4.0 A + 1.2 A sine grazes PEAK (5.2 A at the crest).
    shift_level = np.where((ts // 7200.0).astype(int) % 2 == 0, 2.4, 4.0)
    cut_cycle = 1.2 * np.sin(2 * np.pi * ts / 20.0)
    values = shift_level + cut_cycle + rng.normal(0, 0.05, n)

    states = np.array(["RUNNING"] * n, dtype=object)
    for start in range(0, n, 1800):
        states[start : start + 300] = "OFF"
        states[start + 300 : start + 450] = "STANDBY"
    idle = states != "RUNNING"
    values[idle] = rng.normal(0.05, 0.01, int(idle.sum()))

    return frame_from(ts, np.round(values, 2), states.tolist())


def state_share_frame(n, off_count, standby_count):
    """RUNNING except for an exact number of OFF and STANDBY samples.

    Idle current sits near 0.05 A and RUNNING near 3 A so the idle *share*
    boundary tests are not failed by the OFF-to-RUNNING magnitude clause.
    """
    rng = np.random.default_rng(3)
    ts = np.arange(n, dtype=float) * 2.0
    states = np.array(["RUNNING"] * n, dtype=object)
    states[:off_count] = "OFF"
    states[off_count : off_count + standby_count] = "STANDBY"
    values = np.empty(n)
    running = states == "RUNNING"
    values[running] = rng.normal(3.0, 0.05, int(running.sum()))
    values[~running] = rng.normal(0.05, 0.01, int((~running).sum()))
    return frame_from(ts, np.round(values, 2), states.tolist())


def metronome(n=3600, *, idle_at_standby_current=True):
    """Tiny cyclic envelope around 3 A: never reaches the PEAK band.

    3.0 + a 0.06 A two-hour shift + 0.06·sin(2πt/20) + N(0, 0.005), rounded
    to 3 decimals. Idle blocks carry enough OFF/STANDBY share; by default they
    sit near 0 A so only load_variation is the intended failure.
    """
    rng = np.random.default_rng(13)
    ts = np.arange(n, dtype=float) * 2.0
    two_hour_shift = 0.06 * ((ts // 7200.0).astype(int) % 2)
    values = (
        3.0
        + two_hour_shift
        + 0.06 * np.sin(2 * np.pi * ts / 20.0)
        + rng.normal(0, 0.005, n)
    )
    states = np.array(["RUNNING"] * n, dtype=object)
    for start in range(0, n, 1800):
        states[start : start + 300] = "OFF"
        states[start + 300 : start + 450] = "STANDBY"
    if idle_at_standby_current:
        idle = states != "RUNNING"
        values[idle] = rng.normal(0.05, 0.01, int(idle.sum()))
    return frame_from(ts, np.round(values, 3), states.tolist())


def lie_about_state(n=3600):
    """Same generator as metronome, but idle intervals still emit ~3 A."""
    return metronome(n, idle_at_standby_current=False)


def relabelled_ar1(n=3600):
    """simulator_like values with OFF/STANDBY labels pasted on, still ~3 A."""
    frame = simulator_like(n)
    states = np.array(["RUNNING"] * n, dtype=object)
    for start in range(0, n, 1800):
        states[start : start + 300] = "OFF"
        states[start + 300 : start + 450] = "STANDBY"
    out = frame.copy()
    out["state"] = states
    out["value"] = np.round(out["value"].to_numpy(dtype=float), 3)
    return out


def hourly_frame(hour_counts):
    """One block of RUNNING observations per hour bucket, at alternating levels.

    Levels alternate so the hourly-level spread is large: any failure then comes
    from coverage, not from a flat profile.
    """
    rng = np.random.default_rng(4)
    ts_parts, value_parts = [], []
    for index, count in enumerate(hour_counts):
        ts_parts.append(3600.0 * index + np.arange(count, dtype=float) * 2.0)
        level = 2.0 + 2.0 * (index % 2)
        value_parts.append(np.round(rng.normal(level, 0.05, count), 2))
    ts = np.concatenate(ts_parts)
    return frame_from(ts, np.concatenate(value_parts), ["RUNNING"] * len(ts))


def shift_spread_frame(target_ratio, n=100, amp=1.0):
    """Four qualifying hours with hourly-level std / within-hour std ≈ `target_ratio`.

    Each hour is a balanced ±amp split so the within-hour std is identical.
    Hour offsets alternate 0 and delta; delta is chosen so that ratio of
    hourly-level std to that within-hour std is `target_ratio`.
    """
    within = amp * np.sqrt(n / (n - 1))
    delta = target_ratio * within * np.sqrt(3.0)
    pattern = np.array([-amp] * (n // 2) + [amp] * (n - n // 2), dtype=float)
    ts_parts, value_parts = [], []
    for index in range(4):
        offset = delta if index % 2 else 0.0
        ts_parts.append(3600.0 * index + np.arange(n, dtype=float) * 2.0)
        value_parts.append(pattern + offset)
    ts = np.concatenate(ts_parts)
    return frame_from(ts, np.concatenate(value_parts), ["RUNNING"] * len(ts))


def constant_hour_frame(levels, n=100):
    """One constant per hour; levels differ across hours so the hourly std is not zero."""
    ts_parts, value_parts = [], []
    for index, level in enumerate(levels):
        ts_parts.append(3600.0 * index + np.arange(n, dtype=float) * 2.0)
        value_parts.append(np.full(n, float(level)))
    ts = np.concatenate(ts_parts)
    return frame_from(ts, np.concatenate(value_parts), ["RUNNING"] * len(ts))


def contiguous_cycle(n):
    """One unbroken RUNNING run of `n` observations carrying a 20 s cut cycle."""
    ts = np.arange(n, dtype=float) * 2.0
    values = 3.0 + 1.2 * np.sin(2 * np.pi * ts / 20.0)
    return frame_from(ts, np.round(values, 2), ["RUNNING"] * n)


def cycle_with_four_second_gaps(n=MIN_SEGMENT_OBSERVATIONS):
    """20 s cut cycle at nominal 2 s, with ~5% of intervals raised to 4 s.

    4 s is still below MAX_GAP_SECONDS, so the run stays one segment. The
    median stays pinned at 2 s while the mean climbs — the packet-loss
    artefact a quoted period must not hide. Values follow sample index so
    the ACF lag stays 10 (a time-based sinusoid aliases to lag 19 once
    gaps stretch the clock).
    """
    intervals = np.full(n - 1, 2.0)
    intervals[::20] = 4.0
    ts = np.concatenate([[0.0], np.cumsum(intervals)])
    values = 3.0 + 1.2 * np.sin(2 * np.pi * np.arange(n) / 10.0)
    return frame_from(ts, np.round(values, 2), ["RUNNING"] * n)


def low_snr_cycle(n=1200):
    """A cut cycle sitting close to its noise floor: 0.6 A of swing on 0.3 A.

    `machine_like` runs 1.2 A of cycle against 0.05 A of noise, roughly 24:1, so
    it clears the ACF thresholds by a margin that says nothing about where they
    sit. This is about 2:1, which is what makes MIN_ACF_PEAK a real bar rather
    than an unreachable one.
    """
    rng = np.random.default_rng(23)
    ts = np.arange(n, dtype=float) * 2.0
    values = 3.0 + 0.6 * np.sin(2 * np.pi * ts / 20.0) + rng.normal(0, 0.3, n)
    return frame_from(ts, np.round(values, 3), ["RUNNING"] * n)


def segmented_cycle(lengths, gap_seconds=1200.0):
    """Cycle-bearing runs separated by twenty minutes of idle time.

    The cycle phase flips by half a period at every break, so concatenating the
    runs would splice observations that are minutes apart into a series whose
    apparent structure nothing on the machine produced.
    """
    ts_parts, value_parts, state_parts = [], [], []
    clock = 0.0
    for index, length in enumerate(lengths):
        ts = clock + np.arange(length, dtype=float) * 2.0
        values = 3.0 + 1.2 * np.sin(2 * np.pi * ts / 20.0 + np.pi * index)
        ts_parts.append(ts)
        value_parts.append(np.round(values, 2))
        state_parts += ["RUNNING"] * length

        # One OFF observation inside the break, so the gap is idle time
        # rather than a hole in the telemetry.
        ts_parts.append(np.array([ts[-1] + gap_seconds / 2.0]))
        value_parts.append(np.array([0.05]))
        state_parts.append("OFF")
        clock = ts[-1] + gap_seconds

    return frame_from(
        np.concatenate(ts_parts), np.concatenate(value_parts), state_parts
    )


def single_bump(n=2000, lag=10):
    """Noise correlated with itself `lag` samples back and nowhere else.

    A moving average of white noise: strongly correlated at one lag, with no
    correlation at twice it. Correlated is not periodic.
    """
    rng = np.random.default_rng(7)
    ts = np.arange(n, dtype=float) * 2.0
    noise = rng.normal(0.0, 0.3, n + lag)
    values = 3.0 + noise[lag:] + 0.9 * noise[:-lag]
    return frame_from(ts, np.round(values, 2), ["RUNNING"] * n)


def grid_frame(code_count, step=0.01, offset=0.005):
    """`code_count` consecutive codes of a `step` grid, one observation each."""
    values = offset + np.arange(code_count, dtype=float) * step
    ts = np.arange(code_count, dtype=float) * 2.0
    return frame_from(ts, values, ["RUNNING"] * code_count)


def write_report_dump(path: Path) -> Path:
    """A two-machine dump in which only MA-SK-01 emits CURRENT."""
    rows = [
        f"e-{index}\tm-1\tCURRENT\t"
        f'{{"value": {3.0 + 0.01 * (index % 11):.2f}, '
        f'"timestamp": {100.0 + index * 2.0}}}'
        "\tRUNNING\t2026-08-06 13:26:58.59"
        for index in range(200)
    ]
    rows.append(
        'e-tower\tm-2\tTOWER\t{"red": false, "green": true, "timestamp": 100.0}'
        "\tGREEN\t2026-08-06 13:26:58.59"
    )
    body = (
        'COPY public."Machine" (id, name, type) FROM stdin;\n'
        "m-1\tMA-SK-01\tCUT\n"
        "m-2\tMA-SK-02\tCUT\n"
        "\\.\n"
        'COPY public."Event" (id, "machineId", "sensorType", data, state, '
        '"createdAt") FROM stdin;\n' + "\n".join(rows) + "\n\\.\n"
    )
    with gzip.open(path, "wt", encoding="utf-8") as handle:
        handle.write(body)
    return path


@pytest.fixture
def report_dump(tmp_path: Path) -> Path:
    return write_report_dump(tmp_path / "mini-dump.sql.gz")


def test_check_result_carries_evidence():
    result = check_load_variation(machine_like())
    assert isinstance(result, CheckResult)
    assert result.measured and result.expected and result.detail


def test_load_variation_fails_on_simulator_like():
    assert check_load_variation(simulator_like()).passed is False


def test_load_variation_passes_on_machine_like():
    assert check_load_variation(machine_like()).passed is True


def test_load_variation_fails_when_every_value_stays_in_the_running_band():
    values = np.full(50, 3.0)
    values[0] = 4.999
    frame = frame_from(np.arange(50, dtype=float) * 2.0, values, ["RUNNING"] * 50)
    assert check_load_variation(frame).passed is False


def test_load_variation_passes_on_a_single_peak_reading():
    values = np.full(50, 3.0)
    values[0] = 5.0
    frame = frame_from(np.arange(50, dtype=float) * 2.0, values, ["RUNNING"] * 50)
    assert check_load_variation(frame).passed is True


def test_load_variation_does_not_count_overcurrent_as_peak():
    values = np.full(50, 3.0)
    values[0] = 9.0
    frame = frame_from(np.arange(50, dtype=float) * 2.0, values, ["RUNNING"] * 50)
    assert check_load_variation(frame).passed is False


def test_load_variation_reports_provisional_running_width_excluding_overcurrent():
    running_values = np.linspace(2.90, 3.10, 100)
    overcurrent_values = np.array([50.0, 80.0, 100.0])
    values = np.concatenate([running_values, overcurrent_values])
    states = ["RUNNING"] * 100 + ["OVERCURRENT"] * 3
    result = check_load_variation(
        frame_from(np.arange(len(values), dtype=float) * 2.0, values, states)
    )
    assert "provisional" in result.measured
    assert "p99-p1" in result.measured
    width = float(np.percentile(running_values, 99) - np.percentile(running_values, 1))
    assert f"{width:.4f} A" in result.measured
    inflated = float(np.percentile(values, 99) - np.percentile(values, 1))
    assert f"{inflated:.4f}" not in result.measured


def test_cycle_periodicity_fails_on_pure_ar1():
    assert check_cycle_periodicity(simulator_like()).passed is False


def test_cycle_periodicity_passes_when_a_cut_cycle_is_present():
    assert check_cycle_periodicity(machine_like()).passed is True


def test_cycle_periodicity_reports_the_period_in_seconds():
    # A 20 s cut cycle sampled every 2 s: lag 10, reported as 20.0 s.
    assert "cycle period 20.0 s" in check_cycle_periodicity(machine_like()).measured


def test_cycle_periodicity_reports_the_cadence_behind_the_period():
    result = check_cycle_periodicity(machine_like())
    assert result.passed is True
    assert "cycle period 20.0 s" in result.measured
    assert "median cadence 2.000 s" in result.measured
    assert "mean cadence 2.000 s" in result.measured
    assert "interval IQR" not in result.measured


def test_cycle_periodicity_reports_mean_cadence_when_dropouts_stretch_the_clock():
    result = check_cycle_periodicity(cycle_with_four_second_gaps())
    assert result.passed is True
    assert "cycle period 20.0 s" in result.measured
    assert "median cadence 2.000 s" in result.measured
    assert "mean cadence" in result.measured
    assert "mean cadence 2.000 s" not in result.measured
    assert "interval IQR" not in result.measured


def test_cycle_periodicity_passes_at_a_two_to_one_signal_to_noise_ratio():
    # At this noise level lag 20 carries marginally more correlation than lag 10
    # (0.647 against 0.644), so a strongest-peak rule would report 40 s for a
    # 20 s cycle. The fundamental is the smallest qualifying lag.
    result = check_cycle_periodicity(low_snr_cycle())
    assert result.passed is True
    assert "cycle period 20.0 s" in result.measured


def test_cycle_periodicity_states_the_primary_and_harmonic_ranges():
    # The advertised range must be reachable: a primary peak at any lag it names
    # has its whole harmonic window inside the computed autocorrelation, and the
    # last usable lag can itself be a local maximum.
    expected = check_cycle_periodicity(machine_like()).expected
    assert "lags 2..60" in expected
    assert "1.8x..2.2x that lag" in expected
    assert "usable through lag 132" in expected
    assert "computed one past that for the neighbour" in expected
    assert "scales with lag" in expected
    assert "sinusoid remains reachable" in expected


def period_40_sinusoid(n=MIN_SEGMENT_OBSERVATIONS):
    """Smooth 80 s sinusoid at 2 s cadence: period 40 samples, quantized."""
    ts = np.arange(n, dtype=float) * 2.0
    values = 3.0 + 1.2 * np.sin(2 * np.pi * ts / 80.0)
    return frame_from(ts, np.round(values, 2), ["RUNNING"] * n)


def test_cycle_periodicity_passes_on_a_period_40_sinusoid():
    result = check_cycle_periodicity(period_40_sinusoid())
    assert result.passed is True
    assert "cycle period 80.0 s" in result.measured


def test_cycle_periodicity_passes_at_the_segment_minimum():
    result = check_cycle_periodicity(contiguous_cycle(MIN_SEGMENT_OBSERVATIONS))
    assert result.passed is True


def test_cycle_periodicity_fails_one_observation_below_the_segment_minimum():
    result = check_cycle_periodicity(contiguous_cycle(MIN_SEGMENT_OBSERVATIONS - 1))
    assert result.passed is False
    assert "insufficient contiguous data" in result.measured


def test_cycle_periodicity_refuses_to_splice_separated_segments():
    result = check_cycle_periodicity(segmented_cycle([400, 400, 400]))
    assert result.passed is False
    assert "insufficient contiguous data" in result.measured


def test_cycle_periodicity_uses_the_longest_contiguous_segment():
    result = check_cycle_periodicity(segmented_cycle([1200, 100, 100]))
    assert result.passed is True
    assert "cycle period 20.0 s" in result.measured


def test_cycle_periodicity_fails_on_a_single_bump_without_a_harmonic():
    result = check_cycle_periodicity(single_bump())
    assert result.passed is False
    assert "no ACF peak with a harmonic" in result.measured


def harmonic_at_last_usable_lag(n_periods=8):
    """Impulse pair at 0 and 60 inside a 132-sample block, tiled.

    The block period is the last usable ACF lag, so the harmonic of the
    lag-60 primary lands exactly at 132 — unreachable if that lag cannot
    be a local maximum.
    """
    template = np.zeros(MAX_ACF_COMPUTED_LAG)
    template[0] = 1.0
    template[60] = 1.0
    values = 3.0 + np.tile(template, n_periods)
    n = len(values)
    return frame_from(np.arange(n, dtype=float) * 2.0, np.round(values, 2), ["RUNNING"] * n)


def test_cycle_periodicity_can_qualify_a_harmonic_at_the_last_usable_lag():
    result = check_cycle_periodicity(harmonic_at_last_usable_lag())
    assert result.passed is True
    assert "harmonic lag 132" in result.measured


def test_local_maxima_can_return_the_last_usable_acf_lag():
    # Local-maximality needs a right-hand neighbour, so the computed ACF must
    # be one lag longer than MAX_ACF_COMPUTED_LAG for key 132 to be admissible.
    acf = np.zeros(MAX_ACF_COMPUTED_LAG + 1)
    acf[MAX_ACF_COMPUTED_LAG - 1] = 0.9
    acf[MAX_ACF_COMPUTED_LAG - 2] = 0.1
    acf[MAX_ACF_COMPUTED_LAG] = 0.1
    assert 132 in _local_maxima(acf)


def test_cycle_periodicity_refuses_a_degenerate_clock():
    # Every timestamp identical: without the guard the lag would be multiplied
    # by a zero cadence and reported as a 0.0 s period.
    n = MIN_SEGMENT_OBSERVATIONS + 100
    values = 3.0 + 1.2 * np.sin(2 * np.pi * np.arange(n) / 10.0)
    result = check_cycle_periodicity(
        frame_from(np.zeros(n), np.round(values, 2), ["RUNNING"] * n)
    )
    assert result.passed is False
    assert "unusable timestamps" in result.measured
    assert "cycle period" not in result.measured
    # Unusable cadence must not invent a searched period band.
    assert "searching periods" not in result.expected


def test_cycle_periodicity_states_the_searched_period_band_in_seconds():
    # machine_like is 2 s cadence; lags 2..60 are periods 4.0–120.0 s.
    expected = check_cycle_periodicity(machine_like()).expected
    assert "4.0" in expected
    assert "120.0" in expected
    assert "median cadence" in expected


def test_idle_states_fails_when_off_never_occurs():
    result = check_idle_states(simulator_like())
    assert result.passed is False
    assert "skipped" in result.measured
    assert "no OFF" in result.measured


def test_idle_states_passes_when_off_and_standby_occur():
    assert check_idle_states(machine_like()).passed is True


def test_idle_states_fails_when_off_current_matches_running():
    n = 1000
    states = ["RUNNING"] * n
    states[:50] = ["OFF"] * 50
    states[50:100] = ["STANDBY"] * 50
    result = check_idle_states(
        frame_from(np.arange(n, dtype=float) * 2.0, np.full(n, 3.0), states)
    )
    assert result.passed is False


def test_idle_states_passes_just_inside_the_idle_floor():
    # 21 of 1000 samples in each idle state: 0.021, just over 0.02.
    result = check_idle_states(state_share_frame(1000, 21, 21))
    assert result.passed is True
    assert f"{0.02}" in result.expected
    assert "0.1" in result.expected


def test_idle_states_fails_just_outside_the_idle_floor():
    # OFF at 19 of 1000 samples: 0.019, just under 0.02.
    assert check_idle_states(state_share_frame(1000, 19, 21)).passed is False


def test_multi_hour_structure_fails_on_a_flat_series():
    assert check_multi_hour_structure(simulator_like()).passed is False


def test_multi_hour_structure_passes_when_shift_levels_differ():
    assert check_multi_hour_structure(machine_like()).passed is True


def test_multi_hour_structure_passes_with_four_covered_hours():
    assert check_multi_hour_structure(hourly_frame([200] * 4)).passed is True


def test_multi_hour_structure_fails_on_three_covered_hours():
    result = check_multi_hour_structure(hourly_frame([200] * 3))
    assert result.passed is False
    assert "insufficient hourly coverage" in result.measured
    assert "std" not in result.measured


def test_multi_hour_structure_fails_when_most_hours_are_sparse():
    result = check_multi_hour_structure(hourly_frame([150, 150, 20, 20, 20, 20]))
    assert result.passed is False
    assert "2 of 6 hours" in result.measured
    assert "std" not in result.measured


def test_multi_hour_structure_passes_just_inside_the_shift_spread_ratio():
    # 0.51 is just over MIN_SHIFT_SPREAD_RATIO (0.5).
    result = check_multi_hour_structure(shift_spread_frame(0.51))
    assert result.passed is True
    assert "0.5100" in result.measured
    assert f"{MIN_SHIFT_SPREAD_RATIO}" in result.expected


def test_multi_hour_structure_fails_just_outside_the_shift_spread_ratio():
    # 0.49 is just under MIN_SHIFT_SPREAD_RATIO (0.5).
    result = check_multi_hour_structure(shift_spread_frame(0.49))
    assert result.passed is False
    assert "0.4900" in result.measured
    assert f"{MIN_SHIFT_SPREAD_RATIO}" in result.expected


def test_multi_hour_structure_passes_when_each_hour_has_the_minimum_observations():
    result = check_multi_hour_structure(hourly_frame([MIN_HOUR_OBSERVATIONS] * 4))
    assert result.passed is True
    assert "4 covered hours" in result.measured


def test_multi_hour_structure_fails_when_an_hour_is_one_observation_short():
    # Three hours at 100 qualify; the hour with 99 does not, so coverage is 3/4.
    result = check_multi_hour_structure(
        hourly_frame([MIN_HOUR_OBSERVATIONS] * 3 + [MIN_HOUR_OBSERVATIONS - 1])
    )
    assert result.passed is False
    assert "3 of 4 hours" in result.measured
    assert "std" not in result.measured


def test_multi_hour_structure_fails_when_every_qualifying_hour_is_constant():
    result = check_multi_hour_structure(constant_hour_frame([2.0, 3.0, 4.0, 5.0]))
    assert result.passed is False
    assert "0.0000" in result.measured
    assert "inf" not in result.measured.lower()
    assert f"{MIN_SHIFT_SPREAD_RATIO}" in result.expected


def test_sensor_artifacts_fails_on_unquantized_float_output():
    assert check_sensor_artifacts(simulator_like()).passed is False


def test_sensor_artifacts_reports_no_grid_rather_than_a_stray_resolution():
    # The smallest float64 gap is an accident of one pair of values. Printing it
    # as a resolution would read as a measurement of hardware that is not there.
    result = check_sensor_artifacts(simulator_like())
    assert "no grid could be inferred" in result.measured
    assert "resolution" not in result.measured


def test_sensor_artifacts_passes_when_values_are_quantized():
    assert check_sensor_artifacts(machine_like()).passed is True


def test_sensor_artifacts_fails_on_coarse_quantization():
    # round(x, 1) over a 1-5 A range: a clean grid with a step four orders
    # coarser than the ADC this check is named for, and only 40 codes wide.
    rng = np.random.default_rng(11)
    values = np.round(rng.uniform(1.0, 5.0, 4000), 1)
    result = check_sensor_artifacts(
        frame_from(np.arange(4000) * 2.0, values, ["RUNNING"] * 4000)
    )
    assert result.passed is False
    assert "spanning 40 codes" in result.measured


def _code_span(frame):
    levels = np.unique(frame["value"].to_numpy(dtype=float))
    return float(levels[-1] - levels[0]) / float(np.diff(levels).min())


def test_sensor_artifacts_passes_at_the_minimum_code_span():
    # Power-of-two step so 101 codes span exactly 100.0, not a float knife-edge.
    frame = grid_frame(MIN_GRID_CODE_SPAN + 1, step=0.5, offset=0.0)
    assert _code_span(frame) == 100.0
    result = check_sensor_artifacts(frame)
    assert result.passed is True
    assert f"spanning {MIN_GRID_CODE_SPAN} codes" in result.measured


def test_sensor_artifacts_fails_one_code_below_the_minimum_span():
    frame = grid_frame(MIN_GRID_CODE_SPAN, step=0.5, offset=0.0)
    assert _code_span(frame) == 99.0
    result = check_sensor_artifacts(frame)
    assert result.passed is False
    assert f"spanning {MIN_GRID_CODE_SPAN - 1} codes" in result.measured


def test_sensor_artifacts_passes_on_a_four_decimal_converter():
    # np.round(x, 4) undershoots the exact 1e-4 A step by float64 representation
    # error. Honest 0.1 mA hardware must still pass the floor.
    values = np.round(np.arange(MIN_GRID_CODE_SPAN + 2, dtype=float) * 1e-4, 4)
    assert float(np.diff(np.unique(values)).min()) < MIN_ADC_RESOLUTION
    result = check_sensor_artifacts(
        frame_from(np.arange(len(values)) * 2.0, values, ["RUNNING"] * len(values))
    )
    assert result.passed is True


def test_sensor_artifacts_fails_on_a_five_decimal_grid():
    # A 1e-5 A step is a tenth of the floor even after relative tolerance.
    values = np.round(np.arange(MIN_GRID_CODE_SPAN + 2, dtype=float) * 1e-5, 5)
    result = check_sensor_artifacts(
        frame_from(np.arange(len(values)) * 2.0, values, ["RUNNING"] * len(values))
    )
    assert result.passed is False


def test_sensor_artifacts_fails_on_a_stuck_signal():
    frame = frame_from(np.arange(500) * 2.0, np.full(500, 3.0), ["RUNNING"] * 500)
    result = check_sensor_artifacts(frame)
    assert result.passed is False
    assert "insufficient variation" in result.measured


def test_sensor_artifacts_fails_on_duplicated_unquantized_rows():
    single = simulator_like()
    doubled = pd.concat([single, single], ignore_index=True)
    # Exactly half the rows are duplicates, which is what a distinct-value ratio
    # test would have accepted. Grid structure is what actually decides.
    assert len(np.unique(doubled["value"])) / len(doubled) == 0.5
    assert check_sensor_artifacts(doubled).passed is False


def test_sensor_artifacts_passes_on_an_offset_grid():
    # Real converters have offsets: 0.005 + k*0.01 is still a 0.01 A grid. The
    # codes drawn span some four hundred of them, well clear of the span floor.
    rng = np.random.default_rng(5)
    codes = rng.integers(0, 400, 2000)
    values = 0.005 + codes * 0.01
    frame = frame_from(np.arange(2000) * 2.0, values, ["RUNNING"] * 2000)
    assert check_sensor_artifacts(frame).passed is True


def test_run_tier1_returns_all_five_in_order():
    results = run_tier1(machine_like())
    assert [r.name for r in results] == [
        "load_variation",
        "cycle_periodicity",
        "idle_states",
        "multi_hour_structure",
        "sensor_artifacts",
    ]


def test_run_tier1_fails_everything_on_the_current_simulator():
    assert all(r.passed is False for r in run_tier1(simulator_like()))


def test_run_tier1_passes_everything_on_machine_like():
    assert all(r.passed is True for r in run_tier1(machine_like()))


def test_metronome_fails_load_variation():
    results = {r.name: r for r in run_tier1(metronome())}
    assert results["load_variation"].passed is False


def test_lie_about_state_fails_idle_states():
    results = {r.name: r for r in run_tier1(lie_about_state())}
    assert results["idle_states"].passed is False


def test_relabelled_ar1_fails_load_variation_and_idle_states():
    results = {r.name: r for r in run_tier1(relabelled_ar1())}
    assert results["load_variation"].passed is False
    assert results["idle_states"].passed is False


def test_run_tier1_rejects_a_multi_machine_frame():
    # Hour buckets are absolute epoch hours and the ACF would run across the
    # series boundary, so two machines in one frame must be loud, not silent.
    second = machine_like()
    second["machine"] = "MA-SK-02"
    with pytest.raises(ValueError, match="one machine"):
        run_tier1(pd.concat([machine_like(), second], ignore_index=True))


def test_render_sections_each_machine_and_marks_verdicts():
    text = render(
        {"MA-SK-01": run_tier1(machine_like()), "MA-SK-02": run_tier1(simulator_like())},
        title="simulator v1",
    )
    assert "simulator v1" in text
    assert "## MA-SK-01" in text
    assert "## MA-SK-02" in text
    ma_sk_01 = text[text.index("## MA-SK-01") : text.index("## MA-SK-02")]
    ma_sk_02 = text[text.index("## MA-SK-02") :]
    assert "**5/5 checks passed.**" in ma_sk_01
    assert "**0/5 checks passed.**" in ma_sk_02
    assert "| `load_variation` | PASS |" in ma_sk_01
    assert "| `load_variation` | FAIL |" in ma_sk_02


def test_render_frames_the_measurement_before_the_first_machine():
    text = render({"MA-SK-01": run_tier1(simulator_like())}, title="simulator v1")
    assert "simulator output" in text
    assert "necessary" in text
    assert "not sufficient" in text
    assert "Expected" in text
    assert "all five were expected to fail" not in text
    assert "measured column is the target" not in text
    assert text.index("simulator output") < text.index("## MA-SK-01")


def test_render_includes_skip_counts_even_when_zero():
    text = render(
        {"MA-SK-01": run_tier1(simulator_like())},
        title="simulator v1",
        skips=SkipCounts(),
    )
    assert "undecodable_bytes" in text
    assert "malformed_json" in text
    assert "missing_timestamp" in text
    assert "field_count_mismatch" in text
    assert "total 0" in text


def test_render_lists_named_machines_that_emit_no_current():
    text = render(
        {"MA-SK-01": run_tier1(simulator_like())},
        title="simulator v1",
        named_machines=["MA-SK-01", "KO-WH-01", "MA-SK-02", "MA-SK-01"],
        emitting_machines=["MA-SK-01"],
    )
    header = text[: text.index("## MA-SK-01")]
    assert "KO-WH-01" in header
    assert "MA-SK-02" in header
    assert header.index("KO-WH-01") < header.index("MA-SK-02")
    assert "emitted no CURRENT" in header


def test_main_sections_only_machines_emitting_current(
    report_dump: Path, tmp_path: Path, capsys
):
    output = tmp_path / "nested" / "tier1.md"

    assert main(["report", str(report_dump), str(output)]) == 0

    text = output.read_text(encoding="utf-8")
    assert "## MA-SK-01" in text
    assert "## MA-SK-02" not in text
    assert "MA-SK-02" in text
    assert "emitted no CURRENT" in text
    assert "undecodable_bytes" in text
    assert "malformed_json" in text
    assert "missing_timestamp" in text
    assert "field_count_mismatch" in text
    assert "total 0" in text
    assert "MA-SK-01" in capsys.readouterr().out


def test_main_writes_utf8(report_dump: Path, tmp_path: Path):
    output = tmp_path / "tier1.md"

    main(["report", str(report_dump), str(output)])

    raw = output.read_bytes()
    assert "—".encode() in raw
    assert raw.decode("utf-8").startswith("# Tier 1 fidelity — ")


def test_main_rejects_a_wrong_argument_count(capsys):
    assert main(["report", "only-one-path"]) == 2
    assert "usage:" in capsys.readouterr().out
