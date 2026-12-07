"""سجلّ مهام التحليل في الذاكرة (لـ MVP قبل Redis/Postgres).

هذا ليس بديلًا عن قاعدة البيانات؛ هو طبقة مؤقتة تسمح بتشغيل مسار الفيديو
المسجّل من البداية للنهاية. في المرحلة التالية يُستبدل بـ Redis + Postgres.
"""
from __future__ import annotations

import threading
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from src.analysis.models import AnalysisRequest


@dataclass
class JobRecord:
    request: AnalysisRequest
    status: str = "queued"
    progress: int = 0
    error: str | None = None
    result: dict[str, Any] | None = None
    created_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    started_at: str | None = None
    finished_at: str | None = None


class JobStore:
    """سجلّ آمن للخيوط لمهام التحليل."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: dict[str, JobRecord] = {}

    def create(self, request: AnalysisRequest) -> JobRecord:
        with self._lock:
            if request.job_id in self._jobs:
                raise ValueError(f"المهمة موجودة مسبقًا: {request.job_id}")
            record = JobRecord(request=request)
            self._jobs[request.job_id] = record
            return record

    def get(self, job_id: str) -> JobRecord | None:
        with self._lock:
            return self._jobs.get(job_id)

    def mark_running(self, job_id: str) -> None:
        with self._lock:
            record = self._jobs.get(job_id)
            if record:
                record.status = "running"
                record.progress = 5
                record.started_at = datetime.now(timezone.utc).isoformat()

    def set_progress(self, job_id: str, progress: int) -> None:
        with self._lock:
            record = self._jobs.get(job_id)
            if record:
                record.progress = max(0, min(100, progress))

    def mark_done(self, job_id: str, result: dict[str, Any]) -> None:
        with self._lock:
            record = self._jobs.get(job_id)
            if record:
                record.status = "done"
                record.progress = 100
                record.result = result
                record.finished_at = datetime.now(timezone.utc).isoformat()

    def mark_failed(self, job_id: str, error: str) -> None:
        with self._lock:
            record = self._jobs.get(job_id)
            if record:
                record.status = "failed"
                record.error = error
                record.finished_at = datetime.now(timezone.utc).isoformat()

    def cancel(self, job_id: str) -> bool:
        with self._lock:
            record = self._jobs.get(job_id)
            if not record or record.status in {"done", "failed", "cancelled"}:
                return False
            record.status = "cancelled"
            record.finished_at = datetime.now(timezone.utc).isoformat()
            return True

    def list(self) -> list[JobRecord]:
        with self._lock:
            return list(self._jobs.values())
