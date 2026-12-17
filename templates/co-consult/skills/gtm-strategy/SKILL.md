---
name: gtm-strategy
scope: co-consult
description: >
  Guides the Strategy Analyst through building a go-to-market strategy for a
  B2B product, B2B service, B2C product, or B2C service. Covers ideal customer
  profile and segment prioritization, value proposition and positioning,
  pricing and packaging, channel and sales-motion selection, launch plan, and
  GTM metrics (CAC, LTV, conversion, pipeline). Consumes the outputs of
  competitive-intelligence, investment-feasibility-review, financial-modeling,
  and service-design instead of repeating them. Korea is the default
  geography; overseas countries are supported.
  Use when: a client asks how to take an offering to market, who to target
  first, how to price it, or which channel to use.
version: 1.0.0
last_reviewed: 2026-12-17
status: active
owner: strategy-analyst
prerequisites: none
relates_to:
  - skill: competitive-intelligence
    type: follows
  - skill: investment-feasibility-review
    type: follows
  - skill: financial-modeling
    type: composes_with
  - skill: service-design
    type: composes_with
  - skill: research-analysis
    type: composes_with
  - skill: mece-logic-auditor
    type: composes_with
  - skill: insight-synthesis
    type: enables
  - skill: narrative-framework
    type: enables
  - skill: executive-presentation
    type: enables
metadata:
  type: domain
  triggers:
    - go-to-market strategy
    - GTM strategy
    - GTM plan
    - ideal customer profile
    - ICP definition
    - positioning statement
    - pricing and packaging
    - sales motion selection
    - launch plan
    - CAC LTV targets
---

## Context

This skill builds an evidence-backed go-to-market (GTM) strategy for one offering. The offering falls into one of four cells: B2B product, B2B service, B2C product, or B2C service. Each cell has its own playbook.

The skill answers six decisions that no other skill owns:

1. Ideal customer profile (ICP) and segment priority.
2. Value proposition and positioning.
3. Pricing and packaging.
4. Channel and sales motion.
5. Launch plan.
6. GTM metrics (CAC, LTV, conversion, pipeline).

The skill reuses upstream work. It reads the output of `competitive-intelligence`, `investment-feasibility-review`, `financial-modeling`, and `service-design` first. It does not repeat their methods.

Korea (`KR`) is the default geography. Overseas countries are supported. Each country needs its own country brief and its own pass.

Reference files in this skill folder:

| File | Use |
|------|-----|
| `references/cell-b2b-product.md` | Playbook for the B2B product cell. |
| `references/cell-b2b-service.md` | Playbook for the B2B service cell. |
| `references/cell-b2c-product.md` | Playbook for the B2C product cell. |
| `references/cell-b2c-service.md` | Playbook for the B2C service cell. |
| `references/report-outline.md` | Report outline, GTM Brief fields, and per-section checklist. |

## When to Use This Skill

Use this skill when the client asks how to take an offering to market.

- "Who should we target first?"
- "How should we price and package this?"
- "Which channel or sales motion fits?"
- "What is the launch plan, and which metrics prove it works?"

Use another skill when the question is different.

| Question | Use instead |
|----------|-------------|
| How big is the market? Who are the competitors? | `competitive-intelligence` |
| Should the client enter or invest at all? | `investment-feasibility-review` |
| What are the NPV, IRR, or payback of the plan? | `financial-modeling` |
| How does the service experience work end to end? | `service-design` |
| How should the story or the slides look? | `narrative-framework`, `executive-presentation` |

---

## Rules That Apply to Every Stage

1. Read the upstream skill output first. Run the upstream skill only when its output is missing or stale.
2. Do not redo upstream work inside this skill. See the boundary table.
3. Cite every source and grade every figure. See the evidence rules.
4. Compute every reported number with executed code. See the evidence rules.
5. A stage may loop back once when a later stage exposes a wrong assumption. Record each loop in the assumptions register.
6. Write the report in Korean by default. Keep this skill file in English.

---

## Choose the Cells

### The two questions

Ask two questions at stage G0.

1. Who pays? An organization (B2B) or an individual or household (B2C).
2. What is sold? A good the customer owns or licenses (product), or an activity performed by people or a managed process (service).

### The 2x2 matrix

