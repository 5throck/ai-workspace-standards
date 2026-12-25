---
id: 33-common-s11-ic-and-execution
lang: en
counterpart: 33-common-s11-ic-and-execution
doc_type: how-to
stage: S11
tracks:
- greenfield
- brownfield
personas:
- P3
- P2
route: /projects/{id}/ic-review
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 65cf19a9926bf2015dc08afeee209c8913086954fb5f9934e0c8d2cdde8fc822
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Investment review and execution (S11): read the IC materials and record the decision

**Purpose:** The Entity Investment Committee and the Group Investment Committee review "Should we invest?" in sequence, and a person records the decision. Once approved, the project moves to the execution that fits the track (establishment execution for Green Field, PMI kickoff for Brown Field).

**Who and when:** Investment committee members (reviewers) record the decision, another reviewer gives the second review of a GO, and the project lead follows up on execution. This comes after S10, and the gates run in the order `Entity Investment Committee` → `Group Investment Committee`.

**Prerequisites:** ① Preceding stage: the S10 investment-structure hypothesis (`Four-axis review complete`) and the funding plan. ② Required permission: recording a decision is an act only a person performs; an investment committee member records it, and the project lead follows up on execution. ③ What to prepare: the S8 adopted case, the S9 due diligence verdict, and the S10 investment-structure hypothesis.

> [!NOTE]
> **Track:** The review process and the decision-recording screen are the same. The difference comes after approval. For Green Field, a person completes `Establishment execution — 5 steps` one at a time; for Brown Field, establishment execution does not apply and you record the `PMI kickoff`. For track-specific procedures, see [44-greenfield-s11-establishment-execution](44-greenfield-s11-establishment-execution.md) and [55-brownfield-s11-closing](55-brownfield-s11-closing.md).

> [!NOTE]
> The screen images on this page use **demo data**. The person name (`demo-seed`), amounts, and rationale wording differ from your own data.

## Why this stage

S11 bundles the investment-structure hypothesis and funding plan designed in S10 into one IC materials. With this package, the Entity Investment Committee and the Group Investment Committee review the question "Should we invest?" in sequence. The IC materials gathers the scenario NPV and IRR of the S8 adopted case, the S9 `DD summary`, and the `Overall grade` proposal. The order is Entity review first; only a person records the decision (GO, HOLD, KILL) together with its rationale, and a decision once written is not edited but followed by a new decision. The IC materials is like a single bill placed before the committee. Once approved, the project moves to the execution that fits the track (`Establishment execution — 5 steps` for Green Field, `PMI kickoff` for Brown Field).

| | Green Field | Brown Field |
|---|---|---|
| Execution after approval | `Establishment execution — 5 steps` in the `Execution · PMI` inner tab (establishment preparation, registration, permit classification, workforce transfer, completion check) | Establishment execution does not apply. Record the `PMI kickoff` in the same tab |
| `What remains at this stage` at the top | Human confirmation of the execution baseline, IC materials, charter baseline, final human approval, establishment execution record | Mostly the `IC materials` and the approval record |
| Completion condition | Entity and Group approval + record of the 5 establishment steps complete (internal initiative and joint venture) | Entity and Group approval |
| Guide | [44-greenfield-s11-establishment-execution](44-greenfield-s11-establishment-execution.md) | [55-brownfield-s11-closing](55-brownfield-s11-closing.md) |

## Steps

