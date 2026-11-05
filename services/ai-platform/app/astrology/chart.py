"""Vedic astrology computation — ephemeris, birth chart, dosha detection.

Everything here is deterministic arithmetic over the moment of birth: no model
call, no randomness. Positions come from Schlyter's low-precision planetary
algorithm (accurate to a few hundredths of a degree for the Sun and Moon, well
inside one arc-minute of the nakshatra boundaries that matter here), and the
zodiac is the sidereal one — the ayanamsa is subtracted because this product's
audience reads Mesha, not Aries.

The output is a *proposal* like every other AI-adjacent surface here: it is
labelled AI-generated and carries a disclaimer that it is guidance for
reflection, not professional advice. Nothing computed here may be presented as
an astrologer's reading (FSD: AI is always labelled; AI never impersonates a
professional).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, timezone

# (Sanskrit, English) — the order is the ecliptic, starting at 0°.
RASHIS: list[tuple[str, str]] = [
    ("Mesha", "Aries"),
    ("Vrishabha", "Taurus"),
    ("Mithuna", "Gemini"),
    ("Karka", "Cancer"),
    ("Simha", "Leo"),
    ("Kanya", "Virgo"),
    ("Tula", "Libra"),
    ("Vrishchika", "Scorpio"),
    ("Dhanu", "Sagittarius"),
    ("Makara", "Capricorn"),
    ("Kumbha", "Aquarius"),
    ("Meena", "Pisces"),
]

RASHI_LORDS = [
    "Mars",
    "Venus",
    "Mercury",
    "Moon",
    "Sun",
    "Mercury",
    "Venus",
    "Mars",
    "Jupiter",
    "Saturn",
    "Saturn",
    "Jupiter",
]

RASHI_ELEMENTS = [
    "fire",
    "earth",
    "air",
    "water",
    "fire",
    "earth",
    "air",
    "water",
    "fire",
    "earth",
    "air",
    "water",
]

RASHI_QUALITIES = [
    "cardinal",
    "fixed",
    "mutable",
    "cardinal",
    "fixed",
    "mutable",
    "cardinal",
    "fixed",
    "mutable",
    "cardinal",
    "fixed",
    "mutable",
]

# Traditional numerology per rashi, used for the lucky-number tile.
RASHI_NUMBERS = [9, 6, 5, 2, 1, 5, 6, 8, 3, 8, 3, 7]
RASHI_COLORS = [
    "red",
    "white",
    "green",
    "pearl white",
    "gold",
    "grey",
    "white",
    "crimson",
    "yellow",
    "indigo",
    "blue",
    "sea green",
]
RASHI_DAYS = [
    "Tuesday",
    "Friday",
    "Wednesday",
    "Monday",
    "Sunday",
    "Wednesday",
    "Friday",
    "Tuesday",
    "Thursday",
    "Saturday",
    "Saturday",
    "Thursday",
]

NAKSHATRAS = [
    "Ashwini",
    "Bharani",
    "Krittika",
    "Rohini",
    "Mrigashira",
    "Ardra",
    "Punarvasu",
    "Pushya",
    "Ashlesha",
    "Magha",
    "Purva Phalguni",
    "Uttara Phalguni",
    "Hasta",
    "Chitra",
    "Swati",
    "Vishakha",
    "Anuradha",
    "Jyeshtha",
    "Moola",
    "Purva Ashadha",
    "Uttara Ashadha",
    "Shravana",
    "Dhanishta",
    "Shatabhisha",
    "Purva Bhadrapada",
    "Uttara Bhadrapada",
    "Revati",
]

NAKSHATRA_SPAN = 360.0 / 27.0  # 13°20'

PLANET_ORDER = [
    "Sun",
    "Moon",
    "Mars",
    "Mercury",
    "Jupiter",
    "Venus",
    "Saturn",
    "Rahu",
    "Ketu",
]

# Whole-sign house occupants that constitute Mangal dosha (1-based houses).
MANGAL_HOUSES = {1, 2, 4, 7, 8, 12}

# Cities we can resolve without a geocoder. The MVP is India + Singapore; an
# unknown place falls back to the country centroid and says so in the response
# rather than silently pretending precision it does not have.
CITIES: dict[str, tuple[float, float]] = {
    "mumbai": (19.0760, 72.8777),
    "bombay": (19.0760, 72.8777),
    "delhi": (28.6139, 77.2090),
    "new delhi": (28.6139, 77.2090),
    "bengaluru": (12.9716, 77.5946),
    "bangalore": (12.9716, 77.5946),
    "hyderabad": (17.3850, 78.4867),
    "chennai": (13.0827, 80.2707),
    "kolkata": (22.5726, 88.3639),
    "calcutta": (22.5726, 88.3639),
    "pune": (18.5204, 73.8567),
    "ahmedabad": (23.0225, 72.5714),
    "jaipur": (26.9124, 75.7873),
    "lucknow": (26.8467, 80.9462),
    "surat": (21.1702, 72.8311),
    "indore": (22.7196, 75.8577),
    "bhopal": (23.2599, 77.4126),
    "patna": (25.5941, 85.1376),
    "nagpur": (21.1458, 79.0882),
    "thane": (19.2183, 72.9781),
    "gurugram": (28.4595, 77.0266),
    "gurgaon": (28.4595, 77.0266),
    "noida": (28.5355, 77.3910),
    "coimbatore": (11.0168, 76.9558),
    "kochi": (9.9312, 76.2673),
    "cochin": (9.9312, 76.2673),
    "madurai": (9.9252, 78.1198),
    "thiruvananthapuram": (8.5241, 76.9366),
    "visakhapatnam": (17.6868, 83.2185),
    "vijayawada": (16.5062, 80.6480),
    "varanasi": (25.3176, 82.9739),
    "agra": (27.1767, 78.0081),
    "chandigarh": (30.7333, 76.7794),
    "amritsar": (31.6340, 74.8723),
    "dehradun": (30.3165, 78.0322),
    "ranchi": (23.3441, 85.3096),
    "raipur": (21.2514, 81.6296),
    "guwahati": (26.1445, 91.7362),
    "srinagar": (34.0837, 74.7973),
    "mysuru": (12.2958, 76.6394),
    "mysore": (12.2958, 76.6394),
    "tirupati": (13.6288, 79.4192),
    "ranchi ": (23.3441, 85.3096),
    "singapore": (1.3521, 103.8198),
}

COUNTRY_FALLBACK: dict[str, tuple[float, float]] = {
    "IN": (22.35, 79.0),
    "SG": (1.3521, 103.8198),
}


def _norm(deg: float) -> float:
    return deg % 360.0


def _rad(deg: float) -> float:
    return math.radians(deg)


def _deg(rad: float) -> float:
    return math.degrees(rad)


def julian_day(moment: datetime) -> float:
    """Julian day number for an aware UTC instant."""
    if moment.tzinfo is None:
        raise ValueError("moment must be timezone-aware")
    utc = moment.astimezone(UTC)
    year = utc.year
    month = utc.month
    if month <= 2:
        year -= 1
        month += 12
    day = utc.day
    hour = utc.hour + utc.minute / 60.0 + utc.second / 3600.0 + utc.microsecond / 3.6e9
    a = year // 100
    b = 2 - a + a // 4
    return int(365.25 * (year + 4716)) + int(30.6001 * (month + 1)) + day + b - 1524.5 + hour / 24.0


def ayanamsa(jd: float) -> float:
    """Lahiri ayanamsa, linear approximation around J2000 (±0.05° over a century)."""
    years = (jd - 2451545.0) / 365.25
    return 23.8523 + 0.013969 * years


def _kepler(mean_anomaly_deg: float, eccentricity: float) -> float:
    """Solve Kepler's equation by fixed-point iteration (adequate for e < 0.2)."""
    m = _rad(mean_anomaly_deg)
    e_anom = m + eccentricity * math.sin(m)
    for _ in range(8):
        e_anom = m + eccentricity * math.sin(e_anom)
    return _deg(e_anom)


