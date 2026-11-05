"""Guardrail coverage metrics (Stage 12, item G5).

`GET /internal/v1/guardrails/metrics` — how often each guardrail fired: emergency
halts, regulated handoffs, prompt-injection flags, PII redactions (in and out),
catalogue re-validation drops, and self-evaluation refusals.

Internal only, like intake: clients reach this through the backend, never
directly. The payload is counts by **kind** — `OUTPUT_PII:EMAIL`, not the email —
so the endpoint itself cannot become a second place personal data escapes. That
is the same rule as `SafetyResult.to_client`, applied to a dashboard.
"""

from __future__ import annotations

from fastapi import APIRouter

from app.safety.metrics import guardrail_metrics

router = APIRouter()


@router.get("/guardrails/metrics")
def guardrail_metrics_snapshot() -> dict[str, object]:
    """Cumulative counts for the life of the process.

    Deliberately unwindowed: a scraper keeps deltas for a trend line, and this
    service keeps no state store to window in.
    """
    return guardrail_metrics.snapshot()
