"""طبقة لوحة التحكم — واجهة FastAPI لتقديم التنبيهات اللحظية وتقرير الجلسة.

استيراد fastapi كسول داخل ``create_app`` حتى يبقى الموديول قابلاً للاستيراد
(وللاختبار) دون تثبيت fastapi. المعالجة تحدّث LiveState، والـ API يقرأه فقط.
"""
from __future__ import annotations

import logging

from src.dashboard.state import LiveState

logger = logging.getLogger(__name__)


def create_app(state: LiveState):
    """إنشاء تطبيق FastAPI يقرأ من ``state``. يتطلّب تثبيت fastapi.

    النقاط:
      GET /health          فحص حياة الخدمة.
      GET /alerts          أحدث تنبيهات الإصابات للعرض اللحظي.
      GET /session/report  آخر تقرير جلسة (مقاييس اللاعبين + التنبيهات).
    """
    from fastapi import FastAPI  # استيراد كسول: فقط عند تشغيل الخادم فعلاً

    app = FastAPI(title="Academy Vision", description="تحليل أداء كرة القدم")

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok"}

    @app.get("/alerts")
    def alerts() -> dict:
        return {"alerts": state.recent_alerts()}

    @app.get("/session/report")
    def session_report() -> dict:
        report = state.latest_report()
        if report is None:
            return {"detail": "لا يوجد تقرير جلسة بعد."}
        return report

    logger.info("تم إنشاء تطبيق API")
    return app
