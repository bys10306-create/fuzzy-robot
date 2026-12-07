"""طبقة التحليل — الأحداث المتقدّمة: تحويل خط الحيازة ومسارات اللاعبين إلى
ستّة مقاييس لكل لاعب (تمرير، مراوغة، التحام، استعادة، قفز، رأسية).

تستهلك هذه الطبقة:
  * ``list[PlayerTrack]`` و ``BallTrack`` (src.common.types) — لقراءة الوضعية
    (pose) ومواضع الكرة.
  * خط الحيازة الناتج من ``src.vision.possession.assign_possession``:
    ``list[{"timestamp": float, "track_id": int | None, "ball_center": (x, y)}]``.

تحذير صدق هندسي مهم (اقرأ قبل الاستخدام):
    عند غياب تصنيف الفِرَق (team_by_track=None، السلوك الافتراضي):
      * **التمرير (passes)**: نحسب أي انتقال حيازة من لاعب A إلى لاعب B مختلف
        خلال فجوة زمنية قصيرة كـ"تمريرة يُنسب فضلها لِـ A"، لكننا **لا نؤكّد**
        أن B زميل لـ A — قد يكون خصماً استولى على الكرة. هذا مؤشّر تقريبي فقط.
      * **الالتحام الفائز (challenges_won)** و**الاستعادات (recoveries)**:
        مؤشّرات دفاعية/تنافسية تقريبية مبنية على تقارب المسافة والتوقيت،
        وليست حكماً نهائياً على مَن فاز فعلاً بالكرة في الواقع.

    عند توفّر ``team_by_track`` (من ``src.vision.TeamClassifier``) نُرقّي
    الدقة: انتقال الحيازة بين لاعبَين من **نفس الفريق** يُحتسب تمريرة
    حقيقية؛ الانتقال بين فريقين مختلفين ليس تمريرة بل **استيلاء/التحام**
    يُنسب للآخذ فقط (لا "تمريرة" ولا "passes_received" للمعطي). لاعب بلا
    تصنيف فريق (غير موجود في القاموس أو قيمته None) يُعامَل معاملة الحالة
    الافتراضية غير المرقّاة لتلك الانتقالات المحدّدة تحديداً (بلا تأكيد
    فريق لأحد الطرفين على الأقل، فلا ترقية ممكنة).

      * **الرأسيات (headers)**: تعتمد على قرب مركز الكرة من أقرب مفصل رأس
        (أنف/عينان/أذنان) ضمن عتبة بكسل — هذا **كشف تقارب تقريبي**، وليس
        تأكيداً فيزيائياً لارتطام الكرة بالرأس (قد يكون تراكب صورة ثنائي
        الأبعاد فقط، خصوصاً بلا معلومات عمق). لا يتأثر هذا المقياس بمعلومات
        الفريق.
    كل هذه القيود موثّقة في docstrings الدوال المعنية أدناه أيضاً.
"""
from __future__ import annotations

import logging

from src.common.types import BallTrack, Detection, PlayerTrack

logger = logging.getLogger(__name__)

# فهارس مفاصل الرأس في تنسيق COCO (أنف=0، عينان=1/2، أذنان=3/4)
_HEAD_KEYPOINT_INDICES = (0, 1, 2, 3, 4)
# فهارس الكاحلين (يسار/يمين) لتقدير الموضع العمودي عند كشف القفز
_LEFT_ANKLE_IDX = 15
_RIGHT_ANKLE_IDX = 16

# أدنى ثقة لاعتماد مفصل (رأس أو كاحل)
_MIN_KEYPOINT_CONF = 0.3


