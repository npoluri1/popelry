"""Tests for the astrology endpoints and the computation behind them.

The route tests go through the ASGI app (so validation, error envelopes and
router registration are all exercised); the unit tests pin the ephemeris to
values that are checkable by hand — the J2000 epoch, the ayanamsa, and the
sidereal sun-sign boundaries that decide whether a chart is credible at all.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.astrology.chart import (
    ascendant_tropical,
    ayanamsa,
    build_chart,
    degree_in_sign,
    julian_day,
    nakshatra_of,
    planet_longitude_tropical,
    rashi_of,
    resolve_place,
    sun_longitude_tropical,
)
from app.astrology.content import generate_horoscope, generate_report
from app.astrology.milan import NADI_BY_NAKSHATRA, YONI_ANIMALS, match_births
from app.main import app

client = TestClient(app)

BOY = {
    "name": "Aarav",
    "birth_date": "1992-04-15",
    "birth_time": "06:30",
    "place": "Mumbai",
    "country_code": "IN",
    "utc_offset_minutes": 330,
}
GIRL = {
    "name": "Diya",
    "birth_date": "1994-11-02",
    "birth_time": "18:45",
    "place": "Singapore",
    "country_code": "SG",
    "utc_offset_minutes": 480,
}


# ---------------------------------------------------------------- ephemeris


def test_julian_day_at_j2000() -> None:
    moment = datetime(2000, 1, 1, 12, 0, tzinfo=UTC)
    assert julian_day(moment) == pytest.approx(2451545.0, abs=1e-9)


def test_julian_day_rejects_naive_datetime() -> None:
    with pytest.raises(ValueError, match="timezone-aware"):
        julian_day(datetime(2000, 1, 1, 12, 0))  # noqa: DTZ001 — deliberately naive


def test_ayanamsa_near_j2000() -> None:
    assert ayanamsa(2451545.0) == pytest.approx(23.8523, abs=0.01)
    # Lahiri increases ~0.014°/year.
    assert ayanamsa(2451545.0 + 3652.5) - ayanamsa(2451545.0) == pytest.approx(0.1397, abs=0.01)


def test_sun_longitude_at_j2000() -> None:
    d = 2451545.0 - 2451543.5
    lon, radius = sun_longitude_tropical(d)
    # Early January: the tropical sun sits near 280°.
    assert 278.0 <= lon <= 282.0
    assert 0.98 <= radius <= 1.02


def test_sun_longitude_wraps() -> None:
    assert 0.0 <= sun_longitude_tropical(500.0)[0] < 360.0


def test_moon_daily_motion_is_realistic() -> None:
    lon_today = planet_longitude_tropical("Moon", 1000.0)
    lon_yesterday = planet_longitude_tropical("Moon", 999.0)
    motion = (lon_today - lon_yesterday) % 360.0
    # The Moon moves ~11-15 degrees per day.
    assert 11.0 <= motion <= 15.0


@pytest.mark.parametrize("planet", ["Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn"])
def test_planet_longitudes_stay_on_the_ecliptic(planet: str) -> None:
    assert 0.0 <= planet_longitude_tropical(planet, 12345.6) < 360.0


def test_ascendant_range_and_latitude_sensitivity() -> None:
    first = ascendant_tropical(0.0, 19.0, 2451545.0)
    second = ascendant_tropical(0.0, -33.0, 2451545.0)
    assert 0.0 <= first < 360.0
    assert 0.0 <= second < 360.0
    assert first != second


def test_rashi_and_sign_degree_edges() -> None:
    assert rashi_of(0.0) == 0
    assert rashi_of(359.99) == 11
    assert rashi_of(30.0) == 1
    assert degree_in_sign(359.0) == pytest.approx(29.0)


def test_nakshatra_and_pada_boundaries() -> None:
    assert nakshatra_of(0.0) == (0, 1)
    assert nakshatra_of(13.3) == (0, 4)
    assert nakshatra_of(13.4)[0] == 1
    assert nakshatra_of(359.9) == (26, 4)


def test_place_resolution() -> None:
    lat, lon, resolved = resolve_place("Mumbai", "IN")
    assert resolved == "exact"
    assert lat == pytest.approx(19.076, abs=0.01)
    lat, lon, resolved = resolve_place("Some Village", "IN")
    assert resolved == "approximate"
    assert lon == pytest.approx(79.0, abs=0.5)
    lat, lon, resolved = resolve_place("singapore", "SG")
    assert resolved == "exact"
    assert lat == pytest.approx(1.3521, abs=0.01)


# ------------------------------------------------------------------ charts


def test_sun_sign_matches_sidereal_calendar() -> None:
    # Sidereal sun enters Mesha around 14 April: an 15 April birth is Mesha.
    april = build_chart("A", date(2000, 4, 15), "12:00", "Delhi", "IN", 330)
    assert april.sun_rashi == 0
    june = build_chart("B", date(2000, 6, 15), "12:00", "Delhi", "IN", 330)
    assert june.sun_rashi == 2
    december = build_chart("C", date(2000, 12, 20), "12:00", "Delhi", "IN", 330)
    assert december.sun_rashi == 8


def test_chart_structure_and_whole_sign_houses() -> None:
    chart = build_chart("Aarav", date(1992, 4, 15), "06:30", "Mumbai", "IN", 330)
    payload = chart.as_dict()
    assert payload["location_resolved"] == "exact"
    assert set(payload["doshas"]) <= {"MANGAL"}
    assert len(payload["planets"]) == 9
    for planet in payload["planets"]:
        assert 1 <= planet["house"] <= 12
        assert 0 <= planet["rashi_index"] <= 11
        assert 0.0 <= planet["degree_in_sign"] < 30.0
    # Whole-sign: every planet's house is consistent with lagna + rashi offset.
    lagna_index = payload["lagna"]["rashi_index"]
    for planet in payload["planets"]:
        assert planet["house"] == (planet["rashi_index"] - lagna_index + 12) % 12 + 1
    # Rahu and Ketu are always retrograde and always opposite.
    rahu = next(p for p in payload["planets"] if p["name"] == "Rahu")
    ketu = next(p for p in payload["planets"] if p["name"] == "Ketu")
    assert rahu["retrograde"] and ketu["retrograde"]
    assert (rahu["rashi_index"] - ketu["rashi_index"]) % 12 == 6


def test_chart_unknown_place_falls_back_and_says_so() -> None:
    chart = build_chart("X", date(1995, 2, 1), "10:00", "Nowhere", "SG", 480)
    assert chart.location_resolved == "approximate"


def test_mangal_dosha_detected_for_some_birth_times() -> None:
    times = [f"00:{minute:02d}" for minute in range(0, 60, 5)]
    found = any(
        "MANGAL" in build_chart("M", date(1990, 8, 1), t, "Chennai", "IN", 330).doshas
        for t in times
    )
    assert found, "expected at least one birth hour with Mars in a dosha house"


# --------------------------------------------------------------- horoscope


def test_horoscope_route_per_sign_and_period() -> None:
    for period in ("daily", "weekly", "monthly", "yearly"):
        response = client.get(
            "/internal/v1/astrology/horoscope",
            params={"sign": "Taurus", "period": period, "on": "2026-10-03"},
        )
        assert response.status_code == 200
        body = response.json()
        assert body["sign"] == "Vrishabha"
        assert body["period"] == period
        assert body["disclosure"] == "ai_assistant"
        assert "disclaimer" in body
        assert body["lucky"]["number"] in range(1, 10)


def test_horoscope_sign_accepts_index_and_sanskrit() -> None:
    for sign in ("0", "7", "Mesha", "scorpio"):
        assert (
            client.get("/internal/v1/astrology/horoscope", params={"sign": sign}).status_code == 200
        )


def test_horoscope_is_deterministic_for_a_day() -> None:
    first = client.get(
        "/internal/v1/astrology/horoscope",
        params={"sign": "3", "period": "daily", "on": "2026-10-03"},
    ).json()
    second = client.get(
        "/internal/v1/astrology/horoscope",
        params={"sign": "3", "period": "daily", "on": "2026-10-03"},
    ).json()
    assert first == second


def test_horoscope_rejects_bad_inputs() -> None:
    assert (
        client.get(
            "/internal/v1/astrology/horoscope", params={"sign": "0", "period": "hourly"}
        ).status_code
        == 422
    )
    assert (
        client.get(
            "/internal/v1/astrology/horoscope", params={"sign": "Virgo", "period": "daily"}
        ).status_code
        == 200
    )
    assert (
        client.get(
            "/internal/v1/astrology/horoscope", params={"sign": "99", "period": "daily"}
        ).status_code
        == 422
    )
    assert (
        client.get(
            "/internal/v1/astrology/horoscope",
            params={"sign": "0", "period": "daily", "on": "not-a-date"},
        ).status_code
        == 422
    )
    assert (
        client.get(
            "/internal/v1/astrology/horoscope",
            params={"sign": "0", "period": "daily", "on": "1800-01-01"},
        ).status_code
        == 422
    )


def test_generate_horoscope_validates_arguments() -> None:
    with pytest.raises(ValueError, match="sign_index"):
        generate_horoscope(12, "daily", date(2026, 1, 1))
    with pytest.raises(ValueError, match="period"):
        generate_horoscope(0, "hourly", date(2026, 1, 1))


# ------------------------------------------------------------------ kundli


def test_kundli_route_returns_a_full_chart() -> None:
    response = client.post("/internal/v1/astrology/kundli", json=BOY)
    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Aarav"
    assert body["moon_sign"]["rashi"] in {
        "Mesha",
        "Vrishabha",
        "Mithuna",
        "Karka",
        "Simha",
        "Kanya",
        "Tula",
        "Vrishchika",
        "Dhanu",
        "Makara",
        "Kumbha",
        "Meena",
    }
    assert 1 <= body["nakshatra"]["pada"] <= 4
    assert len(body["planets"]) == 9
    assert body["lagna"]["element"] in {"fire", "earth", "air", "water"}


def test_kundli_rejects_future_birth_date() -> None:
    tomorrow = datetime.now(UTC).date() + timedelta(days=1)
    payload = dict(BOY, birth_date=tomorrow.isoformat())
    assert client.post("/internal/v1/astrology/kundli", json=payload).status_code == 422
    payload = dict(BOY, birth_date="1899-01-01")
    assert client.post("/internal/v1/astrology/kundli", json=payload).status_code == 422


def test_kundli_rejects_bad_time_and_offset() -> None:
    payload = dict(BOY, birth_time="25:99")
    assert client.post("/internal/v1/astrology/kundli", json=payload).status_code == 422
    payload = dict(BOY, birth_time="garbage")
    assert client.post("/internal/v1/astrology/kundli", json=payload).status_code == 422
    payload = dict(BOY, utc_offset_minutes=5000)
    assert client.post("/internal/v1/astrology/kundli", json=payload).status_code == 422


# ------------------------------------------------------------------ match


def test_match_route_scores_out_of_36() -> None:
    response = client.post("/internal/v1/astrology/match", json={"boy": BOY, "girl": GIRL})
    assert response.status_code == 200
    body = response.json()
    assert body["max_score"] == 36
    assert 0.0 <= body["score"] <= 36.0
    assert body["band"] in {"NOT_RECOMMENDED", "ACCEPTABLE", "VERY_GOOD", "EXCELLENT"}
    assert len(body["kootas"]) == 8
    assert sum(k["max"] for k in body["kootas"]) == 36
    assert body["percent"] == pytest.approx(100 * body["score"] / 36, abs=0.1)


def test_match_same_birth_is_deterministic_and_flags_nadi() -> None:
    first = client.post("/internal/v1/astrology/match", json={"boy": BOY, "girl": BOY}).json()
    second = client.post("/internal/v1/astrology/match", json={"boy": BOY, "girl": BOY}).json()
    assert first == second
    assert "NADI" in first["doshas"]
    nadi = next(k for k in first["kootas"] if k["key"] == "nadi")
    assert nadi["points"] == 0


def test_match_rejects_incomplete_payload() -> None:
    assert client.post("/internal/v1/astrology/match", json={"boy": BOY}).status_code == 422


def test_match_births_helper() -> None:
    from datetime import date as _date

    result = match_births(
        "A",
        _date(1992, 4, 15),
        "06:30",
        "Mumbai",
        "B",
        _date(1994, 11, 2),
        "18:45",
        "Singapore",
        "IN",
        330,
    )
    assert result.max_score == 36
    assert len(result.boy_nakshatra) > 0


def test_nadi_and_yoni_tables_are_well_formed() -> None:
    assert len(NADI_BY_NAKSHATRA) == 27
    assert set(NADI_BY_NAKSHATRA) == {"Aadi", "Madhya", "Antya"}
    assert len(YONI_ANIMALS) == 27
    assert len(set(YONI_ANIMALS)) >= 12


# ------------------------------------------------------------------ report


def test_report_route_kinds() -> None:
    for kind in ("career", "love", "marriage", "general"):
        response = client.post("/internal/v1/astrology/report", json={"kind": kind, "person": GIRL})
        assert response.status_code == 200
        body = response.json()
        assert body["kind"] == kind
        assert body["disclosure"] == "ai_assistant"
        assert body["sections"]
        headings = [s["heading"] for s in body["sections"]]
        assert "Overview" in headings and "Strengths" in headings
        if kind == "career":
            assert "Work" in headings
        if kind in {"love", "marriage"}:
            assert "Partnership" in headings


def test_report_rejects_unknown_kind() -> None:
    response = client.post(
        "/internal/v1/astrology/report", json={"kind": "gambling", "person": GIRL}
    )
    assert response.status_code == 422


def test_report_mentions_mangal_dosha_when_present() -> None:
    # Find a birth time with Mangal dosha, then assert the report says so.
    mangal_chart = None
    for minute in range(0, 24 * 60, 17):
        hour, minute_of_day = divmod(minute, 60)
        chart = build_chart(
            "M",
            date(1988, 3, 9),
            f"{hour:02d}:{minute_of_day:02d}",
            "Pune",
            "IN",
            330,
        )
        if "MANGAL" in chart.doshas:
            mangal_chart = chart
            break
    assert mangal_chart is not None
    body = generate_report("marriage", mangal_chart)
    partnership = next(s for s in body["sections"] if s["heading"] == "Partnership")
    assert "Mangal dosha" in partnership["body"]


def test_generate_report_validates_kind() -> None:
    chart = build_chart("A", date(1992, 4, 15), "06:30", "Mumbai", "IN", 330)
    with pytest.raises(ValueError, match="kind"):
        generate_report("careerless", chart)


def test_astrology_router_is_registered() -> None:
    paths = set(app.openapi()["paths"])
    assert "/internal/v1/astrology/horoscope" in paths
    assert "/internal/v1/astrology/kundli" in paths
    assert "/internal/v1/astrology/match" in paths
    assert "/internal/v1/astrology/report" in paths
