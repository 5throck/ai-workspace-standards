# Design: ticket identity fingerprint + cross-checkout reconcile

- **Spec id**: `2026-12-06-ticket-identity-reconcile`
- **Date**: 2026-12-06
- **Author**: Architect (design-only delivery; implementation follows in a separate train)
- **Status**: implemented (2026-12-07; `856167e07` shipped the identity fingerprint and cross-checkout reconcile; `scripts/ticket.ts` is v1.26.0)
- **Landing order**: AFTER the completion-evidence change (`docs/designs/2026-12-06-ticket-completion-evidence-design.md`), which takes `ticket-schema.ts` to 1.15.0 and `ticket-store.ts` / `ticket.ts` to 1.23.0. This design rebases onto those versions and bumps from there (§3.9). Do not land the two in parallel on the same three files.
- **Scope**: L0-only — `scripts/helpers/ticket-schema.ts`, `scripts/helpers/ticket-store.ts`, `scripts/ticket.ts`, `scripts/mcp-upstream-server.ts`, `scripts/dev-sync.ts`, `scripts/SCRIPTS.md`, `docs/VERSION_MANIFEST.md`, `tests/unit/`. `@l2-propagate: false` preserved on the three ticket scripts.
- **Related**: `docs/designs/2026-11-27-ticket-store-drift-and-nextid-design.md` §2 (the documented cross-checkout limit this design closes), `docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md` (the lock this design reuses), AGENTS.md §3.7.5 (L0-only ticket surface), `scripts/helpers/ticket-store.ts` v1.15.0 duplicate-title refusal (`DuplicateTicketError`).

## 0. Conclusion

The ticket id is allocated from a scan of the local filesystem and guarded by a local filesystem lock. Neither can see another checkout, so two machines can mint the same `T-YYYYMMDD-NNN` for different tickets, or two ids for the same logical ticket. Git merge then either presents a same-path conflict (whose hand-resolution silently keeps one side) or nothing at all (different paths).

Ruling: store an immutable **identity fingerprint** in the ticket YAML — `sha256(canonical(kind | project | identity text))`, additive-optional, travelling with the file through git, archive moves and restores. Add `ticket.ts reconcile` (dry-run by default, `--apply` to execute) that scans the store the way `nextSeqGuess` and `findDuplicateTitle` already do, and reallocates colliding ids while appending a `history[]` action entry. Wire a report-only-then-blocking `reconcile --check` into `/sync`'s pre-commit band.

Everything stays file-based. No database, no index artifact, no daemon, no network. The store's existing lock (`withTicketLock`, flock with mkdir fallback) is the only lock; `reconcile --apply` runs inside it.

## 1. Problem (verified evidence)

Line references verified at `f6e4ad3c2` (origin/main, 2026-12-06) unless a worktree-local version is named.

### 1.1 Current behaviour

- **Id allocation scans only this checkout.** `nextSeqGuess` (`scripts/helpers/ticket-store.ts:888-911`) `readdirSync`s `storeScanDirs()` (`:882-886`: service live, governance live, service archive, governance archive), takes the max same-prefix seq and returns `max + 1`. A different clone's file does not exist here, so the same seq is a legitimate guess on both machines.
- **The lock is a local filesystem object.** `withTicketLock` (`:460-462`) dispatches to `withSingleTicketLock` and its flock/mkdir bodies (`:479-578`), and the pair lock (`:706-719`) composes two per-directory acquisitions. Both mechanisms exclude processes inside one checkout. Neither spans clones, and the source comment says so explicitly (`:137-146`, v1.18.0: "a DIFFERENT checkout's tree is invisible here").
- **Duplicate refusal is local too.** `findDuplicateByTitle` (`:974-1001`) + `normalizeTitleForDuplicateCheck` (`:958-960`: trim, lowercase, collapse whitespace) refuse an exact normalized-title match across the two live stores (`DuplicateTicketError`, `:942-953`). On a fresh clone the same refusal has no counterpart to match.
- **The residual is documented, not closed.** `docs/designs/2026-11-27-ticket-store-drift-and-nextid-design.md` §2: "No cross-worktree id reservation: two checkouts on different branches can still mint the same seq … a documented limit". This design is the missing half of that fix.
- **Merge behaviour.** Governance tickets are tracked YAML (`tickets/*.yaml` ignores direct children only; `tickets/governance/` is tracked — `.gitignore:175-192`). Service tickets and the service archive are ignored (`:175`, `:191`); the governance archive is tracked (`:192`). So the cross-machine collision only lands through the governance store.

### 1.2 The two failure shapes

1. **Same path, two identities.** Machine A and machine B both mint `T-20261206-003` for different work. Git sees one path with two contents: a conflict. A human resolves by choosing a side. The chosen side is committed; the discarded identity is gone from the working tree with no record that it existed. Nothing in the store can detect the loss afterwards, because only one file remains.
2. **Different paths, one identity.** Machine A files `T-20261206-003` for title X; machine B files `T-20261206-004` for the same title X (its own `nextSeqGuess` saw a different store). The merge is clean and silent: two tickets for one piece of work, worked twice, closed twice.

The first shape is visible for one moment (while the conflict is unresolved). The second is never visible without a stored identity.

### 1.3 Measured corpus (this worktree, 2026-12-06)

| Store | Files | Bytes |
|---|---|---|
| `tickets/governance/` (live, tracked) | 298 | 748 KiB |
| `tickets/governance/archive/` (tracked) | 905 | 1,464 KiB |
| `tickets/` (service live, ignored) | 0 in this worktree | — |
| `tickets/archive/` (ignored) | absent | — |

A full readdir + `js-yaml` parse of the 1,203 governance files takes **224 ms**; raw reads alone take **15 ms**; per-file parse ≈ 0.31 ms. The existing create path already runs a tolerant multi-directory scan on every create (`findDuplicateByTitle`), so this cost class is not new.

## 2. Requirements

| ID | Requirement | Verification |
|----|-------------|--------------|
| R1 | `Ticket` gains optional `fingerprint?: string`. Absence stays valid on every existing and archived ticket. | schema test |
| R2 | The fingerprint is an immutable identity projection: written at create/intake, never recomputed by move, evidence, reprioritize, archive, restore or reconcile. | store + CLI tests |
| R3 | Manual creates and upstream intake writes carry a fingerprint; service creates do not. | store + intake tests |
| R4 | `ticket.ts reconcile` is dry-run by default and mutates nothing without `--apply`. | CLI test (content + file-set + mtime) |
| R5 | Duplicate fingerprints under different ids are detected; `--apply` keeps the earlier `created_at` record and reallocates the later id. | unit + fixture-repo |
| R6 | The same id with divergent identity is detected as an id collision; `--apply` reallocates the later record and never overwrites either file. | unit + fixture-repo |
| R7 | Reallocation appends a `history[]` action entry (`action: id-reallocated`, actor, from, to, reason) and keeps the fingerprint byte-identical. | store test |
| R8 | Reallocation runs under the existing `withTicketLock`; no second lock mechanism exists. | design §3.5 + concurrency test |
| R9 | Missing fingerprints are reported as `unfingerprinted`; writing them requires the explicit `--apply --backfill` run. | CLI test |
| R10 | `/sync` runs `reconcile --check` read-only and blocks only on the classes ruled blocking; report-only at landing. | dev-sync test |
| R11 | `CURRENT_SCHEMA_VERSION` stays 1; no migration; every pre-existing and archived ticket stays valid. | schema test + suite |
| R12 | No database, index artifact, daemon or network path is introduced. | review + `grep` in §7.3 |

