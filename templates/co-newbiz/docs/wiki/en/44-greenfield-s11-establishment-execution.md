---
id: 44-greenfield-s11-establishment-execution
lang: en
counterpart: 44-greenfield-s11-establishment-execution
doc_type: how-to
stage: S11
tracks:
- greenfield
personas:
- P2
- P3
- P1
route: /projects/{id}/ic-review
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: c5ffc03b8f67ff88e8f7749c00b78c030332b7e06eca04c26f04dcdb6c0034ff
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Complete the investment review and execute establishment (S11)

**Purpose:** Review the IC materials, record the `Entity Investment Committee` and `Group Investment Committee` decisions, and then complete the five establishment execution steps for the new entity and the execution baseline.

**Who and when:** A person records the committee decisions. Analysts and designated owners carry out establishment execution, and the project lead confirms the execution baseline. This comes after S10 is complete.

**Prerequisites:** ① Preceding stage and gate: S10 complete. ② Required permissions: the project lead for committee decisions and execution baseline confirmation; analysts and designated owners for establishment execution records. ③ What to have ready: the establishment structure and execution stage (tranche) records from S10.

> [!NOTE]
> **Green Field only:** `Establishment execution, five steps` and `New business execution baseline` appear for newly established items. For a Brown Field, you record the acquisition closing and the integration plan (PMI kickoff). For the Brown Field side, see [55-brownfield-s11-closing](55-brownfield-s11-closing.md); for the shared explanation, see [33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md).

> [!NOTE]
> The screens on this page use practice demo data. Names, dates, and step statuses differ from your data.

## Why this stage

S11 is the stage that asks "Should we invest?" It is also a place where the approval desk and the construction site sit on two floors of one building. The structure and funding plan designed in S10 are bundled into the `IC materials`, and on the upper floor the `Entity Investment Committee` and the `Group Investment Committee` stack up approvals in turn. A person records both decisions, and the decision history can't be erased. On the lower floor, once approved, the five establishment execution steps and the execution baseline confirmation get moving. Approval records don't change automatically, so if a step is resumed after approval, the upper floor must judge again.

![Top of the Green Field S11 screen](images/s11-gf-01-establishment.png)
*The `Execution · PMI` inner tab of the S11 `Investment review` tab. The `Establishment execution — 5 steps` table and the `Investment committee 2/2 GO` and `Establishment execution complete (5/5)` badges are visible. Demo project.*

## Steps

### Order of this screen

The `Investment review` tab is divided into five inner tabs in procedural order: ① `IC materials`, ② `Investment review procedure steps`, ③ `Execution · PMI` (for a Green Field, the five establishment execution steps), ④ `Execution baseline`, ⑤ `Decision-making and approval record`. Committee approval comes first; the project lead confirms the execution baseline after approval (the `What remains at this stage` list on screen also says "Project lead confirms after S11 approval"). The shared links at the right end of the tab row, `Charter` and `Milestones`, open the charter and the schedule ledger from any stage.

### IC materials and committee decisions

1. In the project number strip, open `11 Investment review & execution`. The large heading is `S11 Investment review & execution` and the subtitle is `IC materials · entity and group investment committees · establishment execution`.
2. Read the `What remains at this stage` list. It shows the IC materials, the charter baseline, final human approval, the establishment execution record, and, for a new business, execution baseline confirmation. The `View the project charter →` link opens the charter.
3. Read the `IC materials` (its title reads `Business Case · DD · RAG proposal`). It shows the business case you set to `Adopted` in S8, along with `Scenario comparison`, the percentiles, `NPV (KRW millions)`, and `IRR`. The DD results and the overall grade proposal follow below. The grade is only a proposal, and a person makes the final decision.
4. Expand `Three-stage review` at the top and read the three sections `Verified`, `Could not verify`, and `Judgement needed`. There is no "pass" marker.
5. In the committee decision area at the bottom, record the `Entity Investment Committee` first. Choose the `Decision` (GO, HOLD, KILL), write the `Evidence *`, and then click `Decision`.
6. Once the `Entity Investment Committee` is GO, record the `Group Investment Committee` in the same area. Without an entity GO, you see the message "You can record the Group Investment Committee decision after the Entity Investment Committee GO is recorded."
7. When the badge reads `Investment committee 2/2 GO`, both committee approvals are done. The decision history stays and can't be erased.

