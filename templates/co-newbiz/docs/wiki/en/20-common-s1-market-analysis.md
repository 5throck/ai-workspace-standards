---
id: 20-common-s1-market-analysis
lang: en
counterpart: 20-common-s1-market-analysis
doc_type: how-to
stage: S1
tracks:
- greenfield
- brownfield
personas:
- P1
route: /deals/{id}/s1
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 2d4654ae9db95fd42eb12b046a1cfa7dbc2e93a40c034400fc59238cc52d066d
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Read and enter a market analysis

**Purpose:** Analyze the market size and structure of a target industry through the eight-step systematic market-sizing procedure, and read the resulting report.

**Who and when:** Analyst. This is the first stage, so there is no preceding Stage Gate.

**Prerequisites:** ① Preceding stage or gate: none (S1 is the first stage). ② Required permission: project member or above. A viewer can also read it. ③ What to prepare: the demo deal `S1-S12 데모 Brownfield 기회`.

> [!NOTE]
> **Track:** Green Field and Brown Field use the same screen. The tracks diverge at [23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md).

> [!NOTE]
> The screen images on this page use **demo data** (separately prepared practice data). Industry names, market sizes, and grades differ from your own data.

## Why this stage

S1 answers the first question of the journey, "Where are the opportunities?", by establishing market size, growth, competitive structure, and the value chain. It is like choosing the scale of a map before setting out. Once you agree on the scale, that is, which range you will look at, every later judgement is made on the same map. The output of this stage feeds S2 opportunity discovery, and the data confidence grade sets the ceiling for the later overall grade, so the quality of the evidence limits everything that follows. The report is also a draft that includes AI estimates and needs analyst confirmation, which is another boundary of this stage. The steps below split into reading and writing.

| S1 output | How it is used later |
|---|---|
| Market size and growth estimate | Used as `Analyzed industries` in S2 opportunity discovery |
| Competitive structure | Read again in the `Competitive structure` tab of S4 |
| Value chain structure | Input for registering opportunities along the value chain in S2 |
| Data confidence grade | Sets the ceiling for the later overall grade |

![S1 table of industries in analysis scope](images/s1-01-industry-list.png)
*First screen of the S1 market analysis. The demo has two industries with completed analysis.*

## Steps

For read-only browsing, follow only steps 1–4 and 7–8.

1. In the numbered strip above the agenda screen, click `1 Market analysis`. The title is `S1 Market analysis` and the question is "Where are the opportunities?" (If you have not yet opened an deal, go to the address `/market` and pick an agenda card first under `Review / select agenda`. The button at the upper right of this screen is `Start a new market analysis`.)
2. Expand `Inputs and outputs` and read what this stage receives and what it hands off.
3. Check the industries in the `Industries in analysis scope` table. The columns are `Industry name`, `KSIC code`, `Linked drivers`, `Analysis status`, and `Analysis date`. The filter chips are `All`, `Analyzing`, `Completed`, `Update recommended`, `Pending`, `Failed`, and `View all`. You can also type in the `Search by industry name or code` box above the table.
4. Click an industry name (for example `S1-S12 데모 산업`) to open the report. The tabs are `Overview`, `Market structure`, `Competitive structure`, `Market size`, `Region and segment`, `Growth`, `Demand pipeline`, `Qualitative analysis`, `Regulatory environment`, `Confidence and risk`, `Verification and limits`, and `External data`. To return to the list, click `← Back to industry list`.
5. To analyze a new industry, click `+ New industry analysis` or the `New industry analysis input` button at the upper right, and follow the prompts. Fill the `KSIC code (optional)` box with `KSIC search`. You can also search with common industry terms that are not in the official industry names (for example, searching `shipbuilding` returns `311 Building of ships and boats`, and the term you searched is attached before the name, as in `shipbuilding →`). This is a pre-built list of frequently used terms such as semiconductors, secondary batteries, and steel. Terms not on the list are still found by official industry name or code. Numeric (code) search works as before. Under **Market scope (required)**, first choose `Domestic (Korea)` or `Global (world)`, then click `Select analysis scope →`. The button is disabled until you choose a scope. In the window that opens after you confirm the scope, you can check value-chain linked industries to queue them for analysis together (up to 5 newly queued candidates per submission; locked candidates are excluded from the cap).
6. For an industry that is already analyzed, use **Re-analyze** on its row to run it again and **Edit** to correct it. **Delete** cannot be undone, so click it with care. The delete confirmation window tells you the scope of the deletion, and deletion is rejected if a promoted project or a confirmed deliverable uses that industry's S1 baseline. Clicking **Re-analyze** first opens the market-scope confirmation step. The saved scope is preselected, and you can keep it or change it; to change the saved scope you must enter a reason for the change (the reason is kept in the audit record). For an older analysis with no recorded scope, you explicitly declare it by choosing domestic or global. In the next step, select linked industries to queue them together. In the Competitive structure tab, you can also type companies in directly with `+ Enter competitive structure manually`.
7. In the `Key summary` of the `Overview` tab, read `Base market size (2026)`, `Growth rate (annual average, 2026→2030)`, `2030 outlook (base scenario)`, and `Chain grade`.
8. Read the `Data confidence grade` line at the top of the report and the `Confidence and risk` tab. This grade sets the ceiling for the later overall grade. For example, with grade B the overall grade is at most Amber.
9. Click **Next: S2 Opportunity discovery →** at the upper right to move on to the next stage.

