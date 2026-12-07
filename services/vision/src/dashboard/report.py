"""طبقة لوحة التحكم — بناء SessionReport وتسلسله إلى dict قابل للإرسال JSON.

تستهلك مخرجات التحليل (metrics: {track_id: metrics}) والإصابات (alerts: list)
وتنتج كائن `SessionReport` (src.common.types) وتمثيلاً قاموسياً جاهزاً للـ API.
بايثون خالص بلا تبعيات ثقيلة.
"""
from __future__ import annotations

from src.common.types import SessionReport


class SessionReportBuilder:
    """يبني تقرير جلسة موحّداً من المقاييس والتنبيهات ويحوّله إلى dict."""

    @staticmethod
    def build(
        camera_id: str,
        started_at: float,
        ended_at: float,
        metrics: dict,
        alerts: list,
    ) -> SessionReport:
        """تجميع المقاييس والتنبيهات في كائن SessionReport."""
        return SessionReport(
            camera_id=camera_id,
            started_at=float(started_at),
            ended_at=float(ended_at),
            metrics=metrics or {},
            alerts=alerts or [],
        )

    @staticmethod
    def to_dict(report: SessionReport) -> dict:
        """تمثيل قاموسي للتقرير — كل الحقول أنواع بدائية جاهزة لـ JSON.

        مفاتيح المقاييس (track_id أعداد صحيحة) تُحوَّل إلى نصوص لتوافق JSON.
        """
        return {
            "camera_id": report.camera_id,
            "started_at": report.started_at,
            "ended_at": report.ended_at,
            "duration_seconds": round(report.ended_at - report.started_at, 3),
            "players": {str(tid): m for tid, m in report.metrics.items()},
            "alerts": list(report.alerts),
            "player_count": len(report.metrics),
            "alert_count": len(report.alerts),
        }
