# Criteria Catalogue

This file holds the 76 criteria of the `site-selection` skill: 69 site criteria in eleven groups, plus 7 entity-form criteria. Read `SKILL.md` first. The funnel, the scoring method, and the evidence rules live there. The module files hold the per-type gates, weights, and anchors that differ.

Each criterion has a stable ID. Do not renumber. Do not reuse a retired ID.

## How to read this file

### Class codes

One class per site type, in the order F R L D P I E.

| Code | Meaning |
|------|---------|
| K | Knock-out gate only. Pass, fail, or open. Not scored. |
| KW | Gate on a minimum threshold, then scored above it. |
| W | Weighted score. |
| d | Derived from other criteria or from the requirement sheet. A gate against a client constraint may apply. No independent weight. |
| i | Informational. Reported, not scored, not a gate. |
| - | Not applicable. Removed from that type's run. |
| K* and W* | Applies only when the park-based flag is set. |

### Level

C country. R region. D park, district, or trade area. P parcel or unit. F entity form. `D/P` means D when a park supplies the service, else P. A slash such as `R/D` means the criterion splits by sub-item. A plus sign (`R + P`) means two parts at two levels. Score each part once at its own level.

### Source codes

| Code | Source |
|------|--------|
| KL | `k-law` |
| KS | `k-kosis` |
| KO | `k-opendata` |
| KE | `k-ecos` |
| KD | `k-dart` |
| AU | Authority, utility, or official register (written reply or certificate) |
| CL | Client first-party data |
| FS | Field survey or site visit |
| TP | Third-party report (for example soil, geotechnical, market study) |
| MP | Official map or dataset published by an authority (consumed, not built) |
| OV | Overseas per-country source pack (see `geography.md`) |

### Verification codes

| Code | Method |
|------|--------|
| V1 | Statute article cited with effective date (`k-law`, using `eflaw` for effective-date checks) |
| V2 | Written confirmation from the authority or operator |
| V3 | Dataset pulled with table or dataset ID and retrieval date |
| V4 | Dated site visit with photo or log |
| V5 | Third-party report reviewed |
| V6 | Two-source cross-check |
| V7 | Expert interview (grade C at most) |
| V8 | Value recomputed by code from raw inputs |

Korea-specific note: the `k-*` gateway skills cover statutes (`KL`), statistics (`KS`), customs data (`KO`), macro data (`KE`), and filings (`KD`). They hold no verified endpoint for parcel zoning, substation capacity, park lists, or regional subsidy lists. Site-specific facts therefore rely on `AU`, `TP`, `FS`, `MP`, and `CL`. The `k-*` skills cover no overseas data. Overseas criteria use `OV`.

### Scoring forms

Each criterion has one scoring form. The anchor tables below name it.

| Form | Meaning | Rule |
|------|---------|------|
| Q | Quantitative | `score = 100 x clamp((x - floor) / (target - floor), 0, 1)`. Swap the terms for lower-is-better. Record floor, target, and unit. |
| O | Ordinal | Five anchors: 0, 25, 50, 75, 100. Pick the anchor whose text matches the evidence. Do not interpolate between anchors without a written reason. |
| B | Banded | Lookup table with stated band edges. The band edges below are defaults. Replace them with client-confirmed or cited edges and record the source. |
| G | Gate only | Pass, fail, or open. No score. |

Rules for floors, targets, and anchors:

- Fix them for every criterion before scoring any candidate.
- Take floors and targets from the requirement sheet when it names the quantity. A floor for a KW criterion is the gate threshold.
- Where a module file gives a type-specific anchor, the module anchor replaces the one here.
- A client may restate an anchor in its own terms. Record the change and the reason.

### Gate rule format

Each gate rule has three outcomes.

- Pass: the fact is verified and meets the threshold.
- Fail: the fact is verified and misses the threshold.
- Open: the fact is unknown or unverified. A named action, an owner, and a date can resolve it.

An unverified item never closes a gate. It leaves the gate open.

Any weighted criterion becomes a gate when the client states a hard constraint at S0. Record the constraint and its source.

---

## 1. Infrastructure (user-required)

| ID | Criterion | Lvl | F | R | L | D | P | I | E | Source | Verify |
|----|-----------|:---:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|--------|--------|
| INF-01 | Local road and site access capacity | P | W | W | KW | W | W | W | W | AU, FS, MP | V4, V6 |
| INF-02 | Water supply: quantity and quality | D/P | KW | W | W | KW | KW | KW | - | AU, TP | V2, V5 |
| INF-03 | Wastewater and sewage: capacity and discharge consent | D/P | KW | W | W | W | W | KW | - | AU, KL | V1, V2 |
| INF-04 | Electricity capacity and connection lead time | D/P | KW | W | W | KW | KW | KW | W | AU, KL | V2, V1 |
| INF-05 | Power reliability and grid quality (incident history) | D/P | W | W | W | KW | W | W | W | AU, TP | V2, V6 |
| INF-06 | Energy cost and tariff structure | R | W | W | W | W | W | W | - | AU, KL | V1, V8 |
| INF-07 | Renewable supply availability (PPA, green premium, on-site) | R | W | W | W | W | W | W | - | AU, TP | V2, V6 |
| INF-08 | Gas, steam, other utilities | D/P | W | i | W | - | W | W | - | AU | V2 |
| INF-09 | Telecom and fibre (carrier diversity, latency) | D/P | W | W | W | KW | W | W | W | AU, TP | V2, V6 |
| INF-10 | Waste handling capacity | R/D | W | W | W | i | W | W | - | AU, KL | V1, V2 |
| INF-11 | Fuel, resource, cooling-water access | P | - | - | - | - | KW | - | - | AU, TP, MP | V2, V5 |

