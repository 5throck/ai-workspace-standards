#!/usr/bin/env bun
// @version 1.0.0
// delivery-parity.test.ts — pure unit suite for scripts/lib/delivery-parity.ts v1.0.0
// (spec docs/designs/2026-12-15-backport-delivery-parity-gate-design.md).
// Fixtures are the real co-consult investment-feasibility-review sources:
// project v2.2.1, bad v1.0.0 template copy (commit 7c58ea444), good v2.2.2 copy.

import { describe, expect, test } from "bun:test";
import {
  PARITY_MIN_PROJECT_LINE_COVERAGE,
  compareSemver,
  evaluateDeliveryParity,
  frontmatterVersion,
  isParityScopePath,
  normalizeContentForParity,
  parseSemver,
  projectLineCoverage,
} from "../../scripts/lib/delivery-parity.ts";

const PROJECT_SOURCE = [
  "---",
  "name: investment-feasibility-review",
  "lang: ko",
  "lang_reason: proper-noun",
  "scope: co-consult",
  "description: >",
  "  Guides a full feasibility review of a business/investment opportunity — a",
  "  competitive bid or tender with a public announcement document, OR a",
  "  market-entry/asset-investment opportunity with no such document. Pins down the",
  "  exact opportunity (site, asset variants, decision to be made), researches",
  "  comparable cases for that exact location, structures risk into categories and",
  "  verifies each one by search (including \"not applicable\" verdicts), compares",
  "  business-model/deal-structure options, builds a scenario financial model with",
  "  breakeven and sensitivity analysis driven by the verified material risks, and",
  "  writes a full report whose conclusion restates the model results and gives an",
  "  explicit go/no-go recommendation with decision gates. Use when: a user asks for",
  "  a business case, or feasibility review of a bid, tender, or",
  "  investment/market-entry opportunity, with or without a source document.",
  "version: 2.2.1",
  "last_reviewed: 2026-12-04",
  "status: active",
  "owner: strategy-analyst",
  "prerequisites: none",
  "relates_to:",
  "  - skill: research-analysis",
  "    type: composes_with",
  "  - skill: financial-modeling",
  "    type: composes_with",
  "  - skill: competitive-intelligence",
  "    type: composes_with",
  "  - skill: consulting-report-writing",
  "    type: composes_with",
  "  - skill: industry-research-pack",
  "    type: composes_with",
  "  - skill: evidence-ledger",
  "    type: composes_with",
  "metadata:",
  "  type: domain",
  "  triggers:",
  "    - 사업성 검토",
  "    - 사업성 분석",
  "    - 입찰 사업성",
  "    - 경쟁입찰 검토",
  "    - 투자 타당성 검토",
  "    - 시장 진출 타당성",
  "    - 비즈니스 케이스",
  "    - tender feasibility",
  "    - bid feasibility",
  "    - investment feasibility",
  "    - market entry feasibility",
  "    - business case",
  "    - RFP feasibility review",
  "---",
  "",
  "<!-- LOCAL-PATCH(upstream-request: U-20261204-001) -->",
  "",
  "## Context",
  "",
  "This skill is a **method**, not a worked example. It was distilled from real runs across different countries and asset classes by keeping only what generalized. If a step mentions a sector, country, or benchmark, it is one illustration among many — never the expected answer for your case.",
  "",
  "**The generalization principle**: carry over the *method* (decompose → verify by search → model what is material → report), never a prior run's *findings* (which risk mattered, which index diverged, which search terms worked). Two corollaries learned the hard way, enforced in Step 4:",
  "- A \"not applicable / not material\" verdict needs the same search-backed evidence as a \"dominant risk\" verdict. Reasoning from general impressions (\"mature market,\" \"developed industrial park\") is an unverified prior, and it is the most common way a real risk gets missed.",
  "- An example in this file — or in any prior deliverable you produced — is not evidence for the current case.",
  "",
  "**Isolation rule**: every deliverable is about *this* opportunity only. Never reference, compare to, or borrow vocabulary from another engagement (a prior bid, another country's project) in the report or model notes — not even to say \"unlike case X, this risk doesn't exist here.\" If a framework category doesn't apply, say so in one plain line in this case's own terms.",
  "",
  "## When to Use This Skill",
  "",
  "- User shares or names a bid/tender/RFP announcement (PDF, hwp, or pasted text) and asks whether/how to participate.",
  "- User asks about a market-entry or asset-investment opportunity with **no bid document** — a country/site/asset-type decision.",
  "- User asks for precedent/comparable-case research or a business case before deciding to bid or invest.",
  "- User asks to build a financial model or write a feasibility report for a specific opportunity.",
  "",
  "Do not use for: company financial-statement analysis (→ `financial-statement-analysis`) or an open-ended market scan with no specific opportunity (→ `industry-research-pack`). If the user also wants *general* (non-site-specific) background — e.g. \"how do warehouse business models work in general\" — produce that as a **separate reference document**, never mixed into the site-specific report.",
  "",
  "## Execution Steps",
  "",
  "### 1. Pin down the opportunity (scope lock)",
  "**If a bid/tender document exists**: read it fully and extract — eligibility, evaluation scoring (price formula, non-price weights, minimum cutoffs), schedule, the pricing mechanism and **exactly which benchmark/reference rate each priced component settles against**, penalties/termination, contract tenor, bonds/guarantees.",
  "",
  "**If no document exists**: define before researching anything:",
  "- **Exact site**: country → province/region → industrial zone or city if known. Check for recent administrative changes (province mergers, renamed zones, new special economic zones) — research keyed to an outdated boundary returns wrong data.",
  "- **Asset variants to compare**: list the realistic alternatives the user might pursue (e.g. specialized vs. general-purpose version of the asset, two candidate sites, two capacity tiers). Default to comparing at least two variants when a meaningful alternative exists; a single-track analysis hides the most decision-relevant comparison.",
  "- Scale, ownership structure under consideration, timeline, and the precise decision (go/no-go, which variant, which site, build vs. lease vs. partner).",
  "",
  "Confirm with the user whenever site, variants, or the decision are ambiguous — a mid-run correction (e.g. a different province) invalidates location-keyed research. Produce a one-page **opportunity brief** before Step 2.",
  "",
  "### 2. Research precedent / comparable cases (location-keyed)",
  "Mandatory with or without a bid document. It sets the base rate and feeds Step 4's risk discovery.",
  "- **Repeated program** (annual auctions, recurring RFP rounds): each prior round — volume offered vs. awarded, winning prices vs. cap, why bids failed or rounds were cancelled, structural changes between rounds.",
  "- **One-off bid or market entry**: comparables on three axes — (a) same asset type, **same site/province**, (b) same asset type, comparable market, (c) same or similar investor entering this market in an adjacent sector. Capture structuring constraints met, decision-to-operation timeline, realized returns or reasons for underperformance.",
  "- Keep the search keyed to the exact site from Step 1; national averages are context, not substitutes. When sources conflict (e.g. occupancy figures differing by 20+ points), report the range with each source and explain the likely cause (different stock definitions, quarters, methodology) rather than silently picking one.",
  "- Treat \"why comparables failed or underperformed\" as a direct list of candidate risks for Step 4.",
  "",
  "### 3. Map business-model / deal-structure options",
  "Before modeling, identify how the opportunity could be structured and which structure is standard in this specific market — this often changes the risk profile more than any single market variable. Typical axes (adapt to the asset class):",
  "- **Development mode**: speculative build then lease-up vs. pre-committed (build-to-suit / offtake-backed) vs. acquire existing.",
  "- **Operating role**: passive owner (net lease) vs. owner-operator (revenue from services, carrying operating risk) vs. operator leasing someone else's asset. For each structure, check **which party bears the dominant operating cost** (utilities, fuel, labor) and its escalation — a structure that fixes revenue (long lease) but leaves the owner carrying a rising dominant cost can still fail; a pass-through variant is often the real alternative to test.",
  "- **Capital structure**: sole ownership vs. JV with a local/strategic partner vs. sale-and-leaseback.",
  "",
  "For each option, research what local players actually use (named projects in the target market), the preconditions (minimum committed size, lease length, partner type), and which Step-4 risks it shifts or removes. Carry the realistic options into the model (Step 6) as distinct tracks or as a documented adjustment to scenario ranges. General, non-site background on business models belongs in a separate reference doc (see \"When to Use\").",
  "",
  "### 4. Decompose into risk categories and verify what's material",
  "Structure the risk exposure across categories, then use Step-2/3 findings plus **a targeted search per category** to decide what is material. Starting checklist (adapt freely):",
  "- **Revenue/pricing mechanism**: indexed, regulated, or market-priced? Produces a finding only when revenue settles against a named index or regulated rate — then check whether that benchmark tracks what the business actually realizes or pays in its real market. If revenue is plain market pricing, record one line \"not applicable — no indexed/regulated mechanism\" and move on.",
  "- **Input-cost / commodity exposure**: each major cost input — is it priced against a benchmark or currency that diverges from the entity's real exposure, and for the input that dominates the cost structure, is its *unit price trend* structural (sustained multi-year escalation) rather than noise? A one-time stress multiplier understates a sustained trend.",
  "- **FX / macro**: convertibility and repatriation, local rates, inflation differential, and **currency match between debt service and revenue**.",
  "- **Regulatory/policy**: entry/ownership limits, permitting timelines and delay precedent, land-use/siting law, sector regulation, and — always search this — any history of retroactive rule or incentive changes (tax holidays withdrawn, tariffs reset, contracts restructured).",
  "- **Competitive/market structure**: active and entering players, incumbent advantage, demand concentration, upcoming supply pipeline vs. absorption.",
  "- **Financing/counterparty**: lending precedent and terms for this asset class and market, partner reliability, bonding/guarantee requirements.",
  "- **Operational/execution & infrastructure**: build-out delay precedent, and reliability of whatever the asset cannot run without (power, water, transport, connectivity) — search the actual incident history at the site, not the infrastructure's reputation.",
  "",
  "**Mandatory verification before any \"not material\" verdict**: run at least one targeted search for a disqualifying incident or track record specific to this asset type, site, and dependency (pattern: \"`<site>` `<dependency>` outage/shortage `<recent years>`\", \"`<country>` `<asset class>` incentive withdrawn / regulation changed\"). A null result after a real search is a valid \"not material\"; no search is not. Watch especially the categories the user's framing doesn't mention — they are the ones that go unsearched by default.",
  "",
  "Record for every category: verdict, the search(es) run, and the evidence. The **1-3 most material** categories become the scenario drivers in Step 6.",
  "",
  "### 5. Parallel-research the material factors",
  "Dispatch parallel research (forks, or fresh subagents if the user wants independence) on the material categories only — depth goes where materiality is. **Brief each track with the exact site from Step 1** so results stay location-specific. Typical tracks: demand/rents/competition, regulation/tax/FX, financing/partners, the dominant cost input or infrastructure dependency.",
  "",
  "### 6. Build the scenario financial model (Excel)",
  "Follow the `xlsx` skill conventions (blue = hardcoded input, yellow fill = user-editable assumption, source/assumption note beside every input, live formulas only).",
  "- **Assumptions sheet**: deal terms (from the document, or benchmark-estimated economics clearly flagged as estimates), CAPEX/OPEX per variant and per business-model track, financing, WACC, tax (use the *current* statutory treatment as Base; model incentives only if eligibility is verified).",
  "- **Scenario sheet**: Downside / Base / Upside **only for the factors Step 4 verified as material**. If a settlement benchmark diverges from real cost exposure, model the two as independent drivers so the gap reaches EBITDA. Otherwise model what was actually found (utilization, cost-input escalation, debt/revenue currency mismatch, counterparty concentration, etc.).",
  "- **Cash-flow sheet**: per variant × scenario, Year0..YearN, with the material drivers flowing into revenue/cost.",
  "- **Results sheet**: Project/Equity NPV and IRR per track, plus a chart.",
  "- **Breakeven & sensitivity (required)**: for the Base case of each variant, compute (a) the breakeven value of the top driver(s) needed to reach WACC / the equity hurdle (e.g. required rent, utilization, or price), and (b) a one-at-a-time sensitivity ranking (tornado-style table: IRR at low/high of each driver). This tells the user *which* assumption the decision really hinges on. Always include the breakeven of the **least reliable input** (often CAPEX when it is a benchmark estimate) so the recommendation can be stated as a verifiable gate (\"go only if the EPC quote is ≤ X\").",
  "",
  "**Modeling checks (do all before presenting numbers):**",
  "- **Units**: confirm every benchmark's unit before converting (per m² vs. per m³, per pallet vs. per m², monthly vs. annual, gross vs. net of utilities). A volume-based cost quote read as area-based silently inflates CAPEX several-fold.",
  "- **Periods**: the analysis/hold period is not the depreciation life or the loan tenor. Use realistic depreciation and amortization periods, and at the end of the hold period add an **exit value** (stabilized income ÷ exit cap rate, or multiple) and deduct the outstanding debt in equity cash flow. Fully amortizing within a short hold period fabricates losses.",
  "- **IRR errors**: wrap every `IRR()` as `IFERROR(IRR(range),\"n/a (persistent loss)\")` (use the report language for the label) — cash flows that never change sign have no IRR.",
  "- **Magnitude sanity**: CAPEX vs. revenue multiple and implied yield should be plausible for the asset class; leverage on a tiny CAPEX produces absurd equity IRRs. Ratio-type risk formulas must use *relative change from the deal-time baseline*, not an absolute ratio between differently scaled benchmarks.",
  "- **Cached values**: openpyxl leaves formula caches empty. If LibreOffice (`soffice`) is unavailable (check `which soffice` first; common on native Windows), replicate the formulas in plain Python and inject cached `<v>` values into the sheet XML (regex on `<c r=\"REF\"...><f>…</f>(<v>…</v>)?</c>`, numeric or `t=\"str\"` for the IFERROR text), then re-zip. Verify by reloading with `data_only=True` that summary cells are non-empty.",
  "- Keep the build script next to the deliverable so the model is reproducible, and have it export the headline results (per-track NPV/IRR, breakeven, sensitivity) to a small JSON file that the report builder reads — then every number in the report body, tables, and conclusion comes from one source and cannot drift after a model change.",
  "",
  "### 7. Write the full feasibility report (Word)",
  "Follow the `docx` skill conventions. A complete report, not a digest — every finding from Steps 1-5 with real figures and cited sources. Structure:",
  "1. Executive summary (decision, headline numbers, dominant risk)",
  "2. Opportunity definition (site, variants, decision)",
  "3. Comparable-case analysis (table + narrative; conflicting data shown as ranges with sources)",
  "4. **Risk-category structuring**: one line per category with verdict and supporting search, plus a highlighted callout for the 1-3 dominant factors, written in this case's own terms",
  "5. Business-model / deal-structure comparison (local precedents, preconditions, risk shifted)",
  "6. Detailed sections for each material risk",
  "7. Financial model: method, scenario assumptions, results, **breakeven and sensitivity**",
  "8. **Conclusion** restating the scenario numbers explicitly, tied to the comparables and the dominant risk",
  "9. **Recommendation with decision gates**: go / conditional go / no-go per variant, the conditions that must be met before committing capital (e.g. anchor contract signed, incentive eligibility confirmed, utility backup secured), and kill criteria that would reverse the decision",
  "10. Sources",
  "",
  "Remove any section the user says to exclude; don't keep it as a \"for reference\" aside. Apply the isolation rule — no content from other engagements.",
  "",
  "### 8. Iterate on feedback",
  "When the user flags a number, section, or omission, fix the structural cause (unit error, period conflation, unverified \"not material\" verdict, wrong site, missing variant), re-run the affected research or model, re-verify by independent computation, and update every place the number appears (model, report body, tables, conclusion). If the flaw came from this skill's own guidance, fix the skill too.",
  "",
  "## Output",
  "",
  "- **Site-specific**: one Excel model (live formulas + correct cached values; variants × scenarios; breakeven and sensitivity) and one full Word report with the numbers in its conclusion and an explicit gated recommendation. Store under `deliverables/reports/<opportunity-slug>/` with the build scripts.",
  "- **Optional general reference** (only if requested): a separate document on non-site-specific patterns.",
  "- State plainly what remains unverified (e.g. \"could not render the docx/xlsx here — please open and confirm\"; \"CAPEX is a benchmark estimate, not a quote\").",
  "",
].join("\n");

