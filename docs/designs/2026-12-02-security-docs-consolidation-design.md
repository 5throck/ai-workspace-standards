# Design: Security Documentation Consolidation (root L0 + templates L1/L2)

- **Date**: 2026-12-02
- **Status**: implemented (2026-12-07; consolidation `bd6d92337`). One normative security home, `templates/common/docs/_common/security.md`; the variant `docs/security.md` copies that the upgrade never delivered are gone.
- **Author role**: template-architect
- **Baseline**: `origin/main` at `25075046d` (worktree HEAD equals `origin/main`; all `file:line` citations are against that commit)
- **Related**: ADR-0110 draft (no security-sensitive tickets), design `docs/designs/2026-12-02-no-security-sensitive-tickets-design.md` (draft in another worktree, not on `main`); ADR-0053 (docs propagation policy); `docs/designs/2026-09-11-upgrade-policy-coverage-design.md` (D5: `SECURITY.md` add-if-missing)

---

## 1. Problem

The owner reports that security-related Markdown is scattered across the
workspace root and the templates. ADR-0110 sets the principle this design
follows: **one normative home per rule; every other place links to it and does
not restate it.**

This design answers four questions:

1. Which files hold security policy or guidance today (§2)?
2. Where do they overlap or contradict each other (§3)?
3. What is the smallest target structure that gives every rule one home (§4)?
4. How does each change reach new variants, templates, and existing projects (§5, §6)?

**Short answer (stated honestly up front).** Most of the scatter is
legitimate. Agent roles, variant domain checklists, lifecycle records, and skill
mirrors are separate topics and must stay separate. The real defects are
smaller and specific:

- six variant copies of `docs/security.md` that the upgrade pipeline never
  delivers, together with the script bug that creates them;
- defects inside the common `docs/security.md`, including one direct
  contradiction with a tracked file;
- non-security "enforcement strategy" text duplicated in two `SECURITY.md` files;
- one verbatim restatement in `CONSTITUTION.md`;
- two contradicting rationales for the same dependency security floors.

The recommendation is a **targeted cleanup in two PRs, not a merge of all
security docs into one file** (§4.4 explains why a single file is wrong).

---

## 2. Inventory and classification

Method: `git ls-tree -r --name-only origin/main` filtered on
`secur|secret|vuln|threat|privacy`, plus `git grep` for security headings and
rule text (`secret`, `credential`, `.env`, `vulnerab`) in `CONSTITUTION.md`,
`docs/constitution/`, `AGENTS.md`, `docs/governance/`, `docs/guides/`, and
`templates/**`. Every path below exists at the baseline commit.

Excluded by rule: `docs/designs/`, `docs/reports/`, `docs/plans/`, `memory/`,
`tickets/`, `CHANGELOG.md` (these are history), and files that only share the
name stem.

Classes: **POLICY** (normative rule), **GUIDANCE** (how-to, checklist, rationale,
index), **ROLE** (agent definition), **RECORD** (history or lifecycle registry),
**UNRELATED**.

### 2.1 POLICY (24 rows)

| # | Path (lines) | Layer | Topic | Notes |
|---|---|---|---|---|
| P1 | `SECURITY.md` (1-37) | L0 | Vulnerability disclosure for this repo | :32-36 "Template Enforcement Strategy" is not a security rule (§3, C4) |
| P2 | `templates/common/SECURITY.md` (1-38) | L1 | Disclosure template for projects | :32-38 "Enforcement Strategy" restates the delivered-file rule (§3, C4) |
| P3 | `templates/co-architect/SECURITY.md` | L2 | Disclosure fork | :3 links to `docs/security.md` (the link-only pattern this design adopts); :17 hard-codes one repository URL (§3, C8) |
| P4 | `templates/co-price/SECURITY.md` | L2 | Disclosure fork | Differs from common only in the contact line and the "Supported" cell |
| P5 | `templates/common/docs/_common/security.md` (1-35) | L1 | Project data handling: never-commit list, sanitize policy, pre-commit scan | Flattened to `docs/security.md` in every project (§5) |
| P6-P9 | `templates/co-{architect,export,hr,news}/docs/security.md` | L2 | Same as P5 | **Byte-identical** to P5 (md5 `aea96453…`) |
| P10 | `templates/co-design/docs/security.md` (1-41) | L2 | P5 + "Dependency Overrides" section (:36-41) | The extra section contradicts L0 rationale (§3, C5) |
| P11 | `templates/co-price/docs/security.md` | L2 | P5 with em dashes instead of the mojibake hyphens | Typography-only diff (:9, :21-22, :26) |
| P12 | `AGENTS.md` §7 (:255-267) | L0 | Agent baseline: never log secrets, encoding vigilance, abuse detection | Outside the COMMON-AGENTS zone (zone is :163-198) |
| P13 | `templates/common/AGENTS.md` §7 (:262-270) + 16 `templates/co-*/AGENTS.md` | L1/L2 | Mirror of P12 | Section presence pinned by `scripts/validate-templates.ts:9539` |
| P14 | `CONSTITUTION.md` §11.3 (:835-840) | L0 | Prompt defense baseline | Restates two P12 bullets verbatim (§3, C3) |
| P15 | `docs/constitution/08-coding-guidelines.md:24` | L0 | Secrets Management Rule (load from env/keychain; `.env.sample` per repo) | Not delivered to projects (no COMMON-CONSTITUTION zone carries it) |
| P16 | `docs/constitution/01-folder-structure.md:61` | L0 | `.env.sample` committed, `.env` ignored | Structural rule, overlaps P15 and P5 |
| P17 | `docs/constitution/05.6-agent-lifecycle.md:24-28` | L0 | Agent security hold protocol | Bound to `validate-agents.ts` |
| P18 | `docs/constitution/06-skill-lifecycle.md:127-131` | L0 | Skill security hold protocol | Bound to `validate-skills.ts`; parallel wording to P17 by design |
| P19 | `docs/constitution/06.5-script-lifecycle.md:53-57` | L0 | Script security advisory protocol | Bound to the `SCRIPTS.md` registry column |
| P20 | `docs/governance/variant-contract.md:195-205` | L0 | Security-critical skills must live in platform-neutral `skills/` | Placement rule |
| P21 | `docs/governance/github-first-execution.md:80-95` | L0 | Bootstrap security requirements (AC-03) | Feature-scoped |
| P22 | `docs/governance/github-first-checksum-verification.md:138` | L0 | Checksum requirements (AC-03) | Feature-scoped, same feature as P21 |
| P23 | `docs/governance/variant/co-security/phases.md:63-69` | L0 (variant governance) | co-security engagement rules | Rule 3 "Secret hygiene" restates P5/P15 in one line |
| P24 | `templates/co-security/docs/authorization-registry.md` | L2 | Authorization registry for hub-delegated engagements | Consumed by `verify-authorization` and `delegate-to-hub` |

