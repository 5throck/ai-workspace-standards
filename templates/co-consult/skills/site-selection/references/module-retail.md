# Module R: Retail Outlet and Trade Area

Use this module when the client places a store or service outlet: which trade area (`상권`) and which unit. Read `SKILL.md` and `criteria-catalogue.md` first. This file adds the type definition, the gates, the example weights, the anchors that differ, the common failure modes, and the checklist. It does not replace the stage definitions in `SKILL.md`.

## Type definition

| Item | Content |
|------|---------|
| Primary decision | Which trade area, and which store unit or lease space inside it. |
| Placed asset | A customer-facing outlet whose sales depend on footfall, catchment, and rent. |
| Dominant groups | MKT (catchment, footfall, competition, vitality), CST (rent), TAL (part-time labour). |
| Candidate unit | Country, metro area or city, trade area, store unit. |
| Park-based flag | Normally not set. The PRK group does not apply to this type. |
| Not this module | Market size and competitor profiling (`competitive-intelligence`). A distribution node (type L). A sales company (type E). |

Boundary: use population, footfall, and spending facts at the site. Do not size the market here. Take market size and the competitor set from `competitive-intelligence`.

## Stage meaning

| Stage | Candidate unit | What this module decides |
|-------|----------------|--------------------------|
| S1 | Country | Sanctions, foreign-investment, repatriation, and national retail-lease and labour rules. Skipped in a Korea-only run. |
| S2 | Metro area or city | Demand context, wage level, regional rent level, regional restrictions. |
| S3 | Trade area (`상권`) | Trade-area scorecard: catchment, footfall, anchors, competition, vitality, rent level. |
| S4 | Store unit or lease space | Unit-level access, frontage, net lettable area, lease terms, permits, rent-to-sales test. |
| S5 | Shortlist | Two or three units with the gate table, lease terms, and cost inputs. |

## Gates with thresholds

Every threshold comes from the requirement sheet, the plan sales, or a statute. Write the number and its unit in the Site Brief at S0.

| Gate | Criterion | Threshold rule | Evidence required | Stage |
|------|-----------|----------------|-------------------|-------|
| Use class | `LND-02` | The use class of the unit allows the retail format, including the operating activities (for example food service or alcohol sales if planned). | Authority document. | S4 |
| Lease right | `LND-01` | The lessor holds the right to let the unit. The lease term and the renewal right match the plan payback period in the requirement sheet. | Register extract, draft lease. | S4 |
| Catchment | `MKT-01` | Catchment demand is at or above the minimum that supports break-even sales in the requirement sheet. | Client data, official statistics, third-party study. | S3 |
| Rent-to-sales ceiling | `CST-01` | Total occupancy cost at plan sales is at or below the ceiling the client states at S0. Promoted from a weighted criterion by the client constraint. | Lease terms, client sales plan. | S4 |
| Net lettable area | `LND-04` | Net lettable area is at or above the area the format needs. | Floor plan, lease. | S4 |
| Operating hours | `LND-03` | Permits, building rules, and neighbour limits allow the operating hours the format needs. Promoted from a weighted criterion by the client constraint. | Authority reply, lease clauses. | S4 |
| Repatriation | `JUR-02` | Profits can leave in a convertible currency, with a documented time and cost. | Statute text, central bank source. | S1 |
| Foreign investment | `JUR-04` | The client's planned ownership share in retail is allowed. Overseas only. | Statute text, investment authority reply. | S1 |
| Sanctions | `JUR-05` | No sanctions or export-control bar affects the group, its counterparties, or its goods. | Current official lists. | S1 |
| Benefit eligibility | `BEN-05` | Each program that the case depends on is confirmed in writing. | Authority letter. | S5 |

## Example weights

Weights are example starting values for type R (Retail/trade area). They are not benchmarks. The client confirms them at S0. A weight of 0 means the group or criterion does not apply to this type.

**Group weights (sum 100)**

| Group | Code | Weight |
|-------|------|-------:|
| Infrastructure (user-required) | INF | 3 |
| Talent and labour (user-required) | TAL | 10 |
| Benefit programs (user-required) | BEN | 4 |
| Land, legal, permitting | LND | 10 |
| Environment and hazard | ENV | 3 |
| Market and demand | MKT | 42 |
| Logistics and market access | LOG | 8 |
| Cost and economics | CST | 15 |
| Jurisdiction and risk | JUR | 3 |
| Community, ESG and safety | ESG | 2 |
| Park and operator | PRK | 0 |
| **Total** | | 100 |

**Infrastructure criteria (INF), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| INF-01 | Local road and site access | 32 |
| INF-02 | Water supply (quantity, quality) | 6 |
| INF-03 | Wastewater and sewage | 6 |
| INF-04 | Electricity capacity and connection | 14 |
| INF-05 | Power reliability | 8 |
| INF-06 | Energy cost and tariff | 6 |
| INF-07 | Renewable supply availability | 2 |
| INF-08 | Gas, steam, other utilities | 0 |
| INF-09 | Telecom and fibre | 16 |
| INF-10 | Waste handling | 10 |
| INF-11 | Fuel, resource, cooling-water access | 0 |
| **Total** | | 100 |

