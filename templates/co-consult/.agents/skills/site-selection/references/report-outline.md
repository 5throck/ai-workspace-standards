# Site Selection Report Outline

Use this outline for the report that the `site-selection` skill produces. Read `SKILL.md` first. The stage definitions, the scoring method, and the evidence rules live there.

## Output destination

Do not hard-code output paths. Read the Output Destination Mapping in `docs/co-consult.context.md` (Domain Rule 6) before saving any file.

- The existing Strategy Analyst row for research findings applies. No new mapping row is needed.
- Name the report `{topic}-site-selection-{YYYY-MM-DD}_ko.md`. Use `site-selection` as the `{report-type}` token.
- Name the scoring workbook, the score table, and the script with the same stem plus `-model` and the file's own extension.
- Save supporting source material under the Strategy Analyst references row of the same table.
- Write the report in Korean with the `_ko.md` suffix, unless the client explicitly requests English (Domain Rule 7).
- Use the Korean terms of the `site_selection_terms` category in `docs/terms-ko.json` (Domain Rule 10). Show the catalogue ID beside each criterion name, for example `고용 유연성 (TAL-07)`. In a mixed-audience report, write the Korean term with its English gloss at first use.
- Statute, program, and park names use the official wording returned by `k-law` or the authority. They never come from the glossary.
- Never publish directly. Hand the approved report to `communications-lead`.

## Structure rule

The report has one fixed outline.

- A Korea-only run has no country ranking. Section 4 is a jurisdiction profile without ranking.
- For type E, section 6 holds the entity-form matrix, and section 7 holds the registered base ranking. The entity-form criteria do not merge into the site composite.
- A hybrid engagement (primary and secondary type) shares sections 1 to 4 and repeats sections 5 to 12 for each type.
- Counsel confirms legal and tax facts before the report is final. State this dependency in section 13.

## Report outline

| # | Section | Source stage |
|---|---------|--------------|
| 1 | Executive summary: the shortlist first, then the five decisions (type, geography, leader, stability, conditions) | S5 |
| 2 | Site Brief: type, geography, requirement sheet, knock-out list, weights with rationale | S0 |
| 3 | Funnel summary: candidates in and out per stage, cut reasons | S1 to S4 |
| 4 | Jurisdiction profile (Korea-only: profile without ranking). Includes the employment-flexibility profile (`TAL-07` sub-factor table with citations) | S1 |
| 5 | Region ranking and regional profiles (talent institutions, labour pool, grid, hazards, incentives) | S2 |
| 6 | Park, district, trade area, or entity-form ranking | S3 |
| 7 | Parcel ranking | S4 |
| 8 | Scoring matrix: weights, scores, grades, evidence coverage | S5 |
| 9 | Sensitivity and stability, including the `TAL-07` sweep | S5 |
| 10 | Shortlist profiles (two or three sites) | S5 |
| 11 | Benefit program table: eligibility, duration, legal basis or negotiated, clawback, certainty, source | S5 |
| 12 | Handoff package for `investment-feasibility-review` | S5 |
| 13 | Open knock-outs, unverified items, and verification plan | S5 |
| 14 | Open questions | S5 |
| A | Appendix: evidence table (claim, source, date, grade, verification status) | All |
| B | Appendix: score table and computation record (`Computed using` line) | All |
| C | References | All |

## Per-section checklist

Tick each item before the report goes to cross-validation.

### 1. Executive summary

- [ ] The shortlist of two or three sites comes first.
- [ ] The five decisions are stated: type, geography, leader, stability, conditions.
- [ ] Each decision names its evidence grade.
- [ ] The result of the `TAL-07` sweep is stated when the leader depends on it.
- [ ] No claim appears here that is absent from the body.

### 2. Site Brief

- [ ] The type is stated (primary, and secondary if any).
- [ ] The geography is explicit. `KR` is the default. A Korea-only run records "S1 skipped" with the reason.
- [ ] The park-based flag is set or cleared.
- [ ] The requirement sheet gives every quantity with a unit and a source.
- [ ] Every knock-out has a threshold and a source (client statement or statute).
- [ ] The weights have a rationale. Unconfirmed weights are labelled "default, not confirmed".
- [ ] The `TAL-07` low-base-high range is recorded, or the absence of a client range is stated.
- [ ] The reuse inventory marks each upstream input present, absent, or stale, with a date.
- [ ] The assumptions register v0 is attached.
- [ ] The criteria tree passed `mece-logic-auditor`.

### 3. Funnel summary

- [ ] Each stage lists the candidates in and out.
- [ ] Each cut has a reason and an evidence item.
- [ ] Each loop-back is recorded in the assumptions register.
- [ ] A changed candidate count states its reason.

### 4. Jurisdiction profile

- [ ] National criteria that are constant across candidates are in the profile, not in the ranking.
- [ ] The `TAL-07` table lists sub-factors a to h with a citation each.
- [ ] Each Korean legal point is verified through `k-law` with the effective date, or carries the unverified marker.
- [ ] For overseas countries, each country has a source pack and no Korean value is used as a default.
- [ ] Sanctions (`JUR-05`) and foreign-investment (`JUR-04`) gates were checked first, with sources.
- [ ] A run covers at most three countries.