### 2.2 GUIDANCE (16 rows)

| # | Path (lines) | Layer | Notes |
|---|---|---|---|
| G1 | `docs/security/dependency-overrides.md` (1-61) | L0-only (ADR-0053 :47) | Rationale for the `hono` / `esbuild` floors in `package.json:65-68`; internal ID mismatch (§3, C5) |
| G2 | `docs/security/extends-chain-security.md` (1-326) | L0-only | Documentation of the extends-chain validator (modes, options, logging); tool documentation, not repo policy |
| G3 | `skills/security-scan/SKILL.md` + 5 root platform mirrors; `templates/common/skills/security-scan/SKILL.md` + 5 mirrors | L0/L1 | Procedure; claimed by `docs/templates/common-contract.json:101-105` (`common_skills.security-scan`) |
| G4 | `docs/governance/script-quality-gate.md:15-21` | L0 | Script review checklist |
| G5 | `.github/pull_request_template.md:21-27`; `templates/common/.github/pull_request_template.md` | L0/L1 | PR checklist; :27 names a `security/` folder that exists only in variants with a `security-monitor` agent |
| G6 | `docs/guides/hub-operator-guide.md` §2.2 (:48), §6.1 (:204) | L0 | Hub authorization gate and SEV1 path; **ADR-0110 edits §6.1** |
| G7 | `docs/guides/project-upgrade-guide.md:370` | L0 | Troubleshooting "security bootstrap check fails" |
| G8 | `docs/patterns/scheduled-jobs-runtime-pattern.md:112` | L0 | Secret-scrubbed output pattern |
| G9 | `docs/governance/version-registry-schema.md:71` | L0 | Security advisories field schema |
| G10 | `templates/co-security/docs/findings/security-checklist.md` (1-121) | L2 | Fleet assessment checklist (variant domain) |
| G11 | `templates/co-security/docs/external-web-security-checklist.md` (1-123) | L2 | External web assessment checklist (variant domain) |
| G12 | `templates/co-security/skills/security-audit/**` (16 files) | L2 | Offensive-security domain skill |
| G13 | `templates/co-develop/docs/privacy-design-checklist{,_ko}.md`; `templates/co-learning/docs/privacy-design-checklist{,_ko}.md` | L2 | Privacy design checklist; the EN pair differs only in the variant name (:74, :78) |
| G14 | `templates/common/docs/_common/README.md:12,26`; `README_ko.md:16` | L1 | Index rows for `security.md`; describe content it does not have (§3, C6) |
| G15 | `docs/index.md:37-40` | L0 | Index of `docs/security/` |
| G16 | `skills/explain-me/references/BUILD_GUIDE.md:384` | L0/L1 | "Prevent secrets in report data" for one skill |

### 2.3 ROLE (5 rows, 12 files)

| # | Path | Notes |
|---|---|---|
| R1 | `agents/security-expert.md` | L0-only; :47-59 review checklist is role-internal guidance |
| R2 | `templates/co-{abap,develop,game,price}/agents/security-monitor.md` | 4 files, all different (87-261 lines); variant-tailored |
| R3 | `templates/co-price/agents/security-auditor.md` | Variant role |
| R4 | `templates/co-utility/agents/security.md` | Variant role |
| R5 | `templates/co-security/agents/{red-team-lead,pentester,threat-modeler,patch-engineer,report-writer}.md` | Domain roles |

### 2.4 RECORD (6 rows)

| # | Path | Notes |
|---|---|---|
| D1 | `docs/security/A-11-completion-report.md` | Point-in-time completion report |
| D2 | `docs/lifecycle/agents/security-expert.md` | Lifecycle registry entry |
| D3 | `docs/lifecycle/skills/security-scan.md`; `templates/common/docs/lifecycle/skills/security-scan.md` | Template copy is generated (`generate-skill-lifecycle-records.ts` header) |
| D4 | `docs/lifecycle/templates/co-security.md` | Template lifecycle |
| D5 | `templates/*/docs/lifecycle/agents/security-*.md`, `templates/co-utility/docs/lifecycle/agents/security.md` | Variant lifecycle entries |
| D6 | `templates/co-architect/docs/designs/DOCS-001-design.md:111` | Design record that mentions `docs/security.md` |

### 2.5 UNRELATED (5 rows)

| # | Path | Why unrelated |
|---|---|---|
| U1 | `templates/co-{develop,game,price,security}/{.claude,.codex,.gemini}/…/security-check.md` | Thin command launchers ("load `agents/security-monitor.md`"); no policy text |
| U2 | `templates/co-safety/workflows/domains/functional/psm/trade-secrets-management/README.md` | Domain workflow about trade-secret law |
| U3 | `templates/co-news/**/01-sedaily-…-securities-2026.md` | Name-stem match ("securities") |
| U4 | `docs/guides/external-references.md:36` | External reference list |
| U5 | `templates/co-security/{.claude,.gemini,…}/skills/{finishing-a-development-branch,platform-*}` | Generic skills matched only by the directory name |

