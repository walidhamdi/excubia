"""
Entrypoint for `python -m excubia_edge`.

Mirrors the previous `python app.py` behavior: bind 0.0.0.0:8080 and serve the
FastAPI app via uvicorn. Host/port can be overridden via env (`EDGE_HOST`,
`EDGE_PORT`) for non-default deployments.
"""
import os

import uvicorn


def main() -> None:
    host = os.getenv("EDGE_HOST", "0.0.0.0")
    port = int(os.getenv("EDGE_PORT", "8080"))
    uvicorn.run("excubia_edge.app:app", host=host, port=port)


if __name__ == "__main__":
    main()
