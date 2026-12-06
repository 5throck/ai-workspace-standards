# Design: Completion evidence for `done` transitions

- **Spec ID**: `2026-12-06-ticket-completion-evidence-design`
- **Date**: 2026-12-06
- **Author**: Architect (design-only delivery; implementation follows in a separate train)
- **Status**: proposed
- **Scope**: L0-only — `scripts/ticket.ts`, `scripts/helpers/ticket-store.ts`, `scripts/helpers/ticket-schema.ts`, `scripts/SCRIPTS.md`, `docs/VERSION_MANIFEST.md`, `tests/unit/`. `@l2-propagate: false` preserved on all three scripts.
- **Related**: T-20260912-023 (`--result` outcome gate), `docs/designs/2026-11-29-ticket-manual-description-design.md` (additive-optional field precedent), `skills/decision-write-integrity/SKILL.md` §"Staged Rollout (off | shadow | enforce)", AGENTS.md §3.7.5 (L0-only ticket surface)

## 0. Conclusion

`ticket.ts move <id> done` today requires one non-empty free-text `--result` and nothing
else. Nothing separates an outcome claim from the checks behind it. A ticket can close on
narrative alone. No command lists which closures rest on an executed check.

Ruling: add an optional `evidence?: string[]` ticket field. Write it on the `done`
transition from a repeatable `--evidence "<text>"` CLI flag. Keep the field
additive-optional so `CURRENT_SCHEMA_VERSION` stays 1 and no migration is needed. Gate
enforcement behind `TICKET_EVIDENCE_MODE` with `shadow` as the default and `enforce` as the
opt-in. The gate lives at the CLI transition, where the existing `--result` requirement
already lives (T-20260912-023, `scripts/ticket.ts:512-519`). `show` renders an Evidence
block. `doctor` gains a report-only arm that lists `done` tickets with no evidence.

## 1. Problem (verified evidence)

Line references verified at `f6e4ad3c2` (origin/main, 2026-12-06).

### 1.1 Current behaviour

- **The `move` gate checks one prose field only.** `scripts/ticket.ts:505-529` is the whole
  transition. Lines 512-519 refuse `status === "done"` unless `--result` is a non-empty
  string. The message pins that `--force` does not bypass the gate. Lines 521-526 pass
  `force`, `error`, `result`, and content receipts to the store. No other argument carries
  verification.
- **The store persists one prose field only.** `MoveOptions` (`scripts/helpers/ticket-store.ts:1197-1204`)
  has `result?: string` and no evidence surface. `moveTicketUnlocked` writes
  `ticket.result` on a done transition (line 1238) and then validates the mutated ticket
  before the atomic write (lines 1245-1246). The CLI done path ends here. The upstream
  closeout has its own writer, `setUpstreamResolution` (lines 1317-1372), with its own
  evidence shape (§3.3).
- **The schema cannot type evidence.** `Ticket` (`scripts/helpers/ticket-schema.ts:203-245`)
  has no evidence field. `validateTicket` (line 415) validates known fields when present.
  An `evidence:` key written by hand today is tolerated as an unknown key and is never
  shape-checked.
- **No diagnostic surface exists.** `ticket.ts show` (`scripts/ticket.ts:544-589`) renders
  status, kind, priority, sev, blocked, hub, service/title, description, created,
  not-before, and the upstream block. It does not render `evidence`. `ticket.ts doctor`
  (`scripts/ticket.ts:687-778`) reports stale running tickets, retry-cap tickets,
  corrupted prose, id drift, archive count, and locks. It has no completion-evidence arm.

### 1.2 The gap

- The `--result` value mixes two different things. Some closures name an artifact
  (`T-20261114-004`: "Landed in PR #2042"). Others assert an outcome without naming a
  check (`T-20261112-008`: "frozen-project fleet wave COMPLETE"). Both are legal, and
  neither is separable from the other.
- Delegation closeouts and mechanical batches reach the same transition. Each caller
  passes `--result` and closes. A reviewer cannot ask "which checks ran for this closure?"
  because no field holds that answer.
