"""اختبارات الأساس: العقود المشتركة والإعدادات."""
import pytest

from src.common.config import load_config
from src.common.types import BBox, Detection, PlayerTrack


def test_bbox_center():
    box = BBox(x1=0, y1=0, x2=10, y2=20)
    assert box.center == (5.0, 10.0)


def test_player_track_defaults():
    track = PlayerTrack(track_id=1)
    assert track.detections == []
    assert track.timestamps == []


def test_detection_holds_keypoints():
    det = Detection(bbox=BBox(0, 0, 1, 1), confidence=0.9)
    assert det.keypoints == []


def test_load_config_missing_file():
    with pytest.raises(FileNotFoundError):
        load_config("config/does_not_exist.yaml")