def sun_longitude_tropical(d: float) -> tuple[float, float]:
    """Sun's geocentric ecliptic longitude and radius vector (tropical)."""
    w = 282.9404 + 4.70935e-5 * d
    e = 0.016709 - 1.151e-9 * d
    m = _norm(356.0470 + 0.9856002585 * d)
    e_anom = _rad(_kepler(m, e))
    x = math.cos(e_anom) - e
    y = math.sin(e_anom) * math.sqrt(1 - e * e)
    r = math.hypot(x, y)
    v = _deg(math.atan2(y, x))
    return _norm(v + w), r


def _sun_mean_longitude(d: float) -> float:
    w = 282.9404 + 4.70935e-5 * d
    m = _norm(356.0470 + 0.9856002585 * d)
    return _norm(w + m)


def moon_longitude_tropical(d: float) -> float:
    """Moon's geocentric ecliptic longitude (tropical), main perturbations."""
    n = _norm(125.1228 - 0.0529538083 * d)
    i = 5.1454
    w = _norm(318.0634 + 0.1643573223 * d)
    a = 60.2666
    e = 0.054900
    m = _norm(115.3654 + 13.0649929509 * d)

    e_anom = _rad(_kepler(m, e))
    x = a * (math.cos(e_anom) - e)
    y = a * math.sqrt(1 - e * e) * math.sin(e_anom)
    r = math.hypot(x, y)
    v = _deg(math.atan2(y, x))

    vw = _rad(v + w)
    nr = _rad(n)
    ir = _rad(i)
    xh = r * (math.cos(nr) * math.cos(vw) - math.sin(nr) * math.sin(vw) * math.cos(ir))
    yh = r * (math.sin(nr) * math.cos(vw) + math.cos(nr) * math.sin(vw) * math.cos(ir))
    lon = _deg(math.atan2(yh, xh))

    # Main perturbations (Schlyter). The largest exceed 1°, so skipping them
    # would move the Moon across a nakshatra boundary.
    ls = _sun_mean_longitude(d)
    lm = _norm(n + w + m)
    ms = _norm(356.0470 + 0.9856002585 * d)
    mm = m
    d_angle = _norm(lm - ls)
    f = _norm(lm - n)

    lon += (
        -1.274 * math.sin(_rad(mm - 2 * d_angle))
        + 0.658 * math.sin(_rad(2 * d_angle))
        - 0.186 * math.sin(_rad(ms))
        - 0.059 * math.sin(_rad(2 * mm - 2 * d_angle))
        - 0.057 * math.sin(_rad(mm - 2 * d_angle + ms))
        + 0.053 * math.sin(_rad(mm + 2 * d_angle))
        + 0.046 * math.sin(_rad(2 * d_angle - ms))
        + 0.041 * math.sin(_rad(mm - ms))
        - 0.035 * math.sin(_rad(d_angle))
        - 0.031 * math.sin(_rad(mm + ms))
        - 0.015 * math.sin(_rad(2 * f - 2 * d_angle))
        + 0.011 * math.sin(_rad(mm - 4 * d_angle))
    )
    return _norm(lon)


