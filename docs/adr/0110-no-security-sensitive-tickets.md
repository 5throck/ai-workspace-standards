---
status: Accepted
date: 2026-12-02
author: architect
---

**Extended by [ADR-0112](0112-security-sensitive-work-off-repository.md)**: the off-repository rule now reaches beyond the ticket stores to every security-sensitive work item, while this ADR remains the governing record for the ticket stores.

# ADR-0110: No Security-Sensitive Ticket Content — Tracked Tickets Carry Generic Wording Only, Details Live Off the Public Repo, Enforced by a Shared Content Guard With a Pre-Commit Backstop

## Context

The workspace repository is PUBLIC. Governance tickets
(`tickets/governance/*.yaml`, `tickets/governance/archive/*.yaml`) are
git-tracked by design (AGENTS.md §3.7.5, line 155), so every PR that carries a
governance ticket publishes its full text permanently — in the default branch,
in PR diffs, in forks, and in third-party caches.

On 2026-12-02 two governance tickets drafted for PR #2307 held real client
names and descriptions of how password and API-token hashes were handled. They
had to be excluded from the PR by hand. A review of `tickets/governance/archive/`
then found client names in already-merged archive records; masking of those
records runs as a separate task, and rewriting git history is an open owner
decision.

The owner ruled (binding): **a ticket whose content raises a security problem
must not be created.**

The owner further ruled (binding) that the rule must be reflected in the
templates and must reach every delivery channel — variant creation, every
template, and project upgrade — not only the workspace-root documents.

The ruling lands on a system with the following gaps (first verified on base
`04044ce15`; template and propagation facts verified on `origin/main` at
`25075046d`):

- **No scanner reads governance tickets.** `.gitleaks.toml` exempts the whole
  path `tickets/governance/.*\.yaml$` (line 39) because the upstream intake
  server writes 64-hex digests (`upstream.dedupe_key`, `upstream.request_sha256`,
  `scripts/mcp-upstream-server.ts:1432-1433`) that trip the generic-api-key
  rule. The CI gitleaks step, the pre-push and pre-rebase hooks therefore never
  inspect ticket text.
- **No write path checks content.** `createTicket`
  (`scripts/helpers/ticket-store.ts:983`), every mutation through
  `writeTicketAtomic` (`:278`), and the intake server's own write path
  (`scripts/mcp-upstream-server.ts:714`) validate shape only. The intake
  heuristics (`:318-345`) detect prompt injection, not secrets or names, and
  they flag but never reject.
- **The rules that exist are scattered and partly contradictory.** The
  `delegate-to-hub` skill (Step 3) already forbids vulnerability data in
  tracked governance tickets, yet its own filing command
  (`ticket.ts create --manual ... --hub`, Step 4) writes into the tracked
  governance store, which ADR-0103 confirms is the delegation substrate. The
  Hub-and-Spoke section of AGENTS.md (inside the COMMON-AGENTS zone, delivered
  to all 17 template AGENTS.md files) routes SEV3 findings to "normal tickets"
  without a content rule, and the SEV1 auto-ready path
  (`autoReadySev1Ticket`, `ticket-store.ts:1440`) operates on `U-` tickets,
  which live in the tracked store.
- **Hand edits bypass any CLI check.** Agents edit ticket YAML with file tools;
  only a commit-time gate sees every change before publication.
- **CONSTITUTION does not reach projects as a file.** No template carries a
  CONSTITUTION copy. Only text inside the `COMMON-CONSTITUTION` /
  `COMMON-CONSTITUTION-PR` zones is marker-injected (scrubbed by
  `scripts/lib/constitution-scrub.ts`) into `templates/common/docs/context.md`.
  That happens only on an explicit `propagate-to-templates.ts --marker-rewrite`
  run, never in `/sync`. Upgrades splice only the COMMON-CONTEXT zone into
  preserved project copies. Root `docs/context.md` does not exist.
- **Security docs travel unevenly.** On upgrade, `SECURITY.md` is
  add-if-missing, and `docs/security.md` is overwritten from the common copy
  only. Six variants ship their own `docs/security.md` and two ship their own
  `SECURITY.md`, which win at scaffold. No parity gate covers any of them.

## Decision

1. **Definition.** A ticket is security-sensitive when any free-text field
   (title, description, inputs, result, error, blocked reason, history notes,
   upstream symptom/repro/diff/resolution summary) contains one of five
   classes: (C1) a real client, customer, or engagement-counterparty name or a
   unique identifier of one (domain, hostname, account id); (C2) a credential,
   token, key, password, or hash value, or a description of how a specific
   system stores or derives them; (C3) vulnerability or exploit detail for an
   unfixed issue — PoC, payload, scanner raw output, exploitable path plus
   weakness; (C4) incident specifics — what leaked, where, when, and the
   exposure window — before containment; (C5) personal data. The full
   definition, examples of allowed wording, and edge cases are in the design.