- `doctor` can find stale and capped tickets, but it cannot find a closure with no check
  behind it. The gap is invisible after the fact.

### 1.3 Consequence to remove

A closure must be able to carry a short, listable record of the checks that were run. A
process that chooses to enforce it must be able to refuse a narrative-only closure at the
gated entry point. The record must not change the ticket file format for existing tickets.

## 2. Requirements

| ID | Requirement | Verification |
|----|-------------|--------------|
| R1 | `Ticket` gains optional `evidence?: string[]`. Absence stays valid. | schema unit test |
| R2 | `moveTicket` accepts optional `evidence` and writes it on a done transition only. | store unit test |
| R3 | `ticket.ts move` accepts repeatable `--evidence "<text>"`. | CLI test |
| R4 | The CLI records supplied evidence on the done transition and preserves order. | CLI test + `show` |
| R5 | Shadow mode (default) never blocks a done transition for missing evidence. | CLI test |
| R6 | Enforce mode refuses a done transition with no evidence; `--force` does not bypass. | CLI test |
| R7 | Malformed evidence is refused in every mode (empty, whitespace-only, over cap, wrong type). | schema + CLI tests |
| R8 | `show` prints an Evidence block when the field is present, and prints nothing when absent. | CLI test |
| R9 | `doctor` reports done tickets with no evidence, and never mutates. | CLI test |
| R10 | `CURRENT_SCHEMA_VERSION` stays 1; every pre-existing and archived ticket stays valid. | schema test + suite |
| R11 | No other transition, command, or store function changes behaviour. | existing suite |
| R12 | The gate is not bypassable by the caller it constrains. | design §3.3 + CLI test |

## 3. Design decision

### 3.1 Field shape: `evidence?: string[]` (RULED)

One entry is one executed check plus its observed outcome, as a single human-readable
line:

```yaml
evidence:
  - "bun test tests/unit/ticket-store.test.ts → 42 pass, 0 fail"
  - "bun scripts/ticket.ts doctor → 0 unresolved citations"
```

Ruled over structured entries (`{ check, outcome, ref }`) for four reasons:

1. **No producer can satisfy a rigid grammar yet.** Entries are operator-authored prose,
   the same class as `result` and `description`. A required grammar would force callers
   to invent values for fields they have no data for.
2. **The field separates claims; it does not attest them.** The value is provenance for a
   reviewer, not a machine-verifiable receipt. Nesting adds YAML and schema surface without
   adding trust.
3. **A structured shape can be derived later.** The `<check> → <outcome>` convention is a
   documented convention, not a parser. A later typed field can be backfilled or computed
   without touching stored strings.
4. **It matches the additive-optional precedent.** `description` (schema v1.13.0) proved
   the pattern: optional field, validate-when-present, no migration.

Validation rules, applied whenever the field is present (any status, any kind):

- must be an array of 1-20 entries;
- each entry must be a string whose trimmed form is non-empty and at most 500 chars;
- entries are stored verbatim (outer whitespace trimmed on write, internal text untouched).

The 500-char cap follows `blocked_reason` (`scripts/helpers/ticket-schema.ts:437-442`):
one entry is one line, not a paragraph. The 20-entry cap bounds YAML size and doctor
output. There is no cross-field invariant tying `evidence` to `status: done`. A forced
reopen keeps the historical evidence, which is the provenance we want.

### 3.2 Flag grammar: repeatable `--evidence "<text>"` (RULED)

- Accepted by `ticket.ts move` only, alongside `--result`.
- Repeatable. Values are collected from raw argv by an `evidenceValues(args)` helper that
  mirrors `contentReceipts` (`scripts/ticket.ts:231-240`). `parseFlags` keeps only the last
  duplicate, so it is not used for this flag.
- A bare `--evidence` with no value, or a value starting with `--`, is a usage error. This
  is the same parser limitation `--result` already documents (`scripts/ticket.ts:397`).
- `--evidence` on a non-`done` transition is a usage error in every mode. Silently
  dropping an explicitly supplied completion artifact is worse than a loud refusal.
