"""Tests for the standalone catalog seed and the fallback path.

The property under test is not "the seed has keys". It is that the seed is
*opt-in*: with it disabled, a backend outage must still discard classifications.
That is the entire reason the server-side revalidator exists, and a fallback
that quietly replaced it would be trading a safety control for a demo.
"""

from __future__ import annotations

import pytest

from app.core.catalog import CatalogCache
from app.core.config import settings
from app.core.seed_catalog import CATEGORY_REQUIRES_VERIFICATION, seed_catalog


class TestSeedCatalog:
    def test_matches_the_wave_1_migration(self) -> None:
        view = seed_catalog()
        assert view.category_keys == set(CATEGORY_REQUIRES_VERIFICATION)
        assert view.has_category("AI_TECHNOLOGY")
        assert view.has_subcategory("AI_CONSULTING")
        assert view.has_skill("python")

    def test_nothing_is_marked_regulated_yet(self) -> None:
        # Regulated categories arrive with country configuration, not with the
        # Wave 1 seed. When they do, this assertion should fail loudly so the
        # regulated handoff path is re-tested rather than assumed.
        assert seed_catalog().regulated_category_keys == set()

    def test_each_call_returns_an_independent_view(self) -> None:
        # The revalidator mutates the view it is handed. A shared instance would
        # let one request's re-validation silently change another request's.
        first = seed_catalog()
        second = seed_catalog()
        first.category_keys.clear()
        assert second.has_category("AI_TECHNOLOGY")


class TestCatalogFallback:
    @pytest.mark.asyncio
    async def test_uses_the_seed_when_enabled(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(settings, "catalog_seed_enabled", True)
        cache = CatalogCache("http://backend.invalid")

        async def _down() -> None:
            raise RuntimeError("backend down")

        monkeypatch.setattr(cache, "_fetch", _down)

        view = await cache.get()
        assert view.has_category("AI_TECHNOLOGY")

    @pytest.mark.asyncio
    async def test_raises_when_the_seed_is_disabled(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(settings, "catalog_seed_enabled", False)
        cache = CatalogCache("http://backend.invalid")

        async def _down() -> None:
            raise RuntimeError("backend down")

        monkeypatch.setattr(cache, "_fetch", _down)

        with pytest.raises(RuntimeError):
            await cache.get()
