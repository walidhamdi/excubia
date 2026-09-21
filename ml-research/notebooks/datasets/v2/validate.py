"""Run Tier 1 on generated v2 CURRENT and write the scoreboard."""

from __future__ import annotations

from pathlib import Path

from excubia_ml.fidelity.report import render
from excubia_ml.fidelity.tier1 import run_tier1
from excubia_ml.simulator.generate import generate


def main(out_path: Path) -> int:
    frame = generate()
    results_by_machine = {
        str(machine): run_tier1(group)
        for machine, group in frame.groupby("machine", sort=True)
    }
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(
        render(results_by_machine, title="dataset v2"),
        encoding="utf-8",
    )
    passed = all(
        result.passed
        for results in results_by_machine.values()
        for result in results
    )
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main(Path(__file__).resolve().parent / "dataset_v2_report.md"))