The matrix shows how the four cells differ. Every range below is a heuristic. Calibrate each one with cited evidence for the engagement. Mark an uncalibrated range "approximate".

| Dimension | B2B product | B2B service | B2C product | B2C service |
|-----------|-------------|-------------|-------------|-------------|
| **Buyer structure** | Buying group: economic buyer, champion, end user, technical evaluator, procurement, legal, security. The decision is made at account level. | Sponsor plus committee. The buyer chooses named people and a firm. Procurement uses panels, RFPs, or framework agreements. Supply is capacity-limited by staff. | One person or one household. Influencers include family, reviewers, and creators. Payer and user are usually the same. | One person, sometimes a family. Trust, convenience, and location drive the choice. In a two-sided marketplace, the supply side is a second customer. |
| **Sales cycle** | Long and staged: lead, qualification, evaluation or pilot, procurement, contract. Length rises with contract value and integration depth. | Shaped by referral and RFP timing. Stages: scoping, proposal, statement-of-work negotiation. Repeat work inside an account is faster than new-logo work. | Minutes to days for low-risk items. Days to weeks for high-consideration items such as durables. | Minutes for a low-risk booking or trial. Weeks for a high-trust service such as health, finance, or education. |
| **Channel** | Direct and inside sales, account-based marketing, resellers, partners, marketplaces, events. Product-led trial for low contract value. | Referrals, partner alliances, thought leadership, RFP response, account management, vendor panels. | Direct-to-consumer site, marketplaces, retail and offline, social commerce, creators, performance ads, subscription. | App stores, search and local discovery, word-of-mouth and referral, affiliates, offline presence, free trial or freemium. |
| **Pricing model** | List price plus negotiated discount. Seats, usage, or platform tiers. Annual or multi-year terms. Total-cost-of-ownership framing. | Time and materials, fixed fee, retainer, or outcome-based fee. Rate card tied to utilization and margin. Paid discovery as an entry offer. | List price, promotions, bundles, price anchoring, price points per channel. Margin after channel fees and returns. Minimum advertised price where relevant. | Subscription, pay-per-use, freemium, tiered plans, introductory offers. Churn sensitivity and capacity limits shape the price. |
| **Proof and trust needs** | Case studies, named references, security and compliance certifications, proof-of-concept results, ROI calculator, analyst validation. | Credentials, named team profiles, method description, client references, diagnostic or pilot, guarantees. Make the intangible offer tangible. | Ratings and reviews, user content, creator endorsement, sampling or trial, return policy, safety and quality certifications. | Reviews, first session or trial, guarantees, licenses and credentials, transparent policies, service experience (reuse the `service-design` journey). |
| **Key metrics** | Pipeline coverage, win rate, average contract value, sales-cycle length, CAC payback, net and gross revenue retention, expansion rate. | Qualified opportunities, proposal win rate, average engagement size, utilization, backlog in months, realization rate, repeat and referral share, client concentration. | CAC and return on ad spend, conversion rate, average order value, repeat-purchase rate, return rate, channel margin, sell-through, LTV. | Trial-to-paid conversion, activation, retention and churn, ARPU, CAC payback, NPS or CSAT, referral rate, capacity utilization. |

### Stage emphasis by cell

Every cell pass runs all stages. The emphasis differs by cell. The cell playbooks in `references/` expand each row.

| Stage | B2B product | B2B service | B2C product | B2C service |
|-------|-------------|-------------|-------------|-------------|
| G1 Segmentation | Account tiers, trigger events, buying-group roles | Industry and problem segments, existing-client expansion | Personas, occasions, jobs-to-be-done | Personas, usage frequency, local or digital reach |
| G2 Positioning | Business outcome and risk reduction | Credibility and method differentiation | Benefit, identity, and price-value | Convenience, trust, and outcome |
| G3 Pricing | Value metric, tiers, discount guardrails | Fee model, rate card, utilization floor | Price ladder, promotion rules, channel margin | Plan design, intro offer, churn guard |
| G4 Channel | Sales-led vs product-led vs partner | Referral and alliance engine, RFP discipline | DTC vs marketplace vs retail, creator mix | Discovery, trial, referral loops |
| G5 Launch | Account-based launch, sales enablement | Credential assets, pilot clients, capacity ramp | Seeding, review collection, retail sell-in | Waitlist or pilot area, onboarding readiness |
| G6 Metrics | Pipeline and retention set | Pipeline, utilization, realization set | Acquisition, repeat, and margin set | Activation, retention, capacity set |

