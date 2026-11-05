#!/usr/bin/env python3
"""Consolidate the Global Daily-Bottleneck Ideas Atlas into reviewable artifacts.

The two sources in `docs/` are the right shape for a spreadsheet and the wrong shape for a code
review:

  * `Global_Daily_Bottleneck_Ideas_196_Countries.docx` — 101k paragraphs of narrative, with the
    framework, the honesty caveats, the region index, and a per-country profile (income tier,
    currency, languages, lead channel) that the spreadsheet does not carry.
  * `Global_Ideas_196_Countries_1100_each.xlsx` — 215,600 rows on one sheet. Nobody can grep that,
    diff it, or review it, and a 40 MB CSV committed alongside it would be worse.

So this script reads both and writes small, diffable artifacts into `docs/business-ideas/`: the
100-row canonical framework, the places where localisation diverges from it, the roll-ups an
operator actually needs (domain x mode x priority, per region, per country), and the handful of
rows marked as research-backed rather than hypothesised.

It never invents a number. Every count written is counted from the sources, and the sources stay
authoritative: `summary.json` records what was read so a later run can be compared against it.

Usage (from the repository root):

    python scripts/consolidate-business-ideas.py

Requires only the standard library — openpyxl is deliberately not used, because streaming a
215,600-row sheet through it takes minutes and the sheet is a plain OOXML zip.
"""

from __future__ import annotations

import csv
import html
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ElementTree
from collections import Counter, defaultdict
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
DOCS = REPO_ROOT / "docs"
OUTPUT_DIR = DOCS / "business-ideas"

DOCX_PATH = DOCS / "Global_Daily_Bottleneck_Ideas_196_Countries.docx"
XLSX_PATH = DOCS / "Global_Ideas_196_Countries_1100_each.xlsx"

SHEET_NAME = "All ideas"

# Column order in the `All ideas` sheet.
COLUMNS = [
    "Country",
    "Region",
    "Income tier",
    "Tier",
    "ID",
    "Domain",
    "User group",
    "Daily bottleneck",
    "App solution",
    "Mode",
    "Priority",
]
COL = {name: index for index, name in enumerate(COLUMNS)}

SSML = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
PKG_REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"
DOC_REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


# --------------------------------------------------------------------------------------- xlsx


def _shared_strings(archive: zipfile.ZipFile) -> list[str]:
    """Every string in the workbook, in index order. Cells reference these by position."""
    if "xl/sharedStrings.xml" not in archive.namelist():
        return []
    values: list[str] = []
    with archive.open("xl/sharedStrings.xml") as handle:
        for _, element in ElementTree.iterparse(handle, events=("end",)):
            if element.tag == f"{SSML}si":
                values.append("".join(node.text or "" for node in element.iter(f"{SSML}t")))
                element.clear()
    return values


def _sheet_path(archive: zipfile.ZipFile, wanted: str) -> str:
    """Resolve a sheet *name* to its part path, so this does not depend on sheet order."""
    workbook = ElementTree.fromstring(archive.read("xl/workbook.xml"))
    relationship_id = None
    for sheet in workbook.iter(f"{SSML}sheet"):
        if sheet.get("name") == wanted:
            relationship_id = sheet.get(f"{DOC_REL}id")
            break
    if relationship_id is None:
        raise SystemExit(f"sheet {wanted!r} is not in {XLSX_PATH.name}")

    rels = ElementTree.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
    for relationship in rels.iter(f"{PKG_REL}Relationship"):
        if relationship.get("Id") == relationship_id:
            # Targets appear both as "/xl/worksheets/sheet1.xml" and "worksheets/sheet1.xml".
            target = (relationship.get("Target") or "").lstrip("/")
            return target if target.startswith("xl/") else f"xl/{target}"
    raise SystemExit(f"no relationship target for sheet {wanted!r}")


def _cell_value(cell: ElementTree.Element, shared: list[str]) -> str:
    kind = cell.get("t")
    if kind == "s":
        return shared[int(cell.findtext(f"{SSML}v") or 0)]
    if kind == "inlineStr":
        return "".join(node.text or "" for node in cell.iter(f"{SSML}t"))
    # Numbers and dates both land here; neither needs formatting for a roll-up.
    return (cell.findtext(f"{SSML}v") or "").strip()


