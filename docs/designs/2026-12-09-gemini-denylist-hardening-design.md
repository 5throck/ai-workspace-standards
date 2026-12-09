# Gemini Deny-List Hardening — Paired Remote-Exec, Exfiltration and Install Guards

- **Spec ID:** `2026-12-09-gemini-denylist-hardening` (registry row id `2026-12-09-gemini-denylist-hardening-design`, derived from the file stem)
- **Status:** implemented
- **Date:** 2026-12-09
- **Owner:** security-expert (analysis) + automation-engineer (mechanics)
- **Scope:** the root (L0) `.gemini/settings.json` SSOT (the file `propagation-map.json` domain `gemini-settings` publishes to `templates/common`), `templates/common/.gemini/settings.json` and every `templates/*/.gemini/settings.json` that carries the 50-entry base block (16 files), plus `templates/co-abap/.gemini/settings.json` (two arrays: `terminal.denyList` and `tools.exclude`). No project repository is modified.
- **Related:** `U-20261208-008` (co-security upstream request), `docs/designs/2026-10-31-template-security-hardening-design.md` §R2.5 (the original denylist baseline and the `run_shell_command(...)` twin convention), `docs/designs/2026-11-04-project-loss-hardening-design.md`.

## 1. Summary

The template `.gemini/settings.json` denylist stopped at `.env` read guards. A project (`Projects/co-security`) extended its copy with 15 remote-execution, exfiltration and package-install entries, but shipped them as bare strings only — no `run_shell_command(...)` twin — one entry carried a trailing space (`"security "`), and it included a blanket `git push` deny that would collide with the `/sync` push step.

This change ships the same hardening template-side, in the template's own contract: every deny entry exists in both match forms (bare string + `run_shell_command(<entry>)`), the trailing-space defect is not copied, the over-broad `security` entry is replaced with four targeted subcommand guards, and the blanket `git push` is deliberately excluded. Fresh scaffolds and upgrades therefore keep the hardening instead of silently losing it.

## 2. Threat model

The workspace runs an autonomous agent with a shell tool. `terminal.executionPolicy: "Manual"` prompts for every execution, but a denylist backstop matters because (a) the prompt is one keystroke away from approval fatigue, and (b) several variants may raise policy to `Auto` locally. The classes added here are the highest-consequence primitives an agent (or injected content driving one) can reach:

| Class | Entries | Why it is dangerous |
|---|---|---|
| Remote execution | `bash -c`, `sh -c`, `zsh -c`, `\| sh`, `\| bash` | Runs an arbitrary payload string, including one assembled by an injected instruction; defeats a reviewer reading only the head of the command. |
| Exfiltration | `curl`, `wget`, `osascript`, `ssh`, `scp` | Moves workspace content (including `.env` values that the read guards already protect) to a remote host, or drives the macOS GUI/automation surface. |
| Supply-chain install | `bun add`, `npm install`, `pip install` | Resolves and executes package lifecycle scripts from a registry at run time; a typosquat or registry-side rename executes unprompted. |

The `.env` read guards already in the base list are not a boundary if any egress or remote-exec primitive is available: `cat .env | curl …` or `bash -c 'cat .env'` bypasses them. That is the core reason the list must cover both ends.

## 3. Entry policy

### 3.1 Pairing rule (unchanged template contract)

The base list already pairs every deny entry with a `run_shell_command(<command>)` twin, because the two namespaces are matched by different parts of the Gemini/antigravity settings consumers. A bare string alone is not equivalent to the pair. The co-security copy violated this rule — its 15 additions existed only in bare form — so the template ships **each new entry as an adjacent pair**:

```
"bash -c",
"run_shell_command(bash -c)",
```

Adjacency is a readability choice; the contract is presence of both forms, same command text. Existing blocks in the base list group bare entries first and twins after; the new block uses adjacent pairs so a future reader cannot drop one form by accident.

### 3.2 Entries added (17 commands → 34 lines, identical in all 16 base templates)

- Remote execution: `bash -c`, `sh -c`, `zsh -c`, `| sh`, `| bash`
- Exfiltration: `curl`, `wget`, `osascript`, `ssh`, `scp`
- Install: `bun add`, `npm install`, `pip install`
- Targeted macOS keychain: `security dump-keychain`, `security find-generic-password`, `security find-internet-password`, `security unlock-keychain`

Base list: 50 → 84 entries in every base-carrying template.

### 3.3 `security` — targeted subcommands only (explicit deviation)

The project copy adds a bare `"security "` (note the trailing space). Neither the bare form nor the trailing-space form is copied. Reasons:

