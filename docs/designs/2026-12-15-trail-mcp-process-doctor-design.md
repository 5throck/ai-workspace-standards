# Trail MCP Process Fan-Out Doctor and Registration Cleanup

- **Spec ID**: `2026-12-15-trail-mcp-process-doctor-design`
- **Status**: Implemented
- **Date**: 2026-12-15
- **Scope**: `scripts/trail-mcp-doctor.ts` v1.0.0 (L0-only),
  `tests/unit/trail-mcp-doctor.test.ts`, `scripts/SCRIPTS.md`,
  `docs/guides/trail-platform-integration.md`
- **Related**: ADR-0076; `docs/designs/2026-12-05-trail-mcp-fleet-delivery-design.md`;
  `docs/guides/trail-platform-integration.md`; `docs/designs/2026-12-02-orca-unified-runner-safety-design.md` (canary practice)

## Problem

A host inspection found 7 live `trail mcp` processes (~196 MB RSS) spawned
from 6 client process trees: three OpenCode/Orca ACP sessions (one with two
workspace-specific children), two Claude Code sessions, and one Hermes gateway.
Investigation showed:

- Trail MCP is stdio-only (`trail mcp --help`): one process per live client
  session/workspace is expected, not a leak. No same-parent+same-cwd duplicate
  and no orphan existed at inspection time.
- Two physical Trail installations existed on PATH: the nvm-installed
  `@trailhq/trail-code` 0.30.5 and a separate `~/.local/lib/node_modules`
  copy, both initially 0.30.5 but able to drift on upgrade. Hermes used the
  `.local` copy.
- Global and project registrations overlapped with drift: `~/.claude.json`
  used `args: ["mcp", "--brains"]` while project `.mcp.json`/canonical command
  is `args: ["mcp"]`; `~/.gemini/settings.json` duplicated fleet project
  `.gemini/settings.json`; `~/.codex/config.toml` duplicated every project
  `.codex/config.toml`; Hermes `~/.hermes/config.yaml` launched `trail mcp`
  from `/Users/techcross` serving the home `.trail` index instead of a repo.
- Long-lived sessions kept their MCP children alive for up to a day; direct
  process kills are not the right remedy because the owning client restarts
  them and can be in active use.

## Decision

1. **Add `scripts/trail-mcp-doctor.ts` v1.0.0 (L0-only, report-only).**
   It collects `ps -axo pid=,ppid=,etime=,rss=,command=` rows plus each
   Trail process's cwd (`lsof` on macOS, `/proc/<pid>/cwd` on Linux), and
   reports:
   - `duplicate-process` (warn): two or more `trail mcp` under the same parent
     PID **and** cwd — one per parent+cwd is expected, different cwds under
     one parent are legitimate (multi-workspace OpenCode/Orca sessions);
   - `orphan-process` (warn): parent pid 1 / dead parent;
   - `duplicate-binary` (warn): more than one *physical* trail install on PATH
     (multiple PATH entries resolving to the same `realpath` are fine);
   - `config-drift` (warn): `~/.claude.json` trail args not `["mcp"]`,
     user-scope `~/.gemini/settings.json` trail entry, trail in both
     `~/.codex/config.toml` and the workspace `.codex/config.toml`, or a
     Hermes trail entry without an absolute repo path.
   CLI: `--json`, `--strict` (exit 1 on warnings); default report-only exit 0;
   unknown argv exits 2. Pure parsers/analyzers are exported for unit tests.
2. **Document the process model and the doctor** in
   `docs/guides/trail-platform-integration.md`: stdio = one server per live
   client session/workspace; the doctor command; the one-physical-install
   rule (`~/.local/bin/trail` symlinked to the node-toolchain install);
   project-scoped registration as canonical; the intentional Claude Code
   user-scope fallback (`["mcp"]`, never `--brains`) for trail-initialized
   repos that delete `.mcp.json`; Hermes passing an absolute repo path
   explicitly because it spawns from home.
3. **Machine-local cleanup executed on this host** (backups in
   `~/trail-mcp-backup-20261215/`): removed the duplicate
   `~/.local/lib/node_modules/@trailhq/trail-code` install and repointed
   `~/.local/bin/trail` at the nvm canonical `trail.js`; aligned
   `~/.claude.json` trail args to `["mcp"]` (keeping the global entry because
   trail-migrated projects delete `.mcp.json`); removed the user-scope trail
   entries from `~/.gemini/settings.json` and `~/.codex/config.toml`;
   configured Hermes trail with the canonical absolute binary and
   `args: ["mcp", "/Users/techcross/git/ai_workspace"]`. Running client
   sessions keep their already-spawned children until restart (expected).

## Alternatives rejected

- **Merge Trail MCP into one shared daemon** — Trail 0.30.5 has no
  HTTP/SSE/daemon transport (`trail mcp` is stdio only); impossible without an
  upstream feature.
- **Kill idle `trail mcp` processes** — they are owned by live parent sessions
  (one is the active session); clients respawn them and active work is
  disturbed. Restarting/trimming sessions is the operator action.
- **Remove every user-scope trail entry** — removing `~/.claude.json` trail
  would drop Trail MCP for trail-initialized projects that deleted their
  tracked `.mcp.json`; the kept entry is aligned to the canonical args.
- **Warn on every `trail mcp` process count > 1** — false positive: the stdio
  model makes one process per live session normal. Findings are keyed on
  duplicates (parent+cwd), orphans, physical binary multiplicity, and config
  drift.

## Tests

`tests/unit/trail-mcp-doctor.test.ts` pins: ps row parsing and strict Trail
command selection (excludes `tail -f .../trail mcp`); lsof cwd parsing;
POSIX/Windows PATH-list construction uses `path.delimiter` (the first version
hard-coded `:`, which failed deterministically on windows-latest as an empty
PATH list);
same-parent different-cwd is clean while same parent+cwd warns; orphan
detection; same-realpath PATH entries clean vs two physical installs warn;
temp-dir symlink collection; config-drift matrix (Claude `--brains`,
user-scope Gemini, global+project Codex, Hermes missing absolute dir) and a
clean-config fixture.
