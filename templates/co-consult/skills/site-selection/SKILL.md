---
name: site-selection
scope: co-consult
lang: ko
lang_reason: proper-noun
description: >
  Guides the Strategy Analyst through selecting an optimal site or location
  for a factory, retail trade area, logistics hub, data center, power plant,
  industrial park, or a sales, purchasing, or service legal entity. Runs a
  funnel from country to region to park or district to parcel with knock-out
  gates, a weighted criteria matrix (infrastructure, talent, benefit programs,
  employment flexibility, and more), sensitivity analysis, and a shortlist of
  two or three sites handed to investment-feasibility-review. Korea is the
  default geography; overseas countries are handled per country. Consumes the
  outputs of competitive-intelligence, financial-modeling, and
  technical-feasibility instead of repeating them.
  Use when: a client asks where to build, open, or register something, which
  industrial park or region to choose, or which country to set up an entity in.
version: 1.0.0
last_reviewed: 2026-12-17
status: active
owner: strategy-analyst
prerequisites: none
relates_to:
  - skill: competitive-intelligence
    type: follows
  - skill: financial-modeling
    type: composes_with
  - skill: technical-feasibility
    type: composes_with
  - skill: mece-logic-auditor
    type: composes_with
  - skill: research-analysis
    type: composes_with
  - skill: industry-research-pack
    type: composes_with
  - skill: evidence-ledger
    type: composes_with
  - skill: company-intelligence
    type: composes_with
  - skill: investment-feasibility-review
    type: enables
  - skill: insight-synthesis
    type: enables
metadata:
  type: domain
  triggers:
    - site selection
    - location selection
    - factory location
    - data center siting
    - warehouse location
    - power plant siting
    - industrial park selection
    - entity location selection
    - 입지 선정
    - 입지 분석
    - 상권 분석
    - 산업단지 선정
    - 판매법인 설립 국가
---

## Context

This skill builds an evidence-backed shortlist of two or three sites for one placement decision. The client places one of seven things: a factory, a retail outlet in a trade area, a logistics node, a data center, a power plant, a position in an industrial park, or a sales, purchasing, or service legal entity.

The skill answers five decisions that no other skill owns:

1. Which candidate locations enter the long list, and why.
2. Which hard conditions (knock-outs) remove a location at once.
3. How infrastructure, talent, and benefit programs trade off against each other.
4. How stable the ranking is when the weights are uncertain.
5. Which two or three sites go into the feasibility review.

The skill runs one funnel with seven type modules. The funnel has six stages (S0 to S5). The criteria catalogue holds 76 criteria with stable IDs. Three criteria groups are mandatory and carry explicit per-type weights: infrastructure, talent, and benefit programs. Employment flexibility (`고용 유연성`, `TAL-07`) is a required criterion inside the talent group.

The skill reuses upstream work. It reads the output of `competitive-intelligence`, `financial-modeling`, `technical-feasibility`, and `investment-feasibility-review` first. It does not repeat their methods. See the boundary rules.

Korea (`KR`) is the default geography. Overseas countries are supported. One run covers at most three countries.

Reference files in this skill folder:

| File | Use |
|------|-----|
| `references/criteria-catalogue.md` | All 76 criteria: class per type, level, source, verification, anchors, gate rules. The `TAL-07` specification. |
| `references/module-factory.md` | Module for type F. |
| `references/module-retail.md` | Module for type R. |
| `references/module-logistics.md` | Module for type L. |
| `references/module-data-center.md` | Module for type D. |
| `references/module-power-plant.md` | Module for type P. |
| `references/module-industrial-park.md` | Module for type I. Also the park subroutine used by other types. |
| `references/module-legal-entity.md` | Module for type E. |
| `references/geography.md` | Korea verification routes and the overseas source-pack template. |
| `references/report-outline.md` | Report outline and per-section checklist. |

## When to Use This Skill

Use this skill when the client asks where to put something.

- "Where should we build the plant?"
- "Which industrial park or region should we choose?"
- "Which trade area and which unit should the store take?"
- "Where should the data center, warehouse, or power plant go?"
- "Which country and entity form should the sales company use?"

Use another skill when the question is different.

| Question | Use instead |
|----------|-------------|
| How big is the market? Who are the competitors? Which entry mode? | `competitive-intelligence` |
| Is the investment worth making? Go or no-go? | `investment-feasibility-review` |
| What are the NPV, IRR, or payback? | `financial-modeling` |
| Can the technical solution be implemented? | `technical-feasibility` |
| How many sites should the network have? | Out of scope in v1.0.0 |
| Where should a developer build a new park? | Out of scope in v1.0.0 (tenant, anchor, and relocation views only) |

The skill does not give legal advice, tax advice, or binding permit opinions. It collects and cites facts. Qualified counsel confirms them.

---

## Rules That Apply to Every Stage