- Shape is validated in every mode. Supplied garbage is refused even in shadow; shadow
  only means "absence is not a failure".
- Usage line extended:
  `move <id> <status> [--force] [--error "<text>"] [--result "<text>"] [--evidence "<text>"]...`

Not ruled: `--evidence-file`, `--evidence-json`, or a comma-separated single argument.
Each adds grammar or quoting. The repeatable flag is the proven in-repo pattern.

### 3.3 Enforcement switch: `TICKET_EVIDENCE_MODE` env var, `shadow` default (RULED)

| Value | Behaviour |
|-------|-----------|
| `shadow` (default; unset or empty means this) | Accept and store evidence. Never block on absence. On a done transition with no evidence, print one stderr advisory: `[ticket] done without evidence: <id> — would be refused under TICKET_EVIDENCE_MODE=enforce`. Exit code unchanged. |
| `enforce` | Refuse a done transition with no evidence. Message names the variable and states that `--force` does not bypass it. |
| anything else | Loud usage-style failure listing the two legal values. |

An environment variable, not a flag, because a per-invocation flag is chosen by the same
caller the gate constrains. That makes it a suggestion, not a gate (R12). The variable is
process-scoped and belongs to the wrapper: CI job, runner environment, or operator shell.
This matches the existing policy-env pattern `TICKET_LOCK_MODE`
(`scripts/helpers/ticket-store.ts:359-367`), including the loud invalid-value failure.

`off` is deliberately not offered. Shadow is already non-binding. The only difference an
`off` mode could add is discarding an explicitly supplied `--evidence`, which would destroy
the artifact the operator asked to record. Two modes are enough for the doctrine in
`skills/decision-write-integrity/SKILL.md` §"Staged Rollout".

**Enforcement point: the CLI transition, not the store.** Reasons:

1. **Precedent.** The closeout gate for `--result` lives at `scripts/ticket.ts:512-519`.
   Evidence is the second half of the same gate. Splitting the pair across layers invites
   drift.
2. **It already covers the agent-facing paths.** `scripts/mcp-governance-server.ts:104`
   shells out to `ticket.ts move`, so MCP-driven moves inherit the gate unchanged.
3. **The upstream closeout already has structured evidence.** `setUpstreamResolution`
   (`scripts/helpers/ticket-store.ts:1317-1372`) writes `done` directly with a resolution
   block that the schema already requires (`scripts/helpers/ticket-schema.ts:623-645`:
   outcome, non-empty summary, https `pr_url`). A store-level gate would need a second
   insertion point and a second rule for that path.
4. **Library callers stay stable.** Tests and one-off scripts call `moveTicket(...)`;
   enforcing in the store would make the variable a global breaking switch for them.

Accepted residual risk, stated honestly: a caller that imports `moveTicket` directly and
closes without evidence bypasses enforce mode. That closure is still visible to `doctor`
§3.6, so the gap is detectable, never silent. Closing it fully would require store-level
enforcement, which is a later decision with its own migration and test cost.

### 3.4 What the field does and does not prove

`evidence` records declared checks. It does not verify them. Proving execution would need
sandboxed replay of arbitrary commands, which is far outside a ticket store's job. The
improvement is narrower and real: a closure now carries a separate, listable record, and a
process that opts in cannot record a narrative-only closure through the gated path. The
doctor arm gives retrospective review of what was recorded.

### 3.5 `show` rendering

After the Description block (`scripts/ticket.ts:576-581`), before `Created`:

```
   Evidence:
     - bun test tests/unit/ticket-store.test.ts → 42 pass, 0 fail
     - bun scripts/ticket.ts doctor → 0 unresolved citations
```

Entries render in stored order, one `- ` line each. Embedded newlines keep the same
indent, following the Description rendering style. There is no boundary-tag escaping:
`evidence` is tool- and agent-authored, not requester-controlled, unlike the `upstream`
block. Absence prints nothing.

### 3.6 `doctor` report-only arm

A new section placed before the Locks section, using the house count-always style:

