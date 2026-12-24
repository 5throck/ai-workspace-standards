---
id: 98-training-exceptions
lang: en
counterpart: 98-training-exceptions
doc_type: tutorial
stage: training
tracks: [greenfield, brownfield]
personas: [P1, P2, P3, P4, P5]
route: /admin/training
verified_on: '2026-12-21'
verified_build: dev-7748
source_verified_on: '2026-12-21'
translated_from_build: dev-7748
translated_from_hash: 9e044dc6395607de9c7800a2b1aa88d51eb0c39b8e3483753e815fb7c57d3edf
scenario: bf-s1-s12
capture_ids: []
review_status: reviewed
---
# Training exception paths: ten states on secondary deals

**Purpose:** Read HOLD, KILL, conditional approval, kill-criteria override, RAG cap, stale gate, pending countersign, rejected waiver, evidence review, and unknown data confidence on secondary deals separated from the clean showcase chain.

**Who and when:** Brown Field and Green Field showcase learners and instructors. Use after applying the showcase scenario.

**Prerequisites:** The showcase scenario (`bf-s1-s12` or `gf-s1-s12`) is applied as an active run.

Environment setup and facilitation guidance are in [training setup](/wiki/training/en/setup) and [guidelines](/wiki/training/en/guidelines).

Compare with the clean chain on the [S1-S12 Brown Field showcase deal](training-token:{bfOpp}) and the [S1-S12 Green Field showcase deal](training-token:{gfOpp}).

## Why this stage

The clean chain cannot show blocked or reopened gates. The exception module seeds ten exception states on secondary deals. Every secondary deal is recorded in the ownership ledger and carries the `Seeded` badge, and immutable rows remain as history after removal.

## Steps

### 1. Check the exception deals

Confirm the showcase is active on `/admin/training`, then find secondary deals whose names start with `Training exception:` on the deal board.

### 2. Read the ten exceptions

| Exception | What to check on the secondary deal | Expected result |
|---|---|---|
| HOLD decision | The `Pre-FS` HOLD rationale and missing-artifact list | Decision is `hold` and missing artifacts are populated |
| KILL and IC NO-GO | The KILL learning capture and closure record, and the rejected approval chain of a separate project | Learning capture is non-empty; approval chain is `rejected` with no GO |
| Conditional approval and condition | The conditional approval project's approval chain and open condition precedent | Approval chain is `conditional` with one open condition |
| Kill-criteria override | A triggered halt criterion and the override issued by a group reviewer | One active override; the snapshot lists the override ACK |
| RAG capped by data confidence | Two statistical proxy hops, grade C data confidence, and the RAG assessment | Data confidence C and the overall grade is capped |
| Stale gate | A superseded gate decision carrying a stale marker | One stale row; it is not used as the latest decision |
| Pending countersign | A project with an Entity IC GO and no countersign | State is `pending_countersign` |
| Rejected waiver | A waiver rejected by a reviewer different from the requester | Status is `rejected` |
| S1 evidence review | A standard review pending analysis and a lightweight review rejected analysis | States `pending` and `rejected` both exist |
| Unknown data confidence | An analysis and version with no proxy chain and grade `U` | One grade `U` version |

### 3. Compare with gate decisions

1. Open the gate screen and gate decision history of each secondary deal.
2. Compare how HOLD, KILL, pending countersign, and the stale marker affect the ladder and the next stage compared with the GO chain in the clean showcase.
3. An open condition of the conditional approval project may be cleared only by a reviewer who did not create it.

### 4. Check retained records after removal

Removing the scenario deletes mutable rows of secondary deals, while gate decisions, stale markers, overrides, and audit records remain as immutable history and are excluded from gate-integrity KPIs.

## Check the result

| Change you see on screen | Where you see it |
|---|---|
| Exception deal list | Deal board and row-count summary on `/admin/training` |
| Exception states and reasons | Gate screen, condition list, waiver list, and evidence review screen of each secondary deal |
| Retained immutable history | Retained row counts in the remove summary and run history |

## Common mistakes

| Misconception | Correct reading |
|---|---|
| Exception deals are part of the clean chain | The exception module is separated into secondary deals |
| A pending-countersign GO reads as GO | Before countersign it is not an effective GO in the ladder |
| A stale decision is used as the latest decision | Stale-marked decisions are excluded from latest-decision queries |
| A person can ignore the data-confidence cap | The overall grade cannot exceed the data-confidence cap |

## Check yourself

Pick three of the ten exceptions and state the secondary deal name, expected state, and the screen where you check it.

## Key takeaways

- The exception module seeds ten exception states on secondary deals separated from the clean chain.
- Every exception row is recorded in the ownership ledger; immutable rows remain after removal.
- Read HOLD, KILL, conditional approval, override, cap, stale, pending countersign, rejected waiver, evidence review, and unknown data confidence distinctly.

Previous: [97-training-practice-greenfield](97-training-practice-greenfield.md) | Next: [99-training-setup](99-training-setup.md)