| ID | Form | Gate rule or threshold basis | Anchors |
|----|------|------------------------------|---------|
| INF-01 | O | KW for type L: vehicle access meets the travel-time or route limit in the requirement sheet for the design vehicle. Fail below that. | 0: no all-weather access for the design vehicle. 25: access needs a major upgrade with no committed funding. 50: access adequate at current volume, upgrade needed at ramp-up volume. 75: access adequate at ramp-up volume on one route. 100: access adequate at ramp-up volume with a second independent route. |
| INF-02 | Q | KW for types F, D, P, I: confirmed supply at the ramp date is at or above the peak daily demand in the requirement sheet, and quality meets the process specification. Fail below that. | Floor: peak demand. Target: peak demand plus the expansion plan demand. Unit: cubic meters per day. Quality is a pass/fail condition, not a score. |
| INF-03 | O | KW for types F, I: a written discharge consent or a confirmed discharge path exists for the effluent load and quality class in the requirement sheet. Fail with no path. | 0: no discharge path. 25: path needs new pre-treatment and has no consent. 50: consent in principle, with pre-treatment on site. 75: consent for the current load. 100: consent for the current load plus the expansion plan. |
| INF-04 | Q | KW for types F, D, P, I: committed capacity at the ramp date is at or above the requirement, and the connection lead time fits inside the time left before go-live. Fail below that. For type P this is interconnection capacity to the grid, not supply to the plant. | Floor: required MW. Target: required MW plus the expansion plan. Unit: MW. Lead time feeds `CST-04`. |
| INF-05 | O | KW for type D: at least two diverse power feeds. Fail with fewer. | 0: single feed with documented frequent interruptions. 25: single feed with no incident history available. 50: single feed with history inside the client tolerance. 75: two feeds from the same substation. 100: two feeds from different substations with history inside the client tolerance. |
| INF-06 | Q | No gate. A client ceiling on energy cost promotes it to a gate. | Lower is better. Floor: the highest cost the client accepts. Target: the client's target cost. Unit: currency per kWh, stated gross or net of fixed charges. Use one basis for all candidates. |
| INF-07 | O | No gate. A client or customer requirement for renewable supply may promote it to a gate. | 0: no renewable supply available. 25: unbundled certificates only. 50: a supply contract is possible but not tied to the site. 75: a supply contract is available at the ramp date. 100: on-site generation plus a supply contract cover the client requirement. |
| INF-08 | O | No gate. | 0: a required utility is unavailable. 25: available only by a new build with no commitment. 50: available with a committed build after the ramp date. 75: available at the ramp date with limited spare. 100: available at the ramp date with spare for the expansion plan. |
| INF-09 | O | KW for type D: at least two physically diverse fibre routes. Fail with fewer. | 0: no fibre. 25: one route, one carrier. 50: two routes, one carrier. 75: two routes, two carriers. 100: three or more diverse routes, with latency inside the client limit. |
| INF-10 | O | No gate. | 0: no licensed handler for the waste streams. 25: handler beyond the haul limit in the requirement sheet. 50: handler inside the limit, capacity unconfirmed. 75: handler confirmed for the current volume. 100: handler confirmed for the volume plus the expansion plan. |
| INF-11 | Q | KW for type P: the resource is at or above the technology threshold in `module-power-plant.md`. Fail below that. | Floor: the technology threshold. Target: the technology target. The module file defines both per technology. |

Unit rule: confirm that every capacity is net of existing commitments, and that the unit and period match the requirement sheet.

## 2. Talent and labour (user-required)

| ID | Criterion | Lvl | F | R | L | D | P | I | E | Source | Verify |
|----|-----------|:---:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|--------|--------|
| TAL-01 | Universities and research institutions: specialist pipeline (programs, graduates per year) | R | W | - | - | W | W | W | W | KS, AU, OV | V3, V6 |
| TAL-02 | Vocational and technical schools: skilled-worker pipeline | R | W | W | W | W | W | W | W | KS, AU, OV | V3, V6 |
| TAL-03 | Industry-academia programs (contract departments, joint labs, custom training) | R | W | - | - | W | W | W | W | AU, CL, OV | V2, V6 |
| TAL-04 | Labour pool size and skill match within commute reach | R | KW | W | KW | W | W | W | W | KS, OV | V3, V6 |
| TAL-05 | Labour cost: wage level and non-wage cost | R | W | W | W | W | W | W | W | KS, OV | V3, V6 |
| TAL-06 | Turnover and retention (competing employers) | R | W | W | W | W | W | W | W | KS, CL, TP | V3, V7 |
| TAL-07 | Employment flexibility (`고용 유연성`), sub-factors a to h. User-required. | C (e: R) | W | W | W | W | W | W | KW | KL, KS, OV | V1, V6 |
| TAL-08 | Expatriate living conditions and language or cultural fit | R/D | W | - | - | W | W | W | W | TP, FS, OV | V6, V7 |

| ID | Form | Gate rule or threshold basis | Anchors |
|----|------|------------------------------|---------|
| TAL-01 | Q | No gate. | Ratio of relevant graduates per year in the region to the annual hiring need for that skill. Floor: 0. Target: fix at S0 and record the rationale. Count only programs that match the skill list. Name each institution and program. |
| TAL-02 | Q | No gate. | Same ratio for vocational and technical graduates. Floor: 0. Target: fix at S0. |
| TAL-03 | O | No gate. | 0: no industry-academia link. 25: ad hoc visits only. 50: one active program, such as a contract department or a joint lab. 75: several programs with an agreed curriculum. 100: programs with committed enrolment places for the client and a track record. |
| TAL-04 | Q | KW for types F, L: the available pool within commute reach, for the skill mix in the requirement sheet, covers the hiring plan at the ramp date. Fail below that. | Floor: hiring plan. Target: hiring plan times the pool multiple fixed at S0. Unit: persons within commute reach. State the commute rule. |
| TAL-05 | Q | No gate. A client wage ceiling promotes it to a gate. | Lower is better. Floor: the highest total labour cost the client accepts. Target: the client's target. Unit: currency per person-year, including non-wage cost. Use one basis for all candidates. |
| TAL-06 | O | No gate. | 0: documented high turnover and many competing employers for the same skills. 25: high turnover reported by single source. 50: average turnover with several competitors. 75: below-average turnover with few competitors. 100: low turnover with documented retention practice. Observed turnover only. Legal room to manage headcount sits in `TAL-07`. |
| TAL-07 | O, composite | KW for type E: the client's stated staffing plan is legal in the jurisdiction (hire, dismiss, sponsor). Fail if any part of the plan is barred. For other types, a client-stated hard constraint promotes a sub-factor to a gate. | Eight sub-factors, each scored with its own anchors. See the `TAL-07` specification below. The criterion score is the weighted sum of the sub-factor scores. |
| TAL-08 | O | No gate. | 0: no international schooling, healthcare, or housing within reach. 25: one of three present. 50: two of three present. 75: all three present with limited capacity. 100: all three present with spare capacity, and the staff survey or expatriate feedback is positive. |

