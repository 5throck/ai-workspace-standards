# agents/

Agent definition files for the co-newbiz new-business-review team. The canonical roster
(counts, domains, tier assignments) is [`AGENTS.md`](../AGENTS.md) — this README explains
the structure and the dispatch model; it deliberately does not duplicate the roster.

## File structure

Every agent file follows the canonical body standard (9 sections, or one fewer when Legal Basis is omitted), defined by the agent and context SSOT upgrade design of the source repository,
in order:

1. **Legal Basis** — conditional: present only for agents whose work rests on concrete statutes, regulations, or permit/certification regimes (DEC-20261026-01; currently antitrust-agent, certification-agent, legal-counsel, region-lead, ip-agent, hr-integration-agent, incentive-agent, compliance-officer). It ends with a **Boundary** paragraph naming sibling-agent ownership. All other agents omit the section and carry the **Boundary** paragraph at the end of Role
2. **Role**
3. **Responsibilities** — bold-labeled bullets tied to flow.spec activities / procedure steps
4. **Protocols** — four fixed H3 subsections: `⚠️ PM-ONLY INVOCATION` (verbatim 3-step refusal script, identical in every file), `Dispatch Protocol` (Can Lead Stages / Can Support In / Auto-Dispatch To / Requires Prior Output From / Tier / Communication Style), `Output Format`, `Output Destination` (SSOT blockquote pointing to the stage outputs declared in `process/flow.spec.yaml` and `docs/co-newbiz.context.md`)
5. **Constraints** — Do-NOT bullets with the correct redirect
6. **Meeting Participation** — Voice & Stance / In every turn you MUST / You do NOT
7. **Engagement Context** — stage entry/exit, re-engagement triggers, true engagement mode
8. **Deliverable Standards**
9. **Special Instructions**

Frontmatter contract: the identity keys (`name`, `formal_name`, `status`, `domain`, `tier` across the four platforms, the `lifecycle` block; the platform-neutral SSOT carries `tier` only — no `model` field) plus the rewrite additions — `role` (one line), `color`, `description` enriched with "Use when:" dispatch triggers, `examples`, `phases`, `handoff_to` / `handoff_from` (existing non-deprecated agent names only; the human roles of `procedures/_human-roles.yaml` are forbidden targets), and `required_skills`. Length bands: domain leads 170–200 lines, specialists 140–170 lines.

Register every agent in `AGENTS.md` and verify with `bun run agent:verify`.

## Agent classes (readiness audit 2026-08-23; expanded 2026-09-04)

45 agents — four classes plus six outside them (`pm`, the coordinator itself, and the five remaining `_shared` agents — `i18n-specialist`, `automation-engineer`, `contract-gate-engineer`, `design-system-lead`, `public-data-analyst`); the classes, not the individual names, are the stable contract:

| Class | Count | Dispatch behavior |
|---|---|---|
| Domain leads | 4 | Design/review owners under the New Business Review Lead (functional `process-governance-manager`, technical `platform-lead`, industry `industry-lead`, region `region-lead`). Leads other than PGM are **not dispatched as procedure steps by design** — industry/region input enters via `industry-profiles/` / `region-profiles/` and lead consultation. (`process-governance-manager` IS dispatched — ×16 steps; `region-lead` ×2 — the EU override and `brownfield-dd` labor-review step 6.5, ADR-0185 1.1b) |
| Deal-review specialists | ~25 | Dispatched via `agent_key` in procedure steps (85 AI steps across 15 shared procedures + override layers). Includes the six standing functional-expert seats of the ADR-0097 committees added 2026-09-04 (`financing-agent`, `site-facility-agent`, `legal-counsel`, `hr-integration-agent`, `ir-agent`, `ip-agent`); `site-facility-agent` is step-dispatched in `greenfield-screening` / `greenfield-pre-fs` step 3 and `ip-agent` in `brownfield-dd` step 3.5 (R&BD only); the two technical design seats (`design-system-agent`, `ux-designer-agent`) are PM-dispatched design work in build/run rounds, with no `agent_key` steps. This is the class the readiness audit found **complete** — no deal-review agent is undispatched |
| Build/run | 8 | `data-architect`, `dba`, `backend-engineer`, `frontend-engineer`, `release-engineer`, `sre`, `infra-automation-engineer`, `security-engineer`. Dormant until a runtime-hardening round activates `app/web-next` / `scripts/` work |
| Non-deal support | 2 | `glossary-curator`, `docs-writer` — governance/documentation, outside deal review; `docs-writer` is nonetheless dispatched in two deal procedure steps (`entity-ic-review` 4.6, `group-investment-review` 4.5) |

## Human roles are NOT agent files

Gate approval and investment decisions belong to humans (non-negotiable boundary #2).
Human authorities are registered in [`procedures/_human-roles.yaml`](../procedures/_human-roles.yaml)
— currently `entity-ic-reviewer`, `bau-exit-certifier`, `venture-portfolio-ic`,
`execution-baseline-confirmer`. Do not create
agent files for them; the skill-graph test pins the four human-authority steps.

## Skill-less by design

The following seats intentionally carry no `required_skills` edge: build/run seats (`backend-engineer`, `data-architect`, `dba`, `release-engineer`, `sre`, `infra-automation-engineer`) whose work is governed by repository standards and scripts, and lead/consultation seats (`platform-lead`, `industry-lead`, `region-lead`, `ir-agent`, `glossary-curator`) whose output is advisory or profile-driven. Do not force a skill edge onto them; add one only when the agent actually executes a skill.

## Dispatch model

Agents are dispatched by the PM through procedure steps (`agent_key` + `skill_key` +
`output_type` per step) — never ad hoc. What/when lives in `procedures/**/schema.yaml`;
how lives in `skills/`. See [`docs/audits/2026-08-23-readiness-audit.md`](../docs/audits/2026-08-23-readiness-audit.md)
§3.2 for the full dispatch/zero-dispatch analysis. Handoff edges are informational: `handoff_to`
names where this agent's primary output flows next, `handoff_from` names whose output it requires —
PM mediates all dispatch, so not every procedural touch needs an edge.

## Lifecycle rules

Modifying anything under `agents/**` requires: update the `AGENTS.md` roster, verify domain
counts, regenerate/verify READMEs (`bun run agent:verify`, `bun run validate-agents`), per
the Co Newbiz lifecycle rules in [`docs/context.md`](../docs/context.md).