**Totals: 56 rows — 24 POLICY, 16 GUIDANCE, 5 ROLE, 6 RECORD, 5 UNRELATED.**

---

## 3. Overlaps, contradictions, cross-references

No secret values occur in any of these files. Findings cite lines only.

| ID | Finding | Evidence |
|---|---|---|
| **C1** | **Six variant `docs/security.md` copies are dead after the first upgrade.** `DOCS_OVERWRITE` reads only the common source, so variant overlays reach projects only at scaffold time. The next upgrade overwrites them with the common text or conflict-skips them. The coverage gate does not see this: it resolves the variant path to `OVERWRITE` and counts it as delivered. | `scripts/upgrade-project.ts:9997-10003` (`src = join(commonDir, "docs", "_common", fname)`); `scripts/lib/upgrade-policy.ts:805,886`; local fleet evidence: 16 of 17 `Projects/*/docs/security.md` equal the common file byte for byte, **including `co-price`**, whose variant copy differs. Only `Projects/co-design` keeps the variant text. |
| **C2** | **Root cause of the copies.** `project-to-variant.ts` classifies a project file as common-inherited only when the same relpath exists under `templates/common/`. A project's `docs/security.md` comes from `templates/common/docs/_common/security.md`, so the relpaths never match, and the file is always copied into the new variant as "variant-unique". The same class affects `docs/README.md` (4 variant copies). | `scripts/project-to-variant.ts:169` (common set built from raw template relpaths), `:222-228` (`isCommonInherited`); the inverse mapping already exists in `scripts/helpers/scaffold-markers.ts:538-543` (`flattenCommonRelPath`) |
| **C3** | `CONSTITUTION.md` §11.3 restates the Encoding Vigilance and Abuse Pattern Detection bullets of `AGENTS.md` §7 verbatim. Only the sentence naming `audit.ts` sections 3.6-3.8 is unique. | `CONSTITUTION.md:839-840` vs `AGENTS.md:266-267` |
| **C4** | The "Enforcement Strategy" sections in both `SECURITY.md` files are not security policy. The delivered-file rule already has homes in `templates/common/AGENTS.md:169` (COMMON-AGENTS zone, Local-Patch Registration) and `templates/common/agents/pm.md:94`. The `propagate-to-templates.ts` rule lives in `docs/constitution/06.5-script-lifecycle.md:18-20`. Root `SECURITY.md:34` also says pre-commit hooks "block direct changes to `templates/`". `scripts/hooks/pre-commit.ts` only warns about missing counterparts (:528-563), so this claim looks stale. | `SECURITY.md:32-36`; `templates/common/SECURITY.md:32-38` |
| **C5** | Two contradicting rationales for the same floors (`hono >=4.12.25`, `esbuild >=0.28.1`, identical in `package.json:65-68` and `templates/common/package.json:48-51`). The L0 doc cites one esbuild advisory (Windows path traversal, fixed in 0.28.1). The co-design copy cites a different advisory (dev-server CORS, fixed in 0.25.0) for the same floor. Inside the L0 doc, the hono row's CVE IDs do not match its own reference list. This design does **not** decide which is correct. That needs a security-expert check (OQ5). | `docs/security/dependency-overrides.md:13` vs `:25-27`, `:37`; `templates/co-design/docs/security.md:41` |
| **C6** | The common `docs/security.md` contradicts a tracked file. It says never to commit `.mcp.json` (:11), but `templates/common/.mcp.json` (secret-free, 111 bytes) is tracked and delivered as a live JSON-merged seed. The root `.mcp.json` is tracked too. The ignore file actually excludes `.mcp.local.json`. | `templates/common/docs/_common/security.md:11`; `git ls-files` lists `.mcp.json` and `templates/common/.mcp.json`; `templates/common/.gitignore:36`; `scripts/lib/upgrade-policy.ts:612-615` (comment: `.mcp.json` is "a live seed (JSON-merged)") |
| **C7** | Text defects in the common `docs/security.md`: a truncated placeholder at :21 and lost em dashes rendered as `-` at :9, :21-22, :26. The co-price copy has the correct dashes. The common README index says `security.md` covers "vulnerability reporting", which lives in `SECURITY.md`. | `templates/common/docs/_common/security.md:9,21,22,26`; `templates/common/docs/_common/README.md:12,26`; `README_ko.md:16` |
| **C8** | `templates/co-architect/SECURITY.md:17` hard-codes the variant hub repository's advisory URL. A project scaffolded from that variant would point reporters at the wrong repository. Common uses a relative link with an "update this link" note. | `templates/co-architect/SECURITY.md:17` vs `templates/common/SECURITY.md:15` |
| **C9** | The secrets rule is stated in four normative places at L0/L1: `08-coding-guidelines.md:24`, `01-folder-structure.md:61`, common `docs/security.md:11-12`, and `co-security/phases.md:63-69` (rule 3). Projects never receive the "load credentials from env/keychain" half (P15 is not in any COMMON-CONSTITUTION zone). | lines as cited |
| **C10** | Phase A prototypes (`create-variant`) receive a TODO `SECURITY.md` stub generated in code, not the common template. A stub that has never been filled in is itself a finding under the co-security fleet checklist. | `scripts/create-l3-scaffold.ts:605-622`; `templates/co-security/docs/findings/security-checklist.md:100` |

**Cross-references (who links to whom, who claims what):**

