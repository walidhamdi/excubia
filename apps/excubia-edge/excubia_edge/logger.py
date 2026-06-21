"""
Centralized logger for the Excubia edge dashboard.

Replaces scattered `print()` calls with a single named logger writing to
stdout in a consistent format. Log level is driven by `EDGE_LOG_LEVEL`
(default INFO) via `config.py`.

Usage:
    from logger import logger
    logger.info("MQTT connected")
    logger.warning("OCR worker found no frame")
    logger.error("MQTT connect failed: %s", err)
"""
import logging
import sys

from .config import LOG_LEVEL


def _build_logger() -> logging.Logger:
    log = logging.getLogger("excubia.edge")
    if log.handlers:
        # Avoid duplicate handlers when uvicorn re-imports the module.
        return log

    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(
        logging.Formatter(
            fmt="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
            datefmt="%Y-%m-%d %H:%M:%S",
        )
    )
    log.addHandler(handler)
    log.setLevel(getattr(logging, LOG_LEVEL, logging.INFO))
    log.propagate = False
    return log


logger = _build_logger()
