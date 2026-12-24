---
id: 23-common-s4-entry-route-decision
lang: en
counterpart: 23-common-s4-entry-route-decision
doc_type: how-to
stage: S4
tracks:
- greenfield
- brownfield
personas:
- P2
- P1
route: /deals/{id}/s4
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 4b62f5cdfbb1c34571ffa53d87e7f6bcf9b2c1641507690f65c5a713cccf136e
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Decide the entry route (track and route)

**Purpose:** Decide whether to build the screened Opportunity from scratch with our own capabilities (Green Field) or combine it with an existing company or assets (Brown Field), and record the rationale immutably. This screen is the fork in the road.

**Who and when:** The project lead records the decision. Analysts go as far as scoring and a draft rationale. It comes after the `Screening` Stage Gate; the next Stage Gate is `Pre-FS`.

**Prerequisites:** ① Previous stage and gate: S3 complete and the `Screening` Stage Gate. ② Required permission: project `lead` (to record the decision). ③ What to have ready: S1 to S3 outputs and the demo deal `S1-S12 데모 Brownfield 기회`.

> [!NOTE]
> **Track:** The `Track` you choose here determines the path that follows. Green Field goes to S5 (enter on our own), and Brown Field goes to S6 to S7 (target candidate discovery and target selection). For Brown Field the `Route` is required; for Green Field it is `Route (optional)` (as labeled on screen). Brown Field is not the same thing as M&A. For the paths that follow, see [40-greenfield-s5-own-entry](40-greenfield-s5-own-entry.md) and [50-brownfield-s6-target-sourcing](50-brownfield-s6-target-sourcing.md).

> [!NOTE]
> The screenshots on this page are **demo data**. Agenda item names, sizes, and scores differ from your own data.

## Why this stage

S4 answers the last question of the common stages, "How will we enter?", and it is the fork where the two paths split. The results gathered in S1 to S3 feed the signals on the `Route recommendation` card, and a person reads those signals and chooses a direction. It is a signpost at the fork in the journey and a record that cannot be erased once written, so it carries more weight than any other input on the screen. The `Decision` is an immutable record that only a person makes, and the AI card is only a proposal. The `Track` you choose here changes how every later screen is laid out.

| What you choose | Path that follows |
|---|---|
| `Greenfield — enter on our own capabilities` | Go to S5, entering on our own |
| `Brownfield — combine with an existing company or assets` + `Route *` (required) | Go to S6 to S7, target candidate discovery and target selection |

<svg viewBox="0 0 860 120" width="100%" role="img" xmlns="http://www.w3.org/2000/svg">
  <title>S4 fork: recording the track splits the journey into two paths that meet again at S8</title>
  <defs>
    <marker id="wiki-ah" markerWidth="7" markerHeight="7" refX="5.5" refY="3" orient="auto">
      <path d="M0,0 L6,3 L0,6 z" fill="var(--border)"></path>
    </marker>
  </defs>
  <rect x="8" y="46" width="140" height="28" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="78" y="64.5" text-anchor="middle" font-size="13" fill="var(--fg)">S4 Entry mode decision</text>
  <line x1="148" y1="60" x2="162" y2="60" stroke="var(--border)" stroke-width="1.2"></line>
  <line x1="162" y1="30" x2="162" y2="90" stroke="var(--border)" stroke-width="1.2"></line>
  <line x1="162" y1="30" x2="174" y2="30" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <line x1="162" y1="90" x2="174" y2="90" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="180" y="16" width="210" height="28" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="285" y="34.5" text-anchor="middle" font-size="13" fill="var(--fg)">Green Field · route (optional)</text>
  <rect x="180" y="76" width="210" height="28" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="285" y="94.5" text-anchor="middle" font-size="13" fill="var(--fg)">Brown Field · route required</text>
  <line x1="390" y1="30" x2="408" y2="30" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="414" y="16" width="140" height="28" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="484" y="34.5" text-anchor="middle" font-size="13" fill="var(--fg)">S5 Enter on our own</text>
  <line x1="390" y1="90" x2="408" y2="90" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="414" y="76" width="200" height="28" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="514" y="94.5" text-anchor="middle" font-size="13" fill="var(--fg)">S6 Discovery · S7 Target selection</text>
  <path d="M 554,30 L 730,30 L 730,40" fill="none" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></path>
  <path d="M 614,90 L 730,90 L 730,80" fill="none" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></path>
  <rect x="660" y="46" width="140" height="28" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="730" y="64.5" text-anchor="middle" font-size="13" fill="var(--fg)">S8 Feasibility analysis</text>
