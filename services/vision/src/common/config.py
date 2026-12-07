"""تحميل الإعدادات من config/config.yaml."""
from __future__ import annotations

import logging
from pathlib import Path

import yaml


def load_config(path: str | Path = "config/config.yaml") -> dict:
    p = Path(path)
    if not p.exists():
        raise FileNotFoundError(
            f"ملف الإعدادات غير موجود: {p}. انسخ config/config.example.yaml إليه أولاً."
        )
    with p.open("r", encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def setup_logging(level: str = "INFO") -> None:
    logging.basicConfig(
        level=getattr(logging, level.upper(), logging.INFO),
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
