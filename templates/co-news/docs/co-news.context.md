# co-news Context

## Overview

Business/finance journalism variant for economics reporters covering listed companies. Grounded in regulator financial disclosures (KR: DART) and commercial-law research (KR: Korean Commercial Act), it produces fact-checked, naturally human-written articles — output language per the active country profile (KR defaults to ko) and project i18n settings.

## Tech Stack

| Component | Role |
|-----------|------|
| **DART OpenAPI** (via the `k-dart` L1 skill, KR profile) | Financial disclosures: company overview, financial statements, major-report search. Every figure traces to a DART receipt number |
| **Law sources of the target jurisdiction** (via the `k-law` L1 skill, KR profile) | Statutes, precedents, and regulatory context for legal claims |
| **Inline SVG** | Financial infographics generated from the narrative brief (no binary image assets) |
| **Bun + TypeScript** | Operational scripts (`scripts/`) inherited from the common template |

No runtime application stack — co-news produces article deliverables, not software. Research sources are reached over HTTP (DART OpenAPI, National Law Information Center); no game engine, browser runtime, or SAP connection is involved.

## Agents

See [AGENTS.md](../AGENTS.md) for the full 8-agent roster.

## Skills

- `source-verification-ledger` — builds and enforces the citation ledger (2+ independent sources per material claim)
- `financial-narrative-brief` — turns k-dart financial data into an article-ready narrative brief
- `financial-journalism-style` — financial-journalism house style in the variant's source register (KR: Sedaily / TheBell conventions)
- `ai-tell-reduction` — rewrites AI-sounding prose into naturally human-written prose in the target language (KR profile default: Korean)
- `style-lint-checklist` — pre-publication lint pass encoding the financial-journalism style guide's top rules as pass/fail checklist items; run by style-editor before publication, meaning-distortion findings block
- `financial-infographic-svg` — generates inline SVG financial infographics from the narrative brief

Also uses the L1 common skills k-dart (DART financial disclosures, KR) and k-law (KR statutes/precedents) — see templates/common/skills/.

Platform lifecycle mirrors (registered in `AGENTS.md`): `platform-command-lifecycle-manager` — `.claude/skills/platform-command-lifecycle-manager/SKILL.md`; `platform-skill-lifecycle-manager` — `.claude/skills/platform-skill-lifecycle-manager/SKILL.md`.

## Domain Configuration

| Phase | Name | Owning agent(s) |
|-------|------|------------------|
| 0 | Assignment scoping | pm |
| 1 | Data & legal research | financial-analyst, legal-researcher (parallel) |
| 2 | Fact verification | fact-checker |
| 3 | Drafting | reporter |
| 4 | Style pass | style-editor |
| 5 | Visualization | visual-editor |
| 6 | Final QA / publish gate | pm |

## Development Workflow

The newsroom pipeline is strictly sequential after Phase 1 — each phase's output is the next phase's input, and two gates are hard:

1. **Source Verification Gate** (end of Phase 2) — reporter is never dispatched while the citation ledger shows any `UNVERIFIED` claim.
2. **Editorial Review Gate** (Phase 6) — the article is publish-ready only when fact-checker AND style-editor sign off; failures route back to the responsible agent, never forward.

Phase 1 is the only parallel stage (`financial-analyst` + `legal-researcher` run concurrently). `/sync` runs only after the Editorial Review Gate passes — a draft is never committed with open fact-check or style items (see Git / PR Workflow below). Full dispatch details: Dispatch Protocol at the end of this file.

---

<!-- VARIANT-INJECT: guidelines [REQUIRED] -->
## Newsroom Guidelines

### Core Principles

| Principle | Description |
|-----------|-------------|
| **Fact-Verified** | No claim ships without 2+ independent sources in the citation ledger **[NEWS-R1]** |
| **Disclosure-Grounded** | Financial figures trace to a specific regulator filing (KR: DART, receipt number logged), never estimated |
| **Naturally Human-Written** | Every draft passes the AI-tell reduction gate before publish |
| **House-Style Conformant** | Register (Sedaily general-economic vs TheBell IB/PE) matches the assignment's target audience |
| **Publish-Gated** | An article is not publish-ready until both fact-checker and style-editor sign off |

### Rules

1. Every assignment starts with financial-analyst and/or legal-researcher briefs — never draft from an unbriefed premise.
2. The citation ledger must show 0 UNVERIFIED claims before the reporter drafts.
3. The style-editor re-verifies every figure against the ledger after rewriting, to catch drift introduced during the AI-tell pass.
4. DART-sourced figures (KR profile) carry the disclaimer "Based on FSS DART (Financial Supervisory Service electronic disclosure system) filing data"; k-law-sourced legal context carries "Based on National Law Information Center shared data / not legal advice".
5. All PR titles, bodies, and branch names must be in **English**; article output follows the assignment's target language (KR profile default: Korean).

