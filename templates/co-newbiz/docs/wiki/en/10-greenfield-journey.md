---
id: 10-greenfield-journey
lang: en
counterpart: 10-greenfield-journey
doc_type: explanation
tracks:
- greenfield
personas:
- P2
- P1
source_verified_on: '2026-10-13'
verified_on: '2026-12-22'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 8485dfc2ca7d09e115b17bd307255d65a4a012e94bc38f304933313115a9c9a9
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Green Field journey (entering on our own)

**Purpose:** See at a glance the path an opportunity takes from S1 to S12 when we build it from scratch with our own capabilities.

**Who and when:** Project leads and analysts.

**Prerequisites:** None. This page is a reading guide, not a working screen.

> [!NOTE]
> **Green Field only:** This page covers the Green Field journey. For Brown Field (combining with an existing company or asset), see [Brown Field journey](11-brownfield-journey.md). The Brown Field step-by-step guides run from [Brown Field S6 target candidate discovery](50-brownfield-s6-target-sourcing.md) to [Brown Field S12 integration PMI](56-brownfield-s12-integration-pmi.md).

> [!NOTE]
> The screen captures on this page were taken with practice demo data. Opportunity names, numbers, and owner names may differ from your data.

## Journey overview

<svg viewBox="0 0 860 90" width="100%" role="img" xmlns="http://www.w3.org/2000/svg">
  <title>Green Field journey: S6 and S7 are skipped, and the path goes straight from S5 to S8</title>
  <defs>
    <marker id="wiki-ah" markerWidth="7" markerHeight="7" refX="5.5" refY="3" orient="auto">
      <path d="M0,0 L6,3 L0,6 z" fill="var(--border)"></path>
    </marker>
  </defs>
  <rect x="16" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="45" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S1</text>
  <line x1="76" y1="33" x2="84" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="86" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="115" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S2</text>
  <line x1="146" y1="33" x2="154" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="156" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="185" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S3</text>
  <line x1="216" y1="33" x2="224" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="220" cy="33" r="3" fill="var(--primary)"></circle>
  <rect x="226" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="255" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S4</text>
  <line x1="286" y1="33" x2="294" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="290" cy="33" r="3" fill="var(--primary)"></circle>
  <rect x="296" y="20" width="58" height="26" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="325" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S5</text>
  <path d="M 354,26 Q 430,4 506,26" fill="none" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></path>
  <rect x="366" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)" stroke-dasharray="4 3"></rect>
  <text x="395" y="37.5" text-anchor="middle" font-size="13" fill="var(--muted-fg)">S6</text>
  <rect x="436" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)" stroke-dasharray="4 3"></rect>
  <text x="465" y="37.5" text-anchor="middle" font-size="13" fill="var(--muted-fg)">S7</text>
  <rect x="506" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="535" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S8</text>
  <line x1="566" y1="33" x2="574" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="570" cy="33" r="3" fill="var(--primary)"></circle>
  <rect x="576" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="605" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S9</text>
  <line x1="636" y1="33" x2="644" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="640" cy="33" r="3" fill="var(--primary)"></circle>
  <rect x="646" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="675" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S10</text>
  <line x1="706" y1="33" x2="714" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="716" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="745" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S11</text>
  <line x1="776" y1="33" x2="784" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="780" cy="29.5" r="2.6" fill="var(--primary)"></circle>
  <circle cx="780" cy="36.5" r="2.6" fill="var(--primary)"></circle>
  <rect x="786" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="815" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S12</text>
  <text x="16" y="82" font-size="12" fill="var(--muted-fg)">Small circle: gate (Screening · Pre-FS · FS · DD · Entity and Group) · dashed box: Brown Field-only stages S6·S7 (skipped)</text>
</svg>

Gate names are written exactly as they appear on screen (`Screening`, `Pre-FS`, `FS`, `DD`). At S11, the Entity Investment Committee and the Group Investment Committee convene in turn.

![Project stages strip for a Green Field opportunity](images/gf-05-process.png)
*`Project stages` for a Green Field project. The S6 and S7 rows are marked `Not applicable`. Demo project `DEMO-GF`.*

## Stages at a glance

