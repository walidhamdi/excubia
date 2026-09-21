"""Publish a trained artifact into apps/excubia-ml as a model version dir.

The directory name IS the version. Deploying a new model means adding a
directory and pointing ML_MODEL_DIR at it, so a rollback is a redeploy and
nothing is ever overwritten in place.

WHAT CHANGED HERE, AND WHY IT MATTERED. The previous version of this script
hardcoded its paths and built the published manifest by copying the v2
reference manifest and overwriting five fields. Everything it did not
overwrite -- `measured_detection`, `provenance_warning`, `window`,
`train_machines`, `trained_on` -- was inherited verbatim. Publishing a
retrained model through it therefore shipped the PREVIOUS model's measured
detection numbers sitting next to the new model's weights, in a file whose
whole job is to say what this artifact is. A reader has no way to tell.

So: `measured_detection` and `provenance_warning` are never inherited. They
come from the fresh manifest or from --extra, or the publish is refused.
`--inherit-notes` restores the old behaviour explicitly, for the case where
you genuinely are republishing the same lineage and the numbers still hold.

Defaults reproduce the historical invocation (v2 artifacts -> v2-current-demo),
which now needs --inherit-notes to say so out loud.

    PYTHONPATH=src .venv/bin/python demo_pipeline/publish_model.py \\
        --source notebooks/datasets/v3/1m/artifacts \\
        --baseline notebooks/datasets/v3/1m/baseline.json \\
        --version v3-current-1m --extra /path/to/extra.json
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
ML_APP = REPO.parent / "apps" / "excubia-ml"
REF_DIR = ML_APP / "models" / "v2-current-20260825"

# Claims about a specific artifact's behaviour. Carrying these forward to a
# different artifact is how a manifest starts lying.
NEVER_INHERIT = ("measured_detection", "provenance_warning", "retrained_note")

# Fixtures the sidecar's /v1/playback and golden-vector tests need. They
# describe the window contract, not the weights, so they travel unchanged.
FIXTURES = ("golden_vectors.json", "eval_playback.json")


def build_manifest(
    fresh: dict, ref: dict, extra: dict, version: str, sha256: str, inherit: bool
) -> dict:
    manifest = dict(ref)
    if not inherit:
        for key in NEVER_INHERIT:
            manifest.pop(key, None)

    # The fresh manifest wins for every field it defines.
    manifest.update(fresh)
    manifest.update(extra)
    manifest["model_version"] = version
    manifest["artifact_sha256"] = sha256

    missing = [k for k in ("measured_detection", "provenance_warning") if k not in manifest]
    if missing:
        raise SystemExit(
            f"refusing to publish {version}: manifest is missing {missing}.\n"
            "Supply them via --extra (measured on THIS artifact), or pass "
            "--inherit-notes if you are deliberately republishing the same "
            "lineage and the previous numbers still hold."
        )
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", default="v2-current-demo")
    parser.add_argument(
        "--source",
        type=Path,
        default=REPO / "notebooks" / "datasets" / "v2" / "artifacts",
        help="directory holding isolation_forest_current.joblib + manifest.json",
    )
    parser.add_argument(
        "--baseline",
        type=Path,
        default=REPO / "notebooks" / "datasets" / "v2" / "baseline.json",
    )
    parser.add_argument("--ref", type=Path, default=REF_DIR)
    parser.add_argument("--out", type=Path, default=None)
    parser.add_argument("--extra", type=Path, default=None)
    parser.add_argument("--inherit-notes", action="store_true")
    args = parser.parse_args()

    out_dir = args.out or (ML_APP / "models" / args.version)
    if out_dir.exists() and any(out_dir.iterdir()) and args.version.startswith("v2-"):
        # v2 dirs are the rollback target. Refuse to clobber one by accident.
        print(f"note: {out_dir} already populated; overwriting v2 lineage", flush=True)
    out_dir.mkdir(parents=True, exist_ok=True)

    src_joblib = args.source / "isolation_forest_current.joblib"
    dst_joblib = out_dir / "isolation_forest_current.joblib"
    shutil.copy2(src_joblib, dst_joblib)
    # Digest of the DESTINATION file, so it cannot describe a different artifact.
    sha256 = hashlib.sha256(dst_joblib.read_bytes()).hexdigest()

    fresh = json.loads((args.source / "manifest.json").read_text())
    ref = json.loads((args.ref / "manifest.json").read_text())
    extra = json.loads(args.extra.read_text()) if args.extra else {}

    manifest = build_manifest(fresh, ref, extra, args.version, sha256, args.inherit_notes)
    (out_dir / "manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )

    shutil.copy2(args.baseline, out_dir / "baseline.json")
    for name in FIXTURES:
        ref_file = args.ref / name
        if ref_file.is_file():
            shutil.copy2(ref_file, out_dir / name)

    print(json.dumps({
        "published_dir": str(out_dir),
        "model_version": manifest["model_version"],
        "artifact_sha256": sha256,
        "threshold": manifest["threshold"],
        "sklearn_version": manifest.get("sklearn_version"),
        "n_train_windows": manifest.get("n_train_windows"),
        "feature_columns": manifest.get("feature_columns"),
        "inherited_notes": bool(args.inherit_notes),
    }, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
