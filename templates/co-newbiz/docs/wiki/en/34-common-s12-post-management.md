---
id: 34-common-s12-post-management
lang: en
counterpart: 34-common-s12-post-management
doc_type: how-to
stage: S12
tracks:
- greenfield
- brownfield
personas:
- P2
- P4
route: /projects/{id}/portfolio
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: a28af769050d44cbbcca2711c2cfbf6eba347f146ef53da41ffd174834cb24d3
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Post-investment management (S12): tracking performance after the investment

**Purpose:** Track "Is the business on course after the investment?" with a quarterly scorecard, and have a person record transition decisions such as continue, expand, scale down, or stop, together with the rationale.

**Who and when:** The project lead records, and viewers can read. This stage continues after Investment Committee (S11) approval.

**Prerequisites:** ① Previous stage: the S11 approval record from the Entity and Group Investment Committees. ② Required permission: the project lead can record; viewers can read. ③ What to have ready: the S11 approval record and the quarterly scorecard data.

> [!NOTE]
> **Track:** The top tab `Portfolio` and the common links on the right, `Charter` and `Milestones`, are the same for both tracks. Green Field also reports the variance against the execution baseline confirmed before the investment, and Brown Field manages key-talent retention and synergy certification in the `PMI` tab. Projects where PMI does not apply do not show the `PMI` tab. For track-specific procedures, see [45-greenfield-s12-post-management](45-greenfield-s12-post-management.md) and [56-brownfield-s12-integration-pmi](56-brownfield-s12-integration-pmi.md).

> [!NOTE]
> The screenshots on this page are **demo data**. The quarters, counts, and assignee names differ from your data.

## Why this stage

S12 is the final stage. It tracks "Is the business on course after the investment?" with a quarterly scorecard. The S11 approval is only permission to start; this stage checks every quarter that the commitments made after the investment are being kept. A person records transition decisions such as continue, expand, scale down/exit, or stop, together with the rationale. The learning records left here accumulate in the organization's learning corpus and reappear in the collapsed panels on the S1 and S2 screens and in the base-rate table of the entry-mode recommendation, which closes the loop back to the beginning. As an analogy, S12 is the investment's report card and the next investment's textbook.

| | Green Field | Brown Field |
|---|---|---|
| Top tabs | `Portfolio`, `More` | `Portfolio`, `PMI`, `More` |
| Common links on the right | `Charter`, `Milestones` (same for both tracks) | Same |
| Basis of comparison | Variance against the execution baseline and the cases adopted in S8 | Synergy certification, key-talent retention |
| `What remains at this stage` box | `Venture scorecard`, person-recorded transition decisions, `Variance vs execution baseline` | Centered on `PMI` (key-talent retention, synergy certification) |
| Guide | [45-greenfield-s12-post-management](45-greenfield-s12-post-management.md) | [56-brownfield-s12-integration-pmi](56-brownfield-s12-integration-pmi.md) |

## Steps

1. In the project list, click `Post-investment (S12)`, or click `12 Post-investment` in the numbered stage strip. The large title is `S12 Post-investment management`, the subtitle is `Portfolio scorecard and transition decisions`, and the question is "Is the business on course after the investment?"
2. Read the guidance at the top. The S12 completion criterion is met only when the quarterly scorecard has been updated (a marker such as `Latest cycle 2026-Q4 (latest value auto-resolved)` tells you which quarter you are viewing).
3. In `Scorecard trend — quarterly summary`, read the `Measurement count`, `On target`, `Deviation`, and `Insufficient evidence` counts for each `Review cycle`.
4. In `Latest cycle roll-up`, read the counts by class and the `Measurement`, `Target`, `Actual`, and `Status` values in the `Financial position` below.
5. (Write, people only) Each quarter, a person records a transition decision (continue, expand, scale down/exit, stop, and so on) together with the rationale. Depending on the decision, conditions for the next funding tranche, hand-over of the core business, a sale or liquidation plan, and a learning record follow.
6. In the common link `Charter` on the right, check the purpose, market scope, value chain nodes, entry scope, and KPIs that were fixed in a document before the investment. You can change them only by creating a new version that leaves a change history. The charter opens from the common link at the right end of the tab row in every stage.
7. Close the business with **Close project…** at the top of the page body. (In other stages, the top-right button in the header is a `Next: … →` navigation button; S12 has no next stage, so that button does not exist at all.) You confirm the closing prerequisites in the next window, and a person records the closing.

![Post-investment portfolio](images/s12-01-portfolio.png)
*The S12 `Portfolio` tab (Brown Field demo). **Close project…** is at the top of the page body, and the quarterly scorecard continues below it.*

![Variance against baseline, Green Field](images/s12-gf-01-baseline-variance.png)
*Green Field demo. The blue box at the top lists what remains at this stage (`Venture scorecard`, person-recorded transition decisions, `Variance vs execution baseline`).*

![PMI post-merger integration, Brown Field](images/s12-bf-01-pmi.png)
*The `PMI` tab in the Brown Field demo. This is where you register `Key-talent retention` and `Synergy certification`.*

## Backtest: comparing S8 forecasts with S12 actuals

The `Backtest` entry in the More menu (screen title `Forecast-vs-actual backtest`, with an `Org aggregate` chip) is a learning tool that compares the forecasts made in S8 with the S12 actuals. It counts outliers that fall outside the forecast band (±20%) and, under `Bias detection`, uses the mean and median of the signed gap to determine `Over-forecast bias`, `Under-forecast bias`, `No bias`, or `Insufficient sample`. Projects that were stopped with a learning recorded are also counted in the corpus.

