---
status: Accepted
date: 2026-12-07
author: architect
owner: PM
approval: owner directive 2026-12-01 (fleet visibility finalized)
---

# ADR-0113: Fleet Repository Visibility Is Private Unless Listed — A Six-Repository Public Whitelist, a SEV1 Rule for a Private-Listed Repository Observed Public, and a Prior-Remediation Gate Before Re-Publication

## Context

The workspace publishes a template fleet of 16 repositories under the `5throck`
organisation. Which of them the public may read is a publication decision, taken
once and held until the owner changes it. It is the same class of decision as
ADR-0110 and ADR-0112: what may exist in a place the public can read. Those two
ADRs govern the text inside a repository. Neither governs whether the repository
is readable at all, and that larger decision controls every file in it at once.

Before 2026-12-01, nine of the 16 repositories were public. That evening the
owner ran an exposure sweep, reviewed what the sweep found, and finalized the
split: six repositories public (`co-abap`, `co-export`, `co-game`, `co-hr`,
`co-news`, `co-safety`) and ten private. The same evening the owner flipped
`co-design`, `co-develop`, and `co-work` to private. The directive is recorded in
the run log of 2026-12-01 (`.pipeline-state/logs/unified-2026-12-01.log`,
`VISIBILITY POLICY FINALIZED`), which that log entry names as the policy of
record, and the policy document was committed the same evening (b6431d290,
author: the owner). The split is also observable in the organisation today: on
2026-12-07 all 16 repositories match the table, six public and ten private.

The decision of record lives in one governance document,
`docs/governance/fleet-visibility-policy.md`, and nowhere else. It has no ADR,
no registered design, and no spec registry entry. A reader therefore cannot tell
whether the split was decided or merely observed, and an audit cannot find it by
walking the decision records. A publication rule that changed what the
organisation exposes about 16 repositories is a standing rule, and standing
rules in this workspace carry a record.

The document also described an enforcement that did not exist at decision time.
It stated that repository visibility "is verified during the nightly exposure
sweep" and defined a drift check; no such check ran. Verified on 2026-12-07: no
script read a repository's live visibility and compared it with a
classification. `scripts/ensure-github-repo.ts` verifies visibility only for a
repository it is creating. `scripts/lib/remote-collision.ts` probes whether a
repository exists, not what policy says about it. The ratified prompt of the
nightly runner (`docs/governance/automation-prompts/runner-v7.snapshot.txt`)
contained no visibility step. A stated control that has never run is worse than
no control: it answers "is this enforced?" with a yes that is false, and it stops
anyone from looking. (The gap recorded here was closed the same day by
`T-20261207-002` — see clause 8 and Consequences.)

The two failure directions are not equivalent. A repository listed public that is
observed private leaks nothing; someone loses access they expected. A repository
listed private that is observed public publishes its entire contents and history
to the world, and no later flip takes it back from clones, forks, and caches.
The policy must treat the two differently, and it currently does — but only in a
paragraph inside a document that no decision record points at.

## Decision

1. **Default posture: private unless listed.** A fleet repository is private
   unless it appears on the public whitelist. Silence is not permission. A
   repository added to the fleet starts private, and its first public state
   requires the decision in clause 7. The ten private repositories listed in
   `docs/governance/fleet-visibility-policy.md` are *never public* until that
   decision is recorded, and no automation, sweep, or agent may flip one to
   public.

2. **The public whitelist is the six listed repositories, and the policy
   document is where it is maintained.** The whitelist and the private set live
   in the classification tables of `docs/governance/fleet-visibility-policy.md`.
   That file is the single source of truth for per-repository visibility.
   `docs/fleet-membership.json` stays exclusion-only: it defines *which*
   repositories are in the fleet, never *how visible* they are, and its schema is
   consumed by `scripts/lib/fleet.ts`. Membership and visibility are separate
   decisions with separate failure modes and must not share a file.

