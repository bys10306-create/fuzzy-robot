"""عقد نتيجة تحليل الفيديو المشترك بين محرك الرؤية والمنصة.

هذا هو الشكل الوحيد المسموح لتسليم نتيجة جلسة من Python إلى TypeScript.
أي تغيير في الحقول يتطلب تحديث ``libs/contracts/src/vision.ts`` واختبار العقد.

الاصطلاح: حقول Python بأسلوب snake_case، لكن التسلسل JSON يستخدم camelCase
(عبر ``alias_generator``) حتى يتطابق مع TypeScript مباشرة.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

SCHEMA_VERSION = "1.0"


class _ContractModel(BaseModel):
    """إعداد مشترك: camelCase في JSON، ورفض الحقول غير المعروفة."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
    )


class SourceInfo(_ContractModel):
    """مصدر الفيديو: رفع، مسار محلي، أو بثّ (لاحقًا)."""

    kind: Literal["upload", "local", "live"]
    url: str | None = None
    filename: str | None = None
    duration_sec: float = Field(ge=0)
    fps: float | None = Field(default=None, gt=0)


class PlayerMetrics(_ContractModel):
    """المقاييس المشتقة من الفيديو للاعب واحد."""

    avg_speed_mps: float = Field(default=0, ge=0)
    max_speed_mps: float = Field(default=0, ge=0)
    total_distance_m: float = Field(default=0, ge=0)
    sprint_count: int = Field(default=0, ge=0)
    possession_pct: float = Field(default=0, ge=0, le=100)
    passes: int = Field(default=0, ge=0)
    passes_received: int = Field(default=0, ge=0)
    dribbles: int = Field(default=0, ge=0)
    challenges_won: int = Field(default=0, ge=0)
    recoveries: int = Field(default=0, ge=0)
    jumps: int = Field(default=0, ge=0)
    headers: int = Field(default=0, ge=0)
    shots: int = Field(default=0, ge=0)
    max_shot_speed_mps: float = Field(default=0, ge=0)
    kick_events: int = Field(default=0, ge=0)


class PlayerAlert(_ContractModel):
    """تنبيه إصابة أو حمل زائد مرتبط بلاعب."""

    type: str
    severity: Literal["info", "warning", "critical"]
    timestamp: float = Field(ge=0)
    message: str
    disclaimer: str | None = None


class PlayerResult(_ContractModel):
    """لاعب واحد داخل نتيجة الجلسة."""

    track_id: int = Field(ge=0)
    team: str | None = None
    jersey_number: int | None = Field(default=None, ge=0, le=99)
    jersey_confidence: float | None = Field(default=None, ge=0, le=1)
    player_id: str | None = None
    metrics: PlayerMetrics
    alerts: list[PlayerAlert] = Field(default_factory=list)


class VisionEvent(_ContractModel):
    """حدث مستخرج من الفيديو (تمرير، تسديدة، التحام...)."""

    track_id: int | None = Field(default=None, ge=0)
    type: str
    timestamp: float = Field(ge=0)
    x: float | None = None
    y: float | None = None
    outcome: str | None = None
    confidence: float = Field(default=0.5, ge=0, le=1)
    clip_key: str | None = None


class ClipInfo(_ContractModel):
    """لقطة مقصوصة ومحفوظة، جاهزة للربط بملف اللاعب."""

    key: str
    player_id: str | None = None
    track_id: int | None = Field(default=None, ge=0)
    event_type: str | None = None
    start_sec: float = Field(ge=0)
    end_sec: float = Field(ge=0)
    duration_sec: float = Field(ge=0)
    thumbnail_key: str | None = None
    confidence: float = Field(default=0.5, ge=0, le=1)


class CalibrationInfo(_ContractModel):
    """طريقة تحويل البكسل إلى متر."""

    pixels_per_meter: float | None = Field(default=None, gt=0)
    method: str = "unknown"


class VisionSessionResult(_ContractModel):
    """العقد الكامل لنتيجة جلسة تحليل فيديو."""

    schema_version: Literal["1.0"] = SCHEMA_VERSION
    job_id: str
    academy_id: str
    camera_id: str | None = None
    source: SourceInfo
    started_at: str
    ended_at: str
    players: list[PlayerResult] = Field(default_factory=list)
    events: list[VisionEvent] = Field(default_factory=list)
    clips: list[ClipInfo] = Field(default_factory=list)
    calibration: CalibrationInfo = Field(default_factory=CalibrationInfo)
    warnings: list[str] = Field(default_factory=list)
    model_versions: dict[str, str] = Field(default_factory=dict)

    def to_json(self) -> str:
        """تسلسل JSON بأسماء camelCase، جاهز للإرسال للـAPI."""
        return self.model_dump_json(by_alias=True, exclude_none=False)


