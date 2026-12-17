# Module E: Legal Entity (Sales, Purchasing, or Service)

Use this module when the client places a sales company (`판매법인`), a purchasing company (`구매법인`), or a service company (`서비스법인`) in another jurisdiction: which country, which sub-national regime, which entity form, and which registered base. Read `SKILL.md` and `criteria-catalogue.md` first. This file adds the type definition, how this type differs from physical sites, the gates, the example weights, the anchors that differ, the common failure modes, and the checklist. It does not replace the stage definitions in `SKILL.md`.

## Type definition

| Item | Content |
|------|---------|
| Primary decision | Which jurisdiction, and which entity form. |
| Placed asset | A company or branch that sells, buys, or serves, with a registered office and an operating base. |
| Dominant groups | JUR, BEN, TAL (employment flexibility, visas), MKT, CST. |
| Candidate unit | Country, sub-national jurisdiction or free zone, entity form, registered base. |
| Park-based flag | Not set. The PRK, LND, and ENV groups do not apply (weight 0). |
| Not this module | Whether to enter at all, and by which mode (organic, partnership, acquisition). Take that from `competitive-intelligence`. A physical plant (types F, L, D, P). |

The entry mode is decided upstream by `competitive-intelligence`. This module starts from that mode. It does not redo it.

## How this type differs from physical sites

| Dimension | Physical site types (F, R, L, D, P, I) | Legal entity (E) |
|-----------|----------------------------------------|------------------|
| Object chosen | A place | A jurisdiction plus an entity form plus a registered base |
| Funnel | Country, region, park or district, parcel | Country, sub-national regime, entity form, registered office |
| Stage S3 | Park, district, or trade area | Entity form: subsidiary, branch, representative or liaison office, joint venture |
| Dominant criteria | INF, LND, ENV, LOG, MKT | JUR (tax treaties, repatriation, foreign-investment rules, data rules), `TAL-07`, BEN, MKT |
| Typical knock-outs | Zoning, power, water, permits | Sanctions, ownership bar, repatriation bar, licence unavailable, data localisation |
| Form comparison | None | Seven entity-form criteria `EF-01` to `EF-07` |
| Sub-types | None | Sales entity, purchasing entity, service entity (weights shift) |
| Handoff | Sites to `investment-feasibility-review` | (country, form, location) packages to `investment-feasibility-review`, and tax inputs to `financial-modeling` |

## Stage meaning

| Stage | Candidate unit | What this module decides |
|-------|----------------|--------------------------|
| S1 | Country | The main stage. Sanctions, foreign-investment, repatriation, tax treaties, `TAL-07` national sub-factors, data rules, national benefit programs. In a Korea-only run (for example, a foreign client placing an entity in Korea), record "S1 skipped" and use the jurisdiction profile. |
| S2 | Sub-national jurisdiction, free zone, or special regime | Regional regimes and benefit programs, regional wage level, union context (`TAL-07e`), talent institutions. |
| S3 | Entity form | Entity-form matrix with the `EF` criteria. The forms are compared per shortlisted country. They do not merge into the site composite. |
| S4 | Registered office and operating base | Office location, road and telecom access, rent, local staffing, visas. |
| S5 | Shortlist | Two or three (country, form, location) packages with the gate table, the benefit package table, and the tax inputs. |

## Sub-types

The sub-type changes the emphasis. It does not add weights.

| Sub-type | Raise the emphasis on |
|----------|-----------------------|
| Sales entity (`판매법인`) | `MKT-01`, `LOG-05`, distribution licence (`EF-04`), repatriation path (`EF-05`) |
| Purchasing entity (`구매법인`) | Supplier base (`MKT-03`), export control (`JUR-05`), FX payment (`JUR-02`), licence (`EF-04`), tax treatment (`EF-02`) |
| Service entity (`서비스법인`) | `TAL` criteria, data rules (`JUR-08`), permanent-establishment exposure (`EF-02`, `JUR-03`), set-up time (`EF-03`) |

## Gates with thresholds

Every threshold comes from the requirement sheet or a statute. Write the number and its unit in the Site Brief at S0. Counsel confirms the legal and tax facts before the report is final.

