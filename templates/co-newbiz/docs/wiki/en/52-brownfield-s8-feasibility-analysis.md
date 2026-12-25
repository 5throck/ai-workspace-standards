---
id: 52-brownfield-s8-feasibility-analysis
lang: en
counterpart: 52-brownfield-s8-feasibility-analysis
doc_type: how-to
stage: S8
tracks:
- brownfield
personas:
- P1
- P2
route: /projects/{id}/business-case
source_verified_on: '2026-10-13'
verified_on: '2026-12-22'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: c081f2f7d246be855b636e17a77a31da1a64db9d8bb5a6dbacd2bec9c44711a2
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Compare business cases by target and select a target

**Purpose:** Build a business case (valuation) for each Final Candidate List candidate, compare them side by side, and have a person record the rationale and select one target.

**Who and when:** The analyst runs the analysis, and the project lead selects the target and records the gate. Do this after the opportunity has become a project (`Promote to project` in S7) and before gate `FS`.

**Prerequisites:** ① Previous stage and gate: S7's `Target Screening` GO and a completed `Promote to project`. ② Required permission: project `lead` or `member`. Recording the target selection and adopting a case require write permission (admin roles cannot change project data, so this feature is not visible to them). ③ Materials: S7's Final Candidate List.

> [!NOTE]
> **Brown Field only:** In Brown Field, S8 analyzes all Final Candidate List candidates, and at the end a person selects one. Green Field analyzes only a single deal. For the common explanation, see [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md); for Green Field, see [41-greenfield-s8-feasibility-analysis](41-greenfield-s8-feasibility-analysis.md).

> [!NOTE]
> The screenshots on this page were taken with fictional test data (demo). The company names and numbers you see on screen differ from your own data.

## Why this stage

The question in S8 is "Does it make money?", but Brown Field has several targets, so comparison comes first. For each Final Candidate List candidate narrowed down in S7, you build a valuation and line them up in a single row-by-row comparison on the `Target comparison and selection` tab. It is like putting appraisals on several properties and viewing them side by side. The `★ Recommendation` chip is only a mark of what the engine recommends on a downside (p05) basis; the final choice is made by a person through a `Selection record` that leaves a rationale. This rationale is kept as a decision record because, once selection is done, S9 due diligence narrows to the selected target, and the costs and judgements after that concentrate on one target.

![S8 business case analysis Overview tab](images/s8-bf-01-target-compare.png)
*The `Overview` tab you see when you first open `8 Business case analysis` in the demo Brown Field project. The `Target comparison and selection` tab sits between `Financial feasibility` and `Decision` in the top row.*

## Steps

1. In the project overview, press `8 Business case analysis` in the stage strip. The `Overview` tab opens (`/projects/{id}`). Brown Field's top tabs are six: `Overview`, `Business goals`, `Technical feasibility`, `Financial feasibility`, `Target comparison and selection`, and `Decision`. The question is "Does it make money?" For the tab structure, see `S8 screen tab structure` in [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md).
2. If needed, set business goals on the `Business goals` tab. If no goal is set, a yellow `Goal not set` line appears, and scenario comparison continues without a goal.
3. If there are no per-target cases, press `Financial feasibility`, go to the `Explanation · Generate · Recommendation` sub-tab, and press `Dual-perspective auto-generation (market + past basis × 3 scenarios)`. If a model built without a target already exists, rebuild it with `Regenerate per target`.
   Generation runs separately on the server and continues even if you refresh the screen. The `Generation progress` panel, where stages continue for each target company, shows progress (`View step progress` is collapsed). For how to read it and what to do on failure, see `View generation progress and resume` in [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md). The break-even (BEP) scenario button and the two-decimal WACC are in `Read break-even (BEP)` on that page.
4. On the `Scenario comparison` sub-tab, read the base, upside, and downside scenarios from two perspectives: market basis (`First pass`, used for progression verdicts) and past basis (`Comparison`, for reference). The larger the difference between the two values, the more uncertain the growth assumption. As the text below the table says, `Band reflects revenue-growth uncertainty only; capex/opex/WACC held constant.`, the `p05`–`p95` width contains only the variation in revenue growth. Goal achievement is judged on the adopted case's median (`p50`), and before adoption the base case is used. In the p50 cell, the `Deterministic NPV` is shown alongside when recorded; distinguish it from the probabilistic p50. For utilization, corporate tax, and working-capital inputs, see `S8 parameters: utilization, corporate tax, working capital` in [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md).
5. Open the `Target comparison and selection` tab. Its title is `Compare and select among Final Candidate List targets`. The table columns include `Target`, `S7 rank`, `Base NPV bottom 5%`, `Base NPV median`, `IRR`, `Case`, and `Calculation engine`.
6. The target with the `★ Recommendation` chip is the one the engine recommends on a downside (p05) basis. It is a recommendation only, not a selection.
7. Check the `Evaluation criteria` column.

   | `Evaluation criteria` value | Meaning |
   |---|---|
   | `Actual anchor (DART)` | Valued from the company's annual revenue |
   | Market-share fallback | Valued as market size × Market Share |

   If criteria are mixed, a yellow notice says rank comparison across targets is not valid. In Brown Field, the target company cannot be linked or changed on the `Target company` sub-tab of `Financial feasibility`; it is determined only by target selection on this tab. If needed, after selection, check the selected target's financials on the `Target company` sub-tab and regenerate.
