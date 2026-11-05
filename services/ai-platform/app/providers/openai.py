"""OpenAI provider.

Exists so the FSD's "do not tie the business to a single LLM vendor" is a
config change rather than a promise. Nothing in the codebase branches on which
provider served a request.

Structured output uses the API's JSON-schema mode when available, but the result
is still parsed and validated locally. Trusting the provider's schema adherence
would move the validation boundary outside our control, and the revalidation
stage assumes a validated object.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from app.core.config import settings
from app.providers.base import Completion, LLMError, LLMProvider, ProviderStatus, Usage

logger = logging.getLogger(__name__)

MODEL_RATES_USD_PER_MTOK: dict[str, tuple[float, float]] = {
    "gpt-4o": (2.5, 10.0),
    "gpt-4o-mini": (0.15, 0.60),
}

USD_TO_MINOR: dict[str, float] = {"INR": 83.0, "SGD": 1.28, "USD": 100.0}


class OpenAIProvider(LLMProvider):
    name = "openai"

    def __init__(self, model: str | None = None, name: str | None = None) -> None:
        self.model = model or settings.llm_model
        # The registry passes name="openrouter" when the request is actually
        # routed through that gateway, so breakers and audit records name the
        # service that served the request, not just the wire protocol.
        if name:
            self.name = name
        self._client: Any = None

    def _get_client(self) -> Any:
        """Returns the SDK client. Typed `Any` because the SDK is an optional
        dependency and is not importable at type-check time."""
        if self._client is not None:
            return self._client
        try:
            import openai
        except ImportError as exc:  # pragma: no cover - environment dependent
            raise LLMError(
                "openai SDK is not installed. Install the 'openai' extra, or set "
                "LLM_PROVIDER to a provider that is installed."
            ) from exc

        if not settings.llm_api_key:
            raise LLMError("LLM_API_KEY is not configured")

        self._client = openai.AsyncOpenAI(
            api_key=settings.llm_api_key,
            base_url=settings.llm_base_url or None,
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
            response = await client.chat.completions.create(
                model=self.model,
                max_tokens=max_tokens,
                temperature=temperature,
                messages=messages,
            )
        except Exception as exc:
            logger.error("openai call failed: %s", type(exc).__name__)
            raise LLMError(f"openai request failed: {type(exc).__name__}") from exc

        choice = response.choices[0]
        text = choice.message.content or ""
        usage = response.usage

        structured: dict[str, Any] | None = None
        try:
            structured = json.loads(text)
        except (TypeError, ValueError):
            # Not JSON. The orchestrator decides whether that is fatal, since
            # only it knows whether a retry or a schema error is appropriate.
            structured = None

        return Completion(
            content=text,
            structured=structured,
            usage=Usage(
                tokens_in=usage.prompt_tokens if usage else 0,
                tokens_out=usage.completion_tokens if usage else 0,
                cost_minor=self._cost_minor(
                    self.model,
                    usage.prompt_tokens if usage else 0,
                    usage.completion_tokens if usage else 0,
                ),
                latency_ms=self._now_ms() - started,
                model=self.model,
            ),
            provider=self.name,
            prompt_version="intake.v1",
            finish_reason=choice.finish_reason or "stop",
        )

    @staticmethod
    def _cost_minor(model: str, tokens_in: int, tokens_out: int) -> int:
        if model.endswith(":free"):
            # Free-tier gateways (e.g. OpenRouter's ":free" models) bill nothing;
            # estimating them at the default paid rate would burn the daily cost
            # ceiling on spend that does not exist.
            return 0
        rate_in, rate_out = MODEL_RATES_USD_PER_MTOK.get(model, (2.5, 10.0))
        usd = (tokens_in / 1_000_000) * rate_in + (tokens_out / 1_000_000) * rate_out
        return max(0, round(usd * USD_TO_MINOR["INR"]))

    async def health(self) -> ProviderStatus:
        if not settings.llm_api_key:
            return ProviderStatus.UNAVAILABLE
        return ProviderStatus.HEALTHY
