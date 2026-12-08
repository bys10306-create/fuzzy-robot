"""أداة فحص فيديو — أعطها مسار أي فيديو (ملف/هاتف/رابط) فتُخرِج تقرير التقييم.

الاستخدام (سطر أوامر):
    python analyze_video.py <مسار_الفيديو> [خيارات]

أمثلة:
    python analyze_video.py data/soccer.mp4
    python analyze_video.py "C:/Users/me/Videos/match.mov" --stride 3 --max-frames 60
    python analyze_video.py clip.mp4 --model m --output report.json
    python analyze_video.py rtsp://user:pass@192.168.1.50:554/stream   # بثّ مباشر

للواجهة الرسومية استعمل: python gui.py (تستدعي analyze() أدناه).

تشغّل الأداة خط الأنابيب الكامل: كشف لاعبين + وضعية + كرة → تعويض حركة الكاميرا →
تتبّع → معايرة تلقائية → سرعة/مسافة/تمرير/مراوغة/قفز/راسيات/تسديد → تصنيف فِرَق →
تنبيهات إصابات، ثم تطبع تقريراً عربياً وتحفظ JSON اختيارياً.
"""
from __future__ import annotations

import argparse
import json
import time
from types import SimpleNamespace
from typing import Callable

import cv2

from src.analytics import (
    MatchEventAnalyzer,
    PerformanceAnalyzer,
    PitchCalibration,
    RunningCalibration,
)
from src.common.config import setup_logging
from src.common.types import Frame
from src.dashboard.report import SessionReportBuilder
from src.dashboard.state import LiveState
from src.injury import InjuryRiskAssessor
from src.pipeline import Pipeline
from src.vision import (
    BallDetector,
    BallTracker,
    CameraMotionEstimator,
    JerseyNumberReader,
    PlayerDetector,
    PlayerTracker,
    TeamClassifier,
)

# القيم الافتراضية المشتركة بين الـCLI والواجهة الرسومية
DEFAULTS = dict(
    max_frames=60, stride=3, start=0, model="n", device="cpu",
    conf=0.35, ppm=30.0, min_players=3, no_motion=False,
    pitch_calibration=None, jersey_ocr=False,
)


def _params(**overrides) -> SimpleNamespace:
    """بناء كائن خيارات موحّد من القيم الافتراضية + أي تجاوزات."""
    return SimpleNamespace(**{**DEFAULTS, **overrides})


def build_pipeline(p: SimpleNamespace) -> Pipeline:
    """بناء خط أنابيب كامل بمكوّنات حقيقية حسب الخيارات p."""
    vision_cfg = {
        "detector_model": f"yolov8{p.model}.pt",
        "pose_model": f"yolov8{p.model}-pose.pt",
        "device": p.device,
        "confidence": p.conf,
    }
    ppm = float(p.ppm)  # مقياس احتياطي؛ المعايرة التلقائية تتجاوزه عند توفّرها
    pitch_calibration = getattr(p, "pitch_calibration", None)
    return Pipeline(
        detector=PlayerDetector(vision_cfg),
        tracker=PlayerTracker(max_distance=120, max_age=30),
        analyzer=PerformanceAnalyzer(pixels_per_meter=ppm,
                                     analytics_config={"smoothing_window": 3},
                                     pitch_calibration=pitch_calibration),
        assessor=InjuryRiskAssessor({"knee_valgus_deg": 15,
                                     "high_load_sprints_per_min": 4},
                                    sprint_speed_mps=7.0),
        state=LiveState(),
        ball_detector=BallDetector(vision_cfg),
        ball_tracker=BallTracker(),
        event_analyzer=MatchEventAnalyzer(pixels_per_meter=ppm),
        team_classifier=TeamClassifier(),
        motion_estimator=None if p.no_motion else CameraMotionEstimator(),
        calibration=RunningCalibration(min_players=p.min_players)
        if pitch_calibration is None
        else None,
        jersey_reader=JerseyNumberReader()
        if getattr(p, "jersey_ocr", False)
        else None,
        possession_max_distance_px=90.0,
        min_track_detections=3,   # يسقط الأشباح العابرة من التقرير
        analyze_every=10,
    )


