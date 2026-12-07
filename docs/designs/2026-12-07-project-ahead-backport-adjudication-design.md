# PROJECT_AHEAD Backport Adjudication — 2026-12-07 Fleet Dry-Run

- **Status**: Implemented
- **Date**: 2026-12-07
- **Owner**: architect (PM dispatch)
- **Source**: 2026-12-07 fleet upgrade dry-run advisories (`upgrade-project`
  `PROJECT_AHEAD` rows). Worktree branch `pr/20261207-backports`.
- **Related**: `tickets/governance/U-20261204-001.yaml` (co-consult, resolved),
  design
  [2026-12-05-co-consult-investment-feasibility-design.md](2026-12-05-co-consult-investment-feasibility-design.md)

## 1. Problem and evidence

The 2026-12-07 fleet dry-run reported five project-side files whose content is
newer than, or differs from, the file of record in the owning template. Two
classes exist:

- **Version ahead** — the project's `@version`/frontmatter version is higher
  than the template's, which usually means the project improved the file after
  the last delivery.
- **Equal version, different bytes** — no version signal at all; the drift is
  either an improvement that never got a bump or a project-local edit.

"Project ahead" is a measurement, not a verdict. A higher project version can
also mean the project forked away from an adjudicated template adaptation, and
an equal-version diff can be a policy deviation inside a delivered core script.
Each candidate must be read before anything is promoted, because a wrong
backport writes project-local content into every future scaffold.

## 2. Decision method

For each candidate:

1. Resolve the owning tree (variant template vs. `templates/common`).
2. Diff the project copy against the template copy.
3. Classify the change as *capability/fix* (other projects should get it),
   *project-local* (must not propagate), or *already adjudicated* (a previous
   decision deliberately produced the template copy).
4. Backport only the capability/fix class, with a version bump, registry update,
   and a test where the change is behavioural. Record the other classes as
   no-backport with the reason.
5. A candidate that would introduce a new rule rather than fix an existing one
   stops here and becomes a ticket.

## 3. Adjudication

| # | Project | File | Owning tree | Verdict |
|---|---|---|---|---|
| 1a | co-abap | `scripts/dispatch-parallel.ts` | `templates/common/scripts/` | **do not backport** — ticket filed |
| 1b | co-abap | `scripts/dispatch.ts` | `templates/common/scripts/` | **do not backport** |
| 2 | co-consult | `skills/investment-feasibility-review/SKILL.md` | `templates/co-consult/skills/` | **do not backport** — already adjudicated |
| 3 | co-price | `skills/i18n-audit/SKILL.md` | `templates/co-price/skills/` | **do not backport** — no-op |
| 4a | co-work | `scripts/humanize/tests/humanize-adapter-config.test.ts` | `templates/co-work/scripts/humanize/tests/` | **backport** |
| 4b | co-work | `scripts/lib/repo-integrity.ts` | `templates/common/scripts/lib/` | **do not backport** — project-local edit |

### 3.1 co-work `humanize-adapter-config.test.ts` (backport)

The project adds one line to the `envLink()` test helper:

```ts
return readlinkSync(p).replace(/\\/g, '/');
```

with a comment explaining that Windows returns the link target with
backslashes. The tests assert POSIX-relative literals
(`'../../external-config/humanize.env'`), so on `windows-latest` every symlink
row failed while the same rows passed on Linux and macOS. This is a real
portability defect in the delivered file, not a project-local preference.

The co-work file states in its own header that it mirrors
`templates/co-deck/scripts/co-deck/tests/humanize-adapter-config.test.ts` and
that "the two config contracts are pinned identically". The two adapters are
parallel copies and `.github/workflows/test.yml` runs a three-OS matrix, so the
same fix is applied to the co-deck twin as well; leaving one copy unpatched
would keep the twin pins divergent.

**Change**: `envLink()` normalizes separators in both copies. Version
`1.0.0 → 1.0.1` in each file header and in each variant's
`scripts/<variant>/SCRIPTS.md` registry row. The assertion values are not
touched — normalizing the read side is what keeps them valid.

**Why not normalize the assertions instead**: the assertion strings are the
contract. Rewriting them per platform would spread a separator-specific
expectation across every row and still break if the platform changed shape.
One normalization at the single read point is the smaller and more honest fix.

