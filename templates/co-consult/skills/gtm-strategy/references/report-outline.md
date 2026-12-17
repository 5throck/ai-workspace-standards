# GTM Strategy Report Outline

Use this outline for the report that the `gtm-strategy` skill produces. Read `SKILL.md` first. The stage definitions, the coherence checks, and the evidence rules live there.

## Output destination

Do not hard-code output paths. Read the Output Destination Mapping in `docs/co-consult.context.md` (Domain Rule 6) before saving any file.

- The existing Strategy Analyst row for research findings applies.
- Use `gtm-strategy` as the `{report-type}` token in the naming convention of that row.
- Save supporting source material under the Strategy Analyst references row of the same table.
- Write the report in Korean with the `_ko.md` suffix, unless the client explicitly requests English (Domain Rule 7).
- Use the Korean terms in `docs/terms-ko.json` (Domain Rule 10).
- Never publish directly. Hand the approved report to `communications-lead`.

## Structure rule

The report has one cell section per cell and one integration section.

- A single-cell engagement uses the same structure with one cell section. Its integration section is short. It holds the coherence matrix and the open questions. It skips the cross-cell items and the cross-country items.
- In a multi-country engagement, each cell section holds one block per country. Each block follows the cell-section outline below.
- A single-country engagement has one block per cell section.

## Report outline

| # | Section | Source stage |
|---|---------|--------------|
| 1 | Executive summary: the recommendation first, then the five decisions per cell (target, proposition, price, channel, plan) | G8 |
| 2 | GTM Brief: cell list, scope statement per cell, country list with one country brief per country, objective, constraints, reuse inventory | G0 |
| 3 | Cell section, repeated once per cell (3.1, 3.2, and so on). See the cell-section outline. | G1 to G7 |
| 4 | Integration section: the seven cross-cell items (hybrid engagements), the four cross-country items (multi-country engagements), and the combined metrics set | G8 |
| 5 | Open questions | G8 |
| A | Appendix: evidence table (claim, source, date, grade, verification status) | All |
| B | References | All |

## Cell-section outline

Each cell section (section 3) has this fixed outline. Repeat it for each country block.

| # | Subsection | Source stage |
|---|------------|--------------|
| a | Target market: segments, scoring matrix, beachhead, ICP or persona | G1 |
| b | Value proposition and positioning, claims-to-proof table | G2 |
| c | Pricing and packaging | G3 |
| d | Channels and motion, funnel model | G4 |
| e | Demand and launch plan | G5 |
| f | Metrics, funnel economics, experiment backlog | G6 |
| g | Risks, assumptions, and decision gates | G7 |
| h | Cell coherence matrix | G8 |

## Per-section checklist

Tick each item before the report goes to cross-validation.

### 1. Executive summary

- [ ] The first paragraph states the recommendation.
- [ ] Each cell lists five decisions: target, proposition, price, channel, plan.
- [ ] Each decision names its evidence grade.
- [ ] No claim appears here that is absent from the body.

### 2. GTM Brief

- [ ] The cell list has a scope statement per cell: offering part, customer, revenue stream, channel.
- [ ] Each cell names the test it passed: own customer, own revenue stream, or own channel.
- [ ] The country list is explicit. `KR` is the default.
- [ ] Each country has one country brief with a source and a grade per item.
- [ ] The pass count equals cells x countries.
- [ ] The scope was confirmed by the PM if more than two cells apply or passes exceed four.
- [ ] The reuse inventory marks each upstream input present, absent, or stale, with a date.
- [ ] The assumptions register v0 is attached.

### 3a. Target market

- [ ] The segment list is MECE and passed `mece-logic-auditor`.
- [ ] The scoring weights are stated and justified.
- [ ] The beachhead size cites the upstream market sizing.
- [ ] The ICP or the persona is named.
- [ ] The exclusion list gives reasons.

### 3b. Value proposition and positioning

