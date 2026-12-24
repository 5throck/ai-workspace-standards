---
lang: en
counterpart: operations-manual_ko.md
---

# Operations Manual — System Operators

> **Language**: **English** · [한국어](operations-manual_ko.md)

**Audience**: dba, sre, release-engineer, infra-automation-engineer (or their human counterparts)
**Not for**: analysts (see `business-manual.md`) or administrators (see `admin-manual.md`)

## What This Manual Covers

Batch operations, backup/recovery, incident response, and deployment/rollback — the standing operational rhythm that keeps the system running, distinct from the business process it runs.

## 1. Operating Rhythm (per meeting M7)

| Owner | Cadence | Task |
|---|---|---|
| dba | Daily | Backup-success confirmation |
| dba | Weekly | Capacity and query-performance review |
| dba | Monthly | **Recovery drill** — a backup that has never been restored is not a verified backup. First drill: one month after go-live. |
| sre | Daily | Fetch-failure triage |
| sre | Continuous | Alert pipeline — cooldown 24h per (project, trigger_type) pair, hysteresis mirrors the RAG 7-day hold |
| sre | On incident | Incident response + post-incident analysis |
| security-engineer | Weekly/Quarterly | See `docs/security/security-baseline.md` *(Stage 4)* |

## 2. Deployment & Rollback

1. Every migration is tagged **reversible or not at write time** — never inferred after the fact.
2. Backup runs immediately before any migration.
3. Health check runs immediately after.
4. Rollback is rehearsed at least once per release cycle on reversible-tagged migrations.
5. **Irreversible migrations require joint release-engineer + dba sign-off** before shipping — this is a higher bar than the default review, deliberately.

## 3. Batch Operations

Scheduled work runs at the OS level, **not** as an in-process timer — an in-process timer dies with the app, which defeats the purpose of scheduled monitoring. One OS entry per environment (a launchd LaunchAgent on macOS; the systemd and Task Scheduler variants are documented but not auto-installed) fires the scheduler tick every minute (ADR-0189). The tick reads the `schedule_job` rows (enabled flag and cron, edited on `/admin/schedule`) and starts each due job. Install and verification are in `docs/runbooks/scheduler.md`; the job list is in the [admin manual](admin-manual.md) section 6.3.

Pipeline: the `collect.*` jobs fetch external data (cache-first); the `watch.evaluate` job then runs impact detection, auto-rerun, RAG re-evaluation, and notification; `notify.deliver` and `notify.digest` send the notifications. `job_run` is the operational audit trail for this pipeline — check it first when a scheduled run appears to have not fired.

Manual alternative: `bun scripts/co-newbiz/newbiz.ts watch:run` runs one monitoring cycle by hand, outside the tick. Use it for a one-off check, not as the schedule.

### 3.1 Committee Meeting Engine (`CO_NEWBIZ_COMMITTEE_ENGINE`)

The committee pre-review engine is chosen per new session (ADR-0204). The turn-based dialogue meeting is the default since the 2026-11-21 owner decision.

| Setting | Effect on new sessions |
|---|---|
| unset or empty (default) | `turns` - turn-based dialogue meeting |
| `CO_NEWBIZ_COMMITTEE_ENGINE=turns` | Same as the default, stated explicitly |
| `CO_NEWBIZ_COMMITTEE_ENGINE=rounds` | Opt-out - the earlier round engine (one position paper per seat per round) |
| any other value | Convening is refused with an error; the value is never coerced |

- **Opt out**: set `CO_NEWBIZ_COMMITTEE_ENGINE=rounds` in the server environment (see `.env.sample`) and restart. For the CLI, pass `--engine rounds` to `scripts/co-newbiz/committee-deliberation.ts`; an explicit flag beats the environment variable.
- **Existing sessions** keep the engine stored in their session meta. Changing the variable never moves a session that is already convened, and no rows are rewritten.
- **No silent fallback**: an LLM failure stops convening. It never drops to `rounds`. Without a configured LLM provider, convening refuses with `llm_required`.
- **Rollback**: set `rounds` as above. Turn rows already written stay readable as history.

