# AGENTS.md — services/co-workspace

> Component instructions for AI tools working in this directory. Workspace-wide rules live in
> the repository root `AGENTS.md`; governance record: ADR-0092, design:
> `docs/designs/2026-09-27-co-workspace-service-design.md`. Related designs:
> `2026-09-27-co-workspace-phase2-hardening-design.md`,
> `2026-09-27-co-workspace-qa-fair-and-security-review.md`,
> `2026-09-28-co-workspace-usability-wave-design.md`,
> `2026-09-29-co-workspace-provider-key-config-design.md` (all under `docs/designs/`).

## What this is

co-workspace serves the workspace's variant agent teams (`templates/co-*`) over an
OpenAI-compatible web API. On request it scaffolds a tenant project with
`scripts/new-project.ts --platform hermes`, relocates it into the data directory, and runs
headless Hermes sessions (`hermes chat -q --format stream-json`) inside it. The service is
multi-user: sign-in is required by default in compose (`CO_WORKSPACE_LOGIN_REQUIRED`), with
per-user accounts, CSRF guard, quotas, and opt-in docker isolation per turn. Bare-metal runs
still default to a loopback bind. Current behavior: `README.md` (Security model).

## Second entry point: LibreChat workspace server

`src/workspace/server.ts` is a separate server that LibreChat calls over MCP (stage 1, not deployed;
ADR-0118, design `docs/designs/2026-12-24-co-workspace-librechat-adoption-design.md`). It does not
use Hermes. `scripts/convert-team.ts` turns `templates/co-*` into LibreChat agents, skills and a
read-only script bundle. Stack and operation: `README.md` and `docs/operator-runbook.md`.

| Path | Purpose |
|---|---|
| `src/workspace/` | Identity, MCP tools, path rules, signed links, jobs, audit |
| `src/workspace/manifest.ts` | Script bundle hashes: build, load, verify |
| `src/workspace/script-policy.ts` | Closed list of the scripts and arguments that `run_script` may run |
| `src/workspace/runner.ts` | One tool container for each call, through the broker |
| `src/converter/` | Team templates to LibreChat objects |
| `docker/librechat/`, `docker/tools/` | Stack files and the tool image |

- A user can allow `run_script` for a conversation; `run_code` always asks. `run_script` must
  therefore never run code that an argument or the working folder supplies. Add to
  `script-policy.ts` only after reading the script and all that it imports or starts, and review
  an entry again when its template script changes. Instructions to the model are not a control.
- The runner's container arguments and the broker's tool profile must match exactly.
- LibreChat runs unmodified; `external-deps.json` is the only place that names its version.

## Layout

| Path | Purpose |
|---|---|
| `src/config.ts` | Three-tier config; infrastructure tier reads `CO_WORKSPACE_*` env vars |
| `src/scaffold.ts` | Subprocess bridge to `scripts/new-project.ts` (no import API exists) |
| `src/tenant.ts` | Per-tenant `HERMES_HOME` seeding, `config.yaml` stamping, `chownTree` (the registry itself lives in `src/registry-db.ts` — SQLite since Phase 3) |
| `src/hermes.ts` | Session spawn, stream-json (JSONL) parsing, `--usage-file` accounting |
| `src/openai.ts` | OpenAI wire translation (models list, chat completions, SSE chunks) |
| `src/anthropic.ts` | Anthropic Messages wire translation (`/v1/messages`, event frames, count_tokens stub) |
| `src/gemini.ts` | Gemini wire translation (`/v1beta` generateContent, event frames, countTokens stub) |
| `src/server.ts` | Routing, native REST + `/v1` endpoints, per-tenant chat serialization |
| `src/auth.ts` | Bearer-key auth (constant-time compare), exempt routes |
| `src/users.ts` | Local accounts, hashed sessions, signup/login/profile, email-hash storage |
| `src/google-sso.ts` | Google SSO (OAuth code flow, state + PKCE) |
| `src/registry-db.ts` | SQLite tenant registry (`<variant>::<principal>` key) |
| `src/tenant-files.ts` | Tenant-confined read-only files API and per-turn history store |
| `src/hardening.ts` | Rate limiter, CSRF guard, audit log, mail-outbox expiry |
| `src/claude.ts` / `src/codex.ts` / `src/antigravity.ts` | Alternative runtime adapters (Claude Code, Codex CLI, Antigravity), normalized to the hermes event shape |
| `src/util.ts` | Shared helpers: ids, cross-volume moves, JSON persistence, tailing |
| `web/index.html` | Single-file demo chat page (dev aid, not the product surface) |
| `docker/` | Dockerfile + compose (build context is the workspace root) |
| `scripts/` | Operator commands: `backup.ts` (online verified backup + retention), `prune-verifications.ts` (expired verification/reset-token sweep) |
| `data/` | Runtime data (gitignored): accounts, registry, `storage/<principal>/<project>/` team files, Hermes homes, usage reports |

## Invariants

- Do not import from the workspace-root `scripts/` — the scaffold engine is invoked as a
  subprocess only. The service's own operator scripts live in `services/co-workspace/scripts/`.
- One `HERMES_HOME` per tenant; never share a home across concurrent tenants (per-home SQLite).
- `skills.trusted_project_dirs` in a generated tenant `config.yaml` names only that tenant's
  project directory (ADR-0088 D7 posture). Never widen it.
- `--usage-file` does not reach `chat` runs (top-level `-z` feature, live-verified): token
  accounting comes from the terminal `result` envelope.
- Secrets (seeded `auth.json` / `.env`, provider keys, session tokens) never appear in API responses or logs. In provider key mode the provider key is stored in plaintext in each tenant's `config.yaml` (`model.api_key`) by necessity — hermes turns do not read it from env; accepted risk documented in ADR-0092 Addendum 9.
- Zero new runtime npm dependencies; bun built-ins only.

## Commands

```sh
bun install          # dev deps for typecheck (typescript, @types/bun)
bun run dev          # start on 127.0.0.1:9030 (config via CO_WORKSPACE_* env)
bun run typecheck    # tsc --noEmit over src/ and scripts/
bun run backup       # online verified backup + retention prune (docs/backup-restore.md)
bun run prune-verifications            # dry run: report expired pending/reset rows
bun run prune-verifications --apply    # delete them (docs/data-handling.md §4.1)
```

Unit tests live in the workspace suite: `bun test tests/unit/co-workspace-*.test.ts`
(fake scaffold + fake Hermes binaries; no network, no LLM calls).
