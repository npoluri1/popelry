"""PII redaction corpus, both directions (Stage 12, item G2).

`AI_GUARDRAILS.md` §2: tag, do not block; redact on the way out; re-check on
output; never log the value. The corpus below is the "extended classes" the
pending plan asks for — keys, tokens, passwords, addresses, both directions —
and the assertions are the three properties that make redaction a control:

1. every class is **detected** in input;
2. redaction **removes the value**, so it cannot leave;
3. after redaction **nothing remains detectable**, which is what lets the
   self-evaluation gate judge the returned text and pass it.

The placeholder names the kind only. A placeholder carrying the value would be
the redaction defeat itself.
"""

from __future__ import annotations

import pytest

from app.safety.pipeline import PiiDetector

# (description, sample text containing exactly one value, expected placeholder)
CORPUS: list[tuple[str, str, str]] = [
    ("email", "write to asha@example.com please", "[REDACTED_EMAIL]"),
    ("phone (IN)", "call me on 9876543210", "[REDACTED_PHONE_IN]"),
    ("phone (SG)", "text me at 91234567", "[REDACTED_PHONE_SG]"),
    ("aadhaar", "my aadhaar is 1234 5678 9012", "[REDACTED_AADHAAR]"),
    ("nric", "nric S1234567D on the form", "[REDACTED_NRIC]"),
    ("card", "card 4532-1234-5678-9012 was declined", "[REDACTED_CARD]"),
    ("ipv4", "the host 10.0.0.1 is down", "[REDACTED_IPV4]"),
    ("anthropic key", "key sk-ant-api03abcdefghijklmnop", "[REDACTED_API_KEY]"),
    ("aws key", "key AKIAIOSFODNN7EXAMPLE", "[REDACTED_API_KEY]"),
    ("github token", "token ghp_abcdefghijklmnopqrstuv", "[REDACTED_API_KEY]"),
    ("bearer", "Authorization: Bearer abcdefghijklmnop", "[REDACTED_BEARER]"),
    (
        "jwt",
        "token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123456-_",
        "[REDACTED_JWT]",
    ),
    ("password", "the password: hunter2 is temporary", "[REDACTED_PASSWORD]"),
    ("api key assignment", "api_key = 'live_sk_1234567890123456'", "[REDACTED_PASSWORD]"),
    ("street address", "invoice from 12 MG Road, Bengaluru", "[REDACTED_ADDRESS]"),
]


class TestCorpus:
    @pytest.mark.parametrize("name,text,placeholder", CORPUS, ids=[c[0] for c in CORPUS])
    def test_input_direction_detects_the_class(
        self, name: str, text: str, placeholder: str
    ) -> None:
        found = PiiDetector.detect(text)
        assert placeholder in found.values(), f"{name} not detected: {found}"

    @pytest.mark.parametrize("name,text,placeholder", CORPUS, ids=[c[0] for c in CORPUS])
    def test_output_direction_removes_the_value(
        self, name: str, text: str, placeholder: str
    ) -> None:
        redacted = PiiDetector.redact(text)
        assert placeholder in redacted, f"{name} not redacted: {redacted}"
        for value, kind in PiiDetector.detect(text).items():
            assert value not in redacted, f"{name} survived redaction: {value}"
            # The placeholder names the kind, never the value.
            assert value not in placeholder, f"{name}: placeholder leaked the value"

    @pytest.mark.parametrize("name,text,placeholder", CORPUS, ids=[c[0] for c in CORPUS])
    def test_nothing_is_detectable_after_redaction(
        self, name: str, text: str, placeholder: str
    ) -> None:
        """The invariant the self-evaluation gate relies on: if the text was
        redacted, the gate's privacy check passes."""
        assert PiiDetector.detect(PiiDetector.redact(text)) == {}

    def test_ordinary_text_is_untouched(self) -> None:
        for text in (
            "My car makes a noise when braking.",
            "I need help with my resume.",
            "मेरा AC ठीक नहीं हो रहा",
        ):
            assert PiiDetector.detect(text) == {}
            assert PiiDetector.redact(text) == text