- `templates/co-abap/docs/co-abap.context.md:470` links to `security.md`. This is already the link-only form.
- `templates/co-architect/SECURITY.md:3` links to `docs/security.md`. This is the pattern to adopt in common.
- `docs/index.md:37-40` indexes all three `docs/security/` files. No other file links to them.
- `templates/co-security/docs/external-web-security-checklist.md` links to `findings/security-checklist.md`.
- Delivery contract: `docs/templates/common-contract.json` claims only `security-scan` (:101-105) among security assets. It claims **no** docs (top-level keys: agents, skills, commands, platform skills, scripts, platform settings). Docs delivery is governed by `scripts/lib/upgrade-policy.ts`, not the contract.
- `tests/unit/upgrade-policy.test.ts:107-109` pins `resolveClaim('docs/security.md') === 'OVERWRITE'`.

---

## 4. Target structure

### 4.1 One normative home per topic

| Topic | Normative home (projects) | Normative home (L0 root) | Everywhere else |
|---|---|---|---|
| T1 Vulnerability disclosure (channel, timelines, supported versions) | `templates/common/SECURITY.md` (variant fork allowed for the contact line only) | `SECURITY.md` | link-only |
| T2 Tracked-content and secrets handling (never-commit list, sanitize classes, credentials from env/keychain, pre-commit scan) | `templates/common/docs/_common/security.md` → `docs/security.md` | **Same file**: L0 docs link to `templates/common/docs/_common/security.md` (OQ1) | link-only (`08 §8.1`, `01 §1.2`, co-security phases rule 3, ADR-0110 definition pointer: see §7) |
| T3 Agent security baseline | `AGENTS.md` §7 (common + variants, pinned) | `AGENTS.md` §7 | `CONSTITUTION.md` §11.3 keeps only the `audit.ts` enforcement note plus a link |
| T4 Lifecycle security protocols (agent / skill / script) | n/a (L0 chapters) | 05.6, 06, 06.5 chapters as today | unchanged. Each protocol is bound to its own validator. |
| T5 Dependency security floors rationale | `docs/security.md` §Dependency Overrides (generic floors only) | link to the common section; detailed CVE notes stay in G1 or G1 becomes a stub (OQ2) | variant-specific gaps go to `docs/<variant>.context.md` |
| T6 Template delivery / enforcement mechanics | `AGENTS.md` COMMON-AGENTS Local-Patch rule (:169), `agents/pm.md:94` | `docs/constitution/06.5` | removed from both `SECURITY.md` files, replaced by a link |
| T7 Variant domain security (assessment checklists, authorization registry, privacy checklist, monitor roles) | the owning variant file | n/a | **not merged** (§4.3) |

### 4.2 Per-file disposition

| File | Disposition | Justification |
|---|---|---|
| `templates/common/docs/_common/security.md` | **Stays; becomes the T2 home.** Fix C6 (rule becomes "never commit `.mcp.local.json` or any MCP/agent config that carries a credential; tracked `.mcp.json` and `*.sample` files must carry zero secrets"). Fix C7 typography and the placeholder. Add "Secrets handling" (the P15 rule text). Add a generic "Dependency Overrides" section (floors only, reconciled per OQ5). Align the sanitize list with the ADR-0110 class names (§7). Link to `SECURITY.md` for reporting. | Only file delivered to every project with `OVERWRITE` semantics, so changes reach the fleet (§6). |
| `templates/co-{architect,export,hr,news}/docs/security.md` | **Remove** | Byte-identical to common; never delivered by upgrade (C1) |
| `templates/co-price/docs/security.md` | **Remove** after porting its typography to common | Same as above |
| `templates/co-design/docs/security.md` | **Remove** after porting: generic floors → common §Dependency Overrides; the playground nested-install gap sentence → `templates/co-design/docs/co-design.context.md` | Variant-specific facts belong in the variant context, which is delivered by `DOCS_MERGE` (`upgrade-policy.ts:883-885`) |
| `templates/common/SECURITY.md` | **Stays.** Replace :32-38 with one pointer line, modeled on `co-architect/SECURITY.md:3`: data handling → `docs/security.md`; delivered-file rule → `AGENTS.md`. | Keeps T1 pure; the rule already has a home (C4) |
| `SECURITY.md` (root) | **Stays.** Replace :32-36 with one link line to `docs/constitution/06.5-script-lifecycle.md`. Move the Windows exec-bit sentence there or drop it (OQ3). | Same as above; also drops the stale pre-commit claim (C4) |
| `templates/co-architect/SECURITY.md`, `templates/co-price/SECURITY.md` | **Stay** (variant forks). Optional: replace the hard-coded URL (C8, OQ4). | Disclosure contact is legitimately variant-owned |
| `CONSTITUTION.md` §11.3 | **Shrink to link-only** plus the unique `audit.ts` 3.6-3.8 enforcement sentence | C3 |
| `docs/constitution/08-coding-guidelines.md:24` | **Keep one sentence + link** to the T2 home | C9 |
| `docs/constitution/01-folder-structure.md:61` | **Keep** (structural fact: which files are committed) and **add a link** to the T2 home | Structural rule; fine as a pointer |
| `docs/governance/variant/co-security/phases.md:63-69` rule 3 | **Link-only** to the T2 home | C9 |
| `docs/security/dependency-overrides.md` | **Option A (recommended):** keep it as L0 detail (CVE notes), remove the restated floor list, and link to the common section. **Option B:** convert it to a stub. | ADR-0053:47 keeps `docs/security/` L0-only. Projects cannot link to it, so the project-facing text must live in common. |
| `docs/security/extends-chain-security.md`, `A-11-completion-report.md` | **Stay** | Tool documentation and history |
| `docs/index.md:37-40` | Update the description for G1 only if Option B is chosen | Index |
| `templates/common/docs/_common/README.md`, `README_ko.md` | Fix the `security.md` row description (C7) | Index accuracy |
| `.github/pull_request_template.md:27` (+ common copy) | Optional: qualify the `security/` line as "(projects with a security-monitor agent)" | G5; low value, owner choice (OQ6) |
| `scripts/lib/upgrade-policy.ts:803` | **Add `docs/security.md` to `SCAFFOLD_COMMON_OWNED_FILES`** | WS-07 then blocks variant copies (`validate-templates.ts:7179-7200`), and `new-project.ts:1239` skips any variant overlay. Prevents regrowth. |
| `scripts/project-to-variant.ts:222-228` | **Fix C2:** map `docs/<f>` to `docs/_common/<f>` before the comparison (reuse `flattenCommonRelPath` in reverse), or skip `SCAFFOLD_COMMON_OWNED_FILES` | Root-cause fix; also prevents future `docs/README.md` copies |
| `scripts/create-l3-scaffold.ts:605-622` | Optional: seed from `templates/common/SECURITY.md` instead of a TODO stub (OQ7) | C10 |
| All ROLE, RECORD, UNRELATED rows; P17-P22, P24; G2-G4, G6-G13, G16 | **No change** | Correct homes already, or out of scope |

