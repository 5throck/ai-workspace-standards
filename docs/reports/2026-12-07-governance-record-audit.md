# Governance Record Audit — 2026-12-07

- **Scope**: workspace root (`5throck/ai-workspace-standards`), window **2026-11-01 → 2026-12-07** (inclusive). 10 ADRs (`docs/adr/0103`..`0112`), 61 decision records (`docs/decisions/DEC-202611*`), 96 registered specs, and the governance hub `CONSTITUTION.md` + `AGENTS.md` at the head of the window's merge waves.
- **Subject**: whether the governance record (ADRs, gate-moment decision records, the CONSTITUTION hub, the delivered instruction surfaces, the spec registry) states what the machine truth states — not whether the machine truth is desirable.
- **Method**: read-only comparison of four independent sources — (1) the ADR/DEC text, (2) the CONSTITUTION and AGENTS.md prose, (3) the executable policy (`docs/workspace-schema.json`, `scripts/lib/upgrade-policy.ts`, `scripts/merge-gate.ts`, `scripts/lib/platform-skeleton-merge.ts`), (4) the git history of the files each record claims to govern. Every claim below carries a `file:line` citation resolved against `origin/main` at `794356bb8` (2026-12-07).
- **Corrections**: twelve of the findings are corrected in the PR carrying this report; the corrections are listed in §7 and the residual findings that were deliberately left open are in §8.

## Verdict summary

| Surface | Verdict | Basis |
|---|---|---|
| ADR corpus (`docs/adr/0103`..`0112`) | **Sound, two status defects** | `verify-adr-governance.ts` reports 54/54 post-cutoff Accepted ADRs linked; 2/2 intentional-duplicate markers in sync; all amendment references resolve. Two records carried a status that disagreed with their own governing effect (§3). |
| Gate-moment decision records (`docs/decisions/`) | **One missing record** | 61 records in the window, all valid under `validate-decisions.ts`; the 2026-11-12 common-agent hires had no record at all (§1). |
| CONSTITUTION hub (`CONSTITUTION.md`) | **Stale in five places, one of them load-bearing** | §5 disagreed with the model registry and with ADR-0102; §10 disagreed with `upgrade-policy.ts` on three rows; §3 and §9 omitted authority already granted by ADR-0105 (§2, §4). |
| Delivered instruction surfaces (`AGENTS.md`, `templates/**/AGENTS.md`) | **One stale sentence, 17 files** | The hub-delegation channel was described as unbuilt 35 days after it was authorized (§2). |
| Spec registry (`docs/specs/registry.json`) | **5 orphans in the window, 0 dangling entries** | 541 registered rows resolve; 5 design docs dated inside the window are not registered (§5). |
| Machine gates | **Green, and blind to all of the above** | `audit.ts`, `verify-adr-governance.ts --strict`, `typecheck.ts` and `validate-decisions.ts` all passed on `main` before the corrections (§6). |

## 1. Missing records

| # | Missing record | Evidence of the gap | Status |
|---|---|---|---|
| 1.1 | ADR-0080 gate-moment hiring record for `public-data-analyst`, `design-system-lead`, `contract-gate-engineer` and `automation-engineer` | ADR-0080 Decision 1 requires the DEC before dispatch continues (`docs/adr/0080-pm-team-management-authority.md:39-43`); the four agents landed in `cf8bc12e9` (2026-11-12) with lifecycle records (`docs/lifecycle/agents/public-data-analyst.md:13`) and no `docs/decisions/DEC-2026111*.md` entry existed | **Corrected** — `docs/decisions/DEC-20261207-01.md` (retro-attested) |
| 1.2 | CONSTITUTION authority clause for unattended merge | ADR-0105 Decision 2 and its 2026-12-06 Addendum grant and bound the authority (`docs/adr/0105-unified-batch-runner.md:61-104`, `:280-291`); `CONSTITUTION.md:118` stopped at "never by direct push" and no hub or `AGENTS.md` surface named `scripts/merge-gate.ts` (`git grep merge-gate origin/main -- '*.md'` → ADR, DEC, sync skill and CHANGELOG only) | **Corrected** — `CONSTITUTION.md:120` |
| 1.3 | CONSTITUTION clause for the daily 03:00 batch runner and its kill-switch | ADR-0105 Decision 1 (steps A-J) and Decision 4 (`.pipeline-state/automation-stop`), Decision 6 (STEP E review-and-file only) exist only in the ADR and `docs/constitution/09-operations-workflow.md` §9.8; the §9 hub summary (`CONSTITUTION.md:593`) carried neither | **Corrected** — `CONSTITUTION.md:601` |
| 1.4 | ADR-0099 amendment recording the 2026-11-30 four-variant graduation | `docs/designs/2026-11-30-variant-graduations-design.md:3-5` records the owner ruling and the waiver; the ADR's amendment header stopped at 2026-10-07 (`docs/adr/0099-template-migration-admission-policy.md:7`) | **Corrected** — amendment line added |
| 1.5 | Tracked session records for 2026-11-01..2026-11-29 | `memory/` retains 2026-11-30 onward only (`git ls-tree origin/main -- memory`); older logs are pruned by `scripts/archive-memory.ts` on a 7-day retention. Policy-compliant, but the audit window's narrative evidence is not in the repository | **Recorded only** — see §8.1 |

