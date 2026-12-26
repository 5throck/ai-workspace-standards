# co-newbiz variant template — application-carrying template with scaffold-only delivery

- **Spec ID:** `2026-12-23-co-newbiz-variant-template-design`
- **Status:** Approved (2026-12-23). The user approved the promotion, including the lift of the hold, and decided O1 to O4 and O6. O5 is not approved (§17)
- **Implementation note (2026-12-23):** phases C2 and C3 (§11) were approved and implemented for the existing templates. The `co-newbiz` conversion was approved later the same day. Phase P1 (root PR-1) is implemented; P2 to P7 (other than C2 and C3) have not started.
- **Implementation note (2026-12-23, root PR-2):** plan row 9 is implemented (`lib/variant-export.ts`, `lib/hub-classification.ts`, `project-to-variant.ts` 1.7.0, `l3-to-variant-pipeline.ts` 1.25.0). No manifest or template is added. Choices beyond this text: (1) source `package.json` keys are removed through the manifest's `stripJsonKeys`; (2) closure checks for projections and seed rows are manifest-declared `references`, and generator `--check` runs stay with phases P4 and P5; (3) a first export writes `variant.json` from the source, without `promotionHold` and `template_role`; (4) platform mirrors and other files generated in the template must be listed in `templateOwned` to survive a refresh; (5) EG2 ignores inline allow comments; (6) a deployment's own public domain cannot be recognized by pattern, so it belongs in the private term list or `identifierPatterns`; (7) the baseline seed baselines only files the source has, and recomputes the export from the recorded commit; (8) EG1 ignores case; EG2 also scans a copy under neutral file names, because gitleaks default rules skip some paths; a binary, compressed or non-UTF-8 file fails unless `reviewedBinaries` pins its content hash (`--list-binaries` prints them); EG4 matches inside identifiers, except terms of three characters or fewer; (9) EG5 is manual: no tool checks or enforces the sign-off, and the provenance record says so.
- **Implementation note (2026-12-23, root PR-4):** plan row 15 is implemented; rows 16 to 23a are not. Measured against source commit `bec1e8cf351f`: 4,160 files and 88.6 MB are selected, a run takes about 12 s, and the export does **not** pass yet. Open: (1) EG2 reported 140 `generic-api-key` findings on test passwords; after the source cleanup, measured at commit `6a8c5813aa09` on 2026-12-24, it reports no secret finding; (2) 274 binary files have no reviewed entry, including `scripts/co-newbiz/graph-map.ts` (NUL bytes); (3) EG4 cannot run while the private term list has no entry; (4) EG6 refuses four skills that `hub_topology` assigns to other variants as identity assets; (5) EG3 reports 70 lines with the source deployment's host or reverse-DNS label, matched by shape so that no name is committed; the source removes them. Choices beyond this text: `docs/dd/**` is included, against §3.3, because the generated library still embeds it (§3.5); `process/_template/` and `docs/governance/agents/` are upgrade-managed; `scripts/co-newbiz/SCRIPTS.md` stays scaffold-only with its scripts; diverged copies of common files are excluded by exact path; `db/**` of §3.2 is narrowed to named parts, so a new `db/` path stops the export; one-off data scripts, a design mockup and an account review record are excluded; exceptions are pinned to line hashes; the source `.gitignore` is excluded, so only the common database ignore rules reach a new project. Root PR-3 (conformance check) had not merged when this phase was done, against the gate in §13.2.
- **Implementation note (2026-12-24, EG6 hub assets):** the four skills of open item (4) are registered in `hub_topology` as co-newbiz variant-identity assets (domain `co-newbiz`), as co-price and co-hr register their adaptations; the rows precede the template (§13.2, test pins). Still open for PR-T1: two agents and three skills that other templates also carry have no registry row, so the duplicate check will refuse them once the template exists.
- **Implementation note (2026-12-24, approved decisions before PR-T1):** the user approved two changes to the plan. (1) **Order:** a minimum conformance check is built after the template is created. This moves the conformance work of §13.2 (root PR-3, rows 12 to 14) behind phase P4, and the gate before row 15 no longer requires PR-3. The gate for new templates in §11.5 therefore does not block PR-T1. (2) **One-time exception to §13.1:** the template pull request PR-T1 may contain both root files and template files. The exception applies to PR-T1 only.
- **Implementation note (2026-12-24, hub rows and golden set):** the two agents and three skills that other templates also carry now have `variant-identity` rows for both owners, and `co-news` is a registry domain. The export manifest excludes the golden evaluation set of the source (cases, fixtures and its documents) and the two unit tests that load it. `tests/eval/golden/schema.ts` stays because `scripts/eval/` imports it. A new project has no golden set, so `bun run eval` fails there until the project adds one.
- **Implementation note (2026-12-24, PR-T1):** `templates/co-newbiz` is exported from source commit `660d3005a70e` with the hand-written files of §3.4, `skills/SKILLS.md` and the two platform settings files. Root changes that the template needed: check a of the claim validator counts inherited common agents; audit §28 reports `[SKIP]` for a template hook whose application dependencies are not installed; fleet-shape test pins; reference-allowlist rows for seven registry-only skill names of the source. `co-newbiz` is excluded from the `variant-context` propagation domain until the source document carries the zone. Four files (`docs/co-newbiz.context.md`, `agents/docs-writer.md`, `docs/architecture/ui-spec.md`, `.github/workflows/mcp-package.yml`) are copied by hand from the open source fix (co-newbiz pull request 1346); the next export replaces them and refreshes the provenance record. Open: V5 fails (a new scaffold cannot create its first commit), and the claim battery and the secret scan are expected to fail in CI. EG5 is not signed off.
- **Implementation note (2026-12-24, PR-T1 refresh):** `templates/co-newbiz` is re-exported from source commit `6948a8b23097`. `docs/co-newbiz.context.md`, three generated skill lifecycle records and `tests/unit/skill-graph.test.ts` are then copied by hand from open co-newbiz pull request 1347; the next export replaces them and refreshes the provenance record, so it must run after that pull request merges. Root changes the template needed in addition: the §28 hook load check resolves imports against the variant over common (`audit.ts` 2.85.0); L2 `pm.md` may carry `role:` when every other agent of the variant does; WS-04 matches subfolder scripts by path, not bare name; root README variant lists name `co-newbiz` (part of P6 pulled forward so CI passes). The 32 secret-scan findings on key names (10 distinct values, 5 files) are allowlisted by exact value and exact path in the root config and in a co-newbiz copy of `.gitleaks.toml` (user-approved). Open: stage G8 names an owner outside the roster; no AI governance assessment exists for the variant; `.github/gitleaks-full.toml` now excepts these reviewed values (nine exact path+value co-newbiz allowlist rows added 2026-12-26, matching EG2 amendment below); EG5 is not signed off.
- **Date:** 2026-12-23
- **Owner:** architect (design); automation-engineer (root and template implementation); the co-newbiz project team (source changes)
- **Scope:** root scripts, skills and tests (variant-independent tools), `templates/co-newbiz/**` (new), preparation work in the `co-newbiz` repository, and a conformance check with a remediation plan for all `templates/co-*`
- **Amended:** 2026-12-23, on user request — tool generalization (§10) and conformance of existing templates (§11)
- **Source measured at:** `co-newbiz` commit `b70164166` (2026-12-23), working tree clean
- **Related:** `docs/designs/2026-12-13-co-security-artex-template-seed-design.md` (scaffold-only precedent), `docs/designs/2026-09-16-variant-ization-overlay-guard-design.md`, ADR-0050, ADR-0063, ADR-0065, ADR-0070, ADR-0074, ADR-0091, ADR-0099, ADR-0110

## 1. Summary

The project `co-newbiz` becomes the template `templates/co-newbiz`. The template carries the AI team, the web service and the Docker files.

The design has six parts:

1. **One allowlist manifest** selects files from a pinned source commit. An extended `scripts/project-to-variant.ts` applies it. The same command creates and refreshes the template.
2. **Variant-scoped delivery classes** mark the web system as scaffold-only. The mechanism works for every variant. Other variants keep their current behaviour.
3. **Generic source first.** Deployment names, organization-specific text and project-history references are cleaned in the source repository. The export step does not rewrite content.
4. **A temporary source role** keeps a source project out of its template's upgrades only while the template is being built (§9).
5. **General tools.** Selection, delivery classes and gates become shared libraries. The two converters get separate roles (§10).
6. **A conformance check** applies the same criteria to all 16 existing templates. It starts as a report and becomes a gate later (§11).

### 1.1 Gate G0 — the promotion hold

The source project declares `promotionHold.hold: true` in its `variant.json`. **The user approved the lift on 2026-12-23.** The lift itself is still to be recorded.

