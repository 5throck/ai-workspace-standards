# Module L: Logistics and Warehouse Node

Use this module when the client places a distribution hub, warehouse, or fulfilment node: where one node of a network should go. Read `SKILL.md` and `criteria-catalogue.md` first. This file adds the type definition, the gates, the example weights, the anchors that differ, the common failure modes, and the checklist. It does not replace the stage definitions in `SKILL.md`.

## Type definition

| Item | Content |
|------|---------|
| Primary decision | Where to place one network node. |
| Placed asset | A storage, cross-dock, or fulfilment facility with trucks, docks, and shift labour. |
| Dominant groups | LOG (port, interchange, rail, air), MKT-01 (delivery radius), TAL (shift labour). |
| Candidate unit | Country, region, logistics park or district, parcel. |
| Park-based flag | Set when the node sits in a logistics or industrial park. |
| Not this module | How many nodes the network needs, or which roles they play. That is out of scope in v1.0.0. A production plant (type F). |

Boundary: the service promise and the demand map come from the client or from `competitive-intelligence`. This run places one node against them.

## Stage meaning

| Stage | Candidate unit | What this module decides |
|-------|----------------|--------------------------|
| S1 | Country | Sanctions, repatriation, customs and trade-zone context, national labour rules. Skipped in a Korea-only run. |
| S2 | Region | Gateway access (port, interchange, rail, air), labour pool for shift work, regional restrictions on warehousing. |
| S3 | Logistics park or district | Park scorecard when the flag is set. Delivery-radius coverage. Night-operation and truck-traffic rules. |
| S4 | Parcel | Title, zoning for warehousing, dock and yard layout fit, flood exposure, power for automation or cold chain. |
| S5 | Shortlist | Two or three sites with the gate table, delivery-radius coverage, and cost inputs. |

## Gates with thresholds

Every threshold comes from the requirement sheet or a statute. Write the number and its unit in the Site Brief at S0.

| Gate | Criterion | Threshold rule | Evidence required | Stage |
|------|-----------|----------------|-------------------|-------|
| Warehouse zoning | `LND-02` | The zoning allows warehousing and the planned goods class, including any hazardous or temperature-controlled storage. | Authority document. | S3, S4 |
| Title | `LND-01` | Title or enforceable lease right is confirmed. No encumbrance blocks warehouse use. | Register extract. | S4 |
| Truck access | `INF-01` | The design vehicle reaches the site inside the travel-time or route limit in the requirement sheet, without restricted roads. | Route survey, authority road rules. | S4 |
| Interchange time | `LOG-02` | Travel time to the nearest suitable interchange is at or below `<minutes>`. Computed by code from route data. | Official road data, route computation. | S3, S4 |
| Shift labour | `TAL-04` | The pool within commute reach covers the shift plan headcount at the ramp date, on all shifts. | Statistics with table ID. | S2 |
| Night operation | `LND-03` | Permits and neighbour rules allow the night and weekend operating pattern in the requirement sheet. Promoted from a weighted criterion by the client constraint. | Authority reply, local rules. | S3, S4 |
| Area and layout | `LND-04` | Net developable area after setbacks fits the building footprint, dock count, and yard in the requirement sheet. | Authority limits, site plan. | S4 |
| Permits | `LND-03` | All required non-environmental permits are identified. None is known to be refused. | Authority reply. | S3, S4 |
| Regional restriction | `LND-06` | No regional restriction bars warehousing at the planned scale. | Statute text, authority reply. | S2 |
| Stored-goods hazard | `ENV-04` | The site is outside the flood and other hazard zones that would put the stored goods at risk beyond the client tolerance. | Official hazard map. | S2, S4 |
| Soil | `ENV-02` | No unmitigated contamination above the applicable limit, or remediation is inside the client tolerance. | Third-party survey. | S4 |
| Park entry | `PRK-01` | Applies when the flag is set. The operator confirms that warehousing and the lease form qualify. | Operator written confirmation. | S3 |
| Repatriation | `JUR-02` | Profits can leave in a convertible currency, with a documented time and cost. | Statute text, central bank source. | S1 |
| Foreign investment and sanctions | `JUR-04`, `JUR-05` | Ownership share allowed (overseas only). No sanctions or export-control bar. | Statute text, current official lists. | S1 |
| Benefit eligibility | `BEN-05` | Each program that the case depends on is confirmed in writing. | Authority letter. | S5 |

## Example weights

Weights are example starting values for type L (Logistics/warehouse). They are not benchmarks. The client confirms them at S0. A weight of 0 means the group or criterion does not apply to this type.

**Group weights (sum 100)**

| Group | Code | Weight |
|-------|------|-------:|
| Infrastructure (user-required) | INF | 12 |
| Talent and labour (user-required) | TAL | 12 |
| Benefit programs (user-required) | BEN | 8 |
| Land, legal, permitting | LND | 10 |
| Environment and hazard | ENV | 6 |
| Market and demand | MKT | 10 |
| Logistics and market access | LOG | 28 |
| Cost and economics | CST | 8 |
| Jurisdiction and risk | JUR | 3 |
| Community, ESG and safety | ESG | 2 |
| Park and operator | PRK | 1 |
| **Total** | | 100 |