def _rows(archive: zipfile.ZipFile, shared: list[str], part: str):
    """Yield each row as a list of strings, one per column in `COLUMNS`."""
    width = len(COLUMNS)
    with archive.open(part) as handle:
        for _, element in ElementTree.iterparse(handle, events=("end",)):
            if element.tag != f"{SSML}row":
                continue
            values = [""] * width
            for cell in element.findall(f"{SSML}c"):
                # `r` is the spreadsheet reference, e.g. "AB12" — letters are the column.
                letters = re.match(r"[A-Z]+", cell.get("r") or "")
                if letters is None:
                    continue
                column = 0
                for character in letters.group(0):
                    column = column * 26 + (ord(character) - ord("A") + 1)
                index = column - 1
                if 0 <= index < width:
                    values[index] = _cell_value(cell, shared)
            element.clear()
            # The sheet's own header row is data-shaped enough to be counted by accident, and one
            # phantom country in a 196-country atlas is a lie worth not telling.
            if values == COLUMNS:
                continue
            yield values


# --------------------------------------------------------------------------------------- docx


def _paragraphs(archive: zipfile.ZipFile) -> list[str]:
    if "word/document.xml" not in archive.namelist():
        return []
    raw = archive.read("word/document.xml").decode("utf-8", errors="replace")
    raw = raw.replace("</w:p>", "\n")
    text = html.unescape(re.sub(r"<[^>]+>", "", raw))
    return [line.strip() for line in text.split("\n") if line.strip()]


def _profile_fields(line: str) -> dict[str, str]:
    """`Profile: Lower-middle income | Currency: INR | Main language(s): ... | Lead channel: ...`"""
    fields: dict[str, str] = {}
    for chunk in line.split("|"):
        if ":" not in chunk:
            continue
        label, _, value = chunk.partition(":")
        label = label.strip().lower()
        if label.startswith("profile"):
            fields["Income tier"] = value.strip()
        elif label.startswith("currency"):
            fields["Currency"] = value.strip()
        elif label.startswith("main language"):
            fields["Languages"] = value.strip()
        elif label.startswith("lead channel"):
            fields["Lead channel"] = value.strip()
    return fields


# -------------------------------------------------------------------------------------- output


def write_csv(path: Path, header: list[str], rows) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(header)
        for row in rows:
            writer.writerow(row)
            count += 1
    return count


def distribution(counter: Counter) -> str:
    """`Hybrid(120936)|AI(98784)` — order is by count so the dominant mode reads first."""
    return "|".join(f"{name}({count})" for name, count in counter.most_common())


