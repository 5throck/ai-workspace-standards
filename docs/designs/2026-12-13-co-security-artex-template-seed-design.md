# co-security ARTEX image seed — template-delivered service skeleton

- **Spec ID:** `2026-12-13-co-security-artex-template-seed-design`
- **Status:** Implemented (shipped in PR #2636; health-contract amendment 2026-12-19; v0.7.2 starter amendment 2026-12-21)
- **Date:** 2026-12-13
- **Owner:** architect + automation-engineer
- **Scope:** `templates/co-security/external-deps.json` (new), `templates/co-security/services/assessment-service/**` (new, inventory §5.2, 9 files), `scripts/lib/upgrade-policy.ts`, `scripts/upgrade-project.ts` (`VARIANT_ASSET_DIR_SKIP`), `scripts/new-project.ts` (image-install report line, §5.4), `tests/unit/upgrade-policy.test.ts`, `tests/unit/variant-asset-claim-collision.test.ts`, `tests/unit/upgrade-tree-sync.test.ts`, `tests/unit/new-project-external-deps-report.test.ts` (new), `templates/CHANGELOG.md` `[Unreleased]`; decision record `docs/decisions/DEC-20261213-02.md` (proposed here, written at approval). No `Projects/**` change lands in this task.
- **Related:** `docs/designs/2026-12-06-external-deps-image-type-design.md`; `docs/designs/2026-11-07-external-deps-standard-design.md` §5.2/§5.4/Addendum D; `docs/designs/2026-12-09-co-security-docs-phantom-port-design.md` §1–§3 (superseded in one respect — §5.7 below); `docs/decisions/DEC-20261206-02.md`; `DEC-20261119-02` (co-security ARTEX separate-service boundary); `Projects/co-security/docs/designs/2026-12-13-artex-baarai-071-migration-design.md` (the authoritative deployment design this starter cites, never duplicates); proposed root `DEC-20261213-02` (this reversal — the project's migration row keeps its own `DEC-20261213-01` inside its repo, so the root deliberately takes the next sequence, §5.6).

## 1. Summary

`templates/co-security` now ships the ARTEX consumer: a **starter subset** of `services/assessment-service/` (compose, `.env.sample`, the `artex-client.ts` adapter, its trimmed zod contracts, a probe entry point, package/tsconfig, README, one starter test) plus the `external-deps.json` seed that names it. Two facts decide the whole design:

1. **Nothing is installed into the template.** The template carries files only; there is no clone, no `docker pull`, no running stack, no lockfile, no digest under `templates/`.
2. **Installation happens at project creation.** The scaffold copies the whole variant tree (`scripts/new-project.ts:1027-1033`, skip set `scripts/helpers/scaffold-markers.ts:299`), then runs `fetchProjectExternalDeps()` (`scripts/new-project.ts:2323`), whose image arm pulls `ghcr.io/baarai/artex:<pin>` into the **new project's** Docker and writes the resolved digest into the **new project's** `external-deps.json` (`scripts/lib/external-deps.ts:1351-1370`, writeback `:1794-1808`).

Because the adapter now ships in the variant tree, `scripts/validate-templates.ts:3915-3927` passes on its own terms and V4 (`scripts/lib/external-deps.ts:2047-2058`) passes in every project. **No schema field, loader change, or validator change is needed** — the earlier `adapter_delivery` / `adapter_note` proposal is withdrawn.

The one delivery decision is what `services/**` claims on upgrade: the template ships it, the project owns it after creation. Verdict: `PROJECT_STATE` (scaffold-only delivery, never touched by an upgrade), plus `services` in `VARIANT_ASSET_DIR_SKIP`.

## 2. Context — what the template ships, claims, and what the gates actually check

| Fact | Evidence |
|---|---|
| Scaffold copies the entire variant tree; only `node_modules` and `.gateguard-state` are skipped, so `services/` ships automatically | `scripts/new-project.ts:1027-1033`; `scripts/helpers/scaffold-markers.ts:299` |
| The scaffold's external-deps step runs at creation and is image-aware | `scripts/new-project.ts:2323`; `scripts/lib/external-deps.ts:1351-1370` |
| The digest is written into the **project's** manifest, never the template's | `scripts/lib/external-deps.ts:1794-1808` |
| A failed/skipped fetch is a WARN, not a scaffold failure, unless `--strict-external-deps` | `scripts/new-project.ts:2338-2353` (WARN + retry lines), `:2357-2363` (strict exit) |
| `digest` exists only after a real pull; `verify` WARNs (V12) until then | `scripts/lib/external-deps.ts:2126-2140` |
| The adapter arm FAILs only when a seed names a file the template does not ship | `scripts/validate-templates.ts:3915-3927` |
| Variant readiness (R9) SKIPs when a variant has no seed, and otherwise counts only `fail` rows from `verify --manifest-only` | `scripts/validate-variant-readiness.ts:1218-1233` |
| No template seed carries an `image` entry today (co-security would be the first) | `grep '"type": "image"' templates/*/external-deps.json` → no match |
| Unknown top-level variant dirs currently fall through to the generic **VARIANT ASSET DIRS** pass (`SYNC`) | `scripts/lib/upgrade-policy.ts:1030-1037` |
| A variant dir whose files resolve to a foreign claim FAILs the fleet guard (skip set re-parsed from source) | `tests/unit/variant-asset-claim-collision.test.ts:1-50` |
| No template document claims an assessment service today — every "ships no …" line is about patch scripts | `templates/co-security/README.md:129-130`, `docs/user-guide.md:80,124`, `docs/co-security.context.md:167,204` |
| `validate-variant-claims.ts` checks a–u (roster, theme, status, process paths, owners, skills, imports, spawn targets, hooks, checklist, lifecycle) — **none inspects a service tree**; check p covers only `script_manifest`-declared scripts | `scripts/validate-variant-claims.ts:40-130` |
| v0.7.1 deployment facts (sandbox required, panel+runner+postgres, four images on one tag, parts-not-DSN, `/app/keys`, derived runner roots, no host bind) | `Projects/co-security/docs/designs/2026-12-13-artex-baarai-071-migration-design.md` §2.3, D2/D3/D7/D8/D9/D11, §5, §5.4 |
| The live project's compose still pins the retired tag; it moves in its own migration row | `Projects/co-security/services/assessment-service/docker-compose.yml:284` (`v0.3.15-global.1`) |
| Both `v0.7.1` and `0.7.1` resolve upstream; `IMAGE_TAG_RE` accepts either | task-approved upstream verification; `scripts/lib/external-deps.ts:495` |

## 3. Requirements

1. **R1 — Seed.** `templates/co-security/external-deps.json` ships schema v2 with one `type: "image"` entry for `ghcr.io/baarai/artex`, `pin: "v0.7.1"`, AGPL-3.0, `license_decision: "DEC-20261119-02"`, no clone fields, `propagation: "never"`.
2. **R2 — Adapter ships.** The seed's single coupling file `services/assessment-service/src/services/artex-client.ts` exists in the variant tree, so the existing validator arm and V4 both pass with no change to either.
3. **R3 — Starter, not the service.** The skeleton is a runnable ARTEX consumer (client + deployment), explicitly *not* the assessment service: no web UI, no REST/MCP API, no findings pipeline, no proxy/embed, no backups/scheduler/DB schema (§5.2 "excluded").
4. **R4 — Nothing installs into the template.** No `external/`, no image pull, no container start, no generated lockfile, no `digest` under `templates/`.
5. **R5 — Install at creation, failure-tolerant.** A scaffolded co-security project runs the image pull through the existing fetch and records the digest in its own manifest. A missing Docker or a failed pull is a **WARN**: the project is still created, and the documented retries are `bun scripts/external-deps.ts install --id artex` (project root) and `bun scripts/upgrade-project.ts <dir> --external-deps-only` (workspace root). `--strict-external-deps` turns the same failure into a scaffold abort, so a provisioning/CI host using it must have Docker.
6. **R6 — Contract parity.** The starter client is the same contract as the project's: bearer-only auth (`Authorization: Bearer`; no `?token=` anywhere), the project's probe-reason vocabulary including `api_surface_changed` and `version_floor`, one zod parse at the boundary, version floor `0.7.1`.
7. **R7 — Honest deployment.** The compose file reflects the v0.7.1 facts: `ARTEX_SANDBOX=required`, one `ARTEX_TAG` for all four images, panel + `artex-runner` + `artex-postgres`, worker/egress-proxy declared under a pull-only profile, named volumes **derived per project** (no fixed `name:` in the starter; the explicit override is the adoption path), `ARTEX_PG_*` parts (no DSN), `ARTEX_JWT_KEY_DIR=/app/keys`, runner `ARTEX_HOST_*_ROOT` required and derived from the data volume's daemon mountpoint.
8. **R8 — Project owns it after creation.** Delivery is scaffold-only: an upgrade never creates, overwrites, or proposes a backport of a `services/**` file.
9. **R9 — No new enforcement surface.** No schema field, no loader bump, no `validate-templates` rule change, no `--surfaces` claim class, no engine pass.
10. **R10 — Honest docs, both directions.** No template document advertises the service's endpoints, UI, or operations; no template document claims the variant ships no service files either (there is none today — §5.8). The starter README states the exclusion list and the ownership boundary.
11. **R11 — Reversal recorded.** Root `DEC-20261213-02` records (i) the template-delivered starter, (ii) the fork provenance switch, (iii) the AGPL image boundary re-affirmation — and nothing about an `adapter_delivery` mechanism (§5.6).
12. **R12 — Variant-only release.** `templates/VERSION` stays unbumped; the change rides `templates/CHANGELOG.md` `[Unreleased]` (`T-20261129-010`), and the design is registered (§8.3).
13. **R13 — Tag alignment.** Seed `pin`, starter compose default tag and (post-migration) the project's compose name the same release string `v0.7.1`; a starter test asserts the first two are equal so they cannot drift.
14. **R14 — Upgrade non-overwrite proven.** An existing project whose `services/assessment-service/` has diverged keeps its bytes through an upgrade run; a project that has the directory but not the adapter does not receive one silently (V4 reports it) — §5.5.
15. **R15 — Fleet-first sweep recorded.** Every gate that changes exposure for a first-of-its-kind tree is run against the changed tree and its new assertions recorded (§5.9).

## 4. Options considered

| Option | Verdict | Why |
|---|---|---|
| **A1. Ship the starter subset + `PROJECT_STATE` claim** | **chosen** | The file the seed names exists, so every existing gate passes as written; the project's evolved copy is never touched; nothing is installed into the template; the claim adds no engine code. |
| A2. Ship the starter + `ADD_IF_MISSING` claim | rejected | `ADD_IF_MISSING` seeds *into existing projects* too: `Projects/co-security` keeps its sidecar env at the repo-root `.env.sample` (migration design §7), so an upgrade would drop a second, divergent `services/assessment-service/.env.sample` (and the starter probe/test) into a live service; it also leaves the tree backport-eligible (`scripts/detect-backport.ts:246-263`). The user's requirement is *new* projects. |
| A3. Ship the starter + generic VARIANT ASSET DIRS (`SYNC`) | rejected | Today's fall-through would hash-sync/overwrite a live deployment's compose and `.env.sample` on every upgrade — exactly the clobber class the project has been evolving against; also the wrong ownership model for a runnable deployment. |
| A4. Keep the `adapter_delivery` / `adapter_note` mechanism (previous draft) | withdrawn | It existed only to excuse a seed naming a file the template does not ship. Once the file ships, the FAIL is correct and an exemption field is dead weight on the schema and in the migration tuple. |
| A5. Ship a template seam/stub adapter only (one file) | rejected | A stub that compiles but speaks no protocol is neither honest nor runnable, and leaves the compose/env sample — the parts a new project actually needs — unshipped. |
| A6. No template service files; project-only entry (previous draft's alternative) | rejected | Contradicts the user ruling; a new co-security project would start with no ARTEX consumer at all, and R9 would report SKIP for the variant. |
| A7. Ship the *whole* assessment-service | rejected | The user asked for the service files a new project needs to consume ARTEX, not the project's web UI/REST/MCP/findings pipeline; shipping 600+ project files would also make the template the fork of the project instead of the starter for it. |

## 5. Chosen design

### 5.1 Seed — `templates/co-security/external-deps.json` (exact)

```json
{
  "$comment": "co-security variant seed (schema v2) — extends templates/common/external-deps.json (merge on id). artex: the ARTEX technical-analysis engine is consumed as a published container image, never cloned and never rebuilt (standard Addendum D, design docs/designs/2026-12-06-external-deps-image-type-design.md; image carve-out DEC-20261206-02). Provenance: this entry tracks the fork https://github.com/BaaRai/ARTEX — image ghcr.io/baarai/artex, multi-arch amd64+arm64, AGPL-3.0 — which replaces the earlier ghcr.io/jiwoochris/artex-global image: that image still pulls, but its upstream GitHub repository no longer exists, so the fork is the traceable source of the code we run. License: AGPL-3.0 as a SEPARATE SERVICE across a network boundary; the review-standalone class admits it only with a decision record, and license_decision DEC-20261119-02 is the co-security boundary record. Coupling: exactly ONE file, services/assessment-service/src/services/artex-client.ts, shipped by this variant as part of the starter skeleton (templates/co-security/services/assessment-service) — the project's copy is authoritative after creation and may diverge. INSTALL HAPPENS AT PROJECT CREATION, NEVER IN THE TEMPLATE: the scaffold runs the external-deps fetch (scripts/new-project.ts) which pulls the pinned image into the new project's Docker and writes the resolved digest into the new project's external-deps.json; templates/co-security performs no pull, starts no container and holds no digest. A missing Docker or a failed pull is a scaffold WARN (retry: bun scripts/external-deps.ts install --id artex, or upgrade-project --external-deps-only at the root); the digest appears only after a real install and verify WARNs (V12) until then. Image pins move MANUALLY; the upgrade pass never moves an image pin, and 'latest' is refused. Design docs/designs/2026-12-13-co-security-artex-template-seed-design.md; deployment detail in the project's 2026-12-13-artex-baarai-071-migration-design.",
  "schema_version": 2,
  "dependencies": [
    {
      "id": "artex",
      "type": "image",
      "image": "ghcr.io/baarai/artex",
      "pin": "v0.7.1",
      "propagation": "never",
      "license": "AGPL-3.0",
      "usage": "as-is",
      "consumer": "co-security ARTEX scanner sidecar over REST/SSE (starter client services/assessment-service/src/services/artex-client.ts; upstream never modified)",
      "adapter": "services/assessment-service/src/services/artex-client.ts",
      "license_decision": "DEC-20261119-02"
    }
  ]
}
```

`pin` is `v0.7.1`: both `v0.7.1` and `0.7.1` resolve upstream and `IMAGE_TAG_RE` (`scripts/lib/external-deps.ts:495`) accepts either, so the choice is identity, not mechanics — the `v` form is the published release name, matches the fleet's `v`-prefixed pin convention, and is the form the retired entry used. No `digest` is written by hand (the creation-time pull records it); no `compatibility_test` (the only truthful probe needs a live panel plus an admin credential, which a compat-gated pin move cannot provide, and image pins are moved manually anyway).

### 5.2 Skeleton inventory — `templates/co-security/services/assessment-service/`

| File | What it is |
|---|---|
| `README.md` | Starter scope, the exclusion list (§ below), run steps (`cp .env.sample .env` → derive runner roots → `bun install` → `docker compose --profile sandbox-images pull` → `docker compose up -d` → `/setup` bootstrap from the panel's stderr token), the client's env contract, and the ownership line ("this is a starter; the project's copy is authoritative"). Cites the project migration design for the full narrative; contains no `{{placeholder}}` token (the scaffold renderer substitutes in `.md` regardless of claim). |
| `docker-compose.yml` | `artex` (panel), `artex-runner`, `artex-postgres`, plus `artex-worker` / `artex-egress-proxy` declared under `profiles: ["sandbox-images"]` (pull-only). Networks `artexnet` (`name: ${ARTEX_NET_NAME:-artexnet}`), `artexdb` (internal), `runner-net` (internal), `egress-net` (`name: ${ARTEX_EGRESS_NET:-egress-net}`); volumes `artex-data` / `artex-keys` / `artex-pgdata` declared **without `name:`**, so Compose derives `<project>_artex-data`, `<project>_artex-keys`, `<project>_artex-pgdata` per scaffolded project — two co-security projects on one host cannot share a database or a key volume. `ARTEX_DATA_VOLUME` / `ARTEX_KEYS_VOLUME` are the explicit override for adopting an existing deployment's volumes (unset by default). Panel publishes `127.0.0.1:8787:8787` only; the socket is mounted `:rw` in the runner only; `security_opt: no-new-privileges:true` on panel and runner; entrypoint override `umask 0077; mkdir -p /app/keys /app/data; exec /app/start.sh "$@"`; `image:` defaults `ghcr.io/baarai/artex*:${ARTEX_TAG:-v0.7.1}` on all four. |
| `.env.sample` | `ARTEX_TAG=v0.7.1`, `ARTEX_SANDBOX=required`, `ARTEX_PG_*` parts (`ARTEX_PG_PASSWORD:?`), `ARTEX_RUNNER_TOKEN` (required, `openssl rand -hex 32` inline), `ARTEX_RUNNER_URL`, `ARTEX_WORKER_IMAGE`, `ARTEX_EGRESS_PROXY_IMAGE`, `ARTEX_HOST_WORKSPACE_ROOT` / `ARTEX_HOST_AUDIT_ROOT` (required, with the `docker volume inspect <actual volume name> --format '{{.Mountpoint}}'` derivation inline — the real derived name is read, never assumed), `ARTEX_DATA_VOLUME` / `ARTEX_KEYS_VOLUME` (commented-out optional override, for adopting an existing deployment's volumes; the default is the Compose-derived per-project name), `ARTEX_NET_NAME`, `ARTEX_EGRESS_NET`, `ARTEX_TASK_NET_PREFIX`, `ARTEX_JWT_KEY_DIR=/app/keys`, `ARTEX_SECRET_KEY=` (empty by design), `ARTEX_MIN_VERSION=0.7.1`, `ARTEX_BASE_URL=http://127.0.0.1:8787`, and the three empty upstream defaults (`ARTEX_TRUSTED_PROXIES`, `ARTEX_UNTRUSTED_BOUNDARY`, `ARTEX_LLM_PRIVATE_ENDPOINTS`). Explicitly absent: `ARTEX_ADMIN_PASSWORD`, `ARTEX_SETUP_TOKEN`, `ARTEX_CORS_ORIGINS`, `ARTEX_LANG`, `ARTEX_PG_DSN`, `ARTEX_ALLOW_UNISOLATED`, `-dev-insecure-no-isolation`. |
| `package.json` | Private Bun package `assessment-service`, `"type": "module"`, dependency `zod ^4.6.7` (the project's pin, `Projects/co-security/services/assessment-service/package.json:25`), scripts `typecheck` / `probe` / `test`. No lockfile ships. |
| `tsconfig.json` | `strict`, `moduleResolution: "bundler"`, `noEmit`, `types: ["bun"]` — the starter is its own typecheck root (nothing above it compiles it; L0 `tsconfig.json` includes only `scripts/**` and excludes `templates/`). |
| `src/services/artex-client.ts` | The adapter: login/`clearAuth`, `probe()` returning the project's `ArtexProbeReason` union (`unreachable`, `auth_failed`, `auth_rate_limited`, `api_surface_changed`, `version_floor`, …), `createTask()`, `listFindings()`, `health()`. Bearer-only auth, one zod parse at the boundary, single re-login on 401, no URL token. |
| `src/domain/contracts.ts` | **Trimmed** contracts: only the zod schemas the starter client parses (`artexHealthSchema`, `artexTaskDtoSchema`, `artexFindingSchema`, `artexCoverageSchema` and their types). Same path and names as the project's file, so the project's fuller copy can replace the starter without import edits. |
| `src/probe.ts` | Runnable entry point (`bun run probe`): reads the env contract, calls `health()` + `probe()`, prints the probe result and exits 0/1. This is what makes the skeleton "runnable" rather than "compiles". |
| `test/starter.test.ts` | Two describe blocks, offline. **Contract:** `parseVersionPrefix` / `versionAtLeast` (`0.7.1` floor) and the error→`ArtexProbeReason` mapping with an injected fetch. **Skeleton invariants:** the compose default `ARTEX_TAG` equals this manifest's `artex.pin` (tag alignment, R13); the file inventory under this directory equals the documented 9-path set; the README carries the exclusion section with the fixed label set. |

**Excluded, and the README must say so:** the assessment-service web UI (`src/web/**`, CSP, ops pages, the embed island), the REST/MCP application layer (`src/api/**`, `src/mcp/**`), the findings/ingestion pipeline and scanners (`src/scanners/**`), `artex-proxy.ts` and the `Caddyfile` (they depend on the app's session/CSRF layer), backups/retention/scheduler, the app `Dockerfile`, database schema and migrations, the project's `data/` runtime tree, and the root `.env.sample` rows for the app. The starter consumes ARTEX; it does not *be* the assessment service.

**Ownership boundary.** The template ships a starter; after creation the project's copy is authoritative and may diverge (new endpoints, its own contracts, the full compose with the `app` service). Delivery is scaffold-only (§5.3), so divergence is not a conflict to reconcile — it is the expected state. `Projects/co-security` remains the authority for runtime hardening; §5.7 fixes the starter's relationship to it.

**Runnability, stated exactly.** `docker compose up -d` starts the panel, postgres and runner; the sandbox images are pre-pulled by the profile. The stack is self-sufficient as a *sidecar*: the panel is reachable at `127.0.0.1:8787`, bootstraps through `/setup` with the token the panel prints to stderr, and `bun run probe` then returns a typed probe result. What it cannot do standalone is *be consumed by an application*: `ARTEX_BASE_URL=http://127.0.0.1:8787` is the starter default, and a project that runs its app in a compose network overrides it to `http://artex:8787` and joins `artexnet`. So the claim is "the sidecar stack runs and the client can talk to it", not "the service runs".

### 5.3 Delivery policy — `services/**` is project-owned

**Change 1 — `scripts/lib/upgrade-policy.ts` (`resolveClaim`, `:907`).** Add one branch above the generic top-dir fall-through (`:1030-1037`), beside the `procedures` / `region-profiles` seed branches:

```ts
// services/** — the ARTEX consumer starter (design 2026-12-13-co-security-artex-
// template-seed-design). Delivered by the SCAFFOLD copy only: the template ships the
// starter, the project owns the deployment after creation (host-specific volumes,
// secrets, its own app service). Never seeded into an existing project and never
// overwritten — an upgrade must not deliver a second .env.sample or a stale compose.
if (underDir(rel, "services")) return { policy: "PROJECT_STATE", pass: "(project-owned service skeleton)" };
```

**Change 2 — `scripts/upgrade-project.ts:8976`**: add `"services"` to `VARIANT_ASSET_DIR_SKIP` (`.codex` / `.trail` precedent, `:8976-8998`). Without it the VARIANT ASSET DIRS pass announces `services/` and then skips every file at the pass-identity filter (`:9068-9072`) — and `tests/unit/variant-asset-claim-collision.test.ts` **fails**, because that guard re-derives the skip set from the source and asserts every visited file resolves to VARIANT ASSET DIRS or PROCEDURES.

**Why `PROJECT_STATE` and not `ADD_IF_MISSING`** (evaluated, rejected — A2): `ADD_IF_MISSING` is handled by the TEMPLATE TREE SYNC pass (`scripts/upgrade-project.ts:9856-9890`): present → `SEED_SKIP`, absent → copy. It would push the starter's `.env.sample`, `probe.ts` and test into an existing project whose sidecar env already lives at the repo root, and it keeps the tree in the backport-eligible policy set (`scripts/detect-backport.ts:246-263`). `PROJECT_STATE` gives exactly the ruling: scaffold delivers, upgrade does not touch, backport never proposes (`:563`).

**No other engine work:** `PROJECT_STATE` is excluded from the `--surfaces` claim inventory by construction (`scripts/upgrade-project.ts:2935-2940`), and `check-upgrade-coverage.ts --strict` gates only delivery-claimed files (`isDeliveryPolicy`), so the skeleton is out of both without registration.

**Existing gates whose meaning changes:** only the adapter arm's *outcome* — `scripts/validate-templates.ts:3915-3927` now passes because the file exists; its code is untouched. Nothing in `validate-templates`, R9, or V4 needs an exemption.

### 5.4 Scaffold install posture (precise)

| Situation | Behavior | Evidence |
|---|---|---|
| Docker present, pull succeeds | Image pulled; `RepoDigest` written into the **project's** `external-deps.json` as `digest` | `external-deps.ts:1351-1370`, `:1794-1808` |
| Docker missing / pull fails / registry unreachable | `installImageDependency` returns `failed` with a typed message ("is Docker installed and the registry reachable?"); the scaffold prints a WARN row and the two retry lines; **the project is still created** | `external-deps.ts:1352-1360`; `new-project.ts:2338-2353` |
| Same failure under `--strict-external-deps` | Scaffold aborts (exit 1) after materialization — so a CI/provisioning host that uses the strict flag **must** have Docker | `new-project.ts:2357-2363` |
| Before any successful install | No `digest` key; `verify` emits **V12 WARN** ("no digest recorded … run install --id artex"), never a FAIL | `external-deps.ts:2126-2140` |

Documented retries, both already printed by the scaffold: `bun scripts/external-deps.ts install --id artex` from the project root, or `bun scripts/upgrade-project.ts "<dir>" --external-deps-only` from the workspace root.

**Gap found in the code — fixed by this row, not deferred:** the scaffold's success line prints `dep.commit?.slice(0,12) ?? "<unknown commit>"` (`new-project.ts:2336-2337`), but an image install returns a `digest`, not a `commit` — so a successful ARTEX pull reports `artex: installed at <unknown commit>` while the digest is written correctly. Cosmetic, but it lands in the one line an operator reads to confirm the creation-time install. **In scope:** read `digest` for image entries in that report line, plus one test (AC-18).

### 5.5 Upgrade must not overwrite an evolved service

| Case | Outcome | Why |
|---|---|---|
| Project has `services/assessment-service/`, evolved (own compose, new endpoints, edited `.env.sample`) | **Byte-identical after an upgrade.** No delivery, no decision row, no CONFLICT | `resolveClaim` → `PROJECT_STATE`; both delivery passes skip it by claim (`upgrade-project.ts:9407` tree pass, `:9068` asset-dir pass) |
| Project has the directory but **not** the adapter (`src/services/artex-client.ts` missing, e.g. renamed or deleted) | **Nothing is seeded.** The project's own `verify` reports V4 FAIL naming the one coupling file; the fix is the project's (restore/rename the file or update the manifest) | No delivery claim exists for `services/**`; V4 (`external-deps.ts:2047-2058`) is the only gate, and it reads the project manifest |
| New project (scaffold) | Files present, because the scaffold copies the tree — not because any upgrade pass delivered them | `new-project.ts:1027-1033` |
| Project predating the skeleton | Nothing added — the starter is not retro-fitted. Its manifest entry, if any, stays its own fact | same |

The V4-on-a-missing-file consequence is deliberate: **no silent self-heal of the coupling contract.** A gate that quietly re-created the adapter would defeat the single-file rule; the template-owning PR is the only way the file returns.

### 5.6 Decision record — revised ruling text (root `DEC-20261213-02`)

> **Decision.** co-security delivers ARTEX as a template-shipped starter service. (i) `templates/co-security` SHIPS a starter subset of `services/assessment-service/` — compose, `.env.sample`, the `artex-client.ts` single coupling adapter, its trimmed contracts, a probe entry point, package/tsconfig, README and one offline test — so every new co-security project starts able to consume ARTEX; `services/**` is `PROJECT_STATE` on upgrade, so a project's evolved service is never seeded, overwritten or proposed as a template backport. Nothing is installed into the template: no pull, no container, no lockfile, no digest; the image is pulled at project creation by the scaffold's external-deps fetch and the resolved digest is written into the new project's manifest. (ii) The tracked upstream becomes the maintained fork `https://github.com/BaaRai/ARTEX` (`ghcr.io/baarai/artex`, multi-arch amd64+arm64), replacing `ghcr.io/jiwoochris/artex-global`, whose GitHub repository no longer exists though the image still pulls; the fork is consumed as a stock image, never cloned, rebuilt or modified. (iii) `DEC-20261119-02`'s separate-service boundary is re-affirmed: AGPL-3.0 is admitted only as an `image` entry across a network boundary and only with that decision record, and the manifest's one coupling file stays the only place a project talks to ARTEX. This record supersedes, for the service *directory* only, the 2026-12-09 phantom-port adjudication that the variant delivers no service files; the rule that the template must not claim files it does not ship stands unchanged.

Id note: `Projects/co-security`'s migration row keeps its own `DEC-20261213-01` inside that repository (the security ruling on the sandbox topology/socket). **The root deliberately takes `-02`** so the two records are unambiguous in a single sentence: this design's seed `$comment` and Related line cite the project-tier boundary record (`DEC-20261119-02`) *and* this root record, and an identical id on both sides of that citation chain would read as one record cited twice. DEC ids are validated for format and existence only — no validator enforces per-date sequence — so `-02` with no root `-01` for this date is legal, and the root follows the same pattern as `docs/designs/2026-12-06-external-deps-image-type-design.md` citing the project-tier `DEC-20261119-02` alongside root records. No `adapter_delivery` / `adapter_note` mechanism exists or is authorized by either record.

### 5.7 Starter versus reference

The project is the reference, the template is the starter. `Projects/co-security` owns runtime hardening — host-tuned volumes, socket residual, bootstrap, DB migration/backup/rehearsal, the browser-embed proxy, target-gate semantics. Its design `Projects/co-security/docs/designs/2026-12-13-artex-baarai-071-migration-design.md` (D1–D13, §5, §5.4, §9.2, §10) is **cited, never duplicated**: the starter copies the deployment *shape* needed to run the sidecar (panel/runner/postgres, pinned volumes, derived runner roots, `required` sandbox), and deliberately omits the hardening narrative, the migration procedure and the app-side controls. A starter edit must never be justified by "the project does it"; the project's copy is where a hardening change lands first, and the starter only follows if the starter is genuinely unsafe without it.

### 5.8 Doc surface — both directions, and what checks it

- **Direction A — no false "ships nothing" claim.** Verified: every "this repository ships no …" line in the template concerns patch artifacts (`README.md:129-130`, `docs/user-guide.md:80,124`, `docs/co-security.context.md:167,204`), and no delivered document mentions the assessment service at all (`grep -rn "assessment.service" templates/co-security/README*.md docs/*.md` → no match). **No file needs a correction for this change**; the sweep item is a re-run after the skeleton lands so a future contradiction is caught.
- **Direction B — the skeleton must not claim the full service.** Controlled three ways: the fixed exclusion list in §5.2 (asserted by `test/starter.test.ts`), the README's ownership line, and the review rule that no template document outside `services/assessment-service/README.md` may describe the service.
- **Which gate checks claims like these?** None does, today. `validate-variant-claims.ts` checks roster counts, theme truth, status coherence, process-manifest paths, owner validity, phantom skill paths, deprecated script refs, undeclared imports, AGENTS.md boilerplate, checklist criteria, lifecycle records, roster rows, skill↔agent bindings, spawn targets, cited keys, SCRIPTS.md flags and settings hooks (`:40-130`) — **no arm inspects a service tree or a service-related prose claim**. Check p (spawn targets) covers only `script_manifest`-declared scripts, so the starter's `src/probe.ts` is out of scope. `validate-templates.ts` has no doc-path-existence arm either (its only path arm is `install_dir` vendoring, `:3778-3832`). Consequence recorded in §5.9: the claim is review-enforced, not machine-enforced, and the two cheap machine hooks we do get are the inventory assertion and the tag-alignment assertion in `test/starter.test.ts`.

### 5.9 Fleet firsts — gates that execute for the first time

| Gate / arm | Today | After this change | What it asserts (first execution) |
|---|---|---|---|
| `validate-templates` → `external-dep-license` image branch (`:3889-3937`) | Three seed manifests, all git entries | **First `image` entry in any template seed** | Image shape parses (image/pin/no clone fields), `usage: "as-is"`, `AGPL-3.0` → `review-standalone` PASS with `DEC-20261119-02`, git-only arms (R3 convention, excluded-component scan) correctly skipped, adapter resolves in the variant tree (`:3915-3927` now passes) |
| `validate-templates` → `external-dep-vendoring` (`:3778-3832`) | Runs over the union of git `install_dir`s | Executes, **no new assertion** for co-security | Image entries declare no `install_dir`, so the union is unchanged; no `services/**` path is eyed as vendored external code |
| `validate-variant-readiness` R9 (`:1207-1250`) | SKIP for co-security — "no external-deps.json — variant declares none" | **First execution against a variant with a seed** | `verify --manifest-only` over the image entry: V1 shape, V2 license (review-standalone pass), V4 adapter present; V3/V3a/V5 git-only, skipped; V7/V12 only in the non-manifest leg |
| `upgrade-project` VARIANT ASSET DIRS (`:9027+`) | Never sees an undisclaimed variant top dir in co-security | **First variant dir skipped entirely** | `services/` is announced as skipped-as-foreign-claim (or omitted once in `VARIANT_ASSET_DIR_SKIP`), and nothing is delivered |
| `tests/unit/variant-asset-claim-collision.test.ts` | Skip set = known platform dirs | **First dir whose files resolve to `PROJECT_STATE`** | The fleet invariant holds: every visited file resolves to VARIANT ASSET DIRS or PROCEDURES, or its dir is in the skip set |
| Variant readiness R4 (upgrade dry-run, `:1004-1020`) | Dry-run over a project without a `services/` counterpart | **First dry-run where template and project both carry `services/`** | No delivery, no CONFLICT row, exit 0 |
| Variant promotion (`l3-to-variant-pipeline.ts`) | No variant carries a project-owned service tree | **First promotion surface with a `services/` tree** | Nothing today — recorded as a risk (§8.5): a promotion run would copy `Projects/co-security/services/**` into the template unless adjudicated |

## 6. Acceptance Criteria

- **AC-1** `templates/co-security/services/assessment-service/` contains exactly the §5.2 inventory (9 files) — asserted by `test/starter.test.ts`, not by inspection.
- **AC-2** The seed parses; `bun scripts/validate-templates.ts` → **0 errors** and no `external-dep-license` row for co-security's adapter. `bun scripts/external-deps.ts verify --manifest-only --project templates/co-security` → exit 0 with a V4 `pass` row.
- **AC-3** A scaffolded co-security project contains the skeleton at the same paths (scaffold assertion).
- **AC-4** With Docker present, the scaffold's external-deps step pulls `ghcr.io/baarai/artex:v0.7.1` and writes a `sha256:<64 hex>` `digest` into the **new project's** `external-deps.json`. Without Docker: one WARN row, the two documented retry lines, the project still created, `--strict-external-deps` exits 1.
- **AC-5** Nothing installs into the template: no `templates/**/external/`, no container start, no lockfile, no `digest` in `templates/co-security/external-deps.json`; `installImageDependency`/`docker` keep exactly their current call sites.
- **AC-6** `resolveClaim` returns `PROJECT_STATE` for `services/assessment-service/docker-compose.yml`, `…/src/services/artex-client.ts` and `…/.env.sample` (the sample must NOT resolve to `ENV_SAMPLE SYNC`).
- **AC-7** `"services"` is in `VARIANT_ASSET_DIR_SKIP`; `tests/unit/variant-asset-claim-collision.test.ts` is green.
- **AC-8 (non-overwrite)** Fixture: a project copy of the skeleton with a modified `docker-compose.yml`, a modified `.env.sample` and an extra file; after an apply-mode upgrade run, all three are byte-identical, no decision row names a `services/**` path, and `bun scripts/upgrade-project.ts Projects/co-security --dry-run` shows zero `services/` rows.
- **AC-9 (missing file)** A fixture project with the directory but without `src/services/artex-client.ts` receives nothing on upgrade, and its `verify --manifest-only` reports V4 FAIL naming that path.
- **AC-10 (tag alignment)** The starter compose's default `ARTEX_TAG` equals the seed's `pin` (`v0.7.1`), asserted by `test/starter.test.ts`; after the project's own migration its compose names the same string.
- **AC-11** A `services/**` file is never a backport candidate (`detect-backport` E2/E3 filters) and never a `--surfaces` claim.
- **AC-12** The starter builds, typechecks and tests on its own: install works, `bun x tsc -p services/assessment-service --noEmit` clean, `bun test` in that directory passes offline.
- **AC-13** Compose consistency asserted from the file text: `ARTEX_SANDBOX=required`; one `ARTEX_TAG` drives all four images; the socket appears in exactly one service; `no-new-privileges` on panel and runner; `ARTEX_PG_DSN` absent and `ARTEX_PG_*` parts present; `ARTEX_JWT_KEY_DIR=/app/keys`; `ARTEX_HOST_WORKSPACE_ROOT` / `ARTEX_HOST_AUDIT_ROOT` required (`:?`); **the three volumes carry no `name:` key** (Compose derives `<project>_artex-{data,keys}` / `<project>_artex-pgdata`, so two projects on one host never share a database or key volume), and the adoption path is asserted instead of the pin — `ARTEX_DATA_VOLUME` / `ARTEX_KEYS_VOLUME` are honoured when set and absent by default. The pinned identity lives in the **project's** compose (`Projects/co-security/services/assessment-service/docker-compose.yml`), a different file with a different requirement (preserve existing data during its migration).
- **AC-14** Contract parity: no `?token=` / query-string credential anywhere in the starter; the probe-reason union and version floor `0.7.1` match the project's client; one zod parse per ARTEX response. *Health shape amended — see "Amendment 2026-12-19 — health contract" below.*
- **AC-15** No `.gitignore` change — `templates/common/.gitignore:1-16` ignores `.env`, `.env.*`, negates `!.env.sample`, ignores `node_modules/` unanchored; no host directory is created.
- **AC-16 (doc sweep)** After the skeleton lands: no delivered document claims the variant ships no service files, and no document outside the starter README describes the assessment service. Recorded with the grep used, since no gate covers it (§5.8).
- **AC-17** `templates/VERSION` unchanged; one `templates/CHANGELOG.md` `[Unreleased]` row (§8.3); `docs/decisions/DEC-20261213-02.md` exists with the §5.6 ruling text and this design's Related list cites it; the spec is registered.
- **AC-18 (image install report)** `new-project.ts`'s post-fetch success line prints the recorded `digest` for an image entry (never `<unknown commit>`), covered by one unit test on the report helper — in scope for this row, not a follow-up ticket (§8.5).

## 7. Test plan

| Suite | Cases |
|---|---|
| `tests/unit/upgrade-policy.test.ts` | `resolveClaim` for `services/…` compose, adapter, `.env.sample`, nested `test/` → `PROJECT_STATE`; a root `.env.sample` still → `SYNC`/`ENV_SAMPLE SYNC` (regression). |
| `tests/unit/variant-asset-claim-collision.test.ts` | green with `"services"` in the skip set (guard re-parses `upgrade-project.ts`). |
| `tests/unit/upgrade-tree-sync.test.ts` | new block **SERVICES NON-OVERWRITE** (AC-8/AC-9): fixture project with a divergent `services/assessment-service/`, apply-mode upgrade, bytes unchanged, no `services/**` decision row; second fixture with the directory but no adapter → nothing delivered. |
| `tests/unit/detect-backport*.test.ts` | a project-modified `services/**` file is not an E2/E3 backport candidate. |
| Starter `test/starter.test.ts` | contract parity (AC-14), inventory (AC-1), tag alignment (AC-10), README exclusion labels (AC-16 direction B). |
| Real tree | `bun scripts/validate-templates.ts` (0 errors, new image arm); `bun scripts/external-deps.ts verify --manifest-only --project templates/co-security` (exit 0, V4 pass, V12 warn); `bun scripts/check-upgrade-coverage.ts --strict --variant co-security`; `bun scripts/validate-variant-readiness.ts co-security` (R9 now executes). |
| Scaffold | new-project scaffold assertion for the 9 paths + the digest writeback; **new** `tests/unit/new-project-external-deps-report.test.ts` (AC-18: an image result reports its `digest`, never `<unknown commit>`; a git result still reports its `commit`); `bun scripts/test-scaffold-delivery-parity.ts` and `bun scripts/test-l3-to-variant-promotion.ts` unchanged. |
| Starter package | `bun x tsc -p services/assessment-service --noEmit`; `bun test` in the starter dir; static compose assertions (AC-13). |

## 8. Migration / rollout notes

1. **One PR, one order:** skeleton files + `resolveClaim` branch + `VARIANT_ASSET_DIR_SKIP` entry + seed land together. The seed must never exist in a tree the validator cannot pass, and the skeleton must never exist in a tree where the collision guard fails.
2. **Delivery:** new co-security projects get the skeleton from the scaffold copy; existing projects get **nothing** (`PROJECT_STATE`). No fleet sweep, no CHANGELOG-driven upgrade row for them.
3. **Release ledger.** `templates/VERSION` stays unbumped; the implementation adds this row under `## [Unreleased]` in `templates/CHANGELOG.md`:
   `- **[2026-12-13]**: feat(security): **co-security ships an ARTEX consumer starter — `services/assessment-service/` (compose, `.env.sample`, the `artex-client.ts` single coupling adapter, trimmed contracts, probe, one offline test) plus the `external-deps.json` seed for `ghcr.io/baarai/artex:v0.7.1` (AGPL-3.0, `review-standalone`, `DEC-20261119-02`; fork provenance `https://github.com/BaaRai/ARTEX`).` The template installs nothing: the scaffold copies the starter and its external-deps step pulls the image into the new project and writes the digest there. `services/**` claims `PROJECT_STATE` (scaffold-only; an evolved project service is never seeded, overwritten or backported) and `services` joins `VARIANT_ASSET_DIR_SKIP`. No schema, loader, validator or engine-pass change; one scaffold report-line fix (image entries print their digest, AC-18). Design `docs/designs/2026-12-13-co-security-artex-template-seed-design.md`; DEC-20261213-02. | automation-engineer`
   Then register the spec (`bun scripts/spec-register.ts --file docs/designs/2026-12-13-co-security-artex-template-seed-design.md --source architect --status implemented` per ADR-0074).
4. **`Projects/co-security` is out of scope.** It keeps its evolved service and its own sidecar env at the repo root; the fork migration is its decision (its own `DEC-20261213-01`, migration design §10). Adoption cannot reach it: `external-deps.json` is `PROJECT_STATE` on upgrade and `adoptSeedEntries` skips an id the project already has (`scripts/helpers/external-deps-reconcile.ts:288`), and the template's image differs from the project's, which surfaces as a report-only divergence.
5. **Risks found while reading the code** (all must be handled by the implementation):
   - `tests/unit/variant-asset-claim-collision.test.ts` fails without the skip-set entry — the claim change alone is not enough.
   - The scaffold renders `{{UPPER_SNAKE}}` in `.md` regardless of claim; the starter README must carry none.
   - A promotion (`l3-to-variant-pipeline.ts`) would copy a project's full service into the template; that stays an adjudicated Phase-B act, never an automatic flow (§5.9).
   - Nothing typechecks the starter from above: L0 `tsconfig.json` includes `scripts/**` only, `templates/` is excluded, and `scripts/typecheck.ts` reports over the same include. Starter typechecking is an explicit step (README + AC-12), not a fleet gate — a deliberate coverage gap to accept or ticket.
   - A nested `package.json` is outside the root workspace, so root `bun install`/`bun audit` never touch it; the starter resolves `zod` on its own first install (no lockfile ships).
   - The scaffold success line prints `<unknown commit>` for a successful image install (§5.4) — **in this row's scope** (AC-18), not a follow-up ticket.
   - **Volume identity diverges by design — starter derived, project pinned.** The starter compose carries no `name:` on its volumes, so Compose derives `<project>_artex-data` / `<project>_artex-keys` / `<project>_artex-pgdata` per scaffolded project: two co-security projects on one Docker host never share an ARTEX database and never adopt each other's key volume. The project keeps the pinned live identity (`assessment-service_artex-data` / `-keys`) because its migration must reuse the existing volumes; that pin is a project-file requirement, not a template one. A project that must adopt an existing deployment's volumes sets `ARTEX_DATA_VOLUME` / `ARTEX_KEYS_VOLUME` explicitly — the only path to a shared volume, and therefore an auditable one. The runner's `ARTEX_HOST_*_ROOT` reads the real name via `docker volume inspect <actual> --format '{{.Mountpoint}}'`, so it needs no assumption about which form is in use.

## 9. Open questions

1. **Starter size.** Keep `src/probe.ts` and the two-block `test/starter.test.ts` (9 files, "runnable and testable") or trim to the 7-file minimum with "runnable" meaning "compiles"? Recommendation: keep — they are what makes the skeleton verifiable without a panel.
2. **Creation-time dependency install.** The scaffold runs `bun install` for the project root only; the starter's `zod` is installed by the developer (`cd services/assessment-service && bun install`). Should a follow-up add a scaffold step for nested packages? (Out of scope; it touches `new-project.ts`'s post-copy sequence.)
3. **Compatibility test.** Should a later wave add `compatibility_test` to the seed once an offline probe exists (today's probe needs a live panel + credential)? Image pin moves are manual, so nothing needs it yet.
4. **Top-dir naming and claim strength.** `services/` is a new top-level convention (`procedures/`, `process/`, `governance/`, `decisions/` are the existing ones), and `PROJECT_STATE` means no upgrade ever seeds it — including into a project that predates it. Confirm both before a second variant grows one.

---

## Amendment 2026-12-19 — health contract

**Finding.** A live rehearsal against `ghcr.io/baarai/artex:v0.7.1` (image revision
`6479ed70`) showed `GET /api/health` answering exactly `{"ok":true}` — no `service`, no
`version`. The starter had copied the project's pre-rehearsal contract (`service`
required, a missing `version` parsed as `"dev"`), so a new co-security project's
`bun run probe` would have failed with `api_surface_changed` against the real image.

**Source of truth.** The project's
`Projects/co-security/docs/designs/2026-12-13-artex-baarai-071-migration-design.md`,
section *§9.1 Amendment 2026-12-19 — health contract (rehearsal finding)*, rules B.1–B.9
and the mapping table C. This amendment mirrors its health and probe parts into the
starter; nothing else of the project client is copied.

**Changes (R6 / AC-14).**

- `artexHealthSchema` (`src/domain/contracts.ts`): `ok` required boolean; `service` and
  `version` optional (`version` no longer defaults to `""`).
- `probeOnce` (`src/services/artex-client.ts`): `ok:false` → new reason `unhealthy`;
  `service_mismatch` only when `service` is **present** and not `artex`; `version_unknown`
  narrowed to "reported but unparseable" and still fails; `version_floor` unchanged.
- **No runtime version** → probe `ok:true`, `version` undefined, warning
  `version_unverified`, independent of `ARTEX_ENFORCE_VERSION_FLOOR`. Failing closed here
  would make ARTEX permanently unavailable on the pinned image; the floor is enforced by
  the `ARTEX_TAG` pin / image label instead. No endpoint is invented or called for a
  version.
- `src/probe.ts`: a warning prints to stderr and keeps exit 0. The README states the
  runtime-version gap and the pin-as-version-check; the `.env.sample` comment on
  `ARTEX_MIN_VERSION` says it applies only when a version is reported.
- `test/starter.test.ts`: the default health body is the recorded literal `{"ok":true}`
  with a `source:` citation (rule D of the project amendment), replayed through a real
  `ArtexClient`; the richer bodies (v0.3.15 `{ok,service,version}`, `ok:false`, a foreign
  `service`) are opt-in variants via the existing injected fetch. No stub helper file is
  added, so the §5.2 inventory stays exactly 9 files (AC-1) and nothing installs into the
  template (AC-5).

**Scope note.** The project's client also gained `auth_not_initialized` (an auth-status
check before the authenticated surface). That step is not part of the health contract and
is not mirrored here; the project's fuller client replaces this one after creation.

---

## Amendment 2026-12-21 — ARTEX v0.7.2 pin and automatic sandbox release

**Finding.** The project moved its ARTEX pin from `v0.7.1` to `v0.7.2` (project design
`Projects/co-security/docs/designs/2026-12-21-artex-v072-upgrade-design.md`, project
decision `DEC-20261221-01`, landed as `5throck/co-security#322`). v0.7.2 releases a
finished task's `artex-worker-<id>` / `artex-egress-<id>` containers and its
`artex-task-<id>` network after the task is terminal and quiescent for up to 10 minutes
(and reaps stale sandboxes on panel start), while the task record, findings, activity,
audit and workspace files remain. It also defaults a new task's Turbo mode to ON when
the `turbo` field is omitted, and reports `service`/`version` only on the authenticated
health response (the unauthenticated `/api/health` body is still `{"ok":true}`).

**Changes (R1, R6, R7, R13, AC-10, AC-14).**

- `templates/co-security/external-deps.json` — `artex.pin` `v0.7.1` → `v0.7.2`
  (image, as-is, AGPL-3.0, `license_decision: DEC-20261119-02` unchanged; root
  `DEC-20261221-02` records the template pin move).
- `services/assessment-service/docker-compose.yml` and `.env.sample` — all four image
  rows become `${ARTEX_TAG:-v0.7.2}` / `v0.7.2` (`.env.sample` also notes the v0.7.2
  automatic release; `ARTEX_MIN_VERSION=0.7.1` stays the floor).
- `src/services/artex-client.ts` — `createTask()` sends `turbo: false` explicitly
  (v0.7.2 defaults Turbo ON when omitted; v0.7.1 ignores the unknown field); the
  response DTO stays the same shape. Health comments note the unauthenticated v0.7.2
  body is unchanged from the recorded v0.7.1 literal; the probe logic is unchanged.
- `src/domain/contracts.ts`, `src/probe.ts`, `README.md` — pinned-version and health
  wording updated; the starter README now cites the project's v0.7.2 upgrade design as
  well as the v0.7.1 migration design.
- `test/starter.test.ts` — AC-10 tag alignment asserts `v0.7.2`; AC-13 asserts the
  compose defaults `v0.7.2`; a new contract test asserts `createTask()` sends
  `turbo:false` and no `target_gate`. The recorded health literal citation stays the
  historical v0.7.1 record (`source: recorded live 2026-12-19, ghcr.io/baarai/artex:v0.7.1
  (image revision 6479ed70)`); the 9-file inventory is unchanged (AC-1) and nothing
  installs into the template (AC-5).
- `templates/CHANGELOG.md` `[Unreleased]` — one entry; `templates/VERSION` stays
  unbumped (R12).

**Scope note.** The template-starter ownership rule is unchanged (`services/**`
`PROJECT_STATE`, scaffold-only). Existing projects receive nothing from this change;
new co-security projects scaffold the v0.7.2 starter and the 2026-12-21 pin.
