"""طبقة الالتقاط: الاتصال بكاميرات RTSP وإنتاج إطارات موقّتة (Frame).

تنتج هذه الطبقة كائنات `Frame` (src.common.types) حصراً، لتستهلكها طبقة الرؤية لاحقاً.
مصمَّمة للاختبار دون كاميرا حقيقية عبر حقن `video_capture_factory` أو monkeypatch على cv2.
"""
from __future__ import annotations

import logging
import time
from typing import Callable, Iterator

from src.common.types import Frame

logger = logging.getLogger(__name__)


def _mask_credentials(url: str) -> str:
    """إخفاء بيانات الاعتماد (user:pass@) من رابط RTSP قبل إدراجه في أي رسالة/سجلّ.

    نستخدم هذا الرابط "الآمن للعرض" فقط في الاستثناءات والسجلات؛ الاتصال
    الفعلي بالكاميرا يستمرّ باستخدام self.rtsp_url الكامل كما هو.
    """
    if "@" not in url:
        return url
    scheme_sep = url.find("://")
    if scheme_sep == -1:
        return url
    prefix = url[: scheme_sep + 3]
    rest = url[scheme_sep + 3 :]
    creds, _, host_part = rest.partition("@")
    if not host_part:
        return url
    return f"{prefix}***:***@{host_part}"


def _default_video_capture_factory(source: str):
    """المصنع الافتراضي: استيراد كسول لـ cv2 حتى لا يلزم تثبيته للاختبارات."""
    import cv2  # استيراد كسول: يُنفَّذ فقط عند الالتقاط الحقيقي

    return cv2.VideoCapture(source)


class RTSPCapture:
    """التقاط بثّ كاميرا RTSP واحدة وتحويله إلى مولّد كائنات Frame.

    تقبل dict إعدادات الكاميرا مباشرةً (id, rtsp_url, fps)، وتدعم إعادة الاتصال
    التلقائي مع backoff بسيط، وتُستخدَم كـ context manager لإغلاق آمن.
    """

    def __init__(
        self,
        camera_config: dict,
        *,
        max_reconnects: int = 5,
        backoff_base: float = 1.0,
        backoff_max: float = 30.0,
        video_capture_factory: Callable[[str], object] = _default_video_capture_factory,
    ) -> None:
        # إعدادات الكاميرا الأساسية
        self.camera_id: str = str(camera_config.get("id", "unknown"))
        self.rtsp_url: str = camera_config.get("rtsp_url", "")
        self.fps: int = int(camera_config.get("fps", 25) or 25)

        # سياسة إعادة الاتصال
        self.max_reconnects = max_reconnects
        self.backoff_base = backoff_base
        self.backoff_max = backoff_max

        # مصنع VideoCapture قابل للاستبدال (للاختبار/الحقن)
        self._factory = video_capture_factory

        # حالة داخلية
        self._cap: object | None = None
        self._frame_index = 0

    # -- إدارة الاتصال ------------------------------------------------------

    def open(self) -> None:
        """فتح الاتصال بالبثّ. يرمي RuntimeError إن تعذّر الفتح."""
        self._cap = self._factory(self.rtsp_url)
        if not self._is_opened(self._cap):
            self._release()
            raise RuntimeError(
                f"تعذّر فتح البثّ للكاميرا {self.camera_id}: "
                f"{_mask_credentials(self.rtsp_url)}"
            )
        logger.info("فُتح البثّ للكاميرا %s", self.camera_id)

    def close(self) -> None:
        """إغلاق الاتصال بأمان."""
        self._release()

    def _release(self) -> None:
        if self._cap is not None:
            # release متوفّرة على cv2.VideoCapture؛ نحميها للمصانع البسيطة
            release = getattr(self._cap, "release", None)
            if callable(release):
                release()
            self._cap = None

    @staticmethod
    def _is_opened(cap: object | None) -> bool:
        """هل الالتقاط مفتوح؟ نعتمد isOpened إن وُجدت وإلا نعتبره مفتوحاً."""
        if cap is None:
            return False
        is_opened = getattr(cap, "isOpened", None)
        return bool(is_opened()) if callable(is_opened) else True

    def _reconnect(self, attempt: int) -> bool:
        """محاولة إعادة اتصال واحدة (رقمها attempt) مع backoff بسيط. True عند نجاح الفتح.

        ملاحظة: نجاح الفتح لا يضمن وصول إطارات؛ لذا ميزانية المحاولات تُدار في frames()
        وتُصفَّر فقط عند قراءة إطار فعلي، فلا يعلق البثّ الذي يُفتح دون أن يُنتج شيئاً.
        """
        delay = min(self.backoff_base * attempt, self.backoff_max)
        logger.warning(
            "الكاميرا %s: محاولة إعادة اتصال %d/%d بعد %.1fs",
            self.camera_id,
            attempt,
            self.max_reconnects,
            delay,
        )
        time.sleep(delay)
        self._release()
        try:
            self.open()
            return True
        except RuntimeError:
            return False

    # -- context manager ----------------------------------------------------

    def __enter__(self) -> "RTSPCapture":
        self.open()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.close()

    # -- توليد الإطارات -----------------------------------------------------

    def frames(self) -> Iterator[Frame]:
        """مولّد يعطي كائنات Frame من البثّ، مع إعادة اتصال عند الانقطاع."""
        if not self._is_opened(self._cap):
            self.open()

        reconnect_attempts = 0  # عدّاد محاولات إعادة الاتصال منذ آخر إطار ناجح
        while True:
            ok, image = self._cap.read()  # type: ignore[union-attr]
            if not ok:
                # انقطاع/فشل قراءة: نحاول إعادة الاتصال ضمن ميزانية محدودة.
                # نحتسب المحاولة حتى لو فُتح البثّ لكنه لم يُنتج إطاراً، تفادياً لحلقة لا نهائية.
                reconnect_attempts += 1
                if reconnect_attempts > self.max_reconnects:
                    logger.error(
                        "الكاميرا %s: فشلت كل محاولات إعادة الاتصال (%d)",
                        self.camera_id,
                        self.max_reconnects,
                    )
                    break
                self._reconnect(reconnect_attempts)
                continue

            reconnect_attempts = 0  # إطار ناجح: نصفّر الميزانية
            frame = Frame(
                camera_id=self.camera_id,
                frame_index=self._frame_index,
                timestamp=time.time(),
                image=image,
            )
            self._frame_index += 1
            yield frame


