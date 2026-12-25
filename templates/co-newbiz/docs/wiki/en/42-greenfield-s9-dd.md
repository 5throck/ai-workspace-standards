---
id: 42-greenfield-s9-dd
lang: en
counterpart: 42-greenfield-s9-dd
doc_type: how-to
stage: S9
tracks:
- greenfield
personas:
- P1
- P2
route: /projects/{id}/dd
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: d5ed7562f80b754f8253be4885321085c2492bc9d645cc47cc8f0bf358dce94b
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Judge the Green Field due-diligence checklist (S9)

**Purpose:** Judge each checklist item as `Met`, `Not met`, `N/A`, or waived to confirm the business plan is actually feasible, and prepare the `DD` gate.

**Who and when:** Analysts judge the items and the project lead records the gate. This happens after the S8 `FS` gate is GO.

**Prerequisites:** ① Previous stage and gate: the business case must be adopted in S8. ② Required permissions: analyst or above to judge; project lead to record the `DD` gate. ③ What to have ready: the adopted S8 case. The demo project is a new-site establishment case with no sub-route.

> [!NOTE]
> **Green Field only:** Green Field S9 has no target company to examine. The screen tells you so: `No target company designated — due diligence is run at the project level`. The tab names and scope you see also differ by the opportunity's sub-route (`New-site establishment`, `Existing business R&BD expansion`, `Internal venture (CVC)`). Brown Field checks the selected target company and adds six required M&A checks. For the common explanation, see [S9 due diligence (common)](31-common-s9-dd.md); for the Brown Field side, see [Brown Field S9 due diligence](53-brownfield-s9-dd.md).

> [!NOTE]
> The screens on this page use practice demo data. The judges, dates, and values of the checklist items differ from your data. The demo project is a new-site establishment case with no sub-route, so the "Opportunities with a sub-route" part below is described in text only, without screen captures.

## Why this stage

The case adopted in S8 has good numbers, but they are still only calculations. S9 is the stage where you confirm, item by item on a checklist, that the plan is actually feasible. Green Field has no target company to examine, so the project's own plan is what gets checked, and for each item you leave an answer to "Is it true? What is the risk?" as `Met`, `Not met`, `N/A`, or waived. It is like ticking off a pre-trip packing list. If even one bag marked `Required` is still unpacked, the exit called the `DD` gate does not open. Even when AI suggests items with `Generate industry-specific suggestions`, approving them is a human act.

![Green Field S9 Commercial DD tab](images/s9-gf-01-dd.png)
*The `Due-diligence workspace` of a Green Field project. Horizontal tabs: `Commercial DD`, `Technical DD`, `Legal DD`, `Financial DD`, `HR DD`, `Market DD`, `Financing plan`. Demo project.*

## Steps

1. In the project number strip, open `9 Due diligence and verification`. The top tabs are `Due-diligence workspace` and `Value chain linkage`.
2. Read the note under the title. S9 is complete when every item on the applicable checklist is judged and there are zero unmet required items. The chip `✓ Judgement complete · zero unmet required items` or `○ Pending N · Unjudged N · ✕ Unmet required N` is the current state.
3. If needed, click `Generate industry-specific suggestions` and AI creates item suggestions that fit this opportunity. They are only suggestions, and approving them is a human act.
4. Choose an area on the horizontal tabs. In `View`, you can filter rows by `All`, `Only judgement-pending`, or `Only not-met`.
5. On each item row, click one of `Met`, `Not met`, `N/A`, or `Waiver request and link` in the `Record judgement` column. Items with `Required` in the `Required` column affect the gate.
6. For `N/A`, a window asking for a reason sometimes opens (for items dropped by a sub-route rule). It is recorded only after you enter the reason. An `N/A` on a required item must be confirmed by someone other than the person who marked it.
7. `Waiver request and link` links an already active waiver or requests a new waiver with the item filled in. A waived item appears as `Waived`.
8. When every tab is done, record the `DD` gate with `Decision record (human)` at the top right. For a GO, you must read `State of this gate` and enter a reason for each item ([S11 investment committee and execution (common)](33-common-s11-ic-and-execution.md)).

### Opportunities with a sub-route (`Existing business R&BD expansion`, `Internal venture (CVC)`)

If you chose one of these sub-routes at S4, the checklist scope narrows to fit the opportunity. The scope rules apply as of the opportunity's start date, and a project whose `DD` gate decision is already recorded keeps the scope from that point in time. A `Scope summary — {sub-route name}` box appears at the top, and the tab names change.

| Original tab | Tab name for this opportunity |
|---|---|
| `Commercial DD` | `Sales plan` |
| `Technical DD` | `Technology plan` |
| `Legal DD` | `Legal and permit plan` |
| `Market DD` | `Market support` |
| `Financial DD` | `Financial plan` |
| `HR DD` | `Workforce and Organization Plan` |
| `Financing plan` | `Funding plan` |
| (added) | `R&BD technology` (`Existing business R&BD expansion`), `Entity establishment readiness` (`Internal venture (CVC)`) |
| (added) | `Plan readiness` (read-only) |

