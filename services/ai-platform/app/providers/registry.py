"""Provider registry and circuit breaker.

FSD 7.3: do not tie the business to a single LLM vendor. This is where that
becomes a config change — `LLM_PROVIDER=mock` locally, a real provider in
staging, a different one if a vendor's pricing moves.

The circuit breaker is the part that matters operationally. A provider outage
must not become a platform outage, and an exhausted retry budget must fail fast
with a clear error rather than holding request threads open.
"""

from __future__ import annotations

import logging
import time

from app.core.config import settings
from app.providers.base import LLMError, LLMProvider, ProviderStatus

logger = logging.getLogger(__name__)

# Opens after this many consecutive failures. Three, not one: a single dropped
# request is noise, and a breaker that trips on noise pushes traffic to a
# failover provider that then also gets a real request.
FAILURE_THRESHOLD = 3

# Stays open this long before allowing a probe through.
RESET_TIMEOUT_SECONDS = 30.0


class CircuitOpenError(LLMError):
    """The breaker is open. Fail fast — the provider is presumed down."""


class CircuitBreaker:
    def __init__(self, name: str) -> None:
        self._name = name
        self._failures = 0
        self._opened_at: float | None = None

    @property
    def is_open(self) -> bool:
        if self._opened_at is None:
            return False
        if time.monotonic() - self._opened_at >= RESET_TIMEOUT_SECONDS:
            # Half-open: let one request through to test the water.
            self._opened_at = None
            self._failures = FAILURE_THRESHOLD - 1
            return False
        return True

    def record_success(self) -> None:
        self._failures = 0
        self._opened_at = None

    def record_failure(self) -> None:
        self._failures += 1
        if self._failures >= FAILURE_THRESHOLD:
            self._opened_at = time.monotonic()
            logger.error("circuit opened for provider %s", self._name)

    def state(self) -> str:
        return "open" if self.is_open else "closed"


_provider: LLMProvider | None = None

# Keyed by provider name rather than held as a single global. Two providers can
# be live during a failover, and a test can inject one directly — a single global
# would hand the injected provider a breaker belonging to something else, or
# none at all.
_breakers: dict[str, CircuitBreaker] = {}


def get_provider() -> LLMProvider:
    """Resolves the configured provider. Memoised — a provider is a configured
    client, not a per-request resource."""
    global _provider
    if _provider is None:
        _provider = _build(settings.llm_provider)
    return _provider


def get_breaker(name: str | None = None) -> CircuitBreaker:
    """Breaker for a provider, created on first use.

    Pass the name explicitly when the provider was injected rather than resolved
    from config, so the breaker always matches the provider actually being called.
    """
    key = name or get_provider().name
    breaker = _breakers.get(key)
    if breaker is None:
        breaker = CircuitBreaker(key)
        _breakers[key] = breaker
    return breaker


def _build(name: str) -> LLMProvider:
    key = name.strip().lower()
    if key == "mock":
        from app.providers.mock import MockProvider

        return MockProvider()
    if key in {"anthropic", "claude"}:
        from app.providers.anthropic import AnthropicProvider

        return AnthropicProvider()
    if key in {"openai", "gpt"}:
        from app.providers.openai import OpenAIProvider

        return OpenAIProvider()
    if key == "openrouter":
        # OpenRouter speaks the OpenAI wire protocol; the free models
        # ("*:free") just need LLM_BASE_URL=https://openrouter.ai/api/v1.
        from app.providers.openai import OpenAIProvider

        return OpenAIProvider(name="openrouter")
    raise ValueError(
        f"Unknown LLM_PROVIDER={name!r}. Supported: mock, anthropic, openai, openrouter. "
        "Adding a provider is a new LLMProvider subclass plus an entry here."
    )


def reset_registry() -> None:
    """Test hook. Clears the memoised provider and every breaker, so a test that
    opens a circuit does not leak that state into the next test."""
    global _provider
    _provider = None
    _breakers.clear()


__all__ = [
    "CircuitBreaker",
    "CircuitOpenError",
    "ProviderStatus",
    "get_breaker",
    "get_provider",
    "reset_registry",
]
