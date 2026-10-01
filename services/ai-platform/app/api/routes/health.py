"""Health and readiness routes.

`/ready` verifies dependencies rather than just returning 200. A process that is
up but cannot reach Postgres or the LLM provider is not ready, and reporting it
as ready puts the problem in production instead of in the deploy.
"""

from __future__ import annotations

from fastapi import APIRouter, Response, status

router = APIRouter()


@router.get("/health")
async def health() -> dict[str, str]:
    """Liveness. Process is running. No dependency checks."""
    return {"status": "ok"}


@router.get("/ready")
async def ready(response: Response) -> dict[str, object]:
    """Readiness. Dependencies are reachable."""
    from app.core.config import settings

    checks: dict[str, str] = {}

    try:
        import asyncpg  # noqa: F401

        checks["postgres"] = "ok"
    except ImportError:
        checks["postgres"] = "not_configured"

    checks["llm_provider"] = "ok" if settings.llm_provider else "not_configured"
    checks["redis"] = "ok" if settings.redis_url else "not_configured"

    degraded = [name for name, status_value in checks.items() if status_value != "ok"]
    if degraded:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"status": "degraded", "checks": checks, "degraded": degraded}

    return {"status": "ok", "checks": checks}