| Stage | Used? | What you do | Gate opened at the end | Guide |
|---|---|---|---|---|
| S1 Market analysis | Yes (common) | Examine market size and structure | `Screening` | [S1 market analysis (common)](20-common-s1-market-analysis.md) |
| S2 Opportunity discovery | Yes (common) | Turn signals into scored opportunities | `Screening` | [S2 opportunity discovery (common)](21-common-s2-opportunity-discovery.md) |
| S3 Synergy and strategic fit | Yes (common) | Check fit with us and which capabilities are needed | `Screening` | [S3 synergy and strategic fit (common)](22-common-s3-synergy-strategic-fit.md) |
| S4 Entry mode decision | Yes (fork) | Choose `Greenfield` as the `Track` and record the sub-route | `Pre-FS` | [S4 entry mode decision (common)](23-common-s4-entry-route-decision.md) |
| S5 Own-capability entry | Yes (Green Field only) | Capability gaps, entry strategy, investment review requirements | `Pre-FS` | [Green Field S5 own-capability entry](40-greenfield-s5-own-entry.md) |
| S6 Target candidate discovery | Skipped | Brown Field only | None | |
| S7 Target selection | Skipped | Brown Field only | None | |
| S8 Business case analysis | Yes (single scope) | Single-target business case and Weighted Average Cost of Capital | `FS` | [Green Field S8 business case analysis](41-greenfield-s8-feasibility-analysis.md), common explanation [S8 business case analysis (common)](30-common-s8-feasibility-analysis.md) |
| S9 Due diligence and verification | Yes | Judge the Green Field due-diligence checklist | `DD` | [Green Field S9 due diligence](42-greenfield-s9-dd.md), common explanation [S9 due diligence (common)](31-common-s9-dd.md) |
| S10 Investment structure design | Yes | Established entity form, four-axis review, financing, tranche-based investment release | None | [Green Field S10 execution baseline](43-greenfield-s10-execution-baseline.md), common explanation [S10 before investment committee (common)](32-common-s10-pre-ic.md) |
| S11 Investment review and execution | Yes | IC materials, Entity and Group committee review, five establishment-execution steps, execution baseline | `Entity Investment Committee`, `Group Investment Committee` | [Green Field S11 establishment execution](44-greenfield-s11-establishment-execution.md), common explanation [S11 investment committee and execution (common)](33-common-s11-ic-and-execution.md) |
| S12 Post-investment management | Yes | Quarterly review, transition decision, variance against the execution baseline | None | [Green Field S12 post-management](45-greenfield-s12-post-management.md), common explanation [S12 post-management (common)](34-common-s12-post-management.md) |

The "Gate opened at the end" column in this table is the per-stage gate recorded in `process/flow.spec.yaml`. The process specification does not record how long each stage takes. Durations differ by opportunity, so this guide makes no promises about them. Plan only on the ordering: a stage opens once the previous stage is complete (see the section "Dependencies between stages" below).

> [!NOTE]
> **S10 gate:** S10 does not open a gate. You move on to S11 once the four-axis review and the financing terms are complete (see the section "Dependencies between stages" below).

## The path splits at S4

When you choose `Greenfield — enter on our own capabilities` for `Track *` on the S4 `Decision` tab, the rest of the path is this page's journey. The `Route (optional)` field is the Green Field sub-route. That sub-route later changes the S9, S10, and S12 screens.

| `Route (optional)` choice | Meaning | Later effect |
|---|---|---|
| (left blank, `Select...`) | Build on a new site. Reads on screen as `New-site establishment (no sub-track)` | At S9, site stages such as the site-visit due diligence apply by default |
| `Existing business R&BD expansion` | Add research and development on top of a business you already run | At S9, the `Decide whether a site is required` check and the `Workforce and Organization Plan` tab appear |
| `Internal venture (CVC)` | Grow it as an internal venture | Same as above, plus an added `Entity establishment readiness` checklist |

For the detailed input order, see [S4 entry mode decision (common)](23-common-s4-entry-route-decision.md). A `Decision` is an immutable record: once recorded, you don't edit it. You record a new decision instead.

> [!NOTE]
> Recording a decision with the sub-route left blank is not blocked. Still, if the opportunity is an `Existing business R&BD expansion` or an `Internal venture (CVC)`, choose it at S4. When S9 opens later, this value sets the scope of the checklist.

