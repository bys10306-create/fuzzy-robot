"""خدمة الرؤية — FastAPI لمعالجة الفيديوهات المسجّلة.

المسار الحالي (Recorded-first):
    POST /analyze                إنشاء مهمة تحليل ملف فيديو
    GET  /jobs/{job_id}          حالة المهمة وتقدّمها
    GET  /jobs/{job_id}/result   نتيجة VisionSessionResult
    POST /jobs/{job_id}/cancel   إلغاء مهمة لم تبدأ/تنتهِ
    GET  /schema/vision-session-result  JSON Schema للعقد المشترك

البثّ المباشر غير مدعوم هنا بعد. التنفيذ داخل الخدمة افتراضيًا (خيط
FastAPI الخلفي)؛ وعند ضبط ``REDIS_URL`` تُحفظ المهام في Redis وتُدفع إلى
طابور ينفّذه العامل المستقل ``worker.py``.
"""
from __future__ import annotations

import os
from datetime import datetime, timezone
from pathlib import Path

from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

from src.analysis import AnalysisRequest, JobStore, run_analysis
from src.contracts import VisionSessionResult
from src.queue import JobStoreProtocol, RedisJobQueue, RedisJobStore

app = FastAPI(
    title="Academy Vision Service",
    description="Football academy recorded-video analysis engine",
    version="0.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.environ.get("WEB_ORIGIN", "http://localhost:3001")],
    allow_methods=["*"],
    allow_headers=["*"],
)

store: JobStoreProtocol
job_queue: RedisJobQueue | None

_redis_url = os.environ.get("REDIS_URL")
if _redis_url:
    # وضع العامل المستقل: الحالة في Redis والتنفيذ في worker.py.
    store = RedisJobStore.from_url(_redis_url)
    job_queue = RedisJobQueue.from_url(_redis_url)
else:
    # وضع التطوير: كل شيء داخل هذه العملية.
    store = JobStore()
    job_queue = None


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    phase: str
    timestamp: str


def _run_job(request: AnalysisRequest) -> None:
    store.mark_running(request.job_id)
    try:
        result = run_analysis(
            request,
            progress_cb=lambda pct, _msg: store.set_progress(request.job_id, pct),
        )
        store.mark_done(
            request.job_id,
            result.model_dump(by_alias=True, exclude_none=False),
        )
    except Exception as exc:  # noqa: BLE001 - تُسجَّل في حالة المهمة
        store.mark_failed(request.job_id, str(exc))


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="academy-vision",
        version="0.2.0",
        phase="1-recorded",
        timestamp=datetime.now(timezone.utc).isoformat(),
    )


@app.get("/version")
def version() -> dict[str, str]:
    return {
        "service": "academy-vision",
        "version": "0.2.0",
        "engine": "yolov8 + opencv",
        "mode": "recorded",
    }


@app.get("/schema/vision-session-result")
def session_result_schema() -> dict:
    return VisionSessionResult.model_json_schema(by_alias=True)


@app.post("/analyze", status_code=202)
def analyze(request: AnalysisRequest, background: BackgroundTasks) -> dict:
    try:
        store.create(request)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    if job_queue is not None:
        job_queue.push(request.job_id)
    else:
        background.add_task(_run_job, request)
    return {"jobId": request.job_id, "status": "queued", "progress": 0}


def _job_or_404(job_id: str):
    record = store.get(job_id)
    if record is None:
        raise HTTPException(status_code=404, detail="المهمة غير موجودة")
    return record


@app.get("/jobs/{job_id}")
def job_status(job_id: str) -> dict:
    record = _job_or_404(job_id)
    return {
        "jobId": record.request.job_id,
        "status": record.status,
        "progress": record.progress,
        "error": record.error,
        "createdAt": record.created_at,
        "startedAt": record.started_at,
        "finishedAt": record.finished_at,
    }


@app.get("/jobs/{job_id}/result")
def job_result(job_id: str) -> dict:
    record = _job_or_404(job_id)
    if record.status == "failed":
        raise HTTPException(status_code=422, detail=record.error or "فشل التحليل")
    if record.status != "done" or record.result is None:
        raise HTTPException(status_code=409, detail=f"المهمة بحالة: {record.status}")
    return record.result


@app.post("/jobs/{job_id}/cancel")
def cancel_job(job_id: str) -> dict:
    record = _job_or_404(job_id)
    if job_queue is not None:
        # إن لم تُسحب بعد تُزال من الطابور؛ وإن كانت تعمل فالعامل يتحقق من الحالة.
        job_queue.remove(job_id)
    cancelled = store.cancel(job_id)
    return {"jobId": record.request.job_id, "cancelled": cancelled, "status": store.get(job_id).status}


@app.get("/clips/{job_id}/{filename}")
def get_clip(job_id: str, filename: str) -> FileResponse:
    """تقديم مقطع/صورة مصغّرة محفوظة، مع منع الخروج من مجلد اللقطات."""
    base = (Path("data") / "clips" / job_id).resolve()
    target = (base / filename).resolve()
    try:
        target.relative_to(base)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="الملف غير موجود") from exc
    if not target.is_file():
        raise HTTPException(status_code=404, detail="الملف غير موجود")

    suffix = target.suffix.lower()
    media = "image/jpeg" if suffix in {".jpg", ".jpeg"} else "video/mp4"
    return FileResponse(target, media_type=media)


@app.get("/jobs")
def list_jobs() -> dict:
    return {
        "jobs": [
            {
                "jobId": record.request.job_id,
                "status": record.status,
                "progress": record.progress,
            }
            for record in store.list()
        ]
    }
