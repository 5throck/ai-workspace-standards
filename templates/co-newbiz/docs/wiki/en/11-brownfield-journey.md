---
id: 11-brownfield-journey
lang: en
counterpart: 11-brownfield-journey
doc_type: explanation
tracks:
- brownfield
personas:
- P2
- P1
source_verified_on: '2026-11-22'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: c4e8336e7c256ed2ef4339b10a31d498f745b911f56dced6cc2b569f33cf2161
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Brown Field journey (combine with an existing company or assets)

**Purpose:** See at a glance the path a deal that enters by combining with an existing company or assets takes from S1 to S12, and where a person makes the decisions.

**Who and when:** Project leads and analysts. Read this after you choose `Brownfield` in S4.

**Prerequisites:** S1–S3 deliverables, and `lead` or `member` permission on the project.

> [!NOTE]
> **Brown Field only:** Only deals whose `Track` was recorded in S4 as `Brownfield — combine with an existing company or assets` follow this journey. For the journey of building something new, see [10-greenfield-journey](10-greenfield-journey.md). Brown Field does not simply mean M&A. You choose the `Route` separately from the seven options below.

> [!NOTE]
> The screenshots on this page were taken with fictional test data (demo). The company names and numbers you see on screen differ from your own data.

![Stage strip: for a Brown Field deal, 5 Greenfield entry appears as not applicable](images/s7-03-target-selection.png)
*Caption: The `7 Target selection` screen of the demo Brown Field deal. In the stage strip, `5 Greenfield entry` carries a `Not applicable` mark, and the current marker appears in only one place (in the figure, `7 Target selection`).*

## Journey overview

<svg viewBox="0 0 860 90" width="100%" role="img" xmlns="http://www.w3.org/2000/svg">
  <title>Brown Field journey: skip S5 and narrow down targets in S6 and S7</title>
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
  <path d="M 284,26 Q 325,6 366,26" fill="none" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></path>
  <circle cx="325" cy="16.5" r="3" fill="var(--primary)"></circle>
  <rect x="296" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)" stroke-dasharray="4 3"></rect>
  <text x="325" y="37.5" text-anchor="middle" font-size="13" fill="var(--muted-fg)">S5</text>
  <rect x="366" y="20" width="58" height="26" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="395" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S6</text>
  <line x1="426" y1="33" x2="434" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="436" y="20" width="58" height="26" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="465" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S7</text>
  <line x1="496" y1="33" x2="504" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="500" cy="33" r="3" fill="var(--primary)"></circle>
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
  <text x="16" y="82" font-size="12" fill="var(--muted-fg)">Small circle: gate (Screening · Pre-FS · Target Screening · FS · DD · Entity/Group) · dashed box: S5, a Green Field-only stage (skipped)</text>
</svg>

| Stage | Used? | One-line description | Guide |
|---|---|---|---|
| S1–S3 | Yes (common) | Market, opportunity, synergy and strategic fit | [20-common-s1-market-analysis](20-common-s1-market-analysis.md), [21-common-s2-opportunity-discovery](21-common-s2-opportunity-discovery.md), [22-common-s3-synergy-strategic-fit](22-common-s3-synergy-strategic-fit.md) |
| S4 Entry mode decision | Yes | You record the `Track` and `Route` here | [23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md) |
| S5 Greenfield entry | Skipped | Green Field only. Shown as `Not applicable` in the stage strip | None |
| S6 Target candidate discovery | Yes | Define the target market, fill the candidate list (`Full candidate list`), and have a person close the stage by recording `GO` at the `Pre-FS` gate | [50-brownfield-s6-target-sourcing](50-brownfield-s6-target-sourcing.md) |
| S7 Target selection | Yes | Opens after S6 ends with a `Pre-FS` GO. Finish candidate screening to build the Final Candidate List, then record the entry-form assessment and the `Target Screening` gate | [51-brownfield-s7-target-selection](51-brownfield-s7-target-selection.md) |
| S8 Business case analysis | Yes | Compare the business case of each target in the candidate set, and a person selects the target | [52-brownfield-s8-feasibility-analysis](52-brownfield-s8-feasibility-analysis.md) |
| S9 Due diligence and verification | Yes | A checklist matched to the deal form, plus the six mandatory M&A verifications | [53-brownfield-s9-dd](53-brownfield-s9-dd.md) |
| S10 Investment structure design | Yes | Investing entity, `Debt & borrowing`, joint venture terms | [54-brownfield-s10-deal-structure](54-brownfield-s10-deal-structure.md) |
| S11 Investment review and execution | Yes | Entity Investment Committee → Group Investment Committee, kickoff | [55-brownfield-s11-closing](55-brownfield-s11-closing.md) |
| S12 Post-investment management | Yes | Integration (PMI) and portfolio review | [56-brownfield-s12-integration-pmi](56-brownfield-s12-integration-pmi.md) |

The shared pages that cover both Green Field and Brown Field are [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md) through [34-common-s12-post-management](34-common-s12-post-management.md).

## Where paths diverge at S4

