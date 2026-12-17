# Module P: Power Plant and Storage Site

Use this module when the client places a generation or storage plant of a given technology: where to site it. Read `SKILL.md` and `criteria-catalogue.md` first. This file adds the type definition, the gates, the example weights, the anchors that differ, the common failure modes, and the checklist. It does not replace the stage definitions in `SKILL.md`.

## Type definition

| Item | Content |
|------|---------|
| Primary decision | Where to site a plant of a stated technology and size. |
| Placed asset | A solar, wind, thermal, or battery storage plant. Fix the technology at S0. |
| Dominant groups | INF-11 (resource, fuel, cooling water), INF-04 (interconnection), ENV, ESG-01 (community), BEN-07 (tariff certainty). |
| Candidate unit | Country, region, planning district or park, parcel. |
| Park-based flag | Rarely set. Set when the plant sits in an industrial park. |
| Not this module | A data center that buys power (type D). The power-purchase economics (`financial-modeling`). Plant engineering design (`solution-design`). |

Meaning of `INF-04` for this type: interconnection capacity to the grid, not supply to the plant. Meaning of `INF-11`: it depends on the technology. The thresholds below are defined per technology.

## Stage meaning

| Stage | Candidate unit | What this module decides |
|-------|----------------|--------------------------|
| S1 | Country | Sanctions, foreign-ownership rules in the power sector, repatriation, tariff or offtake regime, national permitting model. Skipped in a Korea-only run. |
| S2 | Region | Resource level, grid area and connection queue, protected-area coverage, hazards, regional restrictions, community context. |
| S3 | Planning district or park | Resource at district scale, substation headroom, land-use designation, access for heavy transport. |
| S4 | Parcel | Title, land-use designation, resource at parcel scale, geotechnical, hazard, interconnection route, community, permits. |
| S5 | Shortlist | Two or three sites with the gate table, the interconnection path, the offtake or tariff basis, and cost inputs. |

## Resource, fuel, and cooling thresholds by technology (`INF-11`)

Floor and target come from the client's business case, not from this file. The floor is the resource level at which the case breaks even in the `financial-modeling` output. The target is the level the client plans for. Cite the dataset and its date for each resource value. Do not use a resource value from memory.

| Technology | Quantity to score | Source of the quantity | Gate rule |
|------------|-------------------|------------------------|-----------|
| Solar | Annual irradiance or modelled yield at the parcel | Official or third-party resource dataset, with the dataset ID and date | Fail below the break-even yield. Open when no parcel-level dataset exists. |
| Wind | Mean wind speed or modelled yield at hub height | Measured data or an official wind atlas, with the dataset ID and date | Fail below the break-even yield. Open when no measurement or model exists. |
| Thermal | Fuel delivery route and contract, plus cooling-water supply | Fuel supplier letter, water authority reply | Fail when delivery or cooling water cannot meet the plant demand at the ramp date. |
| Battery storage | Siting near the substation, and the grid service the plant sells | Grid operator reply, substation data | Fail when the connection point or the service eligibility is not available. |

## Gates with thresholds

Every threshold comes from the requirement sheet or a statute. Write the number and its unit in the Site Brief at S0.