1. Read the upstream skill output first. Run the upstream skill only when its output is missing or stale.
2. Do not redo upstream work inside this skill. See the boundary rules.
3. Cite every source and grade every score. See the evidence rules.
4. Compute every reported number with executed code. See the computation section.
5. A stage may loop back once when a later stage exposes a wrong assumption. Record each loop in the assumptions register.
6. Score each criterion once, at the level named in the catalogue. Lower levels inherit the score.
7. Write the report in Korean by default. Keep this skill file in English.
8. Read the `site_selection_terms` category in `docs/terms-ko.json` before drafting a Korean report (Domain Rule 10).

---

## Choose the Site Type

Pick the type at stage S0 with one question: what does the client need to place?

| If the client places... | Type | Code | Module |
|-------------------------|------|:----:|--------|
| A production plant | Factory/manufacturing | F | `references/module-factory.md` |
| A store or service outlet in a trade area (`상권`) | Retail/trade area | R | `references/module-retail.md` |
| A distribution hub, warehouse, or fulfilment node | Logistics/warehouse | L | `references/module-logistics.md` |
| A data center campus | Data center | D | `references/module-data-center.md` |
| A generation or storage plant | Power plant | P | `references/module-power-plant.md` |
| A lot, anchor position, or relocation inside an industrial park, or the park itself as the choice | Industrial park | I | `references/module-industrial-park.md` |
| A sales (`판매법인`), purchasing (`구매법인`), or service (`서비스법인`) company in another jurisdiction | Legal entity | E | `references/module-legal-entity.md` |

### Hybrid rule

- Pick one primary type. The primary type drives the weights.
- Add at most one secondary type, and only when the client places both in one run. An example is a factory plus a sales entity. Run the funnel twice. Share the country-level scores.
- A factory inside an industrial park is type F with module I called at stage S3. It is not a hybrid.

### Park-based flag

Set the park-based flag at S0 when the placed asset will sit in an industrial park. When the flag is set:

- Stage S3 calls module I and returns a park scorecard.
- The PRK group applies. Entry eligibility (`PRK-01`) is a pass/fail gate.
- Criteria marked `D/P` are scored at D, using park data.

When the flag is not set, the PRK group is removed and the other groups renormalise to 100. Criteria marked `D/P` are scored at P.

### Stage meaning by type

The six stages run in every type. The candidate unit changes.

| Stage | F, L, D, P | R Retail | I Park | E Entity |
|-------|-----------|----------|--------|----------|
| S1 Country | Country | Country | Country | Country (main stage) |
| S2 Region | Province or metro region | Metro area or city | Province or metro region | Sub-national jurisdiction, free zone, or special regime |
| S3 District | Industrial park or planning district (calls module I) | Trade area (`상권`) | The park (module I is the whole run) | Entity form |
| S4 Parcel | Parcel or lot | Store unit or lease space | Lot inside the chosen park (optional) | Registered office and operating base |
| S5 Handoff | Shortlist of 2 or 3 sites | Shortlist of 2 or 3 units | Shortlist of 2 or 3 parks or lots | Shortlist of 2 or 3 (country, form, location) packages |

---

## Choose the Geography

Korea (`KR`) is the default geography. Overseas countries are supported.

- Geography is an intake field at S0. The default value is `KR`.
- A Korea-only run skips S1. Record "S1 skipped" with the reason. National-level criteria become the jurisdiction profile (see the constant rule).
- Overseas: S1 runs when at least one non-Korean country is in the long list. Limit one run to three countries. Split a larger long list into separate runs.
- Build one source pack per overseas country. The template is in `references/geography.md`.
- Do not use a Korean value as an overseas default. Do not carry a rule from one country to another.
- The `k-*` skills cover Korean sources only. Do not use them for overseas data. Do not claim they cover overseas data.
- Treat the `k-*` feeds as optional inputs. They are never hard prerequisites.
- For `KR`, start from `docs/countries/KR.md`. The profile is advisory. Verify its content before relying on it.

---

## Execution Steps

The workflow has six stages. Run them in order. S0 runs once. S1 to S4 each run the same four actions: gate, score, stress, cut.

| Stage | Candidates in | Candidates out |
|-------|--------------:|---------------:|
| S1 | up to 5 countries | 1 to 3 |
| S2 | 5 to 8 regions | 3 to 5 |
| S3 | 8 to 12 parks, districts, or forms | 3 to 6 |
| S4 | up to 8 parcels | 2 to 3 (shortlist) |

The counts are approximate defaults. Override them with a stated reason.

### S0. Intake and requirement sheet

| Item | Content |
|------|---------|
| **Inputs** | Client brief. Site type. Target country or countries. Time horizon and go-live date. Budget envelope. Upstream outputs if present: `competitive-intelligence` report (market size, entry mode), `technical-feasibility` outputs, `financial-modeling` assumptions. |
| **Outputs** | Site Brief containing: type (primary, optional secondary); geography; park-based flag; quantified requirement sheet (power in MW, water in cubic meters per day, area, headcount by skill, throughput, delivery radius, as relevant); knock-out list v0 with thresholds and their source; client weights v0 with a plausible low-base-high range for `TAL-07`; reuse inventory (each upstream input present, absent, or stale); assumptions register v0. |
| **Validation** | Every requirement has a unit. Every knock-out has a threshold and a source (client statement or statute). The geography field is filled. A Korea-only run records "S1 skipped" with the reason. The criteria tree passes `mece-logic-auditor`. If the entry decision is open, route to `investment-feasibility-review`. If market data is missing, route to `competitive-intelligence`. Do not continue until both routes are resolved or waived by the PM. |

