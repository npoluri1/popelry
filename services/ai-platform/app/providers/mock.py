"""Mock provider.

Default for local and CI. Returns a valid structured intake result without a
network call, so the safety pipeline, the revalidator, the route and the whole
matching flow can be exercised on a machine with no API key.

WHY THIS IS A KEYWORD ROUTER AND NOT A STUB

It used to return ``general_inquiry`` with no category and no skills for almost
everything. That made the pipeline *runnable* while making it *undemonstrable*:
intake classified nothing, the revalidator had nothing to check, the matching
engine saw an empty requirement and scored every expert on trust alone, and the
one thing a reviewer wants to see — "describe a problem, get the right expert" —
could not happen without a paid API key.

So this is a rule-based classifier: it routes to the same category keys,
subcategory keys and skill keys the real model is asked for, detects urgency and
language, and produces a real restatement. Two properties matter:

1. **Deterministic.** The same input always produces the same output, because
   the revalidation and route tests depend on it. A mock that returns random
   output makes those tests flaky, which is how a real bug gets dismissed as
   flake.
2. **Honest about what it is.** It matches keywords, not meaning. "My laptop
   won't charge" routes nowhere useful, and it should not pretend otherwise:
   ``general_inquiry`` with no category is the correct answer for a request this
   cannot read, and the matching engine handles that case deliberately.

The keyword sets are bilingual (English plus the scripts of the launch markets)
because Stage 3's exit gate is a request written in Telugu. Nothing here is
translated by transliteration or guesswork: the script itself is detected.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass

from app.providers.base import Completion, LLMProvider, ProviderStatus, Usage

#: Skill keys must exist in the `skills` table or the revalidator drops them.
#: A keyword that maps to an invented skill produces a ranking with a hole in it
#: and no error anywhere, which is the worst of both.
SKILL_ELECTRICAL = "electrical"
SKILL_PLUMBING = "plumbing"
SKILL_APPLIANCE = "appliance_repair"
SKILL_CAR_DIAGNOSTICS = "car_diagnostics"
SKILL_CAR_MAINTENANCE = "car_maintenance"


@dataclass(frozen=True)
class Route:
    """One keyword group and what it classifies as."""

    pattern: re.Pattern[str]
    intent: str
    category: str | None
    subcategory: str | None
    skills: tuple[str, ...] = ()
    action: str = "HUMAN_EXPERT"
    #: Kept low for a keyword match. A rule that fires on one word should not
    #: claim more confidence than a model that read the whole request.
    confidence: float = 0.65


def _route(
    latin: str,
    intent: str,
    category: str | None,
    subcategory: str | None = None,
    skills: tuple[str, ...] = (),
    action: str = "HUMAN_EXPERT",
    confidence: float = 0.65,
    script: str = "",
) -> Route:
    """Build one route from a Latin keyword set plus an optional script set.

    The two are compiled differently on purpose. A word boundary is defined
    against the word-character class, which does not include Indic code points,
    so a Telugu word that ends in a virama (``విద్యుత్``, U+0C4D) has no word boundary after it and a
    boundary-anchored pattern never matches. Latin keywords keep the boundaries
    so ``car`` does not fire inside ``scar``; script keywords are matched bare.
    The effect of that on the Stage 3 exit gate was total: a Telugu electrical
    request classified as ``general_inquiry`` with no category and no skills.
    """
    pattern = rf"\b(?:{latin})\b"
    if script:
        pattern = f"{pattern}|(?:{script})"
    return Route(
        re.compile(pattern, re.IGNORECASE),
        intent,
        category,
        subcategory,
        skills,
        action,
        confidence,
    )


# Order is the logic. The first match wins, so anything that can be misread must
# come before what it can be misread as — two-wheelers before cars, and specific
# trades before the generic "something is broken" fallback.
_ROUTES: tuple[Route, ...] = (
    # --- emergency-adjacent home problems -------------------------------
    # These are routed as home services, not as emergencies. The safety
    # pipeline decides emergencies before this provider is ever called, and a
    # keyword router is the wrong place to make that call twice.
    _route(
        r"electric|electrician|wiring|socket|switchboard|short circuit|power cut|power failure",
        "home_service_request",
        "HOME_SERVICES",
        "ELECTRICAL",
        (SKILL_ELECTRICAL,),
        "LOCAL_SERVICE",
        0.8,
        # విద్యుత్ = electricity, వైరింగ్ = wiring, కరెంట్ = current/electricity.
        script=r"విద్యుత్|వైరింగ్|కరెంట్|ఎలక్ట్రిక్|इलेक्ट्रिशियन|बिजली|तार",
    ),
    _route(
        r"plumb|plumber|leak|tap|faucet|pipe|drain|water heater|geyser",
        "home_service_request",
        "HOME_SERVICES",
        "PLUMBING",
        (SKILL_PLUMBING,),
        "LOCAL_SERVICE",
        0.8,
        script=r"ప్లంబింగ్|నల్లాలు|పైపు|प्लंबर|पानी का रिसाव|नल",
    ),
    _route(
        r"air ?condition|refrigerat|fridge|washing machine|microwave|appliance",
        "home_service_request",
        "HOME_SERVICES",
        "APPLIANCE_REPAIR",
        (SKILL_APPLIANCE,),
        "LOCAL_SERVICE",
        0.75,
        script=r"ఏసీ|ఫ్రిజ్|మరమ్మత్తు|ఉపకరణ",
    ),
    # --- vehicles -------------------------------------------------------
    # Two-wheelers first: the car pattern below does not match them, and the
    # clients ship "My bicycle chain is rusty" as the example prompt. A demo
    # prompt that classifies as `general_inquiry` reads as a broken product.
    _route(
        r"bicycle|bike|cycle|scooter|motorcycle|two-wheeler|gears?|rusty?",
        "auto_troubleshooting",
        "AUTO",
        "CAR_REPAIR",
        (SKILL_CAR_DIAGNOSTICS,),
        "HUMAN_EXPERT",
    ),
    _route(
        r"car|vehicle|engine|brake|tyre|tire|clutch|headlight",
        "auto_troubleshooting",
        "AUTO",
        "CAR_SERVICE",
        (SKILL_CAR_MAINTENANCE,),
        "HUMAN_EXPERT",
        script=r"కార్|बाइक|गाड़ी|कार",
    ),
    # --- career and study ------------------------------------------------
    _route(
        r"resume|cv|portfolio|ats",
        "career_guidance",
        "CAREER_EDUCATION",
        "RESUME_REVIEW",
        ("resume_review",),
        "HUMAN_EXPERT",
        0.75,
        script=r"రెజ్యూమె|रिज़्यूमे|बायोडाटा",
    ),
    _route(
        r"interview|mock interview|salary negotiation",
        "career_guidance",
        "CAREER_EDUCATION",
        "CAREER_COACHING",
        ("interview_prep",),
        "HUMAN_EXPERT",
        0.75,
        script=r"ఇంటర్వ్యూ|साक्षात्कार",
    ),
    _route(
        r"sop|statement of purpose|study abroad|university|admission|visa|masters? degree",
        "education_guidance",
        "CAREER_EDUCATION",
        "STUDY_ABROAD",
        ("study_abroad",),
        "HUMAN_EXPERT",
        0.7,
    ),
    _route(
        r"career|job|promotion|switch field",
        "career_guidance",
        "CAREER_EDUCATION",
        "CAREER_COACHING",
        ("career_coaching",),
        "HUMAN_EXPERT",
        script=r"కెరీర్|करियर",
    ),
    # --- technology ------------------------------------------------------
    _route(
        r"llm|gpt|ai agent|agentic|prompt|embedding|fine.?tun",
        "technical_help",
        "AI_TECHNOLOGY",
        "AI_CONSULTING",
        ("llm_agents", "python"),
        "HUMAN_EXPERT",
        0.75,
        script=r"ఏఐ|एआई",
    ),
    _route(
        r"aws|azure|gcp|kubernetes|k8s|docker|terraform|devops|ci/?cd|deploy|cloud cost",
        "technical_help",
        "AI_TECHNOLOGY",
        "CLOUD_DEVOPS",
        ("cloud_aws", "devops"),
        "HUMAN_EXPERT",
        0.75,
    ),
    _route(
        r"cyber|security audit|penetration|vulnerab|encryption",
        "technical_help",
        "AI_TECHNOLOGY",
        "CLOUD_DEVOPS",
        ("cybersecurity",),
        "HUMAN_EXPERT",
        0.7,
    ),
    _route(
        r"pipeline|data engineering|etl|warehouse|analytics|dashboard",
        "technical_help",
        "AI_TECHNOLOGY",
        "MACHINE_LEARNING",
        ("data_engineering",),
        "HUMAN_EXPERT",
        0.7,
    ),
    _route(
        r"machine learning|ml model|model accuracy|training data|classifier",
        "technical_help",
        "AI_TECHNOLOGY",
        "MACHINE_LEARNING",
        ("machine_learning",),
        "HUMAN_EXPERT",
        0.75,
    ),
    _route(
        r"python|java|code|program|software|api|bug|code review|system design",
        "technical_help",
        "AI_TECHNOLOGY",
        None,
        ("python",),
        "HUMAN_EXPERT",
        script=r"ప్రోగ్రామింగ్",
    ),
    # --- home and interior ------------------------------------------------
    _route(
        r"interior|room design|office layout|furniture|home decor",
        "design_consultation",
        "FASHION_INTERIOR",
        "INTERIOR_DESIGN",
        ("interior_design",),
        "VIDEO_CONSULTATION",
        0.7,
    ),
    _route(
        r"styling|stylist|outfit|wardrobe|personal shopping",
        "design_consultation",
        "FASHION_INTERIOR",
        "PERSONAL_STYLING",
        ("personal_styling",),
        "VIDEO_CONSULTATION",
        0.7,
    ),
    # --- regulated ---------------------------------------------------------
    # `LEGAL_ADVICE` is not a key in our catalogue, so the revalidator drops it
    # and forces HUMAN_EXPERT. That is the intended behaviour and the reason the
    # route is written this way: the model proposing a category we do not have
    # must narrow to nothing rather than creating one.
    _route(
        r"legal|lawyer|contract|sue|court|trademark",
        "legal_troubleshooting",
        "LEGAL_ADVICE",
        None,
        (),
        "HUMAN_EXPERT",
        0.6,
    ),
    # --- generic trades, last ---------------------------------------------
    _route(
        r"repair|fix|broken|not working|install|assemble",
        "home_service_request",
        "HOME_SERVICES",
        None,
        (),
        "LOCAL_SERVICE",
        0.5,
    ),
)

#: Script ranges, because the launch market writes in these and the language of
#: a request decides which experts are eligible for it.
_SCRIPT_LANGUAGES: tuple[tuple[str, str], ...] = (
    ("te", "\u0c00-\u0c7f"),  # Telugu
    ("hi", "\u0900-\u097f"),  # Devanagari
    ("ta", "\u0b80-\u0bff"),  # Tamil
    ("kn", "\u0c80-\u0cff"),  # Kannada
    ("ml", "\u0d00-\u0d7f"),  # Malayalam
    ("bn", "\u0980-\u09ff"),  # Bengali
)

_URGENT = re.compile(r"\b(urgent|asap|immediately|right now|tonight|today|emergency)\b", re.I)
_RELAXED = re.compile(r"\b(next week|next month|sometime|no rush|whenever|later)\b", re.I)

#: Cities the mock can recognise. A location is a hint the candidate pool uses,
#: never a filter it applies, so recognising a handful of them is enough.
_CITIES = (
    "Bengaluru",
    "Bangalore",
    "Mumbai",
    "Pune",
    "Hyderabad",
    "Chennai",
    "Singapore",
)
_CITY_PATTERN = re.compile("|".join(_CITIES), re.IGNORECASE)


class MockProvider(LLMProvider):
    name = "mock"

    async def complete(
        self,
        *,
        messages: list[dict[str, str]],
        response_schema: type | None = None,
        max_tokens: int = 2048,
        temperature: float = 0.1,
    ) -> Completion:
        text = _extract_user_text(messages)

        # Annotated explicitly: unpacking `()` below infers `tuple[()]`, which
        # strict mypy then rejects when a route's `tuple[str, ...]` is assigned.
        skills: tuple[str, ...] = ()
        intent, category, subcategory, skills, action, confidence = (
            "general_inquiry",
            None,
            None,
            (),
            "AI_ANSWER",
            0.4,
        )
        for route in _ROUTES:
            if route.pattern.search(text):
                intent, category, subcategory = route.intent, route.category, route.subcategory
                skills, action, confidence = route.skills, route.action, route.confidence
                break

        structured: dict[str, object] = {
            "intent": intent,
            "category_key": category,
            "subcategory_key": subcategory,
            "location": _detect_city(text),
            "language": _detect_language(text),
            "urgency": _detect_urgency(text),
            "skills_required": list(skills),
            "recommended_action": action,
            "clarifying_questions": _clarifying_questions(category, text),
            "ai_summary": _summarise(text),
            "confidence": confidence,
        }

        content = json.dumps(structured)
        return Completion(
            content=content,
            structured=structured,
            usage=Usage(
                tokens_in=len(text) // 4,
                tokens_out=len(content) // 4,
                # A mock costs nothing. Reporting otherwise would corrupt unit
                # economics, which are computed from these numbers.
                cost_minor=0,
                latency_ms=self._now_ms(),
                model="mock-1",
            ),
            provider=self.name,
            prompt_version="intake.v1",
        )

    async def health(self) -> ProviderStatus:
        return ProviderStatus.HEALTHY


def _detect_language(text: str) -> str:
    for code, script_range in _SCRIPT_LANGUAGES:
        if re.search(f"[{script_range}]", text):
            return code
    return "en"


def _detect_urgency(text: str) -> str:
    if _URGENT.search(text):
        return "HIGH"
    if _RELAXED.search(text):
        return "LOW"
    return "NORMAL"


def _detect_city(text: str) -> str | None:
    match = _CITY_PATTERN.search(text)
    if not match:
        return None
    found = match.group(0).capitalize()
    # One spelling per city, or the same place appears under two names in the
    # sessions table and nobody can count requests by city.
    return "Bengaluru" if found == "Bangalore" else found


def _summarise(text: str) -> str:
    """A real restatement rather than a placeholder.

    Not a summary in any meaningful sense — this is a router, and it has no
    understanding to summarise with. It restates the request so the field is
    shaped like the real one and the UI has something to render, and it is
    truncated because an ai_summary is displayed above a ranked list, not instead
    of one.
    """
    collapsed = " ".join(text.split())
    if len(collapsed) <= 160:
        return f"Customer is asking about: {collapsed}"
    return f"Customer is asking about: {collapsed[:157]}…"


def _clarifying_questions(category: str | None, text: str) -> list[dict[str, object]]:
    """At most one, and only when the answer changes who is routed.

    Deliberately below the real system's three-question cap: a router that has
    only pattern-matched a keyword is not in a position to claim it needs three
    answers, and asking is a much better experience when the question is
    obviously load-bearing.
    """
    if category is None:
        return []
    if category == "HOME_SERVICES" and not _detect_city(text):
        return [
            {
                "q": "Which city do you need the visit in?",
                "type": "FREE_TEXT",
                "options": [],
            }
        ]
    return []


def _extract_user_text(messages: list[dict[str, str]]) -> str:
    """The customer text sits inside the system prompt, quoted and labelled.

    Taking it from the last user message instead would be wrong here — the
    orchestrator deliberately sends one system message carrying the labelled
    customer text, so a caller can never inject a system role.
    """
    for message in reversed(messages):
        if message.get("role") == "user":
            return message.get("content", "")
    for message in reversed(messages):
        if message.get("role") == "system":
            content = message.get("content", "")
            match = re.search(r'CUSTOMER MESSAGE.*?"""(.*?)"""', content, re.DOTALL)
            if match:
                return match.group(1).strip()
            return content
    return ""