def _num(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _int(value: Any, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def build_session_result(
    report: dict[str, Any],
    *,
    job_id: str,
    academy_id: str,
    source: SourceInfo,
    camera_id: str | None = None,
    recorded_at: datetime | None = None,
    assignments: dict[int, dict[str, Any]] | None = None,
    events: list[dict[str, Any]] | None = None,
    clips: list[dict[str, Any]] | None = None,
    calibration: dict[str, Any] | None = None,
    warnings: list[str] | None = None,
    model_versions: dict[str, str] | None = None,
) -> VisionSessionResult:
    """تحويل مخرجات ``SessionReportBuilder.to_dict`` إلى العقد الموحّد.

    ``assignments`` يربط ``track_id`` بهوية اللاعب::

        {3: {"playerId": "uuid", "jerseyNumber": 10, "jerseyConfidence": 0.82}}

    ``events`` و``clips`` قوائم اختيارية؛ إن لم تُمرَّر تبقى فارغة.
    """
    assignments = assignments or {}
    duration = _num(report.get("duration_seconds"), 0.0)

    ended = recorded_at or datetime.now(timezone.utc)
    started = ended - timedelta(seconds=duration)

    players: list[PlayerResult] = []
    raw_alerts = report.get("alerts") or []
    alerts_by_track: dict[int, list[PlayerAlert]] = {}
    for raw in raw_alerts:
        if not isinstance(raw, dict):
            continue
        track_id = _int(raw.get("track_id"), -1)
        try:
            alert = PlayerAlert(
                type=str(raw.get("type", "unknown")),
                severity=str(raw.get("severity", "info")),  # type: ignore[arg-type]
                timestamp=max(0.0, _num(raw.get("timestamp"))),
                message=str(raw.get("message", "")),
                disclaimer=raw.get("disclaimer"),
            )
        except Exception:  # noqa: BLE001 - بيانات قديمة/غير متوافقة لا تُسقط الجلسة
            continue
        alerts_by_track.setdefault(track_id, []).append(alert)

    raw_players = report.get("players") or {}
    for key, raw in raw_players.items():
        if not isinstance(raw, dict):
            continue
        track_id = _int(key, -1)
        if track_id < 0:
            continue
        assignment = assignments.get(track_id, {})
        kick_events = raw.get("kick_events") or []
        jersey_number = assignment.get("jerseyNumber")
        jersey_confidence = assignment.get("jerseyConfidence")
        if jersey_number is None:
            # اقتراح OCR إن وُجد؛ التعيين اليدوي يتقدّم عليه.
            jersey_number = raw.get("jersey_number")
            jersey_confidence = raw.get("jersey_confidence")
        metrics = PlayerMetrics(
            avg_speed_mps=_num(raw.get("avg_speed_mps")),
            max_speed_mps=_num(raw.get("max_speed_mps")),
            total_distance_m=_num(raw.get("total_distance_m")),
            sprint_count=_int(raw.get("sprint_count")),
            possession_pct=min(100.0, max(0.0, _num(raw.get("possession_pct")))),
            passes=_int(raw.get("passes")),
            passes_received=_int(raw.get("passes_received")),
            dribbles=_int(raw.get("dribbles")),
            challenges_won=_int(raw.get("challenges_won")),
            recoveries=_int(raw.get("recoveries")),
            jumps=_int(raw.get("jumps")),
            headers=_int(raw.get("headers")),
            shots=_int(raw.get("shots")),
            max_shot_speed_mps=_num(raw.get("max_shot_speed_mps")),
            kick_events=len(kick_events) if isinstance(kick_events, list) else 0,
        )
        players.append(
            PlayerResult(
                track_id=track_id,
                team=raw.get("team"),
                jersey_number=jersey_number,
                jersey_confidence=jersey_confidence,
                player_id=assignment.get("playerId"),
                metrics=metrics,
                alerts=alerts_by_track.get(track_id, []),
            )
        )

    players.sort(key=lambda p: p.track_id)

    parsed_events: list[VisionEvent] = []
    for raw in events or []:
        try:
            parsed_events.append(VisionEvent.model_validate(raw))
        except Exception:  # noqa: BLE001
            continue

    parsed_clips: list[ClipInfo] = []
    for raw in clips or []:
        try:
            parsed_clips.append(ClipInfo.model_validate(raw))
        except Exception:  # noqa: BLE001
            continue

    return VisionSessionResult(
        job_id=job_id,
        academy_id=academy_id,
        camera_id=camera_id,
        source=source,
        started_at=started.isoformat(),
        ended_at=ended.isoformat(),
        players=players,
        events=parsed_events,
        clips=parsed_clips,
        calibration=CalibrationInfo.model_validate(calibration or {}),
        warnings=list(warnings or []),
        model_versions=dict(model_versions or {}),
    )
