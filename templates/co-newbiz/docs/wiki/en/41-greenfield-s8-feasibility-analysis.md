---
id: 41-greenfield-s8-feasibility-analysis
lang: en
counterpart: 41-greenfield-s8-feasibility-analysis
doc_type: how-to
stage: S8
tracks:
- greenfield
personas:
- P1
- P2
route: /projects/{id}/business-case
source_verified_on: '2026-10-13'
verified_on: '2026-12-22'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 4b8c27a26ed4f821efc33e46e95637a8f4dfb1e8d7848a366dd1b641263afde8
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Analyzing Green Field feasibility (S8)

**Purpose:** Build a business case for a single target, check the numbers (net present value, internal rate of return) and the weighted average cost of capital, and adopt the case to use at the `FS` gate.

**Who and when:** The analyst builds the case, and the project lead adopts it and records the gate decision. This comes after the S5 `Pre-FS` gate is GO.

**Prerequisites:** ① Previous stage and gate: the S5 `Pre-FS` GO and `Promote to project` must be done so that the project exists. ② Required permissions: the analyst enters the case; adoption and the gate decision are made by a person (the project lead). ③ What to have ready: the investment-cost review requirements you wrote in S5.

> [!NOTE]
> **Green Field only:** In Green Field, S8 has a single analysis target (single scope). There is no `Target comparison and selection` tab for comparing target companies, and no step where a person picks the target. Brown Field compares several candidates and picks a target. For the shared explanation, see [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md); for Brown Field, see [52-brownfield-s8-feasibility-analysis](52-brownfield-s8-feasibility-analysis.md).

> [!NOTE]
> The screens on this page use practice demo data. The numbers and names differ from your own data.

## Why this stage

S8 is the first verification stage you reach after an deal becomes a project. The market-entry strategy and the investment-cost review requirements from S5 become the starting point for the business-case rows, and the engine calculates NPV and IRR for each scenario. It works like checking a commute route: you put the expected travel time for the same route next to the actual travel time from past trips. This screen evaluates the same scenario from two perspectives, `Market basis (first-pass judgement)` and `Past-based (comparison evidence)`, so when the numbers look good you also read which assumptions they came from. As the confirmation dialog says, adoption is a human decision and is kept as an audit record, so the adoption and the `FS` gate record are up to a person.

![Green Field S8 feasibility analysis Overview tab](images/s8-gf-01-business-case.png)
*The `Overview` tab you see when you first open `8 Business feasibility` for a Green Field project. The five tabs at the top do not include `Target comparison and selection`. Demo project.*

## Steps

1. In the project screen's numbered strip, open `8 Business feasibility`. The `Overview` tab opens first. The Green Field top tabs are five: `Overview`, `Business goals`, `Technical feasibility`, `Financial feasibility`, and `Decision` (there is no `Target comparison and selection`). When you open another tab, the large title is `S8 Business feasibility` and the subtitle is `Market-based valuation`.
2. When you open an S8 tab such as `Business goals`, read the status indicator at the top, such as `Stage completion criteria met`, and the `Three-stage review` line. It explains that the same scenario is evaluated from two perspectives. The screen tells you that "an engine recommendation is not an adoption."

   | Perspective | Use |
   |---|---|
   | `Market basis (first-pass judgement)` | Used for the proceed/hold judgement |
   | `Past-based (comparison evidence)` | Comparison evidence |

