"""نقطة الدخول — تربط الطبقات في خط أنابيب كامل لكل كاميرا.

المسار: كاميرا RTSP → كشف + تتبّع → مقاييس → تنبيهات إصابات → LiveState → API.
المكوّنات الثقيلة (نماذج الرؤية) تُبنى داخل main() فقط، فيبقى الموديول قابلاً
للاستيراد دون تبعيات ثقيلة.
"""
from __future__ import annotations

import logging
import threading
import time

from src.common.config import load_config, setup_logging
from src.dashboard.state import LiveState

logger = logging.getLogger(__name__)


def _build_pipeline(camera_config: dict, config: dict, state: LiveState):
    """بناء Pipeline لكاميرا واحدة بمكوّناتها الحقيقية."""
    from src.analytics import (
        MatchEventAnalyzer,
        PerformanceAnalyzer,
        RunningCalibration,
    )
    from src.injury import InjuryRiskAssessor
    from src.pipeline import Pipeline
    from src.vision import (
        BallDetector,
        BallTracker,
        CameraMotionEstimator,
        PlayerDetector,
        PlayerTracker,
        TeamClassifier,
    )

    vision_cfg = config.get("vision", {})
    analytics_cfg = config.get("analytics", {})
    injury_cfg = config.get("injury", {})
    sprint_speed = float(injury_cfg.get("sprint_speed_mps", 7.0))
    ppm = float(camera_config.get("pixels_per_meter", 30) or 30)

    return Pipeline(
        detector=PlayerDetector(vision_cfg),
        tracker=PlayerTracker(),
        analyzer=PerformanceAnalyzer(
            pixels_per_meter=ppm,
            analytics_config=analytics_cfg,
            sprint_speed_mps=sprint_speed,
        ),
        assessor=InjuryRiskAssessor(injury_cfg, sprint_speed_mps=sprint_speed),
        state=state,
        # الكرة والأحداث المتقدّمة (تمرير/مراوغة/التحام/استعادة/قفز/رأسية)
        ball_detector=BallDetector(vision_cfg),
        ball_tracker=BallTracker(),
        event_analyzer=MatchEventAnalyzer(pixels_per_meter=ppm),
        team_classifier=TeamClassifier(),
        # تعويض حركة الكاميرا: يفعَّل لأي مصدر متحرّك (بثّ/هاتف) افتراضياً
        motion_estimator=(
            CameraMotionEstimator()
            if config.get("vision", {}).get("compensate_camera_motion", True)
            else None
        ),
        # معايرة تلقائية بطول اللاعب (متر حقيقي بلا معايرة يدوية)
        calibration=(
            RunningCalibration()
            if config.get("analytics", {}).get("auto_calibrate", True)
            else None
        ),
        possession_max_distance_px=float(
            analytics_cfg.get("possession_max_distance_px", 80.0)
        ),
    )


def _run_camera(camera_config: dict, config: dict, state: LiveState) -> None:
    """حلقة معالجة كاميرا واحدة: يفتح البثّ ويمرّر كل إطار عبر الـ Pipeline."""
    from src.capture import RTSPCapture

    camera_id = str(camera_config.get("id", "unknown"))
    pipeline = _build_pipeline(camera_config, config, state)
    started_at = time.time()
    try:
        with RTSPCapture(camera_config) as capture:
            for frame in capture.frames():
                pipeline.process_frame(frame)
    except Exception:  # noqa: BLE001 — نسجّل ونُنهي الجلسة بأمان
        logger.exception("توقّفت معالجة الكاميرا %s", camera_id)
    finally:
        pipeline.finalize(camera_id, started_at, time.time())


def main() -> None:
    config = load_config()
    setup_logging(config.get("logging", {}).get("level", "INFO"))
    logger.info("Academy Vision — بدء التشغيل")

    cameras = config.get("cameras", [])
    logger.info("عدد الكاميرات المهيّأة: %d", len(cameras))
    if not cameras:
        logger.warning("لا كاميرات في الإعدادات — لا شيء لمعالجته.")
        return

    state = LiveState()

    # خيط معالجة لكل كاميرا، وخادم الـ API في الخيط الرئيسي.
    workers = [
        threading.Thread(
            target=_run_camera, args=(cam, config, state), daemon=True
        )
        for cam in cameras
    ]
    for w in workers:
        w.start()

    dashboard_cfg = config.get("dashboard", {})
    try:
        import uvicorn

        from src.dashboard import create_app

        uvicorn.run(
            create_app(state),
            host=dashboard_cfg.get("host", "0.0.0.0"),
            port=int(dashboard_cfg.get("port", 8000)),
        )
    except ImportError:
        logger.warning("uvicorn/fastapi غير مثبّتة — تشغيل المعالجة دون API.")
        for w in workers:
            w.join()


if __name__ == "__main__":
    main()
