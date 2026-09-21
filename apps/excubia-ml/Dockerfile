# syntax=docker/dockerfile:1
FROM python:3.12-slim

WORKDIR /app

# Dependencies first: the layer is large (scikit-learn + scipy) and changes far
# less often than the service code.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY service/ ./service/
COPY models/ ./models/
COPY tests/ ./tests/
COPY pytest.ini .

# Which model directory to serve. The directory name IS the version: deploying
# a new model means adding a directory and changing this value, so a rollback
# is a redeploy and nothing is ever overwritten in place.
ENV ML_MODEL_DIR=/app/models/v3-current-1m

# Listens on 8000 INSIDE the container. The host port is remapped in
# docker-compose.yml because 8000, 8080, 8088, 8089, 9000 and 9001 are all
# already taken elsewhere in this repo.
EXPOSE 8000

# One worker. The model is a 2.3 MB in-memory forest and scoring one window is
# microseconds; more workers would multiply the memory for no throughput.
CMD ["uvicorn", "service.app:app", "--host", "0.0.0.0", "--port", "8000"]