| Gate | Criterion | Threshold rule | Evidence required | Stage |
|------|-----------|----------------|-------------------|-------|
| Resource | `INF-11` | The resource quantity is at or above the break-even level for the chosen technology (see the table above). | Cited resource dataset or measurement. | S2, S4 |
| Interconnection | `INF-04` | A grid connection path exists for `<MW>` at the planned date. The connection lead time fits the time left before commercial operation. | Grid operator written reply, queue position. | S3, S4 |
| Protected areas | `LND-02` | The parcel lies outside protected-area and exclusion overlays for the technology. | Authority document, official map. | S2, S4 |
| Land use | `LND-02` | The land-use designation allows generation at the planned scale. | Authority document. | S3, S4 |
| Title | `LND-01` | Title or enforceable lease right is confirmed for the full project life. | Register extract, draft lease. | S4 |
| Area | `LND-04` | Net developable area, after setbacks, is at or above `<hectares>`. | Authority limits, survey. | S4 |
| Permits | `LND-03` | All required non-environmental permits and licences are identified. None is known to be refused. | Authority reply, statute text. | S3, S4 |
| Environmental approval | `ENV-01` | The assessment type is identified. No blocker is verified. | Authority reply. | S3, S4 |
| Soil and ground | `ENV-02`, `ENV-03` | No unmitigated contamination above the applicable limit. Bearing capacity allows the foundations at a cost inside the client tolerance. | Third-party survey and geotechnical report. | S4 |
| Hazard | `ENV-04` | The site is outside the hazard zones that the client or a statute bars for the plant. | Official hazard map. | S2, S4 |
| Emission and noise | `ENV-05` | The plant can meet the boundary limits for emission, noise, and odour. | Statute text, engineering note. | S4 |
| Community | `ESG-01` | No organised opposition has a formal veto or a credible route to block the project. | Field survey, authority and local records. | S3, S4 |
| Regional restriction | `LND-06` | No regional restriction bars the plant. | Statute text, authority reply. | S2 |
| Cooling water | `INF-02` | Applies to thermal plants. Confirmed supply meets the cooling demand at the ramp date. | Water authority reply. | S3, S4 |
| Repatriation, ownership, sanctions | `JUR-02`, `JUR-04`, `JUR-05` | Profits can leave. Ownership share allowed in the power sector (overseas only). No sanctions or export-control bar. | Statute text, current official lists. | S1 |
| Benefit eligibility | `BEN-05` | Each program or tariff scheme that the case depends on is confirmed in writing. | Authority letter. | S5 |

## Example weights

Weights are example starting values for type P (Power plant). They are not benchmarks. The client confirms them at S0. A weight of 0 means the group or criterion does not apply to this type.

**Group weights (sum 100)**

| Group | Code | Weight |
|-------|------|-------:|
| Infrastructure (user-required) | INF | 22 |
| Talent and labour (user-required) | TAL | 4 |
| Benefit programs (user-required) | BEN | 10 |
| Land, legal, permitting | LND | 12 |
| Environment and hazard | ENV | 20 |
| Market and demand | MKT | 4 |
| Logistics and market access | LOG | 8 |
| Cost and economics | CST | 8 |
| Jurisdiction and risk | JUR | 6 |
| Community, ESG and safety | ESG | 4 |
| Park and operator | PRK | 2 |
| **Total** | | 100 |

**Infrastructure criteria (INF), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| INF-01 | Local road and site access | 6 |
| INF-02 | Water supply (quantity, quality) | 12 |
| INF-03 | Wastewater and sewage | 6 |
| INF-04 | Electricity capacity and connection | 20 |
| INF-05 | Power reliability | 6 |
| INF-06 | Energy cost and tariff | 2 |
| INF-07 | Renewable supply availability | 6 |
| INF-08 | Gas, steam, other utilities | 6 |
| INF-09 | Telecom and fibre | 2 |
| INF-10 | Waste handling | 6 |
| INF-11 | Fuel, resource, cooling-water access | 28 |
| **Total** | | 100 |

**Talent and labour criteria (TAL), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| TAL-01 | Universities and research institutions | 12 |
| TAL-02 | Vocational and technical schools | 24 |
| TAL-03 | Industry-academia programs | 10 |
| TAL-04 | Labour pool size and skill match | 14 |
| TAL-05 | Labour cost (wage level, non-wage cost) | 8 |
| TAL-06 | Turnover and retention | 8 |
| TAL-07 | Employment flexibility (`고용 유연성`) | 12 |
| TAL-08 | Expatriate living and cultural fit | 12 |
| **Total** | | 100 |