Weights: ask the client to confirm the weights in one round, including the `TAL-07` range. If the client declines, use the example weights from the module file and label them "default, not confirmed".

### S1. Country or jurisdiction (skipped for a Korea-only run)

| Item | Content |
|------|---------|
| **Inputs** | Site Brief. Country long list. Per-country source packs. |
| **Outputs** | Gate log per country. Weighted ranking on criteria with level C. Jurisdiction profile per surviving country, including the `TAL-07` sub-factors, tax treaties, repatriation, foreign-investment rules, and national benefit programs. |
| **Validation** | Sanctions (`JUR-05`) and foreign-investment (`JUR-04`) gates are checked first, with a source. Each country has a source pack or an explicit "unverified" marker per criterion. No Korean value is used as an overseas default. |

### S2. Region or province

| Item | Content |
|------|---------|
| **Inputs** | Surviving countries. Region long list that covers the country or states its coverage rule. |
| **Outputs** | Gate log per region. Weighted ranking on criteria with level R (and inherited level C). Regional profile: talent institutions, labour pool, grid and water context, hazards, regional incentives, regional location restrictions (`LND-06`). |
| **Validation** | The region set is collectively exhaustive for the country, or the cut rule is stated. Talent institutions (`TAL-01` to `TAL-03`) are listed with names, programs, and graduate counts, with sources. Hazard checks use official maps. |

### S3. Industrial park, district, trade area, or entity form

| Item | Content |
|------|---------|
| **Inputs** | Surviving regions. For park-based sites: park long list from the park authority or investment office. For retail: trade-area long list. For type E: entity-form options from the entry mode. |
| **Outputs** | Park scorecard (module I), trade-area scorecard (module R), or entity-form matrix (module E, `EF` criteria). Gate log. |
| **Validation** | Entry eligibility (`PRK-01`) is confirmed in writing by the park operator, or marked open. Park-level infrastructure capacity (`INF-02` to `INF-05`) comes from the operator or utility, not from marketing material. Park-level scores are computed once and cached. |

### S4. Parcel, unit, or registered base

| Item | Content |
|------|---------|
| **Inputs** | Surviving parks or districts. Parcel long list. |
| **Outputs** | Parcel profiles. Gate log. Weighted ranking on criteria with level P (plus inherited levels). Open knock-out list with owner and date. |
| **Validation** | Title (`LND-01`) and zoning (`LND-02`) have authority documents or are open knock-outs. Soil, geotechnical, and flood facts come from third-party reports or official maps. Time to operation (`CST-04`) is computed by code from the lead times and compared with the go-live date. |

### S5. Sensitivity, shortlist, and handoff

| Item | Content |
|------|---------|
| **Inputs** | All stage outputs and the full score table. |
| **Outputs** | Full-funnel composite per surviving candidate. Sensitivity results. Shortlist of two or three sites with profiles. Handoff package for `investment-feasibility-review`. Site-selection report (see `references/report-outline.md`). |
| **Validation** | No shortlisted site has an unresolved knock-out. Evidence coverage meets the threshold, or the gap is stated. The report outline passes `mece-logic-auditor`. Every number is cited or flagged. A multi-analysis engagement passes through `insight-synthesis`. The report passes Phase 1.5 cross-validation before it enters synthesis. |

---

## Criteria Groups

The catalogue has eleven groups. Read `references/criteria-catalogue.md` for every criterion.

| Group | Code | Criteria | Note |
|-------|------|---------:|------|
| Infrastructure | INF | 11 | User-required |
| Talent and labour | TAL | 8 | User-required. Includes `TAL-07`. |
| Benefit programs | BEN | 7 | User-required. `BEN-05` to `BEN-07` hold the five benefit questions. |
| Land, legal, permitting | LND | 6 | |
| Environment and hazard | ENV | 7 | |
| Market and demand | MKT | 4 | |
| Logistics and market access | LOG | 5 | |
| Cost and economics | CST | 6 | `CST-04` and `CST-05` are derived. |
| Jurisdiction and risk | JUR | 8 | |
| Community, ESG, and safety | ESG | 3 | `ESG-03` is derived. |
| Park and operator | PRK | 4 | Park-based sites only. |
| Entity form | EF | 7 | Type E, stage S3 only. Not part of the site composite. |

Total: 69 site criteria plus 7 entity-form criteria.

---

## Scoring Method

### Knock-out gates

Each gate has a status: pass, fail, or open.