## Skipped stages: S6 and S7

Green Field does not look for a target company, so it skips S6 `Target candidate discovery` and S7 `Target selection` and goes straight from S5 to S8. This is what you see on screen.

- In the number strip, 6 and 7 are struck through and marked `Not applicable`.
- In the `Project stages` list, the S6 and S7 rows are marked `Not applicable`, and the `Target selection` gate stays grayed out.
- The top tabs of S8 are `Overview`, `Business goals`, `Technical feasibility`, `Financial feasibility`, and `Decision`. There is no `Target comparison and selection` tab (because there is only one target).

![Opening the S6 address directly on a Green Field opportunity](images/gf-06-s6-not-applicable.png)
*If you open the S6 address directly on a Green Field opportunity, you don't get the Brown Field screen. You get the notice `This stage does not apply to Green Field` and a `Go to the next stage on the Green Field track: Own-capability entry` button. Demo opportunity.*

> [!NOTE]
> **Note:** The number strip shows S6 as `Not applicable`, and even if you type the address to open S6 directly, the Brown Field screen does not open. You only see the not-applicable-stage notice. Clicking the `Go to Own-capability entry` button on that screen takes you back to `5 Own-capability entry` in the number strip.

## Where people decide

AI only produces drafts and suggestions. Only people can record the items below.

| Where | What the person does | Who |
|---|---|---|
| S4 `Decision` tab | Decide the `Track` and `Route` (`Decision` button) | Project lead |
| S5 `Pre-FS` gate | Record a GO, HOLD, or KILL decision, then `Promote to project` | Project lead (gate approval is human) |
| S8 | `Adopt` the business case, confirm the Weighted Average Cost of Capital, decide the `FS` gate | Project lead; analysts go as far as proposing |
| S9 | Judge checklist items, `Check site requirement`, decide the `DD` gate | Analyst judges; the lead decides the gate |
| S10 | Record the investment structure hypothesis, approve tranche-based releases (requester and approver are two different people) | Analyst records; a separate person approves |
| S11 | Entity and Group Investment Committee decisions, mark establishment execution complete and reopen it, confirm the execution baseline | Committee decisions are human; the project lead confirms the baseline |
| S11 | Second review of the Entity and Group GO, resolve conditions | A committee reviewer other than the person who recorded the GO |
| S12 | Record the quarterly `Transition decision` | A person (the deciding body is the venture portfolio investment review) |

What you check when recording a GO (`State of this gate`, per-item reasons, and the reason when you differ from the AI recommendation) is the same at every gate. For details, see [S11 investment committee and execution (common)](33-common-s11-ic-and-execution.md). See also: [Roles and permissions](02-roles-and-permissions.md).

## Dependencies between stages

| Boundary | Condition to move on |
|---|---|
| End of S5 | The `Pre-FS` gate must be recorded as GO before you can click `Promote to project`. This is where the opportunity becomes a project and moves on to S8 |
| End of S8 | The `FS` gate. The business case must be `Adopted` |
| End of S9 | The `DD` gate. Every item on the applicable checklist must be judged, with zero unmet required items |
| End of S10 | The four-axis review is complete, and sources and uses in the financing match |
| End of S11 | Both investment committees record GO, the five establishment-execution steps are at 5/5 (for projects where they apply), and the project lead confirms the execution baseline |
| S12 | No gate; you record a review and a transition decision every quarter |

## Known discrepancies

- The number strip shows S6 and S7 as `Not applicable`, but opening them directly by address opens the Brown Field screen (see the note above).
- On the S4 screen of the Green Field opportunity in the practice data, `Recommended: Brownfield` appears. On real opportunities the recommendation may differ, and a recommendation is only ever a suggestion.

## Key takeaways

- Green Field goes straight from S5 to S8 and skips S6·S7.
- At S4 you record the `Track` as `Greenfield`, and the `Route (optional)` sub-route changes the screen scope of S9·S10·S12.
- Only people record gate decisions and the entry mode; AI produces only drafts and suggestions.
- A `Decision` is an immutable record.
- Guidance for the project screen's `Site`, `Permit`, `Incentives`, and regional-cooperation helper screens is still to be written.

Previous: [23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md) | Next: [40-greenfield-s5-own-entry](40-greenfield-s5-own-entry.md)
