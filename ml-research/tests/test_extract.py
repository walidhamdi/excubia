import gzip
from pathlib import Path

import pandas as pd
import pytest

import excubia_ml.extract as extract
from excubia_ml.extract import machine_names, readings

DUMP_BODY = """\
COPY public."Machine" (id, name, type) FROM stdin;
m-1\tMA-SK-01\tCUT
m-2\tMA-SK-02\tCUT
\\.
COPY public."Event" (id, "machineId", "sensorType", data, state, "createdAt") FROM stdin;
e-1\tm-1\tCURRENT\t{"rms": 3.1, "unit": "A", "value": 3.1, "timestamp": 100.0}\tRUNNING\t2026-08-06 13:26:58.59
e-2\tm-1\tCURRENT\t{"rms": 3.3, "unit": "A", "value": 3.3, "timestamp": 102.0}\tRUNNING\t2026-08-06 13:27:00.59
e-3\tm-1\tVIBRATION\t{"unit": "g", "timestamp": 101.0, "anomaly_score": 0.2}\tNORMAL\t2026-08-06 13:26:59.59
e-4\tm-2\tTOWER\t{"red": false, "green": true, "orange": false, "timestamp": 103.0}\tGREEN\t2026-08-06 13:27:01.59
\\.
"""


@pytest.fixture
def dump(tmp_path: Path) -> Path:
    path = tmp_path / "mini-dump.sql.gz"
    with gzip.open(path, "wt", encoding="utf-8") as handle:
        handle.write(DUMP_BODY)
    return path


def write_dump(tmp_path: Path, event_rows: str) -> Path:
    path = tmp_path / "custom-dump.sql.gz"
    body = f"""\
COPY public."Machine" (id, name, type) FROM stdin;
m-1\tMA-SK-01\tCUT
\\.
COPY public."Event" (id, "machineId", "sensorType", data, state, "createdAt") FROM stdin;
{event_rows}\\.
"""
    with gzip.open(path, "wt", encoding="utf-8") as handle:
        handle.write(body)
    return path


def test_machine_names_maps_id_to_name(dump: Path):
    assert machine_names(dump) == {"m-1": "MA-SK-01", "m-2": "MA-SK-02"}


def test_readings_has_the_exact_schema(dump: Path):
    frame = readings(dump)
    assert list(frame.columns) == [
        "machine", "sensor", "ts", "created_at", "state", "value"
    ]
    assert len(frame) == 4


def test_readings_resolves_machine_names(dump: Path):
    frame = readings(dump)
    assert set(frame["machine"]) == {"MA-SK-01", "MA-SK-02"}


def test_readings_pulls_value_from_the_right_payload_key(dump: Path):
    frame = readings(dump).set_index("sensor")
    assert frame.loc["VIBRATION", "value"] == pytest.approx(0.2)
    assert sorted(frame.loc["CURRENT", "value"]) == pytest.approx([3.1, 3.3])


def test_readings_leaves_tower_value_missing(dump: Path):
    frame = readings(dump)
    tower = frame[frame["sensor"] == "TOWER"]
    assert pd.isna(tower["value"]).all()


def test_readings_uses_the_device_clock_not_created_at(dump: Path):
    frame = readings(dump)
    assert frame["ts"].min() == pytest.approx(100.0)
    assert frame["ts"].dtype == float


def test_readings_is_sorted_by_machine_sensor_time(dump: Path):
    frame = readings(dump)
    expected = frame.sort_values(["machine", "sensor", "ts"], ignore_index=True)
    pd.testing.assert_frame_equal(frame, expected)


def test_malformed_json_is_skipped_and_counted(tmp_path: Path, capsys):
    path = write_dump(
        tmp_path,
        "e-1\tm-1\tCURRENT\t{not-json}\tRUNNING\t2026-08-06 13:26:58.59\n",
    )

    frame = readings(path)

    assert frame.empty
    assert frame.attrs["skips"].malformed_json == 1
    assert "malformed_json=1" in capsys.readouterr().out


def test_missing_timestamp_is_skipped_and_counted(tmp_path: Path):
    path = write_dump(
        tmp_path,
        'e-1\tm-1\tCURRENT\t{"value": 3.1}\tRUNNING\t2026-08-06 13:26:58.59\n',
    )

    frame = readings(path)

    assert frame.empty
    assert frame.attrs["skips"].missing_timestamp == 1


def test_non_finite_timestamp_and_value_are_skipped_and_counted(tmp_path: Path):
    path = write_dump(
        tmp_path,
        'e-1\tm-1\tCURRENT\t{"value": 3.1, "timestamp": NaN}'
        "\tRUNNING\t2026-08-06 13:26:58.59\n"
        'e-2\tm-1\tCURRENT\t{"value": 3.1, "timestamp": Infinity}'
        "\tRUNNING\t2026-08-06 13:26:58.59\n"
        'e-3\tm-1\tCURRENT\t{"value": NaN, "timestamp": 100.0}'
        "\tRUNNING\t2026-08-06 13:26:58.59\n",
    )

    frame = readings(path)

    assert frame.empty
    assert frame.attrs["skips"].missing_timestamp == 3