class CaptureManager:
    """يدير عدة كاميرات انطلاقاً من قائمة الإعدادات (config['cameras'])."""

    def __init__(
        self,
        cameras_config: list[dict],
        *,
        video_capture_factory: Callable[[str], object] = _default_video_capture_factory,
        **capture_kwargs,
    ) -> None:
        # ننشئ RTSPCapture لكل كاميرا مع تمرير مصنع الالتقاط وخيارات إعادة الاتصال
        self.captures: dict[str, RTSPCapture] = {}
        for cam in cameras_config:
            capture = RTSPCapture(
                cam,
                video_capture_factory=video_capture_factory,
                **capture_kwargs,
            )
            self.captures[capture.camera_id] = capture
        logger.info("CaptureManager: تهيئة %d كاميرا", len(self.captures))

    def get(self, camera_id: str) -> RTSPCapture:
        """إرجاع ملتقط كاميرا بمعرّفها."""
        return self.captures[camera_id]

    def open_all(self) -> None:
        """فتح كل الكاميرات.

        إن فشل فتح كاميرا في المنتصف، نُغلق كل الكاميرات التي فُتحت بنجاح
        قبل رفع الاستثناء الأصلي — تفادياً لتسريب موارد (اتصالات/سوكِت)
        متروكة مفتوحة لكاميرات لن يُستخدَم أيّ منها بعد فشل الدفعة.
        """
        opened: list[RTSPCapture] = []
        try:
            for capture in self.captures.values():
                capture.open()
                opened.append(capture)
        except Exception:
            for capture in opened:
                capture.close()
            raise

    def close_all(self) -> None:
        """إغلاق كل الكاميرات بأمان."""
        for capture in self.captures.values():
            capture.close()

    def __enter__(self) -> "CaptureManager":
        self.open_all()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.close_all()