If you choose `Brownfield — combine with an existing company or assets` as the `Track` on the S4 `Decision` tab, you must also choose `Route * (Brownfield)`. This choice determines which checklist and scope apply in S9, so it is the weightiest choice after S4.

### The seven routes and when to choose each

| `Route` | Choose it when | What changes in S9 |
|---|---|---|
| `M&A` | You buy control of the target company and take it over | The full baseline scope. No items are excluded |
| `JV (joint venture)` | You set up a new joint venture company together with a partner | Items are read differently for a joint venture, some items are excluded, and a partner checklist is added |
| `Strategic investment` | You buy equity without control but aim for a business tie-up | Merger Control Filing and foreign investment review items are added |
| `Minority investment` | You acquire only a minority stake | The same filing and review items as above, plus a partner checklist, are added |
| `Partnership` | You cooperate by contract without equity | A partner checklist is added, and items that assume an equity acquisition are excluded or read differently (the biggest change of the seven) |
| `R&BD (joint research)` | You do joint research or secure technology, with a technology focus | A technology checklist is added |
| `Internal venture (CVC)` | You invest through your own company's venture investment arm | Merger Control Filing and foreign investment review items are added |

If you find it hard to choose, refer to the `Route recommendation` on the S4 screen. The recommendation is only a proposal, and the project lead makes the record.

> [!NOTE]
> Of the seven, only `M&A` uses the baseline scope as is. The other six have their scope adjusted in S9. For which items change and how, see [53-brownfield-s9-dd](53-brownfield-s9-dd.md).

## Why S5 is skipped

S5 is the stage that weighs capability gaps and sites, which you need when you build something new on your own. Brown Field combines with an existing company or assets, so it skips this stage and asks "Who will we combine with?" in S6.

> [!NOTE]
> What you see on screen: in the stage strip, `5 Greenfield entry` carries a `Not applicable` mark (see the figure above). It is not an empty stage; it is a stage that is not used.

## Where a person decides

AI only produces drafts and proposals. A person records all of the following.

| Decision point | Stage | Who records it |
|---|---|---|
| Entry mode decision (`Track` and `Route`) | S4 | Project lead |
| `Pre-FS` gate decision (GO, HOLD, or KILL that closes this stage) | S6 | Project lead (a person approves the gate) |
| Closing candidate screening (registering the Final Candidate List), adjusting the ranking, recording the entry-form assessment, and the `Target Screening` gate decision | S6–S7 | Analyst or higher (only a person can complete the review) |
| Promote to project (the conversion in which a deal becomes a Project) | S7 → S8 | Analyst or higher |
| Target selection (evidence must be recorded) | S8 | A person (leaves the evidence) |
| `fs` and `dd` gate decisions | S8, S9 | Reviewer |
| Entity Investment Committee and Group Investment Committee decisions | S11 | Committee members |
| PMI kickoff record | S11 | A person (an agent cannot record it) |

## What changes after S4

| Area | What changes |
|---|---|
| S6–S7 | You find and narrow down candidates, and a person records the target selection in S8 together with the evidence |
| S9 due diligence scope | The selected target is mandatory, and per-target due diligence is optional |
| Mandatory M&A verifications | All six mandatory verifications must be recorded. If even one is missing, there is no Waiver path, and the `DD`, Entity Investment Committee, and Group Investment Committee GOs are blocked |
| PMI in S11 and S12 | `PMI kickoff` and the `PMI` tab are used only for `M&A`, `JV (joint venture)`, and `Strategic investment`. They do not appear for the other `Route` values |
| Certification | Whether a certification is transferred on a change of control must be verified against the certifying body's rules, and assumptions are not allowed. If a key certification is not verified, the `Pre-FS` GO is blocked |

## Common mistakes

| Misconception | Correct reading |
|---|---|
| Reading Brown Field as the same thing as M&A | There are six more `Route` options |
| Looking for S6 and S7 on one screen | The two stages have separate screens. Select each stage in the stage strip to move, and S7 opens after S6 ends with a `Pre-FS` GO (see [50-brownfield-s6-target-sourcing](50-brownfield-s6-target-sourcing.md)) |
| Worrying that S5 is empty | It is a skipped stage |

## Known discrepancies

On the S6–S7 screens, English labels such as `Long List` remain in the input/output chips and the completion-criteria lines. This page records them as they appear on screen.

## Check yourself

In the stage strip of the `7 Target selection` screen of the demo Brown Field deal, check that `5 Greenfield entry` carries `Not applicable` and that the `Current` marker appears only on `7 Target selection`. Do not select any button.

## Key takeaways

- Brown Field skips S5, finds targets in S6 and closes that stage with a person's `Pre-FS` GO, narrows them down in S7, and has a person select the target in S8.
- In S4 you must choose a `Route` along with the `Track`. Brown Field does not simply mean M&A.
- Only `M&A` uses the baseline due diligence scope as is, and the six mandatory M&A verifications have no Waiver path.
- Only a person records the entry-route decision, target selection, gates, the two investment committee decisions, and the PMI kickoff.

Previous: [23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md) | Next: [50-brownfield-s6-target-sourcing](50-brownfield-s6-target-sourcing.md)