**Benefit program criteria (BEN), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| BEN-01 | Tax reductions | 25 |
| BEN-02 | Land provision and rent relief | 10 |
| BEN-03 | Subsidies and grants | 10 |
| BEN-04 | Infrastructure and utility support | 5 |
| BEN-05 | Eligibility fit and application timing | 8 |
| BEN-06 | Duration and clawback conditions | 12 |
| BEN-07 | Legal basis and certainty | 30 |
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

The PRK group applies only when the park-based flag is set. For a stand-alone parcel, remove it and renormalise the other groups to 100. For this type, `INF`, `ENV`, and `LND` carry most of the weight.

## Anchors that differ from the catalogue

| ID | Anchor change for type P |
|----|--------------------------|
| INF-11 | Use the form Q, with the floor and target from the technology table. Score the resource at parcel scale. A district-scale value is grade C. |
| INF-04 | Score the interconnection path. 0: no path. 25: a path needs a major grid reinforcement with no commitment. 50: a path with a reinforcement dated after the planned date. 75: a path at the planned date. 100: a path at the planned date, with spare for an extension, and a queue position confirmed in writing. |
| INF-05 | Score grid quality as the stability of the connection point. Weak grids may curtail output. 0: documented frequent curtailment. 100: strong grid with no curtailment history. |
| BEN-07 | Tariff or offtake certainty drives the case. 0: no offtake. 25: offtake under negotiation. 50: offtake signed with price review rights. 75: statutory tariff with discretion in award. 100: statutory tariff or signed long-term offtake, with no history of retroactive change. |
| ESG-01 | 0: active blocking opposition. 25: documented opposition with a route to block. 50: opposition without a blocking route. 75: consulted with minor concerns. 100: documented local support or benefit-sharing agreed. |
| TAL-02 | Score the pipeline of skilled technicians for operations and maintenance. The operating crew is small. |
| TAL-07 | Construction and foreign contractor visas matter more than operating headcount. Use the base sub-factor weights above, and read sub-factor `g` against the construction plan. |

## Common failure modes

| Failure | Symptom | Fix |
|---------|---------|-----|
| Resource from a coarse map | The yield is overstated at the parcel. | Use parcel-scale data or measurement. Grade coarse data C. |
| Grid path assumed | The connection takes years longer than planned. | Get the grid operator's written reply and queue position. |
| Protected areas checked at region level only | The parcel falls inside an exclusion overlay. | Gate `LND-02` at parcel level with the official map. |
| Tariff or offtake treated as certain | The case fails when the scheme changes. | Score `BEN-07` on the legal basis and the history of change. |
| Community engaged late | Opposition blocks the permit. | Run `ESG-01` at S3 with a field survey. |
| Curtailment ignored | The plant sells less than the yield. | Score `INF-05`, and pass the curtailment risk to the review. |
| Technology not fixed at S0 | Thresholds shift between runs. | Fix the technology and size in the Site Brief. |
| Transport route not checked | Heavy components cannot reach the parcel. | Check the route in `INF-01`. |

## Checklist

Tick each item before the module output goes to S5.

- [ ] The technology, size, and planned date are fixed in the Site Brief.
- [ ] The resource floor and target come from the `financial-modeling` output, with the dataset cited.
- [ ] Every gate in the table above has a status, a threshold, and an evidence item.
- [ ] The interconnection path has a written grid operator reply or is an open gate.
- [ ] Protected-area and exclusion overlays are checked at parcel level.
- [ ] The tariff or offtake basis and its legal certainty are recorded.
- [ ] A field survey informs `ESG-01`.
- [ ] `TAL-07` has a low-base-high weight range confirmed by the client, or the weights are labelled "default, not confirmed".
- [ ] The park-based flag is set or cleared, and the PRK group follows it.
- [ ] No shortlisted site has an open knock-out.
- [ ] Every unverified item carries the unverified marker.
- [ ] Overseas runs have a source pack per country, and no Korean value is used as a default.