### The hybrid rule

A hybrid offering gets a full pass (G0 to G8) for each cell it materially spans.

A cell materially spans an offering when it passes any one of three tests.

1. The cell has its own paying customer.
2. The cell has its own revenue stream.
3. The cell has its own channel.

Apply these rules.

- A cell that passes none of the tests is a supporting feature. Describe it inside another cell's pass. Do not give it a pass.
- B2B2C always gets two passes. Run B2B for the channel partner. Run B2C for the end user.
- If more than two cells apply, stop. Ask the PM to confirm the scope before G1 starts.
- Record the cell list and a scope statement for each cell in the GTM Brief at G0.
- After all cell passes finish, run the cross-cell coherence check in G8.
- For a two-sided marketplace, apply the three tests to the supply side. Record the result and a one-sentence rationale.

---

## Choose the Countries

Korea (`KR`) is the default geography. Overseas countries are supported.

### Rules

- The G0 geography field defaults to `KR`. Replace it or add one or more other countries when the client brief requires it.
- Write one country brief per country in the GTM Brief. Keep each brief short. List the market facts and the country-dependent items from the country checklist. Give each item a source and an evidence grade.
- For `KR`, start from `docs/countries/KR.md`. The profile is advisory. Verify its content before relying on it.
- For an overseas country, no profile exists in this repo. Build the country brief from per-country official statistics and web research. Mark each gap "unverified".
- Do not create `docs/countries/<CODE>.md` files inside this skill. Profile authoring follows `docs/country-profiles.md`.
- Do not give legal advice. Flag each regulatory finding as an item to verify with a qualified local adviser.

### Pass sizing and cap

One pass is one cell in one country. Passes = cells x countries.

| Case | Passes |
|------|--------|
| Two cells in one country | 2 |
| One cell in three countries | 3 |
| Two cells in three countries | 6 |

G0 runs once per engagement. G8 runs once per engagement.

| Condition | Action |
|-----------|--------|
| More than two cells apply | Stop. Ask the PM to confirm the scope before G1. |
| Passes exceed four | Stop. Ask the PM to confirm the scope before G1. |
| Passes are four or fewer | Proceed. |

Offer the PM these options when a cap is exceeded: reduce cells or countries, split into phases (first wave and second wave), or approve the full scope with a larger execution plan.

### Reuse between countries

A later country pass starts from the first country pass for the same cell. Record only what differs by country. Give evidence for each difference. The effort saving is unverified.

### Country checklist

Run this checklist in every country pass. Mark each item "verified" with a source, or "unverified".

| Stage | What changes by country |
|-------|-------------------------|
| G1 Segmentation | Population and household structure. Business size classes and industry codes. Data availability and privacy limits on customer research. Language and cultural segments. |
| G2 Positioning | Language and localisation of claims and names. Cultural fit of the message. Local competitors and substitutes. Rules on comparative claims. |
| G3 Pricing | Currency and exchange-rate exposure. Tax treatment (sales tax or VAT, withholding). Payment methods and local price points. Price transparency and consumer-protection rules. Import duties for goods. |
| G4 Channel | Channel structure (retail, marketplaces, distributors, platforms). Payment methods and checkout norms. Logistics, returns, and customs. Partner and reseller law. Data-residency rules for digital products. |
| G5 Launch | Advertising rules and platform policies. Product certification and labeling. Licensing for regulated services. Local calendar, holidays, and seasonality. Local-language support and enablement. |
| G6 Metrics | Currency for CAC, LTV, and revenue (state the conversion source and date). Data-privacy limits on tracking. Local benchmark availability. |
| G7 Risks and gates | Regulatory and certification risk. Consumer-protection and contract law. Currency and payment risk. Political and trade risk. Data-protection exposure. |

---

## Execution Steps

The workflow has nine stages. G0 runs once per engagement. G1 to G7 run once per pass. G8 runs once per engagement.

A single-cell, single-country engagement runs each stage once. A hybrid engagement runs one pass per cell. A multi-country engagement runs one pass per country.

Run the stages in order.

### G0. Intake, cell list, and country list