- The lift is a commit in the `co-newbiz` repository (§13 row 8).
- No conversion step (§13 phase P4 or later) may start before that commit.
- The general tool work (P1 and P3) and the conformance track (P7) do not convert this project. They need approval of this design, but not the lift of the hold.
- `project-to-variant.ts` refuses to run while the hold is set. It has no bypass flag. This design adds none.

### 1.2 User decisions that bind this design

| # | Decision |
|---|---|
| D1 | The template includes the web service and the Docker files |
| D2 | The database is created new in each project. No database file ships |
| D3 | Key files and security-sensitive files are excluded |
| D4 | The web system is copied once at project creation. Upgrades never overwrite it. App-coupled scripts follow the same rule. Agents, skills and procedures stay upgrade-managed |

## 2. Findings that shape the design

"Verified" means that the code was read or the step was run on 2026-12-23.

| # | Finding | Evidence | Status |
|---|---|---|---|
| F1 | **The two script passes ignore claims.** `resolveClaim` is called only for the surface inventory, the asset pass and the tree pass. A claim change alone would not stop script overwrites | `scripts/upgrade-project.ts:2944, 9072, 9397`; script passes at `:7002` and `:7197` | Verified |
| F2 | **Procedures are add-if-missing today, not upgrade-managed.** The pass keeps every existing entry and skips names that start with `_`. This source has only two other entries, `entities/` and `regions/`. A scaffolded project would therefore receive no procedure update | `scripts/upgrade-project.ts`, PROCEDURES SYNC block | Verified. **Conflicts with D4**, see §4.4 |
| F3 | **`new-project.ts` deletes `docs/adr/` after the variant overlay.** The Dockerfile copies `docs/adr`, so the image build would fail in a scaffolded project | `NEW_PROJECT_L1_ONLY_DIRS` in `scripts/helpers/scaffold-markers.ts`; `new-project.ts` §2.6b; `docker/Dockerfile` | Verified by reading |
| F4 | **Generated app files embed document text.** `library.generated.ts`, `wiki.generated.ts` and `training-docs.generated.ts` hold about 6 MB of document content. Excluding a document does not remove its text | `app/web-next/lib/*.generated.ts`; `sync-library-projection.ts` never removes an entry | Verified |
| F5 | A variant `package.json` **merges** over the generated one. The variant wins per key | `scripts/new-project.ts:1268-1287`; `scripts/lib/package-merge.ts` | Verified. Refines the earlier statement that the root file comes from the common template only |
| F6 | The merged `package.json` matches the source `bun.lock`. `bun install --frozen-lockfile` passed, with the source name and with a different project name | Run with bun 1.5.0 in a temporary directory | Verified for the measured commit |
| F7 | The real migration runner applied **238 of 238** migrations to an empty database file. Foreign-key and integrity checks were clean | `bun db/migrate.ts` on a clean export | Verified. Settles the open item about `schema_migrations` |
| F8 | **Almost all variant scripts are app-coupled:** 135 of 154. Of the other 19, 12 are JSON data files for coupled linters | Import and path analysis, §5 | Verified |
| F9 | Several directory names are already used by other variants: `python` (co-consult), `config` (co-abap), `tests` (co-design, co-develop, co-game), `industry-profiles` (co-safety) and `process` (common and many variants) | `git ls-files templates` | Verified. A global claim would change other variants |
| F10 | The first upgrade over a file without a delivery baseline **overwrites** an unmarked, different project copy with a WARN | `resolveUnbaselinedDisposition` | Verified. Direct risk for the source project, see §9 |
| F11 | `scripts/lib/ssrf.ts` in the source carries a `LOCAL-PATCH` marker. The patch imports from `db/lib`. The template must use the common copy | Diff against `templates/common/scripts/lib/ssrf.ts` | Verified. Needs an upstream hook, see §13 row 4 |
| F12 | The health route returns a fixed `ok` response. It does not query the database | `app/web-next/app/api/health/route.ts` | Verified. A healthy container alone does not prove a migrated database |
| F13 | Three tests pin the fleet shape: 16 variants, and `region-profiles` in one variant only | `tests/unit/variant-asset-claim-collision.test.ts`, `tests/unit/scaffold-invariants.test.ts` | Verified |
| F14 | **Both converters read the working directory.** The full pipeline scans a fixed folder list. The promotion skill then tells the operator to copy other folders by hand with `cp -r` | `scan-l3-project.ts`; `skills/promote-variant/SKILL.md` Step 4 | Verified |
| F15 | The recorded readiness reports of all 12 stable templates say READY. A live run today says NOT-READY for five. `validate-templates.ts` reads the recorded report, so it still passes | `docs/lifecycle/readiness/*.json`; `validate-variant-readiness.ts --all` | Verified |

## 3. Include and exclude manifest

### 3.1 Location and tool

The manifest format, the tool mode and the gates are the same for every variant (§10). This section shows them for co-newbiz.

| Item | Decision |
|---|---|
| Manifest | `docs/templates/exports/co-newbiz.export.json` — root only, never delivered |
| Provenance record | `docs/templates/exports/co-newbiz.provenance.json` — source commit, file count, byte count, tree hash and gate results. Written by the tool |
| Tool | `scripts/project-to-variant.ts --manifest <file> --source-ref <sha>` (new mode) |

The tool already has the hold check, the overlay guard, the rollback and the MCP safety filter. A new tool would duplicate them.

The new mode must:

1. Read files from the **git object store** at `--source-ref`. It never reads the working directory. Untracked files, such as local databases, cannot enter.
2. Require that the commit is on the source repository's `origin/main`.
3. Apply the allowlist, then the deny rules. A deny rule always wins.
4. **Fail** on any tracked path that no rule covers. A new source directory needs a decision.
5. Drop files that are byte-identical to `templates/common`.
6. Keep template-owned files (§3.4) from the previous template tree.
7. Run the gates in §8.2 on a staging tree. Replace the template only when every gate passes.

The tool gives the same output for the same commit and manifest. A second run must produce no diff.

The overlay guard refuses a `stable` target. The template therefore stays `beta` while it is refreshed by overlay. A stable promotion needs a separate design.

### 3.2 Included paths

| Group | Paths |
|---|---|
| Web service | `app/**`, `packages/**`, `mcp/**`, `i18n/**` |
| Data layer | `db/**` except the cache files in §3.3 |
| Container | `docker/**`, `docker-compose.yml`, `.dockerignore` |
| Engines and settings | `python/**`, `config/**` |
| Domain content | `agents/**`, `skills/**`, `procedures/**`, `process/**`, `checklists/**`, `policies/**`, `glossary/**`, `region-profiles/**`, `industry-profiles/**`, `legal-signoff/**`, `templates/**` |
| Scripts | `scripts/co-newbiz/**`, `scripts/eval/**`, `scripts/humanize/**`, `scripts/deploy-web.ts`, `scripts/coverage-baseline.ts`, `scripts/typecheck-baseline.ts`, and project-only helper files that the app imports (`scripts/lib/env-keys.ts`, `scripts/lib/env-value.ts`, and any other file that the closure check in §3.5 finds) |
| Operations | `ops/**` |
| Tests | `tests/**` except tests that need excluded documents |
| Root settings | `package.json`, `bun.lock`, `tsconfig.json`, `tsconfig.core.json`, `biome.json`, `bunfig.toml`, `test-suites.json`, `.env.sample`, `quality/**` |
| CI | `docker.yml`, `quality.yml`, `visual-smoke.yml`, `mcp-package.yml` under `.github/workflows/` |
| Documents used by the app | `docs/wiki/**`, `docs/manuals/**`, `docs/guidelines/**`, `docs/design-system/**`, `docs/training/**`, `docs/governance/**` except common-owned files, `docs/security/**`, `docs/process-flow*.md`, and generic `docs/runbooks/**` |
| Documents named by seed rows | The four files that `governance_doc` rows name, all under `docs/decisions/`: `market-thresholds.md`, `technical-execution-thresholds.md`, `risk-thresholds.md` and `2026-08-24-class-c-decisions.md` |
| Lifecycle records | `docs/lifecycle/**` records for shipped agents and skills only |

The candidate set is about 4,000 files and 87 MB. The largest parts are `app` (27 MB), `docs/wiki` (23 MB), `python` (16 MB, mostly report fonts) and `tests` (12 MB). All templates together hold 5,306 files today.

### 3.3 Excluded paths

