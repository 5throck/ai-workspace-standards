# co-workspace

Serve the workspace's variant agent teams (`templates/co-*`) as **chat sessions over
OpenAI/Anthropic/Gemini-compatible web APIs**, backed by headless
[Hermes Agent](https://github.com/NousResearch/hermes-agent) runtimes.
Governance: ADR-0092 · Design: `docs/designs/2026-09-27-co-workspace-service-design.md`,
`docs/designs/2026-09-28-co-workspace-usability-wave-design.md`.

**Current posture:** multi-user (sign-in required, per-user identity and quotas), a web
app with explicit **team** creation, an account model with verified email changes and
admin-issued temporary passwords, an admin panel (stats, users, audit), and
**docker isolation** (opt-in via the socket override) — each agent turn runs in an ephemeral sibling container that mounts
only that team's files. See [Security model](#security-model).

## Operational readiness

The service is operated from the workspace checkout. These documents are the operating
record; the commands in them exist in this repository, and gaps are labelled as gaps.

| Document | Covers |
|---|---|
| [`docs/operator-runbook.md`](docs/operator-runbook.md) | Start/stop, health, deploy, upgrade, rollback, credential rotation, logs, incidents, known limitations |
| [`docs/backup-restore.md`](docs/backup-restore.md) | The persistent stores, the online backup command with daily/weekly retention, scheduling, restore procedure, recorded restore test (2026-12-08) |
| [`docs/migrations.md`](docs/migrations.md) | users.db v1-v6 and registry.db v5, the one-way steps, the downgrade guard, upgrade and rollback posture |
| [`docs/data-handling.md`](docs/data-handling.md) | Data classes in the stores, retention as implemented, deletion path, erasure procedure |
| [`docs/auth.md`](docs/auth.md) | Sign-in, sessions, API keys, admin rules, the Google SSO contract (state/PKCE/verified-email linking) and its failure modes |
| [`docs/user-guide.md`](docs/user-guide.md) · [`docs/user-guide_ko.md`](docs/user-guide_ko.md) | The non-developer guide to the web app: sign-in, teams, chat, account settings |

**Upgrade note — users.db v6 (2026-12-19 co-workspace UI design, §Admin-only access):** the
v6 migration adds per-principal entitlement versions. After upgrading, **every admin
session must sign in again once** (pre-v6 sessions carry no recorded version and fail the
admin gate fail-closed). An **older binary refuses a v6 users.db** (the downgrade guard) —
rolling the gateway back to a pre-v6 build requires **restoring the pre-migration
`users.db` backup** (see [`docs/migrations.md`](docs/migrations.md) §5.2).

Readiness is measured by `bun scripts/validate-variant-readiness.ts --workspace-service`
(W1-W8; report-only at the workspace root today).

## How it works — teams

- A **team** = one agent workspace for one user and one variant (one `templates/co-*`).
  The registry keys teams by `<variant>::<principal>`; there is exactly one active team
  per pair, and the web UI never auto-creates one — creation is explicit
  (**+ New team** → pick a variant, optional name → `POST /sessions`).
  Shared teams (round 3) add a group-owned kind keyed `<variant>::group:<id>` — one team
  per (group, variant), accessible to the group's live members; personal teams keep the
  one-per-pair rule.
- The web composer always targets the selected team (`POST /tenants/:id/chat`), so a
  team can only be chatted in after it exists. Deleting a team removes the tenant
  (registry row, project files, Hermes home, history) permanently.
- **API wires keep lazy provisioning**: OpenAI/Anthropic/Gemini clients resolve or create
  the team for their (`model`, `user`) key on first message, as documented — that is the
  wires' public contract and is covered by tests.

## Web UI

- **Sidebar** — sessions grouped by **variant** by default (recency inside each group,
  collapsible groups, Today badges); a toggle at the SESSIONS header flips to recency
  grouping (`gw-grouping`, persisted). `+ New team` opens the creation modal (catalog
  from `/v1/models`, beta behind its own toggle). Each group header carries
  **Delete variant**, gated behind a confirm modal that lists every team and requires
  acknowledging that needed files have been secured.
- **Chat** — responses stream live; while a team is provisioning the log shows its
  progress stages (`⏳ [scaffolding] …`). Enter sends, Shift+Enter breaks a line
  (IME-safe: Enter that commits a Korean/Chinese candidate never fires).
- **Voice conversation** — optional hands-free loop, browser-native Web Speech API
  (Chrome/Edge-class browsers). Enable the capability in the **Account modal**
  (`Voice conversation` toggle, persisted) and the composer shows an orb button;
  clicking it starts the loop **for the current page session** — listen, auto-submit
  the transcript, speak a short spoken summary (Short Answer / first paragraph,
  ≤200 chars) while the full answer renders on screen, then re-arm the microphone.
  Clicking the orb again stops the loop; so does a recognition error (a denied mic
  permission surfaces as "Microphone permission denied" instead of failing silently).
  The browser's microphone permission still gates every session, and page loads start
  silent — the mic never arms by itself (T-20261004-027: the brief ambient design that
  re-armed on page load, PR #1399, was superseded by this one-button per-session loop).
- **Account modal** (✎) — password change (current password required) and self-service
  email change with verification. Display names are changed by an admin.
- **Team settings → Variables** (header button when a team is selected) — lists the team's
  effective variables (platform → team → personal precedence) with name, kind, effective
  value (plain values shown escaped; secrets only as "set — write-only"), source badge,
  description, last modifier/time, last injected with a **Used in last turn** marker, and
  per-row copy-name / edit-or-replace / history / delete actions. Search and filter by
  name, kind and source; overrides links reveal shadowed layer metadata (scope/version,
  never values). Create/edit shows the server classification rule with an override toggle,
  the secret write-only wording, short-secret redaction warnings, and `injectFor` caller
  kinds (plain defaults to session/bearer/attach; secrets default to session/bearer and
  cannot include attach). Paste a `.env` block into the name field or upload an `.env` file
  to open the import panel: **Preview** runs a dry run grouped into Added / Changed /
  Unchanged / Replace / Rejected (names, line numbers and reason codes only — never
  values), and **Confirm import** sends per-row `expectedVersions`; a 409 row change asks
  you to preview again and stores nothing. **Export** shows/copies/downloads the `.env`
  text (secrets only as `# NAME=<secret, not exported>`), **Stop active turn** ends the
  team's running turn, and **History** shows a metadata-only timeline with rollback
  controls for plain rows only. Banners explain process-isolation plain-only mode, attach
  plain-only mode, disabled variables and degraded/sealed health. Accessibility checklist:
  [`docs/accessibility-variables-checklist.md`](docs/accessibility-variables-checklist.md).
- **Admin panel** (⚙, admins only) — stat boxes, three composition donuts (tenants by
  status / by variant / users by state), per-user ranking bars, and the users table with
  search + paging: rename, reset password (one-time temp password, Copy button), delete
  (archive or remove tenant files).
- **Admin console → Variables** (`#/variables`, admins only) — read-only metadata view over
  `GET /admin/variables` and `GET /admin/variables/status`: search/filter by name, kind,
  scope and tenant; table of name, kind, scope, scope/team, secret size bucket (never exact
  `value_bytes`), description, last modifier/time and last injected; health summary with
  sealed-row counts per KEK version (`missing_version` / `auth_failed`), scrub-sealed teams
  (tenant, runtime, `sealed_at`), process-exposed KEK versions and `installMismatch`.
  Metadata only — no plain or secret value is ever rendered. Platform writes remain via the
  API/runbook.

## Stage 2–5 contract notes (2026-12-19 UI design, remaining scope)

- **Modular workspace shell (Stage 2 slice)** — `web/ws/` native ES modules (shell, team
  directory + create modal + provisioning poll, chat with incremental SSE framing and a
  run-ID-only Stop, artifacts Files/Preview/History with safe text download, account card
  + password/sessions modal). Rollout: `CO_WORKSPACE_WEB_UI=legacy` (default) serves the
  existing page on `/`; `modular` serves the new shell; `GET /legacy` and `GET /app` always
  reach both entry points, so rollback is the flag alone. Assets under `/ws/*` reuse the
  shared client modules (`request`, `scope`, `prefs`, `downloads`) and the token sheet; the
  modular user bundle carries no Atlas/console entry. The slice also carries voice
  conversation (Web Speech loop over the same pure `app-helpers.js` state machine, orb +
  voice-language select in the composer, voice-first reveal after the spoken summary,
  `gw-voice-enabled` / `gw-voice-lang` shared with the legacy page) and the account modal's
  email-change flow (verification key), so the modular shell is at feature parity with the
  legacy workspace page for ordinary users.

- **Run-scoped cancel** — every chat dispatch (native + OpenAI/Anthropic/Gemini wires)
  returns a server-issued `x-run-id` header bound to tenant + submitting principal.
  `POST /tenants/:id/runs/:runId/cancel` authorizes that EXACT run: the owner stops their
  own run; a password-set admin may stop any run (audited as `admin.run.cancel` with the
  admin actor, independent of the run owner); anyone else gets the uniform `403`. A
  repeated Stop returns the same terminal outcome (`completed | failed | cancelled`).
  Cancelling a QUEUED run never spawns a process; cancelling a RUNNING one kills it
  (the turn settles as a partial row). The legacy tenant-wide `POST /tenants/:id/cancel`
  is unchanged.
- **Shared-create idempotency** — `POST /sessions` with `group` accepts an
  `Idempotency-Key` header bound to principal + operation + payload (15-minute store):
  a repeat returns the same status + body (`idempotency-replayed: true`); the same key
  with a different payload is `409 idempotency_key_conflict`.
- **Operator work queue** — `GET /admin/work-queue` (admin-only, no-store): provisioning
  failures, tenant-loop export freshness (`ok | stale | missing | unreadable`), and
  bounded audit signals. Rendered on the admin console dashboard with links to the owner
  views; user searches (`GET /admin/users?q=`) and CSV exports write admin-read audit rows.
- **Delegation projection** — `GET /admin/atlas/delegation` (admin-only, flag-gated,
  audited): an allowlist-only read of `tickets/*.yaml` + `tickets/governance/*.yaml`
  (`ref, kind, status, priority, coarse createdAt, source, actions: []`). Titles, bodies,
  results, errors, fingerprints, history actors and metadata are never read or serialized;
  no in-app action until a separately reviewed action contract exists.
- **Negative-gate measurement** — `bun services/co-workspace/scripts/measure-negative-gate.ts
  [--n 200] [--alpha 0.05]` boots an in-process gateway and sends ≥200 requests per class
  (non-admin existing/nonexistent target, signed-out existing/nonexistent, same-length ids,
  interleaved sampling): asserts byte-identical denials and a two-sided Mann-Whitney U test
  at α = 0.05 (rank-based so a scheduling blip cannot create a false signal). Opt-in, not
  part of the default test suite.
- **Narrow layout + a11y baseline** — the legacy workspace page stacks to a single column
  at ≤860px (no horizontal overflow at 320px); `--faint` tokens raised to WCAG 2.1 AA
  contrast (5.07:1 dark / 6.00:1 light); tokens.css values and shell controls carry accessible
  names; reduced-motion guards verified by tests.

## Languages (i18n)

The web UI ships **English (source)**, **Korean** (`ko`), **Japanese** (`ja`) and
**Spanish** (`es`) (`web/i18n.js` catalogs; workspace i18n policy: flat dot keys, `en`
source of truth, BCP 47 codes). All four locales carry the full key set with matching
placeholders; the language picker lists them in endonym order and a stored choice wins over
browser language detection. Locale-aware `Intl` helpers
(`formatNumber`, `formatDateTime`, `collatorFor`) are wired into the pages: counts and dates
in the admin console, turn/session timestamps and token counts in the workspace (legacy and
modular shells), Atlas team/delegation/explore dates, and collation for the team switcher
tie-break, variant/session ordering and the Atlas hub ring. The page locale is a browser UI
preference (`gw-locale` in localStorage): a stored choice
wins, else the first supported browser language, else English. Language pickers live on
the login page, the workspace header, the Atlas nav and the admin console header; switching
re-renders the visible views immediately.

Covered today: login page, workspace/chat page (sidebar, composer including attachment
controls, artifacts, account modal, voice, delete confirms), team switcher, Atlas shell +
views, admin console chrome (nav + page titles). Catalog values are plain text except the single allowlisted markup key
`workspace.projectLine` (its interpolated name is escaped). Admin console **page bodies**
and server API error strings remain English (machine-readable API contract). To add a
locale: add a `LOCALES` entry and a `CATALOGS[code]` block with full key parity —
`tests/unit/co-workspace-i18n.test.ts` enforces key-set parity and that every
`data-i18n`/`tr("…")` key referenced by the pages resolves.

## Accounts & sign-in

- **Sign-up** is PII-safe: a login ID + email + password create a pending account; the
  verification mail (dev mailer → outbox dir) activates it and the raw email is dropped —
  only a SHA-256 hash is kept for uniqueness. The same privacy invariant covers later
  email changes (see below), so the signup notices stay true.
- **Sign-in** issues an HttpOnly session cookie (hashed server-side; 24 h absolute TTL and
  4 h idle by default, `CO_WORKSPACE_SESSION_TTL_HOURS` / `_SESSION_IDLE_HOURS`). The full
  contract is in [`docs/auth.md`](docs/auth.md).
- **Password change** (self-service) requires the current password; other sessions are
  invalidated. **Admin reset** issues a one-time **temp password** (15 min) — shown once
  with a Copy button — which forces a password change at first sign-in.
- **Email change** is self-service with verification: a staged pending row holds the new
  address ≤24 h; confirming swaps the account's email hash. Admins can rename users but
  never read their email.
- **Google SSO** links by verified email when `GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI` are set.

## Quickstart (bare metal)

Requirements: bun >= 1.1, a Hermes Agent install (`hermes` on PATH), this workspace
checkout, and LLM credentials in one of two modes.

**Recommended: provider key + base-url mode.** A static provider key needs no OAuth
tokens, so the per-turn `auth.json` re-seed is skipped.

```sh
cd services/co-workspace
bun install

CO_WORKSPACE_LLM_PROVIDER=custom \
CO_WORKSPACE_LLM_BASE_URL=https://api.openai.com/v1 \
CO_WORKSPACE_LLM_API_KEY=<provider key> \
CO_WORKSPACE_HERMES_MODEL=<model id> bun run dev
# [co-workspace] listening on http://127.0.0.1:9030
```

Creating a team needs a credential: sign up/sign in via the web UI (`/login`) or present an
API key. Anonymous team creation answers `401` unless `CO_WORKSPACE_ALLOW_ANON_PROVISIONING=true`
(and that switch requires explicit quotas at boot — see the configuration table).

`CO_WORKSPACE_HERMES_MODEL` is stamped as `model.default` into each team's generated
`config.yaml` (trust keys there scope project skills to the team directory). Without an
explicit model, Hermes auto-resolves one, which may be a paid model. See the
configuration table for the provider selector.

**Legacy/alternative: seed-home (OAuth) mode**, used when no key is configured:

```sh
CO_WORKSPACE_HERMES_SEED_HOME="$HOME/.hermes" bun run dev
```

`CO_WORKSPACE_HERMES_SEED_HOME` points at a Hermes home (signed in to at least one
provider) whose `auth.json`/`.env` seed each team's isolated `HERMES_HOME`.

## API wires (OpenAI / Anthropic / Gemini)

Any OpenAI-wire client works; no plugin needed. Auth: a Bearer key
(`CO_WORKSPACE_API_KEYS` or the key file, `key:label` maps a key to a trusted principal)
or a signed-in session cookie.

1. Open WebUI → **Settings → Admin Panel → Connections → OpenAI API**.
2. Add connection: URL `http://127.0.0.1:9030/v1`, key `sk-co-workspace` (any non-empty
   string). Models refresh lists the variant catalog; the first message lazily creates
   the team for that client key (takes a minute or two to scaffold), then the agent team
   answers.

Anthropic Messages (`/v1/messages`, streaming supported) and Gemini
(`/v1beta/models/{model}:generateContent|streamGenerateContent?alt=sse|countTokens`)
surfaces behave identically: `system`/`systemInstruction` are ignored (the team defines
its own instructions from AGENTS.md), `max_tokens`/`generationConfig` are accepted but
enforced through Hermes run ceilings, and team keying uses the key-file principal or the
optional `user` extension field (default `default`). The count-token endpoints return a
rough chars/4 estimate, not a tokenizer count.

## Native REST surface

| Method | Path | Purpose |
|---|---|---|
| GET | `/` , `/login` | Web app (redirects when signed out) / sign-in page — `Cache-Control: no-cache` |
| GET | `/health` | Liveness + config summary (no secrets) |
| POST | `/sessions` | Create a team `{variant, name?, description?}` → `202`; idempotent per (principal, variant) → `200` + `existing: true` |
| GET | `/tenants` , `/tenants?mine=1` , `/tenants/:id` | Registry (status: `provisioning/ready/failed`) — admins see all teams, everyone else only their own |
| DELETE | `/tenants/:id` | Remove the team: registry row, project files, Hermes home, history |
| POST | `/tenants/:id/attachments?turnId=<id>&name=<name>` | Upload one chat attachment (max 5 files, 10 MiB each, 50 MiB per turn) bound to the caller, team and client turn id; Docker isolation exposes the sealed turn dir read-only at `/work/attachments` |
| DELETE | `/tenants/:id/attachments/:attachmentId?turnId=<id>` | Remove an unclaimed attachment from the caller's turn |
| POST | `/tenants/:id/chat` | Raw Hermes stream-json events over SSE + `done`; accepts `{ message, turnId?, attachmentIds? }` and streams provisioning stages while the team prepares |
| POST | `/tenants/:id/cancel` | Cancel a running turn |
| GET | `/tenants/:id/history` | Recent turn summaries |
| GET | `/tenants/:id/files/*` , `/tenants/:id/file/*` | Team workspace listing / 256 KB-capped file content (owner or admin) |
| POST | `/auth/signup` · `/auth/verify` · `/auth/resend` | PII-safe account creation with email verification (dev mailer: outbox dir) |
| POST | `/auth/login` · `/auth/logout` | Session issue / destroy (temp-password logins carry `mustChangePassword`) |
| GET/PATCH | `/auth/me` | Session identity + usage / password change (`currentPassword` required) |
| POST | `/auth/email/change` · `/auth/email/verify` | Self-service email change with verification (hash-only storage) |
| GET | `/auth/google/login` · `/auth/google/callback` | Google SSO (OAuth code + PKCE) |
| GET | `/admin/stats` | Users/tenants/turns/disk aggregates (disk sizes cached 60 s) |
| GET | `/admin/users` | All users with status and usage |
| PATCH | `/admin/users/:id/name` | Rename a user (audited) |
| POST | `/admin/users/:id/reset-password` | Issue a one-time temp password (15 min, purges sessions, forces rotation) |
| DELETE | `/admin/users/:id?tenants=archive\|delete` | Delete a user and disposition their teams (audited) |
| POST | `/admin/reload` | Re-read the key file without restart (admin-only) |
| GET | `/admin/audit` , `/admin/mail-outbox` | Audit trail / dev-mailer contents (admin-only) |

## Session runtimes

`CO_WORKSPACE_RUNTIME` selects how team turns execute (default `hermes`):

| Runtime | Command | Provider | Continuity | Credentials | Container isolation |
|---|---|---|---|---|---|
| `hermes` | `hermes chat --format stream-json` | operator-configured | named thread (`--continue gw-<tenantId>`) | per-tenant HERMES_HOME (re-seeded per turn) | ✅ |
| `antigravity` | `agy -p --output-format stream-json` | Google | `--conversation <id>` (persisted) | local Antigravity login | ❌ |
| `claude` | `claude -p --output-format stream-json --verbose` | Anthropic | `--resume <session_id>` (persisted) | operator `claude login` (`~/.claude`) — never copied | ❌ |
| `codex` | `codex exec --json` (+ `resume <thread_id>`) | OpenAI | thread id (persisted) | operator `codex login` (`~/.codex`) — never copied | ❌ |

`CO_WORKSPACE_ANTIGRAVITY_BIN` / `_CLAUDE_BIN` / `_CODEX_BIN` override the binary paths.
Adding a runtime follows the P6 checklist: live protocol probe → adapter → persisted
continuity handle → credential model → isolation matrix → provider disclosure in
`/v1/models` → canned-JSONL tests.

### Runtime matrix (2026-10-03 CLI provider-key design)

| Runtime | Wire protocol | Continuity | Credentials | Process isolation | Docker-isolated turns |
|---|---|---|---|---|---|
| hermes (default) | `hermes chat --format stream-json` | named threads | provider-key (config.yaml stamp) or OAuth shared store | ✅ | ✅ (runtime image carries hermes) |
| claude | `claude -p --output-format stream-json` | `--resume <id>` | **provider-key → `ANTHROPIC_API_KEY` + `ANTHROPIC_AUTH_TOKEN` (+`ANTHROPIC_BASE_URL`)** or login mount | ✅ (gateway image carries the CLI) | ❌ not delivered (T-20261003-023 follow-up) |
| codex | `codex exec --json` | `exec resume <id>` | **provider-key → `OPENAI_API_KEY`** (custom base URL = `~/.codex/config.toml` stanza, operator-side) or login mount | ✅ (gateway image carries the CLI) | ❌ not delivered (same) |
| antigravity (agy) | `agy -p --output-format stream-json` | `--conversation <id>` | Google sign-in ONLY — the CLI exposes no API-key surface; login home mounted RO via `docker-compose.creds.yml` (binary baked via Google's official installer) | ✅ (agy baked in the gateway image) | ❌ blocked — no API-key credential path; mounting operator login state into a tenant container is a SEC-07-class exposure |

Injection precedence: a configured provider key whose family matches the runtime overrides
the operator's interactive login for that turn; family mismatch (e.g. a `gemini` key with
the codex runtime) injects nothing and warns at boot; `custom` matches both claude and
codex — the operator guarantees the base URL speaks that protocol. `zai` + claude requires
`CO_WORKSPACE_LLM_BASE_URL` pointing at the Anthropic-compatible endpoint
(`https://api.z.ai/api/anthropic`).

### CLI refresh (2026-10-03 cli-refresh design)

claude/codex are **pinned** in `docker/Dockerfile` and bump deliberately (never silent
`latest` — the Bun-pin policy precedent); a weekly scheduled workflow
(`cli-version-drift.yml`) opens an issue when a pin lags npm latest. After merging a bump,
refresh the running stack with:

    ./docker/rebuild.sh --runtime

which rebuilds the gateway image AND the per-turn runtime image (it builds FROM the gateway
image, so it inherits the baked CLIs — `--runtime` is required for turn parity). hermes
tracks the workspace checkout (`build-runtime-image.sh` rsyncs it); the agy installer has
no versioned artifact, so image rebuilds pick up current-at-build (caveat recorded in the
design). In-container background self-updates are inert by design.

## Configuration (environment)

| Variable | Default | Purpose |
|---|---|---|
| `CO_WORKSPACE_HOST` / `CO_WORKSPACE_PORT` | `127.0.0.1` / `9030` | Bind address (keep loopback unless fronted by auth) |
| `CO_WORKSPACE_DATA_DIR` | `services/co-workspace/data` | Accounts, registry, history, audit and team storage (`storage/<principal>/<project>/`) |
| `CO_WORKSPACE_DATA_DIR_HOST` | — | Host path of the data dir (bind + docker-isolation sibling mounts) |
| `CO_WORKSPACE_BACKUP_KEEP_DAILY` / `CO_WORKSPACE_BACKUP_KEEP_WEEKLY` | `7` / `4` | Retention for `bun run backup`: newest copy per day for N days, then newest per ISO week for M older weeks; the 2 newest are always kept |
| `CO_WORKSPACE_VERIFICATION_GRACE_HOURS` | `0` | Hours `bun run prune-verifications --apply` keeps an expired verification row before deleting it |
| `CO_WORKSPACE_WORKSPACE_DIR` | repo root | Workspace clone used for scaffolding |
| `CO_WORKSPACE_VARIANTS` | compose: `all` | Variant allowlist — `all` auto-discovers every `status: stable` `templates/co-*` |
| `CO_WORKSPACE_VARIANTS_INCLUDE_BETA` | `false` (compose: `true`) | Adds beta variants to the catalog (tagged `meta.status: "beta"`); also selectable per-creation in the New-team modal |
| `CO_WORKSPACE_TEMPLATE_VERSION` | HEAD (`templates/VERSION`) | Pin to a `template-vX.Y.Z` tag |
| `CO_WORKSPACE_HERMES_SEED_HOME` | — | Legacy/alternative (no provider key): Hermes home whose `auth.json`/`.env` seed team homes |
| `CO_WORKSPACE_HERMES_AUTH_DIR` / `CO_WORKSPACE_HERMES_AUTH_DIR_HOST` | `<seed>/shared` | Shared credential store — one token store across operator and teams |
| `CO_WORKSPACE_HERMES_MODEL` | Hermes auto | Model id stamped into team `config.yaml` (`model.default`), e.g. `upstage/solar-pro4:free` |
| `CO_WORKSPACE_LLM_PROVIDER` + `CO_WORKSPACE_LLM_BASE_URL` + `CO_WORKSPACE_LLM_API_KEY` | — (off) | **Provider key+base-url mode** (recommended; co-newbiz scheme): `PROVIDER` selects `openai \| anthropic \| gemini \| zai \| custom` (default `custom`; `none` = off). Boot validation accepts any safe provider token (`[a-z0-9][a-z0-9._-]{0,63}`, trimmed; `none` stays accepted) while these are the documented selector values; other safe tokens use the OpenAI-compatible key mapping. `BASE_URL` must be a valid `https://` URL with no whitespace. Teams authenticate with a static provider key — stamped into team `config.yaml` (`model.api_key`; hermes agent turns resolve keys through their secret scope and do not borrow ambient env) plus injected as the provider's env name (`OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GOOGLE_API_KEY` / `ZAI_API_KEY`) — and `model.provider`/`model.base_url` are stamped into team `config.yaml`; the OAuth auth.json re-seed is skipped. `zai` pairs with `https://api.z.ai/api/anthropic` (the coding-plan endpoint; hermes's `zai` provider preserves dotted model ids like `GLM-5.3-Flash`). `BASE_URL` is required for `custom`, optional override for named providers. Unset key = legacy shared-store/auth.json path. The stamped key is plaintext on the tenant's disk — use a dedicated low-limit key (ADR-0092 Addendum 9) |
| `CO_WORKSPACE_HERMES_REASONING_EFFORT` | `low` (key mode) | Default effort stamped into team `config.yaml` (`agent.reasoning_effort`) — thinking-mandatory models (glm-5.3-flash) reject effort-less requests, so key-mode turns run with zero operator flags. `low \| high \| max`; an explicitly empty value omits the stamp (compose uses `${VAR-low}`, so empty is kept, not defaulted) |
| `CO_WORKSPACE_RUN_BUDGET_SECONDS` / `CO_WORKSPACE_MAX_TURNS` | `300` / `100` | Wall-clock and tool-iteration ceilings per turn |
| `CO_WORKSPACE_INTERACTION_STANDARD` | `true` | Prepend the LLM Interaction Standard short form (docs/standards/llm-interaction-standard.md) to fresh sessions; `false` opts out |
| `CO_WORKSPACE_MODEL` | — | Runtime-neutral model for turns (claude: `--model`; hermes: config.yaml stamp); `CO_WORKSPACE_HERMES_MODEL` remains as an alias |
| `CO_WORKSPACE_TURN_EXTRA_ARGS` | — | Extra argv for every turn across runtimes; `CO_WORKSPACE_HERMES_EXTRA_ARGS` remains as an alias. Hot-swappable via `PUT /admin/turn-config` without a restart |
| `CO_WORKSPACE_HERMES_TOOLSETS` / `CO_WORKSPACE_HERMES_EXTRA_ARGS` | — | Toolset scoping (`-t`) and extra CLI args per session |
| `CO_WORKSPACE_QUOTA_WINDOW` | `lifetime` | `daily` resets per-team quota counters each UTC day |
| `CO_WORKSPACE_API_KEYS` / `CO_WORKSPACE_API_KEYS_FILE` | — | Bearer keys; `key:label` (key file only) maps a key to a trusted principal, extended by attach mode (ADR-0092 Addendum 17) to `key:label,expires,spoke-id` — `expires` (ISO timestamp) revokes by expiry (an expired or unparseable-expiry key 401s), `spoke-id` scopes the key to one spoke and becomes the principal for attached-tenant ownership (always gateway-derived from the verified key, never client-asserted); the file re-reads on `POST /admin/reload` |
| `CO_WORKSPACE_LOGIN_REQUIRED` | compose: `true` | Web app requires a session; keyless, sessionless visitors are redirected. A valid Bearer key satisfies the demand without a session, so keys and the login gate compose (ADR-0092 Addendum 15) |
| `CO_WORKSPACE_WEB_UI` | compose: `legacy` | Workspace UI served on `/`: `legacy` (existing single-file page, default) or `modular` (native-ES-module shell in `web/ws/`). `GET /legacy` and `GET /app` always reach the two entry points, so a rollout/rollback is the flag alone — no tenant data or runtime API changes |
| `CO_WORKSPACE_ATLAS_ENABLED` | compose: `false` | Admin-only Atlas shell (team index + hub-and-spoke support topology, design 2026-12-19 §Admin-only access). The admin gate runs BEFORE this flag: non-admins always receive the uniform denial whatever the flag state. Flag off: admins get a "disabled" page on navigation and 404 from Atlas APIs |
| `CO_WORKSPACE_PUBLISH` | `127.0.0.1` | Host IP of the compose publish binding; `0.0.0.0` exposes the gateway on all interfaces — keep auth on before widening (see Security model) |
| `CO_WORKSPACE_CSRF_REQUIRED` | compose: `true` | Keyless mutating requests need `x-requested-with: co-workspace` |
| `CO_WORKSPACE_TRUST_PROXY` | `false` | Key auth rate limits on the right-most `X-Forwarded-For` hop (set only behind a reverse proxy); otherwise the socket peer IP |
| `CO_WORKSPACE_TENANT_MAX_PER_PRINCIPAL` | `0` (=unlimited; compose: `10`) | Teams per principal — set a positive value for multi-user deployments |
| `CO_WORKSPACE_TENANT_MAX_TURNS` / `CO_WORKSPACE_TENANT_MAX_TOKENS` | `0` | Per-team turn/token caps (`429`, enforced before a turn starts) |
| `CO_WORKSPACE_ISOLATION` | `process` | `docker` = per-turn ephemeral sibling container (tenant files only) |
| `CO_WORKSPACE_RUNTIME_IMAGE` | `co-workspace-runtime:latest` | Runtime image for docker isolation (the gateway image also qualifies — it carries hermes) |
| `CO_WORKSPACE_TOOL_IMAGE` | — (tool containers refused) | Read by the docker broker only. The one image it accepts for the LibreChat workspace server's tool containers (no network, read-only root, no environment). Build it with `docker/build-tools-image.sh`. Leave unset for the current gateway |
| `HERMES_TAG` | — (required for builds) | Required pinned Hermes base image tag or digest — the suffix after `nousresearch/hermes-agent:` (a specific tag such as `v0.21.0`, or `tag@sha256:<digest>`). Set it in `docker/.env`; there is no default and an unset/empty or `latest` value fails the build. A change is deliberate and classified [Rebuild]: `./rebuild.sh --runtime` builds the gateway/runtime images, runs the in-image SQLite version gate (records the pinned tag, Bun `sqlite_version()`, Hermes Python `sqlite3.sqlite_version` and the Hermes scrub self-test), and recreates containers only after the gate passes |
| `CO_WORKSPACE_DOCKER_BIN` | `docker` | Docker CLI used for isolation spawns |
| `CO_WORKSPACE_INSTANCE_ID` | `default` | Label value on turn containers; at boot the gateway removes leftover turn containers carrying its own id (set distinct ids when several gateways share one Docker daemon) |
| `CO_WORKSPACE_COOKIE_SECURE` | `auto` | `true`/`false` force the session-cookie `Secure` flag; `auto` sets it on HTTPS requests, or on `X-Forwarded-Proto: https` only when `CO_WORKSPACE_TRUST_PROXY=true` |
| `CO_WORKSPACE_SESSION_TTL_HOURS` / `CO_WORKSPACE_SESSION_IDLE_HOURS` | `24` / `4` | Session hardening (2026-10-03): absolute lifetime and idle expiry — activity slides the idle window but never past the absolute cap; sign-in is required again after either. Admin destructive ops additionally re-confirm the operator password per call |
| `CO_WORKSPACE_ALLOW_ANON_PROVISIONING` | `false` | `false` = creating a team requires a credential (sign-in or API key); unauthenticated creation answers `401` and is audited (`tenant.provision.denied`). `true` restores zero-friction anonymous first-use for throwaway deploys — and REQUIRES explicit quotas (`CO_WORKSPACE_TENANT_MAX_TURNS`, `_TENANT_MAX_TOKENS`, `_PRINCIPAL_MAX_TOKENS`): boot fails when any of them is `0`, because anonymous tenants would otherwise spend unmetered provider tokens (2026-10-03 review M6) |
| `CO_WORKSPACE_DATA_VOLUME` | — (bind mode) | Volume-subpath mode (T-20260930-038): a named Docker volume holding `storage/<P>/<N>/…`; turn containers mount it via `volume-subpath` and no host path is ever named to the daemon. Requires `docker-compose.volume.yml` in `COMPOSE_FILE` and `docker volume create` first (boot probe fails fast) |
| `CO_WORKSPACE_ATTACHMENTS_VOLUME` | — (bind/process mode) / `coworkspace-attachments` (volume mode override) | Named Docker volume holding per-turn chat-attachment staging dirs in volume mode (design 2026-12-20-co-workspace-attachments-design): turn containers mount `<volume>/turn-*` read-only at `/work/attachments`; bind mode uses host binds under the data dir and process mode uses local files. An unset value in volume mode refuses attachment uploads with `409 attachments_unavailable_volume_mode` |
| `CO_WORKSPACE_WORKSPACE_DIR_HOST` | repo checkout | Host path of the workspace clone (the compose `/workspace` mount source). **Attach mode (ADR-0092 Addendum 17) also uses it as the hub ticket-queue bind root** — attach turn containers bind `<WORKSPACE_DIR_HOST>/Projects/co-<hub>/tickets:/work/ticket-queue:rw`, so it must be set and resolve on the HOST for attach deployments; the docker broker accepts ONLY that exact bind shape and rejects attach binds when it is unset |
| `CO_WORKSPACE_ATTACH_HUB_MAX_SESSIONS` | `2` | Per-hub concurrent attach-session cap (Decision 9); `0` = off; the serialized-lock pilot posture (Decision 11) sets `1` — one attach session per hub at a time. Junk values fall back to the default (never silently off) |
| `CO_WORKSPACE_ATTACH_LLM_API_KEYS` | — | Low-limit provider key POOL for attach sessions (Decision 7): one key is allocated per attach session, stamped into THAT tenant's `config.yaml`, released at detach (provider-side revocation stays an operator act, audited at release). Empty pool = the deployment `CO_WORKSPACE_LLM_API_KEY` applies (Addendum 9 posture). Pool exhausted → `409 attach_provider_key_pool_exhausted` |
| `CO_WORKSPACE_TENANT_LOOP_DISABLED` | — (empty) | Tenant-loop kill switch (2026-11-08 tenant-loop design §4.4): any non-empty value answers `403 tenant_loop_disabled` on every `/admin/tenant-loop/*` route (audited) and suspends every tenant in the `.pipeline-state/tenant-loop-registry.json` export without mutating the records |
| `CO_WORKSPACE_VARIABLES` | `off` | Variable-store flag (design 2026-12-19 §8): `off` (default), `store` or `inject`; `store` enables the session-authenticated variables API and records the names turns would inject, `inject` adds per-turn delivery to the turn child env, and both require a usable master-key ring (boot refuses without one). Any unsupported value refuses boot naming the variable only |
| `CO_WORKSPACE_VARS_KEYRING_FILE` | `/run/secrets/co_workspace_keyring` | Master-key ring file path for encrypted variables. Boot enforces placement and permissions: lives outside the data dir (never in backups), mode `0600`, owned by the gateway uid; a ring path under the data dir refuses boot. Ring content is validated at boot: one `install=` (canonical base64 → 16 bytes), one `<version>:<base64>` per KEK (canonical base64 → 32 bytes, no duplicates), one `active=<version>` naming a present version; KCV/key-check mismatches seal rows (active mismatch refuses boot) and an install-id mismatch seals all rows. The ring lives outside the data dir and `bun run backup` never copies it |
| `CO_WORKSPACE_VARS_PROCESS_ACK` | — | Process-isolation acknowledgement (`1`) for plain variables: with a ring configured, process-mode boot refuses without it and refuses while any secret row exists (deleted/purged first under Docker isolation). With `1` and no secrets, plain variables are allowed and every ring KEK version is recorded in process-exposed versions; a later Docker secret write while the active version is exposed returns `409 kek_rotation_required` |
| `CO_WORKSPACE_VARS_KEYRING` | — | Env fallback for the ring content; boot warns when it is used because env is visible to process/container inspection — prefer `CO_WORKSPACE_VARS_KEYRING_FILE` |

### Variable store (stage 3 + 4A injection + 4B transcript scrub/purge + 4C SQLite gate/rebuild)

`CO_WORKSPACE_VARIABLES=store` enables the session-authenticated variable API (browser
session required; bearer and attach API keys alone are refused). Encrypted values live in
`registry.db` under a master-key ring that sits outside the data dir and backups.
`CO_WORKSPACE_VARIABLES=inject` adds per-turn delivery: the effective set (platform →
team → personal; the personal layer only for the turn's acting principal; caller-kind
filtered by `inject_for`) resolves once at turn start inside the team chat lock and reaches
only the turn child env — Docker turns pass every value via the CLI
env with bare `-e NAME`, process mode injects plain values only with
`CO_WORKSPACE_VARS_PROCESS_ACK=1`, attach tenants receive plain values only, volume-mode
secret turns refuse `409 secrets_require_scrub_access` pending broker scrub access, and
`store` mode records the would-inject names (`variable.inject`) without injecting.
Docker turns require a fresh matching broker `GET /coworkspace/limits` answer
(`503 broker_policy_mismatch` otherwise) and respect the 32 KiB store / 64 KiB `Env`
budgets (`409 variables_too_large`).

- **Transcript scrub (stage 4B):** after each secret-injecting turn's child exits, under the
  same team chat lock, the gateway scrubs that runtime's own session store using the turn's
  literal set: Hermes `hermes-home/state.db` (plus `-wal`/`-shm`, FTS5 clean including a
  contentless table by delete/re-insert, then `wal_checkpoint(TRUNCATE)`/`VACUUM`/
  `checkpoint` with busy retries), Claude `projects/`, `history.jsonl`, `file-history/`,
  `debug/`, `shell-snapshots/`, `todos/` (atomic temp+fsync+rename rewrite) and Codex
  `sessions/`, `history.jsonl`, `log/` plus any SQLite state DB found in `codex-home/`.
  A whole-home sentinel scan confirms no literal remains; Antigravity never receives
  secrets. A persisted `variable_scrub_pending` marker (written before the child starts for
  secret turns only; plain-only turns write none) is cleared on success. A failed scrub
  audits `variables.scrub.failed` (runtime + reason only), sets `sealed_at` and keeps the
  literal snapshot in memory only; no timer retries. The team's next injecting turn retries
  with that snapshot (success unseals; failure refuses `503 variables_scrub_failed`), while
  turns that inject nothing still run. Boot recovery processes every pending marker before
  serving: unchanged rows are re-scrubbed from the store; a missing/changed/undecryptable
  row seals the team (`snapshot_lost`) so only the admin transcript purge unseals it.
- **Transcript purge:** `POST /admin/variables/transcript-purge?tenant=<id>` (password-set
  admin + `x-admin-password` re-confirmation + CSRF, 3 calls per principal per 10 minutes)
  requires a scrub-sealed team (`409 not_scrub_sealed` otherwise), refuses while a turn is
  active or queued (`state.chatPending > 0` or `state.activeProcs`, `409 turn_active`), and
  takes the team lock synchronously (a turn requested during the purge queues behind it;
  a second purge answers `409 turn_active`). It writes intent audit
  `variables.transcript_purge` before clearing `conversationId` and deleting only the exact
  runtime-store paths above (leaving `turns.db`, project files, audit rows, variables and
  every other home file untouched, and never waiting on an `attach-hub:` lock). Success
  clears the team's markers (unsealing) and audits `variables.transcript_purge.done` with
  the deleted count; a deletion failure stops, keeps markers/sealed, audits
  `variables.transcript_purge.failed` with the deleted count and is retryable. Volume mode
  refuses with `409 secrets_require_scrub_access` until broker scrub access exists.
  `GET /admin/variables/status` lists scrub-sealed teams (tenant id, runtime, `sealed_at`);
  unauthenticated `GET /health` adds only `variables: ok|degraded|sealed` (sealed rows ->
  `sealed`, scrub-sealed team -> `degraded`; no counts or tenant ids).
- **Permissions:** platform scope — password-set administrators only, with `x-admin-password`
  re-confirmation on writes; shared teams — password-set administrators only to write (members
  read); attach tenants — password-set administrators only, plain variables only (secret writes answer
  `409 secrets_unsupported_for_attach`); personal teams — the single owner principal only;
  personal scope — each principal manages only their own rows through `/me/variables*`
  (session-only, self-only). The
  password-set requirement follows the existing admin-ready gate (`requireAdminReady` /
  T-20261003-027): passwordless administrators must set a password first.
- **Values:** plain rows are revealed to readers allowed for the scope (administrators on
  shared/attach teams, owners, members); an administrator reaching a personal team only
  through the admin bypass gets metadata only. `GET /tenants/:id/variables` resolves the
  caller's own personal layer on top of platform and team, so another member's personal
  rows never appear. Secret values are never returned by any
  endpoint, response or audit row — metadata and size buckets only. Under process isolation
  secret writes answer `409 secrets_require_docker`; a secret with `injectFor` containing
  `attach` is refused in every scope.
- **Personal scope (stage 7):** session-only self-management endpoints
  `GET /me/variables` (own rows metadata + plain values; `warning` text about shared
  project files), `PUT/DELETE /me/variables/:name`, `POST /me/variables/import`,
  `GET /me/variables/export`, `GET /me/variables/:name/history`,
  `POST /me/variables/:name/rollback`. The scope id is always the session principal — no
  tenant, principal or scope parameter is accepted, admin callers manage only their own
  rows there, and tenant/admin routes never write personal scope. Precedence for a turn is
  platform → team → personal, with the personal layer applied only for the turn's
  `actingPrincipal` (a missing/anonymous principal or `none` caller resolves none; bearer
  keys apply their label principal's rows; admin-bypass turns apply only the admin's own
  rows, never the owner's or a member's). Personal rows are still filtered by `inject_for`
  caller kind; personal secrets require Docker isolation (`409 secrets_require_docker` in
  process mode) and a selected personal secret refuses attach turns
  (`409 secrets_unsupported_for_attach`). **Warning:** the agent can write personal values
  into shared project files that other team members can see; the UI shows an accessible
  banner whenever personal rows/source are displayed. User deletion purges that
  principal's personal rows and history (`variable.purge` target `personal:<principal>`).
  Rate limits and limits match tenant routes; audit targets are `personal:<principal>`.
- **Endpoints:** `GET /tenants/:id/variables`, `PUT/DELETE /tenants/:id/variables/:name`,
  `POST /tenants/:id/variables/import` (dry run by default; confirm requires
  `expectedVersions` for every non-rejected row, missing coverage answers `400` and stale
  versions `409` storing nothing; rejected rows are reported and not applied), `GET /tenants/:id/variables/export`,
  `POST /tenants/:id/variables/stop-turns`, `GET /tenants/:id/variables/:name/history`,
  `POST /tenants/:id/variables/:name/rollback`; personal routes `GET /me/variables`,
  `PUT/DELETE /me/variables/:name`, `POST /me/variables/import`,
  `GET /me/variables/export`, `GET /me/variables/:name/history`,
  `POST /me/variables/:name/rollback`; admin metadata-only console routes
  `GET /admin/variables?tenant=`, `GET /admin/variables/platform`,
  `GET /admin/variables/platform/:name`, `PUT/DELETE /admin/variables/platform/:name`,
  `GET /admin/variables/platform/:name/history`, `POST /admin/variables/platform/:name/rollback`,
  `GET /admin/variables/status`, `POST /admin/variables/transcript-purge?tenant=`,
  `POST /admin/variables/rewrap`, `POST /admin/variables/purge-sealed`.
  All mutating variables routes require `x-requested-with: co-workspace` regardless of
  `CO_WORKSPACE_CSRF_REQUIRED`. Per-principal limits: 30 writes/min, 5 imports/min,
  10 stop-turns/min, 3 transcript-purges/10 min (`429`).
- **KEK rotation and sealed rows (stage 6):** add a new key version to the ring file, set
  `active=` to it and restart, then call `POST /admin/variables/rewrap` (password-set admin
  + `x-admin-password` re-confirmation + CSRF). It rewraps DEKs of live rows and history
  entries under non-active versions (`wrapped_dek`, `wrap_nonce`, `kek_version` only;
  ciphertext, nonces, row `version` and metadata stay byte-identical) using per-row CAS, so
  a concurrent replace wins; returns `{ activeVersion, rewrapped, remainingByVersion }` and
  audits `variables.rewrap.start`/`.finish` (`from=<v> to=<v> remaining=<n>`). It is
  idempotent and resumable; rows under a missing/failed old KEK or failing wrap stay
  untouched and counted until fixed, then remove the old ring version once its count is 0.
  Sealed rows split by cause in `GET /admin/variables/status`: `missing_version` (version
  absent/failed KCV or install mismatch) and `auth_failed` (wrap/value GCM failure found on
  decrypt, audited `variable.decrypt.failed`); `POST /admin/variables/purge-sealed`
  (password-set admin + reauth + CSRF) deletes sealed rows and their history and audits
  `variables.purge_sealed` (`count=<n> history=<n> adopted=<true|false>`). Verify the ring
  before purging — rows under a version whose KCV fails are destroyed permanently even if a
  corrected ring could recover them. On an install-id mismatch it deletes all rows
  (including the managed provider key, so re-enter `apiKey` afterwards via
  `PUT /admin/turn-config`), adopts the ring's install id, resets `process_exposed_versions`
  and replaces `variable_keys` KCV rows; healthy rows survive a normal purge. A restore from backup
  without the matching ring boots with rows sealed (`missing_version`), refuses affected
  turns `503 variables_sealed` only when they would inject, and leaves other teams running.
- **Optional provider/attach key migrations (stage 6B):** at boot with an active, usable
  ring under Docker isolation, `runOptionalVariableMigrations` runs two one-shot, resumable
  migrations (idempotent reruns are no-ops; skipped entirely while the ring is absent,
  install-mismatched/sealed, process-exposed, or isolation is `process`): the
  `turn-config.json` `apiKey` moves into the reserved platform-managed secret
  `CO_WORKSPACE_LLM_API_KEY` (file rewritten atomically `0600` with only non-secret fields,
  live `cfg.llmApiKey` applied, audit `variable.migrate.provider_key` target `platform:`),
  and each `TenantRecord.attachProviderKey` moves into the reserved team-managed secret
  `CO_WORKSPACE_ATTACH_LLM_API_KEY` (old record field cleared only after verified decrypt
  read-back, audit `variable.migrate.attach_key` target `team:<id>`). Managed rows are
  `kind=secret`, `inject_for=[]` (never delivered via store injection), reserve their names
  against normal write/delete paths, and never return a value through any API/team/admin
  listing (metadata + size bucket only). With an active ring under Docker isolation,
  `PUT /admin/turn-config` writes `apiKey` to the platform-managed secret and persists only
  non-secret fields in `turn-config.json` (a sealed/install-mismatched store returns `503`
  without writing the plaintext key); without a ring or under process isolation the legacy
  file behavior is unchanged. After migration, attach turns, pool allocation (migrated keys
  still count as held), provisioning and detach's masked release audit resolve the key from
  the team-managed secret; `variable.purge` removes the managed row at detach.
- **History and rollback (stage 5A):** history endpoints return a metadata-only timeline
  (`{ name, kind, timeline: [{ at, actor, action, version, rollbackable }],
  availableRollbackVersions }`) built from audit rows; plain rows list their previous
  history versions, secrets keep no history (`availableRollbackVersions: []`) and every
  timeline entry is non-rollbackable. Rollback (`{ version, expectedVersion }`) decrypts the
  history entry under its own KEK version and history AD, then re-encrypts under a fresh DEK
  and active KEK bound to the new live version (`current + 1`), records the previous live
  value into history at the current version (last 10 kept), and returns metadata only.
  Refusals: secrets `409 rollback_plain_only`, stale `409 version_mismatch`, missing history
  `404 history_version_not_found`, decrypt/key failure `503 variables_sealed` with the live
  row unchanged; successful rollback audits `variable.replace` with
  `name=<NAME> version=<new> rolledBackTo=<target>`. The timeline filters audit rows by exact
  `name=<NAME> ` in SQL before taking the newest 500, and only includes entries from the
  current row incarnation (`createdAt` / last `variable.delete` for the name), so busy scopes
  keep recent history and stale pre-recreate entries are never rollbackable.
- **Team settings Variables tab (stage 5B, personal scope stage 7):** the chat header gains
  a **Team settings** button when a team is selected; its **Variables** tab drives the
  session-authenticated API above with a semantic table (search by name; kind/source
  filters; source badges including `personal`; override metadata links; copy-name;
  edit/replace; delete with `?version=`; history). Row actions route by row source
  (`app-helpers.js` `variableRowActions` / `variableScopeBase`): personal rows call
  `/me/variables/:name` (PUT/DELETE/history/rollback), team rows call
  `/tenants/:id/variables/:name`, and platform rows are read-only in the tab (copy-name and
  override metadata remain; edit/replace, history and delete are hidden with the note
  "Managed by platform administrators (admin console/API)"). The create/edit form has a
  labelled **Scope** selector — `Team (this team)` (default) or `Personal (only my turns)`;
  editing locks the scope to the row's source so a personal row is never saved to the team.
  Choosing Personal shows the warning "Personal variables apply only to your turns; the
  agent can write them into shared project files visible to other team members." When any
  personal row/source is shown, an accessible warning banner states that personal variables
  apply only to your own turns and that the agent can write their values into shared
  project files visible to other team members (`app-helpers.js`
  `VARIABLE_PERSONAL_WARNING` / `personalVariablesWarning`). Personal import and export are
  API-only (`POST /me/variables/import`, `GET /me/variables/export`); the tab's Import and
  Export panels operate on team variables. The
  form mirrors the server classification rule
  (`web/app-helpers.js` `classifyVariableHint`), states the exact secret write-only
  wording, warns on secret values under 8 bytes, and sends `injectFor` defaults
  (`plain: session,bearer,attach`; `secret: session,bearer`, attach disabled). Pasting a
  `.env` block into the name field or choosing a file opens Import: **Preview** is a
  `dryRun: true` call whose Added / Changed / Unchanged / Replace / Rejected render lists
  names, line numbers and reason codes only; a successful preview captures the exact
  previewed text and locks the textarea (`readonly` / `aria-readonly`, **Edit text** unlocks
  and clears the preview). **Confirm import** sends the captured previewed text as
  `{ text, dryRun: false, expectedVersions }` with `expectedVersions` built for every
  non-rejected row (409 shows "row changed; preview again" and stores nothing). Export
  renders plain values plus `# NAME=<secret, not exported>`; Stop active turn posts to
  `stop-turns`; History reads the metadata-only timeline and offers rollback for
  `availableRollbackVersions`/`rollbackable` plain rows only. All mutating calls carry
  `x-requested-with: co-workspace`. Manual WCAG 2.1 AA checklist:
  `docs/accessibility-variables-checklist.md`.
- **Classification:** a new name matching `KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|AUTH|CERT|DSN|COOKIE|SESSION`,
  a PEM block, or a URL with userinfo defaults to `secret`; the writer may override the kind.
  Changing secret to plain requires re-entering the value; plain→secret purges history.
  Secret values under 8 bytes are accepted with a warning (redaction cannot mask them).
- **Limits:** value ≤ 4 KiB UTF-8 with no NUL, at most 100 rows per scope instance, names
  `^[A-Z_][A-Z0-9_]{0,63}$` excluding the reserved namespaces; optimistic-concurrency
  `expectedVersion` mismatches answer `409`. Import text is capped at 256 KiB UTF-8 and
  500 entries (`413 payload_too_large` / `400 invalid_request`). Import never changes an
  existing row's kind (plain row + secret pattern rejects `kind_change_requires_edit`),
  confirm requires `expectedVersions` for every non-rejected row (`400` if missing, `409`
  if stale, nothing stored), and rejected rows are reported and not applied.
  Audit rows carry names, versions, counts and reason codes only.
- **SQLite version gate (stage 4C):** `HERMES_TAG` is a required compose build argument set in
  `docker/.env` to a pinned tag or `tag@sha256:digest`; an unset/empty or `latest` value
  fails the Dockerfile build check (and compose interpolation). The in-image gate
  `bun src/sqlite-version-gate.ts <tag>` runs inside the built gateway image and, with
  `--runtime`, inside the built runtime image: it records the pinned tag, Bun
  `sqlite_version()`, Hermes Python `sqlite3.sqlite_version`, creates a Hermes-like
  `state.db` with the image's Python runtime (content rows and external-content,
  default-content and contentless FTS5 tables), runs the gateway Hermes scrub, and asserts
  zero FTS5 `MATCH` hits plus no raw sentinel bytes in `state.db`/`-wal`/`-shm` (free pages
  included). `rebuild.sh` runs preflight (`.env` exists and is owner-only, mode `0600`) →
  gateway build → runtime build (`--runtime`) → gate in the built images → and only then
  `docker compose up -d`; a failing build or gate leaves running containers unchanged.