@dataclass(frozen=True)
class _Orbit:
    node: tuple[float, float]
    inclination: tuple[float, float]
    periapsis: tuple[float, float]
    semi_major: float
    eccentricity: tuple[float, float]
    mean_anomaly: tuple[float, float]


_ORBITS: dict[str, _Orbit] = {
    "Mercury": _Orbit(
        (48.3313, 3.24587e-5),
        (7.0047, 5.00e-8),
        (29.1241, 1.01444e-5),
        0.387098,
        (0.205635, 5.59e-10),
        (168.6562, 4.0923344368),
    ),
    "Venus": _Orbit(
        (76.6799, 2.46590e-5),
        (3.3946, 2.75e-8),
        (54.8910, 1.38374e-5),
        0.723330,
        (0.006773, -1.302e-9),
        (48.0052, 1.6021302244),
    ),
    "Mars": _Orbit(
        (49.5574, 2.11081e-5),
        (1.8497, -1.78e-8),
        (286.5016, 2.92961e-5),
        1.523688,
        (0.093405, 2.516e-9),
        (18.6021, 0.5240207766),
    ),
    "Jupiter": _Orbit(
        (100.4542, 2.76854e-5),
        (1.3030, -1.557e-7),
        (273.8777, 1.64505e-5),
        5.20256,
        (0.048498, 4.469e-9),
        (19.8950, 0.0830853001),
    ),
    "Saturn": _Orbit(
        (113.6634, 2.38980e-5),
        (2.4886, -1.081e-7),
        (339.3939, 2.97661e-5),
        9.55475,
        (0.055546, -9.499e-9),
        (316.9670, 0.0334442282),
    ),
}


def _heliocentric(orbit: _Orbit, d: float) -> tuple[float, float]:
    n = _norm(orbit.node[0] + orbit.node[1] * d)
    i = orbit.inclination[0] + orbit.inclination[1] * d
    w = _norm(orbit.periapsis[0] + orbit.periapsis[1] * d)
    e = orbit.eccentricity[0] + orbit.eccentricity[1] * d
    m = _norm(orbit.mean_anomaly[0] + orbit.mean_anomaly[1] * d)

    e_anom = _rad(_kepler(m, e))
    xp = orbit.semi_major * (math.cos(e_anom) - e)
    yp = orbit.semi_major * math.sqrt(1 - e * e) * math.sin(e_anom)

    # Rotate from the periapsis frame to the ecliptic: first by the argument
    # of periapsis, then by the node, then flatten by the inclination.
    wr, nr, ir = _rad(w), _rad(n), _rad(i)
    x_peri = xp * math.cos(wr) - yp * math.sin(wr)
    y_peri = xp * math.sin(wr) + yp * math.cos(wr)
    xh = x_peri * math.cos(nr) - y_peri * math.sin(nr) * math.cos(ir)
    yh = x_peri * math.sin(nr) + y_peri * math.cos(nr) * math.cos(ir)
    return xh, yh


