---
id: 96-training-practice-brownfield
lang: en
counterpart: 96-training-practice-brownfield
doc_type: tutorial
stage: training
tracks: [brownfield]
personas: [P1, P2, P3, P4, P5]
route: /admin/training
verified_on: '2026-12-21'
verified_build: dev-7748
source_verified_on: '2026-12-21'
translated_from_build: dev-7748
translated_from_hash: 8877c94c5a47252174fab8172df21c0dcf3a40d0d2f236aba420950a9fe0b873
scenario: bf-s1-s12
capture_ids: []
review_status: reviewed
---
# Training exercises: Brown Field track

**Purpose:** Walk through the Brown Field showcase and three practice checkpoints to learn gate recording, committee sessions, condition clearance, and exception paths.

**Who and when:** Brown Field learners and instructors. Read during class after applying the scenario.

**Prerequisites:** Completed the apply procedure in [95-training-getting-started](95-training-getting-started.md) and signed in with a learner account.

Environment setup and facilitation guidance are in [training setup](/wiki/training/en/setup) and [guidelines](/wiki/training/en/guidelines).

## Why this stage

The Brown Field track runs S1 to S4, then S6 target sourcing and S7 target selection, then S8 to S12. The showcase shows a complete chain with seven gates GO, committee sessions, and condition records. Practice checkpoints stop at S4, S8, and S11 so learners record the remaining human decisions themselves.

## Steps

### 1. Read the showcase chain (bf-s1-s12)

1. Open the [S1-S12 Brown Field showcase deal](training-token:{bfOpp}) and check S1 to S4 on the numbered strip. S5 is marked as not used.
2. On the [Brown Field project](training-token:{bfProj}), check S6 to S12 and the gate badges. The gates in order are `Screening`, `Pre-FS`, `Target Screening`, `FS`, `DD`, `Entity IC`, and `Group IC`.
3. In committee history, check the two S4 route-steering sessions (one resumed across two sittings), one S7 shortlist session, and the project Entity IC and Group IC committee sessions.
4. In the DD workspace, read the Brown Field feasibility checklist, the six M&A validators, the time-limited waiver item, and the reasons for non-pass items.
5. Open the [primary target](training-token:{bfTarget}) and [target company](training-token:{bfCompany}) to check registration and screening evidence.

### 2. S4 practice checkpoint (bf-practice-s4)

1. Each learner copy holds only S1 to S3 artifacts. The entry-route decision and the `Screening` and `Pre-FS` gates are open.
2. Enter the decision rationale on S4 and record the gates. For a GO, give a reason for every snapshot item.
3. An Entity IC or Group IC GO takes effect only after a second reviewer countersigns it.

### 3. S8 practice checkpoint (bf-practice-s8)

1. S1 to S4 and S6 to S7 artifacts and the first three gates are already recorded.
2. Confirm the WACC subject and discount and hurdle rates as a person, adopt a case, record target selection, and record the `FS` gate.
3. Until confirmation, outputs that use the discount rate are marked provisional.

### 4. S11 practice checkpoint (bf-practice-s11)

1. Gates through `DD` are recorded, while Entity IC and Group IC decisions are open.
2. Record the Entity IC GO, have a different reviewer countersign it, clear the pre-group condition, and record the Group IC GO.
3. An open condition blocks the Group IC GO. Only a reviewer who did not create the condition may clear it.

### 5. Reset after class

When the instructor resets the scenario on `/admin/training`, learner copies and accounts are recreated under a new run sequence.

## Check the result

| Checkpoint | Seeded state | Decision the learner records |
|---|---|---|
| `bf-practice-s4` | S1 to S3 artifacts only | Entry mode decision, `Screening` and `Pre-FS` gates |
| `bf-practice-s8` | First three gates GO, S8 data ready | WACC confirmation, case adoption, target selection, `FS` gate |
| `bf-practice-s11` | Gates through `DD` GO, S10 deal structure ready | `Entity IC` and `Group IC` decisions and countersigns, condition clearance |
| `bf-s1-s12` | Seven gates GO, committee, condition, and waiver records | Read-only showcase |

## Common mistakes

| Misconception | Correct reading |
|---|---|
| Pressing decision buttons on the showcase is fine | Use the showcase as read-only. Records are immutable |
| Another learner's copy can be opened | Practice accounts are members only of their own copy project |
| Recording an Entity IC GO takes effect immediately | It takes effect only after a different reviewer countersigns |
| The person who recorded a condition can clear it | Only a reviewer who did not create the condition may clear it |

## Check yourself

Name the seven gates of the `bf-s1-s12` project in order and explain how an Entity IC GO reads in the ladder before its countersign in `bf-practice-s11`.

## Key takeaways

- The showcase shows a complete Brown Field chain with committee, condition, and waiver records.
- Practice checkpoints leave human decisions at S4, S8, and S11.
- Gate GOs apply snapshot reasons, countersigns, and condition clearance rules together.

Previous: [95-training-getting-started](95-training-getting-started.md) | Next: [97-training-practice-greenfield](97-training-practice-greenfield.md)