## 2. Status inconsistencies

| # | Record | What it claimed | What the governing source says | Status |
|---|---|---|---|---|
| 2.1 | `docs/adr/0110-no-security-sensitive-tickets.md:2` | `status: Proposed` | Its rule is cited as settled in `CONSTITUTION.md:591` and by ADR-0112 (`docs/adr/0112-security-sensitive-work-off-repository.md:19`, `:93`), and its own design says "Proposed → Accepted at merge" (`docs/designs/2026-12-02-no-security-sensitive-tickets-design.md:479`) | **Corrected** — `status: Accepted` plus one line recording ADR-0112's extension |
| 2.2 | `CONSTITUTION.md:195` | Agent frontmatter carries a `model` field; the Low tier is listed with the same Gemini ID the same sentence gives the Medium tier | No agent file carries a `model` field (ADR-0102 Decision 1: one scalar `tier`), and the registry's Low-tier Gemini value (`docs/workspace-schema.json` `models.gemini.low`) is a different ID from its Medium-tier value (`models.gemini.medium`), so the sentence contradicted the registry and itself | **Corrected** — replaced with the ADR-0102 D1-D3 statement |
| 2.3 | `CONSTITUTION.md:195` | The canonical 0-6 phase set applies to every project | ADR-0096 Decision 3 makes phase numbering variant-specific and forbids the common PM body from hardcoding numbers (`docs/adr/0096-variant-phase-ownership-and-qa-gate.md:20-22`); Decision 4 removes the auditor agent from projects | **Corrected** — phase-ownership clause added |
| 2.4 | `CONSTITUTION.md:664` | `docs/specs` is a TEMPLATE_ONLY staging zone deleted at scaffold | ADR-0074 Amendment 2 moved `docs/specs` out of that list (`scripts/lib/upgrade-policy.ts:688-692`); a project's spec registry is an add-if-missing seed (`docs/constitution/03-pr-workflow.md:30`). The stale row told project owners their registry is deleted, which would explain a Design Gate block with no visible cause | **Corrected** — `docs/specs` removed from the row |
| 2.5 | `CONSTITUTION.md:660` | JSON_MERGE covers 4 files | `JSON_MERGE_FILES` carries 6 (`scripts/lib/upgrade-policy.ts:599-606`): `.agents/mcp.json` (ADR-0076) and `toolchain.json` (ADR-0109) were missing | **Corrected** — both added |
| 2.6 | `CONSTITUTION.md:658` | MERGE replaces only managed sections | ADR-0101 Decision 1 also inserts a missing canonical skeleton section and replaces a divergent one under guard G1, a size cap, and a `.pre-skeleton.bak` snapshot (`docs/adr/0101-managed-platform-skeleton-delivery.md:29-34`) | **Corrected** — MERGE row qualified |
| 2.7 | `AGENTS.md:205`, `templates/common/AGENTS.md:202`, 16 variant `AGENTS.md` copies | "the channel activates in Phase 3; until then use the upstream-request path" | ADR-0103 authorized the channel on 2026-11-02 (`docs/adr/0103-hub-delegation-channel-n2-exception.md:1-4`, Decision 1) and `docs/governance/agents/pm-gateway-workflow.md:103` describes it as live. The sentence is the delivered instruction, so it suppresses the very filings ADR-0103's 3-per-month adoption metric counts | **Corrected** — replaced with a pointer to the delivered `delegate-to-hub` skill in all 18 files. The pointer cannot name the workspace-root governance file: the L0-leakage check and the L1 publish guard both reject it (`scripts/propagate-to-templates.ts:1415-1433`), so root and template copies carry the same sentence and the publish is a no-op. PM-04b parity requires the variant copies to move with the common one (`scripts/validate-templates.ts:7549-7560`) |
| 2.8 | `CONSTITUTION.md:574` (§8) | No toolchain rule | ADR-0109 Decision 1-4: every repo carries `toolchain.json`, exact pins only, generated `.tool-versions` shim, CI reads the JSON (`docs/adr/0109-toolchain-version-ssot.md:44-58`); the root carries both files today (`toolchain.json`, `.tool-versions`) | **Corrected** — toolchain-pin clause added |

