"""Anthropic provider.

The SDK is an optional dependency. A missing SDK must produce a clear,
actionable error at startup rather than an ImportError traceback in the middle of
a customer request — and rather than a silent fallback to a different model,
which would change behaviour without anyone noticing.

Cost is computed from the SDK's own reported token counts and the published
per-model rates. `cost_minor` is what makes per-consultation unit economics
computable, so it is filled in on every call rather than derived later.
"""

from __future__ import annotations

import logging
from typing import Any

from app.core.config import settings
from app.providers.base import Completion, LLMError, LLMProvider, ProviderStatus, Usage

logger = logging.getLogger(__name__)

# Per million tokens, in USD. Stale rates make cost reporting wrong, not
# unavailable, so they are declared in one place and reviewed deliberately.
MODEL_RATES_USD_PER_MTOK: dict[str, tuple[float, float]] = {
    "claude-sonnet-4-5": (3.0, 15.0),
    "claude-opus-4-1": (15.0, 75.0),
    "claude-haiku-4-5": (1.0, 5.0),
}

# Money in the platform is in minor units of the local currency. AI cost is
# converted at a deliberately fixed rate: using a live FX rate would make a
# consultation's cost vary with the market, which is not something to reconcile
# against later.
USD_TO_MINOR: dict[str, float] = {"INR": 83.0, "SGD": 1.28, "USD": 100.0}


class AnthropicProvider(LLMProvider):
    name = "anthropic"

    def __init__(self, model: str | None = None) -> None:
        self.model = model or settings.llm_model
        self._client: Any = None

    def _get_client(self) -> Any:
        """Returns the SDK client. Typed `Any` because the SDK is an optional
        dependency and is not importable at type-check time."""
        if self._client is not None:
            return self._client
        try:
            import anthropic
        except ImportError as exc:  # pragma: no cover - environment dependent
            raise LLMError(
                "anthropic SDK is not installed. Install the 'anthropic' extra, or set "
                "LLM_PROVIDER to a provider that is installed. Falling back silently "
                "would change model behaviour without anyone noticing."
            ) from exc

        if not settings.llm_api_key:
            raise LLMError("LLM_API_KEY is not configured")

        self._client = anthropic.AsyncAnthropic(
            api_key=settings.llm_api_key,
            timeout=settings.llm_timeout_seconds,
        )
        return self._client

    async def complete(
        self,
        *,
        messages: list[dict[str, str]],
        response_schema: type | None = None,
        max_tokens: int = 2048,
        temperature: float = 0.1,
    ) -> Completion:
        client = self._get_client()
        started = self._now_ms()

        try:
            response = await client.messages.create(
                model=self.model,
                max_tokens=max_tokens,
                temperature=temperature,
                messages=messages,
            )
        except Exception as exc:
            # Never let a provider exception carry a key or a prompt fragment into
            # a log line or a client response.
            logger.error("anthropic call failed: %s", type(exc).__name__)
            raise LLMError(f"anthropic request failed: {type(exc).__name__}") from exc

        text = "".join(block.text for block in response.content if block.type == "text")
        usage = response.usage
        cost_minor = self._cost_minor(self.model, usage.input_tokens, usage.output_tokens)

        return Completion(
            content=text,
            # The orchestrator parses and validates. A provider that returned
            # structured output would let a schema change here silently change
            # what the revalidator sees.
            structured=None,
            usage=Usage(
                tokens_in=usage.input_tokens,
                tokens_out=usage.output_tokens,
                cost_minor=cost_minor,
                latency_ms=self._now_ms() - started,
                model=self.model,
            ),
            provider=self.name,
            prompt_version="intake.v1",
            finish_reason=response.stop_reason or "stop",
        )

    @staticmethod
    def _cost_minor(model: str, tokens_in: int, tokens_out: int) -> int:
        rate_in, rate_out = MODEL_RATES_USD_PER_MTOK.get(model, (3.0, 15.0))
        usd = (tokens_in / 1_000_000) * rate_in + (tokens_out / 1_000_000) * rate_out
        return max(0, round(usd * USD_TO_MINOR["INR"]))

    async def health(self) -> ProviderStatus:
        if not settings.llm_api_key:
            return ProviderStatus.UNAVAILABLE
        return ProviderStatus.HEALTHY