3. Open the `Business goals` tab at the top. If no goals are set, a `No goals set` warning appears. Press `Set goals` to define them, or just continue (the scenario comparison keeps working without goals). Goal attainment is judged by `NPV median` of the adopted case; before adoption, the Base case is used.
4. Press `Financial feasibility`, go to the `Scenario comparison` sub-tab in the second row below, and read the `Base` table. The columns are `Perspective`, `Growth rate (source)`, `Volatility sigma (source)`, `NPV bottom 5%`, `NPV median`, `NPV top 5%`, and `IRR (%)`. The unit is million KRW. The first-pass (market-basis) row is used for the proceed judgement. As the text below the table says, `Band reflects revenue-growth uncertainty only; capex/opex/WACC held constant.`, the `NPV bottom 5%` to `NPV top 5%` range captures only the variation in revenue growth.
5. To recalculate the numbers, press `Auto-generation (market basis × 3 scenarios)` in the `Explain, generate, recommend` sub-tab. Generation runs separately on the server and continues even if you refresh the screen, and the `Generation progress` panel shows step-by-step progress (`View step progress` is collapsed). For how to read it and what to do on failure, see `Viewing generation progress and resuming` in [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md). The scenario buttons on the break-even (BEP) screen (`Base`, `Conservative (downside)`, `Optimistic (upside)`) and the WACC with two decimal places are covered under `Reading break-even (BEP)` on the same page. Under `Financial feasibility`, you can adjust inputs in the `Parameters and snapshots` and `Target costing` sub-tabs. For the utilization default, the `Taxes on profit` and `Working capital cash outflow` inputs, and new rows in the year table, see `S8 parameters: utilization, corporate tax, working capital` in [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md). In the p50 cell of `Scenario comparison`, the `Deterministic NPV` is shown alongside when it has been recorded, and it is distinguished from the probabilistic p50.
6. If needed, press `Generate AI decision support` under `🤖 AI decision support` in the `Decision` tab. The AI proposes the `Case to adopt` and a draft of the adoption rationale. It is only a proposal.
7. Open the `WACC` sub-tab under `Financial feasibility`. A person enters and confirms the weighted average cost of capital. For detailed input instructions and the `WACC reference` (ECOS rate collection, credit-rating spread and `Run credit rating collection`, published ERP values, statutory marginal tax rate, `Use observed value as target`), see [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md). A person must confirm the WACC application subject, WACC, and Hurdle IRR; until then the result carries a `Provisional discount rate` marker and S8 cannot be completed.
   In Green Field, the `Target company` sub-tab lets you pick a reference company with `Link or change benchmark company`. If no company is linked, `No benchmark company is linked` appears.
8. In the `Scenario comparison` sub-tab table, press `Adopt` on the row of the case you want to use. When the confirmation dialog shows "This case is adopted as the input for proceeding with the feasibility analysis (FS). Adoption is a human decision and is kept as an audit record.", confirm it. If there is no applicable business goal, the `Adopt without target comparison` dialog opens and requires an `Adoption reason` and a confirmation checkbox.
9. In the `Decision` tab (or `Decision record (human)` at the top right), record the `FS` gate decision. Write the rationale and press the decision button.

## Check the result

| Change left on the screen | Where you see it |
|---|---|
| Adoption marker | The adopted row shows an `Adopted` marker, and `Adopted (fs progress input)` appears at the top |
| Completion basis | S8 completion is judged on the adopted case. Before adoption, the Base model is the basis, and a Downside case created later does not change the judgement. A project that is already complete stays complete |
| Next path | When the `FS` gate is recorded as GO, go to [42-greenfield-s9-dd](42-greenfield-s9-dd.md) |
| Carry-over | The adopted case goes straight into `Adopted Business Case (S8)` in the S11 IC materials |

## Common mistakes

| Misconception | Correct reading |
|---|---|
| Treating the case the engine recommended as automatically adopted | Adoption is recorded only when a person presses `Adopt` |
| Judging whether to proceed from the 2nd-pass (past-based) numbers | The proceed judgement uses the first-pass (market-basis) value |
| Looking for the target comparison and selection tab | It does not exist in Green Field. If you arrive through the old address (`?tab=targets`), you are redirected to the `Explain, generate, recommend` sub-tab under `Financial feasibility` |
| Adopting a case without confirming the weighted average cost of capital | Check the confirmation status in the `WACC` sub-tab under `Financial feasibility`. Until it is confirmed, the `FS` GO cannot be recorded either |
| Assuming that a Downside case you just created changes S8 completion | Completion is judged on the adopted case (the Base model if none is adopted) |

## Known discrepancies

- Some screen text mixes in English (`Base`, `NPV`, `IRR`, `sigma`, `fs`). This page follows the on-screen wording as is.
- In the demo project, two `No goals set` warnings appear (two `No goals set` lines). They disappear once you set goals.

## Check yourself

In the practice demo project (read-only), press S8 `Financial feasibility`, open the `Scenario comparison` sub-tab, find the `NPV median` value in the first-pass row of the `Base` table, and check whether `Adopted (fs progress input)` appears at the top. Do not press any buttons.

## Key takeaways

- Green Field S8 has a single target. There is no `Target comparison and selection` tab and no step where a person picks the target. The top tabs are `Overview`, `Business goals`, `Technical feasibility`, `Financial feasibility`, and `Decision`. For the sub-tabs in the second row under `Financial feasibility`, see `S8 screen tab structure` in [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md).
- The investment-cost review requirements from S5 are the starting point for the business-case rows, and the proceed judgement uses the first-pass (market-basis) value.
- Adoption is a human decision recorded only when a person presses `Adopt`, and it is kept as an audit record.
- When the `FS` gate is GO, you move on to S9 due diligence.

Previous: [40-greenfield-s5-own-entry](40-greenfield-s5-own-entry.md) | Next: [42-greenfield-s9-dd](42-greenfield-s9-dd.md)
