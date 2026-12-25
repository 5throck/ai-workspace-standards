---
id: 56-brownfield-s12-integration-pmi
lang: en
counterpart: 56-brownfield-s12-integration-pmi
doc_type: how-to
stage: S12
tracks:
- brownfield
personas:
- P2
- P4
route: /projects/{id}/pmi
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 30209c10593c89797e2ccd53de5776a5362678181b207dbbd36be8b066175635
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Recording and reviewing post-merger integration (PMI)

**Purpose:** After an acquisition or joint venture, record whether key talent is still on board and whether synergies are actually materializing, review them each quarter on the portfolio scorecard, and have a person record the closure when you wrap up.

**Who and when:** The project lead records, and viewers (P4) read. This comes after the S11 investment committee decision and the `PMI kickoff` record in the `Execution · PMI` inner tab. S12 has no gate, so every item is recommended and nothing blocks the stage.

**Prerequisites:** ① Previous stage: the S11 `PMI kickoff` record. ② Required permissions: project `lead` or `member` (recording requires analyst or above); viewers (P4) have read-only access. ③ What to have ready: the integration owner and the integration plan baseline (the values recorded at the S11 kickoff).

> [!NOTE]
> **Brown Field only:** The `PMI` tab is used only for `M&A`, `JV (joint venture)`, and `Strategic investment`. For `Minority investment`, `Partnership`, `R&BD (joint research)`, `Internal venture (CVC)`, and Green Field, the `PMI` tab is hidden or view-only. Green Field looks at the variance against the execution baseline ([Green Field S12 post-investment management](45-greenfield-s12-post-management.md)).

> [!NOTE]
> The screen captures on this page were taken with fictional test data (demo). The company names and numbers you see on screen differ from your own data.

## Why this stage

S12 is the stage that follows the question after an acquisition or joint venture, "Is the business on track after the investment?", through the `PMI` tab and the portfolio scorecard. You confirm with `Synergy certification` that the synergies promised at the investment committee are actually materializing, and record with `Key talent retention` whether the key talent you need to keep is still there. Certification and retention records roll up into the quarterly scorecard and the `Integrated monitoring` summary, and the closure record when you wrap up is a human act. S12 has no gate, so every item is recommended and nothing blocks the stage. This tab is the ledger that keeps checking commitments after the contract is done.

![S12 PMI post-merger integration screen](images/s12-bf-01-pmi.png)
*Caption: The `12 Post-investment management` `PMI` tab of a demo Brown Field project (screen title `PMI post-merger integration`). The `Key talent retention (0 people)` and `Synergy certification (0 items)` tables are empty.*

## Steps

1. In the stage strip, click `12 Post-investment management` and open the `PMI` tab (`/projects/{id}/pmi`). The question is "Is the business on track after the investment?" If the tab isn't visible, or you see `○ Not applicable to this track`, this is a non-PMI `Route`.
2. In the `Key talent retention` section, register the key talent you need to keep. Write a role or identifier in the input field (`e.g. CTO / plant manager (key talent)`) and click `Register`. Use a role or identifier instead of a name.
3. When a status changes, record it with the row's buttons. There are `Revert to active`, `Record regretted departure`, and `Record planned departure/move`, and each opens a confirmation window. If you registered one by mistake, remove it with `Delete key talent`.
4. In the `Synergy certification` section, expand `Synergy certification`. Fill in `Run rate (bp, annualized)`, `Sustained quarters`, and `Baseline locked (blank = today)`, and click `Certify`. The table keeps `Run rate`, `Sustained quarters`, `Certifier`, `Baseline locked`, and `Signed`. If you certified by mistake, remove it with `Release synergy certification`.
5. Go to the `Portfolio` tab and read the `Applicable post-management items` table. The `Applicable` chip is on only for items that apply to this project, and all of them are recommended.
6. In `Integrated monitoring — post-acquisition synergy and key talent (read-only)` on the same tab, read `Synergy certification count`, `Latest synergy run rate`, `Key talent employment`, `Regretted attrition`, `Planned retirements and moves`, and `Key talent retention rate`. For a JV or partnership, there is also `Partnership monitoring — JV and partnership terms and performance (read-only)`.
7. Read `Scorecard trend — quarterly summary` and `Latest cycle roll-up`. The scorecard has to be updated every quarter to meet the S12 completion criterion (the latest quarter or the previous one). The status shows in the counts of `On target`, `Deviation`, and `Insufficient evidence`.
8. Manage the integration schedule in the common link `Milestones` (the `Project milestones` screen) on the right. If any items are due soon or overdue, `Due soon N` and `Overdue N` badges appear next to the link. Brown Field carries a perspective guide, "M&A due diligence and PMI perspective" (closing diligence by stage, synergy certification, securing key talent, integration), and **🤖 View AI-recommended milestones** proposes 4 to 7 items that a person registers one by one with `Add` (suggestions only).
9. If needed, you can get a draft of the investment status assessment and a transition proposal from the AI monitoring brief (draft). A person records the transition decision.
10. To wrap up, click `Closing the project…` at the top of the body, check the prerequisites, and record the closure (the top right of the S12 header has no navigation button at all). A person records the closure.