**Infrastructure criteria (INF), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| INF-01 | Local road and site access | 34 |
| INF-02 | Water supply (quantity, quality) | 4 |
| INF-03 | Wastewater and sewage | 5 |
| INF-04 | Electricity capacity and connection | 14 |
| INF-05 | Power reliability | 8 |
| INF-06 | Energy cost and tariff | 8 |
| INF-07 | Renewable supply availability | 4 |
| INF-08 | Gas, steam, other utilities | 2 |
| INF-09 | Telecom and fibre | 13 |
| INF-10 | Waste handling | 8 |
| INF-11 | Fuel, resource, cooling-water access | 0 |
| **Total** | | 100 |

**Talent and labour criteria (TAL), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| TAL-01 | Universities and research institutions | 0 |
| TAL-02 | Vocational and technical schools | 8 |
| TAL-03 | Industry-academia programs | 0 |
| TAL-04 | Labour pool size and skill match | 32 |
| TAL-05 | Labour cost (wage level, non-wage cost) | 22 |
| TAL-06 | Turnover and retention | 14 |
| TAL-07 | Employment flexibility (`고용 유연성`) | 24 |
| TAL-08 | Expatriate living and cultural fit | 0 |
| **Total** | | 100 |

**Benefit program criteria (BEN), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| BEN-01 | Tax reductions | 25 |
| BEN-02 | Land provision and rent relief | 25 |
| BEN-03 | Subsidies and grants | 15 |
| BEN-04 | Infrastructure and utility support | 5 |
| BEN-05 | Eligibility fit and application timing | 10 |
| BEN-06 | Duration and clawback conditions | 8 |
| BEN-07 | Legal basis and certainty | 12 |
| **Total** | | 100 |

**`TAL-07` sub-factor weights (sum 100)**

| Sub-factor | Weight |
|------------|-------:|
| a Hiring and dismissal rules and cost | 16 |
| b Fixed-term and dispatch/agency rules | 18 |
| c Working hours and overtime limits | 20 |
| d Minimum wage and wage-setting | 10 |
| e Collective bargaining and union strength | 14 |
| f Mandatory severance or notice | 8 |
| g Foreign worker and expatriate visa rules | 6 |
| h Statutory change risk | 8 |
| **Total** | 100 |

The PRK group applies only when the park-based flag is set. For a stand-alone parcel, remove it and renormalise the other groups to 100. For this type, `LOG` carries the largest group weight.

## Anchors that differ from the catalogue

| ID | Anchor change for type L |
|----|--------------------------|
| INF-01 | Score the yard, turning radius, dock approach, and queueing space for the design vehicle. 0: the design vehicle cannot enter. 25: entry only with road works. 50: entry with queueing on public road at peak. 75: entry with on-site queueing space. 100: entry from two directions with on-site queueing space. |
| LOG-02 | Compute the travel time to the interchange by code, for the design vehicle, at the client's peak hour. Use the official road network data. Floor: the limit in the requirement sheet. Target: the client's target. |
| MKT-01 | Score delivery-radius coverage: the share of the demand map reachable inside the service time. Use travel-time catchments from GIS. Floor: the minimum coverage in the requirement sheet. Target: the planned coverage. Straight-line proxies are grade D and approximate. |
| TAL-04 | Score each shift separately, and the weekend and peak-season headcount. A pool that covers the day shift but not the night shift scores the night shift. |
| INF-04 | Add the load for automation, charging, and cold chain. 0: no capacity. 100: capacity for the plan plus the expansion plan, with a second supply point for cold chain. |
| LND-04 | Score the footprint, clear height, dock count, and yard depth together. 100: all four meet the requirement sheet with room to expand. |
| TAL-07 | Shift work and agency labour drive the hub. Use the logistics sub-factor weights above. Sub-factors `b` (agency work) and `c` (hours) carry the most weight. |

## Common failure modes

| Failure | Symptom | Fix |
|---------|---------|-----|
| Coverage measured by straight-line radius | The node cannot meet the service time. | Use travel-time catchments at peak hour. Grade proxies D. |
| Interchange time taken from a map app once | The figure ignores peak-hour congestion and truck restrictions. | Compute by code from route data, and cite the source and the date. |
| Day-shift labour only | The night shift cannot be staffed. | Gate and score each shift. |
| Night rules found late | Permits bar the night pattern. | Gate the operating pattern at S3, before the parcel stage. |
| Layout not tested | The parcel fits the area but not the docks and yard. | Test the footprint, dock count, and yard with `LND-04` and `INF-01`. |
| Flood risk on stored goods ignored | Insurance and losses rise. | Score `ENV-04` and `ENV-07` at parcel level. |
| Network design done in this run | Node roles and counts change mid-run. | Take the network design as an input. Stop and ask the PM when it is open. |
| Hazardous-goods rules assumed | Zoning allows warehousing, but not the goods class. | Gate `LND-02` on the goods class. |

## Checklist

Tick each item before the module output goes to S5.

- [ ] The requirement sheet gives the service time, the demand map, the design vehicle, the shift plan, the footprint, and the dock count.
- [ ] Every gate in the table above has a status, a threshold, and an evidence item.
- [ ] Coverage and interchange times are computed by code from official network data.
- [ ] The labour pool is checked for each shift, including weekends and peak season.
- [ ] The night and weekend operating pattern is gated.
- [ ] The goods class is checked against zoning and insurance.
- [ ] `TAL-07` has a low-base-high weight range confirmed by the client, or the weights are labelled "default, not confirmed".
- [ ] The park-based flag is set or cleared, and the PRK group follows it.
- [ ] No shortlisted site has an open knock-out.
- [ ] Every unverified item carries the unverified marker.
- [ ] Overseas runs have a source pack per country, and no Korean value is used as a default.