- A fail removes the candidate. Log the reason and the evidence.
- An open gate means the fact is unknown. The candidate may continue only if a named action, an owner, and a date can resolve the gate.
- A candidate with an open gate cannot enter the final shortlist.
- An unverified item never closes a gate. It leaves the gate open.
- Any weighted criterion becomes a gate when the client states a hard constraint at S0. Record the constraint and its source.

### Classes

Each criterion has one class per site type.

| Code | Meaning |
|------|---------|
| K | Knock-out gate only. Pass, fail, or open. Not scored. |
| KW | Gate on a minimum threshold, then scored above it. |
| W | Weighted score. |
| d | Derived from other criteria or from the requirement sheet. A gate against a client constraint may apply. No independent weight. |
| i | Informational. Reported, not scored, not a gate. |
| - | Not applicable. Removed from that type's run. |

### Scale

Each criterion gets a score from 0 to 100.

- Quantitative criteria: `score = 100 x clamp((x - floor) / (target - floor), 0, 1)`. For lower-is-better criteria, swap the terms. The floor (score 0) and the target (score 100) come from the requirement sheet or a cited benchmark. Record both with units.
- Ordinal criteria: use five anchors (0, 25, 50, 75, 100). Each criterion has written anchor text in the catalogue. A module file overrides an anchor when the type needs it. Do not score without the anchor text.
- Banded criteria (for example permit lead time): use a lookup table with stated band edges.

Fix floors, targets, and anchors for every criterion before scoring any candidate. This prevents fitting the scale to a favourite.

### Weights

There are two levels. Group weights sum to 100. Criterion weights sum to 100 inside a group. The effective weight is `group weight x criterion weight / 100`.

Example group weights by type. Each column sums to 100. The values are starting points, not benchmarks. The client confirms them at S0. Record unelicited weights as "default, not confirmed".

| Group | Code | F | R | L | D | P | I | E |
|-------|------|--:|--:|--:|--:|--:|--:|--:|
| Infrastructure (user-required) | INF | 18 | 3 | 12 | 33 | 22 | 18 | 2 |
| Talent and labour (user-required) | TAL | 18 | 10 | 12 | 8 | 4 | 14 | 14 |
| Benefit programs (user-required) | BEN | 12 | 4 | 8 | 10 | 10 | 14 | 12 |
| Land, legal, permitting | LND | 9 | 10 | 10 | 8 | 12 | 10 | 0 |
| Environment and hazard | ENV | 8 | 3 | 6 | 10 | 20 | 6 | 0 |
| Market and demand | MKT | 3 | 42 | 10 | 3 | 4 | 6 | 14 |
| Logistics and market access | LOG | 12 | 8 | 28 | 3 | 8 | 10 | 4 |
| Cost and economics | CST | 10 | 15 | 8 | 10 | 8 | 8 | 12 |
| Jurisdiction and risk | JUR | 5 | 3 | 3 | 8 | 6 | 4 | 40 |
| Community, ESG and safety | ESG | 3 | 2 | 2 | 5 | 4 | 2 | 2 |
| Park and operator | PRK | 2 | 0 | 1 | 2 | 2 | 8 | 0 |
| **Total** | | 100 | 100 | 100 | 100 | 100 | 100 | 100 |

Rules:

- Weights are example starting values. The analyst replaces them with client-confirmed weights and records the rationale.
- A criterion marked `-` for a type is removed. The remaining weights in its group renormalise to 100.
- A group with weight 0 for a type does not run for that type.
- The PRK group applies only to park-based sites. For stand-alone parcels it is removed, and the other groups renormalise.

Each module file lists the example weights for its type: the group weights, the INF, TAL, and BEN criterion weights, and the `TAL-07` sub-factor weights.

### Scoring level

Each criterion is scored once, at the level named in the catalogue: C country, R region, D park, district, or trade area, P parcel or unit, F entity form. Lower levels inherit the score.

The composite for a stage is the weighted sum over the criteria at or above that stage, renormalised to 100. The full-funnel composite at S5 uses all criteria. This prevents double counting.

### Constant rule

A criterion with the same score for every candidate in the stage (for example national rules in a Korea-only run) does not change the ranking. Move it to the profile and exclude it from the ranking composite. Renormalise the other weights. Report it in the profile and pass it to the feasibility review.

### Normalisation

The composite is `sum(effective weight x score) / sum(effective weight)` over scored criteria. All scores already sit on the same 0 to 100 scale. Do not rescale per candidate.

### Missing data

Do not impute silently. Score a missing value at 25 in the base case and flag it "assumed". Report evidence coverage per candidate: the share of effective weight with grade A or B and verified status. Sensitivity test 5 tests the effect of the assumption.

### Derived items

`CST-04` (time to operation), `CST-05` (total cost of ownership, gross before incentives), and `ESG-03` (ESG and RE100 fit) are derived. Compute them from other criteria or from the requirement sheet. They carry no independent weight.

Monetised benefits enter the net cost view only after scoring. The gross cost view (`CST-05`) is before incentives. This avoids double counting.