### 3.2 External data-source keys

In-app collection and the scheduled collectors read their keys (`DART_API_KEY`, `KRX_API_KEY`, `ECOS_API_KEY`, `LAW_API_OC`, `KOSIS_API_KEY`, `DATA_GO_KR_API_KEY`) from the repo-root `.env` at server start; restart the server after a change. A missing key makes the in-app collection answer `503 <source>_api_key_missing` and makes the scheduled job skip with `credential_missing`. A set key can still fail when the source has not approved the account or dataset. The per-source application steps, approval notes, and the data.go.kr dataset registry are in the [admin manual](admin-manual.md) section 6.

S1 search additionally uses a trusted source-domain registry managed in the admin console at `/admin/source-domains` (not an environment key). Migration `0223` creates the `s1_source_domain` table and seeds 101 entries; admin edits take effect on the next search without a server restart, and the registry is a hint only, never an exclusion filter. See the [admin manual](admin-manual.md) section 6.4.

### 3.3 GPU acceleration for the Monte Carlo engine (`CO_NEWBIZ_SIM_GPU`)

The S8 Monte Carlo engine (`python/sim_engine`) always works on CPU (numpy). A GPU is optional and is only worth it for large simulations: the engine uses it only when `iterations x cases` reaches **200,000** (`GPU_WORK_THRESHOLD`); below that, transfer overhead makes CPU faster even on a GPU host. So a GPU pays off only when `bc.iterations` is raised well above the default.

**Setup is automatic.** `bun run setup:python` (`scripts/co-newbiz/setup-python-env.ts`) creates or updates the repo-root `.venv`, installs `python/requirements.txt`, detects the accelerator, and installs the matching `python/requirements-gpu-<cuda|mps|rocm|xpu>.txt`. The app's `bun run dev` runs it first (`predev`, soft mode: a failure never blocks the dev server, and a failed attempt is not retried for 6 hours). When nothing changed it is a no-op that costs one Python start (a stamp in `.venv/.co-newbiz-setup.json` hashes the requirement files, accelerator, and interpreter). It never uses `sudo`; everything stays inside `.venv`.

| Detected on the host | Accelerator |
|---|---|
| macOS on Apple Silicon | `mps` (float32 only) |
| `nvidia-smi` on PATH (Linux/Windows) | `cuda` |
| Intel `xpu-smi` / `sycl-ls` / `ONEAPI_ROOT` (Linux/Windows) | `xpu` |
| `rocminfo` / `rocm-smi` on PATH (Linux) | `rocm` |
| none of the above | CPU only |

Precedence is the engine's own order: cuda, mps, xpu, rocm.

- **Force or disable**: `bun run setup:python --gpu=cuda|mps|rocm|xpu` forces one, `--gpu=none` installs CPU packages only. Set `CO_NEWBIZ_SIM_GPU=auto|none|cuda|mps|rocm|xpu` in `.env` to make the choice persistent (the flag wins over the variable). Switching accelerator replaces the installed torch build. The variable only selects what is **installed**: it does not force the run-time device. The engine still chooses per job (the job-spec `device`, and a GPU only above the 200,000 threshold), so `none` or an unset variable never blocks a GPU job on a host that already has torch with a GPU.
- **Preview / verify**: `--dry-run` prints the plan and changes nothing. `--check` changes nothing and exits 1 when the selected accelerator is not usable by torch in `.venv`; it ends with the engine's own probe (`python -m sim_engine --device-info`).
- **Misconfiguration warning**: when `CO_NEWBIZ_SIM_GPU` asks for a GPU but the engine reports CPU for lack of torch, the server logs one warning pointing to `bun run setup:python`.
- **Docker**: the production image is CPU-only and carries no Python by default. Build-arg `SIM_GPU` (`none` default, `cpu`, `cuda`, `rocm`, `xpu`) adds the engine layer: `docker build -f docker/Dockerfile --build-arg SIM_GPU=cuda -t co-newbiz-web:cuda .`. GPU variants are separate images and the GPU must be passed through at run time.

