# Generic Multi-Platform Plan Fan-Out — Promotion Adjudication (T-20261207-019)

- **Status**: Implemented (decision recorded: reject promotion; no common-layer change)
- **Date**: 2026-12-08
- **Owner**: architect (PM dispatch)
- **Source**: `tickets/governance/T-20261207-019.yaml`, filed by
  [2026-12-07-project-ahead-backport-adjudication-design.md](2026-12-07-project-ahead-backport-adjudication-design.md) §3.2
- **Spec id**: `2026-12-08-generic-fanout-adjudication-design`
- **Related**: ADR-0114 (Orca multi-route model pinning),
  [2026-12-07-orca-multi-tool-tier-routing-design.md](2026-12-07-orca-multi-tool-tier-routing-design.md),
  [2026-09-24-platform-ssot-constant-design.md](2026-09-24-platform-ssot-constant-design.md),
  co-abap `docs/adr/0006-sap-approval-security-model.md` and `docs/adr/0007-parallel-dispatch-grants.md`

## 1. Summary

`Projects/co-abap/scripts/dispatch-parallel.ts` v2.4.1 adds a `--platform` /
`--plan` fan-out: it parses a plan file, resolves a model per platform and
tier, spawns one CLI process per row, and stages `SIGTERM` → grace → `SIGKILL`
shutdown. The question is whether a domain-neutral core of that fan-out should
move to `templates/common`, with the SAP write-authorization model replaced by
an optional variant-supplied hook (option A), or whether the promotion should
be rejected (option B).

**Decision: B — reject.** Promote nothing. The measured adoption base is one of
seventeen project checkouts, and that one is a project-local fork that its own
variant template does not carry. No second variant has the feature or a filed
need. The genuinely neutral portion is small (roughly the plan parser, the
out-dir containment check and the staged-kill helper), while the rest is either
entangled with the SAP proxy/grant contract or duplicates the platform and
model registry that `scripts/lib/orca-dispatch-lib.ts` already owns. A common
fan-out would ship code with zero consumers and a second platform/model/launch
axis in one repository.

## 2. Evidence

### 2.1 Adoption base — 1 of 17

All seventeen project checkouts carry `scripts/dispatch-parallel.ts`:

| Copy | Count | State |
| --- | ---: | --- |
| Byte-identical to common v1.1.2 (`b7240f0f…`) | 15 | no fan-out |
| `co-abap-plugin` | 1 | 224 lines; differs from common only in the `@version` line (1.1.1) and a type-only export form; no fan-out |
| `co-abap` | 1 | 769 lines; the v2.4.1 fan-out fork |

That is a **5.9 % adoption rate** (1/17). Two stronger facts sit beside it:

- **The owning L2 template does not carry it.** `templates/co-abap/scripts/co-abap/dispatch-parallel.ts`
  is a 96-line thin wrapper over the common module (ADR-0050 Part 1), with
  `dispatch.ts` at 49 lines and `dispatch-serial.ts` at 82. The fan-out exists
  only in the L3 project checkout, not in the template that would deliver it to
  future projects.
- **No second variant has it or is close to it.** `runPlatformMode`, `parsePlan`
  and `fanOut` appear nowhere outside `Projects/co-abap`. `co-safety` carries a
  199-line `scripts/lib/plan-parser.ts` for ExitPlanMode markdown (different
  shape: per-task `agent`/`tier`/`model`/`platform`) and **zero consumers** —
  only registry rows reference it. It does not spawn processes and shares no
  contract with the fan-out, so it is not an adopter.

No ticket or design other than this one and its source audit requests a common
plan fan-out. `docs/designs/ai-workspace-service-platform-roadmap.md` describes
`dispatch.ts` as session-scoped ad-hoc fan-out with no persistent state; it does
not schedule a common fan-out.

### 2.2 What the common dispatch layer already does

| Script | Version | Real spawn? | Role |
| --- | --- | --- | --- |
| `templates/common/scripts/dispatch-parallel.ts` | 1.1.2 | No | In-process task list; `dispatchAgent` returns a "CLI dispatch cannot invoke the host Agent tool" failure unless `--dry-run` |
| `templates/common/scripts/dispatch-serial.ts` | 1.1.3 | No | Same, sequential with dependency checks |
| `templates/common/scripts/dispatch.ts` | 1.1.1 | No | Mode router over the two modules |
| `scripts/orca-dispatch.ts` + `scripts/lib/orca-dispatch-lib.ts` | 2.1.1 | Yes | The sanctioned launch channel: platform → Orca route → catalog → model/effort, with an evidence JSONL line and ADR-0114 pinning |