| Item | Content |
|------|---------|
| **Inputs** | Client brief. Offering description. Geography (default `KR`; set one or more other countries when needed). Time horizon. Constraints (budget, capacity, regulation). Upstream outputs, if any: `competitive-intelligence` report, `investment-feasibility-review` verdict, `financial-modeling` business case. |
| **Outputs** | GTM Brief. It contains: the list of cells with a scope statement for each cell (offering part, customer, revenue stream, channel); the test each cell passed (own customer, own revenue stream, or own channel); the list of countries with one country brief per country; the pass count (cells x countries); objective; constraints; reuse inventory (each upstream input marked present, absent, or stale); assumptions register v0. |
| **Validation** | Each listed cell passes at least one of the three tests and has a one-sentence rationale. The scope statements do not overlap. If more than two cells apply, or the pass count exceeds four, stop and ask the PM to confirm the scope. The geography is set explicitly: `KR` by default, or the listed countries. Each country brief has a source and an evidence grade per item. An overseas gap carries the unverified marker. Each upstream input has a status and a date. If the market size is missing, route to `competitive-intelligence`. If the go/no-go is missing and the entry decision is open, route to `investment-feasibility-review`. Do not continue past G0 until both routes are resolved or waived by the PM. |

### G1. Segmentation, ICP, and target selection

| Item | Content |
|------|---------|
| **Inputs** | GTM Brief. Market size and competitor set from `competitive-intelligence`. Customer evidence (interviews, surveys, client first-party data). Country data from the evidence rules. Country checklist row G1. |
| **Outputs** | Segment long list. Scoring matrix (attractiveness versus ability to win, with stated weights). Beachhead segment. ICP (B2B cells) or core persona (B2C cells). Exclusion list with reasons. |
| **Validation** | The segments pass `mece-logic-auditor`. The weights are stated and justified. The beachhead size comes from the upstream market sizing. Do not recompute it. Each scoring criterion has at least one evidence item or a visible assumption tag. |

### G2. Value proposition and positioning

| Item | Content |
|------|---------|
| **Inputs** | ICP or persona. Competitor profiles and the status-quo alternative. Customer problem evidence. Offering facts from the client. Country checklist row G2. |
| **Outputs** | Value proposition per segment. Positioning statement. Message hierarchy (one core message, three supporting messages). Claims-to-proof table. |
| **Validation** | Every claim has a proof item and an evidence grade. The positioning differs from the two strongest alternatives on at least one dimension the customer values. A claim without proof is tagged unverified. Hand the narrative form to `narrative-framework`. |

### G3. Pricing and packaging

| Item | Content |
|------|---------|
| **Inputs** | Value proposition. Competitor price points with dates. Willingness-to-pay evidence. Cost and margin assumptions from `financial-modeling`. Country checklist row G3. |
| **Outputs** | Pricing model for the cell. Value metric. Packaging table (tiers, bundles, or service packages). Price corridor (floor, target, ceiling). Discount or promotion guardrails. Price-test plan. |
| **Validation** | The floor is at or above the margin floor in the `financial-modeling` output. Willingness-to-pay evidence is labeled by source type. Competitor prices carry a date and a source. The price-corridor values come from executed code, not AI arithmetic. |

### G4. Channel and motion selection

| Item | Content |
|------|---------|
| **Inputs** | Beachhead segment. Positioning. Price corridor. Client capacity (sales team, delivery staff, logistics). Channel cost data. Country checklist row G4. |
| **Outputs** | Channel map. Main motion with rationale. Funnel model with stage-conversion assumptions. Capacity requirements. Partner or platform shortlist. |
| **Validation** | Each main channel has a CAC range and a capacity check. The plan names at most three main channels for the beachhead. Channel-to-segment fit is stated in one sentence per channel. CAC ranges tie to the G3 price and the G6 targets. |

### G5. Demand generation and launch plan

| Item | Content |
|------|---------|
| **Inputs** | Channel map. Positioning and messages. Budget envelope. The GTM timeline from `competitive-intelligence`, if it exists. Launch readiness data. Country checklist row G5. |
| **Outputs** | Launch plan in three phases: pre-launch, launch, post-launch. Milestones with owner, date, and dependency. Enablement needs (sales, partner, support). Budget by phase. Readiness checklist. |
| **Validation** | The plan refines the upstream GTM timeline and does not contradict it. List each contradiction with a reason. Every milestone has an owner, a date, and a dependency. The budget reconciles with the `financial-modeling` cost lines. Hand execution tracking to `project-delivery`. |

