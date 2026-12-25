---
id: 40-greenfield-s5-own-entry
lang: en
counterpart: 40-greenfield-s5-own-entry
doc_type: how-to
stage: S5
tracks:
- greenfield
personas:
- P2
- P1
route: /deals/{id}/s5
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 743f142d6d32a1588a07bfe15e950f8ee14a52878cdf350b7aac25568334fdf0
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Build the own-entry plan (S5)

**Purpose:** Judge the capability gaps to see whether you can enter on your own, enter the staffing plan and the investment review requirements, review the investment simulation, and then have a person record the `Pre-FS` gate to hand off to S8.

**Who and when:** An analyst enters the data, and the project lead records the `Pre-FS` gate. This happens after you record `Greenfield` in S4.

**Prerequisites:** ① Previous stage or gate: `Track` recorded as `Greenfield` in S4. ② Required permission: you need analyst permission or higher to write. ③ What to have ready: the required capabilities defined in S3 (if there are none, a notice tells you to define them first in S5), and the demo deal `S1-S12 데모 Greenfield 기회`.

> [!NOTE]
> **Green Field only:** S5 is Green Field only. Brown Field goes to [50-brownfield-s6-target-sourcing](50-brownfield-s6-target-sourcing.md) instead of S5.

> [!NOTE]
> The screens on this page use practice demo data. The deal names and input values differ from your data.

## Why this stage

S5 answers the question "Can we enter on our own?" If you chose the build-it-new Green Field journey in S4, you now test whether that plan is feasible with your own strength. You judge the achievability of each required capability defined in S3, enter the staffing plan and the investment items, and use the investment simulation to see the range of feasibility. It is like gathering the blueprint and the estimate before construction onto one sheet. The screen has six tabs (`Entry strategy` → `Required capabilities` → `Staffing plan` → `Investment` → `Investment simulation` → `Review/confirm`), and the order in which the data is created is the tab order. The investment items are the starting point of the S8 business case rows, so the values you enter here carry straight into the next stage. AI goes no further than proposing a draft, and a person makes the judgements and records.

## Steps

1. In the numbered strip on the deal screen, select `5 Greenfield entry`. The title `S5 Greenfield entry` and the question "Can we enter on our own?" appear. The `TabNav` at the top of the screen shows six tabs, and the tab you are viewing is remembered in the `?tab=` value of the address.
2. On the `Entry strategy` tab, choose the entry mode. You can select multiple of `Build`, `Partnership`, `Hire`, and `Investment`, and you must set exactly one of them as the `Primary mode`. In `Selection rationale`, write why you chose this mode and how it closes the capability gaps, and in `Alternatives considered but not chosen, and reasons (optional)`, write the options you dropped. If the resolution mode in a capability judgement (see the judgement below) differs from the entry strategy chosen here, a caution is shown.
3. Select `Save entry strategy`. This button saves only the entry strategy fields (mode, rationale, alternatives) and does not touch values on other tabs. `Entry strategy proposal (AI)` is a proposal that fills only the empty fields with a draft; it is not a save.
4. On the `Required capabilities` tab, read the list of required capabilities from S3 and judge achievability row by row (resolution mode, expected level, cost, duration, achievability). If capabilities have not yet been defined in S3, use the link in the notice to go to S3 and define them first. If a capability brought in from the S2 sketch has not yet been saved to the S3 register, first save it with the `Save to the S3 register` button. An AI judgement draft is only a proposal, and a person saves and confirms.
5. On the `Staffing plan` tab, enter the staffing plan. The amount unit for labor cost items is million KRW. This tab also has a save button, and it saves only the labor cost items.
6. On the `Investment` tab, create investment item rows with `+ Add item` (or an add button with the same meaning). The fields include `Item name`, `Category` (`Labor`, `Operating`, `Capex`, `Returns`, `Government R&D`), `Sub-account`, amount (unit: million KRW), `Base currency`, and the amount basis (one-time lump sum or recurring annual). You can pull the resolution cost from a capability judgement in with `Reflect into investment`; that amount is read-only, and to change it you change the judgement.
7. If needed, select the generate button of `Investment item recommendation` (`Proposal · AI` chip). AI suggests only item names and does not invent amounts. When you select `Add` on a row you like, it is appended after the existing list without overwriting it, and a person enters the amount.
8. Use the `Source summary` chips at the top (`n capabilities reflected`, `Staffing plan labor cost n million KRW`, `n manual items`, `n need confirmation`) to read what is currently mixed into the investment. Selecting a chip jumps to the corresponding tab.
9. Select `Save investment items` to record the investment rows and your capability-reflection choices. This save does not change any other evaluation fields.
10. On the `Investment simulation` tab, read the result. It is a deterministic band calculation that overlays the minimum and maximum combinations of a triangular distribution on the saved investment plan and assumption ranges. There is no sampling. The assumptions (salary, raise rate, surcharge rate, timing of inputs, and so on) have default values, and you can override them if needed. This tab has nothing to save.
11. On the `Review/confirm` tab, read the `Completion check` list (`Entry strategy`, `Required capability judgement`, `Staffing plan`, `Investment`). Each row has a status chip (`Filled`, `n need confirmation`, `Unsaved changes`, `Not entered`), and the `Go to tab n` button takes you to that tab. The chip at the top right shows the number of filled components, such as `in_progress · n/4 components`, and once an evaluation is recorded, an `Evaluation records v1+` chip is added.
12. Below the `Review/confirm` tab, write `Evaluation evidence` citing the S1 market analysis and the S3 fit assessment, and select `Evaluation record (confirmed by a person)`. This record requires analyst permission.
13. In the `Decision — approval record` area below, record the `Pre-FS` gate decision. For what to check before recording, see the section `What to check before recording a decision` in [33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md). Choose the `Decision` among GO, HOLD, and KILL, write the `Evidence *`, and then select `Decision`. AI only creates a draft with `Generate AI brief`, and a person makes the record.
14. When the current `Pre-FS` decision becomes `GO`, in the `Promote to project (after Pre-FS approval, S5 → S8)` area below, write `Reason you need access to this project *` and choose the `Origin`. Choose `Internal` if the deal directly establishes a new legal entity or an internal organization, and `Joint venture` if you establish a joint venture company. Only with this value does the five-step establishment execution appear in S11 ([44-greenfield-s11-establishment-execution](44-greenfield-s11-establishment-execution.md)).
15. Select `Promote to project`, and then select `Promote` in the confirmation window. The project is created, and you move to the project screen.