### 4.3 Files that must NOT be merged

- **co-security domain docs (G10, G11, G12, P24).** These checklists describe how
  to assess other targets. The common `docs/security.md` describes how to keep
  this repository clean. They are different topics. Merging them into common
  would ship offensive-security procedures to all 16 variants, against the
  hub-and-spoke doctrine (`AGENTS.md:196`). The `verify-authorization` and
  `delegate-to-hub` skills consume the registry at its current path.
- **Privacy design checklists (G13).** These are variant domain deliverable
  guidance for personal-data consulting, not repo hygiene. The co-develop and
  co-learning pair is a candidate for the Context Commonization Review (ADR-0050
  Part 3) if a third variant needs it. That is out of scope here.
- **Security roles (R1-R5).** Each role is tailored to its variant (the four
  `security-monitor` files are all different). Roles are agent definitions under
  agent lifecycle governance, not policy documents.
- **Lifecycle protocols (P17-P19).** The parallel wording is intentional: each
  protocol is bound to a different validator and field.
- **`SECURITY.md` vs `docs/security.md`.** These stay as two files (§4.4).

### 4.4 Why not one security file

- `SECURITY.md` is the disclosure file that GitHub surfaces in the repository
  Security tab. GitHub reads it from the root, `docs/`, or `.github/` (per
  GitHub documentation; not re-verified in this session). Adding data-handling
  rules to it would bury the disclosure instructions.
- The two files have different upgrade semantics. `SECURITY.md` is
  `ADD_IF_MISSING` and forkable (`upgrade-policy.ts:565,872-874`; 14 of 17 local
  fleet copies are already forked). `docs/security.md` is `OVERWRITE`
  (`:805,886`). Merging them would either freeze the data-handling rules in
  forks or overwrite project disclosure contacts.

---

## 5. Delivery and risk analysis

| Mechanism | Relevant behavior | Effect on this design |
|---|---|---|
| `docs/templates/common-contract.json` | Claims no docs; `security-scan` at :101-105 | No contract change needed |
| `upgrade-policy.ts` claims | `docs/security.md` → `OVERWRITE` / `DOCS_OVERWRITE` (:805, :886); `SECURITY.md` → `ADD_IF_MISSING` / `GOVERNANCE FILES` (:565, :872-874); `docs/_common` is template-only (:686) | Common edits to `docs/security.md` reach every project. `SECURITY.md` edits reach **new projects only**. |
| `DOCS_OVERWRITE` pass | Source is common only (`upgrade-project.ts:10002`). An evolved project copy plus a changed template gives a CONFLICT disposition, default SKIP, and a non-zero exit (:10013-10030); `--disposition adopt-template` resolves it. | `Projects/co-design` (variant text) will hit this guard unless its copy matches its delivery baseline. Expect one conflict or overwrite there (§8). |
| `GOVERNANCE FILES` pass | Add-if-missing, variant-first source (`upgrade-project.ts:8399-8432`) | The `SECURITY.md` "Enforcement Strategy" text stays in existing project forks. This is accepted: the text is not a security rule and is harmless (OQ3). |
| Tree sync / prune | No deletion arm for docs: "project-only files are left alone (no deletion…)" (`upgrade-project.ts:1561`). `--prune-removed` covers only `scripts/`, `agents/`, `skills/` (:10119-10160). | Deleting the six **variant** copies leaves **no orphan**, because the project path `docs/security.md` stays claimed by common. Option B for G1 is L0-only (ADR-0053:47) and never delivered. **No stub, claim, or cleanup follow-up is needed.** |
| Coverage gate | `check-upgrade-coverage.ts --strict` (header :12-20) resolves claims per effective file | Today it reports variant `docs/security.md` as delivered `OVERWRITE` (blind to C1). After removal, the variant path disappears and the report becomes truthful. |
| Managed blocks | `AGENTS.md` COMMON-AGENTS (:163-198); COMMON-CONSTITUTION zones in `CONSTITUTION.md` → `templates/common/docs/context.md` (`propagate-to-templates.ts:1995-2015`) | This design edits **no** managed zone. §11.3 (`CONSTITUTION.md:835`) is outside all zones (zones are :120-131, :287-291, :576-584, :691-755). |
| Constitution scrub | `scripts/lib/constitution-scrub.ts` rewrites CONSTITUTION links in propagated files | Not triggered: no propagated file gains a CONSTITUTION link |
| Link checker | `validate-docs-links.ts` scans `docs/` root plus `templates/common/docs/**` by default, and variant docs with `--all` (header :6-22) | New anchors (`#secrets-handling`, `#dependency-overrides`) must exist before root links to them, which forces the PR order in §5.1 |
| Mirror / parity gates | `validate-templates.ts:9539` pins `AGENTS.md` §7 presence; WS-07 (:7179-7200) | §7 is not edited. WS-07 gains `docs/security.md` through the set change. |
| Unit tests | `tests/unit/upgrade-policy.test.ts:107-109, 449-463` | Add one assertion: `SCAFFOLD_COMMON_OWNED_FILES.has('docs/security.md')` |
| Lifecycle / registries | `scripts/SCRIPTS.md` versions for `upgrade-policy.ts` (lib) and `project-to-variant.ts`; `VERSION_MANIFEST.md`; `CHANGELOG.md`; `templates/CHANGELOG.md` | Normal `/sync` pipeline. Run `bun run test:unit` before `/sync` (script version bumps). |

