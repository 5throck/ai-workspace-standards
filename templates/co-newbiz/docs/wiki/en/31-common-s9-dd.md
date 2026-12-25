---
id: 31-common-s9-dd
lang: en
counterpart: 31-common-s9-dd
doc_type: how-to
stage: S9
tracks:
- greenfield
- brownfield
personas:
- P1
- P2
route: /projects/{id}/dd
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 13f3e7e7e44be24c183c0a59839f50032799f0fef75b7eebdfff1aec7b84ae96
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Judging the due diligence (S9) checklist: the part both tracks share

**Purpose:** Judge each item on the due diligence checklist ("Is it true? What are the risks?") and record the findings.

**Who and when:** The analyst records judgements and findings; people decide exceptions (waivers) and the gate. This stage follows the `FS` gate, and the next gate is `DD` (due diligence).

**Prerequisites:** ① Previous stage and gate: the S8 business case has been adopted and the `FS` gate is recorded. ② Required permissions: the analyst records judgements and findings; a person approves waivers and decides the `DD` gate. ③ What to prepare: for the demo, the S9 screen of the deal `S1-S12 데모 Brownfield 기회`.

> [!NOTE]
> **Tracks:** The screen is the same, but the scope of checks differs. Brown Field adds the six verifications an acquisition needs (antitrust, customer churn, incentives, workforce integration, certification transfer, local labor review) and the `M&A special topics` tab. Green Field centers on items about establishment, sites, and permits. For track-specific procedures, see [42-greenfield-s9-dd](42-greenfield-s9-dd.md) and [53-brownfield-s9-dd](53-brownfield-s9-dd.md).

> [!NOTE]
> The screen images on this page are **demo data**. Item numbers, judgement dates, and the judge (`demo-seed`) differ from your own data.

## Why this stage

S9 takes the business case adopted in S8 and answers the question "Is it true? What are the risks?" with a checklist. If S8 checked whether the deal makes money, S9 confirms and records, item by item, the facts and risks underneath that conclusion. The analyst leaves judgements and findings on the screen, but approving a waiver and deciding the `DD` gate are human acts. The screen also carries the notice `Agent proposal is not approval — approval is a human act`. Think of the checklist as a health checkup before a deal: the judgements you record here support the investment structure and the IC materials that follow. The results go into the `DD summary` in the S10 investment structure and the S11 IC materials.

| | Green Field | Brown Field |
|---|---|---|
| `DD target` line | "No company has been designated … DD is based on the project." | Example: `DD target: <company name>` + `S8 selected target · gate baseline` |
| Domain tabs | `Commercial DD`, `Technical DD`, `Legal DD`, `Financial DD`, `HR DD`, `Market DD`, `Funding plan` | The seven at left + `M&A six verifications (Brown Field feasibility)`, `M&A special topics` |
| Supporting screens | Due-diligence workspace (DD investigation tool cards), value chain linkage | Same screens + the `Customer concentration and change of control (CoC)` and `Executive compensation and pay parity` cards |
| Guide | [42-greenfield-s9-dd](42-greenfield-s9-dd.md) | [53-brownfield-s9-dd](53-brownfield-s9-dd.md) |

By default, the DD scope is "the selected target"; also running DD on the other shortlisted targets is optional.

![DD checklist, Brown Field](images/s9-01-dd.png)
*S9 `Due-diligence workspace` (Brown Field demo). At the top you can see `DD target` and `S8 selected target · gate baseline`.*

![Green Field DD](images/s9-gf-01-dd.png)
*Green Field demo. The `DD target` line says no company is designated, and there are seven domain tabs.*

## Steps

1. In the project list, click `Due diligence (S9)` or the number strip item `9 DD & verification`. The main title is `S9 Due diligence & verification` and the subtitle is `DD checklist judgement` (some Green Field branches show `Plan verification — checklist judgement`). The tabs at the top are `Due-diligence workspace` and `Value chain linkage` (there is no More menu; the investigation screens open from the DD investigation tools below). At the right end of the tab row, the `Charter` and `Milestones` links that are common to every stage are always attached.
2. Read the `Three-stage review` and the `DD target` line. The green badge `Judged · 0 required items unmet` is the completion condition. The notice `Agent proposal is not approval — approval is a human act` also appears.
3. If this is your first time, click **Generate industry-specific suggestions** to have the AI propose items that fit this industry. Suggestions are drafts, and a person makes the judgement.
4. Pick a domain tab (for example, `Commercial DD`) and narrow the list with `View`: `All`, `Only judgement-pending`, or `Only not-met`. The columns are `Item`, `Required`, `Judgement`, and `Record judgement`.
5. For each item, click one of **Met**, **Not met**, **N/A**, or **Request/link waiver** under `Record judgement`. A `Draft AI Status` badge next to an item name means the wording is an AI draft that no person has reviewed yet.
6. The human confirmation checks in the `Three-stage review` are now saved automatically. Clicking a check writes it to the ledger immediately, and each item gets a `Confirmation saved · confirmed by · date` chip. Items in the `Could not verify` section can be checked the same way. When every item is confirmed, the `✓ All human-confirmed` banner appears. If saving fails, a notice appears and the check is reverted, so click again if you don't see the banner.
7. To waive a required item, raise an exception request with **Request/link waiver**. A person approves the exception. A waiver must be approved by someone other than the requester, the approver needs the committee reviewer permission, and the term is at most 90 days from the approval date. A request for a required item that cannot be waived is rejected outright. If you mark a required item `N/A`, you must give a reason, and someone other than the person who marked it must confirm it.
8. On the `Value chain linkage` tab, link industries and manage the basis for statistical adjustments (the analyst records the judgement and does not enter statistical figures directly).
9. When all required items are judged, a person records the `DD` gate decision with **Record decision (human)** in the body. If you choose GO, read `State of this gate` and give a confirmation reason for each item. If any Kill Criteria have triggered, or the decision differs from the AI recommendation, extra conditions apply (see "What to check before recording a decision" in [33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md)). The button at the top right of the header is not a record button; it is a `Next: … →` navigation button.