## 3. Design

### 3.1 Governance tickets stay canonical YAML in git (source of truth)

Governance tickets are decisions with an audit trail, and that trail is the `history[]` array in a text file that a reviewer can read in a PR. Git is the transport and the merge surface. The store's own rules assume this: `doneAtOf` deliberately ignores file mtime because a clone resets it (`scripts/helpers/ticket-store.ts:1589`), and archiving is a pure file move that never rewrites content (`:1620-1647`).

A database as the source of truth is rejected for governance tickets. The concrete failure mode is the one this design exists to fix: both machines write their own database file, the pair cannot be three-way merged, and git can only keep one blob. The losing side is discarded **wholesale** — every ticket in it, not one record — with no field-level conflict and no diff a human could read. The `history[]`-in-git property is lost at the same moment: an audit trail inside a binary blob can be overwritten but not reviewed, line-attributed or reverted. A text YAML conflict, by contrast, shows both identities and lets the operator keep both.

So: the YAML file remains the only source of truth. `reconcile` reads it, and any mutation it performs is a normal store write that git records like every other ticket change.

### 3.2 The `fingerprint` field

**Definition.**

```
fingerprint = "sha256:" + lowercase_hex(sha256(canonical))
canonical   = JSON.stringify([kind, project, subject])
```

`JSON.stringify` over a fixed 3-element array is the canonical form: element order is fixed, and JSON escaping means a title containing `|`, quotes, backslashes or control characters cannot forge a tuple boundary. No field is concatenated with a delimiter.

**Slot values.**

| Slot | Value | Rationale |
|---|---|---|
| `kind` | `"manual"` (the field is minted for manual tickets only, §3.3) | Keeps the identity namespace separate if a service fingerprint is ever added. |
| `project` | `ticket.upstream?.project ?? "-"` | An upstream ticket belongs to a spoke. The `-` sentinel is chosen because it cannot match either legal project namespace (`^co-[a-z0-9-]{1,40}$` / `^gw-[0-9a-f]{12}$`), so a plain manual ticket can never collide with a project-scoped one. |
| `subject` | Plain manual: `normalize(title)`. Upstream manual: `upstream.dedupe_key`. | See the ruling below. |

**Ruling — the upstream subject is `upstream.dedupe_key`, not `normalize(title)`.** Upstream tickets carry a generated title (`"Upstream request from co-deck"`). In the live store today, 79 of 298 tickets carry one of 13 such boilerplate title strings (one per filing project) — hashing the normalized title would declare every request from one spoke a duplicate of every other request from that spoke, an immediate and permanent false-positive cluster. The upstream block already maintains `dedupe_key`, a sha256 over `affected_paths` + `symptom` computed once at intake (`scripts/mcp-upstream-server.ts:1431`, written at `:1454/:1499/:1588/:1626`), and the intake's own dedupe/merge logic keys on it (`:1482`). Using it makes the fingerprint agree with the identity the intake already trusts. The `project` slot already separates spokes, so `dedupe_key` supplies the per-request dimension.

**Normalization rules (exact, applied in order).**

1. Reject a non-string, or a result that is empty after step 4: the ticket is `unfingerprintable` (§3.6).
2. `s.normalize("NFKC")` — fold compatibility forms (fullwidth ASCII, ligatures, superscript digits) so visually equivalent text hashes equally across input methods and platforms.
3. `s.toLowerCase()` — full Unicode simple lowercase. Deliberately **not** `toLocaleLowerCase()`: locale-sensitive casing makes the hash depend on the machine's locale (the Turkish dotted/dotless `i` is the canonical divergence), and a stored identity must not.
4. `s.replace(/\s+/gu, " ").trim()` — collapse every Unicode whitespace run (space, tab, newline, NBSP U+00A0, ideographic space U+3000) to one ASCII space, then trim. YAML `>-` folded scalars and block scalars arrive with folded newlines and indentation; this makes a title and its re-rendered form agree.

Not normalized, on purpose: punctuation, accents, emoji, case beyond lowercasing, and length. Stripping punctuation would merge distinct titles; accent folding (NFD + mark removal) would merge distinct names; truncation would merge distinct tickets. None of these has a consumer that needs it, and each silently widens the duplicate class.

**Stored form.** `fingerprint: "sha256:<64 lowercase hex>"` in the ticket YAML — 71 characters, self-describing, and exact to validate: `/^sha256:[0-9a-f]{64}$/`. Lowercase hex only, so two writers can never produce two spellings of one hash. The prefix is the algorithm version: if the projection ever changes, the new value uses a new prefix and a migration spec, never a silent recompute.

**Exclusions and why.**

| Excluded | Why it must not be in the identity |
|---|---|
| `id` | The id is exactly the thing that diverges across machines; including it makes the duplicate case undetectable by construction. |
| `created_at`, `history[]` | Per-event data. Including them makes the hash change on every transition and on every clock difference. |
| `status`, `attempts`, `result`, `error`, `evidence` | Mutable lifecycle state. Including any of them turns each move/close into a "different identity". |
| `priority`, `not_before`, `hub`, `description`, `sev`, `blocked_reason`, `upstream.triage/resolution` | Operator-set metadata that legitimately changes during a ticket's life. |

**Why not a full-file hash.** Every transition rewrites the file (`moveTicketUnlocked` appends to `history`, sets `status`, and on done sets `result`/`evidence` — `scripts/helpers/ticket-store.ts:1234-1263`). A full-file hash would therefore differ on every move, producing constant false drift against an unchanged identity. It also measures presentation: YAML line width, quoting style and key order differ between the two writers in this repo (`dump(ticket)` in the store vs `dump(ticket, { lineWidth: -1 })` in the intake), so two byte-different renderings of one ticket would hash differently.

**Why content-only hashing is not enough.** Hashing the title alone omits `kind` and `project`: the same sentence filed by two spokes, or a manual and a service ticket with the same text, would collide. Hashing the whole content reintroduces the timestamps and status that §"exclusions" removes. The projection must be exactly the identity-bearing triple and nothing else.

**Why the fingerprint is immutable.** It is written once, at create/intake. `move`, `content-ack`, `reprioritize`, `autoReadySev1`, `setUpstreamTriage`, `setUpstreamResolution`, `archive`, `restore`, `restore-file` and `reconcile` never touch it. Reallocation rewrites `id` and appends history; the fingerprint bytes stay identical. This is the property that makes a fingerprint comparable across a year of transitions.