class MatchEventAnalyzer:
    """محلّل أحداث المباراة: يحوّل خط الحيازة ومسارات اللاعبين إلى ستّة مقاييس.

    يعتمد بايثون خالصة (بلا numpy)، بنفس نمط ``PerformanceAnalyzer``. كل
    الأطوال بالبكسل تُحوَّل إلى متر عبر ``pixels_per_meter`` عند الحاجة،
    وكل الأزمنة بالثواني.
    """

    def __init__(
        self,
        pixels_per_meter: float,
        *,
        pass_max_gap_s: float = 3.0,
        dribble_min_distance_m: float = 2.0,
        dribble_min_direction_change_deg: float = 25.0,
        challenge_proximity_px: float = 60.0,
        jump_min_height_m: float = 0.08,
        header_proximity_px: float = 45.0,
        shot_min_speed_mps: float = 8.0,
        shot_window_frames: int = 5,
    ) -> None:
        # معايرة تحويل البكسل→متر (تُؤخذ من cameras[].pixels_per_meter)
        self.pixels_per_meter = float(pixels_per_meter) if pixels_per_meter else 1.0

        # أقصى فجوة زمنية (ثوانٍ) بين فقدان الحيازة واستلامها لاعتبارها تمريرة
        # (فجوة أطول تعني ضياع الكرة بين لاعبين لا تمريرة مباشرة)
        self.pass_max_gap_s = float(pass_max_gap_s)

        # أدنى مسافة (متر) تقطعها الكرة أثناء احتفاظ لاعب بحيازتها لاعتبارها
        # مقطع مراوغة (وليس مجرد وقوف بالمكان)
        self.dribble_min_distance_m = float(dribble_min_distance_m)
        # أدنى تغيّر زاوية اتجاه (درجات) داخل مقطع الحيازة لاعتباره مراوغة
        # فعلية لا مجرّد ركض مستقيم بالكرة
        self.dribble_min_direction_change_deg = float(dribble_min_direction_change_deg)

        # أقصى مسافة (بكسل) بين مركزي اللاعبَين لحظة انتقال الحيازة لاعتبارها
        # التحاماً جسدياً (تقريبي — لا معلومات عمق ثلاثي الأبعاد)
        self.challenge_proximity_px = float(challenge_proximity_px)

        # أدنى ارتفاع (متر) لهبوط ثم صعود الكاحلين (أو العكس بالصورة) لاعتباره قفزة
        self.jump_min_height_m = float(jump_min_height_m)

        # أقصى مسافة (بكسل) بين مركز الكرة وأقرب مفصل رأس لاعتبارها ملامسة
        # تقريبية (رأسية) — انظر تحذير الصدق الهندسي أعلى الملف
        self.header_proximity_px = float(header_proximity_px)

        # أدنى سرعة كرة حقيقية (m/s) بعد مغادرة الحائز لاعتبار الحدث
        # "كرة مُرسَلة بسرعة عالية / تسديدة محتملة" — انظر تحذير الصدق
        # الهندسي في docstring ``_analyze_shots`` أدناه
        self.shot_min_speed_mps = float(shot_min_speed_mps)
        # عدد كشوفات الكرة (بعد لحظة المغادرة) التي نبحث فيها عن ذروة السرعة
        self.shot_window_frames = max(1, int(shot_window_frames))

    # -- الواجهة العامة -----------------------------------------------------

    def analyze(
        self,
        player_tracks: list[PlayerTrack],
        ball_track: BallTrack,
        possession_timeline: list[dict],
        team_by_track: dict[int, str] | None = None,
    ) -> dict:
        """حساب المقاييس الستة لكل لاعب من خط الحيازة ومسارات اللاعبين/الكرة.

        Args:
            team_by_track: تصنيف فريق اختياري لكل track_id ("A"/"B"، من
                ``src.vision.TeamClassifier``). عند تمريره تُرقّى دقّة
                التمرير/الالتحام/الاستعادة (انظر تحذير الصدق الهندسي أعلى
                الملف). عند None (الافتراضي) يبقى السلوك الحالي كما هو
                تماماً — توافق خلفي كامل.

        يرجّع::

            {track_id: {"passes": int, "passes_received": int, "dribbles": int,
                        "challenges_won": int, "recoveries": int, "jumps": int,
                        "headers": int, "possession_pct": float, "shots": int,
                        "max_shot_speed_mps": float}}

        الحالات الحديّة: خط حيازة فارغ أو بلا مسارات لاعبين → كل المقاييس صفر
        لكل لاعب موجود؛ لاعب واحد فقط → لا تمرير ولا التحام ممكن (يحتاج
        لاعبَين)، لكن المراوغة والقفز والرأسية والاستعادة ما زالت محسوبة.
        """
        tracks_by_id = {t.track_id: t for t in player_tracks}
        result: dict = {
            tid: self._empty_metrics() for tid in tracks_by_id
        }

        # مقاييس مبنية على خط الحيازة (تمرير، التحام، استعادة، نسبة حيازة)
        self._analyze_possession_events(
            possession_timeline, tracks_by_id, result, team_by_track
        )

        # المراوغة: مبنية أيضاً على خط الحيازة لكن بمنطق مختلف (مقاطع احتفاظ)
        self._analyze_dribbles(possession_timeline, result)

        # القفز: مستقل عن الكرة، من pose كل لاعب
        for tid, track in tracks_by_id.items():
            result[tid]["jumps"] = self._count_jumps(track)

        # الرأسية: تلامس تقريبي بين مركز الكرة ورأس أقرب لاعب
        self._analyze_headers(player_tracks, ball_track, result)

        # التسديدة/الكرة المُرسَلة بسرعة عالية: سرعة الكرة الحقيقية بعد
        # مغادرتها الحائز (ترقية عن heuristic حركة الكاحل في metrics.py)
        self._analyze_shots(possession_timeline, ball_track, result)

        return result

    @staticmethod
    def _empty_metrics() -> dict:
        return {
            "passes": 0,
            "passes_received": 0,
            "dribbles": 0,
            "challenges_won": 0,
            "recoveries": 0,
            "jumps": 0,
            "headers": 0,
            "possession_pct": 0.0,
            "shots": 0,
            "max_shot_speed_mps": 0.0,
        }

    # -- مقاييس خط الحيازة: تمرير / التحام / استعادة / نسبة حيازة -------------

    def _analyze_possession_events(
        self,
        timeline: list[dict],
        tracks_by_id: dict[int, PlayerTrack],
        result: dict,
        team_by_track: dict[int, str] | None = None,
    ) -> None:
        """يمرّ على خط الحيازة مرّة واحدة لحساب التمرير والالتحام والاستعادة
        ونسبة الحيازة.

        تنبيه صدق هندسي (بلا team_by_track، أو عند نقص تصنيف أحد الطرفين):
        "التمريرة" هنا هي أي انتقال حيازة مباشر بين لاعبَين مختلفين خلال
        فجوة زمنية قصيرة — قد يكون هذا تمريرة فعلية لزميل أو استيلاءً من
        خصم؛ لا نستطيع التمييز. وبالمثل الالتحام/الاستعادة مؤشرات تقريبية
        لا حكم نهائي.

        عند توفّر ``team_by_track`` لكلا طرفَي الانتقال: انتقال بين نفس
        الفريق = تمريرة حقيقية (passes/passes_received)؛ انتقال بين فريقين
        مختلفين = استيلاء/التحام حقيقي للآخذ فقط (challenges_won)، وليس
        تمريرة إطلاقاً.
        """
        if not timeline:
            return

        team_by_track = team_by_track or {}

        # نسبة الحيازة: عدّ اللحظات لكل track_id على كامل الخط
        total_moments = len(timeline)
        possession_counts: dict[int, int] = {}
        for moment in timeline:
            tid = moment.get("track_id")
            if tid is None:
                continue
            possession_counts[tid] = possession_counts.get(tid, 0) + 1

        for tid, count in possession_counts.items():
            if tid in result:
                result[tid]["possession_pct"] = round(
                    100.0 * count / total_moments, 4
                ) if total_moments > 0 else 0.0

        # المرور على انتقالات الحيازة المتتالية (تجاهل تكرار نفس الحائز)
        prev_holder: int | None = None
        prev_timestamp: float | None = None
        for moment in timeline:
            tid = moment.get("track_id")
            ts = moment["timestamp"]

            if tid == prev_holder:
                # لا تغيّر في الحائز: تحديث الزمن فقط إن كان هناك حائز فعلي
                if tid is not None:
                    prev_timestamp = ts
                continue

            # حدث انتقال حيازة (prev_holder != tid)
            if tid is not None:
                if prev_holder is not None and prev_holder != tid:
                    gap = ts - prev_timestamp if prev_timestamp is not None else None
                    if gap is not None and 0 <= gap <= self.pass_max_gap_s:
                        giver_team = team_by_track.get(prev_holder)
                        taker_team = team_by_track.get(tid)
                        # ترقية: كلا الطرفين مصنّف فريقياً → تمييز حقيقي
                        if giver_team is not None and taker_team is not None:
                            if giver_team == taker_team:
                                # نفس الفريق: تمريرة حقيقية
                                if prev_holder in result:
                                    result[prev_holder]["passes"] += 1
                                if tid in result:
                                    result[tid]["passes_received"] += 1
                            else:
                                # فريقان مختلفان: استيلاء/التحام حقيقي للآخذ، لا تمريرة
                                if tid in result:
                                    result[tid]["challenges_won"] += 1
                        else:
                            # بلا تصنيف كافٍ: السلوك التقريبي القديم (توافق خلفي)
                            if prev_holder in result:
                                result[prev_holder]["passes"] += 1
                            if tid in result:
                                result[tid]["passes_received"] += 1

                            # الالتحام: تقارب جسدي بين المعطي والآخذ لحظة الانتقال
                            if self._are_close_at(
                                tracks_by_id.get(prev_holder), tracks_by_id.get(tid), ts
                            ):
                                if tid in result:
                                    result[tid]["challenges_won"] += 1

                # الاستعادة: أي انتقال من (None أو لاعب آخر) إلى لاعب = استعادة
                # تُنسب للآخذ، بصرف النظر عن الفجوة الزمنية
                if tid in result:
                    result[tid]["recoveries"] += 1

            prev_holder = tid
            prev_timestamp = ts if tid is not None else prev_timestamp

    def _are_close_at(
        self,
        giver: PlayerTrack | None,
        taker: PlayerTrack | None,
        timestamp: float,
    ) -> bool:
        """هل مركزا المعطي والآخذ متقاربان (ضمن ``challenge_proximity_px``)
        عند الطابع الزمني المعطى؟ تقريبي: يعتمد أقرب كشف سابق لكل لاعب.
        """
        if giver is None or taker is None:
            return False
        c1 = _center_at(giver, timestamp)
        c2 = _center_at(taker, timestamp)
        if c1 is None or c2 is None:
            return False
        dist = _euclidean(c1, c2)
        return dist <= self.challenge_proximity_px

    # -- المراوغة -------------------------------------------------------------

    def _analyze_dribbles(self, timeline: list[dict], result: dict) -> None:
        """عدّ مقاطع المراوغة: نفس اللاعب يحتفظ بالحيازة عبر عدّة لحظات
        متتالية بينما تقطع الكرة مسافة كافية مع تغيّر اتجاه ملموس.

        نقسّم خط الحيازة إلى مقاطع متتالية بنفس ``track_id`` (غير None)،
        ثم لكل مقطع نحسب المسافة الكلية المقطوعة (متر) وأقصى تغيّر اتجاه
        زاوي بين خطوتين متتاليتين؛ إن تجاوزت المسافة العتبة **و** وُجد تغيّر
        اتجاه ملموس، نحتسب المقطع مراوغة واحدة لصاحبه.
        """
        if not timeline:
            return

        segment: list[dict] = []
        current_holder: int | None = None

        def _flush() -> None:
            if current_holder is not None and len(segment) >= 2:
                self._evaluate_dribble_segment(current_holder, segment, result)

        for moment in timeline:
            tid = moment.get("track_id")
            if tid == current_holder and tid is not None:
                segment.append(moment)
                continue
            # انتهى المقطع الحالي (تغيّر الحائز أو أصبح None)
            _flush()
            segment = [moment] if tid is not None else []
            current_holder = tid

        _flush()  # المقطع الأخير

    def _evaluate_dribble_segment(
        self, holder: int, segment: list[dict], result: dict
    ) -> None:
        centers = [m["ball_center"] for m in segment]

        total_distance_px = sum(
            _euclidean(centers[i - 1], centers[i]) for i in range(1, len(centers))
        )
        total_distance_m = total_distance_px / self.pixels_per_meter

        if total_distance_m < self.dribble_min_distance_m:
            return

        if not self._has_direction_change(centers):
            return

        if holder in result:
            result[holder]["dribbles"] += 1

    def _has_direction_change(self, centers: list[tuple[float, float]]) -> bool:
        """هل يوجد تغيّر اتجاه زاوي ملموس (>= العتبة) بين خطوتين متتاليتين؟"""
        if len(centers) < 3:
            return False
        for i in range(1, len(centers) - 1):
            v1 = (centers[i][0] - centers[i - 1][0], centers[i][1] - centers[i - 1][1])
            v2 = (centers[i + 1][0] - centers[i][0], centers[i + 1][1] - centers[i][1])
            angle = _angle_between(v1, v2)
            if angle is not None and angle >= self.dribble_min_direction_change_deg:
                return True
        return False

    # -- القفز ------------------------------------------------------------

    def _count_jumps(self, track: PlayerTrack) -> int:
        """عدّ القفزات من الموضع العمودي (متوسّط y للكاحلين، أو أسفل الصندوق
        إن غابت المفاصل): ارتفاع مفاجئ (نقصان y) ثم هبوط (عودة y) يتجاوز
        ``jump_min_height_m``.

        ملاحظة: y بالصورة يزيد نحو الأسفل، فالقفزة تعني *نقصان* y (ارتفاع
        الجسم) ثم عودته لقيمة قريبة من خط الأساس (الهبوط).
        """
        n = min(len(track.detections), len(track.timestamps))
        if n < 3:
            return 0

        vertical_positions: list[float] = []
        for det in track.detections[:n]:
            vertical_positions.append(_vertical_position(det))

        threshold_px = self.jump_min_height_m * self.pixels_per_meter

        jumps = 0
        i = 0
        baseline = vertical_positions[0]
        # نتتبّع الحد الأدنى (أعلى ارتفاع = أصغر y) داخل كل قفزة مرشّحة
        in_air = False
        peak_height = 0.0
        for i in range(1, len(vertical_positions)):
            y = vertical_positions[i]
            height_above_baseline = baseline - y  # موجب إن ارتفع الجسم

            if not in_air:
                if height_above_baseline >= threshold_px:
                    in_air = True
                    peak_height = height_above_baseline
                else:
                    # تحديث خط الأساس تدريجياً عند البقاء أرضاً (تفادي انجراف)
                    baseline = min(baseline, y) if abs(y - baseline) < threshold_px else baseline
            else:
                peak_height = max(peak_height, height_above_baseline)
                # الهبوط: العودة قرب خط الأساس بعد قمّة كافية
                if height_above_baseline <= threshold_px * 0.3:
                    if peak_height >= threshold_px:
                        jumps += 1
                    in_air = False
                    baseline = y
                    peak_height = 0.0

        return jumps

    # -- الرأسية ------------------------------------------------------------

    def _analyze_headers(
        self,
        player_tracks: list[PlayerTrack],
        ball_track: BallTrack,
        result: dict,
    ) -> None:
        """عدّ الرأسيات: تلامس تقريبي بين مركز الكرة وأقرب مفصل رأس لاعب،
        ضمن ``header_proximity_px``.

        تحذير صدق هندسي: هذا كشف *قرب* ثنائي الأبعاد في الصورة فقط، وليس
        تأكيداً فيزيائياً لارتطام الكرة بالرأس (لا معلومات عمق/مسافة كاميرا
        حقيقية). قد يُحتسب تلامس ظاهري لا رأسية فعلية.
        """
        if not ball_track.detections:
            return

        for ball_det, ts in zip(ball_track.detections, ball_track.timestamps):
            ball_center = ball_det.bbox.center
            best_tid: int | None = None
            best_dist = float("inf")

            for track in player_tracks:
                det = _detection_at(track, ts)
                if det is None:
                    continue
                head_point = _closest_head_keypoint(det)
                if head_point is None:
                    continue
                dist = _euclidean((head_point.x, head_point.y), ball_center)
                if dist <= self.header_proximity_px and dist < best_dist:
                    best_dist = dist
                    best_tid = track.track_id

            if best_tid is not None and best_tid in result:
                result[best_tid]["headers"] += 1

    # -- التسديدة/الكرة المُرسَلة بسرعة عالية (سرعة كرة حقيقية) ------------------

    def _analyze_shots(
        self,
        timeline: list[dict],
        ball_track: BallTrack,
        result: dict,
    ) -> None:
        """كشف "كرة مُرسَلة بسرعة عالية / تسديدة محتملة" من سرعة الكرة **الحقيقية**
        المقيسة من ``BallTrack`` بعد لحظة مغادرة الحائز، لا من حركة الكاحل.

        هذه ترقية حقيقية عن ``PerformanceAnalyzer._detect_kick_events`` في
        ``metrics.py`` (الذي يقيس طفرة سرعة الكاحل فقط ولا يقيس الكرة إطلاقاً).
        هنا نمرّ على خط الحيازة، وعند كل لحظة **يفقد فيها لاعب الحيازة**
        (انتقال track_id من X إلى None أو لاعب آخر)، نحسب ذروة سرعة الكرة
        (m/s) من كشوفات ``ball_track`` الواقعة عند/بعد لحظة المغادرة، ضمن
        نافذة ``shot_window_frames`` كشفاً كحدّ أقصى. إن تجاوزت الذروة
        ``shot_min_speed_mps`` نُحتسب "تسديدة/كرة قوية" تُنسب لِـ X، ونحدّث
        ``max_shot_speed_mps`` له إن كانت هذه الذروة أعلى مما سُجّل سابقاً.

        تحذير صدق هندسي (اقرأ قبل الاستخدام):
          * هذه سرعة **الكرة الحقيقية** المقيسة من تتبّعها، لكنّ دقّتها
            مرهونة كليّاً بمعايرة ``pixels_per_meter`` الصحيحة ومعدّل
            الإطارات (fps) الفعلي؛ خطأ في المعايرة (مثلاً بلا homography
            دقيق لأرضية الملعب) يُترجَم مباشرة لخطأ في m/s المُبلَّغة. كلّما
            كانت المعايرة/homography أدقّ كان التقدير أوثق.
          * **لا نميّز التسديدة على المرمى من تمريرة طويلة قوية** — لا تتوفّر
            لدينا معلومات موضع المرمى هنا، لذا نُسمّي الحدث "كرة مُرسَلة
            بسرعة عالية / تسديدة محتملة" ولا نَدَّعي أنها تسديدة على المرمى.

        الحالات الحديّة: ``ball_track`` فارغ أو خط حيازة فارغ → لا تسديدات
        (تبقى القيم صفرية من ``_empty_metrics``)؛ فجوات في كشوفات الكرة أو
        dt<=0 تُتخطّى دون قسمة على صفر؛ مغادرة قرب نهاية الخط بلا كشوفات
        كرة لاحقة كافية → نستخدم ما توفّر من كشوفات ضمن النافذة (أو لا شيء).
        """
        if not timeline or not ball_track.detections:
            return

        ball_timestamps = ball_track.timestamps
        ball_detections = ball_track.detections
        n_ball = min(len(ball_detections), len(ball_timestamps))
        if n_ball < 2:
            return

        prev_holder: int | None = None
        for moment in timeline:
            tid = moment.get("track_id")
            ts = moment["timestamp"]

            if tid != prev_holder and prev_holder is not None:
                # لحظة مغادرة: الحائز السابق prev_holder فقد الكرة الآن
                peak_speed = self._peak_ball_speed_after(
                    ball_detections, ball_timestamps, n_ball, ts
                )
                if peak_speed is not None and peak_speed >= self.shot_min_speed_mps:
                    if prev_holder in result:
                        result[prev_holder]["shots"] += 1
                        if peak_speed > result[prev_holder]["max_shot_speed_mps"]:
                            result[prev_holder]["max_shot_speed_mps"] = round(
                                peak_speed, 4
                            )

            prev_holder = tid

    def _peak_ball_speed_after(
        self,
        ball_detections: list,
        ball_timestamps: list[float],
        n_ball: int,
        departure_ts: float,
    ) -> float | None:
        """ذروة سرعة الكرة (m/s) داخل نافذة ``shot_window_frames`` كشفاً
        تبدأ من أوّل كشف عند/بعد ``departure_ts``، أو None إن لم تتوفّر
        كشوفات كافية لحساب سرعة واحدة على الأقل.
        """
        # إيجاد أوّل فهرس كشف عند/بعد لحظة المغادرة
        start_idx: int | None = None
        for i in range(n_ball):
            if ball_timestamps[i] >= departure_ts:
                start_idx = i
                break
        if start_idx is None:
            return None

        end_idx = min(n_ball - 1, start_idx + self.shot_window_frames)

        peak: float | None = None
        for i in range(start_idx, end_idx):
            dt = ball_timestamps[i + 1] - ball_timestamps[i]
            if dt <= 0:
                continue  # تفادي القسمة على صفر (كشوفات بزمن متساوٍ/رجوعي)
            dist_px = _euclidean(
                ball_detections[i].bbox.center, ball_detections[i + 1].bbox.center
            )
            speed_mps = (dist_px / self.pixels_per_meter) / dt
            if peak is None or speed_mps > peak:
                peak = speed_mps
        return peak


