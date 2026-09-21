"""Excubia ML sidecar — Isolation Forest scoring over HTTP.

NestJS builds the windows and the eight features; this service owns the model
and the threshold, and nothing else. See `apps/excubia-ml/README.md`.
"""