```
Done tickets without completion evidence (12 of 87 done) — closed by a non-gated path or before evidence recording:
📝  T-20261112-008 [manual] done 2026-11-18
    Fix: close with 'move <id> done --result "<summary>" --evidence "<check> → <outcome>"'.
```

Rules:

- Scope: live service and governance stores, `status === "done"`.
- Exclusions: tickets carrying `evidence`, and upstream tickets carrying
  `upstream.resolution`. The resolution block is the upstream closeout's structured
  evidence (outcome + summary + https `pr_url`), so listing those tickets would be
  permanent false noise.
- Archived tickets are out of scope, consistent with every other doctor arm. They remain
  readable through `show`, which renders their evidence when present.
- Report-only. Never mutates, never changes the exit code.
- Zero case prints `No done tickets without completion evidence.` alongside the other
  clean-arm lines.

### 3.7 Version bumps

| File | From → To | Reason |
|------|-----------|--------|
| `scripts/helpers/ticket-schema.ts` | 1.14.0 → 1.15.0 | `evidence?: string[]` on `Ticket`; validate-when-present block. `CURRENT_SCHEMA_VERSION` stays 1. |
| `scripts/helpers/ticket-store.ts` | 1.22.0 → 1.23.0 | `MoveOptions.evidence`; write on done. |
| `scripts/ticket.ts` | 1.21.0 → 1.23.0 | `--evidence` flag, mode resolver, done gate, `show` block, `doctor` arm. |

`scripts/lib/ticket-content-guard.ts` also bumps 1.0.0 → 1.1.0 in the same change: `evidence`
joins the ADR-0110 scanned free-text surfaces (implementation review follow-up — see §12).

`scripts/SCRIPTS.md` rows for all three scripts and `docs/VERSION_MANIFEST.md` are
regenerated in the same change, per the script lifecycle rule.

## 4. Alternatives rejected

| Option | Why rejected |
|--------|--------------|
| Structured entries `{check, outcome, ref}` | No machine consumer; rigid grammar no producer can fill; adds YAML nesting. Derivable later from the documented string convention (§3.1). |
| Encode evidence as extra lines inside `--result` | Not separable; `show` renders no `result` today; `doctor` cannot count entries; every consumer would have to parse prose. |
| Enforce by default now | Breaks existing unit tests and every library caller that closes without evidence (`tests/unit/ticket-store.test.ts:268-278` and others). Violates the shadow-before-enforce doctrine. |
| Per-invocation flag (`--require-evidence`) | Self-bypassable by the caller being gated; not a gate (R12). |
| Store-level enforcement | `--result` precedent is CLI-level; would break library callers under a globally set env; `setUpstreamResolution` needs a separate rule. Kept as a documented later option. |
| `off` in addition to `shadow` | Only meaningful difference is discarding supplied evidence. Rejected (§3.3). |
| Mandatory evidence only for hub/delegation tickets | Creates two closure semantics and a kind-of-work classifier the store does not have. One optional field plus one process-level switch is smaller and uniform. |
| Store evidence inside `history[]` entries | `history` has a strict chained shape validated by `repair-history` (`ticket-schema.ts:465-500`). Attaching prose there would complicate the invariant and the repair path. |

## 5. Backward compatibility

- **No migration.** The field is optional. Absence stays valid. `CURRENT_SCHEMA_VERSION`
  remains 1, following the v1.10.0 (`sev`/`blocked_reason`), v1.11.0 (`hub`), and v1.13.0
  (`description`) tolerance precedent.
- **Existing tickets stay valid.** `validateTicket` checks `evidence` only when present.
  No pre-existing ticket carries the key, so the change cannot reject one.
- **Archived tickets stay valid and readable.** Archive is a file move; the schema is
  unchanged; `show` resolves archived ids through the archive fallback.
- **The write path is additive.** `moveTicket` without `evidence` produces byte-identical
  YAML to today, because undefined keys are skipped by the dump (verified by existing
  optional fields).
