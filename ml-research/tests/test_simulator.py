import numpy as np
import pandas as pd

from excubia_ml.extract import READING_COLUMNS
from excubia_ml.fidelity.tier1 import run_tier1
from excubia_ml.simulator.generate import (
    CYCLE_PERIOD_SECONDS,
    HORIZON_SECONDS,
    MACHINES,
    generate,
)

SHORT = 4 * 3600.0  # four hours — enough for shares, PEAK, grid


def test_generate_columns_and_machine_set():
    frame = generate(horizon_seconds=SHORT)
    assert list(frame.columns) == READING_COLUMNS
    assert set(frame["machine"]) == {m.name for m in MACHINES}


def test_ko_wh_01_emits_only_current():
    frame = generate(horizon_seconds=SHORT)
    assert set(frame.loc[frame["machine"] == "KO-WH-01", "sensor"]) == {"CURRENT"}


def test_ma_sk_machines_emit_three_sensors():
    frame = generate(horizon_seconds=SHORT)
    for name in ("MA-SK-01", "MA-SK-02"):
        assert set(frame.loc[frame["machine"] == name, "sensor"]) == {
            "CURRENT",
            "VIBRATION",
            "TOWER",
        }


def test_same_seeds_are_byte_identical():
    a = generate(horizon_seconds=SHORT)
    b = generate(horizon_seconds=SHORT)
    pd.testing.assert_frame_equal(a, b)


def test_idle_shares_and_off_current_are_idle():
    current = generate(horizon_seconds=SHORT)
    current = current[current["sensor"] == "CURRENT"]
    for machine, group in current.groupby("machine"):
        shares = group["state"].value_counts(normalize=True)
        assert shares.get("OFF", 0) >= 0.02
        assert shares.get("STANDBY", 0) >= 0.02
        off = group.loc[group["state"] == "OFF", "value"]
        running = group.loc[group["state"] == "RUNNING", "value"]
        assert off.median() / running.median() < 0.10


def test_peak_band_is_reached():
    current = generate(horizon_seconds=SHORT)
    current = current[current["sensor"] == "CURRENT"]
    peak = (current["value"] >= 5.0) & (current["value"] < 9.0)
    assert peak.any()
    assert (current.loc[peak, "state"] == "PEAK").all()


def test_current_is_quantized_to_milliamp():
    values = generate(horizon_seconds=SHORT)
    values = values.loc[values["sensor"] == "CURRENT", "value"]
    scaled = (values * 1000).to_numpy()
    assert (np.abs(scaled - np.round(scaled)) < 1e-8).all()


def test_dropouts_do_not_open_a_gap_over_five_seconds():
    current = generate(horizon_seconds=SHORT)
    current = current[current["sensor"] == "CURRENT"].sort_values(["machine", "ts"])
    for _, group in current.groupby("machine"):
        gaps = np.diff(group["ts"].to_numpy(dtype=float))
        assert gaps.max() <= 5.0


def test_running_block_is_long_enough_for_acf():
    current = generate(horizon_seconds=SHORT)
    current = current[
        (current["sensor"] == "CURRENT") & (current["state"].isin(["RUNNING", "PEAK"]))
    ]
    # At least one contiguous stretch of 600 samples exists on each machine
    # when using the default 36 h horizon. On SHORT, assert a 1400 s block
    # produces ~700 samples before dropout (~686).
    for machine, group in current.groupby("machine"):
        ts = group["ts"].to_numpy(dtype=float)
        breaks = np.flatnonzero(np.diff(ts) > 5.0) + 1
        starts = np.concatenate(([0], breaks))
        ends = np.concatenate((breaks, [len(ts)]))
        assert (ends - starts).max() >= 600


def test_full_horizon_passes_tier1_on_every_machine():
    frame = generate(horizon_seconds=HORIZON_SECONDS)
    current_machines = (
        frame[frame["sensor"] == "CURRENT"]["machine"].drop_duplicates().tolist()
    )
    assert set(current_machines) == {"KO-WH-01", "MA-SK-01", "MA-SK-02"}
    for machine in current_machines:
        results = run_tier1(frame[frame["machine"] == machine])
        failed = [r.name for r in results if not r.passed]
        assert failed == [], (machine, [(r.name, r.measured) for r in results])