# -- دوال حرة مساعدة --------------------------------------------------------


def _euclidean(a: tuple[float, float], b: tuple[float, float]) -> float:
    """المسافة الإقليدية بين نقطتين."""
    return ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5


def _angle_between(
    v1: tuple[float, float], v2: tuple[float, float]
) -> float | None:
    """زاوية التغيّر (درجات) بين اتجاهي متجهين، أو None إن كان أحدهما صفرياً."""
    import math

    len1 = (v1[0] ** 2 + v1[1] ** 2) ** 0.5
    len2 = (v2[0] ** 2 + v2[1] ** 2) ** 0.5
    if len1 == 0 or len2 == 0:
        return None
    dot = v1[0] * v2[0] + v1[1] * v2[1]
    cos_angle = max(-1.0, min(1.0, dot / (len1 * len2)))
    return math.degrees(math.acos(cos_angle))


def _detection_at(track: PlayerTrack, timestamp: float) -> Detection | None:
    """أقرب كشف زمنياً لطابع زمني معطى (تطابق مباشر أو أقرب سابق)، وإلا None."""
    if not track.timestamps:
        return None
    best_index: int | None = None
    for i, ts in enumerate(track.timestamps):
        if ts == timestamp:
            best_index = i
            break
        if ts < timestamp:
            best_index = i
    if best_index is None:
        return None
    return track.detections[best_index]


