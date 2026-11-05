"""Configuration.

Secrets come from the environment, never from a file in the repo. In production
these resolve from AWS Secrets Manager via the ECS task definition.
"""

from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    environment: str = "local"
    log_level: str = "INFO"

    # LLM provider. The abstraction exists so this is a config change, not a
    # refactor — FSD 7.3: do not tie the business to a single LLM vendor.
    llm_provider: str = "mock"
    llm_model: str = "claude-sonnet-4-5"
    llm_api_key: str = ""
    # Optional override for OpenAI-compatible gateways. Empty means the vendor's
    # own endpoint. This is what makes the free tiers reachable without a new
    # provider class: e.g. LLM_PROVIDER=openai +
    # LLM_BASE_URL=https://openrouter.ai/api/v1 + LLM_MODEL=<model>:free.
    llm_base_url: str = ""
    llm_max_tokens: int = 2048
    llm_timeout_seconds: float = 30.0
    llm_max_retries: int = 2

    # Per-request ceilings. Cost control is a hard requirement, not a hope —
    # an unthrottled intake endpoint is a billable denial-of-service vector.
    llm_daily_cost_ceiling_minor: int = 500_00

    database_url: str = ""
    redis_url: str = ""

    # Failover order for a provider outage. Paths that do not need an LLM must
    # keep working regardless.
    llm_failover_order: str = "mock"

    # The Spring Boot backend. Catalog keys and match results come from here, never
    # from the model's own knowledge.
    backend_url: str = "http://localhost:8080"

    # Opt-in fallback to the built-in Wave 1 catalog seed when the backend is
    # unreachable (see app/core/seed_catalog.py).
    #
    # Off by default, and deliberately so. Without the live catalog every
    # classification key is discarded, which is the safe failure: an empty
    # category is honest, a plausible-looking one from a stale seed is not.
    # Turning this on in production would hide a real backend outage behind
    # classified requests that look fine. It exists for local runs where the
    # Java backend is not up, so the intake flow can still be exercised
    # end to end.
    catalog_seed_enabled: bool = False

    @property
    def llm_failover(self) -> list[str]:
        return [p.strip() for p in self.llm_failover_order.split(",") if p.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
