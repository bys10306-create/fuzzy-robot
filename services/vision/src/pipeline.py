"""خط الأنابيب — يربط طبقات النظام في تدفّق واحد لكل كاميرا.

Frame → detector.detect (+ كشف الكرة) → tracker.update → (دورياً) analyzer +
assessor → تحديث LiveState بالتنبيهات اللحظية، وبناء تقرير الجلسة عند الإنهاء
(يشمل مقاييس الأحداث المتقدّمة: تمرير/مراوغة/التحام/استعادة/قفز/رأسية).

كل المكوّنات الثقيلة تُحقن من الخارج، فيبقى الـ Pipeline نفسه قابلاً للاختبار
بمكوّنات وهمية بلا تبعيات. مكوّنات الكرة/الأحداث اختيارية (قد تُترك None).
"""
from __future__ import annotations

import logging

from src.common.types import (
    BallDetection,
    BBox,
    BallTrack,
    Detection,
    Frame,
    Keypoint,
    PlayerTrack,
    SessionReport,
)
from src.dashboard.report import SessionReportBuilder
from src.dashboard.state import LiveState
from src.vision.camera_motion import apply_affine
from src.vision.possession import assign_possession
from src.vision.team_classifier import sample_jersey_color

logger = logging.getLogger(__name__)


