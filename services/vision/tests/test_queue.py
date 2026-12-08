from __future__ import annotations

import fakeredis
import pytest

from src.analysis import AnalysisRequest
from src.queue import RedisJobQueue, RedisJobStore, VisionWorker


@pytest.fixture
def redis_client():
    # بديل Redis في الذاكرة للاختبارات؛ التكامل الحقيقي يُجرَّب يدويًا/في CI.
    return fakeredis.FakeRedis(decode_responses=True)


def make_request(job_id: str = "job-q1") -> AnalysisRequest:
    return AnalysisRequest(
        jobId=job_id, academyId="academy-1", videoPath="data/soccer.mp4"
    )


def test_store_lifecycle(redis_client) -> None:
    store = RedisJobStore(redis_client)
    record = store.create(make_request())
    assert record.status == "queued"
    assert record.progress == 0
    assert record.request == make_request()

    with pytest.raises(ValueError):
        store.create(make_request())

    store.mark_running("job-q1")
    store.set_progress("job-q1", 40)
    running = store.get("job-q1")
    assert running is not None
    assert running.status == "running"
    assert running.progress == 40
    assert running.started_at is not None

    store.mark_done("job-q1", {"players": [1]})
    done = store.get("job-q1")
    assert done is not None
    assert done.status == "done"
    assert done.progress == 100
    assert done.result == {"players": [1]}
    assert done.finished_at is not None

    assert [item.request.job_id for item in store.list()] == ["job-q1"]


def test_store_cancel(redis_client) -> None:
    store = RedisJobStore(redis_client)
    store.create(make_request("job-cancel"))

    assert store.cancel("job-cancel") is True
    cancelled = store.get("job-cancel")
    assert cancelled is not None and cancelled.status == "cancelled"
    assert store.cancel("job-cancel") is False
    assert store.cancel("missing") is False


def test_queue_is_fifo(redis_client) -> None:
    queue = RedisJobQueue(redis_client)
    queue.push("a")
    queue.push("b")
    assert queue.length() == 2
    assert queue.pop(timeout=1) == "a"
    assert queue.pop(timeout=1) == "b"
    assert queue.pop(timeout=1) is None


def test_queue_remove(redis_client) -> None:
    queue = RedisJobQueue(redis_client)
    queue.push("a")
    queue.push("b")

    queue.remove("a")

    assert queue.length() == 1
    assert queue.pop(timeout=1) == "b"


def test_worker_completes_a_job(redis_client) -> None:
    store = RedisJobStore(redis_client)
    queue = RedisJobQueue(redis_client)

    def runner(request: AnalysisRequest, progress_cb=None) -> dict:
        assert request.job_id == "job-w1"
        if progress_cb:
            progress_cb(50, "half")
        # التقدّم وصل فعلًا إلى السجل المشترك أثناء التنفيذ.
        during = store.get(request.job_id)
        assert during is not None and during.progress == 50
        return {"jobId": request.job_id}

    store.create(make_request("job-w1"))
    queue.push("job-w1")

    worker = VisionWorker(store, queue, runner=runner)
    assert worker.run_once(timeout=1) == "job-w1"

    record = store.get("job-w1")
    assert record is not None
    assert record.status == "done"
    assert record.progress == 100
    assert record.result == {"jobId": "job-w1"}


def test_worker_marks_failure(redis_client) -> None:
    store = RedisJobStore(redis_client)
    queue = RedisJobQueue(redis_client)

    def runner(request: AnalysisRequest, progress_cb=None) -> dict:
        raise RuntimeError("نموذج معطّل")

    store.create(make_request("job-w2"))
    queue.push("job-w2")

    VisionWorker(store, queue, runner=runner).run_once(timeout=1)

    record = store.get("job-w2")
    assert record is not None
    assert record.status == "failed"
    assert "نموذج معطّل" in (record.error or "")


def test_worker_skips_cancelled_jobs(redis_client) -> None:
    store = RedisJobStore(redis_client)
    queue = RedisJobQueue(redis_client)
    called: list[str] = []

    def runner(request: AnalysisRequest, progress_cb=None) -> dict:
        called.append(request.job_id)
        return {}

    store.create(make_request("job-w3"))
    store.cancel("job-w3")
    queue.push("job-w3")

    VisionWorker(store, queue, runner=runner).run_once(timeout=1)

    assert called == []
    record = store.get("job-w3")
    assert record is not None and record.status == "cancelled"
