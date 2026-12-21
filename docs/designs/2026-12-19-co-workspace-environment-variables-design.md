# Co-workspace environment variables and secrets

- **Status:** Approved — volume-mode secrets policy owner-confirmed 2026-12-21 (DEC-20261221-01)
- **Date:** 2026-12-19
- **Scope:** How `services/co-workspace` stores operator, team and (later) personal environment variables, and how it delivers them to agent turns safely.
- **Related:** ADR-0092 and its addenda (co-workspace service), ADR-0112 (security-sensitive work off repository), [Co-workspace architecture and UI](2026-12-19-co-workspace-architecture-and-ui-design.md) (admin-only Atlas and console), [`docs/data-handling.md`](../../services/co-workspace/docs/data-handling.md), [`docs/operator-runbook.md` §6](../../services/co-workspace/docs/operator-runbook.md#6-credentials-and-rotation), [`docs/backup-restore.md`](../../services/co-workspace/docs/backup-restore.md)

## Summary

Today only the operator can configure environment variables, through `docker/.env`. Teams cannot store their own variables. This design adds a variable store in the registry database with three scopes: platform, team and personal. Values are encrypted with envelope encryption under a master key that lives outside the data dir and outside backups. Values reach the agent only through the turn's child-process environment, never through generated config files. Optional migrations move the existing overlay and attach provider keys into the same encrypted store.

Two rules frame the design. First, no API returns a secret value, but anyone who can start a turn on a team can read that team's secrets through the agent. Write permission and the injection set therefore follow the trust level of everyone who can run turns on the team. Second, secrets exist only under Docker isolation: under process isolation the gateway refuses secret writes, and it refuses to boot while any secret row exists (§4). Attach tenants receive plain variables only until scrub and purge paths for them are defined (§4). Rollout is staged behind a flag, and the existing `docker/.env` behaviour stays unchanged.

## Current state

### Operator configuration

| Item | Where | How a change applies |
|---|---|---|
| Gateway settings and secrets | `docker/.env` (mode `0600`, gitignored), interpolated by [`docker-compose.yml`](../../services/co-workspace/docker/docker-compose.yml#L57) into the container env | `docker compose up -d` (recreate) |
| Parsing | [`loadConfig`](../../services/co-workspace/src/config.ts#L316) reads `process.env` once at boot | Process-immutable |
| Bearer and attach keys | `CO_WORKSPACE_API_KEYS_FILE`, mounted read-only from the seed home ([compose L150](../../services/co-workspace/docker/docker-compose.yml#L150)); parsed by [`readKeyEntries`](../../services/co-workspace/src/config.ts#L221) with an `(mtime, size)` cache ([L169-173](../../services/co-workspace/src/config.ts#L169)) | Hot: `POST /admin/reload` |
| Runtime and provider overlay | `<data>/turn-config.json`, written `0600` by [`persistTurnOverrides`](../../services/co-workspace/src/config.ts#L653), including the overlay provider key (§8 can move it to the store) | Hot: `PUT /admin/turn-config`, masked on read by [`maskApiKey`](../../services/co-workspace/src/config.ts#L673) |
| Boot validation | [`validateBootRequirements`](../../services/co-workspace/src/boot-check.ts#L54) checks only the variant catalog and scaffold engine | Boot |

### Credentials

- **One deployment provider key.** `CO_WORKSPACE_LLM_API_KEY` ([config.ts L347](../../services/co-workspace/src/config.ts#L347)). [`resolveLlmProviderKey`](../../services/co-workspace/src/config.ts#L459) maps it to one managed name: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_API_KEY` or `ZAI_API_KEY`. [`runtimeProviderKeyEnv`](../../services/co-workspace/src/config.ts#L492) gives the claude and codex runtimes their native names. In [`chat.ts` L139-145](../../services/co-workspace/src/chat.ts#L139), `cliLiterals` separates the secret `*_API_KEY` pair from literal `NAME=value` pairs, for example the base URL.
- **Attach key pool.** `CO_WORKSPACE_ATTACH_LLM_API_KEYS` ([config.ts L400](../../services/co-workspace/src/config.ts#L400)). [`allocateAttachProviderKey`](../../services/co-workspace/src/attach.ts#L269) assigns one key per attached session and keeps it with the session's registry record. It is released with a masked audit line in [`deleteTenantData`](../../services/co-workspace/src/lifecycle.ts#L512).
- **Where credentials live.** The data classes, their locations and who can read them are documented in [data-handling.md §2](../../services/co-workspace/docs/data-handling.md#2-who-can-read-what) and [runbook §6.6](../../services/co-workspace/docs/operator-runbook.md#66-secrets-that-sit-on-disk). This design adds encrypted storage for new variables and, optionally, for the overlay and attach keys (§8).

### Agent environment

- **Ambient allowlist.** [`allowlistedEnv`](../../services/co-workspace/src/hermes.ts#L295) passes only `ENV_ALLOW_EXACT` names ([L276](../../services/co-workspace/src/hermes.ts#L276)) and `HERMES_`/`ANTHROPIC_`/`OPENAI_`/`XDG_` prefixes ([L281](../../services/co-workspace/src/hermes.ts#L281)). `ENV_DENY` ([L284](../../services/co-workspace/src/hermes.ts#L284)) always removes `GOOGLE_CLIENT_*`, `GOOGLE_REDIRECT_URI` and `CO_WORKSPACE_*`.
- **Process isolation.** The process-mode boundary is documented in [data-handling.md §2](../../services/co-workspace/docs/data-handling.md#2-who-can-read-what).
- **Docker isolation.** [`dockerCliEnv`](../../services/co-workspace/src/hermes.ts#L325) builds the `docker` CLI's env from the ambient allowlist, the `DOCKER_*` entries and the provider key. [`turnSpawnArgv`](../../services/co-workspace/src/hermes.ts#L177) passes the provider key name as a bare `-e NAME` ([L245](../../services/co-workspace/src/hermes.ts#L245)). Fixed non-secret pairs go as `-e NAME=value` ([L244](../../services/co-workspace/src/hermes.ts#L244)). Attach turns use the constructed [`attachDockerEnv`](../../services/co-workspace/src/attach.ts#L160), with no ambient inheritance.
- **Broker.** The broker rebuilds the create body in [`validateCreate`](../../services/co-workspace/src/docker-broker-policy.ts#L404). It rejects any `Env` name outside the runtime profile and the provider lists ([L438-473](../../services/co-workspace/src/docker-broker-policy.ts#L438)). Size caps:
  - The whole create body: 64 KiB, `MAX_CREATE_BODY_BYTES` ([L60](../../services/co-workspace/src/docker-broker-policy.ts#L60)).
  - `Env`: 16 KiB per entry and 64 KiB in total ([L445](../../services/co-workspace/src/docker-broker-policy.ts#L445)).
  - The broker runs from the same image as the gateway, with a command override ([isolation compose L35-43](../../services/co-workspace/docker/docker-compose.isolation.yml#L35)). It already serves one internal control route under `/coworkspace/` ([docker-broker.ts L593](../../services/co-workspace/src/docker-broker.ts#L593)).
  - `Cmd`: 4,096 characters per entry and 32 KiB in total ([L476](../../services/co-workspace/src/docker-broker-policy.ts#L476)).
- **Same uid.** The gateway and turn containers both run as uid 10000 ([compose L50](../../services/co-workspace/docker/docker-compose.yml#L50), [hermes.ts L225-226](../../services/co-workspace/src/hermes.ts#L225)). Turn containers are confined by their mount set.
- **Runtime transcripts.** Each runtime keeps its own session store in its home, for example Hermes `state.db` in `hermes-home` ([data-handling.md §2](../../services/co-workspace/docs/data-handling.md#2-who-can-read-what)). The gateway does not write these files.
- **Runtimes under Docker.** The broker has turn profiles for hermes, claude and codex only ([docker-broker-policy.ts L82-84](../../services/co-workspace/src/docker-broker-policy.ts#L82)). Antigravity under Docker isolation is blocked at boot ([server.ts L259](../../services/co-workspace/src/server.ts#L259)).

### Access model facts this design must respect

- **Team access.** [`requireTenantAccess`](../../services/co-workspace/src/access.ts#L86) allows the owner principal, a password-set admin (bypass at [L99](../../services/co-workspace/src/access.ts#L99)) and live members of the owning group for shared teams ([L108-112](../../services/co-workspace/src/access.ts#L108)).
- **Who can start a turn.** [`runChat`](../../services/co-workspace/src/chat.ts#L21) is reached from browser sessions, bearer-key principals and spoke-scoped attach keys ([`principalFor`](../../services/co-workspace/src/auth.ts#L75), [responses.ts L62](../../services/co-workspace/src/responses.ts#L62)). Every principal that passes `requireTenantAccess` for a team can start a turn on it. The turn row already stores `acting_principal` ([tenant-files.ts L133](../../services/co-workspace/src/tenant-files.ts#L133)). Tenant-loop automation runs the upgrade command, not `runChat`, and has no principal.
- **No team-level owner role for shared teams.** `user_groups` has no role column ([migrations.ts L42](../../services/co-workspace/src/migrations.ts#L42)), and `admin` is one global role. Policies attach to groups only ([policy.ts header](../../services/co-workspace/src/policy.ts#L1)).
- **Admin-only console.** Per the UI design, Atlas and the console are admin-only and server-enforced. Admins see all teams, so the controls are field-level minimization and read auditing, not data scoping ([Admin-only access](2026-12-19-co-workspace-architecture-and-ui-design.md#admin-only-access)).
- **Primitives to reuse.** Audit is an append-only SQLite log in [`AuditLog`](../../services/co-workspace/src/hardening.ts#L41); `record` keeps at most 500 characters of `detail` ([L59-62](../../services/co-workspace/src/hardening.ts#L59)). Rate limiting uses [`RateLimiter`](../../services/co-workspace/src/hardening.ts#L13). CSRF enforcement is configurable ([`csrfRequired`](../../services/co-workspace/src/hardening.ts#L110)); this design requires it on all variables routes (§5). Destructive admin calls use [`requireAdminReauth`](../../services/co-workspace/src/access.ts#L279). `/health` is unauthenticated ([server.ts L96](../../services/co-workspace/src/server.ts#L96)).
- **One active turn per team.** `state.activeProcs` maps each tenant to at most one live turn process ([state.ts L24](../../services/co-workspace/src/state.ts#L24)), because the chat lock serializes a team's turns. `POST /tenants/:id/cancel` and `deleteTenantData` kill it through that map ([legacy.ts L110](../../services/co-workspace/src/routes/admin/legacy.ts#L110); lifecycle.ts [L493](../../services/co-workspace/src/lifecycle.ts#L493) for attach tenants and [L544](../../services/co-workspace/src/lifecycle.ts#L544) for other teams). For Docker turns the handle also kills the container by name ([`containerKillHandle`](../../services/co-workspace/src/hermes.ts#L261)).
- **Chat lock shape.** `state.chatLocks` maps a team id to the tail of that team's turn promise chain ([chat.ts L54](../../services/co-workspace/src/chat.ts#L54), [L298](../../services/co-workspace/src/chat.ts#L298)). It is a chain, not a held/free flag. An entry is pruned only when no later turn queued behind it ([L309](../../services/co-workspace/src/chat.ts#L309)), or when the team is deleted (lifecycle.ts [L525](../../services/co-workspace/src/lifecycle.ts#L525), [L567](../../services/co-workspace/src/lifecycle.ts#L567)). A queued turn has no `state.activeProcs` entry until its child spawns ([chat.ts L50-53](../../services/co-workspace/src/chat.ts#L50)). Attach turns also chain on a hub-wide key, `attach-hub:<hub>` ([chat.ts L55-56](../../services/co-workspace/src/chat.ts#L55), [L302](../../services/co-workspace/src/chat.ts#L302)).

### Gaps

1. This design adds a store for team and user variables, so credentials for team tools need not go into project files or chat.
2. This design adds encryption at rest with a master key kept outside the data dir, so backups carry ciphertext only.
3. The fixed ambient allowlist cannot express arbitrary user-chosen names.
4. This design adds redaction of credential values from turn output, the stderr tail, logs and runtime transcripts.
5. This design extends boot validation to credential configuration and file permissions.

## Recommendation

### 1. Scopes, precedence and write permission

**Trust rule.** No API returns a secret value. Anyone who can start a turn on a team can still read that team's secrets through the agent, for example by asking it to print them. A secret is therefore exactly as private as the set of principals that can run turns on the team. Write permission must match that trust level. Operator-only management for everything is not the answer either: it pushes users to paste secrets into chat or tickets.

**Permission model (decided by the owner, 2026-12-19):**

| Scope | Owner | Writers | Phase |
|---|---|---|---|
| `platform` | Operator | Administrators only, through the console, with password re-confirmation | 1 |
| `team`, shared team | One tenant | Administrators only. When a group-manager role exists, writes become delegable to that role | 1 |
| `team`, attach tenant | One tenant | Administrators only. The owner is a spoke-key principal, and the variables API accepts session callers only (§5). Plain variables only (§4) | 1 |
| `team`, personal team | One tenant | Its single owner principal only. Secrets only under Docker isolation (§4) | 1 |
| `personal` | One principal | That principal only | Later |

- Phase 1 is the first release that ships the store API (implementation stage 3, §10). Personal-team owner writes ship in that release, not later.
- A personal-team owner cannot write platform variables or any shared team's variables.
- A shared-team member who is not an administrator gets `403` on every write.
- Members of a shared team read metadata and plain values only.
- **Administrator reads (owner decision, 2026-12-19).** Administrators write shared-team and attach-tenant variables, so they read plain values on those teams' own routes. On a personal team reached only through the admin bypass, they read metadata only. Secrets stay write-only for everyone. The admin console shows metadata only (§5).

**Precedence.** The effective set for a turn is resolved in this order: platform defaults, then team, then personal. The personal layer applies only for the turn's `actingPrincipal` ([chat.ts L29](../../services/co-workspace/src/chat.ts#L29)). A later layer overrides an earlier one for the same name. No layer can set a reserved name (§3), so system-managed values always win.

**Injection by caller kind.** Each row carries an optional `inject_for` set. A writer can narrow it, for example to `session` only, so a secret does not reach turns that automation keys start. The route that calls `runChat` sets the caller kind as a required argument:

| Caller kind | Source | In the default `inject_for` |
|---|---|---|
| `session` | Browser session of the owner or a group member | Yes |
| `admin` | Browser session of an administrator who is neither the team's owner nor a live member of its owning group | No. A writer may add it |
| `bearer` | Bearer-key principal on `/responses` and the chat routes | Yes |
| `attach` | Spoke-scoped attach key | Plain rows: yes. Secret rows: no, and a secret row cannot add it (§4) |
| `none` | Tenant-loop automation and any other source without a principal | Never. `inject_for` cannot contain it |

Any source that does not map to a kind above resolves to `none`, which injects nothing. Resolution skips rows whose `inject_for` excludes the turn's kind. The default `inject_for` is therefore `{session, bearer, attach}` for a plain row and `{session, bearer}` for a secret row.

- **Resolving `session` and `admin`.** Caller-kind resolution checks ownership and live group membership before the administrator check. An administrator who owns the team or is a live member of its group therefore resolves to `session`. `requireTenantAccess` checks the admin bypass first ([access.ts L99](../../services/co-workspace/src/access.ts#L99)), so the kind needs its own resolver and cannot be read from the access decision.
- **Reads and injection are different questions.** Administrator reads (above) depend on whether administrators write that team. Administrator injection depends on how this administrator reached the team for this turn. The two rules use different keys, so they do not contradict each other.
- **Passing the kind.** `runChat` takes a required `callerKind` parameter, and every call site passes it. Today these are the 7 `runChat` call sites in [responses.ts](../../services/co-workspace/src/responses.ts), at lines [62](../../services/co-workspace/src/responses.ts#L62), [96](../../services/co-workspace/src/responses.ts#L96), [151](../../services/co-workspace/src/responses.ts#L151), [189](../../services/co-workspace/src/responses.ts#L189), [214](../../services/co-workspace/src/responses.ts#L214), [255](../../services/co-workspace/src/responses.ts#L255) and [276](../../services/co-workspace/src/responses.ts#L276). The kind is decided at turn start, but the turn row is written when the turn ends ([chat.ts L341](../../services/co-workspace/src/chat.ts#L341), insert at [tenant-files.ts L153](../../services/co-workspace/src/tenant-files.ts#L153)). The kind therefore travels with the turn as a parameter and is never re-derived at write time.
- **Turn id.** The turn's `seq` is assigned only when the row is inserted at turn end ([tenant-files.ts L148-150](../../services/co-workspace/src/tenant-files.ts#L148)). Each turn therefore also gets a `turn_id`: a random UUID (v4) generated at turn start, before the child starts. The `turn_id` keys the scrub marker (§2) and the `variable.inject` audit row (§5), and it travels with the turn like the kind.
- **Storage.** The kind and the turn id are stored in `caller_kind TEXT` and `turn_id TEXT` columns on the turn row in `turns.db`, beside `acting_principal`. Each is added with `ALTER TABLE turns ADD COLUMN`, following the guarded `acting_principal` pattern ([tenant-files.ts L128-136](../../services/co-workspace/src/tenant-files.ts#L128)). Existing rows keep `NULL`.

### 2. Storage

Registry migration v6 appends to [`REGISTRY_MIGRATION_STEPS`](../../services/co-workspace/src/migrations.ts#L276) (head is v5). It adds these tables to `<data>/tenants/registry.db`:

| Table and column | Purpose |
|---|---|
| `variables.id` | A random UUID (v4) generated at create, never reused. A replace keeps the id |
| `variables.scope`, `scope_id`, `name` | `UNIQUE(scope, scope_id, name)`. `scope_id` is `''` for platform, the tenant id for team and the principal for personal |
| `variables.kind` | `plain` or `secret` |
| `variables.ciphertext`, `nonce` | Value encrypted under the row's data key (DEK) |
| `variables.wrapped_dek`, `wrap_nonce`, `kek_version` | DEK wrapped under a key-encryption key (KEK) version |
| `variables.value_bytes` | Exact size, server-side only, for limits and the injection budget |
| `variables.inject_for`, `description` | §1 caller-kind set. Optional description, at most 200 characters, plain text |
| `variables.version` | Optimistic concurrency counter. Only a user write (create, replace, kind change, rollback) increments it. A KEK rewrap never does (§7) |
| `variables.created_at`, `updated_at`, `updated_by`, `last_injected_at` | Metadata shown in the UI |
| `variable_history` | Previous encrypted values of plain rows only, last 10 versions per row, for rollback. Secrets keep no history. A row's history is purged in the same transaction that deletes the row or changes its kind to secret |
| `variable_keys.kek_version`, `kcv` | One key-check value per KEK version (below) |
| `variable_meta.install_id` | The installation id, written once when the store first opens with a ring. It must equal the ring's `install=` line (§7) |
| `variable_meta.process_exposed_versions` | Every KEK version that was present in the ring during a boot under process isolation (§4) |
| `variable_scrub_pending.tenant_id`, `turn_id`, `runtime`, `entries`, `created_at`, `sealed_at` | Transcript scrub marker (§3, item 10). `turn_id` is the turn's random id (§1). `entries` lists `<variable id>@<version>` pairs. A platform row and a team row can share a name and keep separate version counters, so the marker identifies rows by `id`, never by name. `sealed_at` is `NULL` while the owning turn runs and scrubs. It is set when the scrub fails at run time or when boot seals the team. The marker never holds a value |

The registry connection sets `PRAGMA secure_delete = ON` and checkpoints the WAL after each delete, purge or kind change. Deleted ciphertext and wrapped DEKs then do not survive in free pages, where a later holder of the KEK could still decrypt them.

**Checkpoint rule.** This rule applies to the registry and to the Hermes scrub (§3):

- `wal_checkpoint(TRUNCATE)` and `VACUUM` run with a busy timeout and a bounded retry.
- A checkpoint counts as done only when its `busy` result is 0. A checkpoint still busy after the retries is audited as `variables.checkpoint.busy` and retried at the next write and at boot. It is never treated as done.
- `VACUUM` runs only when the operation actually changed rows.

**Keyring.** The ring file has three kinds of lines:

- `install=<random 128-bit id, base64>`: created once per installation and stored with the ring.
- `<version>:<base64>`: one line per KEK version. The base64 must decode to exactly 32 random bytes. Boot rejects any other length, non-canonical base64 or a duplicate version.
- `active=<version>`: names the version used for new writes. Line order carries no meaning.

**Encryption.** All primitives come from the runtime's built-in crypto module, so no new dependency is needed.

- **Subkeys.** A KEK is never used directly. From each KEK version, HKDF-SHA-256 (salt: the install id) derives two independent subkeys: `wrap_key` (info `co-workspace/variables/wrap/v1`) and `kcv_key` (info `co-workspace/variables/kcv/v1`).
- **Associated data encoding.** Every associated-data string is a fixed domain label followed by each field as a 4-byte big-endian length and its UTF-8 bytes. No field can shift into its neighbour, unlike a `|` join.
- **Value.** Each write generates a fresh 256-bit DEK. The value is encrypted with AES-256-GCM under a fresh 96-bit `nonce`. The associated data binds `install_id`, `id`, `scope`, `scope_id`, `name`, `kind` and `version`. A row copied to another team, name or installation fails authentication instead of decrypting. A `kind` flipped by a direct database edit fails the same way. The random row id and the install id make a row from another data dir fail even when scope and name match.
- **DEK wrap.** The DEK is wrapped with AES-256-GCM under `wrap_key` of the KEK version, with a fresh 96-bit `wrap_nonce` stored in its own column. The wrap's associated data binds `install_id`, `id` and `kek_version`. A wrapped DEK moved to another row or relabelled with another KEK version fails authentication.
- **History.** A `variable_history` entry is never a copy of live ciphertext. On replace, the previous value is decrypted and re-encrypted under a fresh DEK. Its associated data uses its own domain label, `co-workspace/variables/history/v1`, and binds `install_id`, `id` and `version`. A history entry therefore fails authentication when swapped into the live row or into another history slot.
- **Key check.** `variable_keys.kcv` holds an HMAC-SHA-256, keyed by `kcv_key`, of a fixed label and the install id. Boot compares it in constant time (`timingSafeEqual`). A mismatch shows a wrong key for a version, and a missing line shows an absent version. Neither case reveals key material.
- Both kinds are encrypted, so there is one code path and plain values are not exposed in backups.

The ring lives outside the data dir and is never copied by `bun run backup` (§6).

**Kinds:**

- **Plain:** the value is shown to readers of the scope.
- **Secret:** write-only. No endpoint returns the value, a fragment of it or a mask of it. The only operations are replace and delete.

**Classification.** New names default to `secret` when they match `KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|AUTH|CERT|DSN|COOKIE|SESSION`, or when the value looks like a PEM block or a URL with userinfo. The response names the rule that matched, and the writer can override it (§5). Changing secret to plain requires re-entering the value.

**Short values.** Redaction (§3) cannot mask values under 8 bytes. A secret write with a shorter value succeeds with a warning that names this limit.

### 3. Delivery to the turn

1. **Resolve at turn start.** Resolve and decrypt the effective set inside the chat lock, after the deleted-tenant check ([chat.ts L65](../../services/co-workspace/src/chat.ts#L65)). The set is a per-turn snapshot.
2. **Running turns keep their snapshot.** A delete, replace, rotation or a flag change from `inject` to `off` takes effect at the next turn. A running turn keeps the values it started with. A team has at most one active turn, so the delete and replace responses offer "Stop the running turn", which kills it through `state.activeProcs` (§5, stop-turns). Turns queued behind the chat lock resolve the new set when they start.
3. **Child env only.** Values enter the child process env only. They are never written to `config.yaml`, `turn-config.json`, project files or the registry `data` JSON.
4. **Merge order.** Build the store map separately from the ambient env. Then reject any store name that collides with an allowlisted ambient entry, a `DOCKER_*` entry or a provider-key name. A collision refuses the turn with a typed error and is never dropped silently. Only then merge, in this order: ambient allowlist, `DOCKER_*`, provider key, store map. `dockerCliEnv` and the process-mode child env follow the same order. Every process-mode runtime child env is built by `allowlistedEnv`, with a test per runtime (stage 1).
5. **Docker isolation.** Every store variable goes as a bare `-e NAME`, with its value in the CLI env. This reuses the [L245](../../services/co-workspace/src/hermes.ts#L245) pattern for plain values too, so no value appears in any argv.
6. **Broker.** The broker accepts additional names only when they pass the shared name rules (item 8). It re-checks the rules itself and never logs `Env` values. It also rejects store-provided `DOCKER_*` and proxy names.
7. **Process isolation.** Plain variables only, and only when `CO_WORKSPACE_VARS_PROCESS_ACK=1` is set (§4).
8. **Name rules, one shared module.** Store names must match `^[A-Z_][A-Z0-9_]{0,63}$` and must not be reserved. One module, for example `src/env-names.ts`, owns both rules. The write path, the injection path and the broker import it, and a parity test asserts that all three reject the same inputs. The format rule rejects lowercase names, so lowercase proxy variants are excluded too. The ambient gateway env keeps the existing allowlist on purpose: a denylist over the gateway's own env would leak every future operator secret by default.
9. **Reserved names.** These are refused on write, rechecked at injection and rechecked in the broker:
   - **Managed:** `CO_WORKSPACE_*`, `GOOGLE_*` (covers `GOOGLE_CLIENT_*`, `GOOGLE_REDIRECT_URI` and `GOOGLE_API_KEY`), `DOCKER_*`, `HERMES_*`, `ANTHROPIC_*`, `OPENAI_*`, `GEMINI_*`, `ZAI_*`, `CLAUDE_*`, `CODEX_*`, `XDG_*`.
   - **Ambient:** the whole `ENV_ALLOW_EXACT` set (`PATH`, `HOME`, `USER`, `SHELL`, `TERM`, `LANG`, `TZ`, `TMPDIR` and the proxy variables), plus `ALL_PROXY`, all `LC_*`, `TMP` and `TEMP`.
   - **Loader and interpreter:** `LD_*`, `DYLD_*`, `GCONV_PATH`, `LOCPATH`, `NLSPATH`, `MALLOC_*`, `NODE_OPTIONS`, `NODE_PATH`, `NODE_EXTRA_CA_CERTS`, `NODE_TLS_REJECT_UNAUTHORIZED`, `BUN_*`, `NPM_CONFIG_*`, `YARN_*`, `PNPM_*`, `PYTHONPATH`, `PYTHONHOME`, `PYTHONSTARTUP`, `PYTHONUSERBASE`, `PYTHONINSPECT`, `PYTHONWARNINGS`, `PIP_*`, `UV_*`, `PERL5LIB`, `PERL5OPT`, `RUBYOPT`, `RUBYLIB`, `JAVA_TOOL_OPTIONS`, `_JAVA_OPTIONS`, `JDK_JAVA_OPTIONS`, `CLASSPATH`, `GOPROXY`, `GOFLAGS`, `CARGO_*`.
   - **Shell and tools:** `BASH_ENV`, `ENV`, `SHELLOPTS`, `BASHOPTS`, `PS4`, `PROMPT_COMMAND`, `IFS`, `ZDOTDIR`, `INPUTRC`, `TERMINFO`, `EDITOR`, `VISUAL`, `PAGER`, `LESSOPEN`, `GIT_*`, `CURL_HOME`, `WGETRC`, `SSH_AUTH_SOCK`, `GNUPGHOME`.
   - **Network and TLS:** `HOSTALIASES`, `RES_OPTIONS`, `LOCALDOMAIN`, `SSL_CERT_FILE`, `SSL_CERT_DIR`, `REQUESTS_CA_BUNDLE`, `CURL_CA_BUNDLE`.
10. **Redaction.** Build a per-turn literal set from the secret values of 8 bytes or more. For each value the set holds its raw form and its JSON-escaped forms: quotes, backslashes, `\n`, `\r`, `\t` and `\uXXXX` escapes, so a multi-line PEM block matches inside JSON. Replace each occurrence with `[redacted:NAME]` before anything leaves the turn:
    - **Order.** Where the gateway parses runtime events, redaction runs on the decoded strings before the gateway encodes any JSON. Any byte stream the gateway forwards without parsing is matched against every form in the set.
    - **Streams.** A streaming redactor wraps each output stream. It holds back (longest form − 1) bytes across SSE chunks, so a value split between chunks is still caught, and it flushes at stream end. The held-back boundary is moved back to a UTF-8 character boundary, so no chunk carries a partial character.
    - **Persisted and logged text.** `finalText` in `turns.db`, tenant-loop results and gateway log lines are redacted before they are written.
    - **Stderr.** The full stderr stream is redacted before the tail is cut.
    - **Runtime transcripts.** The runtime writes its own session store outside the redactor, and runtime homes are in backups. After each turn, under the chat lock and after the child exits, a scrub pass replaces every form of the turn's literals. One rule per runtime:

      | Runtime | Store | Rule |
      |---|---|---|
      | hermes | SQLite `hermes-home/state.db`, with `state.db-wal` and `state.db-shm` | Open with `PRAGMA secure_delete = ON` and update every matching content row. Updating content rows does not remove a value from an FTS5 index. The scrub therefore reads the FTS5 tables from `sqlite_master` at scrub time, because the layout can change between Hermes versions, and cleans each one. The only accepted path is `INSERT INTO <fts>(<fts>) VALUES('rebuild')` followed by `INSERT INTO <fts>(<fts>) VALUES('optimize')`. The FTS5 `secure-delete` option is not used, because its availability depends on the SQLite version. A contentless FTS5 table (`content=''`) cannot be rebuilt. For such a table the scrub deletes each matching row with the FTS5 `'delete'` command and the old values, then re-inserts the scrubbed values. If the scrub cannot do that for any table, the scrub fails and the team is sealed (below). Then run `wal_checkpoint(TRUNCATE)`, `VACUUM` and `wal_checkpoint(TRUNCATE)` again under the checkpoint rule (§2). Old values must not survive in the index, the WAL or free pages |
      | claude | Under `claude-home/` (the runtime's `CLAUDE_CONFIG_DIR`, [claude.ts L113](../../services/co-workspace/src/claude.ts#L113)), per the [Claude Code application-data docs](https://code.claude.com/docs/en/claude-directory#application-data): session transcripts in `projects/`, typed prompts in `history.jsonl`, pre-edit file snapshots in `file-history/` (these hold file contents, so a value the agent wrote into a file lands here), debug logs in `debug/`, and `shell-snapshots/`. The legacy `todos/` directory is no longer written by current versions; it is included for homes that older versions wrote. Other application-data paths on that page (`plans/`, `tasks/`, `paste-cache/`, `session-env/`) are to be verified in stage 4 | Rewrite each touched file to a temporary file in the same directory, fsync it, then rename it over the original |
      | codex | Under `codex-home/` (the runtime's `CODEX_HOME`, [codex.ts L106](../../services/co-workspace/src/codex.ts#L106)): session rollout files in `sessions/` (layout per the [Codex rollout recorder](https://github.com/openai/codex/blob/main/codex-rs/rollout/src/recorder.rs)), session transcripts in `history.jsonl` (`history.persistence`, [Codex advanced config](https://learn.chatgpt.com/docs/config-file/config-advanced)), and log files in `log/` (`log_dir` default, [Codex config reference](https://learn.chatgpt.com/docs/config-file/config-reference)). The location and content of the SQLite state DB (`sqlite_home`) are to be verified in stage 4 | Same as claude |
      | antigravity | None under Docker | Never receives secrets: it cannot run under Docker isolation (Current state), and process mode injects no secret |

      The stage-4 sentinel scan covers the whole runtime home, not only the paths above. If it finds a sentinel in any other file, that path joins this table and the purge list (§5) before the runtime receives secrets. A path marked "to be verified in stage 4" joins the table or is dropped from it on the result of that scan. A runtime receives secrets only after its scrub test passes (stage 4). No runtime is exempt from the scrub.

      **SQLite version gate.** The scrub opens Hermes `state.db` with the gateway's Bun SQLite, and Hermes writes it with its Python SQLite. Both libraries come from the built images. The gateway image is built on `nousresearch/hermes-agent:${HERMES_TAG}` ([Dockerfile L11-13, L27](../../services/co-workspace/docker/Dockerfile#L11)), and the compose build passes no `HERMES_TAG` argument today, so the Dockerfile default `latest` applies ([compose L30-34](../../services/co-workspace/docker/docker-compose.yml#L30)). The runtime image is built from the gateway image and overlays only the Hermes source tree ([Dockerfile.runtime L17-18](../../services/co-workspace/docker/Dockerfile.runtime#L17)), so its Python SQLite also comes from that base. This design pins the base:

      - **Pinned tag (owner decision, 2026-12-19).** `HERMES_TAG` becomes a required compose build argument, set in `docker/.env` to a specific tag or digest and documented in `.env.sample`. An unset value or `latest` fails the build.
      - **In-image gate.** A version gate test runs inside the built images: `sqlite_version()` from the gateway's Bun, `sqlite3.sqlite_version` from the Hermes Python runtime, and the stage-4 Hermes scrub test against a `state.db` that the runtime image itself wrote. It records both versions and the pinned tag.
      - **Image refresh.** Today `rebuild.sh` runs `docker compose build`, then `docker compose up -d` ([rebuild.sh L31-34](../../services/co-workspace/docker/rebuild.sh#L31)), then the runtime image build when `--runtime` is passed ([L36-38](../../services/co-workspace/docker/rebuild.sh#L36)). Deliverable (stage 4): reorder the script to build the gateway image, build the runtime image when `--runtime` is passed, run the in-image gate, and only then run `docker compose up -d`. A failing gate then fails the rebuild before any container is recreated. A `HERMES_TAG` change is therefore a deliberate edit to `docker/.env` followed by `./rebuild.sh --runtime`, and never an implicit pull of a newer base.

      **Volume mode.** In volume mode the gateway does not mount the tenant data volume, and the broker's volume control route accepts only `init` and `rm` of a whole tenant subpath ([docker-broker.ts L612](../../services/co-workspace/src/docker-broker.ts#L612), [volume compose](../../services/co-workspace/docker/docker-compose.volume.yml)). The scrub and the purge must run where the files are. Until the broker gains scrub and purge operations limited to the paths in this table, injecting turns under volume mode are refused with `409 secrets_require_scrub_access`, and plain-only turns still run. Volume mode is an opt-in overlay on top of Docker isolation (§8), so this refusal affects only volume-mode opt-ins. The owner confirmed this policy on 2026-12-21 (Open decisions; DEC-20261221-01).

      The scrub is crash-safe through a persisted marker:

      - **Marker first, for secret turns only.** Before the child starts, the gateway writes a `variable_scrub_pending` row (§2) for every turn that injects at least one secret. The row carries the turn's `turn_id`, its runtime and the injected secret rows as `<variable id>@<version>`. A turn that injects only plain values writes no marker, because the literal set holds secret values only. The gateway clears the row only after a successful scrub.
      - **Snapshot in memory only (owner decision, 2026-12-19).** The turn's literal set stays in gateway memory until the scrub succeeds. It is never persisted.
      - **Run-time failure.** A scrub that fails while the gateway runs audits `variables.scrub.failed` and sets the marker's `sealed_at`.
      - **Retry trigger.** No timer retries a scrub. The team's next injecting turn request re-attempts the scrub with the in-memory snapshot, under the chat lock and before its child starts. A successful retry clears the marker, and the turn proceeds. A failed retry refuses that request with `503 variables_scrub_failed`, and the team stays sealed. The administrator path is the transcript purge (§5).
      - **Boot with a pending marker.** The snapshot is gone. If every listed row id still exists at the recorded version and decrypts, the gateway rebuilds the literal set from the store, re-scrubs and clears the marker. Otherwise the gateway sets `sealed_at` and the team is sealed: every injecting turn is refused with `503 variables_scrub_failed`. Turns that inject nothing still run.
      - **Scrub-sealed teams.** A team is scrub-sealed while it holds a marker with `sealed_at` set. `GET /admin/variables/status` lists these teams, and `/health` reports `degraded` (§7).
      - **Manual purge.** A team sealed at boot has no snapshot to retry with, so it stays sealed until an administrator runs the transcript purge (§5). A team sealed at run time is unsealed by a successful retry or by the purge.
      - **Residual risk.** Between a crash and the purge, the runtime home of a sealed team can still hold a secret value in plaintext. That includes values that were since replaced or deleted. A backup taken in that window carries the same data. The purge removes the session store but not copies in earlier backups.
    - **Limits.** Redaction is a backstop. It misses transformed values, for example base64-encoded or split-and-rejoined values, and values under 8 bytes. It does not replace scoping.
11. **Injection budget.** Two broker caps bind a Docker turn. Both are checked per turn, and both are pinned by tests through the real `validateCreate`:
    - **Body cap.** The injection stage raises `MAX_CREATE_BODY_BYTES` to 128 KiB. The store budget is 32 KiB. Each store entry counts as the JSON-escaped byte length of the full `NAME=value` string plus its array separator, and each escaped character counts as 6 bytes, the `\uXXXX` worst case. Invariant: store budget + maximum serialized `Cmd` + maximum fixed overhead (`HostConfig`, `Labels`, fixed `Env` pairs, JSON syntax) ≤ `MAX_CREATE_BODY_BYTES`.
    - **`Env` total cap.** The broker also caps `Env` at 64 KiB in total ([docker-broker-policy.ts L445](../../services/co-workspace/src/docker-broker-policy.ts#L445)). Invariant: store size + fixed `Env` pairs + provider key pairs ≤ 64 KiB. Implementation note: the broker counts characters (UTF-16 code units) of the full `NAME=value` string, and the store counts UTF-8 bytes, which is never less than that character count. Fixed pairs are the runtime profile's required entries plus `ANTHROPIC_BASE_URL`, and they are bounded at 1 KiB in total. Provider pairs are at most two entries, the key and `ANTHROPIC_AUTH_TOKEN`. Boot-check caps each provider value at 4 KiB (§6). The worst case is therefore 32 + 1 + about 8.2 KiB, well under 64 KiB.
    - **Cap owner.** `src/docker-broker-policy.ts` owns both caps: `MAX_CREATE_BODY_BYTES` and a new exported `MAX_ENV_TOTAL_CHARS`, which replaces the inline `Env` total. The broker enforces them, and the gateway's budget code imports the same constants. The broker runs from the gateway image (Current state), so one release ships both.
    - **Version preflight.** A gateway-only recreate can still pair a new gateway with an older broker. The broker therefore reports its caps and a policy version on an internal `GET /coworkspace/limits` route:
      - The route is `GET` only and accepts no body. It uses the same token check as the `/coworkspace/volume` control route ([docker-broker.ts L593](../../services/co-workspace/src/docker-broker.ts#L593)). The broker answers it itself and never proxies it to Docker.
      - Turn containers must not be on the `dockerapi` network ([isolation compose L77-79](../../services/co-workspace/docker/docker-compose.isolation.yml#L77)). A negative test shows the route is unreachable from inside a turn container.
      - The gateway reads the route at boot and again before an injecting turn when its cached answer is older than 60 seconds. The cache is per gateway process.
      - An injecting turn runs only on a fresh, matching answer. A mismatch, or no answer when the cache is stale, refuses it with a typed `503 broker_policy_mismatch`. A stale cached answer never authorizes an injecting turn. Turns that inject nothing still run.
    - A turn whose effective set exceeds either budget is refused with a typed `409 variables_too_large`. It is never truncated silently.

### 4. Isolation mode rule

| Isolation | Plain variables | Secret variables |
|---|---|---|
| `docker` | Injected | Injected |
| `process` | Injected only when `CO_WORKSPACE_VARS_PROCESS_ACK=1` is set. Without the flag, boot refuses a configured ring, and without a ring the store is off | Never stored. Writes are refused with `409 secrets_require_docker`, and boot refuses while any secret row exists (below). The UI shows "secrets require docker isolation" |
| Attach tenants | Already docker-only ([chat.ts L33](../../services/co-workspace/src/chat.ts#L33)); same as `docker` | Refused with `409 secrets_unsupported_for_attach` until scrub and purge paths for attach tenants are defined (below) |

**Attach tenants and secrets (owner decision, 2026-12-19).** The transcript scrub (§3, item 10) and the transcript purge (§5) cover one team's runtime homes under one chat lock. An attach turn reaches more than that. It mounts the per-session scratch as its project dir and the hub ticket queue, which every session on the hub shares ([attach.ts L75-76](../../services/co-workspace/src/attach.ts#L75), [L121-130](../../services/co-workspace/src/attach.ts#L121); [chat.ts L273-276](../../services/co-workspace/src/chat.ts#L273)). It also serializes on the hub-wide `attach-hub:<hub>` lock (Current state). Until scrub and purge paths for attach tenants are defined, attach tenants never receive secrets, and plain variables still inject:

- **Turns.** A turn on an attach tenant whose filtered effective set (§1) still selects a secret row is refused with `409 secrets_unsupported_for_attach` before the child starts. The secret is never dropped silently. A turn whose filtered set is plain-only injects as usual.
- **Writes.** A team-scope secret write on an attach tenant returns `409 secrets_unsupported_for_attach`. So does any secret write whose `injectFor` contains `attach`, in every scope.
- **Defaults.** `attach` is not in a secret row's default `inject_for` (§1). A platform secret therefore never reaches attach-key turns.
- **Extending to attach later** requires three decisions in an addendum: where an attach session's runtime state lives, so the scrub and purge can name it; whether attach sessions on one hub share that location; and how the purge takes or checks the `attach-hub:<hub>` lock in the same synchronous step as the team lock (§5).

**Keyring under process isolation.** In process mode with a ring configured, boot runs two checks:

1. Without `CO_WORKSPACE_VARS_PROCESS_ACK=1`, boot is refused.
2. With the flag, boot is still refused while any row has `kind = secret`, sealed rows included. The check reads the `kind` column, so it needs no decryption. The message tells the operator to boot once under Docker isolation and delete or purge the secret rows first.

When both checks pass, boot logs a warning and records `variables.process_ack` in the audit log. It also adds every KEK version present in the ring, not only the active one, to `variable_meta.process_exposed_versions`. Back under Docker isolation, a secret write is refused with `409 kek_rotation_required` while the active version is in that list. The operator adds a new version and rewraps (§7) before the first secret is stored.

**Choice and reasoning.** The alternative was a separate KEK for secrets that is never loaded in process mode. It was rejected for two reasons. First, "never loaded" is not enough on its own: process mode would still require removing the ring file from the gateway container, which is the same operator action as purging secret rows. Second, two rings double the escrow and rotation burden. With one ring, no secret row exists while process mode runs, and no secret is ever encrypted under a version that was present during process mode. The process-mode boundary itself is documented in [data-handling.md §2](../../services/co-workspace/docs/data-handling.md#2-who-can-read-what), and no storage control in this design changes it. Refusing secret writes is clearer than accepting values that are then silently left out.

### 5. UI and API

**Team settings, Variables tab.**

- **List.** Name, kind, effective value with a source badge (`platform`, `team` or `personal`) and an "overrides" link to the shadowed row, optional description, last modifier and time, and "last injected" with a "used in last turn" marker. Search and filter by name, kind and source. Each row has a copy-name action.
- **Secret wording.** "This secret is available to the agent in every turn on this team. It cannot be viewed in the UI or API after saving." Secret inputs are write-only. After saving, they show "set" and a replace action.
- **Create.** A "sensitive" toggle shows why a name was classified as secret, for example "name contains TOKEN", and lets the writer override it. Values under 8 bytes show the redaction warning (§2).
- **Paste and import.** Pasting a whole `.env` into the name field, or uploading a file, opens a dry-run diff with four groups: added, changed, unchanged and rejected (with the reason). Secrets never show "unchanged" or "changed", only "replace", because the server never compares secret values. Nothing is stored until the user confirms. Import rules:
  - Import never changes the kind of an existing row. A name that matches the secret pattern but exists as a plain row is rejected with reason `kind_change_requires_edit`. The user changes the kind through the single-row editor.
  - Dry-run responses and rejection reasons carry names, line numbers and reason codes only. They never echo a submitted value, plain or secret.
  - The dry run returns each affected row's current `version`. The confirm request carries that `expectedVersion` per row. If any row changed in between, the whole import returns `409` and nothing is stored.
- **History.** A metadata-only timeline per row: actor, action, version and time, from the audit log. Rollback is offered for plain values only. A rollback decrypts the history entry, then encrypts it under a fresh DEK and the associated data of the new `version`. It never copies old ciphertext. Deleting a row or changing it to secret purges its history (§2).
- **Banners.** An isolation-mode banner states whether secrets are available. The empty state explains what is safe to store: low-privilege, scoped and revocable credentials.
- **Export.** Emits plain values, and emits secrets as `# NAME=<secret, not exported>` lines.

**`.env` parsing** (import and paste):

- Accepted line form: `NAME=value`, with an optional `export ` prefix. A full line starting with `#` is a comment. Blank lines are skipped.
- Single-quoted values are literal. Double-quoted values accept `\n`, `\"` and `\\`, and may span lines, so a multi-line PEM block is one value. Unquoted values are trimmed, and an inline comment starts at ` #`.
- `${VAR}` and `$VAR` are never expanded. They stay literal.
- A name that appears twice in one input rejects the import and names both line numbers. There is no last-wins rule.
- CRLF is normalized, a leading BOM is stripped, and a line without `=` is rejected with its line number.

**Endpoints** (session-authenticated only; bearer and attach keys cannot manage variables):

| Method and path | Rule |
|---|---|
| `GET /tenants/:id/variables` | `requireTenantAccess`. Returns metadata for all rows and values for plain rows only. Administrators get plain values on shared teams and attach tenants. On a personal team reached only through the admin bypass, they get metadata only (§1) |
| `PUT /tenants/:id/variables/:name` | Writer check (§1), else `403`. The body holds `kind`, `value`, `expectedVersion` (0 to create), and optional `description` and `injectFor`. A version mismatch returns `409`. A secret under process isolation returns `409 secrets_require_docker`. A secret on an attach tenant, or a secret whose `injectFor` contains `attach`, returns `409 secrets_unsupported_for_attach` (§4) |
| `DELETE /tenants/:id/variables/:name?version=n` | Writer check and version match |
| `POST /tenants/:id/variables/import` | Writer check. `dryRun` defaults to true. The confirm carries per-row `expectedVersion` from the dry run. Applies atomically, all or nothing |
| `GET /tenants/:id/variables/export` | Plain values only |
| `POST /tenants/:id/variables/stop-turns` | Writer check, else `403`. Kills the team's single active turn through `state.activeProcs`, the same handle as `POST /tenants/:id/cancel`. For Docker turns the handle also kills the container. Returns `{ stopped: false }` when no turn is active |
| `GET/PUT/DELETE /admin/variables/platform[/:name]` | Administrators only, plus `requireAdminReauth` on writes |
| `GET /admin/variables?tenant=` | Administrators only. Names and metadata only, never values of either kind |
| `GET /admin/variables/status` | Administrators only. Sealed-row counts per KEK version, split into `missing_version` and `auth_failed` (§7). Also lists the scrub-sealed teams (§3, item 10) with tenant id, runtime and `sealed_at` |
| `POST /admin/variables/purge-sealed` | Administrators only, plus `requireAdminReauth` |
| `POST /admin/variables/transcript-purge?tenant=` | Administrators only, plus `requireAdminReauth`. Destroys a scrub-sealed team's runtime session stores and clears its markers. Rules below |

**Transcript purge.** The purge permanently destroys the team's runtime conversation memory and resume state. The agent forgets every earlier conversation on that team, and no undo exists. The UI therefore requires typed confirmation: the administrator types the team's tenant id before the request is sent.

- **Precondition.** The team must be scrub-sealed (§3, item 10). Otherwise the purge returns `409 not_scrub_sealed` and deletes nothing.
- **Held, defined.** Entry presence in `state.chatLocks` is not the test, because the map holds a promise chain (Current state). The gateway keeps a new per-team counter, `state.chatPending`. `runChat` increments it in the same synchronous step that chains the turn onto the team's lock, and decrements it when that turn settles, whether it succeeds, fails or returns early. The team's lock is held while its counter is above 0. That covers a turn that is queued but not yet started, which has no `state.activeProcs` entry.
- **Active turns.** The purge never waits behind a turn. If the counter is above 0, or `state.activeProcs` has an entry for the team, it returns `409 turn_active` and deletes nothing. The administrator can stop the turn with `POST /tenants/:id/cancel` and retry.
- **Lock handoff.** The check and the handoff happen in one synchronous step, with no `await` between them: the purge reads the counter, increments it and sets its own promise as the team's tail in `state.chatLocks`. A turn requested during the purge chains behind it and starts only after the purge settles. A second purge sees the counter above 0 and gets `409 turn_active`. The purge holds the lock until it finishes or fails, then decrements the counter.
- **Audit first.** The purge is an evidence-destroying action. It writes the `variables.transcript_purge` audit row before it deletes anything. That row records intent: `files=<n>` counts the paths that exist when the purge starts. If the audit write fails, nothing is deleted.
- **Exact paths.** For each runtime home that exists for the team, the purge deletes only the store paths that the §3, item 10 table names for that runtime: the three Hermes `state.db` files, and each listed claude or codex file or directory. Paths marked "to be verified in stage 4" join the list only after that verification, as do paths that the stage-4 sentinel scan adds.
- **Resume state.** After the intent audit row and before the first deletion, the purge clears the team record's `conversationId` ([chat.ts L313](../../services/co-workspace/src/chat.ts#L313)). The next claude or codex turn then starts a new session instead of resuming a deleted one, even after a partial failure. Clearing `conversationId` also invalidates any resume handle that a spoke client keeps on its side. Hermes turns continue a named thread with `--create-if-missing` ([hermes.ts L123-125](../../services/co-workspace/src/hermes.ts#L123)) and start fresh on their own.
- **Not touched.** The purge does not touch `turns.db`, project files, audit rows, variables, `config.yaml`, any other file in the runtime homes, or any attach session. It never takes or waits on an `attach-hub:` lock, because attach tenants hold no secrets (§4).
- **Completion.** After every deletion succeeds, the purge clears every `variable_scrub_pending` row of the team, which unseals it, and audits `variables.transcript_purge.done` with the count of deleted files.
- **Partial failure.** If a deletion fails, the purge stops, keeps the markers, so the team stays sealed, and audits `variables.transcript_purge.failed` with the count of files deleted so far. A retry is allowed. It deletes the paths that remain.
- **Volume mode.** The purge runs through the broker operation described in §3, item 10, with the same path list.

**Limits:**

- Value: at most 4 KB of UTF-8, with no NUL byte.
- Count: at most 100 rows per scope instance.
- Names: as in §3.
- Sizes: secret sizes are reported only as buckets (`< 256 B`, `< 1 KB`, `≤ 4 KB`), to administrators too. The exact `value_bytes` stays server-side.

**Request controls:**

- CSRF is required on every mutating variables route for cookie callers, including `stop-turns`, `purge-sealed` and `transcript-purge`, whatever `CO_WORKSPACE_CSRF_REQUIRED` says.
- `RateLimiter` buckets per principal: 30 writes per minute, 5 imports per minute, 10 `stop-turns` calls per minute and 3 `transcript-purge` calls per 10 minutes.
- The tenant id comes from the server-resolved record, never from the body.

**Audit.** The actor is the principal, the target is `<scope>:<scope_id>`, and the detail carries names and counts only. Values are never audited, and masked fragments are never audited either.

| Event | When | Detail |
|---|---|---|
| `variable.create`, `variable.replace`, `variable.delete`, `variable.import`, `variable.export`, `variable.kind.change` | Each change | `name=<NAME> version=<n>` |
| `variable.write.refused` | A refused write | `name=<NAME> reason=<reserved\|format\|size\|count\|secrets_require_docker\|secrets_unsupported_for_attach\|kek_rotation_required\|kind_change_requires_edit\|forbidden>` |
| `variable.stop_turns` | A `stop-turns` call | `stopped=<true\|false>` |
| `variable.decrypt.failed` | A row fails to decrypt at turn start or read | `name=<NAME> reason=<missing_version\|auth_failed>` |
| `variables.scrub.failed` | A transcript scrub fails, or boot seals a team with a pending marker (§3) | `runtime=<name> reason=<scrub_error\|snapshot_lost>` |
| `variables.checkpoint.busy` | A checkpoint is still busy after its retries (§2) | `db=<registry\|runtime>` |
| `variables.transcript_purge` | An administrator purges a scrub-sealed team's session stores. Written before any file is deleted, as the intent row | `tenant=<id> runtime=<name,...> files=<n>`. The actor is the administrator. `runtime` names each runtime home the purge touches. `files` counts the paths that exist when the purge starts, which is intent, not a result |
| `variables.transcript_purge.done`, `variables.transcript_purge.failed` | The purge finishes, or stops on a failed deletion (§5) | `tenant=<id> deleted=<n>`, plus `reason=<code>` on failure. `deleted` counts the paths actually deleted |
| `variable.admin.read` | An administrator metadata read | Follows the UI design's read-audit rule |
| `variable.inject` | Each turn that injects, at turn start | `turn_id=<id> caller=<kind> names=<A,B,...>`. `turn_id` is the random id from §1, so the row is written before `seq` exists. A list longer than the 500-character detail limit continues in further rows |
| `variables.flag` | Boot, when the flag differs from the last recorded value | `from=<mode> to=<mode>` |
| `variables.keyring.load` | Boot | `active=<v> versions=<list> rows=<v:n,...>` |
| `variables.process_ack` | Boot with the process-mode acknowledgement | None |
| `variables.rewrap.start`, `variables.rewrap.finish` | KEK rewrap | `from=<v> to=<v> remaining=<n>` |
| `variables.purge_sealed` | Purge of undecryptable rows | `count=<n>` |
| `variable.purge` | Team or user removal | `count=<n>` |

The console follows the admin-only Atlas and console decision. It shows variable names, kinds, scopes, size buckets and modifiers across teams, and never values. Non-admins never receive console routes.

### 6. Operator configuration hardening

- **Boot-check.** Extend `validateBootRequirements` (still a pure function with injected env and fs) to check:
  - Variables required by the selected mode, for example the data dir host path for docker isolation and the broker token for volume mode.
  - Value formats: https URLs, provider names and numeric caps. Each provider key value is at most 4 KiB, which bounds the `Env` invariant (§3).
  - File permissions: the ring file, the key file and `turn-config.json` must not be group or world readable and must be owned by the gateway uid.
  - Ring placement: refuse a ring path under the data dir, because backups would then contain it.
  - Ring content (fails boot): exactly one `install=` line, exactly one `active=` line, the active version present, every key line exactly 32 bytes (§2), and the active version's key-check value matching. A ring with no usable active version therefore never boots, so writes always have a key.
  - Ring coverage (degrades, never fails boot): a non-active version that is missing or fails its key check seals only the rows under it (§7).
  - Flag and ring: `CO_WORKSPACE_VARIABLES=store` or `inject` without a ring fails boot.
  - Process mode with a ring: refuse without `CO_WORKSPACE_VARS_PROCESS_ACK=1`, and refuse with it while any secret row exists (§4).

  Messages name variables and files, never values.
- **Host preflight.** `rebuild.sh` checks the mode of `docker/.env`, because the gateway container cannot see that file.
- **Master key.** Use a Docker secret file, `CO_WORKSPACE_VARS_KEYRING_FILE` (default `/run/secrets/co_workspace_keyring`), in the format of §2. The fallback is `CO_WORKSPACE_VARS_KEYRING`, which carries the same content in env and causes a boot warning, because env is visible to process and container inspection.
- **Crash output.** Core dumps are disabled for the gateway and turn containers.
- **Documentation.** Classify every operator variable in `.env.sample` and the runbook:

| Class | Examples | Apply with |
|---|---|---|
| Hot reload | Key file entries, `turn-config.json` fields, store variables | `POST /admin/reload`, `PUT /admin/turn-config`, next turn |
| Restart | Ring file content | Gateway restart |
| Recreate | Every `docker/.env` value (`CO_WORKSPACE_LLM_API_KEY`, `GOOGLE_CLIENT_*`, broker token, isolation mode, attach pool, variables flag) | `docker compose up -d` |
| Rebuild | `HERMES_TAG`, a required build argument pinned to a tag or digest (§3, item 10) | `./rebuild.sh --runtime`, which runs the SQLite version gate before any container is recreated |

### 7. Rotation and recovery

- **KEK rotation.** Add a new version line, set `active=` to it and restart. Then run an idempotent, resumable rewrap. It re-wraps DEKs only (`wrapped_dek`, `wrap_nonce`, `kek_version`), leaves ciphertext untouched and reports a remaining count per version. It never increments `version`, because `version` is bound into the value's associated data. Each row update is a compare-and-set, `UPDATE … WHERE id = ? AND version = ? AND kek_version = ?`, so a concurrent replace wins and the rewrap skips that row. History rows rewrap the same way. Remove the old version once its count is zero. Boot reports row counts per version, never key material.
- **DEK rotation.** Implicit: every replace creates a new DEK.
- **Credential rotation.** The owner replaces the value. Provider-side revocation stays the owner's act, as in [runbook §6](../../services/co-workspace/docs/operator-runbook.md#6-credentials-and-rotation).
- **Sealed rows.** Sealing is per row, not global, and has two causes counted separately:
  - `missing_version`: the row's KEK version is absent from the ring or fails its key check. Known at boot.
  - `auth_failed`: AES-GCM authentication fails on the wrap or the value, which indicates tampering or a copied row. Found at decryption, and audited as `variable.decrypt.failed`.
  - `/health` is unauthenticated, so it reports only `variables: ok`, `degraded` or `sealed`, with no counts and no tenant ids. A scrub-sealed team (§3, item 10) also makes it `degraded`. Counts per version and cause, and the list of scrub-sealed teams, are on `GET /admin/variables/status` (§5).
  - A sealed row refuses a turn with `503 variables_sealed` only when it would actually be injected. Rows excluded by `inject_for`, secret rows in process mode and every row while the flag is `store` do not refuse the turn. A refused turn never runs without those variables. Turns of other teams keep working.
  - Replacing a sealed row writes under the active version, which boot guarantees is loaded (§6). An owner can therefore recover by re-entering the value.
- **Install mismatch.** If the ring's `install=` line differs from `variable_meta.install_id`, every row is sealed as `missing_version` and every write returns `503 variables_sealed`. Turns that inject nothing keep working. The operator either supplies the matching ring or runs `purge-sealed`, which deletes all rows, adopts the ring's install id and resets `process_exposed_versions`, because those versions belong to the old ring.
- **Backup and restore.** Backups contain ciphertext and wrapped DEKs only. The operator stores the ring separately, with an offline escrow copy. A restore without the matching ring boots with every row sealed.
- **Master key loss.** Values are unrecoverable by design. An audited, administrator-only `purge-sealed` action with `requireAdminReauth` deletes sealed rows, and owners re-enter their values.
- **Team removal.** `deleteTenantData` ([lifecycle.ts L480](../../services/co-workspace/src/lifecycle.ts#L480)) deletes the team's variable rows and its `variable_scrub_pending` rows before the registry row, and audits `variable.purge`. The runtime homes go with the tenant folder in the same call, so a scrub-sealed team needs no separate purge. User deletion purges that user's personal rows. Rows are hard-deleted, with no soft delete. Backups keep ciphertext until the backup retention policy ages them out, the same gap as other deleted data ([data-handling.md §3](../../services/co-workspace/docs/data-handling.md#3-retention)).

### 8. Migration and rollout

- **Flag.** `CO_WORKSPACE_VARIABLES=off|store|inject`, default `off`.
  - `store` enables the API and UI, and turns record the names they would inject.
  - `inject` enables delivery.
  - Rollback means setting the flag to `off`. Injection stops at the next turn, running turns keep their snapshot (§3), and the data stays.
- **Schema one release early.** Migration v6 only adds tables. It ships one release before the store API, dormant behind `off` (stage 2, §10). The downgrade guard ([migrations.ts L343-348](../../services/co-workspace/src/migrations.ts#L343)) makes an older binary refuse a v6 registry. Shipping the schema first means a binary rollback by one release (N-1) still opens the registry. A rollback below the schema release follows the pre-migration backup rule in [runbook §5.2](../../services/co-workspace/docs/operator-runbook.md#52-data-rollback).
- **Default deployment.** The default compose layout sets `CO_WORKSPACE_ISOLATION=process` ([compose L74](../../services/co-workspace/docker/docker-compose.yml#L74), [.env.sample L104](../../services/co-workspace/docker/.env.sample#L104)). Secrets are therefore unavailable by default, which matches the Docker-only rule (§4). Docker isolation is an opt-in overlay (`docker-compose.isolation.yml`), and volume mode is a further opt-in overlay on top of it (`docker-compose.volume.yml`). `409 secrets_require_scrub_access` (§3, item 10) therefore affects only volume-mode opt-ins. The runbook states the same three layers.
- **Backwards compatibility.** `docker/.env`, the key file, `turn-config.json` and the attach pool keep their current behaviour unless an operator opts in.
- **Optional migrations:**
  - The `turn-config.json` `apiKey` moves to a reserved platform-managed secret. `PUT /admin/turn-config` then writes the key to the store and leaves only non-secret fields in the file.
  - The per-row attach keys move to a reserved team-managed secret, and the old record field is cleared after a verified read-back.
  - Both are one-shot, audited and resumable, and skipped while the ring is absent.
- **Hermes `config.yaml`.** Hermes already receives the provider key in env ([hermes.ts L317](../../services/co-workspace/src/hermes.ts#L317)). A follow-up keeps the key out of the generated `config.yaml` once Hermes vendor documentation confirms that Hermes resolves it from env. Until then the current config generation stays unchanged.

### 9. Threat model

| Threat | Mitigation |
|---|---|
| Cross-team or cross-installation read | Queries key on the server-resolved tenant id. The associated data binds the install id, the random row id, scope, name and kind. The admin console carries metadata only. Negative tests cover cross-team, cross-scope and cross-installation reads |
| A shared-team member starts a turn that uses values an administrator wrote, and has the agent reveal them | Accepted by the trust rule (§1): a team's secrets are as private as its set of turn starters. Shared-team writes stay administrator-only, so administrators decide what members can use. `inject_for` can exclude caller kinds. Each turn audits the injected names, the caller kind and the acting principal |
| A bearer-key or attach-key holder starts turns on a team and reads its secrets | Same trust rule. `inject_for` set to `session` keeps a secret out of automation turns. Key holders already pass `requireTenantAccess`. Attach tenants receive no secrets, and no secret row can add the `attach` kind (§4) |
| Secrets reach turns outside the Docker boundary (process-mode boundary: [data-handling.md §2](../../services/co-workspace/docs/data-handling.md#2-who-can-read-what)) | Secret writes are refused under process isolation. Boot refuses a ring in process mode without the acknowledgement, and refuses with it while any secret row exists. A KEK version loaded in process mode must be rotated out before the first secret write (§4). The existing posture warning stays |
| A docker turn reads the data dir | It mounts only its own `project` and runtime home. The registry and ring are never mounted, and the broker enforces the bind set |
| Leakage through logs, chat output, runtime transcripts or crash output | Values reach only the child env. The streaming redactor and the transcript scrub run before persistence and streaming (§3). A persisted scrub marker makes the scrub survive a gateway crash, or seals the team until an administrator purges its transcripts (§3, residual risk stated there). Gateway errors name variables, never values. Audits never carry values. Core dumps are disabled |
| Values in spawn argv or the process table | Bare `-e NAME` for every store variable and every provider credential. A test asserts that no command line carries a credential value, for any runtime |
| A store value redirects the docker CLI or the network path | `DOCKER_*` and proxy names are reserved in the shared module. The merge rejects collisions (§3), and the broker rejects them again |
| Prompt injection makes the agent exfiltrate its own secrets | The agent can always use what it receives. Guidance is to store only low-privilege, scoped, revocable credentials. Redaction is a backstop. Injected names are audited per turn. Egress policy is outside this design and is follow-up work |
| Backup leakage | Backups hold ciphertext only. The ring is stored and escrowed separately. Restore without the ring is sealed |
| Privilege escalation through loader, interpreter, shell or network variables | The reserved list in §3, owned by one shared module and checked on write, at injection and in the broker, with a parity test |
| Administrator over-reach | No API returns a secret value, to administrators either. Administrators can still start turns on teams they can access and read values through the agent, so their turns are audited like any other. Administrators read plain values only on the shared teams and attach tenants they write (§1). The admin console shows metadata and size buckets only and is read-audited. Admin-bypass turns get no injection unless a writer adds `admin` to `inject_for`. Platform writes need re-authentication. Residual risk: the host operator holds the ring and is trusted |
| Stale or tampered rows | A version check on write. GCM authentication on read, where failure seals the row as `auth_failed` and refuses turns that would inject it. Associated data uses length-prefixed fields, a random row id and the install id (§2) |
| A value changes while a turn runs | The turn keeps its snapshot (§3). Writers can stop the team's active turn |

### 10. Staged implementation and acceptance

| Stage | Deliverable | Acceptance criteria and negative tests |
|---|---|---|
| 0 | ADR-0092 addendum that records the permission model and the open decisions | Decisions recorded. Design Gate passed |
| 1 | Hardening, no new feature: the streaming redaction helper, the delivery invariant, every process-mode runtime child env built by `allowlistedEnv`, boot-check extension, core dumps off, variable classification in docs | For every runtime and isolation mode, no command line carries a credential value. A test per runtime shows its process-mode child env is built by `allowlistedEnv`. Boot fails with names only on a bad mode or permission. Redaction tests pass for SSE events, `finalText`, the stderr tail and logs, including a sentinel split across two SSE chunks, a multi-line PEM sentinel inside JSON-escaped event text, and a split that falls inside a multi-byte UTF-8 character. A base64-encoded sentinel is documented as an expected leak |
| 2 | Migration v6, schema only, flag fixed at `off` | The release N binary opens and ignores a v6 registry. The previous binary refuses it, as the guard requires |
| 3 (Phase 1) | Crypto, ring, store API, audit events, flag `store`, the shared name module, the decided write permissions including personal-team owner writes | **Permissions:** a personal-team owner can write only their own personal team. The same owner gets `403` on platform and on shared-team writes. A shared-team member who is not an administrator gets `403`. A personal-team secret write under process isolation returns `409 secrets_require_docker`, and so does any secret write in process mode. A team secret write on an attach tenant, and a secret write in any scope whose `injectFor` contains `attach`, each return `409 secrets_unsupported_for_attach` and are audited as `variable.write.refused`. A new secret row gets the default `inject_for` `{session, bearer}`, and a new plain row gets `{session, bearer, attach}`. An administrator reads plain values on a shared team and an attach tenant, and metadata only on a personal team reached through the bypass. **Boot:** process mode with a ring and without `CO_WORKSPACE_VARS_PROCESS_ACK=1` refuses to boot. Process mode with the flag refuses to boot while a secret row exists, including a sealed one. A process-mode boot with a ring holding versions 1 and 2, active 2, records both in `process_exposed_versions`. A ring path under the data dir, a key line that does not decode to exactly 32 bytes, a missing or unknown `active=` version and flag `store` without a ring each refuse boot. **Isolation:** a read of team A's variables as a member of team B returns `403` and no data. A read across instances or data dirs fails, including a row with the same scope and name copied from another data dir. Flipping `kind` or `kek_version` by a direct database edit fails authentication. Swapping `wrapped_dek` and `wrap_nonce` between two rows fails authentication for both. A secret write whose active KEK version is in `process_exposed_versions` returns `409 kek_rotation_required`. **Names and limits:** every reserved name returns `400` on write, and the parity test shows the write path, injection path and broker agree. Over 4 KB, over 100 rows and a bad format are refused. A value under 8 bytes is stored with a warning. **Leak scan:** no response body, log, audit row, crash output, `config.yaml` or `turn-config.json` contains a secret value. The sentinel scan is a raw-byte search for the raw and JSON-escaped forms of each sentinel. It covers every file in scope, including SQLite `-wal` files and the whole database file, so free pages are searched too. Crash output means gateway and runtime stdout and stderr captured from the containers after a forced abnormal exit, both a SIGKILL of the child and an exception in the turn handler. **Other:** a stale version returns `409`. Admin console reads return metadata and size buckets only and write an audit row. Each audit event in §5 is emitted |
| 4 | Injection with flag `inject`: docker for secrets, process for plain only, attach tenants plain only, broker extension, transcript scrub and purge with the `state.chatPending` counter, budget, the `rebuild.sh` reorder (§3, item 10) | The child env holds exactly the effective set, filtered by `inject_for`. **Caller kinds:** a row with `inject_for = session` is absent from `bearer`, `attach` and `admin` turns. A tenant-loop or unmapped-source turn (`none`) injects nothing. An administrator who is a live member of the team's group gets kind `session`, and one who reaches the team only through the bypass gets `admin`. Each new turn row stores its `caller_kind` and `turn_id`, and rows written before the columns existed read `NULL`. The `variable.inject` audit row of a turn carries the same `turn_id` as its turn row. A reserved name is never injected, even if inserted directly into the DB. A store-provided `DOCKER_HOST` or proxy name is rejected by the gateway and by the broker. **Transcripts:** after the scrub, the raw-byte sentinel scan (stage 3) finds no sentinel in any argv, broker log, persisted turn or runtime home, including Hermes `state.db`, its WAL and its free pages, for hermes, claude and codex. For claude the scan includes `history.jsonl`, `file-history/`, `debug/` and `shell-snapshots/`, with a sentinel the agent wrote into a project file so that `file-history/` holds it. For codex the scan includes `history.jsonl` and `log/`. Each path marked "to be verified in stage 4" in the §3 table is either confirmed and added to the scrub and purge lists, or recorded as not holding turn content. A `MATCH` query for a sentinel token on every Hermes FTS5 table returns zero hits after the scrub. A `state.db` with a contentless FTS5 table is scrubbed by delete and re-insert, and a table the scrub cannot clean seals the team. A checkpoint held busy by an open reader is audited as `variables.checkpoint.busy` and retried, never reported as done. The antigravity runtime never receives a secret in any isolation mode. **Crash safety:** the scrub marker exists before the child starts and is gone after a successful scrub. A turn that injects only plain values writes no marker. A gateway killed between child start and scrub re-scrubs at boot when every listed row is unchanged. When a listed row was replaced or deleted, boot seals the team, injecting turns return `503 variables_scrub_failed`, and only a re-authenticated, audited transcript purge unseals it. Same-name rows do not confuse the marker: with a platform secret and a team secret both named `FOO`, at the same version number, where the team row overrides and is injected, a crash followed by a replace of the platform row still re-scrubs at boot, because the marker lists the team row's id. A replace of the team row seals the team instead. `deleteTenantData` removes the team's `variable_scrub_pending` rows. **Scrub retry:** after a forced run-time scrub failure, the team's next injecting turn request re-attempts the scrub before its child starts. A successful retry clears the marker and the turn runs. A failed retry refuses the request with `503 variables_scrub_failed`. No timer starts a retry. A boot-sealed team is not retried and is unsealed only by the purge. **Scrub status:** a scrub-sealed team is listed by `GET /admin/variables/status` with tenant id, runtime and `sealed_at`, and makes unauthenticated `/health` report `degraded` with no tenant id or count. **Transcript purge:** the purge is refused without re-authentication, refused for a cookie call without a CSRF token, refused for a non-administrator, and refused with `409 not_scrub_sealed` for a team that is not scrub-sealed. With a running turn it returns `409 turn_active` and deletes nothing. It also returns `409 turn_active` while a turn is queued but not yet started, with the team's counter above 0 and no `state.activeProcs` entry. A turn requested while the purge runs starts only after the purge settles, with `conversationId` cleared. A second concurrent purge returns `409 turn_active`. `state.chatPending` returns to 0 after a turn succeeds, fails or returns early, and after a purge finishes or fails. A successful purge deletes only the store paths that the §3 table lists for each existing runtime home, clears `conversationId` and the team's markers, and leaves `turns.db`, project files, audit rows, variables and every other home file byte-identical. The intent row `variables.transcript_purge` exists before the first deletion, a failed audit write deletes nothing, and a completed purge adds a `variables.transcript_purge.done` row with the deleted count. A deletion failure injected after k files keeps the markers, leaves the team sealed, writes `variables.transcript_purge.failed` with `deleted=k`, and a retry deletes the rest and writes the `done` row. With attach sessions active on a hub, purging a non-attach team takes and waits on no `attach-hub:` lock and leaves every attach session's runtime home, scratch and the hub ticket queue byte-identical. The rate limit returns `429`. **Attach tenants:** an attach turn whose filtered set selects a secret row, for example a platform secret with `admin` added to `inject_for` on an administrator turn, is refused with `409 secrets_unsupported_for_attach`, before the child starts and without a scrub marker. An attach turn with only plain variables injects them, and a platform secret with the default `inject_for` is absent from attach-key turns without refusing them. **SQLite version gate:** inside the built gateway and runtime images, built with a pinned `HERMES_TAG`, the gate records `sqlite_version()` from Bun and from the Hermes Python runtime and passes the Hermes scrub test. A build with `HERMES_TAG` unset or `latest` fails. The reordered `rebuild.sh` runs the gate after both image builds and before `docker compose up -d`, and a failing gate leaves the running containers unchanged, with and without `--runtime`. **Volume mode:** an injecting turn is refused with `409 secrets_require_scrub_access` until the broker scrub and purge operations pass these tests in volume mode. **Limits route:** `GET /coworkspace/limits` rejects other methods, a body and a missing or wrong token, and is never forwarded to Docker. It is unreachable from inside a turn container. With a stale cache and no broker answer, an injecting turn is refused. **Process mode:** no secret is ever injected, and plain variables are injected only when `CO_WORKSPACE_VARS_PROCESS_ACK=1` is set. **Budget:** a maximum-size `Cmd` plus a maximum-size variable set passes the real broker. A variable set that fills the `Env` budget, with maximum fixed and provider pairs, passes the broker's `Env` total check. One more character returns `409` from the gateway before any broker call. A broker reporting a different cap or policy version refuses injecting turns with `503 broker_policy_mismatch`. **Sealed:** a sealed row excluded by `inject_for` does not refuse the turn. **Stop-turns:** a delete during a running turn does not change that turn, and stop-turns ends it. For a Docker turn, the container is gone afterwards. A non-writer gets `403`, a cookie call without a CSRF token is refused, the rate limit returns `429`, and `variable.stop_turns` is audited |
| 5 | UI tab, paste and import, export, history | Secret fields never render a value. A dry-run import stores nothing and shows added, changed, unchanged, rejected and replace correctly. The parser handles quotes, multi-line PEM, `export `, duplicates and literal `${VAR}`. An import that would turn an existing plain row into a secret rejects that row with `kind_change_requires_edit`. No dry-run response or rejection reason contains a submitted value. A row changed between dry run and confirm makes the confirm return `409` and store nothing. **History:** changing a row to secret, or deleting it, leaves no history rows. A rollback writes ciphertext that differs from the history entry and authenticates only under the new `version`. A history ciphertext swapped into the live row, or into another history slot, fails authentication. The export contains no secret value. **Accessibility:** the Variables tab meets WCAG 2.1 AA: an axe-core scan reports zero violations, and a manual keyboard and screen-reader checklist passes |
| 6 | Rotation, sealed rows, purge-sealed, optional provider and attach key migration | After a KEK rewrap, every row decrypts, no row's `version` changed, and the old-version count is 0. A concurrent replace during rewrap wins. A restore from backup without the matching ring seals rows, refuses affected turns with `503` and never decrypts, while teams without variables keep working. A tampered ciphertext counts as `auth_failed`, separately from `missing_version`. Unauthenticated `/health` shows the status only, with no counts. Purge-sealed without re-authentication is refused, and with it is audited. After an install-id mismatch, purge-sealed leaves `process_exposed_versions` empty. The attach key migration round-trips, then the old record field is cleared |
| 7 | Personal scope (later phase) | Precedence tests pass. A personal secret of one member is never injected into another member's turn on a shared team |

## Open decisions

The permission model in §1 is decided and is no longer open.

| Decision | Recommended default | Why |
|---|---|---|
| Personal variables | Defer. When added, apply them only to the acting principal's turns and warn that shared project files are visible to members | The agent can write any value it receives into shared files |
| Master key location | Docker secret file, with an env fallback that warns | The file stays outside env inspection and outside the data dir, and so outside backups |
| Secrets under process isolation | Refused, with `409 secrets_require_docker`. Plain variables only, behind `CO_WORKSPACE_VARS_PROCESS_ACK=1`, and boot refuses while any secret row exists (§4) | Only Docker isolation gives a turn its own container boundary ([data-handling.md §2](../../services/co-workspace/docs/data-handling.md#2-who-can-read-what)) |
| Secrets under volume mode (new policy, owner-confirmed 2026-12-21; DEC-20261221-01) | Injecting turns are refused with `409 secrets_require_scrub_access` until the broker gains path-limited scrub and purge operations. Plain-only turns still run (§3, item 10) | The scrub and the purge must run where the files are, and the gateway does not mount the tenant data volume in volume mode. Volume mode is an opt-in overlay, so the default layout is unaffected (§8) |
| Team-provided provider key | Out of scope. Provider names stay reserved; a later managed field may add it | Provider keys drive quota, the `config.yaml` stamp and runtime protocol checks ([config.ts L479](../../services/co-workspace/src/config.ts#L479)) |

## Platform impact

| Platform | Impact | Files |
|---|---|---|
| Claude Code | None. No agent, skill, command or hook changes | none |
| Antigravity (GEMINI.md) | None. The change is confined to `services/co-workspace`, outside the agent wiring surface | none |
| `templates/common` | None. `services/` is L0-only and never propagated to templates | none |
