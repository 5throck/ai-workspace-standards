# Design: Gemini CLI Consumer Retirement — Registry Status Correction and co-abap Antigravity Project MCP File

- **Date**: 2026-12-02
- **Status**: approved (accepted by the owner on 2026-12-02, ADR-0111 decided; removals deferred — no removal phase is scheduled, so the design is not implemented)
- **Decision record**: [ADR-0111](../adr/0111-gemini-cli-retirement-and-antigravity-primary.md)
- **Owner rulings (2026-12-02)**:
  - Unless removal is strictly required, leave Gemini as is. No removal phase is scheduled.
  - Q1: the line-786 wording below is approved.
  - Q2: nobody on the team and no fleet project uses Gemini CLI through a paid API key or
    Code Assist Standard/Enterprise.
  - Q3: co-abap's project-scoped `abap` MCP server must reach Antigravity CLI.
  - Q4: ZCode is still in use, so `.agents/mcp.json` stays unchanged.

## 1. Vendor facts (checked 2026-12-02)

Sources:

- Google Developers Blog, "An important update: Transitioning Gemini CLI to Antigravity CLI",
  https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/
- Antigravity CLI migration guide, https://antigravity.google/docs/cli/gcli-migration
- Antigravity MCP page (sidebar link from the migration guide), https://antigravity.google/docs/mcp

| Fact | Source |
|------|--------|
| Announced 2026-05-19 | Blog |
| From 2026-06-18, Google AI Pro, Ultra and free individual Code Assist accounts lose Gemini CLI and the Code Assist IDE extensions | Blog |
| Gemini Code Assist Standard and Enterprise keep access unchanged | Blog |
| Gemini CLI keeps working with paid Gemini API keys and Gemini Enterprise Agent Platform API keys; no end date given | Blog |
| Replacement is Antigravity CLI (`agy`); no 1:1 feature parity at launch; skills, hooks and subagents carry over; extensions become plugins | Blog |
| Workspace rules: `GEMINI.md` and `AGENTS.md`; global `~/.gemini/GEMINI.md` | Migration guide |
| Skills: global `~/.gemini/skills/` or `~/.gemini/antigravity-cli/skills/`; workspace `.agents/skills/` (a project `.gemini/skills/` folder must move there) | Migration guide |
| No commands directory; `agy plugin import gemini` converts legacy commands to skills | Migration guide |
| Enterprise maintenance mode from 2027-01-31, end of support 2028-01-31 | Third-party issue only: **UNVERIFIED** |

### 1.1 MCP config schema (Antigravity MCP page)

- **Files**: global `~/.gemini/config/mcp_config.json`; workspace
  `<workspace>/.agents/mcp_config.json` (applies only to that workspace); plugins may add
  `<plugin-root>/mcp_config.json`. Inline `mcpServers` in `~/.gemini/settings.json` is the
  legacy Gemini CLI location.
- **Top-level key**: `mcpServers`, a map keyed by a unique server identifier.
- **Transport**: each entry sets exactly one of `command` (stdio) or `serverUrl` (remote,
  Streamable HTTP only; `url` is also accepted; `httpUrl` and HTTP+SSE are not supported).
- **stdio fields**: `command` (string), `args` (string array, default empty), `env`
  (object injected into the process), `cwd` (string, working directory).
- **Remote fields**: `serverUrl`, `headers`, `authProviderType`, `oauth`.
- **Common fields**: `disabled`, `enabledTools`, `disabledTools`, `tools`, `timeoutSeconds`.
- **Not documented**: `${VAR}` or `$VAR` expansion in `env` values; how global, workspace
  and plugin files combine, or which wins on a duplicate server name; how relative `args`
  or `cwd` values resolve.

**Assessment of the owner's claim** ("Google supports only Antigravity"): partly correct.
Consumer access ended 2026-06-18. API-key and Code Assist Standard/Enterprise users can
still run Gemini CLI. The owner reports that this workspace has no such users (Q2).

## 2. Inventory: how the repo treats Gemini CLI today (origin/main `89f916dbb`)

