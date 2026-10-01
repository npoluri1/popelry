"""The catalog wire contract.

The AI platform is the consumer that defines ``CatalogKeysView``, and the shape it
defines is camelCase because the producer is Java — Jackson serialises the record
with its field names. Nothing on either side of the boundary asserted this.

The defect this file exists to prevent: ``_to_view`` read snake_case field names,
which matched nothing, so the catalog view was always empty. Every key the model
proposed was then dropped by the revalidator as "unknown, the model may have
invented it" — no exception, no error log, a well-formed response, and a product
where no request ever resolved to a category. The payload below is the literal
response of ``GET /internal/catalog/keys`` against a migrated database.
"""

from __future__ import annotations

from app.core.catalog import _to_view

# Captured from the running backend (Wave 1 migration data). Not a hand-written
# fixture: a hand-written one would drift with whoever wrote it and stop being a
# contract test the first time somebody tidied the field names.
BACKEND_PAYLOAD: dict[str, object] = {
    "categoryKeys": [
        "AI_TECHNOLOGY",
        "AUTO",
        "CAREER_EDUCATION",
        "FASHION_INTERIOR",
        "HOME_SERVICES",
    ],
    "subcategoryKeys": ["AI_CONSULTING", "CAREER_COACHING", "RESUME_REVIEW"],
    "skillKeys": [
        "career_coaching",
        "cloud_aws",
        "cybersecurity",
        "devops",
        "interview_prep",
        "java",
        "llm_agents",
        "machine_learning",
        "python",
        "resume_review",
    ],
    "regulatedCategoryKeys": [],
    "categoryRequiresVerification": {
        "AI_TECHNOLOGY": True,
        "AUTO": True,
        "CAREER_EDUCATION": True,
        "FASHION_INTERIOR": True,
        "HOME_SERVICES": True,
    },
}


class TestCatalogPayloadMapping:
    def test_category_keys_are_read_from_the_real_payload(self) -> None:
        view = _to_view(BACKEND_PAYLOAD)

        assert view.has_category("AUTO")
        assert view.has_category("AI_TECHNOLOGY")
        assert not view.has_category("LEGAL_ADVICE")

    def test_every_wave_1_category_survives_the_mapping(self) -> None:
        """The tripwire for the empty-catalog bug: a mapping that reads the wrong
        field names yields an empty set and fails here rather than in production."""
        view = _to_view(BACKEND_PAYLOAD)
        assert view.category_keys == {
            "AI_TECHNOLOGY",
            "AUTO",
            "CAREER_EDUCATION",
            "FASHION_INTERIOR",
            "HOME_SERVICES",
        }

    def test_subcategories_and_skills_are_mapped(self) -> None:
        view = _to_view(BACKEND_PAYLOAD)

        assert view.has_subcategory("RESUME_REVIEW")
        assert view.has_skill("python")
        assert not view.has_skill("welding")

    def test_verification_map_is_mapped(self) -> None:
        """Read as a dict, not a list: the revalidator calls ``.get`` on it, so a
        list here is an AttributeError at the worst moment."""
        view = _to_view(BACKEND_PAYLOAD)

        assert view.requires_verification("AUTO") is True
        # Unknown keys default to requiring verification, which is the safe
        # direction: booking an unverified expert is worse than over-checking.
        assert view.requires_verification("NOT_A_CATEGORY") is True

    def test_an_empty_or_absent_payload_does_not_raise(self) -> None:
        """The catalog is a cache payload, so a partial one must degrade to "no
        keys" rather than a KeyError on the intake path."""
        for payload in ({}, {"categoryKeys": None}):
            view = _to_view(payload)
            assert view.category_keys == set()
            assert view.category_requires_verification == {}