2. **Rule.** Security-sensitive content never enters a git-tracked ticket.
   The allowed forms are: generic wording ("rotate one integration credential";
   "client A"), chat-only reporting to the owner, and a pointer to a private
   location (a gitignored service ticket id or an opaque private reference
   id). Credential VALUES are never written to any ticket, tracked or not.

3. **Per ticket kind.**
   - Governance (`T-`, tracked): rule applies in full.
   - Service (`tickets/*.yaml`, gitignored): the sanctioned local holder for
     C1/C3/C4 detail; never C2 values; never `git add -f`.
   - Upstream requests (`U-`, tracked, untrusted intake): the intake server
     runs the guard; hard-block classes are rejected at intake with rule ids
     only (the text is never echoed); acknowledge-class hits are flagged for
     triage and cannot be committed until redacted.
   - Delegation tickets (`T-` with `hub:`): the tracked ticket is a
     content-free envelope (routing, priority alias, AUTH row id, opaque
     finding id, generic title, service-ticket pointer). This reconciles
     `delegate-to-hub` Step 3 with Step 4 and ADR-0103 without changing the
     store topology or the authorization gate.
   - Agent- and project-review-created tickets: same as governance; security
     findings from a review are filed as service tickets with a generic
     governance pointer when a tracked backlog entry is needed.

4. **SEV handling (amends the Hub-and-Spoke wording).** SEV1 and SEV2 are
   reported to the owner and the hub security PM through a non-tracked channel
   (chat plus a gitignored service ticket); no tracked ticket exists until the
   exposure is contained. SEV3 uses normal tickets with generic wording only.
   The audit trail is a private system-of-record entry plus, after
   containment, an optional tracked content-free trace (opaque reference id,
   date, coarse category, status).

5. **Enforcement: combination (design Option D).** One shared deterministic
   module (`scripts/lib/ticket-content-guard.ts`, name final at
   implementation) is called by (a) the ticket store at create and every
   free-text mutation, (b) the upstream intake write path, (c) a pre-commit
   gate over staged `tickets/governance/**/*.yaml` — the decisive control,
   because it sees hand edits — and (d) `audit.ts` as a report-only sweep that
   prints counts per rule, never matched text. Rule families: deterministic
   patterns (credential formats, key prefixes, password-hash formats,
   credentials in URLs, long hex/base64 runs), a client-name denylist kept
   OUTSIDE the repository, and keyword families. Each rule is classified
   HARD BLOCK / ACK / DISPLAY per the `decision-write-integrity` skill, and each
   family rolls out off → shadow → enforce independently.

6. **False positives and overrides.** Machine digest fields are excluded by
   schema path, never by value shape. ACK records and owner overrides are
   appended to ticket history keyed by rule id, field path, and occurrence
   index — never the matched text and never a hash of it (names are
   low-entropy; a hash of one is recoverable). Owner overrides cite a decision
   record and are allowed only for the denylist and long-run hex/base64 rules;
   credential-format rules are not overridable.

7. **Existing backlog.** The live and archived governance stores are swept in
   report-only mode before any family flips to enforce. Remediation in HEAD is
   one batched redaction PR with a neutral title (OQ6). Git history rewrite is
   out of scope of this ADR and stays an owner decision (OQ8, open).

8. **Normative homes: one per layer, everything else link-only.**
   - L0: new §9.10 in `docs/constitution/09-operations-workflow.md`, linked
     from the CONSTITUTION §9 summary (outside every COMMON-CONSTITUTION
     zone), AGENTS.md §3.7.5, and root SECURITY.md. `03-pr-workflow.md` is
     deliberately not used: two template intentional-duplicate markers pin its
     section hash, so editing it would stale them and invite a marker splice
     into templates.
   - Projects (L1/L2/L3): a new ADR-0110 subsection in the first COMMON-CONTEXT
     zone of `templates/common/docs/context.md`. That zone reaches the 16
     variant contexts and preserved project copies. Link-only pointers go in
     `templates/common/docs/_common/security.md`, the six variant
     `docs/security.md` copies, and the three template `SECURITY.md` files.

9. **Propagation to variants, templates and upgraded projects.** Every
   change states how it reaches (1) variant creation (new-project,
   create-l3-scaffold, promote-variant, project-to-variant), (2) every
   template (common, all `co-*`, variant-specific copies, the COMMON-AGENTS
   zone), and (3) project upgrade (upgrade-project, project-resync). Where it
   does not arrive automatically, the design names the follow-up. The
   delivered texts carry the literal `ADR-0110` as a census anchor.
   Acceptance requires two proofs: a fresh scaffold contains the rule, and an
   upgrade dry-run on an existing project shows it delivered. Root edits land
   in PR-1 and template edits in PR-2 (CLAUDE.md §9). The L1 skill copies
   that `/sync` publishes itself ride PR-1 as pipeline output (OQ10).