const BAD_V1_COPY = [
  "---",
  "name: investment-feasibility-review",
  "scope: co-consult",
  "description: >",
  "  Guides a decision-specific feasibility review of a tender, investment, or",
  "  market-entry opportunity. Researches site-specific comparables, screens risks,",
  "  compares deal structures, models scenarios, and recommends decision gates.",
  "version: 1.0.0",
  "last_reviewed: 2026-12-05",
  "status: active",
  "owner: strategy-analyst",
  "prerequisites: none",
  "relates_to:",
  "  - skill: research-analysis",
  "    type: composes_with",
  "  - skill: financial-modeling",
  "    type: composes_with",
  "  - skill: competitive-intelligence",
  "    type: composes_with",
  "  - skill: consulting-report-writing",
  "    type: composes_with",
  "  - skill: industry-research-pack",
  "    type: composes_with",
  "  - skill: evidence-ledger",
  "    type: composes_with",
  "metadata:",
  "  type: domain",
  "  triggers:",
  "    - tender feasibility",
  "    - bid feasibility",
  "    - investment feasibility",
  "    - market entry feasibility",
  "    - business case",
  "    - RFP feasibility review",
  "---",
  "",
  "## Context",
  "",
  "Use for a specific opportunity with or without a tender document. The method is",
  "adapted from co-consult's investment-feasibility-review v2.2.1; prior project",
  "findings are never evidence for a new case. The PM coordinates specialists and",
  "may run independent research tracks sequentially.",
  "",
  "## When to Use",
  "",
  "Use for a specific tender, investment, or market-entry decision when site,",
  "commercial structure, and investment risks need a coordinated review.",
  "",
  "## Execution Steps",
  "",
  "1. **Define the decision.** Record the exact site, asset alternatives, scale,",
  "   ownership, timeline, and go/no-go or selection decision. For a tender, read",
  "   its requirements, eligibility, pricing benchmarks, evaluation, schedule,",
  "   penalties, guarantees, and contract term. Ask only when an unresolved detail",
  "   materially changes the decision. Record an opportunity brief.",
  "2. **Research comparable cases.** Search the same asset and site first, then",
  "   comparable markets and adjacent investors. Record source, date, outcomes,",
  "   structuring constraints, timeline, returns, and causes of underperformance.",
  "   Explain conflicting definitions and mark unsupported claims unverified.",
  "3. **Compare deal structures.** Identify realistic development, ownership,",
  "   operating, capital, and pass-through options. State who bears each major",
  "   cost and risk. Compare at least two meaningful alternatives when available.",
  "4. **Screen risks with evidence.** Investigate revenue and pricing mechanisms; input costs and commodities;",
  "   foreign exchange and macroeconomic exposure; regulatory and policy risks;",
  "   competition and market structure; financing and counterparty exposure;",
  "   and operational execution and infrastructure. Check benchmark mismatches,",
  "   sustained input-cost trends, debt-revenue currency alignment, policy reversal",
  "   history, the supply pipeline, and site-specific infrastructure incidents. Search for evidence for every category,",
  "   including those initially thought immaterial. Record source, materiality,",
  "   mechanism, mitigation, owner, and unresolved evidence for each verdict.",
  "5. **Build scenarios.** Translate material risks into traceable assumptions and",
  "   model drivers. Include base, downside, and upside cases, breakeven and",
  "   sensitivity; compare the realistic deal alternatives. Preserve live formulas,",
  "   units, source dates, and explicit assumptions. Use available validated",
  "   spreadsheet or financial calculation tooling. Recalculate using a suitable",
  "   verified engine and inspect the rendered workbook. If validation or a tool is",
  "   unavailable, report that limitation; never treat hand-written cached values",
  "   or an unverified calculation as validated financial results.",
  "6. **Report the decision.** Explain the evidence, alternatives, risk verdicts,",
  "   assumptions, model outputs, sensitivity, and limitations. Give a conditional",
  "   recommendation and concrete decision gates, owners, and next actions. Use the",
  "   user's requested formats and the project's deliverables layout. Do not mix",
  "   engagement-specific findings from other cases into the report.",
  "",
  "## Quality Checks",
  "",
  "- Each risk category has targeted evidence or an explicit evidence gap.",
  "- Claims and assumptions cite sources; unverified information is marked.",
  "- Scenario results and the recommendation agree with the validated model.",
  "- Deliverable files use available document and spreadsheet capabilities; a",
  "  missing tool or calculation validation is reported rather than concealed.",
  "",
  "## Output Format",
  "",
  "Provide an opportunity brief, source and risk ledger, scenario model, and",
  "recommendation with decision gates using the requested deliverable formats.",
  "",
  "## Related Skills",
  "",
  "Use research-analysis and industry-research-pack for sourced research,",
  "competitive-intelligence for market structure, financial-modeling for the",
  "model, evidence-ledger for evidence records, and consulting-report-writing",
  "for the decision report.",
  "",
].join("\n");

