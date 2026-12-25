---
id: 45-greenfield-s12-post-management
lang: en
counterpart: 45-greenfield-s12-post-management
doc_type: how-to
stage: S12
tracks:
- greenfield
personas:
- P2
- P4
route: /projects/{id}/portfolio
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 14ed924933af2eb2bcf30c2083d795ed122647f916cf69dad0003f158d801f9f
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Review quarterly after investment and decide on transition (S12)

**Purpose:** Check every quarter whether the newly established business is settling in as planned, and have a person record a decision on whether to continue, reduce, or stop.

**Who and when:** Analysts record the review values, and a person records the transition decision. Do this every quarter after S11 is complete.

**Prerequisites:** ① Previous stage and gate: S11 is complete (`Investment committee 2/2 GO`, execution baseline confirmed). ② Required permissions: analyst to record review values; a person to record the transition decision. ③ What to have ready: the S11 execution baseline and the S8 adopted case and business goals.

> [!NOTE]
> **Green Field only:** Green Field shows the `New business operating metrics — vs S8 business goals` section, and the review baseline is the S11 execution baseline, the S8 adopted case, and the S8 business goals. Brown Field looks at post-acquisition integration checks (synergy realization, key personnel). For the Brown Field side, see [Brown Field S12 integration PMI](56-brownfield-s12-integration-pmi.md); for the common explanation, see [S12 post-management (common)](34-common-s12-post-management.md).

> [!NOTE]
> The screens on this page use practice demo data. Quarters, scores, and names differ from your data.

## Why this stage

S12 is the regular checkup that confirms every quarter whether the business is on track after investment. The execution baseline confirmed in S11, the S8 adopted case, and the S8 business goals are the review baseline, and the scorecard collects actual results. Poor checkup numbers do not automatically produce a diagnosis. Operating metrics are only reference evidence, not a verdict, and a person records the transition decision on whether to continue, reduce, or stop. S12 has no gate, so nothing blocks the stage, but the completion criterion is met only when the quarterly scorecard is updated.

![Green Field S12 post-management screen](images/s12-gf-01-baseline-variance.png)
*The entire S12 `Portfolio` tab. The whole screen is captured, down to `What remains at this stage`, `Scorecard trend — quarterly summary`, `New business operating metrics — vs S8 business goals (reference evidence)`, the `Variance vs execution baseline` table, and the `Portfolio transition decision` section. Demo project.*

## Steps

1. In the project number strip, open `12 Post-investment management`. The large heading is `S12 Post-investment management`, and the subtitle is `Portfolio scorecard and transition decisions`. The top tabs are `Portfolio` and `More`, and the common links `Charter` and `Milestones` are always attached at the right end of the tab row.
2. Read the `What remains at this stage` list. You see the scorecard, the human transition decision record, the transition-specific supporting records, and the variance against the execution baseline. S12 has no gate, so nothing blocks the stage. The S12 completion criterion is met when the quarterly scorecard is updated (latest quarter or the previous quarter).
3. In `Scorecard trend — quarterly summary`, read `Measurement count`, `Target met`, `Deviation`, and `Insufficient evidence` for each `Review cycle`. The `Latest cycle roll-up` directly below is the per-class total for the most recent quarter.
4. In the `Applicable post-management items` table, read which checks apply to this project (for Green Field, the new-business checks and `New-business execution baseline (S11)`). This section is read-only.
5. In `New business operating metrics — vs S8 business goals (reference evidence)`, check the `Default venture class` and the `Currently applied` class. The defaults are `Growth-driven` for new-site establishment, `Capability-support` for `Existing business R&BD expansion`, and `Newly exploring` for `Internal venture (CVC)`. Then read the `S8 business goals` table (`Metric`, `Name`, `Target`, `Verdict`) and the `Latest cycle operating measurements` table (`Measurement`, `Class`, `Target`, `Actual`, `Status`). Values against targets are reference evidence, not a pass/fail verdict. The `Variance vs execution baseline` table below that is where you compare the baseline confirmed in S11 with this quarter's scorecard (it shows a summary of `As planned`, `Lagging`, `Ahead`, and `Insufficient evidence` plus item rows; it is for reference and does not block the gate).
6. To record this quarter's values, expand `Record S12 stabilization metrics`. Enter the `Review cycle` (for example, `2026-Q4`) and check the `Venture class`. If you choose something other than the default, you must write the `Reason for deviating from the default (required)`, and the change history is left in the audit record.
7. On the metric row, fill in the metric key, `Business goal key`, `Actual`, `Target`, `Status`, `Evidence reference`, and `Observation date`. A cycle you have recorded cannot be changed, and to record the same metric again next quarter you need a new analysis run.
8. In the `Portfolio transition decision` section below, choose a `Decision (five-term vocabulary)`. To read what each decision means for a new business, expand `Transition decision terms — meaning in new business`.

   | Decision | Meaning in new business |
   |---|---|
   | `Next tranche released` | The execution conditions for the next release step (tranche) recorded in S10 are met, and the release proceeds (the release itself is a separate procedure carried out by two people) |
   | `Held — evidence incomplete` | The evidence for the execution conditions is not yet complete, so the release step (tranche) is held |
   | `Graduate to core business` | The business has reached break-even and stable operation and is handed over to an operating business unit |
   | `Reduce or divest` | Reduce the new business's scale, or sell or wind it down |
   | `Killed with learning captured` | Stop the business and reflect the lessons in the S1·S2 base rates |