1. **Trailing space is a defect, not a guard.** Gemini/antigravity command matching is substring-based over the command line; a trailing space matches only when the command word is followed by a space, and it silently fails to match `security;` or an absolute-path invocation. Copying it would ship a false sense of protection.
2. **Bare `security` is over-broad and disables legitimate workspace tools.** This workspace contains first-party scripts named `security-*.ts` (e.g. `bun scripts/security-scan.ts`, which `/sync`-adjacent security flows call). A bare substring deny on `security` matches those invocations, breaking the workspace's own security tooling — a security control that breaks security tooling is the wrong control.
3. **The dangerous surface is four subcommands.** Reading/writing keychain material goes through `dump-keychain`, `find-generic-password`, `find-internet-password`, `unlock-keychain`. Denying those four in both forms blocks credential extraction while leaving benign `security` invocations (and the workspace's own scripts) working.

### 3.4 `git push` — excluded (separate decision the ticket required)

The project copy adds a blanket `"git push"` deny. It is **not** ported. `/sync` is the mandatory landing path for every workspace commit and it performs `git push` itself; a blanket deny would block the pipeline that delivers this very file and would force every session to an approval bypass. The existing `git push --force` deny stays — it blocks the destructive form while leaving the routine push path intact. Force-push protection is the real risk; ordinary push is the sanctioned workflow.

### 3.5 No duplicates

Insertion was skipped for any entry already present in a target list. The script asserted zero duplicates in every edited array after the change (see §5).

## 4. Implementation surface

| File group | Change |
|---|---|
| Root (L0) `.gemini/settings.json` | +34 entries (17 pairs). This is the SSOT: `propagation-map.json` domain `gemini-settings` copies root `.gemini/settings.json` → `templates/common/.gemini/settings.json` on every `/sync` (step 4.5) |
| `templates/common/.gemini/settings.json` | same 34 entries (published from root) |
| 15 `templates/co-*/.gemini/settings.json` carrying the base 50-entry block | same +34 entries, appended after the `.env` block |
| `templates/co-abap/.gemini/settings.json` | +34 entries in **both** `terminal.denyList` (78 → 112) and `tools.exclude` (68 → 102). co-abap keeps all ABAP entries (`vsp`, `sap-*.ts`, `rm/cp/mv vsp`); `tools.exclude` is the array the effective Gemini tool policy reads, so leaving it unhardened would have made the change cosmetic there |

All other JSON content is byte-identical; insertion is a pure line append before each array's closing bracket.

### 4.1 L0→L1 propagation interaction (found during the first landing attempt)

`templates/common/.gemini/settings.json` is **not** an independently authored template file: the `gemini-settings` propagation domain copies the root `.gemini/settings.json` over it on every sync. The first landing attempt edited only the template files, and `/sync` step 4.5 republished the 50-entry root copy over `templates/common` — the L1 change was silently discarded from the commit while the 15 variant overlays kept theirs. The fix is to treat root as the SSOT: the root file carries the same 34 entries, and propagation then keeps L1 byte-identical (the 16-template identity check below proves it). This is why the ticket's "template-side" surface includes the root settings file.

## 5. Verification

Performed in the `/sync` worktree before landing:

1. **JSON parse:** the root `.gemini/settings.json` and every edited `templates/*/.gemini/settings.json` parse with `JSON.parse`.
2. **Base-block identity:** the `terminal.denyList` of the root file and all 16 base-carrying templates is byte-identical (JSON-string equality) at 84 entries after propagation.
3. **Pair completeness:** for every one of the 17 commands, both the bare entry and `run_shell_command(<command>)` are present in every edited list.
4. **No duplicates / no blanket push:** zero duplicate entries in any list; no `git push` or `run_shell_command(git push)` entry anywhere; `git push --force` still present.
5. **co-abap parity:** both arrays carry all 17 pairs; ABAP-specific entries retained.
6. **Gates:** `bun scripts/audit.ts` and `bun scripts/validate-templates.ts` pass.

## 6. Residuals and out of scope

- `scripts/helpers/generate-variant.ts` builds a separate, short (10-entry) `terminal.denyList` when promoting an L3 project to a variant. That surface is not a scaffold path and is not part of this ticket's file list; a promoted variant still receives `templates/common` on delivery. Flagged as a follow-up candidate if the generator is ever treated as a security floor.
- `scripts/validate-templates.ts` contains an advisory message naming "the common 50-entry terminal.denyList". The count is now 84; the message is cosmetic and lives in a core script whose modification requires L0→L1 republication. Left unchanged to keep this change scoped to settings files.
- Variant overlays that predate this change and diverge from the base (co-abap is handled) are not re-flattened; only the base-carrying set is edited, which is the set that is byte-identical today.