### Evidence record per score cell

Each score cell records: the raw value, the unit, the score, the grade (A to D), the source ID, the verification status (verified, unverified, or assumed), and the date. The record can feed `evidence-ledger` rows.

### Shortlist rule

Keep a candidate when all three hold:

1. It passes all gates.
2. It ranks within the stability band (see sensitivity analysis).
3. Its evidence coverage is at or above 70 percent (approximate default).

Keep at least two and at most three. When rank one is contested, carry both contested candidates.

### Benefit program rules

The five benefit questions are eligibility, duration, legal basis versus negotiated, clawback, and certainty. They sit in `BEN-05` to `BEN-07`. The program value sits in `BEN-01` to `BEN-04`.

- Attach a benefit at the level of the authority that grants it.
- Count stacked programs once. Check stacking and exclusion rules at the source.
- A program that the investment case depends on must pass `BEN-05` (eligibility confirmed in writing) before the site enters the shortlist.
- A negotiated benefit scores low on `BEN-07` until a signed document exists.
- Mark the monetised value "approximate" until `financial-modeling` confirms it. Compute it by code.

---

## Employment Flexibility (`TAL-07`)

`TAL-07` is a required criterion. It measures how freely and at what cost the client can hire, deploy, reduce, and pay a workforce at the location, and how likely those rules are to change. It is one criterion with eight sub-factors:

- a: hiring and dismissal rules and cost
- b: fixed-term and dispatch or agency worker rules
- c: working-hours and overtime limits
- d: minimum wage and wage-setting mechanisms
- e: collective bargaining and union strength
- f: mandatory severance or notice
- g: foreign worker and expatriate visa rules
- h: statutory change risk

The full specification is in `references/criteria-catalogue.md`: sub-factor records, anchors, boundary rules with `TAL-05`, `TAL-06`, `TAL-08`, and `JUR-01`, and the data sources.

Class and dependence by type. Effective weight is the group weight times the `TAL-07` share, from the example weights.

| Type | Class | Share inside TAL | Effective weight (% of total) | Dependence | Why |
|------|:-----:|-----------------:|------------------------------:|------------|-----|
| E Legal entity | KW | 36 | 5.04 | Highest | The entity must be able to hire, dismiss, and sponsor staff. A bar here ends the option. |
| F Factory/manufacturing | W | 16 | 2.88 | High | Large, long-lived headcount. Dismissal cost and bargaining shape the cost base. |
| L Logistics/warehouse | W | 24 | 2.88 | High | Shift work, overtime, and agency labour drive hub economics. |
| R Retail/trade area | W | 26 | 2.60 | High | Part-time labour, hours, and wage floor drive store cost. |
| I Industrial park | W | 14 | 1.96 | Medium | Park tenants inherit national rules. Local union strength varies by park. |
| D Data center | W | 18 | 1.44 | Medium | Few operating staff, but 24/7 shifts and specialist foreign staff matter. |
| P Power plant | W | 12 | 0.48 | Low | Small operating crew. Construction and foreign contractor visas matter more. |

Class codes: KW means a pass/fail gate first, then scored. For type E the gate is: the client's stated staffing plan is legal in the jurisdiction (hire, dismiss, sponsor). For every other type, the promotion rule applies. An example is a 24-hour shift plan that a statutory hours cap forbids.

Level of scoring:

- Sub-factors a, b, c, d, f, g, and h are national rules. Score them at the country level (S1).
- Sub-factor e varies by region and sector. Score it at the region level (S2).
- In a Korea-only run, the national sub-factors are constant across candidates. Put them in the jurisdiction profile and exclude them from the ranking. Sub-factor e stays in the ranking.

Verification:

- Korea: verify every legal point through `k-law` (statute text with effective date; `eflaw` for enacted but not yet effective changes; `prec` and `expc` for case law and official interpretations). Use `k-kosis` for statistics such as union density, wage levels, and working hours. Do not state a labour rule from memory.
- Overseas: require a per-country source pack. Use official labour ministry texts, statutory databases, and counsel confirmation. Where a source is missing, apply the unverified marker and cap the grade at C.
- Gap: `k-law` covers enacted law. It does not cover pending bills. Sub-factor h needs an official legislature notice or a cited news source. Mark it unverified and grade C.

---

## Sensitivity Analysis

Run these tests at each stage that cuts candidates, and in full at S5. Compute them with executed code.

| # | Test | Method | Output |
|---|------|--------|--------|
| 1 | Group weight swing | Change each group weight by plus and minus 50 percent (relative). Renormalise the others proportionally. Recompute ranks. | Rank table per candidate. |
| 2 | Switching weight | For each group, solve for the weight at which rank one and rank two swap. The composite is linear in a single weight, so a closed form exists. | The smallest change that flips the leader, per group. |
| 3 | Weight sampling | Sample weights around the base (Dirichlet, fixed seed, 10,000 draws by default). | Share of draws in which each candidate ranks first. Expected rank. |
| 4 | Score uncertainty | Move every grade C or D score by one anchor step (25 points) down and up. Keep grade A and B fixed. | Pessimistic and optimistic rankings. |
| 5 | Missing-data test | Rescore "assumed" cells at 75 instead of 25. | Cells where verification could change the leader. Verify those first. |
| 6 | Employment flexibility sweep | Set the `TAL-07` weight to 0, 0.5, 1, 1.5, and 2 times base, and to the client range from S0. Renormalise the others. Then swing sub-factors `e`, `a`, and `h`. Then score `h` at the downside anchor. | The break-even `TAL-07` weight at which the leader changes, or "no break-even in range". |