### 2.1 Governance text

| Location | Current treatment |
|----------|-------------------|
| CONSTITUTION.md line 786 (§11.0 trailing note) | "Gemini CLI (`.gemini/`) remains supported as the legacy path of the Google family while its settings files ship." |
| CONSTITUTION.md lines 281, 760 | Surface lists end with "Gemini CLI as the legacy Google path" |
| CONSTITUTION.md lines 779-780 (§11.0 rows #3, #4) | Antigravity and Antigravity CLI; MCP config `~/.gemini/config/mcp_config.json` (matches vendor) |
| CONSTITUTION.md line 611 (Platform Profile) | `antigravity` profile = Gemini CLI, Antigravity IDE, Antigravity CLI; owns `GEMINI.md` |
| CONSTITUTION.md §11.1, §11.2 | Gemini CLI hooks fire (BeforeTool/AfterTool/PreCompress); Antigravity hooks do not fire |
| ADR-0097 D1 | Eight surfaces; Gemini CLI stays the legacy Google path. Consequences list `.agents/mcp_config.json` as an out-of-scope project config |
| ADR-0100 D1 | Eight tools on four profiles; Gemini CLI shares the `antigravity` profile and `.gemini/` |
| GEMINI.md lines 39-47 | Table of three Google surfaces; Antigravity CLI platform dirs listed as `.gemini/`, `.agents/` |
| GEMINI.md line 240 | Skill priority 2 = `.gemini/skills/` |
| AGENTS.md lines 8, 223; CLAUDE.md lines 72, 103; CODEX.md line 64 | Gemini CLI named as a hook-capable surface |
| `templates/common/docs/context.md` line 556 | Same legacy-path sentence as CONSTITUTION line 786 |

### 2.2 Delivered trees

| Tree | L0 root | L1 `templates/common` | L2 variants |
|------|---------|----------------------|-------------|
| `.gemini/settings.json` (hooks, deny list, `mcpServers.trail`) | yes | yes | all 16 |
| `.gemini/commands/*.toml` | 7 | 7 | co-develop 1 |
| `.gemini/commands/*.md` (not loaded by Gemini CLI, which reads TOML only per `render-commands.ts` header) | 0 | 0 | co-price 17, co-game 1, co-safety 1, co-security 1 |
| `.gemini/skills/` mirror | 45 | 59 | 1-22 per variant |
| `.agents/skills/` mirror (read by Antigravity CLI) | 45 | 59 | same counts as `.gemini/skills` in every variant |
| `.agents/mcp.json` (ZCode) | no | yes (`trail`) | co-abap (`abap`, `trail`), co-architect (`trail`) |
| `.agents/mcp_config.json` (Antigravity project MCP) | no | no | none |
| `GEMINI.md` | yes | yes (scaffold-composed) | composed at scaffold |

### 2.3 Scripts, gates and policy rows

67 files under `scripts/` mention Gemini. The load-bearing ones:

- **Generators**: `scripts/render-commands.ts` (`.claude/commands/*.md` to `.gemini/commands/*.toml`);
  `scripts/sync-skills.ts` (distributes `skills/` to five mirrors, including `.gemini/skills`).
- **Platform SSOT**: `scripts/lib/platforms.ts` (`PLATFORM_SKILL_BASES`, `PLATFORM_MIRROR_DIRS`
  include `.gemini/skills`; `PROFILE_OWNED_PATHS.antigravity = ["GEMINI.md"]`; `.agents/` is
  shared and never pruned).
- **Parity gates**: `scripts/helpers/validate-platform-parity.ts` (`.gemini` findings fatal,
  `.agents`/`.codex` findings soak); `scripts/validators/platform-parity-validator.ts`;
  `scripts/test-platform-parity.ts`; `scripts/validate-surface-registry.ts`
  (`FAMILY_DIRS.Google = [".gemini", ".agents"]`; `LEGACY_ALLOWED = ~/.gemini/settings.json`).
- **Hooks with a Gemini arm**: `gateguard-fact-force.ts`, `delete-guard.ts`,
  `post-write-lifecycle-check.ts` (`--platform gemini`); `pm-dispatch-gate.ts` and
  `pm-role-bootstrap.ts` wired in `.gemini/settings.json`.
- **Installer**: `scripts/install-upstream-mcp.ts` `TARGET_CONFIG_FILES.gemini = ~/.gemini/settings.json`.
- **Upgrade policy** (`scripts/lib/upgrade-policy.ts`): `.gemini/settings.json` and
  `.agents/mcp.json` in `JSON_MERGE_FILES` (lines 593-600); every other `.agents/**` file
  falls to the blanket `{ policy: "SYNC", pass: TEMPLATE TREE SYNC }` claim (line 946).
- **co-abap MCP parity gate**: `templates/co-abap/scripts/validate-abap-platform-parity.ts`
  v1.2.0 `MCP_CONFIGS` checks six surfaces (`.mcp.json`, `.codex/config.toml`,
  `.gemini/settings.json`, `.agents/mcp.json`, `config/platforms/hermes-mcp.example.yaml`,
  plus conditional `opencode.json` and `.claude/settings.json`). It is pinned by the root
  test `tests/unit/validate-abap-parity-mcp-surfaces.test.ts` and registered in root
  `scripts/SCRIPTS.md` line 355.
- **Deletion reach**: the template tree sync never deletes. `--prune-removed` covers only
  `scripts/`, `agents/`, `skills/` and retired-skill mirrors; it has no arm for whole
  platform directories such as `.gemini/`.

## 3. Phase plan

Three PRs, each kept on one side of the root/template boundary (CLAUDE.md §9).

### PR-A — Phase 1, status correction (root only; implement now)

**Change**: rewrite one line, CONSTITUTION.md line 786 (§11.0 trailing note), with the
owner-approved text:

> Gemini CLI (`.gemini/`) remains supported as the legacy path of the Google family while
> its settings files ship. Vendor status (checked 2026-12-02, ADR-0111): Google ended
> Gemini CLI access for Google AI Pro/Ultra and free individual Code Assist accounts on
> 2026-06-18; access continues through paid Gemini API keys and Gemini Code Assist
> Standard/Enterprise. Antigravity and Antigravity CLI are the primary Google surfaces.

The first sentence is kept verbatim, so the `validate-surface-registry.ts` comments and
`install-upstream-mcp.ts` line 550 stay accurate.

**Files**: `CONSTITUTION.md` (one line), ADR-0111, this design. The ADR index, spec entry,
CHANGELOG and memory log follow the normal `/sync` pipeline.

**Reach**: none beyond L0. Line 786 sits outside every `COMMON-CONSTITUTION` block (blocks
end at line 755), so the merge engine does not deliver it. No upgrade wave is needed.

**Gates**: `validate-surface-registry.ts` compares only the eight `| N |` rows with
`templates/common/docs/context.md` (parser lines 100-110). The trailing note is not parsed.

**Acceptance**:

```bash
bun scripts/validate-surface-registry.ts --strict
bun scripts/audit.ts
git diff --name-only origin/main   # CONSTITUTION.md, the ADR, this design, plus /sync pipeline files
```

**Rollback**: revert the PR. No delivered state to undo.

### PR-B — Phase 1b, co-abap Antigravity project MCP file (templates only; implement after PR-A)

**Which templates get the sibling (evidence-based):**

| Template | Servers in `.agents/mcp.json` | Sibling? | Reason |
|----------|-------------------------------|----------|--------|
| co-abap | `abap`, `trail` | **yes, `abap` only** | `abap` is project-scoped (relative `scripts/sap-mcp-proxy.ts`) and cannot live in a machine-global file. Owner Q3 requires it |
| templates/common | `trail` | no | `trail` reaches Antigravity through the machine-global `~/.gemini/config/mcp_config.json` (`trail init --agents antigravity`, `docs/guides/trail-platform-integration.md`), and trail resolves the repo from the session's working directory. A project copy would register the same `trail` name twice; the vendor does not document precedence or duplicate handling |
| co-architect | `trail` | no | Same as common |

`trail` is also left out of the co-abap sibling for the same reason.

**New file**: `templates/co-abap/.agents/mcp_config.json`

```json
{
  "mcpServers": {
    "abap": {
      "command": "bun",
      "args": ["scripts/sap-mcp-proxy.ts", "--", "--mode", "hyperfocused"]
    }
  }
}
```

- The `command`/`args` values match `templates/co-abap/.mcp.json` exactly, so the proxy
  routing invariant holds.
- **No `env` block.** `templates/co-abap/.agents/mcp.json` passes
  `"SAP_PROXY_MAX_CLASS": "$SAP_PROXY_MAX_CLASS"` and two dispatch-grant variables in the
  same style. Antigravity does not document variable expansion. If the literal string
  `$SAP_PROXY_MAX_CLASS` reached the proxy, `effectiveMaxClass` would treat it as malformed
  and fail closed to R0 (`sap-mcp-proxy.ts` lines 70-79). A literal non-empty
  `SAP_DISPATCH_GRANT` would turn on grant mode with a bogus row and deny every call
  outside it. Leaving `env` out gives the interactive default (R3 ceiling with approval),
  which is what `.mcp.json` does for Claude Code. Dispatch children pass grant and ceiling
  as argv flags, which the proxy also accepts (lines 330-335).
- **No `cwd`.** A template cannot carry an absolute path, and the vendor does not say how a
  relative `cwd` resolves. The relative `args` path relies on `agy` spawning stdio servers
  in the workspace root (UNVERIFIED; see acceptance check 5).
- **No remote servers.** `abap-docs` and `sap-docs` (in `.mcp.json` and `.codex/config.toml`)
  are not in `.agents/mcp.json` either. Adding them would need `serverUrl` and a check that
  the endpoints speak Streamable HTTP. Out of scope.
- No secrets, tokens or host names.

**Other PR-B edits (co-abap docs only):**

- `templates/co-abap/docs/platform-setup/antigravity.md` lines 3 and 9: say the proxy is
  registered for Antigravity through `.agents/mcp_config.json`, and that `.agents/mcp.json`
  serves ZCode.
- `templates/co-abap/docs/co-abap.context.md` line 218: the duplication note lists six MCP
  surfaces; add `.agents/mcp_config.json` (seven). Say that the parity gate does not yet
  check the seventh (see PR-C).

**What PR-B does not touch**: `.agents/mcp.json` (never renamed or removed), any script,
`templates/common`, co-architect, any root file.

**Delivery:**

- **New projects**: `new-project.ts` §2 overlays `templates/co-abap/` onto the common copy.
  The skip list (`VARIANT_OVERLAY_SKIP`) holds only common-owned files, and `.agents/` is a
  shared directory that `pruneUnselectedProfiles` never removes. So a fresh co-abap
  scaffold gets the file on every `--platform` value.
- **Existing projects**: the upgrade TEMPLATE TREE SYNC pass walks the effective template
  (common overlaid by the variant, `iterEffectiveTemplateFiles`). `resolveClaim` returns
  SYNC for `.agents/mcp_config.json`, and a missing project copy is seeded as
  `NEW ... seeded (project copy absent)`. No tombstone or deletion is involved.
- **Validators**: `docs/templates/common-contract.json` governs agents and skills only, so
  it needs no change. `variant-shadow-allowlist.json` covers variant files that shadow a
  common file; this file has no common counterpart. `validate-surface-registry.ts` checks
  instruction files, platform directories and skill mirrors, not MCP files. The L3
  overlay exclusion of `.agents` (`scaffold-markers.ts` line 273) applies to
  `templates/common` overlays in `create-l3-scaffold.ts`, not to co-abap.

**Acceptance (PR-B):**

```bash
# 1. JSON is valid and matches the vendor schema shape (mcpServers map; each entry has command XOR serverUrl)
jq -e '.mcpServers | to_entries | all(.value | (has("command") != has("serverUrl")))' templates/co-abap/.agents/mcp_config.json
# 2. abap argv identical to .mcp.json (proxy routing)
diff <(jq -c '.mcpServers.abap | {command,args}' templates/co-abap/.mcp.json) \
     <(jq -c '.mcpServers.abap | {command,args}' templates/co-abap/.agents/mcp_config.json)
# 3. no secrets or env indirection
! grep -n -i -E 'token|secret|password|key|\$[A-Z_]|"env"' templates/co-abap/.agents/mcp_config.json
# 4a. fresh scaffold carries it
bun scripts/new-project.ts tests/.temp/abap-1b --variant co-abap && test -f tests/.temp/abap-1b/.agents/mcp_config.json && test -f tests/.temp/abap-1b/.agents/mcp.json
# 4b. upgrade dry-run delivers it to an existing co-abap project
bun scripts/upgrade-project.ts Projects/co-abap --dry-run | grep -E 'NEW.*\.agents/mcp_config\.json'
# 4c. existing gates stay green
bun scripts/validate-templates.ts && (cd tests/.temp/abap-1b && bun scripts/validate-abap-platform-parity.ts)
```

5. **On-device check (owner-run, required before closing the ticket)**: in a co-abap
   project after upgrade, start `agy` and confirm the `abap` server shows as connected and
   a read-only call (for example `info`) goes through the proxy. This is the only way to
   confirm relative-path resolution and environment handling.

**Risks:**

- If `agy` does not spawn stdio servers in the workspace root, `bun scripts/sap-mcp-proxy.ts`
  fails to start. The server is then absent, not unsafe (fail closed).
- Without PR-C, a later template change to this file overwrites project edits (SYNC with
  conflict warning, not merge), and drift of the seventh surface is not machine-checked.

**Rollback**: revert PR-B. Projects that already received the file keep it until removed by
hand, because the tree sync has no deletion arm. The exact command for a project is
`git -C Projects/co-abap rm .agents/mcp_config.json`. The file is inert for every host
except Antigravity, so leaving it is harmless.

### PR-C — optional hardening (needs a separate owner go-ahead)

Not part of Phase 1b. Listed so the gaps above have a named owner:

- `scripts/lib/upgrade-policy.ts` (root, with the L1 mirror through the normal L0→L1
  publish): add `.agents/mcp_config.json` to `JSON_MERGE_FILES`, next to `.agents/mcp.json`,
  with a pin in `tests/unit/upgrade-policy.test.ts`. Project-only servers then survive upgrades.
- `templates/co-abap/scripts/validate-abap-platform-parity.ts`: add
  `{ file: '.agents/mcp_config.json', kind: 'json', conditional: true }` to `MCP_CONFIGS`,
  so the proxy-routing check covers the seventh surface. `conditional: true` keeps the
  existing root fixture test green. A version bump also touches root `scripts/SCRIPTS.md`
  and `tests/unit/validate-abap-parity-mcp-surfaces.test.ts`. Under CLAUDE.md §9 these
  would have to be split into a template half and a root half, or need an explicit owner
  exception.

### Phase 2 and Phase 3 — stop delivering, then remove, the `.gemini/` mirrors

**Deferred, not planned.** The owner's Q2 answer (no team or fleet use of Gemini CLI through
API keys or Code Assist Standard/Enterprise) makes these phases technically possible. The
owner still wants nothing removed now. Revisit only if a vendor change breaks a workspace
gate or the owner asks. Any removal would also need a new deletion arm, because the tree
sync and `--prune-removed` cannot delete platform directories in upgraded projects.

