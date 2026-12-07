# co-workspace operational readiness - design

- **Date**: 2026-12-08
- **Status**: implemented
- **Source**: `bun scripts/validate-variant-readiness.ts --workspace-service` reported
  NOT-READY for `services/co-workspace` (7 of 8 criteria failed: W2-W8).
- **Related**: ADR-0092 and its addenda, ADR-0074 (design gate), ADR-0078 (LLM work
  routing), ADR-0110 (private reporting), design
  `docs/designs/2026-12-07-stable-operational-readiness-design.md` (Scope C defines W1-W8),
  `docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md` (migration runner),
  `docs/designs/2026-11-09-gw-admin-console-round2-plan.md` (v4 one-way step and the
  `data.bak-<ts>` pre-migration rule),
  `docs/designs/2026-11-09-gw-shared-teams-design.md` (registry v5).

## Problem

`services/co-workspace` (ADR-0092) is a deployed, multi-user service with persistent
SQLite stores, a Docker deployment, an admin console, and one-way schema migrations. Its
operational knowledge was spread across the README, seventeen ADR addenda, and several
design docs. No single page said how to roll back, how to back up and restore, how to read
logs, what data the stores hold, or how a signed-in user is supposed to use the app.

The new workspace-service readiness evaluator (W1-W8) measured that gap: 7 FAILs
(W2 no rollback doc, W3 no backup retention or restore test, W4 no user guide, W5 no
runbook, W6 no documented log access, W7 no retention or deletion policy, W8 no documented
store upgrade path). The service is otherwise sound; the gap was documentation and one
missing operational record (a restore test).

## Decision

Close the seven FAILs with six service-owned documents plus a README index, and record the
set here. Three rules govern the content:

1. **Only real operations.** Every command in the documents must exist in this repository.
   No invented backup job, no imaginary rollback endpoint, no log rotation that the compose
   files do not configure.
2. **Gaps are labelled as gaps.** Where the service has no automation (backup job, pending
   row sweep, log rotation), the document states the manual procedure that exists, calls the
   missing control a gap, and files a ticket for the automation.
3. **One page per question.** Auth was recoverable only by reading ten addenda; it now has
   one page. Backup, migration, and data handling each have one page, cross-linked rather
   than duplicated.

### Artifact set

| Artifact | Answers |
|---|---|
| `services/co-workspace/docs/operator-runbook.md` | How do I start, stop, deploy, upgrade, roll back, rotate credentials, read logs, and escalate? What is known to be limited? |
| `services/co-workspace/docs/backup-restore.md` | What is persistent, how do I back it up consistently, what is the retention policy, how do I restore, and when was a restore last proven? |
| `services/co-workspace/docs/migrations.md` | What are users.db v1-v4 and registry.db v5, which steps are one-way, what does the downgrade guard refuse, and how do I recover? |
| `services/co-workspace/docs/data-handling.md` | What personal and customer data do the stores hold, how long is it kept, who can read it, and how is it deleted? |
| `services/co-workspace/docs/auth.md` | How is a caller authenticated, what does the Google SSO flow require, how does linking work, and how does each failure present? |
| `services/co-workspace/docs/user-guide.md` + `user-guide_ko.md` | How does a non-developer sign in, create a team, chat, manage the account, and recover from common errors? |
| `services/co-workspace/README.md` | An "Operational readiness" index linking the set, plus corrected session-TTL and PII statements |

The Korean twin follows the delivered-doc convention of `templates/*/docs/` (`lang: ko`,
`lang_reason: source-material`, `translated_from_hash`).

### Store facts the documents pin down

- The stores are `data/tenants/{users,registry,audit,turns}.db`, not `data/*.db`. The task
  brief used the shorter form; the documents state the real paths because an operator
  copying the wrong path would back up nothing.
- `users.db` head is 4 (`MIGRATION_HEAD`), `registry.db` head is 5
  (`REGISTRY_MIGRATION_HEAD`). v4 and v5 are one-way; recovery is the pre-migration
  `data.bak-<ts>` copy.
