---
id: Home
lang: en
counterpart: Home
doc_type: explanation
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 7b1af8c4931f8534a8937f987a6d1adefea0c737c6b5bf667c179c99ab29b4e0
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# New business review user guide

**Purpose:** Explains what to click and where on the screen, in the order of the user journey. The content of policies and procedures is defined by `procedures/*.yaml`; this guide covers only "where to click to do it." The existing role-based explanations are in the [Business manual](../../manuals/business-manual.md), the [Admin manual](../../manuals/admin-manual.md), and the [Operations manual](../../manuals/operations-manual.md).

> [!NOTE]
> This system is a decision-support tool. Only people record gate approvals, investment decisions, and entry-mode (track) decisions. AI only creates drafts and proposals. All screenshots in this guide were taken with **demo data**. The names and numbers differ from your screen.

## Journey overview

The common stages S1–S4 come first, the path splits at S4, and the two paths rejoin at S8 and continue together through S12.

<svg viewBox="0 0 908 150" width="100%" role="img" xmlns="http://www.w3.org/2000/svg">
  <title>Journey map: the paths split at S4 and rejoin at S8</title>
  <defs>
    <marker id="wiki-ah" markerWidth="7" markerHeight="7" refX="5.5" refY="3" orient="auto">
      <path d="M0,0 L6,3 L0,6 z" fill="var(--border)"></path>
    </marker>
  </defs>
  <text x="64" y="31" text-anchor="end" font-size="12" fill="var(--muted-fg)">Common</text>
  <text x="64" y="73" text-anchor="end" font-size="12" fill="var(--muted-fg)">Green Field</text>
  <text x="64" y="117" text-anchor="end" font-size="12" fill="var(--muted-fg)">Brown Field</text>
  <rect x="72" y="14" width="54" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="99" y="31.5" text-anchor="middle" font-size="13" fill="var(--fg)">S1</text>
  <line x1="126" y1="27" x2="142" y2="27" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="148" y="14" width="54" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="175" y="31.5" text-anchor="middle" font-size="13" fill="var(--fg)">S2</text>
  <line x1="202" y1="27" x2="218" y2="27" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="224" y="14" width="54" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="251" y="31.5" text-anchor="middle" font-size="13" fill="var(--fg)">S3</text>
  <line x1="278" y1="27" x2="294" y2="27" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="287" cy="27" r="3.5" fill="var(--primary)"></circle>
  <rect x="300" y="14" width="54" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="327" y="31.5" text-anchor="middle" font-size="13" fill="var(--fg)">S4</text>
  <line x1="354" y1="27" x2="368" y2="27" stroke="var(--border)" stroke-width="1.2"></line>
  <line x1="368" y1="27" x2="368" y2="113" stroke="var(--border)" stroke-width="1.2"></line>
  <line x1="368" y1="69" x2="381" y2="69" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="375" cy="69" r="3" fill="var(--primary)"></circle>
  <line x1="368" y1="113" x2="381" y2="113" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="375" cy="113" r="3" fill="var(--primary)"></circle>
  <rect x="386" y="56" width="54" height="26" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="413" y="73.5" text-anchor="middle" font-size="13" fill="var(--fg)">S5</text>
  <line x1="440" y1="69" x2="556" y2="69" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <text x="501" y="52" text-anchor="middle" font-size="12" fill="var(--muted-fg)">S6 and S7 skipped</text>
  <rect x="562" y="56" width="54" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="589" y="73.5" text-anchor="middle" font-size="13" fill="var(--fg)">S8</text>
  <rect x="386" y="100" width="54" height="26" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="413" y="117.5" text-anchor="middle" font-size="13" fill="var(--fg)">S6</text>
  <line x1="440" y1="113" x2="452" y2="113" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="458" y="100" width="54" height="26" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="485" y="117.5" text-anchor="middle" font-size="13" fill="var(--fg)">S7</text>
  <line x1="512" y1="113" x2="556" y2="113" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="537" cy="113" r="3" fill="var(--primary)"></circle>
  <rect x="562" y="100" width="54" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="589" y="117.5" text-anchor="middle" font-size="13" fill="var(--fg)">S8</text>
  <line x1="616" y1="69" x2="632" y2="69" stroke="var(--border)" stroke-width="1.2"></line>
  <line x1="616" y1="113" x2="632" y2="113" stroke="var(--border)" stroke-width="1.2"></line>
  <line x1="632" y1="69" x2="632" y2="113" stroke="var(--border)" stroke-width="1.2"></line>
  <line x1="632" y1="91" x2="644" y2="91" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="639" cy="91" r="3" fill="var(--primary)"></circle>
  <rect x="650" y="78" width="48" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="674" y="95.5" text-anchor="middle" font-size="13" fill="var(--fg)">S9</text>
  <line x1="698" y1="91" x2="710" y2="91" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="704" cy="91" r="3" fill="var(--primary)"></circle>
  <rect x="716" y="78" width="48" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="740" y="95.5" text-anchor="middle" font-size="13" fill="var(--fg)">S10</text>
  <line x1="764" y1="91" x2="776" y2="91" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="782" y="78" width="48" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="806" y="95.5" text-anchor="middle" font-size="13" fill="var(--fg)">S11</text>
  <line x1="830" y1="91" x2="848" y2="91" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="839" cy="87" r="2.6" fill="var(--primary)"></circle>
  <circle cx="839" cy="95" r="2.6" fill="var(--primary)"></circle>
  <rect x="854" y="78" width="48" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="878" y="95.5" text-anchor="middle" font-size="13" fill="var(--fg)">S12</text>
  <text x="72" y="146" font-size="12" fill="var(--muted-fg)">Small circle: where a gate is recorded (Screening · Pre-FS · Target Screening · FS · DD · Entity and Group)</text>
