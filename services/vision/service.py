"""Phase 0 health/version service for the vision engine.

The full analysis endpoint and the queue worker are added in Phase 1.
Keeping this module free of cv2/ultralytics imports lets the container start
(and CI pass) before the ML stack is installed.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(
    title="Academy Vision Service",
    description="Football academy video analysis engine",
    version="0.1.0",
)


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    phase: str
    timestamp: str


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="academy-vision",
        version="0.1.0",
        phase="0",
        timestamp=datetime.now(timezone.utc).isoformat(),
    )


@app.get("/version")
def version() -> dict[str, str]:
    return {
        "service": "academy-vision",
        "version": "0.1.0",
        "engine": "yolov8 + opencv",
        "phase": "0",
    }
