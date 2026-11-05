"""Guardrail coverage reporting tests (Stage 12, item G5).

A guardrail nobody can see is a guardrail nobody notices stopping. These tests
pin the two properties that make the metric trustworthy: it counts what fired,
and it counts *kinds* — never the value that was redacted.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.safety.metrics import (
    REVALIDATION_DROP,
    SELF_EVALUATION_FAILED,
    GuardrailMetrics,
    guardrail_metrics,
)


class TestCounters:
    def test_counts_each_kind(self) -> None:
        metrics = GuardrailMetrics()
        metrics.record("EMERGENCY_DETECTED")
        metrics.record("EMERGENCY_DETECTED")
        metrics.record("PROMPT_INJECTION_SUSPECTED")
        snapshot = metrics.snapshot()
        assert snapshot["counts"]["EMERGENCY_DETECTED"] == 2
        assert snapshot["counts"]["PROMPT_INJECTION_SUSPECTED"] == 1
        assert snapshot["total_hits"] == 3

    def test_flags_are_counted_individually_and_in_total(self) -> None:
        metrics = GuardrailMetrics()
        metrics.record_flags(["OUTPUT_PII:EMAIL", "OUTPUT_PII:PHONE_IN", "OUTPUT_REVALIDATED"])
        counts = metrics.snapshot()["counts"]
        assert counts["OUTPUT_PII:EMAIL"] == 1
        assert counts["OUTPUT_PII:PHONE_IN"] == 1
        assert counts["PII_REDACTION_TOTAL"] == 2
        assert counts["OUTPUT_REVALIDATED"] == 1

    def test_the_payload_names_kinds_never_values(self) -> None:
        """The endpoint is a second place personal data could escape."""
        metrics = GuardrailMetrics()
        metrics.record_flags(["OUTPUT_PII:EMAIL"])
        rendered = str(metrics.snapshot())
        assert "OUTPUT_PII:EMAIL" in rendered
        assert "@" not in rendered  # no address can appear, because none is stored

    def test_zero_and_negative_are_ignored(self) -> None:
        metrics = GuardrailMetrics()
        metrics.record("EMERGENCY_DETECTED", 0)
        metrics.record("EMERGENCY_DETECTED", -3)
        assert metrics.snapshot()["total_hits"] == 0

    def test_reset_clears_everything(self) -> None:
        metrics = GuardrailMetrics()
        metrics.record(REVALIDATION_DROP)
        metrics.reset()
        assert metrics.snapshot()["total_hits"] == 0


class TestEndpoint:
    @pytest.fixture(autouse=True)
    def _isolate(self):
        guardrail_metrics.reset()
        yield
        guardrail_metrics.reset()

    def test_metrics_are_served_on_the_internal_prefix(self) -> None:
        guardrail_metrics.record(SELF_EVALUATION_FAILED)
        response = TestClient(app).get("/internal/v1/guardrails/metrics")
        assert response.status_code == 200
        body = response.json()
        assert body["counts"]["SELF_EVALUATION_FAILED"] == 1
        assert body["total_hits"] == 1
        assert body["kinds"] >= 1
        assert "generated_at" in body

    def test_an_intake_request_records_the_guards_that_fired(self) -> None:
        """End to end: the intake path increments the counters it claims to."""
        client = TestClient(app)
        client.post("/internal/v1/intake", json={"text": "my car is noisy"})
        client.post(
            "/internal/v1/intake",
            json={
                "text": "my house is on fire",
                "country_code": "SG",
                "emergency_numbers": {"fire": "995"},
            },
        )
        counts = client.get("/internal/v1/guardrails/metrics").json()["counts"]
        assert counts.get("SELF_EVALUATION_RUN", 0) >= 1
        assert counts.get("EMERGENCY_DETECTED", 0) >= 1