### 3.2 co-abap `dispatch-parallel.ts` / `dispatch.ts` (do not backport)

The project copy is much larger than the common copy: `dispatch-parallel.ts`
v2.4.1 (769 lines) against common v1.1.2 (6.5 KB), and `dispatch.ts` v1.2.0
against common v1.1.1. The additions look generic — `--platform` / `--plan`
fan-out with per-tier model resolution, a plan parser, an untrusted-plan prompt
fence, an `--out-dir` containment check, and staged `SIGTERM`→`SIGKILL`
shutdown — but the file is built around a SAP write-authorization model that
the common layer does not have:

- `SapScope` (`packages`/`objects`/`actions`/`maxClass` R2|R3) on every plan row.
- A pre-dispatch human grant (`--grant <runId>`) resolved from
  `scripts/lib/sap-action-lib.ts`; write rows require it.
- `buildChildEnv` forces `SAP_PROXY_MAX_CLASS`, `SAP_DISPATCH_MODE`, and grant
  variables into each child.
- `buildAdapter`/`proxyArgv` inject `scripts/sap-mcp-proxy.ts` per platform via
  MCP config, CLI flags, or `GEMINI_CLI_SYSTEM_SETTINGS_PATH`.
- Both referenced scripts exist only in co-abap; neither is in
  `templates/common`.

The governing rules live in co-abap's own
`docs/adr/0007-parallel-dispatch-grants.md` and
`docs/adr/0006-sap-approval-security-model.md` — a grant model the workspace
root has never adopted. Copying the file into common would import a security
policy by side effect and would ship `sapScope` typing to every variant.

`dispatch.ts` adds nothing independent: its diff is the fan-out delegation
(`--platform`/`--plan` → `dispatchParallel.runPlatformMode`), documentation for
those flags, and a single-quote reflow that contradicts the delivered
double-quote strict profile used by the common scripts. Backporting it alone
would reference an entry point common does not have.

The generic half is worth having eventually, and it does not overlap the
existing `scripts/orca-dispatch.ts` — that wrapper pins a model per Orca
*route* for a single launch; it does not fan out plan rows. Deciding how a
grant-free common fan-out should look (grant model optional, replaced, or
absent) is a new rule, so it is filed as a manual ticket instead of being
invented here.

### 3.3 co-consult `investment-feasibility-review` (do not backport)

