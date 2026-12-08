"""عامل تنفيذ مهام الرؤية عبر طابور Redis.

التشغيل (بعد تشغيل Redis):
    REDIS_URL=redis://localhost:6379 python worker.py

على Windows PowerShell:
    $env:REDIS_URL='redis://localhost:6379'; python worker.py
"""
from __future__ import annotations

import os
import signal
import threading

from src.queue import RedisJobQueue, RedisJobStore, VisionWorker


def main() -> None:
    redis_url = os.environ.get("REDIS_URL")
    if not redis_url:
        raise SystemExit("REDIS_URL مطلوب لتشغيل عامل التحليل")

    store = RedisJobStore.from_url(redis_url)
    queue = RedisJobQueue.from_url(redis_url)
    stop = threading.Event()

    def handle(_signum: int, _frame: object) -> None:
        stop.set()

    signal.signal(signal.SIGINT, handle)
    signal.signal(signal.SIGTERM, handle)

    VisionWorker(store, queue).run_forever(stop=stop)


if __name__ == "__main__":
    main()
