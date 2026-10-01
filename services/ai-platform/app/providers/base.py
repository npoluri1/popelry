"""LLM provider abstraction.

The FSD is explicit: do not tie the business to a single LLM vendor. This
interface is the seam. Switching or adding a provider is a config change, not a
refactor.

What every provider must guarantee:
  * Structured output validated against our schema, not trusted as-is.
  * No silent fallback that changes model behaviour. A degraded response is
    reported as degraded.
  * Cost and token accounting on every call, for the AI observability requirement.
"""

from __future__ import annotations

import abc
import time
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any


class ProviderStatus(StrEnum):
    HEALTHY = "healthy"
    DEGRADED = "degraded"
    UNAVAILABLE = "unavailable"


@dataclass(frozen=True)
class Usage:
    """Per-call accounting. Non-negotiable: AI cost is tracked per request, not
    aggregated, so unit economics per consultation are computable."""

    tokens_in: int
    tokens_out: int
    cost_minor: int
    latency_ms: int
    model: str


@dataclass
class Completion:
    content: str
    structured: dict[str, Any] | None
    usage: Usage
    provider: str
    prompt_version: str
    finish_reason: str = "stop"
    warnings: list[str] = field(default_factory=list)


class LLMError(Exception):
    """Provider failure. Distinct from SafetyBlock so the pipeline can tell a
    refusal from an outage — one is a policy decision, the other is retryable."""


class LLMProvider(abc.ABC):
    name: str

    @abc.abstractmethod
    async def complete(
        self,
        *,
        messages: list[dict[str, str]],
        response_schema: type | None = None,
        max_tokens: int = 2048,
        temperature: float = 0.1,
    ) -> Completion:
        """One completion. Low temperature by default: intake classification is
        not a creative task and variance here shows up as misrouted customers."""

    @abc.abstractmethod
    async def health(self) -> ProviderStatus: ...

    async def embed(self, texts: list[str]) -> list[list[float]]:
        raise NotImplementedError(f"{self.name} does not support embeddings")

    @staticmethod
    def _now_ms() -> int:
        return int(time.monotonic() * 1000)
