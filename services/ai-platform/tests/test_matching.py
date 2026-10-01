"""Matching engine tests.

These assert properties rather than exact scores. An exact score assertion breaks
every time a weight is tuned — which is the whole point of having weights — and
teaches everyone to update the number without reading it. What must not change
without a deliberate decision is the *ordering* and the *filters*.
"""

from __future__ import annotations

import pytest

from app.core.matching import (
    LANGUAGE_FLUENCY_WEIGHTS,
    Candidate,
    MatchWeights,
    Requirement,
    Urgency,
    rank,
)


def expert(
    expert_id: str,
    *,
    skills: dict[str, int] | None = None,
    languages: dict[str, str] | None = None,
    trust: float = 50.0,
    rating: float = 4.5,
    reviews: int = 20,
    price: int = 1500,
    country: str = "IN",
    available: bool = False,
    slots: bool = True,
    status: str = "VERIFIED",
) -> Candidate:
    skills = skills or {}
    return Candidate(
        expert_id=expert_id,
        name=expert_id.replace("_", " ").title(),
        headline="headline",
        skill_keys=tuple(skills),
        skill_proficiency=skills,
        languages=languages or {"en": "FLUENT"},
        rating_avg=rating,
        rating_count=reviews,
        trust_score=trust,
        price_per_minute_minor=price,
        country_code=country,
        available_now=available,
        has_slots=slots,
        verification_status=status,
    )


class TestWeights:
    def test_weights_sum_to_one(self):
        # If they do not, every score is on a different scale from every other and
        # the 0-100 the UI renders stops meaning anything.
        assert MatchWeights.total() == pytest.approx(1.0)

    def test_skill_fit_outweighs_everything_else(self):
        # The component that answers "can this person answer the question" must
        # dominate the components that answer "are they nice to deal with".
        others = [
            MatchWeights.TRUST,
            MatchWeights.AVAILABILITY,
            MatchWeights.LANGUAGE,
            MatchWeights.PRICE,
        ]
        assert MatchWeights.SKILL_FIT > max(others)


class TestHardFilters:
    def test_unverified_experts_are_never_shown(self):
        result = rank(
            Requirement(skill_keys=("python",)),
            [
                expert("unverified_one", skills={"python": 5}, status="PENDING"),
                expert("verified_one", skills={"python": 3}),
            ],
        )
        assert [e.expert_id for e in result.ranked] == ["verified_one"]
        assert any("not verified" in note for note in result.notes)

    def test_experts_outside_the_market_are_dropped(self):
        result = rank(
            Requirement(skill_keys=("python",), country_code="IN"),
            [expert("sg_expert", skills={"python": 5}, country="SG")],
        )
        assert result.ranked == []
        assert result.no_supply is True
        assert any("outside IN" in note for note in result.notes)

    def test_a_required_language_is_a_requirement_not_a_preference(self):
        result = rank(
            Requirement(skill_keys=("python",), language="te"),
            [
                expert("english_only", skills={"python": 5}, languages={"en": "FLUENT"}),
                expert(
                    "telugu_speaker",
                    skills={"python": 3},
                    languages={"en": "FLUENT", "te": "NATIVE"},
                ),
            ],
        )
        assert [e.expert_id for e in result.ranked] == ["telugu_speaker"]

    def test_no_candidates_is_reported_separately_from_filtered_out(self):
        # "We have nobody in your market" and "we have nobody at all" are
        # different product problems with different fixes, so they are different
        # states in the response.
        empty = rank(Requirement(skill_keys=("python",)), [])
        filtered = rank(
            Requirement(skill_keys=("python",), country_code="SG"),
            [expert("in_expert", skills={"python": 5}, country="IN")],
        )
        assert empty.no_supply is True and empty.considered == 0
        assert filtered.no_supply is True and filtered.considered == 0


class TestOrdering:
    def test_skill_depth_beats_a_shallow_breadth(self):
        result = rank(
            Requirement(skill_keys=("python",)),
            [
                # Covers the skill, barely claims it.
                expert("shallow", skills={"python": 1}, trust=50),
                # Covers the same skill, claims real depth.
                expert("deep", skills={"python": 5}, trust=50),
            ],
        )
        assert [e.expert_id for e in result.ranked] == ["deep", "shallow"]

    def test_covering_more_required_skills_wins(self):
        result = rank(
            Requirement(skill_keys=("python", "machine_learning", "llm_agents")),
            [
                expert("one_skill", skills={"python": 5}),
                expert(
                    "three_skills", skills={"python": 4, "machine_learning": 4, "llm_agents": 4}
                ),
            ],
        )
        assert result.ranked[0].expert_id == "three_skills"
        assert set(result.ranked[0].matched_skills) == {"python", "machine_learning", "llm_agents"}
        assert result.ranked[1].missing_skills == ["machine_learning", "llm_agents"]

    def test_being_online_now_matters_for_an_urgent_request(self):
        candidates = [
            expert("online", skills={"plumbing": 5}, available=True, slots=False),
            expert("scheduled", skills={"plumbing": 5}, available=False, slots=True),
        ]
        urgent = rank(Requirement(skill_keys=("plumbing",), urgency=Urgency.HIGH), candidates)
        assert urgent.ranked[0].expert_id == "online"

    def test_being_online_now_matters_little_for_a_low_urgency_request(self):
        # Otherwise the "available now" badge becomes a permanent advantage for
        # whoever never logs off, and scheduled experts are never booked.
        candidates = [
            expert("online", skills={"career_coaching": 3}, available=True, slots=False, trust=40),
            expert(
                "scheduled", skills={"career_coaching": 5}, available=False, slots=True, trust=80
            ),
        ]
        relaxed = rank(
            Requirement(skill_keys=("career_coaching",), urgency=Urgency.LOW), candidates
        )
        assert relaxed.ranked[0].expert_id == "scheduled"

    def test_trust_breaks_a_skill_tie(self):
        result = rank(
            Requirement(skill_keys=("java",)),
            [
                expert("low_trust", skills={"java": 4}, trust=30, rating=3.5),
                expert("high_trust", skills={"java": 4}, trust=90, rating=4.9),
            ],
        )
        assert [e.expert_id for e in result.ranked] == ["high_trust", "low_trust"]

    def test_price_is_the_smallest_component(self):
        result = rank(
            Requirement(skill_keys=("python",), budget_max_minor=500),
            [
                expert("cheap", skills={"python": 5}, price=400, trust=60),
                expert("expensive", skills={"python": 5}, price=5000, trust=60),
            ],
        )
        assert result.ranked[0].expert_id == "cheap"
        # Two and a half times the budget still leaves the expensive expert above
        # zero rather than filtered out: skill and trust are worth more than price.
        expensive = next(e for e in result.ranked if e.expert_id == "expensive")
        assert expensive.score > 0
        assert any("budget" in warning for warning in expensive.warnings)


