---
id: 55-brownfield-s11-closing
lang: en
counterpart: 55-brownfield-s11-closing
doc_type: how-to
stage: S11
tracks:
- brownfield
personas:
- P3
- P2
route: /projects/{id}/ic-review
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 3f3cfce961b6929dd429691273a8efdb36db89e1366d9f561212ebee6703c389
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Read the IC materials and record the Investment Committee decisions

**Purpose:** Read the IC materials, have a person record the Entity Investment Committee and Group Investment Committee decisions in order, and leave the baseline (kickoff) from which integration (PMI) starts.

**Who and when:** Committee members and the project lead. This comes after S10, at the gate stages `Entity Investment Committee` (`entity_ic`) and `Group Investment Committee` (`group_ic`).

**Prerequisites:** ① Previous stage: the S10 investment structure hypothesis (`Four-axis review complete`) and funding plan (`Balanced`). ② Required permissions: only a person records decisions, and within a project, analysts and above take part in the review. ③ What to have ready: the S10 investment structure hypothesis and funding plan.

> [!NOTE]
> **Brown Field only:** Acquisitions and minority investments do closing (deal completion) work, so `Establishment execution, five steps` does not apply; you record the `PMI kickoff` instead. Green Field must finish the five establishment execution steps (see [Common S11 investment review and execution](33-common-s11-ic-and-execution.md)).

> [!NOTE]
> The screenshots on this page were taken with trial sample data (a demo). The company names and numbers on your screen will differ.

## Why this stage

S11 bundles the S10 investment structure hypothesis and funding plan into one IC materials. Using this package, the Entity Investment Committee and then the Group Investment Committee review the question "Should we invest?" The package gathers the per-scenario NPV and IRR of the adopted case, the S9 `DD summary`, and the proposed `Overall grade`, and only a person records the decision (GO, HOLD, KILL) together with its evidence. Once written, a decision is not edited; you continue by writing a new decision. The IC materials is a single set placed before the committee, and it is also the baseline from which post-approval integration work starts. After approval, an acquisition or minority investment records a `PMI kickoff` instead of establishment execution, leaving the starting point for integration (PMI).

![S11 investment review screen](images/s11-bf-01-closing.png)
*Caption: The whole `11 Investment review & execution` screen of a demo Brown Field project (the `IC materials` inner tab). From the top come five inner tabs (`IC materials` · `Investment review procedure steps` · `Execution · PMI` · `Execution baseline` · `Decision-making and approval record`) followed by the `IC materials` (adopted business-case NPV and IRR, `DD summary (S9)`, `Overall grade`). The five establishment execution steps and the PMI kickoff are on the `Execution · PMI` inner tab.*

## Steps