| Gate | Criterion | Threshold rule | Evidence required | Stage |
|------|-----------|----------------|-------------------|-------|
| Sanctions and export control | `JUR-05` | No sanctions or export-control bar affects the client group, its counterparties, or its goods and technology. | Current official lists, counsel note. | S1 |
| Ownership and sector bar | `JUR-04` | The planned ownership share is allowed for the activity. Where screening applies, the screening outcome is not a bar. | Statute text, investment authority reply. | S1 |
| Repatriation | `JUR-02` | Dividends, fees, and royalties can leave in a convertible currency, with a documented time and cost. | Statute text, central bank source. | S1 |
| Entity form and substance | `JUR-06` | The form needed for the activity is available. Capital, local director, and licence requirements can be met. | Statute text, registry reply. | S1, S3 |
| Licence for the activity | `EF-04` | The chosen form can hold the licence needed for sales, purchasing, or service. | Licensing authority reply. | S3 |
| Staffing plan | `TAL-07` | The client's stated staffing plan is legal in the jurisdiction: hire, dismiss, and sponsor. | Statute text, labour authority reply, counsel note. | S1 |
| Data rules | `JUR-08` | Applies to service entities. The data-localisation, cross-border, and cyber rules can be met by the planned service design. | Statute text, counsel note. | S1 |
| Benefit eligibility | `BEN-05` | Each program that the case depends on is confirmed in writing. | Authority letter. | S5 |

Promotion rule: a client-stated hard constraint turns any weighted criterion into a gate. A common one for this type is a maximum set-up time (`EF-03`).

## Example weights

Weights are example starting values for type E (Legal entity). They are not benchmarks. The client confirms them at S0. A weight of 0 means the group or criterion does not apply to this type.

**Group weights (sum 100)**

| Group | Code | Weight |
|-------|------|-------:|
| Infrastructure (user-required) | INF | 2 |
| Talent and labour (user-required) | TAL | 14 |
| Benefit programs (user-required) | BEN | 12 |
| Land, legal, permitting | LND | 0 |
| Environment and hazard | ENV | 0 |
| Market and demand | MKT | 14 |
| Logistics and market access | LOG | 4 |
| Cost and economics | CST | 12 |
| Jurisdiction and risk | JUR | 40 |
| Community, ESG and safety | ESG | 2 |
| Park and operator | PRK | 0 |
| **Total** | | 100 |

**Infrastructure criteria (INF), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| INF-01 | Local road and site access | 20 |
| INF-02 | Water supply (quantity, quality) | 0 |
| INF-03 | Wastewater and sewage | 0 |
| INF-04 | Electricity capacity and connection | 10 |
| INF-05 | Power reliability | 10 |
| INF-06 | Energy cost and tariff | 0 |
| INF-07 | Renewable supply availability | 0 |
| INF-08 | Gas, steam, other utilities | 0 |
| INF-09 | Telecom and fibre | 60 |
| INF-10 | Waste handling | 0 |
| INF-11 | Fuel, resource, cooling-water access | 0 |
| **Total** | | 100 |

**Talent and labour criteria (TAL), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| TAL-01 | Universities and research institutions | 8 |
| TAL-02 | Vocational and technical schools | 2 |
| TAL-03 | Industry-academia programs | 4 |
| TAL-04 | Labour pool size and skill match | 16 |
| TAL-05 | Labour cost (wage level, non-wage cost) | 14 |
| TAL-06 | Turnover and retention | 8 |
| TAL-07 | Employment flexibility (`고용 유연성`) | 36 |
| TAL-08 | Expatriate living and cultural fit | 12 |
| **Total** | | 100 |

**Benefit program criteria (BEN), sum 100 inside the group**

| ID | Criterion | Weight |
|----|-----------|-------:|
| BEN-01 | Tax reductions | 40 |
| BEN-02 | Land provision and rent relief | 0 |
| BEN-03 | Subsidies and grants | 15 |
| BEN-04 | Infrastructure and utility support | 0 |
| BEN-05 | Eligibility fit and application timing | 10 |
| BEN-06 | Duration and clawback conditions | 10 |
| BEN-07 | Legal basis and certainty | 25 |
| **Total** | | 100 |

**`TAL-07` sub-factor weights (sum 100)**

| Sub-factor | Weight |
|------------|-------:|
| a Hiring and dismissal rules and cost | 22 |
| b Fixed-term and dispatch/agency rules | 10 |
| c Working hours and overtime limits | 6 |
| d Minimum wage and wage-setting | 6 |
| e Collective bargaining and union strength | 8 |
| f Mandatory severance or notice | 14 |
| g Foreign worker and expatriate visa rules | 20 |
| h Statutory change risk | 14 |
| **Total** | 100 |