8. On the row of the target you want, press `Select target` to open `<target> target selection rationale (required — kept as a decision record)`. Write the rationale and press `Selection record`. To stop, press `Cancel`.
9. Confirm the discount rate on the `WACC` sub-tab under `Financial feasibility`. WACC is a value a person confirms, and it is based on the selected target company. For the `WACC reference` (ECOS rate collection, credit-rating spread and `Run credit rating collection`, published ERP values, statutory marginal tax rate, `Use observed value as target`), see [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md). The statutory marginal tax rate's bracket estimate uses the selected target company's operating profit. Credit rating collection also reads the filings of the target company chosen on the WACC screen. On the `Target company` sub-tab, check the selected target's financials.
10. On the `Scenario comparison` sub-tab, a person adopts the case to adopt. After selection, adoption is limited to the selected target's cases. A confirmation window appears once when you record it.
11. Record the `FS` gate with `Decision record (human)` at the upper right or on the `Decision` tab. The `🤖 AI decision support` on the `Decision` tab proposes the `Case to adopt`, but it is only a proposal. Write the rationale and choose one of `GO`, `HOLD`, or `KILL`.

## Check the result

| Change left on screen | Where you see it |
|---|---|
| Selection mark | A `Selected` chip is attached to the target row, and above the table `Selected <target name> — rationale: …` and the person who selected appear |
| Completion requirement | In the stage strip, `8 Business case analysis` changes to meeting its completion requirements (`This stage meets its completion requirements — you can move to the next stage`) |
| What the requirement contains | The requirement is that a target comparison analysis exists and that a person has left a target selection record |

## Common mistakes

| Misunderstanding | Correct reading |
|---|---|
| Trying to record an `FS` GO while the discount rate is `Provisional` | For a per-target session, the `WACC application subject` must be the selected target, and a person must confirm the applicant, WACC, and Hurdle IRR. Until then, the result carries a `Provisional discount rate` mark and the `FS` GO is blocked |
| Mistaking `★ Recommendation` for the selection | Selection happens only when a person leaves a rationale through `Selection record` |
| Trying to press `Selection record` with the rationale left empty | If the rationale is empty, the button cannot be pressed |
| Trying to link a target company directly on the `Target company` sub-tab | In Brown Field, go to `Open S8 target comparison and selection →` and select the target; the selected target's financials appear on that sub-tab |
| Comparing ranks among targets that have different evaluation criteria | Check the yellow notice described in step 7 above |
| Ignoring the warning shown when the person who confirmed the band and the person who selected the target are the same | It is a notice recommending confirmation by a different reviewer (it only displays and does not block) |

## Known discrepancies

- The table titles and guidance text on the `Scenario comparison` and `Target comparison and selection` screens mix in English and abbreviations such as `gate-primary`, `p05`, and `NPV` (this follows the source, and does not appear in this page's screenshots).
- This page's screenshot shows the `Overview` tab, so the `Target comparison and selection` table and `Selection record` do not appear in the image. Follow the text for reading the table.

## Check yourself

On the `Target comparison and selection` tab of the demo Brown Field project, find the target with the `Selected` chip and read its rationale. Do not press any button.

## Key takeaways

- Brown Field S8 analyzes all Final Candidate List candidates, compares them on the `Target comparison and selection` tab, and a person selects one. This tab sits between `Financial feasibility` and `Decision` and does not exist in Green Field.
- `★ Recommendation` is only the engine's recommendation, and selection is recorded only through `Selection record`, which requires a rationale.
- If evaluation criteria (`Actual anchor (DART)` and the market-share fallback) are mixed, the comparison is skewed, so regenerate.
- After selection, adoption is limited to the selected target's cases, and the completion requirement is the target selection record.
- The target company is determined only in `Target comparison and selection`, and Brown Field S8 does not show the investment-uncertainty values of Green Field S5 self-entry.

Previous: [51-brownfield-s7-target-selection](51-brownfield-s7-target-selection.md) | Next: [53-brownfield-s9-dd](53-brownfield-s9-dd.md)