The project file is v2.2.1 and the template file is v1.0.0, which looks like a
regression. It is not: U-20261204-001 is **closed (done, PR #2383)** and
`docs/designs/2026-12-05-co-consult-investment-feasibility-design.md` records
the adjudication. The template copy is a deliberate adaptation of the project
method, and that design explicitly *rejects* copying the source unchanged. The
differences in the diff are exactly the required corrections:

- Tooling is resolved by capability and platform instead of requiring named
  `xlsx`/`docx` skills.
- Independent validated recalculation replaces the source's XML cache injection
  and plain-recalculation instruction.
- Specialist work is routed through the PM; parallel agent spawning is no longer
  required.
- Output locations follow the project context doc instead of a hard-coded path.
- English-only policy and translation zones are retained, with the Korean
  triggers reviewed rather than copied verbatim.

The v1.0.0 line belongs to the template's own lineage; it is not a downgrade of
v2.2.1, so version numbers are not comparable across the fork. Re-applying the
project file would re-introduce four rejected behaviours.

One follow-up is project-side and outside this change: the project copies still
carry `<!-- LOCAL-PATCH(upstream-request: U-20261204-001) -->` although the
request is closed. The project clears that stale marker when it adopts the
template file on its next upgrade.

### 3.4 co-price `i18n-audit` (do not backport)

The only difference is YAML quoting: the project has `version: "2.1.0"` and the
template has `version: 2.1.0`. Both parse to the same string (`2.1.0` is not a
YAML number), so there is no behavioural difference and nothing to fix. The
unquoted form is the dominant template convention (237 unquoted against 37
quoted across `templates/*/skills/*/SKILL.md` and
`templates/common/skills/*/SKILL.md`), so the template stays as it is.

### 3.5 co-work `repo-integrity.ts` (do not backport)

The project replaced the operator's address with `<user>` in a comment
paragraph that records the 2026-11-09 identity census. Three reasons not to
promote it:

- The paragraph is **evidence**: it states which identities the census found.
  Replacing the address with a placeholder removes the fact the sentence exists
  to record.
- There is no privacy gain. The address is the operator's public commit
  identity, present in the full git history of the public repository and named
  deliberately in
  `docs/designs/2026-11-09-repo-integrity-mode1-detector-design.md` §Census.
  Scrubbing one comment while the design doc keeps the address makes the two
  records disagree.
- `lib/repo-integrity.ts` is a delivered core script (L0+L1). The project's edit
  carries no `LOCAL-PATCH` marker, so it is an unmarked variant edit inside a
  delivered core file. The supported disposition is the delivery's own eviction
  adjudication on the next upgrade — not a template change that legitimizes the
  edit.

If the team does want personal addresses out of template prose, that is a policy
sweep across templates *and* design docs, not a single-file backport. Nothing
here invents that policy.

## 4. Files and integration

| Surface | Action |
| --- | --- |
| `templates/co-work/scripts/humanize/tests/humanize-adapter-config.test.ts` | Normalize separators in `envLink()`; header `1.0.0 → 1.0.1` |
| `templates/co-deck/scripts/co-deck/tests/humanize-adapter-config.test.ts` | Same fix, keeping the twin pins identical; header `1.0.0 → 1.0.1` |
| `templates/co-work/scripts/co-work/SCRIPTS.md` | Registry row `1.0.0 → 1.0.1` with the change note |
| `templates/co-deck/scripts/co-deck/SCRIPTS.md` | Registry row `1.0.0 → 1.0.1` with the change note |
| `tickets/governance/` | New manual ticket for the generic fan-out design question |

No `SKILL.md` changes this round, so no platform mirror regeneration is needed.

## 5. Alternatives and trade-offs

| Option | Benefit | Cost | Decision |
| --- | --- | --- | --- |
| Backport the fix to co-work only | Smallest diff | Leaves the co-deck twin failing on Windows, contradicting its own "pinned identically" contract | Reject |
| Rewrite the assertions to be platform-aware | No normalizing helper | Multiplies platform logic across every row; loses the POSIX contract wording | Reject |
| Copy the co-abap dispatcher into common | Gains a proven fan-out implementation | Imports the SAP grant model into every variant; a security policy change by side effect | Reject — ticket |
| Copy the co-consult v2.2.1 file over the template | One less diff | Re-introduces four behaviours the 2026-12-05 decision rejected | Reject |
| Backport all five candidates mechanically | Fast | Writes project-local content into every future scaffold | Reject |

## 6. Platform Impact

| Platform | Impact |
| --- | --- |
| Claude Code | `None`. Test-only change inside two variant templates; no agent, skill, or command surface is touched. |
| Antigravity / Gemini | `None`. Same reason — no skill mirror regeneration is triggered because no `SKILL.md` changed. |
| Codex / Hermes / `.agents` | `None`. Same reason. |
| `templates/common` | No change. The only common-layer candidate (`repo-integrity.ts`) was declined with the reason in §3.5. |

## 7. Implementation and verification

1. Apply the fix to both template copies and bump the four registry/header
   versions.
2. Run both touched suites directly:
   `bun test ./templates/co-work/scripts/humanize/tests/humanize-adapter-config.test.ts`
   and the co-deck twin.
3. Run `bun scripts/audit.ts`, `bun scripts/validate-templates.ts`,
   `bun scripts/typecheck.ts`, and `bun scripts/verify-scripts.ts --verify`.
4. File the fan-out design ticket and record the no-backport decisions here.
5. Land through the normal `/sync` pipeline; projects receive the fix on their
   next upgrade.

## 8. Acceptance criteria

- Both template copies normalize the link target before asserting, and both
  suites pass.
- Both variant registries record version `1.0.1` with the reason.
- No `Projects/` checkout is modified by this change.
- Every candidate in §3 has a recorded verdict and a stated reason.
- The generic-fan-out question is filed as a ticket rather than decided here.

## 9. Outcome

Verified: 16 tests pass in the co-work suite and 14 in the co-deck suite. The
ticket for the fan-out design question is filed under `tickets/governance/`.