![S12 portfolio screen](images/s12-01-portfolio.png)
*Caption: The `Portfolio` tab of a demo Brown Field project. You can see the large title `S12 Post-investment management`, the subtitle `Portfolio scorecard and transition decisions`, `Scorecard trend — quarterly summary`, and `Latest cycle roll-up`. `Closing the project…` is at the top of the body.*

## Check the result

- The numbers in parentheses in `Key talent retention (n people)` and `Synergy certification (n items)` increase.
- `Key talent retention rate` and `Latest synergy run rate` in the `Integrated monitoring` summary are updated.
- The guide at the top changes to `Latest cycle <quarter> (latest value auto-resolved)`, and the S12 completion requirement is met.

## Common mistakes

- Writing real names or contact details in the key talent field. Use a role or identifier.
- Filling in a synergy certification with planned figures. A certification is a person confirming and recording the run rate and sustained quarters that were actually achieved.
- Looking for the post-acquisition compensation policy decision on the PMI screen. This screen currently has no compensation policy input.
- Misreading it as a bug when you can't record on a non-PMI `Route`. This is intended behavior, and existing records aren't deleted.
- Reading `Closing the project…` as an approval step. It is a separate act that a person records after checking the closure prerequisites.

## Known discrepancies

- The S9 `Executive compensation and pay parity` screen now has an executive compensation package input and `→ Investigation record` registration. The compensation policy decision itself is still not on the PMI screen.
- English and Green Field terms such as `driving` and `venture` appear in the scorecard table.
- The name in the stage strip is `Post-investment management`, while the tab screen title is `PMI post-merger integration`, so the two names are used interchangeably.

## Check yourself

In the `PMI` tab of the demo Brown Field project, read the number of people under `Key talent retention` and the count under `Synergy certification`, and compare them with the `Integrated monitoring` summary in the `Portfolio` tab. Don't click any buttons.

## Key takeaways

- The `PMI` tab appears only for `M&A`, `JV (joint venture)`, and `Strategic investment`, and is hidden or view-only for other `Route`s and for Green Field.
- Register roles and identifiers, not real names, under `Key talent retention`, and a person records `Synergy certification` with the run rate and sustained quarters actually achieved.
- The post-acquisition compensation policy decision isn't on this screen. The related input is on the S9 `Executive compensation and pay parity` screen.
- The post-investment management explanation common to both tracks is in [S12 post-investment management (common)](34-common-s12-post-management.md), and for the whole Brown Field journey see [Brown Field journey](11-brownfield-journey.md).

Previous: [55-brownfield-s11-closing](55-brownfield-s11-closing.md) | Next: [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md)