| Group | Paths | Reason |
|---|---|---|
| Databases and backups | `*.sqlite*`, `*.db*`, `backups/**`, `db/archive/**`, `db/data/reports/**` | D2. Git already ignores them. The deny rule is a second guard |
| Caches | `db/data/dart-corpcode-cache.json`, `db/data/krx-stock-code-cache.json` | Regenerated at run time, §6.3 |
| Secrets | `.env`, `.env.*` except `.env.sample`, key and certificate file types | D3 |
| Memory and tool state | `memory/**`, `.trail/**`, `.omo/**`, `.openchrome/**`, `.pipeline-state/**` | Project state |
| Work products | `workspace/**`, `training/captures/**`, `preview/**`, `docs/reports/**`, `docs/evidence/**`, `docs/media/**`, `docs/pilots/**`, `docs/dd/**`, `docs/research/**` | Project output |
| Project history | `docs/designs/**`, `docs/specs/**`, `docs/adr/**`, other `docs/decisions/**`, `docs/audits/**`, `docs/planning/**`, `docs/plans/**`, `docs/improvement-plans/**`, `CHANGELOG.md` | History of one project |
| Generated files | `docs/VERSION_MANIFEST.md`, `docs/skill-graph*`, `docs/graph/**`, `scripts-snapshot.json`, `template-version.txt`, `_ORIGIN.md`, `_COMMON_VERSION.md` | Generated in each project |
| Platform mirrors | `.claude/skills/**`, `.gemini/skills/**`, `.agents/skills/**`, `.codex/skills/**`, `.codex/prompts/**`, `.hermes/skills/**` | Regenerated from `skills/` with the workspace mirror tools |
| Platform settings with server entries | `.mcp.json`, `opencode.json` and platform settings files | The converter's MCP safety filter already refuses them. The template owner writes a reviewed version |
| Common-owned files | `docs/context.md`, `docs/security.md`, `skills/SKILLS.md`, common scripts, `scripts/SCRIPTS.md` | WS-05, WS-07, ADR-0050 |
| Country-scoped common skills | For example `k-law`, `k-dart`, `k-kosis` | Delivered by country selection |
| Repository policy workflows | `auto-merge.yml`, `delete-merged-branches.yml`, `docker-cleanup.yml` | They manage one repository, not the product |
| Deployment identity | `docker-compose.override.yml` (new, §7) | Belongs to the source deployment |

Remaining small paths need an explicit rule during implementation. Rule 4 in §3.1 makes the tool fail until each one has a rule.

### 3.4 Template-owned files

These files are written for the template and survive a refresh:

- `README.md`, `README_ko.md`, `AGENTS.md`, `HERMES.md`, `PROMOTION_CHECKLIST.md`, `LICENSE`
- `variant.json`, without `promotionHold` and without the source role (§9)
- `agents/pm.md`, as the canonical `extends` stub
- `docs/user-guide.md` and `docs/user-guide_ko.md`. The variant contract requires them, and the source has neither
- `docs/adr/README.md`, an empty decision index (§3.5)
- `scripts/co-newbiz/SCRIPTS.md`, the sub-registry for variant scripts
- `docs/ai-governance/assessment.json`, the draft governance assessment of the template. The source assessment records stay excluded
- `docs/skill-graph.json` and `docs/skill-graph.overrides.json`, the skill graph of the template as delivered. The source graph files stay excluded

### 3.5 Closure rules

An allowlist can drop a file that another file needs. The tool therefore checks four closures:

| Check | Rule |
|---|---|
| Imports | Every relative import in an included code file resolves in the template or in `templates/common` |
| Docker | Every `COPY` source in the Dockerfile exists after a scaffold |
| Projections | Every document entry in a generated app file has an included source file |
| Seed rows | Every `governance_doc.doc_path` value names an included file |

**Projections (F4).** The source repository removes or generalizes an entry before its document can be excluded. One project-specific runbook is known. After the export, each generator runs with `--check` on the staging tree.

**Decision history (F3).** The template ships only `docs/adr/README.md`. The admin page already handles an empty index: it skips `README` files and returns an empty list. Code comments keep their old ADR numbers. The README explains that they refer to the source repository.

`new-project.ts` §2.6b must keep this file. It will remove only files whose claim is `TEMPLATE_ONLY`. For co-newbiz, the variant-scoped claim makes `docs/adr/**` project state. For every other variant the claim, and so the behaviour, does not change.

## 4. Delivery classification

### 4.1 Mechanism

A global directory claim is not possible because of F9. The design adds one data module, `scripts/lib/variant-delivery.ts`. It holds the delivery classes of every variant that declares them. The engine code contains no variant name.

`resolveClaim(rel, variant)` consults this data **first**, before every general rule. Every upgrade pass that writes skips a `scaffold-only` path, and a check after the passes restores one that was written and fails the run:

| Declared class | Claim |
|---|---|
| `scaffold-only` | `PROJECT_STATE`, pass `(project-owned application)` |
| `add-if-missing` | `ADD_IF_MISSING`, pass `TEMPLATE TREE SYNC` |
| `upgrade-managed` | The claim that the general rules give today. The entry only records the decision |

An entry names directories, files, or exceptions inside a directory. The most specific entry wins. A path without an entry gets the same result as today. The manifest does not repeat the class. The data module is the only source for it.

### 4.2 Verdict per path

| Path | Class | Reason |
|---|---|---|
| `app/`, `db/`, `docker/`, `mcp/`, `packages/`, `python/`, `config/`, `i18n/`, `ops/`, `tests/`, `quality/` | Scaffold-only | D4 |
| `process/`, `glossary/` | Scaffold-only | The app reads them at build time and run time |
| `checklists/` | **Scaffold-only** | Companies customize them. The app also embeds them, so a new file alone would make its projection stale |
| `policies/` | **Scaffold-only** | Company rules. An upgrade must never add or change a company policy |
| `legal-signoff/`, `templates/` | Scaffold-only | Company-customized forms |
| `industry-profiles/` | Add-if-missing | Reference data. New files are useful and existing files stay |
| `region-profiles/` | Add-if-missing | Existing global claim, no change |
| `procedures/` | Add-if-missing | Existing global claim, no change. See §4.4 |
| `agents/`, `skills/` | Upgrade-managed | D4 |
| `scripts/co-newbiz/**` and other variant scripts | Scaffold-only by default | §5 |
| `docker-compose.yml`, `.dockerignore`, `tsconfig*.json`, `biome.json`, `bunfig.toml`, `test-suites.json` | Scaffold-only | They describe the project's app |
| `package.json`, `bun.lock` | Project state | Existing global claim, no change |
| `.env.sample` | Merge | Existing dedicated pass. It keeps project keys |
| App workflows in §3.2 | Scaffold-only | They build the project's app |
| App documents in §3.2, `docs/adr/`, `docs/decisions/` | Scaffold-only | A newer manual must not describe an older app |
| `docs/co-newbiz.context.md`, `AGENTS.md`, `docs/governance/agents/**`, other common paths | Existing claims | No change |

### 4.3 Exact code changes

| File | Change |
|---|---|
| `scripts/lib/variant-delivery.ts` | **New.** Delivery classes per variant. Data and types only, no file access |
| `scripts/lib/upgrade-policy.ts` | Add the first-position lookup and an exported helper that tells whether a whole directory is scaffold-only |
| `templates/common/scripts/lib/` | Identical copies of both files. `/sync` publishes them, see §13.1. The script registry gets a row for the new file |
| `scripts/upgrade-project.ts`, script passes | Skip `PROJECT_STATE` paths in the common walk, the variant walk and the top-level overlay arm. Exempt them from the `UNCLASSIFIED` and registry-drift rows. Print one summary line (F1) |
| `scripts/upgrade-project.ts`, asset pass | Filter directories with the new helper. Do **not** add the names to the global `VARIANT_ASSET_DIR_SKIP` set, because co-consult's `python/` and co-abap's `config/` need the pass |
| `scripts/upgrade-project.ts`, mode selection | Honour the temporary source role (§9.2) |
| `scripts/upgrade-project.ts`, prune | Never prune a scaffold-only path. Confirm by test |
| `scripts/new-project.ts` | §2.6b keeps files whose claim is not `TEMPLATE_ONLY` |
| `scripts/helpers/scaffold-markers.ts` and its common copy | Holds the §2.6b rule (`removeTemplateOnlyFiles`). The delivery model needs no change: it covers `templates/common` files only, and the scaffold removes those before the overlay |
| `scripts/fleet-script-parity.ts`, `scripts/helpers/adopt-plan.ts` | Pass the variant name to `resolveClaim`. Both omit it today |
| `scripts/detect-backport.ts`, `scripts/resync-audit.ts` | Treat a source-role project as common-only |
| Converters, validators and skills | See §10.3 |

Tests to add or change:

- `upgrade-policy.test.ts`: co-newbiz claims, plus a **no-change proof**. It compares every file of the 16 current variants against a recorded claim snapshot.
- `variant-asset-claim-collision.test.ts`: variant count, `region-profiles` ownership, and the new claim class.
- `scaffold-invariants.test.ts`: variant count and the new context document.
- `upgrade-tree-sync.test.ts`: a changed template file under each scaffold-only root leaves the project file untouched. Cover versioned scripts, unversioned scripts and JSON.
- New tests for manifest mode: unknown path, deny rule, dirty reference, second-run identity.