### 3.3 Write points and scope

The field is minted for **manual tickets only** (`kind: manual`, which includes `U-` upstream tickets). Service tickets are gitignored instance records (`tickets/*.yaml` is ignored); they never cross a machine boundary, and two service tickets for the same service and inputs on the same day are legitimate separate work items, not duplicates. A service fingerprint would have to invent an identity the store does not have, so it is not minted.

Write points:

- `createTicketUnlocked` (`scripts/helpers/ticket-store.ts:1018-1101`) — add `fingerprint` to the explicit ticket object literal (`:1041-1058`) when `kind === "manual"`.
- Upstream intake (`scripts/mcp-upstream-server.ts`) — the ticket literals that already write `dedupe_key` (`:1454`, `:1499`, `:1588`, `:1626`). The implementer should grep `dedupe_key:` rather than trust this line list; every literal that persists a `U-` ticket needs the field.

Not a write point: `archiveTickets`, `restoreTicket`, `restoreTicketFile` (byte-identical copy — a pre-fingerprint file stays valid and is simply `unfingerprinted`), and every mutation listed in §3.2.

### 3.4 `ticket.ts reconcile`

**Grammar.**

```
ticket.ts reconcile [--check] [--apply] [--backfill]
```

- No flags: print the report and the plan (what `--apply` would do). Reads only; exit 0.
- `--check`: report only, no plan mutations, no locks. Exit code follows `TICKET_RECONCILE_MODE` (§3.7).
- `--apply`: execute the plan. Exit 0 when every finding was applied or is advisory; exit 1 when a blocking finding could not be applied (`unparseable`, `reallocation-incomplete`).
- `--backfill`: a modifier on `--apply` (§3.6). Without `--apply` it plans the backfill and writes nothing.
- `--check` and `--apply` are mutually exclusive.

**Scan.** Reuse the existing idiom, not a new one: `readdirSync` each directory in `storeScanDirs()`, keep `*.yaml` and skip `.tmp-` residue (the `nextSeqGuess` filter, `:898-908`), parse with `loadYamlCapped`, and `validateTicket` inside a per-file `try/catch` exactly as `findDuplicateByTitle` does (`:979-989`). A single corrupt file must not wedge the scan; it is reported, not thrown. `listTickets` is deliberately not used here because it validates strictly and throws on the first bad file.

Scope is all four directories: the fingerprint comparisons apply to manual tickets, while service and archived tickets still participate as **id occupants** for collision detection and allocation. This mirrors the allocator's namespace (`:888-911`) and `resolveTicketLocation`'s four-location ambiguity check (`:1139-1203`).

**Verdict matrix.**