- A backup contains credentials: each team's `hermes-home/config.yaml`, `<data>/turn-config.json`
  (mode 0600), and attached teams' per-session provider keys in the registry row. The
  documents say so, because a backup handled as ordinary data is a credential leak.
- WAL mode means a filesystem copy of a running gateway can be torn. The documented
  procedure stops the stack before `cp -a`, which is also the migration rule.
- Sessions are 24 h absolute / 4 h idle by default; the README previously said 7 days.
  Corrected.
- Abandoned `pending_verifications` rows keep a raw email and are not swept. Recorded as a
  retention gap with a filed ticket rather than restated as a 24 h guarantee.

### Restore test as a design deliverable

W3 requires a recorded restore test with a date. A document that claims a restore works is
not evidence, so the session ran one: a copy of the pre-migration snapshot
`data.bak-20261111-070547-pre-v4v5` was restored into a temporary directory outside the
repository and outside the live data dir, every store passed `PRAGMA integrity_check`, the
real migration runner upgraded users.db v3 to head 4 and registry.db v0 to head 5 with all
rows preserved (users 3, tenants 2, turns 12, audit 147), and the downgrade guard refused a
forced above-head version. The outcome is recorded in `backup-restore.md` section 7. Live
data was never written.

## Alternatives considered

| Option | Pro | Con | Decision |
|---|---|---|---|
| Fold everything into the README | one file | README is already 500+ lines and mostly developer-facing; a non-developer guide cannot live inside it | rejected |
| One "operations.md" for all W2-W8 | few files | the restore test, the auth contract and the user guide serve different readers and different gate criteria; one file would be skipped by each audience | rejected |
| Describe a proposed automated backup job as if it existed | passes W3 by wording | false control; an operator would rely on a job that does not run | rejected - gap + manual procedure + ticket |
| Change the service code to add a sweep or a backup job | removes the gaps | out of scope for a documentation readiness pass; needs its own design and tests | deferred to tickets |

## Platform impact

| Platform | Impact | Files |
|---|---|---|
| Claude Code | None | no agent, skill, command or hook changed |
| Antigravity (GEMINI.md) | None - the change is service documentation under `services/`, which is outside the agent wiring surface; no delivered template file changed | none |
| `templates/common` | None - `services/` is L0-only and never propagated to templates | none |

## Acceptance criteria

- [x] `bun scripts/validate-variant-readiness.ts --workspace-service` reports 8 PASS, 0 FAIL
  (before: 1 PASS, 7 FAIL).
- [x] Every command in the runbook and backup docs exists in the repo (`docker compose`,
  `./rebuild.sh`, `./build-runtime-image.sh`, `POST /admin/reload`, `PUT /admin/turn-config`,
  `POST /admin/tenant-loop/tenants/:id/upgrade`, `GET /health`, `GET /admin/audit`).
- [x] A restore test is recorded with date, steps and outcome, performed on a copy.
- [x] The auth contract is documented on one page, including state/PKCE, verified-email
  linking, env vars, and failure codes.
- [x] The user guide has a Korean twin per the delivered-doc convention.
- [x] The README links every document and carries an "Operational readiness" section.
- [x] No service code changed; live `data/` was not modified.
- [x] `bun scripts/audit.ts` and `bun scripts/typecheck.ts` pass.

## Consequences

- The service's operating knowledge is now a small, linkable set instead of seventeen
  addenda. The ADR remains the decision record; these documents are the procedure record.
- Two automation gaps remain open by design and are filed: no scheduled backup with
  retention pruning, and no sweep for abandoned pending-verification rows. W3 currently
  passes on the manual procedure plus retention policy, which is the criterion's wording;
  the automation is still the right fix.
- The workspace-service gate is report-only at the root. With the service at 0 FAIL, the
  promotion condition in the 2026-12-07 design (flip the audit `Warn` to `Fail`) is now
  reachable; that flip is a separate change to `scripts/audit.ts` and is not part of this
  pass.
- The operational documents will drift if the deployment changes. The trigger to update
  them is any change to `docker/`, `src/migrations.ts`, the store schemas, or the auth
  routes; the runbook's failure-pattern table is the first place to extend.
