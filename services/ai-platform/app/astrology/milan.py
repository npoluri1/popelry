"""Ashtakoot guna milan — 36-point compatibility scoring.

The eight kootas and their maxima follow the standard North-Indian Ashtakoot
system (Varna 1, Vashya 2, Tara 3, Yoni 4, Graha Maitri 5, Gana 6, Bhakoot 7,
Nadi 8 = 36). Classification tables (gana per nakshatra, yoni animal per
nakshatra, nadi cycle) are the commonly published ones.

This is a *simplified* classical calculation: the yoni friendship matrix and the
vashya group matrix collapse a longer tradition into the dominant cases. Every
response therefore labels itself AI-generated and carries the disclaimer that
it is guidance for reflection — not a priest's or astrologer's verdict, and not
a reason to make or refuse a life decision on its own.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from app.astrology.chart import NAKSHATRAS, RASHI_LORDS, BirthChart, build_chart

# Yoni animal per nakshatra (the pashu list). 14 animals across 27 stars.
YONI_ANIMALS = [
    "Horse",
    "Elephant",
    "Sheep",
    "Serpent",
    "Deer",
    "Dog",
    "Cat",
    "Goat",
    "Serpent",
    "Rat",
    "Rat",
    "Cow",
    "Buffalo",
    "Tiger",
    "Buffalo",
    "Tiger",
    "Tiger",
    "Elephant",
    "Dog",
    "Mongoose",
    "Mongoose",
    "Monkey",
    "Horse",
    "Horse",
    "Tortoise",
    "Cow",
    "Fish",
]

# Gana (temperament) per nakshatra: Deva, Manushya, Rakshasa.
GANA_BY_NAKSHATRA = [
    "Deva",
    "Manushya",
    "Rakshasa",
    "Manushya",
    "Deva",
    "Manushya",
    "Deva",
    "Deva",
    "Rakshasa",
    "Manushya",
    "Manushya",
    "Manushya",
    "Deva",
    "Rakshasa",
    "Deva",
    "Rakshasa",
    "Deva",
    "Rakshasa",
    "Rakshasa",
    "Manushya",
    "Manushya",
    "Deva",
    "Rakshasa",
    "Rakshasa",
    "Manushya",
    "Manushya",
    "Deva",
]

# Nadi cycles in birth-star order: Aadi, Madhya, Antya.
NADI_BY_NAKSHATRA = ["Aadi", "Madhya", "Antya"] * 9

# Varna: Brahmin > Kshatriya > Vaishya > Shudra (rank 0 is highest).
VARNA_BY_RASHI = [
    "Kshatriya",
    "Vaishya",
    "Shudra",
    "Brahmin",
    "Kshatriya",
    "Brahmin",
    "Vaishya",
    "Brahmin",
    "Kshatriya",
    "Shudra",
    "Shudra",
    "Brahmin",
]
VARNA_RANK = {"Brahmin": 0, "Kshatriya": 1, "Vaishya": 2, "Shudra": 3}

# Vashya groups (mutual attraction / control dynamic).
VASHYA_BY_RASHI = [
    "Chatushpada",
    "Chatushpada",
    "Manushya",
    "Jalachara",
    "Vanchar",
    "Manushya",
    "Manushya",
    "Keeta",
    "Manushya",
    "Jalachara",
    "Chatushpada",
    "Jalachara",
]

# 0 = control dynamic is strained, 1 = workable, 2 = natural harmony.
VASHYA_MATRIX: dict[frozenset[str], int] = {
    frozenset({"Manushya"}): 2,
    frozenset({"Chatushpada"}): 2,
    frozenset({"Jalachara"}): 2,
    frozenset({"Vanchar"}): 2,
    frozenset({"Keeta"}): 2,
    frozenset({"Manushya", "Chatushpada"}): 1,
    frozenset({"Manushya", "Vanchar"}): 1,
    frozenset({"Manushya", "Jalachara"}): 2,
    frozenset({"Manushya", "Keeta"}): 1,
    frozenset({"Chatushpada", "Jalachara"}): 2,
    frozenset({"Chatushpada", "Keeta"}): 1,
    frozenset({"Vanchar", "Chatushpada"}): 0,
    frozenset({"Vanchar", "Jalachara"}): 1,
    frozenset({"Vanchar", "Keeta"}): 2,
    frozenset({"Jalachara", "Keeta"}): 1,
}

# Yoni friend/enemy pairs among the 14 animals. Unlisted cross pairs are neutral.
YONI_ENEMIES = [
    frozenset({"Horse", "Buffalo"}),
    frozenset({"Dog", "Cat"}),
    frozenset({"Serpent", "Deer"}),
    frozenset({"Monkey", "Serpent"}),
    frozenset({"Cow", "Tiger"}),
    frozenset({"Rat", "Elephant"}),
    frozenset({"Goat", "Dog"}),
    frozenset({"Fish", "Serpent"}),
    frozenset({"Mongoose", "Serpent"}),
    frozenset({"Tortoise", "Fish"}),
]
YONI_FRIENDS = [
    frozenset({"Horse", "Elephant"}),
    frozenset({"Cow", "Buffalo"}),
    frozenset({"Rat", "Cat"}),
    frozenset({"Deer", "Horse"}),
    frozenset({"Tiger", "Monkey"}),
    frozenset({"Serpent", "Mongoose"}),
    frozenset({"Monkey", "Elephant"}),
    frozenset({"Sheep", "Goat"}),
]

# Natural planetary friendship between rashi lords.
_PLANET_FRIENDS: dict[str, set[str]] = {
    "Sun": {"Moon", "Mars", "Jupiter"},
    "Moon": {"Sun", "Mercury"},
    "Mars": {"Sun", "Moon", "Jupiter"},
    "Mercury": {"Sun", "Venus"},
    "Jupiter": {"Sun", "Moon", "Mars"},
    "Venus": {"Mercury", "Saturn"},
    "Saturn": {"Mercury", "Venus"},
}
_PLANET_NEUTRALS: dict[str, set[str]] = {
    "Sun": {"Mercury"},
    "Moon": {"Mars", "Jupiter", "Venus", "Saturn"},
    "Mars": {"Venus", "Saturn"},
    "Mercury": {"Mars", "Jupiter", "Saturn"},
    "Jupiter": {"Saturn"},
    "Venus": {"Mars", "Jupiter"},
    "Saturn": {"Jupiter"},
}


def _relation(first: str, second: str) -> str:
    if first == second:
        return "friend"
    if second in _PLANET_FRIENDS[first]:
        return "friend"
    if second in _PLANET_NEUTRALS[first]:
        return "neutral"
    return "enemy"


def _pair_class(a: str, b: str) -> str:
    ra, rb = _relation(a, b), _relation(b, a)
    if "enemy" in (ra, rb):
        return "enemy"
    if ra == "friend" and rb == "friend":
        return "friend"
    if "friend" in (ra, rb):
        return "friend"  # asymmetric friendship reads as friendly on balance
    return "neutral"


MAITRI_SCORE = {"friend": 5, "neutral": 3, "enemy": 1}


@dataclass(frozen=True)
class KootaScore:
    key: str
    name: str
    max_points: float
    points: float
    note: str


@dataclass(frozen=True)
class MilanResult:
    score: float
    max_score: float
    band: str
    kootas: tuple[KootaScore, ...]
    doshas: tuple[str, ...]
    boy_nakshatra: str
    girl_nakshatra: str

    def as_dict(self) -> dict[str, object]:
        return {
            "score": round(self.score, 1),
            "max_score": self.max_score,
            "percent": round(100.0 * self.score / self.max_score, 1),
            "band": self.band,
            "kootas": [
                {
                    "key": k.key,
                    "name": k.name,
                    "max": k.max_points,
                    "points": round(k.points, 1),
                    "note": k.note,
                }
                for k in self.kootas
            ],
            "doshas": list(self.doshas),
            "boy_nakshatra": self.boy_nakshatra,
            "girl_nakshatra": self.girl_nakshatra,
        }


def _band(score: float) -> str:
    if score < 18:
        return "NOT_RECOMMENDED"
    if score < 24:
        return "ACCEPTABLE"
    if score < 32:
        return "VERY_GOOD"
    return "EXCELLENT"


def _varna(boy_rashi: int, girl_rashi: int) -> KootaScore:
    boy = VARNA_RANK[VARNA_BY_RASHI[boy_rashi]]
    girl = VARNA_RANK[VARNA_BY_RASHI[girl_rashi]]
    points = 1.0 if boy <= girl else 0.0
    note = "spiritual and ego compatibility"
    return KootaScore("varna", "Varna", 1, points, note)


def _vashya(boy_rashi: int, girl_rashi: int) -> KootaScore:
    pair = frozenset({VASHYA_BY_RASHI[boy_rashi], VASHYA_BY_RASHI[girl_rashi]})
    points = float(VASHYA_MATRIX.get(pair, 1))
    return KootaScore("vashya", "Vashya", 2, points, "mutual attraction and control dynamic")


def _tara(boy_nak: int, girl_nak: int) -> KootaScore:
    count = (boy_nak - girl_nak + 27) % 27 + 1
    tara = (count - 1) % 9 + 1
    points = 1.5 if tara in {1, 3, 5, 7} else 0.0
    return KootaScore("tara", "Tara", 3, points, f"birth-star count {count} (tara {tara})")


def _yoni(boy_nak: int, girl_nak: int) -> KootaScore:
    boy = YONI_ANIMALS[boy_nak]
    girl = YONI_ANIMALS[girl_nak]
    pair = frozenset({boy, girl})
    if boy == girl:
        points = 4.0
        note = f"same yoni ({boy})"
    elif pair in YONI_ENEMIES:
        points = 0.0
        note = f"{boy} and {girl} are traditionally inimical yonis"
    elif pair in YONI_FRIENDS:
        points = 3.0
        note = f"{boy} and {girl} are friendly yonis"
    else:
        points = 2.0
        note = f"{boy} and {girl} are neutral yonis"
    return KootaScore("yoni", "Yoni", 4, points, note)


def _graha_maitri(boy_rashi: int, girl_rashi: int) -> KootaScore:
    pair = _pair_class(RASHI_LORDS[boy_rashi], RASHI_LORDS[girl_rashi])
    points = float(MAITRI_SCORE[pair])
    note = f"{RASHI_LORDS[boy_rashi]}-{RASHI_LORDS[girl_rashi]}: {pair}"
    return KootaScore("graha_maitri", "Graha Maitri", 5, points, note)


def _gana(boy_nak: int, girl_nak: int) -> KootaScore:
    boy = GANA_BY_NAKSHATRA[boy_nak]
    girl = GANA_BY_NAKSHATRA[girl_nak]
    if boy == girl:
        points = 6.0
    elif {boy, girl} == {"Deva", "Manushya"}:
        points = 5.0
    elif {boy, girl} == {"Manushya", "Rakshasa"}:
        points = 3.0
    elif {boy, girl} == {"Deva", "Rakshasa"}:
        points = 0.0
    else:  # pragma: no cover — the three-way enum is exhaustive above
        points = 1.0
    return KootaScore("gana", "Gana", 6, points, f"{boy}-{girl} temperament")


def _bhakoot(boy_rashi: int, girl_rashi: int) -> KootaScore:
    distance = (boy_rashi - girl_rashi + 12) % 12 + 1
    # Same sign or the 7th sign from each other is harmonious; every other
    # separation (2/12, 3/11, 4/10, 5/9, 6/8) is the classic Bhakoot dosha.
    points = 7.0 if distance in {1, 7} else 0.0
    note = f"moon signs {distance} apart"
    return KootaScore("bhakoot", "Bhakoot", 7, points, note)


def _nadi(boy_nak: int, girl_nak: int) -> KootaScore:
    boy = NADI_BY_NAKSHATRA[boy_nak]
    girl = NADI_BY_NAKSHATRA[girl_nak]
    points = 8.0 if boy != girl else 0.0
    note = f"{boy}-{girl} nadi" + ("" if boy != girl else " (nadi dosha)")
    return KootaScore("nadi", "Nadi", 8, points, note)


def match_charts(boy: BirthChart, girl: BirthChart) -> MilanResult:
    """Score two charts under Ashtakoot and surface the doshas both ways."""
    kootas = (
        _varna(boy.moon_rashi, girl.moon_rashi),
        _vashya(boy.moon_rashi, girl.moon_rashi),
        _tara(boy.nakshatra, girl.nakshatra),
        _yoni(boy.nakshatra, girl.nakshatra),
        _graha_maitri(boy.moon_rashi, girl.moon_rashi),
        _gana(boy.nakshatra, girl.nakshatra),
        _bhakoot(boy.moon_rashi, girl.moon_rashi),
        _nadi(boy.nakshatra, girl.nakshatra),
    )
    score = sum(k.points for k in kootas)
    max_score = sum(k.max_points for k in kootas)

    doshas: list[str] = []
    if NADI_BY_NAKSHATRA[boy.nakshatra] == NADI_BY_NAKSHATRA[girl.nakshatra]:
        doshas.append("NADI")
    boy_mangal = "MANGAL" in boy.doshas
    girl_mangal = "MANGAL" in girl.doshas
    if boy_mangal and girl_mangal:
        doshas.append("MANGAL_BOTH")
    elif boy_mangal or girl_mangal:
        doshas.append("MANGAL_ONE_SIDED")
    if _bhakoot(boy.moon_rashi, girl.moon_rashi).points == 0:
        doshas.append("BHAKOOT")

    return MilanResult(
        score=score,
        max_score=max_score,
        band=_band(score),
        kootas=kootas,
        doshas=tuple(doshas),
        boy_nakshatra=NAKSHATRAS[boy.nakshatra],
        girl_nakshatra=NAKSHATRAS[girl.nakshatra],
    )


def match_births(
    boy_name: str,
    boy_date: date,
    boy_time: str,
    boy_place: str,
    girl_name: str,
    girl_date: date,
    girl_time: str,
    girl_place: str,
    country_code: str,
    utc_offset_minutes: int,
) -> MilanResult:
    boy_chart = build_chart(
        boy_name, boy_date, boy_time, boy_place, country_code, utc_offset_minutes
    )
    girl_chart = build_chart(
        girl_name, girl_date, girl_time, girl_place, country_code, utc_offset_minutes
    )
    return match_charts(boy_chart, girl_chart)