The `Proposal hint` suggests a `Data confidence grade adjustment proposals` that lowers the data confidence grade cap when the over-forecast bias is large. The proposer and the approver must be different people (the person who made the proposal sees a notice instead of the approve and reject buttons), and an approved adjustment can only lower the confidence cap. An adjustment is a person's record, not an automatic action.

| Area | What you read |
|---|---|
| `Backtest` in the More menu | Screen title `Forecast-vs-actual backtest`, with an `Org aggregate` chip. Compares S8 forecasts with S12 actuals and counts outliers outside the forecast band (±20%) |
| `Bias detection` | Uses the mean and median of the signed gap to determine `Over-forecast bias`, `Under-forecast bias`, `No bias`, or `Insufficient sample` |
| `Proposal hint` | Suggests a `Confidence grade adjustment proposal` when the over-forecast bias is large. The proposer and the approver are different people, and the adjustment is a person's record |

## Milestones: a schedule managed by people

The common link `Milestones` on the right (the `Project milestones` screen) is a schedule ledger that runs from S8 promotion through S12, and it opens from any stage screen. When there are items that are due soon or overdue, `Due soon N` and `Overdue N` badges appear next to the common link. Once the track is confirmed, a perspective note appears. For Green Field it is the "R&D-based commercialization perspective" (technology validation, permits and licenses, initial sales, and capital expenditure execution stages); for Brown Field it is the "M&A due diligence and PMI perspective" (due diligence closing, synergy certification, key talent, and integration). **🤖 View AI-recommended milestones** proposes 4–7 items that fit the track and the adopted business, and a person registers each item with its `Add` button (proposal only).

| Item | Content |
|---|---|
| Screen | The common link `Milestones` on the right (the `Project milestones` screen). A schedule ledger from S8 promotion through S12 that opens from any stage screen |
| Badges | `Due soon N` and `Overdue N`, shown next to the common link when there are items that are due soon or overdue |
| Track perspective | Green Field: "R&D-based commercialization perspective" (technology validation, permits and licenses, initial sales, and capital expenditure execution stages). Brown Field: "M&A due diligence and PMI perspective" (due diligence closing, synergy certification, key talent, and integration) |
| Proposal and registration | **🤖 View AI-recommended milestones** proposes 4–7 items that fit the track and the adopted business; a person registers each one with its `Add` button (proposal only) |

## Variance against the execution baseline and the learning corpus

For Green Field, S12 shows a `Variance vs execution baseline` table that checks the baseline confirmed in S11 against the quarterly scorecard (for reference only; it does not block the gate). The summary line shows the `As planned`, `Lagging`, `Ahead`, and `Insufficient evidence` counts, and a cell without evidence is not filled in but left as `Insufficient evidence`.

The learning records left in transition decisions (especially from businesses that were stopped and taught something) accumulate in the organization's learning corpus. This learning appears as recent learnings in the collapsed panels below the S1 and S2 screens, and the number of stop-related learnings is also shown in the base-rate table of the entry-mode recommendation. The judgement to change a base rate belongs to a person.

| Flow | Content |
|---|---|
| `Variance vs execution baseline` table | Checks the baseline confirmed in S11 against the quarterly scorecard. For reference only; it does not block the gate |
| Summary line | Counts of `As planned`, `Lagging`, `Ahead`, and `Insufficient evidence`. A cell without evidence is not filled in but left as `Insufficient evidence` |
| Learning loop | Learning records from transition decisions accumulate in the learning corpus and appear in the collapsed panels below the S1 and S2 screens and in the base-rate table of the entry-mode recommendation (count of stop-related learnings). The judgement to change a base rate belongs to a person |

## Check the result

- Scorecard rows increase every quarter, and the history of transition decisions builds up.
- Every decision is recorded with its rationale. Learning records accumulate in the learning corpus and appear in the collapsed panels on the S1 and S2 screens and in the base-rate table of the entry-mode recommendation. A person makes the judgement to change a base rate.

## Common mistakes

- Assuming that clicking **Close project…** ends the project immediately. A window to confirm the prerequisites opens first, and a person records the closing.
- Treating the inability to record with a viewer account as an error. It is a permission matter.
- Treating English identifiers shown on screen (`driving`, `venture_transition_decision`, and so on) as errors. This is a known on-screen label.

## Check yourself

In S12 of the demo project, find which quarter the `Latest cycle` is and read the `Target met` count (read-only). Do not click any buttons.

## Key takeaways

- S12 is the stage where you track post-investment performance with a quarterly scorecard and a person records transition decisions.
- Green Field also looks at `Variance vs execution baseline`, and Brown Field looks at the `PMI` tab (key-talent retention, synergy certification).
- The backtest is a learning tool that compares S8 forecasts with S12 actuals, and it is in the S12 More menu.
- Learning records accumulate in the learning corpus and appear on the S1 and S2 screens and in the base-rate table of the entry-mode recommendation.
- The place for closed deals is `Archives` in the left menu (this guide does not describe that screen yet). If something goes wrong, see [81-troubleshooting](81-troubleshooting.md).

Previous: [33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md) | Next: [60-project-screen-guide](60-project-screen-guide.md)