### 3.4 Scheduled jobs: daily checks

The scheduler tick runs eleven jobs (data collection, notifications, retention, watch evaluation). The job list, the default schedules, the keys each job needs, and the enable steps are in the [admin manual](admin-manual.md) section 6.3. The OS registration, the heartbeat, and the failure triage are in `docs/runbooks/scheduler.md`.

Check these once a day on `/admin/schedule` (the sre fetch-failure triage in the rhythm table covers the same ground):

1. **The banner `The scheduler is not firing`.** It means the heartbeat is older than 3 minutes. Work through `docs/runbooks/scheduler.md` section 9. In prod the tick runs inside the `co-newbiz-web` container, so a stopped container shows up here.
2. **Failed and timed-out runs.** Look for the chips `N consecutive failures` and `Overdue`, and open `History` for the job. Three failures in a row is a high alert.
3. **Skipped runs.** `Skipped` is not always a fault. The reason sits in `job_run.detail_json`, not on the screen:
   - `credential_missing`: the job's source key is not set on the server. Set it in `.env` (section 6.1 of the admin manual lists the keys) and restart.
   - `kofia_collect_off`: the switch `CO_NEWBIZ_KOFIA_COLLECT` is not `on`. This is the intended default for `collect.kofia` until KOFIA confirms in writing that automated collection is allowed. Do not turn it on to clear the skip.
   - A delivery row marked `skipped: channel_unconfigured` (in the notification detail, not in the job run) means no SMTP host or webhook URL is set for that channel.
4. **Recent non-success runs**, in one query:

   ```bash
   sqlite3 db/data/co-newbiz.sqlite "SELECT job_key, started_at, status, substr(COALESCE(error,''),1,120) FROM job_run WHERE env IS NOT NULL AND status <> 'success' ORDER BY started_at DESC LIMIT 20;"
   ```

**Approved design, implementation pending** — the multilingual coverage design (ADR-0237, `docs/designs/2026-12-19-multilingual-coverage-design.md`) registers `localization.drain` as a `schedule_job` handler under the single ADR-0189 minute tick (dev seeded disabled). It is not implemented yet.

### 3.5 Demo data cleanup

`scripts/co-newbiz/cleanup-demo-data.ts` (v1.0.0) removes the S1–S12 demo chain (`demo-s1-s12-*`) from a live database. Run it from the repository root:

```bash
bun scripts/co-newbiz/cleanup-demo-data.ts [--db-path <path>] [--apply] [--backup-dir <dir>] [--json]
```

- **Dry run by default.** Without `--apply` the CLI opens the database read-only and prints the per-table plan. `--apply` executes tombstone, deletes and the audit insert in **one transaction**.
- **Backup first.** Take a backup before applying (normal backup timing is in `docs/runbooks/backup-restore.md` §2). `--backup-dir <dir>` makes the script run a `sqlite3 .backup` snapshot into that directory before applying; without it the CLI prints a reminder to confirm a backup exists. `--db-path <path>` targets a database other than the default.
- **Safety refusals.** The script refuses to run unless the target database contains the exact `demo-s1-s12-*` identifiers it expects.
- **What it changes.** It tombstones `md_project` `demo-s1-s12-project` (sets `deleted_at`, `deleted_by`, `delete_reason` and detaches the opportunity/company links) and deletes mutable demo rows (opportunity, industry, analysis/version, company and derived rows). The live run on 2026-12-15 deleted 502 rows across 50 tables. Append-only tables (`audit_log`, `gate_decision`, `gate_decision_snapshot`, `gate_brief_record`, `gate_decision_s1_reference`, `condition_precedent`, `s5_plan_pin`) and the rows they reference are preserved.
- **Verification and idempotency.** Before commit the script verifies `PRAGMA foreign_key_check` is empty and rolls back on any violation; it writes one `demo_cleanup` audit row. A second run finds nothing to change and exits as a no-op without another audit row.
- **Live cleanup record.** The live cleanup was executed on 2026-12-15 with the sqlite backup `db/backups/co-newbiz.sqlite.2026-12-15T10-07-27-977Z.bak`. The `[시연] 발전소 OT 보안` industry was intentionally kept. For recovery from the backup, follow the backup and restore runbook (`docs/runbooks/backup-restore.md`).
- **Seed CLI guard.** Since v1.17.3 the CLI of `scripts/co-newbiz/seed-s1-s12-demo.ts` refuses to seed the default live database unless `--db-path <path>` or `--allow-live` is passed; the library functions are unchanged.

