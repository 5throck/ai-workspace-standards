---
lang: ko
lang_reason: source-material
---

> Part of [CONSTITUTION.md](../../CONSTITUTION.md) — §8 Coding Behavior Guidelines
> **Do not edit in isolation** — changes must be reflected in the hub index.

### 8. Coding Behavior Guidelines {#coding-behavior-guidelines}

Behavioral guidelines to reduce common LLM coding mistakes.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

#### 8.1 Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.
- **Secrets Management Rule**: Plaintext secrets (passwords, API tokens, security keys) **MUST NEVER** be hardcoded into application source files or configurations. All credentials must be loaded dynamically from local environment variables, system keychains, or secure config files. Establish a `.env.sample` template for every repository. Full rules: [templates/common/docs/_common/security.md](../../templates/common/docs/_common/security.md).

#### 8.2 Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

#### 8.3 Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

#### 8.4 Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.

#### 8.5 Open-Source Package Policy

**Prefer OSI-approved open-source packages. Audit licenses after every install.**

When adding or recommending dependencies:
- **Prefer** packages with OSI-approved licenses: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, MPL-2.0, LGPL-2.1+, PSF-2.0.
- **Avoid** packages with proprietary, commercial-only, or copyleft licenses (GPL-3.0, AGPL-3.0, SSPL, BSL) unless the project's own license and legal context explicitly permit it.
- **Always check** license compatibility when mixing packages (e.g., GPL in an MIT project requires careful review).
- Run a license audit after `bun install` / `pip install` and review any flagged packages before committing.
- If a proprietary alternative exists alongside a viable OSS equivalent, default to the OSS option.
- Document any intentional non-OSS dependency with a comment in `docs/context.md` explaining the justification.

#### 8.6 Response Language

**Default to Korean unless explicitly instructed otherwise.**

- All conversational interactions with the user **MUST** be written in **Korean** (Korean language), unless the user initiates or explicitly requests the conversation in English.
- This rule applies only to conversational text; actual codebase modifications, configuration scripts, Git messages, and PR documents must follow their respective English-only conventions.

#### 8.7 File Encoding Rule (Markdown & Scripts)
- All text files, including Markdown (`.md`) and scripts (`.ps1`, `.sh`, `.py`, `.js`, etc.), must be saved as **UTF-8 (without BOM)**.
- When generating files programmatically (e.g. PowerShell scripts), explicitly use `-Encoding UTF8` (or `[System.Text.UTF8Encoding]::new($false)`) to prevent fallback to localized ANSI (CP949) encodings.
- Git configuration (`core.quotepath false` and `i18n.commitencoding utf-8`) helps, but the source files themselves must be strictly UTF-8 encoded to prevent character corruption.

#### 8.8 TypeScript-First Scripting Rule (ADR-0036)
- **Single implementation**: All operational scripts in `scripts/` are TypeScript (`.ts`) executed via Bun (`bun scripts/<name>.ts`). There are no `.sh` or `.ps1` operational script counterparts — ADR-0036 retired the dual-file model.
- **No pairing required**: Creating, modifying, or deleting a script requires changes to exactly one `.ts` file. Script parity checks between `.sh` and `.ps1` no longer apply.
- **Registry enforcement**: Every `.ts` script must have a matching entry in `scripts/SCRIPTS.md` with correct `@version`. Adding a new script without updating the registry is a governance violation caught by `bun scripts/audit.ts`.
- **Runtime standard exceptions (ADR-0087)**: Tool-owned `node` shims (graft-generated `settings.json` hook blocks and `.cjs` helpers), CI bootstraps that install Bun itself, and documented per-variant exceptions are compliant — see ADR-0087 for the exception register before flagging `node` usage as drift.

#### 8.9 Bilingual Documentation Rule
- **README Pairing Requirement**: For any `README.md` file created in the `templates/` directory, a corresponding Korean version `README_ko.md` MUST also be created and maintained.
- **Synchronization**: When a `README.md` is modified, the corresponding `README_ko.md` MUST be updated to reflect the same changes. The Korean version should be a faithful translation, maintaining the same structure and content coverage.
- **Directory Structure**: Both files MUST reside in the same directory:
  ```
  templates/<directory>/
  ├── README.md      # English version
  └── README_ko.md   # Korean version (translation of README.md)
  ```
