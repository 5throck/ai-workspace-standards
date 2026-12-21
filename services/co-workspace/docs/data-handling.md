# Data handling - co-workspace

**Audience**: the operator who is accountable for the data the service holds. **Scope**:
which data classes the stores contain, how long each is kept, who can read it, and how to
delete it.

This document describes what the code does today. Where a retention rule exists only as an
intention (for example a row that expires logically but is never swept), it says so.

---

## 1. Data classes

All stores are SQLite files under `<data dir>/tenants/` plus the team tree under
`<data dir>/storage/`.

### 1.1 Accounts and sign-in (`users.db`)

| Table | Columns that matter for privacy | Notes |
|---|---|---|
| `users` | `login_id`, `name`, `principal`, `email_hash`, `password_hash`, `google_sub`, `role`, `created_at`, `verified_at`, `deleted_at`, `disabled_at`, `must_change_password`, `temp_password_expires` | The raw email is not stored on the account. `email_hash` is SHA-256 over the normalized address and is kept for duplicate detection. `password_hash` is an argon2 hash. A legacy `email` column exists for pre-migration rows and is nullable |
| `sessions` | `token_hash`, `user_id`, `expires_at`, `last_seen_at`, `created_at` | The raw session token lives only in the browser cookie; the store keeps its SHA-256 hash |
| `pending_verifications` | `token_hash`, `user_id`, `email`, `expires_at` | **Raw email address.** One row per outstanding signup or email change; deleted on verification, and swept after expiry by `bun run prune-verifications --apply` |
| `reset_tokens` | `token_hash`, `user_id`, `expires_at` | Hashed one-time tokens |
| `groups`, `user_groups` | group id, name, `loop_config` JSON, principal | Membership of people, by principal |
| `policies`, `policy_assignments` | policy name, description, limit JSON, group target | No personal data |
| `loop_enrollments`, `loop_operators` | group id, variant, scopes, windows, git remote, principal | Operators are identified by principal |

### 1.2 Teams (`registry.db`)

| Table | Columns | Notes |
|---|---|---|
| `tenants` | `tenant_id`, `variant`, `status`, `name`, `owner_principal`, `key`, `created_at`, `team_kind`, `owner_group`, `data` | `data` is the full tenant record as JSON: project and Hermes-home paths, usage counters, attach fields. For an attached team it also carries the per-session provider key |

The team name and the owner principal are personal data in the sense that they identify a
person's workspace. The `data` JSON can contain a credential (attached teams).

### 1.3 Conversation and audit (`turns.db`, `audit.db`)

| Table | Columns | Notes |
|---|---|---|
| `turns` | `tenant_id`, `seq`, `session_id`, `exit_code`, `final_text`, `input_tokens`, `output_tokens`, `at`, `acting_principal` | `final_text` is the assistant's final answer. It can contain anything the user or the agent wrote, including customer data. Pruned to the last 100 turns per team |
| `audit` | `at`, `actor`, `action`, `target`, `detail` | Actor principals, admin actions, sign-in success and failure. Append-only through the API. No chat text |

### 1.4 Team files and runtime homes (`storage/`)

| Path | Contents |
|---|---|
| `<principal>/<folder>/project` | The team workspace: agent-generated documents, generated assets, any client material the user put there. This is where customer data is most likely to live |
| `<principal>/<folder>/hermes-home` | Hermes state (session sqlite, `config.yaml`). `config.yaml` holds the provider key in plaintext |

### 1.5 Transient and operator files

| Path | Contents | Lifetime |
|---|---|---|
| `<data>/mail-outbox/` | Verification mails, including the raw email address | Swept when older than 24 h, at **startup only** |
| `<data>/turn-config.json` | Runtime overlay with the provider key (mode `0600`) | Until overwritten or deleted |
| `<data>/seed/shared/` | Legacy OAuth token store | Until rotated or deleted |

### 1.5a Chat attachment staging (`attachments/`)

Uploaded chat attachments are transient: each turn gets a private `attachments/turn-*`
directory, files are deleted after completion, cancellation or failure, unused uploads
expire after one hour, and stale directories are cleared at boot. Display names are
metadata; contents are never logged or copied to `turns.db`. Docker turn containers see the
turn directory read-only at `/work/attachments`.

### 1.6 What is not collected

No chat content is sent to a third party by the gateway itself. Turns call the configured
model provider, so prompts and answers leave the deployment to that provider under that
provider's terms. The stores have no request-log table and no per-request IP column; the
one place an address is written is a failed sign-in with no login ID, where the client IP
becomes the audit actor. Container and broker logs are the operator's Docker logs (see the
runbook), and they do not contain secrets by design.

---

## 2. Who can read what

| Actor | Access |
|---|---|
| Signed-in user | Own account, own teams, teams shared with a group they belong to |
| Team owner | Team files through `/tenants/:id/files/*` and `/tenants/:id/file/*` |
| Admin | All teams and users; renames users but cannot read or set an email address; can read the audit trail and the mail outbox |
| Host operator | Everything on disk, including every store and every team tree |
| Process-isolation agent turn | Everything the gateway uid can read: all stores and every principal's storage (documented risk; use docker isolation) |
| Docker-isolation agent turn | Only its own team's `project` and `hermes-home` |

