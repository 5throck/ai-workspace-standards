# Module D: Data Center Campus

Use this module when the client places a data center campus: which location. Read `SKILL.md` and `criteria-catalogue.md` first. This file adds the type definition, the gates, the example weights, the anchors that differ, the common failure modes, and the checklist. It does not replace the stage definitions in `SKILL.md`.

## Type definition

| Item | Content |
|------|---------|
| Primary decision | Which campus location. |
| Placed asset | A campus with a large, continuous power load, cooling, and diverse network connections. Few operating staff. |
| Dominant groups | INF (power capacity and reliability, fibre, water), ENV (hazard, climate), JUR (data rules). |
| Candidate unit | Country, region, park or district, parcel. |
| Park-based flag | Set when the campus sits in an industrial or technology park. |
| Not this module | Edge sites that depend on a user catchment (type R or L logic). A power plant that supplies the campus (type P). Engineering design (`solution-design`). |

Boundary: the technical thresholds for power, cooling, and fibre come from the requirement sheet. The `solutions-architect` agent advises on them. This run does not design the facility.

## Stage meaning

| Stage | Candidate unit | What this module decides |
|-------|----------------|--------------------------|
| S1 | Country | Data-localisation and cross-border data rules, sanctions and export control, repatriation, national energy and renewable context. Skipped in a Korea-only run. |
| S2 | Region | Grid context and queue for large loads, fibre routes and carriers, climate for cooling, hazards, regional restrictions, talent for specialist staff. |
| S3 | Park or district | Park scorecard when the flag is set. Substation and feeder capacity. Two-feed and two-route tests. Water for cooling. |
| S4 | Parcel | Title, zoning, geotechnical, flood, developable area, utility hookup lead times. |
| S5 | Shortlist | Two or three sites with the gate table, the power-ramp match, and cost inputs. |

## Gates with thresholds

Every threshold comes from the requirement sheet or a statute. Write the number and its unit in the Site Brief at S0.

| Gate | Criterion | Threshold rule | Evidence required | Stage |
|------|-----------|----------------|-------------------|-------|
| Power ramp | `INF-04` | Committed capacity at each ramp date in the requirement sheet is at or above `<MW per phase>`. The connection lead time fits the time left before the first phase date. | Utility written reply with dates. | S3, S4 |
| Power feeds | `INF-05` | At least two diverse power feeds reach the site. | Utility written reply, single-line diagram. | S3, S4 |
| Fibre routes | `INF-09` | At least two physically diverse fibre routes reach the site, and the latency to the client's users or interconnection point is inside the limit. | Carrier letters, route diagrams. | S3, S4 |
| Cooling water | `INF-02` | Confirmed water supply meets the cooling design at the ramp dates. Applies when the design uses water. A water-free design records "not required" with the design reference. | Utility reply, design note from `technical-feasibility`. | S3, S4 |
| Flood | `ENV-04` | The site is outside the flood plain and the other hazard zones that the client bars for a campus. | Official hazard map. | S2, S4 |
| Ground | `ENV-03` | Bearing capacity and settlement risk allow the planned buildings at a mitigation cost inside the client tolerance. | Third-party geotechnical report. | S4 |
| Soil | `ENV-02` | No unmitigated contamination above the applicable limit, or remediation is inside the client tolerance. | Third-party survey. | S4 |
| Environmental approval | `ENV-01` | The assessment type is identified. No blocker is verified. | Authority reply. | S3, S4 |
| Data rules | `JUR-08` | The data-localisation, cross-border, and cyber rules can be met by the planned architecture and customer base. | Statute text, counsel confirmation. | S1 |
| Permits | `LND-03` | All required non-environmental permits are identified. None is known to be refused. | Authority reply. | S3, S4 |
| Area | `LND-04` | Net developable area fits the campus plan including generators, substations, and security setbacks. | Authority limits, site plan. | S4 |
| Zoning and title | `LND-01`, `LND-02` | Title or lease right is confirmed. Zoning allows a data center at the planned scale. | Register extract, authority document. | S4 |
| Regional restriction | `LND-06` | No regional restriction bars the load or the use. | Statute text, authority reply. | S2 |
| Park entry | `PRK-01` | Applies when the flag is set. The operator confirms that the use qualifies. | Operator written confirmation. | S3 |
| Repatriation, ownership, sanctions | `JUR-02`, `JUR-04`, `JUR-05` | Profits can leave. Ownership share allowed (overseas only). No sanctions or export-control bar. | Statute text, current official lists. | S1 |
| Benefit eligibility | `BEN-05` | Each program that the case depends on is confirmed in writing. | Authority letter. | S5 |

## Example weights

Weights are example starting values for type D (Data center). They are not benchmarks. The client confirms them at S0. A weight of 0 means the group or criterion does not apply to this type.

**Group weights (sum 100)**

| Group | Code | Weight |
|-------|------|-------:|
| Infrastructure (user-required) | INF | 33 |
| Talent and labour (user-required) | TAL | 8 |
| Benefit programs (user-required) | BEN | 10 |
| Land, legal, permitting | LND | 8 |
| Environment and hazard | ENV | 10 |
| Market and demand | MKT | 3 |
| Logistics and market access | LOG | 3 |
| Cost and economics | CST | 10 |
| Jurisdiction and risk | JUR | 8 |
| Community, ESG and safety | ESG | 5 |
| Park and operator | PRK | 2 |
| **Total** | | 100 |