Stability call: the ranking is stable when rank one holds in at least 70 percent of weight samples (approximate default) and no single group swing inside the plausible range flips the top two. Otherwise call it contested and carry both candidates.

Reason for test 6: the `TAL-07` weight is often the most disputed weight in an engagement. HR, finance, and operations leaders disagree, and reforms may be pending. State the result in the executive summary when the leader depends on it.

---

## Computation and Checking

- Keep inputs in one table (CSV or JSON): candidates, criteria, raw values, units, scores, grades, sources.
- Compute composites and sensitivity with a bun or TypeScript script. Store the script next to the deliverable. The skill ships no script in v1.0.0. Each run stores its own.
- State `Computed using: bun v<version>, code: <path>` in the report. The Computational Integrity Standards in `docs/context.md` apply.
- A spreadsheet is optional. A spreadsheet engine such as `sheet-model` fits well when it is available: weights, scores, composite, and sensitivity are formula-driven, and a reviewer can change a weight and watch the rank move. Build the workbook with live formulas. `sheet-model` is not in this repository. Its availability on every platform is unverified. The script is mandatory. The workbook is not.
- When both exist, recompute the composite from the workbook and from the script. Require equality within 0.000001. Fix any mismatch before the report.
- Check units before every conversion: per square meter or per cubic meter, per month or per year, gross or net of utilities. A unit error inflates cost silently.
- Re-run the script after any weight or score change. Update every place a number appears.

---

## Handoff to `investment-feasibility-review`

The shortlist maps to the Step 1 inputs of the review: exact site, asset variants to compare, scale, timeline, and the decision. The review asks for at least two variants. A shortlist of two or three sites meets that.

| Handoff item | Content |
|--------------|---------|
| Exact sites | Country, province, park or zone, and parcel for each shortlisted site |
| Variants | The two or three shortlisted sites, and the entity-form variants for type E |
| Requirement sheet | Scale, timeline, and decision from S0 |
| Gate table | Every knock-out with status and evidence |
| Benefit package table | Each program: eligibility, duration, legal basis or negotiated, clawback, certainty, source. The review models incentives only when eligibility is verified. |
| Cost inputs | Land, construction, utilities, labour, recurring charges, with units, grades, and dates (for `financial-modeling`) |
| Risk seeds | Criteria mapped to the review's risk categories. INF and ENV map to operational and infrastructure risk. `JUR-01`, `JUR-04`, LND, and `BEN-07` map to regulatory and policy risk. `JUR-02` maps to FX and macro risk. `INF-06` and `TAL-05` map to input cost risk. MKT maps to competitive risk. |
| Open items | Unverified claims and open knock-outs |

For type E, hand the (country, form, location) packages to the review, and the tax inputs to `financial-modeling`.

Apply the review's isolation rule: the report is about this opportunity only. Do not borrow findings from another engagement.

---

## Boundary Rules

Read the upstream output. Add only what the right column lists. Never do what the "Must not" column lists.

| Existing skill | Reuses (consumes) | Adds (new in `site-selection`) | Must not |
|----------------|-------------------|--------------------------------|----------|
| `competitive-intelligence` | Market size, competitor set, PESTEL, entry mode | Location long list, gates, scoring, sensitivity, shortlist | Recompute market size. Re-profile competitors. Re-decide the entry mode. |
| `investment-feasibility-review` | Opportunity brief format, risk categories, incentive rule | The shortlist and the handoff package | Build the scenario model. Give go/no-go. Reopen the entry decision. |
| `financial-modeling` | NPV, IRR, scenario models, assumptions | Cost inputs with units and grades, gross TCO view | Build NPV or IRR. Create a second source of financial truth. |
| `technical-feasibility` | Complexity grades, preconditions | Site requirement sheet that feeds it, site-level physical screening | Judge solution implementability. Do engineering design. |
| `mece-logic-auditor` | Issue-tree audit | Criteria tree and candidate sets to audit at S0, S2, S3, S5 | Define its own audit rules. |
| `research-analysis`, `industry-research-pack` | Source evaluation, source-priority ladder, cross-validation | Per-country source pack template | Duplicate the ladder. |
| `evidence-ledger` | Claim-to-source rows | Score-cell evidence record that can feed ledger rows | Redefine ledger columns. |
| `company-intelligence` | Operator, anchor-tenant, and peer profiles | Park-operator and anchor view (`PRK-02`, `PRK-03`) | Re-profile companies in depth. |
| `insight-synthesis` | Integration step for multi-analysis engagements | One more specialist analysis to integrate | Integrate other analyses. |
| `consulting-report-writing` | Report quality floor | Report content and outline | Define report style. |
| `k-law`, `k-kosis`, `k-opendata`, `k-ecos`, `k-dart`, `k-krx` | Statutes, statistics, customs data, macro series, filings (Korea only) | Mapping of each feed to criteria (see `references/geography.md`) | Edit them. Depend on them as hard prerequisites. Use them for overseas data. |
| `sheet-model` (optional) | Spreadsheet engine with live formulas | Scoring workbook layout | Be required. Replace the script check. |

