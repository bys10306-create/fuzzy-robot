"""اختبارات طبقة الالتقاط دون كاميرا حقيقية.

نحقن مصانع VideoCapture وهمية (fakes) بدل cv2، فلا حاجة لتثبيت opencv.
"""
from __future__ import annotations

import pytest

from src.capture.rtsp_capture import CaptureManager, RTSPCapture
from src.common.types import Frame


class FakeVideoCapture:
    """بديل خفيف لـ cv2.VideoCapture: يعطي عدداً محدداً من الإطارات ثم يفشل."""

    def __init__(self, source, n_frames=3, opened=True, fail_forever=False):
        self.source = source
        self._remaining = n_frames
        self._opened = opened
        self._fail_forever = fail_forever
        self.released = False

    def isOpened(self):
        return self._opened

    def read(self):
        if self._fail_forever or self._remaining <= 0:
            return False, None
        self._remaining -= 1
        # صورة وهمية (لا نحتاج numpy): مجرد كائن نميّزه
        return True, ["pixel"]

    def release(self):
        self.released = True


CAM = {"id": "cam-1", "rtsp_url": "rtsp://x/y", "fps": 25}


def test_frames_produced_are_frame_objects():
    # max_reconnects=0: عند نفاد الإطارات يتوقّف المولّد دون محاولة إعادة اتصال
    cap = RTSPCapture(
        CAM,
        video_capture_factory=lambda src: FakeVideoCapture(src, n_frames=3),
        max_reconnects=0,
    )
    frames = list(cap.frames())

    assert len(frames) == 3
    assert all(isinstance(f, Frame) for f in frames)
    # فهرس تصاعدي صحيح
    assert [f.frame_index for f in frames] == [0, 1, 2]
    # camera_id صحيح والصورة مُمرَّرة كما هي
    assert all(f.camera_id == "cam-1" for f in frames)
    assert frames[0].image == ["pixel"]


def test_timestamp_is_set(monkeypatch):
    monkeypatch.setattr("src.capture.rtsp_capture.time.time", lambda: 1234.5)
    cap = RTSPCapture(CAM, video_capture_factory=lambda src: FakeVideoCapture(src, n_frames=1))
    frame = next(cap.frames())
    assert frame.timestamp == 1234.5


def test_reconnect_then_recover(monkeypatch):
    """أول التقاط يفشل فوراً، وإعادة الاتصال تعطي مصدراً يعمل."""
    # لا ننتظر فعلياً أثناء backoff
    monkeypatch.setattr("src.capture.rtsp_capture.time.sleep", lambda s: None)

    calls = {"n": 0}

    def factory(src):
        calls["n"] += 1
        if calls["n"] == 1:
            return FakeVideoCapture(src, fail_forever=True)  # ينقطع فوراً
        if calls["n"] == 2:
            return FakeVideoCapture(src, n_frames=2)  # يعمل بعد إعادة الاتصال
        return FakeVideoCapture(src, fail_forever=True)  # ثم ينقطع نهائياً

    cap = RTSPCapture(CAM, video_capture_factory=factory, max_reconnects=3)
    frames = list(cap.frames())

    # استُرجعت إطارات الدفعة التي تعافت قبل التوقف النهائي
    assert len(frames) == 2
    assert [f.frame_index for f in frames] == [0, 1]
    assert calls["n"] >= 2  # فتح أول + إعادة اتصال ناجحة على الأقل


def test_reconnect_exhausted_stops(monkeypatch):
    """عند فشل كل المحاولات يتوقّف المولّد دون رمي استثناء."""
    monkeypatch.setattr("src.capture.rtsp_capture.time.sleep", lambda s: None)
    cap = RTSPCapture(
        CAM,
        video_capture_factory=lambda src: FakeVideoCapture(src, fail_forever=True),
        max_reconnects=2,
    )
    frames = list(cap.frames())
    assert frames == []


def test_open_failure_raises():
    cap = RTSPCapture(
        CAM,
        video_capture_factory=lambda src: FakeVideoCapture(src, opened=False),
    )
    with pytest.raises(RuntimeError):
        cap.open()


def test_context_manager_releases():
    fake = FakeVideoCapture("rtsp://x/y", n_frames=1)
    with RTSPCapture(CAM, video_capture_factory=lambda src: fake) as cap:
        assert cap._is_opened(cap._cap)
    assert fake.released is True


def test_capture_manager_builds_all_cameras():
    cams = [
        {"id": "cam-1", "rtsp_url": "rtsp://a", "fps": 25},
        {"id": "cam-2", "rtsp_url": "rtsp://b", "fps": 30},
    ]
    fakes = {}

    def factory(src):
        fakes[src] = FakeVideoCapture(src, n_frames=1)
        return fakes[src]

    with CaptureManager(cams, video_capture_factory=factory) as mgr:
        assert set(mgr.captures) == {"cam-1", "cam-2"}
        assert mgr.get("cam-1").rtsp_url == "rtsp://a"

    # أُغلقت كل الكاميرات عند الخروج
    assert all(f.released for f in fakes.values())