def main() -> int:
    if not XLSX_PATH.exists() or not DOCX_PATH.exists():
        raise SystemExit("source files are missing from docs/")

    summary: dict[str, object] = {"sources": {XLSX_PATH.name: {}, DOCX_PATH.name: {}}}

    # ---- xlsx -----------------------------------------------------------------------------
    bottleneck_by_id: dict[str, Counter] = defaultdict(Counter)
    mode_by_id: dict[str, Counter] = defaultdict(Counter)
    priority_by_id: dict[str, Counter] = defaultdict(Counter)
    user_group_by_id: dict[str, Counter] = defaultdict(Counter)
    solution_by_id: dict[str, Counter] = defaultdict(Counter)
    domain_of_id: dict[str, str] = {}
    id_shapes: Counter = Counter()
    starred: list[list[str]] = []
    countries_by_text: dict[tuple[str, str], list[str]] = defaultdict(list)
    countries_by_id: dict[str, set[str]] = defaultdict(set)

    domain_mode_priority: Counter = Counter()
    per_country: dict[str, Counter] = defaultdict(Counter)
    per_region: dict[str, Counter] = defaultdict(Counter)
    row_count = 0
    country_count = 0

    with zipfile.ZipFile(XLSX_PATH) as archive:
        shared = _shared_strings(archive)
        part = _sheet_path(archive, SHEET_NAME)
        for values in _rows(archive, shared, part):
            country = values[COL["Country"]]
            if not country:
                continue
            row_count += 1

            identifier = values[COL["ID"]]
            domain = values[COL["Domain"]]
            mode = values[COL["Mode"]]
            priority = values[COL["Priority"]]
            region = values[COL["Region"]]
            tier = values[COL["Tier"]]

            id_shapes[re.sub(r"[0-9]+", "#", identifier)] += 1
            domain_of_id.setdefault(identifier, domain)
            bottleneck_by_id[identifier][values[COL["Daily bottleneck"]]] += 1
            countries_by_text[(identifier, values[COL["Daily bottleneck"]])].append(country)
            countries_by_id[identifier].add(country)
            solution_by_id[identifier][values[COL["App solution"]]] += 1
            mode_by_id[identifier][mode] += 1
            priority_by_id[identifier][priority] += 1
            user_group_by_id[identifier][values[COL["User group"]]] += 1

            # The docx calls the researched rows "High *"; normalise for counting but keep the
            # star in the raw value so the distinction survives into the CSV.
            priority_clean = priority.replace("*", "").strip()
            domain_mode_priority[(domain, mode, priority_clean)] += 1

            per_country[country]["rows"] += 1
            per_country[country][mode] += 1
            per_country[country][priority_clean] += 1
            per_country[country]["tier:" + tier] += 1
            # Prefixed so it cannot collide with a mode or priority named the same way.
            per_country[country]["_region"] = region
            per_region[region]["rows"] += 1
            per_region[region][mode] += 1
            per_region[region][priority_clean] += 1

            if "*" in priority:
                starred.append([values[COL[column]] for column in COLUMNS])

    country_count = len(per_country)

    # ---- docx -----------------------------------------------------------------------------
    regions_by_name: dict[str, str] = {}
    profiles: dict[str, dict[str, str]] = {}
    profile_lines = 0
    with zipfile.ZipFile(DOCX_PATH) as archive:
        lines = _paragraphs(archive)
        for index, line in enumerate(lines):
            region_match = re.match(r"^([A-Z][A-Za-z &]+) \((\d+)\): (.+)$", line)
            if region_match:
                region, _, listing = region_match.groups()
                for name in listing.split(";"):
                    name = name.strip()
                    if name:
                        regions_by_name[name] = region.strip()
            if line.startswith("Profile:") and index > 0:
                country = re.sub(r"^\d+\.\s*", "", lines[index - 1]).strip()
                if country:
                    profiles[country] = _profile_fields(line)
                    profile_lines += 1

    # ---- artifacts ------------------------------------------------------------------------
    # The sources split the ideas two ways: 100 "daily bottleneck" framework rows per country
    # (P1-nnn) and 1,000 further ideas (Xnnn). They are different products, so they are different
    # files rather than one 1,100-row table a reader has to filter.
    framework_rows: list[list[object]] = []
    part_two_rows: list[list[object]] = []
    divergences_rows = []
    for identifier in sorted(bottleneck_by_id):
        texts = bottleneck_by_id[identifier]
        canonical, canonical_count = texts.most_common(1)[0]
        distinct = len(texts)
        row = [
            identifier,
            domain_of_id.get(identifier, ""),
            distribution(user_group_by_id[identifier]),
            canonical,
            canonical_count,
            len(countries_by_id[identifier]),
            distinct,
            len(solution_by_id[identifier]),
            distribution(mode_by_id[identifier]),
            distribution(priority_by_id[identifier]),
        ]
        (framework_rows if identifier.startswith("P") else part_two_rows).append(row)
        if distinct > 1:
            for text, count in texts.most_common():
                sample = sorted(set(countries_by_text[(identifier, text)]))[:6]
                divergences_rows.append(
                    [
                        identifier,
                        domain_of_id.get(identifier, ""),
                        count,
                        "; ".join(sample),
                        text,
                    ]
                )

    framework_header = [
        "ID",
        "Domain",
        "User group",
        "Daily bottleneck (canonical)",
        "Countries using canonical text",
        "Countries covered",
        "Distinct bottleneck texts",
        "Distinct app solutions",
        "Mode distribution",
        "Priority distribution",
    ]
    written = {}
    written["framework-100.csv"] = write_csv(
        OUTPUT_DIR / "framework-100.csv", framework_header, framework_rows
    )
    written["part2-1000.csv"] = write_csv(
        OUTPUT_DIR / "part2-1000.csv", framework_header, part_two_rows
    )
    written["divergent-bottlenecks.csv"] = write_csv(
        OUTPUT_DIR / "divergent-bottlenecks.csv",
        ["ID", "Domain", "Countries", "Sample countries", "Daily bottleneck text"],
        divergences_rows,
    )
    written["rollup-domain-mode-priority.csv"] = write_csv(
        OUTPUT_DIR / "rollup-domain-mode-priority.csv",
        ["Domain", "Mode", "Priority", "Rows", "Share of atlas"],
        (
            [domain, mode, priority, count, f"{count / row_count:.4%}"]
            for (domain, mode, priority), count in sorted(
                domain_mode_priority.items(), key=lambda item: (-item[1], item[0])
            )
        ),
    )
    written["rollup-country.csv"] = write_csv(
        OUTPUT_DIR / "rollup-country.csv",
        [
            "Country",
            "Region",
            "Region (docx index)",
            "Income tier (docx)",
            "Currency",
            "Languages",
            "Lead channel",
            "Rows",
            "AI",
            "Hybrid",
            "Call",
            "High",
            "Medium",
            "Low",
        ],
        (
            [
                country,
                counters.get("_region", ""),
                regions_by_name.get(country, ""),
                profiles.get(country, {}).get("Income tier", ""),
                profiles.get(country, {}).get("Currency", ""),
                profiles.get(country, {}).get("Languages", ""),
                profiles.get(country, {}).get("Lead channel", ""),
                counters["rows"],
                counters["AI"],
                counters["Hybrid"],
                counters["Call"],
                counters["High"],
                counters["Medium"],
                counters["Low"],
            ]
            for country, counters in sorted(per_country.items())
        ),
    )
    written["rollup-region.csv"] = write_csv(
        OUTPUT_DIR / "rollup-region.csv",
        ["Region", "Countries", "Rows", "AI", "Hybrid", "Call", "High", "Medium"],
        (
            [
                region,
                sum(
                    1
                    for counters in per_country.values()
                    if counters.get("_region") == region
                ),
                counters["rows"],
                counters["AI"],
                counters["Hybrid"],
                counters["Call"],
                counters["High"],
                counters["Medium"],
            ]
            for region, counters in sorted(per_region.items())
        ),
    )
    written["research-backed.csv"] = write_csv(
        OUTPUT_DIR / "research-backed.csv", COLUMNS, sorted(starred)
    )

    summary["sources"][XLSX_PATH.name] = {
        "sheet": SHEET_NAME,
        "rows": row_count,
        "countries": country_count,
        "columns": COLUMNS,
        "id_shapes": dict(id_shapes),
        "framework_ids": len(bottleneck_by_id),
        "ids_with_localised_text": sum(1 for texts in bottleneck_by_id.values() if len(texts) > 1),
        "research_backed_rows": len(starred),
    }
    summary["sources"][DOCX_PATH.name] = {
        "paragraphs": len(lines),
        "countries_in_region_index": len(regions_by_name),
        "country_profiles_parsed": profile_lines,
        "regions": sorted(set(regions_by_name.values())),
    }
    # Two sources that disagree about which countries exist are a defect in the atlas, not a
    # rounding difference, so it is recorded rather than silently unioned away.
    xlsx_countries = set(per_country)
    summary["data_quality"] = {
        "countries_in_xlsx": len(xlsx_countries),
        "countries_with_docx_profile": len(set(profiles) & xlsx_countries),
        "in_xlsx_without_docx_profile": sorted(xlsx_countries - set(profiles)),
        "in_docx_without_xlsx_rows": sorted(set(profiles) - xlsx_countries),
        "docx_index_names_not_in_xlsx": sorted(set(regions_by_name) - xlsx_countries),
        "rows_per_country": {
            "min": min(counters["rows"] for counters in per_country.values()),
            "max": max(counters["rows"] for counters in per_country.values()),
        },
    }
    summary["written"] = written
    summary["totals"] = {
        "modes": {
            mode: sum(counters[mode] for counters in per_country.values())
            for mode in ("AI", "Hybrid", "Call")
        },
        "priorities": {
            priority: sum(counters[priority] for counters in per_country.values())
            for priority in ("High", "Medium", "Low")
        },
    }

    (OUTPUT_DIR / "summary.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    print(f"read {row_count:,} rows across {country_count} countries")
    for name, count in written.items():
        print(f"  wrote {name}: {count:,} rows")
    print(f"  wrote summary.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())