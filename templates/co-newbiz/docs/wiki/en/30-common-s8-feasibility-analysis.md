---
id: 30-common-s8-feasibility-analysis
lang: en
counterpart: 30-common-s8-feasibility-analysis
doc_type: how-to
stage: S8
tracks:
- greenfield
- brownfield
personas:
- P1
- P2
route: /projects/{id}/business-case
source_verified_on: '2026-11-19'
verified_on: '2026-12-22'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: e986713d4207cdb74adbec68e80155b59cdf0362d1372057c01a12f97a90f593
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Reading and recording the S8 business feasibility analysis: the part both tracks share

**Purpose:** See whether the business pays off ("Will it make money?") through net present value (NPV) and internal rate of return (IRR) by scenario, set the discount rate (WACC), and have a person record which business case is adopted.

**Who and when:** Analysts produce the numbers, and the project lead records the adoption and the decision. This stage follows the `Pre-FS` gate (Green Field) or the `Target Screening` gate (Brown Field), and the next gate is `FS` (feasibility analysis).

**Prerequisites:** ① Previous stage and gate: for Green Field it is `Pre-FS`, and for Brown Field it is `Target Screening`. ② Required permissions: numbers and analysis are for analysts; adoption and recording the gate decision are done by a person (the project lead). ③ What to have ready: a deal promoted to a Project (from S8 on it is a "Project"). For Brown Field, the targets on the Final Candidate List are what gets analyzed.

> [!NOTE]
> **Track:** The screens and gates are the same, but the analysis subject differs. Green Field has one subject (a single scope). Brown Field analyzes each target on the short list, and then a person picks one. For the track-specific procedures, see [Green Field S8 business feasibility analysis](41-greenfield-s8-feasibility-analysis.md) and [Brown Field S8 business feasibility analysis](52-brownfield-s8-feasibility-analysis.md).

> [!NOTE]
> The screen images on this page are **demo data**. Names, amounts, and rates differ from your own data.

## Why this stage

S8 is the stage where the two paths merge and answer the question "Will it make money?" The earlier stages worked differently. Green Field builds a business case from the S5 entry strategy, and Brown Field builds and compares a valuation for each target on the Final Candidate List narrowed down in S6–S7. From this stage on, though, the procedure becomes one again. Whatever you build new and whoever you combine with, the ledger that checks whether it pays off has to be one book. On screen the engine calculates the numbers, but adoption is a human act, and the NPV of the adopted case is quoted as-is in the S11 IC materials, so the judgement made in this stage shapes the investment committee review that follows.

| | Green Field | Brown Field |
|---|---|---|
| Analysis subject | One entry strategy (a single scope) | Each target on the Final Candidate List |
| Top tabs | `Overview`, `Business goals`, `Technical feasibility`, `Financial feasibility`, `Decision` | The five on the left + `Target comparison and selection` after `Financial feasibility` |
| What a person does first | Nothing (analysis is based on the entry strategy) | A person selects one target in `Target comparison and selection` |
| `Financial feasibility` > `Target company` | `Linked target company` (with the `greenfield · benchmark company` badge beside it) shows revenue, operating margin, debt ratio, and ROE. If no company is linked, you see `No linked benchmark company`. A person picks the company to use as the comparison basis with `Link or change benchmark company` (search by company name or DART Corporation Code) | `Linked target company` (with the `brownfield · acquisition target` badge beside it) is set only by the target selected in target comparison and selection. You can't link or change it in this sub-tab, and there is only an `Open S8 target comparison and selection →` link |
| Guide | [Green Field S8 business feasibility analysis](41-greenfield-s8-feasibility-analysis.md) | [Brown Field S8 business feasibility analysis](52-brownfield-s8-feasibility-analysis.md) |

![Business feasibility overview tab, Brown Field](images/s8-01-business-case.png)
*The S8 `Overview` tab (Brown Field demo). The top tabs include `Target comparison and selection`. In `Process status` below, S5 `Greenfield entry` is `Not applicable` because Brown Field doesn't use it.*

![Business feasibility overview tab, Green Field](images/s8-gf-01-business-case.png)
*The `Overview` tab of the Green Field demo. The top tabs have no `Target comparison and selection`, and there is a single subject. In `Process status`, S6 and S7 are `Not applicable`.*