</svg>

![S4 entry route advisory](images/s4-01-route-advisory.png)
*The first S4 screen. The `Route proposal (confirmed by a person)` button at the top right becomes clickable only when every input on the `Decision` tab is filled in. The `Route recommendation` card in the middle is an AI proposal.*

## Steps

1. In the number strip, click `4 Entry mode decision` (the question: "How will we enter?"). Keep `Inputs and outputs` expanded.
2. Read the `Route recommendation` card. It shows `Recommendation: Brownfield`, `Greenfield 0` and `Brownfield 100`, "3 of 4 signals point to Brownfield, 1 is neutral," and the list of signals. This card is only an AI proposal ("A person records the final decision"). On a Green Field deal the same card can give a different recommendation, and the decision is made by a person regardless of the card. The AI recommendation and the entry route decision work only on Opportunities in the `Shortlisted` state. If the Opportunity is not yet `Shortlisted`, a reason message appears in place of the card with a link to **Go to the S3 decision tab**. In S3, confirm the synergy score and click **Select this opportunity** (the Opportunity must already be in the `Assessed` state from S2). The server checks this condition as well as the screen, so both the recommendation and the decision are rejected unless the Opportunity is `Shortlisted`.
3. On the `Competitive structure` tab, read the S1 competitive structure (the major-companies table: company, tier, notes).
4. Open the `Evaluation evidence` tab. Read `Evidence by signal` and `Required capability level` (`Required capability`, `Met`, `Partially met`, `Not met`, `Coverage rate`).
5. In `Five-criteria scoring (Stage 2, 20% each)` on the same tab, choose `Intent (Stage 1)` (`Consolidated` or `Capability approach`). For each of the five criteria (`Control need`, `Capability criticality`, `Market uncertainty`, `Integrated capability`, `Capability acquisition speed`), choose one of `1 · Low`, `2 · Medium`, `3 · High` and enter a `Rationale`, then click **Save**. When you finish the inputs, there is **To the decision tab →**.
6. If needed, run a deliberation from `Convene committee` on the `Committee deliberation` tab. The options are `Committee review, then proposal`, `Human input per round`, and `Human review only`, along with an item to `Proceed` with the `Preliminary feasibility study (Pre-FS)`. In environments where the interactive meeting is on, convening shows a one-line status and a **View meeting** button on the screen (see the section `Following a committee meeting in progress` below). When the deliberation ends, `Deliberation result` shows `Chair synthesis (proposal)` (with a GO, HOLD, or KILL badge) next to `Minority opinion (verbatim preserved)`. Below that, read the minutes with **View minutes** and have a person confirm them with **Confirm minutes** (see the section `Reading the committee minutes` below).

![S4 Committee deliberation tab with the convening history expanded](images/s4-07-committee-history.png)
*Caption: The `Committee deliberation` tab for the demo Brown Field deal. `Committee convening history` (2 entries) is expanded and the first row is open. You can see `Chair synthesis (proposal)` (`GO` and `Veto dissent reflected`), `Minority opinion (verbatim preserved)`, and **View minutes**. The second row was opened at a different time, so it is a separate meeting stacked in the history.*

