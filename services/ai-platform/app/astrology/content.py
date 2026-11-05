"""Horoscope and report generation.

Deterministic templates seeded by (sign, period, date) — the same visitor gets
the same reading all day, a different day rotates the wording, and no model
call is needed for content that is structurally identical across twelve signs.
Everything is labelled AI-generated and disclaimed: this is a reflection aid,
not professional advice, and never a substitute for a human expert (FSD 6.x,
AI_GUARDRAILS §1).
"""

from __future__ import annotations

import hashlib
from datetime import date

from app.astrology.chart import (
    NAKSHATRAS,
    RASHI_COLORS,
    RASHI_ELEMENTS,
    RASHI_NUMBERS,
    RASHI_QUALITIES,
    RASHIS,
    BirthChart,
)

DISCLOSURE = "ai_assistant"
DISCLAIMER = (
    "AI-generated astrological guidance for reflection and entertainment. "
    "Not medical, legal, financial or professional advice. Consult a qualified "
    "human expert for decisions that matter."
)

PERIODS = ("daily", "weekly", "monthly", "yearly")

_ELEMENT_FRAMING = {
    "fire": {
        "daily": [
            "Momentum is on your side today — channel it deliberately rather than "
            "chasing everything at once.",
            "Energy runs high today; pick one battle worth winning and let the rest wait.",
            "A direct conversation clears the air faster than you expect today.",
        ],
        "weekly": [
            "This week rewards initiative: the first move matters more than the perfect plan.",
            "A bold week ahead — act on the opportunity you have been circling.",
            "The week favours decisive action, provided you check the details twice.",
        ],
        "monthly": [
            "The month ahead asks you to lead visibly; recognition follows contribution.",
            "A dynamic month: progress comes from starting, not from refining.",
            "This month favours courage balanced with one honest conversation.",
        ],
        "yearly": [
            "The year ahead is expansive: new territory, new skills, and a wider circle.",
            "A high-movement year — growth comes from saying yes to the unfamiliar.",
            "The year favours bold direction, as long as you pace the sprinting.",
        ],
    },
    "earth": {
        "daily": [
            "Steady progress today comes from finishing one thing properly "
            "before starting the next.",
            "A practical day: small, concrete steps compound faster than a grand gesture.",
            "Money and method both reward attention today — check the numbers.",
        ],
        "weekly": [
            "This week is about foundations: repair what is loose before you build higher.",
            "Slow and deliberate wins the week; resist pressure to skip the basics.",
            "A productive week for planning, budgets and patient follow-through.",
        ],
        "monthly": [
            "The month rewards consistency over intensity — show up, day after day.",
            "A building month: what you construct now holds for years.",
            "Steady results arrive this month from work you started earlier.",
        ],
        "yearly": [
            "The year ahead consolidates: assets, skills and relationships deepen.",
            "A year for durable progress — slow compounding beats sudden jumps.",
            "This year favours patience, craft and long-horizon decisions.",
        ],
    },
    "air": {
        "daily": [
            "Conversation is your sharpest tool today — a message you send "
            "opens an unexpected door.",
            "Ideas flow quickly today; write them down before they scatter.",
            "Someone's perspective differs from yours today, usefully.",
        ],
        "weekly": [
            "This week brings news and negotiation: stay curious, ask the second question.",
            "Social momentum builds this week — the right introduction matters.",
            "A week of exchange: listen more than usual and the pattern becomes clear.",
        ],
        "monthly": [
            "The month favours networking, learning and putting language to the "
            "idea you have been holding.",
            "A communicative month: clarity in writing brings the biggest wins.",
            "This month opens doors through conversation and collaboration.",
        ],
        "yearly": [
            "The year ahead widens your world through people, ideas and movement.",
            "A year of connection — communities and collaborations shape what comes next.",
            "The year favours learning in public and building with others.",
        ],
    },
    "water": {
        "daily": [
            "Your intuition is unusually precise today — trust the first feeling, then verify it.",
            "An emotionally perceptive day: someone needs to be heard, and you can be the one.",
            "Rest is productive today; clarity arrives after you stop forcing it.",
        ],
        "weekly": [
            "This week deepens bonds: an honest feeling shared is worth more "
            "than a clever argument.",
            "A reflective week — the answer you seek shows up in a quiet moment.",
            "The week favours empathy; a family matter resolves through patience.",
        ],
        "monthly": [
            "The month asks you to protect your peace while staying open to those you love.",
            "An intuitive month: domestic and creative matters take the lead.",
            "This month rewards emotional honesty over polished appearances.",
        ],
        "yearly": [
            "The year ahead is a turning inward: home, healing and closer bonds matter most.",
            "A year of depth — the relationships you invest in now define the decade.",
            "The year favours rest, family and following what genuinely moves you.",
        ],
    },
}