> [!NOTE]
> **Market scope selection and data requirements (implemented).** When you start a new market analysis, first choose `Domestic (Korea)` or `Global (worldwide)`. A domestic analysis uses only Korean market figures; if there is no Korea-specific source, it does not silently fall back to global but stops and records the reason. Re-analysis also reconfirms the market scope, and changing the saved scope records a reason (`scope_changed`). One adopted primary source determines the anchor, the growth rate, and the external forecast together, and figures from different sources are never mixed or averaged. **No external evidence, no analysis:** if there is no verified web-research source and no human-registered external reference, the analysis does not fill the gap from LLM priors or recollection. It stops in the `Market analysis data required` (`data_source_required`) state and does not create a new version. Enter the data in the on-screen guidance (required data: market scope, base year, base market size, CAGR, source name, source URL, market definition, scope rationale) and the external-reference registration form, then re-analyze. Existing versions without evidence are quarantined, not deleted; if a version with valid evidence remains, that version is kept and the data requirement is announced. A reference candidate's base year is accepted only within +5 years forward and −4 years back of 2026. An old external reference that lacks the base year, base size, or market scope is retired with the `Retire legacy reference and re-analyze` button and then re-analyzed. The total row that adds up the regional markets is shown as `Total`, not `Global`. Basis: ADR-0217, ADR-0219, ADR-0221, ADR-0222; designs `docs/designs/2026-12-14-s1-single-source-pinning-design.md` and `docs/designs/2026-12-15-s1-data-source-required-gate-design.md`.

The criteria above apply to automatic analysis and re-analysis. A version saved through MCP with the evidence-based regional model adopts a single global primary source and records the regional data and the allocation formula separately. In `Market size`, check the per-source adoption, comparison, and exclusion rationale for that version; in `Region and segment`, check the regional allocation and the formula. Basis: ADR-0232.

> **Publisher evidence discovery, review, and supporting sources (implemented).** In the `Publisher evidence pilot` panel of the S1 report, you can browse the global, regional, and country pages and the industry tables of a publisher report series, and save or reload an evidence run linked to a version. It shows public excerpts and table rows, page and time limits, same-report mismatches, and conflicting figures within a source, and it does not change existing analysis versions or active references. An analyst or above can build a draft regional model from an evidence run and check the preview. A person then marks and gives a reason for having checked omissions, conflicts, scope overlaps, and the model assumptions, approves or rejects that exact draft, and separately saves it as a new S1 version. If the inputs or the baseline version change after approval, it must be reviewed again. Supporting sources are registered and queried separately from the active external reference, and the web and the MCP tools (`inspect_market_publisher_series`, `get_market_publisher_evidence`, `draft_market_publisher_model`, `record_market_supporting_source`, `list_market_supporting_sources`) use the same path. The Market size tab summarizes only the adopted primary source, and the Region and segment tab shows only the regional allocation, the segment composition, and `Model inputs and regional allocation`. All sources and regional or country observations are grouped by source in the `External data` tab at the very end of the report. The same source is shown only once with its observations beneath it, and you can filter by source role, observation type, and conflict status. Observations are shown distinguishing published estimates, values computed from published data, conflicting-figure groups, and model values. After checking the comparability of market definition, regional scope, segment classification, base year, currency, and forecast period, external observations are used for regional margins and directly confirmed cross cells, and only unconfirmed cross cells are estimated with RAS (proportional iterative adjustment) so that the market size and growth rate of the global, regional, and segment totals are preserved. It verifies that the regional and segment totals match the global total and also records adjustments within tolerance. The total-check result and the per-value provenance (direct observation, converted value, evidence-based computed value, source formula, residual estimate, proxy value, RAS cross-cell estimate, model estimate) are provided together in the API, MCP, and the report's `Model inputs and regional allocation`. Basis: ADR-0231, ADR-0232, ADR-0233; designs `docs/designs/2026-12-16-s1-publisher-series-evidence-design.md`, `docs/designs/2026-12-16-s1-sourced-regional-model-design.md`, and `docs/designs/2026-12-16-s1-supporting-market-sources-design.md`.

