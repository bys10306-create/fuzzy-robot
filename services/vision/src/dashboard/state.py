"""حالة مشتركة بين خط المعالجة و API — أحدث التنبيهات وآخر تقرير جلسة.

تكتبها طبقة المعالجة (Pipeline) وتقرأها نقاط الـ API، لذا كل الوصول محمي
بقفل بسيط ليأمن عند تشغيل المعالجة في خيط منفصل عن خادم الويب.
"""
from __future__ import annotations

import threading
from collections import deque


class LiveState:
    """مخزن ذاكرة للتنبيهات اللحظية وآخر تقرير جلسة (آمن عبر الخيوط)."""

    def __init__(self, max_alerts: int = 200) -> None:
        # نحتفظ بآخر max_alerts تنبيهاً فقط لتفادي نموّ الذاكرة بلا حدّ
        self._alerts: deque[dict] = deque(maxlen=max_alerts)
        self._latest_report: dict | None = None
        self._lock = threading.Lock()

    def push_alerts(self, alerts: list[dict]) -> None:
        """إضافة تنبيهات جديدة إلى الطابور اللحظي."""
        if not alerts:
            return
        with self._lock:
            self._alerts.extend(alerts)

    def recent_alerts(self) -> list[dict]:
        """نسخة من التنبيهات الحديثة (الأحدث آخراً)."""
        with self._lock:
            return list(self._alerts)

    def set_report(self, report_dict: dict) -> None:
        """تعيين آخر تقرير جلسة (كـ dict جاهز للـ API)."""
        with self._lock:
            self._latest_report = report_dict

    def latest_report(self) -> dict | None:
        """آخر تقرير جلسة إن وُجد."""
        with self._lock:
            return self._latest_report
