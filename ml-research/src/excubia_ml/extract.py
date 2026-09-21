"""Stream sensor readings out of an Excubia Postgres dump.

Read-only: the dump is parsed as text and never loaded into a database.
"""

from __future__ import annotations

import gzip
import json
import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator

import pandas as pd

_COPY = re.compile(r'COPY ([^\s]+) \((.*?)\) FROM stdin')

# Which payload key carries the magnitude, per sensor.
#
# CURRENT reports amperes in `value`. VIBRATION reports an embedded model's
# output in `anomaly_score` — there is no raw magnitude in the payload. TOWER is
# categorical and carries no magnitude at all.
#
# The remaining entries match the generic wire shape `{value, unit, timestamp}`
# that device-contract.ts:113 produces for any sensor the gateway has no
# dedicated handler for. Without them `readings()` raises on its own seeded
# data, which would make the database write-only from the ML side.
VALUE_KEY: dict[str, str] = {
    "CURRENT": "value",
    "VIBRATION": "anomaly_score",
    "TEMPERATURE": "value",
    "PRESSURE": "value",
    "HUMIDITY": "value",
    "SPEED": "value",
    "SOUND": "value",
    "FORCE": "value",
}

READING_COLUMNS = ["machine", "sensor", "ts", "created_at", "state", "value"]


@dataclass(frozen=True)
class SkipCounts:
    undecodable_bytes: int = 0
    malformed_json: int = 0
    missing_timestamp: int = 0
    field_count_mismatch: int = 0

    @property
    def total(self) -> int:
        return (
            self.undecodable_bytes
            + self.malformed_json
            + self.missing_timestamp
            + self.field_count_mismatch
        )


def _copy_rows(
    dump_path: Path, table: str
) -> Iterator[tuple[list[str], list[str], bool]]:
    """Yield (columns, row, had undecodable bytes) for one table's COPY block."""
    with gzip.open(dump_path, "rt", encoding="utf-8", errors="replace") as handle:
        columns: list[str] | None = None
        for line in handle:
            if columns is None:
                match = _COPY.match(line)
                if match is not None and match.group(1) == table:
                    columns = [c.strip().strip('"') for c in match.group(2).split(",")]
                continue
            if line.startswith("\\."):
                return
            yield columns, line.rstrip("\n").split("\t"), "\ufffd" in line


def _machine_names_and_skips(
    dump_path: Path,
) -> tuple[dict[str, str], dict[str, int]]:
    names: dict[str, str] = {}
    skips = {"undecodable_bytes": 0, "field_count_mismatch": 0}
    for columns, row, undecodable in _copy_rows(dump_path, 'public."Machine"'):
        if undecodable:
            skips["undecodable_bytes"] += 1
            continue
        if len(row) != len(columns):
            skips["field_count_mismatch"] += 1
            continue
        record = dict(zip(columns, row))
        names[record["id"]] = record["name"]
    return names, skips


def machine_names(dump_path: Path) -> dict[str, str]:
    """Map `Machine.id` to `Machine.name`."""
    names, _ = _machine_names_and_skips(dump_path)
    return names


def readings(dump_path: Path) -> pd.DataFrame:
    """Long frame of sensor readings, one row per `Event`."""
    names, skip_counts = _machine_names_and_skips(dump_path)
    records: list[dict[str, object]] = []
    skip_counts.update({"malformed_json": 0, "missing_timestamp": 0})

    for columns, row, undecodable in _copy_rows(dump_path, 'public."Event"'):
        if undecodable:
            skip_counts["undecodable_bytes"] += 1
            continue
        if len(row) != len(columns):
            skip_counts["field_count_mismatch"] += 1
            continue

        event = dict(zip(columns, row))
        sensor = event["sensorType"]
        if sensor not in {*VALUE_KEY, "TOWER"}:
            raise ValueError(f"Unknown sensor type: {sensor}")

        try:
            payload = json.loads(event["data"])
        except json.JSONDecodeError:
            skip_counts["malformed_json"] += 1
            continue

        timestamp = payload.get("timestamp")
        if timestamp is None:
            skip_counts["missing_timestamp"] += 1
            continue

        timestamp = float(timestamp)
        value = None if sensor == "TOWER" else float(payload[VALUE_KEY[sensor]])
        if not math.isfinite(timestamp) or (
            value is not None and not math.isfinite(value)
        ):
            skip_counts["missing_timestamp"] += 1
            continue

        records.append(
            {
                "machine": names.get(event["machineId"], event["machineId"]),
                "sensor": sensor,
                "ts": timestamp,
                "created_at": event["createdAt"],
                "state": event["state"],
                "value": value if value is not None else float("nan"),
            }
        )

    frame = pd.DataFrame.from_records(records, columns=READING_COLUMNS)
    frame = frame.astype({"ts": "float64", "value": "float64"})
    frame = frame.sort_values(["machine", "sensor", "ts"], ignore_index=True)
    skips = SkipCounts(
        undecodable_bytes=skip_counts["undecodable_bytes"],
        malformed_json=skip_counts["malformed_json"],
        missing_timestamp=skip_counts["missing_timestamp"],
        field_count_mismatch=skip_counts["field_count_mismatch"],
    )
    frame.attrs["skips"] = skips
    if skips.total:
        nonzero = [
            f"{reason}={count}"
            for reason, count in (
                ("undecodable_bytes", skips.undecodable_bytes),
                ("malformed_json", skips.malformed_json),
                ("missing_timestamp", skips.missing_timestamp),
                ("field_count_mismatch", skips.field_count_mismatch),
            )
            if count
        ]
        print(f"Skipped readings: {', '.join(nonzero)}")
    return frame