3. **A private-classified repository observed public is a SEV1 incident.** The
   incident exists at the moment of observation. No confirmation window, no
   "probably intentional" delay, no waiting for the next scheduled run. The
   required response, in this order:
   - **Contain.** Flip the repository to private immediately. Record the
     observed visibility, the observation time, and the earliest plausible start
     of the exposure window in the owner's private record (ADR-0112, path
     pattern `~/.private/<topic>/`) before or while flipping. The flip never
     waits for the record.
   - **Notify.** Tell the owner in chat at once: repository id, observation
     time, and the exposure window as far as it is known. The notification is
     the same day, not the next batch run.
   - **Triage.** Determine what was readable during the window. Published
     content is published: clones, forks, caches, and package mirrors are outside
     the workspace's control. Material that was ever readable is treated as
     disclosed.
   - **Record off-repository.** Per ADR-0112, findings go to the private record
     with an opaque `PRIV-YYYYMMDD-NN` pointer. A tracked artifact may state that
     an incident exists, its classification, and the pointer; it must not restate
     the finding. Per ADR-0110 §4, no tracked ticket exists until the exposure is
     contained.
   - **Rotate.** Any credential material that was readable during the window is
     rotated, not only removed from the tip of the branch.

4. **A public-classified repository observed private is a drift finding, not an
   incident.** Report it and reconcile it against the latest owner directive.
   Either the visibility is restored to public, or the whitelist is amended by
   the decision in clause 7. A drift finding never flips a repository to public
   on its own authority, because a mistaken public flip is the failure this
   policy exists to prevent.

5. **Prior remediation gates every re-publication.** A repository that has ever
   received content remediation — a history rewrite, a purge of reachable
   objects, or the removal of sensitive files — must pass a clean exposure audit
   before it may be published again. The audit covers HEAD, the full history, and
   cached references. Where a server-side purge of unreachable objects or
   pull-request references is outstanding, the repository stays private until the
   provider confirms the purge. The gate is per repository and per publication;
   passing it once does not carry to a later publication. Evidence lives in the
   private record; the public policy records only that the gate was passed and on
   what date.

6. **Client work and production key paths live only in private repositories.**
   Client deliverables, client datasets, engagement reports, and production
   credential or key paths belong in private repositories, without exception.
   Public whitelist repositories carry sanitized template-variant content only.

7. **Every public transition is an explicit owner decision, recorded in two
   places.** The owner decides per repository. The decision is recorded in the
   private record with a `PRIV-` pointer, and the policy table is updated in the
   same pull request. `docs/governance/**` is a protected path: the change lands
   through human-reviewed merge, never through the runner's unattended path. No
   automated sweep and no specialist agent may take this decision.

8. **Enforcement: the drift check is implemented.** The rule in clauses 1–7 is
   verified by `scripts/fleet-visibility-check.ts` (`T-20261207-002`), the L0
   check this ADR originally specified and now describes as running code. It
   enumerates fleet members through `scripts/lib/fleet.ts` (the sole derivation
   path — membership is never re-derived), parses the classification tables in
   `docs/governance/fleet-visibility-policy.md` (the policy is parsed, never
   duplicated in code), reads each member's live visibility with
   `gh api repos/<owner>/<repo> --jq .visibility`, and compares the three. It
   runs as STEP 0b of the unified 03:00 batch runner (ADR-0105), before the merge
   sweeps, and on demand from the workspace root. It reads only; containment
   stays a human decision under clause 3. It fails closed in two distinct,
   separately reported classes, both of which exit non-zero: **DRIFT** (expected
   differs from live — a private-classified repository observed public is SEV1,
   reported with the repository id and observation time; a public-classified
   repository observed private is a policy-drift finding) and **ENUMERATION
   SHORTFALL** (a member that cannot be resolved or probed, a member with no
   classification row, a row naming a non-member, a duplicate or unparsed row, an
   API error, or an unparseable policy document) — an incomplete comparison is
   never reported as clean. Wired 2026-12-07: the runner step lives in the v8
   prompt snapshot and `prompts.manifest.json`, both protected paths landed under
   an explicit owner authorisation. The rule in clauses 1–7 stands on its own and
   applies even when the check cannot run.

## Consequences

- Every fleet repository's expected visibility is written in one table. A
  mismatch becomes a named defect with a repository id, not an ambient feeling
  that something may have been flipped.
- A repository added to the fleet, or re-published after remediation, takes a
  governance change: a protected-path pull request with an owner decision. That
  cost is the point, because the failure it prevents is unrecoverable.
