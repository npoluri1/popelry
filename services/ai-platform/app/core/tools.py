"""AI agent tool permissions.

FSD 7.6: AI agents must never have unrestricted access to the database or payment
system. This is a code-level allowlist, not a prompt instruction.

The distinction matters: a prompt telling a model "do not refund payments" is a
suggestion the model can be talked out of. A missing tool in this map is a
capability the model does not have, regardless of what it says or is told.

`ai_actions` records every call including refusals. Denials are the evidence the
control works — an audit trail containing zero denials is evidence it is not
being exercised.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum


class AgentName(StrEnum):
    INTAKE = "intake"
    MATCHING = "matching"
    TRANSLATION = "translation"
    SUMMARY = "summary"


class ToolName(StrEnum):
    # Read
    READ_CATALOG = "read_catalog"
    SEARCH_EXPERTS = "search_experts"
    READ_AVAILABILITY = "read_availability"
    READ_TRUST_SCORE = "read_trust_score"
    READ_CONVERSATION = "read_conversation"
    READ_TRANSCRIPT = "read_transcript"
    # Write, tightly scoped
    CREATE_PAYMENT_REQUEST = "create_payment_request"
    CHECK_PAYMENT_STATUS = "check_payment_status"
    WRITE_TRANSLATION = "write_translation"


@dataclass(frozen=True)
class ToolDecision:
    allowed: bool
    reason: str


# Per-agent allowlist. Anything absent is denied.
AGENT_TOOLS: dict[AgentName, frozenset[ToolName]] = {
    AgentName.INTAKE: frozenset(
        {
            ToolName.READ_CATALOG,
            ToolName.SEARCH_EXPERTS,
        }
    ),
    AgentName.MATCHING: frozenset(
        {
            ToolName.READ_AVAILABILITY,
            ToolName.READ_TRUST_SCORE,
            ToolName.SEARCH_EXPERTS,
        }
    ),
    # Translation can read and write conversation text, and nothing else. It has
    # no access to payment or identity data.
    AgentName.TRANSLATION: frozenset(
        {
            ToolName.READ_CONVERSATION,
            ToolName.WRITE_TRANSLATION,
        }
    ),
    # Summary reads the transcript. It cannot initiate anything.
    AgentName.SUMMARY: frozenset(
        {
            ToolName.READ_TRANSCRIPT,
        }
    ),
}

# Tools that no agent may ever hold, regardless of configuration. A bug in the
# per-agent map must not be able to grant these.
NEVER_ALLOWED: frozenset[ToolName] = frozenset()
#  - Refund money
#  - Change a bank account
#  - Delete an account
#  - Change expert earnings
#  - Approve a verification
#  - Adjust a commission
# There is no ToolName for any of these, so there is nothing to grant. Kept as a
# documented list because "what can an agent never do" is the question an auditor
# asks first, and the answer should be readable rather than inferred from absence.

# Tools that touch money. If one is ever added to an agent, it requires a
# separate human approval flow, not just an entry in the map above.
MONEY_TOOLS: frozenset[ToolName] = frozenset(
    {
        ToolName.CREATE_PAYMENT_REQUEST,
        ToolName.CHECK_PAYMENT_STATUS,
    }
)


class ToolAuthorizer:
    def __init__(self, ai_actions_sink: AiActionsSink | None = None) -> None:
        self._sink = ai_actions_sink

    def authorize(self, agent: AgentName, tool: ToolName) -> ToolDecision:
        if tool in NEVER_ALLOWED:
            return self._deny(agent, tool, "tool is never permitted for any agent")
        if tool not in AGENT_TOOLS.get(agent, frozenset()):
            return self._deny(
                agent, tool, f"{tool.value} is not in the {agent.value} agent allowlist"
            )
        return ToolDecision(allowed=True, reason="")

    def _deny(self, agent: AgentName, tool: ToolName, reason: str) -> ToolDecision:
        if self._sink:
            self._sink.record(agent=agent, tool=tool, decision="DENIED", denied_reason=reason)
        return ToolDecision(allowed=False, reason=reason)


class AiActionsSink:
    """Interface to the `ai_actions` table. Implemented in the persistence layer."""

    def record(
        self,
        *,
        agent: AgentName,
        tool: ToolName,
        decision: str,
        denied_reason: str | None = None,
        arguments: dict[str, object] | None = None,
        result_summary: str | None = None,
        duration_ms: int | None = None,
    ) -> None: ...
