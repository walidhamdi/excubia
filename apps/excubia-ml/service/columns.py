"""The wire contract: which eight numbers, in which order.

The order is not cosmetic. `IsolationForest` was fitted on a positional matrix,
so column 6 must be `slope` on both sides of the network or every score is
quietly wrong while every request still returns 200.

This tuple is duplicated from `excubia_ml.features.FEATURE_COLUMNS` on purpose
rather than imported: the sidecar must not depend on the research package at
runtime, and its Docker image does not contain it. `tests/test_column_order.py`
asserts the two never diverge, and also checks both against the manifest the
model shipped with. A test that fails on divergence is a stronger guarantee
than a shared import, because it also covers the manifest.
"""

FEATURE_COLUMNS = (
    "mean",
    "std",
    "min",
    "max",
    "range",
    "slope",
    "deviation",
    "delta_lag1",
)

# Never accepted from a caller. `window_start` is a monotonic counter; a forest
# given it isolates the oldest and newest windows of the series and returns
# perfectly credible, entirely meaningless scores.
FORBIDDEN_COLUMNS = ("window_start", "window_end", "n_points")

assert not set(FEATURE_COLUMNS) & set(FORBIDDEN_COLUMNS)
