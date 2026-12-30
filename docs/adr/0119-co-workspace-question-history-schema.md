---
status: Accepted
date: 2026-12-27
---

# ADR 0119: co-workspace question-history storage schema

- Date: 2026-12-27
- Status: Accepted (implemented behind `CO_WORKSPACE_QUESTION_HISTORY`, default `off`)
- Service: co-workspace (ADR-0092 gateway)
- Design: [conversation-resume design, slice 2](../designs/2026-12-27-co-workspace-conversation-resume-design.md)

## Context

The conversation-resume design's second slice stores the user's original question for a
settled turn so it can be searched and shown later. Questions are arbitrary user input:
even after the gateway's redaction set removes known literals, the remaining text stays
sensitive, so the storage posture — not application code — must protect it. The design
introduces no encryption code and forbids extending the variable keyring.

## Decision

1. **Infrastructure switch, strictly default off.** `CO_WORKSPACE_QUESTION_HISTORY`
   accepts `off` (default) or `protected-volume`. `protected-volume` is an OPERATOR
   ATTESTATION that the entire gateway data directory — databases, SQLite sidecars
   (WAL/SHM), adjacent backup directories, exported snapshots, and restore staging —
   sits on access-controlled encrypted-at-rest storage, and that mounted storage is not
   reachable by runtime containers or team file routes. Boot rejects `protected-volume`
   without `CO_WORKSPACE_ISOLATION=docker` (first release: dedicated Docker-isolated
   deployments only) and rejects any other value. Verification of the encryption and
   backup destinations remains the operator's responsibility; authorized host access to
   the mounted storage can see database contents.
2. **Team opt-in on the versionable tenant record.** The record gains `questionsOn`
   (absent = disabled). The owner (or — for shared teams, whose owner principal is the synthetic `group:<id>` — a **password-set admin**, the authorized approver under current governance; the composer audience hint states this) flips it through
   `POST /tenants/:id/questions/retention`; the endpoint refuses any change while the
   infrastructure switch is off (typed `409 retention_not_attested`) and audits the
   change without text. Shared-team members can search saved questions once enabled;
   the composer shows the existing-history audience hint.
3. **Schema.** `turn_questions` lives in the existing `turns.db` beside `turns`:

   ```sql
   CREATE TABLE IF NOT EXISTS turn_questions (
     tenant_id TEXT NOT NULL,
     seq INTEGER NOT NULL,
     prompt_excerpt TEXT NOT NULL,
     truncated INTEGER NOT NULL DEFAULT 0 CHECK (truncated IN (0, 1)),
     PRIMARY KEY (tenant_id, seq),
     FOREIGN KEY (tenant_id, seq) REFERENCES turns (tenant_id, seq) ON DELETE CASCADE
   );
   ```

   `PRAGMA foreign_keys = ON` is set on the connection that creates and writes the
   table. The migration is repeatable (`CREATE TABLE IF NOT EXISTS`) and creates the
   table EMPTY — legacy turns have no child row and the UI shows their question as
   unavailable. No backfill.
4. **Write path.** Answer insertion and the optional question insert run in ONE SQLite
   transaction on the serialized per-team turn path (inside the existing chat lock,
   through final persistence). If the question insert fails, the transaction rolls back
   and the answer-only record is retried once with the same turn identity — the live
   answer and the existing history summary always survive optional-persistence failure.
   Capture eligibility at write time: native browser-session turns only
   (`callerKind === "session"`), non-attached team, team still opted in, submitter still
   has live tenant access, original (pre-addendum) message non-empty. The effective
   redaction set is applied before clipping; on evaluation failure the question is
   omitted. The result is clipped to 4,000 Unicode code points and marked `truncated`.
5. **Retention and lifecycle.** The existing prune (last 100 turns per tenant) deletes
   parent rows; the FK cascade removes their child rows, so question retention stays
   tied to answer retention with no extra bookkeeping. Lifecycle team deletion and
   detach delete `turns` and cascade the children. The transcript purge clears saved
   question rows AND answer text in ONE transaction under the existing per-team lock
   before the seal clears; turn counters, attribution, usage totals and audit records
   survive.
6. **Read path.** The slice-1 browser-session query endpoint is the only reader. For
   enabled teams, rows gain `question` (string | null), `questionTruncated`, and — when
   a query matched — `match: "question" | "answer" | "both"`. Search scans both excerpts
   under the same bounded tenant scan, cursor, and literal normalization. Empty purged
   answers are treated as absent in the transcript view. GET `/history` keeps its
   answer-only shape and gains only the sealed-read rejection.
7. **Backups and rollback.** `tenants/*.db` snapshots (VACUUM INTO) include the child
   table once capture starts; restores follow the documented procedure — gateway
   offline, question-history switch off, recorded purges and deletions applied before
   serving or re-enabling. Rollback to a pre-migration binary pairs with restoring a
   snapshot taken before the migration (the table is unknown to the old binary and the
   data dir is restored wholesale), or with a documented export-and-purge of the table.

## Consequences

- No new cryptography: at-rest protection is the attested protected volume.
- Off state is byte-identical to the previous release: the table is empty, no capture,
  no read-side fields, and the opt-in endpoint refuses with `retention_not_attested`.
- The redacted excerpt is still sensitive input; the posture (not the schema) is what
  makes storing it acceptable, and disabling either switch stops capture and hides the
  question fields immediately.
