"""عامل يسحب مهام التحليل من الطابور وينفّذها ويكتب النتيجة في السجل المشترك."""
from __future__ import annotations

import threading
from collections.abc import Callable
from typing import Any

from src.analysis.runner import run_analysis
from src.queue.queue import RedisJobQueue
from src.queue.store import JobStoreProtocol

Runner = Callable[..., Any]


class VisionWorker:
    """منفّذ واحد: ``run_once`` تعالج مهمة واحدة، و``run_forever`` حلقة دائمة."""

    def __init__(
        self,
        store: JobStoreProtocol,
        queue: RedisJobQueue,
        *,
        runner: Runner = run_analysis,
        poll_timeout: int = 5,
    ) -> None:
        self._store = store
        self._queue = queue
        self._runner = runner
        self._poll_timeout = poll_timeout

    def run_once(self, timeout: int | None = None) -> str | None:
        """تعالج مهمة واحدة إن وجدت. ترجع معرّفها، أو None عند انتهاء المهلة."""
        job_id = self._queue.pop(
            self._poll_timeout if timeout is None else timeout
        )
        if job_id is None:
            return None

        record = self._store.get(job_id)
        if record is None or record.status == "cancelled":
            return job_id

        self._store.mark_running(job_id)
        try:
            result = self._runner(
                record.request,
                progress_cb=lambda pct, _msg="": self._store.set_progress(job_id, pct),
            )
            payload = (
                result.model_dump(by_alias=True, exclude_none=False)
                if hasattr(result, "model_dump")
                else result
            )
            self._store.mark_done(job_id, payload)
        except Exception as exc:  # noqa: BLE001 - تُسجَّل في حالة المهمة
            self._store.mark_failed(job_id, str(exc))
        return job_id

    def run_forever(self, *, stop: threading.Event | None = None) -> None:
        while stop is None or not stop.is_set():
            self.run_once()
