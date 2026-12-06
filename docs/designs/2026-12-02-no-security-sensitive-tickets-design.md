# No security-sensitive ticket content (public-repo ticket hygiene) — design

- **Status**: implemented (2026-12-07; root gate `2bc4d1696` and template rule `ba062e95a`, ADR-0110 Accepted). The owner ruled OQ1-OQ7 on 2026-12-02 (§12); OQ8-OQ11 are answered by the shipped enforcement and its gate.
- **Date**: 2026-12-02
- **ADR**: docs/adr/0110-no-security-sensitive-tickets.md (Accepted)
- **Ticket**: none filed yet. A tracking ticket is filed at approval, in generic wording that this design permits.
- **Related**: ADR-0103 (delegation store topology: the workspace-root store is the delegation substrate), design `2026-11-01-hub-consolidation-design.md` (SEV field, delegation kanban), design `2026-10-01-upstream-request-mcp-design.md` (U- intake, untrusted content), design `2026-08-16-governance-backlog-design.md` (governance tickets), design `2026-10-04-ticket-archive-design` (tracked governance archive), skill `decision-write-integrity` (HARD BLOCK / ACK / DISPLAY, off|shadow|enforce)
- **UI exemption**: Documentation, script-gate, and hook changes only. No UI surface. Exempt per ADR-0065 and ADR-0070.
- **Scope guard**: This design defines the rule, its enforcement, and its delivery to every layer (L0 root, L1 `templates/common/`, L2 `templates/co-*`, L3 `Projects/*`). It does not redact the existing archive (separate in-flight task) and does not rewrite git history (owner decision, §5.6). Root and template edits land in separate PRs (CLAUDE.md §9). The root PR hand-edits nothing under `templates/`; the only template bytes in it are the pipeline-published L1 skill copies that `/sync` writes itself (§6.4).
- **Revision 2 (2026-12-02)**: added the normative-home decision for CONSTITUTION, SECURITY, context.md and security.md (§6.1), the per-file PR-1/PR-2 change lists (§6.2, §6.3), the delivery mechanics (§6.4), the per-channel propagation section (§7), delivery acceptance checks (§8), and the owner rulings on OQ1-OQ7 (§12).
- **Secrecy rule for this document**: it contains no real client name, credential, hash value, or incident detail. Patterns are described by shape, not by example values.

## 1. Problem

The repository is public. Governance tickets are tracked in git
(AGENTS.md:155), so a PR that carries one publishes it permanently. On
2026-12-02 two governance tickets drafted for PR #2307 held real client names
and descriptions of how password and API-token hashes were handled; they were
excluded from the PR by hand. Client names were also found in the tracked
governance archive (masking runs separately).

The owner ruled: **a ticket whose content raises a security problem must not
be created.** Today nothing turns that ruling into behavior:

1. **No scanner reads governance tickets.** The gitleaks configuration exempts
   the whole governance-ticket path, so CI, pre-push, and pre-rebase scans
   skip ticket text entirely.
2. **No write path checks content.** The ticket store, the ticket CLI, and the
   upstream intake server validate shape and detect prompt injection, but
   none checks for credentials, names, or vulnerability detail.
3. **The existing content rules conflict with the existing filing paths.**
   `delegate-to-hub` forbids vulnerability data in tracked tickets but files
   delegation tickets into the tracked store, and sends vulnerability data to
   "a gitignored service ticket" that the service store cannot actually hold
   (§2, rows 9-10).
4. **Agents hand-edit ticket YAML.** Any check that lives only in the CLI is
   bypassed by a file edit. Only a commit-time gate sees every change before it
   becomes public.
5. **SEV handling points at tracked surfaces.** The Hub-and-Spoke rule sends
   SEV3 to "normal tickets" with no content rule, and the SEV1 auto-ready path
   runs on `U-` tickets, which live in the tracked store.

## 2. Evidence (file:line)

Rows 1-22 were verified by the first draft on base `04044ce15`. Revision 2
re-checked their paths on `origin/main` at `25075046d` (all exist; the
manifest path is `docs/VERSION_MANIFEST.md`) and spot-checked AGENTS.md:153-160,
:163-198, :196 and templates/common/agents/pm.md:92-100. The revision did not
re-check every other line number in rows 1-22. Rows 23-44 were verified on
`25075046d`, 2026-12-02.