### G6. Metrics, funnel economics, and experiments

| Item | Content |
|------|---------|
| **Inputs** | Funnel model. Price corridor. Unit-economics assumptions from `financial-modeling`. Cell metric set (see the 2x2 matrix and the cell playbook). Country checklist row G6. |
| **Outputs** | Metric dictionary (name, formula, source, owner, cadence). Targets with baseline and range. Funnel economics: CAC, LTV, payback, conversion, and pipeline coverage as relevant to the cell. Experiment backlog (hypothesis, metric, threshold, duration, scale or stop rule). Dashboard specification (a list of views, not a built dashboard). |
| **Validation** | Every metric has a formula, a data source, an owner, and a cadence. All computed values come from executed code. LTV, CAC, and payback are consistent with the `financial-modeling` assumptions. Each target is labeled "benchmark" with a source, or "hypothesis". |

### G7. Risks, assumptions, and decision gates

| Item | Content |
|------|---------|
| **Inputs** | Assumptions register from G0 to G6. Risk inputs from `investment-feasibility-review`, if it exists. Experiment backlog. Country checklist row G7. |
| **Outputs** | Final assumptions register (confidence, test, owner). Risk register (market, segment, pricing, channel, regulatory, operational). Leading indicators. Pivot and stop criteria. Stage gates for scale-up. |
| **Validation** | Each key assumption links to evidence or to a G6 experiment. Each risk has a trigger and a mitigation. Gate criteria are numeric or observable. Reuse the go/no-go convention of `investment-feasibility-review`. Do not reopen the entry decision here. |

### G8. Synthesis, coherence check, and handoff

| Item | Content |
|------|---------|
| **Inputs** | All stage outputs of every pass (cell x country). The G0 cell list, scope statements, and country briefs. |
| **Outputs** | The GTM strategy report (see `references/report-outline.md`). One coherence matrix per pass. For a hybrid engagement: the cross-cell coherence check. For a multi-country engagement: the cross-country check. The integration section. Handoff note to `communications-lead` and, when needed, a PM cross-validation request. |
| **Validation** | Each pass's coherence matrix passes: segment, message, price, channel, and metric agree with each other (for example, the price supports the CAC that the channel implies). For a hybrid engagement, the cross-cell check also passes. For a multi-country engagement, the cross-country check also passes. The report outline passes `mece-logic-auditor`. Every number is cited or flagged. A multi-analysis engagement passes through `insight-synthesis`. The report passes Phase 1.5 cross-validation before it enters synthesis. |

#### Cross-cell coherence check (hybrid engagements only)

Run this check when two cells apply. Each item has its own validation.

| # | Item | What to check | Validation |
|---|------|---------------|------------|
| 1 | Pricing conflicts and bundling | Prices of the cells do not undercut or contradict each other. Bundle prices are defined. | A price table lists every cell price and every bundle. No bundle price is below the sum of its cost floors from `financial-modeling`. Each conflict has a decision. |
| 2 | Channel conflicts | The cells do not compete for the same partner, shelf, or sales account. | A channel-by-cell table lists each shared channel. Each shared channel has a rule for who owns the customer relationship. |
| 3 | Message consistency | Claims in one cell do not contradict claims in another. One brand voice holds across cells. | Compare the claims-to-proof tables side by side. Fix or justify each contradiction. |
| 4 | Cannibalisation | One cell does not take revenue from another without a net gain. | Each cell pair has a named cannibalisation risk with a direction and a size range. Sizes come from executed code or carry the label "approximate". |
| 5 | Shared capacity and resources | The cells do not double-book the same people, budget, or systems. Give service delivery capacity explicit treatment. | A capacity table sums the demand of all cells per shared resource. Check delivery staff demand (service cells) against supply. Each shortfall has a mitigation or a launch constraint. |
| 6 | Sequencing of launches | The launch order of the cells is stated and justified. | One timeline shows all cell launches. Each dependency between cells is named. The order matches the capacity table from item 5. |
| 7 | One combined metrics set, no double counting | One metric dictionary covers all cells. A customer, order, or revenue unit counts once. | The combined dictionary names the owner cell of each shared metric. Revenue and customer counts reconcile to the `financial-modeling` totals. Executed code computes them. |