The common layer's real dispatch path is Orca. A common fan-out that spawns
`claude -p` or `codex exec` directly would not extend that path; it would open a
**second launch channel** beside it.

### 2.3 How much of co-abap's code is genuinely domain-neutral

The file is 769 lines, 706 non-blank. Direct SAP/grant/proxy references occupy
72 non-blank lines (10.2 %); `mode === 'write'` branches add 10 more sites. The
split by component:

| Component | Approx. lines | Domain-neutral? |
| --- | ---: | --- |
| `parsePlan` (JSON + markdown table) | 41 | Yes |
| `stripFrontmatter` + `buildPrompt` + fence constants | 31 | Mostly — neutral text, SAP-flavored fence warning |
| `resolveOutDir` (containment + symlink resolution) | 14 | Yes |
| `killCommand` / `stagedKill` / shutdown handlers | 43 | Yes |
| `printTable` / `flagValue` | 14 | Yes |
| `buildAdapter` / `buildAdapterBase` | 58 | Entangled — proxy args, read/write modes, Hermes caveat |
| `buildChildEnv` | 14 | Half neutral allowlist, half forced `SAP_PROXY_*` |
| `resolveModel` | 16 | Neutral, but duplicates `lib/orca-dispatch-lib.ts` |
| `runRow` | 70 | Entangled — worktree, proxy config, SAP env, grant id |
| `fanOut` | 46 | Entangled — grant precondition and revoke |
| `runPlatformMode` | 52 | Entangled — grant flags, Hermes refusal |
| `SapScope`, `validateScope`, `validateWriteRows`, `GrantApi`, `defaultGrantApi`, `proxyArgv` | ~90–100 | No — SAP-only |

Roughly **145 lines are reusable as-is**, **~270 need rework**, and **~90–130
are SAP-only**. The neutral core is therefore well under half the file and
smaller than the new contract surface a common fan-out would introduce.

### 2.4 The abstraction leaks

1. **A second platform vocabulary.** co-abap declares `PLATFORMS = [claude,
   codex, gemini, hermes, antigravity-cli]` (5). The common
   `lib/orca-dispatch-lib.ts` declares `PLATFORMS = [claude, gemini,
   antigravity, gemini-cli, codex, deepseek, hermes, zai, zcode]` (9). Two
   platform lists in one repository drift by construction — the exact failure
   class the 2026-09-24 platform-SSOT design documents.
2. **A second model table.** co-abap maps Claude to the short aliases
   `opus`/`sonnet`/`haiku`; `registryModels()` in the Orca lib reads the full
   registry IDs from `docs/workspace-schema.json`. Two resolvers give two
   answers for the same tier.
3. **A second launch channel.** Orca launches carry route/effort evidence and
   are covered by `scripts/hooks/orca-model-gate.ts`. Direct CLI spawns bypass
   both. Promoting the fan-out as "the" common multi-agent runner would
   legitimize an unaudited launch path.
4. **Authorization is not a bolt-on hook.** In co-abap the pre-dispatch grant
   decides the child's proxy ceiling (R0 vs R2/R3) and is injected through argv,
   environment *and* per-platform MCP configuration. A variant-supplied hook
   would have to own the whole child-construction path — at which point the
   "generic core" is no longer generic.

## 3. Decision

**Option B — reject promotion.** Keep `Projects/co-abap`'s fan-out project-local
under its own ADR-0006/0007 grant model. Make no change to
`templates/common/scripts/dispatch.ts`, `dispatch-parallel.ts`,
`dispatch-serial.ts`, their registries, or the model/platform libraries. Close
`T-20261207-019` as rejected with this record as the evidence.

## 4. Why the alternative loses

**Option A — generic core plus an optional authorization hook.**

- **Zero consumers at landing.** co-abap would not consume the common core
  without a refactor that this ticket forbids and that its grant/proxy contract
  makes non-trivial. Its own L2 template does not carry the fan-out. No other
  variant does. The shipped code would be exercised by nothing but its own
  tests.
