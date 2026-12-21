---
name: industry-research-pack
scope: co-consult
description: >
  Guides the production of an industry research pack: search-engine evidence
  acquisition with query/source provenance and quote verification, a
  source-priority ladder (official bodies > corporate filings > wire media >
  research firms; blogs excluded), one-source-one-document packaging with a
  fixed five-section per-source skeleton, per-bullet source citations,
  figure-by-figure cross-validation against a named second source, warning
  marks for single-source figures, market-data observations with conflict and
  coverage records, and a search-quota-exhaustion fallback. Judgments are
  rendered AGAINST the user's hypotheses, not in support of them.
version: 1.1.1
last_reviewed: 2026-12-18
status: active
owner: pm
prerequisites:
  - research-analysis
  - evidence-ledger
relates_to:
  - skill: research-analysis
    type: composes_with
  - skill: evidence-ledger
    type: composes_with
  - skill: competitive-intelligence
    type: composes_with
  - skill: company-intelligence
    type: composes_with
metadata:
  source: workspace
  type: research
  triggers:
    - industry research
    - research pack
    - market scan
    - industry landscape
---

# Industry Research Pack

## Context

Produce a defensible industry research pack: every material claim carries its source, every figure carries a second source or a visible warning mark, and the conclusion tests the user's hypothesis instead of confirming it. The pack is the citable evidence substrate for downstream `competitive-intelligence` market sizing and deliverable reports.

