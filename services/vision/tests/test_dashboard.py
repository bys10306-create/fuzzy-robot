"""اختبارات طبقة لوحة التحكم: بناء التقرير، الحالة اللحظية، وواجهة API."""
import pytest

from src.common.types import SessionReport
from src.dashboard.report import SessionReportBuilder
from src.dashboard.state import LiveState


def test_report_build_and_to_dict():
    metrics = {1: {"max_speed_mps": 8.2, "sprint_count": 3}}
    alerts = [{"track_id": 1, "type": "high_load", "severity": "warning"}]
    report = SessionReportBuilder.build("cam-1", 100.0, 160.0, metrics, alerts)

    assert isinstance(report, SessionReport)
    d = SessionReportBuilder.to_dict(report)
    assert d["camera_id"] == "cam-1"
    assert d["duration_seconds"] == 60.0
    assert d["player_count"] == 1
    assert d["alert_count"] == 1
    # مفاتيح اللاعبين نصوص لتوافق JSON
    assert "1" in d["players"]
    assert d["players"]["1"]["max_speed_mps"] == 8.2


def test_live_state_alerts_and_report():
    state = LiveState(max_alerts=3)
    state.push_alerts([{"a": 1}, {"a": 2}])
    assert len(state.recent_alerts()) == 2

    # يحترم الحدّ الأقصى (deque maxlen)
    state.push_alerts([{"a": 3}, {"a": 4}])
    recent = state.recent_alerts()
    assert len(recent) == 3
    assert recent[-1] == {"a": 4}

    assert state.latest_report() is None
    state.set_report({"camera_id": "cam-1"})
    assert state.latest_report()["camera_id"] == "cam-1"


def test_push_empty_alerts_is_noop():
    state = LiveState()
    state.push_alerts([])
    assert state.recent_alerts() == []


def test_api_endpoints():
    # يُتخطّى الاختبار بلا فشل إن لم تكن fastapi مثبّتة
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from src.dashboard import create_app

    state = LiveState()
    state.push_alerts([{"track_id": 1, "type": "knee_valgus"}])
    client = TestClient(create_app(state))

    assert client.get("/health").json() == {"status": "ok"}
    body = client.get("/alerts").json()
    assert body["alerts"][0]["type"] == "knee_valgus"
    # لا تقرير بعد
    assert "detail" in client.get("/session/report").json()