- **Existing tests stay green.** Default shadow mode means no existing done transition
  gains a failure. Direct `moveTicket` callers are unaffected (§3.3).
- **Fleet and variants untouched.** `ticket.ts`, `ticket-store.ts`, and `ticket-schema.ts`
  are workspace-root-only (`@l2-propagate: false`; AGENTS.md §3.7.5). No template
  propagation. No platform-specific behaviour: the flag and env var are POSIX and Windows
  neutral.
- **MCP surfaces.** The governance server shells out to the CLI, so it inherits the flag
  and the gate. The upstream server writes resolutions through `setUpstreamResolution`,
  which is unchanged.

## 6. Staged rollout (shadow → enforce)

| Stage | Action | Exit criterion |
|-------|--------|----------------|
| 0 — land | Ship the field, flag, `show` block, doctor arm, and the env resolver. Default `shadow`. | All tests green; doctor arm shows the baseline count. |
| 1 — soak | Operators and agents pass `--evidence` on new closures. Doctor and the stderr advisory produce soak data. | At least 14 days, at least 10 observed done transitions through the CLI in each store, zero unexplained would-block advisories. |
| 2 — enforce | Set `TICKET_EVIDENCE_MODE=enforce` in the wrapper environment that closes tickets (CI job / runner env), never inside the repo default. | A full nightly cycle closes with no refusal caused by missing evidence. |
| 3 — default flip (separate decision) | Consider making enforce the code default. | Requires its own decision record and ticket; not part of this spec. |

Rollback is unsetting or resetting the variable. No data migration is needed in either
direction. Tickets already carrying `evidence` remain valid wherever the field is not
rendered or enforced.

## 7. Test plan

New file `tests/unit/ticket-completion-evidence.test.ts`, plus targeted additions to the
existing schema and store suites.

CLI (subprocess, `TICKET_WORKSPACE_ROOT` seam — same harness as
`tests/unit/ticket-archive.test.ts:215-226`):

1. Shadow default: `move <id> done --result "..."` succeeds with no evidence and no key
   in the YAML; stderr carries the advisory; exit code 0.
2. Shadow with evidence: two `--evidence` values persist in order; `show` prints the
   Evidence block with both entries.
3. Enforce, no evidence: exit 1, usage message names `TICKET_EVIDENCE_MODE=enforce`;
   ticket status is unchanged on disk.
4. Enforce with `--force` and no evidence: still refused.
5. Enforce with evidence: succeeds; `show` renders the block.
6. Bare `--evidence` (no value): usage error in both modes.
7. `--evidence` on a non-done transition: usage error in both modes.
8. Invalid mode value: loud failure naming `shadow|enforce`.
9. `doctor`: a done ticket without evidence is listed; a done ticket with evidence is not;
   a done upstream ticket with `upstream.resolution` is not; exit code 0; stores unchanged
   (mtime/content check).
10. Archived ticket with evidence: `show <id>` still resolves and renders the block.

Schema (`tests/unit/ticket-schema.test.ts`):

11. Accept: absent; one entry; 20 entries at 500 chars.
12. Reject: non-array; empty array; 21 entries; empty string; whitespace-only entry;
    501 chars; non-string entry; a per-case field-scoped message.
13. Legacy seed without the key validates and `CURRENT_SCHEMA_VERSION` is still 1.

Store (`tests/unit/ticket-store.test.ts`):

14. `moveTicket(..., 'done', { result, evidence })` round-trips through `readTicket`.
15. `moveTicket(..., 'done', { result })` writes no `evidence` key.
16. `moveTicket(..., 'review', { evidence })` — evidence is not written on a non-done
    transition (store-level forward compatibility).

## 8. Files the implementer must touch