### The five establishment execution steps

The `Establishment execution — 5 steps` table in the `Execution · PMI` inner tab appears only for newly established items (projects whose origin is `Internal` or `Joint venture`). S11 finishes only when it reaches 5/5. In other cases, you see only the message "The five establishment execution steps do not apply to this project's pursuit mode (unclassified)."

| Step | What you do |
|---|---|
| 1 | Establishment preparation (jurisdiction, share structure, board resolution) |
| 2 | Entity registration, articles of incorporation, business registration |
| 3 | Permit transfer/reissuance classification |
| 4 | Workforce transfer (new employment contracts + PIIA) |
| 5 | Completion check (IP assignment chain, governance baseline) |

The table columns are `Stage`, `Status`, `Owner`, `Latest record`, `Refresh`, and `Actions`. The status is one of `Pending`, `In progress`, `Complete`, `Stopped`, or `Escalated`, shown with both a symbol and text.

#### Change the status

1. Click `Change status` on the step row (after expanding, it becomes `Close`).
2. In `Status`, choose one of `In progress`, `Complete`, `Stopped`, or `Escalated`.
3. Fill in `Evidence URL (URL or notes required when selecting complete)` and `Notes`. If you choose `Complete`, you must provide an evidence URL or notes.
4. Click `Save status`, and in the confirmation dialog `Change status of establishment execution step N`, click `Record`. The person who recorded it appears in `Latest record`. The owner doesn't change.

#### Assign an owner

1. In the `More for step N (assign owner)` menu at the end of the step row, click `Assign owner`.
2. In `Owner`, choose a project member (you can also revert to `Unassigned`). You can't choose someone who isn't a member.
3. Click `Save owner`, and in the confirmation dialog click `Assigned`. The new owner is notified.

#### Cancel completion (resume)

1. On a step row that is `Complete`, click `Cancel completion (resume)`.
2. Write the `Resume reason (required, 10+ chars)`.
3. Click `Resume (confirmation needed)`, and in the confirmation dialog click `Resume`. The step returns to `In progress`, and the existing evidence remains only in the history. To mark it `Complete` again, you must record it anew with evidence.
4. If step 5 (`Completion check`) is already `Complete` and you resume an earlier step, you see "Completion check (step 5) will also be resumed. Continue?" You must click `Resume together` for the resume to proceed.
5. The resume count appears as `Resumed N times` below the status badge. For all changes, `View history (N entries)` below the step name shows who made the change, when, and by which path (`UI`, `API`, `MCP`).

#### Notifications

- When a step is resumed, the project lead and that step's owner are notified (the person who resumed it is not). Even if step 5 is resumed together, each recipient gets one notification.
- When you assign an owner, only the new owner is notified.
- Notifications appear in the `Notifications` bell at the top of the screen and in the inbox. Clicking a notification in the inbox takes you to the relevant screen.

#### Warning after resuming following approval

If a step is resumed after the last GO among `Entity Investment Committee`, `Group Investment Committee`, and `DD`, a warning appears above the table: "Establishment execution step N was resumed after the investment committee approval (K). Approval records don't change automatically, so check whether the resumed content affects the approval's premises and, if needed, record a new decision." The approval record doesn't change. A person judges whether the resumed content undermines the approval's premises and, if needed, records a new committee decision.

#### What only a person can do

- Marking `Complete`, `Cancel completion (resume)`, and `Assign owner` are done only by a logged-in person on screen. APIs or agents that call with a personal token can't do these three and can only record `In progress`, `Stopped`, and `Escalated`.
- Every change goes through a confirmation dialog, and the recorder and path are kept.
- Read-only users don't see the `Actions` column.

### New business execution baseline

The `Execution baseline` inner tab has the `New business execution baseline — tranches · permits/certifications · staffing and organization · operating KPIs · incentive obligations` area. It is its own tab, separate from establishment execution, and for a Brown Field it shows the `○ Not applicable` notice. It fixes the execution plan in one place, based on the investment terms set in S10 and the case adopted in S8. Inside are sub-tabs in this order: `All`, `Execution stage (tranche)`, `Permits & certifications`, `Staffing and organization · operating KPIs`, `Incentive obligations`.

