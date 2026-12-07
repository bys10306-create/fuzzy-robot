"""طبقة الرؤية — كشف الكرة: تحويل Frame واحد إلى BallDetection واحدة (أو None).

تستهلك هذه الطبقة كائنات `Frame` (من طبقة الالتقاط) وتنتج كائن `BallDetection`
واحداً (src.common.types) هو الأعلى ثقة من صنف sports ball في COCO.
مصمَّمة للاختبار دون ultralytics عبر حقن `model_factory` أو استبداله، تماماً
كنمط PlayerDetector.
"""
from __future__ import annotations

import logging
from typing import Callable

from src.common.types import BallDetection, BBox, Frame

logger = logging.getLogger(__name__)

# رقم صنف "sports ball" في مجموعة COCO التي تُدرَّب عليها نماذج YOLO
_BALL_CLASS_ID = 32


def _default_model_factory(detector_model: str, device: str):
    """المصنع الافتراضي: استيراد كسول لـ ultralytics حتى لا يلزم تثبيته للاختبارات.

    يعيد كائناً يوفّر ``predict(image)`` يرجّع كشوفات موحّدة الشكل
    (انظر BallDetector._parse_results لعقد المخرجات المتوقّع).
    """
    from ultralytics import YOLO  # استيراد كسول: يُنفَّذ فقط عند الكشف الحقيقي

    detector = YOLO(detector_model)

    class _UltralyticsAdapter:
        """يغلّف نموذج الكشف من ultralytics ليعطي كشوفات بالشكل الذي ننتظره."""

        def predict(self, image):
            # النموذج نفسه المستخدَم للاعبين (detector_model) يكشف الكرة أيضاً.
            results = detector.predict(image, device=device, verbose=False)
            detections = []
            for result in results:
                boxes = getattr(result, "boxes", None)
                if boxes is None:
                    continue
                xyxy = boxes.xyxy.tolist()
                confs = boxes.conf.tolist()
                classes = boxes.cls.tolist()
                for box, conf, cls in zip(xyxy, confs, classes):
                    detections.append(
                        {
                            "bbox": box,          # [x1, y1, x2, y2]
                            "confidence": conf,   # float
                            "class_id": int(cls), # صنف الكائن
                        }
                    )
            return detections

    return _UltralyticsAdapter()


class BallDetector:
    """كاشف الكرة: يحوّل Frame واحداً إلى BallDetection واحدة (أعلى ثقة) أو None.

    يقبل dict إعدادات قسم vision مباشرةً (detector_model, device, confidence)،
    ويستخدم نموذجاً قابلاً للاستبدال عبر `model_factory` (للاختبار/الحقن).
    """

    def __init__(
        self,
        vision_config: dict,
        *,
        model_factory: Callable[[str, str], object] = _default_model_factory,
    ) -> None:
        # إعدادات الرؤية الأساسية (نفس نموذج الكشف يكفي للكرة أيضاً)
        self.detector_model: str = vision_config.get("detector_model", "yolov8n.pt")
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
            self._model = self._factory(self.detector_model, self.device)
            logger.info("حُمِّل نموذج كشف الكرة على الجهاز %s", self.device)
        return self._model

    # -- الكشف --------------------------------------------------------------

    def detect(self, frame: Frame) -> BallDetection | None:
        """كشف الكرة في إطار واحد وإرجاع أعلى BallDetection ثقة أو None.

        يُبقي فقط كشوفات صنف sports ball التي تتجاوز ثقتها عتبة confidence،
        ثم يختار الأعلى ثقة من بينها (كرة واحدة فقط متوقَّعة في الملعب).
        """
        model = self._ensure_model()
        raw = model.predict(frame.image)
        return self._parse_results(raw)

    def _parse_results(self, raw: list) -> BallDetection | None:
        """تحويل الكشوفات الخام (dicts) إلى أعلى BallDetection ثقة بعد الفلترة."""
        best: BallDetection | None = None
        for item in raw:
            # الكرة فقط: نتجاهل أي صنف غير sports ball
            if int(item.get("class_id", -1)) != _BALL_CLASS_ID:
                continue

            confidence = float(item.get("confidence", 0.0))
            # عتبة الثقة: نُسقط الكشوفات الضعيفة
            if confidence < self.confidence:
                continue

            if best is not None and confidence <= best.confidence:
                continue

            x1, y1, x2, y2 = item["bbox"]
            best = BallDetection(
                bbox=BBox(x1=float(x1), y1=float(y1), x2=float(x2), y2=float(y2)),
                confidence=confidence,
            )
        return best