### 5. Region ranking and regional profiles

- [ ] The region set is collectively exhaustive, or the cut rule is stated.
- [ ] Talent institutions are listed with names, programs, and graduate counts, with sources.
- [ ] Hazard checks use official maps.
- [ ] Regional benefit programs and location restrictions (`LND-06`) are listed.

### 6. Park, district, trade area, or entity-form ranking

- [ ] Entry eligibility (`PRK-01`) is confirmed in writing or marked open.
- [ ] Park-level capacities come from the operator or utility, not from marketing material.
- [ ] Park-level scores are computed once and reused.
- [ ] For type R, the catchment uses travel time, and any straight-line proxy is graded D and labelled "approximate".
- [ ] For type E, the entity-form matrix is per country and is kept out of the site composite.

### 7. Parcel ranking

- [ ] Title (`LND-01`) and zoning (`LND-02`) have authority documents or are open knock-outs.
- [ ] Soil, geotechnical, and flood facts come from third-party reports or official maps.
- [ ] Time to operation (`CST-04`) is computed by code and compared with the go-live date.
- [ ] Each open knock-out has an owner and a date.

### 8. Scoring matrix

- [ ] Floors, targets, and anchors were fixed before any candidate was scored.
- [ ] Each cell shows the raw value, unit, score, grade, source ID, verification status, and date.
- [ ] Missing data is scored at 25 and flagged "assumed".
- [ ] Each criterion is scored once, at its own level.
- [ ] Derived items (`CST-04`, `CST-05`, `ESG-03`) carry no independent weight.
- [ ] A grade D score on a criterion with an effective weight of 5 percent or more is upgraded or flagged.
- [ ] Evidence coverage is reported per candidate and per group.

### 9. Sensitivity and stability

- [ ] Tests 1 to 6 are reported.
- [ ] The `TAL-07` sweep gives the break-even weight, or "no break-even in range".
- [ ] The stability call is stated: stable, or contested with both candidates carried.
- [ ] Cells where verification could change the leader are listed.

### 10. Shortlist profiles

- [ ] The shortlist has two or three sites.
- [ ] No shortlisted site has an unresolved knock-out.
- [ ] Evidence coverage is at or above 70 percent, or the gap is stated.
- [ ] Each profile gives the exact site: country, province, park or zone, and parcel.

### 11. Benefit program table

- [ ] Each program lists eligibility, duration, legal basis or negotiated, clawback, certainty, and source.
- [ ] Eligibility is confirmed in writing for each program that the case depends on.
- [ ] Negotiated items without a signed document score low on `BEN-07`.
- [ ] Stacked programs are counted once.
- [ ] Monetised values are computed by code and labelled "approximate" until `financial-modeling` confirms them.

### 12. Handoff package

- [ ] The package holds: exact sites, variants, requirement sheet, gate table, benefit package table, cost inputs, risk seeds, open items.
- [ ] Cost inputs carry units, grades, and dates.
- [ ] For type E, the package holds (country, form, location) packages, and the tax inputs go to `financial-modeling`.
- [ ] The report is about this opportunity only. No finding comes from another engagement.

### 13. Open knock-outs, unverified items, and verification plan

- [ ] Each open knock-out has an action, an owner, and a date.
- [ ] Each unverified item that blocks a decision appears here.
- [ ] The counsel dependency for legal and tax facts is stated.

### 14. Open questions

- [ ] Each open question names what evidence would settle it and who can provide it.

### Appendix A. Evidence table

- [ ] Each row has a claim, a source, a date, a grade (A to D), and a verification status.
- [ ] Each grade D row carries the label "approximate".
- [ ] Each single-source figure carries the label "single source".
- [ ] No overseas row cites a `k-*` skill.

### Appendix B. Score table and computation record

- [ ] The `Computed using: bun v<version>, code: <path>` line is present.
- [ ] The score table and the script are stored next to the report.
- [ ] When a workbook exists, the composite from the workbook equals the composite from the script within 0.000001.
- [ ] Units were checked before every conversion.

### Appendix C. References

- [ ] Each source uses the format `[Source: <URL or document name>, accessed <YYYY-MM-DD>]`.
- [ ] Each Korean data pull cites the table ID and the retrieval date.
- [ ] Each Korean statute cites the article and the effective date returned by `k-law`.

## Site Brief fields

| Field | Content |
|-------|---------|
| Type | Primary type, and the optional secondary type |
| Geography | `KR` by default, or the country list (at most three) |
| Park-based flag | Set or cleared |
| Requirement sheet | Power, water, area, headcount by skill, throughput, delivery radius, as relevant, each with a unit and a source |
| Knock-out list v0 | Each gate with a threshold and a source |
| Client weights v0 | Group weights and criterion weights, with the `TAL-07` low-base-high range |
| Reuse inventory | Each upstream input marked present, absent, or stale, with a date |
| Assumptions register v0 | Each assumption with an owner and a test |

## Handoff note

End the report package with a short handoff note.

- Name the report file and the date.
- State the evidence grades used and the count of unverified items.
- List the cross-validation items the PM must dispatch.
- Name `communications-lead` as the next owner.
- Name the handoff package for `investment-feasibility-review`.
