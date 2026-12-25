---
id: 53-brownfield-s9-dd
lang: en
counterpart: 53-brownfield-s9-dd
doc_type: how-to
stage: S9
tracks:
- brownfield
personas:
- P1
- P2
route: /projects/{id}/dd
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: b53f1437f12547066228f923485327a21b4e47c3e66bc4380839e2290c621e61
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Rule on the DD checklist and complete the mandatory M&A verifications

**Purpose:** Confirm facts and risks about the selected target using the checklist, and apply the scope that fits the deal type (`Route`). For M&A, record all six mandatory verifications and then record the `dd` gate by a person.

**Who and when:** Analysts record the verdicts and findings, and the project lead records the gate. This comes after the S8 gate `FS`.

**Prerequisites:** ① Preceding stage and gate: S8 complete with gate `FS`, and for a Brown Field, target selection recorded in S8. ② Required permissions: analyst or higher to record verdicts and findings; the project lead to record the gate. ③ What to have ready: the target selected in S8. For the demo, the `S1-S12 데모 Brownfield 기회` project.

> [!NOTE]
> **Brown Field only:** The checklist scope varies with the `Route` you chose in S4, and `M&A` adds six mandatory verifications. For Green Field due diligence, see [31-common-s9-dd](31-common-s9-dd.md).

> [!NOTE]
> The screen captures on this page were taken from fictional test data (demo). The company names and numbers on screen differ from your data.

## Why this stage

S9 is the stage that takes the target a person selected in S8 and confirms with a checklist "Is it true? What are the risks?" Because target selection fixes the `DD target` as the gate basis, the verdicts in this stage work like a health checkup that reveals the substance of the selected target. The checklist scope splits by `Route`, and `M&A` adds six mandatory verifications. Analysts record verdicts and findings, while waiver approvals and the `dd` gate decision are recorded by a person. The verdicts and findings you leave here flow straight into S10's Investing entity and financing structure and into the `DD summary` of the S11 IC materials.

![S9 due-diligence workspace, full screen](images/s9-bf-01-validators.png)
*Caption: `9 Due diligence & validation` in a demo Brown Field project. At the top is the `DD target`; in the middle are the tab row (`Commercial DD` to `M&A special topics`) and the verdict table; below are `Industry-tailored proposals`, `Findings`, `WAIVER management`, and the gate `Decision-making`. The open tab in this capture is `Commercial DD`.*

## Due-diligence scope at a glance

- **Required scope:** The target you selected in S8. It appears at the top of the screen as `DD target: <target name>` and the `S8 selected target · gate basis` badge.
- **Optional scope:** DD on other candidates is optional. Candidates you haven't opened appear in the `Targets with DD not opened` section, and those you have opened appear in the `Per-target DD comparison evidence` table. The gate basis is the selected target only.
- **Detailed track scope:** `M&A` uses the baseline scope as is. For the other six `Route` values, some items split into `Applies as is`, `Applies with changed interpretation`, `Replaced`, or `Not applicable to this deal type`, and the screen attaches a reason to each not-applicable item.
- **Additional checklists:** Each `Route` attaches different checklists. They appear toward the end of the tab row.

| Tab name | `Route` it attaches to |
|---|---|
| `M&A six verifications (Brown Field feasibility)`, `M&A special topics` | `M&A` (Strategic investment, Minority investment, and Internal venture (CVC) get only some of the merger control filing items in `M&A special topics`) |
| `Partnership check`, `Pre-signing deal structure check` | `JV (joint venture)`, `Partnership`, `Minority investment` (Strategic investment and Internal venture (CVC) get only some of the foreign investment review items in `Pre-signing deal structure check`) |
| R&BD technical checklist | `R&BD (joint research)` |

## Steps

