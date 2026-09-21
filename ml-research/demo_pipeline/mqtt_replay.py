"""Publish seeded simulator CURRENT readings to the Nest backend over MQTT so
the live scoring path (gateway -> observeCurrent -> window -> sidecar ->
MlWindowScore) runs end-to-end. Optionally embeds one of the three canonical
faults into a mid-stream slice so alerts appear in the DB.

Topic:   excubia/machines/<MACHINE>/current
Payload: {"value": <A>, "rms": <A>, "timestamp": <unix seconds>}

The backend windows by the device `timestamp`, not wall-clock, and its per-machine
CurrentWindowBuffer is STRICTLY MONOTONIC for the process lifetime: any sample with
`ts <= lastTs` is silently dropped as out-of-order. So two separate replays that
reuse the same epoch base collide — the second is nearly all dropped.

Two defences here:
  1. `--epoch-base` defaults to the current wall-clock second, so each run starts
     PAST any prior run's timestamps. Repeat runs never collide.
  2. `--fault` embeds the fault INSIDE one continuous monotonic stream (normal ->
     fault -> normal), so a single replay exercises both classes with no gap and
     no second run needed.

    PYTHONPATH=src .venv/bin/python demo_pipeline/mqtt_replay.py \
        --machine MA-SK-02 --minutes 90                      # all-normal
    PYTHONPATH=src .venv/bin/python demo_pipeline/mqtt_replay.py \
        --machine MA-SK-02 --minutes 90 --fault overcurrent  # normal + fault slice
"""

from __future__ import annotations

import argparse
import json
import sys
import time

import numpy as np
import paho.mqtt.client as mqtt

from excubia_ml.simulator.generate import generate

BROKER_HOST = "localhost"
BROKER_PORT = 1883


def build_readings(machine: str, fault: str, minutes: float):
    """Return (ts_sim, values, fault_window) for the first `minutes` of sim.

    `fault_window` is (start_sim_ts, end_sim_ts) of the injected slice in *sim*
    seconds (0-based), or None for an all-normal run. The fault is placed at 50 %
    of the horizon so there is clean normal data on both sides.
    """
    readings = generate()
    cur = readings.loc[
        (readings["sensor"] == "CURRENT") & (readings["machine"] == machine)
    ].copy()
    cur = cur.sort_values("ts").reset_index(drop=True)

    horizon = minutes * 60.0
    t0 = float(cur["ts"].iloc[0])
    cur = cur.loc[cur["ts"] < t0 + horizon].copy()
    if cur.empty:
        raise SystemExit(f"no CURRENT readings for {machine}")

    ts = cur["ts"].to_numpy(dtype=float)
    values = cur["value"].to_numpy(dtype=float).copy()
    fault_window = None

    if fault == "none":
        pass
    elif fault == "overcurrent":
        start = t0 + horizon * 0.5
        dur = 50.0
        mask = (ts >= start) & (ts < start + dur)
        values[mask] = 12.0
        fault_window = (start - t0, start - t0 + dur)
    elif fault == "bearing":
        start = t0 + horizon * 0.4
        dur = 1200.0
        mask = (ts >= start) & (ts < start + dur)
        values[mask] = values[mask] + 2.5 * (ts[mask] - start) / dur
        fault_window = (start - t0, start - t0 + dur)
    elif fault == "stuck":
        start = t0 + horizon * 0.5
        dur = 120.0
        mask = (ts >= start) & (ts < start + dur)
        values[mask] = 3.5
        fault_window = (start - t0, start - t0 + dur)
    else:
        raise SystemExit(f"unknown fault {fault}")

    # Re-base sim ts to 0 so the caller can offset by any epoch it likes.
    ts = ts - t0
    return ts, values, fault_window


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--machine", default="MA-SK-02")
    ap.add_argument("--fault", default="none",
                    choices=["none", "overcurrent", "bearing", "stuck"])
    ap.add_argument("--minutes", type=float, default=90.0)
    ap.add_argument("--host", default=BROKER_HOST)
    ap.add_argument("--port", type=int, default=BROKER_PORT)
    ap.add_argument("--epoch-base", type=int, default=None,
                    help="unix-second base for sim ts=0; defaults to now() so "
                         "each run starts past any prior run")
    ap.add_argument("--delay-ms", type=float, default=6.0,
                    help="pause between publishes (ms). MQTT QoS0 + async Nest "
                         "handlers reorder under a tight loop; the backend buffer "
                         "then drops ~74%% as out-of-order. A few ms lets each "
                         "event be processed IN ORDER before the next arrives.")
    args = ap.parse_args()

    ts, values, fault_window = build_readings(args.machine, args.fault, args.minutes)
    epoch_base = args.epoch_base if args.epoch_base is not None else int(time.time())
    topic = f"excubia/machines/{args.machine}/current"

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    client.connect(args.host, args.port, keepalive=30)
    client.loop_start()

    n = len(ts)
    fw = (f"sim[{fault_window[0]:.0f},{fault_window[1]:.0f})s"
          if fault_window else "none")
    print(f"Publishing {n} CURRENT readings to {topic} "
          f"(fault={args.fault} {fw}, {args.minutes:.0f} min, epoch_base={epoch_base})")

    published_epochs = []
    for i in range(n):
        epoch = int(epoch_base + ts[i])
        published_epochs.append(epoch)
        payload = {
            "value": round(float(values[i]), 3),
            "rms": round(float(values[i]), 3),
            "timestamp": epoch,
        }
        info = client.publish(topic, json.dumps(payload), qos=1)
        info.wait_for_publish(timeout=5.0)
        if args.delay_ms > 0:
            time.sleep(args.delay_ms / 1000.0)
    time.sleep(2.0)  # let the backend drain the buffer
    client.loop_stop()
    client.disconnect()

    out = {
        "fault": args.fault,
        "published": n,
        "epoch_base": epoch_base,
        "epoch_first": int(published_epochs[0]),
        "epoch_last": int(published_epochs[-1]),
        "value_range_a": [round(float(values.min()), 2), round(float(values.max()), 2)],
    }
    if fault_window:
        out["fault_epoch_window"] = [
            int(epoch_base + fault_window[0]),
            int(epoch_base + fault_window[1]),
        ]
    print("RESULT " + json.dumps(out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