1. In the project list, click `Investment committee (S11)` or the numbered-strip item `11 Investment review & execution`. The large title is `S11 Investment review & execution` and the subtitle is `IC materials · entity and group investment committees · establishment execution`. At the right of the numbered strip are the `Gate: Entity review` and `Gate: Group review` markers. The tabs at the top are `Investment review` and `Reports`, and at the right end of the tab row the common links `Charter` and `Milestones` are always attached (the charter opens from this common link at any stage).
2. Inside the `Investment review` tab are five inner tabs in procedure order: `IC materials` → `Investment review procedure steps` → `Execution · PMI` → `Execution baseline` → `Decision-making and approval record`. For Green Field, the execution baseline (investment-stage reconciliation, permits/certifications, workforce/organization, operating KPIs, incentive obligations) is split out from establishment execution and viewed separately in the `Execution baseline` inner tab.
3. Read the `Three-stage review`. It has three zones, `Verified`, `Could not verify`, and `Judgement needed`, and there is no "passed" stamp. A human-confirmation check is saved the moment you click it, and a `Confirmation saved · person · date` chip is attached.
4. Read the `IC materials` box. It holds the adopted business case and its scenario NPV and IRR, the `DD summary (S9)` (verdict counts, unmet requirements), and the `Overall grade`. The `Overall grade` appears together with `AI recommendation (not an approval)` and the data-confidence ceiling. If not all six dimensions are assessed, it says "An overall grade cannot be produced." If a session has been opened for this committee, a `Committee sessions` list is attached below the box. Each meeting appears on one line with the date and time (hh:mm), the committee name, and `Proposed` or `In progress`, followed by a `Minutes` button and a `✓ Confirmed` or `Draft` chip. The `Minutes` button opens the meeting window so you can read the `Minutes` and `Full transcript` tabs. The minutes are an AI-written draft and a person verifies them (same form as the `View committee meeting progress` and `Read committee minutes` sections in [23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md)).
5. Record procedure progress in the `Investment review procedure steps` inner tab. In the verdict table of `step 2 — explicit kill criteria pass/fail`, a person chooses `pass`, `fail`, or `na` for each item (the engine evaluation is shown alongside as a proposal); with `step 3 — IC memo snapshot`, bundle and record the IC materials as one set; and in `step 4 — funding certainty precondition (fact check, not judgement)`, confirm the facts of the funding evidence. In `step 4.5 and 4.6 — integrated insight review and decision deck`, get an interpretation draft with **Generate integrated insight draft (LLM)**, review it and record it as the 4.5 memo (the draft is not saved), and with **Generate and record decision deck** leave the briefing pack as the 4.6 evidence.
6. In the `Decision-making and approval record` inner tab, read the progress state (`GO`) of the `Entity Investment Committee` and the `Group Investment Committee`. The committee order is Entity → Group.
7. If needed, use **🤖 Generate AI brief** to have the AI draft a recommendation and rationale. This is only a proposal; recording is up to a person.
8. Check the `Record subject` (the committee), choose the `Decision` (GO, HOLD, KILL), write the `Evidence *`, and click **Decide**. Only a person does this recording. You must enter evidence to record a decision. For a GO, you must read the `State of this gate` summary before recording and write a confirmation reason for each item, and an Entity or Group GO takes effect only with a second review by another reviewer (see the section `What to check before recording a decision` below). If you try to record a GO while incomplete deliverables remain, the `Missing artifact warning` window opens and you can leave the GO only by writing the `Exception evidence (required)` yourself (the exception evidence stays with the IC materials). A HOLD cannot be recorded without the list of incomplete deliverables.
9. Expand `Decision history (4 entries — append-only, by committee)` to check the records. A decision once written is not edited but followed by a new decision.
10. In the `Reports` tab, create a report draft with **🧾 Compose from the investment-committee pack**. The draft carries `## 0. Executive summary (AI draft — review required)` at the very top (a person reviews and edits it), and the sections §8 `Risk heatmap summary`, §9 `Funding certainty and covenant headroom` (covenant headroom based on the downside cash flows of the adopted S8 case), §10 `Permits & certifications`, §11 `Milestone summary`, and §12 `Investment review procedure steps` are filled in automatically. Use **Preview** to read it before saving, and download it as a document file (docx/pdf/hwpx). A saved snapshot can be tucked away from the history list with **Archive** and viewed again with `View archived` (it is a draft, not an approval).

![Investment review bundle](images/s11-01-ic-review.png)
*The S11 `Investment review` tab (Brown Field demo). You can see the five inner tabs in procedure order (`IC materials` · `Investment review procedure steps` · `Execution · PMI` · `Execution baseline` · `Decision-making and approval record`) and the `Investment committee 2/2 GO` marker, with the `IC materials` (NPV and IRR of the adopted business case) continuing below.*