<!-- END VARIANT-INJECT -->

## Computational Integrity

All numeric outputs in deliverables (aggregations, statistics, percentages, metrics) must be computed by executed code (bun/TypeScript scripts) — never by the AI performing arithmetic directly. High-precision or safety-critical domains (Class A: aerospace, precision control, regulated finance) require validated external tools. See `docs/context.md` § Computational Integrity Standards for the full policy; label AI estimates **approximate**.

## File Organization Policy

Article deliverables live under `deliverables/`, one directory per assignment:

```
deliverables/drafts/<article>/
├── brief/            # Phase 1 outputs: financial-narrative-brief, legal context brief
├── ledger.md         # Phase 2: source-verification citation ledger
├── draft.md          # Phase 3: reporter's draft
├── final.md          # Post-Phase 6: publish-ready article
└── figures/          # Phase 5: one SVG per figure + manifest.md
```

Rules:

- One article = one `<article>` directory; never mix two assignments' files.
- Figure SVGs are never inlined into markdown until `final.md` — drafts reference them by path so the style-editor's rewrite can't silently drop one.
- Governance files (`CHANGELOG.md`, `memory/`, `variant.json`) follow the common template's layout — no newsroom-specific overrides.

## Domain Rules

The five Core Principles under Newsroom Guidelines above are the binding rules (fact-verified, disclosure-grounded, naturally human-written, house-style conformant, publish-gated). Two operational additions:

1. **Language split** — article content follows the assignment's target language (KR profile default: Korean); ALL git artifacts (commits, PR titles, branches) are English-only, always.
2. **Figure formatting locale** — Korean numeral-grouping units (jo/eok/man) appear only in Korean-language articles; never mix grouping conventions within a single figure.
3. **Wire headers on dispatch deliverables** — every `draft.md`, `final.md`, and brief under `deliverables/drafts/<article>/` carries the wire-format header (slug, dateline/source context, source line) defined in [`docs/wire-format.md`](wire-format.md); the slug is assigned at Phase 3 kickoff and stays stable through publication and corrections **[NEWS-R2]**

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

---

## Variant-Specific PM Configuration

### Governance Workflow

<!-- VARIANT-SECTION: governance-workflow -->
## Governance Workflow

Co-News replaces the generic PM governance workflow with an **Editor-in-Chief** newsroom model. The PM acts as the editorial gatekeeper — no article ships without both fact-checker and style-editor sign-off.

### Source Verification Gate

Before any drafting begins, the `fact-checker` must produce a citation ledger with **0 `UNVERIFIED` claims**. The PM enforces this as a hard gate — a reporter dispatched against an incomplete ledger will be rejected.

### Editorial Review Gate

After drafting and style editing, the PM runs a final editorial review (Phase 6) confirming:
1. `fact-checker` citation ledger: all claims verified (0 UNVERIFIED)
2. `style-editor` AI-tell reduction pass: complete
3. `style-editor` house-style conformance pass: complete
4. All figures trace to a specific DART filing receipt number
5. Legal-review escalation resolved: every Tier-1 item has a `legal-researcher` written review incorporated, and every Tier-2 item has its consultation quote-back in the legal context brief (see Legal-Review Escalation Matrix below)

If any condition fails, the article is routed back to the responsible agent — never published with open items.

### Routing Rules

| Question type | Routed to |
|---------------|-----------|
| Financial / disclosure | `financial-analyst` |
| Legal / regulatory | `legal-researcher` |
| Fact verification | `fact-checker` |
| Prose quality / register | `style-editor` |
| Infographics / visuals | `visual-editor` |

### Legal-Review Escalation Matrix

The Routing Rules table above routes questions by type; this matrix escalates by risk, regardless of which agent drafted the material. It defines risk-tiered triggers deciding what MUST route to `legal-researcher` before publication, and it applies to the jurisdiction of the active country profile (KR profile: Korean commercial law via k-law).

| Tier | Trigger (examples) | Required action |
|------|--------------------|-----------------|
| **Tier 1 - Defamation / accusation risk (MANDATORY pre-publication review)** | Accusations of wrongdoing against named individuals or companies (fraud, embezzlement, market manipulation, unfair practices); criminal-allegation or investigation reporting, including naming suspects before indictment; claims implying securities-law or disclosure violations; novel legal theories not grounded in cited precedent | PM blocks the Editorial Review Gate until `legal-researcher` produces a written review (defamation exposure per claim + precedent grounding) and the reporter incorporates it; an unresolved Tier 1 item means no publication |
| **Tier 2 - Dispute / pending-proceedings risk (consult + quote-back)** | Reporting on ongoing litigation or regulatory probes where outcomes are pending; contractual-dispute claims; quoting unnamed/off-record sources on legal matters; labor-practice accusations against named employers | `legal-researcher` consulted during Phase 1; the draft must quote back the consultation's conclusion (with the k-law citation) in the legal context brief; PM verifies the quote-back at editorial review |
| **Tier 3 - Routine legal context (no escalation)** | Citing statutes/precedents as established background; historical case references; describing regulatory frameworks without accusatory claims | Standard k-law citation discipline + the standing "not legal advice" disclaimer; no routing required |