Boundary rules (keep the tree MECE):

- `TAL-05` scores the wage level and non-wage cost observed today. `TAL-07d` scores the rule that sets and changes the wage floor.
- `TAL-06` scores observed turnover. `TAL-07` scores the legal room to manage headcount.
- `TAL-08` scores living conditions. `TAL-07g` scores the legal right to bring staff in.
- `JUR-01` scores general regulatory stability. `TAL-07h` scores labour-law change risk only.
- Unions are not a separate criterion. They sit in `TAL-07e`.

### `TAL-07` specification

**Definition.** `TAL-07` (`고용 유연성`, employment flexibility) measures how freely and at what cost the client can hire, deploy, reduce, and pay a workforce at the location, and how likely those rules are to change. It is one criterion with eight sub-factors. It is a composite so that nothing hides inside a single score.

**What it scores.** The score measures managerial flexibility within the law. It never rewards a plan that breaks the law. Record each worker-protection duty as a fact. If the client has a policy that limits how much flexibility it will use, state the policy at S0 and treat it as a gate.

| Sub | Sub-factor | What the analyst records |
|-----|-----------|--------------------------|
| a | Hiring and dismissal rules and cost | Permitted grounds, procedure, notice, litigation exposure, typical cost |
| b | Fixed-term and dispatch/agency worker rules | Maximum duration, permitted uses, conversion duties, agency limits |
| c | Working-hours and overtime limits | Statutory weekly limit, overtime caps and premiums, shift and flexible-hour schemes |
| d | Minimum wage and wage-setting mechanisms | Adjustment rule, who sets it (state, sector, enterprise), indexation, change risk of the wage floor |
| e | Collective bargaining and union strength | Union density, bargaining level (enterprise or sector), strike rules, strike history in the region |
| f | Mandatory severance or notice | Statutory amount, payer, accrual rules, funding duty |
| g | Foreign worker and expatriate visa rules | Quotas, sector limits, permit lead time, dependants, renewal terms |
| h | Statutory change risk | Enacted but not yet effective changes, pending bills, reform direction, history of retroactive change |

**Sub-factor anchors.** A higher score means more room and more predictability for the employer within the law.

| Sub | 0 | 25 | 50 | 75 | 100 |
|-----|---|----|----|----|-----|
| a | Dismissal for operational reasons is practically barred, or exposure is open-ended. | Permitted on narrow grounds with a long procedure and high cost. | Permitted on stated grounds with a defined procedure and moderate cost. | Permitted on broad grounds with a short procedure. | Broad grounds, short procedure, and a cost the client can predict. |
| b | Fixed-term or agency work is barred for the planned uses. | Narrow uses, short maximum duration, early conversion duty. | Planned uses permitted with a moderate maximum duration and a conversion duty. | Planned uses permitted with a long maximum duration. | Broad uses, long durations, and no conversion duty. |
| c | The weekly limit is below the planned shift pattern. | The plan works only with frequent exemptions. | The plan fits the standard limit, with tight overtime caps. | The plan fits, and averaging or flexible-hour schemes are available. | The plan fits with ample flexibility and a predictable premium. |
| d | The wage floor is set by a process with frequent large changes, or is unclear. | The floor changes often and the rule is hard to predict. | The floor follows a published rule with moderate change. | The floor follows a published rule with predictable change. | The floor follows a stable published rule, and the gap to the planned wage is large. |
| e | Sector-level bargaining with a strong strike history in the region. | Sector-level bargaining with some strike history. | Enterprise-level bargaining with moderate union presence. | Enterprise-level bargaining with low union presence. | Low union presence, clear strike rules, and no recent strike history in the region. |
| f | Severance is unfunded, high, and uncertain. | High, or accrual rules are unclear. | Moderate, with a statutory schedule. | Low, with a statutory schedule and a funding rule. | Low and predictable, with a funding rule and no recent change. |
| g | No route for the foreign staff in the plan. | Tight quotas with a long permit lead time. | Routes exist with moderate quotas or lead time. | Routes exist with short lead times. | Routine permits, short lead times, dependants allowed, simple renewal. |
| h | An adverse change is enacted and will take effect, or retroactive change has occurred. | A pending bill with an adverse direction. | A reform is debated and the direction is unclear. | Stable, with minor scheduled changes. | Stable, with no pending change and no history of retroactive change. |

**Downside anchor.** Sensitivity test 6 scores sub-factor `h` at the downside anchor. The downside anchor is the 25 anchor, unless the evidence already supports the 0 anchor.

**Level of scoring.** Sub-factors a, b, c, d, f, g, and h are national rules. Score them at the country level (S1). Sub-factor e varies by region and sector. Score it at the region level (S2). In a Korea-only run, the national sub-factors are constant across candidates. Put them in the jurisdiction profile and exclude them from the ranking. Sub-factor e stays in the ranking.

**Class, dependence, and example weights.** `SKILL.md` holds the class and dependence by type. Each module file holds the sub-factor weights for its type.

**Data source and verification.**