| # | Condition detected in the tree | Verdict | `--check` class | `--apply` action |
|---|---|---|---|---|
| 1 | Two or more distinct ids carry the same fingerprint and at least one record is unacknowledged (amendment §12.1) | `duplicate` | **blocking** | Reallocate each unacknowledged record EXCEPT the keeper (a settled family's earliest member, §12.7) and write the mutual `duplicate-acknowledged` entry. A settled record is never renumbered again. |
| 1b | Two or more distinct ids carry the same fingerprint and every member is acknowledged (amendment §12.1) | `duplicate-acknowledged` | advisory | No write. Reported every run — a settled pair is never silent, and it never blocks. |
| 2 | One id exists in two or more locations with divergent identity (different fingerprint, or different oldest status entry) | `id-collision` | **blocking** | Keep the earlier `created_at` record; reallocate the later record. Never overwrite. |
| 3 | One id exists in two or more locations with identical fingerprint and identical oldest status entry | `duplicate-file` | advisory | No write. A stray copy is reported with both paths; removal is a human decision (the store never deletes a ticket). |
| 4 | Two manual tickets share a normalized subject but carry different fingerprints | `title-similar` | advisory | No write. Report with a truncated title and both ids. |
| 5 | A live governance manual ticket has no `fingerprint` (a ticket with no usable subject is reported `unfingerprintable`) | `unfingerprinted` | advisory | Writes only under `--apply --backfill` (§3.6). |
| 6 | A LIVE store file fails to parse or validate (including leftover conflict markers) | `unparseable` | **blocking** | No write; names the path and the parser/schema error. |
| 6b | An ARCHIVED file fails to parse or validate (historical schema age, e.g. a pre-cap prose field) (amendment §12.3) | `unparseable` | advisory | No write; names the path and the error. Archived history is immutable — demanding a repair would force rewriting a governance record. |
| 7 | None of the above | `ok` | pass | — |

`duplicate` and `id-collision` both preserve every record: one keeps its id, the other gets a new one and a history entry. Nothing is merged, deleted or overwritten, which is why reallocation is the right mechanical remedy for a blocking class.

Identity equality for row 2 uses two signals: the fingerprint, and the ticket's **origin** — its oldest surviving non-action history entry (`history[0]` on a live ticket; on a done ticket with a trimmed history, the oldest entry that remains). Two records with the same id, same fingerprint but different origins are two distinct creation events, i.e. a real id collision, not a stray copy. When **no fingerprint exists** (a store predating the field), the discriminator falls back to the stored content (`kind | title | service`) plus the origin, so the verdict never depends on the new field (amendment §12.2).

**Tie-break when choosing which record keeps the id** (deterministic, documented, clock-tolerant):

1. Earlier `created_at`, compared with `Date.parse` (not lexically — the store already learned this from mixed `Z` / `+09:00` timestamps, v1.12.0).
2. If equal: earlier origin `.at`.
3. If still equal: the record in the live store wins over an archive copy; then the lexically smaller id; then the lexically smaller path.

Clock skew between machines can therefore change *which* id survives, but never *whether both records survive*.

**Output shape** (report-only run):

```
Ticket identity reconcile — 4 finding(s) across 1,203 scanned file(s)
🔁 duplicate      T-20261206-002 and T-20261206-014 share fingerprint sha256:5f1d…c9a2
                  keep T-20261206-002 (created 2026-12-06T09:12:04+09:00)
                  reallocate T-20261206-014 → T-20261206-015
💥 id-collision   T-20261129-021 in tickets/governance and tickets/governance/archive differ
                  keep tickets/governance/T-20261129-021; reallocate the archive copy
⚠️  title-similar "Weekly external-deps drift scan" — T-20261107-006, T-20261114-004 (advisory)
📝 unfingerprinted 298 live governance ticket(s) — run 'reconcile --apply --backfill' (own change)
Plan: 2 reallocation(s), 0 backfill(s). Re-run with --apply to execute.
```

### 3.5 Reallocation mechanics

**Allocation.** The new id keeps the record's own date prefix and family (`T-` or `U-`); the date is the creation date and is part of the audit trail, so it is never rewritten to "today". The seq is `max(existing seq for that family+date across all four directories) + 1`. `nextSeqGuess` cannot be reused verbatim for this: its extraction regex is T-only (`/^T-\d{8}-(\d+)\.yaml$/`, `:905`) and would read every `U-` file as `NaN`. The reconcile allocator generalizes it to `/^([TU])-\d{8}-(\d+)\.yaml$/` and filters on the record's family and date.

**Write discipline.** Same idiom as `createTicketUnlocked` (`:1029-1100`), no new primitive:

1. Take the existing governance store lock: `withTicketLock(governanceDir, "reconcile", …)`.
2. Mutate the in-memory ticket: `id = newId`; append `{ at: kstIso(), action: "id-reallocated", actor: "reconcile", from: oldId, to: newId, reason: … }`; leave everything else, including `fingerprint`, untouched.
3. `validateTicket` before writing.
4. Write the new file with the candidate-existence guard + `linkSync` EEXIST retry loop, in the **same directory the record occupies now** — an archived record is reallocated inside its archive directory and is never promoted or moved between stores. A taken candidate is bumped, never overwritten.
5. Only after the new file exists, `unlinkSync` the old path.

The lock choice is deliberate: `withTicketLock(governanceDir, …)` is the same lock `archiveTickets` and `restoreTicket` take (`:1620-1670`), and their archive mutations happen under it. One lock object covers live governance and governance archive writes by every sanctioned writer. No pair lock is needed because reconcile never writes the service store. No new locking mechanism is introduced. `withTicketLock` is documented as not re-entrant, so the apply routine must not call another locking helper (`moveTicket`, `restoreTicket`, …) inside the locked section — it uses the store's private write path directly.

**Crash window.** Steps 4 and 5 are two operations. A crash between them leaves both files, which is safe in content terms (nothing is lost) but ambiguous to the next run. The reallocation marker disambiguates: the new file's history carries `from: <old id>, to: <new id>`. On the next `--apply`, a pair (old id, new id) with equal fingerprints where the new record carries exactly that marker is an interrupted reallocation, and the apply **completes step 5** — removes the source file. If the marker does not match exactly (wrong fingerprint, wrong ids, missing marker) nothing is touched and the finding is reported as `reallocation-incomplete` for a human. This is a provenance-checked completion, not a deletion heuristic.

**History entry.** Uses the existing action-entry shape (`ActionHistoryEntry`, `scripts/helpers/ticket-schema.ts:167-185`): non-empty `actor`, string `from`/`to`, optional `reason`. It is transparent to the chaining rules and to the `attempts` invariant (`:518-569`), and `repair-history` preserves it. Example:

```yaml
- at: '2026-12-06T12:04:11+09:00'
  action: id-reallocated
  actor: reconcile
  from: T-20261206-014
  to: T-20261206-015
  reason: duplicate fingerprint sha256:5f1d…c9a2 (kept T-20261206-002, earlier created_at)
```

The `reason` names the fingerprint, so the audit trail explains the renumbering without consulting this design.

**Idempotence.** After `--apply`, a second run finds no duplicate or collision: the fingerprints now sit under distinct ids, and the marker prevents re-detection of an interrupted run as a fresh duplicate.

### 3.6 `--backfill` (opt-in, own run)

`reconcile --apply --backfill` writes fingerprints to live governance tickets that lack one. Scope: `tickets/governance/` only — 298 files today. The archive (905 files) is deliberately out of scope: it is frozen history, re-rendering it adds a large diff for no detection value, and id collisions are still caught there because collision detection does not need fingerprints.

Why it must be its own deliberate run, never automatic:

1. It mutates 298 tracked files at once. That belongs in one reviewable, revertable commit, not smuggled into a `/sync` that also carries unrelated work.
2. A gate must be read-only. `/sync` step 3.89b (and `reconcile --check`) never writes.
3. The fingerprint is immutable. A wrong definition shipped in a backfill is expensive to correct; the operator should be able to read §3.2 and look at the diff before it exists in 298 tickets.

To keep the diff honest, backfill **inserts one line; it does not re-dump the document**. The store's writers render YAML differently (`dump(ticket)` here, `dump(ticket, { lineWidth: -1 })` in the intake), so a full re-dump would reformat long titles and folded prose across the corpus — a review-hostile diff that hides the one meaningful change. Procedure per file:

1. Read the raw text; find the first line matching `^id: ` at column 0 (all 298 live governance files carry `id:` on line 2).
2. Insert `fingerprint: sha256:<hex>` on the next line.
3. Re-parse; require that every field except `fingerprint` deep-equals the pre-edit parse and that `computeFingerprint(parsed) === written`. On any mismatch, leave the file untouched and report `backfill-refused`.
4. `validateTicket`, then write by temp + rename under the lock. An existing `fingerprint` is never rewritten.

A ticket without a usable subject is reported `unfingerprintable` and skipped.

### 3.7 Landing gate: `/sync` pre-commit band

New dev-sync step **3.89b**, inserted after 3.89 (skill-graph pre-convergence) and before 3.9 (spec-check). The number follows the band's existing suffixed-step convention (`3.85`, `3.87`, `3.88`, `3.89`, `3.94`, `3.95b`, `3.96c`, `3.97`). It runs:

```
bun scripts/ticket.ts reconcile --check
```

Read-only and lock-free, per the 3.x band's stated contract (gates never write the store). It may therefore report a snapshot that a concurrent create has already changed; the next sync re-runs it. The step is guarded on `scripts/ticket.ts` existing — `dev-sync.ts` is delivered to L1/L2, ticket machinery is L0-only (AGENTS.md §3.7.5), so a project copy skips cleanly. The existing `lifecycle-sync-audit.ts` Check X allowlist already carries `dev-sync:ticket` for this L0-only cross-reference class; no audit change is expected, but the implementer should confirm it.

**Precondition arm (same-path conflicts).** Before scanning, `--check` runs `git ls-files -u -- tickets/governance` (skipped outside a git work tree). Any unmerged path is a blocking `unmerged` finding: "resolve the merge, keep both identities where they differ, then run `reconcile --apply`". This is the only moment the same-path loss is detectable, and the gate uses it. Once a human has resolved the conflict by picking a side, reconcile cannot recover the dropped identity — stated as a risk in §10, not papered over.

**Mode.**

| `TICKET_RECONCILE_MODE` | Behaviour |
|---|---|
| `report` (default; unset/empty means this) | Print every finding. Blocking classes are labelled `BLOCKING (would fail under enforce)`. Always exit 0. |
| `enforce` | Exit 1 when any blocking finding exists; advisory findings never fail the gate. |
| anything else | Loud usage-style failure naming the two legal values. |

Same posture as `TICKET_LOCK_MODE` and `TICKET_EVIDENCE_MODE`: an environment switch, owned by the wrapper, that fails loudly on a typo rather than silently choosing a mode. It is read inside `ticket.ts reconcile`, so a manual run and the gate obey one definition.

**Blocking / advisory split.**

| Class | Gate | Why |
|---|---|---|
| `id-collision`, `duplicate`, `unparseable`, `unmerged` | **blocking** | Each has either a lossless mechanical remedy (`--apply` reallocates, both records survive) or must be fixed before any ticket write can be trusted (a conflicted/corrupt file). Landing two tickets under one id or losing one silently is the exact defect this design exists to prevent. |
| `title-similar`, `duplicate-file`, `unfingerprinted` | advisory | No safe mechanical remedy: title similarity is a heuristic (upstream boilerplate makes it noisy), removing a stray file is destructive, and every legacy ticket is unfingerprinted until the backfill lands — blocking on that would break every sync on day one. |

**Why not the git pre-commit hook.** `scripts/hooks/pre-commit.ts` carries no `@l2-propagate: false`; it is delivered to templates, where neither `scripts/ticket.ts` nor a ticket store exists. Wiring an L0-only store gate into a propagated hook would need a presence guard and would ship workspace-only machinery into every project. The gate belongs to the L0-only pipeline (`dev-sync.ts`), beside 3.87/3.88/3.9, which is exactly where the existing ticket-store gates live. Residual risk: a raw `git commit` bypasses 3.89b; `bun scripts/ticket.ts reconcile --check` is the manual equivalent, and the `doctor` arm (§3.8) keeps the counts visible. `/sync` is the mandated commit path (skills/sync), so the bypass is an operator error, not a silent default.

### 3.8 `doctor` arm (report-only)

One block after the drift arms (`scripts/ticket.ts:796-947`), count-always style:

```
Ticket identity: 0 duplicate, 0 id-collision, 0 unparseable, 298 unfingerprinted (run 'ticket.ts reconcile --check').
```

Zero case prints `No ticket identity findings.` Never mutates, never changes the exit code. This is the soak-data surface for `report` mode and the detection backstop for a raw-commit bypass.

### 3.9 Schema sequencing and version bumps

The completion-evidence change lands first (its §3.7: `ticket-schema.ts` 1.15.0, `ticket-store.ts` / `ticket.ts` 1.23.0). This design builds on it:

| File | From → To | Change |
|---|---|---|
| `scripts/helpers/ticket-schema.ts` | 1.15.0 → **1.16.0** | `fingerprint?: string` on `Ticket`; `normalizeIdentityText()`; `computeFingerprint(ticket)`; validate-when-present. `CURRENT_SCHEMA_VERSION` stays 1. |
| `scripts/helpers/ticket-store.ts` | 1.23.0 → **1.24.0** | Write at manual create; `scanTicketIdentity`, `planTicketReconcile`, `applyTicketReconcile`, `backfillFingerprints`; reallocation under the existing lock. |
| `scripts/ticket.ts` | 1.23.0 → **1.24.0** | `reconcile` subcommand + mode resolver + `doctor` arm; usage line. |
| `scripts/mcp-upstream-server.ts` | 1.19.0 → **1.20.0** | Fingerprint on the `U-` ticket literals. |
| `scripts/dev-sync.ts` | 1.61.2 → **1.62.0** | Step 3.89b. |
| `scripts/SCRIPTS.md` | — | Registry rows for the five scripts. |
| `docs/VERSION_MANIFEST.md` | — | Regenerate (`bun scripts/generate-version-manifest.ts`). |

The two fields are independent: `evidence` records what backed a closure, `fingerprint` records what a ticket *is*. There is no interaction and no cross-field invariant. The only coupling is the shared files and their version lines, hence the serial landing order. If the evidence change slips, this design rebases onto whatever version those files carry at landing time and bumps its own minor from there.

The usage line at `scripts/ticket.ts:1153-1157` must gain `reconcile`: `scripts/validate-ticket-doc-commands.ts` parses the subcommand set from that line and fails governance docs that name a non-existent `ticket.ts` subcommand.

### 3.10 Performance envelope

Measured on this worktree (darwin arm64, Bun 1.4.5), §1.3: **1,203 files / 2.2 MiB → 224 ms** for a complete readdir + parse, 15 ms for raw I/O alone. The gate runs once per `/sync`; `reconcile` runs only when invoked. A quarter-second is invisible beside the 3.x band's audit and test steps.

The scan is a full, honest scan every time: it reads every file, so a stale or partial view is impossible by construction. That is the property a cache would have to re-earn.

**Envelope.** A full scan stays the right implementation up to roughly **10,000 files / ~20 MiB / ~2 s** on this class of machine (about 8× today's corpus). Beyond that the cost becomes visible in the sync path and starts competing with the band's budget. At that point the correct change is to run `reconcile` as a scheduled or manual job, or to introduce a derived cache — and only the latter would need a freshness/corruption story. Neither is in this design, and the threshold is recorded so a future reader knows what would have to change rather than guessing.

## 4. Rejected alternatives

### 4.1 Rejected alternative — database-backed index

A derived database index (a binary store rebuilt from the YAML files, with a refresh command and a staleness check) was considered for the scan and rejected. Stated plainly:

- **It adds a second source of truth.** Even labelled "derived", it holds a copy of ticket identity that can drift from the YAML. Every drift class this repo has already paid for — stale mirror, unrefreshed cache, a rebuild that silently skipped a directory — becomes possible again. The file scan cannot drift from the files because it *is* the files.
- **It needs a rebuild and staleness story the scan does not.** When is the index fresh? Which mtime? What happens when the process dies mid-refresh, or two checkouts rebuild concurrently? Each answer is a new failure mode, a new diagnostic, and a new test surface for a query that takes 224 ms.
- **The volume does not justify it.** Hundreds of files, ~2.2 MiB, a quarter second. The create path already performs a comparable scan on every ticket creation.
- **It adds a binary artifact to a workspace whose governance records are plain text precisely so they can be reviewed, diffed, merged and reverted.** Opaque binary content reaching the tree — even through a force-add, a template copy, or a stray commit — is a known review and history hazard; this design must not reintroduce that class for a caching win it does not need.
- **It would not travel.** The ticket machinery is L0-only (`@l2-propagate: false`); a database index brings an engine dependency and its lifecycle (schema, migrations, platform binaries) that no delivered project inherits. Any future project-local store following this pattern would have to re-implement the index rather than reuse a file scan.

The measured envelope in §3.10 is the tripwire: if the corpus ever outgrows it, a derived cache becomes a real option with its own design. It is not one now.

### 4.2 Other rejected options

| Option | Why rejected |
|---|---|
| A database as the **source of truth** for governance tickets | Binary blobs cannot be diff-reviewed, three-way merged or line-attributed; both machines' writes are irreconcilable and git keeps one blob, discarding the other side wholesale. The `history[]` audit trail must live in reviewable text (§3.1). |
| Full-file content hash as the identity | Changes on every transition and on every writer's YAML formatting; constant false drift (§3.2). |
| Title-only hash (no `kind`/`project`) | Collides across spokes and across ticket kinds; omits the namespace that makes identity meaningful (§3.2). |
| Sidecar identity file (e.g. one JSON map beside the store) | A second source of truth that can drift, cannot ride a file through archive/restore moves, and creates a merge hotspot worse than the per-ticket files it describes. |
| The id (or the path) as identity | That is precisely the value that diverges across machines. |
| Reallocate by deleting the later duplicate | Destroys its history and breaks every citation of its id. Reallocation keeps both records and the audit trail (§3.5). |
| Make `createTicket` refuse a fingerprint collision | The colliding file is in another checkout and invisible; the local EEXIST backstop cannot see it. Reconciliation is necessarily post-merge (§3.4). |
| Auto-backfill inside `--check` or `/sync` | A gate must be read-only, and a 298-file mutation deserves its own reviewable change (§3.6). |
| Global git pre-commit hook as the gate | The hook is delivered to templates that have no ticket store; an L0-only gate belongs in the L0-only pipeline (§3.7). |
| Replace `T-YYYYMMDD-NNN` with UUID/ULID | Changes the id grammar, breaks chronology, every citation and `nextSeqGuess`; explicitly a non-goal (§9). |
| Cross-machine lock or reservation service | Requires network coordination and a daemon; a non-goal (§9). Fingerprints + post-merge reconcile solve the same problem without a live dependency. |

## 5. Backward compatibility

- **No migration.** `fingerprint` is optional. `CURRENT_SCHEMA_VERSION` stays 1, following the v1.10.0 (`sev`/`blocked_reason`), v1.11.0 (`hub`), v1.13.0 (`description`) and v1.15.0 (`evidence`) tolerance precedent. Every existing and archived ticket validates unchanged.
- **Archived tickets stay valid and readable.** Archive is a pure file move; the field rides along. Pre-fingerprint archived tickets are simply not compared (backfill is live-only) and are not listed as `unfingerprinted`.
- **Byte-identical restores stay valid.** `restoreTicketFile` re-materializes old bytes; a pre-fingerprint file remains readable and is reported as unfingerprinted if it lands in the live store.
- **An older checkout** that does not know the field still writes valid tickets — it simply omits it. After merge those are `unfingerprinted` and the next backfill picks them up. Nothing is lost and nothing is rejected.
- **Reallocation preserves resolvability.** The new id is a normal `T-`/`U-` id; the old id no longer resolves, and its history entry names the successor. Citations of the old id become "not found" — the same outcome as any id that was never created — while `doctor`'s drift arm and the `id-reallocated` reason make the renumbering traceable.
- **Existing tests.** Create paths now persist one more key. Tests that assert a created ticket's full object shape (`toEqual`) gain one expected field; tests that read specific fields are unaffected. Fixtures asserting an exact created YAML/object must be updated, never the assertion's intent. `doctor` output gains one line, so snapshot-style doctor tests need that line added.
- **Fleet and variants untouched.** All five scripts are workspace-root-only or guarded; `ticket.ts`, `ticket-store.ts` and `ticket-schema.ts` carry `@l2-propagate: false`. `dev-sync.ts` skips step 3.89b where `scripts/ticket.ts` is absent.

## 6. Staged rollout

The repo's own precedent is uniform: a new gate that can refuse an existing flow lands report-only first. `TICKET_EVIDENCE_MODE` ships `shadow` and defers `enforce` (`2026-12-06-ticket-completion-evidence-design.md` §3.3/§6); the dev-sync 3.87 drift gate ships AMBIGUOUS as non-fatal after its first fatal rollout flagged seven ids that were not losses (`2026-11-27-ticket-store-drift-and-nextid-design.md` §3.3); lock v2 ships `auto` with the status-quo fallback. Reconcile follows the same shape.

| Stage | Action | Exit criterion |
|---|---|---|
| 0 — land (report-only) | Ship the field, the create/intake writes, `reconcile`, the `doctor` arm, and dev-sync step 3.89b with `TICKET_RECONCILE_MODE` defaulting to `report`. | All tests green; the step prints across two full weekly sync cycles; every blocking finding at gate time is explained (a real collision or a fixed one); zero unexplained blocking findings. |
| 1 — backfill | `reconcile --apply --backfill` as its own PR; `unfingerprinted` drops to 0 in the live store. | One-line-per-file diff verified on a sample; `reconcile --check` exits with no `unfingerprinted` findings on the live store. |
| 2 — enforce | Flip the code default to `enforce` (or set it in the sync wrapper) after stage 0's criteria and stage 1's completion. | A full nightly cycle lands with no blocking finding; the env override still forces `report` for a stuck case. |

**Enforce deferred (2026-12-07)**: `TICKET_RECONCILE_MODE` stays `report`; the flip is owned by T-20261206-003, not evaluable before 2026-12-13 and only when stage 0's criteria and the stage-1 backfill are complete — the flip has not happened.

Rollback is trivial at every stage: `TICKET_RECONCILE_MODE=report`, or remove the step. Reallocation cannot be un-done by config, but it is lossless (both records keep existing) and every renumbering is in history. Residue from a full code rollback is the `fingerprint` key, which pre-change code tolerates as an unknown key.

## 7. Test plan

### 7.1 Unit

Fingerprint (`tests/unit/ticket-fingerprint.test.ts`, new):

1. Stable across: case change, extra spaces, tabs/newlines, NBSP and U+3000, NFKC fullwidth forms, YAML `>-` re-render of the same title.
2. Distinct for: different `project`, different `kind`, a punctuation-only difference, an accent difference.
3. Upstream: two `U-` tickets with the same boilerplate title and different `dedupe_key` values get different fingerprints; the same `dedupe_key` gets the same one.
4. Stored form: `^sha256:[0-9a-f]{64}$`; a non-string/empty subject yields `unfingerprintable`, not a hash.

Schema (`tests/unit/ticket-schema.test.ts`):

5. Accept absent; accept a valid value; reject wrong prefix, wrong length, uppercase hex, non-string.
6. A legacy seed without the key validates and `CURRENT_SCHEMA_VERSION` is still 1.

Store (`tests/unit/ticket-store.test.ts` or the new file):

7. `createTicket` with `kind: manual` writes the field; `kind: service` writes none.
8. Every mutation (`move`, done + evidence, `reprioritize`, `archive`, `restore`) leaves the fingerprint bytes unchanged.
9. Reallocation: same date prefix, family preserved, seq = max+1; action entry present with actor/from/to/reason; fingerprint unchanged; `created_at` unchanged; old file removed; the rewritten ticket passes `validateTicket`; `repair-history` keeps the action entry.
10. Never overwrite: pre-create the candidate new path → the allocator bumps.
11. Idempotence: a second `--apply` is a no-op.
12. Crash-window completion: both files + matching marker → source removed; mismatched marker → `reallocation-incomplete`, nothing touched.

CLI (`tests/unit/ticket-reconcile.test.ts`, new; subprocess with `TICKET_WORKSPACE_ROOT`, the `ticket-archive.test.ts` harness):

13. Dry run writes nothing (file set, content and mtime compared).
14. `--check` in `report`: blocking findings present, exit 0, no writes.
15. `--check` in `enforce`: blocking → exit 1; advisory-only → exit 0.
16. Invalid mode value: loud failure naming `report|enforce`.
17. `--backfill` without `--apply` writes nothing and prints the plan; with `--apply` it inserts exactly one line per file (line-array diff), re-parses to the same document plus the field, and refuses (`backfill-refused`) on an injected mismatch.
18. `--apply` + `--backfill` on an already-fingerprinted file changes nothing.
19. `doctor`: counts appear; zero case prints the clean line; stores unchanged.

### 7.2 Fixture-repo integration (two-machine simulation)

`tests/unit/ticket-reconcile-fixture-repo.test.ts`, new. Build a temp git repo with `tickets/governance/`, two branches from one base, fixed clock injection.

- **Clean-merge duplicate (different paths, one identity).** Machine A creates `T-…-001` for title X. Machine B first creates an unrelated `T-…-001` decoy then title X as `T-…-002`. Merge B into A: clean (different paths). Assert `--check` reports one `duplicate` (same fingerprint, ids 001/002) and exits 1 under enforce; `--apply` keeps the earlier `created_at` record and reallocates the other to `T-…-003`, appending the marker; both ids resolve, fingerprints are equal, `--check` afterwards is `ok`.
- **Conflicted merge (same path, two identities).** Machine A creates `T-…-001` for title X; machine B creates `T-…-001` for title Y. `git merge` conflicts. Assert `--check` reports `unmerged` from `git ls-files -u` and blocks; then resolve by materializing both sides (A at `T-…-001`, B restored through `restore-file` at a free id), assert `--check` settles and `--apply` is a no-op if the ids already differ. This arm exists to pin the gate's behaviour at the only moment the same-path loss is visible.
- **Id collision without git (two locations, divergent identity).** Same id in `tickets/governance/` and `tickets/governance/archive/` with different fingerprints: `--check` blocks; `--apply` reallocates the later record inside the archive and never overwrites the live one.
- **Unparseable.** A file with leftover `<<<<<<<` markers: `--check` blocks with the path and the parser error; `--apply` writes nothing.

### 7.3 File-based-only assertion

Review check, not a runtime test: the implementation diff adds no embedded-database dependency, no generated index file and no new binary artifact under `tickets/`. `git diff --name-only` must show only TypeScript, Markdown and test files, and `tickets/` must gain no new path class beyond `*.yaml`, the two archive directories and the existing lock objects.

## 8. Files the implementer must touch

| File | Action |
|------|--------|
| `scripts/helpers/ticket-schema.ts` | `fingerprint?: string` on `Ticket`; `normalizeIdentityText()`; `computeFingerprint(ticket)`; validate-when-present; changelog + `@version` 1.16.0. `CURRENT_SCHEMA_VERSION` stays 1. |
| `scripts/helpers/ticket-store.ts` | Write at manual create (`createTicketUnlocked`); `scanTicketIdentity` / `planTicketReconcile` / `applyTicketReconcile` (+ the backfill primitive it drives); reallocation and acknowledgement under `withTicketLock`; changelog + `@version` 1.24.0. The standalone `backfillFingerprints` export is superseded by amendment §12.4. |
| `scripts/ticket.ts` | `reconcile` subcommand (`--check` / `--apply` / `--backfill`), `TICKET_RECONCILE_MODE` resolver, usage line, `doctor` arm; changelog + `@version` 1.24.0. |
| `scripts/mcp-upstream-server.ts` | Fingerprint on every `U-` ticket write literal (grep `dedupe_key:`); changelog + `@version` 1.20.0. |
| `scripts/dev-sync.ts` | Step 3.89b (guard on `scripts/ticket.ts`); changelog + `@version` 1.62.0. |
| `scripts/SCRIPTS.md` | Registry rows for the five scripts (version + changelog text). |
| `docs/VERSION_MANIFEST.md` | Regenerate. |
| `tests/unit/ticket-fingerprint.test.ts` | New — §7.1 items 1-4, 7-12. |
| `tests/unit/ticket-reconcile.test.ts` | New — §7.1 items 13-19. |
| `tests/unit/ticket-reconcile-fixture-repo.test.ts` | New — §7.2. |
| `tests/unit/ticket-schema.test.ts` | Shape and legacy cases (§7.1 items 5-6). |
| Existing store/doctor tests | Add the new key to full-object expectations and the new `doctor` line where snapshotted. |

No new helper module, no new dependency, no store format migration, no database.

## 9. Non-goals

- No database, index artifact, cache or derived store of any kind (§3.10, §4.1).
- No migration of the service-ticket store to a database (separate spec).
- No daemon, server, watcher or background process.
- No network coordination, cross-machine lock, reservation service or NFS support.
- No change to the id grammar (`T-YYYYMMDD-NNN` / `U-YYYYMMDD-NNN`) or to id chronology.
- No change to archive semantics, the dwell rule or archive layout.
- No merge, deletion or content rewrite of a duplicate ticket — reallocation only.
- No enforcement of `unfingerprinted` and no automatic backfill.
- No change to the service store's identity (service tickets get no fingerprint).
- No change to `DuplicateTicketError` or the create-time duplicate refusal.

## 10. Risks

| Risk | Mitigation / acceptance |
|---|---|
| A same-path conflict resolved by hand can still drop one identity, and reconcile cannot see the loser afterwards. | The gate blocks on `unmerged` paths before resolution; the risk section states the residual plainly. Git's merge stage blobs (`git show :2:<path>` / `:3:<path>`) keep the dropped content recoverable until the merge commit is discarded. |
| False duplicates: two genuinely different tickets with the same normalized subject and project. | This is already the create-time refusal rule (`DuplicateTicketError`, exact normalized title), so reconcile is consistent with existing behaviour. `--apply` reallocates rather than deletes, so the worst case is a confusing renumber, not data loss. Upstream tickets are keyed on `dedupe_key`, removing the largest noise source. |
| Clock skew between machines decides which id survives. | Both records survive; only which one keeps the old id changes. Tie-break is documented and deterministic per-machine. |
| The fingerprint definition is found to be wrong after 298 tickets carry it. | Immutability plus the versioned prefix: a new definition uses a new prefix and a migration spec. Backfill is a separate reviewable run precisely so this is caught before the field lands everywhere. |
| Backfill diff noise or corruption. | Line insertion, not re-dump, with a deep-equality + recompute check per file and a `backfill-refused` path (§3.6). |
| Scan cost grows past the envelope. | §3.10 records the measured baseline and the ~10,000-file / ~2 s tripwire; the response is a scheduled job or a derived cache with its own design, not a database in the commit path. |
| A concurrent create runs during `--check`. | `--check` is lock-free by design (the 3.x band is read-only/lock-free); the report may be stale by one ticket and the next sync re-runs it. `--apply` holds the store lock. |
| A raw `git commit` bypasses step 3.89b. | `/sync` is the mandated path; `reconcile --check` is runnable manually and `doctor` keeps the counts visible (§3.7). |
| `writeTicketAtomic` on reallocation re-renders the moved file's YAML. | Accepted: the file's id and history genuinely changed, and it is one file per reallocation. Backfill, which touches hundreds of files, avoids the re-dump (§3.6). |

## 11. Open questions (approval gate)

1. **When does `enforce` become the default?** Design ruling: only after stage 0's exit criteria (two full weekly cycles, zero unexplained blocking findings) and stage 1's backfill. The default flip is its own decision record, matching the evidence design's deferred default flip.
2. **Does `unfingerprinted` ever become blocking?** Design ruling: no. New manual tickets always carry the field, so the count decays naturally; keeping it advisory means a writer that forgets the field produces a visible finding, not a blocked sync.
3. **Is the archive backfilled?** Design ruling: no (live store only). The archive is frozen history; id collisions are still detected there. Revisit if the archive ever needs duplicate detection.
4. **Is the upstream subject `dedupe_key` or `normalize(symptom)`?** Design ruling: `dedupe_key` — it is the intake's own maintained identity and is already immutable; `symptom` is requester prose. Confirmed against 79 boilerplate-titled live tickets that would otherwise collapse into 13 false duplicate clusters.
5. **Does the `doctor` arm ship with this design?** Design ruling: yes, report-only. It costs one block, supplies the soak data for `report` mode, and covers the raw-commit bypass.

## 12. Amendment (2026-12-06, post-QA)

Five defects were found in the first implementation of §3.4–§3.6. The rulings below amend the sections named; everything else stands.

### 12.1 A renumbered duplicate is acknowledged, never silently suppressed

§3.5's idempotence claim was wrong as implemented: reallocation rewrites `id` and appends `history`, but R7 keeps `fingerprint` **byte-identical**, so a settled pair still shares one identity. Treating the `id-reallocated` marker as an exemption therefore made the pair permanently invisible — a later cross-checkout report with the same identity (the exact defect this design exists to catch) produced zero findings and `/sync` printed a clean line.

Ruling:
- The marker is **not** an exemption. Only the crash-window residue is consumed silently: a marker whose `from` record is still present with the same fingerprint (§3.5 completion).
- When `--apply` settles a `duplicate`, it writes an explicit `duplicate-acknowledged` action entry on **both** records — each names the counterpart id and the shared fingerprint (`from: <this id>`, `to: <counterpart id>`, `reason: "fingerprint sha256:… — acknowledged as a distinct ticket"`). Writing both sides makes the pair readable from either record and survives one side being archived; a crash between the two writes still leaves one usable acknowledgement.
- Detection treats a pair as acknowledged when **either** side names the other for the same fingerprint. An acknowledged pair is reported as `duplicate-acknowledged` — advisory, never blocking, and never silent (the reconcile report prints it and `doctor` counts it). Any unacknowledged record in a fingerprint group keeps the group `duplicate` (blocking), so a newly arrived third report is still caught and renumbered.

Consequence, accepted: every settled pair reports one advisory line for as long as both records exist. That is the cost of not suppressing detection; the line is the audit trail that the two ids were deliberately reconciled.

### 12.2 Id-collision detection must not depend on the fingerprint

§3.4's identity comparison hashed the fingerprint slot, so two pre-fingerprint records under one id compared as `<none>|origin`. Two genuinely different tickets that tied on `created_at` and status were therefore declared a stray copy (`duplicate-file`, advisory, exit 0) instead of a collision (blocking) — losing the blocking severity in exactly the legacy stores least able to notice it. Without a fingerprint the discriminator is now the stored content: `kind | title | service`, plus the origin. The verdict no longer depends on the new field.

### 12.3 An archived record's `unparseable` verdict is advisory

A live store containing a record no command can read is untrustworthy — every subsequent write is suspect — so a live `unparseable` stays blocking. An **archived** record is immutable history: it left the live store through a pure move and is never rewritten. Demanding a repair would force rewriting a governance record (a worse outcome than reporting it), and it made `enforce` unreachable for a store that already contains one historical schema-age outlier (`tickets/governance/archive/T-20261113-002.yaml`, a 3,271-char `description` predating the 2,000-char cap). Severity therefore follows the file's location: live blocks, archive is advisory. `--apply`'s exit-1 class narrows to a blocking (live) `unparseable` and `reallocation-incomplete`.

### 12.4 One backfill guard, on the path that exists

`backfillFingerprints()` was exported but never called and untested, while the CLI's `--apply --backfill` path lacked the "refuse on a partially unreadable store" guard. The dead export is deleted; the guard now lives on the single surviving path (`applyTicketReconcile`): a live unparseable record refuses the whole backfill (`backfillRefusal`, nothing written), while an archived one does not withhold it (§12.3).

### 12.5 `doctor` counts the acknowledged pairs

§3.8's line gains the `acknowledged` count; the all-zero case still reads `No ticket identity findings.` It is advisory: `doctor` still never mutates and never changes the exit code.

### 12.6 Provenance prose carries the abbreviated fingerprint; every settlement write is guarded

The `id-reallocated` and `duplicate-acknowledged` reasons embedded the full 64-hex fingerprint. That is exactly the shape the ADR-0110 content classifier flags as `P:long-hex` (an ACK-class finding), so under `AIWS_TICKET_CONTENT_PATTERNS_MODE=enforce` a settlement aborted mid-run (`write blocked: P:long-hex@history[1].reason#1`, exit 1). The run was safe — nothing lost, a re-run was a no-op — but it made the feature unusable in the mode that matters.

Ruling: provenance prose uses the abbreviated form the CLI already displays (`sha256:5f1d…c9a2`, one shared `shortFingerprint()` formatter) and never the full hash. The full value lives only in the `fingerprint:` data field, which is not a prose surface (the classifier scans `title`, `description`, `result`, `error`, `blocked_reason`, `evidence`, `upstream`, and `history[].note|reason` — not `fingerprint`). Acknowledgement detection compares through the same formatter, so the match stays exact.

Separately, the reallocation path wrote through the raw `linkSync` idiom without calling `guardTicketWrite`, while the keeper's acknowledgement went through `writeTicketAtomic` (guarded) — an asymmetry that let a denylisted token ride the loser's write unclassified. Both sides of every settlement are now guarded identically. The abbreviation does not weaken the guard: a genuinely sensitive token elsewhere in the reconciled ticket still blocks the write.

### 12.7 The keeper is pinned by creation order; a settled record never moves again

Keeper selection used the earliest `created_at` over the whole group, so a third record arriving with an older `created_at` stole the anchor and renumbered BOTH settled members (`001→010`, `003→011`). Data was preserved and the run was idempotent, but ids are cited in memory logs and tickets, so the churn is unacceptable.

Ruling:
- Settled = this record and another live record acknowledge each other for the same fingerprint (§12.1). A settled record is never reallocated again.
- Keeper = the earliest SETTLED member when a settled family exists (the anchor does not move), otherwise the earliest under a stable total order: `created_at`, then the ORIGINAL sequence embedded in the id (the marker's `from` id for a renumbered record — never the current, renumbering-derived sequence), then the path. The order is total and insertion-stable, so adding a record never reorders the existing ones.
- A new same-identity record is therefore the one that is reallocated, and it is renumbered once: it is acknowledged against the keeper in the same write, so the next run reports the family as acknowledged instead of moving it again.
