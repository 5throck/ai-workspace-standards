#!/usr/bin/env python3
"""
Glossary appendix generation for the co-newbiz document renderer
(design v1.0 sections 3-3 and 4-8; multilingual appendix design
2026-12-19-multilingual-coverage §10 / ADR-0236 decision 4).

One of the four glossary tooling integrations: "보고서 생성 — 문서에 등장한
용어만 추려 말미에 용어 부록 자동 생성. 수작업 불필요." This module scans
the Markdown source for glossary terms (key / localized names / aliases) that
actually appear in the document, then appends a glossary section with a
four-column table. Terms that never appear are not printed.

Glossary YAML files follow glossary/_schema.yaml. Both the legacy
single-locale fields and the locale-map form are accepted:

  terms:
    WACC:
      ko: ...; en: ...
      definition_ko: ...; why_it_matters_ko: ...      # legacy
      definition: {ko: ..., en: ..., ja: ...}          # locale map
      why_it_matters: {ko: ..., en: ..., ja: ...}      # locale map
      name: {ko: ..., en: ..., ja: ...}                # optional locale map
      aliases: [...]                                   # optional

Heading/intro/column text comes from python/report/locales/<locale>.json
(ko/en/ja authored catalogs; ko output is byte-compatible with the legacy
Korean appendix). Definition/why-it-matters resolution walks the requested
locale -> en -> ko and never fabricates a translation; when the served
language differs from the requested one a localized fallback note is shown.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import yaml

_LOCALES_DIR = Path(__file__).parent / "locales"
_FALLBACK_CHAIN = ("en", "ko")


def load_report_catalog(locale: str = "ko") -> dict:
    """Load the report locale catalog (heading/intro/columns/fallback note)."""
    loc = (locale or "ko").strip() or "ko"
    path = _LOCALES_DIR / f"{loc}.json"
    if not path.is_file():
        raise RuntimeError(
            f"No report locale catalog for locale '{loc}': {path}. "
            "Add python/report/locales/<locale>.json to render reports in this locale."
        )
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise RuntimeError(f"Report locale catalog could not be read: {path} ({exc})") from exc
    if not isinstance(data, dict):
        raise RuntimeError(f"Report locale catalog must be a JSON object: {path}")
    return data


def _collect_locale_map(entry: dict, field: str) -> dict[str, str]:
    """Read a locale map (`field: {ko: ...}`) plus legacy `<field>_<locale>` keys."""
    values: dict[str, str] = {}
    raw = entry.get(field)
    if isinstance(raw, dict):
        for code, value in raw.items():
            if isinstance(value, str) and value.strip():
                values[str(code)] = value
    prefix = f"{field}_"
    for key, value in entry.items():
        if key.startswith(prefix) and isinstance(value, str) and value.strip():
            code = key[len(prefix):]
            if code and code not in values:
                values[code] = value
    return values


def _collect_names(entry: dict) -> dict[str, str]:
    names: dict[str, str] = {}
    raw = entry.get("name")
    if isinstance(raw, dict):
        for code, value in raw.items():
            if isinstance(value, str) and value.strip():
                names[str(code)] = value
    for key, value in entry.items():
        if key.startswith("name_") and isinstance(value, str) and value.strip():
            code = key[len("name_"):]
            if code and code not in names:
                names[code] = value
    # Legacy schema stores the term names directly as ko / en.
    for code in ("ko", "en"):
        value = entry.get(code)
        if isinstance(value, str) and value.strip() and code not in names:
            names[code] = value
    return names


def load_glossary(glossary_dir: str | Path) -> list[dict]:
    """Load every glossary *.yaml (except _schema.yaml) into a flat term list."""
    terms: list[dict] = []
    gdir = Path(glossary_dir)
    for path in sorted(gdir.glob("*.yaml")):
        if path.name.startswith("_"):
            continue
        data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        for key, entry in (data.get("terms") or {}).items():
            if not isinstance(entry, dict):
                continue
            names = _collect_names(entry)
            definitions = _collect_locale_map(entry, "definition")
            why_it_matters = _collect_locale_map(entry, "why_it_matters")
            terms.append(
                {
                    "key": str(key),
                    "ko": names.get("ko", ""),
                    "en": names.get("en", ""),
                    "names": names,
                    "definitions": definitions,
                    "why_it_matters": why_it_matters,
                    "definition_ko": definitions.get("ko", ""),
                    "why_it_matters_ko": why_it_matters.get("ko", ""),
                    "aliases": [str(a) for a in (entry.get("aliases") or [])],
                }
            )
    terms.sort(key=lambda t: t["key"].lower())
    return terms


def _contains(text: str, candidate: str) -> bool:
    """Latin candidates match on boundaries (case-insensitive); CJK on substring."""
    if not candidate:
        return False
    if re.fullmatch(r"[A-Za-z0-9 .\-&/]+", candidate):
        pattern = re.escape(candidate).replace(r"\ ", r"[\s]+")
        return re.search(r"(?<![A-Za-z0-9])" + pattern + r"(?![A-Za-z0-9])", text, re.IGNORECASE) is not None
    return candidate in text


def find_terms_in_document(text: str, terms: list[dict]) -> list[dict]:
    """Return glossary terms whose key/localized name/alias appears in the text."""
    matched = []
    for term in terms:
        names = term.get("names") or {"ko": term.get("ko", ""), "en": term.get("en", "")}
        candidates = [term["key"], *names.values(), *term["aliases"]]
        # Long-enough candidates only: single Korean syllables would noise-match.
        usable = [c for c in candidates if c and len(c) >= 2]
        if any(_contains(text, c) for c in usable):
            matched.append(term)
    return matched


def _cell(text: str) -> str:
    """Make a term field safe for a Markdown table cell."""
    return text.replace("|", "\\|").replace("\n", " ").strip()


def _resolve_localized(values: dict[str, str], locale: str) -> tuple[str, str | None]:
    """Walk requested locale -> en -> ko; return (text, served locale)."""
    order: list[str] = []
    for code in (locale, *_FALLBACK_CHAIN):
        if code and code not in order:
            order.append(code)
    for code in order:
        value = values.get(code)
        if isinstance(value, str) and value.strip():
            return value.strip(), code
    return "", None


def _display_name(term: dict, locale: str) -> str:
    names = term.get("names") or {"ko": term.get("ko", ""), "en": term.get("en", "")}
    if locale == "ko":
        ko = names.get("ko", "")
        return term["key"] + (f" ({ko})" if ko else "")
    localized, _ = _resolve_localized(names, locale)
    if localized and localized != term["key"]:
        return f"{term['key']} ({localized})"
    return term["key"]


def _fallback_note(catalog: dict, locale: str, served_locales: list[str]) -> str | None:
    if not served_locales:
        return None
    language_names = catalog.get("language_names") or {}
    separator = catalog.get("list_separator", ", ")
    served = separator.join(language_names.get(code, code) for code in served_locales)
    requested = language_names.get(locale, locale)
    template = catalog.get("fallback_note")
    if not isinstance(template, str) or not template:
        return None
    return template.format(served=served, requested=requested)


def build_appendix_markdown(matched: list[dict], locale: str = "ko") -> str:
    """Build the appendix section in Markdown (rendered by the shared AST)."""
    loc = (locale or "ko").strip() or "ko"
    catalog = load_report_catalog(loc)
    title = catalog.get("title")
    intro = catalog.get("intro")
    columns = catalog.get("columns")
    if not isinstance(title, str) or not isinstance(intro, str):
        raise RuntimeError(f"Report locale catalog for '{loc}' must declare title and intro strings.")
    if not isinstance(columns, list) or len(columns) != 4:
        raise RuntimeError(f"Report locale catalog for '{loc}' must declare four column labels.")

    rows: list[str] = []
    served_definition_locales: list[str] = []
    for term in matched:
        definitions = term.get("definitions") or {"ko": term.get("definition_ko", "")}
        reasons = term.get("why_it_matters") or {"ko": term.get("why_it_matters_ko", "")}
        definition, def_locale = _resolve_localized(definitions, loc)
        why, why_locale = _resolve_localized(reasons, loc)
        for served in (def_locale, why_locale):
            if served and served != loc and served not in served_definition_locales:
                served_definition_locales.append(served)
        english_name = (term.get("names") or {}).get("en") or term.get("en", "")
        rows.append(
            "| "
            + _cell(_display_name(term, loc)) + " | "
            + _cell(english_name) + " | "
            + _cell(definition) + " | "
            + _cell(why) + " |"
        )

    lines = [
        f"## {title}",
        "",
        intro.format(count=len(matched)),
        "",
    ]
    note = _fallback_note(catalog, loc, served_definition_locales)
    if note:
        lines.extend([note, ""])
    lines.append("| " + " | ".join(str(c) for c in columns) + " |")
    lines.append("|---|---|---|---|")
    lines.extend(rows)
    lines.append("")
    return "\n".join(lines)


def append_glossary(markdown: str, glossary_dir: str | Path, locale: str = "ko") -> tuple[str, int]:
    """Append the glossary appendix to a Markdown document.

    Returns (new_markdown, matched_term_count). The document is returned
    unchanged (count 0) when no glossary term appears in it.
    """
    terms = load_glossary(glossary_dir)
    matched = find_terms_in_document(markdown, terms)
    if not matched:
        return markdown, 0
    appendix = build_appendix_markdown(matched, locale=locale)
    if not markdown.endswith("\n"):
        markdown += "\n"
    return markdown + "\n" + appendix, len(matched)
