"""
Centralized runtime configuration for the Excubia edge dashboard.

Values are read from environment variables with sensible defaults that match
the historical hardcoded values, so the edge runs unchanged when no `.env` is
provided. Defining these in one place lets future deployments (multi-Jetson,
non-`hamdi` user) override them without code edits.
"""
import os
from pathlib import Path


def _bool_env(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


# ---- Paths ----------------------------------------------------------------
# Root directory of the edge installation on this device.
EDGE_HOME = Path(os.getenv("EDGE_HOME", os.path.expanduser("~/excubia-edge")))

# Path to the per-Jetson config JSON (machine_id, sensors, server IP, etc.).
CONFIG_FILE = Path(os.getenv("EDGE_CONFIG_FILE", str(EDGE_HOME / "config.json")))

# Path to bundled HTML templates served by routes that load them off disk.
# Default points to the package-local `ui/` directory so a fresh install needs
# no env override. Existing deployments can still pin the legacy location with
# EDGE_DASHBOARD_DIR=~/excubia-edge/dashboard.
DASHBOARD_DIR = Path(os.getenv("EDGE_DASHBOARD_DIR", str(Path(__file__).resolve().parent / "ui")))

# ---- MQTT -----------------------------------------------------------------
MQTT_HOST = os.getenv("MQTT_HOST", "localhost")
MQTT_PORT = int(os.getenv("MQTT_PORT", "1883"))
MQTT_KEEPALIVE = int(os.getenv("MQTT_KEEPALIVE", "5"))

# ---- Backend (NestJS server) ----------------------------------------------
BACKEND_PORT = int(os.getenv("BACKEND_PORT", "3001"))
BACKEND_TIMEOUT = int(os.getenv("BACKEND_TIMEOUT", "2"))
# Secret plateforme exige par Excubia a l'enrolement (en-tete
# `x-enrollment-secret`). Meme nom de variable que cote serveur.
DEVICE_ENROLLMENT_SECRET = os.getenv("DEVICE_ENROLLMENT_SECRET", "")

# ---- CORS -----------------------------------------------------------------
# Comma-separated list. Default keeps the legacy "allow all" so dev is unchanged.
CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("EDGE_CORS_ALLOWED_ORIGINS", "*").split(",")
    if origin.strip()
]

# ---- Logging --------------------------------------------------------------
LOG_LEVEL = os.getenv("EDGE_LOG_LEVEL", "INFO").upper()