## Tab structure of the S8 screen

The tab row of the S8 screen has two layers. The top row holds the main branches of S8, and the second row (sub-tabs) appears below only when you click `Financial feasibility` in the top row. At the right end of the top row are the same common links as in every other stage: `Charter` and `Milestones`. S8 has no `More`.

**Top row (from the left)**

| Top tab | Question it asks | What is on the screen | Track |
|---|---|---|---|
| `Overview` | How far have we come? | The title `Project overview — {project name}`, `Charter summary`, and `Process status`. Both `Business case (S8)` in the project list and the number strip `8 Business feasibility analysis` open this tab (route `/projects/{id}`) | Common |
| `Business goals` | What are we trying to achieve? | Goal setting (the `No goals set` line and **Set goals**) and the goal attainment table for the adopted case | Common |
| `Technical feasibility` | Can it be realized? | Items T1–T6. The verdict is made in S9, and S8 only mirrors it ([Project screen guide](60-project-screen-guide.md)) | Common |
| `Financial feasibility` | Will it make money? | Seven sub-tabs in the second row below | Common |
| `Target comparison and selection` | Which target do we pick? | The comparison table of Final Candidate List targets and the `Selection record` | Brown Field only |
| `Decision` | Who decides, and on what basis? | Two feasibility summary lines, `Against business goals`, `🤖 AI decision support` (suggestions for `Case to adopt` and `Stage Gate judgement`), and the `FS` gate decision | Common |

**Second row: sub-tabs of `Financial feasibility` (from the left)**

| Sub-tab | What is on the screen | Route it opens |
|---|---|---|
| `Explanation, generation, recommendation` | The page that opens first. The auto-generate button, the `Generation progress` panel, and an explanation of the calculation chain (for Green Field, also the S5 link block) | `/projects/{id}/business-case?tab=financial-model` |
| `Scenario comparison` | The `Base`, `Upside`, and `Downside` table, and `Adopt` on each case row | `/projects/{id}/business-case?tab=scenarios` |
| `WACC` | Discount rate input and confirmation, and `WACC reference` | `/projects/{id}/wacc` |
| `Target company` | The financial summary of the linked target company (the `Financial feasibility` > `Target company` row in the table above) | `/projects/{id}/financial-analysis` |
| `Financial analysis` | Break-even (BEP). See `Reading break-even (BEP)` below | `/projects/{id}/business-case?tab=bep` |
| `Parameters and snapshot` | The input parameters fed into the model and the input snapshot | `/projects/{id}/business-case?tab=params` |
| `Target costing` | Analyzes allowable cost and the gap from market price, target margin, and estimated unit cost | `/projects/{id}/business-case?tab=target-costing` |

- `WACC` and `Target company` have their own routes, but the header and tab row are the same as on other S8 screens. If you arrive through the old routes `business-case?tab=wacc` or `?tab=financial-analysis`, you are redirected to these two routes.
- Green Field has no `Target comparison and selection` tab. If you arrive through the old route `?tab=targets`, you are redirected to `Explanation, generation, recommendation`.
- If you open `business-case` without `?tab=`, you are redirected to `Overview`.
- Clicking `Financial feasibility` in the top row opens the `Explanation, generation, recommendation` sub-tab.

## Steps