- Korea: verify every legal point through `k-law` (V1). Use `eflaw` for enacted but not yet effective changes. Use `prec` and `expc` for case law and official interpretations. Use `k-kosis` for statistics such as union density, wage levels, and working hours (V3). Do not state a labour rule from memory. Statute names in `geography.md` are search seeds only.
- Overseas: require a per-country source pack. Use official labour ministry texts, statutory databases, and counsel confirmation (V1, V6). Where a source is missing, apply the unverified marker and cap the grade at C.
- Gap: `k-law` covers enacted law. It does not cover pending bills. Sub-factor h needs an official legislature notice or a cited news source. Mark it unverified and grade C.

## 3. Benefit programs (user-required)

The five benefit questions are eligibility, duration, legal basis versus negotiated, clawback, and certainty. They sit in `BEN-05` to `BEN-07`. The program value sits in `BEN-01` to `BEN-04`.

| ID | Criterion | Lvl | F | R | L | D | P | I | E | Source | Verify |
|----|-----------|:---:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|--------|--------|
| BEN-01 | Tax reductions (rate, base, years) | C/R/D | W | W | W | W | W | W | W | KL, AU, OV | V1, V8 |
| BEN-02 | Land provision and rent relief (free or discounted land, lease term) | R/D | W | - | W | W | W | W | - | KL, AU | V1, V2 |
| BEN-03 | Subsidies and grants (capex, hiring, training, R&D) | C/R/D | W | W | W | W | W | W | W | KL, AU, OV | V1, V2 |
| BEN-04 | Infrastructure and utility support (access roads, lines, tariff relief) | R/D | W | - | W | W | W | W | - | AU, KL | V2, V1 |
| BEN-05 | Eligibility fit and application timing (does the client qualify, and before the deadline) | C/R/D | KW | KW | KW | KW | KW | KW | KW | KL, AU, OV | V1, V2 |
| BEN-06 | Duration and clawback (term, maintenance duties, repayment triggers) | C/R/D | W | W | W | W | W | W | W | KL, AU, OV | V1, V2 |
| BEN-07 | Legal basis and certainty (statutory entitlement versus negotiated; history of retroactive change) | C/R/D | W | W | W | W | W | W | W | KL, AU, OV | V1, V2, V6 |

| ID | Form | Gate rule or threshold basis | Anchors |
|----|------|------------------------------|---------|
| BEN-01 | Q | No gate. | Monetised value of tax reductions as a share of the gross cost view (`CST-05`). Floor: 0. Target: fix at S0. Compute by code. Mark "approximate" until `financial-modeling` confirms. |
| BEN-02 | Q | No gate. | Monetised value of land provision and rent relief as a share of the land cost in `CST-01`. Floor: 0. Target: fix at S0. |
| BEN-03 | Q | No gate. | Monetised value of subsidies and grants as a share of the capex or hiring cost they target. Floor: 0. Target: fix at S0. |
| BEN-04 | O | No gate. | 0: no support. 25: support offered in principle, not quantified. 50: support quantified, unsigned. 75: support quantified and signed, partial scope. 100: support quantified and signed, full scope. |
| BEN-05 | O | KW for every type: eligibility for each program that the investment case depends on is confirmed in writing before the site enters the shortlist. Fail if the client is not eligible. Open if the confirmation is missing. | 0: not eligible. 25: eligibility unclear and no contact made. 50: eligibility likely, unconfirmed. 75: confirmed in writing, the application window is tight. 100: confirmed in writing, with time to apply. |
| BEN-06 | O | No gate. | 0: repayment triggers are broad and the program has a long maintenance duty. 25: broad triggers or a long maintenance duty. 50: defined triggers and a moderate duty. 75: narrow triggers and a short duty. 100: no clawback and no maintenance duty. |
| BEN-07 | O | No gate. | 0: verbal promise only. 25: negotiated and unsigned. 50: negotiated and signed, with discretion. 75: statutory entitlement with discretion in the award. 100: statutory entitlement, automatic, with no history of retroactive change. |

Rules for benefit programs:

- Attach a benefit at the level of the authority that grants it. Count stacked programs once. Check stacking and exclusion rules at the source.
- A program that the investment case depends on must pass `BEN-05` before the site enters the shortlist.
- A negotiated benefit scores low on `BEN-07` until a signed document exists.
- Mark the monetised value an approximate estimate until `financial-modeling` confirms it. Compute it by code.
- The gross cost view (`CST-05`) is before incentives. Monetised benefits enter the net cost view only after scoring. This avoids double counting.

## 4. Land, legal, permitting

| ID | Criterion | Lvl | F | R | L | D | P | I | E | Source | Verify |
|----|-----------|:---:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|--------|--------|
| LND-01 | Land title, ownership, encumbrances, and (overseas) foreign land rights | P | K | K | K | K | K | K | - | AU, OV | V2 |
| LND-02 | Zoning and land-use compatibility, including overlay restrictions | D/P | K | K | K | K | K | K | - | AU, KL, MP | V1, V2 |
| LND-03 | Permits and approvals (non-environmental): obtainability and lead time | D/P | KW | W | KW | KW | KW | W | - | KL, AU | V1, V2 |
| LND-04 | Developable area and configuration (size, shape, coverage and floor-area limits) | P | KW | KW | KW | KW | KW | W | - | AU, FS, TP | V2, V4 |
| LND-05 | Expansion land reserve | P | W | i | W | W | W | W | - | AU, CL | V2 |
| LND-06 | Regional location restrictions and growth management (for example metropolitan-area limits, greenbelt, restricted zones) | R | KW | W | KW | KW | KW | i | - | KL, AU | V1, V2 |

