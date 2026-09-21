"""The eight names, in one order, agreed by three independent sources.

`service/columns.py` duplicates the tuple rather than importing it from the
research package, because the sidecar's Docker image does not contain that
package. This file is what makes the duplication safe: the moment the two
drift, or the moment a model ships with a different column order in its
manifest, one of these fails.
"""

import json
from pathlib import Path

import pytest

from service.columns import FEATURE_COLUMNS, FORBIDDEN_COLUMNS
from service.scoring import active_model_dir

RESEARCH_SRC = Path(__file__).resolve().parents[3] / "ml-research" / "src"


def test_the_wire_contract_is_the_eight_names_in_order():
    assert FEATURE_COLUMNS == (
        "mean",
        "std",
        "min",
        "max",
        "range",
        "slope",
        "deviation",
        "delta_lag1",
    )


def test_manifest_agrees_with_the_wire_contract():
    manifest = json.loads((active_model_dir() / "manifest.json").read_text())
    assert tuple(manifest["feature_columns"]) == FEATURE_COLUMNS


def test_metadata_columns_can_never_become_features():
    """`window_start` is a monotonic counter. A forest handed it isolates the
    oldest and newest windows of the series and returns credible nonsense."""
    assert not set(FEATURE_COLUMNS) & set(FORBIDDEN_COLUMNS)
    assert "window_start" in FORBIDDEN_COLUMNS


@pytest.mark.skipif(
    not RESEARCH_SRC.is_dir(),
    reason=f"research slice not present at {RESEARCH_SRC}",
)
def test_sidecar_and_research_package_never_diverge():
    import sys

    sys.path.insert(0, str(RESEARCH_SRC))
    from excubia_ml.features import FEATURE_COLUMNS as RESEARCH_COLUMNS

    assert tuple(RESEARCH_COLUMNS) == FEATURE_COLUMNS