Retail catchment is not market sizing. Use population and spending facts at the site. `competitive-intelligence` owns TAM, SAM, and SOM.

Agents:

| Agent | Interaction |
|-------|-------------|
| `strategy-analyst` | Owner. Runs the skill. |
| `public-data-analyst` | Operates the `k-*` feeds when the PM dispatches it. Returns cited data. Makes no domain judgement. |
| `solutions-architect` | Consumes the requirement sheet for solution design. Advises on technical thresholds (power, cooling, fibre) for types D and P. |
| `industry-expert` | The PM may dispatch it for sector rules, for example power-sector regulation. |
| `communications-lead` | Receives the approved report. The skill never publishes directly. |

### Relationship to the `co-newbiz` server

The skill is a complement to the `co-newbiz` MCP server. It has no dependency on it.

- Do not call any `co-newbiz` tool from this skill.
- The skill produces plain tables: gate log, score table, benefit package table. A person may transcribe them elsewhere. Any such transfer needs explicit user approval, because it sends project data to an external service.
- Do not copy `co-newbiz` field names. Their schemas are unverified.

---

## Evidence Rules

### Citation

- Cite every source as `[Source: <URL or document name>, accessed <YYYY-MM-DD>]`.
- Prefer primary sources: statute text, authority documents, utility replies, official statistics, client first-party data.
- Rank sources with the source-priority ladder of `industry-research-pack`.
- Verify that a source contains the claimed fact before citing it.
- For Korean statutes, cite the article and the effective date returned by `k-law`.

### Unverified items

- Mark each unverified claim as: `⚠️ Unverified: [claim]. Recommend manual verification at [source].`
- Apply the marker to every overseas figure without a source in the source pack.
- Apply the marker to every Korean statute name, program, or figure not confirmed through `k-law`, `k-kosis`, or an authority document.
- Mark each single-source figure "single source".
- Never write an unverified item as a settled fact.
- An unverified score is grade C at most. An AI estimate is grade D and labelled "approximate".

### AI estimates and computation

- Label every AI estimate "approximate".
- Do not state an un-sourced "industry average". A benchmark needs a source and a date. Otherwise tag it unverified.
- Compute every reported number with executed code: scores, composites, ranks, sensitivity, normalised costs, catchment sums, lead-time critical paths, and monetised benefits. Use bun or TypeScript scripts.
- An AI order-of-magnitude check is allowed only when labelled "approximate".
- Do not hard-code model identifiers in this skill or in its reports.
- A straight-line radius proxy for a catchment is grade D and approximate. Prefer GIS outputs from the client or a third party.

### Evidence grades

| Grade | Meaning for a score cell |
|-------|--------------------------|
| A | Statute text with effective date (via `k-law`), authority or utility written reply, official register or statistics with table ID, client first-party data |
| B | Authoritative third-party report (soil, geotechnical, market study), authoritative media or research bodies |
| C | Single-source, broker, vendor, or press claim. Expert interview. Unverified overseas data. |
| D | AI estimate (always "approximate") |

A grade D score on a criterion with an effective weight of 5 percent or more must be upgraded or flagged before S5. Report evidence coverage (share of effective weight at grade A or B and verified) per candidate and per group.

### Korean data feeds and keys

The Korean gateway skills need API keys in environment variables. When a key is missing, mark the input "unavailable". Fall back to a cited public report. Tag the fallback unverified. The `public-data-analyst` agent operates the gateways. State the data need. The PM dispatches the agent. Interpret the result. Cite table IDs and retrieval dates. See `references/geography.md`.

---

## Output Destination

Do not hard-code output paths. Read the Output Destination Mapping in `docs/co-consult.context.md` (Domain Rule 6) before saving any file.

- The existing Strategy Analyst row for research findings applies. No new mapping row is needed.
- Name the report `{topic}-site-selection-{YYYY-MM-DD}_ko.md`. Use `site-selection` as the `{report-type}` token.
- Name the scoring workbook, score table, and script with the same stem plus `-model` and the file's own extension.
- Save supporting source material under the Strategy Analyst references row of the same table.
- Write the report in Korean with the `_ko.md` suffix, unless the client explicitly requests English (Domain Rule 7).
- Keep Korean terms consistent with the `site_selection_terms` category in `docs/terms-ko.json` (Domain Rule 10). A missing term goes to the PM as a glossary request.
- Statute, program, and park names use the official wording returned by `k-law` or the authority. They never come from the glossary.
- Never publish directly. Hand the approved report to `communications-lead`.

