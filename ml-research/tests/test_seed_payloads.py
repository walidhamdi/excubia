"""The MQTT payload shapes, pinned against device-contract.ts.

Getting one of these wrong fails SILENTLY: the gateway reads a key that is not
there, `|| 0` takes over, and the database fills with zeroes that look like
readings. These tests are cheap insurance against that.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "demo_pipeline"))

from seed_sensors import (  # noqa: E402
    ALL_SENSORS,
    TOWER_GREEN_MAX,
    TOWER_ORANGE_MAX,
    build_payload,
    build_schedule,
)
from excubia_ml.simulator.sensors import SENSORS  # noqa: E402

EPOCH = 1789944553.0


def test_current_carries_both_rms_and_value() -> None:
    """mqtt-gateway reads `rms`; datasets/v1 SQL and the mobile app read
    `value`. Shipping one leaves half the consumers seeing 0."""
    payload = build_payload("CURRENT", 3.214, EPOCH)
    assert payload["rms"] == 3.214
    assert payload["value"] == 3.214
    assert payload["unit"] == "A"


def test_vibration_uses_anomaly_score_not_value() -> None:
    payload = build_payload("VIBRATION", 0.21, EPOCH)
    assert payload["anomaly_score"] == 0.21
    assert "value" not in payload


def test_vibration_is_clamped_to_the_unit_interval() -> None:
    assert build_payload("VIBRATION", 1.5, EPOCH)["anomaly_score"] == 1.0
    assert build_payload("VIBRATION", -0.2, EPOCH)["anomaly_score"] == 0.0


@pytest.mark.parametrize(
    "value,expected",
    [
        (0.0, "green"),
        (TOWER_GREEN_MAX, "green"),
        (TOWER_GREEN_MAX + 0.1, "orange"),
        (TOWER_ORANGE_MAX, "orange"),
        (TOWER_ORANGE_MAX + 0.1, "red"),
    ],
)
def test_tower_booleans_follow_the_documented_cuts(value, expected) -> None:
    """<=33 green, 34-66 orange, >66 red -- sensor-thresholds.ts."""
    payload = build_payload("TOWER", value, EPOCH)
    lit = [name for name in ("red", "orange", "green") if payload[name]]
    assert lit == [expected]


@pytest.mark.parametrize(
    "sensor", ["TEMPERATURE", "PRESSURE", "HUMIDITY", "SPEED", "SOUND", "FORCE"]
)
def test_unhandled_sensors_use_the_generic_shape(sensor) -> None:
    """device-contract.ts:113 -- {value, unit, timestamp} for any sensor the
    gateway has no dedicated handler for."""
    payload = build_payload(sensor, 12.5, EPOCH)
    assert set(payload) == {"value", "unit", "timestamp"}
    assert payload["unit"] == SENSORS[sensor].unit


@pytest.mark.parametrize("sensor", ALL_SENSORS)
def test_every_payload_carries_a_timestamp(sensor) -> None:
    """A row without `timestamp` is invisible to the ML extraction path and to
    ml-scoring.service.ts:145, which read the DEVICE clock, not createdAt."""
    assert build_payload(sensor, 1.0, EPOCH)["timestamp"] == EPOCH


def test_schedule_is_ordered_by_time_not_by_sensor() -> None:
    """A real device emits every sensor every 2 s. Draining one sensor's whole
    history before starting the next makes the recent event stream
    single-sensor, which is unfaithful AND invisible to any view that reads
    "the latest N events"."""
    schedule, _ = build_schedule(["MA-SK-02"], ALL_SENSORS, 0.02, 1000)
    times = [row[0] for row in schedule]
    assert times == sorted(times)

    # The opening moments must span every sensor, not repeat one.
    first_tick = {row[2] for row in schedule if row[0] == times[0]}
    assert first_tick == set(ALL_SENSORS)


def test_schedule_covers_every_machine_and_sensor() -> None:
    machines = ["KO-WH-01", "MA-SK-01", "MA-SK-02"]
    _, summary = build_schedule(machines, ALL_SENSORS, 0.02, 1000)
    assert len(summary) == len(machines) * len(ALL_SENSORS)
    assert all(entry["published"] > 0 for entry in summary.values())


def test_topics_match_the_gateway_route() -> None:
    """excubia/machines/{machine}/{lowercase sensor}; the gateway uppercases
    the last segment and it must match a SensorType enum member."""
    _, summary = build_schedule(["MA-SK-02"], ALL_SENSORS, 0.02, 1000)
    for entry in summary.values():
        assert entry["topic"] == f"excubia/machines/MA-SK-02/{entry['sensor'].lower()}"
        assert entry["topic"].rsplit("/", 1)[1].upper() == entry["sensor"]
