"""سجلّ مهام مشترك بين خدمة FastAPI وعامل التحليل عبر Redis.

البنية:
    vision:job:<jobId>   Hash: request/status/progress/error/result/timestamps
    vision:jobs          Set: فهرس كل المعرّفات (للإحصاء والقوائم)

الحالة كلها في Redis، لذا يمكن تشغيل أكثر من عامل وخدمة واحدة فوق نفس البيانات.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Protocol

from redis import Redis

from src.analysis.jobs import JobRecord
from src.analysis.models import AnalysisRequest

JOBS_INDEX = "vision:jobs"
JOB_PREFIX = "vision:job:"
TERMINAL_STATUSES = {"done", "failed", "cancelled"}


def job_key(job_id: str) -> str:
    return f"{JOB_PREFIX}{job_id}"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class JobStoreProtocol(Protocol):
    """الواجهة المشتركة بين سجل الذاكرة (:class:`src.analysis.JobStore`) وسجل Redis."""

    def create(self, request: AnalysisRequest) -> JobRecord: ...
    def get(self, job_id: str) -> JobRecord | None: ...
    def mark_running(self, job_id: str) -> None: ...
    def set_progress(self, job_id: str, progress: int) -> None: ...
    def mark_done(self, job_id: str, result: dict[str, Any]) -> None: ...
    def mark_failed(self, job_id: str, error: str) -> None: ...
    def cancel(self, job_id: str) -> bool: ...
    def list(self) -> list[JobRecord]: ...


class RedisJobStore:
    """تنفيذ :class:`JobStoreProtocol` فوق Redis Hashes."""

    def __init__(self, redis: Redis, *, ttl_seconds: int | None = None) -> None:
        self._redis = redis
        self._ttl = ttl_seconds

    @classmethod
    def from_url(cls, url: str, *, ttl_seconds: int | None = None) -> "RedisJobStore":
        return cls(Redis.from_url(url, decode_responses=True), ttl_seconds=ttl_seconds)

    def create(self, request: AnalysisRequest) -> JobRecord:
        key = job_key(request.job_id)
        if not self._redis.hsetnx(key, "status", "queued"):
            raise ValueError(f"المهمة موجودة مسبقًا: {request.job_id}")
        self._redis.hset(
            key,
            mapping={
                "request": json.dumps(
                    request.model_dump(mode="json"), ensure_ascii=False
                ),
                "progress": 0,
                "created_at": _now(),
            },
        )
        self._redis.sadd(JOBS_INDEX, request.job_id)
        record = self.get(request.job_id)
        assert record is not None  # أُنشئ للتو
        return record

    def get(self, job_id: str) -> JobRecord | None:
        data = self._redis.hgetall(job_key(job_id))
        if not data:
            return None
        raw_result = data.get("result")
        return JobRecord(
            request=AnalysisRequest.model_validate(json.loads(data["request"])),
            status=data.get("status", "queued"),
            progress=int(data.get("progress", 0)),
            error=data.get("error"),
            result=json.loads(raw_result) if raw_result else None,
            created_at=data.get("created_at", ""),
            started_at=data.get("started_at"),
            finished_at=data.get("finished_at"),
        )

    def mark_running(self, job_id: str) -> None:
        self._redis.hset(
            job_key(job_id),
            mapping={
                "status": "running",
                "progress": 5,
                "started_at": _now(),
            },
        )

    def set_progress(self, job_id: str, progress: int) -> None:
        self._redis.hset(job_key(job_id), "progress", max(0, min(100, int(progress))))

    def mark_done(self, job_id: str, result: dict[str, Any]) -> None:
        key = job_key(job_id)
        self._redis.hset(
            key,
            mapping={
                "status": "done",
                "progress": 100,
                "result": json.dumps(result, ensure_ascii=False),
                "finished_at": _now(),
            },
        )
        self._expire(key)

    def mark_failed(self, job_id: str, error: str) -> None:
        key = job_key(job_id)
        self._redis.hset(
            key,
            mapping={
                "status": "failed",
                "error": error,
                "finished_at": _now(),
            },
        )
        self._expire(key)

    def cancel(self, job_id: str) -> bool:
        record = self.get(job_id)
        if record is None or record.status in TERMINAL_STATUSES:
            return False
        self._redis.hset(
            job_key(job_id),
            mapping={"status": "cancelled", "finished_at": _now()},
        )
        return True

    def list(self) -> list[JobRecord]:
        records = [
            record
            for record in (self.get(job_id) for job_id in self._redis.smembers(JOBS_INDEX))
            if record is not None
        ]
        records.sort(key=lambda record: record.created_at)
        return records

    def _expire(self, key: str) -> None:
        if self._ttl:
            self._redis.expire(key, self._ttl)
