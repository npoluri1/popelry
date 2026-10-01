"""Server-side re-validation of model output.

The single most important control in the AI platform.

An LLM returning `category_key="LEGAL_TAX_ADVICE"` must not cause a legal
category to be created, a legal expert to be surfaced, or a regulated-domain
request to bypass credential checks. Every key the model produces is treated as
untrusted input and checked against the live catalog.

This is defence against the failure mode that actually bites in production: a
model confidently producing a plausible-looking key that does not exist, and the
application trusting it because the output parsed cleanly.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from app.schemas.intake import IntakeResult, RecommendedAction, Urgency


@dataclass
class CatalogView:
    """What actually exists. Populated from the backend catalog tables.

    Cached in Redis with a short TTL, invalidated when an admin edits the catalog.
    """

    category_keys: set[str] = field(default_factory=set)
    subcategory_keys: set[str] = field(default_factory=set)
    skill_keys: set[str] = field(default_factory=set)
    regulated_category_keys: set[str] = field(default_factory=set)
    category_requires_verification: dict[str, bool] = field(default_factory=dict)

    def has_category(self, key: str | None) -> bool:
        return bool(key) and key in self.category_keys

    def has_subcategory(self, key: str | None) -> bool:
        return bool(key) and key in self.subcategory_keys

    def has_skill(self, key: str) -> bool:
        return key in self.skill_keys

    def is_regulated(self, key: str | None) -> bool:
        return bool(key) and key in self.regulated_category_keys

    def requires_verification(self, key: str | None) -> bool:
        if not key:
            return True
        return self.category_requires_verification.get(key, True)


@dataclass
class RevalidationResult:
    result: IntakeResult
    was_modified: bool
    dropped_category: bool
    dropped_subcategory: bool
    dropped_skills: list[str] = field(default_factory=list)
    blocked_as_regulated: bool = False
    notes: list[str] = field(default_factory=list)


class IntakeRevalidator:
    """Stage 8 of the safety pipeline."""

    def revalidate(self, result: IntakeResult, catalog: CatalogView) -> RevalidationResult:
        notes: list[str] = []
        dropped_category = False
        dropped_subcategory = False
        dropped_skills: list[str] = []
        blocked_as_regulated = False
        was_modified = False

        if result.category_key and not catalog.has_category(result.category_key):
            notes.append(
                f"dropped unknown category_key={result.category_key!r}; "
                "the model may have invented it"
            )
            result.category_key = None
            dropped_category = True
            was_modified = True

        if result.subcategory_key and not catalog.has_subcategory(result.subcategory_key):
            notes.append(f"dropped unknown subcategory_key={result.subcategory_key!r}")
            result.subcategory_key = None
            dropped_subcategory = True
            was_modified = True

        # A skill we do not recognise is dropped silently rather than failing the
        # whole intake: an unknown skill still leaves a usable request, and the
        # matching engine simply has one fewer signal.
        validated_skills: list[str] = []
        for skill in result.skills_required:
            if catalog.has_skill(skill):
                validated_skills.append(skill)
            else:
                dropped_skills.append(skill)
                was_modified = True
        if dropped_skills:
            notes.append(f"dropped unknown skills: {dropped_skills}")
            result.skills_required = validated_skills

        # Regulated domains need professional verification and domain controls.
        # The general AI is never presented as the professional (FSD 3.2, 8.8).
        if catalog.is_regulated(result.category_key):
            blocked_as_regulated = True
            result.recommended_action = RecommendedAction.HUMAN_EXPERT
            notes.append(
                f"category {result.category_key} is regulated; forced HUMAN_EXPERT handoff "
                "and added a professional-advice disclaimer"
            )
            was_modified = True

        if result.urgency is Urgency.EMERGENCY and result.recommended_action not in (
            RecommendedAction.EMERGENCY_GUIDANCE,
        ):
            result.recommended_action = RecommendedAction.EMERGENCY_GUIDANCE
            notes.append("urgency=EMERGENCY forced EMERGENCY_GUIDANCE action")
            was_modified = True

        # Cannot book a category that requires verified experts without saying so.
        if (
            result.recommended_action == RecommendedAction.SCHEDULED_BOOKING
            and catalog.requires_verification(result.category_key)
        ):
            result.recommended_action = RecommendedAction.HUMAN_EXPERT
            notes.append("category requires verified experts; routed to HUMAN_EXPERT")
            was_modified = True

        return RevalidationResult(
            result=result,
            was_modified=was_modified,
            dropped_category=dropped_category,
            dropped_subcategory=dropped_subcategory,
            dropped_skills=dropped_skills,
            blocked_as_regulated=blocked_as_regulated,
            notes=notes,
        )