const GOOD_V222_COPY = [
  "---",
  "name: investment-feasibility-review",
  "lang: ko",
  "lang_reason: proper-noun",
  "scope: co-consult",
  "description: >",
  "  Guides a full feasibility review of a business/investment opportunity — a",
  "  competitive bid or tender with a public announcement document, OR a",
  "  market-entry/asset-investment opportunity with no such document. Pins down the",
  "  exact opportunity (site, asset variants, decision to be made), researches",
  "  comparable cases for that exact location, structures risk into categories and",
  "  verifies each one by search (including \"not applicable\" verdicts), compares",
  "  business-model/deal-structure options, builds a scenario financial model with",
  "  breakeven and sensitivity analysis driven by the verified material risks, and",
  "  writes a full report whose conclusion restates the model results and gives an",
  "  explicit go/no-go recommendation with decision gates. Use when: a user asks for",
  "  a business case, or feasibility review of a bid, tender, or",
  "  investment/market-entry opportunity, with or without a source document.",
  "version: 2.2.2",
  "last_reviewed: 2026-12-15",
  "status: active",
  "owner: strategy-analyst",
  "prerequisites: none",
  "relates_to:",
  "  - skill: research-analysis",
  "    type: composes_with",
  "  - skill: financial-modeling",
  "    type: composes_with",
  "  - skill: competitive-intelligence",
  "    type: composes_with",
  "  - skill: consulting-report-writing",
  "    type: composes_with",
  "  - skill: industry-research-pack",
  "    type: composes_with",
  "  - skill: evidence-ledger",
  "    type: composes_with",
  "metadata:",
  "  type: domain",
  "  triggers:",
  "    - 사업성 검토",
  "    - 사업성 분석",
  "    - 입찰 사업성",
  "    - 경쟁입찰 검토",
  "    - 투자 타당성 검토",
  "    - 시장 진출 타당성",
  "    - 비즈니스 케이스",
  "    - tender feasibility",
  "    - bid feasibility",
  "    - investment feasibility",
  "    - market entry feasibility",
  "    - business case",
  "    - RFP feasibility review",
  "---",
  "",
  "## Context",
  "",
  "This skill is a **method**, not a worked example. It was distilled from real runs across different countries and asset classes by keeping only what generalized. If a step mentions a sector, country, or benchmark, it is one illustration among many — never the expected answer for your case.",
  "",
  "**The generalization principle**: carry over the *method* (decompose → verify by search → model what is material → report), never a prior run's *findings* (which risk mattered, which index diverged, which search terms worked). Two corollaries learned the hard way, enforced in Step 4:",
  "- A \"not applicable / not material\" verdict needs the same search-backed evidence as a \"dominant risk\" verdict. Reasoning from general impressions (\"mature market,\" \"developed industrial park\") is an unverified prior, and it is the most common way a real risk gets missed.",
  "- An example in this file — or in any prior deliverable you produced — is not evidence for the current case.",
  "",
  "**Isolation rule**: every deliverable is about *this* opportunity only. Never reference, compare to, or borrow vocabulary from another engagement (a prior bid, another country's project) in the report or model notes — not even to say \"unlike case X, this risk doesn't exist here.\" If a framework category doesn't apply, say so in one plain line in this case's own terms.",
  "",
  "## When to Use This Skill",
  "",
  "- User shares or names a bid/tender/RFP announcement (PDF, hwp, or pasted text) and asks whether/how to participate.",
  "- User asks about a market-entry or asset-investment opportunity with **no bid document** — a country/site/asset-type decision.",
  "- User asks for precedent/comparable-case research or a business case before deciding to bid or invest.",
  "- User asks to build a financial model or write a feasibility report for a specific opportunity.",
  "",
  "Do not use for: company financial-statement analysis (→ `financial-statement-analysis`) or an open-ended market scan with no specific opportunity (→ `industry-research-pack`). If the user also wants *general* (non-site-specific) background — e.g. \"how do warehouse business models work in general\" — produce that as a **separate reference document**, never mixed into the site-specific report.",
  "",
  "## Execution Steps",
  "",
  "### 1. Pin down the opportunity (scope lock)",
  "**If a bid/tender document exists**: read it fully and extract — eligibility, evaluation scoring (price formula, non-price weights, minimum cutoffs), schedule, the pricing mechanism and **exactly which benchmark/reference rate each priced component settles against**, penalties/termination, contract tenor, bonds/guarantees.",
  "",
  "**If no document exists**: define before researching anything:",
  "- **Exact site**: country → province/region → industrial zone or city if known. Check for recent administrative changes (province mergers, renamed zones, new special economic zones) — research keyed to an outdated boundary returns wrong data.",
  "- **Asset variants to compare**: list the realistic alternatives the user might pursue (e.g. specialized vs. general-purpose version of the asset, two candidate sites, two capacity tiers). Default to comparing at least two variants when a meaningful alternative exists; a single-track analysis hides the most decision-relevant comparison.",
  "- Scale, ownership structure under consideration, timeline, and the precise decision (go/no-go, which variant, which site, build vs. lease vs. partner).",
  "",
  "Confirm with the user whenever site, variants, or the decision are ambiguous — a mid-run correction (e.g. a different province) invalidates location-keyed research. Produce a one-page **opportunity brief** before Step 2.",
  "",
  "### 2. Research precedent / comparable cases (location-keyed)",
  "Mandatory with or without a bid document. It sets the base rate and feeds Step 4's risk discovery.",
  "- **Repeated program** (annual auctions, recurring RFP rounds): each prior round — volume offered vs. awarded, winning prices vs. cap, why bids failed or rounds were cancelled, structural changes between rounds.",
  "- **One-off bid or market entry**: comparables on three axes — (a) same asset type, **same site/province**, (b) same asset type, comparable market, (c) same or similar investor entering this market in an adjacent sector. Capture structuring constraints met, decision-to-operation timeline, realized returns or reasons for underperformance.",
  "- Keep the search keyed to the exact site from Step 1; national averages are context, not substitutes. When sources conflict (e.g. occupancy figures differing by 20+ points), report the range with each source and explain the likely cause (different stock definitions, quarters, methodology) rather than silently picking one.",
  "- Treat \"why comparables failed or underperformed\" as a direct list of candidate risks for Step 4.",
  "",
  "### 3. Map business-model / deal-structure options",
  "Before modeling, identify how the opportunity could be structured and which structure is standard in this specific market — this often changes the risk profile more than any single market variable. Typical axes (adapt to the asset class):",
  "- **Development mode**: speculative build then lease-up vs. pre-committed (build-to-suit / offtake-backed) vs. acquire existing.",
  "- **Operating role**: passive owner (net lease) vs. owner-operator (revenue from services, carrying operating risk) vs. operator leasing someone else's asset. For each structure, check **which party bears the dominant operating cost** (utilities, fuel, labor) and its escalation — a structure that fixes revenue (long lease) but leaves the owner carrying a rising dominant cost can still fail; a pass-through variant is often the real alternative to test.",
  "- **Capital structure**: sole ownership vs. JV with a local/strategic partner vs. sale-and-leaseback.",
  "",
  "For each option, research what local players actually use (named projects in the target market), the preconditions (minimum committed size, lease length, partner type), and which Step-4 risks it shifts or removes. Carry the realistic options into the model (Step 6) as distinct tracks or as a documented adjustment to scenario ranges. General, non-site background on business models belongs in a separate reference doc (see \"When to Use\").",
  "",
  "### 4. Decompose into risk categories and verify what's material",
  "Structure the risk exposure across categories, then use Step-2/3 findings plus **a targeted search per category** to decide what is material. Starting checklist (adapt freely):",
  "- **Revenue/pricing mechanism**: indexed, regulated, or market-priced? Produces a finding only when revenue settles against a named index or regulated rate — then check whether that benchmark tracks what the business actually realizes or pays in its real market. If revenue is plain market pricing, record one line \"not applicable — no indexed/regulated mechanism\" and move on.",
  "- **Input-cost / commodity exposure**: each major cost input — is it priced against a benchmark or currency that diverges from the entity's real exposure, and for the input that dominates the cost structure, is its *unit price trend* structural (sustained multi-year escalation) rather than noise? A one-time stress multiplier understates a sustained trend.",
  "- **FX / macro**: convertibility and repatriation, local rates, inflation differential, and **currency match between debt service and revenue**.",
  "- **Regulatory/policy**: entry/ownership limits, permitting timelines and delay precedent, land-use/siting law, sector regulation, and — always search this — any history of retroactive rule or incentive changes (tax holidays withdrawn, tariffs reset, contracts restructured).",
  "- **Competitive/market structure**: active and entering players, incumbent advantage, demand concentration, upcoming supply pipeline vs. absorption.",
  "- **Financing/counterparty**: lending precedent and terms for this asset class and market, partner reliability, bonding/guarantee requirements.",
  "- **Operational/execution & infrastructure**: build-out delay precedent, and reliability of whatever the asset cannot run without (power, water, transport, connectivity) — search the actual incident history at the site, not the infrastructure's reputation.",
  "",
  "**Mandatory verification before any \"not material\" verdict**: run at least one targeted search for a disqualifying incident or track record specific to this asset type, site, and dependency (pattern: \"`<site>` `<dependency>` outage/shortage `<recent years>`\", \"`<country>` `<asset class>` incentive withdrawn / regulation changed\"). A null result after a real search is a valid \"not material\"; no search is not. Watch especially the categories the user's framing doesn't mention — they are the ones that go unsearched by default.",
  "",
  "Record for every category: verdict, the search(es) run, and the evidence. The **1-3 most material** categories become the scenario drivers in Step 6.",
  "",
  "### 5. Parallel-research the material factors",
  "Dispatch parallel research (forks, or fresh subagents if the user wants independence) on the material categories only — depth goes where materiality is. **Brief each track with the exact site from Step 1** so results stay location-specific. Typical tracks: demand/rents/competition, regulation/tax/FX, financing/partners, the dominant cost input or infrastructure dependency.",
  "",
  "### 6. Build the scenario financial model (Excel)",
  "Follow the `xlsx` skill conventions (blue = hardcoded input, yellow fill = user-editable assumption, source/assumption note beside every input, live formulas only).",
  "- **Assumptions sheet**: deal terms (from the document, or benchmark-estimated economics clearly flagged as estimates), CAPEX/OPEX per variant and per business-model track, financing, WACC, tax (use the *current* statutory treatment as Base; model incentives only if eligibility is verified).",
  "- **Scenario sheet**: Downside / Base / Upside **only for the factors Step 4 verified as material**. If a settlement benchmark diverges from real cost exposure, model the two as independent drivers so the gap reaches EBITDA. Otherwise model what was actually found (utilization, cost-input escalation, debt/revenue currency mismatch, counterparty concentration, etc.).",
  "- **Cash-flow sheet**: per variant × scenario, Year0..YearN, with the material drivers flowing into revenue/cost.",
  "- **Results sheet**: Project/Equity NPV and IRR per track, plus a chart.",
  "- **Breakeven & sensitivity (required)**: for the Base case of each variant, compute (a) the breakeven value of the top driver(s) needed to reach WACC / the equity hurdle (e.g. required rent, utilization, or price), and (b) a one-at-a-time sensitivity ranking (tornado-style table: IRR at low/high of each driver). This tells the user *which* assumption the decision really hinges on. Always include the breakeven of the **least reliable input** (often CAPEX when it is a benchmark estimate) so the recommendation can be stated as a verifiable gate (\"go only if the EPC quote is ≤ X\").",
  "",
  "**Modeling checks (do all before presenting numbers):**",
  "- **Units**: confirm every benchmark's unit before converting (per m² vs. per m³, per pallet vs. per m², monthly vs. annual, gross vs. net of utilities). A volume-based cost quote read as area-based silently inflates CAPEX several-fold.",
  "- **Periods**: the analysis/hold period is not the depreciation life or the loan tenor. Use realistic depreciation and amortization periods, and at the end of the hold period add an **exit value** (stabilized income ÷ exit cap rate, or multiple) and deduct the outstanding debt in equity cash flow. Fully amortizing within a short hold period fabricates losses.",
  "- **IRR errors**: wrap every `IRR()` as `IFERROR(IRR(range),\"n/a (persistent loss)\")` (use the report language for the label) — cash flows that never change sign have no IRR.",
  "- **Magnitude sanity**: CAPEX vs. revenue multiple and implied yield should be plausible for the asset class; leverage on a tiny CAPEX produces absurd equity IRRs. Ratio-type risk formulas must use *relative change from the deal-time baseline*, not an absolute ratio between differently scaled benchmarks.",
  "- **Cached values**: openpyxl leaves formula caches empty. If LibreOffice (`soffice`) is unavailable (check `which soffice` first; common on native Windows), replicate the formulas in plain Python and inject cached `<v>` values into the sheet XML (regex on `<c r=\"REF\"...><f>…</f>(<v>…</v>)?</c>`, numeric or `t=\"str\"` for the IFERROR text), then re-zip. Verify by reloading with `data_only=True` that summary cells are non-empty. Using this fallback is not equivalent to a LibreOffice recalculation: the `data_only=True` check shows the cells are populated, not that the arithmetic is right. When you use the fallback, state in the report that cached values came from the fallback and which figures were not independently recalculated.",
  "- Keep the build script next to the deliverable so the model is reproducible, and have it export the headline results (per-track NPV/IRR, breakeven, sensitivity) to a small JSON file that the report builder reads — then every number in the report body, tables, and conclusion comes from one source and cannot drift after a model change.",
  "",
  "### 7. Write the full feasibility report (Word)",
  "Follow the `docx` skill conventions. A complete report, not a digest — every finding from Steps 1-5 with real figures and cited sources. Structure:",
  "1. Executive summary (decision, headline numbers, dominant risk)",
  "2. Opportunity definition (site, variants, decision)",
  "3. Comparable-case analysis (table + narrative; conflicting data shown as ranges with sources)",
  "4. **Risk-category structuring**: one line per category with verdict and supporting search, plus a highlighted callout for the 1-3 dominant factors, written in this case's own terms",
  "5. Business-model / deal-structure comparison (local precedents, preconditions, risk shifted)",
  "6. Detailed sections for each material risk",
  "7. Financial model: method, scenario assumptions, results, **breakeven and sensitivity**",
  "8. **Conclusion** restating the scenario numbers explicitly, tied to the comparables and the dominant risk",
  "9. **Recommendation with decision gates**: go / conditional go / no-go per variant, the conditions that must be met before committing capital (e.g. anchor contract signed, incentive eligibility confirmed, utility backup secured), and kill criteria that would reverse the decision",
  "10. Sources",
  "",
  "Remove any section the user says to exclude; don't keep it as a \"for reference\" aside. Apply the isolation rule — no content from other engagements.",
  "",
  "### 8. Iterate on feedback",
  "When the user flags a number, section, or omission, fix the structural cause (unit error, period conflation, unverified \"not material\" verdict, wrong site, missing variant), re-run the affected research or model, re-verify by independent computation, and update every place the number appears (model, report body, tables, conclusion). If the flaw came from this skill's own guidance, fix the skill too.",
  "",
  "## Output Format",
  "",
  "- **Site-specific**: one Excel model (live formulas + correct cached values; variants × scenarios; breakeven and sensitivity) and one full Word report with the numbers in its conclusion and an explicit gated recommendation. Store under `deliverables/reports/<opportunity-slug>/` with the build scripts.",
  "- **Optional general reference** (only if requested): a separate document on non-site-specific patterns.",
  "- State plainly what remains unverified (e.g. \"could not render the docx/xlsx here — please open and confirm\"; \"CAPEX is a benchmark estimate, not a quote\").",
  "",
  "## Related Skills",
  "",
  "Use `research-analysis` and `industry-research-pack` for sourced research,",
  "`competitive-intelligence` for market structure, `financial-modeling` for the",
  "model, `evidence-ledger` for evidence records, and `consulting-report-writing`",
  "for the decision report.",
  "",
].join("\n");