## DD investigation tools

Inside the `Due-diligence workspace` there is a `DD investigation tools — screens recording DD artifacts` section, with one card per investigation screen. Each card also shows a chip with the number of records.

| Card | What you record there |
|---|---|
| `Expert interviews and channel checks` | Key claims and the number of independent sources per claim (triangulation). Chips show the interview count and the number of triangulated claims. |
| `Risk heatmap` | Integrated judgement of DD findings, contracts, clawbacks, and covenants (the covenant headroom in S10 `Debt & borrowing`) in a single grid. Chips show the item count and the number rated high. |
| `Customer concentration and change of control (CoC)` | Contract scan and customer concentration. Shown for Brown Field only. |
| `Executive compensation and pay parity` | Executive compensation packages and pay parity totals. Shown for Brown Field only. |

Green Field has no customer CoC or executive compensation in scope, so only two cards appear: `Expert interviews and channel checks` and `Risk heatmap`. The interview, customer CoC, and compensation screens open from these cards (in the due-diligence workspace).

## Risk heatmap: awaiting judgement and registering items

When you open the `Risk heatmap` card, a `Awaiting assessment — what is recorded where` strip appears at the top of the screen. For each source (`DD findings & registered risks`, `Customer & supplier contract CoC`, `Incentive clawback`, `Covenant headroom`) it shows a `Floating N` or `No records` chip, `N records`, and a note on where records are kept or why there are none, so you can see first what is available to judge.

Below it is the `Register risk item (description *)` form. Enter a description, `Value impact (KRW M, negative)`, and `Evidence reference`, then click **Register risk**. It is saved as a DD item (category `Risk`) and reflected together in the heatmap, the investigation log, and the IC materials. The heatmap snapshot is attached automatically to the IC materials and the quarterly monitoring brief, and the mitigation decision is up to a person.

| Screen area | What you see |
|---|---|
| Top `Awaiting assessment — what is recorded where` strip | For each source (`DD findings & registered risks`, `Customer & supplier contract CoC`, `Incentive clawback`, `Covenant headroom`), a `Floating N` or `No records` chip and `N records` |
| Bottom `Register risk item (description *)` form | Input fields for the description, `Value impact (KRW M, negative)`, and `Evidence reference`, plus the **Register risk** button |

<svg viewBox="0 0 860 70" width="100%" role="img" xmlns="http://www.w3.org/2000/svg">
  <title>Risk heatmap: check what is awaiting judgement, register an item, and see it reflected in the investigation log and IC materials</title>
  <defs>
    <marker id="wiki-ah" markerWidth="7" markerHeight="7" refX="5.5" refY="3" orient="auto">
      <path d="M0,0 L6,3 L0,6 z" fill="var(--border)"></path>
    </marker>
  </defs>
  <rect x="40" y="18" width="220" height="30" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="150" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">Awaiting-judgement strip</text>
  <line x1="260" y1="33" x2="312" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="320" y="18" width="220" height="30" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="430" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">Register risk item</text>
  <line x1="540" y1="33" x2="592" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="600" y="18" width="220" height="30" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="710" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">Auto-reflected in log and IC materials</text>
</svg>

## Check the result

- The `Judged · 0 required items unmet` badge and the `This stage meets its completion requirements` line appear.
- The value impact of the judgements is reflected in the `DD summary` of the S10 investment structure and the S11 IC materials.

## Common mistakes

- Having the same person who marked a required item `N/A` also confirm it. Someone else must confirm it.
- Trying to record the gate decision while `Not met` required items remain. A waiver must be approved or the judgement must change.
- Treating S9 suddenly becoming incomplete after a scope change as an error. Items newly brought into scope simply haven't been judged yet (see [81-troubleshooting](81-troubleshooting.md)).
- Reading the wording of a `Draft AI Status` item on the screen as a confirmed rule.
- Treating `N/A` in a cell with no DD data as an error (the data may not be synced yet).
- Looking for the backtest (organization-wide aggregate) in the More menu. The backtest is a learning tool that compares S8 forecasts with S12 actuals and is in the S12 More menu.

## Check yourself

In the demo Brown Field S9, count how many domain tabs there are in total, and name the two tabs that Green Field does not have (read-only). Do not click any buttons.

## Key takeaways

- S9 answers "Is it true? What are the risks?" through checklist judgements. The completion condition is `Judged · 0 required items unmet`.
- The analyst records judgements and findings; a person approves waivers and decides the `DD` gate.
- The screen is the same, but the scope of checks differs. Brown Field has two more tabs: `M&A six verifications (Brown Field feasibility)` and `M&A special topics`.
- The investigation screens (interviews, customer CoC, compensation, risk heatmap) open from the `DD investigation tools` cards.
- The judgement results go into the `DD summary` of the S10 and S11 materials.

Previous: [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md) | Next: [32-common-s10-pre-ic](32-common-s10-pre-ic.md)
