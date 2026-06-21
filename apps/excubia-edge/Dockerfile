# Excubia edge — container image.
#
# Default base: python:3.11-slim (works on amd64 dev hosts and ARM64 alike).
# On a real Jetson, swap to the matching NVIDIA L4T image, e.g.:
#     FROM nvcr.io/nvidia/l4t-jetpack:r36.2.0
# and install python 3.11 + system deps via apt. The application code is
# identical on both bases.
FROM python:3.11-slim

# ---- System dependencies --------------------------------------------------
# tesseract-ocr      — OCR worker shells out to this binary (pytesseract)
# tesseract-ocr-eng  — English traineddata used by ocr_worker
# v4l-utils          — provides v4l2-ctl, called by /api/cameras
# libgl1, libglib2.0 — runtime libs required by cv2 even with -headless wheel
# i2c-tools          — optional; only needed if /api/scan/hardware is exercised
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
        tesseract-ocr \
        tesseract-ocr-eng \
        v4l-utils \
        libgl1 \
        libglib2.0-0 \
        i2c-tools \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# ---- Python dependencies (cached layer) -----------------------------------
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# ---- Application code -----------------------------------------------------
COPY excubia_edge ./excubia_edge

# ---- Runtime --------------------------------------------------------------
# Writable state ($EDGE_HOME) lives outside the image so config.json survives
# container restarts. Mount a host directory at /var/lib/excubia-edge in prod.
ENV EDGE_HOME=/var/lib/excubia-edge \
    EDGE_HOST=0.0.0.0 \
    EDGE_PORT=8080

EXPOSE 8080

# Use `python -m` so the package's __main__ resolves uvicorn host/port from env.
CMD ["python", "-m", "excubia_edge"]