def _center_at(track: PlayerTrack, timestamp: float) -> tuple[float, float] | None:
    """مركز صندوق اللاعب عند أقرب طابع زمني (تطابق أو أقرب سابق)."""
    det = _detection_at(track, timestamp)
    return det.bbox.center if det is not None else None


def _closest_head_keypoint(detection: Detection):
    """أقرب مفصل رأس موثوق (أنف/عينان/أذنان) بأعلى ثقة، أو None إن غاب الكل."""
    kpts = detection.keypoints
    if not kpts:
        return None
    best = None
    best_conf = -1.0
    for idx in _HEAD_KEYPOINT_INDICES:
        if idx >= len(kpts):
            continue
        kp = kpts[idx]
        if kp.confidence < _MIN_KEYPOINT_CONF:
            continue
        if kp.confidence > best_conf:
            best = kp
            best_conf = kp.confidence
    return best


def _vertical_position(detection: Detection) -> float:
    """الموضع العمودي المستخدَم لكشف القفز: متوسّط y للكاحلين الموثوقين،
    وإلا y أسفل صندوق اللاعب (bbox.y2) كبديل تقريبي.
    """
    kpts = detection.keypoints
    ys: list[float] = []
    if kpts:
        for idx in (_LEFT_ANKLE_IDX, _RIGHT_ANKLE_IDX):
            if idx < len(kpts) and kpts[idx].confidence >= _MIN_KEYPOINT_CONF:
                ys.append(kpts[idx].y)
    if ys:
        return sum(ys) / len(ys)
    return detection.bbox.y2