| ID | Form | Gate rule or threshold basis | Anchors |
|----|------|------------------------------|---------|
| LND-01 | G | K: pass when a register extract or equivalent confirms title or an enforceable lease right, and no encumbrance blocks the intended use. Fail when title is defective or an encumbrance blocks the use. Open when no extract exists. Overseas: also confirm the foreign land right in writing. | Not scored. |
| LND-02 | G | K: pass when an authority document confirms that zoning and overlay restrictions allow the intended use at the intended scale. Fail when they bar it. Open when no authority document exists. | Not scored. |
| LND-03 | B | KW for types F, L, D, P: all required non-environmental permits are identified and none is known to be refused. Fail when a required permit is refused or barred. | Band on lead time as a share of the time left before go-live. 0: more than 100 percent. 25: 76 to 100 percent. 50: 51 to 75 percent. 75: 26 to 50 percent. 100: 25 percent or less. Default edges. |
| LND-04 | Q | KW for types F, R, L, D, P: net developable area, after setbacks and coverage limits, is at or above the area in the requirement sheet. Fail below that. | Floor: required area. Target: required area plus the expansion plan. Unit: square meters. For type R, use net lettable area. |
| LND-05 | Q | No gate. | Ratio of contiguous reserve land to the expansion plan. Floor: 0. Target: 1. Unit: square meters. |
| LND-06 | O | KW for types F, L, D, P: the regional restriction does not bar the activity at the planned scale. Fail when it bars it. | 0: barred. 25: allowed only under a quota with uncertain access. 50: allowed under a quota with a clear path. 75: allowed with notification. 100: no restriction. |

## 5. Environment and hazard

| ID | Criterion | Lvl | F | R | L | D | P | I | E | Source | Verify |
|----|-----------|:---:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|--------|--------|
| ENV-01 | Environmental impact assessment and environmental permits (scope, lead time, probability) | D/P | KW | i | W | KW | KW | W | - | KL, AU | V1, V2 |
| ENV-02 | Soil and groundwater contamination | P | KW | i | KW | KW | KW | W | - | TP | V5 |
| ENV-03 | Geotechnical conditions (bearing, subsidence, liquefaction, reclaimed land) | P | W | i | W | KW | KW | W | - | TP, MP | V5, V6 |
| ENV-04 | Natural hazard and climate risk (flood, earthquake, typhoon, heat, drought, sea level) | R + P | KW | W | KW | KW | KW | W | i | MP, TP | V3, V6 |
| ENV-05 | Emission, noise, and odour limits | D/P | KW | W | W | W | KW | W | - | KL, AU | V1, V2 |
| ENV-06 | Operating climate fit (ambient conditions, cooling, process water temperature) | R | i | - | i | W | W | i | - | TP, MP | V3, V6 |
| ENV-07 | Insurability and premium for site hazards | R/P | W | i | W | W | W | i | - | TP, CL | V7, V6 |

| ID | Form | Gate rule or threshold basis | Anchors |
|----|------|------------------------------|---------|
| ENV-01 | B | KW for types F, D, P: the required assessment and permit type is identified, and no known blocker exists. Fail when a blocker is verified. | Band on lead time as a share of the time left before go-live, as for `LND-03`. Cut each band by one step when the approval probability is uncertain. Default edges. |
| ENV-02 | O | KW for types F, L, D, P: no unmitigated contamination above the applicable limit, or the remediation cost and time are inside the client tolerance. Fail otherwise. Open when no survey exists. | 0: known contamination with an uncharacterised extent. 25: known contamination, remediation needed, cost unknown. 50: suspected from historical use, survey pending. 75: desk review clean, no intrusive survey. 100: clean result from an intrusive survey. |
| ENV-03 | O | KW for types D, P: bearing capacity and settlement risk allow the planned structure at a mitigation cost inside the client tolerance. Fail otherwise. | 0: unsuitable without redesign. 25: major ground improvement. 50: moderate ground improvement. 75: minor ground improvement. 100: favourable ground. |
| ENV-04 | O | KW for types F, L, D, P: the site is outside any hazard zone that the client or a statute bars for the use, or mitigation is inside the client tolerance. Fail otherwise. | Score each hazard (flood, earthquake, typhoon, heat, drought, sea level) from the official map class. 0: highest class. 25: high class. 50: medium class. 75: low class. 100: outside mapped hazard. The criterion score is the lowest hazard score, unless the client states hazard weights at S0. Region and parcel parts follow `R + P`. |
| ENV-05 | O | KW for types F, P: the applicable emission, noise, and odour limits can be met at the site boundary with the planned process. Fail when they cannot. | 0: limits cannot be met. 25: met only with major abatement. 50: met with standard abatement. 75: met with headroom at the boundary. 100: met with headroom and a buffer to sensitive neighbours. |
| ENV-06 | O | No gate. | 0: ambient conditions break the process or cooling design. 25: major design change needed. 50: standard design adequate. 75: favourable. 100: favourable with a lower energy need. |
| ENV-07 | O | No gate. | 0: uninsurable. 25: insurable with core hazards excluded. 50: insurable above the client premium tolerance. 75: insurable inside the tolerance. 100: standard cover on standard terms. Broker or underwriter indication (V7) caps the grade at C. |

## 6. Market and demand

| ID | Criterion | Lvl | F | R | L | D | P | I | E | Source | Verify |
|----|-----------|:---:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|--------|--------|
| MKT-01 | Demand, market, and offtake proximity (catchment, delivery radius, latency users, offtake) | R/D | W | KW | W | W | W | W | W | KS, CL, TP | V3, V6 |
| MKT-02 | Competitor density and cannibalisation | D | i | W | i | i | i | i | W | TP, CL | V6, V7 |
| MKT-03 | Supply-chain and cluster proximity (suppliers, customers, ecosystem) | R/D | W | - | W | i | W | W | W | KS, KD, TP | V3, V6 |
| MKT-04 | Trade-area vitality (`상권`): footfall, anchors, life-cycle stage | D | - | W | - | - | - | - | - | TP, FS, CL | V4, V6 |

Boundary: `MKT-01` uses catchment and demand facts at the site. Market size (TAM, SAM, SOM) comes from `competitive-intelligence` and is never recomputed here.

