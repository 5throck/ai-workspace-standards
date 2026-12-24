---
id: 51-brownfield-s7-target-selection
lang: en
counterpart: 51-brownfield-s7-target-selection
doc_type: how-to
stage: S7
tracks:
- brownfield
personas:
- P2
- P1
route: /deals/{id}/s7
source_verified_on: '2026-11-22'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 95461a1cb32f44fe88b3bbbf42fd63cc6f7fba1fd166733aafeb3368129729d3
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Narrow the candidates and prepare target selection

**Purpose:** Promote only the viable candidates from the candidate list (`Long List`) to the Final Candidate List, check the knock-out criteria, and then have a person record the `Target Screening` gate so the deal moves on as a Project.

**Who and when:** Analysts run the evaluations and checks, and the project lead records the gate. Do this after S6 is finished (a person has recorded `GO` on the `Pre-FS` gate) and before the `Target Screening` gate.

**Prerequisites:** ① Previous stage and gate: S6 complete (Evaluation Target Direction, `Full candidate list`, `Pre-FS` GO recorded). ② Required permissions: analyst or higher for evaluations and checks; the project lead for recording the gate. ③ What to have ready: the candidates from the S6 `Full candidate list`.

> [!NOTE]
> **Brown Field only:** S7 is exclusive to Brown Field. Green Field goes straight from S5 to S8 ([Green Field S5 own entry](40-greenfield-s5-own-entry.md)).

> [!NOTE]
> The screenshots on this page were taken with trial sample data (a demo). The company names and numbers on your screen will differ.

> [!NOTE]
> The stage is named `7 Target selection`, but you do not record a "pick one" decision at this stage. Here you build the Final Candidate List and record the gate. The person's record that picks a single target is made on the `Target comparison and selection` tab in [Brown Field S8 business-case analysis](52-brownfield-s8-feasibility-analysis.md).

## Why this stage

S7 is the narrowing stage that asks, "Which targets look promising?" You narrow the `Long List` gathered in S6 to a Final Candidate List using financial and technical evaluations and a knock-out check, and when a person records the `Target Screening` gate, the deal is promoted to a Project. It is like picking the first-round passers from an audition by reviewing applications. The final casting (selecting one target) does not happen at this stage; it happens on the S8 `Target comparison and selection` tab. The pre-review judgement table is not an official judgement, but the committee uses it as the basis for its deliberation, and if any deliverable is incomplete you cannot record even `HOLD`.

![S7 short list and gate screen](images/s7-02-short-list.png)
*The `7 Target selection` screen for a demo Brown Field deal. From top to bottom: the `Full candidate list` table, pre-review, deal-shape evaluation and approval record, and project promotion.*

## Steps

