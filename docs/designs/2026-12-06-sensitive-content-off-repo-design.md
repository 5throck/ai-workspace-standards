---
title: Security-Sensitive Content Off-Repository — Design
spec: 2026-12-06-sensitive-content-off-repo-design
status: implemented
date: 2026-12-06
author: architect
owner: PM
---

# Design: Security-Sensitive Content Off-Repository (generic tracked text, opaque private pointers)

- **Spec ID**: `2026-12-06-sensitive-content-off-repo-design`
- **Status**: implemented (adopted 2026-12-06 with ADR-0112)
- **Date**: 2026-12-06
- **ADR**: `docs/adr/0112-security-sensitive-work-off-repository.md` (Accepted)
- **Related**: ADR-0110 (tracked governance tickets: the precedent rule, its sensitivity classes and its `PRIV-YYYYMMDD-NN` pointer); `docs/constitution/09-operations-workflow.md` §9.10 (operations rule and reporting channel); `skills/decision-write-integrity/SKILL.md` (HARD BLOCK / ACK / DISPLAY taxonomy for enforcement of human decision writes)
- **UI exemption**: Documentation, review-gate, and workflow change only. No UI surface. Exempt per ADR-0065 and ADR-0070.
- **Secrecy rule for this document**: this design is written under its own rule. It carries no client identity, no credential or hash detail, no vulnerability detail, no incident specifics, no repository object identifiers, and no ticket numbers. The single private pointer it names is the one the migration record publishes so the move itself is traceable.

## 1. Problem

Tracked artifacts are published permanently. A file committed once exists in the
default branch, in the pull request that introduced it, in every fork and clone
taken afterwards, and in third-party caches that no workspace process controls.
Deleting the file in a later commit removes it from the tip of one branch; it
does not unpublish anything.

Security remediation is the artifact class where this hurts most, because the
working notes are the dangerous part. A remediation note that names the affected
party, describes how a credential is stored, or explains a reachable exploit path
before the fix ships is a better attack document than the vulnerability it
documents. The note is usually drafted first, in a tracked design document, at
the least controlled moment of the work — before containment, before the fix,
before anyone with content authority has read it.

The rule in force before this design, ADR-0110, restricts tracked governance
tickets. Design documents, ADRs, memory logs, pull-request text, commit messages,
reports, code comments, and generated documentation were uncovered. A recent
remediation was drafted in exactly that uncovered space: its design document and
its design-review material both contained sensitive findings and both had to be
moved out of the repository after the fact. The move worked, but it happened
after publication instead of before, and only because a reviewer noticed.

The owner issued a binding directive on 2026-12-06: apply the ticket rule to
every tracked artifact. ADR-0112 records it. This design defines how the rule is
practised: what counts as sensitive, where the detail goes, how an artifact is
written so that the tracked half is safe, and which checkpoints catch a
violation before it is published.

## 2. Scope

### 2.1 What counts as sensitive

The definition is closed at the minimum set below and open above it: a class not
listed here is classified by the judgement rule in §4 step 2. The wording of each
class is deliberately generic — the classes describe the *shape* of the
information, not a value that would itself be sensitive.

| Class | What it covers | Why it cannot be published |
|---|---|---|
| Party identity | A client, customer, or counterparty name; a unique identifier of one (domain, hostname, account id) | Identifies the affected party to anyone reading the repository |
| Credential material | A credential, token, key, or hash value; a description of how a specific system stores or derives them | Enables direct abuse, or narrows an attacker's work to one scheme |
| Vulnerability detail | A reachable exploit path, payload, proof of concept, or scanner output for an unfixed issue | Turns a finding into a working recipe before remediation exists |
| Incident specifics | What was exposed, where, when, and the exposure window, before containment | Directs attention to a live exposure and can widen it |
| Personal data | Personal data tied to non-public facts | Publication is irreversible and the data subject cannot consent retroactively |
| Pointers into sensitive content | Repository object identifiers (commit object ids, reference counts, sizes) that locate, count, or measure sensitive material | The identifier is a bookmark to the sensitive content, even when the content is not quoted |

Not sensitive by itself: the fact that a security record exists, its
classification, the decision and the rule stated in this design, public
dependency advisory identifiers, public vendor names, and generic policy
discussion. §6 states the positive test for what may stay public.

### 2.2 Covered artifact classes

Every git-tracked artifact is in scope. The list below is the reviewed inventory;
it is not a limit, and a new tracked surface is covered by default.

