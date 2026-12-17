# Module I: Industrial Park

Use this module in two ways. As a stage subroutine, it scores the park-level criteria when another type places an asset inside a park. As a whole run, it chooses the park itself: which park to enter, anchor, or move to. Read `SKILL.md` and `criteria-catalogue.md` first. This file adds the type definition, the two uses, the gates, the example weights, the anchors that differ, the common failure modes, and the checklist. It does not replace the stage definitions in `SKILL.md`.

## Type definition

| Item | Content |
|------|---------|
| Primary decision | Which park to enter, anchor, or move to. Optionally which lot inside it. |
| Placed asset | A lot, an anchor position, or a relocation inside an industrial park. |
| Dominant groups | PRK, INF (park level), BEN, TAL, CST. |
| Candidate unit | Country, region, park, lot (optional). |
| Park-based flag | Always set. |
| Not this module | The developer's view: where to develop a new park. That is out of scope in v1.0.0. Cover the tenant, anchor, or relocation view only. |

## Two uses of the module

| Use | When | What runs |
|-----|------|-----------|
| Stage subroutine | The client places a factory, warehouse, data center, or plant that will sit in a park (park-based flag set at S0). | Stage S3 of the primary type calls this module. The module scores the park-level criteria and returns a park scorecard. |
| Whole run | The client's decision is the park itself. | This module is the primary type. S3 ranks parks. S4 optionally ranks lots inside the chosen park. |

A factory inside an industrial park is type F with module I called at S3. It is not a hybrid.

### Rules that prevent double counting

1. Score each criterion once, at the level named in the catalogue. Score park-level criteria once, at S3, using park data.
2. Cache the park scorecard in the run's score table. A second site type in the same run reuses it.
3. Criteria marked `D/P` are scored at D when the park supplies the service. They are scored at P only for stand-alone parcels. The park-based flag decides.
4. The PRK group applies only when the park-based flag is set.
5. Entry eligibility (`PRK-01`) is a pass/fail gate at S3. A park that fails never reaches S4.
6. Do not develop a new park in this run. Tenant, anchor, and relocation views only.

### Park scorecard contents

| Part | Criteria | Source |
|------|----------|--------|
| Entry and operator | `PRK-01` (gate), `PRK-02`, `PRK-03`, `PRK-04` | Operator letters, filings, field visit |
| Services the park supplies | `INF-02`, `INF-03`, `INF-04`, `INF-05`, `INF-08`, `INF-09`, `INF-10` at level D | Operator or utility written replies |
| Land and permits at park level | `LND-02` overlay, `LND-03` park procedures, `ENV-01` park-level assessments, `ENV-05` park limits | Authority documents, park rules |
| Benefits | `BEN-01` to `BEN-07` for park-level programs | Authority and operator letters |
| Costs | `CST-01` price or rent range, `CST-03` park management fees | Operator price list |
| Cluster | `MKT-03` | Occupant list, filings |

## Stage meaning

| Stage | Candidate unit | What this module decides |
|-------|----------------|--------------------------|
| S1 | Country | Same as the primary type. For a whole run, the country gates and national benefit programs. Skipped in a Korea-only run. |
| S2 | Province or metro region | Region ranking with the park long list and regional benefit programs. |
| S3 | The park | Park scorecard and ranking. In a whole run, this is the main stage. |
| S4 | Lot (optional) | Lot ranking inside the chosen park, only if the client chooses the lot. |
| S5 | Shortlist | Two or three parks or lots, with the gate table and the benefit package table. |

## Gates with thresholds

Every threshold comes from the requirement sheet, the park rules, or a statute. Write the number and its unit in the Site Brief at S0.

