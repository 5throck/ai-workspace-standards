---
id: 02-roles-and-permissions
lang: en
counterpart: 02-roles-and-permissions
doc_type: reference
tracks:
- greenfield
- brownfield
personas:
- P1
- P2
- P3
- P4
- P5
source_verified_on: '2026-10-13'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 0879d0018f0fc97c965fb1cfbb51f44e0f6d9e9465b37dfcc380c5bfdb2c19a5
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Roles and permissions

**Purpose:** See at a glance who can do what, and which actions only a person can take.

> [!NOTE]
> All screenshots in this guide use demo data. The names and numbers differ from what you see on your screen.

## Roles

| Role | What they do | What they cannot do |
|---|---|---|
| `admin` (administrator) | Manage users, reference data, data sources, schedules, and system mode | Does not record decisions inside a Project on anyone's behalf |
| Project `lead` (project lead) | Owns the deal; decides the entry route, selects targets, confirms the baseline, submits to the Stage Gate | None |
| Project `member` (analyst) | Enters analysis, requests AI drafts, records due diligence results | For decisions only a person can make, proposes only |
| `viewer` (read-only user) | Reads status and reports | All write actions |
| Committee reviewer permission (`Entity Investment Committee reviewer`, `Group Investment Committee reviewer`) | Gives the second review of entity and group GO decisions recorded by someone else, resolves conditions, approves Waivers; Group Investment Committee reviewers also issue Kill Criteria exceptions | Confirming a GO they recorded themselves. An administrator grants this permission separately on top of a role, and it does not grant access to materials |

AI agents have no accounts of their own. An agent inherits the permissions of the person who invokes it, so an agent cannot see a Project that the person cannot see.

## What only a person can do

| Action | Where | What you see on screen |
|---|---|---|
| Decide the entry route (track and route) | The `Decision` button on the S4 `Decision` tab | "Route proposal (confirmed by a person)" |
| Select a target (Brown Field) | S7 | To be written (sections 2/3) |
| Approve a Stage Gate and make an investment decision | The decision-recording box at each stage, and the investment review (S11) | The `Decision` button. [33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md) |
| Second review of an entity or group GO | `Second review of this GO` below the S11 decision record | Must be a different person from the one who recorded the GO, with committee reviewer permission |
| Complete and reopen a stage | The complete/reopen controls on the stage screen | To be written (sections 2/3) |
| Confirm the Weighted Average Cost of Capital (WACC) | The Project WACC screen | Until confirmed it stays a `Provisional discount rate` and the `FS` GO is blocked. [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md) |
| Approve a Waiver | S9 Waiver management | Must be a different person from the requester, with committee reviewer permission; maximum period 90 days |

Everything the AI produces is a **proposal**. The on-screen text says so as well: "A person records the final decision."

## How to read review results: three zones

The `Three-stage review` on each stage screen runs in this order: "AI first pass (deterministic checks) → AI second pass (cross-review from another area) → person's final call". The results are split into three zones.

| Zone | Meaning |
|---|---|
| `Verified` | What the AI confirmed, with evidence |
| `Could not verify` | What the AI could not confirm. Do not read silence as approval |
| `Judgement needed` | What a person must decide |

The screen states that "Review results are not an approval or pass mark." Regulations, Stage Gate approvals, investment decisions, and the security and privacy model cannot pass on AI review alone.

## Common mistakes

| Misreading | Correct reading |
|---|---|
| Treating it as an error when `Save` does not work with a viewer account | It is a permissions issue |
| Mistaking an AI recommendation (such as `Recommendation: Brownfield`) for a decision | A recommendation is a proposal |

Previous: [01-getting-started](01-getting-started.md) | Next: [03-glossary-links](03-glossary-links.md)