### Must NOT be removed (now)

`.gemini/settings.json` (hooks, deny list), `.gemini/commands/*.toml`, `.gemini/skills/`
mirrors, `.gemini/skills.json`, `GEMINI.md`, the `--platform gemini` hook arms,
`render-commands.ts`, the `gemini` installer target, the `.gemini` parity gates, the
upgrade-policy rows, and every `.agents/mcp.json` copy (ZCode).

## 4. Finding: `.agents/mcp.json` versus vendor `.agents/mcp_config.json`

### Evidence

1. **The repo ships `.agents/mcp.json`**, never `.agents/mcp_config.json`. `git ls-tree -r`
   finds no `mcp_config.json` anywhere in the repo.
2. **Origin**: `docs/designs/2026-09-20-graft-scaffold-resilience-design.md` added the file
   for ZCode, which reads `.zcode/config.json` or `.agents/mcp.json`. Its section C4 also
   says Antigravity reads the file, but cites no vendor URL. That breaks the later
   vendor-verification rule (ADR-0097 D5, CONSTITUTION §11.0 rule 4).
3. **Vendor path**: the Antigravity MCP page names `<workspace>/.agents/mcp_config.json`
   (schema in §1.1).
4. **The repo already knew the vendor name**: ADR-0097 Consequences and
   `docs/designs/2026-10-01-upstream-request-mcp-design.md` line 461 list
   `.agents/mcp_config.json` as an out-of-scope project config.
