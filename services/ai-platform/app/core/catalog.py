"""Catalog access.

The model never invents categories. It proposes keys; this module fetches what
actually exists from the backend and hands that to the revalidator. The two are
deliberately separate so a cached catalog cannot be mistaken for model output.

The catalog is per-country, because categories, pricing and regulated-domain
requirements are all configuration. Adding a country is a database row, not a
code change.
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

import httpx

from app.core.config import settings
from app.core.revalidation import CatalogView
from app.core.seed_catalog import seed_catalog

logger = logging.getLogger(__name__)

# Short TTL. Long enough to keep intake off the catalog tables on every request,
# short enough that an admin adding a category sees it take effect without a
# redeploy. The backend also pushes a cache invalidation on catalog writes.
CATALOG_TTL_SECONDS = 300

# Stale-on-error. A catalog fetch failing must not take intake down with it:
# classifying a request without a catalog degrades matching, but refusing to
# classify at all means a database blip costs every customer their intake.
# Falling back to a stale catalog is the smaller failure.
STALE_GRACE_SECONDS = 3600


class CatalogCache:
    """In-process cache with a stale fallback. Redis-backed sharing comes with
    the multi-replica deployment; the interface is the same either way."""

    def __init__(self, backend_url: str, ttl: int = CATALOG_TTL_SECONDS) -> None:
        self._backend_url = backend_url.rstrip("/")
        self._ttl = ttl
        self._view: CatalogView | None = None
        self._fetched_at: float = 0.0
        self._lock = asyncio.Lock()

    async def get(self) -> CatalogView:
        async with self._lock:
            age = time.monotonic() - self._fetched_at
            if self._view is not None and age < self._ttl:
                return self._view

            try:
                view = await self._fetch()
            except Exception as exc:
                if self._view is not None and age < STALE_GRACE_SECONDS:
                    logger.warning("catalog fetch failed (%s); serving stale catalog", exc)
                    return self._view

                # Explicitly configured fallback for local runs with no backend.
                # Cached like a real fetch, so a broken backend does not mean a
                # connection attempt on every request. Off unless
                # CATALOG_SEED_ENABLED is set — see the note in seed_catalog.py.
                if settings.catalog_seed_enabled:
                    logger.warning(
                        "catalog fetch failed (%s); using built-in seed catalog "
                        "(CATALOG_SEED_ENABLED=true)",
                        exc,
                    )
                    self._view = seed_catalog()
                    self._fetched_at = time.monotonic()
                    return self._view

                logger.error("catalog fetch failed and no usable cache: %s", exc)
                raise

            # A reachable catalog that maps to nothing is the worst of both
            # worlds: no key survives revalidation, so every request is answered
            # with a null category and no error, and the only symptom is that
            # matching got worse. Say so rather than returning an empty view
            # quietly.
            if not view.category_keys:
                logger.error(
                    "catalog fetched from %s parsed to zero category keys; every "
                    "classification key will be discarded as unknown. The response "
                    "shape has probably changed.",
                    self._backend_url,
                )

            self._view = view
            self._fetched_at = time.monotonic()
            return view

    async def invalidate(self) -> None:
        async with self._lock:
            self._view = None
            self._fetched_at = 0.0

    async def _fetch(self) -> CatalogView:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(
                f"{self._backend_url}/internal/catalog/keys",
                headers={"X-Internal-Call": "ai-platform"},
            )
            response.raise_for_status()
            return _to_view(response.json())


def _to_view(payload: dict[str, Any]) -> CatalogView:
    """Maps the backend payload onto the revalidator's view.

    Only keys are taken. The model works in keys precisely so it never needs to
    know our UUIDs — a UUID in a prompt is a UUID the model can hallucinate.

    The wire format is camelCase because the producer is Java: Jackson serialises
    the ``CatalogKeysView`` record with its field names, so ``categoryKeys``. This
    function previously read snake_case, so every lookup missed, the view was
    empty, and the revalidator dropped every key the model proposed as invented —
    with no error logged anywhere and a response that still looked well-formed.
    The field names below are the contract; ``tests/test_catalog_payload.py``
    pins them against the real backend payload.
    """
    return CatalogView(
        category_keys=set(payload.get("categoryKeys") or []),
        subcategory_keys=set(payload.get("subcategoryKeys") or []),
        skill_keys=set(payload.get("skillKeys") or []),
        regulated_category_keys=set(payload.get("regulatedCategoryKeys") or []),
        category_requires_verification=dict(payload.get("categoryRequiresVerification") or {}),
    )


_shared: CatalogCache | None = None


def get_catalog_cache() -> CatalogCache:
    global _shared
    if _shared is None:
        _shared = CatalogCache(settings.backend_url)
    return _shared


async def fetch_catalog_from_backend() -> CatalogView:
    """Convenience wrapper matching the import used by the intake route."""
    return await get_catalog_cache().get()
