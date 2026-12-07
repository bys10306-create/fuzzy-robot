"""طبقة الرؤية — تصنيف الفِرَق: تحويل ألوان زيّ اللاعبين إلى تسمية فريق ("A"/"B").

تستهلك هذه الوحدة إطار الصورة (BGR كما يعطيها OpenCV) وصناديق اللاعبين
(BBox) لأخذ عيّنة لون الزيّ، ثم تجمّع الألوان عبر مسارات اللاعبين إلى
فريقين بخوارزمية k-means بسيطة (بايثون خالص بلا numpy) لتُنسَب لكل
track_id تسمية فريق تُستهلَك لاحقاً في طبقة التحليل (src.analytics.events)
لترقية مقاييس التمرير/الالتحام/الاستعادة من "تقريبية" إلى حقيقية.
"""
from __future__ import annotations

import logging

logger = logging.getLogger(__name__)

# تسميتا الفريقين الوحيدتان الناتجتان عن التصنيف
_TEAM_A = "A"
_TEAM_B = "B"


def sample_jersey_color(image, bbox) -> tuple[float, float, float]:
    """متوسّط لون منطقة الجذع (النصف العلوي-الأوسط من صندوق اللاعب).

    نأخذ الشريحة العمودية بين 15% و55% من ارتفاع الصندوق (منطقة الجذع
    غالباً، بعيداً عن الرأس والأرجل) والثلث الأوسط أفقياً (لتفادي أذرع/خلفية
    ملاصقة)، ثم متوسّط قيم القنوات BGR كما تعطيها OpenCV.

    استيراد cv2/numpy كسول هنا فقط (لا يلزم تثبيتهما لاختبار التصنيف).

    Returns:
        (B, G, R) — متوسّط قيم القنوات الثلاث ضمن منطقة العيّنة.
    """
    import cv2  # استيراد كسول: لا يلزم إلا عند أخذ عيّنة حقيقية
    import numpy as np

    x1, y1, x2, y2 = bbox.x1, bbox.y1, bbox.x2, bbox.y2
    height = y2 - y1
    width = x2 - x1

    # منطقة الجذع: عمودياً بين 15% و55% من الارتفاع
    top = int(y1 + 0.15 * height)
    bottom = int(y1 + 0.55 * height)
    # أفقياً: الثلث الأوسط لتفادي أذرع/خلفية ملاصقة
    left = int(x1 + width / 3.0)
    right = int(x2 - width / 3.0)

    # حماية من صندوق ضيّق جداً أو حدود خارج الصورة
    top = max(0, top)
    left = max(0, left)
    bottom = max(top + 1, bottom)
    right = max(left + 1, right)

    region = image[top:bottom, left:right]
    if region.size == 0:
        return (0.0, 0.0, 0.0)

    # استبعاد أخضر الملعب والبكسلات ضعيفة التشبّع/الإضاءة قبل حساب لون الزيّ
    hsv = cv2.cvtColor(region, cv2.COLOR_BGR2HSV)
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    field_green = (h >= 35) & (h <= 85) & (s > 60)     # عشب OpenCV-HSV
    valid = (~field_green) & (s > 40) & (v > 40) & (v < 235)

    pixels = region[valid] if valid.any() else region.reshape(-1, region.shape[-1])
    if pixels.size == 0:
        return (0.0, 0.0, 0.0)
    mean = pixels.reshape(-1, pixels.shape[-1]).mean(axis=0)
    return (float(mean[0]), float(mean[1]), float(mean[2]))


class TeamClassifier:
    """تصنيف اللاعبين إلى فريقين ("A"/"B") من متوسّط ألوان زيّهم.

    يستخدم k-means بسيطاً (k=2) بايثون خالص (بلا numpy): تهيئة بأبعد نقطتين
    (لتفادي التقارب على تهيئة سيّئة عشوائياً)، وتكرار ثابت العدد لضمان
    نتائج حتمية قابلة للاختبار.
    """

    def __init__(self, *, iterations: int = 10) -> None:
        # عدد تكرارات k-means (ثابت لضمان الحتمية بلا شرط تقارب معقّد)
        self.iterations = int(iterations)

    def classify(
        self, colors_by_track: dict[int, tuple[float, float, float]]
    ) -> dict[int, str]:
        """تجميع ألوان اللاعبين إلى فريقين وإسناد "A"/"B" لكل track_id.

        حالات حديّة:
          * صفر لاعبين: يرجّع قاموساً فارغاً.
          * لاعب واحد: يُسنَد "A" مباشرة (لا معنى للتجميع بلا نقطة ثانية).
          * ألوان متطابقة كلياً: يتعذّر الفصل، فالجميع يُسنَد "A".
        """
        if not colors_by_track:
            return {}

        track_ids = list(colors_by_track.keys())
        if len(track_ids) == 1:
            return {track_ids[0]: _TEAM_A}

        colors = [colors_by_track[tid] for tid in track_ids]

        # إن كانت كل الألوان متطابقة تماماً، لا يمكن فصل مجموعتين منطقياً
        if all(c == colors[0] for c in colors):
            return {tid: _TEAM_A for tid in track_ids}

        centroids = self._init_centroids(colors)

        assignments = [0] * len(colors)
        for _ in range(self.iterations):
            # خطوة الإسناد: كل نقطة لأقرب مركز
            for i, color in enumerate(colors):
                d0 = _distance(color, centroids[0])
                d1 = _distance(color, centroids[1])
                assignments[i] = 0 if d0 <= d1 else 1

            # خطوة التحديث: مركز كل مجموعة = متوسّط نقاطها
            centroids = self._update_centroids(colors, assignments, centroids)

        labels = {0: _TEAM_A, 1: _TEAM_B}
        return {
            tid: labels[assignments[i]] for i, tid in enumerate(track_ids)
        }

    @staticmethod
    def _init_centroids(
        colors: list[tuple[float, float, float]]
    ) -> list[tuple[float, float, float]]:
        """تهيئة أوّلية بأبعد نقطتين في المجموعة (k-means++ مبسّط وحتمي)."""
        best_pair = (0, 1)
        best_dist = -1.0
        for i in range(len(colors)):
            for j in range(i + 1, len(colors)):
                d = _distance(colors[i], colors[j])
                if d > best_dist:
                    best_dist = d
                    best_pair = (i, j)
        return [colors[best_pair[0]], colors[best_pair[1]]]

    @staticmethod
    def _update_centroids(
        colors: list[tuple[float, float, float]],
        assignments: list[int],
        previous: list[tuple[float, float, float]],
    ) -> list[tuple[float, float, float]]:
        """حساب مركز كل مجموعة كمتوسّط نقاطها؛ يُبقي المركز السابق إن خلت المجموعة."""
        sums = [[0.0, 0.0, 0.0], [0.0, 0.0, 0.0]]
        counts = [0, 0]
        for color, cluster in zip(colors, assignments):
            counts[cluster] += 1
            for k in range(3):
                sums[cluster][k] += color[k]

        new_centroids: list[tuple[float, float, float]] = []
        for cluster in (0, 1):
            if counts[cluster] == 0:
                # مجموعة فارغة: أبقِ المركز السابق لتفادي القسمة على صفر
                new_centroids.append(previous[cluster])
            else:
                new_centroids.append(
                    tuple(sums[cluster][k] / counts[cluster] for k in range(3))
                )
        return new_centroids


def _distance(a: tuple[float, float, float], b: tuple[float, float, float]) -> float:
    """المسافة الإقليدية بين لونين في فضاء ثلاثي الأبعاد (بايثون خالص)."""
    return sum((a[k] - b[k]) ** 2 for k in range(3)) ** 0.5