describe("normalizeContentForParity", () => {
  test("drops frontmatter, strips LOCAL-PATCH markers and version/last_reviewed scalars, maps ## Output, collapses whitespace and blanks", () => {
    const withFrontmatter = [
      "---",
      "name: demo-skill",
      "version: 2.2.1",
      "last_reviewed: 2026-12-04",
      "---",
      "",
      "<!-- LOCAL-PATCH(upstream-request: U-20261204-001) -->",
      "",
      "## Context",
      "  Body   with\tinternal   whitespace  ",
      "",
      "## Output",
      "Final line",
    ].join("\n");
    expect(normalizeContentForParity(withFrontmatter)).toEqual([
      "## Context",
      "Body with internal whitespace",
      "## Output Format",
      "Final line",
    ]);

    // Bookkeeping scalar lines are stripped even without surrounding frontmatter
    // delimiters; blank lines and marker lines drop out.
    const bare = [
      "version: 9.9.9",
      "last_reviewed: 2026-01-01",
      "<!-- LOCAL-PATCH(upstream-request: U-20261204-001) -->",
      "  ## Output  ",
      "Body   line",
      "",
      "   ",
    ].join("\n");
    expect(normalizeContentForParity(bare)).toEqual(["## Output Format", "Body line"]);
  });

  test("preserves body content from the real project source", () => {
    const lines = normalizeContentForParity(PROJECT_SOURCE);
    expect(lines).toHaveLength(78);
    expect(lines).toContain("### 8. Iterate on feedback");
    expect(lines).toContain("## Output Format"); // project source has ## Output -> mapped
    expect(lines.some((l) => l.startsWith("version:"))).toBe(false);
    expect(lines.some((l) => l.startsWith("last_reviewed:"))).toBe(false);
    expect(lines.some((l) => l.includes("LOCAL-PATCH"))).toBe(false);
  });
});