def analyze(p: SimpleNamespace, progress_cb: Callable[[str], None] | None = None) -> dict:
    """قراءة الفيديو، تمرير إطاراته عبر الخط، وإرجاع تقرير الجلسة كـ dict.

    progress_cb: دالة اختيارية تُستدعى برسائل تقدّم نصية (لعرضها في واجهة/طرفية).
    التقرير المُرجَع يتضمّن مفتاح "_ppm" بقيمة المعايرة التلقائية (أو None).
    """
    def emit(msg: str) -> None:
        if progress_cb:
            progress_cb(msg)

    cap = cv2.VideoCapture(p.video)
    if not cap.isOpened():
        raise RuntimeError(f"تعذّر فتح الفيديو: {p.video}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    if p.start:
        cap.set(cv2.CAP_PROP_POS_FRAMES, p.start)

    pipe = build_pipeline(p)
    src_idx = p.start
    proc = 0
    last_ts = 0.0
    t0 = time.time()
    emit(f"يفحص: {p.video} (fps={fps:.0f}, stride={p.stride}, حد أقصى={p.max_frames})")

    while proc < p.max_frames:
        ok, img = cap.read()
        if not ok:
            break
        if src_idx % p.stride == 0:
            ts = src_idx / fps
            pipe.process_frame(Frame(camera_id="video", frame_index=proc,
                                     timestamp=ts, image=img))
            last_ts = ts
            proc += 1
            if proc % 5 == 0:
                emit(f"...عولج {proc}/{p.max_frames} إطاراً (زمن الفيديو {ts:.1f}s)")
        src_idx += 1
    cap.release()

    report = pipe.finalize("video", 0.0, last_ts)
    ppm_now = pipe.calibration.current() if pipe.calibration else None
    pitch_calibration = getattr(p, "pitch_calibration", None)
    if pitch_calibration is not None:
        ppm_now = pitch_calibration.representative_pixels_per_meter()
        method = "homography"
    else:
        method = "player_height" if ppm_now else "fallback"
    elapsed = time.time() - t0
    emit(f"انتهى: {proc} إطاراً ({last_ts:.1f}s) في {elapsed:.0f}s | "
         f"معايرة: {method}")

    out = SessionReportBuilder.to_dict(report)
    out["_ppm"] = ppm_now
    out["_calibration_method"] = method
    return out


def print_report(rep: dict) -> None:
    """طباعة تقرير عربي مقروء لكل لاعب + تنبيهات الإصابات (للـCLI)."""
    print("\n" + "=" * 64)
    print(f"تقرير التقييم — {rep['player_count']} لاعب، {rep['alert_count']} تنبيه")
    print("=" * 64)
    for tid, m in rep["players"].items():
        print(f"\n▪ لاعب #{tid} (فريق {m.get('team') or '?'})")
        print(f"    السرعة: متوسط {m['avg_speed_mps']:.1f} | أقصى {m['max_speed_mps']:.1f} m/s"
              f" | مسافة {m['total_distance_m']:.1f}m | سبرنت {m['sprint_count']}")
        print(f"    الحيازة {m['possession_pct']:.0f}% | تمرير {m['passes']} | مراوغة {m['dribbles']}"
              f" | التحام {m['challenges_won']} | استعادة {m['recoveries']}")
        print(f"    قفز {m['jumps']} | راسيات {m['headers']} | تسديد {m['shots']}"
              f" (أقصى سرعة كرة {m['max_shot_speed_mps']:.1f} m/s)")
    if rep["alerts"]:
        print("\n" + "-" * 64)
        print("تنبيهات الإصابات (إنذار مبكر مساعِد — ليس تشخيصاً طبياً):")
        for a in rep["alerts"]:
            print(f"  ⚠ لاعب #{a['track_id']} [{a['type']}]: {a['message']}")


def main() -> None:
    ap = argparse.ArgumentParser(description="فحص فيديو كرة قدم وإخراج تقرير تقييم")
    ap.add_argument("video", help="مسار الفيديو (ملف/رابط RTSP/فهرس كاميرا)")
    ap.add_argument("--max-frames", type=int, default=DEFAULTS["max_frames"])
    ap.add_argument("--stride", type=int, default=DEFAULTS["stride"])
    ap.add_argument("--start", type=int, default=DEFAULTS["start"])
    ap.add_argument("--model", default=DEFAULTS["model"], choices=["n", "s", "m", "l"])
    ap.add_argument("--device", default=DEFAULTS["device"])
    ap.add_argument("--conf", type=float, default=DEFAULTS["conf"])
    ap.add_argument("--ppm", type=float, default=DEFAULTS["ppm"])
    ap.add_argument("--min-players", type=int, default=DEFAULTS["min_players"])
    ap.add_argument("--no-motion", action="store_true")
    ap.add_argument(
        "--calibration",
        help="ملف JSON لمعايرة الملعب: {\"pointsPx\": [[x,y],...4], \"pitchLengthM\": 105, \"pitchWidthM\": 68}",
    )
    ap.add_argument(
        "--jersey-ocr",
        action="store_true",
        help="قراءة أرقام القمصان بالـOCR (أبطأ؛ يحتاج rapidocr-onnxruntime)",
    )
    ap.add_argument("--output", help="مسار حفظ التقرير JSON (اختياري)")
    a = ap.parse_args()

    pitch_calibration = None
    if a.calibration:
        with open(a.calibration, encoding="utf-8") as f:
            data = json.load(f)
        pitch_calibration = PitchCalibration.from_corners(
            [tuple(point) for point in data["pointsPx"]],
            pitch_length_m=float(data.get("pitchLengthM", 105.0)),
            pitch_width_m=float(data.get("pitchWidthM", 68.0)),
        )

    setup_logging("WARNING")
    p = _params(video=a.video, max_frames=a.max_frames, stride=a.stride, start=a.start,
                model=a.model, device=a.device, conf=a.conf, ppm=a.ppm,
                min_players=a.min_players, no_motion=a.no_motion,
                pitch_calibration=pitch_calibration, jersey_ocr=a.jersey_ocr)
    rep = analyze(p, progress_cb=print)
    print_report(rep)

    if a.output:
        with open(a.output, "w", encoding="utf-8") as f:
            json.dump(rep, f, ensure_ascii=False, indent=2, default=str)
        print(f"\nحُفظ التقرير في: {a.output}")


if __name__ == "__main__":
    main()