**Entity-form criteria (EF, sum 100)**

| ID | Criterion | Weight |
|----|-----------|-------:|
| EF-01 | Liability and control (shield, governance, reserved matters) | 15 |
| EF-02 | Tax treatment of the form (permanent-establishment exposure, branch profit versus dividend withholding) | 20 |
| EF-03 | Set-up time and minimum capital | 10 |
| EF-04 | Licence eligibility for the activity (sales, purchasing, or service) | 15 |
| EF-05 | Repatriation path by form (dividend, fee, royalty, branch remittance) | 20 |
| EF-06 | Ownership and partner constraints (caps by form, partner availability, deadlock) | 10 |
| EF-07 | Exit and wind-up ease | 10 |
| **Total** | | 100 |

The PRK, LND, and ENV groups have weight 0 for this type. The INF group applies mainly through `INF-01`, `INF-04`, `INF-05`, and `INF-09` for the registered base. The EF weights apply to the entity-form matrix only. They do not merge into the site composite.

## Anchors that differ from the catalogue

| ID | Anchor change for type E |
|----|--------------------------|
| TAL-07 | Type E has the highest dependence. Use the legal-entity sub-factor weights above. In the sub-factor weights above, `a` (hiring and dismissal, 22) and `g` (foreign staff visas, 20) carry the most weight, followed by `f` and `h` (14 each). Apply the gate on the staffing plan first. |
| JUR-03 | Score tax treaties, withholding, permanent-establishment exposure, transfer-pricing rules, and indirect tax together for the planned flows. Use counsel and the tax authority text. |
| JUR-02 | Score each flow the entity needs: dividends, fees, royalties, loan interest. Score the weakest flow unless the client weights the flows. |
| MKT-01 | For a sales entity, score the demand reachable from the base. Take the market size from `competitive-intelligence`. Do not recompute it. |
| LOG-05 | For a sales or purchasing entity, score customs, free-zone, and trade-agreement access for the goods in the plan. |
| INF-09 | Score the connectivity of the registered base. 50: standard business service. 100: redundant service where the activity depends on it. For a sales or purchasing entity, candidates often tie. Apply the constant rule when they do. |
| EF-01 to EF-07 | Use the catalogue anchors. Score each form inside one country. Do not compare forms across countries. Pair each shortlisted country with its best form. |

## Common failure modes

| Failure | Symptom | Fix |
|---------|---------|-----|
| Entry mode reopened | The run debates acquisition versus build again. | Read the entry mode from `competitive-intelligence`. Do not redo it. |
| Form chosen before the country | A form that suits one country is assumed everywhere. | Compare forms per country with the `EF` criteria, after the country gates. |
| Forms merged into the site composite | A form that is a different alternative inflates a country's score. | Keep the `EF` matrix separate. Pair each country with its best form. |
| Treaty network assumed | Withholding is higher than planned. | Verify treaty text and rates from the source. Mark gaps unverified. |
| Staffing plan not tested | The plan needs a dismissal or visa the law does not allow. | Run the `TAL-07` gate at S1. |
| Korean rules used as defaults | Overseas labour, tax, or data rules are wrong. | Use the per-country source pack. Mark gaps unverified. |
| Counsel not named | The report presents legal facts as settled. | State the counsel dependency in the report. Mark each legal fact verified or unverified. |
| Permanent-establishment exposure missed | A service or sales team creates a taxable presence. | Score `EF-02` and `JUR-03` together. |

## Checklist

Tick each item before the module output goes to S5.

- [ ] The sub-type is stated: sales, purchasing, or service.
- [ ] The entry mode is read from `competitive-intelligence`, with its date.
- [ ] The country list has at most three countries, and each has a source pack.
- [ ] Every gate in the table above has a status, a threshold, and an evidence item.
- [ ] Sanctions and ownership gates ran first at S1, with sources.
- [ ] The `EF` matrix is built per country and kept out of the site composite.
- [ ] The `TAL-07` staffing-plan gate ran. The weight range is confirmed by the client, or the weights are labelled "default, not confirmed".
- [ ] Each flow in `JUR-02` is scored.
- [ ] Legal and tax facts are marked verified or unverified. Counsel confirmation is stated in the report.
- [ ] Each package pairs a country, an entity form, and a location. Tax inputs go to `financial-modeling`.
- [ ] No shortlisted package has an open knock-out.
- [ ] No Korean value is used as an overseas default.