describe("semver helpers", () => {
  test("parseSemver / compareSemver order X.Y.Z tuples", () => {
    expect(parseSemver("2.2.1")).toEqual([2, 2, 1]);
    expect(parseSemver("v2.2.1")).toEqual([2, 2, 1]);
    expect(parseSemver("not-a-version")).toBeNull();
    expect(compareSemver("2.2.2", "2.2.1")).toBeGreaterThan(0);
    expect(compareSemver("1.0.0", "2.2.1")).toBeLessThan(0);
    expect(compareSemver("2.2.1", "2.2.1")).toBe(0);
  });

  test("frontmatterVersion reads the version scalar from frontmatter", () => {
    expect(frontmatterVersion(PROJECT_SOURCE)).toBe("2.2.1");
    expect(frontmatterVersion(BAD_V1_COPY)).toBe("1.0.0");
    expect(frontmatterVersion(GOOD_V222_COPY)).toBe("2.2.2");
    expect(frontmatterVersion("## Context\nno frontmatter")).toBeNull();
  });
});

describe("projectLineCoverage", () => {
  test("bad v1.0.0 copy covers only 3/78 project lines (ratio ~0.038)", () => {
    const cov = projectLineCoverage(PROJECT_SOURCE, BAD_V1_COPY);
    expect(cov.total).toBe(78);
    expect(cov.covered).toBe(3);
    expect(cov.ratio).toBeCloseTo(0.038, 3);
    expect(cov.ratio).toBeLessThan(PARITY_MIN_PROJECT_LINE_COVERAGE);
  });

  test("good v2.2.2 copy covers 77/78 project lines (ratio ~0.987)", () => {
    const cov = projectLineCoverage(PROJECT_SOURCE, GOOD_V222_COPY);
    expect(cov.total).toBe(78);
    expect(cov.covered).toBe(77);
    expect(cov.ratio).toBeCloseTo(0.987, 3);
    expect(cov.ratio).toBeGreaterThanOrEqual(PARITY_MIN_PROJECT_LINE_COVERAGE);
  });
});

