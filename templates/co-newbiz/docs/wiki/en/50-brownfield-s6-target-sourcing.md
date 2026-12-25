---
id: 50-brownfield-s6-target-sourcing
lang: en
counterpart: 50-brownfield-s6-target-sourcing
doc_type: how-to
stage: S6
tracks:
- brownfield
personas:
- P1
- P2
route: /deals/{id}/s6
source_verified_on: '2026-11-22'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: b27bae01c4d83ccfac90bacb4092070f308372758612500299fd167beb262cb8
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Sourcing target candidates

**Purpose:** To answer "Who will we combine with?", define the target market and fill in a list of existing companies and assets worth combining with (on screen cards and tables it is `Full candidate list`; on the input and output chips it is `Long List`).

**Who and when:** Analysts fill it in and the project lead confirms. It starts from a deal that recorded `Brownfield` in S4, and the stage ends only when a person records `GO` at the `Pre-FS` gate.

**Prerequisites:** ① Previous stage: the S4 `Decision` record (`Track` and `Route`). The `Pre-FS` gate is recorded within this stage. ② Required permissions: registering candidates requires analyst permission. ③ What to have ready: the S1 market analysis and the S3 required capabilities (they are the basis for the AI definition draft).

> [!NOTE]
> **Brown Field only:** S6 is exclusively for Brown Field. Green Field skips this stage and goes to S5 ([Green Field S5 own entry](40-greenfield-s5-own-entry.md)).

> [!NOTE]
> The screen captures on this page were taken with fictional test data (demo). The company names and numbers you see on screen differ from your own data.

## Why this stage

S6 is where you start answering the question: "Who will we combine with?" A deal that recorded `Brownfield` in S4 now looks for a counterpart. The order matters. The `Evaluation target direction` must first set the candidate eligibility criteria (scope) and the minimum number of candidates, so that the candidate list (`Long List`) gathered within that scope becomes a set you can compare. It is like house hunting: you fix the neighborhood conditions first, then collect the listings. The AI's draft definition and web search candidates are only suggestions, and registering candidates requires analyst permission. S6 and S7 are separate screens. Gathering candidates and the `Pre-FS` decision are made on this S6 screen, and narrowing down and the gate (`Target Screening`) are handled on the S7 screen in [Brown Field S7 target selection](51-brownfield-s7-target-selection.md). Until a `Pre-FS` `GO` is recorded, S7 stays locked.

![S6 candidate universe criteria screen](images/s6-01-universe-criteria.png)
*The `6 Target candidate discovery` screen of a demo Brown Field deal. On the left is `Evaluation target direction`, and on the right is the `Candidate discovery — filling the full candidate list` card. The current-position marker in the stage strip appears in only one place, `6 Target candidate discovery`.*

## Steps

1. From the deal overview, click `6 Target candidate discovery` in the stage strip. The large title is `S6 Target candidate discovery`, the subtitle below it is `Target discovery & selection`, and the question is "Who will we combine with?"
2. Expand `Inputs and outputs` and read what this stage receives and what it hands off. In the `Three-stage review` line below it, check the counts of `Verified`, `Could not verify`, and `Judgement needed`. If a gate decision has been recorded, the collapsed line shows a decision-state chip such as `✓ Preliminary Feasibility Study (Pre-FS) GO recorded` instead of the counts.
3. If the `Evaluation target direction` card has no definition yet, click `Set evaluation target direction`; if it already has one, click `Edit`. The window title is `Edit evaluation target direction`.
4. If needed, click `Generate direction draft` in the window, and the AI creates a draft (`Proposal · AI`) based on the S1 market analysis and the S3 required capabilities. The draft proposes a one-line conclusion, scope (industry, region, size), value chain position, and the candidate types to prioritize and the directions to exclude (up to 3 each). The server checks citations and numbers against the evidence list, leaves fields without evidence blank, and marks them `Needs verification`. The one-line market basis (size, growth rate, profitability by stage) is built by the server from S1 values. The AI draft doesn't propose technical capability, certification, or track record conditions as scope or exclusion criteria. Capability fit is judged per candidate in S7. If you like it, click `Apply to the direction input`. This button only fills the input fields and doesn't save, and the minimum number of candidates doesn't change.
5. Check the input fields and the minimum number of candidates yourself and click `Save direction`. No values take effect until you save.
6. Gather candidates in the `Candidate discovery — filling the full candidate list` card. If the `Evaluation target direction` lists candidate types to prioritize, the web search query and the AI candidate proposals look for those types first and don't propose the directions to exclude. There are three methods.

   | Method | What it does |
   |---|---|
   | `Market and company master` tab | Pick from the candidates proposed by the company master. The number next to the tab name is the number of proposals |
   | `Web search` tab | The `Web search candidate proposal` window opens. Only companies with evidence are proposed, and for items you like, click `Register in the full candidate list`. Click `Dismiss` if you don't need one, or `Regenerate` to get them again |
   | Manual registration | Write the name in `Candidate company name * (full candidate list)`, and for a listed company write the `DART ID (optional, 8 digits)` or find and pick it with `DART search`. For an unlisted company, the name alone is enough. Finally click `Register candidate` |