| Gate | Criterion | Threshold rule | Evidence required | Stage |
|------|-----------|----------------|-------------------|-------|
| Entry eligibility | `PRK-01` | The operator confirms in writing that the client's activity, investment size or job count, and sale or lease form qualify. A park that fails never reaches S4. | Operator written confirmation. | S3 |
| Park water | `INF-02` | The park supplies water at the ramp date for the tenant demand in the requirement sheet, with spare capacity after other committed tenants. | Operator or utility reply. | S3 |
| Park wastewater | `INF-03` | The park accepts the effluent load and quality class under its consent. | Operator reply, consent document. | S3 |
| Park power | `INF-04` | The park supplies committed power capacity at the ramp date for the tenant demand, with spare capacity after other committed tenants. | Utility reply with dates. | S3 |
| Master plan | `PRK-04` | The infrastructure that the tenant needs is delivered, or has a funded and dated delivery plan before the ramp date. Promoted from a weighted criterion by the client constraint. | Operator plan, authority approvals, field visit. | S3 |
| Foreign investment | `JUR-04` | The client's planned ownership share is allowed in the park's sector. Overseas only. | Statute text, investment authority reply. | S1 |
| Repatriation | `JUR-02` | Profits can leave in a convertible currency, with a documented time and cost. | Statute text, central bank source. | S1 |
| Sanctions | `JUR-05` | No sanctions or export-control bar affects the group, its counterparties, or its goods. | Current official lists. | S1 |
| Benefit eligibility | `BEN-05` | Each program that the case depends on is confirmed in writing, including park-level programs. | Authority or operator letter. | S3, S5 |
| Lot title and zoning | `LND-01`, `LND-02` | Applies when the client chooses a lot. Title or lease right confirmed, and zoning allows the use. | Register extract, authority document. | S4 |

## Example weights

Weights are example starting values for type I (Industrial park). They are not benchmarks. The client confirms them at S0. A weight of 0 means the group or criterion does not apply to this type.

**Group weights (sum 100)**

| Group | Code | Weight |
|-------|------|-------:|
| Infrastructure (user-required) | INF | 18 |
| Talent and labour (user-required) | TAL | 14 |
| Benefit programs (user-required) | BEN | 14 |
| Land, legal, permitting | LND | 10 |
| Environment and hazard | ENV | 6 |
| Market and demand | MKT | 6 |
| Logistics and market access | LOG | 10 |
| Cost and economics | CST | 8 |
| Jurisdiction and risk | JUR | 4 |
| Community, ESG and safety | ESG | 2 |
| Park and operator | PRK | 8 |
| **Total** | | 100 |

**Infrastructure criteria (INF), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| INF-01 | Local road and site access | 14 |
| INF-02 | Water supply (quantity, quality) | 14 |
| INF-03 | Wastewater and sewage | 14 |
| INF-04 | Electricity capacity and connection | 16 |
| INF-05 | Power reliability | 10 |
| INF-06 | Energy cost and tariff | 8 |
| INF-07 | Renewable supply availability | 6 |
| INF-08 | Gas, steam, other utilities | 6 |
| INF-09 | Telecom and fibre | 6 |
| INF-10 | Waste handling | 6 |
| INF-11 | Fuel, resource, cooling-water access | 0 |
| **Total** | | 100 |

**Talent and labour criteria (TAL), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| TAL-01 | Universities and research institutions | 14 |
| TAL-02 | Vocational and technical schools | 14 |
| TAL-03 | Industry-academia programs | 14 |
| TAL-04 | Labour pool size and skill match | 18 |
| TAL-05 | Labour cost (wage level, non-wage cost) | 12 |
| TAL-06 | Turnover and retention | 8 |
| TAL-07 | Employment flexibility (`고용 유연성`) | 14 |
| TAL-08 | Expatriate living and cultural fit | 6 |
| **Total** | | 100 |

**Benefit program criteria (BEN), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| BEN-01 | Tax reductions | 28 |
| BEN-02 | Land provision and rent relief | 22 |
| BEN-03 | Subsidies and grants | 15 |
| BEN-04 | Infrastructure and utility support | 8 |
| BEN-05 | Eligibility fit and application timing | 8 |
| BEN-06 | Duration and clawback conditions | 8 |
| BEN-07 | Legal basis and certainty | 11 |
| **Total** | | 100 |

**`TAL-07` sub-factor weights (sum 100)**

