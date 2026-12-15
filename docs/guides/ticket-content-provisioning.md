# Ticket Content Denylist Provisioning

This guide covers the local provisioning step for the private client-name
denylist that backs the `D:` rules of the ADR-0110 ticket content guard
([ADR-0110](../adr/0110-no-security-sensitive-tickets.md), design
[2026-12-02-no-security-sensitive-tickets-design.md](../designs/2026-12-02-no-security-sensitive-tickets-design.md)).
It does **not** list or prescribe any client terms — the list is private and
never committed.

## When provisioning is needed

`scripts/lib/ticket-content-config.ts` `readSensitiveTerms()` loads the
denylist from a plain file outside the repository. Without it, the `patterns`
and `keywords` families still run, but the `denylist` (`D:`) family is skipped
with a visible warning:

```
[ticket-content] WARN: Sensitive terms file missing; denylist checks skipped (see docs/guides/ticket-content-provisioning.md)
```

Provisioning is a prerequisite for the `denylist` family ever moving out of
`shadow` (enforcement order and soak: ADR-0110 OQ4, `patterns` → `denylist` →
`keywords`). `docs/governance/ticket-content-gate.json` currently sets all
three families to `shadow`, so findings are reported as `would_block:` and
sweep counts only — provisioning the file does not by itself flip enforcement.

## Decision: missing file behavior

On a machine without the file the guard **degrades visibly, not silently, and
does not refuse**:

- one `[ticket-content] WARN: ...` line per process (`ticket-content-runtime.ts`
  warns once per process via its `warnedMissing` flag; a standalone
  `validate-ticket-content.ts` invocation warns once per run);
- only the `denylist` family is skipped; `patterns` and `keywords` keep
  evaluating under the configured modes;
- the missing file is **not** a fail-closed config error (matching ADR-0110
  OQ3: CI stays pattern-only and cannot see the private denylist). A path that
  resolves **inside** a git working tree *is* a fail-closed config error.

## Provisioning procedure

1. Create the private config directory (user-only permissions):

   ```sh
   install -d -m 700 "${XDG_CONFIG_HOME:-$HOME/.config}/ai-workspace"
   ```

2. Create the terms file with user-only permissions and add one term per line:

   ```sh
   umask 077
   "$EDITOR" "${XDG_CONFIG_HOME:-$HOME/.config}/ai-workspace/sensitive-terms.txt"
   chmod 600 "${XDG_CONFIG_HOME:-$HOME/.config}/ai-workspace/sensitive-terms.txt"
   ```

3. Format:

   - UTF-8 plain text, one term per line;
   - blank lines and lines whose first non-space character is `#` are ignored
     (`#` lines are comments);
   - terms are matched as plain substrings by the guard; keep them on their own
     lines and do not paste credential values into this file;
   - the file is never committed, never `git add -f`-ed, and its contents are
     never printed by the guard (findings name the rule key and the line number
     in the denylist file only).

4. Path resolution (first match wins):

   | Source | Path |
   | --- | --- |
   | `AIWS_SENSITIVE_TERMS_FILE` | must be an absolute path |
   | `$XDG_CONFIG_HOME` | `$XDG_CONFIG_HOME/ai-workspace/sensitive-terms.txt` |
   | default | `~/.config/ai-workspace/sensitive-terms.txt` |

5. Outside-git requirement: the resolved path (symlinks resolved with
   `realpathSync`) must **not** be inside any git working tree. The resolver
   walks up to the nearest existing ancestor, strips inherited `GIT_DIR` /
   `GIT_WORK_TREE` variables, and runs
   `git -C <ancestor> rev-parse --is-inside-work-tree`. If that reports a working
   tree the guard fails closed with `Sensitive terms path must be outside every
   git working tree`. Do not keep the file inside a dotfiles repository or any
   checkout; if `~/.config` is tracked by a git repository, point
   `AIWS_SENSITIVE_TERMS_FILE` at a private directory outside git (for example
   under `~/Library/Application Support/` or `~/private/` with mode `700`).

6. Verify the provisioning (the warning should disappear):

   ```sh
   bun scripts/validate-ticket-content.ts --all --report
   bun scripts/ticket.ts create --manual "<title>" --description "<description>"
   ```

   The first command reports per-rule counts only (no matched text); the
   second should no longer print the sensitive-terms warning and should not
   create a ticket if the command is aborted with an invalid flag.

## Related

- `scripts/lib/ticket-content-config.ts` — path resolution, outside-git
  check, and warning text
- `scripts/lib/ticket-content-runtime.ts` — once-per-process warning and
  write guard
- `scripts/validate-ticket-content.ts` — `--staged` / `--all --report` sweep
- `docs/governance/ticket-content-gate.json` — per-family mode SSOT
- [ADR-0110](../adr/0110-no-security-sensitive-tickets.md)