| # | Claim | Evidence |
|---|---|---|
| 1 | Governance tickets tracked; service tickets gitignored | AGENTS.md:155 (§3.7.5); .gitignore:143 (`!tickets/`), :175 (`tickets/*.yaml`), :191 (`tickets/archive/`); `git ls-files tickets` → 1144 tracked files under `tickets/governance` |
| 2 | Store sizes | `tickets/governance/`: 163 `T-` + 76 `U-` live files; `tickets/governance/archive/`: 905 files |
| 3 | gitleaks skips all governance tickets | .gitleaks.toml:39 (path allowlist `tickets/governance/.*\.yaml$`), rationale comment :29-38 (64-hex digests written by intake trip generic-api-key; value regexes cannot be path-scoped) |
| 4 | Intake writes the digest fields that caused the exemption | scripts/mcp-upstream-server.ts:1432-1433 (`dedupe_key`, `request_sha256`), :672 (digest function) |
| 5 | Intake has its own write path (not `createTicket`) | scripts/mcp-upstream-server.ts:714 (tmp write of the dumped ticket) |
| 6 | Intake heuristics are injection-only and never reject | scripts/mcp-upstream-server.ts:318-345 (`HEURISTICS`, "flags the request for human review; it never rejects"), :1412-1413 |
| 7 | Store write paths validate shape only | scripts/helpers/ticket-store.ts:278 (`writeTicketAtomic`, used by every mutation), :983-1066 (`createTicket` / `createTicketUnlocked` → `validateTicket` then write) |
| 8 | Manual creates land in the tracked store | scripts/ticket.ts:185-188 (`kind: manual` → `governanceDir`), usage :378 |
| 9 | Delegation tickets are tracked by construction | skills/delegate-to-hub/SKILL.md:66 (`create --manual ... --hub`); ADR-0103 "Store topology" (root `tickets/` store is the delegation substrate, `tickets/governance/` git-tracked); 8 tracked tickets carry `hub:` |
| 10 | "Use a gitignored service ticket" is not workable today | skills/delegate-to-hub/SKILL.md:61; services.yaml lists one service (`audit`, line 3); service tickets are an executable run queue (`ticket-run` skill; ticket.ts:414 refuses unknown service ids) |
| 11 | Existing content rules (normative, to reconcile) | skills/delegate-to-hub/SKILL.md:57-62 (ID + severity + path only; no PoC; no vulnerability data in tracked tickets; gitleaks the draft); docs/guides/hub-operator-guide.md:60-65 (same, condensed) |
| 12 | SEV wording lives in the COMMON-AGENTS zone | AGENTS.md:163-198 zone, :196 SEV1/2/3 sentence; identical sentence in all 17 `templates/*/AGENTS.md` (common + 16 variants) and docs/guides/hub-operator-guide.md:206 |
| 13 | SEV1 auto-ready operates on tracked `U-` tickets | scripts/helpers/ticket-store.ts:1440-1475 (`autoReadySev1Ticket` requires `ticket.upstream`); hub-operator-guide.md:107-109 |
| 14 | SEV is a schema field with no CLI/MCP write flag | scripts/helpers/ticket-schema.ts:93-95, :205-207; no `--sev` flag in ticket.ts; intake returns `sev` read-only (mcp-upstream-server.ts:1680, :1698) |
| 15 | Review and scripts create governance tickets | skills/project-review/SKILL.md:217 (deferred items → `create --manual`); scripts/procedure-coverage.ts calls `createTicket` |
| 16 | U- triage and prompt-injection doctrine | docs/governance/agents/pm-gateway-workflow.md:67 (§3.12), :88-95; agents/pm.md:271-280 |
| 17 | Project-side reporting duty (delivered to every project) | templates/common/agents/pm.md:92-100 ("Describe facts only") |
| 18 | Pre-commit gate entry and precedent | .githooks/pre-commit:6 → scripts/hooks/pre-commit.ts; staged list :94; tracked-`.env` block :171-195 (closest precedent: a content-class gate that gitleaks cannot see) |
| 19 | audit.ts spawns ticket validators | scripts/audit.ts:2239-2253 (`validate-ticket-doc-commands.ts` spawn, the doc-command lint that keeps docs aligned with CLI usage) |
| 20 | History action entries exist and are validated | scripts/helpers/ticket-schema.ts:151-168 (`action`, `actor`, `from`, `to`), :481-487 |
| 21 | Adjacent tracked surfaces with the same exposure class | `git ls-files memory` → 137 files; `git ls-files docs/reports` → 122 files; `docs/decisions/` tracked |
| 22 | No hub repo ships its own ticket CLI | `Projects/co-{security,develop,design}/scripts/ticket.ts` absent on the operator machine (ADR-0103 F1 agrees) |
| 23 | Templates carry no CONSTITUTION copy | `templates/common/CONSTITUTION.md` absent; `git ls-files` lists `CONSTITUTION.md` only at root; root `docs/context.md` does not exist (the L0 equivalent is CONSTITUTION.md + `docs/constitution/`) |
| 24 | CONSTITUTION reaches templates only through two marker zones | scripts/propagation-map.json domains `constitution-context` (marker `COMMON-CONSTITUTION`) and `constitution-context-pr` (marker `COMMON-CONSTITUTION-PR`), both `target_file: docs/context.md`, `target_variants: ["common"]`; zones in CONSTITUTION.md:120-131, :287-291, :576-584, :691-755 |
| 25 | Scrub rewrites L0 references in propagated text | scripts/lib/constitution-scrub.ts:101-242 (A-4 `CONSTITUTION.md` → `context.md`; A-5/A-5b/A-7 `docs/constitution/` links → `docs/context.md`; A-9 `docs/adr/` links redirected); consumers listed at :36-39 |
| 26 | Scaffold blanks residual L0 references | scripts/new-project.ts:1159-1178 (`blankL0Refs` over every `.md`) |
| 27 | `/sync` publishes only non-zone domains | scripts/dev-sync.ts:2039-2047 runs `propagate-to-templates.ts --apply` only; marker-inject domains run only with `--marker-rewrite` or `--docs` (scripts/propagate-to-templates.ts:257-262, :2283-2291, :599-616) |
| 28 | Root skills auto-publish to L1 in `/sync` | propagation-map.json domain `skills` (`skills` → `templates/common/skills`) plus the platform-mirror domains; dev-sync.ts:532-539 blocks a sync with publish-pending L0/L1 drift |
| 29 | Contract version must equal the L1 skill version | scripts/validate-templates.ts:5261 (C-CM-03, ERROR); docs/templates/common-contract.json rows `delegate-to-hub` 1.0.1 (:221-226) and `project-review` 1.3.2 (:89-91) |
| 30 | COMMON-AGENTS zone: L1 is the source for the 16 variants | propagation-map.json domain `governance-agents` (`source_file: templates/common/AGENTS.md`, 16 `target_variants`); PM-04b parity common → every variant, validate-templates.ts:7525-7545. No check found that compares root AGENTS.md with templates/common/AGENTS.md |
| 31 | SEV sentence location in L1 | templates/common/AGENTS.md:193 inside zone :160-195; byte-identical with AGENTS.md:196 today; present in all 16 variant AGENTS.md |
| 32 | COMMON-CONTEXT zone fans out to variant contexts | propagation-map.json domain `variant-context` (`templates/common/docs/context.md` → `docs/{variant}.context.md`, 16 variants); every variant context carries 2 COMMON-CONTEXT zones; templates/common/docs/context.md:49-65 holds policy sections (ADR-0098, ADR-0080) |
| 33 | `03-pr-workflow.md` is hash-pinned by two template markers | templates/common/docs/context.md:466 and templates/common/docs/variant.context.template.md:151 (`source: docs/constitution/03-pr-workflow.md; hash: a1be51db`); `computeSectionHash` = `a1be51db` today (scripts/helpers/markers.ts:310-323); a stale marker WARNs (scripts/verify-adr-governance.ts) and `--marker-rewrite` splices the whole chapter body into the L1 file (propagate-to-templates.ts:2164-2204). `09-operations-workflow.md` has no template marker |
| 34 | Scaffold order | new-project.ts:1097 (copy templates/common), :1214-1220 (flatten `docs/_common/` → `docs/`), :1237-1242 (variant overlay on top; only `SCAFFOLD_COMMON_OWNED_FILES` skipped), :1280-1320 (`extends:` agent stubs resolved against the L1 body) |
| 35 | Common-owned scaffold files | scripts/lib/upgrade-policy.ts:803 (`SCAFFOLD_COMMON_OWNED_FILES = {docs/context.md}`) — variants may not carry it (WS-07) |
| 36 | Upgrade claims for the files this design touches | upgrade-policy.ts:786-795 (`MERGE_MANAGED_FILES`: AGENTS.md, agents/pm.md, CLAUDE.md, …), :883-885 (`docs/<variant>.context.md` → DOCS_MERGE), :886 with :805 (`docs/security.md` → OVERWRITE), :872-874 with :565 (`SECURITY.md` → ADD_IF_MISSING), :951 (`skills/**` → SYNC_IF_NEWER) |
| 37 | Managed zones the merge engine replaces | scripts/lib/managed-block-merge.ts:172-182 (WORKSPACE-MANAGED, COMMON-AGENTS, COMMON-CONTEXT, …; no COMMON-CONSTITUTION pattern) |
| 38 | `docs/security.md` upgrade reads the COMMON copy only | scripts/upgrade-project.ts:9997-10002 (`DOCS_OVERWRITE = ["security.md"]`, source `templates/common/docs/_common/security.md`), :10018 (`evolvedDeliveryGuard`: project-evolved copy + changed template → CONFLICT, default SKIP) |
| 39 | `SECURITY.md` is add-if-missing on upgrade | upgrade-project.ts:8399-8416 (GOVERNANCE FILES pass, `["LICENSE", "SECURITY.md"]`) |
| 40 | `docs/context.md` upgrade: wholesale or COMMON-CONTEXT splice only | upgrade-project.ts:1442-1450 (CONTEXT PRESERVE skips the copy when the project has project-only sections), :1352-1360 and scripts/helpers/context-sections.ts:450-466 (`spliceCommonContextBlock` — COMMON-CONTEXT only); COMMON-CONSTITUTION zones are not spliced |
| 41 | No deletion arm in the tree sync | upgrade-project.ts:1555-1562 ("project-only files are left alone (no deletion …)"); `--prune-removed` covers only `scripts/`, `agents/`, `skills/` (upgrade-project.ts:10119-10140) |
| 42 | Variant security copies | `templates/co-{architect,design,export,hr,news,price}/docs/security.md` (architect/export/hr/news byte-identical to `templates/common/docs/_common/security.md`; co-design adds a Dependency Overrides section; co-price differs in punctuation only); variant `SECURITY.md` in co-architect and co-price; no parity gate covers any of them (`grep` of scripts finds only upgrade-project.ts:9999 and upgrade-policy.ts:805) |
| 43 | Variant creation paths | scripts/create-l3-scaffold.ts:605-622 (writes a TODO stub `SECURITY.md`), :725-735 (appends the COMMON-AGENTS block from templates/common/AGENTS.md); scripts/l3-to-variant-pipeline.ts:1084-1129 (promotion requires the COMMON-AGENTS block); scripts/project-to-variant.ts:444 (`extends: "common"`); skills/promote-variant/SKILL.md:237 (`SECURITY.md` completed, not a stub); validate-templates.ts:8428 (PM-03: a new variant must be added to every marker-inject `target_variants`) |
| 44 | Fleet delivery | skills/project-resync/SKILL.md:298-324 (Step 4 runs `upgrade-project.ts … --dry-run --prune-removed`, then apply); docs/fleet-membership.json `excluded` lists 4 projects that the fleet cycle does not upgrade; scripts/verify-delivered-versions.ts (post-delivery verifier) |

## 3. Goals / Non-goals

**Goals**

- G1: one precise, testable definition of security-sensitive ticket content
  (§5.1).
- G2: one rule per ticket kind, consistent with the existing delegation
  safe-content rules and authorization gate (§5.2).
- G3: SEV1/SEV2 reach the owner and the hub security PM without any tracked
  artifact; an audit trail exists without publishing content (§5.3).
- G4: deterministic enforcement that sees every path to publication,
  including hand edits, with staged rollout and an owner override that never
  records the secret (§5.4).
- G5: a measured plan for the existing tracked backlog (§5.5).
- G6: the rule reaches every delivery channel — root, `templates/common`,
  every `templates/co-*` variant, new scaffolds, new variants, and upgraded
  projects — with one normative home per layer, and a census names every
  place it does not reach automatically (§6, §7).

**Non-goals**

- N1: rewriting git history or purging GitHub caches (owner decision; §5.6
  records the facts the owner needs).
- N2: redacting the archive (separate in-flight task; this design only
  supplies the scanner it can reuse).
- N3: LLM-judged content classification. Deterministic checks only (the
  `decision-write-integrity` anti-pattern list rules out model-judged gates).
- N4: the adjacent tracked surfaces in §2 row 21 (`memory/`, `docs/reports/`,
  `docs/decisions/`, PR bodies, GitHub issues). Recorded as follow-up OQ7.
- N5: changing the delegation store topology (ADR-0103 stands) or the
  authorization gate (`verify-authorization` stands).

## 4. Alternatives considered

### D1 — enforcement shape