### 5.1 PR plan (CLAUDE.md §9: root and templates in separate PRs)

**Two PRs, templates first.**

1. **PR-T (templates, L1/L2; CWD `templates/`)**
   - Rewrite `templates/common/docs/_common/security.md` (T2 home: §4.2 row 1).
   - Edit `templates/common/SECURITY.md` (pointer line replaces :32-38).
   - Fix `templates/common/docs/_common/README.md` and `README_ko.md` rows.
   - Delete the six `templates/co-*/docs/security.md` files.
   - Add the co-design playground gap sentence to `templates/co-design/docs/co-design.context.md`.
   - Optional: co-architect URL (OQ4), common PR template line (OQ6).
   - Variants need nothing else. No variant `AGENTS.md`, `pm.md`, or skill changes.
2. **PR-R (root, L0)**, after PR-T merges, because it links to the new common anchors and its WS-07 set change would fail while variant copies exist:
   - `CONSTITUTION.md` §11.3; `SECURITY.md` :32-36; `08 §8.1` link; `01 §1.2` link.
   - co-security `phases.md` rule 3 link.
   - G1 per OQ2, and `docs/index.md` if needed.
   - `scripts/lib/upgrade-policy.ts` (`SCAFFOLD_COMMON_OWNED_FILES`) and its unit test.
   - `scripts/project-to-variant.ts` C2 fix and its unit test.
   - Optional: `create-l3-scaffold.ts` (OQ7), root PR template line (OQ6).
   - Library propagation: `templates/common/scripts/lib/upgrade-policy.ts` is the published L1 copy (it carries the same :805 line). It is updated by the `/sync` L0→L1 publish step (`propagate-to-templates.ts`), not by hand. Verify the publish actually lands. Known gap: `/sync` does not deploy root instruction-file edits to `templates/common`. That gap concerns instruction files, not `scripts/lib`, but check the PR diff.

---

## 6. Propagation to variants, templates and upgraded projects

The table shows, for each changed file, how the change reaches each delivery
channel. Code citations are at the baseline commit.

**Channel legend.**

- **Scaffold**:
  - `new-project` flattens `docs/_common` into `docs/` (`scripts/new-project.ts:1214-1220`), then overlays the variant and skips `SCAFFOLD_COMMON_OWNED_FILES` (:1234-1239).
  - `create-variant` uses `scripts/create-l3-scaffold.ts`: Step 6 copies `docs/_common` into `docs/` (:764-771), and `SECURITY.md` is a generated stub (:605-622). Scaffold markers list `SECURITY.md` as a dedicated-step delivery (`scripts/helpers/scaffold-markers.ts:288, :350`).
  - `adopt-project` delivers through an `upgrade-project` subprocess (`scripts/adopt-project.ts:627-636`), so the upgrade rules below apply.
  - `project-to-variant` uses `scripts/project-to-variant.ts:222-228` (C2).
  - `promote-variant` follows the skill plus `scripts/l3-to-variant-pipeline.ts`.
- **Templates**: direct edit in PR-T. `templates/common/scripts/lib/*` changes only through the L0→L1 publish.
- **Existing projects**: `upgrade-project` (claims in §5). `project-resync` runs `upgrade-project … --dry-run --prune-removed` per fleet project (`skills/project-resync/SKILL.md:300`) and then applies it, so it inherits the same behavior.

