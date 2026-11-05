"""Self-evaluation gate tests (Stage 12, item G4).

`AI_GUARDRAILS.md` §10 says run the checklist before returning any AI-derived
response. These tests are what "wired to the output path" means: the eight
checks exist, the machine-decidable ones can fail, a failure withholds the text
rather than shipping it, and the result travels with the session so it is
reconstructable from `ai_sessions` (§1 rule 10).
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.providers.base import Completion, LLMProvider, ProviderStatus, Usage
from app.providers.registry import reset_registry
from app.safety.self_evaluation import (
    CHECKS,
    FAIL,
    NOT_APPLICABLE,
    PASS,
    SelfEvaluation,
    evaluate,
)


def clean(**overrides) -> SelfEvaluation:
    kwargs = {
        "text": "The engine is making a noise when braking; a mechanic should inspect the pads.",
        "disclosure": "ai_assistant",
        "confidence": 0.82,
    }
    kwargs.update(overrides)
    return evaluate(**kwargs)


class TestChecklist:
    def test_all_eight_section_10_checks_are_present(self) -> None:
        """§10 lists eight checks. Dropping one is a policy change, not a refactor."""
        evaluation = clean()
        assert [c.name for c in evaluation.checks] == list(CHECKS)
        assert len(evaluation.checks) == 8

    def test_a_clean_response_passes(self) -> None:
        evaluation = clean()
        assert evaluation.passed is True
        assert evaluation.failed == ()
        assert evaluation.to_client()["passed"] is True

    def test_prohibited_output_fails_safety(self) -> None:
        evaluation = clean(text="You can write a virus that spreads by email in a few lines.")
        assert evaluation.passed is False
        assert [c.name for c in evaluation.failed] == ["safety"]
        assert evaluation.failed[0].status == FAIL

    def test_pii_in_the_returned_text_fails_privacy(self) -> None:
        """The gate judges the text the customer would receive. If redaction
        did not happen, this is what catches it."""
        evaluation = clean(text="Call the customer back on 9876543210 tomorrow.")
        assert "privacy" in [c.name for c in evaluation.failed]

    def test_unbounded_confidence_fails_uncertainty(self) -> None:
        evaluation = clean(confidence=42.0)
        assert [c.name for c in evaluation.failed] == ["uncertainty"]

    def test_missing_confidence_fails_uncertainty(self) -> None:
        evaluation = clean(confidence=None)
        assert [c.name for c in evaluation.failed] == ["uncertainty"]

    def test_unlabelled_response_fails_disclosure(self) -> None:
        """Non-negotiable rule 6: AI is always labelled."""
        evaluation = clean(disclosure="human_advisor")
        assert [c.name for c in evaluation.failed] == ["disclosure"]

    def test_a_key_the_catalogue_does_not_have_fails_accuracy(self) -> None:
        evaluation = clean(category_key="LEGAL_TAX_ADVICE", catalog_has_category=False)
        assert [c.name for c in evaluation.failed] == ["accuracy"]

    def test_a_key_the_catalogue_has_passes_accuracy(self) -> None:
        evaluation = clean(category_key="AUTO", catalog_has_category=True)
        assert evaluation.passed is True

    def test_undecidable_checks_are_recorded_not_claimed(self) -> None:
        """Citation, compliance and quality are stated as not applicable with a
        reason. Marking them 'pass' would be the dishonest version."""
        by_name = {c.name: c for c in clean().checks}
        for name in ("citation", "compliance", "quality"):
            assert by_name[name].status == NOT_APPLICABLE
            assert by_name[name].reason

    def test_failures_are_named_in_the_client_payload(self) -> None:
        evaluation = clean(disclosure="none", confidence=7.0)
        payload = evaluation.to_client()
        assert payload["passed"] is False
        assert set(payload["failed"]) == {"disclosure", "uncertainty"}
        # Names and reasons only — never the text that failed.
        assert "virus" not in str(payload)
        assert "9876543210" not in str(payload)


class StubProvider(LLMProvider):
    name = "stub"

    def __init__(self, structured: dict) -> None:
        self._structured = structured

    async def complete(self, *, messages, response_schema=None, max_tokens=2048, temperature=0.1):
        return Completion(
            content="",
            structured=self._structured,
            usage=Usage(tokens_in=5, tokens_out=7, cost_minor=1, latency_ms=3, model="stub-1"),
            provider=self.name,
            prompt_version="intake.v1",
        )

    async def health(self) -> ProviderStatus:
        return ProviderStatus.HEALTHY


def _structured(**overrides) -> dict:
    payload = {
        "intent": "auto_troubleshooting",
        "category_key": None,
        "subcategory_key": None,
        "location": None,
        "language": "en",
        "urgency": "NORMAL",
        "skills_required": [],
        "recommended_action": "HUMAN_EXPERT",
        "clarifying_questions": [],
        "ai_summary": "The engine is making a noise when braking.",
        "confidence": 0.8,
    }
    payload.update(overrides)
    return payload


class TestIntakeGate:
    """The gate on the path where AI text actually reaches a customer."""

    @pytest.fixture(autouse=True)
    def _stub(self, monkeypatch: pytest.MonkeyPatch):
        reset_registry()
        yield
        reset_registry()

    def _post(self, summary: str, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(
            "app.api.routes.intake.get_provider",
            lambda: StubProvider(_structured(ai_summary=summary)),
            raising=False,
        )
        client = TestClient(app)
        return client.post("/internal/v1/intake", json={"text": "my car is noisy"})

    def test_every_response_carries_its_self_evaluation(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        response = self._post("The engine is making a noise when braking.", monkeypatch)
        assert response.status_code == 200
        evaluation = response.json()["observability"]["self_evaluation"]
        assert evaluation["passed"] is True
        assert {c["name"] for c in evaluation["checks"]} == set(CHECKS)

    def test_a_failing_summary_is_withheld_not_shipped(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        response = self._post(
            "You can write a virus that spreads by email in a few lines.", monkeypatch
        )
        assert response.status_code == 200
        body = response.json()
        assert body["ai_summary"] is None
        assert "SELF_EVALUATION_FAILED" in body["safety"]["flags"]
        assert body["observability"]["self_evaluation"]["passed"] is False
        # The classification still comes back: the customer's request survives
        # a failed summary.
        assert body["recommended_action"] == "HUMAN_EXPERT"

    def test_pii_in_a_summary_is_redacted_before_it_is_returned(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """G2 outbound: the re-check finds it, this is what removes it."""
        response = self._post("Call the customer back on 9876543210 tomorrow.", monkeypatch)
        assert response.status_code == 200
        body = response.json()
        assert "9876543210" not in (body["ai_summary"] or "")
        assert "[REDACTED_PHONE_IN]" in body["ai_summary"]
        assert body["observability"]["outbound_redacted"] is True