</svg>

## If you are new

| Situation | Page to read |
|---|---|
| 15 minutes from logging in to reading the demo deal | [01-getting-started](01-getting-started.md) |
| Reading order for your role (analyst, project lead, Investment Committee member, viewer, operator) | [04-role-quickstart](04-role-quickstart.md) |
| If you get stuck | [81-troubleshooting](81-troubleshooting.md), [80-faq](80-faq.md) |

## Green Field and Brown Field at a glance

The two paths split at S4 and rejoin at S8.

| | Green Field (self entry) | Brown Field (combined entry) |
|---|---|---|
| Meaning | Enter by building something new with our own capabilities | Enter by combining with an existing company or assets |
| Path | S1–S4 → **S5** → S8–S12 | S1–S4 → **S6–S7** → S8–S12 |
| What you record in S4 | `Track` as Greenfield (`Route` is optional) | `Track` as Brownfield, plus `Route` (M&A, JV, and so on; required) |
| Stages not used | S6, S7 | S5 |
| What you do in S5–S7 | Capability gaps, sites, permits and licenses, incentives | Candidate pool criteria, a long list (`Full candidate list`), a short list (`Final Candidate List`), target selection |
| S8 feasibility | One target (single scope) | Per-target analysis, with a person selecting the target |
| S9 due diligence | Project-based, with no designated company | Based on the selected target, plus the M&A six validations and special topics |
| S10 investment structure | `Established entity form`, execution baseline, phased investment execution | `Investing entity`, deal structure, `Debt & borrowing` |
| After S11 Investment Committee | Establishment execution, five steps | PMI kickoff (closing) |
| S12 post-investment management | Variance vs execution baseline | PMI (key talent, synergy certification) |
| Journey guide | [10-greenfield-journey](10-greenfield-journey.md) | [11-brownfield-journey](11-brownfield-journey.md) |
| From start to finish | [90-walkthrough-checklist-greenfield](90-walkthrough-checklist-greenfield.md) | [91-walkthrough-checklist-brownfield](91-walkthrough-checklist-brownfield.md) |

Brown Field does not simply mean a merger and acquisition (M&A). The on-screen notice also says "Brownfield ≠ M&A," and you choose the route type separately: M&A, JV, strategic investment, and so on.

## Find pages in journey order

### 0. Getting started and learning the screens

- [01-getting-started](01-getting-started.md), [02-roles-and-permissions](02-roles-and-permissions.md), [03-glossary-links](03-glossary-links.md), [04-role-quickstart](04-role-quickstart.md)
- [12-common-screen-tour](12-common-screen-tour.md): board, decision inbox, linked apps, glossary

### 1. Common stages (S1–S4)

