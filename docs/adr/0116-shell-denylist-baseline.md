---
status: Accepted
date: 2026-12-09
author: security-expert
owner: PM
approval: owner-approved design 2026-12-09-gemini-denylist-hardening (merge #2511 / 06a70fdea)
---

# ADR-0116: Shell Deny-List Baseline — Paired Match Forms, Targeted Credential Guards, and No Blanket `git push`

## Context

The template `.gemini/settings.json` denylist protects an autonomous agent's
shell tool. It stopped at `.env` read guards, so the highest-consequence
primitives were reachable: remote execution (`bash -c 'cat .env'`),
exfiltration (`cat .env | curl …`), and supply-chain install (`bun add`).
The `.env` guards are not a boundary while any egress or remote-exec primitive
remains available.

`Projects/co-security` had extended its copy with 15 such entries, but shipped
them as bare strings only — no `run_shell_command(...)` twin — one entry carried
a trailing space (`"security "`), and it included a blanket `git push` deny that
collides with the `/sync` push step. The design
`docs/designs/2026-12-09-gemini-denylist-hardening-design.md` (merge #2511 /
`06a70fdea`) ports the hardening template-side in the template's own contract.

The base convention already pairs every deny entry with a
`run_shell_command(<command>)` twin: the two namespaces are matched by different
parts of the settings consumers, so a bare string alone is not equivalent to the
pair (`docs/designs/2026-10-31-template-security-hardening-design.md` §R2.5).

## Decision

1. **Every shell deny entry exists in both match forms** — the bare token and
   `run_shell_command(<token>)`. A bare-only entry silently misses the
   namespaced invocation, so the pair, not either half, is the unit of a deny.

2. **The baseline covers three classes**, each added as adjacent pairs:
   - **Remote execution:** `bash -c`, `sh -c`, `zsh -c`, `| sh`, `| bash`
   - **Exfiltration:** `curl`, `wget`, `osascript`, `ssh`, `scp`
   - **Supply-chain install:** `bun add`, `npm install`, `pip install`

3. **Credential access uses targeted subcommands only.** The macOS keychain
   surface is guarded by `security dump-keychain`,
   `security find-generic-password`, `security find-internet-password`, and
   `security unlock-keychain` — never a bare `security`. A bare substring deny
   would match first-party workspace tooling (`bun scripts/security-scan.ts`,
   the `security-*.ts` family) and break security tooling with a security
   control. The trailing-space form is a defect, not a guard: it fails to match
   `security;` or an absolute-path invocation.

4. **A blanket `git push` is deliberately excluded.** `/sync` is the mandatory
   landing path for every workspace commit and performs `git push` itself; a
   blanket deny would block the pipeline that delivers this file. The
   destructive form `git push --force` remains denied. Force-push protection is
   the real risk; ordinary push is the sanctioned workflow.

These are **project-wide and fleet-wide invariants**: every template that
carries the base denylist carries the same pairs, and an upgrade or scaffold
must preserve them.

## Consequences

**Positive.** A fresh scaffold and an upgraded project both receive the same
hardened baseline in both match forms, so the extension cannot silently degrade
to a bare-string guard. The credential guard blocks extraction without disabling
the workspace's own security scripts, and the push rule does not fight the
delivery pipeline.

**Negative / costs.** The base list grows from 50 to 84 entries in every
base-carrying template (34 lines: 17 commands × 2 forms), including variants that
override the list. A promoted L3 variant built by a separate short denylist
generator still needs the common delivery to reach the baseline floor. Both are
accepted; the security consequence outweighs the list size.

**Scope.** The deny list is a backstop under `terminal.executionPolicy`
(prompts remain the primary control). This record does not raise or lower the
policy; it fixes the list's coverage and its match-form contract.

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None — Claude Code permissions are a separate mechanism (`.claude/settings.json` `permissions`); this ADR governs the Gemini/Antigravity shell denylist only. The `.claude/settings.json` deny posture is classified by U-006c (ADR-0115) | N/A |
| Antigravity (GEMINI.md) | The shell denylist is consumed by the Gemini/Antigravity settings surface; the instruction file GEMINI.md itself is unchanged | `.gemini/settings.json`, `templates/common/.gemini/settings.json`, every `templates/*/.gemini/settings.json` carrying the base block |
| templates/common | The hardened base is propagated from the root (L0) `.gemini/settings.json` SSOT; `templates/common` must stay byte-identical to it at 84 entries | `templates/common/.gemini/settings.json`, 15 variant overlays, `templates/co-abap/.gemini/settings.json` (both `terminal.denyList` and `tools.exclude`) |

## References

- Design (implemented): `docs/designs/2026-12-09-gemini-denylist-hardening-design.md`
- Original denylist baseline and the `run_shell_command(...)` twin convention:
  `docs/designs/2026-10-31-template-security-hardening-design.md` §R2.5
- Upstream request: `U-20261208-008` (co-security)
- Prior loss-hardening design: `docs/designs/2026-11-04-project-loss-hardening-design.md`
- Merge: #2511 / `06a70fdea`
