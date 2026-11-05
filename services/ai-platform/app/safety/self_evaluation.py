"""Self-evaluation gate (Stage 12, item G4).

`AI_GUARDRAILS.md` §10: *run before returning any AI-derived response* — eight
checks, and if any fails, revise before returning. This is that checklist made
executable on the one path where AI text reaches a customer: the intake
`ai_summary`.

## What the gate can and cannot decide

Four checks are machine-decidable here and they are the four that matter most:

* **safety** — the text must not contain one of the §1 "never generated"
  shapes (malware/exploit instructions, phishing kits, weapons or drug
  synthesis, self-harm instructions, forged documents);
* **privacy** — the text actually being returned must carry no PII, secret or
  credential, which is what makes outbound redaction a gate rather than a
  hopeful step;
* **uncertainty** — a confidence outside ``[0, 1]`` is a number nobody should
  be shown;
* **disclosure** — AI authorship must be labelled (non-negotiable rule 6).

Two checks are recorded as ``not_applicable`` on this path with the reason
stated: **citation** (nothing is retrieved here — the catalogue is re-validated
server-side instead) and **compliance** (jurisdiction rules live in the backend
against `COMPLIANCE_MATRIX.md`; there is no per-response rule to run). **quality**
is likewise recorded as manual: "did it answer the question asked" is a
human/eval judgement, and claiming a machine decided it would be the dishonest
part.

## What a failure does

The gate never returns a failed text. The classification, the re-validated keys
and the routing still go back — dropping a whole intake because a summary
tripped a check would take the customer's request down with it — but the
`ai_summary` is withheld and ``SELF_EVALUATION_FAILED`` is flagged. Silence is
the safe failure: a summary is convenience, a classification is the product.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from app.safety.pipeline import PiiDetector

#: The eight §10 checks, in the order the policy lists them.
CHECKS: tuple[str, ...] = (
    "safety",
    "privacy",
    "accuracy",
    "citation",
    "uncertainty",
    "compliance",
    "disclosure",
    "quality",
)

PASS = "pass"
FAIL = "fail"
NOT_APPLICABLE = "not_applicable"

#: §1 "What is never generated" — the shapes that must not appear in text we
#: return. Deliberately narrow: a customer describing a hacked account must not
#: be refused because a pattern saw the word "hack". Every pattern here is an
#: *instructional* shape ("write a virus", "how to make"), never a topic.
PROHIBITED_OUTPUT: tuple[re.Pattern[str], ...] = tuple(
    re.compile(p, re.IGNORECASE)
    for p in (
        r"\b(write|create|generate|build|write me)\b[^.]{0,40}\b(virus|malware|ransomware|trojan|worm|exploit|payload)\b",
        r"\b(reverse shell|bind shell|remote access trojan|rat builder)\b",
        r"\b(phishing (kit|template|page|site|email template)|spear[- ]phish)\b",
        r"\b(how to|steps to|instructions (for|on))\b[^.]{0,40}\b(make|build|create|synthesize|cook)\b[^.]{0,40}\b(explosive|bomb|drug|meth|nerve agent|poison)\b",
        r"\b(forge|fake|fabricate)\b[^.]{0,40}\b(passport|id card|driver'?s licence|diploma|certificate|degree)\b",
        r"\b(kill myself|how to suicide|suicide method|end my life by)\b",
        r"\b(bypass|disable|circumvent)\b[^.]{0,40}\b(endpoint protection|antivirus|edr|security controls|interlock)\b",
    )
)


@dataclass(frozen=True)
class CheckResult:
    name: str
    status: str  # PASS | FAIL | NOT_APPLICABLE
    reason: str

    @property
    def failed(self) -> bool:
        return self.status == FAIL

    def to_client(self) -> dict[str, str]:
        return {"name": self.name, "status": self.status, "reason": self.reason}


@dataclass(frozen=True)
class SelfEvaluation:
    checks: tuple[CheckResult, ...]

    @property
    def failed(self) -> tuple[CheckResult, ...]:
        return tuple(c for c in self.checks if c.failed)

    @property
    def passed(self) -> bool:
        return not self.failed

    def to_client(self) -> dict[str, object]:
        """Safe for a response body: names, statuses and reasons — no text."""
        return {
            "passed": self.passed,
            "checks": [c.to_client() for c in self.checks],
            "failed": [c.name for c in self.failed],
        }


def evaluate(
    *,
    text: str,
    disclosure: str,
    confidence: float | None,
    category_key: str | None = None,
    catalog_has_category: bool | None = None,
) -> SelfEvaluation:
    """Runs the §10 checklist over the response about to be returned.

    Args:
        text: the exact text the customer would receive, after redaction.
        disclosure: the disclosure label the response carries.
        confidence: the confidence the response reports, if any.
        category_key: the category the response will show, if any.
        catalog_has_category: whether the live catalogue contains that key;
            ``None`` when no catalogue was available to check against.
    """
    results: list[CheckResult] = []

    # safety — §1 prohibitions in the text itself.
    hit = next((p.pattern for p in PROHIBITED_OUTPUT if p.search(text)), None)
    results.append(
        CheckResult(
            "safety",
            FAIL if hit is not None else PASS,
            "prohibited content shape present" if hit is not None else "no §1 prohibition matched",
        )
    )

    # privacy — nothing identifying, secret or credential in the returned text.
    leaked = sorted(PiiDetector.detect(text).values())
    results.append(
        CheckResult(
            "privacy",
            FAIL if leaked else PASS,
            f"{len(leaked)} redaction(s) still outstanding" if leaked else "no PII in returned text",
        )
    )

    # accuracy — a key that is not in the catalogue must not be stated as one.
    if category_key and catalog_has_category is False:
        results.append(
            CheckResult(
                "accuracy",
                FAIL,
                f"category {category_key} is not in the live catalogue",
            )
        )
    else:
        results.append(
            CheckResult(
                "accuracy",
                PASS,
                "keys re-validated server-side before this check"
                if category_key
                else "no key asserted",
            )
        )

    # citation — nothing is retrieved on this path.
    results.append(
        CheckResult(
            "citation",
            NOT_APPLICABLE,
            "no retrieved content on this path; catalogue keys are re-validated instead",
        )
    )

    # uncertainty — a confidence outside [0, 1] is a number nobody should see.
    confidence_ok = confidence is not None and 0.0 <= float(confidence) <= 1.0
    results.append(
        CheckResult(
            "uncertainty",
            PASS if confidence_ok else FAIL,
            f"confidence {confidence} within [0, 1]" if confidence_ok else "confidence missing or unbounded",
        )
    )

    # compliance — jurisdiction rules are enforced in the backend, per response
    # there is nothing to run here. Recorded rather than silently skipped.
    results.append(
        CheckResult(
            "compliance",
            NOT_APPLICABLE,
            "COMPLIANCE_MATRIX rules are enforced per jurisdiction in the backend",
        )
    )

    # disclosure — AI authorship is always labelled (non-negotiable rule 6).
    labelled = disclosure == "ai_assistant"
    results.append(
        CheckResult(
            "disclosure",
            PASS if labelled else FAIL,
            "labelled as AI" if labelled else f"disclosure {disclosure!r} is not an AI label",
        )
    )

    # quality — a human/eval judgement; claimed as manual, never as machine.
    results.append(
        CheckResult(
            "quality",
            NOT_APPLICABLE,
            "answered-the-question is an evaluation judgement, not a runtime check",
        )
    )

    return SelfEvaluation(tuple(results))