#### Cross-country coherence check (multi-country engagements only)

Run this check when two or more countries apply. Each item has its own validation.

| # | Item | What to check | Validation |
|---|------|---------------|------------|
| 1 | Price spread across countries | Price corridors differ only for stated reasons (tax, cost, willingness to pay). Cross-border price gaps do not invite arbitrage. | A table lists each country price in one reference currency, with the conversion source and date. Each gap has a reason. |
| 2 | Message and localisation | The core message holds across countries. Local changes are listed. | A table lists each localised claim and the reason. No claim breaks a local advertising rule that G5 recorded. |
| 3 | Shared capacity and sequencing | Countries do not double-book the same team or budget. The launch order is justified. | A capacity table sums demand across countries. One timeline shows all country launches with dependencies. |
| 4 | Combined metrics, no double counting | One metric dictionary covers all countries. Revenue and customers count once. | Show metrics per country and combined. State the currency conversion. Totals reconcile to `financial-modeling`. Executed code computes them. |

### Effort and execution-plan sizing

This estimate is approximate. Calibrate it per engagement.

- A single-cell, single-country engagement costs one pass plus G0 and G8.
- A hybrid or multi-country engagement costs about one pass per cell-country pair plus the integration work. The integration work is G0 once, the G8 cross-cell and cross-country checks, and the integration section.
- The integration work is smaller than a full pass. The exact ratio is unverified.
- Later country passes may cost less than the first pass, because they reuse it. The saving is unverified.

Ask the PM to size the execution plan as follows.

1. One `strategy-analyst` row for G0 (cell list, scope statements, country briefs).
2. One `strategy-analyst` row per pass (cell x country) for G1 to G7.
3. One final `strategy-analyst` row for the integration (G8 and the integration section).

If more than two cells apply, or the passes exceed four, the PM confirms the scope before row 2 starts.

Pass rows are independent after G0. The PM decides whether to run them in parallel. Read-only research can run in parallel. Report writing is write traffic and stays serial.

---

## Boundary Rules

Read the upstream output. Add only what the right column lists. Never do what the "Must not" column lists.

| Existing skill | Reuses (consumes) | Adds (new in `gtm-strategy`) | Must not |
|----------------|-------------------|------------------------------|----------|
| `competitive-intelligence` | TAM/SAM/SOM, competitor profiles, framework outputs, market-entry assessment, GTM timeline | ICP and segment prioritization, positioning against the competitor set, channel and motion choice, a launch plan that refines the GTM timeline | Recompute market size. Re-profile competitors. Re-run Five Forces or PESTEL. |
| `service-design` | Journey maps, touchpoint inventory, service blueprint, persona profiles (for B2B and B2C service cells) | Selling the service: trust proof, pricing and packaging, channel, launch, metrics | Redraw journeys or blueprints. Redesign touchpoints. |
| `investment-feasibility-review` | Go/no-go verdict, verified risk categories, decision-gate convention | GTM-specific assumptions, experiments, scale gates | Reopen the entry decision. Rebuild the scenario model. |
| `financial-modeling` | Unit economics, cost lines, margin floor, business case, scenario and sensitivity outputs | GTM metric definitions, CAC and LTV inputs, funnel economics, price corridor | Rebuild NPV, IRR, or payback models. Create a second source of financial truth. |
| `narrative-framework` | Story structures for messaging | Message hierarchy and claims-to-proof table as input to the narrative | Write the story or choose the story framework. |
| `executive-presentation` | Deck design, Pyramid structure | The report content that the deck summarizes | Design slides. |
| `insight-synthesis` | Integration step when several analyses exist | One more specialist analysis for the synthesis to integrate. The G8 cross-cell check integrates only the cell passes of this skill. | Integrate analyses from other skills. |
| `mece-logic-auditor` | Issue-tree and structure audit at G1 and G8 | Segment and report-outline structures to be audited | Define its own audit rules. |

### Other reused skills