1. From the board's `Shortcuts`, click `Business case (S8)` on the project's row in `Project list`, or inside the project click the number strip `8 Business feasibility analysis`. Either way, the `Overview` tab opens first (title `Project overview — {project name}`). Read `Charter summary` and `Process status`, and then open the other tabs. On the other tabs, the large title is the stage name `S8 Business feasibility analysis`, and the name of the screen appears below it as a subtitle (Green Field: `Market-based valuation`; Brown Field: `Dual-perspective valuation comparison`). The question is "Will it make money?"
2. When you open an S8 tab such as `Business goals`, there is a guide line at the top and `Three-stage review` (`Verified`, `Could not verify`, `Judgement needed`). Read it first.
3. Set the business goals in the `Business goals` tab. If there are no goals, a `No goals set` warning line appears with a **Set goals** (or **Go to business goals**) button. Scenario comparison continues even without goals. Whether a goal is attained is judged by the per-scenario median (`NPV median`) of the **adopted case**, and until a case is adopted it is judged against the Base case. The attainment verdict in the adoption window and the S8 summary use the same standard.
4. Clicking `Financial feasibility` brings up the second row below. In its `Scenario comparison` sub-tab, read `Base`, `Upside`, and `Downside`. The same scenario is evaluated from two perspectives, `Market basis (first-pass judgement)` and `Past-based (comparison evidence)`, and shown side by side. The columns are `NPV bottom 5%`, `NPV median`, `NPV top 5%`, `IRR (%)`, `Median difference`, and `Faded DCF median`. The p50 cell also shows `Deterministic NPV` when one is recorded. It comes from confirmed cash flows and differs from the probabilistic p50. If the case list is empty, an auto-generation guide appears. Also read the small print below the table: `Band reflects revenue-growth uncertainty only; capex/opex/WACC held constant.` The width from `NPV bottom 5%` to `NPV top 5%` captures only the swings in revenue growth. It doesn't capture the swings when capex, opex, or WACC vary. If a run varied other factors too, the factors reflected are listed, as in `Uncertainty reflected in the confidence band: …. Held constant: ….`
5. To regenerate the numbers, click the generate button in the `Explanation, generation, recommendation` sub-tab (Green Field: `Auto-generation (market basis × 3 scenarios)`; Brown Field: `Dual-perspective auto-generation (market + past basis × 3 scenarios)`). Generation runs on the server, so it continues even if you refresh or leave the screen. To read progress, see `Following generation progress and resuming` below.
6. In the `WACC` sub-tab under `Financial feasibility`, read `Current confirmed value` (WACC, `Hurdle IRR`, `WACC applies to`) and treat `WACC reference` only as a suggestion. When you set the values, fill them in with a button such as `Apply all to CAPM breakdown`, and then a person confirms. The screen also says `Suggestion — a person confirms`. All three of `WACC applies to`, `WACC`, and `Hurdle IRR` must be entered by a person to count as confirmed (for Brown Field per-target sessions, the applying entity must be that target). Until all three are confirmed, the S8 result, the IC materials, and the brief carry a `Provisional discount rate` badge and `Remaining items` (`WACC applies to`, `WACC`, `Hurdle IRR`), and a `Confirm the discount rate` link appears. In this state, S8 can't be completed and an `FS` GO can't be recorded (`GO is blocked: the discount rate is not confirmed`, with no way to waive it). If the warning `The WACC is at or above the hurdle IRR; check the two rates.` appears, review the two rates again.
   For what the reference values mean and how to fill them in, see `Reading and applying the WACC reference` below.
7. In the `Target company` sub-tab, check the target company's revenue, operating margin, debt ratio, and ROE. A value of `N/A` means it hasn't been synced yet. Read break-even in the neighboring `Financial analysis` sub-tab (see `Reading break-even (BEP)` below). Input parameters and the input snapshot are in `Parameters and snapshot`, and the allowable-cost gap is in `Target costing`.
8. Once the business case to adopt is settled, click `Adopt` on the case row in `Scenario comparison`, and then a person records the `FS` gate decision with **Record decision (person)** at the top right or in the `Decision` tab. `🤖 AI decision support` in the `Decision` tab suggests the `Case to adopt` and a `Draft rationale for adoption`, but that is only a suggestion. This is what the on-screen message `Engine recommendation is not adoption — adoption is a human act` means.

## Following generation progress and resuming

When you click the generate button in the `Explanation, generation, recommendation` sub-tab (Green Field: `Auto-generation (market basis × 3 scenarios)`; Brown Field: `Dual-perspective auto-generation (market + past basis × 3 scenarios)`), the server starts generation as a separate job and responds right away. Generation runs on the server to the end regardless of this screen. The on-screen wording is based on the source and was not re-checked on screen.

