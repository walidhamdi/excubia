import importlib.util
import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1] / "notebooks" / "datasets" / "v2"


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_features_reexports_the_eight_columns():
    features = load("features")
    assert features.FEATURE_COLUMNS == (
        "mean", "std", "min", "max", "range", "slope", "deviation", "delta_lag1"
    )


def test_validate_writes_a_five_of_five_report(tmp_path):
    validate = load("validate")
    out = tmp_path / "dataset_v2_report.md"
    assert validate.main(out) == 0
    text = out.read_text(encoding="utf-8")
    assert text.count("**5/5 checks passed.**") == 3


def test_build_splits_by_machine_and_is_deterministic(tmp_path):
    build = load("build")
    build.main(tmp_path)
    train = pd.read_parquet(tmp_path / "training_features.parquet")
    eval_ = pd.read_parquet(tmp_path / "eval_set.parquet")
    assert set(train["machine"]) <= {"KO-WH-01", "MA-SK-01"}
    assert set(eval_["machine"]) == {"MA-SK-02"}
    assert set(train["sensor"]) == {"CURRENT"}
    build.main(tmp_path / "again")
    assert (
        (tmp_path / "training_features.parquet").read_bytes()
        == (tmp_path / "again" / "training_features.parquet").read_bytes()
    )


def test_every_machine_is_scored_against_its_own_baseline(tmp_path):
    """The eval machine must never inherit another machine's statistics.

    `deviation` is `(mean - baseline.mean) / baseline.std`, and it correlates
    with `mean` at 1.000000000000 on this dataset — it is a pure translation of
    the dominant axis. Scoring a machine against a donor's baseline therefore
    shifts every one of its windows along that axis. Measured cost of getting it
    wrong: a +15% load difference, ordinary between two real machines, moves the
    false-alarm rate from 0.97% to 2.60%.

    The regression this guards: `_scoring_baseline` re-keyed `machine|sensor`
    down to `sensor` alone, so both train machines collided under "CURRENT" and
    MA-SK-02 silently inherited MA-SK-01's numbers.
    """
    build = load("build")
    build.main(tmp_path)
    baseline = json.loads((tmp_path / "baseline.json").read_text(encoding="utf-8"))

    # Every key stays fully qualified. A bare sensor key means a collision.
    assert all("|" in key for key in baseline), sorted(baseline)

    expected = {f"{m}|CURRENT" for m in build.TRAIN_MACHINES + build.EVAL_MACHINES}
    assert set(baseline) == expected

    # The held-out machine has its OWN numbers, not a donor's.
    held_out = baseline["MA-SK-02|CURRENT"]
    for donor in build.TRAIN_MACHINES:
        assert held_out != baseline[f"{donor}|CURRENT"]


def test_an_unknown_machine_gets_no_baseline_rather_than_a_donor(tmp_path):
    """No baseline must mean no score — never a fallback.

    A fallback here is a silent wrong answer, which is the failure class the
    whole pipeline exists to prevent.
    """
    from excubia_ml.features import add_features, fit_baseline
    from excubia_ml.simulator.generate import generate
    from excubia_ml.windows import window_stats

    stats = window_stats(generate().loc[lambda f: f["sensor"] == "CURRENT"])
    baseline = fit_baseline(stats, machines=["KO-WH-01"])

    assert set(baseline) == {"KO-WH-01|CURRENT"}
    featured = add_features(stats, baseline)
    # Machines with no baseline entry produce a non-finite `deviation` and are
    # dropped by `add_features` — they are never scored against a donor.
    assert set(featured["machine"]) == {"KO-WH-01"}