### 4.4 Procedures: conflict with decision D4

D4 says that procedures stay upgrade-managed. The engine does not work that way for any variant (F2). The fleet rule protects local workflow edits.

**Recommendation: keep the fleet rule.** Procedures drive the project's own app, and a newer procedure may name a stage that an older app does not have. The result for the user is this: procedures are copied at creation and are not updated afterwards. Changing this needs a separate engine design. See open decision O1.

### 4.5 Upgraded agents and a fixed app

The app embeds agent data in generated files. The variant audit checks them against `agents/`. An agent upgrade can therefore make that audit fail until the project regenerates the files.

- The user guide states the refresh command after an upgrade.
- The upgrade report prints the same command when an agent file changed in a co-newbiz project.
- Phase P5 tests this path.

## 5. Script split

**Rule.** Every file under `scripts/co-newbiz/`, and every other script that only this variant ships, is **scaffold-only by default**. A script becomes upgrade-managed only when it is named in `variant-delivery.ts` and passes all four tests:

1. Its import closure does not reach `app/`, `db/`, `mcp/`, `packages/`, `python/` or `docker/`.
2. Its non-comment code contains no path literal for those roots.
3. No file in those roots imports it, directly or through another script.
4. It has an `@version` header and imports only runtime built-ins, common dependencies and common scripts.

Rule TC-08 in §11.2 computes the four tests for every variant that has a scaffold-only root. A named script that fails is an **error**. An unnamed script that passes is only information. A new script is safe without any action.

Measured result:

| Class | Files |
|---|---|
| Reaches the app through imports | 99 |
| Holds an app path literal only | 33 |
| Imported by the app only | 3 |
| **App-coupled** | **135** |
| Not coupled: JSON data for coupled linters | 12 |
| Not coupled: TypeScript | 7 |

The seven TypeScript files are `adr-new`, `body-timeout-probe`, `graph`, `graph-map`, `scope-impact`, `shadow-compare` and `sync-agent-personas`. Some still depend on the app by purpose, for example a tool that reads a copy of the database.

**Initial exception list: empty.** Seven files do not justify a second delivery path inside one directory. `sync-agent-personas` is the best first candidate if a need appears.

## 6. Fresh database

### 6.1 First boot

1. The scaffolded project has no database file. Its container volume is empty.
2. The entrypoint finds no file, so it makes no backup.
3. The server applies all pending migrations, because `CO_NEWBIZ_BOOTSTRAP_MIGRATIONS` defaults to `auto` in the image.
4. The server finds no user. It creates one `admin` account with a random password.
5. The password goes once into a file next to the database, with owner-only permissions. The log shows only the path. The first login requires a new password.

Steps 1 to 5 were read in the code. Step 3 was run (F7). The full container boot is **unverified** and belongs to §12.

### 6.2 Seed data

Migrations are the only seed source. After all migrations, 20 tables hold rows and the other tables are empty.

| Kind | Content |
|---|---|
| Reference data | Countries, currencies, units, accounts, locales, data sources, source domains |
| Rules | Rating rules and variables, evidence variables, currency policy, notification policy, industry drivers |
| Governance | Four policy records: three threshold documents and one follow-up decision record, see §3.2 |
| System rows | Migration history, one system setting, audit-chain start, gate cutoff, and one placeholder company row that names no company |

No user, project or deal row exists. Demo data comes only from the explicit command `seed:s1-s12-demo`.

These four records and the rating rules carry policy values that the source project approved. The user guide must tell each company to review them before real use.

### 6.3 Caches and reference files

| File | Decision |
|---|---|
| `dart-corpcode-cache.json` (9 MB) | Excluded. The reader treats a missing file as an empty cache, and the client writes a new one after a download. The download needs the project's own API key |
| `krx-stock-code-cache.json` | Excluded. The collection script writes codes as it resolves them. A missing-file run is **unverified** |
| `db/data/base-rates/2026-10-28-initial-public.json` | Included. It is public data and the image build copies it |

## 7. Names, ports, image and volume

The source becomes generic. The export does not rewrite text.

| Item | Change in the source | Result in a new project |
|---|---|---|
| `image:` and `container_name:` | Move both from `docker-compose.yml` to a new tracked `docker-compose.override.yml`. The export excludes that file | Docker Compose derives unique names from the project directory |
| Host port | `127.0.0.1:${CO_NEWBIZ_HOST_PORT:-7749}:7749` | Same default. A second project sets one variable |
| Volume `co-newbiz-data` | No change | Compose adds the project name as a prefix, so volumes stay separate |
| Container lookup in `deploy-web.ts`, the scheduler scripts and jobs | Resolve the container through the Compose service `web`, not through a fixed name | Works with derived names |
| Scheduler labels and unit names in `ops/` and `scheduler-install.ts` | Add an instance slug that defaults to today's names | Two projects can share one host |
| Image source label in the Dockerfile | Build argument | Empty by default |
| `docker.yml` publish job | Run only when a repository variable enables it. Derive the image name from the repository | A new project builds in CI but publishes nothing |
| Development port 7748 | Read an optional variable | Same default |
| `package.json` `name` and `version` | The exported file omits both | The scaffold's own project name stays. F6 confirms that the lockfile still matches |

The source keeps its current names through the override file and its current defaults. Its running container and its volume must not change. The source team proves this with `docker compose config` before and after the change.

**Identifiers that stay on purpose:** the `CO_NEWBIZ_*` prefix (76 names), `co-newbiz.sqlite`, `scripts/co-newbiz/`, `mcp/co-newbiz/`, the MCP server key, and internal keys in code. They name the product, not one installation. They occur in more than 900 files, tests included. A rename would break every later comparison with the source and gives the user no benefit.

**Placeholder safety.** The scaffold replaces tokens such as `{{PROJECT_NAME}}` in Markdown, JSON and YAML files. Seven included files contain such a token: six deliverable forms and one app file. The implementer reviews each one. A token that the app fills at run time must use another form.

## 8. Root package, organization-specific content and gates

### 8.1 Root package and Docker build

- The scaffold removes the common `bun.lock`, then copies the variant `bun.lock`. The merged `package.json` matches it (F6).
- The scaffold then runs `bun install`. That run can update the lockfile when a common dependency has moved.
- The image build uses `--frozen-lockfile`. It fails when a project skipped the install after a manifest change.
- `overrides` is **not** merged per key. The variant value replaces the common value. The current lockfile already matches this result.

**Rule:** every template release that changes `templates/common/package.json` runs the frozen-lockfile check for co-newbiz. Rule TC-07 in §11.2 makes this check general. A failure means that the template lockfile needs a refresh.

**Toolchain.** The Dockerfile repeats the bun version from `toolchain.json`. An upgrade may change `toolchain.json` while the project owns the Dockerfile. The existing `toolchain-check.ts --sync` command repairs the difference. The user guide names it.

### 8.2 Organization-specific content

Clean-up happens in the source repository, before the export. A rewrite step in the tool would hide the problem and would need maintenance at every refresh.

Counts of included files that need review:

| Pattern | Files |
|---|---|
| Deployment-specific public host | 31 |
| Repository-owner name | 17 |
| Identifier of a single real project record | 20 |
| Email address outside example domains | 2 |
| Local home path | 0 |

Company names in interface placeholder text need a human review. A pattern cannot find them reliably.

Amendment (2026-12-25): EG3 has a built-in `project-record-id` pattern for the row "Identifier of a single real project record". The earlier table named the category, but no pattern implemented it. Synthetic example identifiers (`EXAMP<n>` and placeholder repeats) pass. Company names, engagement topics and operational records still have no pattern, so EG5 stays a human review.

Export gates on the staging tree, for the first export **and for every refresh**. They apply to every variant that has a manifest:

| # | Gate | Result on a finding |
|---|---|---|
| EG1 | Path deny rules (databases, key files, environment files) | Fail |
| EG2 | gitleaks default rules with no allowlist of this workspace, path or value (amended 2026-12-24 after the security re-review: `.github/gitleaks-full.toml` excepts value shapes). The manifest may except reviewed false positives by exact path, rule id and value hash (below) | Fail |
| EG3 | Pattern scan for the table above. The manifest holds reviewed exceptions by path and pattern, without the matched text | Fail |
| EG4 | Private term list, read from the owner's location outside every repository (ADR-0110 mechanism). The report gives file and line only | Fail. A missing list is also a failure for an export |
| EG5 | Review of new or changed text in locales, seeds and documents by `security-expert` | Sign-off in the pull request |
| EG6 | Closure checks (§3.5) and script classification (§5) | Fail |

**Pinned secret exceptions (EG2, amendment of 2026-12-24, approved by the user after the security review).** A manifest entry in `secretExceptions` has five fields: `path`, `rule`, `values`, `reason` and `reviewer`.