Under the `IC materials` box, the `Committee sessions` list shows each committee meeting held for that deal, one per line. A line has the start time, the committee name, `Proposed`, a `Draft` chip, and a `Minutes` button, and the button opens the same meeting window as the committee panel. The duration and the `Interactive` marker appear only in the convening-history rows of the committee panel. You can see this list in the full Brown Field demo image ([55-brownfield-s11-closing](55-brownfield-s11-closing.md)).

![Establishment execution 5 steps, Green Field](images/s11-gf-01-establishment.png)
*The `Execution · PMI` inner tab of the Green Field demo. You can see the `Establishment execution — 5 steps` table and the `Investment committee 2/2 GO` and `Establishment execution complete (5/5)` markers.*

The button at the upper right of the header is the `Next: Post-investment management →` navigation button. Actions such as recording a decision and generating a draft are on the work surface of each inner tab. The input/output strip sits just below the purpose line and above the inner-tab row.

## What to check before recording a decision

The decision-recording box has the same form at every gate (`Screening`, `Pre-FS`, `FS`, `DD`, Entity and Group investment review). The following applies identically at any gate from S4 to S11. All the rules apply to GO, and **HOLD and KILL can be recorded at any time.**

> [!NOTE]
> Each rule bundle is switched on to a different degree. In the pre-enforcement phase (shadow phase), GO is not blocked and you see only a notice, `Note: …. This does not block GO yet.` Which bundle is in the enforcement phase is decided by the operations owner, and the readiness before switching to enforcement can be seen in the admin screen `Stage Gate integrity` ([70-admin-screen-guide](70-admin-screen-guide.md)).

### 1. Read the gate-state summary and acknowledge it

In `State of this gate` in the decision box, the state of that gate at that moment is gathered one line at a time.

| Line | What you see |
|---|---|
| `Stop condition` | `N triggered`, `N not assessed`, `N cannot be evaluated`. Open the list with `Show which` |
| `Overall grade` | Green, amber, or red. If it was lowered because of data confidence, a `Capped by data confidence at …` line is attached |
| `Required checks` | `{done} of {total} done` and the `Missing checks` list |
| `Open required items` | The number of required checklist items not finished |
| `Discount rate` | `Sourced`, `Assumed`, `Not set` |
| `Waivers` | The number of valid waivers and the number `Expiring within 14 days` |
| `Previous gate` | Whether the previous gate's decision is `in effect` |
| `AI recommendation` | The recommendation and confidence from the AI brief. If none, `No recommendation` |

- When you choose GO, the `Acknowledge before recording GO ({count})` list opens. The targets are triggered or unevaluated stop conditions, a red or still-missing overall grade, unfinished required items, and committee minutes not yet confirmed, and **you must write a reason for each item**. The reasons are saved with the decision. If several conditions could not be evaluated in the same procedure, one reason can be applied to them together.
- If there are no items to acknowledge, this area draws nothing (no notice text).
- If the state changed after you opened the box and you record anyway, `The Stage Gate state changed since you reviewed it. Review the refreshed snapshot and acknowledge again.` appears (a stale-state rejection). The screen tells you how many new and removed items there are, and reasons you already wrote stay as they are, so confirm only the new items and click again.
- If you omit a reason or write a reason that does not fit the item, a line such as `A reason is needed for this item.` is attached beside the item and the notice `GO requires per-item acknowledgement (with reasons)` appears.
- A decision recorded under the earlier method appears in the decision history as `Before acknowledgements`. Expand `Stored state and reasons ({count})` to read again the state and reasons at the time of the decision.

### 2. Evidence, and how it differs from the AI recommendation

