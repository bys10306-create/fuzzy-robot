"""طبقة الرؤية — التتبّع: ربط list[Detection] عبر الإطارات إلى PlayerTrack.

تتبّع بأسلوب ByteTrack-lite (مستقلّ، بايثون خالص بلا تبعيات):
  * **مطابقة IoU + مركز**: كشفان متداخلان يُطابقان بتقاطع الصناديق (IoU)، ومع
    غياب التداخل نسقط لمسافة المركز ضمن ``max_distance`` (يحافظ على السلوك
    البسيط عند اللاعبين المتباعدين).
  * **تنبّؤ الحركة**: نقدّر سرعة كل مسار من آخر كشفين ونتوقّع موضعه في الإطار
    الحالي، فنطابق اللاعبين السريعين ونعيد ربط الهوية عبر فجوات الكشف
    (occlusion) بدل فتح هوية جديدة — أهمّ تحسين لتقليل تبديل الهويات.
  * **ذاكرة مسارات مفقودة**: المسار غير المطابَق يبقى حيّاً حتى ``max_age``
    إطاراً ويظلّ مرشّحاً لإعادة الربط قبل إسقاطه.

تُنتج كائنات `PlayerTrack` (src.common.types) ذات track_id ثابت عبر الزمن.
"""
from __future__ import annotations

import logging

from src.common.types import BBox, Detection, PlayerTrack

logger = logging.getLogger(__name__)


def _iou(a: BBox, b: BBox) -> float:
    """تقاطع على اتحاد صندوقين (Intersection over Union) في [0, 1]."""
    ix1, iy1 = max(a.x1, b.x1), max(a.y1, b.y1)
    ix2, iy2 = min(a.x2, b.x2), min(a.y2, b.y2)
    iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0:
        return 0.0
    area_a = max(0.0, a.x2 - a.x1) * max(0.0, a.y2 - a.y1)
    area_b = max(0.0, b.x2 - b.x1) * max(0.0, b.y2 - b.y1)
    union = area_a + area_b - inter
    return inter / union if union > 0 else 0.0


def _distance(p: tuple[float, float], q: tuple[float, float]) -> float:
    """المسافة الإقليدية بين نقطتين."""
    return ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2) ** 0.5


def _shift_bbox(box: BBox, dx: float, dy: float) -> BBox:
    """إزاحة صندوق بمقدار (dx, dy) — لتوقّع موضعه من السرعة."""
    return BBox(box.x1 + dx, box.y1 + dy, box.x2 + dx, box.y2 + dy)


