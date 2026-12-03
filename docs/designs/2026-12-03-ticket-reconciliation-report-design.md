# Design: Read-only ticket reconciliation report

- **Status:** implemented
- **Scope:** workspace root (L0), governance tickets
- **Date:** 2026-12-03

## Problem

Governance tickets are Git-tracked, whereas each worktree also carries its own
uncommitted and untracked records. A worktree on an old branch can therefore
show a different state from the current remote-tracking branch. An existing
`mirror-store --absent-only` copies missing files and deliberately leaves
conflicts; it must not be mistaken for reconciliation. Some existing local
archive records have text which has been redacted remotely. Replacing remote
content from an old local record could restore private data.

## Decision

Provide `bun scripts/ticket-reconcile-report.ts [--workspace <root>] [--ref
<commit-or-ref>] [--json]` as a **read-only** L0 diagnostic. It pins the
reference to an immutable commit before enumerating tracked governance files,
compares live and archived paths with regular local files, and never fetches,
stages, edits, copies, or merges tickets. The default reference is
`origin/main`, which is a local tracking ref and must be refreshed separately.

Classify each path as byte-identical, local-only, reference-only, local history
extension, reference history extension, or divergent. History extension is an
observation, not evidence that replacement is safe: separately flag whether
any other field differs and never print title, result, description, or other
field values. A prefix comparison cannot establish that a privacy redaction or
local evidence may be discarded. A separate stable-metadata flag excludes
workflow fields including result, but does not authorize replacing them; result
may itself hold unique evidence. Archive moves appear as separate paths and
must be reviewed as such. Refuse invalid references, malformed ticket identity,
status or structurally malformed history, symlinks and unreadable or changing
local files. This is not full ticket-schema validation: it does not prove
history chains, event ordering, or status consistency.

The reference snapshot is consistent; the local walk is best effort and is
not a transaction across the store. Ancestor and directory identity checks
detect persistent replacement, but path-based traversal cannot exclude an
adversarial swap-and-restore between checks; run only on a trusted, quiescent
local workspace. Action-history values follow the existing open-string schema;
their domain-specific meaning is not validated by this report. It must not be
used as an apply plan. The
existing explicit pair-locked mirror and conflict refusal remain unchanged; no
implicit cross-worktree store sharing or automatic merge is introduced.

## Acceptance

1. A fixture exercises each classification without changing local files.
2. Differing metadata is flagged even when one history extends the other; no
   sensitive ticket values appear in JSON or text output.
3. Invalid IDs, missing references, malformed YAML and symlinks fail closed.
4. The output identifies the pinned reference and describes the local snapshot
   and prefix limitations; it never claims remote origin is current without a
   fetch or that a divergent ticket is safe to overwrite.
5. Existing ticket creation, store locking, and mirror behavior are unchanged.

## Limits

This report diagnoses divergence; it does not reconcile or synchronize the
stores. Resolving divergent evidence and choosing a canonical source require a
separate reviewed and lock-aware change. Service tickets are deliberately
Git-ignored and are outside the reference comparison.