1. **Progress panel.** Once started, the `Generation progress` panel appears. You see a line `{done} of {total} steps complete` and a progress bar, and right after the start `Preparing...` appears first. The panel tells you `Generating on the server - it keeps going if you refresh the page, and results update when it finishes.`
2. **View step progress.** `View step progress` below the panel is collapsed at first. When expanded, each step shows a status badge (`Waiting`, `Running`, `Done`, `Failed`, `Skipped`) and the elapsed time (min:sec). A step name has the form `[target company ·] scenario · perspective · step`, and the steps are `Growth projection`, `Valuation model`, `Distributional valuation`, and `Scenario risk assessment`. For Brown Field, the same steps repeat for each target company. `Skipped` means an earlier step failed and this step was never reached.
3. **Resuming after a refresh.** If you refresh the screen mid-generation, or go elsewhere and come back, the screen finds the most recent run of the same project, revives the progress panel, and keeps following it. When it finishes, the results update. While generation is running, the generate button and all row-level actions are locked (because generation replaces the whole set of cases at once).
4. **One at a time.** Only one generation runs at a time per project. If you start another while one is running, the server rejects it with `409 already_running`, and the screen follows the running job instead of starting a new one. If a finished run exists, clicking the generate button starts generation again in the same click.
5. **Failure and interruption.** On failure, you see `Generation was interrupted — failed step: …` (the failed step name and the error text) or `Generation failed — try again shortly.` If less than a day has passed since the failure, the failed run still shows when you reopen the screen. A run that was interrupted by a server restart, or that hasn't finished after more than 30 minutes, is wrapped up as failed by the server, and its error text starts with `timeout_or_crash`. A failed run doesn't prevent restarting, so click the generate button again. For symptom-by-symptom fixes, see [Troubleshooting](81-troubleshooting.md).
6. Generation only produces analysis candidates. Adoption and the `FS` gate decision remain a person's job. Starting generation requires analyst permission.

## Reading break-even (BEP)

The break-even screen is the `Financial analysis` sub-tab under `Financial feasibility`. It differs from the `Target company` sub-tab, which shows company financials (revenue, ROE, and so on).

1. At the top, click one of the `Base`, `Conservative (downside)`, and `Optimistic (upside)` buttons under `Scenario selection` to switch scenarios. The pressed button is the scenario you're viewing, and the title below, `BEP Analysis — Break-even (<scenario>, <basis>)`, changes accordingly. The basis is one of `Ratio basis`, `S5 investment plan basis`, and `S5 P&L plan basis` (for Brown Field acquisitions, the title reads `Acquisition price recovery`).
2. The description line under the title defines the break-even year as the year in which cumulative discounted cash flow exceeds 0, and states the discount rate (WACC) **to two decimal places** (for example, 9.37%). The same WACC is also written to two decimal places in the `Draft rationale for adoption`. Only the display is more detailed; the calculation is the same.
3. `Break-even (payback) year:` appears as `n.nn years`, and if it isn't reached within the review period, it shows `Not reached within the review period`. The year-by-year financial detail table and the chart follow below it.

## S8 parameters: utilization, corporate income tax, working capital

In the `Parameters and snapshot` sub-tab under `Financial feasibility`, you adjust the inputs to the business case calculation. A person saves changed values with a stated reason, and since saved scenario results don't change automatically, regenerate and compare them. (The on-screen wording is based on the source and was not re-checked on screen.)

- **Utilization (ramp-up).** The defaults for Y1–Y5 are `40`, `70`, `75`, `80`, `85`%, and later years with no value use `85`%. Year-by-year values a person has saved are kept, and a blank cell leaves that year's position as it is.
- **Taxes on profit.** Choose among `Off (pre-tax)` (default), `Ordinary Korean domestic corporation (2026 rates)`, and `Custom rates (non-Korean project)`. For Korean rates, at the taxable-income brackets of KRW 200 million, 20 billion, and 300 billion, national tax of 10/20/22/25% and local tax of 1/2/2.2/2.5% are applied separately as national and local tax to the positive annual operating profit approximation. As the screen notes, depreciation, loss carryforward, deductions and exemptions, and group tax-burden allocation aren't reflected, and the tax rate assumption in WACC isn't a cash tax rate. For custom rates, you must enter `Corporate income tax rate (%)` and `Local corporate income tax rate (%)` together, each 0–100%, and give a reason before it saves. The jurisdiction isn't inferred.
- **Working capital cash outflow.** In the `Working capital cash outflow (KRW million, comma-separated from Y1, releases are negative)` field, enter up to 50 numbers separated by commas. Positive is outflow, negative is an explicit release, years with no value are 0, and there is no automatic release at the end. The schedule is fixed across simulation draws. An invalid value is blocked with `Enter up to 50 comma-separated numbers for working capital cash outflow.`
- **How to read it in the tables.** The `Financial analysis` year-by-year financial detail table adds a `Working capital cash outflow` row when some year has a non-zero working capital outflow, and `Corporate income tax` and `Local corporate income tax` rows when tax is turned on. The p50 cell in `Scenario comparison` also shows `Deterministic NPV` when one is recorded. Deterministic NPV, IRR, and discounted payback period come from confirmed cash flows and aren't the same value as the probabilistic p50.