| Skill | Use in this skill |
|-------|-------------------|
| `research-analysis` | Source evaluation and evidence gathering during G1 to G4. |
| `industry-research-pack` | Source-priority ladder and cross-validation rules when a research pack is needed. |
| `evidence-ledger` | Optional claim-to-source rows when a decision depends on a figure. |
| `company-intelligence` | Customer or partner profiles for B2B ICP work. |
| `consulting-report-writing` | Report quality floor at handoff. |
| `project-delivery` | Execution tracking of the launch plan after approval. |
| `k-kosis`, `k-ecos`, `k-krx`, `k-dart`, `k-opendata`, `k-law` | Default data and rule feeds when the geography is Korea. Not used for overseas countries. |

---

## Evidence Rules

### Citation

- Cite every source as `[Source: <URL or document name>, accessed <YYYY-MM-DD>]`.
- Prefer primary sources: official statistics, filings, client first-party data.
- Rank sources with the source-priority ladder of `industry-research-pack`.
- Verify that a source contains the claimed fact before citing it.

### Unverified items

- Mark each unverified claim as: `⚠️ Unverified: [claim]. Recommend manual verification at [source].`
- Mark each single-source figure "single source".
- Never write an unverified item as a settled fact.

### AI estimates and computation

- Label every AI estimate "approximate".
- Do not state an un-sourced "industry average". A benchmark needs a source and a date. Otherwise tag it unverified.
- Compute every reported number with executed code. This covers CAC, LTV, payback, conversion, the price corridor, and funnel math. Use `bun` or TypeScript scripts, or the `financial-modeling` outputs. The Computational Integrity Standards in `docs/context.md` apply.
- An AI order-of-magnitude check is allowed only when labeled "approximate".
- Do not hard-code model identifiers in this skill or in its reports.

### Evidence grades

Give every item in the Appendix A evidence table one grade.

| Grade | Meaning |
|-------|---------|
| A | Official statistics, filings, or client first-party data |
| B | Authoritative media or research bodies |
| C | Single-source or vendor-sourced claim |
| D | AI estimate (always "approximate") |

### Country data: Korean feeds and the overseas fallback

**Korea (default).** When the geography is Korea, the Korean public-data skills feed data by default. Use them for every Korean pass.

**Overseas.** The `k-*` skills cover Korean sources only. Do not use them for overseas data. Do not claim they cover overseas data. For each overseas country, follow these steps.

1. Use per-country official statistics first: the national statistics office, central bank, customs authority, and regulator publications.
2. Add web research from authoritative sources. Rank them with the source-priority ladder of `industry-research-pack`.
3. Give every item a source grade, a source, and an access date.
4. Where a source is missing or cannot be verified, use the unverified marker. Do not fill the gap with an AI estimate presented as fact. An AI estimate is grade D and "approximate".
5. Cross-check each key figure against a second source, or mark it "single source".

**Keys.** The Korean gateway skills need API keys in environment variables. When a key is missing, mark the input "unavailable". Fall back to a cited public report. Tag the fallback unverified.

| Skill | Feeds which stage | Use |
|-------|-------------------|-----|
| `k-kosis` | G1, G3, G4 | National statistics: population, price indices, other published tables. Use for segment-sizing inputs and price-level context. |
| `k-ecos` | G3, G6, G7 | Bank of Korea macro-financial series: rates, exchange rates, GDP. Use for demand-risk context and export-price sensitivity. |
| `k-krx` | G1, G3 | Exchange market data. Use for listed peer and customer market data (mostly B2B). |
| `k-dart` | G1, G2, G3 | Corporate disclosures and financial statements. Use for B2B ICP firmographics, peer margin and pricing context, and customer or partner health. |
| `k-opendata` | G1, G4 | The data.go.kr gateway, including Korea Customs Service trade statistics. Use for product export-market sizing and import-origin patterns. |
| `k-law` | G3, G5, G7 | Korean statutes, administrative rules, ordinances, and precedents. Use to identify consumer-protection, advertising, certification, and licensing rules. Flag each finding for verification. This is not legal advice. |

**Operating rule.** The `public-data-analyst` agent operates the gateway skills. It does not make domain judgements. When a data pull is needed, state the data need. The PM dispatches `public-data-analyst`. Interpret the result. Cite table IDs and retrieval dates.

---

## Output Destination

Do not hard-code output paths. Read the Output Destination Mapping in `docs/co-consult.context.md` (Domain Rule 6) before saving any file.

