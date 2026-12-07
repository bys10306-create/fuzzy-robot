"""اختبارات تصنيف الفِرَق (TeamClassifier) بحقن ألوان معروفة سلفاً دون أي
صورة/cv2 حقيقية — نفس نمط test_ball.py/test_events.py.
"""
from __future__ import annotations

import pytest

from src.vision import TeamClassifier
from src.vision.team_classifier import sample_jersey_color


def test_sample_jersey_color_excludes_field_green():
    np = pytest.importorskip("numpy")
    pytest.importorskip("cv2")
    from src.common.types import BBox

    img = np.zeros((100, 100, 3), np.uint8)
    img[:, :] = (40, 140, 40)          # عشب أخضر (BGR)
    img[22:54, 36:64] = (30, 30, 200)  # قميص أحمر في منطقة الجذع (BGR)
    b, g, r = sample_jersey_color(img, BBox(10, 10, 90, 90))
    assert r > g and r > b   # اللون السائد أحمر (استُبعد العشب) لا أخضر


def test_kmeans_separates_red_vs_blue_into_two_teams():
    # مجموعتان واضحتان: أحمر (زيّ الفريق الأول) وأزرق (زيّ الفريق الثاني) BGR
    colors = {
        1: (10.0, 10.0, 200.0),   # أحمر
        2: (15.0, 12.0, 195.0),   # أحمر قريب
        3: (200.0, 10.0, 10.0),   # أزرق
        4: (195.0, 15.0, 12.0),   # أزرق قريب
    }
    classifier = TeamClassifier()
    teams = classifier.classify(colors)

    assert teams[1] == teams[2]
    assert teams[3] == teams[4]
    assert teams[1] != teams[3]
    assert set(teams.values()) == {"A", "B"}


def test_single_player_gets_team_a():
    classifier = TeamClassifier()
    teams = classifier.classify({1: (100.0, 100.0, 100.0)})
    assert teams == {1: "A"}


def test_empty_input_returns_empty_dict():
    classifier = TeamClassifier()
    assert classifier.classify({}) == {}


def test_identical_colors_all_assigned_team_a():
    colors = {1: (50.0, 50.0, 50.0), 2: (50.0, 50.0, 50.0), 3: (50.0, 50.0, 50.0)}
    classifier = TeamClassifier()
    teams = classifier.classify(colors)
    assert all(t == "A" for t in teams.values())