**Talent and labour criteria (TAL), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| TAL-01 | Universities and research institutions | 0 |
| TAL-02 | Vocational and technical schools | 6 |
| TAL-03 | Industry-academia programs | 0 |
| TAL-04 | Labour pool size and skill match | 32 |
| TAL-05 | Labour cost (wage level, non-wage cost) | 22 |
| TAL-06 | Turnover and retention | 14 |
| TAL-07 | Employment flexibility (`고용 유연성`) | 26 |
| TAL-08 | Expatriate living and cultural fit | 0 |
| **Total** | | 100 |

**Benefit program criteria (BEN), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| BEN-01 | Tax reductions | 25 |
| BEN-02 | Land provision and rent relief | 0 |
| BEN-03 | Subsidies and grants | 25 |
| BEN-04 | Infrastructure and utility support | 0 |
| BEN-05 | Eligibility fit and application timing | 15 |
| BEN-06 | Duration and clawback conditions | 10 |
| BEN-07 | Legal basis and certainty | 25 |
| **Total** | | 100 |

**`TAL-07` sub-factor weights (sum 100)**

| Sub-factor | Weight |
|------------|-------:|
| a Hiring and dismissal rules and cost | 14 |
| b Fixed-term and dispatch/agency rules | 20 |
| c Working hours and overtime limits | 22 |
| d Minimum wage and wage-setting | 18 |
| e Collective bargaining and union strength | 6 |
| f Mandatory severance or notice | 6 |
| g Foreign worker and expatriate visa rules | 4 |
| h Statutory change risk | 10 |
| **Total** | 100 |

The PRK group does not apply. Its weight is 0. For this type, `MKT` carries the largest group weight.

## Anchors that differ from the catalogue

| ID | Anchor change for type R |
|----|--------------------------|
| MKT-01 | Measure the catchment by walking or driving time from the unit, not by a straight-line circle. Use GIS output from the client or a third party. Straight-line proxies are grade D and approximate. Fix the target from the format's required daily customers. |
| MKT-02 | Count competitors that serve the same need, not only the same category. Add the cannibalisation of the client's own nearby units. 0: new unit would take more than half of an existing own unit's sales (client estimate). 100: no competing or own unit in the catchment. |
| MKT-04 | Observe footfall at the opening hours the format needs, on weekdays and weekends. 0: declining, vacant units, no anchor. 25: weak, anchors leaving. 50: stable, one anchor. 75: growing, several anchors. 100: strong and growing, with anchors that match the target customers. |
| CST-01 | Score the rent-to-sales ratio at plan sales. Lower is better. Floor: the client ceiling. Target: the client's target. Include service charges and key money or deposits, if any, as one occupancy cost. |
| INF-01 | Score pedestrian and vehicle access to the unit, not only road capacity. 0: no direct access. 100: direct access from the main flow, with a second approach. |
| INF-09 | Score the connectivity that the format needs, such as payment systems and delivery apps. 0: no usable service. 25: unreliable service. 50: standard business service. 75: standard service with a backup link. 100: redundant service from two carriers. |
| TAL-07 | Retail depends on part-time and fixed-term labour. Use the retail sub-factor weights above. Sub-factors `c` (hours), `b` (fixed-term and agency work), and `d` (wage floor) carry the most weight. |

## Common failure modes

| Failure | Symptom | Fix |
|---------|---------|-----|
| Straight-line radius used as the catchment | Demand overstated across rivers, highways, or rail lines. | Use travel-time catchments from GIS. Grade straight-line proxies D. |
| Footfall counted at the wrong hours | High counts at hours when the format is closed. | Count at the format's opening hours, on weekdays and weekends. |
| Rent set against list sales, not plan sales | The unit looks cheap, then fails the rent-to-sales ceiling. | Test the ceiling at plan sales, and at a lower downside sales case. Compute by code. |
| Own-unit cannibalisation ignored | New unit lifts the network count and lowers network sales. | Score `MKT-02` with the client's own units in the catchment. |
| Lease right and renewal not checked | The tenancy ends before payback. | Gate `LND-01` on lease term and renewal right against the payback period. |
| Trade area life-cycle missed | The client enters a declining trade area. | Score `MKT-04` on trend and anchor stability, not on current counts alone. |
| Market size recomputed here | A second, conflicting market figure appears. | Read market size from `competitive-intelligence`. |
| Staffing cost taken from average wages | Local part-time rules and wage floor are missed. | Score `TAL-05` and `TAL-07c`, `TAL-07d` with sources. |

## Checklist

Tick each item before the module output goes to S5.

- [ ] The requirement sheet gives the format, net area, operating hours, daily customers or sales needed, and the rent-to-sales ceiling.
- [ ] Every gate in the table above has a status, a threshold, and an evidence item.
- [ ] The catchment uses travel time. Any straight-line proxy is graded D and labelled "approximate".
- [ ] Market size comes from `competitive-intelligence`, not from this run.
- [ ] Footfall counts are dated and taken at the format's opening hours.
- [ ] The rent-to-sales ratio is computed by code at plan sales and at a downside case.
- [ ] Own-unit cannibalisation is scored.
- [ ] Lease term and renewal right are checked against the payback period.
- [ ] `TAL-07` has a low-base-high weight range confirmed by the client, or the weights are labelled "default, not confirmed".
- [ ] No shortlisted unit has an open knock-out.
- [ ] Every unverified item carries the unverified marker.
- [ ] Overseas runs have a source pack per country, and no Korean value is used as a default.
