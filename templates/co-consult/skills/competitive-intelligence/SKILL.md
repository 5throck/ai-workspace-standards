---
catalog-parity: skip  # variant-maintained fork — excluded from the root Variant-Exclusive catalog (W5 disposition)
name: competitive-intelligence
scope: co-consult
description: >
  Guides the Strategy Analyst through systematic, evidence-based market and
  competitive analysis for consulting engagements. Includes market entry analysis
  and an OT-security-depth market-sizing workflow: search-engine evidence
  acquisition, considered-source ledger, same-edition publisher-series
  observations with conflict/coverage records, sourced regional sizing,
  supporting sources, external-forecast comparability, scenario bands, and
  confidence/limitation registers. Covers framework selection (Porter's Five
  Forces, SWOT, PESTEL, etc.), competitor profiling, market sizing, and
  opportunity assessment.
capability: consulting-competitive-intelligence
version: 1.1.1
last_reviewed: 2026-12-18
status: active
owner: strategy-analyst
prerequisites: none
relates_to:
  - skill: company-intelligence
    type: composes_with
  - skill: financial-modeling
    type: composes_with
  - skill: insight-synthesis
    type: composes_with
metadata:
  type: domain
  triggers:
    - competitive analysis
    - market analysis
    - competitor profiling
    - market entry analysis
    - industry attractiveness
    - competitive intelligence
    - five forces
---

## Context

Use at the start of Phase 1 whenever a consulting engagement requires understanding the competitive landscape, market dynamics, or industry structure. The output is a decision-support analysis for the Engagement Leader and client; a person records every decision, gate verdict, or approval.

## When to Use

- Market entry or expansion analysis
- Competitive benchmarking
- Industry attractiveness assessment
- Opportunity sizing / TAM-SAM-SOM and regional market sizing
- Evidence review of an upstream industry research pack

## Execution Steps

### Evidence-based market analysis workflow

Follow these steps before drawing conclusions. The evidence discipline matches the OT security v20 reference-depth analysis: one adopted world source, observed publisher evidence with conflicts and coverage visible, sourced regional arithmetic, and a clear separation between published, calculated, and modeled values.

### 1. Lock scope and market geography

Define industry boundary, market definition, geography (`domestic` Korea vs `global`/target country — never mix the two in one matrix), base year, forecast horizon, segment axis, and the decision or hypothesis the analysis must inform. Confirm ambiguous scope with the Engagement Leader before searching.

### 2. Acquire evidence through a search engine

- **Use the available web search engine first** for discovery (Claude Code `WebSearch`; OpenCode `websearch`/`web-search-prime`; Gemini/Antigravity web search; Codex web search; Hermes `web_search`). Do not rely on model memory for external market facts.
- Route queries by geography and language: domestic = Korean-language queries plus English aliases; global = target-market language and English. Include the base year, industry names/aliases, and report-type terms (market size, CAGR, forecast, industry report, regional/country/industry tables). Run bounded multi-round searches when no qualifying primary evidence appears; stop when providers are unavailable and record the limit.
- Fetch the actual primary source/page (HTML/table/PDF) and verify each quoted figure against the fetched text. Record source URL, publisher, report title/edition, page/table locator, access date, observation years and forecast years, units and currency, and market definition. Prefer primary official bodies and corporate filings over secondary summaries; use the source-priority ladder in `industry-research-pack`.
- Use Korean public-data skills (`k-dart`, `k-kosis`, `k-ecos`, `k-krx`, `k-opendata`, `k-law`) as first-party evidence where applicable. Treat republished copies as one source (dedupe by normalized content/publisher-title-year) and keep third-party lineage.
- If the platform search engine or quota is unavailable, first run the project fallback `bun scripts/co-consult/web-search.ts "<query>" [--count N] [--locale ko|en]` (Tavily → Brave → Serper → DuckDuckGo → Google News RSS → Bing HTML; API keys in `.env`, free fallbacks need no key). If every provider fails, fall back to directly opening official URLs or official public-data APIs, mark the pack/report `PARTIAL` with the affected sections, and never fill gaps from memory or unsourced blogs.
- Record the query log, candidate URLs, unavailable/restricted pages, and search limits with the analysis so a reviewer can reproduce the search.

### 3. Build a considered-source ledger and publisher-series evidence

- Record **every** publication considered — including sources with no compatible market estimate — with its URL, market definition, year/scope, and disposition: `adopted`, `comparison`, or `excluded` plus the reason. Select **one** nearest eligible, externally grounded source as the adopted world anchor. Other sources remain comparisons; never average incompatible totals, never use an LLM prior as a numeric primary, and never swap a retired reference for a new link.
- For the adopted publisher edition, audit the world landing page plus same-series regional, country and vertical/end-user tables. Record report code/edition, page/table location, raw label and value, currency/unit multiplier, market definition, geography parent/child, observation and forecast years, and reported/estimated/forecast status.
- Compare the stated CAGR with the CAGR implied by the endpoints; keep both rates separate. Preserve conflicting figures (for example two country tables disagreeing on CAGR) as **visible conflict groups** with source locators — never silently choose one. Record coverage states distinctly: verified evidence, conflict, listed-without-values, restricted/unavailable, absent after documented search, or incomplete/budget-exhausted. Never claim absence from a missing page or infer a value for an unreadable cell.
- Count all observations, then count the qualifying nonoverlapping locations and their coverage share. Mark parents, children, and derived residuals; subtract only comparable same-series observations (same edition, period, measure, definition and compatible geography) and count the derived area once. Example: APAC excluding China uses compatible APAC and China terms from the same series and must not double-count China. Keep third-party lineage when a page cites another publisher.

### 4. Size the market with sourced regional arithmetic