- `path` is one exact file and `rule` one gitleaks rule id. A wildcard is rejected. There is no path-only or rule-only form, and the `exceptions` list of EG3 and EG6 never covers a secret finding.
- `values` holds the sha256 of each reviewed matched value. The value itself is never written. A changed value, a second value on the same line, the same value in another file or under another rule fails the export. The same value on another line of the same file passes.
- Entries are for identifiers, message catalog keys and made-up fixtures. Test passwords get no entry: the source replaces them.
- A finding without a matched value (an unreviewed binary, a `.gitleaksignore` file) cannot be excepted.
- The scanner report holds matched values, so it goes to standard output and is never written to disk. Only hashes leave the scanner.
- The export writes its own scanner configuration for each run. The repository configurations do not change.
- A pin that matches nothing is reported, so that it can be removed. It does not fail the export.

A blocked finding is described by file and line only. Sensitive detail goes to the owner's private store.

### 8.3 Korean source material (decided 2026-12-24)

The user decided that the Korean business data of this template is accepted by the English-only check and is not translated.

- **Reason:** the system reviews Korean-market business. Its checklists, industry and region profiles, procedures, glossary and process definitions are the source material the application reads. Some documents quote the Korean interface labels, and one test fixture is Korean by purpose. A translation would change what the application shows and tests.
- **Scope:** only `templates/co-newbiz/`. The list is data in `scripts/lib/variant-delivery.ts` (`VARIANT_SOURCE_MATERIAL`). Listed data directories accept `.yaml` and `.yml` files only. Every document is listed by exact path.
- **Not covered:** agents, skills, governance documents, `*.context.md`, `SCRIPTS.md`, every other variant and the workspace root. A new Korean file outside the list fails the check.
- **Scaffolded projects:** the check runs there, but its scan perimeter does not include these paths, so a project needs no exception.

### 8.4 Steps at project creation

The scaffold changes inputs of some generated application files (agents and documents that `templates/common` delivers), and the application's design lint needs the web application's dependencies. `new-project.ts` therefore runs the steps that `VARIANT_SCAFFOLD_STEPS` declares, after all delivery and before the first audit:

1. The variant's `procedure_keys` are added to the `meeting-facilitation` and `k-law` skills, which `templates/common` delivers. An upgrade restores the common copy; that gap is open.
2. `bun install --frozen-lockfile` in `app/web-next`.
3. The agent registry, PM catalog and library projection generators.

For a project without the matching country, the prune step also removes pruned skills from the `relates_to` lists of the skills that stay.

A failed step warns and continues. The post-scaffold audit is the gate.

## 9. Effect on the source project

### 9.1 What would happen without a change

Today `upgrade-project.ts` finds no `templates/co-newbiz`. The project declares its own name, so the engine uses **common-only** mode.

The mode ends as soon as the template exists. The next upgrade would apply the project's own, older and cleaned copy to it. Files without a delivery baseline would be overwritten (F10). Agents and skills are the main exposure.

### 9.2 Source role: a temporary build-time state

**Decision (O3, changed by the user on 2026-12-23).** A project that a template was made from stays an ordinary upgrade target once the template is finished. This applies to every template. An exclusion holds only while the template is being built.

While the template is being built, the source project's `variant.json` carries `template_role: "source"`.

- `upgrade-project.ts` keeps common-only mode when the project has this role and its name equals the variant name. It applies no variant template content and no variant delivery class.
- The project continues to receive `templates/common` updates, exactly as today.
- Backport and resync tools compare the project with `templates/common` only.
- The template's `variant.json` must not contain the field. The export removes it, and a validator check fails if it appears in a template.
- `variant.schema.json` has the field with one allowed value.

**Order matters.** The engine change and the field must land **before** the template directory exists. Otherwise the next fleet upgrade run could reach the project in the wrong mode.

### 9.3 Finishing the template

A template is finished when template PR-T1 has merged and V2 to V13 pass. The source project then becomes an ordinary target in one source commit plus a check:

1. **Delivery baseline at the export commit.** The source's delivery manifest gets one baseline for every path the template delivers. The baseline is the hash of the file as exported from that commit.
2. **Remove `template_role`** in the same commit.
3. **Dry run first.** Run `upgrade-project.ts --dry-run` on the source. Read every delivery row. No file that changed after the export commit may be overwritten. A finding stops the step.
4. Only then may an upgrade be applied.

With the baseline, a file that the source changed and the template did not is preserved. A file that both changed is a conflict, and the source copy stays. A file that only the template changed is delivered. Without the baseline, a differing file is overwritten (F10). Some passes compare no baseline (locked files, managed blocks, commands, skill mirrors), so the dry run is required and not optional.

The engine does not end the role by itself. Ending it without the baseline is the unsafe order. The source removes the field together with the baseline. The engine enforces this: when the git history of `variant.json` shows the role and a differing variant template file has no baseline, an apply run is refused. A malformed `variant.json`, or a role whose name is not the detected variant, aborts the run.

A source of any other template carries no role. It is already an ordinary target. Before its first upgrade after an export, steps 1, 3 and 4 apply to it too.

The readiness gate uses `Projects/<variant>` as a representative project for some criteria. After the template exists, those criteria would run against the source. The implementer confirms that they give a correct result for a source-role project. This is **unverified**.

The template ships an app, so the readiness gate will also apply its eight service criteria. They ask for a rollback procedure, an operator runbook, observability, accessibility evidence and third-party notices. The template declares these through `service_declarations` in `variant.json` and links to the shipped runbooks.

### 9.4 Keeping the template current

The source had about 1,040 commits in the last 30 days. A continuous copy is not useful: existing projects never receive app changes, and each refresh adds large generated files to git history.

- **Refresh on demand**, at most once per template release.
- A refresh does not set the source role again. The source stays an ordinary target, and the refresh records new baselines (§9.3 step 1) before the source's next upgrade.
- Input is one source commit with green CI on `origin/main`.
- Each refresh is one pull request that contains only `templates/co-newbiz/**`, the provenance record and required release files.
- The nightly runner never refreshes this template. It may report the age of the provenance commit.
- An urgent fix to the shipped app uses the same path. The release note tells existing projects what to port, because the upgrade does not deliver it.

## 10. Tool generalization

### 10.1 Principle

The five new capabilities belong to the workspace, not to co-newbiz:

| Capability | Home | Data per variant |
|---|---|---|
| Allowlist manifest and pinned-commit export | `scripts/lib/variant-export.ts` (new library) | `docs/templates/exports/<variant>.export.json` |
| Failure on an uncovered path | Same library | Same manifest |
| Secret, identifier and closure gates (EG1 to EG6) | Same library | Reviewed exceptions in the manifest |
| Delivery classes | `scripts/lib/upgrade-policy.ts` | `scripts/lib/variant-delivery.ts` |
| Conformance rules | `scripts/lib/template-conformance.ts` (new library) | Exceptions, §11.5 |

Adding a variant is a data change. A review rejects a rule in engine or validator code that names one variant.

The libraries call existing code where it exists: the overlay guard, the rollback helpers, the MCP safety filter, the country-scoped asset registry, the hub classification and the ADR-0110 term list. The hub classification moves from the pipeline script into a library, because both converters need it.

### 10.2 One role for each converter

Today both converters create a template from a project. The simple converter decides by file count when the operator should use the other one. Both leave work to manual steps (F14).

The new rule has one question: **does a manifest exist for the target?**

| Tool | Role after the change | Refuses when |
|---|---|---|
| `project-to-variant.ts` | **Exact copy** of selected files from a pinned commit. Creates and refreshes a template. Used for every project that ships an app or its own domain folders | No manifest exists, after the transition below |
| `l3-to-variant-pipeline.ts` | **Transformation** of a governance-only prototype from `create-variant`. It normalizes agents and skills and rebuilds the roster | A manifest exists for the target. The message names the other command |

Further changes that remove the overlap:

- The pipeline lists every tracked path that its folder list does not cover. Today it leaves them out without a message. The operator then writes a manifest and uses the exporter, or records that the path stays out.
- The manual `cp -r` step in the promotion skill goes away.
- The file-count routing in `project-to-variant.ts` applies only without a manifest and ends with the transition.
- `project-to-variant.ts --init-manifest` drafts a manifest from the tracked files. Each unclear path is marked undecided, and an undecided path fails the export.

**Transition for the mode without a manifest:**

| Stage | Behaviour |
|---|---|
| 1, from PR-2 | Same result as today, plus one deprecation notice |
| 2, one template release later | Refuse, and name `--init-manifest` and the pipeline |

### 10.3 Verdict for each tool