- **Verification**: The `audit.ts` script will check for orphaned `README.md` files without corresponding `README_ko.md` in the `templates/` directory and report them as documentation violations.
- **Standardized Structure (variant READMEs)**: Every variant `README.md` / `README_ko.md` MUST conform to the unified README Standard — the 7 required top-level sections (EN: `Overview · Quick Start · Team Mission · Meet the AI Team · Skills · How to Collaborate · Variant Type`; KO: `개요 · 빠른 시작 · 팀 미션 · AI 팀 소개 · 스킬 · 협업 방법 · 변형 유형`), a `> **Status**: (✅ Stable|⚠️ Beta) — vX.Y.Z` blockquote, the language-selector line, and the 4-column agent roster table. The structural SSOT is `templates/common/docs/README.template.md` (+KO); enforced by `validate-templates.ts` Check **WS-08** (see `docs/governance/variant-contract.md` "README Standard").

#### 8.10 Cross-Platform Shell Redirection & Windows Device Safeguard (`nul` Avoidance)
- **Unix/Git Bash (`.sh`, `.githooks`, `bash -c`)**: Output suppression MUST use `> /dev/null 2>&1`.
- **PowerShell (`.ps1`, `powershell -Command`)**: Output suppression MUST use `> $null` or `| Out-Null`.
- **Prohibition of `> nul`**: Writing `> nul` or `2> nul` inside Git Bash or Bun/Node child process calls on Windows creates a physical file named `nul` in the working directory because Bash interprets `nul` as a relative file path. Node.js/Bun `fs` APIs cannot delete physical `nul` files due to Win32 device mapping.
- **Git Ignore & Audit Protection**: All repository `.gitignore` templates MUST include `nul` and `NUL` (verified present in the root and all 11 template `.gitignore` files as of 2026-08-21). `scripts/audit.ts` enforces this rule on two fronts:
  - **Remediation** — recursively detects and removes physical `WINDOWS_DEVICE_NAMES` artifacts under untracked local project directories, regardless of tracking status. Depth matters: such a file at *any* depth blocks deleting every parent directory above it from PowerShell, because `Remove-Item` resolves the name to the Win32 device rather than to the file. (Git Bash's `rm -f -- <path>` deletes it correctly, and is what the sweep shells out to.)
  - **Prevention** — a static check fails the audit on any `> nul` / `2> nul` occurrence in `.ts`, `.js`, `.mjs`, `.sh`, `.ps1`, `.cmd`, `.bat`, or `.githooks/` files. `.md` is excluded, since the governance docs must quote the pattern in order to forbid it, and comment lines are stripped for the same reason. A line containing `nul-lint-ignore` is skipped — reserved for diagnostics that must quote what they forbid.

> **Note (root cause, resolved 2026-08-21)**: the recurring scaffold artifacts were traced to a physical `nul` file **inside `templates/co-deck/` itself** — a bundled script whose `bun build` output path resolved to `nul` on Windows. The template's own `.gitignore` (which lists `NUL`) hid it from `git status`, while `new-project.ts`'s `copyDir` — which ignores `.gitignore` — shipped it into every co-deck scaffold. Workspace source itself contains zero `> nul` redirects (the static check above enforces that), but a build tool's *output path* can produce the artifact without any redirect in source. Hence the layered defense: `new-project.ts` purges device-name files from the project at the variant-copy point, and `audit.ts` sweeps **all** top-level directories — tracked trees included, because a gitignored artifact in a template is invisible to review yet propagates to every scaffold.

#### 8.11 Error Handling Standard (ADR-0054)

**Use `scripts/lib/error-handling.ts` for error and exit paths in all workspace scripts.** ADR-0054 establishes the library as the standard; migration is incremental (opportunistic with functional changes).

- **Fatal conditions**: use `die(message, code)` from the library instead of raw `console.error(msg); process.exit(1)`.
- **Structured errors**: use `fatalError(ErrorPhase.X, code, message, details, remediation)` + `logError(err)` for complex failure points that need remediation hints.
- **Phase taxonomy**: pick the most specific `ErrorPhase` — generic (`SCRIPT_EXECUTION`, `FILE_IO`, `CLI_PARSING`, `AUDIT`, `LIFECYCLE`, `SECURITY`) or pipeline-specific (`VALIDATION`, `L3_SCAN`, etc.).
- **What NOT to do**: do not force normal output through the library; do not migrate scripts purely for consistency (migration rides along with functional changes per §8.3); do not remove existing structured errors from pipeline scripts.
- **L0+L1 scripts**: when migrating an L0+L1 script, sync the change to `templates/common/scripts/` in the same commit.

#### 8.12 Variant Script Inheritance (ADR-0050)

**Variant scripts inherit from `templates/common/`, never duplicate it.** ADR-0050 Part 1 codifies this: a script needed by more than one variant lives in `templates/common/scripts/` (or workspace-root `scripts/` for L0-only tooling); a `templates/co-*/scripts/` copy is only legitimate when genuinely variant-specific, and even then must compose common logic rather than re-implement it. `scripts/audit.ts`'s `checkVariantScriptDrift()` WARN check flags divergence from this rule.

#### 8.13 Computational Integrity

**Numeric outputs in deliverables must come from executed code, never from the model doing arithmetic.**

All numeric outputs in deliverables (aggregations, statistics, percentages, metric computations, counts and sums) must be computed by executed code (bun/TypeScript scripts or an equivalent validated tool) — never by the LLM performing arithmetic directly. AI-produced figures are estimates until script-verified, and must be labeled **approximate** where shown. For high-precision or safety-critical computation (aerospace, precision control, regulated finance), delegate to validated external tools per `docs/context.md` § Computational Integrity Standards.

#### 8.14 Accessibility (ADR-0065)

**Accessibility is a mandatory consideration for any user-facing software feature** (web apps, mobile apps, interactive CLIs, generated documents/templates) — not an optional enhancement. Backend/non-UI work is exempt only when the design doc or ADR states the exemption explicitly.

- **Baseline**: WCAG 2.1 AA, aligned with the Design Foundation contract and the `accessibility-audit` skill (axe-core, WCAG 2.1 AA; co-design).
- **Design docs MUST include an Accessibility section** (`docs/designs/<spec-id>-design.md` for user-facing features): target level (WCAG 2.1 AA), affected interaction areas (keyboard, screen reader, contrast, motion, touch), and the verification method.
- **ADRs MUST record accessibility impact** for features that affect user-facing interaction.
- **Baseline requirements**:
  - Keyboard operability — every interactive element reachable/operable by keyboard, no keyboard traps, visible focus indicator
  - Contrast — WCAG AA (4.5:1 normal text, 3:1 large text/UI components)
  - Semantic structure & ARIA — correct semantic HTML, accessible names for all controls (`aria-label`/`aria-labelledby` for icon-only controls)
  - Screen reader — meaningful reading order; names/roles/values exposed correctly
  - Status encoding — never color alone; always paired with icon and/or text (multi-encoded signals)
  - Motion — respect `prefers-reduced-motion`; no essential information lost when motion is disabled
  - Target size — adequate touch/target sizes where the platform warrants it
- **Verification**: use the `accessibility-audit` skill where available; otherwise a documented manual checklist covering the baseline items above.
- See [ADR-0065](../../docs/adr/0065-accessibility-standard.md) and `docs/context.md` § Accessibility Standards.

#### 8.15 Schema Governance

**Any database schema change requires an ADR before merge.**

- **Scope**: tables, columns, constraints, indexes, migrations, and any DDL/DML migration artifact that alters a persisted data contract.
- **ADR content**: motivation, schema diff, migration and rollback plan, and consumer impact (breaking-change assessment).
- **Relationship to project trigger lists**: projects MAY maintain a broader ADR trigger list (e.g., auth boundaries, MCP tool scope); the project list is authoritative within its project, and this baseline applies where no project list exists.
- **Origin**: promoted from the Projects/co-newbiz lifecycle rule to a workspace-wide baseline; decision record in `docs/designs/2026-09-09-schema-governance-adr-design.md`.

#### 8.16 UI Preview Verification (ADR-0070)

**User-facing web/app UI work is not complete until the UI was verified in a rendered preview.** Agents author UI without rendering it; layout and breakpoint defects (e.g. the 2026-09-10/11 co-newbiz fixed-width overlap and clipping bugs) are invisible in code review.

- **Minimum verification**: a rendered check at ≥ 2 breakpoints (at minimum the project's declared mobile and desktop baselines) and ≥ 1 key interaction exercised (the screen's primary state change, navigation, or form flow).
- **Evidence**: screenshots or automated visual-smoke output, attached to the design document or PR.
- **Style/tool neutrality** (ADR-0064/0066): the workspace prescribes no preview tooling and no visual expectations — tooling and the "key interaction" choice are declared by the project in its design SSOT.
- **Placement**: expressed as a process rule in `docs/design-foundation.md` (§2b rule 6, §7 validation contract) and as mandatory section G of the design-review checklist; design docs for user-facing web/app UI MUST include a Preview Verification note beside the ADR-0065 Accessibility section.
- **Exemption**: pure backend/non-UI deliverables are exempt only with an explicit statement (ADR-0065 convention).
- **Enforcement tier**: review-enforced today; a blocking evidence-presence gate is the expected Phase 2 (per-project opt-in, `designLint` schema pattern).
- See [ADR-0070](../../docs/adr/0070-ui-preview-verification.md) and `docs/designs/2026-09-11-ui-preview-verification-design.md`.

#### 8.17 Language Policy Enforcement Channels (cross-reference)

**The normative language policy is AGENTS.md § Language Policy; this section only documents how `scripts/validate-md-language.ts` enforces it.** A green validator result is a scanner-scope statement, not a guarantee that every byte of Korean in the tree was reviewed.

- **Official-path allowlist**: only allowlisted paths are scanned (agents/, skills/, templates/, docs/constitution/, docs/governance/, docs/designs/, platform `.claude/`/`.gemini/` skills and commands, and the root governance files); content outside these paths is out of scanner scope.
- **Fenced-content exemption (variant templates)**: fenced code blocks, inline code, and link targets are stripped before scanning, so substantive Korean inside fences (e.g. KO routing tables in variant templates) passes silently — authors still own its reviewability and translation-zone placement.
- **Locale-suffix exemption**: files matching `[._-]<locale>.(md|ya?ml)` (the `README_ko.md` pattern) and locale directories (`ko/`, `locales/ko/`) are excluded without any frontmatter declaration.
- **Declaration key**: `lang:` + `lang_reason: legal|source-material|proper-noun` in frontmatter is THE canonical exception declaration; `language: ko` (seen in some `templates/co-deck` agent files) is a legacy variant accepted only as an alias with a migration WARN — validator-side alias support tracked as ticket T-20260910-027. Protected paths (CLAUDE.md, GEMINI.md, CONSTITUTION.md, AGENTS.md, `*.context.md`) never permit the exception.
- See AGENTS.md § Language Policy (normative), `scripts/validate-md-language.ts`, and the explicit-exemption convention of [ADR-0065](../../docs/adr/0065-accessibility-standard.md).

#### 8.18 Context Commonization Review (ADR-0050)

**`templates/common/docs/context.md` is the SSOT for content genuinely shared by every variant. A variant's `docs/<variant>.context.md` adds only variant-specific content.** ADR-0050 established this one-directional inheritance rule for scripts (§8.12). This section extends it to context files. As the variant count grows, unrelated variants independently reach for the same wording. Left unmanaged, the duplication compounds project-by-project instead of being fixed once at the source.

- **Trigger**: review after scaffolding a new variant (the `create-variant` skill), and at minimum every 5 new variants or once per quarter, whichever comes first.
- **Detection**: `checkVariantContextCommonization()` in `scripts/audit.ts` (mirrors `checkVariantScriptDrift()`) flags `docs/<variant>.context.md` sections with high textual overlap across variants. The check is WARN-only. It is a first-pass heuristic that requires human judgment, not an auto-fix.
- **Decision (architect-owned)**: content shared by nearly all variants → promote into `templates/common/docs/context.md` via `scripts/promote-context-section.ts`; the version-footer sync in `upgrade-project.ts` then propagates it to every project automatically. Content shared by a subset → extract a shared skill, or a `docs/_common/` reference the affected variants opt into. Every project pays the cost of reading the shared file — irrelevant content there taxes variants that never needed it. Coincidental, likely-to-diverge similarity → leave alone. A high overlap percentage is a hint, not a verdict.
- **Diff before write**: `promote-context-section.ts` shows a per-variant diff before writing anything. Near-identical text can still carry a deliberate, load-bearing difference.
- See `skills/context-commonization-review/SKILL.md` for the full procedure, and [ADR-0050](../../docs/adr/0050-variant-script-inheritance-and-golden-reference-ssot.md) Part 3 for rationale, thresholds, and worked examples.

#### 8.19 Toolchain Version SSOT (ADR-0109)
**Every repository carries a root `toolchain.json` — the single hand-maintained machine SSOT for language runtime versions — and CI reads it via preinstalled node; never hardcode a runtime version in a workflow.** ADR-0109 (design `docs/designs/2026-11-30-toolchain-version-ssot-design.md`) closes the floating-pin drift incident: exact pins only (`bun` `X.Y.Z`, `node` `N`, `python` `X.Y[.Z]`; ranges like `1.4.x` and `latest` are forbidden), every `oven-sh/setup-bun` use consumes `bun-version: ${{ steps.toolchain.outputs.bun }}` from a `Read pinned toolchain` step (`node -p "require('./toolchain.json').bun"` — bun is not yet installed at read time and jq is not preinstalled on all runners), and a GENERATED `.tool-versions` shim (mise/asdf interop) rides beside the JSON — committed, never hand-edited, regenerated by `bun scripts/toolchain-check.ts --sync`; JSON↔shim drift is a check failure. `bun scripts/toolchain-check.ts` (delivered to every scaffold; run in CI) fails closed on violations. Runtime upgrades are one-value changes per repo; node matrix moves additionally require the owner to update branch-protection required check names in lockstep (procedure in the design/ADR). Node is a spawn-dependency where no setup step exists — setup-node steps (reading the JSON) are added only in repos whose CI really spawns node. Non-goals: shell (POSIX-compat + shellcheck conventions only), PowerShell (5.1/pwsh 7 dual-compat syntax convention), Rust (vendored hermes-agent in services/co-workspace docker runtime), perl/lua (false positives).

#### 8.20 Fixture Containment and Repository Integrity

**A test, fixture, or script run must never write outside its scratch root.** An untracked whole top-level directory at the repository root is fixture residue, and a run that mutates the repository's git configuration or creates commits under fixture identities aborts the sync. Repair the fixture; never relax the gate.

- **Enforcement**: `scripts/dev-sync.ts` step 4.88 (spawned-child integrity gate) re-reads the local git config after the last test-executing step and aborts on a repository config change or a rogue fixture-identity commit; step 6.4 (fixture-root hygiene residue gate) aborts on an untracked whole top-level directory. Both are BLOCKING.
- **Incident class**: the relative-`mkdtemp` fixture root that made a test resolve its scratch dir against the real repository (the `rm -rf Projects` class). The fixtures were made absolute; this rule makes the intent explicit so a new fixture cannot re-introduce it.

#### 8.21 AI Governance, Legal Compliance & IT Audit-by-Design

Every AI-capable design — any feature, template, project, or agent workflow that uses LLM/AI capabilities, processes personal data, generates public content, or lets agents act on systems — MUST screen legal and IT-audit obligations at design time and record evidence in `docs/ai-governance/assessment.json` against the schema SSOT (`docs/standards/ai-governance/assessment.schema.json`; delivered projects use `docs/ai-governance/assessment.schema.json`).

- **Mandatory legal/regulatory domains** (each `reviewed` with evidence or `not_applicable` with written rationale): labor law; personal information law; AI Basic Act (effective 2026-01-22); intellectual property/unfair competition; network/financial regulation (including external model data transfer/network separation); fair trade/labeling/advertising (algorithmic fairness, AI-generated-content labeling/watermark, advertising accuracy); industry-specific law.
- **Mandatory IT-audit design controls**: data governance (lineage/provenance, preprocessing history, bias assessment, de-identification, retention/deletion); audit logging/traceability (prompt/input, model version/config, inference/output, agent access, tamper-evident storage and retention); access control (least privilege, API-key lifecycle, agent read/write/delete permissions, human-in-the-loop for critical actions); model reliability/validation (hallucination controls, drift monitoring, adversarial/red-team testing, AI impact assessment, risk-management plan).
- **Risk tiers and human review**: derive `risk_tier` from declared triggers (schema `x-ai-governance.riskTriggers`). High-tier triggers require `legal_review.required = true` with `reviewer_role`, opaque `ref` (private record pointer/ID — never commit confidential legal material), and `reviewed_at`. Agents never provide legal advice; counsel/owner confirms.
- **Template scope**: a template assessment evaluates design-level controls (default permissions, HITL hooks, logging/audit hooks, secret/access posture, default model/prompt/config, output handling); a template delegates use, not its own behaviour: a template-scope row about use may be `delegated_to_project` (with `owner`, `reviewed_at` and a rationale naming the project obligation; a legal row also names the laws per jurisdiction and what the adopter must check); `access_control_hitl` describes the template's own behaviour and may not be delegated. Delegated obligations appear as `open` rows in the adopting project's seed. Project/workspace scope must resolve every row.
- **Gates**: beta→stable promotion requires readiness criterion R13 (`validate-variant-readiness.ts --deep --require-ready --record`); periodic inspection uses `bun scripts/ai-governance-audit.ts` (workspace/templates hosted weekly; fleet local weekly; Phase 2 `--mode enforce` is active per DEC-20261219-01). `open` rows block promotion and are reported as periodic gaps.
- **Canonical standard**: `docs/standards/ai-governance-and-audit-standard.md` (+ L1 delivered mirror in `templates/common/docs/standards/`).
