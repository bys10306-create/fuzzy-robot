"""طبقة لوحة التحكم: بناء SessionReport وتسلسله وتقديمه عبر API."""
from src.dashboard.report import SessionReportBuilder
from src.dashboard.state import LiveState

__all__ = ["SessionReportBuilder", "LiveState", "create_app"]


def create_app(state):
    """اختصار كسول لـ src.dashboard.api.create_app (يؤجّل استيراد fastapi)."""
    from src.dashboard.api import create_app as _create_app

    return _create_app(state)