| Tool | Change | Behaviour without a manifest or delivery entry |
|---|---|---|
| `project-to-variant.ts` | Manifest mode, `--init-manifest`, routing rule | Unchanged in stage 1 |
| `l3-to-variant-pipeline.ts` | Refusal when a manifest exists, report of uncovered paths, use of the shared libraries | Same output files. New report lines only |
| `upgrade-policy.ts` | First-position lookup in the delivery data | Same claim for every path (V1) |
| `upgrade-project.ts` | Claims in the script passes, asset filter, temporary source role (§4.3, §9.2) | No path has the new class, so nothing is skipped |
| `new-project.ts` | §2.6b removes only `TEMPLATE_ONLY` files | Same files removed. No variant name enters the script |
| `validate-templates.ts` | Calls the conformance library and prints its report | Exit code unchanged while the check is report-only |
| `validate-variant-readiness.ts` | New criterion "Template conformance". Correct handling of a source project | `WARN` or `SKIP` only, until the gate stage in §11.5 |
| `validate-template-conformance.ts` | **New** small command: `--variant`, `--all`, `--json` | Not applicable |
| `skills/project-to-variant` | Describes the manifest flow. The manual removal of local files goes away | Not applicable |
| `skills/promote-variant` | Chooses the tool by the rule in §10.2. Step 4 uses the manifest | Not applicable |
| `skills/create-variant` | Asks for a delivery class when a prototype adds a top-level folder | Not applicable |

`promote-variant` is a skill, not a script. It guides the operator and runs the tools above.

A template maintained by hand is still allowed. It needs no manifest. It needs delivery classes for its own folders (TC-01).

## 11. Conformance of existing templates

### 11.1 Purpose

The new criteria must hold for every template, not only for the new one. The check reads tracked files under `templates/co-*` and the delivery data. It never reads `Projects/**`, so its result does not depend on the local checkout.

### 11.2 Rules

| Rule | Criterion | Level at the gate stage |
|---|---|---|
| TC-01 | Every top-level folder that is specific to the variant has a declared delivery class | Fail |
| TC-02 | The template ships no file that `new-project.ts` removes | Fail |
| TC-03 | References to decision and design documents, in three levels. (a) The target ships in the template, but the scaffold removes it. (b) The target exists neither in the template nor in the workspace root. (c) The target is a workspace-root document, cited as origin. Placeholder names are ignored | (a) Fail. (b) Warning. (c) Information only |
| TC-04 | The template ships no history of one project: designs, spec entries, reports, evidence | Fail, with recorded exceptions |
| TC-05 | No database, cache, key or environment file. `.env.sample` is allowed | Fail |
| TC-06 | Secret scan, identifier patterns and private term list (EG2 to EG4) | Fail. A missing term list is a warning here, because CI does not have it |
| TC-07 | The template's `package.json` sets no `name`. A shipped `bun.lock` matches the merged root file | Fail |
| TC-08 | Every relative import resolves. Scripts named as upgrade-managed pass the four tests in §5 | Fail |
| TC-09 | Every Dockerfile `COPY` source and every compose build path exists after a scaffold | Fail |
| TC-10 | Project-editable code is not upgrade-managed, unless the owner recorded that decision | Warning |
| TC-11 | A template with a manifest has a matching provenance record | Fail |
| TC-12 | A new project can be created from the template | Existing nightly scaffold test. The report links to it |

### 11.3 Measured result

A read-only run of these rules on 2026-12-23 gave this result. "None" means that no template has a finding.

| Rule | Templates with findings |
|---|---|
| TC-01 | co-abap (`config`), co-consult (`python`), co-design (`playground`, `tests`), co-develop (`tests`), co-game (`projects`, `src`, `tests`), co-safety (`evidence-models`, `industry-profiles`, `regulations`, `workflows`), and `deliverables` in co-abap, co-consult, co-deck and co-work |
| TC-02 | co-architect (22 files), co-price (5), co-deck (2). All are under `docs/adr/` |
| TC-03 (a) | co-architect: 14 files. Twelve are the mirrors of two skills |
| TC-03 (b) | Missing documents cited: co-work (5), co-abap (4), co-develop (3), co-deck (2), co-design (1), co-security (1). Most are design documents that probably stayed in the source project |
| TC-03 (c) | 15 templates, all except co-learning. This is accepted practice in comments and checklists |
| TC-04 | co-architect (210 files, with 46 designs and 43 spec files), co-deck (14 designs), co-game (5 designs), co-safety (2 plans) |
| TC-05 | None |
| TC-06 | None. gitleaks with the full rule set reports 0 findings. An earlier scan by the PM with other rules reported one example command line in the six mirrors of a documentation skill, a false positive. The term list was not run |
| TC-07 | Fixed `name`: co-architect, co-consult, co-deck, co-work. Lockfile does not match: co-deck, co-work |
| TC-08 | co-safety: `scripts/co-safety/lib/auto-executor.ts` imports a retry helper from a path that does not exist. Only static imports were measured |
| TC-09 | None. No template ships a Dockerfile. The co-security compose file uses published images and has no build path |
| TC-10 | Owner decision needed: co-game `projects`, co-design `playground` (§11.4) |
| TC-11 | Not applicable. No template has a manifest |

co-export, co-hr, co-learning, co-news and co-utility have no failure or warning. co-security has one warning. Its `services/` folder and the `region-profiles/` folder in co-price already have a general claim, so TC-01 accepts them.

### 11.4 Delivery class for existing folders

A project edit in these folders is **not lost silently** today. When a delivery baseline exists, the engine keeps the edited file and reports a conflict. The cost is a blocked upgrade.

| Folder | Class to declare | Reason |
|---|---|---|
| co-game `projects/` | Scaffold-only, if the user accepts O5 | Sample games that a project changes |
| co-design `playground/` | Scaffold-only, if the user accepts O5 | A starting point for a project's own patterns |
| co-game `src/`, co-consult `python/` | Upgrade-managed | Shared libraries. Fixes must reach projects |
| `tests/` in three templates | Upgrade-managed | They test shipped files. A test for a scaffold-only folder follows that folder |
| co-safety folders, co-abap `config/`, `deliverables/` | Upgrade-managed | Reference data and forms, no change |

Phase C1 declares **today's** behaviour for every folder. Only a later phase changes a class. The two steps are never mixed.

### 11.5 From report to gate

| Stage | Behaviour | Starts |
|---|---|---|
| Report | All findings are printed. The exit code does not change | PR-3 |
| Gate for new templates | A finding blocks a template that is new or enters `stable` | PR-3, for templates created after it. co-newbiz is the first |
| Gate for all | A finding blocks every template | After remediation, by a dated amendment of ADR-0099 that the user approves |

The dated amendment follows the existing practice for stable templates: earlier templates get a warning first.

An exception names the rule, the path, the reason, the owner and an end date. It lives in one data file, `docs/templates/conformance-exceptions.json`. An expired exception counts as a finding.

### 11.6 Two different kinds of problem

**A. Findings from the new criteria.** They come from template content and do not depend on this checkout.

| Kind | Findings |
|---|---|
| Real defects that existed before and were not visible | TC-03 (a) co-architect, TC-03 (b) six templates. TC-07 in four templates: a new project gets the template's name. TC-08 co-safety |
| Dead files, without effect on a new project | TC-02 in three templates |
| New policy only. The content was correct under the old rules | TC-01, TC-04, TC-10 |

**B. Readiness failures that existed before.** This design neither causes nor fixes them. The live run reports five stable templates as NOT-READY.

| Template | Status | Failed criteria | Cause |
|---|---|---|---|
| co-design, co-develop, co-safety | stable | R4 | Local project state: an accepted project difference is out of date and needs a new review |
| co-security | stable | R4, and service criteria S2, S5, S6, S7, S8 | R4: same cause. The service criteria apply because the template now ships a service starter. Its recorded report is older than the starter |
| co-work | stable | R4 | The dry-run exits with 0. The gate counts honoured deletions as unresolved rows |
| co-learning | beta | R4, R11 | Local project state. The checklist has no dated review row |
| co-architect | beta | R4, R8, R12 | R4: honoured deletions, as in co-work. `docs/phase-definitions.md` is missing. 12 of 22 ADRs name no implementation |
| co-price | beta | R12 | 1 of 5 ADRs names no implementation |

Three points for the readiness owner, outside this design:

1. R4 mixes template quality with local project state. An honoured deletion is not a conflict.
2. A recorded report can say READY after the live result has changed (F15). A report needs an age limit or an input hash.
3. All 12 stable templates also carry a warning for the AI governance criterion R13.

**Contact point.** Removing `docs/adr/` from co-architect and co-price (O6) makes R12 not applicable there. That must not hide missing implementation evidence. The evidence stays with the project that owns the decision.

### 11.7 Remediation phases