**Training scenario ownership-ledger slice implemented (showcase only)** — `/admin/training` now applies, removes and resets the showcase scenarios `bf-s1-s12` and `gf-s1-s12` through the ownership-ledger engine (ADR-0238, `docs/designs/2026-12-19-training-demo-scenarios-design.md`) on a dedicated training profile/database (`CO_NEWBIZ_DEPLOYMENT_PROFILE=training`); standard/production instances refuse training operations. Removal targets ledger-owned rows rather than scanning every text column; access rows are revoked first and immutable rows are retained. The CLI command above still describes the manual cleanup tool for non-training development databases. The training profile suppresses scheduler ticks/jobs (`training_profile_skipped`) and fails outbound integrations closed (`training_blocked`) with a startup warning naming configured env vars only; manual isolation with blank keys remains recommended defense in depth for a few indirect low-level surfaces. Practice checkpoint scenarios, localized scenario content/Japanese runtime, wiki training projection, and the "Seeded" badge / applying-admin audit actor rewrite are pending. Runbook: [`docs/runbooks/training-environment.md`](../runbooks/training-environment.md); setup/guidelines: [`docs/training/`](../training/README.md).

### 3.6 Read-only S8 review automation

The S8 review toolkit is read-only decision support for operators and reviewers. Each command opens the SQLite database read-only (where it reads the DB) and never writes assumptions, adoptions, gate verdicts or settlements. Run from the repository root:

| Command | What it reports |
|---|---|
| `bun scripts/co-newbiz/s8-compare.ts --project <id> --growth 0.094,0.128,0.179` | Deterministic NPV/IRR/discounted payback, tax and working-capital rows. `--sensitivity` decomposes p05 (growth dispersion vs FX), `--breakeven` reports p05=0 thresholds, `--reconcile` compares persisted scenario rows with current inputs, `--iterations N` re-checks the same seed at another sample size. |
| `bun scripts/co-newbiz/s5-staffing-check.ts --project <id>` (or `--opportunity <id>`) | Staffing-plan audit: missing salary/on-cost/source, unpriced headcount, headcount dips, duplicate labels, manual-labor overlap. |
| `bun scripts/co-newbiz/gate-precheck.ts --project <id> --gate <gate>` | Hard blockers, required human acknowledgements, unassessed kill criteria, missing validators, open non-waivable items and WACC state. Selects an active project member when `--actor` is omitted. |
| `bun scripts/co-newbiz/wacc-tax-check.ts --project <id>` | WACC/hurdle confirmation, CAPM component re-derivation differences, Korean statutory tax-bracket agreement and the WACC tax-shield rate. |
| `bun scripts/co-newbiz/staleness-report.ts --project <id>` | S2 entry-market chain hash/mirror consistency, S5 pin staleness and S8 scenario reconciliation. |
| `bun scripts/co-newbiz/execution-brief.ts --project <id>` | An explicitly marked execution-brief draft from a read-only project snapshot. |