- For `Evidence *`, write the actual reason for your judgement yourself. A placeholder or a text that is too short is rejected with `The reason is too thin to record. Write the actual reasoning in your own words.` (roughly twelve characters or three words at minimum in Korean).
- If you decide differently from the conclusion the AI brief recommended, an `Why does your decision differ from the AI recommendation ({ai})?` box appears. If the GO differs from the AI recommendation, this box is required (`*`); for HOLD and KILL it is optional. The reason you write remains in the decision history as `Why it differed from the AI (…)`.
- The AI recommendation and the brief's evidence draft are proposals. Even if you bring in and use the draft, a person does the recording.

### 3. Cases that block GO (no waiver path)

The following cannot be passed even with a reason; when blocked, the reason and the list of affected items appear as a `Cannot record GO because …` notice.

| Situation | Gate that blocks | To clear it |
|---|---|---|
| No committee meeting (session) has been convened for this investment committee | Entity review, Group review | Convene a committee meeting, confirm the minutes, and then record. A gate cannot be passed with a committee that has never met |
| One of the six required M&A verifications is missing | Brown Field `DD`, Entity review, Group review | Record the missing verification ([53-brownfield-s9-dd](53-brownfield-s9-dd.md)) |
| Post-acquisition transferability of a key certification was not confirmed against the certification body's own rules | Brown Field `Pre-FS` | Record the certification confirmation |
| A person has not confirmed the discount rate (WACC applicable entity, WACC, Hurdle IRR) | `FS` | Confirm it in the `WACC` sub-tab under S8 `Financial feasibility` ([30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md)) |
| A stop condition has triggered and there is no exception approval | Gate where the stop condition applies | Obtain a `Stop-condition exceptions` below, or record HOLD or KILL |
| A condition set by the investment review is still open | Group review | Clear the condition (`Conditions` below) |
| The previous gate has no valid GO | All gates | Record from the previous gate first |

- `bf-01` in `Required checks` is an item computed automatically from the six verification records. Clicking `Met` by hand has no effect, and `This check item is derived from the verification records, so it cannot be set directly.` appears.
- A waiver must be approved by someone other than the requester, the approver needs the investment-review reviewer permission, and the period is at most 90 days from the approval date. To mark a required item `Not applicable`, you must write a reason and have someone other than the person who marked it confirm it.

### 4. Second review (IC countersign)

For the Entity and Group investment review, **the person who records a GO cannot make it effective.** It takes effect only when another reviewer confirms it.

1. When you record a GO, a `Waiting for a second reviewer` marker is attached to the decision and `The GO was recorded, but it has no effect until a second reviewer confirms it.` appears. `Waiting for a second reviewer` also appears in the agenda overview's `Next action`. In the meantime, S11 completion and the next gate do not recognize this GO.
2. The second reviewer is **another person** with reviewer permission for that committee (`Entity Investment Committee reviewer` or `Group Investment Committee reviewer`). An administrator grants the permission ([02-roles-and-permissions](02-roles-and-permissions.md)).
3. Under the same decision, in the `Second review of this GO` box, the reviewer chooses the `Your decision` (`Approve`, `Approve with conditions`, `Reject`, `Send back for resubmission`), writes the `Reason *`, and clicks `Record second review`. `Approve with conditions` requires attaching at least one condition.
4. If the person who recorded the GO opens this box, they see `You recorded this GO, so another reviewer must countersign it.`, and submitting is rejected with `The reviewer who countersigns must be a different person from the one who recorded the decision.` A submission by a reviewer whose permission has been revoked is also rejected.
5. The result is left as `Second review done` (or `Second reviewer did not approve`) and a `{name} on {date} …` line. A decision that has already been approved cannot be changed, and the person who recorded it writes a new decision.
6. If the previous gate's GO is still waiting for its second review, the next gate's box shows `The previous gate has a GO that is still waiting for its second review.`

### 5. Conditions and stop-condition exceptions

