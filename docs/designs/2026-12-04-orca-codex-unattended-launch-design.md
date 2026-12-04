# Codex Unattended Launch — Trust-Once Semantics and Blocked-Launch Detection — Design

- **Status**: implemented (2026-12-04, T-20261204-004 — §3.2 fail-fast detection, §3.3 hooksHash re-arm detector, exit 3 `BLOCKED_NEEDS_HUMAN`, and the unit pins; the §5 dispatcher-documentation row for `pm-gateway-workflow.md` is not part of the T-20261204-004 implementation scope)
- **Date**: 2026-12-04
- **Owner**: architect (dispatched by PM)
- **Related**: `T-20261204-004` (normal; resolves Q3 of `docs/designs/2026-12-04-orca-tier-model-dispatch-design.md`), `scripts/orca-dispatch.ts`, `.pipeline-state/orca-dispatch.jsonl` (evidence SSOT per that design §3.1), Orca CLI (`orca orchestration worker-show`, `orca agent hooks`), ADR-0065 / ADR-0070 (UI scope)
- **UI exemption**: script/docs change only, no UI surface — exempt per ADR-0065 and ADR-0070.
- **Secrecy rule**: this document contains no credential, secret, or key value. Hook contents are never recorded — only hashes.

## 1. Problem

A Codex launch through Orca stops at a "Hooks need review" trust dialog, and Orca refuses to let an agent answer it (`agent_prompt_blocked` — a person answers). The wrapper `scripts/orca-dispatch.ts` has no post-launch verification: after a successful dispatch it records the Orca exit code and operation id and reports success (`launch` at `scripts/orca-dispatch.ts:224`; operation id at `:227`; evidence line `:233-249`; FAIL only on a nonzero Orca exit `:250-253`). A parked launch therefore waits out the hard 120-second cap (`:224`) and reports a generic failure, telling the operator nothing about the dialog that is actually blocking it.