- **It cannot be strictly additive for free.** Adding `--platform`/`--plan` to
  the common `dispatch-parallel.ts` changes the CLI/help/registry contract and
  introduces the second launch channel of §2.4(3). "No behaviour change for
  existing dispatch" would hold only by keeping the new path dormant — the same
  dead code, now inside a delivered core script that every variant inherits and
  must maintain.
- **The hook is the hard part, not the easy part.** Because the grant controls
  env, argv and MCP config per row, the optional hook would be an adapter
  factory, not a callback. Designing it now, against one adopter whose policy
  the workspace has never adopted, is speculative abstraction — the opposite of
  the "no speculative abstractions" standard.
- **A narrow library-only promotion (parser + containment + staged kill) is
  still speculative.** It would be ~100 lines with no importer. Waiting costs a
  copy on the day a second adopter appears; shipping early costs a maintained
  public surface with no user.

**Option A vs. B summary:** A buys future convenience for an unmeasured demand
and pays with a second platform/model/launch axis plus dead delivered code. B
keeps one platform registry, one model resolver, one launch channel and one
security model, and defers the abstraction until a second adopter proves it.

## 5. What would change the answer

Re-open the promotion if any of these becomes true, and measure it before
acting:

1. **A second adopter.** A second project checkout carries `--platform`/`--plan`
   fan-out, or a second variant's PM files a need for it. The abstraction then
   has an n of 2 and can be designed from two concrete shapes. The core must
   reuse `lib/orca-dispatch-lib.ts` `PLATFORMS`/`registryModels` — never add a
   third table.
2. **Orca becomes the fan-out host.** If the common layer gains a
   route-aware multi-row runner (fan-out over Orca routes), the capability
   belongs there with Orca's pinning and evidence, not in `dispatch-parallel`.
3. **The workspace adopts a write-authorization model.** If a grant or approval
   model becomes workspace policy, the hook question becomes a policy decision
   tied to that model, not a code promotion out of co-abap.
4. **co-abap promotes the dispatcher to its L2 template.** The template file
   then becomes the source of record. Common promotion still requires a second
   adopter; a single variant's L2 file is still not a common contract.

## 6. Platform Impact

| Platform | Impact |
| --- | --- |
| Claude Code | `None`. No agent, skill, command or hook file is touched. |
| Antigravity / Gemini CLI | `None`. No `SKILL.md` changes, so no platform skill mirror is regenerated; the `GEMINI.md` surface is untouched. |
| Codex / Hermes / `.agents` | `None`. Same reason — documentation-only decision record. |
| `templates/common` | `None`. The decision is explicitly *not* to change the common dispatch layer; no script, registry row or version changes. |

## 7. Verification

Documentation-only change; no behavioural test is added. Reproducible evidence
checks (read-only):

```bash
# adoption base: 15 identical, 1 plugin near-copy, 1 fan-out fork
for f in Projects/*/scripts/dispatch-parallel.ts; do shasum "$f"; done
shasum templates/common/scripts/dispatch-parallel.ts

# no second adopter outside co-abap
grep -rln "runPlatformMode\|fanOut(" Projects templates scripts --include='*.ts'

# two platform vocabularies
grep -n "PLATFORMS = \[" scripts/lib/orca-dispatch-lib.ts Projects/co-abap/scripts/dispatch-parallel.ts

# SAP coupling density
grep -c -E "SAP_|sapScope|SapScope|grant|Grant|proxy|Proxy|abap" Projects/co-abap/scripts/dispatch-parallel.ts
```

Gates: `bun scripts/audit.ts`, `bun scripts/typecheck.ts`,
`bun scripts/verify-scripts.ts --verify`.

## 8. Acceptance criteria

- [x] Evidence records the measured adoption count (1/17), the L2-template
      state (thin wrapper, no fan-out), and the absence of a second adopter.
- [x] The neutral/entangled split is quantified, not asserted.
- [x] The decision rejects option A and states why the alternative loses.
- [x] The record names the conditions that would change the answer.
- [x] No file under `Projects/co-abap` is modified.
- [x] No code change lands in `templates/common`; all three gates are green.