7. Check the registered candidates in the full candidate list (`Long List`) table below. The columns are `Candidate`, `DART Corporation Code`, `Financial and technology evaluation`, `Provisional ranking · Status`, and `Actions`. At the top right the counts appear, such as `Full candidate list 3 · Final Candidate List 1`. The score chip shows only the score, such as `Financial 50 · Technology 50`, and if some items haven't been judged a `Some items not evaluated` line is added, and if there are AI judgements a person hasn't yet reviewed an `n AI judgements not reviewed` line is added. Hover over the chip to read the number of items judged in a tooltip. The `Provisional ranking` cell shows only `Provisional`.
8. The `Actions` cell of each row has the **AI evaluation**, **Review items**, and **Compare versions** buttons in order, and **Review Completion** at the end.

   | Button | What it does |
   |---|---|
   | **AI evaluation** | Evaluates only that one candidate. Financials are a judgement from applying rules to DART figures, and technology is a judgement proposed by an LLM that quotes evidence passages from filings. The result is reflected directly in the item judgements with no confirmation step. It is disabled only while that candidate is waiting or running. The `AI evaluation` at the top queues all candidates and is always clickable |
   | **Review items** | Goes to the `Evaluation` tab of the candidate detail screen. For each item, a judgement source badge (`Person`, `Rule`, `AI`) appears at the front; rule judgements are confirmed all at once (`Confirm all n rule judgements`), and AI judgements are confirmed one item at a time |
   | **Compare versions** | Expands the AI evaluation version history, read-only |
   | **Review Completion** | Ends that candidate's review and moves it up to the Final Candidate List (formerly called `promotion`). Only a person can click it, and a warning appears if unreviewed AI judgements remain. Review Completion itself isn't blocked, but a gate `GO` isn't recorded while unreviewed AI judgements remain |

   Read the evaluation criteria and thresholds by opening the `Evaluation criteria` window.

   **AI evaluation runs through a per-candidate queue.** Each candidate becomes one evaluation job, and all runs share one pool of workers that process 3 jobs at a time.

   | Where to read it | What you see |
   |---|---|
   | Start | Even if another evaluation is running, starting isn't rejected. The remaining jobs wait as `Waiting`. A single candidate's `AI evaluation` is processed ahead of the waiting full-evaluation jobs. The start window shows how many candidates will be queued and how many will be skipped |
   | Progress panel | For each running run you see `{done}/{total} done · {running} running · {queued} waiting`, followed by counts of `Skipped`, `Cancelled`, and `Failed` when they are not 0 |
   | Candidate row | Changes in the order `Waiting` → step text (such as drafting the financial assessment) → result. A candidate that is already waiting or running elsewhere is skipped as `Already running`. The same label appears when a stuck run is holding that candidate, and it is released when you resume or stop that run. A cancelled job is `Cancelled`. A waiting row has `Cancel waiting` |
   | Limits | A deal can have up to 200 waiting jobs. Beyond that you get a message to try again later. Each candidate has a start cooldown, so pressing repeatedly tells you to wait a moment. A run with no progress for 10 minutes becomes `Stopped — resume`, and a single job that stalls for more than 10 minutes ends as failed |
   | Stopping | Stopping a run cancels the waiting jobs. Jobs already running finish their current step and then stop, and judgements already applied remain |
9. Click a candidate name to go to the candidate detail screen (`Company profile`). It has the tabs `Overview`, `Strengths and weaknesses SWOT`, `Financials`, `Filings`, `Precheck evidence`, `Evaluation`, and `Sources`, and you can get an analysis draft with `Run AI analysis`.
10. A person records the `Pre-FS` decision that closes this stage. The `S6 completion criteria` on screen are four lines: `Evaluation target direction (Target Universe)`, `Long List candidate required attributes and sources`, `Long List minimum coverage`, and `Pre-FS gate GO decision`. The first three lines become `Met` once the data is filled in, and the last line becomes `Met` when a person records `GO` in the `Decision-making — Preliminary Feasibility Study (Pre-FS)` card at the very bottom of the screen. When all four lines are `Met`, they collapse into one line, `All four completion criteria are met`, and `7 Target selection` (S7) opens. The `Pre-FS` decision is recorded by choosing one of `GO`, `HOLD`, and `KILL` and writing a rationale, and only a person can record it. If you record `HOLD` again after `GO`, the `GO` becomes void, this stage returns to incomplete, and S7 locks again.