class Pipeline:
    """يمرّر إطارات كاميرا واحدة عبر الطبقات ويجمّع النتائج.

    ``analyze_every``: نحلّل ونقيّم المخاطر كل N إطاراً (لا كل إطار) لتخفيف
    الحمل الحسابي مع إبقاء التنبيهات اللحظية متجاوبة بما يكفي.

    مكوّنات الكرة والأحداث (``ball_detector``/``ball_tracker``/``event_analyzer``)
    اختيارية: عند توفّرها يُحسَب خط الحيازة والمقاييس الستّة وتُدمَج في تقرير
    الجلسة؛ عند غيابها يعمل الخط بالمقاييس الأساسية فقط (توافق خلفي).
    """

    def __init__(
        self,
        detector,
        tracker,
        analyzer,
        assessor,
        state: LiveState,
        *,
        ball_detector=None,
        ball_tracker=None,
        event_analyzer=None,
        team_classifier=None,
        motion_estimator=None,
        calibration=None,
        jersey_reader=None,
        jersey_ocr_every: int = 10,
        jersey_ocr_min_height: float = 48.0,
        jersey_ocr_max_players: int = 6,
        possession_max_distance_px: float = 80.0,
        min_track_detections: int = 1,
        report_builder: type[SessionReportBuilder] = SessionReportBuilder,
        analyze_every: int = 15,
    ) -> None:
        self.detector = detector
        self.tracker = tracker
        self.analyzer = analyzer
        self.assessor = assessor
        self.state = state

        # مكوّنات الكرة/الأحداث/الفِرَق الاختيارية
        self.ball_detector = ball_detector
        self.ball_tracker = ball_tracker
        self.event_analyzer = event_analyzer
        self.team_classifier = team_classifier
        # مقدّر حركة الكاميرا: يثبّت الإحداثيات على الملعب قبل التتبّع/التحليل
        self.motion_estimator = motion_estimator
        # معايرة تلقائية بطول اللاعب: تعطي pixels_per_meter حيّاً لأي مصدر
        self.calibration = calibration
        # قارئ أرقام القمصان (OCR اختياري): يجمع أصواتًا لكل مسار
        self.jersey_reader = jersey_reader
        self.jersey_ocr_every = max(1, int(jersey_ocr_every))
        self.jersey_ocr_min_height = float(jersey_ocr_min_height)
        self.jersey_ocr_max_players = max(1, int(jersey_ocr_max_players))
        self.possession_max_distance_px = possession_max_distance_px
        # أدنى عدد كشوفات ليُدرَج المسار في التقرير — يسقط الأشباح العابرة
        # (كشف/كشفان لا يمثّلان لاعباً حقيقياً) التي تنتجها كاميرا متحرّكة.
        self.min_track_detections = max(1, int(min_track_detections))

        self.report_builder = report_builder
        self.analyze_every = max(1, int(analyze_every))

        self._frame_count = 0
        self._last_tracks: list[PlayerTrack] = []
        self._ball_track: BallTrack = BallTrack()
        # تراكم لوني لكل لاعب: track_id -> [مجموع B, مجموع G, مجموع R, عدد العيّنات]
        self._color_acc: dict[int, list[float]] = {}

    def process_frame(self, frame: Frame) -> list[PlayerTrack]:
        """معالجة إطار واحد: كشف لاعبين (+كرة) → تتبّع → (دورياً) تحليل وتقييم."""
        detections = self.detector.detect(frame)

        # معايرة تلقائية: نقدّر pixels_per_meter من طول اللاعبين في الإحداثيات
        # الأصلية (قبل التثبيت) — فطول الصندوق يعكس المقياس الحقيقي للصورة.
        ppm = None
        if self.calibration is not None:
            ppm = self.calibration.update(detections)
        # بوّابة الكرة يجب أن تعمل دائماً: نستعمل المعايرة الحيّة إن توفّرت،
        # وإلا نسقط للـppm الاحتياطي (مقياس المحلّل) فلا تنجو قفزة مستحيلة.
        if self.ball_tracker is not None:
            gate_ppm = ppm if ppm is not None else getattr(
                self.analyzer, "pixels_per_meter", None
            )
            self.ball_tracker.set_max_speed_from_ppm(gate_ppm)

        # تعويض حركة الكاميرا: نحوّل كل الإحداثيات إلى الإطار المرجعي (الملعب)
        # قبل التتبّع/التحليل، فتُقاس حركة اللاعبين نسبةً للملعب لا للإطار المتحرّك.
        transform = None
        if self.motion_estimator is not None and frame.image is not None:
            transform = self.motion_estimator.update(frame.image)
            detections = [self._stabilize_detection(d, transform) for d in detections]

        tracks = self.tracker.update(detections, frame.timestamp)
        self._last_tracks = tracks

        # كشف الكرة وتتبّعها إن توفّرت مكوّناتها
        if self.ball_detector is not None and self.ball_tracker is not None:
            ball_detection = self.ball_detector.detect(frame)
            if ball_detection is not None and transform is not None:
                ball_detection = self._stabilize_ball(ball_detection, transform)
            self._ball_track = self.ball_tracker.update(ball_detection, frame.timestamp)

        # تجميع لون الزيّ لكل لاعب (لتصنيف الفريق عند الإنهاء)
        self._accumulate_colors(frame, tracks, transform)

        # قراءة أرقام القمصان دوريًا (OCR مكلف: كل N إطار ولعدد محدود من اللاعبين)
        if (
            self.jersey_reader is not None
            and frame.image is not None
            and self._frame_count % self.jersey_ocr_every == 0
        ):
            self._read_jerseys(frame, tracks, transform)

        self._frame_count += 1

        # التحليل والتقييم دورياً لتخفيف الحمل، مع بثّ التنبيهات اللحظية.
        if self._frame_count % self.analyze_every == 0:
            metrics = self.analyzer.analyze_all(tracks)
            alerts = self.assessor.assess_all(tracks, metrics)
            self.state.push_alerts(alerts)

        return tracks

    @staticmethod
    def _stabilized_bbox(bbox: BBox, transform) -> BBox:
        """تحويل صندوق إلى الإطار المرجعي: يُنقَل مركزه ويُقاس حجمه بعامل تكبير
        التحويل، فيبقى ترتيب الإحداثيات سليماً حتى مع الدوران."""
        cx, cy = apply_affine(bbox.center, transform)
        a11, a12, _tx, a21, a22, _ty = transform
        scale = abs(a11 * a22 - a12 * a21) ** 0.5 or 1.0
        half_w = (bbox.x2 - bbox.x1) * scale / 2.0
        half_h = (bbox.y2 - bbox.y1) * scale / 2.0
        return BBox(cx - half_w, cy - half_h, cx + half_w, cy + half_h)

    def _stabilize_detection(self, det: Detection, transform) -> Detection:
        """تثبيت لاعب مكتشَف: صندوقه ومفاصله في إحداثيات الملعب المرجعية."""
        keypoints = [
            Keypoint(*apply_affine((kp.x, kp.y), transform), confidence=kp.confidence)
            for kp in det.keypoints
        ]
        return Detection(
            bbox=self._stabilized_bbox(det.bbox, transform),
            confidence=det.confidence,
            keypoints=keypoints,
        )

    def _stabilize_ball(self, ball: BallDetection, transform) -> BallDetection:
        """تثبيت الكرة المكتشَفة في إحداثيات الملعب المرجعية."""
        return BallDetection(
            bbox=self._stabilized_bbox(ball.bbox, transform),
            confidence=ball.confidence,
        )

    def _accumulate_colors(self, frame: Frame, tracks: list[PlayerTrack], transform=None) -> None:
        """أخذ عيّنة لون زيّ كل لاعب من الإطار الحالي وتجميعها لتصنيف الفريق.

        مهم: مع تعويض حركة الكاميرا تكون صناديق الكشوفات في الإحداثيات المرجعية،
        فنعيدها إلى إحداثيات الصورة الحالية (عبر عكس التحويل) قبل أخذ العيّنة اللونية.
        يتخطّى بأمان إن غاب مصنّف الفِرَق أو صورة الإطار (كما في الاختبارات).
        """
        if self.team_classifier is None or frame.image is None:
            return
        inverse = None
        if transform is not None:
            from src.vision.camera_motion import invert_affine
            try:
                inverse = invert_affine(transform)
            except ValueError:
                inverse = None
        for track in tracks:
            if not track.detections:
                continue
            bbox = track.detections[-1].bbox
            if inverse is not None:
                bbox = self._stabilized_bbox(bbox, inverse)  # مرجعي → صورة حالية
            color = sample_jersey_color(frame.image, bbox)
            acc = self._color_acc.setdefault(track.track_id, [0.0, 0.0, 0.0, 0.0])
            acc[0] += color[0]
            acc[1] += color[1]
            acc[2] += color[2]
            acc[3] += 1

    def _read_jerseys(
        self,
        frame: Frame,
        tracks: list[PlayerTrack],
        transform=None,
    ) -> None:
        """عينات OCR لمنطقة قميص اللاعبين (بحد أقصى لكل إطار لتقييد التكلفة).

        مثل أخذ العيّنة اللونية: صناديق الكشوفات قد تكون في الإحداثيات المرجعية
        بعد تعويض حركة الكاميرا، فنعيدها لإحداثيات الصورة الحالية قبل القصّ.
        """
        inverse = None
        if transform is not None:
            from src.vision.camera_motion import invert_affine

            try:
                inverse = invert_affine(transform)
            except ValueError:
                inverse = None

        sampled = 0
        for track in tracks:
            if sampled >= self.jersey_ocr_max_players or not track.detections:
                break
            bbox = track.detections[-1].bbox
            if inverse is not None:
                bbox = self._stabilized_bbox(bbox, inverse)
            if (bbox.y2 - bbox.y1) < self.jersey_ocr_min_height:
                continue
            readings = self.jersey_reader.read_frame(frame.image, bbox)
            self.jersey_reader.add_votes(track.track_id, readings)
            sampled += 1

    def _averaged_colors(self) -> dict[int, tuple[float, float, float]]:
        """متوسّط اللون المتراكم لكل لاعب (يُدخَل إلى مصنّف الفِرَق)."""
        colors: dict[int, tuple[float, float, float]] = {}
        for tid, acc in self._color_acc.items():
            if acc[3] > 0:
                colors[tid] = (acc[0] / acc[3], acc[1] / acc[3], acc[2] / acc[3])
        return colors

    def finalize(
        self,
        camera_id: str,
        started_at: float,
        ended_at: float,
    ) -> SessionReport:
        """بناء تقرير الجلسة من آخر مسارات (مع مقاييس الأحداث) وتحديث الحالة."""
        # اعتماد المعايرة التلقائية الحيّة (إن توفّرت) بدل الثابت التخميني،
        # فتصبح السرعات/المسافات/سرعة الكرة بالمتر الحقيقي على أي مصدر.
        if self.calibration is not None:
            ppm = self.calibration.current()
            if ppm is not None:
                self.analyzer.pixels_per_meter = ppm
                if self.event_analyzer is not None:
                    self.event_analyzer.pixels_per_meter = ppm
                logger.info("المعايرة التلقائية: pixels_per_meter=%.1f", ppm)

        # تصفية الأشباح العابرة: مسارات بأقلّ من الحدّ الأدنى من الكشوفات لا
        # تمثّل لاعباً حقيقياً (وميض كشف على كاميرا متحرّكة) فتُستبعَد من التقرير.
        tracks = [
            t for t in self._last_tracks
            if len(t.detections) >= self.min_track_detections
        ]

        metrics = self.analyzer.analyze_all(tracks)

        # دمج المقاييس الستّة المتقدّمة إن توفّر محلّل الأحداث ومسار الكرة
        if self.event_analyzer is not None:
            timeline = assign_possession(
                tracks,
                self._ball_track,
                max_distance_px=self.possession_max_distance_px,
            )

            # تصنيف الفِرَق بلون الزيّ (يرقّي التمرير/الالتحام لقياسات حقيقية)
            team_by_track: dict[int, str] | None = None
            if self.team_classifier is not None:
                team_by_track = self.team_classifier.classify(self._averaged_colors())
                for track in tracks:
                    track.team = team_by_track.get(track.track_id)

            events = self.event_analyzer.analyze(
                tracks, self._ball_track, timeline,
                team_by_track=team_by_track,
            )
            for tid, event_metrics in events.items():
                merged = metrics.setdefault(tid, {})
                merged.update(event_metrics)
                if team_by_track is not None:
                    merged["team"] = team_by_track.get(tid)

        # دمج أرقام القمصان المقروءة بالـOCR (المدرب يؤكّدها أو يصحّحها في الواجهة).
        if self.jersey_reader is not None:
            for tid, reading in self.jersey_reader.results().items():
                merged = metrics.get(tid)
                if merged is None:
                    continue
                merged["jersey_number"] = reading.number
                merged["jersey_confidence"] = reading.confidence

        alerts = self.assessor.assess_all(tracks, metrics)
        report = self.report_builder.build(
            camera_id=camera_id,
            started_at=started_at,
            ended_at=ended_at,
            metrics=metrics,
            alerts=alerts,
        )
        self.state.set_report(self.report_builder.to_dict(report))
        logger.info(
            "تقرير الجلسة للكاميرا %s: %d لاعب، %d تنبيه",
            camera_id,
            len(metrics),
            len(alerts),
        )
        return report