Before the wrapper can report — and a person can clear — this state, three questions need answers: does the trust decision persist (Q3's first half), can the wrapper detect a parked launch, and what must the wrapper never do (pre-write trust). The verified config reads answer them.

## 2. Verified facts

| Fact | Evidence |
|---|---|
| A Codex launch via Orca stops at a "Hooks need review" trust dialog; Orca refuses agent answers (`agent_prompt_blocked`: a person answers). | probe run 2026-12-04 recorded in `docs/designs/2026-12-04-orca-tier-model-dispatch-design.md` §2 |
| The wrapper launches with a hard 120_000 ms cap, extracts `operationId`, appends the evidence JSONL line, and FAILs only on nonzero Orca exit; exit-code vocabulary is 0 launched / 1 Orca failed / 2 refused-usage. | `scripts/orca-dispatch.ts:224` (launch + cap), `:227` (operationId), `:233-249` (evidence line), `:250-253` (FAIL), `:27` (exit-code contract) |
| `~/.codex/hooks.json` holds the Orca-managed agent-status hooks; `orca agent hooks status` reports `codex: installed`, `agentStatusHooksEnabled: true`, `appliedBy: runtime`; legacy graft hooks live under `~/.codex/hooks/graft/`. | read-only config inspection 2026-12-04 (`orca agent hooks status` output) |
| Project trust is separate from hook trust (`config.toml` `[projects."<path>"] trust_level`) and was NOT the blocking dialog. | read-only config inspection 2026-12-04 |
| No hook-trust record exists in `~/.codex/.codex-global-state.sqlite` or `state_5.sqlite` — the review decision lives in Codex's app-server state, so a wrapper must NOT pre-write trust (no writable record to target; writing app-server state directly is out of contract). | sqlite schema inspection 2026-12-04 (no hook-trust table/rows found) |
| Detection surface exists: `orca orchestration worker-show --dispatch <id> --json` documents `observation.agentWait` — "names a worker parked on a prompt only a human can answer, with the evidence that proved it (hook, prompt-text, or title). Null means no wait; absent means it never looked." | `orca orchestration worker-show --help` / command docs on this host, 2026-12-04 |
| Related Orca surfaces: `orca orchestration deny`, `orca agent wait` (exit 0 done / 2 timed_out), `orca agent hooks on\|off\|status\|prepare-codex`. | Orca CLI `--help`, 2026-12-04 |
| The evidence JSONL is the audit SSOT for dispatches (Orca's agent list carries no model/blocked fields). | `docs/designs/2026-12-04-orca-tier-model-dispatch-design.md` §3.1 item 5; `scripts/orca-dispatch.ts:233-249` |
| The unit suite already exercises the wrapper end-to-end against stub `orca` binaries via a temp-root `bin/` + `ORCA_BIN` override. | `tests/unit/orca-dispatch.test.ts:165-192` |

## 3. Decision

### 3.1 Trust-once semantics (documented contract)

A person approves the dialog once, in Orca's Codex tab (not via CLI). The decision persists in Codex's app-server state, keyed to hook CONTENT, and re-arms whenever the `~/.codex/hooks.json` entries change. Because Orca's runtime reinstalls the agent-status hooks itself (`appliedBy: runtime`), Orca runtime reinstalls are the practical re-arm trigger: `orca agent hooks off` removes the entries and `orca agent hooks on` reinstalls (changed content → re-arm); `orca agent hooks prepare-codex` stages the same entries. Project trust (`config.toml`) is unrelated and not touched. The wrapper never answers the dialog and never writes Codex state — the wrapper's only roles are detecting the parked state and telling the person exactly what to click once.

### 3.2 Fail-fast detection in `scripts/orca-dispatch.ts`

After a successful dispatch (operation id captured at `:227`):

1. **Probe**: poll `orca orchestration worker-show --dispatch <id> --json` — 3 probes spread over about 30 s (the dialog appears within seconds of launch when it appears at all).
2. **Classify**:
   - `observation.agentWait` non-null with evidence kind `hook` or `prompt-text` matching the review dialog → **exit 3, `BLOCKED_NEEDS_HUMAN`** (new code alongside 0/1/2 at `:27`), with an actionable message: the dispatch/session id, the parked prompt text, the one-time fix (open the Codex tab in Orca, approve the hooks; the choice persists per §3.1), and `orca agent hooks status` for verification. Never exit 3 on an unrecognized `agentWait` — unknown kinds report as a loud warning with the evidence quoted, but keep the launch verdict.
   - `agentWait` null → normal success path.
   - Field ABSENT (older Orca host that never looked) → keep current behavior exactly; never guess from absence.
3. **Evidence**: record `blocked: true | false | unknown` plus the evidence kind in the `.pipeline-state/orca-dispatch.jsonl` line (schema addition; the file stays the audit SSOT per the tier-dispatch design §3.1). `unknown` covers the absent-field and probe-failure cases.
4. **Timeout reclassification**: make the 120 s launch cap a flag `--launch-timeout-ms` (default 120_000, unchanged). On a launch timeout, probe `worker-show` BEFORE reporting FAIL: a parked launch reports `BLOCKED_NEEDS_HUMAN` instead of a generic timeout failure; a genuinely hung launch still fails as today.

### 3.3 Optional pre-flight re-arm detector (cheap, hashes only)

Store a `hooksHash` in each evidence line: SHA-256 over the sorted `~/.codex/hooks.json` entry set plus a listing of `~/.codex/hooks/graft/` (names and sizes only). On the NEXT dispatch, if the current hash differs from the last hash recorded at a launch that was NOT blocked, print a pre-launch warning: "Codex hooks changed since the last trusted launch — the first launch may park on the hooks review dialog." Hashes only — no hook command contents, no secrets, nothing that could be mistaken for trust pre-writing. The detector is advisory and costs one file read.

## 4. Non-goals

- Answering or suppressing the trust dialog from the wrapper (Orca forbids agent answers; writing Codex app-server state is out of contract).
- Changing the model/effort resolution or the exit-0/1/2 semantics beyond adding exit 3.
- Auto-retrying a blocked launch (a human action is required; retrying cannot succeed).

## 5. Implementation plan

| File | Action | Description |
|------|--------|-------------|
| `scripts/orca-dispatch.ts` | modify | worker-show probe + classification (§3.2), exit 3 path, `--launch-timeout-ms`, evidence schema (`blocked`, evidence kind, `hooksHash`), pre-flight warning (§3.3); bump version |
| `scripts/lib/orca-dispatch-lib.ts` | modify | pure helpers: probe schedule, `agentWait` classification, hash computation — the unit-tested surface |
| `docs/governance/agents/pm-gateway-workflow.md` (or the orchestration skill notes) | modify | Document trust-once semantics (§3.1) and exit 3 handling for dispatchers |
| `tests/unit/orca-dispatch.test.ts` | modify | Stub `worker-show` binaries returning parked / clear / absent-field JSON; pin exit codes, evidence fields, timeout reclassification, re-arm warning (existing stub-binary pattern `:165-192`) |

Platform impact: Claude Code / Antigravity — none (wrapper script only); `templates/common` — wrapper and lib propagate via the standard publish pipeline.

## 6. Acceptance

- [ ] Stub `worker-show` returning a parked `observation.agentWait` (kind `hook`) → wrapper exits 3 with dispatch id, parked prompt, one-time fix, and `orca agent hooks status`; evidence line records `blocked: true`, kind `hook`.
- [ ] Stub returning `agentWait: null` → unchanged success path; evidence line records `blocked: false`.
- [ ] Stub omitting `agentWait` (older host) → unchanged behavior; evidence line records `blocked: unknown`; no guessing.
- [ ] An unrecognized evidence kind warns loudly with quoted evidence but does NOT exit 3.
- [ ] A launch that times out after `--launch-timeout-ms 5000` against a parked stub reports `BLOCKED_NEEDS_HUMAN`, not generic timeout.
- [ ] `hooksHash` present in every new evidence line; changing the stub `hooks.json` between two runs prints the re-arm warning exactly when the earlier run was not blocked.
- [ ] Existing wrapper tests stay green; no hook contents or secrets appear in any output or evidence line (hashes and names only).

## 7. Risks

- **Probe window misses the dialog**: if a future Codex version parks later than ~30 s, the wrapper reports success and the operator learns from the parked pane. Mitigation: the evidence line's `blocked` field plus the re-arm warning make the state reconstructible; the probe count/schedule is a constant, trivially tunable.
- **`worker-show` contract drift**: the `observation.agentWait` wording is Orca-versioned. Mitigation: unknown shapes degrade to `unknown` (never a false BLOCKED), and the classification lives in the lib where the stub tests pin the tolerated shapes.
- **Hash false alarms**: any unrelated `hooks.json` edit re-arms the warning. Accepted: a warning that over-fires once in a while is cheaper than a silent first-launch park.

## 8. Open questions

1. Should exit 3 also trigger an Orca-side action (e.g. `orca orchestration deny` to release the parked worker), or is leaving the pane parked for the person better? Recommended: leave parked — the pane IS the one-time fix surface; denying would discard the dialog the person needs to answer.
2. Should the pre-flight hash check compare only against the last non-blocked launch, or warn on any change since the last launch? Recommended: last non-blocked launch (a change after a blocked launch is expected — the person just approved new hooks).
