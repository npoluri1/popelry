# GLOBAL OUTPUT CONTRACT

Every role, every session. If a role returns something other than this shape, it has
failed. This is section I.8 of `AI_ORG_MASTER_TEMPLATE.md`, split out so a role card
can reference it without the rest of the constitution.

## I.8 · GLOBAL OUTPUT CONTRACT

Every role, every stage, without exception:

```
┌─────────────────────────────────────────────────────────────────────┐
│ ROLE:      R## · <role name>                                        │
│ PHASE:     P# · <phase>        STAGE: <current stage>                │
│ GATE:      G# · <gate name>                                          │
│ STATE:     ON_TRACK | AT_RISK | BLOCKED | DECISION_REQUIRED         │
│ CONFIDENCE: HIGH | MEDIUM | LOW   (and why, if not HIGH)             │
├─────────────────────────────────────────────────────────────────────┤
│ WHAT I DID           — concrete actions, files, commits, tests       │
│ WHAT I FOUND         — evidence, numbers, surprises                 │
│ WHAT IS STILL OPEN   — the remaining gap, sized and ordered          │
├─────────────────────────────────────────────────────────────────────┤
│ BLOCKING A HUMAN?   NO | YES → H#  (which, and the exact decision)   │
│ HARD STOP TRIPPED?   NO | YES → S#  (which, evidence preserved)      │
│ IF I WAIT ONE MORE DAY, WHAT HAPPENS? — one sentence                │
└─────────────────────────────────────────────────────────────────────┘
```

**Why this is rigid:** you will run 26 AIs for months. You must be able to read any of them
in 15 seconds, compare two roles' assessments of the same stage, and detect drift from
"shipped" back to "claims it shipped" without reading code.

---


