"""طابور مهام الرؤية عبر Redis.

يُستخدم عندما تُشغَّل خدمة الرؤية وعامل التحليل كعمليتين منفصلتين
(``REDIS_URL`` مضبوط). بدونه يبقى التنفيذ داخل خدمة FastAPI كما هو.
"""
from src.queue.queue import RedisJobQueue
from src.queue.store import JobStoreProtocol, RedisJobStore
from src.queue.worker import VisionWorker

__all__ = [
    "JobStoreProtocol",
    "RedisJobQueue",
    "RedisJobStore",
    "VisionWorker",
]