- The adopted world anchor is the single source of truth for the 2026 (base-year) total and world forecast. Enter its regional shares/CAGRs and segment shares/forecasts in source-native units; keep grouped categories intact unless a comparable source provides a defensible split.
- Use like-for-like, same-year source terms for fixed regional estimates and forecast endpoints (signed terms with observation years; derived regions are provisional with unresolved geography noted). Allocate the world remainder after fixed amounts in proportion to sourced regional bases and record an explicit residual category and calculation; omit the model if the residual cannot be supported.
- Enter same-year regional segment shares as optional priors when a comparable source exists; label them `reported` or `derived` and record the calculation. Use the global mix only as a labeled proxy for missing priors. Balance regional totals to the world anchor and published global segment totals.
- Use source endpoints for relative regional growth, normalize each segment's regional endpoints to its world forecast, and derive cell CAGRs as modeled estimates. Check that regional baselines sum to the world anchor and every segment terminal total is preserved.
- Separate published observations from calculated values and modeled allocations in every table. Do not present model estimates as published facts. Use region-resolved scenario bands (base/down/up) around the adopted growth, not one flat global rate; flag degenerate/identical regional cells and fallback-filled cells instead of spreading numbers by hand.
- Reference-depth example (OT security v20, MarketsandMarkets TC8139 global): USD 27.39B 2026 baseline, USD 58.94B 2031 projection, 16.6% stated CAGR; 23 geographic observations with 8 nonoverlapping locations and a 66.86% coverage proxy; 2 supporting sources; the Canadian CAGR conflict kept visible; APAC excluding China derived from comparable same-series terms without double-counting China.

### 5. Supporting sources and external-forecast comparability

- Record independently scoped supporting sources separately from the adopted anchor (source label, URL, reference year, geography, market scope, metrics with unit/basis, limitations). Supporting sources never replace the anchor and never trigger an automatic recompute; include one in a model only when its scope is explicitly reconciled.
- Before comparing any external forecast/reference with the adopted anchor, record an explicit comparability check on geography, scope, unit, and period (`comparable`, `partially_comparable`, `not_comparable`, `unavailable`). Compare numerically only when comparable; record size/CAGR gaps and conflicts as structured review evidence rather than narrative-only. Never auto-supersede the active reference.

### 6. Confidence, limitations, and human review

- Attach a verification ledger (confirmed / needs judgement / could not verify) to each material claim, per-section confidence grades A/B/B-/C/C-/D with the basis, a numbered limitations register (judgmental calibrations, source disagreement, structural disclosure limits), and data-confidence caps for the RAG market dimension. Unverified claims stay visibly marked (`⚠️ Unverified` / single-source warnings); silence is never approval.
- State explicitly what could not be verified and why (paywall, missing table, incompatible definition, search incomplete). Do not invent a number to fill a gap; a stated "not available" is the correct result.
- Present the evidence ledger, conflict/coverage summary, model, and limitations for human review. The Strategy Analyst proposes; the Engagement Leader/client records the decision.

### 7. Frameworks and competitor analysis

- Select 2–3 appropriate frameworks based on engagement type: Porter's Five Forces (industry attractiveness), SWOT (internal/external factors), PESTEL (macro-environment), Competitive Positioning Map (relative market position).
- Profile each key competitor with source-backed market share, positioning, strengths/weaknesses, strategic moves, and financial health indicators (KSIC-coded via `md_industry` where the competitor is a `md_company` row). Every share/concentration/claim carries a source URL and as-of date and states whether reported/verified or estimated/modeled.
- Keep framework judgments separate from measured evidence; a Five Forces rating or attractiveness statement is analysis, not a source fact.

### 8. Market Entry Module (when applicable)

- Cover regulatory and compliance requirements (hand off legal questions to `legal-counsel` or the relevant Korea public-data skill), entry barriers and success factors, recommended entry mode (organic, partnership, acquisition), and go-to-market timeline. Label regulatory conclusions that were not confirmed against primary legal text.

### 9. Synthesis and handoff

- Produce structured findings with executive summary, methodology, key findings, source/evidence ledger, regional/segment tables, confidence and limitations, implications, and recommendations.
- Pass findings and the evidence ledger to `insight-synthesis` for cross-domain integration and to `financial-modeling` for business-case assumptions. Do not present a market size as confirmed when its source coverage or confidence grade does not support that claim.

## Anti-patterns (do not do)

- A single unsourced number or model-memory estimate presented as a market size.
- Mixing domestic and global sources, or averaging incompatible publisher totals into one anchor.
- Silently choosing one value from a conflict, claiming absence from a missing page, or fabricating a value for an unreadable cell.
- Omitting the considered-source ledger, coverage counts, or supporting-source scope from the deliverable.
- Comparing external forecasts numerically without geography/scope/unit/period comparability.
- Presenting modeled allocations or LLM estimates as published observations, or reporting a grade above what the evidence supports.

## Output Format

- Competitive Analysis Report with: Executive Summary, Methodology, Industry Overview, Evidence & Source Ledger (including conflicts and coverage), Market Size/Growth Matrix (regional and segment breakdown), Competitor Profiles (table), Strategic Implications, Limitations & Verification Ledger, Recommendations.
- Optional: Market Entry Assessment addendum.

## Related Skills

- `industry-research-pack` — source-priority ladder, one-source-one-document evidence pack, and search-quota fallback; supplies the citable substrate.
- `company-intelligence` — deeper individual-company research.
- `financial-modeling` — business case and scenario model that consumes the market evidence.
- `insight-synthesis` — cross-domain integration.
- `k-dart`, `k-kosis`, `k-ecos`, `k-krx`, `k-opendata`, `k-law` — Korean official public-data evidence sources.
- `research-analysis` — generic research process.
