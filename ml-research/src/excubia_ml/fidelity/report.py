"""Render a Tier 1 fidelity report."""

from __future__ import annotations

import sys
from pathlib import Path

from excubia_ml.extract import SkipCounts, machine_names, readings
from excubia_ml.fidelity.tier1 import CheckResult, run_tier1


FRAMING = (
    "These machines are simulator output, not a real machine. The five checks "
    "are necessary, not sufficient: failing any one means the data is not "
    "realistic; passing all five does not make it realistic. Only a later "
    "real-machine transfer test decides that. The Expected column is what a "
    "rewrite aims at. Measured is what this dump scored. A green cell is not "
    "a claim that the simulator is realistic."
)


def render(
    results_by_machine: dict[str, list[CheckResult]],
    title: str,
    *,
    skips: SkipCounts | None = None,
    named_machines: list[str] | None = None,
    emitting_machines: list[str] | None = None,
) -> str:
    """One section per machine, plus the shared rationale for the five checks."""
    lines = [f"# Tier 1 fidelity — {title}", "", FRAMING, ""]
    if skips is not None:
        lines += [
            (
                f"Skip counts: undecodable_bytes={skips.undecodable_bytes}, "
                f"malformed_json={skips.malformed_json}, "
                f"missing_timestamp={skips.missing_timestamp}, "
                f"field_count_mismatch={skips.field_count_mismatch}; "
                f"total {skips.total}."
            ),
            "",
        ]
    if named_machines is not None and emitting_machines is not None:
        named = list(dict.fromkeys(named_machines))
        emitting = set(emitting_machines)
        silent = sorted(name for name in named if name not in emitting)
        n_emit = sum(1 for name in named if name in emitting)
        lines += [
            f"{n_emit} of {len(named)} named machines emit CURRENT.",
            (
                "Named machines that emitted no CURRENT: "
                + (", ".join(silent) if silent else "(none)")
                + "."
            ),
            "",
        ]
    details: dict[str, str] = {}

    for machine in sorted(results_by_machine):
        results = results_by_machine[machine]
        passed = sum(1 for r in results if r.passed)
        lines += [
            f"## {machine}",
            "",
            f"**{passed}/{len(results)} checks passed.**",
            "",
            "| Check | Verdict | Measured | Expected |",
            "|---|---|---|---|",
        ]
        lines += [
            f"| `{r.name}` | {'PASS' if r.passed else 'FAIL'} | {r.measured} | {r.expected} |"
            for r in results
        ]
        lines.append("")
        details.update({r.name: r.detail for r in results})

    lines += ["## Why each check exists", ""]
    for name in details:
        lines += [f"**`{name}`** — {details[name]}", ""]
    return "\n".join(lines)


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print("usage: python -m excubia_ml.fidelity.report <dump.sql.gz> <output.md>")
        return 2

    dump_path, output_path = Path(argv[1]), Path(argv[2])
    frame = readings(dump_path)

    # Scoped per machine: run_tier1 requires a single machine's readings.
    results_by_machine: dict[str, list[CheckResult]] = {}
    for machine, group in frame.groupby("machine"):
        if (group["sensor"] == "CURRENT").sum() == 0:
            continue
        results_by_machine[str(machine)] = run_tier1(group)

    named = list(dict.fromkeys(machine_names(dump_path).values()))
    emitting = list(results_by_machine)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        render(
            results_by_machine,
            title=dump_path.name,
            skips=frame.attrs["skips"],
            named_machines=named,
            emitting_machines=emitting,
        ),
        encoding="utf-8",
    )

    for machine in sorted(results_by_machine):
        print(f"\n{machine}")
        for result in results_by_machine[machine]:
            verdict = "PASS" if result.passed else "FAIL"
            print(f"  {verdict}  {result.name}: {result.measured}")
    print(f"\nwrote {output_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