- The existing Strategy Analyst row for research findings applies. No new mapping row is needed.
- Use `gtm-strategy` as the `{report-type}` token in the naming convention of that row.
- Save supporting source material under the Strategy Analyst references row of the same table.
- Write the report in Korean with the `_ko.md` suffix, unless the client explicitly requests English (Domain Rule 7).
- Keep Korean terms consistent with `docs/terms-ko.json` (Domain Rule 10).
- Never publish directly. Hand the approved report to `communications-lead`.

---

## Output Format

| Output | Content | Source stage |
|--------|---------|--------------|
| GTM Brief | Cell list, scope statements, tests passed, country briefs, pass count, objective, constraints, reuse inventory, assumptions register v0 | G0 |
| Cell sections | One section per cell, one block per country: target market, value proposition, pricing, channels, launch plan, metrics, risks, coherence matrix | G1 to G8 |
| Integration section | Cross-cell items (hybrid), cross-country items (multi-country), combined metrics set | G8 |
| Open questions | Items the evidence could not settle | G8 |
| Appendix A | Evidence table: claim, source, date, grade, verification status | All |
| Appendix B | References | All |
| Handoff note | Message to `communications-lead` and any PM cross-validation request | G8 |

The full outline and the per-section checklist are in `references/report-outline.md`.

---

## Examples

All examples show structure only. They contain no market data. Every value in angle brackets is a placeholder to fill with a cited, dated, graded item.

### Example 1: Korea, one cell, one pass

Situation: a client sells workflow software to mid-size manufacturers. The client asks for a GTM plan.

| GTM Brief field | Content |
|-----------------|---------|
| Cells | B2B product. |
| Scope statement | Software licenses sold to manufacturing companies through the client's own sales team and resellers. |
| Test passed | Own paying customer: manufacturers. Own revenue stream: license fees. Own channel: direct and reseller sales. |
| Countries | `KR` (default). |
| Pass count | 1 cell x 1 country = 1. |
| Reuse inventory | `competitive-intelligence` report: present, dated `<date>`. `financial-modeling` business case: stale, refresh requested. `investment-feasibility-review` verdict: absent, entry decision closed by client. |
| Country brief (`KR`) | See the table below. |

| Item | Value | Source | Grade | Status |
|------|-------|--------|-------|--------|
| Manufacturer count by size class | `<value>` | `[Source: KOSIS table <ID>, accessed <date>]` | A | verified |
| Peer disclosure margins | `<value>` | `[Source: DART filing <ID>, accessed <date>]` | A | verified |
| Rules on comparative advertising | not yet found | not applicable | not applicable | ⚠️ Unverified: comparative-claim rules for software. Recommend manual verification at the National Law Information Center. |

### Example 2: Hybrid offering, one overseas country added

Situation: a client sells retail-planning software plus an implementation service to retail chains. The client wants to launch in Korea and in one overseas country.

| GTM Brief field | Content |
|-----------------|---------|
| Cells | B2B product (software). B2B service (implementation). |
| Tests passed | Software: own customer, own revenue stream (licenses), own channel (resellers). Service: own revenue stream (implementation fees). |
| Countries | `KR`, plus one overseas country `<CODE>`. |
| Pass count | 2 cells x 2 countries = 4. This equals the cap. Proceed. |
| Overseas country brief | Use official statistics of the country and web research. Give each item a source, an access date, and a grade. Mark each gap "unverified". Use no `k-*` skill for this country. |
| G8 | Run the cross-cell check (7 items) and the cross-country check (4 items). |

### Example 3: Cap exceeded

Situation: a client sells a platform to merchants. Consumers use the platform to buy. The client wants three countries.

- The offering is B2B2C. It gets two passes per country: B2B for merchants, B2C for consumers.
- Passes = 2 cells x 3 countries = 6.
- Six exceeds four. Stop before G1.
- Ask the PM to choose: reduce countries, split into two waves, or approve the full scope with a larger execution plan.

---

## Related Skills

- `competitive-intelligence`
- `investment-feasibility-review`
- `financial-modeling`
- `service-design`
- `research-analysis`
- `mece-logic-auditor`
- `insight-synthesis`
- `narrative-framework`
- `executive-presentation`
- `industry-research-pack`
- `evidence-ledger`
- `company-intelligence`
- `consulting-report-writing`
- `project-delivery`
- `k-kosis`
- `k-ecos`
- `k-krx`
- `k-dart`
- `k-opendata`
- `k-law`
