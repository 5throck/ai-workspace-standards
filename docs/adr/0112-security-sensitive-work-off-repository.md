---
status: Accepted
date: 2026-12-06
author: architect
owner: PM
approval: owner directive 2026-12-06
---

# ADR-0112: Security-Sensitive Work Is Recorded Off-Repository — Every Tracked Artifact Carries Generic Wording and an Opaque Pointer

## Context

The workspace repository is public. Everything committed to it is published
permanently: in the default branch, in pull-request diffs, in forks, in clones,
and in third-party caches. Deleting a paragraph in a later commit does not
unpublish it. A reader cannot distinguish text that was always safe from text
that was cleaned up afterwards, and no rewrite reaches copies already taken.

ADR-0110 restricts security-sensitive content in tracked governance tickets. Its
rule, its definition of sensitive material, and the opaque `PRIV-YYYYMMDD-NN`
pointer it introduces are in force, and it remains the governing record for the
ticket stores. Its scope, though, ends at the ticket boundary. Every other
tracked surface — ADRs, design documents, memory logs, pull-request titles,
bodies and comments, commit messages, reports, code comments, and generated
documentation — carried no equivalent rule. The result was an inconsistent
boundary: a governance ticket could not name a client while the design document
describing the same work could, and a pull-request body describing that work
could.

The gap is not theoretical. A recent security remediation was drafted as a
tracked design document with tracked design-review material. Both contained
sensitive findings, and both had to be moved out of the repository after the
fact. The material was written into tracked files in good faith, by agents
following the rules in force at the time; those rules simply did not cover the
artifacts the work was being recorded in. Moving it afterwards was manual, late,
and only as complete as the review that caught it — and the repository still
holds the editing history.

The owner issued a binding directive on 2026-12-06: the rule that applies to
tracked tickets applies to every tracked artifact. This ADR records that
directive as a standing rule of the workspace.

## Decision

1. **A tracked artifact must never contain security-sensitive detail.** This
   includes ADRs, design documents, memory logs, pull-request titles, bodies and
   comments, commit messages, reports, code comments, tickets, and generated
   documentation. The rule is a property of the surface, not of the author's
   intent: an artifact that is tracked is in scope at the moment it is written.

2. **Sensitive detail is recorded only in the owner's private store outside
   every repository** (path pattern `~/.private/<topic>/`) **and in the local,
   gitignored run log. The private record is the audit trail.** Nothing inside a
   repository working tree counts as off-repository storage, however it is
   ignored.

3. **A tracked artifact may state that a record exists, its classification, and
   the opaque pointer `PRIV-YYYYMMDD-NN`; it must not restate the finding.**
   Naming the classification and the pointer is deliberate: it tells a future
   reader that detail exists and where it lives, without transferring the detail
   into the published text.

4. **Sensitive means, at minimum:** client identity or unique identifiers;
   credentials, hashes, or credential-handling specifics; exploitable
   vulnerability detail before remediation; incident specifics before
   containment; personal data tied to non-public facts; and repository object
   identifiers (commit object ids, reference counts, sizes) that point at
   sensitive content.

5. **Classification happens at triage.** The first person or agent to handle the
   work classifies it before writing anything tracked. When in doubt, treat the
   material as sensitive: a record that did not need to exist costs a few
   minutes, a leak cannot be recalled.

6. **Design Gate and QA review check this rule.** A reviewer who finds a
   violation blocks the commit and requires the detail to move off-repository
   before merge. A generic pointer is the acceptable form; a rewritten sentence
   that still carries the finding is not.

7. **Records are never deleted to hide a leak.** They are moved off-repository
   and the tracked text is reduced to the generic pointer. Deleting the evidence
   of a leak destroys the ability to audit what was exposed, when, and for how
   long.

Enforcement mechanics, enforcement points, and the authoring workflow are
specified in the design document listed under References. The rule above stands
on its own: it applies even when no mechanical check is watching.

## Consequences

- One rule now covers every tracked surface, so a single reading of this ADR is
  enough to know what may be written down. The ticket-only rule survives
  unchanged in ADR-0110, but it is no longer the only boundary.
- Tracked governance artifacts lose detail by design. A reader who is not the
  owner sees that a record exists, its classification, and an opaque pointer —
  not the finding. Work that cannot be reconstructed from the public text
  requires access to the private store.
- Review cost moves earlier and grows: Design Gate and QA review now check
  content, not only structure, and a violation costs a commit cycle. That cost
  is paid on purpose, at the point where it is still cheap.
- Publication-time re-reading is a human step. No scanner reliably detects a
  client name, a vulnerability narrative, or an incident timeline, so automated
  checks can support this rule but cannot discharge it. Residual risk stays with
  the reviewer.
- The off-repository record has no version control history of its own. Its
  durability is the owner's backup discipline; its availability is one machine
  and one trust boundary. A tracked artifact that points at it is only
  interpretable by someone who can reach the store.
- The pointer convention makes leakage detectable after the fact: a
  `PRIV-YYYYMMDD-NN` id in tracked text is a claim that detail exists elsewhere,
  and a record-less id is a finding in itself.
- The rule is forward-looking. Text already published stays published; any
  cleanup is a separate action and cannot recall forks, clones, or caches.

## Alternatives considered

1. **Leave the rule at tickets only (the post-ADR-0110 status quo).** Rejected —
   it is exactly the state this directive corrects. A content boundary that
   stops at one artifact class does not stop the leak; it relocates it to the
   next artifact the same work touches.
2. **Keep sensitive detail in a gitignored file inside the repository.**
   Rejected — an ignored path is still inside the repository. One forced add,
   one archive export, one broad commit command publishes it, and it is not
   "outside every repository" as the directive requires.
3. **Commit encrypted or hashed sensitive detail into the repository.**
   Rejected — the ciphertext or digest becomes a permanent publication, key
   handling becomes the new secret, and a low-entropy value such as a name is
   recoverable by enumeration.
4. **Rely on the secret scanner.** Rejected as a substitute, retained as a
   backstop — scanners detect credential shapes, not client identity, not
   "exploitable path plus weakness" prose, and not incident narrative.
5. **Forbid the record entirely (no private store either).** Rejected — it
   removes the audit trail. A remediation with no recorded history cannot be
   reviewed, handed over, or audited after the fact.
6. **Opaque pointer plus an off-repository record (chosen).** Keeps the audit
   trail, keeps the published text safe, and leaves a verifiable trace in
   tracked governance that the detail exists and was classified.

## References

- Design: `docs/designs/2026-12-06-sensitive-content-off-repo-design.md`
  (spec `2026-12-06-sensitive-content-off-repo-design`)
- Precedent and ticket-store rule: ADR-0110
  (`docs/adr/0110-no-security-sensitive-tickets.md`)
- Operational rule and reporting channel:
  `docs/constitution/09-operations-workflow.md` §9.10
- Owner directive: 2026-12-06 (binding; recorded in this ADR's frontmatter)
- Private record referenced by the 2026-12-06 migration: `PRIV-20261206-01`
