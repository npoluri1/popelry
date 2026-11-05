"""Astrology endpoints — horoscope, kundli, matching, reports.

Internal only: the Spring Boot backend and the web app's server routes are the
public surfaces, exactly like intake. Everything computed here is deterministic
(no provider call), so these endpoints keep working during an LLM outage —
which is what makes them safe to feature on the home page of a demo.

Every response carries `disclosure: "ai_assistant"` and a disclaimer. That is
not decoration: presenting generated content as an astrologer's reading would
break the platform's own AI-labelling rule.
"""

from __future__ import annotations

from datetime import UTC, date, datetime

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator

from app.astrology.chart import RASHIS, BirthChart, build_chart
from app.astrology.content import (
    PERIODS,
    REPORT_KINDS,
    generate_horoscope,
    generate_report,
)
from app.astrology.milan import match_charts

router = APIRouter()

BIRTH_MIN = date(1900, 1, 1)


def _validate_birth_date(value: date) -> date:
    today = datetime.now(UTC).date()
    if value < BIRTH_MIN or value > today:
        raise ValueError("birth_date must be between 1900-01-01 and today")
    return value


def _validate_time(value: str) -> str:
    try:
        hour_str, minute_str = value.split(":")
        hour, minute = int(hour_str), int(minute_str)
    except (ValueError, AttributeError) as exc:
        raise ValueError("birth_time must be HH:MM") from exc
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        raise ValueError("birth_time must be HH:MM")
    return f"{hour:02d}:{minute:02d}"


def _resolve_sign(sign: str | int) -> int:
    if isinstance(sign, int) or (isinstance(sign, str) and sign.strip().lstrip("-").isdigit()):
        index = int(sign)
        if 0 <= index <= 11:
            return index
        raise HTTPException(
            status_code=422,
            detail={"code": "VALIDATION_ERROR", "message": "sign must be 0..11"},
        )
    wanted = str(sign).strip().lower()
    for position, (sanskrit, english) in enumerate(RASHIS):
        if wanted in {sanskrit.lower(), english.lower()}:
            return position
    raise HTTPException(
        status_code=422,
        detail={"code": "VALIDATION_ERROR", "message": f"unknown sign: {sign}"},
    )


class BirthDetails(BaseModel):
    name: str = Field(default="", max_length=120)
    birth_date: date
    birth_time: str = Field(default="12:00", max_length=5)
    place: str = Field(default="", max_length=120)
    country_code: str = Field(default="IN", min_length=2, max_length=2)
    utc_offset_minutes: int = Field(default=330, ge=-720, le=840)

    @field_validator("birth_date")
    @classmethod
    def _check_date(cls, value: date) -> date:
        return _validate_birth_date(value)

    @field_validator("birth_time")
    @classmethod
    def _check_time(cls, value: str) -> str:
        return _validate_time(value)


class MatchRequest(BaseModel):
    boy: BirthDetails
    girl: BirthDetails


class ReportRequest(BaseModel):
    kind: str = "general"
    person: BirthDetails

    @field_validator("kind")
    @classmethod
    def _check_kind(cls, value: str) -> str:
        if value not in REPORT_KINDS:
            raise ValueError(f"kind must be one of {REPORT_KINDS}")
        return value


def _chart(details: BirthDetails) -> BirthChart:
    try:
        return build_chart(
            details.name or "Friend",
            details.birth_date,
            details.birth_time,
            details.place,
            details.country_code,
            details.utc_offset_minutes,
        )
    except (ValueError, IndexError) as exc:
        raise HTTPException(
            status_code=422,
            detail={"code": "VALIDATION_ERROR", "message": str(exc)},
        ) from None


@router.get("/horoscope")
async def horoscope(
    sign: str = "0", period: str = "daily", on: str | None = None
) -> dict[str, object]:
    """Daily/weekly/monthly/yearly horoscope for a rashi (name or index)."""
    if period not in PERIODS:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "VALIDATION_ERROR",
                "message": f"period must be one of {PERIODS}",
            },
        )
    if on:
        try:
            day = date.fromisoformat(on)
        except ValueError:
            raise HTTPException(
                status_code=422,
                detail={"code": "VALIDATION_ERROR", "message": "on must be YYYY-MM-DD"},
            ) from None
    else:
        day = datetime.now(UTC).date()
    if not BIRTH_MIN <= day <= date(2100, 12, 31):
        raise HTTPException(
            status_code=422,
            detail={"code": "VALIDATION_ERROR", "message": "on must be a sane date"},
        )
    return generate_horoscope(_resolve_sign(sign), period, day)


@router.post("/kundli")
async def kundli(details: BirthDetails) -> dict[str, object]:
    """Birth chart: lagna, moon sign, nakshatra, planets, doshas."""
    return _chart(details).as_dict()


@router.post("/match")
async def match(request: MatchRequest) -> dict[str, object]:
    """Ashtakoot 36-point compatibility between two birth charts."""
    boy = _chart(request.boy)
    girl = _chart(request.girl)
    return match_charts(boy, girl).as_dict()


@router.post("/report")
async def report(request: ReportRequest) -> dict[str, object]:
    """A structured AI report derived from the computed chart."""
    return generate_report(request.kind, _chart(request.person))