_CAREER = [
    "At work, a quiet achievement finally gets noticed — make sure your name is attached to it.",
    "A task you expected to be routine turns into the most valuable thing on your desk.",
    "Office dynamics reward patience this cycle: let an impulsive colleague be wrong in peace.",
    "A new responsibility arrives; accept it if it teaches something, "
    "defer it if it only adds volume.",
    "Be careful with email and approvals — one re-read prevents a week of correction.",
]
_LOVE = [
    "In relationships, honesty lands better than strategy right now.",
    "A small gesture says more than a grand one this cycle — send the message you keep drafting.",
    "If single, you notice someone new only when you slow down enough to look.",
    "Old tensions ease when you name the feeling instead of the complaint.",
    "Quality time beats quantity this cycle; put the phone away for one evening.",
]
_HEALTH = [
    "Energy dips in the second half of the day — schedule demanding work earlier.",
    "Sleep is the cheapest performance upgrade available to you this cycle.",
    "Move your body deliberately; a walk solves what a scroll cannot.",
    "Watch tension in the shoulders and jaw — it is carrying more than you think.",
    "Eat at regular times; the body rewards rhythm more than resolutions.",
]
_FINANCE = [
    "Money matters favour review over action: check subscriptions before chasing returns.",
    "A practical expense now prevents a larger one later.",
    "Avoid lending what you cannot forget; generosity works better with boundaries.",
    "A modest gain is likelier than a windfall — treat tips and offers with one raised eyebrow.",
    "This is a good cycle for planning a budget, not for impulsive purchases.",
]
_DO = [
    "Start the conversation you have been postponing.",
    "Finish the small task that has been open for weeks.",
    "Say yes to the invitation that surprises you.",
    "Block an hour for the work only you can do.",
]
_AVOID = [
    "Multitasking through anything important.",
    "Replying to a provocation within the hour.",
    "Making a purchase because a timer told you to.",
    "Judging your progress against someone else's highlight reel.",
]

_LUCKY_WINDOWS = [
    "06:00-08:00",
    "09:00-11:00",
    "11:00-13:00",
    "14:00-16:00",
    "17:00-19:00",
    "19:00-21:00",
]


def _pick(seed: str, options: list[str]) -> str:
    digest = hashlib.sha256(seed.encode()).digest()
    return options[int.from_bytes(digest[:4], "big") % len(options)]


def _window(seed: str) -> str:
    digest = hashlib.sha256(seed.encode()).digest()
    return _LUCKY_WINDOWS[digest[4] % len(_LUCKY_WINDOWS)]


def generate_horoscope(sign_index: int, period: str, day: date) -> dict[str, object]:
    """A signed (by seed) horoscope for one rashi and period."""
    if not 0 <= sign_index < 12:
        raise ValueError("sign_index must be 0..11")
    if period not in PERIODS:
        raise ValueError(f"period must be one of {PERIODS}")

    sanskrit, english = RASHIS[sign_index]
    element = RASHI_ELEMENTS[sign_index]
    scope = f"{sign_index}:{period}:{day.isoformat()}"

    framing = _ELEMENT_FRAMING[element][period]
    headline = _pick(f"headline:{scope}", framing)
    career = _pick(f"career:{scope}", _CAREER)
    love = _pick(f"love:{scope}", _LOVE)
    health = _pick(f"health:{scope}", _HEALTH)
    finance = _pick(f"finance:{scope}", _FINANCE)

    return {
        "sign": sanskrit,
        "sign_en": english,
        "sign_index": sign_index,
        "element": element,
        "quality": RASHI_QUALITIES[sign_index],
        "period": period,
        "date": day.isoformat(),
        "headline": headline,
        "career": career,
        "love": love,
        "health": health,
        "finance": finance,
        "do": _pick(f"do:{scope}", _DO),
        "avoid": _pick(f"avoid:{scope}", _AVOID),
        "lucky": {
            "number": RASHI_NUMBERS[sign_index],
            "color": RASHI_COLORS[sign_index],
            "window": _window(f"window:{scope}"),
        },
        "disclosure": DISCLOSURE,
        "disclaimer": DISCLAIMER,
    }


REPORT_KINDS = ("career", "love", "marriage", "general")

_REPORT_TITLES = {
    "career": "Career & Purpose",
    "love": "Love & Relationships",
    "marriage": "Marriage & Partnership",
    "general": "Life Direction",
}

_STRENGTHS = {
    "fire": [
        "Initiative and courage — you start what others only discuss.",
        "Honesty under pressure; people trust your directness.",
    ],
    "earth": [
        "Follow-through — you finish what you commit to.",
        "Practical judgement; you see the cost of a decision, not just the excitement.",
    ],
    "air": [
        "Perspective — you connect ideas and people others keep apart.",
        "Communication — you can explain a hard thing simply.",
    ],
    "water": [
        "Perception — you read rooms accurately before words are spoken.",
        "Loyalty — once you commit, you stay.",
    ],
}