Commands exit non-zero when the audit finds a problem; the output is a report, not an automatic correction. A human records any gate decision, adoption or assumption change. Identical inputs and seed reproduce identical percentiles — record the seed and iteration count when quoting a result.

### 3.7 Audit log chain verification

The `audit_log` hash chain (migration 0235, ADR-0240) is verified with a read-only script; it opens the database with `{ readonly: true }` and never writes or creates it:

```bash
bun scripts/co-newbiz/verify-audit-chain.ts [--db-path <path>] [--json] [--require-hmac]
```

- Default DB path: `CO_NEWBIZ_DB_PATH` or `db/data/co-newbiz.sqlite`.
- Exit codes: `0` verified (an unkeyed chain prints an informational note); `1` integrity/tamper/gap/head/legacy-count failure; `2` usage/configuration/key/schema error (including missing migration 0235 schema or a missing referenced HMAC key id).
- Output includes legacy prefix count, chain row count, first/last seq, head hash, unkeyed row count and mismatch list. `--json` emits one JSON object; copy the verified `head_hash` (`last_seq` + `last_hash`) to an off-host log/WORM store for external anchoring. Automatic SIEM/WORM export is not built.
- **Suffix truncation and external anchoring**: software verification alone cannot detect deletion of a chain suffix together with a consistent `audit_log_chain_head` rewrite. Periodically capture `verify-audit-chain.ts --json`'s `head_seq`/`head_hash` off-host so a later truncation is detectable by comparison.
- **HMAC key provisioning/rotation**: set `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY` (single key, default id `k1`, or `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID` to name it) in production. To rotate, put old and new secrets in `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS` (`{"k1":"<old>","k2":"<new>"}`), set `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID=k2` for new writes, and run verification with the same full map so old `k1` rows still verify. Malformed or partial HMAC config fails closed (append errors; verification exits 2). With no key configured the chain falls back to unkeyed SHA-256 with a one-time process warning — production should provision the key and verify with `--require-hmac` (exits 2 when unkeyed rows exist or no key is configured). Pre-0235 rows stay NULL and are verified only as the counted legacy prefix.

## 4. Access Control (Operator-Facing)

The CLI, run by a human operator, still resolves to a real `project_member` context (operator account or an audited `--as-user` flag) — **there is no trusted-operator exemption from need-to-know** (meeting M7-1 D-M7-1... / M7 D-M7-1). Do not treat local CLI access as a bypass.

### Verifying the account lockout with a disposable account (T-20261208-012)

The lockout is a **counter plus an audit marker, not an enforced lock**. After five consecutive wrong passwords the account row records `failed_attempts = 5` and a 30-minute `locked_until`, and the audit log gains one `account_locked` row **in addition to** the fifth `login_failed` row. Nothing in the authentication path reads `locked_until`: a correct password during the window still authenticates and clears the counter (`failed_attempts = 0`, `locked_until = NULL`, `status = 'active'`). That is the DoS resistance — an attacker who knows only a user id cannot deny the owner service by burning the counter — and the reason the login route never returns 423 or an unlock time.

Never drive a real account to the threshold. Verify on a disposable account:

1. **Create it** with a known throwaway password (administrator session required; the response echoes the password once):

   ```bash
   BASE=http://127.0.0.1:7749          # or https://newbiz.example.org
   ADMIN_TOKEN=<an admin session token>
   PW=$(openssl rand -hex 16)

   curl -sS -X POST "$BASE/api/admin/users" \
     -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' \
     -d "{\"user_id\":\"lockout-probe\",\"display_name\":\"Lockout probe\",\"role\":\"viewer\",\"password\":\"$PW\"}"
   ```

   The account lands `active` (`createUser` + `approveUser` in one call) and `must_change_password = 1`.