| Phase | Content | Behaviour change | Depends on |
|---|---|---|---|
| C0 | Report-only check | None | PR-3 |
| C1 | Declare today's class for every folder in TC-01 | None, proved by V1 | C0 |
| C2 | Fix defects: import path in co-safety, cited content in co-architect, missing citations in six templates, package names in four, lockfiles in two | Correct names and working references in new projects | C0 |
| C3 | Remove dead ADR files and project history | New projects no longer receive history. Existing projects keep their files | O6, and C2 for co-architect |
| C4 | Change the class of the two sample folders | Existing projects stop receiving updates for them | O5, C1 |
| C5 | Turn the check into a gate for all templates | Findings block | C1 to C4, user approval |

Phases C2 and C3 use one pull request per template. C1, C4 and C5 change root files only. A separate ticket track handles group B in §11.6.

## 12. Verification plan

| # | Check | Pass condition |
|---|---|---|
| V1 | Claim snapshot for all 16 current variants | No difference before and after PR-1 |
| V2 | Export run twice from one commit | Second run gives no diff |
| V3 | Gates EG1 to EG6 | All pass |
| V4 | `validate-templates.ts`, `validate-variant-readiness.ts`, `validate-variant-claims.ts`, `check-upgrade-coverage.ts` | Zero failures |
| V5 | Scaffold a throwaway project with country KR, in the sandbox area | Exit 0, no live placeholder, first commit created |
| V6 | Scaffold a second project without a country | The app starts and reports missing Korean data sources clearly |
| V7 | `bun install --frozen-lockfile` at the root and in `app/web-next` | Exit 0 for both |
| V8 | `docker compose build` and `docker compose up -d` in the V5 project, with its own port | Container healthy |
| V9 | Database check inside the container | 238 or more migrations applied, none pending, one `admin` user. Required because of F12 |
| V10 | First login | Password file works once and a new password is required |
| V11 | V5 and V6 projects run at the same time | No conflict of name, port, image or volume |
| V12 | Project audit, unit tests, app type check | Pass |
| V13 | Upgrade test: change template files under each scaffold-only root, then upgrade the V5 project | Project files keep their hash. Agents and skills are updated |
| V14 | Dry-run upgrade of the source project while the role is set | Common-only mode, no path from `templates/co-newbiz` |
| V15 | Converter runs without a manifest, on fixed test projects, before and after PR-2 | Same files and same exit code. Only the new notice differs |
| V16 | Manifest mode on a small test project that is not co-newbiz | Create, refresh, uncovered path, deny rule and blocked gate all behave as specified |
| V17 | Conformance check over all templates in report mode | Exit 0. The output matches §11.3, or each difference is explained |
| V18 | Validators after PR-3 | Same exit codes as before for all 16 templates |
| V19 | Finishing step (§9.3): baseline at the export commit, role removed, dry run | No file changed after the export commit is overwritten |

Test databases, containers, volumes and images belong to the test only. The verifier removes only what the test created.

### 12.1 Accessibility (ADR-0065)

- **Target:** WCAG 2.1 AA for the shipped web interface.
- **Affected areas:** sign-in, forced password change, main navigation, project list, stage pages, tables, dialogs and charts, in Korean, English and Japanese.
- **Method:** run `accessibility-audit` (axe-core) on the V8 container. Test the sign-in and password-change path by keyboard only. Check visible focus, contrast in every theme, reduced motion, and status that does not depend on colour alone.
- **Expectation:** this work changes no interface component. A defect found here is fixed in the source and arrives with a refresh. A blocking defect stops the template release.

### 12.2 Preview Verification (ADR-0070)

- Render the V8 container at **375 px** and **1280 px** width.
- Capture the sign-in page and the first page after sign-in at both widths.
- Key interaction: sign in with the generated password, set a new password and create one empty project.
- Attach screenshots to the template pull request. They must contain only test data.

## 13. Implementation plan

### 13.1 Pull request boundaries

Root changes and hand-written template changes never share a pull request. PR-T1 has a one-time exception (implementation note of 2026-12-24).

**One exception is built into the pipeline.** `/sync` publishes root scripts to their identical copies under `templates/common/scripts/`. The last six changes to `upgrade-policy.ts` all contain both copies. Root pull requests below can contain these generated copies and no other template file.

Each pull request merges before work on the next one starts. Source work happens in the separate `co-newbiz` repository, with that project's own team, tickets and `/sync`.

### 13.2 Plan

PM running on: `<session model>` (the PM fills this in at dispatch)

| # | Phase / PR | Task | Agent | Tier | Model | Spec |
|---|---|---|---|---|---|---|
| 0 | P0 | This design document | architect | High | opus | NEW |
| 0a | P0 | Design Gate. **Done 2026-12-23:** design and hold lift approved; O1 to O4 and O6 decided; O5 not approved | pm | Medium | inherit (`<session alias>`) | — |
| 1 | P1 / root PR-1 | Delivery data module (no variant entries), claim lookup, script-pass claims, asset filter, §2.6b rule, temporary source role, schema field, tests | automation-engineer | Medium | sonnet | this |
| 2 | P1 / root PR-1 | Review: no claim change for other variants (V1), no delivery path around the data | auditor | Medium | sonnet | this |
| 3 | P1 / root PR-1 | `/sync`, then landing check by the PM | automation-engineer | Medium | sonnet | |
| 4 | P2 / source PR-A | Remove the local patch in `ssrf.ts`: use a generic hook in the common script, or move the guard into the app. The hook itself needs its own root PR | backend-engineer (co-newbiz) | Medium | sonnet | this |
| 5 | P2 / source PR-A | Compose override file, container lookup, scheduler slug, port variables, opt-in publish (§7) | infra-automation-engineer (co-newbiz) | Medium | sonnet | this |
| 6 | P2 / source PR-B | Clean organization-specific text, remove project-specific library entries, regenerate app files | docs-writer and frontend-engineer (co-newbiz) | Medium | sonnet | this |
| 7 | P2 / source PR-B | Review of PR-A and PR-B | security-engineer (co-newbiz) | High | opus | this |
| 8 | P2 / source PR-C | Set `template_role: "source"` (temporary, §9.2). Record the approved hold lift | release-engineer (co-newbiz) | Medium | sonnet | this |
| 9 | P3 / root PR-2 | Export library, manifest mode, export gates, converter routing, baseline seed for the source (§9.3 step 1), tests with a neutral test project (V15, V16) | automation-engineer | Medium | sonnet | this |
| 10 | P3 / root PR-2 | Review of the gates and the unchanged mode without a manifest | security-expert | Medium | sonnet | this |
| 11 | P3 / root PR-2 | `/sync`, then landing check by the PM | automation-engineer | Medium | sonnet | |
| 12 | P3 / root PR-3 | Conformance library, command, report in both validators (V17, V18) | automation-engineer | Medium | sonnet | this |
| 13 | P3 / root PR-3 | Update the three skills and the variant lifecycle guide | docs-writer | Medium | sonnet | this |
| 14 | P3 / root PR-3 | `/sync`, then landing check by the PM | automation-engineer | Medium | sonnet | |
| 15 | P4 / root PR-4 | co-newbiz manifest and delivery entries | automation-engineer | Medium | sonnet | this |
| 16 | P4 / root PR-4 | Review of the manifest, then `/sync` by automation-engineer | security-expert | Medium | sonnet | this |
| 17 | P4 / template PR-T1 | Run the export. Generate the mirrors and the script registry | automation-engineer | Medium | sonnet | this |
| 18 | P4 / template PR-T1 | Write the template-owned files (§3.4), including the user guide in two languages | docs-writer | Medium | sonnet | this |
| 19 | P4 / template PR-T1 | Gate EG5 sign-off | security-expert | Medium | sonnet | this |
| 20 | P5 / template PR-T1 | Run V2 to V14, the accessibility check and the preview check | auditor | Medium | sonnet | this |
| 21 | P5 | Check acceptance criteria and evidence | pm | Medium | inherit (`<session alias>`) | — |
| 22 | P5 / template PR-T1 | `/sync "feat(co-newbiz): add variant template"` | automation-engineer | Medium | sonnet | |
| 23 | P5 | Verify landing: PR URL, branch, CI state, committed file set | pm | Medium | inherit (`<session alias>`) | — |
| 23a | P5 / source PR-D | Finish the template (§9.3): baseline at the export commit, remove `template_role`, dry run and review (V19) | release-engineer (co-newbiz), auditor | Medium | sonnet | this |
| 24 | P6 / root PR-5 | Update the variant lists in root documents, architecture map, version registry and dependency-update settings. Then `/sync` by automation-engineer | docs-writer | Medium | sonnet | this |
| 25 | P7 / root PR-6 | C1: declare today's delivery classes. Then `/sync` | automation-engineer | Medium | sonnet | this |
| 26 | P7 / one template PR per variant | C2: fix the defects that §11.3 lists for TC-03, TC-07 and TC-08 | automation-engineer | Medium | sonnet | this |
| 27 | P7 / one template PR per variant | C3: remove dead files and history, after O6 | docs-writer | Medium | sonnet | this |
| 28 | P7 / root PR-7 | C4: change two delivery classes. **Blocked: O5 is not approved** | automation-engineer | Medium | sonnet | this |
| 29 | P7 | Review of C1 to C4 against the conformance report | auditor | Medium | sonnet | this |
| 30 | P7 / root PR-8 | C5: ADR-0099 amendment and gate, after user approval | architect, then automation-engineer | High / Medium | opus / sonnet | this |
| 31 | P7 | Verify each landing: PR URL, branch, CI state, committed file set | pm | Medium | inherit (`<session alias>`) | — |

