import importlib
from pathlib import Path

import pytest

g = importlib.import_module("excubia_ml.simulator.generate")

# parents[2] because this slice now lives INSIDE the Excubia monorepo, at
# `ml-research/`, rather than being its own repository root.
SIGNAL_DIR = (
    Path(__file__).resolve().parents[2]
    / "apps"
    / "jetson-simulator"
    / "api"
    / "src"
    / "signal"
)

# The TypeScript port of the Python simulator does not exist yet. Skipping is
# honest where a permanent red is not: the moment somebody writes
# `signal/normal.ts`, this test starts guarding the constant parity by itself,
# with no edit needed here.
SIGNAL_FILES = ("normal.ts", "schedule.ts", "artifacts.ts")
_missing = [n for n in SIGNAL_FILES if not (SIGNAL_DIR / n).is_file()]

PINNED = (
    "CADENCE_SECONDS",
    "CYCLE_PERIOD_SECONDS",
    "CYCLE_AMPLITUDE_AMPERES",
    "SHIFT_LOW_AMPERES",
    "SHIFT_HIGH_AMPERES",
    "RUNNING_SECONDS",
    "OFF_SECONDS",
    "STANDBY_SECONDS",
    "DROPOUT_RATE",
    "QUANTIZE_DECIMALS",
    "MAX_INTERNAL_GAP_SECONDS",
)


@pytest.mark.skipif(
    bool(_missing),
    reason=f"TypeScript simulator port not written yet: missing {_missing} in {SIGNAL_DIR}",
)
def test_typescript_constants_match_python():
    text = "".join(
        (SIGNAL_DIR / name).read_text(encoding="utf-8") for name in SIGNAL_FILES
    )
    for name in PINNED:
        needle = f"{name} = {getattr(g, name)}"
        assert needle in text, needle