9. Enter the `Review cycle` (leave it blank for the current quarter) and the `Evidence (required)`. Extra fields appear depending on the decision. For a kill, `Learning capture` is required, and for the other decisions, the supporting-record fields that fit that decision appear (next release step (tranche) conditions, handover to the core business, divestiture or liquidation plan).
10. Click `Decision record (confirmation needed)` and confirm. The decision history accumulates in the table in the same section.

## Check the result

| Change you see on screen | Meaning |
|---|---|
| A new row in the transition decision history table | The deciding body is fixed to a human role key, and the recorder is kept as the signed-in user |
| This quarter in the `Scorecard trend` | If the latest quarter appears, as in the chip `● Latest cycle 2026-Q4 (latest value resolved automatically)`, the review has been updated |
| Project closure | Click `Closing the project…` at the top of the body (there is no navigation button at the top right of the S12 header). You check the prerequisites in the next window, and a person records the closure |

## Common mistakes

| Misunderstanding | Correct reading |
|---|---|
| Reading "failed" because actuals fell short of the target | Operating metrics are only reference evidence, not a verdict |
| Trying to edit a review cycle you already recorded | It cannot be changed. Record anew next quarter |
| Changing the default venture class without writing a reason | It is not recorded without a reason |
| Skipping a quarter | Without a scorecard for the latest quarter or the previous quarter, the S12 completion criterion is not met |
| Thinking that recording a `Next tranche released` decision releases the tranche automatically | The release is done separately by two people on the S10 `Capex execution stage` tab |

## Known discrepancies

- Some English and internal terms remain on the screen: `venture_transition_decision` and `decided_by` in the `What remains at this stage` list, and the section names `Venture scorecard` and `S12 stabilization metrics`.
- The process specification's "variance against the execution baseline" appears on screen as the `Variance vs execution baseline` table (if the baseline is not confirmed or there is no scorecard for that quarter, a note giving the reason appears instead).

## Check yourself

In the practice demo project (read-only), open the S12 `Portfolio` tab and find the `Measurement count` and `Target met` values in the `2026-Q4` row of the `Scorecard trend`. Don't click any buttons.

## Key takeaways

- S12 has no gate; you update the scorecard every quarter, and the completion criterion is met only when the latest or previous quarter exists.
- Operating metrics and the `Variance vs execution baseline` are reference evidence, not a verdict.
- A person chooses the transition decision from the five-term vocabulary, and evidence is required. For a kill, `Learning capture` is required.
- Even if you record `Next tranche released`, two people carry out the release separately on the S10 tab.
- For the permission bundles by human role, see [Roles and permissions](02-roles-and-permissions.md).

Previous: [44-greenfield-s11-establishment-execution](44-greenfield-s11-establishment-execution.md) | Next: [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md)