## Reading and applying the WACC reference

The `WACC reference` card in the `WACC` sub-tab under `Financial feasibility` only suggests values. Filling the card's values into the input fields and confirming them are different things. A filled value is recorded only when a person clicks `Confirm with this value`.

1. The card shows the risk-free rate (Rf), the credit spread, the observed D/E, the published equity risk premium (ERP) values, and the statutory marginal tax rate. Items whose values couldn't be obtained are listed with reasons in the `Not available yet` list.
2. **When rate and beta data are missing.** Rf and the credit spread appear only after Bank of Korea ECOS data is collected. If there is no data, click `Run ECOS rate collection` to gather the most recent 12 months (analyst permission). When it finishes, the reference values are reloaded. In the beta panel, when there is no usable collected data, `Run collection` appears, and clicking it shows `Collecting. This can take a few minutes and keeps running if you leave this page.` The first collection takes a few minutes. It doesn't start if the server lacks the relevant key or it hasn't been approved ([Troubleshooting](81-troubleshooting.md)).
3. **Filling everything at once.** Clicking `Apply n/total applicable` fills in only the items that can be filled right now, all at once. Items that can't be filled (for example, an ERP whose basis is out of date) are dropped from the applicable count, and the reason appears in `Not available yet`. Using the observed D/E as the target D/E isn't part of the fill-all action.
4. **Credit spread and credit rating.** The spread row is set by the company's credit rating. The row carries a `Rating {rating}` badge and an evidence badge (`Disclosed`, `Estimated`, `Default`). The on-screen wording is based on the source.
   - `Disclosed` is a rating read from DART filings. Only corporate bond ratings are considered; for each of Korea Ratings, Korea Investors Service, and NICE Investors Service the most recent rating is chosen, and the lowest of those is used. Ratings on guaranteed, secured, or structured bonds and ratings from foreign agencies don't count as the company's rating. If the ratings in the business report and the securities registration (rating at issuance) differ, the lower one is used and the other is reported as `Another filing also shows a rating …`. `Estimated` (a rating picked from operating profit ÷ interest expense) doesn't appear yet.
   - `Default` is BBB− when nothing has been collected yet or no rating was read. `No disclosed or estimated rating …` is attached, and it is only a placeholder. This row is dropped from `Apply n/total applicable`, and `No rating evidence …` is written in `Not available yet`, so after confirming the company's rating, apply it one row at a time with the row's apply button.
   - The **Run credit rating collection** button (analyst permission) appears only when collection would help (not yet collected, or the disclosed rating is out of date). Clicking it makes the server read business reports and debt securities registration statements from DART. Reading business reports can take a while (`Collecting credit ratings from DART …`), and when it finishes `Credit rating collection finished. Reference values reloaded.` appears and the reference values are reloaded. It doesn't start if the server has no DART key, the company has no DART Corporation Code, or no target company is set ([Troubleshooting](81-troubleshooting.md)).
   - A disclosed rating row carries `Disclosed rating evidence`. It shows each agency's rating and as-of date, the outlook, the bond type, the kind of source filing (`Business report` or `Securities registration (rating at issuance)`), and a `DART filing …` link. The `Rating agency home pages (for manual verification)` links are for a person to verify directly. If a rating's as-of date is more than 18 months old, a `Rating out of date` badge is attached and the row is dropped from fill-all, but you can still use it with the row's apply button.
   - When grade yields aren't used, the spread value is interpolated by rating notch between Bank of Korea ECOS AA− and BBB− corporate bond yields (against 3-year Treasuries), so it isn't a published figure (`Derived value`, `Not a published figure …`). AA− and above use the AA− value and below investment grade use the BBB− value, so it is set lower than reality. If the resulting Kd is at or above Ke, a `Kd is at or above Ke` warning appears, but saving isn't blocked.
   - **Grade yield (KOFIA).** This is the daily-published 3-year corporate bond yield by rating (average of bond pricing agencies) from the Korea Financial Investment Association, minus the 3-year Treasury yield. The two are subtracted on the same date; it is a published value with no interpolation and is not an average of actual issuers. It is used only for ratings AAA to BBB−, and speculative grades below BBB− aren't used. The server collects it in advance at a set time (weekdays 18:45), and values accumulate only if the operator has turned this collection on (it is off by default). When a stored value exists, the spread row carries a `Grade yield (KOFIA)` evidence badge and it is used instead of the ECOS interpolated value above. If there is no value yet, it is calculated from ECOS values (`Not collected yet. Until then the spread is calculated from the ECOS values.`), and if a more recent ECOS month exists, `Not used for this spread …` appears. In environments where collection is turned on, you can also pull it manually with `Collect grade yields` (analyst permission) under `Reference data collection`, and if it is already current it answers `Already up to date` and fetches nothing new. If collection doesn't work, see [Troubleshooting](81-troubleshooting.md).
   - When you confirm by applying a disclosed rating, the server recalculates the rating, agency, filing number, and as-of date from the stored filing and records them, and ignores the "edited" flag the screen sent. The kind remains `user`. A rating is only an input to the model, not a credit opinion.