**Infrastructure criteria (INF), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| INF-01 | Local road and site access | 4 |
| INF-02 | Water supply (quantity, quality) | 10 |
| INF-03 | Wastewater and sewage | 4 |
| INF-04 | Electricity capacity and connection | 30 |
| INF-05 | Power reliability | 20 |
| INF-06 | Energy cost and tariff | 12 |
| INF-07 | Renewable supply availability | 8 |
| INF-08 | Gas, steam, other utilities | 0 |
| INF-09 | Telecom and fibre | 12 |
| INF-10 | Waste handling | 0 |
| INF-11 | Fuel, resource, cooling-water access | 0 |
| **Total** | | 100 |

**Talent and labour criteria (TAL), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| TAL-01 | Universities and research institutions | 20 |
| TAL-02 | Vocational and technical schools | 16 |
| TAL-03 | Industry-academia programs | 10 |
| TAL-04 | Labour pool size and skill match | 10 |
| TAL-05 | Labour cost (wage level, non-wage cost) | 8 |
| TAL-06 | Turnover and retention | 6 |
| TAL-07 | Employment flexibility (`고용 유연성`) | 18 |
| TAL-08 | Expatriate living and cultural fit | 12 |
| **Total** | | 100 |

**Benefit program criteria (BEN), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| BEN-01 | Tax reductions | 35 |
| BEN-02 | Land provision and rent relief | 12 |
| BEN-03 | Subsidies and grants | 10 |
| BEN-04 | Infrastructure and utility support | 13 |
| BEN-05 | Eligibility fit and application timing | 8 |
| BEN-06 | Duration and clawback conditions | 8 |
| BEN-07 | Legal basis and certainty | 14 |
| **Total** | | 100 |

**`TAL-07` sub-factor weights (sum 100)**

| Sub-factor | Weight |
|------------|-------:|
| a Hiring and dismissal rules and cost | 12 |
| b Fixed-term and dispatch/agency rules | 8 |
| c Working hours and overtime limits | 22 |
| d Minimum wage and wage-setting | 6 |
| e Collective bargaining and union strength | 10 |
| f Mandatory severance or notice | 8 |
| g Foreign worker and expatriate visa rules | 24 |
| h Statutory change risk | 10 |
| **Total** | 100 |

The PRK group applies only when the park-based flag is set. For a stand-alone parcel, remove it and renormalise the other groups to 100. For this type, `INF` carries the largest group weight.

## Anchors that differ from the catalogue

| ID | Anchor change for type D |
|----|--------------------------|
| INF-04 | Score each phase. 0: no capacity and no date. 25: capacity promised, no written date. 50: capacity dated after the first phase. 75: capacity at the first phase date. 100: capacity at each phase date, with spare for the expansion plan. Take the lowest phase score unless the client weights the phases. |
| INF-05 | Use the catalogue anchors. Add the failure scenario: the loss of one feed must not cut the load. Document the transfer scheme. |
| INF-09 | Score latency to the client's users or interconnection point as well as route count. 0: no fibre. 25: one route. 50: two routes, one carrier. 75: two routes, two carriers, latency at the limit. 100: three or more diverse routes, latency inside the limit with margin. |
| INF-07 | Large loads often face a renewable requirement from customers. 0: no route. 100: a supply contract at the ramp date covers the client requirement in the requirement sheet. |
| ENV-06 | Score the ambient conditions against the cooling design. 0: conditions break the design. 50: standard design adequate. 100: conditions allow low-energy cooling for most of the year. |
| TAL-01 | Score the pipeline of specialist engineers, not the general labour pool. Operating headcount is small. |
| TAL-07 | Few staff, but 24-hour shifts and specialist foreign staff matter. Use the data center sub-factor weights above. Sub-factor `g` (foreign staff visas) carries the most weight. |

## Common failure modes

| Failure | Symptom | Fix |
|---------|---------|-----|
| Power promised, not committed | The first phase date slips by years. | Score only committed capacity with a written date. Treat a letter of interest as grade C. |
| Two feeds from one substation counted as diverse | A single fault cuts both feeds. | Ask for the single-line diagram. Score same-substation feeds at 75 at most. |
| Fibre routes share a duct | A single dig cuts both routes. | Ask the carriers for route diagrams. Score shared-duct routes as one route. |
| Cooling design not fixed | Water and climate scores are guesses. | Take the cooling design from the requirement sheet. Ask `solutions-architect`. |
| Data rules found late | The architecture breaks a localisation rule. | Gate `JUR-08` at S1, with counsel. |
| Flood plain accepted with mitigation promised | Mitigation cost exceeds the client tolerance. | Gate `ENV-04` with a cost estimate from a third party. |
| Renewable claim unverified | The customer requirement fails at audit. | Verify the supply contract or certificate source. Grade vendor claims C. |
| Staffing ignored | Visa lead times delay the opening. | Score `TAL-07g` and `TAL-08`, and add the lead time to `CST-04`. |

## Checklist

Tick each item before the module output goes to S5.

- [ ] The requirement sheet gives the power per phase with dates, the cooling design, the fibre and latency limits, and the data rules.
- [ ] Every gate in the table above has a status, a threshold, and an evidence item.
- [ ] Power capacity and dates come from the utility in writing.
- [ ] Two diverse feeds and two diverse fibre routes are shown by diagrams, not by statements.
- [ ] The cooling design is fixed, and the water and climate scores follow it.
- [ ] Data rules were checked by counsel or marked unverified.
- [ ] `TAL-07` has a low-base-high weight range confirmed by the client, or the weights are labelled "default, not confirmed".
- [ ] The park-based flag is set or cleared, and the PRK group follows it.
- [ ] `CST-04` is computed by code and compared with the first phase date.
- [ ] No shortlisted site has an open knock-out.
- [ ] Every unverified item carries the unverified marker.
- [ ] Overseas runs have a source pack per country, and no Korean value is used as a default.