**Escalation mechanics**: anyone (reporter, fact-checker, style-editor) flags a suspected Tier-1/Tier-2 trigger to the PM; the PM makes the tier call - when in doubt, escalate one tier up. The tier decision and its resolution are recorded in the citation ledger (via `source-verification-ledger`) so the Editorial Review Gate can verify it.

See also `agents/legal-researcher.md` for the research procedure, and the KR country profile under `docs/countries/` for jurisdiction scope.

### Article Output Language

Default output language follows the active country profile (KR profile: **Korean**); confirm at Phase 0. During Phase 0 assignment scoping, the PM confirms the target language with the user. All git artifacts (commit messages, PR titles, branch names) remain in English regardless of article language.
<!-- END VARIANT-SECTION -->

### Git / PR Workflow

See `docs/context.md` § Git / PR Workflow for the full `/sync` pipeline (memlog → MEMORY.md
index update → CHANGELOG.md → audit → branch → commit/push → PR). No content override —
`co-news`'s only variant-specific rule is ordering: `/sync` runs only after the Editorial
Review Gate (above) passes — a draft is never committed with open fact-check or style-editor
items.

### Agent Roster

<!-- VARIANT-SECTION: agent-roster -->
## Agent Roster

Co-News uses an 8-agent newsroom roster (1 orchestrator + 6 newsroom specialists + i18n-specialist):

| Agent | File | Role | Phase(s) |
|-------|------|------|----------|
| **pm** (Editor-in-Chief) | `agents/pm.md` | Orchestrates newsroom workflow; enforces fact-check and editorial gates before publish | 0, 6 |
| **financial-analyst** | `agents/financial-analyst.md` | Queries DART disclosures via k-dart (KR profile); produces financial-narrative-brief for the reporter | 1 |
| **legal-researcher** | `agents/legal-researcher.md` | Researches the target jurisdiction's commercial law, statutes, and precedents via k-law (KR profile); provides legal context brief | 1 |
| **fact-checker** | `agents/fact-checker.md` | Builds and maintains the source-verification-ledger; enforces 2+ independent sources per material claim | 2 |
| **reporter** | `agents/reporter.md` | Drafts the article from verified briefs; follows financial-journalism-style house conventions | 3 |
| **style-editor** | `agents/style-editor.md` | Runs AI-tell reduction pass and house-style conformance pass; re-verifies figures against the citation ledger | 4 |
| **visual-editor** | `agents/visual-editor.md` | Generates financial-infographic-svg visualizations from the narrative brief data | 5 |
| **i18n-specialist** | `agents/i18n-specialist.md` | Owns locale configuration, locale-specific formatting, and text layout guidance | cross-cutting |
<!-- END VARIANT-SECTION -->


### Dispatch Protocol

<!-- VARIANT-SECTION: dispatch-protocol -->
## Dispatch Protocol

Co-News follows a **newsroom pipeline** dispatch model: Tip -> Research -> Draft -> Fact-Check -> Editorial -> Publish.

### Phase Map

| Phase | Name | Agent(s) | Dispatch Type |
|-------|------|----------|---------------|
| 0 | Assignment scoping | pm | — |
| 1 | Data & legal research | financial-analyst, legal-researcher | **Parallel** |
| 2 | Fact verification | fact-checker | Sequential (after Phase 1) |
| 3 | Drafting | reporter | Sequential (after Phase 2 gate) |
| 4 | Style pass | style-editor | Sequential (after Phase 3) |
| 5 | Visualization | visual-editor | Sequential (after Phase 4) |
| 6 | Final QA / publish gate | pm | — |
<!-- END VARIANT-SECTION -->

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

*co-news.context.md version: 1.4 — COMMON-CONTEXT zone refreshed: coding-guidelines key rules gain the single test-runner entry point and the toolchain.json SSOT (context.md 2.22); previous: 1.3 — Sensitive Content (binding) section delivered from common (ADR-0112); previous: 1.2 — COMMON-CONTEXT zone refreshed: Security-Sensitive Content and Incident Reporting (ADR-0110) (2026-12-02); previous: 1.1 — platform lifecycle mirror note registered (stable graduation context-sync fix) (2026-11-30); previous: 1.0 — version footer added (T-012-adjacent hygiene pass) (2026-09-11)*