5. **Published ERP values.** Free, publicly available published sources (for example, Damodaran's Korea value) appear on each row with source, link, value, and as-of date. The row with the `Default` badge is the default source, and the other sources appear indented below it. Fill-all uses only the default source, and you apply the other sources one at a time with the row's `Apply ERP`. If the as-of date or verification date is more than 12 months old, `⚠ Out of date — check for the latest edition` is attached and the row is dropped from fill-all. You can still use it with the row's `Apply ERP`. For a project whose target market is set to a market other than Korea, `Non-KR market — no published ERP is registered` appears. A project whose target region is Korea alone, or hasn't been set yet, is treated as domestic.
6. **ERP and tax rate are always values a person confirms.** Even after applying a published value, the kind stays `user` (person-confirmed), the evidence grade isn't raised, and the data confidence cap isn't affected. If you edit the number after applying, the source stays and `edited_from_reference: true` is written in the evidence note.
7. **Statutory marginal tax rate.** `Apply statutory rate` picks a bracket from the schedule currently in force under Article 55 of the Corporate Tax Act and Article 103-20 of the Local Tax Act (11.0 / 22.0 / 24.2 / 27.5%) and fills it in. The bracket is estimated from the target company's most recent DART operating profit (pre-tax profit isn't collected yet). If the row carries `Bracket estimate`, the value was picked from income; if it carries `Top-rate fallback`, no company is linked, no income was collected, or it is 0 or below, so the top bracket (27.5%) was used, and the reason is shown with it. Accounting profit differs from taxable income, and local income tax can be adjusted by ±50% by ordinance, so a person should verify the value.
8. **Use observed value as target.** Clicking `Use observed value as target` next to the target D/E field in the capital structure and tax rate area copies the observed D/E into the target D/E field and writes `Observed D/E adopted (…)` in the source. If there is no observed D/E, the button can't be clicked. A person should also verify and confirm the copied value.
9. **When you type a source address yourself.** A source address written in the field must start with one of `https://`, `doc:`, or `src:` and contain no spaces. Otherwise, confirmation is rejected with `ref_invalid` ([Troubleshooting](81-troubleshooting.md)).

## Check the result

| Change left on screen | Where you see it |
|---|---|
| Completion requirement indicator | The green line at the top reads `This stage meets its completion requirements — you can move to the next stage` |
| Carry-over | The NPV of the adopted case is quoted as-is in the next stage's IC materials ([S11 investment committee and execution (common)](33-common-s11-ic-and-execution.md)) |
| Gate | A person records the `FS` gate decision from **Open Feasibility (FS) decision →** on the deal overview |

## Common mistakes

