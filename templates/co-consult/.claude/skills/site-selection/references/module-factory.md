# Module F: Factory and Manufacturing Site

Use this module when the client places a production plant: where to build a new plant or relocate an existing one. Read `SKILL.md` and `criteria-catalogue.md` first. This file adds the type definition, the gates, the example weights, the anchors that differ, the common failure modes, and the checklist. It does not replace the stage definitions in `SKILL.md`.

## Type definition

| Item | Content |
|------|---------|
| Primary decision | Where to build or relocate a plant. |
| Placed asset | A production plant with a process, a headcount, and a utility load. |
| Dominant groups | INF (power, water, wastewater), TAL, BEN, LOG. |
| Candidate unit | Country, region, industrial park or planning district, parcel or lot. |
| Park-based flag | Often set. When set, stage S3 calls `module-industrial-park.md`. |
| Not this module | A warehouse (type L). A park-level choice with no plant yet (type I). A sales company (type E). |

## Stage meaning

| Stage | Candidate unit | What this module decides |
|-------|----------------|--------------------------|
| S1 | Country | Sanctions, foreign-investment, and repatriation gates. National labour rules (`TAL-07` a to d, f to h). National benefit programs. Skipped in a Korea-only run. |
| S2 | Province or metro region | Talent institutions and labour pool for the skill mix. Grid and water context. Hazards. Regional restrictions (`LND-06`). Regional benefit programs. |
| S3 | Industrial park or planning district | Park scorecard when the flag is set. Park-level power, water, and wastewater capacity from the operator or utility. Entry eligibility. |
| S4 | Parcel or lot | Title, zoning, soil, geotechnical, flood, developable area, expansion reserve. Time to operation. |
| S5 | Shortlist | Two or three sites with the gate table, the benefit package table, and the cost inputs. |

## Gates with thresholds

Every threshold comes from the requirement sheet or a statute. Write the number and its unit in the Site Brief at S0. A status is pass, fail, or open.

| Gate | Criterion | Threshold rule | Evidence required | Stage |
|------|-----------|----------------|-------------------|-------|
| Title | `LND-01` | Title or enforceable lease right is confirmed. No encumbrance blocks plant use. | Register extract. | S4 |
| Zoning | `LND-02` | The zoning and overlays allow manufacturing for the process class at the planned scale. | Authority document. | S3, S4 |
| Power | `INF-04` | Committed capacity at the ramp date is at or above `<MW>` in the requirement sheet. The connection lead time fits the time left before go-live. | Utility written reply. | S3, S4 |
| Process water | `INF-02` | Confirmed supply at the ramp date is at or above `<cubic meters per day>`. Quality meets the process specification. | Operator or utility reply, water quality report. | S3, S4 |
| Effluent | `INF-03` | A discharge consent or confirmed path exists for the effluent load and quality class of the process. | Operator or authority reply. | S3, S4 |
| Area | `LND-04` | Net developable area after setbacks and coverage limits is at or above `<square meters>`. | Authority limits, survey. | S4 |
| Permits | `LND-03` | All required establishment permits are identified. None is known to be refused. | Authority reply, statute text. | S3, S4 |
| Environmental approval | `ENV-01` | The assessment type is identified. No blocker is verified. | Authority reply. | S3, S4 |
| Soil | `ENV-02` | No unmitigated contamination above the applicable limit, or remediation is inside the client tolerance. | Third-party survey. | S4 |
| Hazard | `ENV-04` | The site is outside any hazard zone that the client or a statute bars for the plant. | Official hazard map. | S2, S4 |
| Emissions | `ENV-05` | The process can meet the boundary limits for emission, noise, and odour with standard abatement. | Statute text, engineering note from `technical-feasibility`. | S4 |
| Labour pool | `TAL-04` | The pool within commute reach covers the hiring plan for each skill tier at the ramp date. | Statistics with table ID. | S2 |
| Regional restriction | `LND-06` | No regional restriction bars the plant at the planned scale. | Statute text, authority reply. | S2 |
| Park entry | `PRK-01` | Applies when the flag is set. The operator confirms that the activity, investment size, and sale or lease form qualify. | Operator written confirmation. | S3 |
| Repatriation | `JUR-02` | Profits can leave in a convertible currency, with a documented time and cost. | Statute text, central bank source. | S1 |
| Foreign investment | `JUR-04` | The client's planned ownership share is allowed in the sector. Overseas only. | Statute text, investment authority reply. | S1 |
| Sanctions | `JUR-05` | No sanctions or export-control bar affects the group, its counterparties, or its goods. | Current official lists. | S1 |
| Benefit eligibility | `BEN-05` | Each program that the case depends on is confirmed in writing. | Authority letter. | S5 |

Promotion rule: a client-stated hard constraint turns any weighted criterion into a gate. A common one for this type is a shift pattern that a statutory hours cap would forbid (`TAL-07c`).

## Example weights

Weights are example starting values for type F (Factory/manufacturing). They are not benchmarks. The client confirms them at S0. A weight of 0 means the group or criterion does not apply to this type.

**Group weights (sum 100)**

| Group | Code | Weight |
|-------|------|-------:|
| Infrastructure (user-required) | INF | 18 |
| Talent and labour (user-required) | TAL | 18 |
| Benefit programs (user-required) | BEN | 12 |
| Land, legal, permitting | LND | 9 |
| Environment and hazard | ENV | 8 |
| Market and demand | MKT | 3 |
| Logistics and market access | LOG | 12 |
| Cost and economics | CST | 10 |
| Jurisdiction and risk | JUR | 5 |
| Community, ESG and safety | ESG | 3 |
| Park and operator | PRK | 2 |
| **Total** | | 100 |