| Surface | Examples of what must not appear |
|---|---|
| ADRs | Finding narrative in Context, sensitive specifics in Decision or Consequences |
| Design documents | Evidence tables, problem statements, remediation notes that quote the finding |
| Memory logs | Session notes, daily entries, handover notes |
| Pull-request text | Titles, bodies, review comments, inline review threads |
| Commit messages | Subject and body of any commit, including fix-up commits |
| Reports | Review reports, audit reports, incident reports, remediation reports |
| Code comments and docstrings | Inline notes explaining what was vulnerable or how the affected system works |
| Tickets | Governed by ADR-0110 in full; this design does not relax it |
| Generated documentation | Anything emitted by a script or template into a tracked path |
| Anything else tracked | Configuration, fixtures, test data, changelogs, indexes |

The deciding question is not "which file am I in" but "will this text be
published". A tracked file is published. An ignored file is not published but is
also not the private store (§3).

## 3. Storage model

Three stores, three roles. Only one of them holds detail.

| Store | Location | Holds | Published |
|---|---|---|---|
| Private store | `~/.private/<topic>/` — outside every repository | The sensitive record: the finding in full | No |
| Run log | Local, gitignored, inside the working tree | A short operational trace of the session: that a record was written, when, for which artifact | No |
| Tracked artifact | Any tracked path | Generic wording plus the pointer only | Yes |

**Private store layout.** One directory per topic under the owner's home
directory, outside every repository working tree: `~/.private/<topic>/`. The
topic name is a short, non-identifying slug — a topic name that names a client is
itself a leak if the directory listing is ever exposed. Within a topic, records
are files prefixed by their pointer so a pointer resolves to exactly one record
without a lookup table. Directory listings and backups inherit the same
classification: the store is inside the trust boundary, and no process copies it
into a repository, a report, or a chat transcript.

**Pointer convention.** `PRIV-YYYYMMDD-NN` — the date the record was created and
a two-digit sequence for that date. The pointer is opaque by construction: it
carries no party, no system, no weakness class, and no sequence across dates. It
is stable and never reused; a pointer that is retired stays retired so a stale
reference is detectable rather than silently repointed. The pointer is the only
identifier of a private record that may appear in tracked text.

**Run log as secondary record.** The local, gitignored run log records the
operational facts only: pointer, date, classification, the tracked artifact that
carries the pointer, and the action taken. It is a session trace, not the audit
trail — the private record is. The run log must never become a shadow copy of the
detail; if a run-log entry starts explaining the finding, the explanation belongs
in the private record and the entry is reduced to the pointer, the
classification, and the action.

**Why the detail lives outside the repository rather than in an ignored path.**
An ignored path is one forced add, one archive export, or one broad commit away
from publication, and it still sits inside a working tree that gets copied,
synced, and backed up as a unit. The directive requires the record to be outside
every repository, and that is also the only arrangement where "published" and
"recorded" are different acts.

## 4. Authoring workflow

Five steps, in this order. The order matters: classification precedes writing, so
the first draft is already safe and nothing has to be moved afterwards.

1. **Triage classification.** The first person or agent to handle the work
   classifies it against §2.1 before writing any tracked text. Output of this
   step: sensitive or not sensitive, and if sensitive, the class.

2. **Judgement when in doubt.** Ambiguity resolves toward sensitive: treat the
   material as sensitive and record it privately. The cost asymmetry is the whole
   argument — an unnecessary private record costs minutes, a publication cannot be
   recalled. An agent that cannot classify escalates to the PM rather than
   guessing in tracked text.

3. **Write the detail privately.** Create the record under `~/.private/<topic>/`
   with the next free pointer for the date, and take the pointer. The record
   carries the full finding, the classification, the date, and the affected
   artifact. This is the audit trail; write it as the durable version, not as a
   note to self.

4. **Write the tracked artifact.** Generic wording plus the pointer plus the
   classification, and nothing that restates the finding. The positive test in §6
   decides what may stay. For a design document this usually means: the problem
   is stated at the level of class ("a credential-handling weakness was found"),
   the decision and rationale remain in full, and the specific finding is one
   pointer away.

5. **Check before publication.** Design Gate review, QA review, and the
   commit/pull-request review each re-read the tracked artifact for leakage
   (§5). A reviewer who finds a violation blocks the commit and requires the
   detail to move off-repository before merge. Rewriting the sentence while
   keeping the finding is a violation, not a fix.

Publication-time re-reading is the last checkpoint, not a substitute for the
first: by then the text is about to be permanent, and a miss has no second
chance. A re-read is required even when earlier steps were followed, because
detail arrives in later edits — a reviewer's comment, a copied evidence row, a
helpful summary added during rebase.

## 5. Enforcement points

Five checkpoints. The first three are human review with a written rule; the last
two are the mechanical backstops that exist today.