> **Search diagnostics and supporting-source acquisition (implemented).** The data-required notice has a collapsible `View search diagnostics` that shows the failure cause, search locale, per-round queries and origins, provider status, excluded candidates and reasons, candidate source URLs, the citation path (`Original source verified` or `Original source could not be verified`), and totals (viewers can read it too). In `Find sources · assisted search` in the same notice, an analyst or above can submit a public URL (web page or PDF) and `Extract from this source`, or `Search again with keywords` using keywords (up to 3, each 120 characters or fewer). Result candidates show a `Quote verified in source` or `Quote not verified` chip along with the quote and warnings, and `Extract from this source` fills only the empty boxes of the external-reference form. **There is no automatic save or automatic re-analysis**: check the values, click **Record**, and then re-analyze. After a keyword search, you can pass those keywords to the re-analysis with `Re-analyze with these keywords`. It uses only public pages, does not bypass logins, paywalls, or paid reports, and stores only short quotes and metadata. If there are too many requests, `Too many requests. Try again shortly.` appears. Basis: ADR-0223; design `docs/designs/2026-12-15-s1-search-source-acquisition-design.md`.

> **S1 Source-Domain Registry (admin-managed, implemented).** S1 search uses the trusted source-domain registry that administrators manage on the `Source domains` (`/admin/source-domains`) screen **only as a hint** (query targets, ranking bonus, Playwright last resort). It is not a filter that excludes search results, so results from unregistered domains are valid and results from a deactivated domain may still appear. Only active rows are used, and an administrator's changes take effect from the next search. For how to manage it, see [70-admin-screen-guide](70-admin-screen-guide.md) and section 6.4 of the [Admin manual](../../manuals/admin-manual.md).

> **Common key-adjustment clauses and the `Notes` row (implemented).** In the `Key adjustments` column of the region table, common clauses that repeat across several rows are gathered into a single `Notes` row below the table, and each row keeps only the sentences specific to that region. If there are no common clauses, there is no `Notes` row. Stored strings do not change. Basis: design `docs/designs/2026-12-15-s1-region-adjustment-notes-display-design.md`.

> **Demand pipeline and regulatory environment display for global analysis (implemented).** In a global analysis, the 4-B demand pipeline and 5-B regulatory environment tables are shown grouped as **Domestic → Overseas (6 regions) → Unclassified**. Rows whose recorded scope is domestic, or whose jurisdiction or wording is Korea-only, are hidden in a global analysis report, while international program rows that explicitly set the scope to `global` and state a Korean role remain. Legacy rows from before geographic tagging attach to an overseas region only when the wording or keywords clearly point to a region; if they span several regions or match none, they stay in `Unclassified`. Grouping and hiding happen only at display time, and the stored version payload does not change. Domestic analyses and legacy domestic display are unchanged. Basis: design `docs/designs/2026-12-14-s1-geographic-splits-design.md`.

> **External-forecast exclusion warning and industry deletion (implemented).** In step 5-B, if the external forecast is not the same document as the primary report (`forecast_source_mismatch`) or is inconsistent with the primary's size and CAGR (`forecast_incoherent`), that item is not adopted and the saved version remains without an external-forecast gap. The screen shows an amber warning, `Forecast extraction did not match the primary source identity and was excluded` or `Forecast extraction conflicted with the primary source CAGR and was excluded`, and `View detail` shows the rejection reason. This warning does not mean a gap of 0; it means there is no external-forecast comparison. Industry **deletion** has three cases. An industry with no S2 usage is deleted together with its S1 records, links, and project bindings (the cascade counts go into the audit record); an industry with only unpromoted S2 opportunities and derived deliverables is cleaned up together after a confirmation window. By contrast, if a promoted project or a confirmed feasibility case, gate, or entry market uses that S1 baseline, nothing is deleted and the request is rejected, with a message on screen that it cannot be deleted. An industry whose analysis is running also cannot be deleted until it finishes. Basis: ADR-0223, ADR-0224; design `docs/designs/2026-09-14-s1-industry-delete-cascade-design.md`.

![Overview tab of the S1 market analysis report](images/s1-02-report-overview.png)
*Report Overview tab. A warning line at the top reads "This matrix is an estimate generated by the pipeline AI …" and says analyst confirmation is required.*

![Competitive structure tab](images/s1-03-competition.png)
*Competitive structure tab. Each company's `Position` (leader, challenger, niche) is shown. Because it is demo data, it says "not real data".*