class PlayerTracker:
    """متتبّع اللاعبين (ByteTrack-lite): يربط كشوفات الإطارات إلى مسارات ثابتة.

    يطابق كل كشف بأفضل مسار قائم اعتماداً على IoU (على الموضع المتوقَّع من
    السرعة) ثم مسافة المركز ضمن ``max_distance``. المسارات غير المطابَقة تبقى
    حتى ``max_age`` إطاراً لإتاحة إعادة ربطها. الواجهة كما هي: update(...).
    """

    def __init__(
        self,
        *,
        max_distance: float = 80.0,
        max_age: int = 30,
        iou_threshold: float = 0.2,
    ) -> None:
        # أقصى مسافة (بكسل) بين الكشف والموضع المتوقَّع للمسار لاعتباره امتداداً
        self.max_distance = max_distance
        # عدد الإطارات المسموح بها لمسار دون مطابقة قبل إسقاطه
        self.max_age = max_age
        # أدنى IoU (على الموضع المتوقَّع) لاعتبار المطابقة قوية
        self.iou_threshold = iou_threshold

        # المسارات الحيّة: track_id -> PlayerTrack
        self._tracks: dict[int, PlayerTrack] = {}
        # عمر كل مسار منذ آخر مطابقة (بعدد استدعاءات update)
        self._age: dict[int, int] = {}
        self._next_id = 1

    def update(self, detections: list[Detection], timestamp: float) -> list[PlayerTrack]:
        """تحديث المسارات بكشوفات إطار جديد وإرجاع المسارات الحيّة الحالية."""
        # لكل مسار: صندوقه المتوقَّع (بعد الإزاحة بالسرعة) ومركزه المتوقَّع.
        predicted: dict[int, tuple[BBox, tuple[float, float]]] = {}
        for tid, track in self._tracks.items():
            box = self._predicted_bbox(track, timestamp)
            predicted[tid] = (box, box.center)

        # أزواج (مسار، كشف) المرشّحة: صالحة إن كفى IoU أو قربت المسافة.
        # نرتّب بالأفضل: أعلى IoU أولاً ثم أقصر مسافة.
        candidates: list[tuple[float, float, int, int]] = []
        for tid, (pbox, pcenter) in predicted.items():
            for di, det in enumerate(detections):
                iou = _iou(pbox, det.bbox)
                dist = _distance(pcenter, det.bbox.center)
                if iou >= self.iou_threshold or dist <= self.max_distance:
                    # مفتاح الفرز: IoU تنازلياً (سالب) ثم المسافة تصاعدياً
                    candidates.append((-iou, dist, tid, di))
        candidates.sort()

        matched_tracks: set[int] = set()
        matched_dets: set[int] = set()
        for _neg_iou, _dist, tid, di in candidates:
            if tid in matched_tracks or di in matched_dets:
                continue
            self._tracks[tid].detections.append(detections[di])
            self._tracks[tid].timestamps.append(timestamp)
            self._age[tid] = 0
            matched_tracks.add(tid)
            matched_dets.add(di)

        # الكشوفات غير المطابَقة: مسارات جديدة
        for di, det in enumerate(detections):
            if di not in matched_dets:
                self._create_track(det, timestamp)

        # تقادم المسارات غير المطابَقة وإسقاط ما تجاوز العمر الأقصى
        self._age_and_prune(matched_tracks)

        return list(self._tracks.values())

    # -- مساعدات داخلية -----------------------------------------------------

    def _predicted_bbox(self, track: PlayerTrack, timestamp: float) -> BBox:
        """الموضع المتوقَّع لصندوق المسار في اللحظة الحالية من سرعته الأخيرة.

        نقدّر السرعة (بكسل/ث) من آخر كشفين وختمَيهما، ونُزيح آخر صندوق بمقدار
        السرعة × الزمن المنقضي منذ آخر كشف. بلا كشفين أو بلا فارق زمني نُبقي
        الصندوق كما هو (سرعة صفرية).
        """
        last_box = track.detections[-1].bbox
        if len(track.detections) < 2 or len(track.timestamps) < 2:
            return last_box
        (px, py), (cx, cy) = track.detections[-2].bbox.center, last_box.center
        dt_prev = track.timestamps[-1] - track.timestamps[-2]
        if dt_prev <= 0:
            return last_box
        vx, vy = (cx - px) / dt_prev, (cy - py) / dt_prev
        dt_now = timestamp - track.timestamps[-1]
        if dt_now <= 0:
            return last_box
        return _shift_bbox(last_box, vx * dt_now, vy * dt_now)

    def _create_track(self, detection: Detection, timestamp: float) -> None:
        """فتح مسار جديد بمعرّف تصاعدي لكشف لم يُطابَق أي مسار قائم."""
        tid = self._next_id
        self._next_id += 1
        self._tracks[tid] = PlayerTrack(
            track_id=tid,
            detections=[detection],
            timestamps=[timestamp],
        )
        self._age[tid] = 0

    def _age_and_prune(self, matched_tracks: set[int]) -> None:
        """زيادة عمر المسارات غير المطابَقة وإسقاط ما تجاوز max_age."""
        for tid in list(self._tracks.keys()):
            if tid not in matched_tracks:
                self._age[tid] = self._age.get(tid, 0) + 1
                if self._age[tid] > self.max_age:
                    del self._tracks[tid]
                    del self._age[tid]