- **Later stages:** broker volume scrub access remains pending (personal scope is active, stage 7).

### Attach mode (ADR-0092 Addendum 17)

Headless spoke-PM sessions attached to an EXISTING checkout under `Projects/co-*`
(hub delegation sessions; design `docs/designs/2026-11-01-coworkspace-attach-mode-design.md`):

- **Create**: `POST /sessions` with `attach_dir` (alias `existing_project`) set to `Projects/<co-name>`.
  The resolved (realpath) target must be an immediate child of `<workspace>/Projects/` named `co-*` —
  anything else is `400`. No scaffold runs; the checkout IS the team's project dir. Deleting the
  tenant is a **DETACH**: gateway artifacts (per-session scratch, runtime homes, registry row,
  history) are dropped, the hub working tree is never touched, and `DELETE ?purge=1` on an
  attached tenant answers `409 attach_full_delete_refused`.
- **Trust shape**: docker isolation ONLY (`409 attach_requires_docker` under process isolation —
  process mode shares the gateway uid); bind mode only (`409 attach_requires_bind_mode` in volume
  mode). Mounts are exactly the per-session scratch (at `/work/project`) + the hub's `tickets/`
  dir (at `/work/ticket-queue`) — the hub working tree is never mounted; a construction-time
  DENYLIST (hub root, `.git/`, `services/`, `Projects/co-security/docs/{findings,evidence,
  reports,security}`, `.env*`) answers named `409 attach_mount_denied` violations.