2. **Send five wrong passwords** from one client:

   ```bash
   for i in 1 2 3 4 5; do
     curl -sS -o /dev/null -w "%{http_code}\n" -X POST "$BASE/api/auth/login" \
       -H 'Content-Type: application/json' \
       -d '{"userId":"lockout-probe","password":"wrong-password"}'
   done
   ```

   Expect **five 401s**, all with the same body — `{"data":null,...,"error":{"code":"invalid_credentials","message":"Invalid credentials."}}`. No 423, no lock message, no unlock timestamp. (Five is below the login throttle's 10 failures / 15 min per caller identity. Every direct-to-origin caller shares the `untrusted-direct` bucket, so if that bucket is already near its ceiling a 429 can arrive before the fifth attempt — wait out the 15-minute window, or run the check through the edge.)

3. **Read the audit trail** through the admin API (`action` is prefix-matched, `actor` is the exact user id):

   ```bash
   curl -sS "$BASE/api/admin/audit-log?action=account_locked&actor=lockout-probe" -H "Authorization: Bearer $ADMIN_TOKEN"
   curl -sS "$BASE/api/admin/audit-log?action=login_failed&actor=lockout-probe&limit=20" -H "Authorization: Bearer $ADMIN_TOKEN"
   ```

   Expect exactly **one `account_locked` row** and **five `login_failed` rows**. Their actor is `(anonymous)`; the attempted id is in `attempted_user_id` and `target`; the `?actor=` filter still finds the rows (it matches `actor_user_id` or `attempted_user_id`).

4. **Read the counter itself** (the API does not expose it; read-only query inside the container):

   ```bash
   docker exec co-newbiz-web bun -e 'import { Database } from "bun:sqlite"; const db = new Database("/repo/db/data/co-newbiz.sqlite", { readonly: true }); console.log(JSON.stringify(db.query("SELECT user_id, failed_attempts, locked_until, status FROM app_user WHERE user_id=?").get("lockout-probe")));'
   ```

   Expect `failed_attempts: 5` and a `locked_until` about 30 minutes ahead.

5. **Prove the window is not enforced:** log in with the correct throwaway password inside the window.

   ```bash
   curl -sS -i -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
     -d "{\"userId\":\"lockout-probe\",\"password\":\"$PW\"}" | head -1
   ```

   Expect `200` (the body carries `mustChangePassword: true`, which is the forced-change flow, not a lock). Re-run step 4: `failed_attempts` is now `0`, `locked_until` is `NULL`, and the audit log has a `login` row from the session issuance.

6. **Remove the account** (delete; if recorded history blocks the delete, disable it instead):

   ```bash
   curl -sS -X PUT "$BASE/api/admin/users/lockout-probe" \
     -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' -d '{"action":"delete"}'
   ```

   `account_delete` is audited. The probe account's own `login_failed`/`account_locked` rows remain — `audit_log.actor_user_id` is FK-free text — which is the intended forensic trail.

There is deliberately no test-only threshold switch: a lower threshold would be a second production auth surface. This bounded procedure reaches the real threshold with a disposable account and removes it afterwards.

## 5. Incident Response

1. sre triages and classifies severity.
2. If the incident touches an MNPI-flagged project, `data_access_log` and `insider_list` records are part of the incident record, not incidental detail.
3. Post-incident analysis is mandatory for any production incident, feeding the governance KPI set (rework rate, if applicable) alongside the operations-specific postmortem.

## 6. Related

- `docs/governance/governance-operations.md` — the *business* governance operation (compliance, waivers), distinct from this document's *system* operation.
- `docs/security/security-baseline.md` *(Stage 4)*.
- [`mcp-admin-guide.md`](mcp-admin-guide.md) — MCP package release and the 90-day `NPM_TOKEN` rotation.

- **Training environment operations** — the dedicated training instance lifecycle and management procedures are in the [Training Instance Manual](training-instance-manual.md).

## 7. Related Screens

- `/flows` — stage-flow visualization with a dry-run lane (ADR-0183).
- UI language switch — ko/en message catalogs behind cookie-based locale negotiation (ADR-0184).
- `/wiki` — in-app viewer for the user-manual wiki.