5. **Consumers of `.agents/mcp.json` in the repo**: no runtime code reads it. It is
   client-read data, governed by `upgrade-policy.ts` (`JSON_MERGE_FILES`),
   `validate-templates.ts` (retired graft-surface scan, line 918), `resync-audit.ts`
   (merge-delivered routing), `docs/templates/variant-shadow-allowlist.json` (co-abap
   overlay), the co-abap parity gate and the project-resync skill. co-abap's
   `docs/platform-setup/antigravity.md` wrongly tells Antigravity users the proxy is
   registered through `.agents/mcp.json`.

### Conclusion

Antigravity CLI most likely does not read `.agents/mcp.json`, so co-abap projects never
delivered the `abap` proxy to it. `trail` is unaffected, because it is registered globally.
ZCode reads `.agents/mcp.json`, so the fix is a sibling file (PR-B), never a rename.

## 5. Other observations (left as is per owner ruling)

- `GEMINI.md` line 240 names `.gemini/skills/` as priority-2 skills, and lines 45-47
  list `.gemini/` as an Antigravity platform directory. For Antigravity CLI the workspace
  skills directory is `.agents/skills/`, which already ships, so nothing fails.
- Variant `.gemini/commands/*.md` files (co-price 17, co-game, co-safety, co-security)
  are not loaded by Gemini CLI, which reads TOML only. They are inert, not harmful.
