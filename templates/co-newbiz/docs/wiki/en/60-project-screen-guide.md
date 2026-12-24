---
id: 60-project-screen-guide
lang: en
counterpart: 60-project-screen-guide
doc_type: reference
tracks:
- greenfield
- brownfield
personas:
- P1
- P2
- P3
- P4
route: /projects/{id}/*
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: dfa0f45f64c6cef1f3283f16fab7f53cbb414416f731050d3e67ccbd526bca7f
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Project screen guide: supporting screens outside the stages

**Purpose:** See on one page where to open the supporting screens of a Project (S8 and later) and what each one does.

**Who and when:** Analysts, project leads, investment committee members, and viewers. Use it when you are reading a stage screen and want to see more of the evidence.

**Prerequisites:** View permission for the project (S8 and later).

> [!NOTE]
> The screen images on this page are all **demo data**. The names, amounts, and dates (`demo-seed`) differ from your data. You can also open these screens directly by address, but if you open them through the "How to open" column in the table below, you will not lose your way inside the numbered strip.

## Read the project list

The project list in the left menu (`/projects`) has six columns: `Project no.`, `Project name`, `Track`, `Data status`, `Created`, and `Shortcuts`. You open a project through the `Project name` link or the `Shortcuts` column.

The `Shortcuts` column lays out the stage buttons `Business case (S8)`, `Due diligence (S9)`, `Investment committee (S11)`, and `Post-investment (S12)` side by side on one line. For a project lead, close and delete controls also appear on the same line.

## At a glance

| Screen | Screen name (subtitle) | How to open | Who uses it |
|---|---|---|---|
| Charter | `Project charter — purpose, scope, KPI pre-commit` | The shared link `Charter` at the right end of the tab row on every stage | Project lead; everyone reads |
| Milestones | `Project milestones` | The shared link `Milestones` at the right end of the tab row on every stage | Project lead; everyone reads |
| WACC | `WACC input session — confirm the FS discount rate` | The `WACC` sub-tab under S8 `Financial feasibility` (`/projects/{id}/wacc`) | Analyst enters; a person confirms |
| Target company | The `Linked target company` box | The `Target company` sub-tab under S8 `Financial feasibility` (`/projects/{id}/financial-analysis`) | Analyst |
| Timeline | `Process timeline & SLA` | S12 `More` | Lead, viewer |
| Risk heatmap | `Review/agenda risk heatmap` | The `DD investigation tools` card in the S9 `Due-diligence workspace` | Lead, members (likelihood and impact judgements by analyst or higher) |
| Value-chain linkage | `Value-chain linkage — links and calibration evidence` | S9 `Value-chain linkage` tab | Analyst |
| Backtest | `Forecast-vs-actual backtest, organization rollup` | S12 `More` | Lead, operations owner |
| Reports | `Reports — snapshots · renderer` | S11 `Reports` tab | Lead |
| Agent run history | `Agent run history` | By address only (`/projects/{id}/agent-runs`; excluded from the menu) | Members, lead |
| External safe sharing | `External safe sharing` | By address only (`/projects/{id}/share`; excluded from the menu) | Lead (after security approval) |
| Portfolio | Large title `S12 Post-investment management`, subtitle `Portfolio scorecard and transition decisions` | S12 `Portfolio` tab | Lead |
| Investment review | `S11 Investment review & execution …` | S11 `Investment review` tab | Members |

The second-row tabs under the numbered strip differ by stage (for example, S12 has `Portfolio · PMI · More`; S8 has `Overview · Business goals · Technical feasibility · Financial feasibility · Decision`, with `Target comparison and selection` added for Brown Field only, and no `More`). In S8, clicking `Financial feasibility` shows one more row of sub-tabs beneath it (`S8 screen tab structure` in [Common S8 business-case analysis](30-common-s8-feasibility-analysis.md)). Clicking `More` opens a list of hidden screens, and at its right end the same shared links `Charter` and `Milestones` are attached at every stage.

The `Screen name` in the table appears as the subtitle under the large title in the screen header. The large title is the name of the stage the screen belongs to (see `Read the screen header` below).

Guidance for the stage screens themselves is in the common pages from [Common S8 business-case analysis](30-common-s8-feasibility-analysis.md) to [Common S12 post-investment management](34-common-s12-post-management.md).

## Read the screen header

The header of every stage screen from S1 to S12 follows the same order.

| Order | What you see | How to read it |
|---|---|---|
| 1 | Large title | The official name of the stage. Example: `S10 Investment structuring`. The numbered strip name and the browser tab title (for example, `S10 Investment structuring · Borrowing & loans`) start with the same name |
| 2 | Subtitle | The name of that stage screen. Examples: `Portfolio scorecard and transition decisions`; for S10, `Investing entity, four-axis review, funding`. Some screens have no subtitle |
| 3 | Question line | The question of the stage. Example: "In what vehicle and with what funding will we enter?" |
| 4 | `Inputs and outputs` line | What this stage receives and what it hands over |
| 5 | Numbered strip (deal) or stage tab row (project) | Moving between stages |
| 6 | Entry market line (project S8–S12) | `Entry market (S2 estimate)` with its size and growth rate. If it was not linked in S2, `Not linked` and a `Go to the S2 entry market estimate` link appear |
| 7 | Guidance and notices | `What remains at this stage`, re-confirmation notices, and so on |

- The blue button at the upper right is always `Next: {next stage name} →`. Actions such as recording or creating are in the body.
- S6 and S7 have separate screens for each stage. The stage name on the side the address points to becomes the large title (`S6 target candidate discovery`, `S7 Target selection`), and both screens also show `Target discovery & selection` as the subtitle.
- Supporting screens of the same stage use the same header and tab row as the stage screen. For example, in S10, `Investment structure`, `Debt & borrowing`, `Incentives`, `Sites & facilities`, and `Permits & certifications` all share the same large title and subtitle, and you tell which screen you are on by the body title and the browser tab title (`S10 Investment structuring · Borrowing & loans`).
- Opening the agenda-item addresses `/deals/{id}/s8` through `s12` takes you straight to that project's official screens (`Business case`, `Due diligence`, `Investment structure`, `Investment committee`, `Post-investment`). If the item has not yet been promoted to a project, a notice says promotion is required.

## Read the re-confirmation notice

A project recorded under an older gate rule may need a person to re-confirm it before it is used for writing. In that case, the notice `Re-confirmation needed before new use` appears under the header of every project stage screen.

1. Read the items in the notice. The items are `WACC, its subject and the hurdle rate confirmed by a person`, `Investment committee GO countersigned by a second person`, and `Every mandatory DD item marked not applicable confirmed by a second person`; each is labeled `Met` or `Not met`, and `Open` takes you to the relevant screen.
2. While this notice is shown, **a new GO decision and adoption of a business case are rejected.** The screen shows `This project is an earlier record that must be re-confirmed before new use`. Viewing and recording HOLD or KILL are not blocked. An Investment Committee GO can be recorded when only the second review remains.
3. When all items are `Met`, write a `Reason for clearing` in the `Clear requirement` box and click **Clear requirement**. Only a person who holds the investment review reviewer permission and has not recorded this project's investment review decision can clear it. An administrator cannot clear it.
4. Requirements are opened from `Open re-confirmation requirement` under `Stage Gate integrity` on the administrator screen ([Admin screen guide](70-admin-screen-guide.md)).

## Read the charter

1. On any stage screen, open the shared link `Charter` at the right end of the tab row. The charter is used from S8 promotion and is fixed as the baseline in S11, so it opens in one click from any stage.
2. Check the green line `This stage meets its completion requirements — you can move to the next stage` and `Confirmed · date`.
3. Read the guidance text. The charter fixes the purpose, market scope, value-chain nodes, entry scope, and KPIs as a document before the progress review, and any change requires a change history (append-only versions) and a change reason.

![Charter](images/proj-charter.png)
*The charter screen. Once confirmed, a `Confirmed · date` marker is attached.*

## Read the milestones

1. On any stage screen, open the shared link `Milestones` at the right end of the tab row (screen title `Project milestones`). If any items are due soon or overdue, `Due soon N` and `Overdue N` badges appear next to the link.
2. When the track is confirmed, a perspective note appears. For Green Field it is `Green Field — R&D-based commercialization perspective`, and for Brown Field it is `Brown Field — M&A due diligence and PMI perspective`.
3. **🤖 View AI-recommended milestones** proposes 4 to 7 items suited to the track and the adopted business, and a person registers them with the `Add` button for each item. Proposals are not saved.

## Read WACC

1. On the S8 screen, click `Financial feasibility` and open the `WACC` sub-tab in the second row below. If a `Goal not set` line appears at the top, you can set the business goal first with **Set goal**.
2. In the `Current confirmed value` table, read `WACC`, `Required return (Hurdle IRR)`, `WACC subject`, and the source (`default`, etc.). If the source is `default`, the value was not confirmed by a person.
3. The `WACC reference` below is a proposal based on references such as Bank of Korea market rates. Fill everything in with **Apply all to CAPM breakdown**, and reload with **Refresh**. A person confirms.
4. For beta time-series regression, see "When beta regression data does not load" in [Troubleshooting](81-troubleshooting.md).

![WACC input session](images/proj-wacc.png)
*The `WACC` sub-tab under `Financial feasibility`. The current confirmed value is the default (`default`) 10.00%.*

## Read the target company (company financials)

1. On the S8 screen, click `Financial feasibility` and open the `Target company` sub-tab in the second row below. Break-even (BEP) is the neighboring `Financial analysis` sub-tab; see `Read break-even (BEP)` in [Common S8 business-case analysis](30-common-s8-feasibility-analysis.md).
2. Read `Revenue (latest year)`, `Operating margin`, `Debt ratio`, and `ROE` in the `Linked target company` box. `N/A` and the `Not synced — sync on the company screen` marker mean there are no actual results yet.
3. For Green Field, under `Link or change benchmark company`, search by company name or DART Corporation Code, write the `link rationale (rationale)`, and then link. The rationale is required. For Brown Field, you cannot link or change a company on this sub-tab. The target company is determined only as the target selected in `Target comparison and selection`, and you get there through the `Open S8 target comparison and selection →` link.
4. **Overseas company financial data (implemented, ADR-0218)**: Financial figures for overseas companies are taken only from official filings (for example, SEC EDGAR for US companies) and are never filled with estimates. Every figure shown carries its filing source, filing date, currency, and accounting standard. If there is no official filing, `Not available` and the reason appear. For details, see `docs/designs/2026-12-15-overseas-financial-sourcing-design.md`.

![Target company](images/proj-financial-analysis.png)
*The `Target company` sub-tab under `Financial feasibility` (Brown Field demo). The target company's actual results have not been synced yet, so it shows `N/A` with the `Not synced — sync on the company screen` marker.*

## Read the timeline

1. On the S12 screen, open `More` → `Process timeline & SLA`.
2. In the table, read `Stage`, `SLA target`, `Elapsed`, `Elapsed/target`, and `Status`. If there is no SLA policy, it shows `No policy set`. Elapsed time is a calculated value and is not stored.
3. Stages that exceed the SLA are linked to the `Risk heatmap` (see the link below the table).

![Process timeline](images/proj-timeline.png)
*The timeline. The demo has no SLA policy, so every stage shows `No policy set`.*

## Read the risk heatmap

1. In the S9 `Due-diligence workspace`, open the `Risk heatmap` card under `DD investigation tools` (screen title `Review/agenda risk heatmap`).
2. In the `Awaiting assessment — what is recorded where` strip at the top of the screen, read the `Plotted N` or `No records` chip and `N records` for each source.
3. In the 3×3 grid, the horizontal axis is impact (`Impact low`, `Impact medium`, `Impact high`), and the lower part of the vertical axis is higher likelihood. Only actual records are plotted.
4. The `Risk list` below is aggregated automatically from due-diligence findings, contracts, incentives, and covenant headroom (the covenant margin in S10 `Debt & borrowing`, based on the downside cash flow of the adopted S8 case). If there are no records, the cells are empty. The automatically estimated likelihood and impact are defaults, and when an analyst or higher records a judgement for an item, that value takes precedence (`Judged` chip, audit log). If you register an item directly with the `Register risk item (description *)` form, it is saved as a due-diligence item (category `Risk`) and is reflected in the investigation record and the IC materials. The snapshot is attached to the IC materials and the quarterly briefing, and a person decides on mitigation.

![Risk heatmap](images/proj-risk-heatmap.png)
*The risk heatmap. The demo has no records, so the cells are empty.*

## Read the S8 technical feasibility tab

1. Items T1 to T6 on the S8 `Technical feasibility` tab appear as **tabs**. All judgements are made in S9, and S8 only reflects the results. There is nothing to record or process here.
2. `T1 Capability attainability` is derived automatically from the required capability judgements. For Brown Field, it reads the per-capability judgement (resolved / partially resolved / unresolved) on the S9 `Required capability verification` tab, summarizes it in the `S9 required capability verification N/M` line, and stacks the S9 chip, the S5/S7 judgement text, and the confirmation metadata in one place in the `Judgement` column of the table.
3. `T2 Technology readiness (TRL)`, `T3 Key personnel, equipment, facilities`, `T4 Intellectual property and licenses`, and `T5 Permits and certifications` are **rollups** of S9 checklist items. Each tab groups the checklist items that make it up by due-diligence tab (technical, HR, legal due diligence) and shows them with their judgement status. If any one is unmet, it is unmet; if any remain unjudged, it is awaiting judgement; if all are met, it is met. You judge the component items as usual on each due-diligence tab.
4. `T6 S9 due-diligence reflection status` shows how much of the T2–T5 rollups is filled (`N/4`) and the common evidence items (site visit and evidence).

## Read the S9 required capability verification tab

This tab appears only on the S9 screen of a Brown Field project. Green Field answers the same question in S5, so it has no such tab.

1. On the S9 `Required capability verification` tab, an analyst or higher judges, for each capability in the S3 required-capability register, whether "this acquisition actually closes the gap". The judgement values are `Resolved (target holds it)` / `Partially resolved` / `Unresolved (own investment needed)`, and citing the investigation record is recommended as evidence.
2. The record is kept in the audit log and is reflected read-only in T1 of S8 technical feasibility and in the required-capability table.

## Read value-chain linkage (proxy chain)

1. On the S9 screen, open the `Value-chain linkage` tab.
2. Under `Project industry binding`, search for an industry (`Search`) and write the `binding rationale (rationale)` to make it a target of statistical calibration. Bindings and withdrawals are kept in the audit log and the history is preserved.
3. `Project value-chain links` is an analyst's judgement registration (elasticity, switching cost, substitution risk). Register one with `+ Link form`, together with its evidence. Statistical figures (β·R²) cannot be entered manually; the `Calibrated proxy link` below computes them by regression.

![Value-chain linkage](images/proj-proxy-chain.png)
*Value-chain linkage. The demo has no bound industry or links.*

## Read the backtest

1. On the S12 screen, open `More` → `Forecast-vs-actual backtest, organization rollup`. The backtest is a learning tool that compares the S8 forecast with the S12 actuals, so it lives under S12's More.
2. In the table, read each project's `NPV forecast (p50)`, `Actual (converted)`, `Deviation`, and `Judgement`. If there are no actuals, it shows `—` and `Insufficient evidence`. When evidence is lacking, the screen shows it as is, without processing.
3. Under `Bias detection`, read whether the organization-wide forecast is `Over-forecast bias`, `Under-forecast bias`, `No bias`, or `Insufficient sample`. When a `Proposal hint` appears, a person records the `Reliability grade adjustment proposal` below and another person approves it (the proposer cannot approve their own, and an approved adjustment only lowers the reliability cap).

![Backtest](images/proj-backtest.png)
*The backtest. The demo has no actuals yet, so both projects show `Insufficient evidence`.*

## Create a report

1. On the S11 screen, open the `Reports` tab.
2. When you click **🧾 Compose from the investment-committee pack**, it automatically assembles, in addition to the adopted business case (NPV/IRR), the DD completion summary, the overall grade proposal, the progress history, and the dual-perspective comparison, §8 `Risk heatmap summary`, §9 `Funding certainty and covenant headroom`, §10 `Permits & certifications`, §11 `Milestone summary`, and §12 `Investment review procedure steps`, and it returns the result with `## 0. Executive summary (AI draft — review required)` attached at the very front. A person reviews and edits the executive summary.
3. Read it in **Preview** before saving, fix the `Title`, choose the `Render format` (`docx`, `pdf`, `hwpx`), and refine the `Body (Markdown)` before saving. On saving, it is rendered in the chosen format and a glossary appendix is attached automatically.
4. You can remove a saved snapshot from the history list with **Archive** and reopen it with the `View archived` toggle (the record and the rendered file remain for audit).

![Report snapshot](images/proj-reports.png)
*The reports screen. The default title is `Investment Review Report`, and the first heading in the body is in English (`Executive summary`).*

## Read the agent run history

1. The agent run history is not in the menu; it is a screen opened by address (`/projects/{id}/agent-runs`). If you need the records inside the S11 screen, look first at the `Investment review procedure steps` inner tab.
2. In `Execution timeline`, read `Time`, `Stage`, `Activity`, `Type`, `Status`, and `Actor`. What AI did (proposals) and what people recorded are always kept distinct.
3. The `AI recommendation reliability score` below is a display-only value and is not used in progress handling. It shows how closely AI proposals matched the person's same decision. `Committee PROPOSAL record` is a proposal record created by a committee.

![Agent run history](images/proj-agent-runs.png)
*The agent run history. In the demo there are only seed records, and `Activity`, `Type`, and `Status` show `—`.*

## Use external safe sharing

1. External safe sharing is also not in the menu; it is a screen opened by address (`/projects/{id}/share`). The `Use after security-design approval` marker next to the title means it can be used only after the security design has been approved.
2. Share with an external advisory firm only through a link that has an expiry, a watermark, and an access log, never the original. Fill in `Document title *`, `Recipient *`, `Expiry (days, ≤30)` (default 7), and `Snapshot summary`, and click **Create link**.
3. If there are no active or expired links, "There are no active or expired shared links." appears.

![External safe sharing](images/proj-share.png)
*External safe sharing. You can see the four link-creation fields and **Create link**.*

## Read the portfolio and investment review

These two screens are covered in detail in the stage guides. For the S12 `Portfolio` tab, see [Common S12 post-investment management](34-common-s12-post-management.md); for the S11 `Investment review` tab, see [Common S11 investment review and execution](33-common-s11-ic-and-execution.md).

![Portfolio](images/proj-portfolio.png)
*The S12 portfolio scorecard.*

![Investment review](images/proj-ic-review.png)
*The S11 investment review bundle. The approval record and decision history continue below.*

## Common mistakes

- Thinking the screen did not change because the large title is still the stage name (`S10 Investment structuring`). The screen name is in the subtitle below it.
- Treating it as an error when GO or case adoption is rejected while the re-confirmation notice is shown. You must finish the items and clear the requirement.
- Trying to record stage completion or a gate decision on a supporting screen. Decisions are made only on the **Record decision (person)** side of the stage screen.
- Treating empty screens (`Risk heatmap`, `Agent run history`) as errors. They fill in once records exist.
- Sending a link made with `External safe sharing` outside before security approval.
- Adding up the same NPV across screens without noticing that the units differ (`KRW 180 billion` vs `1,800` million won). Check the units.

## Check yourself

In the demo Brown Field project, find and write down one screen name that you can open from `More` in each of S8, S9, S11, and S12 (read-only). Do not click any buttons.

Previous: [34-common-s12-post-management](34-common-s12-post-management.md) | Next: [70-admin-screen-guide](70-admin-screen-guide.md)