| Misunderstanding | Correct reading |
|---|---|
| Reading the NPV the engine calculated as the "adopted result" | It is adopted only when a person adopts it |
| Treating the `No goals set` warning as an error and stopping scenario comparison | Comparison continues |
| In Brown Field, assuming all targets' analysis is done before a person picks a target | Analysis being done is different from a target being chosen. A person selects the target in the `Target comparison and selection` tab |
| Expecting a high Overall Grade because the numbers look good even though the data confidence is low | Data confidence sets the cap. Grade `U` (no value chain linkage record) allows an Overall Grade of Amber at most |
| Reading the `NPV bottom 5%`–`NPV top 5%` width as a range that covers all risks | It reflects only revenue-growth uncertainty. Capex, opex, and WACC are held constant |
| Trying to record an `FS` GO while the discount rate is `Provisional` | A person must confirm all three (applying entity, WACC, hurdle IRR) |
| Reading an applied published ERP or statutory tax rate as confirmed | Applying only fills the field. It is recorded only when a person clicks `Confirm with this value`, and its kind is `user` |
| Assuming an out-of-date (⚠) ERP was included in fill-all | An ERP whose basis is more than 12 months old is dropped from fill-all. Use it only through the row's `Apply ERP` |
| Reading the spread for a `Default` rating (BBB−) as the company's actual rating | It is a placeholder used when there is no evidence. Collect disclosed ratings with `Run credit rating collection`, or confirm the rating and then apply it individually |
| Treating a rating that couldn't be read as unrated | Not being able to read a rating is different from having no rating. Read the reason text (`Disclosed credit rating …`, `A credit rating entry exists but the rating could not be read …`) and check the original filing |
| Thinking generation stops if you refresh the screen while it runs | Generation keeps running on the server. When you reopen the screen, the progress panel revives |
| Reading the Deterministic NPV and the probabilistic p50 as the same value | The probabilistic p50 is the median of a seeded simulation, and the Deterministic NPV is a separate value from confirmed cash flows |
| Thinking turning on corporate income tax also calculates depreciation, loss carryforward, and tax credits | As the screen notes, it applies only to the positive annual operating profit approximation, and depreciation, loss carryforward, deductions and exemptions, and group allocation aren't reflected |

## Known discrepancies

- The feature for recording permits and incentives in advance at S5 and S8 (a person carries them into the S11 execution baseline) has no screen and is available only through the API and the MCP tool.
- There is no screen yet for reading the historical-case base rate table. The data hasn't been loaded yet either.

## Check yourself

Compare the S8 top tab names of the demo Green Field and Brown Field to find which one has `Target comparison and selection`, and click `Financial feasibility` to read the sub-tab names in the second row below (read-only). Don't click any buttons.

## Key takeaways

- S8 is the common stage where the two tracks merge. The screens and gates are the same, and only the analysis subject differs.
- The top tabs of S8 are `Overview`, `Business goals`, `Technical feasibility`, `Financial feasibility`, (Brown Field only) `Target comparison and selection`, and `Decision`. In the second row under `Financial feasibility` are `Explanation, generation, recommendation`, `Scenario comparison`, `WACC`, `Target company`, `Financial analysis` (break-even), `Parameters and snapshot`, and `Target costing`. There is no `More`.
- In Brown Field, before analysis, a person selects one target in the `Target comparison and selection` tab.
- The `WACC reference` and the engine recommendation are suggestions, and a person does the confirming and adopting.
- Until a person confirms the three discount-rate items (applying entity, WACC, hurdle IRR), it is a `Provisional discount rate` and an `FS` GO is blocked.
- The `WACC reference` (ECOS rates, spreads by credit rating, published ERP values, statutory marginal tax rate, observed D/E) is a suggestion that only helps with filling. If there is no credit rating read from DART filings (`Disclosed`), it is the `Default` BBB−, and in that case you check and apply it individually. You can run rate and beta collection from the screen, but a server key and approval are required.
- Business case generation runs separately on the server, continues across a refresh, and runs only one at a time per project. `View step progress` in the progress panel is collapsed. If it is interrupted midway, it is wrapped up as failed, so click again.
- Business goal attainment is judged by the `NPV median` of the adopted case. The confidence band reflects only revenue-growth uncertainty.
- The NPV of the adopted case is carried as-is into the S11 IC materials.

Previous: [45-greenfield-s12-post-management](45-greenfield-s12-post-management.md) · [56-brownfield-s12-integration-pmi](56-brownfield-s12-integration-pmi.md) | Next: [31-common-s9-dd](31-common-s9-dd.md)