Secrets are not returned by any endpoint and are not written to logs. They are on disk in
plaintext where the design requires it (team `config.yaml`, `turn-config.json`, attached
teams' registry rows).

---

## 3. Retention

| Data | Retention as implemented | Gap |
|---|---|---|
| Sessions | 24 h absolute and 4 h idle by default; an expired row is deleted when its token is presented | No background sweep, so expired rows can sit in the table until a presentation or an operator cleanup |
| Pending verification rows (signup, email change) | Logical expiry 24 h; the row is deleted when the token is verified, and expired rows are swept by `bun run prune-verifications --apply` (dry-run by default, 0 h grace by default, `CO_WORKSPACE_VERIFICATION_GRACE_HOURS` / `--grace-hours` configurable) | The sweep is an operator command, not a built-in timer — schedule it on the host so the 24 h retention claim holds |
| Reset tokens | Logical expiry; an expired row is deleted when its token is presented, and stale rows are swept by the same verification sweep | Same schedule dependency as the pending-row sweep |
| Mail outbox | Files older than 24 h are removed at startup | A process that never restarts keeps old mails |
| Turn summaries | Last 100 per team, pruned on insert | None |
| Audit trail | Unbounded, append-only | Deliberate: it is the accountability record. It holds principals but no chat text |
| Accounts | Until an admin deletes them (soft delete sets `deleted_at`) | Soft-deleted rows stay in the table and still carry the login id, name, principal and email hash |
| Teams | Until the owner or an admin deletes them; archived teams keep their files | Archive is not deletion |
| Team files | Until the team is deleted | Deleted files can survive in backups |
| Provider keys | Until rotated | Plaintext on disk by design |
| Backups | `bun run backup`: verified snapshots with daily/weekly retention pruning, see [`backup-restore.md`](backup-restore.md) | A deleted record can survive in an old backup until it ages out of the policy |

The automated retention behaviour is: the 24 h outbox sweep at boot, the 100-turn
prune, session expiry on presentation, and the operator-invoked verification/reset-token
sweep. The sweep is not scheduled by the repository; run it from the host (for example a
daily cron line) so expired rows do not accumulate.

---

## 4. Deletion path

Deletion is an admin action, or a team-owner action for the owner's own team. There is no
self-service account deletion and no end-user "erase my data" endpoint.

### 4.1 Sweep expired verification and reset rows

Expired rows are not in-flight verifications: their token is already rejected, so the row
only retains a raw email address (pending) or a hashed one-time token (reset). Sweep them
with:

```sh
cd services/co-workspace
bun run prune-verifications            # dry run: prints counts, deletes nothing
bun run prune-verifications --apply    # deletes rows with expires_at < now - grace
```

`--grace-hours N` (or `CO_WORKSPACE_VERIFICATION_GRACE_HOURS`) postpones deletion of
recently expired rows for operator support; the default is 0. Rows exactly at the cutoff
and rows still inside their TTL are never touched. The command prints counts only — never
an email address — and deletes in one transaction. Schedule the `--apply` invocation on
the host; the repository installs no timer.

Row deletion does not shred SQLite pages (see 4.5); if the medium requires physical
erasure, remove the whole store file at rest.

### 4.2 Delete one team

`DELETE /tenants/:id`, or the sidebar's team/variant delete in the web UI. The gateway
removes the registry row, the project directory, the Hermes home and the team's turn
history. This is permanent. For an attached team the call is a **detach**: gateway
artifacts and the registry row go, the hub working tree is never touched, and
`?purge=1` is refused with 409.

### 4.3 Delete a user

Admin console, users table, delete, with a disposition for the user's teams:

- `archive`: the account is soft-deleted (sessions purged, group memberships dropped) and
  the teams are marked archived; files stay on disk.
- `delete`: the account is soft-deleted and each owned team is deleted as in 4.2.
  Per-team failures are reported and do not stop the rest.

The last active admin cannot be deleted (409 `last_admin`).

### 4.4 Erasure request (a person asks for their data to be gone)

1. Delete every team the person owns with the `delete` disposition (4.3).
2. Confirm the account is soft-deleted and no team rows remain for that principal.
3. Remove the person's rows from `pending_verifications` and `reset_tokens` if any remain
   (the sweep in 4.1 covers the rest).
4. Remove any matching files left in `<data>/mail-outbox/`.
5. Prune the backups that predate the deletion, or record that a backup still holds the
   data and until when. A backup is a copy of the database; deleting a row does not change
   old copies.
6. Decide explicitly what to do with the audit rows. The trail is the accountability
   record for admin actions; do not silently rewrite it. Record the decision in the
   private incident or request record.

The database row deletion does not shred SQLite pages. On a medium where that matters,
delete the files at rest (whole-store removal) rather than rows.

### 4.5 What deletion does not do

- It does not touch a git remote the team was configured to push to.
- It does not touch container logs.
- It does not touch backups taken before the deletion.
- It does not remove the person's principal from historical audit rows.

---

## 5. Handling rules for the operator

- Treat the data dir and every backup as sensitive: they contain credentials and personal
  data.
- Never copy a store, a team directory, or a backup into the repository or a ticket.
- Never paste a login id plus a password, a session token, or a provider key into chat.
- When you attach a team to a hub checkout, know that the hub project is not copied into
  the gateway: the session mounts a per-session scratch dir and the hub's `tickets/`
  directory only. The hub's working tree is never mounted.
- On a suspected exposure, follow the severity rules in the
  [operator runbook](operator-runbook.md#9-incidents-and-escalation): contain, tell the
  owner, rotate the credential, keep detail out of tracked files.
