# Stable operational readiness — design

- **Date**: 2026-12-07
- **Ticket**: T-20261005-022 (machine enforcement of `status: stable`)
- **Status**: implemented
- **Source**: ADR-0099 §6 left machine enforcement to T-20261005-022; the promotion checklist criteria were partly
  generator boilerplate, so "stable" had no operational definition.
- **Related**: ADR-0099 (template migration admission policy), ADR-0026 (template version policy),
  ADR-0092 (co-workspace Team Gateway), ADR-0074 (design gate), ADR-0110 (private reporting),
  `skills/promote-variant/SKILL.md`, `docs/lifecycle/README.md`,
  `docs/designs/2026-11-21-co-utility-dedup-and-adoption-role-design.md` (VRG predecessor)

## Problem

`variant.json status: "stable"` is the workspace's strongest template claim (ADR-0026 keys the version policy on it),
but nothing defined what stable *means operationally*. Two distinct questions were conflated:

1. **Admission** — was this variant allowed to become stable? (ADR-0099: migration fast-track, beta-window waivers.)
2. **Readiness** — can this template be used to run a project *today*?

ADR-0099 answered (1) and explicitly deferred (2)'s machine enforcement to T-20261005-022. The existing
`validate-variant-readiness.ts` (v1.2.0, VRG) only checked structural consistency: declared agent/skill files resolve,
`PROMOTION_CHECKLIST.md`/`README.md`/`AGENTS.md` exist, `country_config` is coherent. A variant could pass VRG while its
template could not be scaffolded, its delivered docs were unfinished, or its own web app had no runbook.

The second gap is new: two stable templates ship runnable web apps (`co-design` playground, `co-game` four game apps),
and the workspace root ships a real service (`services/co-workspace`, ADR-0092). Template validity is not service
operability. An app with no restore test, no operator runbook and no health story is not "stable" in any useful sense.

## Decision

Extend `scripts/validate-variant-readiness.ts` (the existing VRG entry point — one gate, one name, no parallel checker)
into a three-scope readiness evaluator with a recorded report and a hard gate at the stable transition.

### Report model and gate

- `--readiness` evaluates the criteria below; `--deep` adds the expensive instantiation row; `--record` writes
  `docs/lifecycle/readiness/<variant>.json` (variant scope) or
  `docs/lifecycle/readiness/workspace-service-<name>.json` (workspace service scope).
- `--all` evaluates **every** `templates/co-*` (16 today) and prints each template's `variant.json status`. Stable
  templates gate; `beta` / `draft` / `planned` / `deprecated` templates are **reported for visibility only** and never
  gate anything.
- `--require-ready` makes a beta template's FAIL block the run (exit 1). This is the promotion-intent flag: Phase B of
  `promote-variant` uses it before flipping `status` to `stable`.
- `validate-templates.ts` gains `RDG-01` (readiness gate): for a `status: stable` variant it FAILs when
  (a) a recorded report has any FAIL, (b) the report predates the stable transition
  (`checkedAt` < `lifecycle.statusSince`), or (c) no report exists and the promotion date is on/after the amendment
  date (2026-12-07). Reports for pre-amendment stable variants are grandfathered with a WARN so the gate does not
  retroactively redden `main`; the follow-up audit records them.
- Report freshness is date-based (`checkedAt` vs `statusSince`), so re-flipping stable without re-running readiness is
  caught. The report is committed, so CI enforces it in every checkout.

**Why a recorded report and not a live recompute in `validate-templates`:** RDG-01 runs for every variant in every
`validate-templates` invocation (including the nightly scaffold E2E). Re-running the upgrade dry-run and the fleet scan
12× on every invocation is not viable. The recorded report is the transition-time evidence; the full recompute is one
command (`--all --readiness`) and runs in the periodic audit.

### Scope A — template operational readiness (all variants; gate = stable)

Detection is not hardcoded: each row reads the actual artifact or runs the actual gate.