class TestDeterminism:
    def test_identical_experts_are_ordered_by_id(self):
        # Without the tie-break, two equal experts swap places between requests and
        # a customer who refreshes sees the list change for no reason.
        candidates = [
            expert("b_expert", skills={"python": 3}),
            expert("a_expert", skills={"python": 3}),
        ]
        first = rank(Requirement(skill_keys=("python",)), candidates)
        second = rank(Requirement(skill_keys=("python",)), list(reversed(candidates)))
        assert [e.expert_id for e in first.ranked] == [e.expert_id for e in second.ranked]
        assert [e.expert_id for e in first.ranked] == ["a_expert", "b_expert"]

    def test_the_same_input_scores_the_same(self):
        candidates = [expert("one", skills={"python": 4, "llm_agents": 3})]
        scores = {
            rank(Requirement(skill_keys=("python", "llm_agents")), candidates).ranked[0].score
            for _ in range(5)
        }
        assert len(scores) == 1


class TestExplanation:
    def test_every_score_carries_its_components(self):
        result = rank(Requirement(skill_keys=("python",)), [expert("one", skills={"python": 5})])
        ranked = result.ranked[0]
        assert {c.name for c in ranked.components} == {
            "skill_fit",
            "trust",
            "availability",
            "language",
            "price",
        }
        # The components must reconcile with the total, or the explanation is
        # decorative rather than an explanation.
        assert sum(c.contribution for c in ranked.components) * 100 == pytest.approx(
            ranked.score, abs=0.01
        )

    def test_reasons_are_human_readable_marketplace_facts(self):
        result = rank(
            Requirement(skill_keys=("python",), language="te"),
            [
                expert(
                    "one",
                    skills={"python": 5},
                    languages={"en": "FLUENT", "te": "NATIVE"},
                    available=True,
                    rating=4.9,
                    reviews=120,
                )
            ],
        )
        reasons = " | ".join(result.ranked[0].reasons)
        assert "Telugu" in reasons
        assert "available right now" in reasons
        assert "4.9" in reasons

    def test_a_language_gap_is_a_warning_not_a_silent_score(self):
        result = rank(
            Requirement(skill_keys=("python", "llm_agents")),
            [expert("partial", skills={"python": 4})],
        )
        ranked = result.ranked[0]
        assert "machine_learning" not in ranked.missing_skills
        assert ranked.missing_skills == ["llm_agents"]
        assert any("llm agents" in warning for warning in ranked.warnings)

    def test_no_recognised_skills_does_not_flatten_the_ranking(self):
        # A request where the model recognised no skills still has to produce a
        # useful order, so skill fit is neutral rather than zero.
        result = rank(
            Requirement(skill_keys=()),
            [
                expert("strong", trust=90, rating=4.9, reviews=300),
                expert("weak", trust=20, rating=3.0, reviews=1),
            ],
        )
        assert [e.expert_id for e in result.ranked] == ["strong", "weak"]
        skill_component = next(c for c in result.ranked[0].components if c.name == "skill_fit")
        assert skill_component.value == pytest.approx(0.5)


class TestLanguageScoring:
    def test_basic_fluency_scores_lower_but_is_still_shown(self):
        # Excluding a conversational speaker in a language with only one expert
        # leaves the customer with nobody, which is worse than a partial match the
        # ranking is honest about.
        assert LANGUAGE_FLUENCY_WEIGHTS["BASIC"] < LANGUAGE_FLUENCY_WEIGHTS["NATIVE"]
        result = rank(
            Requirement(skill_keys=("plumbing",), language="hi"),
            [
                expert("native", skills={"plumbing": 3}, languages={"hi": "NATIVE"}),
                expert("basic", skills={"plumbing": 3}, languages={"hi": "BASIC"}),
            ],
        )
        assert len(result.ranked) == 2
        assert result.ranked[0].expert_id == "native"