1. Read the badges at the top. Whether it is required (`▲ S11 blocked until confirmed` or `○ Recommended — not blocking`) and whether it is confirmed (`● Baseline confirmed` and so on) are shown separately.
2. If there are `Items needing confirmation (N)`, read them (for example, an execution stage (tranche) with no execution conditions, or a total that doesn't match the S8 adopted case).
3. In the `Capex tranche reconciliation` table, compare the S10 execution stages (tranches) with the S8 adopted-case capex. You don't execute here; use the `Execute in the S10 capex execution stage tab →` link.
4. Record items in the five areas. In each area, create a row with the `Add …` button and fix it with `Edit` or `Delete`.
   - `Permit milestones` (`Add permit milestone`), `Certification milestones` (`Add certification milestone`): permits and certifications differ. A permit lets you operate, and a certification lets you sell.
   - `Staffing/organization plan — hiring plan` (`Add hiring plan row`): `Job family`, `Quarter (YYYY-Qn)`, `Headcount`.
   - `Ramp-up KPI targets` (`Add KPI target`): `Metric key`, `Target value`, `Unit (optional)`, `Deadline`.
   - `Incentive obligation register` (`Add incentive obligation`): `Obligation`, `Deadline (optional)`, `Precondition (optional)`, `Source incentive (optional)`.
   - The items you must fill in are `Ramp-up KPI targets`, `Hiring plan`, and at least one of the permit or certification milestones. For an internal venture (CVC), permits and certifications don't apply by default.
5. The project lead writes the `Confirmation basis (required, 500 chars max)` under `Project lead confirmation — execution baseline` and clicks `Confirm execution baseline (confirmation needed)` (if it was confirmed before and has since changed, `Re-confirm execution baseline (confirmation needed)`).
6. If any `Items needing confirmation` are open, the `Confirm execution baseline` dialog appears, and the `Record confirmation` button turns on only after you enter a confirmation basis (1–500 chars) for each item.

> [!NOTE]
> When you record a new item or change an execution stage (tranche), the earlier confirmation loses effect and must be confirmed again. Only the project lead confirms; for anyone else, the confirmation form is hidden and you see only the message "Only the project lead can confirm." Agents only propose drafts.

## Check the result

| Change you see on screen | Meaning |
|---|---|
| `Investment committee 2/2 GO`, `Establishment execution complete (5/5)` (where applicable), and `● Baseline confirmed` all appear | S11 is finished |
| Next page | From this state, [45-greenfield-s12-post-management](45-greenfield-s12-post-management.md) opens |

## Common mistakes

| Misunderstanding | Correct reading |
|---|---|
| Choosing `Complete` and leaving both the evidence URL and the notes empty | One of the two must be present |
| Resuming a step after approval and not making a committee-side judgement | The warning doesn't change the approval record automatically |
| Proceeding without assigning an owner, so no notification goes out | You must assign an owner for the new owner to be notified |
| Thinking the five-step establishment table is an error because it doesn't appear | If the origin isn't `Internal` or `Joint venture`, only a notice appears instead of the table. The origin is set in S5 under `Promote to project` |
| Changing the execution stage (tranche) after recording the execution baseline and not re-confirming | The earlier confirmation loses effect and must be confirmed again |

## Known discrepancies

- English (`Business Case`, `RAG`) remains in the `IC materials` title at the top. This page spells it out as the overall grade.
- The screen heading `Establishment execution — 5 steps (internal and joint venture projects)` is not a Green Field–only expression. For a Green Field project with an empty origin, the table doesn't appear, which can be confusing.

## Check yourself

In the practice demo project (read-only), open S11, find the `Investment committee 2/2 GO` badge and the `Establishment execution complete (5/5)` badge, and check who the `Owner` is for each step in the five-step establishment execution table. Don't click any buttons.

## Key takeaways

- The `Entity Investment Committee` GO comes first, and the `Group Investment Committee` decision is recorded after it.
- The five-step establishment execution table appears only for projects whose origin is `Internal` or `Joint venture`, and S11 finishes only when it reaches 5/5.
- Only a person on screen marks `Complete`, resumes, or assigns an owner; agents record only `In progress`, `Stopped`, and `Escalated`.
- Resuming after approval raises a warning, but the approval record doesn't change automatically.
- Only the project lead confirms the execution baseline, and it must be re-confirmed when items change.

Previous: [43-greenfield-s10-execution-baseline](43-greenfield-s10-execution-baseline.md) | Next: [45-greenfield-s12-post-management](45-greenfield-s12-post-management.md)