| ID | Criterion | Measurement (real evidence) | FAIL condition |
|----|-----------|-----------------------------|----------------|
| R1 | **Targetable by `new-project`** | Read `variant.json` (name/status/required fields, `name === dir`), the variant's platform skeleton, and `templates/common`; check `consumption !== "adoption-only"` | Manifest invalid, or name/dir mismatch, or adoption-only (whole base section SKIPs) |
| R2 | **Template validity** | `bun scripts/validate-templates.ts --variant <v> --json` | ≥1 error whose variant is `<v>` |
| R3 | **Variant claims** | `bun scripts/validate-variant-claims.ts --template <v>` | Non-zero exit |
| R4 | **Upgrade readiness** | Representative fleet project (`Projects/*` whose `template-version.txt` declares `variant=<v>`): `bun scripts/upgrade-project.ts <project> --dry-run --yes` | Exit ≠ 0, or any unresolved `CONFLICT DISPOSITION (SKIP)` / `TOMBSTONE (SKIP)` / `DELIVERY CONFLICTS` row. SKIP when no project is present |
| R5 | **Delivery completeness** | `bun <fleet-root>/scripts/fleet-script-parity.ts --json`; `deliveryGaps` filtered to the representative project | Any delivery-claimed common script absent from that project. SKIP when no fleet checkout (worktree without `Projects/`) |
| R6 | **Skill/agent registration** | Skill dirs: `SKILL.md` frontmatter (`name`, `description`, `scope`, semver `version`); variant-owned skills have `templates/<v>/docs/lifecycle/skills/<name>.md`; `variant.json agents[]` resolve and have `templates/<v>/docs/lifecycle/agents/<name>.md`; `.claude/skills` name set equals each `PLATFORM_MIRROR_DIRS` mirror (honoring `mirror-parity: skip`) | Any missing/malformed record, unresolved declaration, or mirror gap |
| R7 | **Instantiation + test baseline** (`--deep`) | Scaffold a throw-away project into the OS temp dir, then `bun scripts/test-runner.ts all` inside it | Non-zero exit, unless `readiness_declarations.test_baseline_optout` is declared (reason required). SKIP in the fast profile |
| R8 | **Docs completeness** | `docs/<v>.context.md`, `docs/user-guide.md`, `docs/user-guide_ko.md`, `docs/phase-definitions.md` exist; placeholder scan (`{{…}}`, `<PROJECT_NAME>`, `TODO:`, `TBD`, `FIXME`) over those files, excluding fenced code | Any missing file or unresolved placeholder |
| R9 | **External deps** | No `external-deps.json` → SKIP. Else `bun scripts/external-deps.ts verify --manifest-only --project <target> --json` against the representative project when present (template dir otherwise) | Any manifest/license finding (`V1`, `V2`, license). `V3` (install-dir gitignore) is a project-provisioning arm, evaluated only against a project |
| R10 | **Country profiles** | When `country_config.supported` is non-empty: each code has `<profiles_dir>/<CODE>.md` with frontmatter `code: <CODE>` | Missing profile or frontmatter mismatch. SKIP when `supported` is empty |
| R11 | **Admission attestation** | `docs/lifecycle/templates/<v>.md` exists and carries a Phase History row; the checklist Review History carries a basis row (`ADR-0099` when the checklist uses the waiver vocabulary); no criterion row marked `N/A per ADR-0099` may also read Done/Complete/Met/`[x]` | Missing record/attestation, or a waived criterion claimed as met |

**Proposed criteria that were changed or dropped**