| ID | Form | Gate rule or threshold basis | Anchors |
|----|------|------------------------------|---------|
| MKT-01 | Q | KW for type R: the catchment demand is at or above the minimum in the requirement sheet. Fail below that. | Floor: minimum demand. Target: planned demand. Unit stated per type (persons, households, spend, delivery stops). A straight-line radius is grade D and approximate. |
| MKT-02 | O | No gate. | 0: saturated, with direct competitors in the immediate catchment. 25: dense. 50: moderate, with room for the format. 75: sparse. 100: no direct competitor, and the demand is proven. Add the cannibalisation of the client's own units. |
| MKT-03 | Q | No gate. | Share of the key suppliers, customers, or ecosystem partners inside the distance or time in the requirement sheet. Floor: 0. Target: fix at S0. |
| MKT-04 | O | No gate. | 0: declining trade area, vacant units, no anchor. 25: weak footfall, anchors leaving. 50: stable footfall, one anchor. 75: growing footfall, several anchors. 100: strong and growing footfall, anchors that match the client's target customers. |

## 7. Logistics and market access

| ID | Criterion | Lvl | F | R | L | D | P | I | E | Source | Verify |
|----|-----------|:---:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|--------|--------|
| LOG-01 | Port access (distance, capacity, service) | R/D | W | - | W | i | W | W | i | MP, TP, OV | V6, V8 |
| LOG-02 | Highway interchange and arterial access (regional gateways) | R/D | W | W | KW | W | W | W | - | MP, FS | V4, V8 |
| LOG-03 | Rail access | R/D | i | - | W | - | i | W | - | MP, TP | V6 |
| LOG-04 | Airport and air-cargo access | R | W | - | W | i | - | i | W | MP, TP | V6, V8 |
| LOG-05 | Customs, free-trade zone, and FTA access | C/D | W | W | W | W | i | W | W | KO, KL, OV | V3, V1 |

Boundary: `INF-01` scores the local road network and site access. `LOG-01` to `LOG-04` score the regional gateways.

| ID | Form | Gate rule or threshold basis | Anchors |
|----|------|------------------------------|---------|
| LOG-01 | Q | No gate. | Lower is better. Travel time or distance to the port that serves the client's lanes. Floor: the longest time the client accepts. Target: the client's target. Check that the port offers the services the client needs. |
| LOG-02 | Q | KW for type L: travel time to the nearest suitable interchange is at or below the limit in the requirement sheet. Fail above that. | Lower is better. Floor: the limit. Target: the client's target. Compute by code from the route data. |
| LOG-03 | O | No gate. | 0: no rail access. 25: a rail terminal beyond the haul limit. 50: a terminal inside the limit. 75: a terminal inside the limit with spare capacity. 100: an on-site siding or direct connection. |
| LOG-04 | Q | No gate. | Lower is better. Travel time to the airport that serves the client's air-cargo or passenger needs. Floor and target from the requirement sheet. |
| LOG-05 | O | No gate. | 0: no customs facility or trade agreement benefit for the client's goods. 25: benefit exists but the goods are excluded. 50: partial benefit. 75: benefit applies to most goods. 100: free-trade zone or agreement benefit applies to all goods in the plan. Verify by customs data and the agreement text. |

## 8. Cost and economics

| ID | Criterion | Lvl | F | R | L | D | P | I | E | Source | Verify |
|----|-----------|:---:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|--------|--------|
| CST-01 | Land price or rent, and trend | D/P | W | W | W | W | W | W | W | AU, TP, CL | V6, V8 |
| CST-02 | Construction and fit-out cost (including ground improvement) | R/P | W | W | W | W | W | W | i | TP, CL | V6, V7 |
| CST-03 | Recurring statutory charges and fees (property tax, levies, park management fees) | C/D | W | W | W | W | W | W | W | KL, AU, OV | V1, V2 |
| CST-04 | Time to operation: critical path of permits, utility hookup, construction (derived) | P | d | d | d | d | d | d | i | derived | V8 |
| CST-05 | Total cost of ownership, gross before incentives (derived output) | P | i | i | i | i | i | i | i | derived | V8 |
| CST-06 | Exit and reversibility (resale liquidity, lease-break rights, decommissioning, wind-up) | P | W | W | W | W | W | W | W | KL, AU, OV | V1, V6 |

| ID | Form | Gate rule or threshold basis | Anchors |
|----|------|------------------------------|---------|
| CST-01 | Q | No gate. A client ceiling on land price or rent promotes it to a gate. For type R, the rent-to-sales ceiling at plan sales is the usual gate. | Lower is better. Floor: the client ceiling. Target: the client's target. Unit: currency per square meter per month or per year. State the basis. Adjust for the trend. |
| CST-02 | Q | No gate. | Lower is better. Unit: currency per square meter, including ground improvement. Floor and target from `financial-modeling` assumptions or a cited benchmark. |
| CST-03 | Q | No gate. | Lower is better. Annual recurring statutory charges and fees, in currency per year. Floor and target from the client. |
| CST-04 | B | Derived. A gate against the go-live date applies when the client states one. | Compute the ready date from the critical path of permits, utility hookup, and construction. Slack is the go-live date minus the ready date. 0: ready later than the client tolerance. 25: late, but inside the tolerance. 50: on the date, no slack. 75: slack up to 25 percent of the schedule. 100: slack above 25 percent. Default edges. |
| CST-05 | G | Derived output. Gross total cost of ownership before incentives. Reported, not scored. | Not scored. Compute by code. Pass to `financial-modeling`. |
| CST-06 | O | No gate. | 0: no resale market, a long lease with no break right, and heavy decommissioning cost. 25: thin resale market or a long lease with no break right. 50: moderate liquidity with some break rights. 75: liquid market and break rights. 100: liquid market, break rights, and low decommissioning or wind-up cost. |

## 9. Jurisdiction and risk