_CHALLENGES = {
    "fire": [
        "Impatience with slower processes can burn bridges you will need later.",
        "Starting more than you finish dilutes your natural impact.",
    ],
    "earth": [
        "Risk-aversion can keep you in a good situation that is quietly shrinking.",
        "Holding standards too rigidly strains people who are trying.",
    ],
    "air": [
        "Analysis can postpone a decision that only action would answer.",
        "Emotional avoidance: you explain feelings instead of having them.",
    ],
    "water": [
        "Absorbing others' moods until your own signal is lost.",
        "Waiting for certainty that life does not provide.",
    ],
}

_ELEMENT_GUIDANCE = {
    "fire": "Pair your initiative with one disciplined review habit this season.",
    "earth": "Take one calculated risk before the quarter ends — small is fine.",
    "air": "Schedule the conversation you keep thinking about; do it this week.",
    "water": "Protect one hour daily that belongs to no one else.",
}


def generate_report(kind: str, chart: BirthChart) -> dict[str, object]:
    """A structured report derived from the computed chart — labelled, disclaimed."""
    if kind not in REPORT_KINDS:
        raise ValueError(f"kind must be one of {REPORT_KINDS}")

    moon_element = RASHI_ELEMENTS[chart.moon_rashi]
    lagna_element = RASHI_ELEMENTS[chart.lagna]
    sanskrit, english = RASHIS[chart.moon_rashi]
    scope = f"{kind}:{chart.moon_longitude:.4f}:{chart.lagna}"

    overview = (
        f"Born in {NAKSHATRAS[chart.nakshatra]} under {sanskrit} ({english}) with "
        f"{RASHIS[chart.lagna][0]} rising, your chart pairs a {moon_element} inner "
        f"nature with a {lagna_element} outward style."
    )

    sections = [
        {
            "heading": "Overview",
            "body": overview
            + " "
            + _pick(
                f"overview:{scope}",
                [
                    "The two are complementary when you act from the slower, "
                    "considered part of yourself.",
                    "Most of your friction in life comes from moving before the feeling has settled.",
                    "You do your best work when the stakes are real and the deadline is honest.",
                ],
            ),
        },
        {
            "heading": "Strengths",
            "body": " ".join(_STRENGTHS[moon_element])
            + " "
            + _pick(
                f"strength:{scope}",
                [
                    "These show up most in unfamiliar rooms.",
                    "People remember you for these long after the meeting ends.",
                    "They are most visible when someone else has stalled.",
                ],
            ),
        },
        {
            "heading": "Challenges",
            "body": " ".join(_CHALLENGES[moon_element])
            + " "
            + _pick(
                f"challenge:{scope}",
                [
                    "Naming the pattern is most of the work.",
                    "It tends to surface when you are tired or rushed.",
                    "A trusted second opinion neutralises most of it.",
                ],
            ),
        },
        {
            "heading": "Guidance",
            "body": _ELEMENT_GUIDANCE[moon_element]
            + " "
            + (
                "Your nakshatra suggests patience with cycles that repeat — the lesson "
                "recurs until it is met, not until it is avoided."
            ),
        },
    ]

    if kind in {"love", "marriage"}:
        sections.append(
            {
                "heading": "Partnership",
                "body": _pick(
                    f"partner:{scope}",
                    [
                        "You bond best with someone who states needs plainly rather than hinting.",
                        "Long-term harmony grows with a partner who values "
                        "directness over harmony at any cost.",
                        "The chart favours a partnership built on shared routine, "
                        "not only shared excitement.",
                    ],
                )
                + (
                    " Mangal dosha is present in this chart — traditional "
                    "matching gives it weight; a human astrologer can "
                    "interpret it in context."
                    if "MANGAL" in chart.doshas
                    else ""
                ),
            }
        )
    if kind == "career":
        sections.append(
            {
                "heading": "Work",
                "body": _pick(
                    f"work:{scope}",
                    [
                        "Roles with visible ownership suit you better than roles "
                        "with invisible excellence.",
                        "Your best career moves have arrived slightly outside your "
                        "planned path — keep the plan, stay alert.",
                        "You are most valued where judgement matters more than speed.",
                    ],
                ),
            }
        )

    return {
        "kind": kind,
        "title": _REPORT_TITLES[kind],
        "sections": sections,
        "doshas": list(chart.doshas),
        "lucky": {
            "number": RASHI_NUMBERS[chart.moon_rashi],
            "color": RASHI_COLORS[chart.moon_rashi],
        },
        "disclosure": DISCLOSURE,
        "disclaimer": DISCLAIMER,
    }