---

## Output Format

| Output | Content | Source stage |
|--------|---------|--------------|
| Site Brief | Type, geography, park-based flag, requirement sheet, knock-out list, weights with rationale, reuse inventory, assumptions register | S0 |
| Funnel summary | Candidates in and out per stage, cut reasons | S1 to S4 |
| Jurisdiction profile | National criteria without ranking in a Korea-only run. `TAL-07` sub-factor table with citations. | S1 |
| Stage rankings | Region, park or district, and parcel rankings with gate logs | S2 to S4 |
| Scoring matrix | Weights, scores, grades, evidence coverage | S5 |
| Sensitivity results | Tests 1 to 6, including the `TAL-07` sweep, and the stability call | S5 |
| Shortlist profiles | Two or three sites | S5 |
| Benefit program table | Eligibility, duration, legal basis or negotiated, clawback, certainty, source | S5 |
| Handoff package | For `investment-feasibility-review` | S5 |
| Open items | Open knock-outs, unverified items, verification plan, open questions | S5 |
| Appendices | Evidence table, score table with the `Computed using` line, references | All |

The full outline and the per-section checklist are in `references/report-outline.md`.

---

## Examples

All examples show structure only. Every value in angle brackets is a placeholder to fill with a cited, dated, graded item. Numbers in Example 3 are illustrative and approximate. They are not benchmarks.

### Example 1: Korea, factory in an industrial park

Situation: a client wants to build a plant and asks where.

| Site Brief field | Content |
|------------------|---------|
| Type | F (primary). No secondary type. |
| Geography | `KR` (default). S1 skipped: Korea-only run. |
| Park-based flag | Set. Stage S3 calls module I. |
| Requirement sheet | Power `<MW>`, water `<cubic meters per day>`, area `<hectares>`, headcount by skill `<count>`. Each with a unit and a source. |
| Knock-outs | Zoning permits manufacturing. Process effluent can be discharged. Power and water meet the requirement sheet. Each has a threshold and a source. |
| Weights | Example weights from `references/module-factory.md`, labelled "default, not confirmed" until the client replies. `TAL-07` range: low `<n>`, base `<n>`, high `<n>`. |
| Reuse inventory | `competitive-intelligence` report: present, dated `<date>`. `technical-feasibility` output: absent. `financial-modeling` assumptions: stale, refresh requested. |

| Item | Value | Source | Grade | Status |
|------|-------|--------|-------|--------|
| Statute text on factory establishment | `<article>` | `[Source: k-law result <ID>, accessed <date>]` | A | verified |
| Power connection capacity at the park | `<MW>` | `[Source: utility written reply <ID>, accessed <date>]` | A | verified |
| Regional union density | not yet found | not applicable | not applicable | ⚠️ Unverified: union density for the region. Recommend manual verification at the national statistics portal. |

### Example 2: Overseas legal entity, three countries

Situation: a client wants a sales company abroad. The long list has four countries.

- The cap is three countries per run. Four exceeds the cap.
- Split the long list into two runs, or cut one country with a stated reason at S0.
- For each country in the run, build a source pack. Mark each gap "unverified". Use no `k-*` skill.
- Take the entry mode from `competitive-intelligence`. Do not redo it.
- Compare entity forms per country with the `EF` criteria. Hand the (country, form, location) packages to the review.
- Counsel confirms the legal and tax facts before the report is final. State this in the report.

### Example 3: Weighted composite and a switching weight

Illustrative and approximate. Two candidates, three groups, and base weights of 40, 35, and 25. Scores are on the 0 to 100 scale. The script that computed the figures ran under bun v1.4.5 and is not stored.

| Candidate | INF score | TAL score | BEN score | Composite |
|-----------|----------:|----------:|----------:|----------:|
| A | 80 | 60 | 50 | 65.50 |
| B | 65 | 75 | 70 | 69.75 |

- B leads at the base weights.
- Switching weight per group: move one group weight and scale the other two proportionally. A and B swap rank at an INF weight of about 53.3 percent (A leads above it), a TAL weight of about 9.3 percent (B leads above it), and a BEN weight of about 4.8 percent (B leads above it).
- The nearest flip is the INF weight, about 13 points above its base of 40. Compare each switching weight with the plausible range that the client gave at S0. If the range reaches a switching weight, call the ranking contested and carry both candidates.

---

## Related Skills

- `competitive-intelligence`
- `investment-feasibility-review`
- `financial-modeling`
- `technical-feasibility`
- `mece-logic-auditor`
- `research-analysis`
- `industry-research-pack`
- `evidence-ledger`
- `company-intelligence`
- `insight-synthesis`
- `consulting-report-writing`
- `k-law`
- `k-kosis`
- `k-opendata`
- `k-ecos`
- `k-dart`
- `k-krx`