- [ ] Each claim has a proof item and a grade.
- [ ] The message hierarchy has one core message and three supporting messages.
- [ ] The positioning differs from the two strongest alternatives on one valued dimension.

### 3c. Pricing and packaging

- [ ] The price corridor shows floor, target, and ceiling, computed by executed code.
- [ ] The floor is at or above the margin floor from `financial-modeling`.
- [ ] Competitor prices carry a date and a source.
- [ ] Discount or promotion guardrails exist.
- [ ] The price-test plan exists.

### 3d. Channels and motion

- [ ] No more than three main channels are named.
- [ ] Each main channel has a CAC range and a capacity check.
- [ ] Each channel has a one-sentence fit statement.
- [ ] The funnel model states its conversion assumptions.

### 3e. Demand and launch plan

- [ ] The plan has three phases: pre-launch, launch, post-launch.
- [ ] Each milestone has an owner, a date, and a dependency.
- [ ] The plan refines the upstream GTM timeline. Each contradiction is listed with a reason.
- [ ] The budget reconciles with the `financial-modeling` cost lines.
- [ ] The execution tracking is handed to `project-delivery`.

### 3f. Metrics, funnel economics, and experiments

- [ ] Each metric has a formula, a source, an owner, and a cadence.
- [ ] Every computed value comes from executed code.
- [ ] Each target is labeled "benchmark" with a source, or "hypothesis".
- [ ] The experiment backlog has a hypothesis, a metric, a threshold, a duration, and a scale or stop rule.
- [ ] The dashboard specification lists views only. No dashboard is built.

### 3g. Risks, assumptions, and decision gates

- [ ] Each key assumption links to evidence or to an experiment.
- [ ] Each risk has a trigger and a mitigation.
- [ ] Gate criteria are numeric or observable.
- [ ] The entry decision is not reopened.

### 3h. Cell coherence matrix

- [ ] Segment, message, price, channel, and metric agree with each other.
- [ ] Each disagreement has a fix or a justification.

### 4. Integration section

- [ ] For a hybrid engagement, all seven cross-cell items have a table and a validation result.
- [ ] For a multi-country engagement, all four cross-country items have a table and a validation result.
- [ ] The combined metrics set counts each customer, order, and revenue unit once.
- [ ] Totals reconcile to the `financial-modeling` totals.

### 5. Open questions

- [ ] Each open question names what evidence would settle it and who can provide it.
- [ ] Each unverified item that blocks a decision appears here.

### Appendix A. Evidence table

- [ ] Each row has a claim, a source, a date, a grade (A to D), and a verification status.
- [ ] Each grade D row carries the label "approximate".
- [ ] Each single-source figure carries the label "single source".
- [ ] No overseas row cites a `k-*` skill.

### Appendix B. References

- [ ] Each source uses the format `[Source: <URL or document name>, accessed <YYYY-MM-DD>]`.
- [ ] Each Korean data pull cites the table ID and the retrieval date.

## Country brief fields

Write one country brief per country inside section 2. Keep it short.

| Field | Content |
|-------|---------|
| Country and code | Name and code. |
| Profile status | For `KR`: start from `docs/countries/KR.md` and verify it. For an overseas country: no profile exists. State this. |
| Market facts | Population and household structure, business size classes, and the facts the cell needs. Each with a source, an access date, and a grade. |
| Country-dependent items | One row per item in the country checklist of `SKILL.md`. Mark each "verified" with a source, or "unverified". |
| Currency and reference rate | Local currency, the reference currency of the report, and the conversion source and date. |
| Data feeds used | For `KR`: the `k-*` skills used. For an overseas country: official statistics and web sources used. |
| Gaps | Each gap with the unverified marker. |

## Handoff note

End the report package with a short handoff note.

- Name the report file and the date.
- State the evidence grades used and the count of unverified items.
- List the cross-validation items the PM must dispatch.
- Name `communications-lead` as the next owner.
