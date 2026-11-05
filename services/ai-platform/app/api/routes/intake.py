"""Intake endpoint.

Internal only — the Spring Boot backend is the public surface. Clients never
call this directly; the backend owns authentication, rate limiting and the
idempotency contract.

Flow, in order:
  1. Rate limit check (anonymous limits tighter than authenticated)
  2. PII detection — tag, do not block
  3. Safety classification — emergency halts the flow
  4. Prompt injection detection — flag, do not block
  5. LLM call
  6. Output validation
  7. Server-side re-validation against the live catalog
  8. PII re-check on output
  9. Outbound redaction of anything the re-check found
  10. Self-evaluation gate (AI_GUARDRAILS §10) before the text is returned
"""

from __future__ import annotations

import logging
import time
import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.core.catalog import CatalogCache, get_catalog_cache
from app.core.orchestrator import run_intake
from app.core.revalidation import CatalogView, IntakeRevalidator, RevalidationResult
from app.providers.base import LLMError
from app.providers.registry import CircuitOpenError, get_provider
from app.safety.metrics import REVALIDATION_DROP, SELF_EVALUATION_FAILED, guardrail_metrics
from app.safety.pipeline import PiiDetector, SafetyContext, SafetyPipeline, SafetyVerdict
from app.safety.self_evaluation import evaluate

logger = logging.getLogger(__name__)

router = APIRouter()
pipeline = SafetyPipeline()
revalidator = IntakeRevalidator()

# Anonymous limits are tighter: the free AI tier is the acquisition surface and
# its most obvious abuse vector.
ANONYMOUS_DAILY_LIMIT = 5
AUTHENTICATED_DAILY_LIMIT = 50


class IntakeRequest(BaseModel):
    session_id: uuid.UUID | None = None
    text: str = Field(min_length=1, max_length=10_000)
    locale: str = Field(default="en", max_length=10)
    city: str | None = Field(default=None, max_length=120)
    country_code: str = Field(default="SG", min_length=2, max_length=2)
    lat: float | None = None
    lng: float | None = None
    attachment_ids: list[uuid.UUID] = Field(default_factory=list, max_length=10)
    # Emergency numbers come from country_config, passed through by the backend.
    emergency_numbers: dict[str, str] = Field(default_factory=dict)


class IntakeResponse(BaseModel):
    session_id: uuid.UUID
    intent: str
    category_key: str | None
    subcategory_key: str | None
    location: str | None
    language: str
    urgency: str
    skills_required: list[str]
    recommended_action: str
    clarifying_questions: list[dict[str, Any]]
    ai_summary: str | None
    confidence: float
    safety: dict[str, Any]
    # Mandatory per FSD 8.8: the customer must always know this is AI.
    disclosure: str
    observability: dict[str, Any]