| Stage | What you do | Guide page |
|---|---|---|
| S1 Market analysis | Where is the opportunity? | [20-common-s1-market-analysis](20-common-s1-market-analysis.md) |
| S2 Opportunity discovery | What should we do? | [21-common-s2-opportunity-discovery](21-common-s2-opportunity-discovery.md) |
| S3 Synergy and strategic fit | Should we do it? | [22-common-s3-synergy-strategic-fit](22-common-s3-synergy-strategic-fit.md) |
| S4 Entry-mode decision | How do we enter? (the fork) | [23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md) |

### 2. Green Field

[10-greenfield-journey](10-greenfield-journey.md) → [40 S5 Self entry](40-greenfield-s5-own-entry.md) → [41 S8 Feasibility analysis](41-greenfield-s8-feasibility-analysis.md) → [42 S9 Due diligence](42-greenfield-s9-dd.md) → [43 S10 Execution baseline](43-greenfield-s10-execution-baseline.md) → [44 S11 Establishment execution](44-greenfield-s11-establishment-execution.md) → [45 S12 Post-investment management](45-greenfield-s12-post-management.md)

### 3. Brown Field

[11-brownfield-journey](11-brownfield-journey.md) → [50 S6 Target candidate discovery](50-brownfield-s6-target-sourcing.md) → [51 S7 Target selection](51-brownfield-s7-target-selection.md) → [52 S8 Feasibility analysis](52-brownfield-s8-feasibility-analysis.md) → [53 S9 Due diligence](53-brownfield-s9-dd.md) → [54 S10 Deal structure](54-brownfield-s10-deal-structure.md) → [55 S11 Closing](55-brownfield-s11-closing.md) → [56 S12 Integration PMI](56-brownfield-s12-integration-pmi.md)

### 4. Stages where the two paths rejoin (common S8–S12)

| Stage | Common overview page |
|---|---|
| S8 Feasibility analysis | [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md) |
| S9 Due diligence | [31-common-s9-dd](31-common-s9-dd.md) |
| S10 Investment structure design | [32-common-s10-pre-ic](32-common-s10-pre-ic.md) |
| S11 Investment Committee and execution | [33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md) |
| S12 Post-investment management | [34-common-s12-post-management](34-common-s12-post-management.md) |

### 5. Project support screens and operations

- [60-project-screen-guide](60-project-screen-guide.md): charter, WACC, financial analysis, timeline, risk heatmap, value chain linkage, backtest, reports, agent run history, external safe sharing
- [70-admin-screen-guide](70-admin-screen-guide.md): operator console

### 6. Help and records

- [80-faq](80-faq.md), [81-troubleshooting](81-troubleshooting.md), [82-change-history](82-change-history.md)

## Start with my role

| I am | Where to look first |
|---|---|
| Analyst (project member) | [20](20-common-s1-market-analysis.md), [21](21-common-s2-opportunity-discovery.md), [22](22-common-s3-synergy-strategic-fit.md), then [31](31-common-s9-dd.md) |
| Project lead | [23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md), then the journey for my track |
| Investment Committee member | [02-roles-and-permissions](02-roles-and-permissions.md), [33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md) |
| Viewer | [01-getting-started](01-getting-started.md), [34-common-s12-post-management](34-common-s12-post-management.md) |
| Operator (administrator) | [70-admin-screen-guide](70-admin-screen-guide.md), [Admin manual](../../manuals/admin-manual.md) |

## Practice with training scenarios

Apply training scenarios on the dedicated training instance to practice the real flow.

- [95-training-getting-started](95-training-getting-started.md)
- [96-training-practice-brownfield](96-training-practice-brownfield.md)
- [97-training-practice-greenfield](97-training-practice-greenfield.md)
- [98-training-exceptions](98-training-exceptions.md)
- [99-training-setup](99-training-setup.md)

## Key takeaways

- This guide covers only "where to click to do it"; the source of truth for policies and procedures is `procedures/*.yaml`.
- The two paths split at S4 and rejoin at S8.
- Only people record gate approvals, investment decisions, and entry-mode decisions; AI only creates drafts and proposals.
- A GO is recorded only after you read `State of this gate` and write a reason for each item, and an Entity or Group GO takes effect only after a reviewer other than the person who recorded it gives a second review ([33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md)).
- If you get stuck, see [81-troubleshooting](81-troubleshooting.md) and [80-faq](80-faq.md).

Next: [01-getting-started](01-getting-started.md)