10. **Owner rulings (2026-12-02), recorded as the recommended answers:**
    - OQ1: yes. The SEV sentence changes in root AGENTS.md and, as a
      templates wave, in the 17 template AGENTS.md files.
    - OQ2: the private record defaults to a local directory under the
      user-config root.
    - OQ3: CI stays pattern-only.
    - OQ4: the flip order `patterns` → `denylist` → `keywords` and the soak
      criteria are accepted.
    - OQ5: SEV1 auto-ready stays, for content-free `U-` envelopes only.
    - OQ6: one batched redaction PR; the sweep is the archive-masking
      completeness check.
    - OQ7: adjacent surfaces go to a follow-up design.

    Open for the owner, and not decided here:
    - OQ8: git history rewrite.
    - OQ9: whether the organization named in the authorization registry
      template is the owner's own or a client.

    New questions from this revision:
    - OQ10: pipeline-published L1 copies in the root PR.
    - OQ11: whether the high-risk confirmation covers the security-doc wave.

## Consequences

- A ticket containing a credential format, a private-key block, or a
  denylisted name cannot be committed once the matching family is in enforce
  mode, whichever tool wrote it.
- Governance tickets lose detail by design. Triage of security work reads the
  private record; the public backlog shows only that work exists.
- The denylist protects only machines where the owner has provisioned the
  file. All commits in this workspace run through `/sync` on the owner's
  checkout, so practical coverage is high. CI stays pattern-only (OQ3 ruled)
  and cannot see the denylist.
- CI checks run after push, so they detect, not prevent. Prevention lives in
  the pre-commit gate and the write-time checks.
- The gitleaks path exemption for governance tickets stays until the digest
  fields change shape; the new guard closes the coverage hole field-aware.
- The 17-file COMMON-AGENTS wave (OQ1 ruled yes) lands in the templates PR.
  The same PR edits 7 `docs/security.md`, 3 `SECURITY.md`, pm.md, and two
  variant project-review forks. That exceeds the high-risk template
  threshold (OQ11).
- Projects receive the rule only when someone upgrades them. A project that
  never re-runs `upgrade-project` keeps its scaffold-time text. The same
  holds for the fleet-excluded projects and for projects whose
  `docs/security.md` evolved locally (CONFLICT, default skip). `SECURITY.md`
  never updates in existing projects (add-if-missing). A post-wave census on
  the `ADR-0110` anchor finds these projects. The root intake guard still
  protects the root store from their upstream requests.
- Root and L1 COMMON-AGENTS zones differ between the two merges. No gate
  compares them, so PR-2 follows PR-1 the same day.
- Content already published stays public until (and partly after) any history
  rewrite: forks, clones, and caches are outside the workspace's control.
  Credential material that was ever published must be rotated, not only
  masked.
- Adjacent tracked surfaces (`memory/`, `docs/reports/`, `docs/decisions/`, PR
  bodies) carry the same exposure class but are out of scope here; the design
  lists them as follow-ups.

## References

- Design: docs/designs/2026-12-02-no-security-sensitive-tickets-design.md
  (spec `2026-12-02-no-security-sensitive-tickets-design`)
- Owner ruling: 2026-12-02 (session instruction; decision record to be filed
  at approval)
- Ticket stores: AGENTS.md §3.7.5; ADR-0103 (delegation store topology)
- Existing content rules: skills/delegate-to-hub/SKILL.md Step 3;
  docs/guides/hub-operator-guide.md §2.3, §3.2, §6.1;
  docs/governance/agents/pm-gateway-workflow.md §3.12
- Enforcement taxonomy and rollout: skills/decision-write-integrity/SKILL.md
- Scanner exemption: .gitleaks.toml (path allowlist, governance tickets)
- Normative homes: docs/constitution/09-operations-workflow.md (new §9.10);
  templates/common/docs/context.md (COMMON-CONTEXT zone)
- Propagation: scripts/propagation-map.json (`constitution-context`,
  `constitution-context-pr`, `governance-agents`, `variant-context`,
  `skills`); scripts/lib/constitution-scrub.ts; scripts/lib/upgrade-policy.ts
  (`resolveClaim`, `MERGE_MANAGED_FILES`, `OVERWRITE_FILES`,
  `GOVERNANCE_FILES`); scripts/upgrade-project.ts (DOCS_OVERWRITE, GOVERNANCE
  FILES, TEMPLATE TREE SYNC); scripts/new-project.ts (scaffold order);
  scripts/create-l3-scaffold.ts; scripts/validate-templates.ts (PM-03,
  PM-04b, C-CM-03)
- High-risk template threshold: agents/architect.md:108