1. In the stage strip, click `9 Due diligence & validation` (`/projects/{id}/dd`). The question is "Is it true? What are the risks?"
2. Read the `DD target` and `Three-stage review` rows. If the `Verdicts complete · 0 required not met` badge appears, the verdict-side requirement is met.
3. If the detailed track `Scope summary — <route name>` card appears, read it. It counts separately `Verdicts X / Y`, `Required not met n`, `Excluded by track rule n`, and the verdicts on additional checklists. A project that started before the new scope rules existed may show a `Switch-to-new-work-scope preview` button. Click it, write the `Transition reason (required)`, and switch with `Transition record`. All existing verdicts are preserved. This switch is optional and made by a person.
4. If needed, use the `Generate industry-tailored proposals` button to get proposed industry-tailored items. Proposals accumulate in `Industry-tailored proposals (proposed)` and enter the checklist only when a person approves them.
5. Open the tabs one at a time and rule on the items. Each item row has `Required`/`Optional`, the current verdict, and a verdict-recording button. You can filter the view with `All`, `Only judgement-pending`, and `Only not-met`.
6. On each item, click one of `Met`, `Not met`, or `N/A`. If you choose `N/A` on an item whose applicability is set by a detailed track rule, a dialog asks you to write the `Reason (required)`, and the reason is kept in the audit record.
7. If a required item is `Not met` but you must move on, click `Waiver request and link` on that row to request a waiver. Approval is made by a holder of committee reviewer permission who isn't the requester, and the period is at most 90 days. Only an approved waiver with a recorded reason and expiry takes effect. You can see approval status in the `WAIVER management (S9 DD-WAIVER-REVIEW)` section. A new request is `+ Request waiver`.
8. Record facts learned during DD in `Findings (dd_finding)`. A finding that affects value must be linked to an assumption key or a value-impact figure, not left as narrative only.
9. Follow the section [Six mandatory M&A verifications](#six-mandatory-m-a-verifications) below to complete the mandatory verifications for `M&A`.
10. Click `Decision record (human)` in the body to go to the `Decision-making — approval record` card. The button at the top right of the header is a `Next: … →` navigation button, not a recording button. Read `DD current decision`, and if you need a draft rationale, click `Generate AI brief`.
11. In `Decision`, choose one of `GO`, `HOLD`, or `KILL`, write the `Evidence *`, and click `Decision`. GO requires per-item acknowledgement reasons and a reason when it differs from the AI recommendation (see `What to check before recording a decision` in [33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md)). The `Decision history` is append-only.

## Review status badges next to items

A small badge appears next to checklist items. It is a reference marker and doesn't block verdicts or gates.

| Badge | Meaning |
|---|---|
| `Draft AI Status` | The item wording was written by AI and hasn't been reviewed by a lawyer. It is not confirmed |
| `Counsel Reviewed Status (name)` | A legal owner has reviewed it. Not yet finally confirmed |
| `Confirmed Status (name)` | The wording is confirmed |

For items tied to laws and regulations, if the badge isn't `Confirmed Status`, check the source text and the owner's opinion separately.

## Six mandatory M&A verifications

For `M&A`, item `bf-01` asks whether you performed and recorded all six verifications below. If even one is missing, you can't move on with a waiver (a non-waivable item). `bf-01` is calculated automatically from the records of the six verifications, so clicking `Met` by hand has no effect and shows `This checklist item is derived from verification records, so you can't set it directly.` If you record GO for `DD`, the entity review, or the group review before all six are recorded, it is rejected with `Required M&A verifications are not recorded, so GO can't be recorded`, and the names of the missing verifications are listed. HOLD and KILL can be recorded at any time. The recording order is set as follows.

| Order | Verification | Where to record it on screen |
|---|---|---|
| 1 | Antitrust: relevant market, HHI, ban on implementing a merger control filing early (gun-jumping) | `ma-01`–`ma-03` in the `M&A special topics` tab |
| 2 | Customer retention: change-of-control clauses in customer and supplier contracts and churn risk | The `Customer concentration and change of control (CoC)` card in the `DD investigation tools` panel of the `Due-diligence workspace`, `ma-07` and `ma-08` |
| 3 | Incentive: clawback risk on transfer or restructuring | `ma-09` |
| 4 | HR integration: executive compensation and pay parity for employees (upward bias) | The `Executive compensation and pay parity` card in the `DD investigation tools` panel of the `Due-diligence workspace`, `ma-04`–`ma-06` |
| 5 | Regional labor review | The `bf-01` verdict in the `M&A six verifications` tab |
| 6 | Certification transferability: last, confirmed against the certification body's own rules | `ma-12`, `bf-03` |

> [!NOTE]
> The first (antitrust) and last (certification transferability) positions in the order are fixed by rule. Treat the middle four in this table as the recommended order. Don't rule on certification transferability by assumption. Confirm it only from the certification body's rule text.

### Merger control filing and foreign investment review

- `ma-01`–`ma-03` cover the relevant market and HHI, the merger control filing requirements in every jurisdiction, and the check on the ban on early implementation.
- Foreign investment review is handled in `min-05` of `Pre-signing deal structure check`.
- For `Strategic investment`, `Minority investment`, and `Internal venture (CVC)`, these items are attached separately so that buying only equity doesn't skip filing or review requirements.

![Customer CoC screen](images/bf-04-customer-coc.png)
*Caption: The `Customer concentration and change of control (CoC)` screen in a demo project (opened from the `DD investigation tools` card in the `Due-diligence workspace`). In `Register contract CoC`, fill in `Counterparty *`, `Direction`, `Has CoC clause`, `Concentration (%)`, and `Estimated exit loss (×100M KRW)`, then click `Register`. Concentration of 30% or more is flagged automatically.*

![Executive compensation and pay parity screen](images/bf-05-comp-parity.png)
*Caption: The `Executive compensation and pay parity` screen in a demo project (opened from the `DD investigation tools` card). Look at `Executive compensation packages` and `Pay parity (job-family aggregates)`. Aggregates of fewer than 5 people are masked, so no individual is exposed.*

![Expert interviews and channel checks screen](images/bf-06-interviews.png)
*Caption: The `Expert interviews and channel checks` screen in a demo project (opened from the `DD investigation tools` card). In `Interview log`, fill in `Interviewee *`, `Topic *`, `Response summary *`, and `Evidence *`, then click `Record`.*

## Check the result

- The `Verdicts complete · 0 required not met` badge appears, and the `Could not verify` count in `Three-stage review` goes down.
- When you record the gate, `DD current decision` and `Decision history` are updated.
- Even if an item badge stays at `Draft AI Status`, the gate isn't blocked, but the count remains in the `Areas we could not verify` notice. You read this count again in the S11 IC materials.

## Common mistakes

- Trying to record the gate with one of the six mandatory verifications missing. There is no waiver path.
- Reading the `Draft AI Status` badge as "review complete." It means the opposite.
- Thinking you must fill in DD for every optional candidate. Only the selected target is required.
- Clicking `N/A` without a reason. Items under detailed track rules require a reason, and it is kept in the audit record.
- Marking certification transferability `Met` based only on the target company's explanation or practice.
- Leaving findings as narrative only. If there is a value impact, link it to an assumption key or a value-impact figure.

## Known discrepancies

- The tab name `M&A six verifications (Brown Field feasibility)` differs slightly from the checklist name `M&A six-verification checklist`, and `Partnership check` differs from the agreed name `Partnership`.
- The executive compensation and pay parity screen says "Compensation policy decisions are handed off to the PMI screen," but the PMI screen has no compensation policy input (see [56-brownfield-s12-integration-pmi](56-brownfield-s12-integration-pmi.md)).
- The demo capture shows the `Commercial DD` tab, so the order of the six verifications isn't visible at a glance.

## Check yourself

In `9 Due diligence & validation` of the demo Brown Field project, find and read the `DD target` name, `DD current decision`, and the wording of item `bf-01` in the `M&A six verifications (Brown Field feasibility)` tab. Don't click any buttons.

## Key takeaways

- S9 is the stage that confirms the facts and risks of the selected target with the checklist. The completion marker is `Verdicts complete · 0 required not met`.
- The checklist scope follows the `Route` you chose in S4, and the required scope is only the target selected in S8.
- `M&A` requires recording all six mandatory verifications (antitrust, customer retention, incentive, HR integration, regional labor, certification transferability), and there is no waiver path.
- Item badges (`Draft AI Status` and so on) are reference markers and don't block the gate.
- DD results go into S10's Investing entity and financing structure and into the S11 `DD summary`.

Previous: [52-brownfield-s8-feasibility-analysis](52-brownfield-s8-feasibility-analysis.md) | Next: [54-brownfield-s10-deal-structure](54-brownfield-s10-deal-structure.md)
