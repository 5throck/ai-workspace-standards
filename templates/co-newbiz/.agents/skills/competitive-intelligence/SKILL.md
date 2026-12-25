---
catalog-parity: skip  # variant-maintained fork — excluded from the root Variant-Exclusive catalog
name: competitive-intelligence
capability: newbiz-competitive-intelligence
scope: co-newbiz
description: >
  Systematic market and competitive analysis for new-business review — market
  entry analysis, framework selection (Porter's Five Forces, SWOT, PESTEL),
  competitor profiling, market sizing (TAM/SAM/SOM), and opportunity assessment.
  Uses the S1 default evidence-acquisition discipline (ADR-0235): source-native
  observations, recorded conflicts/comparability and confidence grades.

  Use when: "competitive analysis", "market analysis", "competitor profiling",
  "market entry analysis", "industry attractiveness", "competitive intelligence",
  "five forces".
version: 1.2.1
last_reviewed: 2026-12-24
status: active
owner: market-intelligence-agent
prerequisites: none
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

  procedure_keys:
    - brownfield-dd
    - company-profile-analysis
    - greenfield-dd
relates_to:
  - skill: legal-due-diligence
    type: follows
  - skill: technical-due-diligence
    type: composes_with
  - skill: management-incentive-review
    type: composes_with
  - skill: customer-attrition-risk
    type: composes_with
  - skill: incentive-clawback-assessment
    type: composes_with
  - skill: debt-and-contingent-liability-simulation
    type: composes_with
  - skill: financing-plan-review
    type: composes_with
  - skill: org-readiness-assessment
    type: composes_with
  - skill: compliance-monitoring
    type: composes_with
  - skill: stage-gate-governance
    type: composes_with
  - skill: scenario-planning
    type: composes_with
  - skill: value-chain-linkage-analysis
    type: composes_with
---

## Context

Reused from `Projects/co-consult/skills/competitive-intelligence`. Use at
Screening/Pre-FS whenever a review requires understanding the competitive
landscape, market dynamics, or industry structure — for both Green Field
(new-establishment) and Brown Field (M&A target market) reviews.

## When to Use

- Green Field market entry or expansion analysis
- Brown Field target/competitor benchmarking
- Industry attractiveness assessment feeding the RAG market dimension
- TAM/SAM/SOM opportunity sizing

## S1 evidence discipline (ADR-0235)

For S1 market analysis, the competitive structure is recorded against the current market-sizing version and follows the same evidence discipline as the default standard workflow:

- One adopted primary source anchors the world total; publisher-series observations, supporting sources and external-forecast comparisons stay source-native with provenance, conflicts retained and geography/scope/unit/period comparability recorded before any numeric comparison.
- Do not run a second ad-hoc TAM/SAM/SOM calculation or average vendor totals here — hand sizing to `systematic-market-sizing` (default evidence workflow) and attach competitive findings to that version and its data-confidence grade.
- Every market-share, concentration or competitor claim carries a source URL and as-of date, states whether it is reported/verified or inferred/modeled, and records explicit gaps or UNKNOWN limitations instead of inventing a number. Use the S1 `External data` tab and publisher evidence run to audit the sources.
- Label `limited` and `legacy_unknown` versions honestly; never present them as `standard`. Keep conflicting competitor/market figures visible for review rather than silently choosing one.

## Execution Steps

1. **Define Research Scope**: clarify industry boundaries, geographic scope, and
   time horizon with the project lead
2. **Select Frameworks**: choose 2-3 appropriate frameworks:
   - Porter's Five Forces (industry attractiveness)
   - SWOT (internal/external factors)
   - PESTEL (macro-environment, cross-reference `region-profiles/*.yaml`)
   - Competitive Positioning Map (relative market position)
3. **Competitor Profiling**: for each key competitor — market share, positioning,
   strengths/weaknesses, strategic moves, financial health indicators (KSIC-coded
   via `md_industry` where the competitor is a `md_company` row)
4. **Market Sizing**: TAM → SAM → SOM through `systematic-market-sizing` (default evidence-acquisition workflow for S1; proxy chain only when direct evidence is unavailable), with methodology documented and anchored to the S1 version or recorded source evidence
5. **Market Entry Module** (Green Field only):
   - Regulatory and compliance requirements (hand off to `legal-counsel`)
   - Entry barriers and success factors
   - Recommended entry mode (organic / partnership / acquisition)
6. **Synthesis**: produce structured findings — executive summary, methodology,
   key findings, implications, recommendations
7. **Handoff**: pass findings to `insight-synthesis` for cross-domain integration

## Output Format

- Competitive Analysis section: Executive Summary, Methodology, Industry Overview,
  Competitor Profiles (table), Market Sizing, Strategic Implications,
  Recommendations — feeds the RAG market dimension's rationale

## Related Skills

- `insight-synthesis` — cross-domain integration
- `value-chain-linkage-analysis` — upstream/downstream connection analysis (do
  not confuse a market-sizing beta with a proxy-chain beta — ADR-0025)
- `company-intelligence` — deeper individual-company research