| File | Action |
|------|--------|
| `scripts/helpers/ticket-schema.ts` | Add `evidence?: string[]` to `Ticket`; validate-when-present block in `validateTicket`; changelog + `@version` 1.15.0. |
| `scripts/helpers/ticket-store.ts` | Add `evidence?: string[]` to `MoveOptions`; write on `to === "done"` in `moveTicketUnlocked`; changelog + `@version` 1.23.0. |
| `scripts/ticket.ts` | `evidenceValues(args)` helper; mode resolver; extend `move` gate and store call; extend usage lines; `show` Evidence block; `doctor` arm; changelog + `@version` 1.23.0. |
| `scripts/SCRIPTS.md` | Update the three registry rows (version + changelog text). |
| `docs/VERSION_MANIFEST.md` | Regenerate (`bun scripts/generate-version-manifest.ts`). |
| `tests/unit/ticket-completion-evidence.test.ts` | New CLI + doctor cases (§7.1-10). |
| `tests/unit/ticket-schema.test.ts` | Shape and legacy cases (§7.11-13). |
| `tests/unit/ticket-store.test.ts` | Persistence cases (§7.14-16). |

No new helper file, no new dependency, no store format migration.

## 9. Non-goals

- No redesign of the ticket store, its locking, or its id allocation.
- No database, board-UI, MCP-tool-schema, or web surface for evidence.
- No change to the archive flow, the archive dwell rule, or archived ticket layout.
- No verification, replay, or sandboxed execution of the recorded checks (§3.4).
- No change to the upstream resolution block or its own evidence fields.
- No rendering of `evidence` in `list` or `board`; one-line summaries stay one-line.
- No change to `--result` semantics, including its `--force` non-bypass.
- No promotion of enforce mode to the default in this spec.

## 10. Rollback

Remove the flag, the mode resolver, the gate, the store write, the schema block, and the
two rendering arms. Residue is limited to tickets already carrying `evidence`. Pre-change
code tolerates the unknown key on read (no strict allowlist) but drops validation and
rendering. No data migration is required in either direction. Unsetting
`TICKET_EVIDENCE_MODE` restores shadow behaviour immediately, even before a code rollback.

## 11. Open questions (approval gate)

1. **Mode vocabulary**: `shadow|enforce` as ruled, versus keeping `off` as a third value.
   (Design ruling: two values; `off` adds no safe behaviour — §3.3.)
2. **Doctor exclusions**: exclude upstream done tickets with `upstream.resolution` as
   ruled. Confirm that the resolution block is accepted as the upstream closeout's
   evidence record. (Design ruling: yes; it already requires outcome, summary, and https
   `pr_url`.)
3. **Enforcement point**: CLI-level as ruled, with the doctor arm as the detection backstop
   for direct library callers. Confirm that store-level enforcement is deferred to a later
   decision. (Design ruling: defer; §3.3 states the residual risk.)
4. **Entry cap**: 20 entries at 500 chars each. Confirm versus a single multi-paragraph
   `evidence` string. (Design ruling: array; separability is the point.)

## 12. Residual risk (implementation review, 2026-12-06)

**A non-array `evidence:` scalar fails schema validation on read — decision (a), leave it.**

A hand-edited `evidence: "some text"` (scalar rather than list) is a schema violation:
`validateTicket` refuses it, so `list`, `doctor`, and `next` exit 1 on that line and the
doctor's completion-evidence arm cannot report the record. Fleet grep found zero such
occurrences at review time.

Decision: **leave it**. Rationale:

1. The store is the only writer, and it validates the mutated ticket before every atomic
   write (`moveTicketUnlocked`), so a scalar cannot be produced by any sanctioned path —
   only by a hand edit.
2. A scalar `evidence` is therefore the same class as every other schema violation
   (a bad `priority`, a broken `history[]` chain): it fails loudly at the next read and is
   repaired through the sanctioned edit path, never silently coerced.
3. Normalizing on read would make `evidence` alone tolerant of malformed stored data while
   every neighbouring field stays strict, and would hide exactly the hand-edit signal the
   schema exists to surface. It would also create a read/write asymmetry: the stored bytes
   would keep the scalar while the reader pretends it is a list.

No validation is weakened for this field or any other. If a real occurrence ever appears,
the remedy is the sanctioned repair path (rewrite the file to a list), not a tolerant
reader. Deferred as a non-goal, recorded here so the gap is visible rather than silent.