The tab names are still provisional working names. Only `Workforce and Organization Plan` is a finalized name.

#### Workforce and Organization Plan tab

In the `Scope summary`, the `Plan readiness — people and organization` row has a `Judge on the Workforce and Organization Plan tab` link and `Judged N / M`. The link takes you to the `Workforce and Organization Plan` tab. The `Step N …` list below it shows whether stages such as key-personnel and capability readiness are in or out of scope, and whether they have records. Some values in this row are labeled `Reference value — not included in the completion count`.

The `Plan readiness` tab shows the state of the steps with no checklist items (steps 4, 5, and 6). It has no judgement buttons and is not included in the completion count.

#### Check site requirement (humans only, one person, evidence only)

A person confirms whether the site-related steps (such as the site-visit due diligence) are needed for this opportunity. `Existing business R&BD expansion` and `Internal venture (CVC)` have no default, so the site steps are included until you confirm.

1. Read the `Site:` chip in the `Scope summary` (`Site: not yet confirmed …` or `Site: confirmed — site needed`).
2. Expand `Decide whether a site is required` (or `Confirm again` if you have already confirmed).
3. In `Does this plan need a new site or site expansion (required)`, choose `Needed — site stage applies` or `Not needed — site stage excluded`.
4. Write the reason in `Confirmation evidence (required)`. You don't need to attach supporting documents.
5. Click `Check site requirement`. Selecting alone does not record anything; you must click this button.

One person confirms, and it takes effect as soon as they click to record it. There is no second person's review. If circumstances change, enter new evidence and confirm again. Agents can only suggest, and read-only users (viewers) cannot confirm.

#### Scope, exclusions, and counting rules

- The `Out-of-scope steps:` line tells you which steps were dropped from this opportunity, and you can see the reason in each tab's header.
- The symbol next to an item tells you how to read it. `A Apply as written`, `R Greenfield reading` (re-read to fit a Green Field plan and judge), `X Replaced` (another item judges in its place), `N Not applicable (track rule)` (not judged on this track).
- Progress is counted on one line, `Judged X / Y`. X is the items judged, and Y is the number of judgeable items across the seven areas. The adjacent `Unmet required N` and `Excluded by track rule N` are counted separately. Additional checklists (`R&BD technology`, `Entity establishment readiness`) appear separately below that line as `Additional checklist … judged a / b` and are not mixed into X/Y. A replaced (`X`) item stays in X/Y until its replacement item is judged, and then drops out.
- A project that started before the new work-scope rules existed keeps its old scope, and a `Switch-to-new-work-scope preview` button appears. Click it, read the preview, enter a `Transition reason (required)`, and click `Transition record` to switch. Judgements you have already recorded are not erased. Only people at analyst level or above can make this switch.

## Check the result

| Change you see on screen | Where you see it |
|---|---|
| Judgement-complete chip | The top chip becomes `✓ Judgement complete · zero unmet required items`, and a `This stage's completion requirement is met` indicator appears. For an opportunity with a sub-route, the `Judged X / Y` line and `Unmet required 0` |
| Next path | When the `DD` gate is recorded as GO, you move on to [Green Field S10 execution baseline](43-greenfield-s10-execution-baseline.md) |

## Common mistakes

| Misunderstanding | Correct reading |
|---|---|
| Selecting only the `Site requirement` radio button and not clicking `Check site requirement` | It is not recorded |
| The opportunity needs no site, but you never confirmed, so the site-visit due diligence items stay `Pending judgement` | For an opportunity with a sub-route, the site steps are included until you confirm. Choose `Not needed — site stage excluded` and confirm, and they drop out |
| Trying to click `N/A` without a reason | Items dropped by a sub-route rule need a reason |
| Looking for judgement buttons on the `Plan readiness` tab | It is read-only |
| Thinking `Workforce and Organization Plan` is not included in the completion count | The tab's checklist items are counted. Only the rows labeled `Reference value` are left out of the count |

## Known discrepancies

- The note `Due-diligence target: No target company designated — Green Field or Final Candidate List …` still has an English term (`Green Field`).
- Item names mix in the original English (for example, `Customer Concentration`).
- Screen captures for an opportunity with a sub-route are not included because the demo data has no such opportunity.

## Check yourself

In the practice demo project (read-only), open S9 and check whether the judgement for `cdd-01`, the first item on the `Commercial DD` tab, is `Met`, and whether the top chip is `✓ Judgement complete · zero unmet required items`. Don't click any buttons.

## Key takeaways

- Green Field S9 has no target company to examine; the project's own plan is what gets checked.
- The `DD` gate opens only when every item on the applicable checklist is judged and there are zero unmet required items.
- Tab names and scope change with the sub-route (`Existing business R&BD expansion`, `Internal venture (CVC)`), and the `Plan readiness` tab is read-only.
- Confirming the site requirement is done by a person only, by one person, and is recorded only when you enter evidence.

Previous: [41-greenfield-s8-feasibility-analysis](41-greenfield-s8-feasibility-analysis.md) | Next: [43-greenfield-s10-execution-baseline](43-greenfield-s10-execution-baseline.md)