1. Click `11 Investment review & execution` in the stage strip (`/projects/{id}/ic-review`, tab `Investment review`). The question is "Should we invest?"
2. In the `Three-stage review` line, read the counts of `Verified`, `Could not verify`, and `Judgement needed`. This screen has no pass mark. It only tells you what was verified and what could not be verified.
3. In the `IC materials` card, read `Adopted Business Case (S8)`. There is a table of quantiles, `NPV (KRW millions)`, and `IRR` for each scenario (`base`, `downside`, `upside`) of the adopted case.
4. Read the `DD summary (S9)` chip and its note on the same card. It shows the number of judgements and the number of unmet required items, and "areas that could not be verified" shows the number of checklist items still at `Draft AI Status`. This is a reference indicator and does not block the gate.
5. Read the `Overall grade`. The overall grade appears only when all six dimensions have been evaluated. Missing dimensions are listed as `Unevaluated dimensions`. The `AI recommendation (not an approval)` chip means the value was proposed by AI.
6. Read the `Establishment execution — five steps` card on the `Execution · PMI` inner tab. For an acquisition or minority investment it says, "The five establishment execution steps do not apply to this project's entry mode (acquisition)." For a project whose entry mode is joint venture, for example, the five steps apply.
7. Record the Entity Investment Committee and Group Investment Committee decisions on the `Decision-making and approval record` inner tab. The order is `Entity Investment Committee` → `Group Investment Committee`. `Record subject` shows the committee you are about to record for, and you can switch it with `Change to another committee`.
8. If you need a draft of the rationale, click `Generate AI brief`. The brief is a proposal and does not change the `Decision` selection.
9. Under `Decision`, choose one of `GO`, `HOLD`, or `KILL`, write `Evidence *`, and click `Decision`. The entity side comes first, the group side after. If you try to record GO while incomplete deliverables remain, you must write the `Exception evidence (required)` yourself. The table columns `Progress`, `Decision`, and `Evidence` show what was recorded. Expanding `Decision history (n records — append-only, per committee)` shows earlier records.
10. Record the `PMI kickoff` on the `Execution · PMI` inner tab after entity and group approval. This card appears only for acquisitions (`M&A`), joint ventures (`JV (joint venture)`), and `Strategic investment`. Write `Integration lead (required)` and `Integration plan baseline (required, 20+ chars)`, and click `Record kickoff (confirmation needed)`. The confirmation window says `An agent cannot record this on your behalf`.
11. Confirm the approval result as a document on the `Reports` tab. Create a draft with **🧾 Compose from the investment-committee pack** (it is assembled automatically from §8 risk heatmap summary through §12 investment review procedure steps), read it with **Preview**, then download it as docx, pdf, or hwpx. You can remove a saved snapshot from the history list with **Archive** and reopen it with `View archived`. The charter can be opened at any time through the shared link `Charter` at the right end of the tab row or the `View the project charter →` link at the top.

## Check the result

- The chip at the top of the screen changes to `Investment committee 2/2 GO`.
- The `PMI kickoff` card shows `● Kickoff recorded`, the integration lead, the recorder, and the date. If it shows `○ Kickoff not recorded`, S11 is not complete.
- In the stage strip, `11 Investment review & execution` is completed and you move on to S12.
- The S11 completion requirements are the entity and group approval records, and the kickoff record for any `Route` where PMI applies.

## Common mistakes

- Reading the overall grade on the `AI recommendation (not an approval)` chip as an approval. In this system an investment decision exists only when a committee member records it with `Decision`.
- Trying to record the Group Investment Committee decision first. The Entity Investment Committee comes first.
- Trying to record the kickoff before approval. Record it after entity and group approval.
- Looking for the `PMI kickoff` card under `Minority investment`, `Partnership`, `R&BD (joint research)`, or `Internal venture (CVC)`. For these `Route` values the card does not appear, and the S12 `PMI` tab is not shown either.
- Trying to record a decision through an agent or an external call. A person records decisions on the screen (REST is person-only).

## Known discrepancies

- English and abbreviations (`RAG`) remain in the card title `IC materials — Business Case · DD · RAG proposal`, and English such as `not graded` and `amber` is mixed into the `Overall grade` chip. The agreed term is `Overall grade`.
- The `Establishment execution — five steps` card also appears for acquisition projects but contains only the explanation that it "does not apply". The guidance text shows a design number (ADR-0047) as is.

## Check yourself

In `11 Investment review & execution` of the demo Brown Field project, find and read the `Decision` and `Evidence` for the `Entity Investment Committee` and `Group Investment Committee`, and the `Integration lead` on the `PMI kickoff` card. Do not click any buttons.

## Key takeaways

- S11 is the stage that reviews "Should we invest?" through the Entity and then the Group Investment Committee, and only a person records the decisions.
- The `Overall grade` is an `AI recommendation (not an approval)` and appears only when all six dimensions have been evaluated.
- The `Establishment execution, five steps` do not apply to acquisitions and minority investments; you record the `PMI kickoff` after entity and group approval. PMI applies only to `M&A`, `JV (joint venture)`, and `Strategic investment`.
- The report draft is created with `compose from the investment-committee pack` and is a draft, not an approval.

Previous: [54-brownfield-s10-deal-structure](54-brownfield-s10-deal-structure.md) | Next: [56-brownfield-s12-integration-pmi](56-brownfield-s12-integration-pmi.md)
