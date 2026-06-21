"""
Tiny BackendClient for the NestJS server.

Centralizes URL construction, port resolution, and timeout handling so route
handlers stop repeating `f"http://{host}:3001/..."` literals. Wire-compatible
with the pre-existing inline `requests.get/post` calls: same paths, same JSON
shapes, same timeouts at each call site.
"""
from typing import Any, Dict, Optional

import requests

from .config import BACKEND_PORT, BACKEND_TIMEOUT


class BackendClient:
    """Thin wrapper around the NestJS backend HTTP surface.

    `port` defaults to the env-driven `BACKEND_PORT` (was the hardcoded `3001`
    at two call sites; now configurable everywhere). `timeout` defaults to the
    env-driven `BACKEND_TIMEOUT`, but callers can override per-call to preserve
    the historical timeouts (e.g. the register call used 10s, the probe used
    5s) without binding the value into the class.
    """

    def __init__(
        self,
        host: str,
        port: int = BACKEND_PORT,
        timeout: int = BACKEND_TIMEOUT,
    ) -> None:
        self.host = host
        self.port = port
        self.timeout = timeout

    @property
    def base_url(self) -> str:
        return f"http://{self.host}:{self.port}"

    def list_machines(self, timeout: Optional[int] = None) -> requests.Response:
        return requests.get(
            f"{self.base_url}/machines",
            timeout=timeout if timeout is not None else self.timeout,
        )

    def register_machine(
        self,
        payload: Dict[str, Any],
        timeout: Optional[int] = None,
    ) -> requests.Response:
        return requests.post(
            f"{self.base_url}/machines/register",
            json=payload,
            timeout=timeout if timeout is not None else self.timeout,
        )
