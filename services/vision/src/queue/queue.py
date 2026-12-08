"""طابور مهام بسيط فوق قائمة Redis (LPUSH للدفع، BRPOP للسحب = FIFO)."""
from __future__ import annotations

from redis import Redis

QUEUE_KEY = "vision:queue"


class RedisJobQueue:
    """طابور معرّفات مهام؛ تفاصيل كل مهمة محفوظة في :class:`RedisJobStore`."""

    def __init__(self, redis: Redis, key: str = QUEUE_KEY) -> None:
        self._redis = redis
        self._key = key

    @classmethod
    def from_url(cls, url: str, *, key: str = QUEUE_KEY) -> "RedisJobQueue":
        return cls(Redis.from_url(url, decode_responses=True), key=key)

    def push(self, job_id: str) -> None:
        self._redis.lpush(self._key, job_id)

    def pop(self, timeout: int = 5) -> str | None:
        """يسحب أقدم مهمة، أو None بعد ``timeout`` ثانية إن كان الطابور فارغًا."""
        item = self._redis.brpop(self._key, timeout=timeout)
        return item[1] if item else None

    def remove(self, job_id: str) -> None:
        """يزيل مهمة لم تُسحب بعد (مثلًا عند الإلغاء)."""
        self._redis.lrem(self._key, 0, job_id)

    def length(self) -> int:
        return int(self._redis.llen(self._key))