- **Conditions (Conditions Precedent).** When you record an Entity or Group GO, or when the second review is `Approve with conditions`, attach a condition with `Add condition`. For each condition, write the `Resolution point` (`Group Investment Committee sitting`, `End of establishment`, `Closing`) and the optional `Owner role`. The condition list is in the S11 `Investment review` tab, and with `View` you filter by `All`, `Open`, `Cleared`, and `Withdrawn`.
  - `Clear` and `Withdraw` are done by someone with reviewer permission; the person who created the condition and the person who recorded the original decision cannot. A `Note *` is required, and a `Closing` condition also needs an `Evidence reference *`.
  - While a condition is open, the stage at that point is not complete. `N open conditions are blocking completion of this stage` appears; conditions before the Group review block the Group GO, and conditions before establishment completes or before closing block S11 completion and the execution-baseline confirmation.
- **Stop-condition exception.** When a stop condition triggers, it blocks GO. A person with Group Investment Committee reviewer permission can choose one triggered condition in the `Stop-condition exceptions` box, write the `Reason *`, and click `Issue exception`, and then a GO can be recorded for that condition only. The person who issues it must be different from the person who records that GO, and the exception can be `revoked`. An exception can be issued even before the Group investment review sits.

> [!NOTE]
> The screen images on this page (`images/s11-01-ic-review.png` and others) were taken before the acknowledgement procedure existed, so they do not show `State of this gate`, the acknowledgement reason boxes, or the second-review box. The images stay until they are retaken; read according to the text above.

## Check the result

- When the decisions of both Entity and Group have been recorded, as in `Investment committee 2/2 GO`, the marker at the top changes. A GO waiting for its second review shows as `Waiting for second reviewer` and has no effect yet.
- In the agenda overview `Gates`, `Entity Investment Committee · proceed (GO)` and `Group Investment Committee · proceed (GO)` are displayed.
- If you reopen the establishment execution step or assign an owner, a notification goes to the project lead and the owner (the notification bell and the decision inbox are in [12-common-screen-tour](12-common-screen-tour.md)).

## Common mistakes

- Reading the AI-generated `Overall grade` proposal as an approval. It is labeled `not an approval`.
- Trying to record the Group review decision before the Entity review decision (the Group review comes after the Entity review).
- Reading the items in the `Could not verify` zone as "no problem". Silence is not approval.
- Treating it as an error when an account that is not a reviewer cannot click **Decide**. It is a permission issue ([02-roles-and-permissions](02-roles-and-permissions.md)).
- Treating English wording on screen (`Business Case`, `base`, `p50`, `RAG proposal`, and so on) as an error. It is a known on-screen label.
- The person who recorded a GO trying to also give the second review. Only another reviewer can.
- Reading the `Waiting for second reviewer` marker as "approved". It has no effect until it is confirmed.
- Clicking GO without opening the acknowledgement-reason list and then treating the result as an error. Each item needs a reason.
- Leaving the box open for a long time and then treating `The Stage Gate state changed since you reviewed it` as an error. It is a prompt to read the new state again and confirm.
- The person who proposed a confidence-grade adjustment trying to approve it themselves. The proposal and the approval must be done by different people, and the proposer sees a notice instead of the decision button (see `Proposal hint` on the backtest screen).

## Check yourself

In the demo Brown Field S11, expand `Decision history` and find and read the committee name, decision value, and evidence. Do not click any button.

## Key takeaways

- S11 is the stage where "Should we invest?" is reviewed in the order of the Entity and Group investment committees. The Entity review comes first.
- The `Overall grade` is `AI recommendation (not an approval)`, and data confidence sets its ceiling. Only a person records the decision (GO, HOLD, KILL) together with its evidence.
- A decision once written is not edited but followed by a new decision (`Decision history` is append-only).
- A GO requires reading `State of this gate` and writing a reason for each item, plus a reason if it differs from the AI recommendation. HOLD and KILL can be recorded at any time.
- An Entity or Group GO takes effect only when a reviewer other than the recorder gives the second review. Open conditions block the stage until cleared.
- After approval, Green Field moves to `Establishment execution — 5 steps` and Brown Field to the `PMI kickoff`.
- The report draft is created with `compose from the investment-committee pack` and is a draft, not an approval.

Previous: [32-common-s10-pre-ic](32-common-s10-pre-ic.md) | Next: [34-common-s12-post-management](34-common-s12-post-management.md)