1. Click `7 Target selection` in the stage strip. Above the `Full candidate list` table there is a line, `Add candidates or edit the Universe on S6 — Go to S6 →`. Gathering more candidates or changing the target market definition (`Evaluation target direction`) can be done only on the S6 screen. Scroll down; the `Full candidate list → judgement and ranking → Final Candidate List` table is your starting point.
2. On a candidate row, click **AI evaluation** to run the evaluation, or click **Review items** to open the candidate detail and fill in the financial and technical evaluations on the `Evaluation` tab. AI evaluation results are applied directly to the item judgements without a confirmation step, and each item carries a source badge (`Person`, `Rule`, `AI`) at the front. A person confirms rule judgements all at once and AI judgements item by item ([Brown Field S6 target candidate discovery](50-brownfield-s6-target-sourcing.md)). When you change a judgement or weight, a `N changes before saving` chip appears under the item, and the change is recorded only when you click the save button at the lower right of the category (you can revert with `Discard changes`). The score chip shows only the score; the evaluation score is a weighted average of Met = 1 point, Partially met = 0.5 points, and Not met = 0 points (not applicable, exception, and unjudged items are excluded from the calculation). Read the number of judged items in the chip tooltip.
3. In the `Actions` column of a candidate whose evaluation is finished, click **Review Completion** (formerly named `Promote`) to move the candidate up to the Final Candidate List. Only a person can click it, and a warning appears if unreviewed AI judgements remain. A promoted candidate gets a rank such as `Final Candidate List #1`.
4. For candidates on the Final Candidate List, a person adjusts the rank with the up and down arrows in the same column (`Move rank up`, `Move rank down`). The `Provisional ranking` is a score-based reference value; the final rank is the value a person sets.
5. For a candidate that is not suitable, write an `Exclusion reason` on the candidate detail and click `Exclude`. The `Full candidate list` table shows the `Excluded` status and the `Exclusion reason`. Never exclude a candidate without a reason.
6. Open the card below, `Pre-review and committee recommendation — target pre-review checklist (9 items)` (`Open/close judgement table`). It is a judgement table of Final Candidate List candidates × 9 items. `Part 1 — required items (any unmet item triggers exclusion review)` at the top contains `t-01` equity acquisition feasibility and `t-02` regulatory screening, and `Part 2 — recommended evaluation` below contains the rest.
7. In each cell, choose one of `Unjudged`, `Met (clear evidence)`, `Met (presumed)`, `Partially met`, `Not met`, or `Insufficient evidence`, and click `Save judgement` for each candidate. The chip on the right changes to `Pre-review complete` or `Pre-review incomplete n/m`.
8. If needed, click `Run pre-review (committee recommendation review)` at the top of the screen. AI fills the empty cells with proposed judgements, the committee deliberates, and the result is left as a proposal. A proposal only fills the cells; the confirmation is the `Save judgement` in step 7. The `Decision mode` defaults to `Committee review, then proposal`. The committee meeting opens as an interactive session (in environments where the operator has enabled it); follow its progress through the one-line status on the screen and **View meeting**, and when it ends, read it in **View minutes** and `Committee convening history` (once expanded, it shows only this committee's meetings). How to read them is covered in the `Viewing committee meeting progress` and `Reading committee minutes` sections of [Common S4 entry-mode decision](23-common-s4-entry-route-decision.md).

![S7 Final Candidate List review committee convening history](images/s7-04-committee-history.png)
*Caption: The committee panel on the S7 screen. When you expand `Committee convening history`, only this committee's meetings (`S6/S7 Final Candidate List final review committee`) appear, and opening a row shows `Chair synthesis (proposal)`, `Minority opinion (verbatim preserved)`, and **View minutes**.*

9. Below the Final Candidate List there are two tabs: `Deal-shape evaluation` (the default) and `Decision-making — approval record`. Open the `Decision-making — approval record` tab (the approval record exists only here, not in S6). Read the decision currently recorded (for example, `GO`) under `Current decision:` in the gate panel. If no candidate has passed knock-out screening (all were excluded), a red warning says a Kill Criteria condition applies. If any Final Candidate List candidate has an unfinished evaluation, it is shown only as a separate reference note (it is not a gate condition). The actual verification of required capabilities happens on the S9 `Required capability verification` tab.
10. If you need a draft of the rationale, click `Generate AI brief`. The brief is a proposal and does not change the decision selection.
11. Under `Decision`, choose one of `GO`, `HOLD`, or `KILL`, write `Evidence *`, and click `Decision`. You can read earlier records under `Decision history`, and records can only be appended. If any deliverable is incomplete, you cannot record `HOLD`. When the request is rejected with `Gate prerequisites are incomplete.`, the unfinished stages are listed on the same line. If any candidate judgement is an AI draft that no person has reviewed yet, `GO` is not recorded and the list shows `n AI-draft Verdict items are waiting for human review`. When you review the AI judgement items one by one on the `Evaluation` tab of the candidate detail screen and save them, they become `Person` judgements and drop out of the count. After you handle them all, record `GO` again. Auto Rule Verdicts and person judgements do not block `GO`.
12. When the gate is recorded as `GO`, the `Promote to project` card below opens. Its title is `<deal name> — Promote to project (after target selection approval, S7 → S8)`. Write `Your reason for needing project access *`, add team members with `Search name or user id` if needed, write the `Project name`, and click `Promote to project`.

![Candidate detail screen](images/bf-01-target-detail.png)
*The detail screen of the demo candidate `S1-S12 데모 대상회사`. You can see the `Final Candidate List #1` chip, the `Exclusion reason` and `Exclude`, and below them the `Company profile` tab and the `S6 candidate qualification` chips (`Attributes met`, `Sources met`). Use `← Back to Full candidate list` at the upper left to return.*

### Record the deal-shape evaluation

The `Deal-shape evaluation` tab is where, once the Final Candidate List is set, a person first judges and records whether entry through an external combination is possible (`Viability`). If it is viable, you also record the deal shapes, the intent, and the evidence for each shape. The recorded evaluation is the basis for Kill Criteria #9 (no viable deal shape).

1. Read the evaluation status and the Kill Criteria #9 status in the top line. If nothing is recorded yet, it stays as not yet evaluated; if `Not viable`, it shows `Not viable: no viable deal shape (kill criterion #9 applies)`; if `Viable`, it shows `n viable shapes`. There is no per-shape table; the `Recorded deal-shape evaluation` list shows the one evaluation you recorded.
2. In the form, choose `Viability` first. It is one of `Viable` and `Not viable`, with no default. If you choose `Not viable`, fill in only `Evidence (required)` and `Evidence reference (optional)`. The deal shapes and intent are not submitted.
3. If you choose `Viable`, the `Deal shape` checkboxes and the `Intent` selector are enabled. Check at least one viable shape and choose the `Intent`. For each shape you check, `<shape> evidence (required)` and `<shape> evidence reference (optional)` appear, and you write evidence for each shape. Click **Record evaluation** and the whole evaluation is recorded at once.
4. To change a recorded evaluation, click the single **Edit** button. The entire recorded judgement (viability, shapes, intent, evidence) is reloaded into the form; you do not edit a single shape on its own. When you save, the whole current evaluation is replaced by a new evaluation, and the previous one remains in the `Evaluation history` as `superseded by a newer evaluation`.
5. If you want help, click **AI recommendation**. The card shows the `Overall verdict` (viable, not viable, or on hold) first, and the deal shapes the AI proposes appear alongside only when the verdict is viable. The AI recommends only when a Final Candidate List exists; if there is none, you see guidance to promote candidates first.
6. If you like the proposal, click **Fill into form**. Only the form is filled and nothing is saved, so a person must review the content and click **Record evaluation** for it to be recorded.
7. Only the analyst role can record an evaluation; other roles can only read the record.

## Check the result

| Change left on screen | Where you see it |
|---|---|
| Deal-shape evaluation | It appears in the `Recorded deal-shape evaluation` list on the `Deal-shape evaluation` tab and in the evaluation status line at the top (`Not viable` or `n viable shapes`). `Not viable` means Kill Criteria #9 applies |
| Candidate table | The `Final Candidate List #n` chip appears |
| `Target Screening Current decision` | The decision you just recorded appears and the `Decision history` count increases |
| `Promote to project` | The card changes to `Promoted` and a `View project overview` link appears. From then on, the project (instead of the deal) carries S8–S12, and the stage strip at the top also switches to the project screen |

## Common mistakes

| Misreading | Correct reading |
|---|---|
| Reading the pre-review judgement table as an "official judgement" | The screen says `Not an official judgement`, and it does not block Review Completion or promotion. The committee does, however, deliberate on the basis of these judgements |
| Leaving a candidate whose `t-01` (equity acquisition feasibility) or `t-02` (regulatory screening) is `Not met` on the Final Candidate List | These two are knock-out criteria and cannot be waived |
| Worrying that the rank disappears after you click **Review Completion** (formerly `Promote`) | The `Provisional ranking` is kept for all candidates except excluded ones, and `Final Candidate List #n` is the rank a person adjusted |
| Assuming **AI recommendation** or **Fill into form** records the evaluation | They are only proposals and only fill the form. A person clicks **Record evaluation** |
| Trying to record deal shapes one at a time or leave `Not viable` per shape | Choose the single `Viability` first. If `Not viable`, write only the evidence and do not choose shapes. If the overall evaluation is `Not viable`, Kill Criteria #9 applies |
| Clicking **AI recommendation** without a Final Candidate List | The AI recommends only when candidates exist. First promote candidates with **Review Completion** |
| Looking for `Promote to project` without recording the gate | `GO` is needed first |
| Trying to record `GO` while unreviewed AI-draft Verdicts remain | It is rejected with `n AI-draft Verdict items are waiting for human review`. Review and save the AI judgement items on the candidate detail `Evaluation` tab, then record again |
| Trying to record an AI recommendation or gate decision when the opportunity is not in the `Screened` status | The server rejects it. First click **Select this opportunity** in S3 |
| Thinking that recording the `Deal-shape evaluation` is blocked when you arrive at S7 | S6 is not yet finished because there is no `Pre-FS` gate `GO`. Use the `Record the Pre-FS decision in S6 →` link in the fourth line of `S6 completion criteria` to go to the S6 screen, where a person records `GO` |

## Known discrepancies

- English and code notation such as `GO`, `HOLD`, `KILL`, and `t-01` appears on the screen.

## Check yourself

In `7 Target selection` for the demo Brown Field deal, find and read the `Final Candidate List #1` candidate, the `Target Screening Current decision`, and the `Decision history` count. Do not click any buttons.

## Key takeaways

- S7 is the stage that narrows the `Full candidate list` to a Final Candidate List using financial and technical evaluations and the knock-out criteria (`t-01`, `t-02`).
- You cannot gather more candidates on the S7 screen. Add candidates and edit the Universe on the S6 screen; the `Add candidates or edit the Universe on S6` guidance line on the screen points the way.
- A person adjusts the final rank, and the `Provisional ranking` is a score-based reference value.
- On the `Deal-shape evaluation` tab below the Final Candidate List, a person first records `Viability` (viable or not viable). If `Viable`, add the deal shapes, the intent, and evidence per shape; if `Not viable`, write only the evidence. If the whole evaluation is `Not viable`, Kill Criteria #9 applies. AI recommendation is a proposal that shows the `Overall verdict` first, and **Fill into form** only fills the form.
- `Decision-making — approval record` is a tab of S7 and does not exist in S6.
- The pre-review judgement table is not an official judgement, but it is the basis for committee deliberation.
- Committee deliberation is an interactive meeting of AI members. Follow its progress with **View meeting** and read the result with **View minutes**; a person finalizes the minutes and the gate decision.
- A person records the `Target Screening` gate, and `Promote to project` does not open without `GO`.
- If AI-draft Verdicts that no person has reviewed yet remain, `GO` is not recorded (`n AI-draft Verdict items are waiting for human review`). Reviewing and saving the items clears it.
- The record that picks a single target is made on the `Target comparison and selection` tab in the next stage (S8).

Previous: [50-brownfield-s6-target-sourcing](50-brownfield-s6-target-sourcing.md) | Next: [52-brownfield-s8-feasibility-analysis](52-brownfield-s8-feasibility-analysis.md)