Origin: co-consult engagement t11/t13 (Projects/co-consult PR #86; filed as T-20261007-013). Related workspace skills: `research-analysis` (the generic analysis process, no output format) and `evidence-ledger` (the row-per-claim ledger; this pack is its document-shaped overlay).

## When to Use

- The engagement question is an industry-landscape, market-structure, or market-evidence hypothesis that must be tested against sources.
- The deliverable is a packaged, citable research corpus feeding a report or deck (the report-pack-as-citable-substrate contract: consumer deliverables cite per-source documents per section).

## Execution Steps

1. **Search-engine evidence acquisition.** Use the available web search engine tool first (Claude Code `WebSearch`; OpenCode `websearch`/`web-search-prime`; Gemini/Antigravity web search; Codex web search; Hermes `web_search`) for discovery — do not rely on model memory. Route queries by market geography and language (domestic = Korean-language plus English aliases; global = target-market language and English), include the base year and industry aliases, and run bounded multi-round searches when no qualifying primary evidence appears. Record the query log, candidate URLs, provider/tool limits, and access dates. If the platform search tool/quota is unavailable, use `bun scripts/co-consult/web-search.ts "<query>"` (Tavily → Brave → Serper → DuckDuckGo → Google News RSS → Bing HTML; keys in `.env`). Open the actual source pages (HTML tables/PDF) and verify each quoted figure against the fetched text; prefer primary official bodies and corporate filings. Use `k-dart`, `k-kosis`, `k-ecos`, `k-krx`, `k-opendata`, `k-law` as first-party Korean evidence where applicable. Deduplicate republished copies by normalized content and (publisher, title, year), preferring the original publisher; keep third-party lineage when a page cites another publisher.
2. **Source-priority ladder.** Select and rank sources in this order; a lower rung may never override a higher one without an explicit note:
   1. Official bodies — regulators, ministries, statistics offices, central banks.
   2. Corporate filings — annual reports, audit disclosures, investor materials.
   3. Wire media — Reuters/Bloomberg/Yonhap-class reporting of official events.
   4. Research firms — paid research (cite the report, not the press summary; record edition/report code and page/table locator).
   5. Blogs and aggregators — EXCLUDED; at most use them to locate a higher-rung primary source.
3. **One-source-one-document packaging.** Each source becomes exactly ONE document in the pack (`<date>-<source-name>.md`). Never merge two sources into one document — cross-validation happens BETWEEN documents.
4. **Five-section per-source skeleton.** Every source document uses:
   (a) metadata table (publisher, date, URL, author, ladder rung, edition/locator, access date, search query if useful); (b) summary with one bullet per material claim, each ending `[Source: <url>]`; (c) figure cross-validation against a named second source — corroborated / deviates (both numbers) / single-source / not comparable (state why); (d) implication lenses (market, regulation, competition, technology); (e) reliability grade A/B/C with a one-line bias note.
5. **Warning-mark protocol.** A figure without a second comparable source carries `⚠ SINGLE-SOURCE` inline and in the pack roll-up; the mark is removed only by a real second source, never by a rewrite. Keep conflicting figures visible with source/scope/period; never silently select one.
6. **Market-data evidence and sizing handoff.** For market-size, share, CAGR, or forecast figures, maintain a considered-source ledger (every publication considered, with URL, definition, year/scope, disposition `adopted`/`comparison`/`excluded` and reason) and one adopted primary source per market/geography. Audit the publisher's same-edition world/regional/country/vertical pages: record report code/edition, page/table locator, market definition, geography parent/child, raw label/value/unit, observation and forecast years, and stated vs endpoint-implied CAGR; preserve conflicts and coverage states (verified, conflict, listed-without-values, restricted/unavailable, absent after documented search, incomplete/budget-exhausted); count observations and qualifying nonoverlapping locations with their coverage share; subtract only comparable same-series terms (for example APAC excluding China without double-counting China). Separate published observations from calculated and modeled values; record supporting sources with their scope and check geography/scope/unit/period comparability before any numeric external-forecast comparison. Hand sizing to `competitive-intelligence` rather than inventing a parallel model; reference-depth example is the OT security v20 analysis (MarketsandMarkets TC8139: USD 27.39B 2026 / USD 58.94B 2031 / 16.6% stated CAGR; 23 observations, 8 nonoverlapping locations and 66.86% coverage proxy; Canada conflict kept visible).
7. **Verify-user-hypotheses rule.** Render every judgment AGAINST the user's stated hypothesis: attempt to refute it with the pack. Surviving a test is a finding ("not refuted by N sources"); contradiction by a higher-rung source is reported as contradicted.
8. **Search-quota-exhaustion fallback.** On budget exhaustion or search-engine unavailability: stop, mark the pack `PARTIAL — quota exhausted at <timestamp>` (or `search unavailable`), list covered vs uncovered sections, and route the remainder to the next session. Use `bun scripts/co-consult/web-search.ts "<query>"` first, then direct URL fetch of official pages, official public-data APIs, or RSS feeds as documented fallbacks, record which fallback was used, and mark affected claims `⚠️ Unverified`. Never fill gaps from memory or below-ladder sources; never claim absence from a page that could not be fetched.

## Output Format

A pack directory of one-source-one-document files plus a roll-up:

- Per source: the five-section skeleton document (§4).
- Roll-up: findings ledger with per-figure cross-validation verdicts, warning marks, considered-source ledger (for market data), conflict/coverage summary, and the hypothesis verdicts ("not refuted" / "contradicted by <source>").
- Coverage statement: covered vs uncovered sections, search/tool limits (`PARTIAL` marker when the quota/unavailability fallback fired).
- Research-method note: search engine/tool used, query families, access dates, and fallback limitations.

## Related Skills

- `research-analysis` — the generic analysis process this pack instantiates with a fixed output format.
- `evidence-ledger` — the row-per-claim ledger discipline; the pack is its document-shaped overlay (same 2+ independent sources requirement).
- `competitive-intelligence` — market sizing (TAM/SAM/SOM), sourced regional model, competitor profiling, and market entry analysis consuming this pack.
- `company-intelligence` — per-target company deep dives that feed the pack's figure cross-validation.

## Usage Examples

- "Build the Q4 industry pack for the engagement question `<hypothesis>`"
- "Cross-validate the market-size figure in `<source doc>`"
- "Do an OT-security-depth market sizing for `<industry>` using a publisher series and regional evidence"