7. Open the `Decision` tab. Read the `Reviewed deal facts` table at the top (market, discovery rationale).
8. In `Track *`, choose `Greenfield — enter on our own capabilities` or `Brownfield — combine with an existing company or assets`.
9. For Brown Field, in `Route * (Brownfield)` choose one of `M&A`, `JV (joint venture)`, `Strategic investment`, `Minority investment`, `Partnership`, `R&BD (joint research)`, or `Internal venture (CVC)`. For Green Field, `Route (optional)` may be left blank. In both cases, choose `Intent (Stage 1) *` (`Consolidated` or `Capability approach`).
10. Write `Decision rationale *` (cite the S1 market analysis and the S3 fit assessment) and `Alternatives considered *` (the tracks and routes you did not choose, with reasons).
11. To stop partway, click **Save** (the draft is kept, with no completeness check).
12. When the five criteria and the rationale are all filled in, click **Decision** to record it immutably. Only a person makes this record. If the Stage Gate GO is rejected with `Gate prerequisites are incomplete.`, the names of the stages that are not yet finished follow on the same line, joined by `·`. Finish the listed stages first, then record again.
13. Expand `Decision history (1) view` to read the recorded decision and its full rationale. If you convened a committee, a meeting row is attached below it under `Committee deliberation history`, and the row's `Minutes` button reopens the minutes. What you see in a row is described in the table `Reading a committee deliberation history row`.

![Committee deliberation history below the decision history on the Decision tab](images/s4-10-decision-committee-history.png)
*Caption: The `Decision` tab with `Decision history (1) view` expanded. Below the recorded decision table, `Committee deliberation history` shows a meeting row (opened time, committee name, Stage Gate, duration, `Interactive`, `Proposed`) and a `Minutes` button.*

![S4 Evaluation evidence tab](images/s4-02-evaluation-basis.png)
*The `Evaluation evidence` tab. It has the five-criteria scoring table, `Save`, and `To the decision tab →`.*

![S4 Decision recorded (Decision tab), Brown Field](images/s4-03-decision-recorded.png)
*The `Decision` tab. The `Decision recorded` badge sits beside the title, `Track` is filled in as `Brownfield — combine with an existing company or assets`, and `Route` as `M&A`.*

![S4 decision for a Green Field deal](images/s4-04-gf-decision.png)
*The `Decision` tab for a Green Field deal. `Track` is `Greenfield — enter on our own capabilities` and `Route (optional)` is blank. The `Route recommendation` card at the top points to Brownfield in the demo, which differs from the recorded decision.*

## Legal and regulatory screening and checklist records

Separately from the entry route decision, S4 has a legal and regulatory screening. The legal counsel agent (`legal-counsel`) gives a verdict on each item of the `Legal and regulatory checklist` (items `lr-01` to `lr-07`). The text of statutes is checked with k-law, and legal judgement belongs to legal counsel. This agent's verdict is a draft, and the Stage Gate decision is made by a person.

- There is no input screen for entering a verdict. The system reads the verdict a person recorded and uses it as the checklist status (records are append-only and are never erased).
- This check is currently on as an **advisory stage**. An empty verdict does not block S4. In a production environment, `What remains at this stage` may show an advisory line such as `[advisory·shadow] chk-legal-regulatory checklist verdict is required (Screening gate) — no verdict has been recorded`; this line does not appear in a development environment.
- When it moves to enforcement, `Legal and regulatory screening result (legal-regulatory checklist lr-01 to lr-07)` becomes a required item and S4 cannot be completed without it. A required item must be `Met`, or `Not applicable` with a reason written. Recommended items do not block.
- It does not apply to Opportunities created before this check existed.

For Green Field, S5 reads the `Green Field feasibility checklist` (`gf-01` to `gf-12`) and the `Site selection checklist` (`ss-01` to `ss-09`) in the same way ([40-greenfield-s5-own-entry](40-greenfield-s5-own-entry.md)).

## Following a committee meeting in progress