def _sun_geocentric_xy(d: float) -> tuple[float, float]:
    lon, r = sun_longitude_tropical(d)
    return r * math.cos(_rad(lon)), r * math.sin(_rad(lon))


def planet_longitude_tropical(name: str, d: float) -> float:
    """Geocentric ecliptic longitude (tropical) of a planet, in degrees."""
    if name == "Sun":
        return sun_longitude_tropical(d)[0]
    if name == "Moon":
        return moon_longitude_tropical(d)
    orbit = _ORBITS[name]
    xh, yh = _heliocentric(orbit, d)
    # Geocentric = heliocentric(planet) - heliocentric(Earth), and the Sun's
    # geocentric vector is exactly -heliocentric(Earth) — so adding the Sun's
    # position converts both inner and outer planets in one step.
    xs, ys = _sun_geocentric_xy(d)
    return _norm(_deg(math.atan2(yh + ys, xh + xs)))


def mean_node_longitude(d: float) -> float:
    """Rahu (mean lunar node), tropical. Ketu is opposite."""
    return _norm(125.1228 - 0.0529538083 * d)


def sidereal(longitude: float, jd: float) -> float:
    return _norm(longitude - ayanamsa(jd))


def rashi_of(longitude: float) -> int:
    return int(longitude // 30.0) % 12


def degree_in_sign(longitude: float) -> float:
    return longitude % 30.0


def nakshatra_of(longitude: float) -> tuple[int, int]:
    """(nakshatra index 0-26, pada 1-4)."""
    index = int(longitude / NAKSHATRA_SPAN) % 27
    within = longitude % NAKSHATRA_SPAN
    pada = int(within / (NAKSHATRA_SPAN / 4.0)) + 1
    return index, min(pada, 4)


def local_sidereal_time(jd: float, longitude_east: float) -> float:
    gmst = 280.46061837 + 360.98564736629 * (jd - 2451545.0)
    return _norm(gmst + longitude_east)


def ascendant_tropical(lst_deg: float, latitude: float, jd: float) -> float:
    """Tropical ecliptic longitude of the ascendant."""
    theta = _rad(lst_deg)
    eps = _rad(23.4393 - 3.563e-7 * (jd - 2451543.5))
    lat = _rad(latitude)
    numerator = math.cos(theta)
    denominator = -(math.sin(theta) * math.cos(eps) + math.tan(lat) * math.sin(eps))
    angle = math.atan2(numerator, denominator)
    return _norm(_deg(angle))


@dataclass(frozen=True)
class PlanetPosition:
    name: str
    longitude_sidereal: float
    rashi: int
    house: int
    retrograde: bool

    def as_dict(self) -> dict[str, object]:
        return {
            "name": self.name,
            "rashi": RASHIS[self.rashi][0],
            "rashi_en": RASHIS[self.rashi][1],
            "rashi_index": self.rashi,
            "degree_in_sign": round(degree_in_sign(self.longitude_sidereal), 2),
            "house": self.house,
            "retrograde": self.retrograde,
        }


@dataclass(frozen=True)
class BirthChart:
    name: str
    birth_local: str
    place: str
    location_resolved: str
    lagna: int
    lagna_degree: float
    moon_rashi: int
    moon_longitude: float
    nakshatra: int
    pada: int
    sun_rashi: int
    planets: tuple[PlanetPosition, ...]
    doshas: tuple[str, ...]

    def as_dict(self) -> dict[str, object]:
        return {
            "name": self.name,
            "birth_local": self.birth_local,
            "place": self.place,
            "location_resolved": self.location_resolved,
            "lagna": {
                "rashi": RASHIS[self.lagna][0],
                "rashi_en": RASHIS[self.lagna][1],
                "rashi_index": self.lagna,
                "degree_in_sign": round(self.lagna_degree, 2),
                "lord": RASHI_LORDS[self.lagna],
                "element": RASHI_ELEMENTS[self.lagna],
                "quality": RASHI_QUALITIES[self.lagna],
            },
            "moon_sign": {
                "rashi": RASHIS[self.moon_rashi][0],
                "rashi_en": RASHIS[self.moon_rashi][1],
                "rashi_index": self.moon_rashi,
                "degree_in_sign": round(degree_in_sign(self.moon_longitude), 2),
            },
            "sun_sign": {
                "rashi": RASHIS[self.sun_rashi][0],
                "rashi_en": RASHIS[self.sun_rashi][1],
                "rashi_index": self.sun_rashi,
            },
            "nakshatra": {
                "name": NAKSHATRAS[self.nakshatra],
                "index": self.nakshatra,
                "pada": self.pada,
            },
            "planets": [p.as_dict() for p in self.planets],
            "doshas": list(self.doshas),
            "lucky": {
                "number": RASHI_NUMBERS[self.moon_rashi],
                "color": RASHI_COLORS[self.moon_rashi],
                "day": RASHI_DAYS[self.moon_rashi],
            },
        }


def resolve_place(place: str, country_code: str) -> tuple[float, float, str]:
    """(lat, lon, resolved) — 'exact' for known cities, 'approximate' otherwise."""
    key = place.strip().lower()
    if key in CITIES:
        lat, lon = CITIES[key]
        return lat, lon, "exact"
    for city_key, coords in CITIES.items():
        if city_key in key or key in city_key:
            return coords[0], coords[1], "exact"
    fallback = COUNTRY_FALLBACK.get(country_code.upper(), COUNTRY_FALLBACK["IN"])
    return fallback[0], fallback[1], "approximate"


def build_chart(
    name: str,
    birth_date: date,
    birth_time: str,
    place: str,
    country_code: str,
    utc_offset_minutes: int,
) -> BirthChart:
    """Compute a whole-sign Vedic chart for a birth instant."""
    hour_str, minute_str = birth_time.split(":")
    local_moment = datetime(
        birth_date.year,
        birth_date.month,
        birth_date.day,
        int(hour_str),
        int(minute_str),
        tzinfo=timezone(timedelta(minutes=utc_offset_minutes)),
    )
    utc_moment = local_moment.astimezone(UTC)
    jd = julian_day(utc_moment)
    d = jd - 2451543.5

    lat, lon, resolved = resolve_place(place, country_code)

    sun_trop = sun_longitude_tropical(d)[0]
    moon_trop = moon_longitude_tropical(d)
    lst = local_sidereal_time(jd, lon)
    lagna_trop = ascendant_tropical(lst, lat, jd)

    sun = sidereal(sun_trop, jd)
    moon = sidereal(moon_trop, jd)
    lagna = sidereal(lagna_trop, jd)

    lagna_rashi = rashi_of(lagna)
    moon_rashi = rashi_of(moon)
    nakshatra, pada = nakshatra_of(moon)

    names = [
        "Sun",
        "Moon",
        "Mars",
        "Mercury",
        "Jupiter",
        "Venus",
        "Saturn",
        "Rahu",
        "Ketu",
    ]
    planets: list[PlanetPosition] = []
    mars_house = 0
    for planet_name in names:
        if planet_name == "Rahu":
            trop = mean_node_longitude(d)
            previous = mean_node_longitude(d - 1.0)
        elif planet_name == "Ketu":
            trop = _norm(mean_node_longitude(d) + 180.0)
            previous = _norm(mean_node_longitude(d - 1.0) + 180.0)
        else:
            trop = planet_longitude_tropical(planet_name, d)
            previous = planet_longitude_tropical(planet_name, d - 1.0)
        lon_sid = sidereal(trop, jd)
        rashi = rashi_of(lon_sid)
        house = ((rashi - lagna_rashi + 12) % 12) + 1
        delta = _norm(lon_sid - sidereal(previous, jd) + 180.0) - 180.0
        retrograde = planet_name in {"Rahu", "Ketu"} or delta < 0
        if planet_name == "Mars":
            mars_house = house
        planets.append(PlanetPosition(planet_name, lon_sid, rashi, house, retrograde))

    doshas: list[str] = []
    if mars_house in MANGAL_HOUSES:
        doshas.append("MANGAL")

    return BirthChart(
        name=name.strip()[:120],
        birth_local=local_moment.isoformat(),
        place=place.strip()[:120],
        location_resolved=resolved,
        lagna=lagna_rashi,
        lagna_degree=degree_in_sign(lagna),
        moon_rashi=moon_rashi,
        moon_longitude=moon,
        nakshatra=nakshatra,
        pada=pada,
        sun_rashi=rashi_of(sun),
        planets=tuple(planets),
        doshas=tuple(doshas),
    )