## Check the result

| Change you see on screen | Where you see it |
|---|---|
| Chip at the top right | It changes to something like `in_progress · n/4 components`. This is the count of filled items among entry strategy, required capability judgement, staffing plan, and investment. Once an evaluation is recorded, `Evaluation records v1+` is added |
| Tab indicators | If there are unsaved changes, an `n unsaved changes` indicator and marks next to the tab (`Unsaved changes`, `n need confirmation`, `✓`) appear |
| `Pre-FS` gate and promotion | When the gate becomes GO and `Promote to project` finishes, a `Promoted` indicator and a `View project overview` link appear |
| Continuation into S8 | The investment items use the same categories as the S8 business case rows, so they are used as is in S8 ([41-greenfield-s8-feasibility-analysis](41-greenfield-s8-feasibility-analysis.md)). Changes made to S5 after the project has already been promoted are not passed to S8 automatically |

## Common mistakes

| Misconception | Correct reading |
|---|---|
| Entering S5 without defining required capabilities in S3 | Instead of the table, a notice appears saying "Required capabilities have not yet been defined in S3." Use the link in the notice to go to S3 and define them first |
| Worrying that values you were typing vanish when you switch tabs | The input panels of all tabs stay attached in the background (just not visible). Unsaved values remain when you switch tabs |
| Choosing only one entry mode | Multiple selection is allowed, and you must set only one `Primary mode` |
| Assuming `Entry strategy proposal (AI)` or the investment item recommendation saves | They are only proposals and just fill in the form. A person presses the save buttons (`Save entry strategy`, `Save investment items`, and so on) |
| Trying to fix a capability resolution cost on the Investment tab | That amount is read-only. To change it, change the judgement on the Required capabilities tab |
| Changing the investment simulation assumptions and trying to save them separately | This tab has nothing to save. Assumption overrides take effect on screen immediately |
| Only pressing `Save` and not recording the `Pre-FS` gate decision | You cannot promote to a project until the gate is GO |
| Selecting `6 Target candidate discovery` or `7 Target selection` in the numbered strip | They are `Not applicable` for Green Field ([10-greenfield-journey](10-greenfield-journey.md)) |

## Known discrepancies

- Some on-screen text mixes English and Korean: `Build / Partner / Hire / Invest`, `Pre-FS`, the chip `in_progress`, and the permission name `analyst`.
- The amount unit in the investment field guidance is million KRW, but older screens used units of 100 million KRW. If you read old descriptions, the units look different.

## Check yourself

Open S5 in the practice demo deal (read-only) and read through the six tab names in order. In the `Completion check` list on the `Review/confirm` tab, find whether the current `Pre-FS` decision is `GO`. Do not select any button.

## Key takeaways

- S5 is a Green Field-only stage made of six tabs (Entry strategy → Required capabilities → Staffing plan → Investment → Investment simulation → Review/confirm).
- You can select multiple entry modes and set one `Primary mode`. You judge achievability for each capability, enter the staffing plan and investment (in million KRW), and view the band with the simulation.
- Saving is split by tab. `Save entry strategy`, the staffing and investment item saves, and `Evaluation record (confirmed by a person)` each record only their own scope.
- Investment items are the starting point of the S8 business case rows and use the same categories.
- AI only proposes drafts, and a person makes the judgements, the records, and the `Pre-FS` gate record.
- A deal becomes a Project only after a `Pre-FS` GO and `Promote to project`, and only with an `Origin` value does the five-step establishment execution appear in S11.
- 6 and 7 in the numbered strip are `Not applicable` for Green Field.

Previous: [10-greenfield-journey](10-greenfield-journey.md) | Next: [41-greenfield-s8-feasibility-analysis](41-greenfield-s8-feasibility-analysis.md)