- **Identity**: per-spoke keys (`key:label,expires,spoke-id` in the keys file); the actor/owner
  derives from the verified key's `spoke-id` only.
- **Ceilings**: per-hub concurrent cap (`CO_WORKSPACE_ATTACH_HUB_MAX_SESSIONS`), per-tenant
  turn/token quotas as usual, serialized per-hub turn lock (Decision 11 pilot posture), and
  per-session low-limit provider keys from `CO_WORKSPACE_ATTACH_LLM_API_KEYS`.
- **Hub lifecycle**: when `Projects/<hub>/.pipeline-state/hub-<hub>.state.json` declares
  `operational_state` (alias `lifecycle_state`) `UNAVAILABLE`, new attach requests answer
  `409 hub_unavailable` and the hub's active attach sessions are cancelled at the next
  cap-check; any other state (or an absent file) allows attach (full state machine: Phase 3.5).
| `CO_WORKSPACE_BROKER_TOKEN` | — (base mode) / **required** (volume mode) | Shared secret between the gateway and the docker broker's volume-control route (sent as `x-co-workspace-token`). Volume mode refuses to start without it — the route runs an `rm -rf` helper inside the data volume (2026-10-03 review M13) |
| `CO_WORKSPACE_PRINCIPAL_MAX_TOKENS` | `0` (=unlimited) | Token cap across all of a principal's teams |
| `CO_WORKSPACE_SCAFFOLD_TIMEOUT_MS` | `600000` | Time limit for scaffolding a team (ms) |
| `CO_WORKSPACE_CLAUDE_BIN` / `CO_WORKSPACE_CODEX_BIN` / `CO_WORKSPACE_ANTIGRAVITY_BIN` / `CO_WORKSPACE_ANTIGRAVITY_BIN_PREFIX` / `HERMES_BIN_PREFIX` | image defaults | claude/codex/agy are baked into the gateway image (2026-10-03; agy via Google's official installer). Overrides are for bare-metal runs or alternate binaries |
| `CO_WORKSPACE_CONTAINER_MEMORY` / `CO_WORKSPACE_CONTAINER_CPUS` / `CO_WORKSPACE_CONTAINER_PIDS_LIMIT` | `2g` / `2` / `256` | Resource caps for isolated turns |
| `CO_WORKSPACE_RUNTIME` | `hermes` | `hermes` / `antigravity` (agy) / `claude` / `codex` |
| `CO_WORKSPACE_ADMIN_EMAIL` | — | Bootstrap admin account (created at startup) |
| `CO_WORKSPACE_TURN_TIMING` | compose: `1` | Per-stage turn timing logs (`t0/t_lock/t_spawn/…` JSON lines; set `0` to silence; T-20260930-011) |
| `CO_WORKSPACE_VOLUME_INIT_IMAGE` | `alpine:3.20` | Helper image for the broker-internal volume init/rm containers (volume mode only; pin by digest for supply-chain hygiene) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | — | Google SSO |
| `HERMES_BIN` | `hermes` | Hermes binary path |
| `HERMES_INFERENCE_MODEL` / `_PROVIDER` | — | Passed through to Hermes sessions |

**Data-dir file permissions**: the turn-config overlay the admin API persists
(`<data dir>/turn-config.json`) carries a plaintext provider apiKey when no encrypted
variable ring is active (legacy/process-mode behavior) or only non-secret fields after the
managed-secret migration/PUT path, so the gateway always writes it with mode `0600`
regardless of the deployer's umask (T-20261004-026). If you copy or back up the data dir by
hand, preserve that mode — a world-readable `turn-config.json` leaks the provider key to
every local user.

**Boot configuration checks**: `CO_WORKSPACE_LLM_BASE_URL` must be a valid
`https://` URL with no whitespace. When present, `CO_WORKSPACE_API_KEYS_FILE`,
`CO_WORKSPACE_VARS_KEYRING_FILE`, and `<data dir>/turn-config.json` must be mode `0600`
(not group/world accessible) and owned by the gateway uid; the ring path must resolve
outside the data dir. On Linux host bind mounts, `chown` those files to the gateway uid
(default `10000:10000`); macOS Docker Desktop maps ownership. `CO_WORKSPACE_VARIABLES=store`
or `inject` requires a readable ring whose content parses as `install=`/`<version>:<base64>`/`active=`
with valid key lengths and matching active KCV; a ring install-id mismatch seals every row and boots
with a warning instead of refusing; process-isolation boot with a ring also
requires `CO_WORKSPACE_VARS_PROCESS_ACK=1` and no secret rows. There is no compose
`secrets:` entry for the ring in this release; if you add one, Docker secrets mount files
root-owned `0444` by default, so the entry must set `uid: "10000"`, `gid: "10000"` and
`mode: 0600` to satisfy the ring file check. A ring can be generated with 16 random bytes
for `install=` and 32 random bytes per KEK (canonical base64), for example:

```sh
{
  printf 'install=%s\n' "$(openssl rand -base64 16)"
  printf '1:%s\n' "$(openssl rand -base64 32)"
  printf 'active=1\n'
} > co_workspace_keyring
chmod 600 co_workspace_keyring
```

## Docker deployment

Deploy from **this workspace checkout** (compose builds from it and mounts it at
`/workspace` for scaffolding) and keep deployment paths in `docker/.env` (local-only,
never committed). The full variable inventory — provider key+base-url mode, quotas,
SSO, isolation knobs — lives in **`docker/.env.sample`**: copy it to `.env` and fill
in values. Set `CO_WORKSPACE_DATA_DIR_HOST` to a durable host directory — team
storage must survive reboots, so keep it off `/tmp` (the default
`services/co-workspace/data` inside this checkout qualifies — it is gitignored):

```sh
cat > services/co-workspace/docker/.env <<'ENV'
CO_WORKSPACE_DATA_DIR_HOST=/absolute/durable/path/for/services/co-workspace/data
HERMES_TAG=v0.21.0
CO_WORKSPACE_ISOLATION=docker
# Docker isolation adds a socket proxy (see Security model):
COMPOSE_FILE=docker-compose.yml:docker-compose.isolation.yml
# Legacy OAuth mode only: also mount the Hermes home via the seed override:
#CO_WORKSPACE_HERMES_SEED_HOME=/Users/you/.hermes
#COMPOSE_FILE=docker-compose.yml:docker-compose.isolation.yml:docker-compose.seed.yml
CO_WORKSPACE_RUNTIME_IMAGE=co-workspace-runtime:latest
CO_WORKSPACE_HERMES_MODEL=upstage/solar-pro4:free
# Provider key mode (recommended over the OAuth flow) — full inventory in .env.sample:
#CO_WORKSPACE_LLM_PROVIDER=custom
#CO_WORKSPACE_LLM_BASE_URL=https://api.openai.com/v1
#CO_WORKSPACE_LLM_API_KEY=your_provider_api_key_here
ENV
chmod 600 services/co-workspace/docker/.env

cd services/co-workspace/docker
./rebuild.sh --runtime
# builds the gateway + turn runtime images, runs the SQLite version gate, then recreates containers
# serves http://127.0.0.1:9030 — bootstrap the admin with CO_WORKSPACE_ADMIN_EMAIL if needed
```

The base image is pinned through the required `HERMES_TAG` build argument (`docker/.env`):
a specific tag (for example `v0.21.0`) or `tag@sha256:<digest>`. There is no default; a
build with `HERMES_TAG` unset/empty or exactly `latest` fails, and changing it is a
deliberate edit followed by `./rebuild.sh --runtime` (never an implicit pull of a newer
base). `rebuild.sh` checks that `docker/.env` exists and is owner-only (mode `0600`; it
fails when group/world bits are set), builds the gateway image (and broker when the
isolation layer is active) and, with `--runtime`, the runtime image, then runs the in-image
SQLite version gate inside the built images and only then `docker compose up -d`. The gate
records the pinned tag, the gateway Bun SQLite version, the Hermes Python SQLite version
and passes the Hermes transcript-scrub self-test (FTS5 `MATCH` zero hits and no sentinel
bytes in `state.db`/`-wal`/`-shm`); a failing gate exits nonzero before any container is
recreated, leaving the running containers unchanged.

Operating a deployment (start/stop, upgrade, rollback, credential rotation, logs, incidents)
is documented in [`docs/operator-runbook.md`](docs/operator-runbook.md). Back up the data
dir before any upgrade: [`docs/backup-restore.md`](docs/backup-restore.md). Store migrations
are one-way: [`docs/migrations.md`](docs/migrations.md).

- The image is based on the official `nousresearch/hermes-agent` image (hermes + python)
  with bun + the gateway server added; **one image serves both roles** — the gateway
  container and the per-turn docker-isolation runtime (`CO_WORKSPACE_RUNTIME_IMAGE`).
  The docker CLI is baked in via `COPY --from=docker:cli`. The host socket
  (`/var/run/docker.sock`) is never mounted into the gateway: docker isolation requires the
  `docker/docker-compose.isolation.yml` override (a socket proxy), enabled via `COMPOSE_FILE`
  in `.env` or `docker compose -f docker-compose.yml -f docker-compose.isolation.yml ...`.
  The runtime image must be pre-built (`./rebuild.sh --runtime`).
- Provisioning scaffolds into the clone's `Projects/` and relocates the team immediately;
  docker-isolated turns run as the unprivileged runtime user (10000) and the team tree is
  chowned to it at provisioning.

### Reflecting development changes into Docker

What a code change needs before the running stack serves it:

| You changed | How it reaches Docker |
| --- | --- |
| `templates/**` (L1/L2 team templates) | Nothing — `/workspace` is a live bind mount; the next tenant provisioning scaffolds from the edited templates |
| `services/co-workspace/src/**` or `web/**` | `./rebuild.sh` — rebuilds the image, runs the SQLite version gate and recreates the containers; or layer `docker-compose.dev.yml` (below) to reflect edits live |
| The Hermes checkout (`~/.hermes/hermes-agent`) | `./rebuild.sh --runtime` — also rebuilds and gates the per-turn runtime image |
| `HERMES_TAG` in `docker/.env`, `Dockerfile`, `package.json`/`bun.lock`, compose files | `./rebuild.sh` (or `./rebuild.sh --runtime` when the runtime image is used) — a build with `HERMES_TAG` unset/latest fails |

One command for the common case (run from `services/co-workspace/docker/`; it preserves
your `COMPOSE_FILE` layering from `.env`; `docker/.env` must exist and be mode `0600`):

```sh
./rebuild.sh            # gateway image build -> SQLite gate -> container recreation
./rebuild.sh --runtime  # + turn runtime image build and gate from the Hermes checkout
```

`rebuild.sh` runs in stage-4C order: preflight (`.env` owner-only and pinned `HERMES_TAG`),
gateway image build, runtime image build when `--runtime` is passed, the in-image SQLite
version gate in the built gateway image (and runtime image when built), then
`docker compose up -d --remove-orphans`. A failing build or gate exits nonzero before any
container is recreated, leaving the running containers unchanged.

For an inner-loop development cycle (edit → save → the container restarts with the new
source, no image build), layer the dev overlay:

```sh
# in docker/.env
COMPOSE_FILE=docker-compose.yml:docker-compose.dev.yml
docker compose up -d
```

`docker-compose.dev.yml` bind-mounts `src/` and `web/` over the baked copies and runs
`bun --watch src/server.ts`: the gateway process restarts on each source save (the
tenant registry on `/data` survives; in-memory login sessions do not). Dependency
changes (`package.json`/`bun.lock`) still need `./rebuild.sh` — the dev overlay mounts
source only, not `node_modules`.

## LibreChat workspace server and team converter (stage 1, not deployed yet)

`src/workspace/server.ts` is a separate entry point. LibreChat calls its MCP listener; the
user's browser opens only the signed download and upload links of the second listener. The
gateway above does not import it.

A file in transit is held in memory, so the link listener takes one upload or download at a time
and answers 503 to a second one. A transfer has 2 minutes to finish.

`run_script` and `start_script_job` run only the reviewed scripts and arguments listed in
`src/workspace/script-policy.ts` (co-consult and co-work); they refuse everything else, and the
model then sends code to `run_code`, which always asks the user.

| Variable | Default | Meaning |
|---|---|---|
| `WORKSPACE_SERVICE_TOKEN`, `WORKSPACE_LINK_KEY` | required | At least 32 bytes each, different |
| `WORKSPACE_DATA_DIR`, `WORKSPACE_DATA_DIR_HOST` | required / same | Data dir here and on the Docker host |
| `WORKSPACE_VARIANTS` | required | Teams, comma separated |
| `WORKSPACE_PORT`, `WORKSPACE_HOST` | `9040`, `127.0.0.1` | MCP listener. Never publish it |
| `WORKSPACE_LINK_PORT`, `WORKSPACE_LINK_HOST` | `9041`, `127.0.0.1` | Link listener |
| `WORKSPACE_PUBLIC_URL` | `http://127.0.0.1:<link port>` | Base of the links as the browser sees it |
| `WORKSPACE_QUOTA_BYTES` | `1073741824` | Soft storage limit of one person for one team, over all conversations and `shared/`. Above it, uploads and `write_file` are refused. Enforce the hard limit at the filesystem: give the data directory a volume of its own or use the filesystem's quota |
| `WORKSPACE_MAX_FILES` | `20000` | Soft limit on the number of files, folders and links of the same workspace. Above it, a new file is refused (replacing one is not), and a script or code that adds more is ended |
| `WORKSPACE_USER_CONTAINERS` | `4` | Tool containers that one user may run at once |
| `WORKSPACE_JOB_TIMEOUT_MS` | `1800000` | Time limit of a background job |

### LibreChat stack (`docker/librechat/`)

```bash
LLM_BASE_URL=<openai-compatible url> LLM_API_KEY=<key> LIBRECHAT_AGENT_MODEL=<model id> docker/librechat/up.sh   # first start
LIBRECHAT_AGENT_MODEL=<model id> docker/librechat/up.sh                         # change the model
docker/librechat/up.sh down                                                     # stop (-v removes data)
bun scripts/librechat-ops.ts create-admin <email> <name> <username>             # password is asked
bun scripts/librechat-ops.ts roles        <admin email>                         # who may create agents
bun scripts/librechat-ops.ts create-user  <email> <name> <username>
bun scripts/librechat-ops.ts chat-rules   <admin email>                         # after the converter and the shares
bun scripts/librechat-ops.ts check-model  [<model id>]                          # would LibreChat accept this model?
```

LibreChat runs an agent only when its model id is in the model list of the connection. `up.sh`
writes `<state>/librechat.generated.yaml` with your model id as the fallback list and ends with
`check-model`, which asks your provider for its list and makes no model call. See
[Choose the model provider](docs/operator-runbook.md#choose-the-model-provider-installer) for the
limits.

Keep this order: the first administrator, `roles`, the other people, the converter, the group shares,
then `chat-rules`.
Ordinary users use the shared team agents; they cannot create, copy or share agents. Administrators
can, and the converter's service account has a role of its own, `co-workspace-converter`. `roles`
signs in as the administrator, sets the role permissions of the tenant and reads them back; it fails
if a value differs. Until it has run, the converter is refused. It is safe to run again.

Ordinary users chat only with the PM agent of a team, and only the PM gives work to the specialists
and to the team's general worker. Administrators may also chat with a model or a specialist, and
join the group of each team that they use. `librechat.yaml` starts closed: until `chat-rules` has
entered the teams, nobody can chat. A link to a team is `/c/new?spec=<variant>`.

`up.sh` writes the generated secrets to `~/.co-workspace-next/stack.env` (mode 0600, outside
git), takes the image digests from `external-deps.json`, and publishes loopback ports only: 9045
(web), 9046 (file links) and 9455 (local token issuer). The MCP servers are named
`workspace-<variant>`. Start, stop and production notes are in the
[operator runbook](docs/operator-runbook.md#11-librechat-stack-stage-1-not-deployed).

### Team converter

`bun services/co-workspace/scripts/convert-team.ts <variant> [--apply] [--remove] [--force-edited] [--adopt] [--group <name>]`.
Without `--apply` it prints the plan. It changes an object only when the state file records its id;
an object that merely has the same name stops the run until you pass `--adopt`. It uses the LibreChat management API
(`/api/agents/v1/agents` and `/skills`) with an OAuth client-credentials token and identifies
itself as `co-workspace-converter/<version>`. That API has no permission route: `--group` prints
the manual sharing steps for an administrator and states that group access was not verified.
Skill files must be UTF-8 text of at most 1 MiB. Settings are listed at the top of the script; with
the local stack:

```bash
export LIBRECHAT_URL=http://127.0.0.1:9045 LIBRECHAT_TOKEN_URL=http://127.0.0.1:9455/token
export LIBRECHAT_CLIENT_ID=co-workspace-converter
export LIBRECHAT_CLIENT_SECRET=...            # OIDC_CLIENT_SECRET of stack.env
export LIBRECHAT_AGENT_PROVIDER=co-workspace LIBRECHAT_AGENT_MODEL=<model>
export WORKSPACE_DATA_DIR=$HOME/.co-workspace-next/data
```

### Contract checks

`bun services/co-workspace/scripts/contract-librechat.ts [--only <name>] [--image <ref>] [--upgrade-from <ref>] [--keep]`
starts its own throwaway project with a mock model, needs Docker and an installed Chrome, and takes
about ten minutes. It is not part of `test:unit`. `--upgrade-from` takes the image of the previous
release and runs the list on data created by it. Only one contract run at a time: every run uses
the same project name.

## Security model

- **Identity** — per-user accounts (login ID + password, optional Google SSO) with
  sessions stored hashed. `key:label` file entries map API keys to trusted principals.
  `/auth/*` is intentionally reachable without an API key; every other route demands a
  key or a session, and admin routes demand the admin role.
- **Composability** — API keys and the login-required web UI stack: the sign-in page
  (`GET /login`) is key-exempt so a fresh browser can always sign in, and a valid Bearer
  key satisfies the session demand on API routes — one deployment serves browser users
  (session) and wire clients (key) at once (ADR-0092 Addendum 15).
- **Authorization** — tenant reads/writes/deletes are owner-or-admin (`requireTenantAccess`);
  `?mine=1` is session-aware; keyless mutating requests require the CSRF header.
- **Variables store (stage 3 + 4A injection + 4B scrub/purge)** — `CO_WORKSPACE_VARIABLES=store` enables the
  session-authenticated variables API (`/tenants/:id/variables*`,
  `/admin/variables*`); bearer/attach keys without a session are refused. `inject` adds
  per-turn delivery with caller-kind filtering (`session`/`admin`/`bearer`/`attach`/`none`),
  Docker bare `-e NAME` store env (secret values redacted from turn output), process-mode
  plain-only delivery behind `CO_WORKSPACE_VARS_PROCESS_ACK=1`, attach plain-only, and
  volume-mode secret refusal until scrub access exists; each turn audits `variable.inject`
  with `turn_id`/`caller` and stores the same `turn_id`/`caller_kind` on its turn row.
  Secret turns write a crash-safe scrub marker before the child starts; after the child
  exits the runtime session store is scrubbed under the team lock (with retry on the next
  injecting turn and boot recovery, `503 variables_scrub_failed` while sealed), and the
  admin transcript purge destroys a sealed team's runtime stores (`POST
  /admin/variables/transcript-purge`, re-auth + CSRF + 3/10 min limit, `state.chatPending`
  held by queued turns and lock handoff). `/admin/variables/status` lists sealed teams and
  `/health` reports `variables: ok|degraded|sealed` only.
  Platform
  writes are password-set admins with `x-admin-password`; shared/attach writes are
  password-set admins (attach: plain only, secret writes `409
  secrets_unsupported_for_attach`); personal teams are written by their owner only;
  personal scope (`/me/variables*`) is self-only session management of the caller's own
  rows and injects only into that principal's turns (warning: the agent can copy values
  into shared project files visible to team members).
  Secret values are never returned by any response or audit row; plain values follow
  the scope's read rule (admin-bypass personal reads are metadata only). Values are
  encrypted in `registry.db`; secret writes are refused under process isolation
  (`409 secrets_require_docker`). Classification defaults names matching
  `KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|AUTH|CERT|DSN|COOKIE|SESSION`
  or PEM/userinfo values to secret; writers may override, kind changes need a
  re-entered value for secret→plain, and plain→secret purges history. All mutating
  variables routes require `x-requested-with: co-workspace` regardless of
  `CO_WORKSPACE_CSRF_REQUIRED`; per-principal limits are 30 writes, 5 imports, 10
  stop-turns and 3 transcript-purges per window. The in-image SQLite version gate and
  rebuild ordering are active in stage 4C (`HERMES_TAG` pinned, unset/latest fails the
  build; `./rebuild.sh` gates before recreating containers). Stage 5B adds the Team
  settings Variables tab (list/filter, create/edit, paste/import, export, stop active turn,
  metadata-only history and plain rollback) with secret write-only fields and an
  accessibility checklist; KEK rewrap, sealed-row status/health and purge-sealed are
  active in stage 6; stage 7 adds personal scope (`/me/variables*`, self-only, precedence
  platform → team → personal only for the turn's acting principal, accessible warning
  when personal rows/source are shown, and shared-project-file visibility caution).
- **Isolation** — docker mode runs each turn in an ephemeral sibling (memory/cpus/pids
  caps, `no-new-privileges`, `cap-drop ALL`, non-root runtime user) mounting only that
  team's project dir and Hermes home. Process mode (default in bare-metal quickstarts)
  shares the gateway container's filesystem — fine for a trusted single operator only.
  **The real process-mode boundary (2026-10-03 review H1):** the env allowlist filters what
  the gateway CONSTRUCTS for the child; it is not a sandbox. A same-uid agent can read
  `/proc/1/environ` (the gateway's own env — `CO_WORKSPACE_LLM_API_KEY`,
  `GOOGLE_CLIENT_SECRET`, `CO_WORKSPACE_API_KEYS`) and the entire shared data dir (every
  principal's `storage/`, `users.db`, `turns.db`, the live mail outbox). The gateway prints
  this warning at boot when credentials are on; use `CO_WORKSPACE_ISOLATION=docker` for
  genuine per-tenant separation.
- **Redaction and crash output** — Hardening stage 1 (design 2026-12-19 §3 item 10 and
  §6): a pure redaction helper (`src/redaction.ts`) provides per-turn literal sets,
  streaming byte redaction and `redactLogLine`. When a set is supplied, runtime adapter
  event strings, `finalText`, the full stderr stream before its tail is cut, SSE output
  chunks (streaming with a longest-literal − 1 byte hold-back across frames) and
  tenant-loop result tails are redacted before persistence/streaming. Store-injected
  secret values build the per-turn literal set in stage 4A and are passed to every
  runtime adapter; `redactLogLine` remains the log-line backstop. It is a backstop:
  transformed values (for example base64-encoded) and values under 8 UTF-8 bytes are
  not redacted. Gateway, broker and turn containers disable core
  dumps (`ulimits.core: 0` in compose; `--ulimit core=0` on the turn container argv).
- **Rate limiting** — login/signup limits key on the socket peer IP (never a client-supplied
  `X-Forwarded-For`), and logins are additionally limited per login ID. Behind Docker's
  bridge NAT all direct clients share one socket IP, so the per-IP limit is effectively
  global unless a reverse proxy is trusted via `CO_WORKSPACE_TRUST_PROXY=true`.
- **PII** — raw emails live in a pending-verification row while verification is outstanding
  (24 h logical expiry, deleted on successful verification, expired rows swept by
  `bun run prune-verifications --apply`) and in the mail outbox; accounts keep only a
  SHA-256 email hash. The sweep is an operator/scheduled command — the repository installs
  no timer. See [`docs/data-handling.md`](docs/data-handling.md) for the retention table.
  Admins can rename users but cannot read or set their account email.
- **Non-root gateway** — the gateway container runs as uid:gid 10000:10000 (matching the
  sibling turn containers, so files it creates are already owned by the turn user) with
  `no-new-privileges` and all capabilities dropped. Override with `CO_WORKSPACE_GATEWAY_UID`
  / `_GID`. On Linux, `chown -R 10000:10000` the data dir (`CO_WORKSPACE_DATA_DIR_HOST`) and
  the shared auth dir once, and make the workspace clone writable by uid 10000; macOS Docker
  Desktop maps ownership, so no chown is needed. The gateway skips its best-effort tenant
  chown when not root and logs `running as uid N` at boot. Verified live (2026-09-30, macOS
  Docker Desktop): the hermes base image already has uid/gid 10000, and as that uid the image
  runs bun, git and the docker CLI with a writable `HOME`; provisioning, turns and delete work
  with no permission errors. Linux host bind-mount ownership is not yet verified.
- **Docker socket** — the gateway does not mount the raw socket. `docker-compose.isolation.yml`
  adds a `docker-broker` service (`src/docker-broker.ts` plus the pure policy module
  `src/docker-broker-policy.ts`, in the same gateway image via a command override; read-only
  socket mount, no published ports) on an internal-only `dockerapi` network; the gateway uses
  `DOCKER_HOST=tcp://docker-broker:2375`. The broker is a raw socket proxy (T-20260930-027,
  replacing the endpoint-only tecnativa proxy and the first fetch-based broker, which was
  bypassable and could not carry `docker run -i`). Real controls: (1) one request per
  connection, strictly parsed (16 KiB head, 64 KiB body, `Transfer-Encoding` rejected), the
  upstream head rebuilt from scratch, and any pipelined bytes close the connection; (2) the
  create body is validated by a strict JSON scanner (duplicate or case-variant keys rejected),
  an exact allowlist of every key at every level, and is forwarded as the canonical
  re-serialized text, never the raw text. Dangerous HostConfig fields must equal the CLI
  default; the top-level `User` must be `10000:10000`; `CapDrop` exactly `["ALL"]`;
  `SecurityOpt` exactly `["no-new-privileges"]`; the image must equal
  `CO_WORKSPACE_RUNTIME_IMAGE`; resource caps come from the gateway's env; `Binds` must be
  exactly `<DATA>/storage/<P>/<N>/project` and `.../hermes-home` onto `/work/project` and
  `/work/hermes-home`; (3) the broker walks the bind sources with `lstat` at create and
  re-checks them against the recorded binds at start (the data dir is mounted read-only into
  the broker at the same host path for this); (4) container refs are resolved through an
  internal inspect whose result is never relayed, and are forwarded only if the name matches
  the turn pattern and the container carries this instance's label; the list route is
  filtered the same way. Inspect, resize, exec, images, volumes, networks, build, swarm and
  info are not allowed; versioned (`/v1.NN/...`) paths are accepted, paths containing `%` are
  not. **Residual risk (accepted)**: a symlink swap between the start-time check and the
  daemon resolving the bind source cannot be closed by any string or `lstat` check while the
  gateway can write the data dir; the broker narrows it to milliseconds, and rootless Docker
  or userns-remap is the only complete fix. A compromised gateway can also still create,
  start and kill the turn containers it legitimately owns, within the policy bounds. The
  broker runs as root (needed for the socket's root:root 660 check) with all capabilities
  dropped and a read-only filesystem. Do not run other sensitive workloads on the same Docker
  daemon as the gateway. `IMAGES=0` semantics carry over: the image allowlist makes a missing
  runtime image fail at create time instead of pulling. Not verified: Docker Desktop versus
  Linux symlink semantics on real bind mounts, Linux data-dir ownership with the read-only
  broker mount, output backpressure under very large output.
  Not yet verified: a real provider turn end to end, Google SSO, legacy OAuth seed mode.
  Single-operator deployments only.
- **Seed home is optional** — the base compose no longer mounts a Hermes home. Legacy OAuth
  mode adds `docker-compose.seed.yml` (mounts `CO_WORKSPACE_HERMES_SEED_HOME` read-only at
  `/seed-home`); provider key mode needs no seed home. The `.env.keys` and shared-store host
  paths default under the seed home when set, otherwise under `<data dir>/seed`.
- **Known tradeoffs** (documented, by design):
  - *SEC-07 composed residual (the umbrella entry — 2026-10-03 review H4/T-20261003-018)*:
    three accepted tradeoffs COMPOSE into one risk: a plaintext provider key (or the OAuth
    `auth.json` re-seeded every turn in legacy mode) sits on a read-write-mounted Hermes
    home, the turn container's network egress is open, and the agent is prompt-injectable —
    so a single injected turn can exfiltrate the credential. Individually each acceptance
    lives in its own doc; THIS entry is the tracked composition. Exit criteria (either one
    closes it): the iron-proxy egress policy deployment, or credential-injected-at-runtime
    (token broker / RO mount + refresh channel — upstream Hermes capability) instead of
    stamping credentials to disk. Provider-key mode with a dedicated low-limit key remains
    the recommended mitigation until then.
  - *Provider key mode (recommended)*: no OAuth token is copied, so the refresh-token-reuse
    revocation class is gone. The key is stored in plaintext in each team's `config.yaml`
    (`model.api_key`; hermes turns do not read it from env) and is readable by the team's own
    tools, including in docker mode where the Hermes home is mounted read-write. Use a
    dedicated, low-limit key (ADR-0092 Addendum 9).
  - *Seed-home/OAuth mode (legacy)*: every turn, each team's Hermes home is re-seeded with the
    operator's CURRENT `auth.json` — one login covers all teams, but the copy is readable by
    the turn, and multiple homes refreshing the same single-use token can get the session
    revoked (the reason provider key mode exists). Process mode additionally binds the shared
    token store; team-scoped token separation is future work.
  - *Restart and orphan turns*: `chatLocks`/`activeProcs` are memory-only, but every runtime
    now carries a uniform kill+watchdog contract (2026-10-03 review H1): turns register their
    live process, enforce `runBudgetSeconds` externally (exit 124), SIGTERM/SIGINT drain
    children and checkpoint the stores, docker mode reaps orphaned turn containers hourly.
    A bare-host orphan between watchdog ticks is still possible; stop the process group to
    be certain.
  - The dev mailer writes verification mails to a local outbox instead of SMTP. Rate limiters
    are in-memory; session-authenticated mutations rely on SameSite=Lax (the CSRF header
    guards keyless requests).

Known limits: provisioning is asynchronous; usage is metered but not billed; multi-team
per variant (beyond one per user) is future work. History: Phase 2 hardening design
`docs/designs/2026-09-27-co-workspace-phase2-hardening-design.md`, usability wave
`docs/designs/2026-09-28-co-workspace-usability-wave-design.md`.
