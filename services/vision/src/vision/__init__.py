"""طبقة الرؤية: Frame → list[Detection] → list[PlayerTrack].

تضيف أيضاً تتبّع الكرة والحيازة: Frame → BallDetection → BallTrack → خط
زمني للحيازة (أساس مقاييس التمرير والمراوغة لاحقاً).
"""
from src.vision.ball_detector import BallDetector
from src.vision.ball_tracker import BallTracker
from src.vision.camera_motion import CameraMotionEstimator, apply_affine
from src.vision.detector import PlayerDetector
from src.vision.jersey_ocr import JerseyNumberReader, JerseyReading
from src.vision.possession import assign_possession
from src.vision.team_classifier import TeamClassifier, sample_jersey_color
from src.vision.tracker import PlayerTracker

__all__ = [
    "PlayerDetector",
    "PlayerTracker",
    "BallDetector",
    "BallTracker",
    "assign_possession",
    "TeamClassifier",
    "sample_jersey_color",
    "CameraMotionEstimator",
    "apply_affine",
    "JerseyNumberReader",
    "JerseyReading",
]