The committee holds an **interactive** meeting, as if people were gathered in one room talking. Every statement is made by an AI member. It is not a meeting of people, and the decision is still made by a person.

> [!NOTE]
> Interactive is the default. If the environment setting `CO_NEWBIZ_COMMITTEE_ENGINE` is left empty, new meetings open as interactive (`turns`). In an environment where the administrator sets `CO_NEWBIZ_COMMITTEE_ENGINE=rounds`, meetings open in the earlier format (each member writes one position statement per round). A meeting that is already open stays in the format it was opened with. A row with the `Interactive` badge in the history is an interactive meeting. Earlier-format meetings without the badge appear as described in the `Earlier-format minutes` table below.

**How the meeting proceeds**

- For each deal, the chair picks 3 to 5 attending members and writes one line giving the reason for each pick. Members with a veto or a mandatory review role (the `Risk review seat`) are always included.
- Members address each other by display name (`Legal seat`, `Financing seat`, and so on), asking questions, answering, and rebutting.
- When an deal ends, the chair proposes a consensus and only the members attending that item vote. Members who were not picked are recorded as `Not participating` and are not counted as in favor. Silence is not read as agreement.
- A member who is not participating may also request the floor once per deal if their own area has a serious issue. The record shows whether the chair accepted or declined.

**What you see while it runs**

1. When you convene, a one-line status appears on the screen. It shows the current deal number (`Item 2/4`), the member speaking, the number of statements, and the elapsed time on one line.
2. Click **View meeting** to open the meeting window. The window opens only when you click; it never opens by itself.
3. The window follows the newest statement. While you scroll up to read earlier statements, it stops following and a `To the latest (N new statements)` button appears. Click it to return to the newest statement.
4. Closing the window does not stop the meeting (`Closing this window does not stop the meeting.`). Reopen it with **View meeting**.
5. In a meeting that includes human members (`Human input per round`), when it is a person's turn the one-line status changes to a `Your turn` badge with the remaining time. Click **Go speak** to open the window, write the `Statement`, choose a `Recommendation`, and click **Submit statement**. Submitting a statement requires analyst permission or higher. The chair waits up to 3 minutes at a time and up to 20 minutes in total per meeting. If you do not submit in time, the chair records `No response (timed out)` in that seat and moves to the next turn. Statements are never made up on a person's behalf.

**When it stops**

- If a meeting is cut off midway, for example because the server restarts, `The meeting was interrupted` and a **Restart from the stalled item** button appear. Statements from finished items are kept as they are, and the meeting resumes from the item where it stopped.
- For a resumed meeting, the minutes header records `Held in N sessions`, and statements from the interrupted attempt are kept separately in an appendix to the minutes. Nothing is hidden.
- For a meeting that has not finished, expand its row in the history and use `View progress / continue` to rejoin it.

**Reading a committee deliberation history row**

| What the row shows | Meaning |
|---|---|
| Committee name and Stage Gate | Which committee opened the meeting, and for which Stage Gate. Each committee panel shows only that committee's meetings |
| Date and time (hh:mm), and duration | When the meeting was opened and how long it took |
| `Interactive` badge | A meeting opened as interactive |
| `Proposed GO`, `Proposed HOLD`, `Proposed KILL` | The chair's synthesized proposal. It is not a decision |

## Reading the committee minutes

You open a finished meeting with a single **View minutes** action. **View minutes** on the `Committee deliberation` tab and the `Minutes` button in `Committee deliberation history` on the `Decision` tab open the same meeting window. The window has two tabs at the top. `Minutes` is the record organized by the chair, and `Full transcript` is every statement that was made. The minutes are a draft written by AI, and a person reviews them and keeps them as the record (ADR-0104).

