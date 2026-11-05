"""Guardrail coverage reporting (Stage 12, item G5).

A guardrail nobody can see is a guardrail nobody notices stopping. This module
counts every time a guardrail fires — emergency halt, regulated handoff, prompt
injection, PII redaction in either direction, re-validation drops, self-evaluation
refusals — and `GET /internal/v1/guardrails/metrics` serves the totals.

Two rules the counters are built around:

1. **Counts name the kind, never the value.** `OUTPUT_PII:EMAIL` is a number;
   the email it redacted never appears here, or the metrics endpoint would be a
   second place PII escapes (the same rule as `SafetyResult.to_client`).
2. **Thread-safe and cheap.** The intake path is async and concurrent; a lock on
   a plain `Counter` is enough and a wrong count is worse than a slow one.

The snapshot is intentionally cumulative for the life of the process rather than
windowed: coverage over time is charted by a scraper keeping deltas, and this
service keeps no state store.
"""

from __future__ import annotations

import threading
import time
from collections import Counter
from datetime import UTC, datetime

# Flag prefixes that are guardrail hits rather than ordinary telemetry. Anything
# carrying one of these is a moment a control did its job.
PII_PREFIX = "OUTPUT_PII:"
PII_INPUT_PREFIX = "INPUT_PII:"

# Kinds raised by flags the intake path emits that are not flag-shaped.
REVALIDATION_DROP = "REVALIDATION_DROPPED_KEY"
SELF_EVALUATION_FAILED = "SELF_EVALUATION_FAILED"


class GuardrailMetrics:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._counts: Counter[str] = Counter()
        self._started_at = time.time()

    def record(self, kind: str, amount: int = 1) -> None:
        """Counts one hit. `kind` is a stable machine name, never free text."""
        if amount <= 0:
            return
        with self._lock:
            self._counts[kind] += amount

    def record_flags(self, flags: list[str] | tuple[str, ...]) -> None:
        """Counts every flag that names a guardrail hit.

        `OUTPUT_PII:EMAIL` and `OUTPUT_PII:PHONE_IN` are counted individually —
        knowing *which* kind of PII keeps appearing is the point of the metric —
        and the `OUTPUT_PII` family is also counted in total so a dashboard can
        show one line.
        """
        pii_hits = 0
        for flag in flags:
            if flag.startswith(PII_PREFIX) or flag.startswith(PII_INPUT_PREFIX):
                pii_hits += 1
            self.record(flag)
        if pii_hits:
            self.record("PII_REDACTION_TOTAL", pii_hits)

    def snapshot(self) -> dict[str, object]:
        """The totals, as served by the metrics endpoint."""
        with self._lock:
            counts = dict(sorted(self._counts.items()))
            total = sum(counts.values())
        return {
            "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
            "since_seconds": int(time.time() - self._started_at),
            "total_hits": total,
            "kinds": len(counts),
            "counts": counts,
        }

    def reset(self) -> None:
        """Empties the counters. Tests only — a production reset erases evidence."""
        with self._lock:
            self._counts.clear()
            self._started_at = time.time()


#: The process-wide counters. One instance so a request and a test share a view.
guardrail_metrics = GuardrailMetrics()