| Sub-factor | Weight |
|------------|-------:|
| a Hiring and dismissal rules and cost | 20 |
| b Fixed-term and dispatch/agency rules | 12 |
| c Working hours and overtime limits | 14 |
| d Minimum wage and wage-setting | 10 |
| e Collective bargaining and union strength | 16 |
| f Mandatory severance or notice | 10 |
| g Foreign worker and expatriate visa rules | 8 |
| h Statutory change risk | 10 |
| **Total** | 100 |

For this type the PRK group is the whole-run group and carries a larger weight than for other types. For a type F, L, D, or P run that calls this module, the primary type's weights apply, and the PRK group uses the weight in that type's column.

## Anchors that differ from the catalogue

| ID | Anchor change for module I |
|----|----------------------------|
| INF-02 to INF-05 | Score the park's spare capacity, not the capacity alone. 0: no spare after committed tenants. 25: spare below the tenant requirement. 50: spare equals the requirement, with no expansion. 75: spare covers the requirement and part of the expansion plan. 100: spare covers the requirement and the expansion plan. |
| PRK-02 | 0: poor delivery record or weak finances. 25: delivery delays and weak finances. 50: mixed record. 75: sound record, based on filings or audited statements. 100: strong record and finances, with a visible service level. Use `company-intelligence` for operator filings. |
| PRK-03 | 0: empty park with no anchor. 25: low occupancy. 50: moderate occupancy and no anchor. 75: high occupancy and one anchor. 100: high occupancy and anchors that fit the client's cluster. Read the occupant list from the operator, and cross-check by field visit. |
| PRK-04 | 0: master plan stalled. 25: major phases late. 50: phases delayed with a revised schedule. 75: on schedule. 100: delivered. |
| BEN-02 | For a park, score the land provision and rent terms offered to the client's category, with the lease term and any buy-back or resale restriction. |
| TAL-02, TAL-03 | Score programs that the park or its anchors run with schools, as well as regional programs. |
| TAL-07 | Park tenants inherit national rules. Local union strength varies by park. Use the base sub-factor weights above. In a Korea-only run, keep sub-factor `e` in the ranking. |

## Common failure modes

| Failure | Symptom | Fix |
|---------|---------|-----|
| Park chosen on brochure capacity | The park cannot supply the load for new tenants. | Take capacity from the operator or utility in writing. Score spare capacity after committed tenants. |
| Entry rules found late | The client is not eligible after weeks of work. | Gate `PRK-01` first at S3. |
| Park-level criteria scored twice | A park wins on counted infrastructure at S3 and again at S4. | Cache the park scorecard. Score each criterion once. |
| Master plan assumed delivered | A planned road or substation is still unbuilt at the ramp date. | Visit the park. Gate `PRK-04` on delivery evidence. |
| Operator risk ignored | Services degrade after sales close. | Score `PRK-02` on filings and the field visit. |
| Anchor effect assumed | The park has no cluster that serves the client. | Read the occupant list and score `PRK-03` and `MKT-03`. |
| Developer view mixed in | The run drifts into where to build a new park. | Stop. That is out of scope in v1.0.0. |
| Benefits double counted | A park program and a regional program count the same support twice. | Count stacked programs once, and check exclusion rules at the source. |

## Checklist

Tick each item before the module output goes to S5.

- [ ] The use is stated: stage subroutine or whole run.
- [ ] The park-based flag is set.
- [ ] Every gate in the table above has a status, a threshold, and an evidence item.
- [ ] `PRK-01` is confirmed in writing, or the park is marked open and carries an action, an owner, and a date.
- [ ] Park-level capacities come from the operator or utility, not from marketing material.
- [ ] The park scorecard is cached, and no park-level criterion is scored twice.
- [ ] The master plan status is checked by a field visit or an authority document.
- [ ] `TAL-07` has a low-base-high weight range confirmed by the client, or the weights are labelled "default, not confirmed".
- [ ] Park-level and regional benefits are counted once.
- [ ] No shortlisted park or lot has an open knock-out.
- [ ] Every unverified item carries the unverified marker.
- [ ] Overseas runs have a source pack per country, and no Korean value is used as a default.
