"""طبقة الرؤية — الكشف: تحويل Frame واحد إلى list[Detection] للاعبين.

تستهلك هذه الطبقة كائنات `Frame` (من طبقة الالتقاط) وتنتج كائنات `Detection`
(src.common.types) حصراً، مع مفاصل الجسم (17 نقطة) من نموذج الوضعية.
مصمَّمة للاختبار دون ultralytics عبر حقن `model_factory` أو استبداله.
"""
from __future__ import annotations

import logging
from typing import Callable

from src.common.types import BBox, Detection, Frame, Keypoint

logger = logging.getLogger(__name__)

# رقم صنف "person" في مجموعة COCO التي تُدرَّب عليها نماذج YOLO
_PERSON_CLASS_ID = 0
# عدد مفاصل الجسم في نموذج الوضعية (تنسيق COCO)
_NUM_KEYPOINTS = 17


def _default_model_factory(detector_model: str, pose_model: str, device: str):
    """المصنع الافتراضي: استيراد كسول لـ ultralytics حتى لا يلزم تثبيته للاختبارات.

    يعيد كائناً يوفّر ``predict(image)`` يرجّع كشوفات موحّدة الشكل
    (انظر PlayerDetector._parse_results لعقد المخرجات المتوقّع).
    """
    from ultralytics import YOLO  # استيراد كسول: يُنفَّذ فقط عند الكشف الحقيقي

    detector = YOLO(detector_model)
    pose = YOLO(pose_model)

    def _iou(a, b) -> float:
        """IoU بين صندوقين [x1,y1,x2,y2] لمطابقة هيكل الوضعية بصندوق الكشف."""
        ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
        ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
        iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
        inter = iw * ih
        if inter <= 0:
            return 0.0
        area_a = max(0.0, a[2] - a[0]) * max(0.0, a[3] - a[1])
        area_b = max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])
        union = area_a + area_b - inter
        return inter / union if union > 0 else 0.0

    class _UltralyticsAdapter:
        """يكشف اللاعبين بنموذج الكشف (أقوى على البعيدين) ثم يُلصق المفاصل من
        نموذج الوضعية حيث توفّرت — كما تفعل الأنظمة الاحترافية (detect ثم pose).
        نموذج الوضعية وحده كان يفوّت أغلب اللاعبين البعيدين.
        """

        def predict(self, image):
            det_results = detector.predict(image, device=device, verbose=False)
            pose_results = pose.predict(image, device=device, verbose=False)

            # هياكل الوضعية المتاحة: (صندوق، مفاصل) لمطابقتها بصناديق الكشف
            pose_items: list[tuple[list, list]] = []
            for result in pose_results:
                pboxes = getattr(result, "boxes", None)
                kpts = getattr(result, "keypoints", None)
                if pboxes is None:
                    continue
                pxyxy = pboxes.xyxy.tolist()
                pkp = kpts.data.tolist() if kpts is not None else [None] * len(pxyxy)
                for pb, pk in zip(pxyxy, pkp):
                    pose_items.append((pb, pk))

            detections = []
            for result in det_results:
                boxes = getattr(result, "boxes", None)
                if boxes is None:
                    continue
                xyxy = boxes.xyxy.tolist()
                confs = boxes.conf.tolist()
                classes = boxes.cls.tolist()
                for box, conf, cls in zip(xyxy, confs, classes):
                    if int(cls) != _PERSON_CLASS_ID:
                        continue  # لاعبون فقط
                    # أقرب هيكل وضعية بأعلى IoU (إن تجاوز عتبة) وإلا بلا مفاصل
                    best_kp, best_iou = None, 0.5
                    for pb, pk in pose_items:
                        iou = _iou(box, pb)
                        if iou > best_iou:
                            best_iou, best_kp = iou, pk
                    detections.append(
                        {
                            "bbox": box,
                            "confidence": conf,
                            "class_id": int(cls),
                            "keypoints": best_kp,  # مفاصل أو None (يبقى اللاعب مكشوفاً)
                        }
                    )
            return detections

    return _UltralyticsAdapter()


class PlayerDetector:
    """كاشف اللاعبين: يحوّل Frame واحداً إلى قائمة Detection (أشخاص فقط).

    يقبل dict إعدادات قسم vision مباشرةً (detector_model, pose_model, device,
    confidence)، ويستخدم نموذجاً قابلاً للاستبدال عبر `model_factory` (للاختبار/الحقن).
    """

    def __init__(
        self,
        vision_config: dict,
        *,
        model_factory: Callable[[str, str, str], object] = _default_model_factory,
    ) -> None:
        # إعدادات الرؤية الأساسية
        self.detector_model: str = vision_config.get("detector_model", "yolov8n.pt")
        self.pose_model: str = vision_config.get("pose_model", "yolov8n-pose.pt")
        self.device: str = vision_config.get("device", "cpu")
        self.confidence: float = float(vision_config.get("confidence", 0.35) or 0.35)

        # مصنع النموذج قابل للاستبدال (استيراد كسول داخل الافتراضي)
        self._factory = model_factory

        # حالة داخلية: النموذج يُحمَّل كسولاً عند أول استخدام
        self._model: object | None = None

    # -- تحميل النموذج ------------------------------------------------------

    def _ensure_model(self) -> object:
        """تحميل كسول للنموذج عند أول حاجة."""
        if self._model is None:
            self._model = self._factory(self.detector_model, self.pose_model, self.device)
            logger.info("حُمِّل نموذج الرؤية على الجهاز %s", self.device)
        return self._model

    # -- الكشف --------------------------------------------------------------

    def detect(self, frame: Frame) -> list[Detection]:
        """كشف اللاعبين في إطار واحد وإرجاع list[Detection].

        يُبقي فقط كشوفات صنف person التي تتجاوز ثقتها عتبة confidence،
        ويملأ لكل واحدة BBox والثقة ومفاصلها (17 نقطة إن توفّرت).
        """
        model = self._ensure_model()
        raw = model.predict(frame.image)
        return self._parse_results(raw)

    def _parse_results(self, raw: list) -> list[Detection]:
        """تحويل الكشوفات الخام (dicts) إلى كائنات Detection مع تطبيق الفلاتر."""
        detections: list[Detection] = []
        for item in raw:
            # لاعبون فقط: نتجاهل أي صنف غير person
            if int(item.get("class_id", _PERSON_CLASS_ID)) != _PERSON_CLASS_ID:
                continue

            confidence = float(item.get("confidence", 0.0))
            # عتبة الثقة: نُسقط الكشوفات الضعيفة
            if confidence < self.confidence:
                continue

            x1, y1, x2, y2 = item["bbox"]
            bbox = BBox(x1=float(x1), y1=float(y1), x2=float(x2), y2=float(y2))

            detections.append(
                Detection(
                    bbox=bbox,
                    confidence=confidence,
                    keypoints=self._parse_keypoints(item.get("keypoints")),
                )
            )
        return detections

    @staticmethod
    def _parse_keypoints(raw_kpts) -> list[Keypoint]:
        """تحويل مفاصل خام [[x, y, conf], ...] إلى list[Keypoint] (17 نقطة)."""
        if not raw_kpts:
            return []
        keypoints: list[Keypoint] = []
        for kp in raw_kpts:
            # كل نقطة: [x, y] أو [x, y, conf]؛ الثقة اختيارية
            x = float(kp[0])
            y = float(kp[1])
            conf = float(kp[2]) if len(kp) > 2 else 1.0
            keypoints.append(Keypoint(x=x, y=y, confidence=conf))
        return keypoints