- `docs/context.md` (proposed #8) → **dropped and replaced** with `docs/<variant>.context.md`. No variant ships
  `docs/context.md`; WS-07 actively forbids a variant-local `context.md` (the common contract owns it). The proposed
  path would have failed every variant.
- `bun scripts/new-project.ts … --dry-run` (proposed #1) → **replaced**. `new-project.ts` has no `--dry-run` flag, so the
  proposed command does not exist. R1 checks targetability from the discovery inputs; the real instantiation is R7
  (`--deep`), which scaffolds for real. Adding a dry-run mode to a core 2,400-line scaffold script was rejected as
  scope-risky for a readiness feature.
- `test-suites.json` "where used" (proposed #7) → **clarified**. `test-suites.json` is project-owned and is *not*
  delivered by any template (`test-runner.ts` v1.19.0 header), so no template can declare it. R7 now means: instantiating
  the template yields a project whose `test-runner.ts all` passes; a template that genuinely has no runnable suite
  declares `readiness_declarations.test_baseline_optout` with a reason.
- Everything else (R2–R6, R9–R11) was verified against real artifacts and kept.

### Scope B — service-bearing template readiness (conditional; gate = stable + detected)

**Detection rule** (scan the template root, excluding `node_modules`, `.git`, `dist`, `build`, `coverage`, `.next`,
`.turbo`, `external`, `.sandbox`):

1. `playground/index.html`, or `playground/vite.config.{js,ts,mjs,mts}`;
2. `projects/*/vite.config.{js,ts,mjs,mts}` or `projects/*/index.html` (depth-1 children);
3. a root directory named `app/`, `apps/`, `services/`, `server/` or `api/`;
4. a root `Dockerfile*` or `docker-compose*.yml` / `compose*.y*ml`;
5. a root `package.json` whose `dependencies` or `devDependencies` include a runtime web/server framework
   (`express`, `fastify`, `koa`, `@hapi/hapi`, `@nestjs/core`, `next`, `nuxt`, `hono`, `elysia`, `socket.io`, `ws`,
   `@apollo/server`, `apollo-server`, `graphql-yoga`, `serve-handler`, `http-server`, `electron`).

Any marker → the section is in scope. No marker → the whole section is one SKIP row. (Measured today: `co-design`
markers `playground/index.html` + `playground/vite.config.ts`; `co-game` markers `projects/{pacman,portal,bubble-bobble,donkey-kong}`
— four apps, three with `vite.config.ts`, all four with `index.html`.)

| ID | Criterion | Measurement | FAIL condition |
|----|-----------|-------------|----------------|
| S1 | **Security** | (a) `bun scripts/dependency-audit.ts` with cwd = template root (SKIP when no auditable lockfile); (b) no committed non-sample `.env`, no secret value from a committed `.env*` present in `dist`/`build`/`out`/`.next/static`, and no secret-looking key prefixed `VITE_`/`NEXT_PUBLIC_`/`PUBLIC_`; (c) effective CI (variant `.github/workflows/*.yml`, else `templates/common`'s) carries a security/dependency-audit/secret-scan job, or `service_declarations.ci_security` declares why not; (d) when auth markers exist (auth deps, session/JWT env keys, `auth.ts`), a doc section matching auth/sign-in/session exists | Any leak, any missing CI security coverage without declaration, auth present but undocumented |
| S2 | **CI/CD** | (a) effective CI references the detected app path and a build/test command, or `service_declarations.ci_build`; (b) a deploy procedure exists (docs/README/compose); (c) a rollback procedure exists, or `service_declarations.rollback`; (d) every detected app `package.json` declares `name` + `version` (artifact identification) | Any missing without declaration |
| S3 | **Backup & recovery** | Data store from `service_declarations.data_store`, else detected (sqlite/better-sqlite3/prisma/pg/mysql/mongo/redis deps, `data/` usage). Stateless needs `data_store: "none"` + `stateless_reason`. Stateful needs `backup_doc` (or a backup/restore doc) **and** `restore_test` carrying a `YYYY-MM-DD` date + evidence | Stateful without backup procedure or restore record; stateless without reason |
| S4 | **User manual** | `docs/user-guide.md` (or `service_declarations.user_manual` path) references at least one detected app path | No end-user doc covering the app |
| S5 | **Operator runbook** | `docs/operations.md` / `docs/runbook.md` (or `service_declarations.runbook`) covering ≥6 of: deploy, credentials/rotation, backup, restore, upgrade, incident/escalation, known limitations; linked from `README.md` | Missing runbook, <6 topics, or not linked |
| S6 | **Observability** | Health endpoint/healthcheck present; structured logs present (logger dep or JSON log call); error path present (error-reporting dep/handler/doc). A purely static app may declare `observability: "static"` | Any missing without declaration |
| S7 | **Web-facing quality** | A11y evidence (`docs/reports/*a11y*`, `*accessibility*`, or `service_declarations.a11y`) **and** i18n handling (i18n dep/config or `service_declarations.i18n`) | Missing a11y evidence or i18n statement |
| S8 | **Third-party/licensing** | `THIRD_PARTY_NOTICES*` / `NOTICE` / `docs/third-party*` / `service_declarations.third_party`, or every app `package.json` carries `license` | No licensing statement |

**Dropped/considered:** rate limiting, CORS/security headers and offline behavior were considered as separate rows and
not added — each is either already covered by S1(a/d) docs or would need runtime probing the template cannot provide
(offline behavior), which would be a placeholder check. Data retention is covered by the workspace service's W7, where
a persistent tenant store actually exists.

**Declarations** live in `variant.json.service_declarations` (optional object). A declaration never *replaces* a check
that can be measured; it only supplies the fact the scanner cannot infer (why no CI security job, that an app is
static, the restore-test date).

### Scope C — workspace service readiness (`services/*`)

**Shape decision:** a separate **sub-report** inside the same script (`--workspace-service [--all]`), not a per-template
criterion. Rationale: the objects are different (a workspace-owned deployed service vs a template that may instantiate
one), the evidence lives outside `templates/`, and the outcome is a different gate posture. It shares the script, the
criteria vocabulary, the report directory and the ADR amendment.

| ID | Criterion | Measurement | FAIL condition |
|----|-----------|-------------|----------------|
| W1 | **Security** | CI dependency-audit leg covers the service path; `.env.sample` + a security/config doc section exist; auth model documented and matching `src/auth*`; container `USER` is non-root; Dockerfile `ARG`/`ENV` carries no credential default | Any missing |
| W2 | **CI/CD** | CI job builds/typechecks the service and validates compose; deploy procedure documented; rollback documented; pin strategy stated and tracked by a drift workflow | Any missing |
| W3 | **Backup & recovery** | Data store + location documented; automated backup with a retention policy; restore test recorded with a date | Missing backup policy or restore record (no stateless exemption: the store is persistent) |
| W4 | **User manual** | A non-developer end-user guide doc exists | Missing |
| W5 | **Operator runbook** | Runbook doc with the seven topics, linked from README | Missing or incomplete |
| W6 | **Observability** | Health endpoint; structured logs; a documented way to see failures | Any missing |
| W7 | **Data handling** | Data classes, retention, deletion path documented | Any missing |
| W8 | **Migrations** | Schema versioning present in code; upgrade and rollback documented | Missing |

**Gate posture: report-only at the root.** `audit.ts` runs the workspace-service section and prints PASS/FAIL with
evidence, but a FAIL is a WARN, not an error. Reason: the service is currently short of a runbook, backup policy and
restore test; making `/sync` hard-fail on day one would block every unrelated landing. Promotion condition: once the
service reaches 0 FAIL (its own follow-up audit), flip the `Warn` to `Fail` in `audit.ts` — one-line change, same check.

### Audit scope and reporting

`--all` covers all 16 templates and prints each `variant.json status`. 12 stable, 4 beta (`co-architect`, `co-learning`,
`co-price`, `co-utility`). Beta FAILs are reported and never gate. `co-learning` is **beta** (lifecycle `review` since
2026-10-06, beta-first per ADR-0099 §5) and is not a stable-readiness candidate in this wave.

### Recorded workspace finding — expected by design (owner ruling 2026-12-08)

`Projects/co-newbiz/template-version.txt` declares `variant=co-newbiz`, but `templates/co-newbiz` has never existed
(`git log --all -- templates/co-newbiz` is empty). That is a workspace-integrity fact, not a template criterion, so the
readiness audit reports it in a separate `workspaceFindings` array (and `--all` / `--workspace-service` print it) rather
than as a per-template row. The governance record is ticket T-20261207-022.

**Owner ruling (2026-12-08): the finding is expected by design, not a defect, and does not use dispositions (a) or (b).**
co-newbiz is an unpromoted Phase A L3 prototype. A **self-declared Phase A project** — `variant.json` `name` equal to the
`template-version.txt` `variant=` value, `phaseAComplete: false`, `promotionHold.hold: true` — is an **accepted shape**,
not a broken template. The `variant=` identity is correct `create-l3-scaffold.ts` output (`:1212-1222`); the absent
template directory *is* the Phase A state. Therefore:

- **Do not "fix" this finding by creating `templates/co-newbiz`.** Doing so would promote the project without the
  owner's explicit permission.
- **Do not rewrite the project's `variant=` line.** The identity is not a mislabel.
- Promotion stays held by the standing directive of 2026-08-29 (`variant.json` `promotionHold` + `PROMOTION_CHECKLIST.md`
  ⛔ header). The finding remains visible and harmless until the owner promotes the project, at which point
  `l3-to-variant-pipeline.ts` creates the template and the finding clears by itself.

This section is the ruling of record: a future reader must not re-open the disposition.

### Template-less names (T-20261207-022) and the v1.2.0 defects this rewrite closes

`--variant co-newbiz` (and `--dir` on a project whose declared variant has no template) reports
`SKIP not-a-template: no templates/co-newbiz (self-declared project variant; see T-20261207-022)` and exits 0 —
not `variant-json-missing`, not a crash, never a FAIL. A self-declared L3 prototype is not a broken template.

Three defects in the landed v1.2.0 are closed by this rewrite:

1. **Doubled path in the missing-manifest message** — v1.2.0 prefixed `templates/` to a path that already
   contained it (`templates/templates/co-newbiz/variant.json`). Structural findings now name
   `templates/<v>/variant.json` exactly once (pinned by an exact-string test).
2. **`--all` was not implemented** — now implemented with `--json`, a per-template row carrying
   `variant.json status` and PASS/FAIL/SKIP, and a status-grouped summary (stable gates, everything else
   reports).
3. **Template-less variant read as a path error** — replaced by the distinct `not-a-template` SKIP verdict.

The 2026-12-08 template audit found two more defects, fixed here: the country-default
arm was INVERTED (it warned on the ADR-0057/ADR-0091-mandated `default: null`; it now warns
only on a non-null or absent default), and the agent-orphan arm walked nested
`agents/_shared/**` / `agents/domains/**` trees that the roster contract exempts (now
top-level only, matching `validate-templates` B-03a).

Also found while re-reading v1.2.0: the script executed its CLI at module top level (no `import.meta.main`
guard), so it could not be imported for tests; `--json` reported a `ready` boolean but had no criterion
detail; `country_config.supported` was only cross-checked when `docs/countries/` already existed (a missing
profile for a declared code passed silently — now R10); and the structural checks never ran the real gates
(validity, claims, upgrade, delivery), which is the substance of the readiness layer below.

## Trade-offs considered

| Option | Pro | Con | Decision |
|--------|-----|-----|----------|
| Extend `validate-variant-readiness.ts` | One gate, existing callers (VRG-01, `new-project` preflight) | Larger file | **Chosen** |
| New `validate-stable-readiness.ts` | Clean separation | Two overlapping "readiness" concepts; two gates to wire | Rejected |
| Live recompute inside `validate-templates` | No stale-report risk | 12 upgrade dry-runs + fleet scans per invocation | Rejected |
| Report + freshness date in `validate-templates` | Cheap CI gate, explicit evidence | A forged/hand-edited report could pass until the next audit | **Chosen** (audit recomputes) |
| Hard-gate workspace service from day one | Strongest | Blocks all root sync on unrelated work | Report-only now, gate after the service audit |

## Files changed

| File | Action | Description |
|------|--------|-------------|
| `scripts/validate-variant-readiness.ts` | modify (v2.0.3) | Three scopes, exportable pure criteria, `--all`/`--readiness`/`--deep`/`--record`/`--require-ready`/`--workspace-service` |
| `templates/common/scripts/validate-variant-readiness.ts` | modify | L1 mirror (L0+L1 script) |
| `scripts/validate-templates.ts` (+ L1 mirror) | modify | `RDG-01` readiness gate for stable variants |
| `scripts/audit.ts` (+ L1 mirror) | modify | Workspace-service readiness report (WARN-only) |
| `skills/promote-variant/SKILL.md` | modify | Mandatory Phase B readiness step + post-promotion row |
| `docs/lifecycle/README.md` | modify | `stable` now requires the readiness gate |
| `docs/adr/0099-…md` | modify | Dated amendment (operational readiness; admission ≠ readiness) |
| `tests/unit/validate-variant-readiness.test.ts` | create | Pure-criteria pins + fixtures |
| `tests/fixtures/readiness/*` | create | Passing, failing, adoption-only, country-profile, service-bearing pass/fail, empty-services fixtures |
| `tickets/governance/…yaml` | create | co-newbiz orphan variant claim |

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None — script/docs only; skill text is platform-neutral | N/A |
| Antigravity (GEMINI.md) | None — the promotion skill is shared; no Gemini-specific surface changes | N/A |
| templates/common | Changed — `validate-variant-readiness.ts`, `validate-templates.ts`, `audit.ts` mirrored per L0+L1 delivery | 3 L1 scripts |

## Acceptance criteria

- [x] One criterion per row with PASS/FAIL/SKIP, evidence text and command exit where a command ran
- [x] `--variant`, `--all`, `--json`, `--readiness`, `--deep`, `--record`, `--require-ready`, `--workspace-service`
- [x] Non-zero exit when an in-scope (stable, or `--require-ready`) criterion FAILs
- [x] `validate-templates` FAILs a stable variant with a FAIL report (RDG-01)
- [x] `promote-variant` Phase B mandates the command before the status flip
- [x] ADR-0099 amendment defines readiness, names the checklist, reconciles admission ≠ readiness
- [x] Unit tests with one failing, one passing, one adoption-only, one country-profile failure, one service-bearing
      pass, one service-bearing fail, one empty-`services/` fixture
- [x] `--all` covers all 16 templates with status printed; beta reported only
- [x] co-newbiz workspace finding recorded + governance ticket filed