![S1 market analysis workspace](images/s1-04-market-workspace.png)
*The agenda selection screen you see when you go to `/market`. The `Attractiveness` and `Synergy` on the agenda cards are the S2 and S3 results.*

## Check the result

| Change left on screen | Where you see it |
|---|---|
| Analysis version | `Analysis status` changes together with the version, as in `Analysis complete (v1)`. A re-analysis with data creates a new version (check it in `Version history`); with no external evidence it stops at `Market analysis data required` and creates no version |
| Data-required indicator | With no external evidence, a `Market analysis data required` chip appears in the list, and the report shows the required-data guidance and the external-reference registration form. If a valid earlier version exists, it is kept and a banner announces the data requirement |
| Search diagnostics and assisted search | In `View search diagnostics` in the data-required notice, read the failure cause, rounds, provider status, skip reasons, candidate URLs, and citation path. An analyst searches again by URL or keywords, which only prefills empty form boxes, then records and re-analyzes directly after checking |
| Table groups in global analysis | In a global analysis, the 4-B demand pipeline and 5-B regulatory environment tables are grouped as domestic → overseas (by region) → unclassified, and Korea-only rows are hidden. The saved version does not change |
| Common key-adjustment clauses | Common sentences gather in the `Notes` row below the table, and each row keeps only region-specific sentences. If there are no common clauses, there is no `Notes` row |
| External-forecast exclusion warning | If the external forecast differs from the primary report or its CAGR conflicts, an amber warning appears and that version has no external-forecast gap. Read the reason with `View detail` |
| Industry deletion | An industry used only by S1, or one with only unpromoted S2 derivatives, is deleted together after confirmation. An industry used by a promoted project or confirmed deliverable is rejected for deletion and nothing is erased |
| Draft nature | The analysis results in the report are a draft that includes AI estimates. The screen also says it is before analyst confirmation |
| Link to the next stage | This result is used as `Analyzed industries` in S2 opportunity discovery |

## Common mistakes

| Misunderstanding | Correct reading |
|---|---|
| Expecting a high rating because the financials look good even though data confidence is low | Confidence sets the ceiling of the overall grade |
| Clicking `Delete` or `Re-analyze` while just browsing | Do not click them |
| Thinking that waiting in the `Market analysis data required` state will produce an analysis | With no external evidence, no new version is created. Register an external reference or provide a source, then re-analyze |
| Thinking assisted search saves the source automatically | No. Assisted search only prefills empty boxes of the external-reference form, and a person must click save and re-analyze |
| Reading the external-forecast exclusion warning as `external-forecast gap 0` | No. It means the external-forecast item was rejected for that version, so there is no comparison at all. Check the reason with `View detail` |
| Treating the inability to delete an industry used by a promoted project as an error | It is intentional protection. Nothing is erased; read the rejection message and the usage list, and clean up the downstream usage first |
| Reading the regional total `Total` as a market scope of `Global` | `Total` is the sum of the regional markets, and the market scope is shown separately as `Domestic (Korea)` or `Global (worldwide)` |
| Treating `Chain grade` and `Data confidence grade` as the same metric | They are different metrics and their values can differ |
| Treating missing Korean rows in a global analysis table as an error | Korea-only rows are intentionally hidden in a global analysis display. International program rows whose scope is explicitly `global` remain |
| Treating an empty `Key adjustments` cell in the table as missing data | The common clauses were gathered into the `Notes` row below the table |
| Thinking that deactivating a source domain excludes it from search | No. The registry is only a hint, not an exclusion filter |
| Treating English chunks inside the report (such as the explanation after the data-confidence line) as an error | It is a known issue that English remains on screen (defect record D-14) |

## Check yourself

In S1 of the `S1-S12 데모 Brownfield 기회` deal, find the `Base market size (2026)` value and the `Data confidence grade` for `S1-S12 데모 산업` (read-only).

## Key takeaways

- S1 is the first stage, answering "Where are the opportunities?", and its output becomes the input of S2.
- The data confidence grade sets the ceiling for the later overall grade.
- In a data-required notice, read the search diagnostics; an analyst uses assisted search to prefill only the empty form boxes, then records and re-analyzes directly.
- The external-forecast exclusion warning means there is no external-forecast comparison, not a gap of 0. An industry in use by a promoted or confirmed item is not deleted.
- The report is a draft that includes AI estimates and needs analyst confirmation.
- While browsing, do not click `Delete` or `Re-analyze`.

Previous: [12-common-screen-tour](12-common-screen-tour.md) | Next: [21-common-s2-opportunity-discovery](21-common-s2-opportunity-discovery.md)