## Check the result

| Change left on screen | Where you see it |
|---|---|
| `Evaluation target direction` card | A one-line conclusion appears at the top, followed by the scope (industry, region, size), value chain position, candidate types to prioritize, directions to exclude, and a one-line market basis. The evidence and citations are collapsed and read-only. The AI suggestion only fills the modal input fields through `Generate direction draft`, and a person does the saving (`Save direction`). The modal has input fields for conclusion, scope, value chain position, and the types to prioritize and exclude, plus the minimum number of candidates |
| `Full candidate list` table | Candidates are added as rows and the count at the top right increases |
| S6 completion criteria | An evaluation target direction exists, the number of candidates with the required attributes and sources is at or above the minimum number of candidates (default 3), and a person has recorded `GO` at the `Pre-FS` gate. The stage is done when all four lines of `S6 completion criteria` are `Met` |
| `Evaluation needed` indicator | Means the financial and technology evaluation isn't finished yet |
| Judgement source badge | At the front of each item in the candidate detail `Evaluation` tab you see `Person`, `Rule`, or `AI`. AI evaluation results are reflected in the score right away without a `Provisional` chip, and when a person confirms them they change to `Person` |

## Common mistakes

| Misunderstanding | Correct reading |
|---|---|
| Registering candidates without an evaluation target direction | First set the candidate eligibility criteria (scope) and the minimum number of candidates |
| Accepting the AI-suggested definition or web search candidates as they are | Both are suggestions; web search candidates carry a source reliability (A, B, C), and candidates without evidence are marked `Unverified` |
| Thinking AI evaluation results must go through a confirmation step before they take effect | There is no confirmation step. Results are reflected directly in the item judgements, and a person reviews item by item and turns them into `Person` judgements |
| Thinking you can't start a new evaluation while another one is running | Starting isn't rejected. The remaining jobs wait as `Waiting` and run in turn |
| Reading `Already running` on a candidate row as an error | That candidate was already waiting or running, so it was skipped this time. Start again after it finishes, or if a paused run is holding it, resume or stop that run |
| Thinking the AI does **Review Completion** for you | Only a person clicks it. If there are unreviewed AI judgements, a warning appears first |
| Thinking a gate `GO` can be recorded while unreviewed AI judgements exist | If AI judgements a person hasn't yet seen remain, a gate `GO` (`Pre-FS`, `Target Screening`) is rejected with `n AI-draft Verdicts are waiting for human review`. It is cleared when you go in with **Review items**, review the AI judgements item by item in the candidate detail `Evaluation` tab, and save. Auto Rule Verdicts and person judgements don't block it |
| Thinking S7 work is blocked even though all the data is filled in | The `Pre-FS` gate `GO` hasn't been recorded yet. A person must record `GO` in the `Decision-making — Preliminary Feasibility Study (Pre-FS)` card at the bottom of this screen for S7 to open |
| Looking for the `Target Screening` approval record on this screen | S6 has no approval record. It is done in the `Decision-making — approval record` tab of the S7 screen |
| Thinking candidate registration is blocked because you came in with a read-only account | The message "Candidate discovery and registration require analyst permission." appears |

## Known discrepancies

- English terms such as `Long List` remain in the input and output chips and in the names of the `S6 completion criteria` lines.

## Check yourself

In `6 Target candidate discovery` of the demo Brown Field deal, read the `Evaluation target direction` text and check whether the number of candidate rows in the `Full candidate list` table matches the count at the top right. Don't click any buttons.

## Key takeaways

- S6 is the stage where you first set the evaluation target direction (scope and minimum number of candidates) and then fill the `Full candidate list`.
- S6 ends only when a person records `GO` at the `Pre-FS` gate. Without `GO`, S7 stays locked.
- There are three ways to gather candidates: `Market and company master`, `Web search`, and manual registration, and registering requires analyst permission.
- The AI definition draft and web search candidates are suggestions, and web search candidates carry a source reliability (A, B, C).
- S6 and S7 are separate screens. On each candidate row, review per candidate with **AI evaluation**, **Review items**, **Compare versions**, and **Review Completion**.
- AI evaluation runs through a per-candidate queue (3 at a time); starting isn't rejected, and the remaining jobs wait as `Waiting`. Results are reflected directly in the item judgements with no confirmation step and are distinguished by source badges. A person reviews item by item, and only a person does **Review Completion**.
- While AI judgements a person hasn't yet reviewed (`n AI judgements not reviewed`) remain, a gate `GO` isn't recorded. It is cleared when you review the items and save.

Previous: [11-brownfield-journey](11-brownfield-journey.md) | Next: [51-brownfield-s7-target-selection](51-brownfield-s7-target-selection.md)