| # | Point | Owner | What it checks | On violation |
|---|---|---|---|---|
| 1 | Triage | PM | Classification happened before tracked text was written; the class is recorded | No tracked draft until classification exists |
| 2 | Design Gate | Design reviewer | A new or changed design document contains no restated finding; pointer and classification are present | Block; send the detail to the private store, reduce the text to the pointer |
| 3 | QA gate | QA reviewer | The delivered artifact set matches the design's generic wording; no sensitive content was added during implementation | Block the task; require the move before completion |
| 4 | Commit / pull-request review | Author and reviewer | Commit messages, pull-request title, body, and review comments carry no sensitive detail | Block the commit; edit the message; the detail goes off-repository |
| 5 | Content gate | Automated review and publication checks | Pattern-level detection of credential formats, long high-entropy runs, and pointer-shaped references without a resolvable record | Flag for human triage; never auto-publish and never echo the matched text |

Two properties of this table are deliberate. First, every point can block —
a checkpoint that can only advise is not a checkpoint. Second, the mechanical
gate is last and weakest: it sees shapes, not meaning, so it supports the human
review rather than replacing it. Detection is also not prevention at the publish
edge, where checks run after the text exists; the blocking authority lives in
points 1-4, before the commit is made.

## 6. What stays public

Publication is not the failure mode; publishing the finding is. The following
stays tracked, in full, and should not be redacted by reflex:

- The decision itself — that security-sensitive work is recorded off-repository,
  and the rules that follow from it.
- The rule text, the classification vocabulary, and the pointer convention, so a
  reader who encounters a pointer can interpret it.
- The existence of a record: that a record exists, its date, and its
  classification.
- The opaque pointer `PRIV-YYYYMMDD-NN`.
- Non-sensitive rationale: why a design chose an approach, what trade-offs were
  accepted, what the remediation is meant to achieve, which decision was made and
  by whom.
- Generic status and generic scope statements: that a remediation is in progress,
  what class of system it touches without naming it, when the work is expected to
  land.

Positive test for a sentence in a tracked artifact: *if this sentence were read
by someone outside the trust boundary, would it reduce their work?* If yes, it is
sensitive. "A record exists for this finding" does not reduce anyone's work.
"A weakness of this class was remediated in this component" usually does not.
The same sentence with the mechanism, the party, or the reproduction steps filled
in does, and belongs in the private store.

## 7. Migration note

Any already-drafted tracked artifact found to contain sensitive detail is reduced
to a generic pointer, and the detail moves to the private store. This is a
content operation, not a deletion: the tracked text keeps the existence of the
record, its classification, and the pointer, and the record itself survives
outside the repository.

This is what happened on 2026-12-06. A remediation's design and design-review
material had been drafted in tracked files; both were found to contain sensitive
findings, the detail was moved to the private store as `PRIV-20261206-01`, and the
tracked artifacts were reduced to generic wording plus that pointer. The move was
forward-only: it corrected the tip of the branch and did not recall copies already
taken. ADR-0112 rule 7 governs the handling — records are never deleted to hide a
leak, because deleting the evidence removes the ability to audit the exposure.

A migration of this kind is complete when three things are true: no tracked file
in the change still restates the finding, the private record exists and resolves
from its pointer, and the run log records the move. A repository-wide sweep of
older artifacts is a separate, forward-looking task; it is not a precondition for
this design's adoption.

## 8. Verification checklist

Generic checks, applicable to any artifact. Each is answerable without naming the
finding.

- [ ] The artifact is classified (sensitive or not) and, if sensitive, the class
      is recorded alongside the pointer.
- [ ] No party identity, unique identifier of a party, credential value, hash
      value, or credential-handling mechanism appears in the text.
- [ ] No exploit path, payload, proof of concept, or unfixed-vulnerability
      narrative appears in the text.
- [ ] No incident specifics and no exposure window appear before containment.
- [ ] No personal data tied to non-public facts appears.
- [ ] No repository object identifiers, reference counts, or sizes point at
      sensitive content.
- [ ] Every `PRIV-YYYYMMDD-NN` pointer in the text resolves to a record in the
      private store, and every private record created for this work is pointed at
      by exactly one tracked artifact.
- [ ] The tracked wording states that a record exists and its classification, and
      does not paraphrase the finding in softer terms.
- [ ] Commit messages and pull-request text were re-read at the same standard as
      the artifact body.
- [ ] The run log holds the pointer, date, classification, and action — and no
      copy of the detail.
- [ ] The artifact was re-read at publication time, after the last edit.

## 9. References

- ADR-0110 — `docs/adr/0110-no-security-sensitive-tickets.md` (tracked governance
  tickets; sensitivity classes and the pointer convention this design extends)
- ADR-0112 — `docs/adr/0112-security-sensitive-work-off-repository.md` (the
  binding rule: every tracked artifact, generic wording, opaque pointer)
- `docs/constitution/09-operations-workflow.md` §9.10 — operations rule,
  reporting channel, and severity handling
- `skills/decision-write-integrity/SKILL.md` — HARD BLOCK / ACK / DISPLAY
  enforcement taxonomy for governed writes
- Private record for the 2026-12-06 migration: `PRIV-20261206-01`