describe("evaluateDeliveryParity", () => {
  test("bad v1.0.0 copy vs project v2.2.1 -> version-behind + content-diverged", () => {
    const findings = evaluateDeliveryParity({
      path: "skills/investment-feasibility-review/SKILL.md",
      projectText: PROJECT_SOURCE,
      templateText: BAD_V1_COPY,
    });
    expect(findings.map((f) => f.code)).toEqual(["version-behind", "content-diverged"]);
    const [vb, cd] = findings;
    expect(vb.path).toBe("skills/investment-feasibility-review/SKILL.md");
    expect(vb.detail).toContain("1.0.0");
    expect(vb.detail).toContain("2.2.1");
    expect(cd.detail).toContain("0.038");
    expect(cd.detail).toContain("3/78");
  });

  test("good v2.2.2 copy vs project v2.2.1 -> zero findings", () => {
    const findings = evaluateDeliveryParity({
      path: "skills/investment-feasibility-review/SKILL.md",
      projectText: PROJECT_SOURCE,
      templateText: GOOD_V222_COPY,
    });
    expect(findings).toEqual([]);
  });

  test("template-only canonical section addition (## Related Skills) is tolerated", () => {
    const withCanonicalSection = [
      PROJECT_SOURCE.replace("version: 2.2.1", "version: 2.2.2").replace("last_reviewed: 2026-12-04", "last_reviewed: 2026-12-15"),
      "",
      "## Related Skills",
      "",
      "Use research-analysis and industry-research-pack for sourced research.",
      "",
    ].join("\n");
    const findings = evaluateDeliveryParity({
      path: "skills/investment-feasibility-review/SKILL.md",
      projectText: PROJECT_SOURCE,
      templateText: withCanonicalSection,
    });
    expect(findings).toEqual([]);
  });

  test("identical content with template version behind project -> only version-behind", () => {
    const olderCopy = PROJECT_SOURCE.replace("version: 2.2.1", "version: 2.1.0");
    const findings = evaluateDeliveryParity({
      path: "skills/investment-feasibility-review/SKILL.md",
      projectText: PROJECT_SOURCE,
      templateText: olderCopy,
    });
    expect(findings.map((f) => f.code)).toEqual(["version-behind"]);
  });

  test("missing template copy -> not-delivered", () => {
    for (const templateText of [null, undefined]) {
      const findings = evaluateDeliveryParity({
        path: "skills/investment-feasibility-review/SKILL.md",
        projectText: PROJECT_SOURCE,
        templateText,
      });
      expect(findings).toHaveLength(1);
      expect(findings[0].code).toBe("not-delivered");
      expect(findings[0].detail).toContain("2.2.1");
    }
  });
});