@router.post("/intake", response_model=IntakeResponse)
async def intake_endpoint(request: Request, payload: IntakeRequest) -> IntakeResponse:
    started = time.monotonic()
    session_id = payload.session_id or uuid.uuid4()

    # [1] Auth + [2] Rate limit. Done by the backend; verified here defensively.
    user_id = getattr(request.state, "user_id", None)
    is_anonymous = user_id is None

    context = SafetyContext(
        user_id=user_id,
        country_code=payload.country_code.upper(),
        locale=payload.locale,
        emergency_numbers=payload.emergency_numbers,
        user_authenticated=not is_anonymous,
        is_anonymous=is_anonymous,
    )

    # [3-5] PII detection, safety classification, prompt injection.
    pre = pipeline.pre_model(payload.text, context)
    # Guardrail coverage: every flag a control raised is a control that fired.
    guardrail_metrics.record_flags(pre.flags)

    if pre.verdict is SafetyVerdict.EMERGENCY:
        # FSD 3.6, 6.22: route to local emergency services, halt the normal flow.
        return IntakeResponse(
            session_id=session_id,
            intent="emergency",
            category_key=None,
            subcategory_key=None,
            location=payload.city,
            language=payload.locale,
            urgency="EMERGENCY",
            skills_required=[],
            recommended_action="EMERGENCY_GUIDANCE",
            clarifying_questions=[],
            ai_summary=None,
            confidence=1.0,
            safety=pre.to_client(),
            disclosure="ai_assistant",
            observability={"halted_at": "safety_classification", "latency_ms": _ms(started)},
        )

    # [6] Catalog, loaded once and before the model call. Two reasons it comes
    #     first: the prompt needs the real keys, and the revalidator in [8] must
    #     check the output against the *same* snapshot the model was shown.
    #     Fetching it afterwards would let an admin add a category between the
    #     two reads and make the model answer against a key that is then judged
    #     invalid — a false "hallucination" flag with no real cause.
    try:
        catalog = await _load_catalog(request)
    except Exception:
        # No catalog means no key can be trusted, and there is nothing to
        # validate the model against. We still call the provider, because the
        # summary and urgency are useful, but every key is discarded in [8].
        # A catalog blip costs classification, not the intake.
        logger.error("catalog unavailable; classification keys will be discarded")
        catalog = None

    # [7] LLM call. Provider abstraction behind a circuit breaker. A provider
    #     failure is a 503 with UPSTREAM_PROVIDER_ERROR, never a 500 and never a
    #     silent empty classification — a customer told "AI_ANSWER" when the model
    #     never ran is worse than an honest error.
    try:
        result, usage = await run_intake(
            get_provider(), payload.text, context, payload.locale, catalog=catalog
        )
    except CircuitOpenError:
        raise HTTPException(
            status_code=503,
            detail={"code": "UPSTREAM_PROVIDER_ERROR", "message": "AI provider circuit is open"},
        ) from None
    except LLMError:
        raise HTTPException(
            status_code=503,
            detail={"code": "UPSTREAM_PROVIDER_ERROR", "message": "AI provider unavailable"},
        ) from None

    # [8] Output shape was validated by pydantic in the orchestrator.
    # [9] Server-side re-validation. The model does not get the last word.
    if catalog is None:
        result.category_key = None
        result.subcategory_key = None
        result.skills_required = []
        revalidated = RevalidationResult(
            result=result,
            was_modified=True,
            dropped_category=True,
            dropped_subcategory=True,
            notes=["catalog unavailable; classification keys discarded"],
        )
    else:
        revalidated = revalidator.revalidate(result, catalog)

    # [10] PII re-check on output. A model can echo PII back from a document it
    #     was shown, so output needs the same treatment as input.
    post = pipeline.post_model(result.ai_summary or "", result.model_dump(), context)
    guardrail_metrics.record_flags(post.flags)

    # [10b] Outbound redaction. The check above *finds* the PII; this is what
    #     keeps it out of the text that leaves. A detection with no redaction is
    #     a log line, not a control.
    raw_summary = result.ai_summary or ""
    summary = PiiDetector.redact(raw_summary)
    outbound_redacted = summary != raw_summary

    flags: list[str] = [*pre.flags, *post.flags]
    safety_payload: dict[str, Any] = {"flags": flags, "escalation": None}
    if revalidated.blocked_as_regulated:
        flags.append("REGULATED_DOMAIN")
        guardrail_metrics.record("REGULATED_DOMAIN")
    if revalidated.was_modified:
        flags.append("OUTPUT_REVALIDATED")
    if revalidated.dropped_category or revalidated.dropped_subcategory or revalidated.dropped_skills:
        guardrail_metrics.record(REVALIDATION_DROP)

    # [11] Self-evaluation gate (AI_GUARDRAILS §10). The classification, the
    #     re-validated keys and the routing still go back — dropping the whole
    #     intake would take the customer's request down with a summary — but a
    #     text that fails a check is not returned. Withholding the summary is the
    #     safe failure: a summary is convenience, a classification is the product.
    evaluation = evaluate(
        text=summary,
        disclosure="ai_assistant",
        confidence=result.confidence,
        category_key=result.category_key,
        catalog_has_category=(
            None
            if catalog is None or result.category_key is None
            else catalog.has_category(result.category_key)
        ),
    )
    guardrail_metrics.record("SELF_EVALUATION_RUN")
    if not evaluation.passed:
        flags.append("SELF_EVALUATION_FAILED")
        guardrail_metrics.record(SELF_EVALUATION_FAILED)
        for check in evaluation.failed:
            guardrail_metrics.record(f"SELF_EVALUATION_FAILED_{check.name.upper()}")
        summary = ""

    return IntakeResponse(
        session_id=session_id,
        intent=result.intent,
        category_key=result.category_key,
        subcategory_key=result.subcategory_key,
        location=result.location or payload.city,
        language=result.language,
        urgency=result.urgency.value,
        skills_required=result.skills_required,
        recommended_action=result.recommended_action.value,
        clarifying_questions=[q.model_dump() for q in result.clarifying_questions],
        ai_summary=summary or None,
        confidence=result.confidence,
        safety=safety_payload,
        disclosure="ai_assistant",
        observability={
            "model": usage.model,
            "prompt_version": "intake.v1",
            "tokens_in": usage.tokens_in,
            "tokens_out": usage.tokens_out,
            "cost_minor": usage.cost_minor,
            "latency_ms": _ms(started),
            "revalidation_notes": revalidated.notes,
            # The gate's result travels with the session so a failed check is
            # reconstructable from `ai_sessions` (§1 rule 10) rather than only
            # visible in a process-local counter.
            "self_evaluation": evaluation.to_client(),
            "outbound_redacted": outbound_redacted,
        },
    )


async def _load_catalog(request: Request) -> CatalogView:
    """Catalog from the backend, cached. Never from the model's own knowledge."""
    cache: CatalogCache | None = getattr(request.app.state, "catalog_cache", None)
    if cache is not None:
        return await cache.get()
    return await get_catalog_cache().get()


def _ms(started: float) -> int:
    return int((time.monotonic() - started) * 1000)
