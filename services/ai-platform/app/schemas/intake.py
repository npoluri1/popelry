"""Intake schema.

The structured output the intake agent must produce. This is the contract
between the model and the rest of the system.

The critical rule: every field here is a PROPOSAL. Before anything persists,
the orchestrator re-validates category_key, subcategory_key and skill keys
against the live catalog. A hallucinated category does not create a category; it
fails the lookup. See `app/core/revalidation.py`.
"""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field, field_validator


class Urgency(StrEnum):
    LOW = "LOW"
    NORMAL = "NORMAL"
    HIGH = "HIGH"
    EMERGENCY = "EMERGENCY"


class RecommendedAction(StrEnum):
    AI_ANSWER = "AI_ANSWER"
    HUMAN_EXPERT = "HUMAN_EXPERT"
    LOCAL_SERVICE = "LOCAL_SERVICE"
    VIDEO_CONSULTATION = "VIDEO_CONSULTATION"
    SCHEDULED_BOOKING = "SCHEDULED_BOOKING"
    EMERGENCY_GUIDANCE = "EMERGENCY_GUIDANCE"
    CLARIFY = "CLARIFY"


# More than this and the customer abandons before reaching an expert, which
# defeats the purpose of an AI front door.
MAX_CLARIFYING_QUESTIONS = 3


class ClarifyingQuestion(BaseModel):
    """At most `MAX_CLARIFYING_QUESTIONS` survive, enforced by a validator on
    `IntakeResult.clarifying_questions`."""

    q: str = Field(min_length=1, max_length=300)
    type: str = Field(default="SINGLE_CHOICE", pattern="^(SINGLE_CHOICE|MULTI_CHOICE|FREE_TEXT)$")
    options: list[str] = Field(default_factory=list, max_length=6)


class IntakeResult(BaseModel):
    """Model output. Validated for shape, not for truth."""

    # Defaults rather than required. A model that omits it still produced a usable
    # classification, and rejecting the whole intake over a label is a worse
    # failure than storing "unclassified" and letting the catalog re-validation
    # carry the real weight.
    intent: str = Field(default="unclassified", min_length=1, max_length=120)
    # Keys, not IDs. The model does not know our UUIDs and must not invent them.
    category_key: str | None = Field(default=None, max_length=60)
    subcategory_key: str | None = Field(default=None, max_length=60)
    location: str | None = Field(default=None, max_length=120)
    language: str = Field(default="en", max_length=10)
    urgency: Urgency = Urgency.NORMAL
    skills_required: list[str] = Field(default_factory=list, max_length=20)
    recommended_action: RecommendedAction = RecommendedAction.AI_ANSWER
    # The bound here is deliberately looser than the 3-question cap the
    # validator below enforces. A `max_length=3` would reject the payload outright
    # before the validator ran, turning "keep the first three" into "reject the
    # intake" — losing a perfectly good classification over surplus questions.
    clarifying_questions: list[ClarifyingQuestion] = Field(default_factory=list, max_length=10)
    ai_summary: str | None = Field(default=None, max_length=1500)
    confidence: float = Field(default=0.5, ge=0.0, le=1.0)

    @field_validator("clarifying_questions")
    @classmethod
    def cap_questions(cls, v: list[ClarifyingQuestion]) -> list[ClarifyingQuestion]:
        return v[:MAX_CLARIFYING_QUESTIONS]

    @field_validator("skills_required")
    @classmethod
    def normalise_skills(cls, v: list[str]) -> list[str]:
        seen: list[str] = []
        for skill in v:
            normalised = skill.strip().lower().replace(" ", "_")
            if normalised and normalised not in seen:
                seen.append(normalised)
        return seen

    @property
    def needs_clarification(self) -> bool:
        return self.recommended_action is RecommendedAction.CLARIFY or bool(
            self.clarifying_questions
        )