**Execution order:** sequential by phase. Rows 5 and 6 may run in parallel. P2 may run beside P3, because it is in another repository. P7 starts after PR-3 and may run before P4 to P6. Its pull requests still merge one at a time.

**Test pins.** The variant count (F13) changes in PR-T1, because the tests count real directories. PR-1 changes those tests to derive the count and the profile owners from data. PR-T1 then needs no root edit. If a root registry must know the variant before the template validates, that entry goes into PR-4.

**Gate before phase P4 (row 15):** the hold is lifted (rows 0a and 8). PR-1 to PR-3 are merged. The source role is on `origin/main` of the source. The requirement for PR-3 is replaced by the order change in the implementation note of 2026-12-24.

### 13.3 Acceptance criteria

- [ ] The source `variant.json` has no active hold. (The user approved the lift on 2026-12-23.)
- [ ] V1 to V18 pass, with evidence.
- [ ] No file in `templates/co-newbiz` is a database, cache, key file or environment file other than `.env.sample`.
- [ ] No upgrade changes a scaffold-only file.
- [ ] While the source role is set, an upgrade of the source project uses no file from `templates/co-newbiz`.
- [ ] When the template is finished, the source carries no `template_role`, has a delivery baseline at the export commit, and its dry run overwrites no file changed after that commit (V19).
- [ ] The accessibility and preview evidence is attached to template PR-T1.
- [ ] A template without a manifest and without delivery entries behaves exactly as before (V1, V15, V18).
- [ ] No engine or validator file contains a rule that names one variant. Variant names occur only in data files and tests.
- [ ] The conformance report covers all `templates/co-*`, and every finding has an owner or a recorded exception.

## 14. Platform Impact

| Platform | Impact | Files |
|---|---|---|
| Claude Code | New variant with agents, skills and mirrors. No change to root instruction files | `templates/co-newbiz/.claude/**` |
| Antigravity / Gemini | Same content through the Gemini mirrors. No change to `GEMINI.md` | `templates/co-newbiz/.gemini/**`, `.agents/**` |
| Codex, Hermes | Same content through their mirrors | `templates/co-newbiz/.codex/**`, `.hermes/**` |
| templates/common | Generated copies of changed root scripts only | `templates/common/scripts/**` |
| Existing templates (all platforms) | Remediation keeps all platform mirrors in step. A skill edit is made in `skills/` and mirrored | `templates/co-*/**`, one variant per pull request |

**Cross-platform:** the export uses git object paths with forward slashes. Tests must cover Windows path handling. The image is a Linux image on every host.

## 15. Trade-offs

| Option | For | Against | Decision |
|---|---|---|---|
| Global directory claims, as for `services/` | Smallest change | Changes other variants (F9) | Rejected |
| Delivery data module that `upgrade-policy.ts` reads | No effect on other variants. One source of truth. No variant name in engine code | One more file to publish | **Chosen** |
| Claims declared in `variant.json` | Data lives with the variant | `resolveClaim` is a pure function without file access. Every caller would need a loader | Rejected for now |
| Split `scripts/co-newbiz` into two folders | Class visible in the path | Moves many files in a fast-moving source, for seven scripts | Rejected |
| New export tool | Clean start | Repeats the hold check, guard and rollback | Rejected |
| Rewrite names during export | No source change | Repeated at every refresh. Tests would not cover the result | Rejected |
| Ship all decision history | Every reference resolves | One project's history in every new project | Rejected, see O2 |
| Merge the two converters into one script | One command | The pipeline transforms prototypes and the exporter copies exactly. One script would hold two contracts | Rejected, see §10.2 |
| Remove `project-to-variant.ts` | Less code | It already holds the guard, hold check and rollback that the export needs | Rejected |
| Make the conformance check a gate at once | Fast enforcement | Blocks unrelated work, because most templates have findings | Rejected, see §11.5 |
| Template as a separate repository or image | Small workspace repository | New delivery machinery. Does not match D1 | Rejected |

## 16. Risks

| # | Risk | Mitigation |
|---|---|---|
| K1 | The template enters fleet upgrades before the source role works | Order in §9.2 and the gate before phase P4 |
| K14 | The source role is removed without a baseline, so newer source files are overwritten | §9.3: one commit for both, then a dry run (V19) |
| K15 | The source role stays after the template is finished, which the user rejected | Row 23a and its acceptance criterion |
| K2 | Organization-specific text reaches a public template | Gates EG3 to EG5, clean-up in the source, fail-closed term list |
| K3 | A generated file keeps text of an excluded document | Projection closure and `--check` run |
| K4 | The workspace repository grows. All templates together use 56 MB on disk today | Refresh at most once per release. Record the size in the provenance file |
| K5 | A project owns old app code and gets no fixes | Release notes with porting steps. State this in the user guide |
| K6 | Agents or common scripts move ahead of a fixed app. The app imports some common scripts, for example `scripts/lib/auth.ts` | V13 includes an app type check after the upgrade |
| K7 | Tests that need excluded documents fail. 63 test files name such folders | Generalize them in the source, or list them as excluded with a reason |
| K8 | Workspace validators become slow with 4,000 more files | Measure in PR-T1. A limit breach blocks the merge |
| K9 | Dependency alerts for the app's lockfile appear in the workspace repository | Add the path to the dependency-update settings (row 24). Fixes go to the source first |
| K10 | Font and data licences restrict redistribution | Row 18 confirms licences and adds the notices |
| K11 | A scaffold-only class stops useful fixes for existing projects, for example dependency updates in sample apps | Change a class only by owner decision (O5). Release notes name the fixes |
| K12 | The conformance report becomes noise that nobody reads | Every finding needs an owner or an exception with an end date. The gate follows (§11.5) |
| K13 | Removing history from a template breaks a skill that cites it | TC-03 runs before removal. The needed content moves into the skill first |

## 17. Open decisions for the user

| # | Question | Recommendation | Decision (2026-12-23) |
|---|---|---|---|
| O1 | D4 says that procedures stay upgrade-managed, but the engine never updates existing procedures (§4.4). Accept this? | **Accept.** Procedures belong to the project after creation, like the app | **Approved** |
| O2 | Ship the source project's decision records and design history? | **No.** Ship an empty index and the four records that seed data names | **Approved** |
| O3 | Must the `co-newbiz` project stay outside its own template's upgrades (§9)? | **Yes.** It keeps receiving common updates only | **Changed by the user.** A source stays an ordinary upgrade target once the template is finished, for every template. An exclusion holds only while the template is being built (§9.2, §9.3) |
| O4 | Is about 87 MB and 4,000 files acceptable in the workspace repository, with refreshes at most once per template release? | **Yes.** Tests, wiki images and report fonts are needed for a working, testable system | **Approved** |
| O5 | Should sample apps in existing templates also become scaffold-only: `projects/` in co-game and `playground/` in co-design? | **Yes, for these two only.** They are starting points that a project edits. Existing projects then stop receiving updates for them. Libraries and engines stay upgrade-managed (§11.4) | **Not approved** |
| O6 | Should O2 also apply to existing templates, so that decision and design history leaves co-architect, co-deck, co-price, co-game and co-safety? | **Yes.** Move what a skill needs into that skill first. Existing projects lose nothing | **Approved** with phase C3 |

The user also approved the lift of the promotion hold (§1.1).

## 18. Unverified items

- Full image build and first container boot in a scaffolded project (V8, V9).
- App behaviour in a project without a country (V6).
- Collection run without the stock-code cache file (§6.3).
- Readiness criteria that use the source as the representative project (§9.2).
- §4.2 makes `process/` scaffold-only, but `templates/common` also ships `process/_template/`. A co-newbiz project would then receive no update to it. Phase P4 decides the entry (per file, or a narrower folder).
- The upgrade report does not yet print the refresh command of §4.5. It needs per-variant data, because engine code names no variant. Phase P4.
- A scaffold-only `scripts/<variant>/` also withholds that folder's `SCRIPTS.md`. Phase P4 names it upgrade-managed if a script there is ever upgrade-managed.
- Compose behaviour of the source deployment after the override split (§7).
- Validator run time with the larger template tree (K8).
- Whether the seven failing upgrade dry-runs in §11.6 pass after the project-side reviews.
- Whether stale lockfiles in co-deck and co-work cause a failure in a real project. The scaffold's own install normally repairs them.