## 3. Orphan specs (window)

`docs/specs/registry.json` holds 541 entries, all of which resolve to an existing file (`validate` sweep: 0 registered-but-missing). Five design docs dated inside the audit window are not registered at all:

| # | Orphan design doc | Date | Consequence |
|---|---|---|---|
| 3.1 | `docs/designs/2026-11-29-prune-merged-branches-design.md` | 2026-11-29 | No registry row, so no status flip, no stale-approved watch, and no `spec-register` provenance |
| 3.2 | `docs/designs/2026-12-02-dependabot-template-delivery-design.md` | 2026-12-02 | Same |
| 3.3 | `docs/designs/2026-12-02-gemini-cli-retirement-design.md` | 2026-12-02 | Same; the ADR it produced (`docs/adr/0111-gemini-cli-retirement-and-antigravity-primary.md`) is registered nowhere near it |
| 3.4 | `docs/designs/2026-12-02-orca-unified-runner-safety-design.md` | 2026-12-02 | Same |
| 3.5 | `docs/designs/2026-12-02-runtime-ssot-and-bun-workspaces-design.md` | 2026-12-02 | Same |

**Recorded only**: registration is a one-line `bun scripts/spec-register.ts` call per file, but each row needs an honest status, and the four 2026-12-02 documents were authored under an in-flight batch. Registering them from an audit would guess the status, so this audit does not. See §8.2 for the gate that should have caught them.

## 4. CONSTITUTION verdict

**Verdict: the hub is a faithful summary of its chapter files, except where it summarizes policy that lives outside them.** The §1-§10 pattern is a summary plus a "Full details" pointer, and the chapters (`docs/constitution/*.md`) agreed with the registry and the ADRs everywhere this audit checked. The defects clustered in the places where the hub carries a rule that has no chapter home: the PR workflow's merge authority (§3), the operations cadence (§9), and the file-classification table (§10). Four of the eight §2 findings are exactly that class (2.4, 2.5, 2.6, 2.8), and none of them could be caught by reading the chapters, because the chapters were right.

Two findings were self-contradictions inside the hub itself: §5 (2.2) gave one Gemini model ID to two different tiers while the chapter's tier table (`docs/constitution/05-multi-agent-architecture.md:178-180`) was correct, and §10 (2.4) contradicted the Design Gate paragraph at `CONSTITUTION.md:221`, which describes `docs/specs/registry.json` as delivered to projects.

## 5. Delivered-surface (context) verdict

**Verdict: `templates/common/docs/context.md` is in sync; the delivered `AGENTS.md` surfaces were not.** The context document's intentional-duplicate marker resolves against its source and its hash is current (`verify-adr-governance.ts`: 2/2 markers in sync), so the project-identity document does not repeat any of the hub's defects.

The delivered `AGENTS.md` COMMON-AGENTS zone is the surface that failed: PM-04b requires every variant's block to match `templates/common/AGENTS.md` byte-for-byte after normalization (`scripts/validate-templates.ts:7549-7560`), and the parity held while all 17 copies carried the same stale sentence (2.7). Parity is not accuracy: a consistent block can be consistently wrong, and this one was wrong for 35 days in every project that received it.

One residual sits on the same surface: `templates/common/agents/pm.md:295` still says "Phase 5 finalization", which ADR-0096 Decision 3 asks to be stated by role rather than number. It is a passing mention of the finalization duty, not a hardcoded phase map, so this audit records it rather than editing it (§8.3).

## 6. Gate blind spots

These are the observable reasons the corrections above were needed despite a fully green battery. Each is stated as a property of a gate that exists today, not as a proposal.