- The SEV1 rule puts containment before investigation. The flip happens first
  and the record is written alongside it. Investigation cost moves after the
  containment, where it cannot delay closing the exposure.
- The drift check runs nightly and reports in two distinct classes: a mismatch
  between policy and reality (DRIFT), and an incomplete comparison (ENUMERATION
  SHORTFALL). A drifted repository is reported before the runner does anything
  else, and an incomplete check is never mistaken for a clean one.
- The classification table is now verified against the live setting every night.
  A stale table becomes a named enumeration shortfall instead of reading as a
  current baseline.
- Nothing here prevents a human with organisation admin rights from flipping a
  repository. The rule defines what must happen after that happens; it does not
  make it impossible.
- A reader outside the owner's trust boundary sees that an incident exists, its
  classification, and a pointer. The finding itself stays in the private store,
  so work on a contained incident cannot be reconstructed from the public text.
- The ADR records an owner decision taken before the ADR existed. The enforcement
  clause is no longer aspirational: the check landed 2026-12-07
  (`T-20261207-002`), and the exposure window after a flip is now bounded by the
  nightly schedule rather than by human attention.

## Alternatives considered

1. **Leave the policy as a governance document only (the status quo before this
   ADR).** Rejected — the document carries a decision that changed the
   organisation's public surface, and an audit cannot find it among the decision
   records. A publication rule with no record is indistinguishable from drift.
2. **Put visibility into `docs/fleet-membership.json`.** Rejected — that file is
   the exclusion-only input to `scripts/lib/fleet.ts`, which derives membership.
   Adding visibility to it couples two independent decisions and lets a
   membership edit change what is published.
3. **Default public with a private denylist.** Rejected — an omission then
   publishes. The failure mode of forgetting an entry must be "not published",
   so the default is private.
4. **Let the drift check flip repositories back automatically.** Rejected for
   now — a self-healing check erases the evidence that the drift happened and
   hides an incident that clause 3 requires a human to record. A check may report
   and propose; containment stays with the owner. This can be revisited after the
   check has run long enough to show its false-positive rate.
5. **Keep the document's claim of a nightly verification.** Rejected — a stated
   control that never runs answers the enforcement question falsely. Honest
   absence is a better posture than a false assurance, and it creates the
   pressure that gets the check built.

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None — no CLAUDE.md surface describes repository visibility; the L0 drift check (`scripts/fleet-visibility-check.ts`) adds no agent instruction and no platform capability | N/A |
| Antigravity (GEMINI.md) | None — no GEMINI.md surface describes repository visibility; the rule binds agents through the governance documents, which every platform reads | N/A |
| templates/common | None — L0-only. Fleet membership, visibility classification, and the drift check are workspace-root concerns (`docs/fleet-membership.json` is L0-only and never propagated); a variant project has no fleet repositories to classify, and the check is not delivered | N/A |

## References

- Design: `docs/designs/2026-12-07-fleet-visibility-policy-design.md`
  (spec `2026-12-07-fleet-visibility-policy-design`)
- Drift check: `scripts/fleet-visibility-check.ts` (`T-20261207-002`,
  implemented 2026-12-07); runner step STEP 0b in
  `docs/governance/automation-prompts/runner-v8.snapshot.txt`
- Policy of record and classification tables:
  `docs/governance/fleet-visibility-policy.md`
- Owner directive: 2026-12-01 evening, recorded in
  `.pipeline-state/logs/unified-2026-12-01.log` (`VISIBILITY SURVEY`,
  `VISIBILITY POLICY FINALIZED`); policy document committed the same evening
  (b6431d290)
- Fleet membership SSOT: `docs/fleet-membership.json`,
  `docs/designs/2026-11-07-fleet-membership-ssot-design.md`, and
  `scripts/lib/fleet.ts` (sole derivation path)
- Same family — what may exist in a public repository: ADR-0110
  (`docs/adr/0110-no-security-sensitive-tickets.md`) and ADR-0112
  (`docs/adr/0112-security-sensitive-work-off-repository.md`)
- Operational rule and reporting channel:
  `docs/constitution/09-operations-workflow.md` §9.10
- Runner that would host the check: ADR-0105
  (`docs/adr/0105-unified-batch-runner.md`); protected-path list
  `docs/protected-paths.json`
