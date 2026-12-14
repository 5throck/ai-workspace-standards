# Ticket batch: link-checker transport, session-review carry-forward, detached-HEAD marker

**Spec id:** `2026-12-14-ticket-batch-link-checker-and-session-review-fixes-design`
**Status:** implemented
**Source:** ticket batch (T-20261213-001, U-20261214-001, U-20261214-002, U-20261214-003)
**Date:** 2026-12-14

## 1. Purpose

One sync run carries four independently reported defects that all fail quietly:
a link checker that reports a live link as broken, a session-review re-derivation
that deletes what an earlier run wrote, a memory marker keyed on the literal
string `HEAD`, and a structural warning that fires on nearly every touched skill.
None of the four changes a documented contract; each removes a false signal or a
lost record. The gate adjudication recorded with them (DEC-20261214-01) is
included because the same run read the soak evidence for T-20261206-003.

## 2. Requirement set

| Id | Source | Requirement |
|----|--------|-------------|
| R1 | T-20261213-001 | Select the HTTP transport per request, so a redirect that crosses http↔https is fetched with the module that matches the hop; keep a usable failure reason without leaking headers or credentials. |
| R2 | U-20261214-001 | A same-day re-derivation with an empty findings list must not drop the prior block's `## Structural Findings (session-modified skills)` section, and a run that does have findings must not duplicate it. |
| R3 | U-20261214-002 | The memory session marker must never carry `branch=HEAD`; a detached checkout gets a real ref-like stable key. |
| R4 | U-20261214-003 | The governance-record version check must apply only to records that actually carry a `## Changelog` or `## Version History` heading. |
| R5 | T-20261206-003 | Adjudicate the `TICKET_EVIDENCE_MODE` / `TICKET_RECONCILE_MODE` flip against the stricter design gate and record the ruling. |

## 3. Design

### 3.1 R1 — per-hop transport (`templates/common/scripts/handbook/check-external-links.ts`, 1.3.2)

`checkUrl` selected its transport once from the first URL
(`parsed.protocol === "https:" ? https : http`), then reused it for every
redirect hop. An `http → https` (or the reverse) redirect called
`http.request` against an `https` URL or the reverse, which fails as a transport
error and is reported as a dead link.

The transport is now chosen inside `performRequest` from `urlObj.protocol`
through an exported `transportFor(protocol)` helper. The helper returns `null`
for a scheme the checker cannot fetch, so the failure is explicit rather than a
silent default.

Failure reporting: the `"ERROR"` string result becomes a `CheckFailure`
carrying `{ status: "ERROR" | "TIMEOUT", reason, redirectChain }`. `reason`
prefers the Node error code and otherwise sanitizes the message — URLs replaced
with `<url>`, control characters removed, capped at 120 characters — so a
request header or a credential in a URL never reaches the report. The redirect
chain now includes the failing hop, printed with userinfo stripped.

`ExternalLinkIssue` gains an optional `error` field, and the CLI prints the
reason next to the status. Same-protocol redirect behavior is unchanged.

### 3.2 R2 — findings carry-forward (`scripts/skill-session-review.ts`, 1.5.1)

The aggregate block is a pure function of the derived record set, the evidence,
and the findings list. The touched-skill set is recomputed from the working tree
on every run, so a re-run after the change is committed derives no findings at
all and the re-rendered block lost the prior run's findings section.

`extractStructuralFindingsSection(block)` returns a block's findings section
verbatim (heading through the last bullet), and `renderMarkdown` accepts it as
`opts.carriedFindings`. `planAggregate` passes the first such section found in
the existing same-date blocks when — and only when — the new run derived no
findings. A run with findings keeps the derived list, so the section is never
duplicated. Non-block text is untouched (the segment algorithm already copies
other segments byte-for-byte), and because the carried text is identical to what
the prior run wrote, a second empty-findings run reports `unchanged`.

### 3.3 R3 — detached-HEAD marker (`scripts/dev-sync.ts`, 1.67.1)

`rev-parse --abbrev-ref HEAD` prints the literal string `HEAD` on a detached
checkout, and that string became the session-block marker key: a junk block in
the merged day log, plus one shared pseudo-branch for every detached run's
replace-versus-append decision.

The resolver now treats `HEAD` or an empty result as unresolved and derives
`detached-<short-sha>` from `git rev-parse --short HEAD`. If the short sha cannot
be read either, the branch stays empty and no marker is emitted, so the legacy
append path runs. The synthetic key is stable across runs in the same worktree,
so a re-run replaces its own block instead of appending.

### 3.4 R4 — governance-record check scope (`scripts/skill-session-review.ts`, 1.5.1)

The generator writes no `## Changelog` / `## Version History` section, so 108 of
109 records could never mention a new version and nearly every touched skill
warned; the warning hid a record that genuinely omits a bump.

`checkGovernanceVersionMention(record, version)` is the decision core: the check
`applies` only when the record carries one of those headings, and `mentioned`
reports whether the version text is present. Records without a section are
counted and reported as a single `INFO` line per run, never as per-skill WARNs.
Records that do carry a section keep the exact previous behavior — a missing
version is still a WARN.

### 3.5 R5 — enforcement flip adjudication

Completion-evidence §6 stage 1 requires at least 14 days and at least 10
observed CLI done transitions per store; identity-reconcile stage 0 requires two
full weekly sync cycles. T-20261206-003's one-week wording was ruled not to
supersede them (DEC-20261214-01, superseding DEC-20261209-02). Measured on
2026-12-14 the soak is 8 days, so the window leg fails regardless of the
transition count (69, all evidenced). No mode flips;
T-20261214-004 re-evaluates from 2026-12-20.

## 4. Verification

| Check | Command | Result |
|-------|---------|--------|
| Link checker unit suite | `bun test tests/unit/handbook-check-external-links-redirect.test.ts` | 9 pass |
| Session-review aggregate + idempotency | `bun test tests/unit/skill-session-review-aggregate.test.ts tests/unit/skill-session-review-idempotency.test.ts` | 44 pass |
| dev-sync branch-aware arms (incl. detached HEAD) | `bun test tests/unit/dev-sync-branch-aware-memory-arms.test.ts` | 7 pass |
| Type check | `bun scripts/typecheck.ts` | 0 errors |
| Script registry | `bun scripts/verify-scripts.ts --verify` | 335 registered, 0 failures |

## 5. Alternatives considered

- **Pin the transport at the redirect target instead of per hop.** Rejected:
  hop N+1 can cross back, so the choice has to be made where the request is
  made, not where the redirect is parsed.
- **Merge a carried findings section as free text in `planAggregate`.** Rejected:
  rendering the block in one place (`renderMarkdown`) keeps the pinned header
  shape and the byte-stability property in one implementation.
- **Drop the governance-record check entirely.** Rejected: a record that does
  carry a version history is exactly the case the check exists for; the defect
  was the scope, not the check.
- **Emit no marker for a detached checkout.** Kept as the fallback but not the
  default: a stable synthetic key keeps the replace-versus-append decision
  working within one detached worktree.