| ID | Criterion | Lvl | F | R | L | D | P | I | E | Source | Verify |
|----|-----------|:---:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|--------|--------|
| JUR-01 | Political, regulatory, and governance stability (including corruption risk and history of retroactive change) | C | W | W | W | W | W | W | W | OV, KL | V6, V1 |
| JUR-02 | FX, convertibility, and profit repatriation | C | KW | KW | KW | KW | KW | KW | KW | KE, OV | V3, V1 |
| JUR-03 | Tax regime and tax treaties (withholding, permanent establishment, transfer pricing, VAT or GST) | C | W | W | W | W | W | W | W | KL, OV | V1, V6 |
| JUR-04 | Foreign-investment rules (ownership caps, screening, restricted sectors) | C | K | K | K | K | K | K | KW | KL, OV | V1, V2 |
| JUR-05 | Sanctions and export-control exposure | C | K | K | K | K | K | K | K | OV | V6, V2 |
| JUR-06 | Entity-form availability and substance requirements (capital, local director, licence) | C | i | i | i | i | i | i | KW | KL, OV | V1, V2 |
| JUR-07 | Contract enforcement, IP protection, and anti-corruption compliance | C | W | i | i | W | W | i | W | OV | V6, V7 |
| JUR-08 | Data localisation, cross-border data, and cyber rules | C | i | i | i | KW | i | i | KW (service) / i | KL, OV | V1, V2 |

| ID | Form | Gate rule or threshold basis | Anchors |
|----|------|------------------------------|---------|
| JUR-01 | O | No gate. | 0: unstable, with documented retroactive change. 25: unstable. 50: moderate, with some change history. 75: stable. 100: stable, with predictable rule-making and low corruption exposure. |
| JUR-02 | O | KW for every type: profits can be moved out in a convertible currency under the law, with a documented time and cost. Fail when they cannot. | 0: repatriation barred. 25: allowed with discretionary approval. 50: allowed with approval and delay. 75: allowed with notification. 100: free, with no delay. |
| JUR-03 | O | No gate. | 0: double taxation with no treaty relief. 25: treaty relief with a heavy withholding burden. 50: treaty relief with moderate withholding. 75: low withholding and clear permanent-establishment rules. 100: low withholding, clear rules, and an advance ruling route. |
| JUR-04 | G | K for types F, R, L, D, P, I: pass when the client's planned ownership share is allowed in the sector, with no screening that can block it. Fail when it is barred. Open when screening is pending. KW for type E: same test, then scored on the screening effort. | For type E: 0: barred. 25: allowed only with a local partner. 50: allowed after screening. 75: allowed with notification. 100: open. |
| JUR-05 | G | K for every type: pass when no sanctions or export-control bar affects the client group, its counterparties, or its goods and technology. Fail when one does. Open until checked against the current lists. | Not scored. |
| JUR-06 | O | KW for type E: the entity form needed for the activity is available, and the substance requirements (capital, local director, licence) can be met. Fail when they cannot. | 0: form unavailable. 25: available with a local owner. 50: available with high substance requirements. 75: available with moderate requirements. 100: available with low requirements. |
| JUR-07 | O | No gate. | 0: contracts and IP are not enforced in practice. 25: weak enforcement. 50: moderate. 75: reliable enforcement. 100: reliable enforcement and a clear anti-corruption regime. |
| JUR-08 | O | KW for type D, and for type E service entities: the data-localisation and cross-border data rules can be met by the planned design. Fail when they cannot. | 0: rules bar the planned design. 25: rules need major redesign. 50: rules met with local processing. 75: rules met with minor controls. 100: rules permit the planned design freely. |

## 10. Community, ESG, and safety; park and operator

| ID | Criterion | Lvl | F | R | L | D | P | I | E | Source | Verify |
|----|-----------|:---:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|--------|--------|
| ESG-01 | Community acceptance (opposition history, traffic, noise, local politics) | D/P | W | i | W | W | KW | W | - | FS, TP, KL | V6, V7 |
| ESG-02 | Safety and security (crime, industrial safety zoning, emergency response, physical and cyber threat) | D/P | W | W | W | W | W | W | W | AU, TP | V2, V6 |
| ESG-03 | ESG and RE100 requirement fit (derived from the client or customer requirement; scored through `INF-07`) | R | d | i | d | d | i | d | i | derived | V8 |
| PRK-01 | Park entry eligibility and tenant qualification (permitted industries, minimum investment or jobs, sale or lease form) | D | K* | - | K* | K* | K* | K | - | AU, KL | V2, V1 |
| PRK-02 | Park operator track record and governance (delivery history, finances, management quality) | D | W* | - | W* | W* | W* | W | - | AU, KD, TP | V6, V5 |
| PRK-03 | Park occupancy, anchor tenants, and cluster composition | D | W* | - | W* | i | i | W | - | AU, TP | V2, V6 |
| PRK-04 | Park master-plan completion and phasing risk | D | W* | - | W* | W* | W* | W | - | AU, FS | V2, V4 |

An asterisk means the criterion applies only when the park-based flag is set.

| ID | Form | Gate rule or threshold basis | Anchors |
|----|------|------------------------------|---------|
| ESG-01 | O | KW for type P: no organised opposition has a formal veto or a credible route to block the project. Fail when one does. | 0: active blocking opposition. 25: documented opposition with a route to block. 50: opposition without a blocking route. 75: minor concerns, and the community has been consulted. 100: documented support. |
| ESG-02 | O | No gate. | 0: high crime or safety exposure, with no response capacity. 25: high exposure with limited response. 50: moderate exposure. 75: low exposure with good response. 100: low exposure, good response, and safe zoning for the planned hazards. |
| ESG-03 | G | Derived from the client or customer requirement, and scored through `INF-07`. Reported, not scored on its own. | Not scored. |
| PRK-01 | G | K for type I, and K* for other park-based types: pass when the operator confirms in writing that the client's activity, investment size, and sale or lease form qualify. Fail when any of them does not. Open when the confirmation is missing. | Not scored. |
| PRK-02 | O | No gate. | 0: poor delivery record or weak finances. 25: delivery delays and weak finances. 50: mixed record. 75: sound record. 100: strong record and finances, with good management. |
| PRK-03 | O | No gate. | 0: empty park with no anchor. 25: low occupancy. 50: moderate occupancy, no anchor. 75: high occupancy with one anchor. 100: high occupancy with anchors that fit the client's cluster. |
| PRK-04 | O | No gate. A client requirement that the master plan is delivered by a date promotes it to a gate. | 0: master plan stalled. 25: major phases are late. 50: phases are delayed with a revised schedule. 75: on schedule. 100: delivered. |

