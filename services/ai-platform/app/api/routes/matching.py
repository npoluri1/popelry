"""Matching endpoint.

The ranking half of Stage 3. Internal only, like intake: the Spring Boot backend
is the public surface and owns authentication, rate limiting and persistence. A
client that could reach this directly could rank arbitrary experts, which is a
query we do not want on a public path.

The backend sends the candidates. It is the only service with a database
connection, and having this service reach back into the backend for candidates
would add a round trip and a second, divergent filter definition. The engine here
is deliberately stateless: given a requirement and a list of experts, it returns
a ranking. Same input, same output, every time — which is what makes it testable
and what makes a ranking dispute answerable.
"""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.core.matching import (
    Candidate,
    MatchWeights,
    RankedExpert,
    Requirement,
    Urgency,
    rank,
)

router = APIRouter()


class CandidateModel(BaseModel):
    expert_id: str = Field(min_length=1, max_length=64)
    name: str = Field(default="", max_length=200)
    headline: str = Field(default="", max_length=400)
    skill_keys: list[str] = Field(default_factory=list, max_length=50)
    skill_proficiency: dict[str, int] = Field(default_factory=dict)
    languages: dict[str, str] = Field(default_factory=dict)
    rating_avg: float = Field(default=0.0, ge=0.0, le=5.0)
    rating_count: int = Field(default=0, ge=0)
    trust_score: float = Field(default=0.0, ge=0.0, le=100.0)
    response_rate: float = Field(default=0.0, ge=0.0, le=100.0)
    completed_consultations: int = Field(default=0, ge=0)
    price_per_minute_minor: int | None = Field(default=None, ge=0)
    currency: str = Field(default="INR", max_length=3)
    city: str | None = Field(default=None, max_length=120)
    country_code: str = Field(default="IN", min_length=2, max_length=2)
    available_now: bool = False
    has_slots: bool = False
    verification_status: str = Field(default="UNVERIFIED", max_length=20)
    category_keys: list[str] = Field(default_factory=list, max_length=20)


class RequirementModel(BaseModel):
    skill_keys: list[str] = Field(default_factory=list, max_length=20)
    language: str | None = Field(default=None, max_length=10)
    urgency: Urgency = Urgency.NORMAL
    country_code: str | None = Field(default=None, min_length=2, max_length=2)
    city: str | None = Field(default=None, max_length=120)
    category_key: str | None = Field(default=None, max_length=60)
    budget_max_minor: int | None = Field(default=None, ge=0)


class MatchRequest(BaseModel):
    requirement: RequirementModel
    candidates: list[CandidateModel] = Field(default_factory=list, max_length=200)
    #: Echoed back so the backend can tie a ranking to the request that produced it.
    request_id: str | None = Field(default=None, max_length=64)


class ComponentResponse(BaseModel):
    name: str
    value: float
    weight: float
    contribution: float


class RankedExpertResponse(BaseModel):
    expert_id: str
    name: str
    headline: str
    score: float
    components: list[ComponentResponse]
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


class MatchResponse(BaseModel):
    request_id: str | None
    ranked: list[RankedExpertResponse]
    considered: int
    no_supply: bool
    notes: list[str]
    #: The weights used, returned with every result. An explanation that omits its
    #: own weights is not an explanation, and it lets the UI say "ranked mostly on
    #: skills and trust" without hard-coding a number that then drifts.
    weights: dict[str, float]


@router.post("/match", response_model=MatchResponse)
async def match_endpoint(payload: MatchRequest) -> MatchResponse:
    requirement = Requirement(
        skill_keys=tuple(payload.requirement.skill_keys),
        language=payload.requirement.language,
        urgency=payload.requirement.urgency,
        country_code=payload.requirement.country_code,
        city=payload.requirement.city,
        category_key=payload.requirement.category_key,
        budget_max_minor=payload.requirement.budget_max_minor,
    )

    candidates = [
        Candidate(
            expert_id=c.expert_id,
            name=c.name,
            headline=c.headline,
            skill_keys=tuple(c.skill_keys),
            skill_proficiency=dict(c.skill_proficiency),
            languages=dict(c.languages),
            rating_avg=c.rating_avg,
            rating_count=c.rating_count,
            trust_score=c.trust_score,
            response_rate=c.response_rate,
            completed_consultations=c.completed_consultations,
            price_per_minute_minor=c.price_per_minute_minor,
            currency=c.currency,
            city=c.city,
            country_code=c.country_code,
            available_now=c.available_now,
            has_slots=c.has_slots,
            verification_status=c.verification_status,
            category_keys=tuple(c.category_keys),
        )
        for c in payload.candidates
    ]

    result = rank(requirement, candidates)

    return MatchResponse(
        request_id=payload.request_id,
        ranked=[_to_response(expert) for expert in result.ranked],
        considered=result.considered,
        no_supply=result.no_supply,
        notes=result.notes,
        weights={
            "skill_fit": MatchWeights.SKILL_FIT,
            "trust": MatchWeights.TRUST,
            "availability": MatchWeights.AVAILABILITY,
            "language": MatchWeights.LANGUAGE,
            "price": MatchWeights.PRICE,
        },
    )


def _to_response(expert: RankedExpert) -> RankedExpertResponse:
    return RankedExpertResponse(
        expert_id=expert.expert_id,
        name=expert.name,
        headline=expert.headline,
        score=expert.score,
        components=[
            ComponentResponse(
                name=component.name,
                value=round(component.value, 4),
                weight=component.weight,
                contribution=round(component.contribution, 4),
            )
            for component in expert.components
        ],
        reasons=expert.reasons,
        warnings=expert.warnings,
        available_now=expert.available_now,
        price_per_minute_minor=expert.price_per_minute_minor,
        currency=expert.currency,
        city=expert.city,
        rating_avg=expert.rating_avg,
        rating_count=expert.rating_count,
        matched_skills=expert.matched_skills,
        missing_skills=expert.missing_skills,
    )