**Infrastructure criteria (INF), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| INF-01 | Local road and site access | 14 |
| INF-02 | Water supply (quantity, quality) | 14 |
| INF-03 | Wastewater and sewage | 14 |
| INF-04 | Electricity capacity and connection | 16 |
| INF-05 | Power reliability | 10 |
| INF-06 | Energy cost and tariff | 10 |
| INF-07 | Renewable supply availability | 4 |
| INF-08 | Gas, steam, other utilities | 6 |
| INF-09 | Telecom and fibre | 4 |
| INF-10 | Waste handling | 8 |
| INF-11 | Fuel, resource, cooling-water access | 0 |
| **Total** | | 100 |

**Talent and labour criteria (TAL), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| TAL-01 | Universities and research institutions | 10 |
| TAL-02 | Vocational and technical schools | 14 |
| TAL-03 | Industry-academia programs | 12 |
| TAL-04 | Labour pool size and skill match | 20 |
| TAL-05 | Labour cost (wage level, non-wage cost) | 14 |
| TAL-06 | Turnover and retention | 8 |
| TAL-07 | Employment flexibility (`고용 유연성`) | 16 |
| TAL-08 | Expatriate living and cultural fit | 6 |
| **Total** | | 100 |

**Benefit program criteria (BEN), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| BEN-01 | Tax reductions | 30 |
| BEN-02 | Land provision and rent relief | 18 |
| BEN-03 | Subsidies and grants | 18 |
| BEN-04 | Infrastructure and utility support | 6 |
| BEN-05 | Eligibility fit and application timing | 8 |
| BEN-06 | Duration and clawback conditions | 8 |
| BEN-07 | Legal basis and certainty | 12 |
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

The PRK group applies only when the park-based flag is set. For a stand-alone parcel, remove it and renormalise the other groups to 100.

## Anchors that differ from the catalogue

| ID | Anchor change for type F |
|----|--------------------------|
| INF-03 | Class the effluent by load and by hazard. 0: no path for the effluent class. 25: path only after a new treatment plant with no commitment. 50: shared treatment with a capacity limit below the ramp load. 75: shared treatment with capacity at the ramp load. 100: shared treatment with capacity for the expansion plan, or on-site treatment already permitted. |
| INF-04 | Add the substation upgrade time. 0: no capacity and no upgrade plan. 25: upgrade planned, no date. 50: upgrade dated after the ramp date. 75: capacity at the ramp date. 100: capacity at the ramp date, with a second supply point and spare for the expansion plan. |
| TAL-04 | Split the hiring plan by skill tier. Score each tier, then weight the tiers by headcount. A pool that covers the operators but not the engineers scores the lower tier. |
| MKT-03 | Count only suppliers and customers whose delivery time or distance matters to the process, such as just-in-time parts or heavy inputs. |
| TAL-07 | Headcount is large and long-lived. In the base sub-factor weights, `a` (dismissal rules and cost) and `e` (bargaining) carry the most weight. Use the base weights unless the client states otherwise. |

## Common failure modes

| Failure | Symptom | Fix |
|---------|---------|-----|
| Utilities read from the park brochure | The shortlist site cannot supply the load at the ramp date. | Take capacity from the operator or utility in writing. Score marketing claims at grade C. |
| Wastewater checked last | A late fail on effluent after the parcel is chosen. | Run the effluent gate at S3, before the parcel stage. |
| Labour pool counted by headcount only | The pool exists, but not the skills. | Score each skill tier. Name the institutions and programs. |
| Benefits counted before eligibility is confirmed | The business case relies on a program the client cannot get. | Pass `BEN-05` in writing before the shortlist. Score negotiated items low on `BEN-07`. |
| Expansion ignored | The first phase fits and the second does not. | Score `LND-05`, and put the expansion plan in the requirement sheet. |
| Hazard mapped at region level only | A parcel in a flood zone enters the shortlist. | Score `ENV-04` at both region and parcel. |
| National labour rules ranked in a Korea-only run | Constant scores distort the weights. | Move the national `TAL-07` sub-factors to the profile. Rank on sub-factor `e` only. |
| Time to operation guessed | The go-live date is missed. | Compute `CST-04` by code from the lead times of permits, utility hookup, and construction. |

## Checklist

Tick each item before the module output goes to S5.

- [ ] The requirement sheet gives power, water, effluent, area, and headcount by skill tier, each with a unit.
- [ ] Every gate in the table above has a status, a threshold, and an evidence item.
- [ ] The park-based flag is set or cleared, and the PRK group follows it.
- [ ] Power and water capacities come from the operator or utility, not from marketing material.
- [ ] The effluent gate ran at S3.
- [ ] Talent institutions are named with programs and graduate counts.
- [ ] `TAL-07` has a low-base-high weight range confirmed by the client, or the weights are labelled "default, not confirmed".
- [ ] Benefit eligibility is confirmed in writing for each program the case depends on.
- [ ] `CST-04` is computed by code and compared with the go-live date.
- [ ] No shortlisted site has an open knock-out.
- [ ] Every unverified item carries the unverified marker.
- [ ] Overseas runs have a source pack per country, and no Korean value is used as a default.
