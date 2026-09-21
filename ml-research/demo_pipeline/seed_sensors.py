"""Publish multi-sensor readings to the backend over MQTT, so the database
holds something other than CURRENT and the dashboard panels have data.

WHY THIS IS NOT PART OF mqtt_replay.py. That script carries CURRENT-specific
machinery -- three canonical fault injections, and a strict-monotonicity
defence for the per-machine CurrentWindowBuffer -- and the v3 verification
depends on it. Folding eight sensors into it would entangle a script that
currently does one thing correctly.

PAYLOAD SHAPES ARE NOT NEGOTIABLE. They must match device-contract.ts:67-115
exactly or the gateway reads zero:

  current    {rms, value, unit, timestamp}  -- BOTH keys. mqtt-gateway reads
             `rms`, datasets/v1/queries/02_events.sql and the mobile app read
             `value`. Ship one and half the consumers see 0.
  vibration  {anomaly_score, unit, timestamp}
  tower      {red, orange, green, timestamp} -- booleans cut from the 0-100
             scalar at 33/66
  everything else  {value, unit, timestamp}

WHAT TO EXPECT IN THE DATABASE. `vibration` and `tower` have real handlers and
get classified states (NORMAL / GREEN). The other five fall through to
mqtt-gateway.service.ts:131's default branch and land with state='UNKNOWN' and
priority=0. That is what the gateway genuinely does with a sensor it has no
bands for; giving them real states means adding entries to sensor-thresholds.ts,
which is a product decision, not a data one.

`timestamp` is a FLOAT EPOCH IN SECONDS. A row without it is invisible to the
ML extraction path and to ml-scoring.service.ts:145.

    PYTHONPATH=src .venv/bin/python demo_pipeline/seed_sensors.py --hours 2
"""

from __future__ import annotations

import argparse
import json
import sys
import time

import paho.mqtt.client as mqtt

from excubia_ml.simulator.generate import MACHINES
from excubia_ml.simulator.sensors import SENSORS, generate_sensor_arrays

BROKER_HOST = "localhost"
BROKER_PORT = 1883

# sensor-thresholds.ts: <=33 green, 34-66 orange, >66 red.
TOWER_GREEN_MAX = 33.0
TOWER_ORANGE_MAX = 66.0


def build_payload(sensor: str, value: float, epoch: float) -> dict:
    """Exactly the shape device-contract.ts produces for this sensor type."""
    physics = SENSORS[sensor]
    if sensor == "VIBRATION":
        return {
            "anomaly_score": round(min(max(value, 0.0), 1.0), 3),
            "unit": physics.unit,
            "timestamp": epoch,
        }
    if sensor == "TOWER":
        return {
            "red": value > TOWER_ORANGE_MAX,
            "orange": TOWER_GREEN_MAX < value <= TOWER_ORANGE_MAX,
            "green": value <= TOWER_GREEN_MAX,
            "timestamp": epoch,
        }
    return {"value": value, "unit": physics.unit, "timestamp": epoch}


def seed_one(client, machine: str, sensor: str, hours: float, epoch_base: int,
             delay_ms: float) -> dict:
    spec = next(s for s in MACHINES if s.name == machine)
    ts, values, _states = generate_sensor_arrays(spec, sensor, hours * 3600.0)
    topic = f"excubia/machines/{machine}/{sensor.lower()}"

    for offset, value in zip(ts, values):
        payload = build_payload(sensor, float(value), float(epoch_base + offset))
        info = client.publish(topic, json.dumps(payload), qos=1)
        info.wait_for_publish(timeout=5.0)
        if delay_ms > 0:
            time.sleep(delay_ms / 1000.0)

    return {
        "machine": machine,
        "sensor": sensor,
        "topic": topic,
        "published": int(len(ts)),
        "provenance": SENSORS[sensor].provenance,
        "value_range": [round(float(values.min()), 3), round(float(values.max()), 3)],
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--sensor", choices=sorted(SENSORS), action="append")
    ap.add_argument("--machine", choices=[s.name for s in MACHINES], action="append")
    ap.add_argument("--hours", type=float, default=2.0)
    ap.add_argument("--host", default=BROKER_HOST)
    ap.add_argument("--port", type=int, default=BROKER_PORT)
    ap.add_argument("--delay-ms", type=float, default=1.0,
                    help="pause between publishes; keeps the broker and Nest from "
                         "being flooded by a tight loop")
    ap.add_argument("--epoch-base", type=int, default=None)
    args = ap.parse_args()

    sensors = args.sensor or sorted(SENSORS)
    machines = args.machine or [s.name for s in MACHINES]
    # Past any prior run, so re-seeding never collides with existing timestamps.
    epoch_base = args.epoch_base if args.epoch_base is not None else int(time.time())

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    client.connect(args.host, args.port, keepalive=60)
    client.loop_start()

    total = 0
    results = []
    started = time.perf_counter()
    for machine in machines:
        for sensor in sensors:
            outcome = seed_one(client, machine, sensor, args.hours, epoch_base,
                               args.delay_ms)
            results.append(outcome)
            total += outcome["published"]
            print(f"  {machine:10s} {sensor:12s} {outcome['published']:6d} msgs "
                  f"range={outcome['value_range']}", flush=True)

    time.sleep(3.0)  # let the backend drain
    client.loop_stop()
    client.disconnect()

    print("RESULT " + json.dumps({
        "machines": machines,
        "sensors": sensors,
        "hours": args.hours,
        "epoch_base": epoch_base,
        "total_published": total,
        "elapsed_seconds": round(time.perf_counter() - started, 1),
        "note": (
            "VIBRATION and TOWER get classified states; the other five land as "
            "state='UNKNOWN' via the gateway default branch, which is what it "
            "actually does with a sensor that has no declared bands."
        ),
        "detail": results,
    }, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