def test_undecodable_event_line_is_skipped_and_counted(tmp_path: Path):
    path = tmp_path / "undecodable-dump.sql.gz"
    body = (
        b'COPY public."Machine" (id, name, type) FROM stdin;\n'
        b"m-1\tMA-SK-01\tCUT\n"
        b"\\.\n"
        b'COPY public."Event" '
        b'(id, "machineId", "sensorType", data, state, "createdAt") FROM stdin;\n'
        b'e-1\tm-1\tCURRENT\t{"value": 3.1, "timestamp": 100.0, "note": "'
        b"\xff"
        b'"}\tRUNNING\t2026-08-06 13:26:58.59\n'
        b"\\.\n"
    )
    with gzip.open(path, "wb") as handle:
        handle.write(body)

    frame = readings(path)

    assert frame.empty
    assert frame.attrs["skips"].undecodable_bytes == 1


def test_wrong_field_counts_are_skipped_and_counted(tmp_path: Path):
    path = write_dump(
        tmp_path,
        "too\tfew\tfields\n"
        'e-2\tm-1\tCURRENT\t{"value": 3.1, "timestamp": 100.0}'
        "\tRUNNING\t2026-08-06 13:26:58.59\textra\n",
    )

    frame = readings(path)

    assert frame.empty
    assert frame.attrs["skips"].field_count_mismatch == 2


def test_machine_field_count_mismatch_is_skipped_and_counted(tmp_path: Path):
    path = tmp_path / "machine-field-mismatch.sql.gz"
    body = """\
COPY public."Machine" (id, name, type) FROM stdin;
m-1	MA-SK-01
\\.
COPY public."Event" (id, "machineId", "sensorType", data, state, "createdAt") FROM stdin;
e-1	m-1	CURRENT	{"value": 3.1, "timestamp": 100.0}	RUNNING	2026-08-06 13:26:58.59
\\.
"""
    with gzip.open(path, "wt", encoding="utf-8") as handle:
        handle.write(body)

    frame = readings(path)

    assert frame["machine"].tolist() == ["m-1"]
    assert frame.attrs["skips"].field_count_mismatch == 1


def test_undecodable_machine_line_is_skipped_and_counted(tmp_path: Path):
    path = tmp_path / "undecodable-machine-dump.sql.gz"
    body = (
        b'COPY public."Machine" (id, name, type) FROM stdin;\n'
        b"m-1\tMA-SK-\xff\tCUT\n"
        b"\\.\n"
        b'COPY public."Event" '
        b'(id, "machineId", "sensorType", data, state, "createdAt") FROM stdin;\n'
        b'e-1\tm-1\tCURRENT\t{"value": 3.1, "timestamp": 100.0}'
        b"\tRUNNING\t2026-08-06 13:26:58.59\n"
        b"\\.\n"
    )
    with gzip.open(path, "wb") as handle:
        handle.write(body)

    frame = readings(path)

    assert frame["machine"].tolist() == ["m-1"]
    assert frame.attrs["skips"].undecodable_bytes == 1


def test_unknown_sensor_type_raises_with_type_name(tmp_path: Path):
    """The fixture is a sensor with no magnitude key, not merely an unhandled one.

    This used to use TEMPERATURE, which stopped being unknown the moment the
    simulator started seeding it. VISION is the durable choice: it is an
    event sensor carrying an OCR error code, so it has no magnitude to read
    and will never acquire a VALUE_KEY entry.
    """
    path = write_dump(
        tmp_path,
        'e-1\tm-1\tVISION\t{"timestamp": 100.0}'
        "\tRUNNING\t2026-08-06 13:26:58.59\n",
    )

    with pytest.raises(ValueError, match="VISION"):
        readings(path)


def test_current_without_value_raises(tmp_path: Path):
    path = write_dump(
        tmp_path,
        'e-1\tm-1\tCURRENT\t{"timestamp": 100.0}'
        "\tRUNNING\t2026-08-06 13:26:58.59\n",
    )

    with pytest.raises(KeyError, match="value"):
        readings(path)


def test_empty_readings_keep_float_dtypes(tmp_path: Path):
    path = write_dump(tmp_path, "")

    frame = readings(path)

    assert frame.empty
    assert pd.api.types.is_float_dtype(frame["ts"])
    assert pd.api.types.is_float_dtype(frame["value"])


def test_clean_dump_has_no_skips_and_prints_nothing(dump: Path, capsys):
    frame = readings(dump)

    assert frame.attrs["skips"] == extract.SkipCounts()
    assert frame.attrs["skips"].total == 0
    assert capsys.readouterr().out == ""


def test_value_key_contract_is_exact():
    """Pinned so a sensor cannot gain a magnitude key by accident.

    The map grew when the simulator started seeding six more sensor types,
    all of which use the generic `{value, unit, timestamp}` wire shape from
    device-contract.ts:113. The two irregular entries are the point of the
    test: CURRENT reads `value` while VIBRATION reads `anomaly_score`, and
    TOWER is absent entirely because a tricolour light has no magnitude.
    """
    assert extract.VALUE_KEY == {
        "CURRENT": "value",
        "VIBRATION": "anomaly_score",
        "TEMPERATURE": "value",
        "PRESSURE": "value",
        "HUMIDITY": "value",
        "SPEED": "value",
        "SOUND": "value",
        "FORCE": "value",
    }
    assert "TOWER" not in extract.VALUE_KEY