| Option | Pro | Con | Decision |
|---|---|---|---|
| A. Advisory text only (AGENTS.md, pm.md, skill, CLI help) | zero code; fast | the trigger incident happened with advisory text already in place (`delegate-to-hub` Step 3); agents and fleet projects that never read the text keep filing; no detection of the backlog | Rejected as sole control; kept as layer 1 |
| B. Write-time check in `ticket.ts` + `ticket-store.ts` only | early feedback at the moment of writing; can require ACK interactively | bypassed by hand edits (the dominant agent edit path) and by the intake server's own write path (§2 row 5) | Rejected as sole control; kept as layer 2 |
| C. Pre-commit gate over staged `tickets/governance/**/*.yaml` + `audit.ts` sweep only | sees every change before publication, whatever wrote it; all commits run through `/sync` on the owner's checkout | feedback arrives late (at `/sync`), after the agent has moved on; intake-filed `U-` text from other projects sits in the working tree until then | Rejected as sole control; kept as layer 3 (decisive) |
| D. Combination: shared guard module used by A's text, B's write paths (store + intake), C's pre-commit gate, and an `audit.ts` report sweep (chosen) | one rule set, four call sites; prevention at commit, feedback at write; intake rejects hard classes at the boundary | most code; four call sites to keep aligned (mitigated: one module, one rule table, one test suite) | **Chosen** |

### D2 — where the client-name denylist lives

| Option | Pro | Con | Decision |
|---|---|---|---|
| A. Plain file in the repo | simple; CI sees it | publishes the very names it protects | Rejected (owner constraint) |
| B. Salted-hash list in the repo | CI sees it without plaintext | names are low-entropy: anyone with the salt dictionary-attacks the list; with a secret salt, CI needs a secret anyway; adds a "hash in the public repo" surface the owner wants gone | Rejected |
| C. Plain file outside the repo working tree, path from user config, refused if it resolves inside the repo (chosen) | never committable; no crypto to get wrong; owner edits it directly | only machines with the file are covered; CI is blind unless provisioned as a repository secret (OQ3) | **Chosen** |
| D. Gitignored file inside the repo | close to the code | one `git add -f` or `.gitignore` edit publishes it | Rejected |

### D3 — what an ACK or override records

| Option | Pro | Con | Decision |
|---|---|---|---|
| A. Matched text | exact audit | republishes the secret | Rejected |
| B. Hash of the matched text (binds the override to exact content) | change-sensitive | a hash of a name or short secret is recoverable by guessing — the trigger incident class | Rejected |
| C. Rule key + field path + occurrence index + reason + actor (+ decision id for overrides) (chosen) | no secret-derived data; still stale-sensitive (an edit that moves or adds occurrences re-requires the ACK, the `snapshot_stale` analogue) | an edit that swaps one match for another at the same index keeps the old ACK; mitigated by binding the record to the field's redacted shape length (§5.4.5) | **Chosen** |

### D4 — SEV1/SEV2 audit trail

| Option | Pro | Con | Decision |
|---|---|---|---|
| A. Tracked ticket with generic wording at once | durable, visible | existence and timing of a SEV1 record signal an unrotated exposure to anyone watching the repo | Rejected for SEV1/SEV2 before containment |
| B. Private record only (chosen for before containment) + optional tracked content-free trace after containment (chosen) | nothing public until the exposure is closed; durable trace afterwards | the private record's durability depends on the owner-chosen location (OQ2) | **Chosen** |
| C. Chat only | simplest | no audit trail at all | Rejected |

## 5. Chosen design

### 5.1 Definition — security-sensitive ticket content

A ticket is security-sensitive when any free-text field contains at least one
item from the classes below. Free-text fields: `title`, `description`,
`inputs` (all string leaves), `result`, `error`, `blocked_reason`, history
notes, and every string leaf under `upstream` except the machine digest
fields (§5.4.3).

| Class | Includes | Allowed alternative |
|---|---|---|
| C1 Client identity | real names of clients, customers, engagement counterparties, or their staff; their unique identifiers (domain, hostname, tenant/account id, repository name, project codename that maps 1:1 to a client) | "client A", "one customer engagement", "the co-<variant> fleet project"; pointer to the private record |
| C2 Credential material | any credential, token, key, password, session secret, or hash value; partial values (prefixes beyond the public vendor prefix, last-N characters); a description of how a specific named system stores, derives, salts, or validates its credentials or hashes | "rotate one integration credential"; "credential-storage hardening for one service — details in PRIV-…"; never the value, in any store |
| C3 Vulnerability detail (unfixed) | PoC, exploit steps, payload strings, scanner raw output, the combination of an exploitable path and its weakness, a CVE mapped to a specific deployed system before remediation | finding id + generic category ("an input-validation finding in one service"); after the fix ships, a normal fix description is allowed |
| C4 Incident specifics (before containment) | what leaked, where, when, exposure window, affected accounts, detection method | "security follow-up, see PRIV-…"; after containment, a coarse retrospective without C1/C2 items |
| C5 Personal data | personal names tied to non-public facts, personal email addresses, phone numbers, national id numbers, home addresses | role names ("the owner", "hub security PM"); the repository's public noreply identity is not personal data |

Not sensitive (examples that stay allowed): public vendor names and products,
CVE ids for public advisories against public dependencies, file paths in this
repository, commit SHAs and action pin SHAs, the existence of a fixed
hardening task, policy discussion ("add a secret scanner to CI").

Allowed reporting forms, in order of preference:

1. **Generic wording** in the tracked ticket.
2. **Chat-only reporting** to the owner when no durable record is needed.
3. **Private-location pointer**: the tracked ticket carries an opaque id
   (`PRIV-YYYYMMDD-NN`); the detail lives in the private record (§5.3.3).
   The pointer reveals nothing by itself.

### 5.2 Rule per ticket kind

