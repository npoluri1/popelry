"""Expert matching and ranking.

The engine that turns a classified request into a ranked, explained list of
experts. This is the part of Stage 3 a customer actually experiences: the intake
agent decides *what* is being asked, and this decides *who* can help.

Three properties are load-bearing, and each one is a decision rather than an
implementation detail:

1. **The weights are visible and testable.** A ranking function that cannot
   explain itself is impossible to tune and impossible to defend to an expert who
   asks why they are ranked below someone with fewer reviews. Every score carries
   its components, and the components are named after things a human can
   influence.

2. **Nothing is scored that we did not check.** Skill fit is computed from the
   required skills the *backend* supplied, not from whatever the model felt the
   request was about. The model's output has already been revalidated against the
   live catalogue before it reaches here.

3. **The ranking is deterministic.** Equal scores break on expert id, not on
   dictionary order. A list that reshuffles between two identical requests looks
   broken to a customer who refreshes, and makes a ranking bug impossible to
   reproduce.

No LLM is involved. Ranking is arithmetic over fields we hold, and putting a
model in this path would make results non-deterministic, cost latency per
request, and be unexplainable by construction. The *explanation text* is
generated from the components, not from a model.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum


class Urgency(StrEnum):
    LOW = "LOW"
    NORMAL = "NORMAL"
    HIGH = "HIGH"
    EMERGENCY = "EMERGENCY"


class MatchWeights:
    """Component weights, summing to 1.0.

    Skill fit dominates because it is the only component that reflects whether
    this expert can answer *this question*. Trust is second because it is the
    only component that reflects whether the platform has checked them. Price is
    last and small on purpose: a marketplace that ranks primarily on price
    selects for the cheapest supply, which is the fastest way to lose both the
    good experts and the customers who came for quality.
    """

    SKILL_FIT = 0.35
    TRUST = 0.25
    AVAILABILITY = 0.15
    LANGUAGE = 0.15
    PRICE = 0.10

    @classmethod
    def total(cls) -> float:
        return cls.SKILL_FIT + cls.TRUST + cls.AVAILABILITY + cls.LANGUAGE + cls.PRICE


#: Proficiency 1-5 is normalised against this. An expert who rates themselves 3
#: on a required skill is useful; one who rates 1 is a match on paper only.
PROFICIENCY_FULL = 5.0

#: Below this, a language match is not a match. BASIC is enough for a greeting
#: and not enough to explain why a boiler is making a noise.
LANGUAGE_FLUENCY_WEIGHTS: dict[str, float] = {
    "NATIVE": 1.0,
    "FLUENT": 1.0,
    "CONVERSATIONAL": 0.7,
    "BASIC": 0.35,
}

#: What an availability score is worth. Being online right now is the single
#: strongest signal for an urgent request and worth very little for a booking
#: next Tuesday, which is why the component is scaled by urgency below.
AVAILABLE_SCORE = 1.0
HAS_SLOTS_SCORE = 0.5
NO_SLOTS_SCORE = 0.0

#: A request with no recognised skills cannot be scored on skill fit. Half marks
#: rather than zero: the other components still discriminate, and a zero would
#: flatten every expert to the same score and make the list arbitrary.
SKILL_FIT_UNKNOWN = 0.5


@dataclass(frozen=True)
class Candidate:
    """One expert, as the backend describes them.

    Frozen because a candidate is data from another service: mutating it during
    ranking is how a scoring bug becomes an ordering bug becomes a "why did I get
    that expert" investigation.
    """

    expert_id: str
    name: str
    headline: str
    skill_keys: tuple[str, ...] = ()
    #: skill key -> proficiency 1-5.
    skill_proficiency: dict[str, int] = field(default_factory=dict)
    #: language code -> fluency.
    languages: dict[str, str] = field(default_factory=dict)
    rating_avg: float = 0.0
    rating_count: int = 0
    trust_score: float = 0.0
    response_rate: float = 0.0
    completed_consultations: int = 0
    price_per_minute_minor: int | None = None
    currency: str = "INR"
    city: str | None = None
    country_code: str = "IN"
    available_now: bool = False
    has_slots: bool = False
    verification_status: str = "UNVERIFIED"
    category_keys: tuple[str, ...] = ()


@dataclass(frozen=True)
class Requirement:
    """What the customer needs, from the revalidated intake result."""

    skill_keys: tuple[str, ...] = ()
    language: str | None = None
    urgency: Urgency = Urgency.NORMAL
    country_code: str | None = None
    city: str | None = None
    category_key: str | None = None
    #: Minor units, in the market's currency.
    budget_max_minor: int | None = None


@dataclass
class Component:
    """One scored input, in the shape the UI renders it."""

    name: str
    value: float
    weight: float

    @property
    def contribution(self) -> float:
        return self.value * self.weight


@dataclass
class RankedExpert:
    expert_id: str
    name: str
    headline: str
    score: float
    components: list[Component]
    reasons: list[str]
    warnings: list[str]
    available_now: bool
    price_per_minute_minor: int | None
    currency: str
    city: str | None
    rating_avg: float
    rating_count: int
    matched_skills: list[str]
    missing_skills: list[str]


@dataclass
class MatchResult:
    ranked: list[RankedExpert]
    considered: int
    #: True when the request reached this engine but no candidate could be
    #: ranked. Distinct from an empty `ranked` due to filters.
    no_supply: bool
    notes: list[str] = field(default_factory=list)


def rank(requirement: Requirement, candidates: list[Candidate]) -> MatchResult:
    """Ranks candidates against a requirement, best first.

    Hard filters run first and are not scored, because they are not preferences:
    an unverified expert is never shown, and neither is one outside the
    customer's market. Scoring them low would still show them, and "we showed
    you someone we cannot actually book" is worse than a short list.
    """
    notes: list[str] = []
    eligible = [c for c in candidates if _is_eligible(c, requirement, notes)]

    if not eligible:
        return MatchResult(ranked=[], considered=0, no_supply=True, notes=notes)

    ranked = [_score(requirement, candidate) for candidate in eligible]
    # Score descending, then id ascending. Without the tie-break, two experts on
    # an identical score swap places between requests and the list appears to
    # change on refresh.
    ranked.sort(key=lambda expert: (-expert.score, expert.expert_id))

    return MatchResult(ranked=ranked, considered=len(eligible), no_supply=False, notes=notes)


def _is_eligible(candidate: Candidate, requirement: Requirement, notes: list[str]) -> bool:
    """Filters that are rules rather than preferences.

    Each filter records why it rejected someone, so a "no experts found" result
    can say *which* rule emptied the list. An empty list with no explanation is
    the hardest kind of support ticket to answer.
    """
    if candidate.verification_status != "VERIFIED":
        notes.append(f"dropped {candidate.expert_id}: not verified")
        return False

    if requirement.country_code and candidate.country_code != requirement.country_code:
        notes.append(f"dropped {candidate.expert_id}: outside {requirement.country_code}")
        return False

    # A language requirement is only enforced when the customer named one. An
    # expert who does not speak it is not a degraded match, they are the wrong
    # person, and the customer cannot tell until the consultation has started.
    if requirement.language and not _speaks(candidate, requirement.language):
        notes.append(f"dropped {candidate.expert_id}: does not speak {requirement.language}")
        return False

    return True


def _speaks(candidate: Candidate, language: str) -> bool:
    """Whether the expert can hold the consultation in this language.

    BASIC is accepted here and scored low rather than filtered out. Excluding it
    would leave a customer with no options in a language where the only available
    expert is conversational — and a partial conversation beats no conversation
    as long as the ranking says so.
    """
    return language in candidate.languages


def _score(requirement: Requirement, candidate: Candidate) -> RankedExpert:
    components: list[Component] = []
    reasons: list[str] = []
    warnings: list[str] = []

    # --- skill fit -------------------------------------------------------
    matched, missing, skill_value = _skill_fit(requirement, candidate)
    components.append(Component("skill_fit", skill_value, MatchWeights.SKILL_FIT))
    if requirement.skill_keys:
        if missing:
            reasons.append(f"covers {len(matched)} of {len(requirement.skill_keys)} skills needed")
        else:
            reasons.append(f"covers all {len(requirement.skill_keys)} skills needed")
        if missing:
            warnings.append(f"no declared experience in {', '.join(_humanise(s) for s in missing)}")

    # --- trust -----------------------------------------------------------
    trust_value = _clamp(candidate.trust_score / 100.0)
    components.append(Component("trust", trust_value, MatchWeights.TRUST))
    if candidate.rating_count > 0:
        reasons.append(f"rated {candidate.rating_avg:.1f} by {candidate.rating_count} customers")

    # --- availability ----------------------------------------------------
    availability_value = _availability_value(requirement, candidate)
    components.append(Component("availability", availability_value, MatchWeights.AVAILABILITY))
    if candidate.available_now:
        reasons.append("available right now")
    elif candidate.has_slots:
        reasons.append("has bookable slots")

    # --- language --------------------------------------------------------
    language_value = _language_value(requirement, candidate)
    components.append(Component("language", language_value, MatchWeights.LANGUAGE))
    if requirement.language and requirement.language in candidate.languages:
        reasons.append(f"speaks {_language_label(requirement.language)}")

    # --- price -----------------------------------------------------------
    price_value = _price_value(requirement, candidate)
    components.append(Component("price", price_value, MatchWeights.PRICE))
    if (
        requirement.budget_max_minor is not None
        and candidate.price_per_minute_minor is not None
        and candidate.price_per_minute_minor > requirement.budget_max_minor
    ):
        warnings.append("priced above your stated budget")

    total = sum(component.contribution for component in components) * 100.0

    return RankedExpert(
        expert_id=candidate.expert_id,
        name=candidate.name,
        headline=candidate.headline,
        score=round(total, 2),
        components=components,
        reasons=reasons,
        warnings=warnings,
        available_now=candidate.available_now,
        price_per_minute_minor=candidate.price_per_minute_minor,
        currency=candidate.currency,
        city=candidate.city,
        rating_avg=candidate.rating_avg,
        rating_count=candidate.rating_count,
        matched_skills=list(matched),
        missing_skills=list(missing),
    )


def _skill_fit(
    requirement: Requirement, candidate: Candidate
) -> tuple[list[str], list[str], float]:
    """Skill coverage, weighted by how strongly the expert claims each skill.

    Coverage alone is not enough: an expert who lists five skills at proficiency
    1 and one who lists one skill at proficiency 5 both "cover" a single-skill
    request. Averaging proficiency across the matched skills separates them
    without letting a long, shallow skill list beat a deep one.
    """
    if not requirement.skill_keys:
        return [], [], SKILL_FIT_UNKNOWN

    matched: list[str] = []
    missing: list[str] = []
    for skill in requirement.skill_keys:
        if skill in candidate.skill_keys:
            matched.append(skill)
        else:
            missing.append(skill)

    if not matched:
        return [], missing, 0.0

    coverage = len(matched) / len(requirement.skill_keys)
    depth = sum(
        _clamp(candidate.skill_proficiency.get(skill, 3) / PROFICIENCY_FULL) for skill in matched
    ) / len(matched)

    # Multiplied, not averaged. An expert who covers every skill shallowly and one
    # who covers half of them deeply are both partial answers, and coverage is
    # about whether the request can be served at all while depth is about how well.
    return matched, missing, coverage * depth


def _availability_value(requirement: Requirement, candidate: Candidate) -> float:
    """Availability, valued according to how urgent the request is.

    Being online right now matters most when the request is urgent and matters
    almost nothing when it is a booking for next week — in that case what matters
    is having any slot at all. The scaling is what stops the "available now"
    badge from becoming a permanent ranking advantage for whoever never logs off.
    """
    base = (
        AVAILABLE_SCORE
        if candidate.available_now
        else HAS_SLOTS_SCORE
        if candidate.has_slots
        else NO_SLOTS_SCORE
    )
    if requirement.urgency in (Urgency.HIGH, Urgency.EMERGENCY):
        # Urgent: online-now is the only outcome that helps.
        return base if candidate.available_now else base * 0.3
    if requirement.urgency is Urgency.LOW:
        # Not urgent: a schedule is as good as being online this minute.
        return min(1.0, base + 0.5) if candidate.has_slots else base
    return base


def _language_value(requirement: Requirement, candidate: Candidate) -> float:
    """Fluency-weighted language fit.

    When the customer wrote in English and the expert speaks English, the
    component is a full point. When no language was detected, every expert scores
    the same here, which is correct: we have nothing to discriminate on.
    """
    if not requirement.language:
        return 0.5
    fluency = candidate.languages.get(requirement.language)
    if fluency is None:
        # Filtered out earlier when a language was required, so this only happens
        # for a language the filter did not enforce.
        return 0.0
    return LANGUAGE_FLUENCY_WEIGHTS.get(fluency.upper(), 0.35)


def _price_value(requirement: Requirement, candidate: Candidate) -> float:
    """Price fit. Neutral when there is no budget to compare against.

    Half marks rather than a full point for an unknown price: an expert with no
    published rate should not outrank one whose rate we know and can afford.
    """
    price = candidate.price_per_minute_minor
    if requirement.budget_max_minor is None or requirement.budget_max_minor <= 0:
        return 0.5 if price is not None else 0.25
    if price is None:
        return 0.25
    if price <= requirement.budget_max_minor:
        return 1.0
    # Over budget: decays rather than dropping to zero, so a 5% overage can still
    # win on skill and trust instead of the customer seeing nobody at all.
    overage = (price - requirement.budget_max_minor) / requirement.budget_max_minor
    return _clamp(1.0 - overage)


def _humanise(skill_key: str) -> str:
    return skill_key.replace("_", " ")


def _language_label(code: str) -> str:
    return {
        "en": "English",
        "hi": "Hindi",
        "te": "Telugu",
        "ta": "Tamil",
        "kn": "Kannada",
        "ml": "Malayalam",
        "bn": "Bengali",
        "mr": "Marathi",
        "zh": "Chinese",
        "ms": "Malay",
    }.get(code, code)


def _clamp(value: float) -> float:
    if value != value:  # NaN, which comparisons do not catch
        return 0.0
    return max(0.0, min(1.0, value))
