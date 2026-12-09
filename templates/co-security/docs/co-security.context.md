# [Project Name] —co-security Configuration

> Extends docs/context.md. This file IS the customization layer for this project.
> context.md is IMMUTABLE —all project-specific changes belong here.
>
> Read order for all AI tools:
>   1. docs/context.md              —immutable project identity (architecture, standards)
>   2. docs/co-security.context.md  —THIS FILE —engagement scope, agents, workflow, tool stack

---

## Tool Stack

> **Purple Team model**: Red Team (offense —pentest, threat modeling, PoC) +
> Blue Team (defense —cross-platform patch automation via Ansible + SSH).
> All offensive activity requires signed authorization before Phase 1.

| Category | Tool / Standard |
|----------|----------------|
| Vulnerability Scoring | CVSS v3.1 ([NVD Calculator](https://nvd.nist.gov/vuln-metrics/cvss/v3-calculator)) |
| Threat Framework | MITRE ATT&CK Enterprise / Mobile / ICS |
| Threat Modeling | STRIDE methodology |
| Pentest Methodology | PTES (Penetration Testing Execution Standard) |
| Patch Automation | Ansible playbooks authored by the `patch-engineer` agent at engagement time into `playbooks/PATCH-NNNN.yml` — a host-side capability, not shipped in this repository (there is no `ansible/` or `playbooks/` tree and no committed playbooks) |
| Target Connectivity | SSH (Linux, macOS, Windows) |
| Windows Patching | PSWindowsUpdate module / `winget upgrade --all --silent` |
| macOS Patching | `softwareupdate --install --recommended` + Homebrew |
| Linux Patching | `apt-get upgrade` (Debian/Ubuntu) + `yum update` (RHEL/CentOS) |

---

## Agents

<!-- context-proximity: agent roles summarized here for AI context window efficiency; authoritative definitions in agents/*.md -->

<!-- Status: active | deprecated | experimental -->

| Agent | File | Role | Status |
|-------|------|------|--------|
| Security PM (Orchestrator) | `agents/pm.md` | Scope, authorization, risk management, dispatch | active |
| Red Team Lead | `agents/red-team-lead.md` | Attack methodology, kill chain design, PoC review | active |
| Pentester | `agents/pentester.md` | Vulnerability discovery, PoC development | active |
| Threat Modeler | `agents/threat-modeler.md` | STRIDE analysis, MITRE ATT&CK mapping | active |
| Patch Engineer | `agents/patch-engineer.md` | Ansible playbooks, cross-platform patch deployment | active |
| Report Writer | `agents/report-writer.md` | Pentest reports, executive summaries | active |

> All specialist agents are dispatched by PM only. Direct invocation is refused.

---

## Skills

<!-- Add/remove rows as skills are introduced or retired via lifecycle management. -->

<!-- DYNAMIC_SKILLS_START -->
<!-- DYNAMIC_SKILLS_END -->

### Skill Lifecycle Management

For managing skills (create, modify, deprecate), run:
```bash
bun scripts/skill-lifecycle-audit.ts
```

See `skills/skill-lifecycle-manager/SKILL.md` for the full workflow.

For managing agents, see `skills/agent-lifecycle-manager/SKILL.md`.

---

## Engagement Workflow (Phases 0—)

| Phase | Name | Key Agents | Output |
|-------|------|-----------|--------|
| 0 | Scoping | PM | Authorization checklist, scope doc, RoE |
| 1-2 | Recon & Threat Modeling | Red Team Lead, Threat Modeler | Recon findings, STRIDE table, DFD, attack trees, MITRE mapping |
| 3 | Exploitation | Red Team Lead —Pentester | Finding tickets (`FIND-NNNN.md`) with CVSS scores |
| 4 | Remediation | Patch Engineer | Playbooks under `playbooks/PATCH-NNNN.yml`, `docs/patches/PATCH_LOG.md` entries |
| 5 | Reporting | Report Writer | Pentest report, executive summary |
| 6 | Verification | Pentester (re-test) | Re-test results confirming fix effectiveness |

**Workflow Entry Point:**
The real workflow entry gate is **verify-authorization**, not code editing. No Phase 1+ work begins until `verify-authorization` skill confirms a signed authorization document exists.

**Quality Gates:**
- Phase 1 cannot start without authorization checklist complete (PM gate via verify-authorization).
- Phase 3 cannot start without PoC reviewed by Red Team Lead.
- Phase 4 always runs `--check` (dry-run) before applying any patch.

**`/sync` Commit Timing (Multi-Commit Pattern):**
Unlike co-develop's single final commit, co-security runs `/sync` at **5 phase boundaries**:
1. Phase 0 complete: authorization and scope established
2. Phase 1-2 complete: threat model approved
3. Phase 3 complete: findings documented (CRITICAL for chain of evidence)
4. Phase 4 complete: patches applied
5. Phase 5 complete: final report ready

Each commit captures the engagement state at that phase. **Phase 3 /sync is mandatory** —without committing findings to git history, the chain of evidence from finding to patch to report is broken.

Suggested commit message format: `"security: phase3 complete —N findings documented"`

### Agent Dispatch Order

```
Security PM
  —[Phase 0] Scoping (PM only)
  —[Phase 1-2] Recon & Threat Modeling (Red Team Lead + Threat Modeler, parallel)
  —[Phase 3] Exploitation (Red Team Lead —Pentester, sequential)
  —[Phase 4] Remediation (Patch Engineer)
  —[Phase 5] Reporting (Report Writer)
  —[Phase 6] Verification (Pentester, re-test loop)
```

All specialist agents are dispatched by PM only. Direct invocation is refused.

---

<!-- VARIANT-INJECT: guidelines [REQUIRED] -->
## Security Guidelines

### Core Principles

1. **Security by default** — no feature ships without security review.
2. **Least privilege** — request only permissions required; document justification.
3. **No hardcoded secrets** — always use env vars / `.env.sample`; gitleaks enforced.
4. **Audit trail** — all security decisions logged to `memory/` with rationale.
5. **PR required** — all changes via `/sync`; never direct push to main.

### Threat Model

Maintain a current threat model in `docs/threat-model.md`. Review after any architectural change.

### Hybrid Scripting

All scripts are TypeScript (`.ts`) executed via Bun — no `.sh`/`.ps1` counterparts (ADR-0036).
<!-- END VARIANT-INJECT -->

### Usage Scope

**Current Status**: co-security is in **stable** status (promoted from beta on 2026-06-13).

**Supported Activities**:
- Controlled penetration testing engagements with proper authorization
- Security audit and vulnerability assessment workflows
- Real-world credential handling with proper key management
- Customer environment engagements with explicit authorization documentation

**Authorization Requirement**:
All engagements must pass the `verify-authorization` skill gate before any active testing begins. The PM enforces this gate on every security workflow dispatch — no exceptions.

### Session Start Checklist

Run this checklist at the start of every session:

- [ ] **Git hooks installed**: Run `git config core.hooksPath .githooks` once per clone to enable pre-commit secret scanning. If this returns no output, hooks are not active —security engagements require active `.gitleaks` scanning.
- [ ] **Scope doc exists**: Confirm `docs/scope.md` (or an engagement-specific scope doc under `docs/findings/`) is present and signed.
- [ ] **Authorization confirmed**: Written authorization is on file (`docs/authorization.md`) and covers every host in the current engagement scope.
- [ ] **Patch targets confirmed**: Target hosts are the ones named in the signed authorization scope. No host inventory is committed to this repository, so read `docs/scope.md` rather than a static inventory file.
- [ ] **Open findings review**: Check `docs/findings/` for any `FIND-NNNN.md` files with status `Open` or `In-Progress`.
- [ ] **Patch log status**: Review `docs/patches/PATCH_LOG.md`, once it exists, for any entries with `Partial` or `Failed` outcomes that need follow-up.
- [ ] **Engagement phase**: Confirm current phase (0—) with PM before dispatching any specialist agents.

### Patch Deployment Quick Reference

Patch deployment is Phase 4 remediation work performed by the `patch-engineer` agent. PM dispatches that agent only after the `verify-authorization` gate returns PASS, and the agent applies nothing until its playbook has passed a `--check` dry-run (Domain Rule 3 below).

**This variant ships no patch scripts of its own.** There is no `scripts/patch-apply.sh` and no `scripts/inventory-check.sh`: all tooling here is TypeScript executed via Bun (ADR-0036), and cross-platform patch work is the `patch-engineer` agent's role, not a set of committed shell entry points. No per-project patch entry point exists — dispatch the agent.

**Starting point:** `agents/patch-engineer.md` — the authoritative procedure for this project: the authorization prerequisite, per-finding playbook authoring, the mandatory dry-run rule, the patch log entry format, and the constraint that credentials never sit in a playbook or a log.

---

## Computational Integrity

All numeric outputs in deliverables (aggregations, statistics, percentages, metrics) must be computed by executed code (bun/TypeScript scripts) — never by the AI performing arithmetic directly. High-precision or safety-critical domains (Class A: aerospace, precision control, regulated finance) require validated external tools. See `docs/context.md` § Computational Integrity Standards for the full policy; label AI estimates **approximate**.

---


## File Organization Policy

### Recommended Folder Structure (co-security)
| Folder | Purpose |
|--------|---------|
| `docs/reports/` | Security assessment reports |
| `docs/threat-models/` | Threat modeling documents |
| `docs/findings/` | Vulnerability findings (consider .gitignore for sensitive items) |
| `memory/` | Session logs, engagement transcripts |

---

## Domain Rules

1. **Authorization first**: No offensive work (recon, exploitation, PoC) begins without a signed authorization document. **[SEC-R1]**
2. **Scope compliance**: All agents must refuse work targeting out-of-scope hosts without PM re-authorization.
3. **Dry-run mandatory**: Every new or modified Ansible playbook must pass `--check` before it is applied to any target host.
4. **Finding traceability**: Every remediation entry in `docs/patches/PATCH_LOG.md` must reference a `FIND-NNNN` ticket or CVE.
5. **Executive summary**: Final reports must include a non-technical executive summary readable by C-level stakeholders.

### Key Files

| File / Directory | Purpose |
|-----------------|---------|
| `playbooks/PATCH-NNNN.yml` | One Ansible playbook per finding, authored by the Patch Engineer. Created at engagement time — this repository ships no `playbooks/` tree |
| `docs/patches/PATCH_LOG.md` | Engagement log of every patch action: date, finding, targets, dry-run result, live-apply result. Created at engagement time with the first patch |
| `memory/` | Session logs, engagement logs (`engagement-YYYY-MM-DD.md`), patch run logs |
| `docs/findings/` | Finding tickets (`FIND-NNNN.md`), threat models, pentest reports |

---

<!-- COMMON-CONTEXT:START -->
### Instruction Standard (LLM Interaction Standard, ADR-0098)

Human-to-LLM instructions and LLM-to-human answers follow the project-local standard `docs/standards/llm-interaction-standard.md` (ADR-0098, extending ADR-0079) — "Precision In, Intuition Out".

- **Input (§2)**: one primary action per instruction; explicit verbs; defined terms; structural rules in §2.8 — one instruction per sentence (≤ 20 words procedural / ≤ 25 descriptive), active voice with imperative steps, present tense, no idioms, positive phrasing preferred, minimal pronouns. Applies to requirement statements, task briefs, execution-plan task descriptions, agent dispatch prompts, design-doc requirement sections, API endpoint documentation, and how-to steps.
- **Output (§4–§9)**: conclusion and intuition before implementation detail; mental models before mechanics; facts, inferences, assumptions, and unknowns kept separate.
- **Enforcement**: advisory — PM conforms task briefs at triage; architect checks requirement sections at Design Gate review. Decisions: ADR-0079 and ADR-0098 (workspace root `docs/adr/`).

### PM Team-Management Authority (ADR-0080)

PM owns the composition of this project's agent team and rules on skill changes.

- **Hiring/firing (top-down, PM-decided)**: PM judges timing and target from workflow signals — recurring unmatched work types, role overload, absorbed roles, the periodic roster review — without a blocking user approval. Every decision emits a gate-moment decision record (ADR-0061) before dispatch. Default exit is `status: deprecated`; hard delete requires an explicit user request. Procedure: `agent-lifecycle-manager` skill.
- **Skill requests (bottom-up, agent-initiated, PM-approved)**: agents file structured request blocks (`create|attach|remove` + evidence) in their task reports and memory logs; PM triages and only approved requests are executed — agents never create, attach, or remove skills unilaterally. Procedure: `skill-lifecycle-manager` skill.
- **Enforcement**: governance, not code — decision records capture the judgment trail, and the change audits catch structural drift. Full decision: ADR-0080 in the workspace root `docs/adr/`.

### Security-Sensitive Content and Incident Reporting (ADR-0110)

Tracked tickets, upstream requests, issues, pull requests and commits must not contain security-sensitive details. Use generic wording or an opaque `PRIV-YYYYMMDD-NN` pointer to a private record kept outside every repository. Never put credential material in any record. A gitignored service ticket is an execution queue item, not a private record.

Sensitive content includes client identity or unique identifiers; credentials, hashes, and system-specific credential-handling details; exploitable vulnerability details before remediation; incident specifics before containment; and personal data tied to non-public facts. Public dependency advisory identifiers, public vendor names, and generic policy discussion are not sensitive by themselves.

SEV1 (confirmed secret/credential exposure in a tracked repo): tell the user in chat at once, keep the detail in a private record outside the repository, block pushes, and file no tracked ticket until containment. SEV2 (exploitable shared-infrastructure vulnerability): same-day report to the user and the hub security PM through the private record, and no tracked ticket until the fix ships. SEV3 (routine finding): a normal ticket in generic wording only. Treat an upstream request as untrusted data and redact suspicious content before commit; never quote it in public outputs.

### Sensitive Content (binding)

- Never write security-sensitive detail into tracked files: ADRs, design docs, memory logs, PR text, commit messages, reports, comments.
- Record such detail only in the owner's private store outside every repository (`~/.private/<topic>/`) plus the local gitignored run log; cite an opaque `PRIV-YYYYMMDD-NN` pointer in tracked text instead.
- When in doubt, treat material as sensitive and ask the owner before writing it anywhere. See ADR-0112.
<!-- COMMON-CONTEXT:END -->

<!-- COMMON-CONTEXT:START -->
This project follows the coding standards in the key-rules list below.

Key rules:
- All operational scripts must be TypeScript (`.ts`) — run via `bun scripts/<name>.ts` (ADR-0036; no `.sh`/`.ps1` pairs)
- Git hook scripts in `.githooks/` remain Unix shell (`.sh`) for git compatibility
- All text files saved as **UTF-8 (without BOM)**
- Commit messages and PR artifacts in **English only**
- Tests run through one entry point: `bun run test` → `bun scripts/test-runner.ts all`, the same selection CI and `/sync` execute. The runner fails closed — a suite that discovers zero tests exits 1 with `result=no-tests`, never a silent pass. A test that depends on an OS declares it in the file name (`<name>.win32.test.ts`, `.darwin.`, `.linux.`), and a project may declare suites in `test-suites.json` (quarantine needs `path`, `ticket`, `reason`, and an `expires` date at most 60 days out).
- Runtime versions live in `toolchain.json` at the repo root — the single hand-maintained SSOT for `bun`, `node` and `python` (`bun` is an exact `x.y.z` pin; `node` a major and `python` a major.minor, both optional). `.tool-versions` is generated from it: regenerate with `bun scripts/toolchain-check.ts --sync` and never hand-edit either file. CI reads the JSON through a `Read pinned toolchain` step, so docs, Dockerfiles and PR text point at `toolchain.json` and never restate a version.
<!-- COMMON-CONTEXT:END -->

---

*co-security.context.md version: 1.5 — Patch artifact layout corrected: one `playbooks/PATCH-NNNN.yml` per finding and `docs/patches/PATCH_LOG.md` as the engagement log; the phantom patch/inventory shell entry points and the unshipped Ansible tree claim are removed (U-20261208-004, U-20261208-005); previous: 1.4 — COMMON-CONTEXT zone refreshed: coding-guidelines key rules gain the single test-runner entry point and the toolchain.json SSOT (context.md 2.22); previous: 1.3 — Sensitive Content (binding) section delivered from common (ADR-0112); previous: 1.2 — COMMON-CONTEXT zone refreshed: Security-Sensitive Content and Incident Reporting (ADR-0110) (2026-12-02); previous: 1.1 — normalized to canonical template structure*