![Minutes tab of the meeting window](images/s4-08-meeting-window-minutes.png)
*Caption: The `Minutes` tab. From the top, it shows the `Held` and `Held in N sessions` badges, `Attendees` and `Not participating`, `Discussion by issue`, `Key statements`, the chair's `Consensus proposal`, and the vote summary. This meeting stopped once and then resumed, so it appears as `Held in 2 sessions`. In the demo meeting, key statements were chosen by rule, so the `Some issues lack the chair's selection` badge is attached.*

![Full transcript tab of the meeting window](images/s4-09-meeting-window-transcript.png)
*Caption: The `Full transcript` tab. For each deal, it shows the attending members and the statements exchanged (proposals, concessions, questions, answers, rebuttals) in speaking order.*

Read the interactive minutes (minutes v2) in the following order.

| Section | What you see |
|---|---|
| Header | The notice `AI committee meeting record — not a meeting of people; decisions are made by people.`, `Held` (date and time), `Recorder` (the chair), and `Attendees`. If the meeting ran in parts, `Held in N sessions` |
| `Discussion by issue` | For each deal, the attending members on one comma-separated line, with the reasons for picking them under `Why they were selected`. Members who did not attend are recorded as `Not participating` |
| `Key statements` | The questions, answers, and rebuttals the chair picked, quoted verbatim. If a quote was repaired automatically, a `Quote auto-repaired` chip is attached. For an deal where the chair made no selection, the exchange picked by rule is shown with a `Some issues lack the chair's selection` chip |
| `Consensus proposal (chair)` | The consensus the chair proposed |
| Result and vote | One of `Agreed`, `Partly agreed (reservations)`, or `Unresolved`, plus the tally `Vote: in favor · reserved · abstained · not participating`. `Not participating` is not counted as in favor |
| `Seat recommendations` | Each member's GO, HOLD, or KILL recommendation. If it is a veto dissent, a `Veto dissent` chip is attached |
| `Preserved dissent (verbatim)` | Dissent is preserved as the verbatim statement, not summarized |
| `Open items` | Tasks the meeting left behind and the member responsible. If none, `No record` |
| Appendix | The `Full transcript` tab is Appendix A (all statements). The downloaded `.md` file adds Appendix A and Appendix B (statements from the interrupted attempt) |

The minutes carry no stamp of approval anywhere. Below the window, the `✦ AI draft` badge appears together with the notice `This is an AI-draft section — verify it against the verbatim record in the appendix`. **Confirm minutes** is an action taken by a person with analyst permission or higher; once clicked, the `✓ Confirmed` chip appears along with the name of the person who confirmed and the date. Confirming is a record that the minutes were "read," not a decision record. The chair's `Proposed` recommendation is only a proposal, and the entry route decision is the **Decision** button (people only) on the `Decision` tab.

**Earlier-format minutes**

Meetings opened before interactive became the default (and meetings opened by an administrator who chose the earlier format) appear in their original shape. Rewriting position statements as dialogue would mean inventing conversations that never happened, so old minutes are not rewritten. Read old minutes as follows.

| Section | What you see |
|---|---|
| Status chips | Session status and track, plus `Draft` or `✓ Confirmed`. A draft produced without an LLM carries a `◐ Deterministic fallback generation (no LLM used)` chip, and a draft in which some conclusions were filled in automatically carries a `Some conclusions auto-substituted (N)` chip |
| `Agenda (chair proposal)` | The list of issues the chair proposed. An issue on which opinions split carries a `◐ Issue contested` chip |
| `Discussion by issue` | For each issue, a summary of each seat's statement and a `Conclusion`. The conclusion appears under one of three labels: `Agreed`, `Partly agreed`, or `Unresolved (deferred)`. An `Unresolved (deferred)` item carries an `Open questions (N)` badge that jumps to the `Open questions` zone below |
| `Points of agreement` · `Action items` | What was agreed and what needs doing. If an owner seat exists, it is written beside the item |
| `Preserved dissent (verbatim)` | Dissent is preserved as the verbatim statement, not summarized |
| `Proposed recommendation` | A GO, HOLD, or KILL badge together with "A proposal only, not a decision" |