| # | Blind spot | Why the battery stayed green | Evidence |
|---|---|---|---|
| 6.1 | No gate compares the CONSTITUTION §10 classification table to `scripts/lib/upgrade-policy.ts` | The table is prose in a hub file; the engine is code; nothing parses one against the other. `docs/specs` sat in the row through every ADR-0074-era release | `CONSTITUTION.md:664` (pre-correction) vs `scripts/lib/upgrade-policy.ts:692` |
| 6.2 | The model-registry gate checks the managed tier-map blocks and named tier tables, not free prose | `validate-model-registry.ts` validates "the tier→model mapping prose in AGENTS.md §3.6 / CLAUDE.md / GEMINI.md / CODEX.md" (`scripts/validate-model-registry.ts:1-6`); the §5 sentence matched no checked pattern, so a Low tier printed with the Medium tier's model ID passed the "Model registry gate" line in every `audit.ts` run | `CONSTITUTION.md:195` (pre-correction) vs `docs/workspace-schema.json` `models` |
| 6.3 | Nothing requires a DEC for a hire | `validate-decisions.ts` validates the records that exist (required fields, refs, vocabulary); it cannot report a decision that was never recorded. 0 errors while the 2026-11-12 hires had no record | `scripts/validate-decisions.ts:84-96` vs finding 1.1 |
| 6.4 | Nothing detects prose that a newer ADR has superseded | The stale hub sentence (2.7) named a governance file and a phase, both of which parse fine; staleness of a claim has no machine form | `AGENTS.md:205` (pre-correction) vs ADR-0103 |
| 6.5 | The spec check requires recent spec *activity*, not registration of every design doc | `audit.ts --spec-check` Check 1 passes when the diff touches `docs/specs`/`docs/designs` or an approved spec was updated within 7 days (`scripts/audit.ts:4120-4150`); none of the five orphans in §3 affects that predicate | `docs/specs/registry.json` vs §3 |
| 6.6 | The merge authority has no hub-level assertion | `scripts/merge-gate.ts` is called by the sync skill and the batch runner but was cited from no constitution, hub, or governance workflow surface, so a reader of the constitution could not learn that unattended merges exist at all, let alone their bounds | finding 1.2 |
| 6.7 | Window narrative evidence is not recoverable from the repository | 7-day memory retention archives session logs to a gitignored local store (`scripts/archive-memory.ts:21-26`), so a reviewer of a 5-week-old merge wave has commits and ADRs but no session record | `git ls-tree origin/main -- memory` |

## 7. Corrections carried by this PR

| Item | File(s) | Finding |
|---|---|---|
| Unattended-merge authority clause | `CONSTITUTION.md` §3 | 1.2 |
| Daily runner + kill-switch clause | `CONSTITUTION.md` §9 | 1.3 |
| Agent tier declaration corrected | `CONSTITUTION.md` §5 | 2.2 |
| Phase ownership is layer-scoped | `CONSTITUTION.md` §5 | 2.3 |
| Toolchain pins | `CONSTITUTION.md` §8 | 2.8 |
| MERGE row qualified per ADR-0101 | `CONSTITUTION.md` §10 | 2.6 |
| JSON_MERGE row 4 → 6 files | `CONSTITUTION.md` §10 | 2.5 |
| `docs/specs` removed from TEMPLATE_ONLY | `CONSTITUTION.md` §10 | 2.4 |
| Hub-delegation sentence replaced | `AGENTS.md`, `templates/common/AGENTS.md`, 16 × `templates/co-*/AGENTS.md` | 2.7 |
| ADR-0110 status and ADR-0112 pointer | `docs/adr/0110-no-security-sensitive-tickets.md` | 2.1 |
| ADR-0099 2026-11-30 amendment | `docs/adr/0099-template-migration-admission-policy.md` | 1.4 |
| Retro-attested hiring record | `docs/decisions/DEC-20261207-01.md` | 1.1 |
| Skill-graph regeneration (new `cites_skill` edges) | `docs/skill-graph.json` | consequence of 2.7 |

## 8. Residual findings (not corrected here)

| # | Finding | Why left open |
|---|---|---|
| 8.1 | Session records for 2026-11-01..2026-11-29 are not in the repository | Policy-compliant retention (`scripts/archive-memory.ts`); changing retention is an owner decision, not a record correction |
| 8.2 | Five orphan design docs (§3) | Each needs an honest status; an audit that guesses status repeats the defect it is reporting |
| 8.3 | `templates/common/agents/pm.md:295` names "Phase 5" where ADR-0096 Decision 3 prefers role wording | A passing reference to the finalization duty, inside a body that otherwise states duties by role; editing it is a wording change with no record defect behind it |
| 8.4 | ADR-0104 remains `status: Proposed` since 2026-11-11 | A genuinely pending opt-in, not a status defect: nothing in the record claims it is in force |
| 8.5 | ADRs written with a bold `**Status**` header instead of YAML frontmatter (e.g. ADR-0098, ADR-0099) | `verify-adr-governance.ts` parses both forms (`scripts/verify-adr-governance.ts:261-281`), so the deviation is cosmetic; migrating header style is a separate sweep |

## Evidence (commands, run 2026-12-07 on the correction branch)

| Gate | Result |
|---|---|
| `bun scripts/audit.ts` | All checks passed |
| `bun scripts/verify-adr-governance.ts --strict` | 54/54 post-cutoff Accepted ADRs referenced; 2/2 markers in sync; all amendment references resolve; exit 0 |
| `bun scripts/typecheck.ts` | 0 errors against a 0 baseline |
| `bun scripts/validate-decisions.ts` | 0 errors, 38 warnings (all pre-existing archived-ref notices); `DEC-20261207-01.md` valid |

Before the corrections, the same battery passed on `main` — that is the finding this report exists to record (§6).