- §11.0 row #3 (Antigravity IDE) lists only `GEMINI.md`; the vendor guide says the CLI
  also reads `AGENTS.md`. Changing a row needs an L0+L1 lockstep edit. Not proposed.
- `templates/common/docs/context.md` line 556 keeps the old sentence. No gate requires
  it to match line 786.

## 6. What could not be verified

- How Antigravity CLI resolves relative stdio `args` (the PR-B file depends on spawning in
  the workspace root), whether the stdio child inherits the parent environment, and
  whether `env` values are expanded. PR-B acceptance check 5 covers this on a device.
- How global, workspace and plugin MCP files combine, and what happens on a duplicate
  server name. This is the reason `trail` stays out of project files.
- Where Antigravity CLI reads hooks from, and whether it honors `.gemini/settings.json`
  hooks. The repo's claim that Antigravity hooks do not fire predates the CLI's hook
  carry-over and was not re-tested.
- Whether the Antigravity IDE (not the CLI) reads the workspace `.agents/mcp_config.json`.
  The MCP page lists the workspace file without limiting it to the CLI, but the IDE was
  not tested.
- Whether ZCode still reads `.agents/mcp.json` (owner reports ZCode in use; its docs were
  not checked).
- Whether `abap-docs` and `sap-docs` speak Streamable HTTP.
- The third-party 2027-01-31 / 2028-01-31 enterprise dates.
- The PR-B acceptance commands were written against origin/main and have not been run.

## 7. Surface coverage (CONSTITUTION §11.0 rule 1)

PR-A changes governance prose only and removes no capability. PR-B adds the `abap` server
for Antigravity and Antigravity CLI (subject to the on-device check) and changes nothing for
the other six surfaces. Recorded gap until PR-C: the seventh co-abap MCP surface is not
machine-checked (surface: Antigravity CLI; fallback: review plus acceptance checks 1-2).