| Changed file | New projects / new variants | Templates | Existing projects (upgrade, resync, adopt) | Stale-duplicate risk and remedy |
|---|---|---|---|---|
| `templates/common/docs/_common/security.md` (rewritten T2 home) | `new-project`: flattened to `docs/security.md`. `create-variant`: Step 6 copy. `adopt-project`: `DOCS_OVERWRITE` NEW. `project-to-variant`: after the C2 fix it is classified common-inherited and **not** copied into the variant. | Single copy in common | `DOCS_OVERWRITE` replaces the file. Evolved copies give a CONFLICT SKIP with non-zero exit; resolve with `--disposition adopt-template` or a port. | None: the path is unchanged, so there is no orphan |
| Six `templates/co-*/docs/security.md` (removed) | `new-project`: the variant overlay no longer exists; after PR-R, WS-07 plus `new-project.ts:1239` block re-adding it | Removed | No effect: upgrade never read them (C1). Existing projects keep `docs/security.md`, which is then overwritten with common. | None. `Projects/co-design` is the one copy with variant text and gets the ported content through common plus `co-design.context.md`. |
| `templates/co-design/docs/co-design.context.md` (gap sentence added) | Scaffold overlay | Edited in PR-T | `DOCS_MERGE` (`upgrade-policy.ts:883-885`), managed-block merge | None |
| `templates/common/SECURITY.md` (pointer replaces Enforcement Strategy) | `new-project`: copied (variant fork wins for co-architect, co-price). `adopt-project`: add-if-missing. `create-variant`: still gets the stub (OQ7). | Common edited; the two variant forks are untouched (they already lack the section) | **Not delivered** to projects that already have the file (add-if-missing). 14 of 17 local forks keep their text. | Accepted: the stale section is non-normative and harmless. Optional one-time fleet note through `project-resync` (OQ3). No stub or claim change, because overwriting `SECURITY.md` would clobber project disclosure contacts. |
| `SECURITY.md` (root) | n/a: L0-only file; projects get the common one | n/a | n/a | None |
| `CONSTITUTION.md` §11.3, `docs/constitution/01`, `08`, co-security `phases.md` | n/a: L0 governance; §11.3 is outside the COMMON-CONSTITUTION zones, so nothing propagates | n/a | n/a | None |
| `docs/security/dependency-overrides.md` (Option A or B) | n/a: L0-only (ADR-0053:47) | n/a | n/a | None |
| `scripts/lib/upgrade-policy.ts` (set change) | Affects `new-project` immediately (L0 script) | Published L1 copy via `/sync` publish | The project copy of the lib is a delivered script (scripts SYNC). The set is consumed only by `new-project.ts` and `validate-templates.ts`, both L0. Projects get the file but no behavior change. | None |
| `scripts/project-to-variant.ts` (C2 fix) | Affects future `project-to-variant` runs | Not published: `scripts/SCRIPTS.md:292` scopes it `L0` | n/a | Prevents regrowth |
| `templates/common/docs/_common/README{,_ko}.md` | Flattened | Common | `adopt-project` seeds them add-if-missing (`adopt-project.ts:978-981`). For upgrade, they fall under the `docs/` default SYNC or preserve list (`DOCS_PRESERVE` names `README.md`, `README_ko.md` at `upgrade-project.ts:10000`), so existing copies keep the old row text. | Cosmetic only; accepted |

**ADR-0110 consistency.** Every rule above ends with one normative text. The
data-handling text exists once, in `templates/common/docs/_common/security.md`.
L0 documents link to it, and projects receive it as `docs/security.md`. No
second copy is created at any layer.

---

## 7. Coordination with ADR-0110

Sources: draft design §6 (`…/agent-a916c0572a3d76a45/docs/designs/2026-12-02-no-security-sensitive-tickets-design.md:376-421`), §5.1 (:137-164), OQ1 (:511-514). No updated copy was found in any other worktree.

**Files that both efforts could touch:**

| File | ADR-0110 | This design | Conflict? |
|---|---|---|---|
| `AGENTS.md` (root) | §3.7.5 (:153-160), COMMON-AGENTS SEV sentence (:196) | none (§7 untouched; §11.3 links to §7) | No file edit overlap |
| `templates/common/AGENTS.md` + 16 variants | PR-2 zone sentence | none | No |
| `templates/common/agents/pm.md` (:92-100) | PR-2 adds the §5.1 exclusions | none | **Content overlap**: see below |
| `docs/guides/hub-operator-guide.md` §6.1 | PR-1 | none | No |
| `skills/delegate-to-hub/**` | PR-1 / PR-2 | none | No |
| `SECURITY.md`, `templates/common/docs/_common/security.md` | **not touched** by the ADR-0110 draft | PR-T / PR-R | No file conflict; content alignment needed |
| `scripts/SCRIPTS.md`, `VERSION_MANIFEST.md`, `CHANGELOG.md`, `docs/specs/registry.json` | pipeline registrations | pipeline registrations | Yes, the usual pipeline-file conflicts; resolved by sequential merges (CLAUDE.md Sequential Branch Dependency Rule) |

**Content alignment.** ADR-0110 §5.1 defines classes C1-C5 (client identity,
credential material, unfixed vulnerability detail, incident specifics, personal
data) for tickets. The common `docs/security.md` sanitize list (:18-26) covers
the same ground for all tracked files, with a vaguer list. Keeping both lists
would create two normative definitions.

Proposal:

- PR-T rewrites the sanitize list using the same five class names and allowed
  alternatives.
- ADR-0110's "definition pointer" in root `AGENTS.md` §3.7.5 and its `pm.md`
  text should link to `docs/security.md` (projects) or
  `templates/common/docs/_common/security.md` (L0) for the class list. Only the
  ticket-specific rules (ACK, `PRIV-` pointers, SEV channel) stay in ADR-0110's
  own homes.

**Merge order (recommended):**

1. **PR-T (this design)**. It touches no ADR-0110 file, and it creates the class list that ADR-0110 can link to.
2. **ADR-0110 PR-1 (root)**. §3.7.5 links to the class list.
3. **ADR-0110 PR-2 (templates)**. `pm.md` links instead of restating.
4. **PR-R (this design)**.

If the owner rules ADR-0110 first, the order becomes ADR-0110 PR-1, PR-2, then
PR-T, PR-R. A small follow-up inside PR-T then converts any C1-C5 restatement in
`templates/common/agents/pm.md` into a link. Either order is conflict-free at
file level. Only the pipeline files need a rebase between merges.

---

## 8. Acceptance commands

Run from the workspace root after each PR.

```bash
# PR-T (templates)
bun scripts/validate-templates.ts                 # 0 errors; WS-07 still passes (set unchanged until PR-R)
bun scripts/validate-docs-links.ts --all          # no new broken links in templates/*/docs
bun scripts/check-upgrade-coverage.ts --strict    # exit 0; no templates/co-*/docs/security.md rows remain
git ls-files 'templates/co-*/docs/security.md'    # expect empty
bun scripts/audit.ts

# PR-R (root)
bun run test:unit                                  # includes the new SCAFFOLD_COMMON_OWNED_FILES and project-to-variant assertions
bun scripts/validate-templates.ts                  # WS-07 now covers docs/security.md; 0 errors
bun scripts/validate-docs-links.ts                 # root links to templates/common/docs/_common/security.md anchors resolve
bun scripts/audit.ts
```