## 11. Entity-form criteria (module E, stage S3 only)

These criteria compare entity forms inside one country. They do not merge into the site composite, because the alternatives differ. The output pairs each country with its best form. Class is W for all. Level is F. Example weights sum to 100.

| ID | Criterion | Example weight | Source | Verify |
|----|-----------|---------------:|--------|--------|
| EF-01 | Liability and control (shield, governance, reserved matters) | 15 | KL, OV | V1, V2 |
| EF-02 | Tax treatment of the form (permanent-establishment exposure, branch profit versus dividend withholding) | 20 | KL, OV | V1, V6 |
| EF-03 | Set-up time and minimum capital | 10 | AU, OV | V2 |
| EF-04 | Licence eligibility for the activity (sales, purchasing, or service) | 15 | KL, AU, OV | V1, V2 |
| EF-05 | Repatriation path by form (dividend, fee, royalty, branch remittance) | 20 | KL, OV | V1, V6 |
| EF-06 | Ownership and partner constraints (caps by form, partner availability, deadlock) | 10 | KL, OV | V1, V6 |
| EF-07 | Exit and wind-up ease | 10 | KL, OV | V1, V6 |

Sub-type emphasis (guidance, not extra weights): a sales entity raises `EF-04` and `EF-05`. A purchasing entity raises `EF-04` and `EF-02`. A service entity raises `EF-02` (permanent-establishment exposure) and `EF-03`.

| ID | Form | Anchors |
|----|------|---------|
| EF-01 | O | 0: no liability shield and no control. 25: weak shield or weak control. 50: shield with limited reserved matters. 75: shield and clear governance. 100: shield, clear governance, and reserved matters that protect the client. |
| EF-02 | O | 0: permanent-establishment exposure with double taxation. 25: high exposure. 50: moderate exposure. 75: low exposure. 100: no exposure, and the dividend or profit route is tax-efficient. |
| EF-03 | Q | Lower is better. Set-up time in weeks and minimum capital in currency. Floor and target from the client plan. |
| EF-04 | O | 0: the form cannot hold the licence for the activity. 25: licence is possible with a local partner. 50: licence is possible after a long process. 75: licence is possible. 100: licence is possible and quick. |
| EF-05 | O | 0: no repatriation route for the form. 25: one route with heavy tax or approval. 50: one route with moderate tax. 75: several routes with moderate tax. 100: several routes with low tax and no approval. |
| EF-06 | O | 0: ownership cap or partner needed, and none is available. 25: partner needed, deadlock risk is high. 50: partner needed, protections are available. 75: no cap, with a minority partner option. 100: no cap and no partner needed. |
| EF-07 | O | 0: wind-up is barred or takes years. 25: slow and costly. 50: moderate. 75: quick with limited cost. 100: quick, low cost, with clear creditor rules. |

---

## Seed-list coverage check

All 24 seed items from the brief map to catalogue IDs. None is dropped. The table splits seed item 1 (title and zoning) into two rows, so it has 25 rows.

| Seed item | Catalogue ID | Class |
|-----------|--------------|-------|
| Land title and ownership | LND-01 | K |
| Zoning and land use | LND-02 | K |
| Permits and lead time | LND-03 | KW or W |
| Environmental (impact assessment, soil, geotechnical) | ENV-01, ENV-02, ENV-03 | KW or W |
| Natural hazards and climate risk | ENV-04 | KW or W |
| Energy cost, reliability, renewable availability | INF-06, INF-05, INF-07 (and INF-04 for capacity) | W |
| Telecom and fibre | INF-09 | KW or W |
| Water quantity and quality, discharge limits | INF-02, INF-03 | KW or W |
| Waste handling | INF-10 | W |
| Labour cost, availability, turnover, unions | TAL-05, TAL-04, TAL-06, TAL-07 (sub-factor e) | W or KW |
| Logistics access (port, interchange, rail, airport) | LOG-01 to LOG-04 | W or KW |
| Supply chain and cluster proximity | MKT-03 | W |
| Market proximity | MKT-01 | W or KW |
| Community acceptance | ESG-01 | W or KW |
| Political and regulatory stability | JUR-01 | W |
| FX, repatriation, tax treaties | JUR-02, JUR-03 | KW, W |
| Expansion land reserve | LND-05 | W |
| Total cost of ownership | CST-01 to CST-03, CST-05 (derived) | W, i |
| Safety and security | ESG-02 | W |
| ESG and RE100 requirements | ESG-03 (derived), INF-07 | d, W |
| Exit and reversibility | CST-06 | W |
| Expatriate living conditions | TAL-08 | W |
| Customs, free-trade zones, FTAs | LOG-05 | W |
| Sanctions and export control | JUR-05 | K |
| Park operator track record | PRK-02 | W |

Additions beyond the seed list: employment flexibility (`TAL-07`, user-required), local road and site access (`INF-01`), gas, steam, and other utilities (`INF-08`), fuel, resource, and cooling-water access (`INF-11`), developable area and configuration (`LND-04`), regional location restrictions (`LND-06`), emission, noise, and odour limits (`ENV-05`), operating climate fit (`ENV-06`), insurability and premium (`ENV-07`), competitor density and cannibalisation (`MKT-02`), trade-area vitality (`MKT-04`), time to operation (`CST-04`), foreign-investment rules (`JUR-04`), entity-form availability and substance (`JUR-06`), contract enforcement, IP protection, and anti-corruption (`JUR-07`), data localisation and cyber rules (`JUR-08`), park entry eligibility (`PRK-01`), park occupancy and anchors (`PRK-03`), park master-plan completion (`PRK-04`), the three benefit-quality criteria (`BEN-05`, `BEN-06`, `BEN-07`), the talent split (`TAL-01` to `TAL-03`), and the seven entity-form criteria (`EF-01` to `EF-07`).

Run `mece-logic-auditor` on the group tree at S0 before scoring.
