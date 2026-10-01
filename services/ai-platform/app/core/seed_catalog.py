"""Built-in catalog seed, for standalone local development.

The live catalog belongs to the backend (`categories`, `subcategories`,
`skills`) and is fetched over HTTP. This module is a **copy of the Wave 1 seed
rows from Flyway V1/V2**, so an engineer can run the AI platform, the web app
and a mobile client without Postgres, Redis or the Java backend running.

Two rules keep this from becoming a second source of truth:

1. **Opt-in and off by default.** `CATALOG_SEED_ENABLED` must be set. The
   default behaviour on a catalog fetch failure is to discard every
   classification key, which is the safe failure — an empty category is honest,
   a plausible-looking one is not. See `app/core/catalog.py`.
2. **Never silently newer than the database.** If this list and the migration
   disagree, the migration wins. A feature that only works because of a key that
   exists here and nowhere else is a feature that breaks in staging.

Keep in sync with:
  .../db/migration/V1__core_schema.sql        (categories)
  .../db/migration/V2__seed_translations.sql  (subcategories, skills)
"""

from __future__ import annotations

from app.core.revalidation import CatalogView

# category key -> requires_verification. Every Wave 1 category requires verified
# experts; none is regulated. Regulated categories (legal, medical, financial)
# are added per country later and would be listed in REGULATED_KEYS.
CATEGORY_REQUIRES_VERIFICATION: dict[str, bool] = {
    "AI_TECHNOLOGY": True,
    "CAREER_EDUCATION": True,
    "HOME_SERVICES": True,
    "AUTO": True,
    "FASHION_INTERIOR": True,
}

REGULATED_KEYS: frozenset[str] = frozenset()

SUBCATEGORY_KEYS: frozenset[str] = frozenset(
    {
        "AI_CONSULTING",
        "CAREER_COACHING",
        "RESUME_REVIEW",
    }
)

SKILL_KEYS: frozenset[str] = frozenset(
    {
        "python",
        "java",
        "machine_learning",
        "llm_agents",
        "cloud_aws",
        "devops",
        "cybersecurity",
        "career_coaching",
        "resume_review",
        "interview_prep",
    }
)


def seed_catalog() -> CatalogView:
    """The Wave 1 catalog as a `CatalogView`.

    Returns a fresh object each call. The view is mutated by the revalidator
    (keys are dropped from it), so sharing one instance between requests would
    let one request's re-validation change another's.
    """
    return CatalogView(
        category_keys=set(CATEGORY_REQUIRES_VERIFICATION),
        subcategory_keys=set(SUBCATEGORY_KEYS),
        skill_keys=set(SKILL_KEYS),
        regulated_category_keys=set(REGULATED_KEYS),
        category_requires_verification=dict(CATEGORY_REQUIRES_VERIFICATION),
    )