## Check the result

| What changes on screen | Where you see it |
|---|---|
| Decision badge | `Decision recorded` appears beside the `Decision` tab title and `Decision history (1)` is created |
| Number strip | The next stage on the chosen track (S5 or S6) opens. The side you do not use is shown as `Not applicable` |
| Nature of the record | The `Decision` is an immutable record. To change it, record a new decision (the amendment procedure will be documented separately) |

## Common mistakes

| Misreading | Correct reading |
|---|---|
| Accepting the AI recommendation (`Recommendation: Brownfield`) as the decision and rushing to click **Decision** | A recommendation is a proposal |
| Leaving `Route` blank while choosing Brown Field | It is required |
| Confusing **Save** and **Decision** | **Save** keeps a draft; **Decision** is an immutable record |
| Looking for the "decision tab" named in the text at the top of the screen as some other tab | The actual tab name is `Decision` |
| Treating it as an error that **Decision** cannot be clicked with an analyst account | Only the project lead records the track decision |
| Reading an `[advisory·shadow]` line as a block | It is an advisory line. It does not block the stage until it moves to enforcement |
| Treating it as an error that the AI recommendation does not appear on an Opportunity that has not been screened | It works only on Opportunities in the `Shortlisted` state. The server rejects the AI recommendation and the entry route decision record on the same condition (an error that the Opportunity is not a `Shortlisted` one). Follow the S3 link in the notice and click **Select this opportunity** |
| Reading the `Proposed recommendation` in the minutes or the `Committee deliberation` result as a decision | It is a proposal. The track and route decision is recorded only by **Decision** (people only) on the `Decision` tab |
| Reading the minutes but not clicking **Confirm minutes** | The minutes are an AI draft and need a person's confirmation. A person with analyst permission or higher clicks it |
| Thinking that closing the meeting window stops the meeting | The meeting continues when you close the window. Reopen it with **View meeting** |
| Reading `Not participating` in the minutes as in favor | It is a member who was not picked for that deal. It is not counted as in favor in the vote tally |

## Known discrepancies

- Some text in the review panel appears in English ("Stage S4 (entry route decision) completion predicate is satisfied" and similar; defect record D-12).
- The notice at the top says "on the decision tab," but the tab name is `Decision` (D-11).
- There are demo screens in which the `Route recommendation` card recommends Brownfield even for a Green Field deal. Read them knowing that the card and the recorded decision can differ.

## Check yourself

On the S4 `Decision` tab of `S1-S12 데모 Brownfield 기회`, find and read the recorded `Track`, `Route`, and `Decision history`. Do not click any button.

## Key takeaways

- S4 is the fork in the journey. The `Track` you choose here determines the path that follows (S5, or S6 to S7).
- For Brown Field the `Route` is required, and Brown Field does not simply mean M&A.
- **Save** is a draft and **Decision** is an immutable record; only the project lead clicks Decision.
- The `Route recommendation` card is only an AI proposal.
- The legal and regulatory checklist (`lr-01` to `lr-07`) is judged by the legal counsel agent. It is currently an advisory stage, so you see only the `[advisory·shadow]` line, and it does not block S4.
- Running a `Committee deliberation` leaves AI-draft minutes. In an interactive meeting, 3 to 5 members picked by the chair for each deal exchange questions, answers, and rebuttals; only attending members vote, and `Not participating` is not counted as in favor. Follow progress through the one-line status and **View meeting**, and when it ends, read it with **View minutes**. A person confirms it with **Confirm minutes**, and the `Proposed` item in the minutes is not a decision.

Previous: [22-common-s3-synergy-strategic-fit](22-common-s3-synergy-strategic-fit.md) | Next: [10-greenfield-journey](10-greenfield-journey.md) · [11-brownfield-journey](11-brownfield-journey.md)