| Kind | Store / visibility | Rule |
|---|---|---|
| Governance `T-` | `tickets/governance/` tracked, public | No C1-C5 content. Generic wording or a `PRIV-` pointer. Guard enforced at write and at commit. |
| Service `T-` | `tickets/*.yaml` gitignored, local; executable run queue | Not a private-record substitute: service tickets are queued for execution against `services.yaml`, which holds one service (§2 row 10). Never C2 values. Never `git add -f`. C1/C3/C4 detail goes to the private record instead. |
| Upstream `U-` | `tickets/governance/` tracked, public; content written by other projects (untrusted) | Requesters must follow §5.1 (project-side duty text, §6). The intake server runs the guard on sanitized fields before writing: HARD BLOCK hits (enforce mode) are rejected with a typed error naming rule keys only; ACK hits write the ticket with `flagged: true` and triage reason `content:sensitive-suspect`; the pre-commit gate refuses to commit it until PM redacts it during triage. The intake never echoes matched text back. |
| Delegation `T-` (`hub:` set) | root governance store (ADR-0103), tracked, public | The tracked ticket is a content-free envelope: generic title, `hub`, priority alias, SEV suggestion (§5.3), AUTH row id (security domain), opaque finding id, `PRIV-` pointer. Finding severity and affected path move to the private record for the security domain (an unfixed finding's path is C3). Dev/design-domain delegations follow the governance rule. |
| Agent- or review-created `T-` | governance store | Same as governance. `project-review` deferred items that are security findings: file a generic governance ticket with a `PRIV-` pointer, or report in chat only; never paste findings verbatim. Scripted creators (`procedure-coverage.ts`) go through the same store guard. |

**Reconciliation with `delegate-to-hub` (no contradiction).** The skill's
Step 3 rules stay and become specific:

- "ID + severity + affected path ONLY" → for the security domain, the tracked
  envelope carries the ID only; severity is the SEV suggestion field; the
  affected path goes to the private record. For dev/design, unchanged.
- "Git-tracked governance tickets NEVER carry vulnerability data — vulnerability
  findings go into a gitignored service ticket" → "... go into the private
  record; the delegation ticket carries its `PRIV-` pointer". This fixes the
  unworkable service-ticket instruction (§2 row 10).
- "Run gitleaks over the drafted ticket text" → kept for drafts outside the
  CLI; the CLI and the pre-commit gate now run the content guard
  automatically, which also covers C1 (gitleaks has no name rules).
- The authorization gate (Step 2), the lifecycle gate, priority caps, and the
  P0-user-only rule are unchanged. The AUTH row id is already public (the
  registry template is tracked), so citing it in the envelope adds nothing.

### 5.3 SEV handling

The Hub-and-Spoke classification stays; the reporting channel changes.

| SEV | Meaning (unchanged) | Report channel | Tracked artifact |
|---|---|---|---|
| SEV1 | confirmed secret/credential exposure in a tracked repo | owner in chat at once, plus the private record; the hub security PM gets the `PRIV-` id through the owner or a local session on the same machine; pushes stay blocked until containment (unchanged) | none before containment; after rotation and scrub, an optional content-free trace |
| SEV2 | exploitable shared-infrastructure vulnerability | same-day report to owner and hub through the private record | none until the fix ships; afterwards a normal fix ticket without C3 detail |
| SEV3 | routine finding | normal tickets | allowed, generic wording only (§5.1) |

**5.3.1 SEV1 auto-ready.** `autoReadySev1Ticket` acts on `U-` tickets, which
are tracked. A SEV1 must not arrive as a `U-` ticket with content. Rule: a
`U-` ticket may carry `sev: SEV1` only as a content-free envelope (generic
title, `PRIV-` pointer); the guard treats SEV1/SEV2 envelopes with C3/C4
keyword hits as HARD BLOCK, not ACK. Whether to retire the auto-ready path or
keep it for envelopes is OQ5.

**5.3.2 Hub security PM reachability.** No non-tracked machine channel to a
hub PM exists today: hubs are separate repositories on the same machine and
the delegation substrate is the tracked root store (ADR-0103). The design
therefore routes SEV1/SEV2 through the owner and the private record. A
non-tracked hub inbox is a possible follow-up, not part of this design.

**5.3.3 Audit trail without publishing content.**

- **System of record**: one private record per item, id `PRIV-YYYYMMDD-NN`,
  stored outside the public repository. Default location: a directory under
  the same user-config root as the denylist (§5.4.4), never inside the
  working tree. Durable alternative: an owner-held private repository (OQ2).
  Record fields: id, date, class (C1-C5), SEV, status, owner, summary, the
  detail, related public ids.
- **Public trace** (optional, after containment): a governance ticket or a
  memory-log line containing only the `PRIV-` id, date, coarse category
  ("security follow-up"), and status. It proves that a record exists and when
  it closed, without content.
- **Guard decisions** (ACK, override, would-block) are recorded without
  matched text (§5.4.5) and form the machine audit trail of the gate.

### 5.4 Enforcement (chosen: D1 Option D)

**5.4.1 One module, four call sites.** New `scripts/lib/ticket-content-guard.ts`
(final name at implementation) exports a pure function: input = parsed ticket
object + mode config + optional denylist; output = findings `{ruleKey, class,
fieldPath, occurrence, verdict}` with NO matched text. Call sites:

1. `scripts/helpers/ticket-store.ts` — inside `createTicketUnlocked` before the
   link write, and inside every mutation that sets free text (`moveTicket`
   `--result`/`--error`, `setUpstreamResolution` summary, description writes).
   The single choke point is `writeTicketAtomic` plus the create link path.
2. `scripts/mcp-upstream-server.ts` — on the sanitized request fields before
   its own write (§2 row 5).
3. `scripts/hooks/pre-commit.ts` — over staged files matching
   `^tickets/governance/(archive/)?[TU]-\d{8}-\d{3,4}\.yaml$`, reading the
   **staged blob** (what will be committed), not the working tree. This is the
   decisive control: it sees hand edits, intake writes, archive moves, and
   restores.
4. `scripts/audit.ts` — spawns a report command
   (`bun scripts/validate-ticket-content.ts --all --report`, new) that prints
   counts per rule key and per store, never text; ERROR in enforce mode when
   HARD hits exist in tracked stores.

**5.4.2 Rule table** (classification per `decision-write-integrity`
principle 2: HARD BLOCK only what the owner ruling binds or what is mechanical
hygiene; judgement stays ACK).

| Key | Family | Detects (by shape) | Class | Overridable |
|---|---|---|---|---|
| `P:pem-private-key` | patterns | PEM private-key armor header | HARD BLOCK | no |
| `P:vendor-token` | patterns | known vendor token prefixes at vendor length (reuse the prefix set of `.githooks/pre-rebase:17` and gitleaks defaults) | HARD BLOCK | no |
| `P:password-hash-format` | patterns | modular-crypt password-hash strings (bcrypt, argon2, sha-crypt `$id$` forms) | HARD BLOCK | no |
| `P:url-credentials` | patterns | `scheme://user:secret@host` | HARD BLOCK | no |
| `P:secret-assignment` | patterns | secret-named key (`password`, `secret`, `token`, `api key`, `client secret`, …) followed by `:`/`=` and a non-placeholder value of 8+ characters | HARD BLOCK | no |
| `P:jwt` | patterns | three base64url segments, header segment decoding to JSON | HARD BLOCK | no |
| `P:national-id` | patterns | national id number shapes (e.g. resident registration number layout) | HARD BLOCK | yes (numeric collisions) |
| `P:long-hex` | patterns | hex run of 32+ characters outside excluded fields | ACK | yes |
| `P:high-entropy` | patterns | base64/base64url run of 32+ characters above an entropy floor (floor tuned in shadow) | ACK | yes |
| `P:short-hex` | patterns | 7-40 hex in commit/pin context (`@`, `commit`, `sha`, PR refs) | DISPLAY | — |
| `D:client-name` | denylist | denylisted term (NFKC, case-folded; word-boundary for Latin, substring for Hangul) | HARD BLOCK | yes (common-word collisions) |
| `K:credential-handling` | keywords | phrases about storing/deriving/leaking credentials or hashes | ACK | — |
| `K:vuln-detail` | keywords | exploit, PoC, payload, injection-in-<path>, CVE id + deployed-system context | ACK (HARD on SEV1/SEV2 envelopes, §5.3.1) | — |
| `K:personal-contact` | keywords | email addresses (repository noreply identities excluded), phone numbers | ACK | — |

Placeholders never match: the guard reuses the placeholder allowlist of
`.gitleaks.toml` (`your_key_here`, `YOUR_TOKEN`, `example.com`, …).
Non-overridable rules have no false-positive story in a ticket: the fix is to
remove the content.

**5.4.3 False positives.**

- **Machine digest fields excluded by schema path**, not by value shape:
  `upstream.dedupe_key`, `upstream.request_sha256`, and any later machine
  field registered in one exclusion list in the guard module. A digest pasted
  into prose still matches.
- **Commit and pin SHAs** are DISPLAY in context; a bare 40-hex without context
  is `P:long-hex` only at 32+ characters, so short SHAs never prompt.
- **Keyword families start in shadow and may settle at DISPLAY** if the shadow
  window shows that routine governance work ("add a secret scanner") triggers
  them too often. This is a measured decision at the flip, not a promise.
- **Denylist collisions** (a client name that is also a common word) use the
  owner override.

**5.4.4 Denylist.** One term per line, `#` comments, UTF-8. Location:
`$XDG_CONFIG_HOME/ai-workspace/sensitive-terms.txt` (default
`~/.config/ai-workspace/sensitive-terms.txt`), overridable by
`AIWS_SENSITIVE_TERMS_FILE`. The guard refuses (config error, fail closed) a
path that resolves inside any git working tree. A missing file skips the `D:`
family with one visible WARN line per run; it never silently passes. Output
names the rule key and the term's line number in the denylist file, never the
term.

**5.4.5 ACK and override records.**

- **ACK** (agent or human): CLI flag `--content-ack '<ruleKey>@<fieldPath>#<n>=<reason>'`
  (repeatable). The store computes the required key set; a missing key refuses
  the write and lists the keys; unknown keys are rejected. The reason must pass
  the `decision-write-integrity` acknowledgement profile (12+ characters, 3+
  tokens) and is itself scanned by the guard. For hand edits, the pre-commit
  gate prints the exact `ticket.ts content-ack <id> ...` command (new
  subcommand) that records the ACK in place.
- **Owner override** (overridable HARD rules only): `--content-override
  '<ruleKey>@<fieldPath>#<n>=DEC-YYYYMMDD-NN'`. The guard checks that the
  decision record exists under `docs/decisions/` and names the ticket id and
  rule key. The decision record states "owner-confirmed false positive" and
  never the matched text.
- **Stored form**: a history action entry (existing shape, ticket-schema.ts:151)
  `{action: "content-ack" | "content-override", actor, from: "open", to:
  "acked" | "overridden", at}` plus new optional fields `rule`, `field`,
  `occurrence`, `span_len`, `reason` | `decision`. `span_len` is the length of
  the matched span (not derived from its value beyond length), so a different
  match at the same index re-requires the ACK. No hash, no text.
- **Honesty about authority**: the CLI cannot authenticate a human. An agent
  can write a decision record. The real checkpoint is the owner's PR review:
  every override arrives as a visible decision-record file and history entry in
  the diff. The `decision-write-integrity` maker/checker model is not
  achievable in a single-owner CLI workflow, and this design does not claim it.

**5.4.6 Rollout (off | shadow | enforce, per family).**

- Mode SSOT: a tracked config file (e.g. `docs/governance/ticket-content-gate.json`
  with `{patterns, denylist, keywords}`), so every flip is a reviewable diff.
  An environment variable may only RAISE strictness (for tests and dry runs);
  lowering requires the tracked change. This prevents an env-var bypass.
- Shadow: the guard computes verdicts, prints `would_block:<ruleKey>` lines,
  and appends them (id, rule key, field, occurrence, date — no text) to a
  gitignored local log under `.pipeline-state/` (.gitignore:28).
- Flip criteria per family, recorded in the decision record of the flip:
  14+ days in shadow, 10+ observed ticket writes, zero unexplained would-block
  events, and the backlog sweep for that family triaged (§5.5).
- Flip order: `P:` first (highest precision, mechanical hygiene), then `D:`
  (after the owner provisions the denylist), then `K:` (or `K:` settles at
  DISPLAY).
- Rollback: set the family to `off` in the config file. Schema changes are
  additive (optional history fields), so no data migration is needed.

### 5.5 Existing backlog

| Surface | State | Plan |
|---|---|---|
| Two tickets excluded from PR #2307 | local, uncommitted | Move the detail to private records; re-create as generic governance tickets with `PRIV-` pointers (or chat-only if no durable entry is needed). Do not commit the originals. |
| Live governance store (163 `T-`, 76 `U-`) | tracked, public, never scanned (§2 row 3) | Run the report sweep (`--all --report`, counts only) with all families in shadow. The owner reviews hits locally with a `--show-locations` flag that prints ticket id + field + occurrence (still no text; the owner opens the file locally). Redact in HEAD by ordinary PRs, in generic wording. |
| Archive (905 files) | tracked, public; client names found; masking in flight | The masking task can reuse the sweep to confirm completeness. Archive moves (`ticket.ts archive --apply`) re-stage files, so the pre-commit gate scans them: remediation must precede `enforce`, or archive runs will block. |
| Git history | everything above remains in history and in PR diffs | Out of scope (§5.6). |

Redaction PR diffs show the removed lines. They are already public in
history, so this adds no new exposure, but such a PR draws attention to them.
The owner may prefer one batched redaction PR with a neutral title (OQ6).

### 5.6 Git history (facts for the owner decision; not executed)

- A history rewrite (`git filter-repo` class) on a public repository requires
  a force-push to `main`, which workspace policy forbids without explicit owner
  action. It invalidates every clone, open PR, and worktree, and it changes
  the SHAs that tickets and designs cite.
- After a rewrite, GitHub can still serve old commits through PR refs and
  caches until a support purge request; forks and existing clones keep the old
  objects. Treat published content as permanently disclosed.
- Consequence for C2: any credential material that was ever published must be
  rotated, whatever the history decision. Descriptions of a hashing scheme
  cannot be rotated; the mitigation is changing the scheme or accepting the
  risk.
- Consequence for C1: the decision whether to tell the affected client is a
  business decision for the owner, not a repository action.

## 6. Scope, normative homes, and documents to change after approval

Root (L0) and templates (L1/L2) land in **separate PRs** (CLAUDE.md §9). PR-1
merges first; PR-2 branches from the merged `main` (CONSTITUTION §3.3). Every
path below exists on `origin/main` at `25075046d` (verified with `ls` /
`git ls-files`), except entries marked NEW.

### 6.1 One normative home per layer

The rule needs one authoritative text per layer. A project has no
CONSTITUTION (§2 row 23), and an L1 text cannot link into `docs/constitution/`
(the scrub rewrites such links, §2 row 25). Two homes are therefore required:
one for the workspace root, one for every project. Every other file links to
the home of its own layer and does not restate the rule.

| Layer | Normative home | Why this file |
|---|---|---|
| L0 (workspace root) | `docs/constitution/09-operations-workflow.md`, NEW §9.10 "Security-Sensitive Content in Tracked Artifacts and Incident Reporting (ADR-0110)" | (1) The rule is an operational rule on ticket stores and incident escalation. It sits next to §9.6 Escalation Procedures, whose Level 4 covers critical vulnerabilities. (2) `03-pr-workflow.md` was the other candidate, but two template markers pin its section hash (§2 row 33). Any §3 edit makes both markers stale (WARN in `verify-adr-governance.ts`). A later `propagate-to-templates.ts --marker-rewrite` would then splice the whole §3 body into `templates/common/docs/context.md` and `variant.context.template.md`, so a root PR would leak into templates. `09-operations-workflow.md` has no template marker. (3) The CONSTITUTION hub only summarizes chapters; chapter files carry the full text, and their banner (line 2) requires a hub link. |
| L1/L2/L3 (every project) | `templates/common/docs/context.md`, first COMMON-CONTEXT zone (:49-65), NEW subsection "Security-Sensitive Content and Incident Reporting (ADR-0110)" | (1) `docs/context.md` is the project-side replacement for CONSTITUTION (scrub target, §2 row 24) and is common-owned at scaffold (§2 row 35). (2) The COMMON-CONTEXT zone is the only context zone that reaches all 16 variant contexts (§2 row 32) and preserved project copies (§2 row 40). The COMMON-CONSTITUTION-PR zone reaches `templates/common` only, is not spliced on upgrade, and is root-sourced (it would need `--marker-rewrite`). (3) Precedent: the ADR-0080 PM authority section travels the same way. |

The two homes are not copies. The L0 home carries the full definition (C1-C5
table, allowed forms, per-kind rules for the root stores, SEV channel table,
guard pointer). The L1 home carries the project-side duties in 12-15 lines:
no C1-C5 content in upstream requests, delegation tickets, or the project's
own tracked files, issues, and PR text; the SEV1/SEV2 channel; the private-record
pointer form. It uses plain-text ADR references only and never names
CONSTITUTION or `docs/constitution/` (L0-leakage check, §2 rows 25-26).
Every delivered rule text carries the literal token `ADR-0110`. That token is
the census anchor (§7.4, §8).

Placement of the files the owner named:

| File | Exists? | Role |
|---|---|---|
| `CONSTITUTION.md` (root) | yes | hub link only: one sentence in the §9 summary (line 591), placed OUTSIDE every COMMON-CONSTITUTION zone so nothing is marker-injected. Templates get the L1 home instead. |
| `docs/constitution/09-operations-workflow.md` | yes | **L0 normative home** (§9.10) plus a one-line pointer in §9.6 Level 4 |
| other `docs/constitution/*` chapters | yes | unchanged; `03-pr-workflow.md` stays untouched on purpose (row 33) |
| `SECURITY.md` (root) | yes | link only: reporting-channel paragraph (§6.2) |
| `docs/context.md` (root) | **no** | nothing to change; the L0 equivalent is CONSTITUTION.md plus its chapters |
| `templates/common/docs/context.md` | yes | **L1 normative home** |
| `templates/common/SECURITY.md`, `templates/co-architect/SECURITY.md`, `templates/co-price/SECURITY.md` | yes | link only, pointing to `docs/security.md` and `docs/context.md` |
| `templates/common/docs/_common/security.md` and the 6 variant copies `templates/co-{architect,design,export,hr,news,price}/docs/security.md` | yes | link only: a short "Tickets, upstream requests and incident reports" section pointing to the `docs/context.md` subsection |
| a CONSTITUTION copy under `templates/` | **no** | templates carry none; CONSTITUTION reaches templates only through marker zones (§6.4) |

### 6.2 PR-1 — root (L0), hand edits

| File | Exact change |
|---|---|
| docs/constitution/09-operations-workflow.md | NEW §9.10 (normative L0 text, per §6.1); §9.6 Level 4 gains "Reporting channel and content rule: §9.10" |
| CONSTITUTION.md §9 summary (line 591) | append one sentence: tracked tickets and other public artifacts carry no security-sensitive content, and SEV1/SEV2 use a non-tracked channel, with a link to §9.10. Outside any COMMON-CONSTITUTION zone. |
| SECURITY.md (after "Reporting a Vulnerability") | NEW paragraph "Internal findings": external reporters keep the GitHub Security Advisory channel. Maintainers and agents never put SEV1/SEV2 detail or C1-C5 content into tracked tickets, issues, PR text, or commits. Link to CONSTITUTION §9.10. |
| AGENTS.md §3.7.5 (:153-160, outside the COMMON-AGENTS zone) | one sentence and a link to §9.10: governance tickets carry generic wording or a `PRIV-` pointer only |
| AGENTS.md Hub-and-Spoke, COMMON-AGENTS zone (:196) | replace the SEV clause per OQ1: "SEV1 = confirmed secret/credential exposure in a tracked repo → tell the user in chat at once, keep the detail in a private record outside the repository, block pushes, and file no tracked ticket until containment; SEV2 = exploitable shared-infrastructure vulnerability → same-day report to the user and the hub security PM through the private record, no tracked ticket until the fix ships; SEV3 = routine finding → normal tickets in generic wording only (ADR-0110)." The identical sentence lands in templates/common/AGENTS.md in PR-2. |
| agents/pm.md "Upstream Request Tickets" (:271-280) | triage step: redact `content:sensitive-suspect` tickets before commit; never quote matched text; link to §9.10 |
| docs/governance/agents/pm-gateway-workflow.md §3.12 (:67-97) | content-hygiene bullet next to prompt-injection handling; SEV envelope rule (§5.3.1); link to §9.10 |
| docs/guides/hub-operator-guide.md §2.3 (:60-65), §3.2 (:107-109), §6.1 (:204-208) | reconciled delegation rules (§5.2); the §6.1 SEV sentence (:206) is replaced with the new zone sentence word for word |
| skills/delegate-to-hub/SKILL.md (Step 3 :57-62, Step 4 :64-68; version 1.0.1 → 1.1.0) + byte-identical mirrors `.claude/` `.gemini/` `.agents/` `.codex/` `.hermes/skills/delegate-to-hub/SKILL.md` | §5.2 reconciliation |
| docs/lifecycle/skills/delegate-to-hub.md | lifecycle entry for the bump |
| skills/project-review/SKILL.md (:217; version 1.3.2 → 1.3.3) + root platform mirrors | deferred security findings → generic ticket with a `PRIV-` pointer, never verbatim |
| docs/templates/common-contract.json rows `delegate-to-hub` (:221-226) and `project-review` (:89-91) | version bumps to match the pipeline-published L1 copies (C-CM-03, §2 row 29; precedent: commit d2a988955 co-lands contract and `templates/common/skills/SKILLS.md`) |
| scripts/create-l3-scaffold.ts (:605-622, L0-only; no L1 copy) | the stub `SECURITY.md` gains a line: "Internal findings: follow docs/security.md and the ADR-0110 subsection of docs/context.md" (variant-creation channel, §7.2 row R6) |
| skills/promote-variant/SKILL.md (:237, L0-only; no L1 copy) | checklist bullet: the variant `SECURITY.md` and any variant `docs/security.md` carry the ADR-0110 pointer |
| docs/designs/2026-08-16-governance-backlog-design.md | addendum: content rule for governance tickets |
| scripts/ticket.ts (usage :378, :990; NEW `content-ack` subcommand; `--content-ack` / `--content-override` flags) | help text = CLI SSOT; `validate-ticket-doc-commands.ts` keeps docs aligned |
| scripts/helpers/ticket-store.ts, scripts/helpers/ticket-schema.ts | guard calls; optional history fields |
| scripts/mcp-upstream-server.ts (write path :714, instructions :1836/:1841) | intake guard; instruction text adds "no client names, credentials, hashes, or vulnerability detail" |
| scripts/lib/ticket-content-guard.ts (NEW), scripts/validate-ticket-content.ts (NEW) | module + report command (L0-only; see §7.2 row R2) |
| scripts/hooks/pre-commit.ts, scripts/audit.ts | gate + sweep |
| docs/governance/ticket-content-gate.json (NEW) | mode SSOT, all families `shadow` at landing |
| scripts/SCRIPTS.md, docs/VERSION_MANIFEST.md, CHANGELOG.md, docs/specs/registry.json | registrations via the normal pipeline |
| tests/unit/ticket-content-guard.test.ts (NEW), tests/unit/ticket-content-precommit.test.ts (NEW) | §8 |
| docs/adr/0110-…, this design | status Proposed → Accepted at merge |

**Pipeline-published (not hand-edited) in PR-1**: `/sync` step 4.5 writes
`templates/common/skills/{delegate-to-hub,project-review}/SKILL.md` and their
`templates/common/{.claude,.gemini,.agents,.codex,.hermes}/skills/` mirrors
(§2 rows 27-28). Step 4.505 regenerates the L1 lifecycle records. See §6.4 and
OQ10.

### 6.3 PR-2 — templates (L1/L2), hand edits plus explicit zone runs

| File | Exact change |
|---|---|
| templates/common/docs/context.md (first COMMON-CONTEXT zone, after :64) | NEW subsection "Security-Sensitive Content and Incident Reporting (ADR-0110)" — the **L1 normative home**; version footer 2.19 → 2.20 so the tree sync redelivers it (§7.2 row R4) |
| 16 × `templates/co-*/docs/co-*.context.md` | refreshed COMMON-CONTEXT zone, written by `propagate-to-templates.ts --docs --apply` (variant-context domain), not by hand |
| templates/common/AGENTS.md (zone :160-195, SEV clause at :193) | the PR-1 zone sentence, word for word |
| 16 × `templates/co-*/AGENTS.md` | refreshed COMMON-AGENTS zone via the same `--docs --apply` run (governance-agents domain); PM-04b must pass |
| templates/common/agents/pm.md "Upstream Reporting Duty" (:92-100, inside WORKSPACE-MANAGED :18-350) | "Describe facts only" gains: no client names, credentials or hash values, unfixed vulnerability detail, or incident specifics; use generic wording and a `PRIV-` pointer (ADR-0110). Version bump plus the matching `common_agents.pm` row in docs/templates/common-contract.json (:13-20). |
| templates/common/docs/_common/security.md | NEW section "Tickets, upstream requests and incident reports": two sentences and a pointer to the `docs/context.md` ADR-0110 subsection |
| templates/co-{architect,design,export,hr,news,price}/docs/security.md | the same section, byte-identical. Needed because the variant copy wins at scaffold (§7.2 row R5). co-design keeps its Dependency Overrides section. |
| templates/common/SECURITY.md, templates/co-architect/SECURITY.md, templates/co-price/SECURITY.md | one line under "Reporting a Vulnerability": internal findings follow `docs/security.md` (ADR-0110). Variant contact lines stay as they are. |
| templates/co-safety/skills/project-review/SKILL.md (1.3.4), templates/co-work/skills/project-review/SKILL.md (1.3.3) | variant forks of `project-review` (Fork Model): hand-port the deferred-security-finding row; patch-bump each |
| docs/templates/common-contract.json | `pm` row only (skill rows moved with PR-1) |

Not delivered to templates, by design: CONSTITUTION and its chapters, root
SECURITY.md, AGENTS.md §3.7.5, `pm-gateway-workflow.md` (excluded from the
`agents-governance-docs` domain), the hub operator guide ("not delivered to
variant projects", AGENTS.md:196), `scripts/ticket.ts` and the ticket store
(no `templates/common/scripts/ticket.ts`), the guard, the pre-commit gate, and
the `decision-write-integrity` skill. Projects receive the rule through the L1
home, the AGENTS.md zone, pm.md, `docs/security.md`, and the skills.

### 6.4 Delivery mechanics and PR boundaries

- **How a CONSTITUTION change reaches templates and projects.** It does not,
  as a file: no template carries CONSTITUTION (§2 row 23), and new-project
  blanks residual references (§2 row 26). Only the text inside
  `COMMON-CONSTITUTION` / `COMMON-CONSTITUTION-PR` zones of CONSTITUTION.md
  travels. `propagate-to-templates.ts --marker-rewrite` injects it into
  `templates/common/docs/context.md` and scrubs it (§2 rows 24-25). `/sync`
  does not run that step (§2 row 27). Projects then receive
  `templates/common/docs/context.md` at scaffold (common-owned) and on upgrade
  by wholesale tree sync. A project copy under CONTEXT PRESERVE receives only
  the COMMON-CONTEXT splice (§2 row 40), so COMMON-CONSTITUTION zone changes
  never reach it. Chapter files never travel. This design keeps the CONSTITUTION
  edit outside every zone and carries the project rule in the COMMON-CONTEXT
  zone instead.
- **Pipeline-published L1 skill copies ride PR-1.** A root skill edit leaves
  publish-pending L0/L1 drift that blocks `/sync` (dev-sync.ts:532-539). Step
  4.5 heals it by writing the L1 copies (dev-sync.ts:2039-2047), and C-CM-03
  then requires the contract rows in the same PR. Root SECURITY.md:34 names
  `propagate-to-templates.ts` the only authorized way to modify template
  files. This design treats pipeline output as outside the CLAUDE.md §9
  hand-edit boundary. If the owner reads §9 strictly, see OQ10.
- **Zone waves need an explicit run.** PR-2 hand-edits only the two L1 sources
  (`templates/common/AGENTS.md`, `templates/common/docs/context.md`). It then
  runs `bun scripts/propagate-to-templates.ts --docs --dry-run` and
  `--docs --apply`. `publishDocs` has no domain filter, so one run refreshes
  the governance-agents, variant-context and hermes-bootstrap zones. Run it on
  a `main` that already contains PR-1, so the paired `runL0L1Sync` writes
  nothing unexpected.
- **Variant-specific files ride the common PR.** No per-variant PR rule
  exists. All PR-2 files sit under `templates/`, and the zone gates (PM-04b,
  PM-03) expect common and variants to move together. The wave touches far
  more than 3 template files, which is high-risk under agents/architect.md:108.
  The OQ1 ruling covers the AGENTS.md wave. The security-doc wave (7
  `docs/security.md`, 3 `SECURITY.md`) and the two skill forks need the same
  confirmation (OQ11).
- **Contract claims.** docs/templates/common-contract.json declares agents,
  skills, commands, platform skills, scripts and platform settings only. It
  has no rows for AGENTS.md, context.md, SECURITY.md or `docs/security.md`, so
  only the skill rows (PR-1) and the `pm` row (PR-2) change.
- **Root/L1 zone window.** Between the PR-1 merge and the PR-2 merge, the root
  and L1 COMMON-AGENTS zones differ. No gate compares them (§2 row 30), so the
  window is silent. Keep it short: open PR-2 the same day.

**Platform impact**

| Platform | Impact | Files |
|---|---|---|
| Claude Code / Claude Desktop App / Antigravity / Antigravity CLI / Codex CLI / Codex Desktop App / Hermes Agent / Hermes CLI (CONSTITUTION §11.0) | prose reaches every surface through AGENTS.md, pm.md and docs/context.md, which are platform-neutral; enforcement lives in scripts and the git hook, which are platform-independent | skill mirrors listed in §6.2 |
| MCP intake (all clients) | the server instruction text changes for every installed client through the machine-global installer, not through templates | scripts/mcp-upstream-server.ts |

## 7. Propagation to variants, templates and upgraded projects

### 7.1 Channels (verified mechanics)

1. **Variant creation.**
   - `new-project.ts` copies `templates/common`, flattens `docs/_common/`, then
     overlays the variant. The variant wins every file except `docs/context.md`
     (and `skills/SKILLS.md` / `package.json`, which are special-cased).
     `extends:` agent stubs resolve against the L1 body (§2 row 34).
   - `create-l3-scaffold.ts` (the create-variant path) copies common, writes a
     TODO stub `SECURITY.md`, and appends the COMMON-AGENTS block from
     templates/common/AGENTS.md. Its `pm.md` extends the ROOT `agents/pm.md`
     (create-l3-scaffold.ts:875).
   - Promotion (`l3-to-variant-pipeline.ts`, `promote-variant`) requires the
     COMMON-AGENTS block. `project-to-variant.ts` sets `extends: "common"`.
     PM-03 forces a new variant into every marker-inject `target_variants`
     list (§2 row 43).
   - `templates/common/docs/variant.context.template.md` has NO COMMON-CONTEXT
     zone, so a new variant context gets its zones inserted by hand, as
     co-price and co-safety did.
   - `test-scaffold-delivery-parity.ts` bounds the delivery-tree gap between
     the two scaffold paths.
2. **Templates.** Root skill and script domains publish to `templates/common`
   in every `/sync`. Marker zones publish only on explicit
   `--marker-rewrite` / `--docs` runs (§2 row 27). The COMMON-AGENTS and
   COMMON-CONTEXT sources are the L1 files, which fan out to 16 variants
   (§2 rows 30, 32). Variant `docs/security.md`, `SECURITY.md` and skill forks
   have no propagation domain and no parity gate (§2 row 42); they change only
   by hand.
3. **Project upgrade.** `upgrade-project.ts` resolves a claim per file
   (upgrade-policy.ts `resolveClaim`, §2 row 36) over the effective tree
   (variant over common, upgrade-policy.ts:1015). It MERGEs managed zones
   (§2 row 37), OVERWRITEs `docs/security.md` from the common copy only
   (§2 row 38), adds `SECURITY.md` only if missing (§2 row 39), redelivers
   `docs/context.md` wholesale or splices COMMON-CONTEXT (§2 row 40), and
   deletes nothing outside `--prune-removed` (§2 row 41).
   `check-upgrade-coverage.ts --strict` gates unresolved claims and
   placeholders. It does not prove content delivery.
   `project-resync` Step 4 runs the same engine for fleet members; the 4
   excluded projects are not upgraded by the cycle (§2 row 44).

### 7.2 Per-change delivery matrix

| # | Change | (1) Variant creation | (2) Templates | (3) Upgrade of existing projects | Gap → follow-up |
|---|---|---|---|---|---|
| R1 | L0 home §9.10, CONSTITUTION hub sentence, AGENTS.md §3.7.5, root SECURITY.md, root pm.md, pm-gateway-workflow, hub guide | not delivered (L0-only by design) | not delivered: `docs` domain disabled (ADR-0069), `pm-gateway-workflow.md` excluded, §3.7.5 L0-only | not delivered | none; projects get R3-R8 instead |
| R2 | ticket guard, pre-commit gate, intake guard, ticket.ts | not delivered | not delivered (no L1 ticket CLI, §2 row 22) | not delivered; the intake guard protects the root store against every project's requests | none |
| R3 | COMMON-AGENTS SEV sentence | new-project: the variant AGENTS.md overlay carries the refreshed zone (after PR-2). L3 scaffold: block appended from L1 (create-l3-scaffold.ts:725-735). Promotion: block required; PM-03 lists the variant | common hand edit + 16 via `--docs --apply`; PM-04b ERROR until parity | AGENTS.md is MERGE_MANAGED; the COMMON-AGENTS zone is replaced from the variant template copy (managed-block-merge.ts:179; validate-templates.ts:7527-7529) | projects that are not upgraded keep the old clause → fleet upgrade wave + census (§7.4) |
| R4 | L1 home (COMMON-CONTEXT subsection in docs/context.md) | new-project: `docs/context.md` is common-owned, so the variant cannot overlay it (upgrade-policy.ts:803; new-project.ts:1239); `docs/<variant>.context.md` arrives with refreshed zones. L3 scaffold: `docs/context.md` delivered (skills/create-variant/SKILL.md:68). New variants: the zone in `docs/<variant>.context.md` needs hand insertion (variant.context.template.md has none) | common hand edit + footer bump; 16 variant contexts via `--docs --apply` | `docs/context.md`: tree-sync SYNC on the footer change, or the COMMON-CONTEXT splice under CONTEXT PRESERVE (context-sections.ts:450-466). `docs/<variant>.context.md`: DOCS_MERGE replaces the zone (upgrade-policy.ts:883-885) | a project copy without any COMMON-CONTEXT block waits for the next wholesale sync (context-sections.ts:462) → census; add the zone to variant.context.template.md (follow-up, generic ticket) |
| R5 | `docs/security.md` section | new-project: common copy flattened, then the variant copy overlays it for 6 variants, so all 7 copies carry the section. L3 scaffold: `_common/security.md` delivered. Promotion: a variant may ship its own copy, with no gate → promote-variant checklist (PR-1) | hand edit of 7 files; no propagation domain, no parity gate | OVERWRITE from the COMMON copy only (upgrade-project.ts:9997-10002); a project-evolved copy → CONFLICT, default SKIP (:10018) | evolved copies need `--disposition adopt-template=docs/security.md` or a manual port → listed per project in the census. Pre-existing defect, out of scope: upgrade overwrites co-design projects' copy with the common copy, which lacks the Dependency Overrides section (or flags a CONFLICT) |
| R6 | `SECURITY.md` pointer line | new-project: common copy, overlaid by co-architect/co-price copies, so all 3 are edited. L3 scaffold: TODO stub, which gains the pointer (PR-1). Promotion: checklist bullet (PR-1) | hand edit of 3 files | ADD_IF_MISSING: existing projects never receive it (upgrade-project.ts:8399-8416) | accepted: the normative project text lives in R4/R5, which do deliver. Changing the claim would overwrite project contact details; not proposed |
| R7 | pm.md "Upstream Reporting Duty" exclusions | new-project: all 16 variant pm.md are `extends:` stubs resolved against the L1 body (new-project.ts:1280-1320). L3 scaffold: the draft pm.md extends ROOT `agents/pm.md`, which has no such section; it arrives at promotion (`extends: "common"`) | common hand edit; variants inherit via `extends:` | agents/pm.md is MERGE_MANAGED; the WORKSPACE-MANAGED block (:18-350) is replaced | L3 drafts lack the duty until promotion; acceptable (drafts file no upstream requests in production) |
| R8 | delegate-to-hub and project-review skill changes | new-project / L3 scaffold copy common skills; co-safety and co-work ship their own project-review forks (hand-ported in PR-2) | delegate-to-hub, project-review: pipeline publish in PR-1; forks: PR-2 hand edit | `skills/**` SYNC_IF_NEWER (upgrade-policy.ts:951) → delivered because of the version bumps; platform mirrors follow the mirror rule | none beyond the census |
| R9 | create-l3-scaffold stub line, promote-variant checklist | affects every future variant | n/a (L0-only) | n/a | none |

### 7.3 What a project that never re-runs upgrade keeps

Nothing is pushed into a project. A project keeps its scaffold-time copies of
AGENTS.md, pm.md, docs/context.md, docs/security.md, SECURITY.md and the skills
until someone runs `upgrade-project` on it. The tree sync never deletes or
rewrites files outside its claims (§2 row 41). Three groups therefore stay
unprotected by the prose layer until acted on:

- projects in the fleet `excluded` list (4 entries);
- projects with an evolved `docs/security.md` (CONFLICT SKIP);
- projects not upgraded since PR-2 merged.

The root-side guard (R2) still protects the root store from their upstream
requests, because the intake check runs at the root.

### 7.4 Census and follow-ups

- **Census (read-only, after the post-PR-2 fleet upgrade wave)**: for every
  `Projects/*` checkout, count the files among `AGENTS.md`, `docs/context.md`,
  `docs/<variant>.context.md`, `docs/security.md`, `agents/pm.md` and
  `skills/delegate-to-hub/SKILL.md` that contain the anchor `ADR-0110`. Report
  per-file counts and the number of non-compliant projects only. Keep project
  names out of tracked text; list them in chat or the private record.
- **Follow-up tickets (generic wording)**: add the COMMON-CONTEXT zones to
  `variant.context.template.md`; extend `verify-delivered-versions.ts` with a
  content-anchor check, so the census becomes a standing gate; resolve the
  pre-existing co-design `docs/security.md` upgrade divergence.

## 8. Test / gate plan and acceptance commands

Unit tests build sensitive-looking fixtures at runtime (string concatenation),
so no secret-shaped literal sits in a tracked file.

- `tests/unit/ticket-content-guard.test.ts`: one positive and one negative
  case per rule key; placeholders never match; digest fields excluded by path
  but matched when pasted into prose; findings carry no matched text (assert
  on serialized output); denylist path inside a git tree → config error;
  missing denylist → WARN and `D:` skipped; ACK staleness when occurrence
  count or span length changes; override requires an existing decision record
  naming ticket id and rule key; env var can raise but not lower the mode.
- `tests/unit/ticket-content-precommit.test.ts`: staged-blob reading (working
  tree differs from index → index wins); archive moves scanned; shadow exit 0
  with `would_block` lines; enforce exit 1 listing keys only.
- Intake: extend the existing upstream-server tests — HARD hit in enforce →
  typed rejection with no echo; ACK hit → `flagged` + reason.

Acceptance commands (PR-1):

```bash
bun install --frozen-lockfile
bun test tests/unit/ticket-content-guard.test.ts tests/unit/ticket-content-precommit.test.ts
bun run test:unit
bun scripts/validate-ticket-content.ts --all --report      # counts only; exit 0 in shadow
bun scripts/validate-ticket-doc-commands.ts               # docs name only real ticket.ts subcommands
bun scripts/verify-adr-governance.ts                      # no NEW stale intentional-duplicate marker (03-pr-workflow.md untouched)
bun scripts/validate-templates.ts                         # C-CM-03: contract rows equal the published L1 skill versions
bun scripts/audit.ts
bun scripts/spec-register.ts --file docs/designs/2026-12-02-no-security-sensitive-tickets-design.md --source manual --status implemented
```

Acceptance commands (PR-2):

```bash
bun scripts/propagate-to-templates.ts --docs --dry-run    # lists only the expected zone refreshes
bun scripts/validate-templates.ts                         # PM-04b parity across 17 AGENTS.md; contract pm row; 0 errors
bun scripts/check-upgrade-coverage.ts --strict            # claims still resolve; no placeholder leak
bun scripts/test-scaffold-delivery-parity.ts              # both scaffold paths still bounded
git grep -c "ADR-0110" -- templates/common/AGENTS.md 'templates/co-*/AGENTS.md' templates/common/docs/context.md 'templates/co-*/docs/co-*.context.md' templates/common/docs/_common/security.md 'templates/co-*/docs/security.md' templates/common/agents/pm.md
bun scripts/audit.ts
```

**Delivery acceptance (proves channels 1 and 3, run after PR-2 merges):**

```bash
# (1) Fresh scaffold contains the rule (disposable; delete afterwards)
bun scripts/new-project.ts "e2e-adr0110-scaffold" --variant co-design
grep -l "ADR-0110" Projects/e2e-adr0110-scaffold/AGENTS.md Projects/e2e-adr0110-scaffold/docs/context.md \
  Projects/e2e-adr0110-scaffold/docs/co-design.context.md Projects/e2e-adr0110-scaffold/docs/security.md \
  Projects/e2e-adr0110-scaffold/SECURITY.md Projects/e2e-adr0110-scaffold/agents/pm.md \
  Projects/e2e-adr0110-scaffold/skills/delegate-to-hub/SKILL.md     # expect all 7 paths listed
# repeat with one variant without its own docs/security.md (for example co-deck)

# (2) Variant-creation path
bun scripts/test-l3-to-variant-promotion.ts                # COMMON-AGENTS block present; harness cleans up

# (3) Upgrade dry-run on one existing fleet member shows delivery
bun scripts/upgrade-project.ts Projects/<member> --dry-run
#   expect: AGENTS.md MERGE (COMMON-AGENTS replaced), agents/pm.md MERGE,
#           docs/context.md SYNC (or COMMON-CONTEXT splice under CONTEXT PRESERVE),
#           docs/<variant>.context.md DOCS_MERGE, docs/security.md OVERWRITE (or CONFLICT → census),
#           skills/delegate-to-hub SYNC_IF_NEWER 1.0.1 → 1.1.0, SECURITY.md SKIP (add-if-missing)
# after the apply run:
bun scripts/verify-delivered-versions.ts --project Projects/<member> --template templates/<variant>  # exit 0
```

The exact dry-run log wording was not verified; the reviewer checks the
claim and verdict per path, not the strings.

Manual acceptance (owner, local machine, after PR-1 merges): provision the
denylist file, run the sweep with `--show-locations`, and confirm that every
hit maps to a known item and that the output contains no term.

## 9. Rollout order and rollback

1. **PR-1 (root)**: docs + guard + call sites + gate, all families `shadow`;
   pipeline-published L1 skill copies + contract rows.
2. **PR-2 (templates)**, the same day: L1 home, zone sources, `--docs --apply`
   wave, pm.md, security docs, skill forks (OQ1 ruled; OQ11 pending).
3. **Fleet delivery**: `project-resync` Step 4 upgrade wave; then the census
   (§7.4) and follow-ups for CONFLICT and excluded projects.
4. **Backlog remediation** (§5.5) during the shadow window: one batched
   redaction PR (OQ6).
5. **Flips** per §5.4.6: `patterns` → `denylist` → `keywords`, each with a
   decision record.
6. **Closeout**: ADR-0110 → Accepted; design status → implemented.

**Rollback**: (a) behavior — set the family to `off` in
`docs/governance/ticket-content-gate.json` (one-line PR). (b) code — revert
PR-1. The extra history fields are optional, so tickets written with ACK
entries stay valid under the reverted validator only if `validateTicket`
ignores unknown keys. Confirm this at implementation; if it rejects them, the
revert must keep the schema addition. (c) docs — revert PR-2 independently and
rerun `--docs --apply`. Projects that were already upgraded keep the delivered
text until their next upgrade.

## 10. Risks

| Risk | Mitigation |
|---|---|
| Keyword families flood routine work with ACK prompts | shadow first; measured flip; allowed to settle at DISPLAY |
| Agents ACK everything to get past the gate | ACKs are visible in the PR diff with reasons; reasons pass a form check; HARD rules are not ACK-able |
| Denylist absent on a machine or in CI | WARN on every run; all commits run through `/sync` on the owner checkout; CI stays pattern-only (OQ3 ruled) |
| Denylist file leaks into the repo | a path inside a git working tree is a fail-closed config error |
| Gate blocks archive runs because of old content | remediation precedes enforce (§5.5) |
| Intake rejections confuse fleet agents | the typed error names rule keys and points to the §5.1 definition in the server instructions |
| Override authority is not cryptographic | stated openly (§5.4.5); owner PR review is the checkpoint |
| CI detects only after push | prevention lives in the pre-commit gate and the write paths; CI is defense in depth |
| gitleaks still exempts governance tickets | the guard covers the C2 shapes field-aware; removing the exemption needs a digest-field shape change — follow-up |
| 17-file zone wave plus 10-file security-doc wave | one identical sentence per file; PM-04b pins AGENTS.md; OQ1 ruled, OQ11 pending |
| Root and L1 COMMON-AGENTS zones diverge silently between merges | no gate exists (§2 row 30); PR-2 the same day |
| Editing `03-pr-workflow.md` later re-triggers the marker splice | rule lives in §9.10; record in §9.10 that §3 edits need a marker re-seed plan |
| Existing projects never upgraded, or with evolved `docs/security.md` | census and per-project follow-up (§7.3, §7.4); the root intake guard still applies |
| New variants created without COMMON-CONTEXT zones | follow-up: zones in variant.context.template.md; PM-03 already forces registration |

## 11. Accessibility

Documentation, script-gate, and hook changes only — no UI and no rendered
user-facing surface. **Exempt from ADR-0065 accessibility review.**

## 12. Open questions and owner rulings

Rulings recorded 2026-12-02 (owner, session instruction). The recommended
answer became the ruling in each case; ADR-0110 records the same list.

1. **OQ1 — COMMON-AGENTS zone change. RULED: yes.** Amend the SEV sentence in
   root AGENTS.md (PR-1) and in the 17 template AGENTS.md as a templates wave
   (PR-2), PM-04b-pinned.
2. **OQ2 — private record location. RULED: local directory default** under the
   user-config root (never committable). An owner-held private repository
   stays an optional durable alternative.
3. **OQ3 — denylist in CI. RULED: CI stays pattern-only.**
4. **OQ4 — enforcement order and soak. RULED: accepted.** `patterns` →
   `denylist` → `keywords`, each with 14+ days in shadow, 10+ writes, and zero
   unexplained would-blocks.
5. **OQ5 — SEV1 auto-ready. RULED: keep** `autoReadySev1Ticket` for
   content-free `U-` envelopes only.
6. **OQ6 — backlog redaction form. RULED: one batched redaction PR** with a
   neutral title. The archive masking task uses the sweep as its completeness
   check.
7. **OQ7 — adjacent surfaces. RULED: follow-up design** for `memory/`,
   `docs/reports/`, `docs/decisions/`, PR bodies, GitHub issues, and public
   fleet repos.
8. **OQ8 — git history. OPEN (owner).** Rewrite or accept (§5.6). Not decided
   by this design.
9. **OQ9 — authorization registry organization name. OPEN (owner).** The
   tracked co-security authorization registry template carries a scope-target
   row naming an organization. Is that organization the owner's own (no
   action) or a client (C1, redact)? Not decided by this design.
10. **OQ10 — NEW. CLAUDE.md §9 and pipeline output.** Does the owner accept
    that PR-1 carries the pipeline-published L1 skill copies and contract rows
    (§6.4)? The alternative is to move both skill edits to PR-2 as root+L1
    hand edits, which §9 also forbids. Recommended: accept, because
    `propagate-to-templates.ts` is the sanctioned writer.
11. **OQ11 — NEW. High-risk threshold for the non-AGENTS waves.** Does the OQ1
    ruling also cover the 7 `docs/security.md`, 3 `SECURITY.md` and 2
    project-review fork edits in PR-2 (agents/architect.md:108)? Recommended:
    yes, in the same PR-2.