describe("isParityScopePath", () => {
  test("in-scope: skill and agent markdown definitions", () => {
    expect(isParityScopePath("skills/investment-feasibility-review/SKILL.md")).toBe(true);
    expect(isParityScopePath("skills/x/sub/notes.md")).toBe(true);
    expect(isParityScopePath("agents/pm.md")).toBe(true);
    expect(isParityScopePath("agents/sub/analyst.md")).toBe(true);
    expect(isParityScopePath("skills\\x\\SKILL.md")).toBe(true);
  });

  test("out of scope: registries/indexes, scripts, config, traversal", () => {
    expect(isParityScopePath("skills/SKILLS.md")).toBe(false);
    expect(isParityScopePath("skills/x/SKILLS.md")).toBe(false);
    expect(isParityScopePath("skills/README.md")).toBe(false);
    expect(isParityScopePath("skills/x/notes.txt")).toBe(false);
    expect(isParityScopePath("scripts/ticket.ts")).toBe(false);
    expect(isParityScopePath("variant.json")).toBe(false);
    expect(isParityScopePath("docs/context.md")).toBe(false);
    expect(isParityScopePath("../skills/x/SKILL.md")).toBe(false);
    expect(isParityScopePath("/skills/x/SKILL.md")).toBe(false);
    expect(isParityScopePath("")).toBe(false);
  });
});
