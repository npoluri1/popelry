# Business Ideas Atlas — consolidated view

> What is in the two `Global_*` source files, what was counted out of them, and — more importantly —
> what they are not. Read before quoting a number from this directory.

**215,600 rows across 196 countries is not a document anyone can review.** The two source files are
101,383 paragraphs of `.docx` and a single 215,600-row sheet. Neither can be grepped, diffed, or
reviewed in a pull request, and flattening the sheet into a committed 40 MB CSV would trade one
unreviewable artifact for a worse one.

So this directory holds the *small* artifacts: the canonical framework, the places where
localisation diverges from it, the roll-ups an operator actually needs, and the 26 rows that are
research-backed rather than hypothesised. Everything here is generated — see
[Regenerating](#regenerating).

---

## The sources

| File | What it is | What only it has |
|---|---|---|
| `../Global_Daily_Bottleneck_Ideas_196_Countries.docx` | Narrative atlas: 196 country sections, each with the same 100-issue framework localised | Per-country **currency, main languages, lead channel**, income tier, the region index, the mode legend, and the honesty caveats |
| `../Global_Ideas_196_Countries_1100_each.xlsx` | `All ideas` sheet, 215,600 rows × 11 columns | The **1,000 further ideas per country** (`X001`–`X1000`) on top of the 100 framework rows |

Both are authoritative and both stay where they are. Nothing here adds an idea, rewords one, or
resolves a conflict between them — where they disagree, the disagreement is recorded.

### Shape of the data, as counted

| | |
|---|---|
| Rows | 215,600 = 196 countries × 1,100 |
| Framework rows (`P1-001`…`P1-100`) | 19,600 = 196 × 100 |
| Further ideas (`X001`…`X1000`) | 196,000 = 196 × 1,000 |
| Framework ids with localised bottleneck text | **18 of 100** — the other 82 are the same sentence in all 196 countries |
| Modes present | `Hybrid` 110,936 · `AI` 98,784 · `Call` 5,880 |
| Priorities present | `High` 178,962 · `Medium` 36,638 · `Low` **0** |
| Research-backed rows (`High *`) | 26, across 7 countries |
| Regions | 12 |
| Currencies | 143 |
| Lead channels | 4 — one per income tier |
| Rows per country | exactly 1,100 for all 196, so no country is short-changed |

---

## Artifacts

| File | Rows | What it is for |
|---|---|---|
| `framework-100.csv` | 100 | The canonical daily-bottleneck framework, one row per idea id, with mode/priority *distributions* across the 196 countries |
| `part2-1000.csv` | 1,000 | The further 1,000 ideas per country, same shape |
| `divergent-bottlenecks.csv` | 44 | The 18 framework ids whose wording differs by country, every variant, with sample countries — read this before assuming a framework row is one global sentence |
| `rollup-domain-mode-priority.csv` | 49 | Domain × mode × priority with share of the atlas — the "where is the volume" table |
| `rollup-country.csv` | 196 | Per country: region, income tier, currency, languages, lead channel, and its mode/priority mix. The docx and xlsx joined |
| `rollup-region.csv` | 12 | Same roll-up by region |
| `research-backed.csv` | 26 | **Only** the rows marked `High *` — the ones the atlas says reflect earlier research |
| `summary.json` | — | Every count above, plus the cross-source reconciliation, for a machine or a diff |

---

## The caveats, which are the point

**These are structured product hypotheses, not verified statistics.** The atlas says so itself, and
the shape of the data confirms it: the localisation is a template applied 196 times, not 196
research passes. Specifically:

1. **The mode mix is not localised.** All 196 countries have exactly 504 `AI` / 566 `Hybrid` /
   30 `Call`. That is a constant from the framework, not a per-country judgement about what that
   market can automate. Do not read it as a market finding.
2. **What *is* localised is cosmetic plus priority.** Currency, language and lead channel vary per
   country; priority varies by income tier — `High` share runs 60.5% (high income) → 91.3% (low) →
   95.6% (lower-middle). The lead channel maps 1:1 to income tier, which is a rule, not an insight.
3. **Only 26 of 215,600 rows are research-backed** — Brazil, India, Nigeria and Singapore (4 each),
   the United States, Indonesia and the United Kingdom (3 each). They are still flagged for
   verification before citation. Everything else is a hypothesis to validate, not a finding to quote.
4. **`Human` mode and `Low` priority are described in the legend and do not appear in the data.**
   The docx legend lists `Human` as a mode; no row uses it. `Low` appears in no row either. Treat
   both as unimplemented categories rather than empty ones.
5. **82 of 100 framework rows are one sentence worldwide.** See `divergent-bottlenecks.csv` for the
   18 that are not.
6. **Cross-source reconciliation is clean, and was not clean.** Both sources list 196 countries with
   exactly 1,100 rows each, and every spreadsheet country now matches a docx profile. Getting there
   required decoding an unescaped `&apos;` entity in the docx's rendering of *Côte d'Ivoire*; before
   that the two sources disagreed about whether that country existed. `summary.json` carries the
   check so a future edit to either source cannot silently reintroduce it.

### What this is not

Not a market-sizing model, not a demand study, and not a prioritisation. It is a structured,
reviewable inventory of 215,600 candidate ideas plus the shape of the distribution. The atlas's own
instruction stands: validate the top 20 `High` rows per market with local micro-surveys, complaint-
portal analysis, app-store review mining and field interviews before building anything. Regulated
domains (health, legal, tax, finance, counselling, astrology/spiritual) additionally need local
licensing, data-protection compliance and disclosure that the AI is not a licensed professional —
see [`COMPLIANCE_MATRIX.md`](../COMPLIANCE_MATRIX.md) and [`AI_GUARDRAILS.md`](../AI_GUARDRAILS.md).

---

## Regenerating

```bash
python scripts/consolidate-business-ideas.py     # from the repository root
```

Standard library only — no `openpyxl`, because streaming a 215,600-row sheet through it takes
minutes while the sheet is a plain OOXML zip. The script resolves the sheet by *name* rather than
position, skips its own header row (one phantom country in a 196-country atlas is a lie worth not
telling), and records what it read in `summary.json`. It is deterministic: the same inputs produce
byte-identical outputs, so a diff in this directory means a source changed.