**Delivery proof: fresh scaffold.** This uses the E2E harness, which manages its
own scaffold targets.

```bash
bun scripts/test-new-project.ts --all-variants     # existing suite stays green
bun scripts/test-new-project.ts PmStub-co-design --variant co-design --platform all --yes
cmp Projects/PmStub-co-design/docs/security.md templates/common/docs/_common/security.md   # identical
test ! -e Projects/PmStub-co-design/docs/_common && echo "flattened"
grep -n 'docs/security.md' Projects/PmStub-co-design/SECURITY.md || echo "co-design has no SECURITY.md fork: common copy expected"
grep -c '^## Dependency Overrides' Projects/PmStub-co-design/docs/security.md                # 1
```

Clean up the stub project only after a dry-run listing
(`ls -la Projects/PmStub-co-design`), per the `AGENTS.md` §7 destructive-operation rule.

**Delivery proof: upgrade dry-run on existing projects.** This is read-only.

```bash
bun scripts/upgrade-project.ts Projects/co-design --variant co-design --dry-run
#  expect under "--- OVERWRITE: docs/_common/ (governance files) ---": docs/security.md diff + overwrite
#  (or one CONFLICT DISPOSITION line if the project evolved the file; resolve with --disposition adopt-template=docs/security.md)
bun scripts/upgrade-project.ts Projects/co-hr --variant co-hr --dry-run
#  expect docs/security.md overwrite (project copy equals the pre-change common text)
grep -rl '^## Sanitize Policy' Projects/*/docs | sort
#  after a real upgrade: exactly one hit per project, at docs/security.md; no second security doc
```

---

## 9. Rollback

- **PR-T**: revert the PR. Variant copies return as before. Projects that were
  already upgraded keep the new common text until the next upgrade restores the
  old text (`OVERWRITE`). No data loss, because the content is template-owned.
- **PR-R**: revert the PR. The `SCAFFOLD_COMMON_OWNED_FILES` entry and the
  `project-to-variant` fix revert together. The published L1 lib copy reverts
  through the next `/sync` publish. The doc link edits are text-only.
- Neither PR changes the policy claim of any path (`OVERWRITE` and
  `ADD_IF_MISSING` stay as they are), so no delivery baseline needs repair.

---

## 10. Honest scope statement

- **The best outcome is smaller than "consolidation".** No new file, no new
  directory, no single merged security document. The work is: delete six dead
  duplicates and fix their root cause; fix one contradiction (C6) and two
  inconsistencies (C5, C7) in the project-facing policy; convert three
  restatements to links (C3, C4, C9).
- **Doing nothing** is defensible for C3, C4, and C9 (low harm).
- **Doing nothing is not recommended** for C1/C2 (variants keep growing dead
  copies), C5 (two contradicting CVE rationales), and C6 (a project agent
  following the policy literally would try to un-track a delivered file).
- If the owner wants the minimum, do PR-T without the optional rows, plus the
  two script lines in PR-R.

---

## 11. What could not be verified

- Which of the two esbuild advisories, and which hono CVE IDs, are correct (C5).
  This needs security-expert review against the vendor advisories. No network
  lookup was done.
- That the local `Projects/*` checkouts match their remotes. The fleet hash
  evidence (16 of 17 identical `docs/security.md`, 14 of 17 forked `SECURITY.md`)
  is from the local working copies.
- Whether `Projects/co-design` will hit the `DOCS_OVERWRITE` evolved-copy guard
  or a clean overwrite. That depends on its delivery baseline in
  `.claude/last-upgrade-delivery.json`, which was not read.
- How `promote-variant` / `l3-to-variant-pipeline.ts` handles `docs/security.md`
  was not traced. WS-07 (after PR-R) is the backstop.
- The exact output path of the `test-new-project.ts` stub scaffold in §8. The
  invocation is modeled on `scripts/test-new-project.ts:183`; the
  `Projects/PmStub-co-design` path is assumed, not observed.
- Whether the L0→L1 publish in `/sync` propagates `scripts/lib/upgrade-policy.ts`
  in the same PR. This needs confirmation on the PR-R diff.
- The GitHub `SECURITY.md` lookup locations (§4.4) come from vendor
  documentation and were not re-verified in this session.
- No acceptance command was executed. This is a design-only change.

---

## 12. Owner questions

1. **OQ1.** Accept `templates/common/docs/_common/security.md` as the single
   normative home for tracked-content and secrets rules, with L0 constitution
   chapters linking into the template file? The alternative keeps a separate L0
   text and accepts two copies.
2. **OQ2.** `docs/security/dependency-overrides.md`: Option A (keep it as L0 CVE
   detail and link to the common floor list) or Option B (stub)?
3. **OQ3.** Root `SECURITY.md` Windows exec-bit sentence: move it to
   `docs/constitution/06.5` or drop it? Is a one-time fleet note about the stale
   "Enforcement Strategy" text in forked project `SECURITY.md` files wanted, or
   is it accepted as harmless?
4. **OQ4.** Replace the hard-coded advisory URL in
   `templates/co-architect/SECURITY.md:17` with the common relative-link form?
5. **OQ5.** Assign security-expert to reconcile the esbuild and hono advisory
   IDs before PR-T writes the common floor section?
6. **OQ6.** Qualify the PR-template `security/` checklist line, or leave it?
7. **OQ7.** Seed Phase A prototypes from `templates/common/SECURITY.md` instead
   of the TODO stub in `create-l3-scaffold.ts`?
8. **OQ8.** Merge order with ADR-0110: this design's PR-T first (recommended),
   or ADR-0110 first, followed by a link-conversion follow-up?
9. **OQ9.** Fix the same C2 root cause for `docs/README.md` (4 variant copies)
   in PR-R, or file it as a separate ticket?
