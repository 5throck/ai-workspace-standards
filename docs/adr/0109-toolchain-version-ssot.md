---
status: Accepted
date: 2026-11-30
author: automation-engineer
---

# ADR-0109: Toolchain Version SSOT — Every Repo Carries `toolchain.json` (Generated `.tool-versions` Shim), CI Reads It Via Preinstalled Node, Exact Pins Only

## Context

On 2026-11-30 the workspace had no single source of truth for language runtime
versions, and the drift this absence permits had already fired:

- **Root CI was internally inconsistent.** `.github/workflows/test.yml` pinned
  `bun-version: 1.4.4` (two spots) while `external-deps-drift.yml`,
  `nightly-tickets.yml`, `weekly-health-check.yml`, `nightly-scaffold-e2e.yml`,
  and `edu-sync.yml` pinned `1.4.0`. Local bun was 1.4.5. Three different bun
  versions could build the same workspace depending on which workflow ran.
- **Templates and the fleet floated.** `templates/common/ci.yml` and
  `templates/co-abap/ci.yml` (4 spots each) and all 16 fleet repos' `ci.yml`
  (4–5 spots each) pinned `bun-version: "1.4.x"`. A range pin makes CI
  re-resolve the newest in-range minor at run time; when GitHub-hosted runner
  images moved inside the range, CI ran a bun NEWER than the one that wrote the
  template-delivered `bun.lock`, and `bun install --frozen-lockfile` failed on
  repos whose locks were delivered under an older minor — recurring lockfile
  drift with no file to point at as the cause.
- **No structural guard.** Nothing prevented a new workflow from hardcoding an
  arbitrary version or `latest`.

Additionally, the owner directed that language runtime management become
unified across the root, templates, and the fleet: bun first, a python
convention included, and node's reality documented (node 18.x is EOL since
Apr 2025, but the root test.yml matrix value `18.x` is a branch-protection
required-check name — `test (ubuntu-latest, 18.x)` — so changing it silently
blocks all PR merges; docs/designs/2026-08-30-project-review-remediation-design.md).
Node is a spawn-dependency where a repo's CI has no real node spawn
(`scripts/contained-run.ts`,
`templates/co-deck/scripts/co-deck/tests/theme-visual-regression.test.ts`
spawn node — co-deck's CI gains an SSOT-reading setup-node step for exactly
that reason); root CI installs no node.

## Decision

1. **Every repository carries a `toolchain.json` at its root** — the single
   hand-maintained machine SSOT for language runtime versions. Minimal typed
   shape (validated in the guard; no separate schema file):
   `{ "bun": "1.4.5", "node": "26", "python": "3.14" }`. Key rules: root pins
   `node: "18"` until the held root PR flips root to 26 (see 5); templates and
   fleet pin `node: "26"` (newest-viable LTS, fleet CI installs node for real
   spawn users); `python` appears only where a repo uses python (today:
   co-architect).
2. **Exact pins only.** JSON values match strict patterns (`bun X.Y.Z`,
   `node N`, `python X.Y[.Z]`). Ranges (`1.4.x`) and `latest` are forbidden —
   the 1.4.x drift incident is precisely the failure mode this forbids.
3. **A generated `.tool-versions` shim rides beside the JSON** (asdf/mise
   convention) for local-dev auto-pinning: committed, never hand-edited,
   byte-regenerated from the JSON by `toolchain-check.ts --sync`. JSON is the
   one hand-maintained SSOT; the shim is a derived ecosystem artifact; drift
   between them is a check failure.
4. **CI reads the JSON via preinstalled node.** Every `oven-sh/setup-bun` use
   is preceded by a `Read pinned toolchain` step (`id: toolchain`,
   `shell: bash` — Windows runners default to pwsh) running
   `node -p "require('./toolchain.json').bun"` into a step output, and
   setup-bun consumes `bun-version: ${{ steps.toolchain.outputs.bun }}`.
   Preinstalled node is available before bun is (chicken-and-egg solved) and
   avoids jq (not preinstalled on all runners). The same pattern feeds
   `actions/setup-node` (SHA-pinned) in repos whose CI really spawns node
   (co-deck; templates' test jobs) — repos without real node spawns carry no
   setup-node step. The setup-bun action stays SHA-pinned (`0c5077e…`
   # v2.2.0). This makes file == runtime by construction: no workflow can run
   a bun the SSOT does not name.
5. **Guard.** `scripts/toolchain-check.ts` (root; byte-identical L1 copy in
   `templates/common/scripts/`, delivered to scaffolds) fails closed on:
   missing/malformed/untyped JSON, unknown keys, floating pins, any workflow
   `bun-version:` that is not the JSON-output form, a missing read-step per
   setup-bun use, any CI node reference not matching the repo's own JSON node
   key (SSOT-output expression via setup-node, or the literal `<major>.x`
   matrix mapping bound to branch-protection required check names), and
   generated-shim drift vs the JSON. Local `bun --version` drift is
   warn-only. Root test.yml and delivered fleet ci.yml run the guard as a
   workflow step. Implementation note: the JSON shape validation is
   hand-rolled rather than zod because the script is delivered to every
   scaffold and several fleet repos do not carry zod as a dependency.
6. **Node upgrades are a coordinated procedure, never a drive-by**: bump the
   JSON node value and the test.yml matrix in ONE PR; the OWNER updates
   GitHub branch-protection required check names in lockstep; verify the
   required checks re-register; merge. Target when scheduled: current LTS as
   of 2026-11 — node 26 "Lithium". This branch EXECUTES
   the version halves of the procedure for the root (`node: "26"` +
   `[26.x]`, one diff); the PR is expected to be merge-blocked until the
   owner performs the branch-protection step. Fleet/templates are already
   at 26, so the transient root(18) vs fleet(26) divergence resolves when
   it lands.
7. **Python adopts newest-viable with recorded evidence.** A repo adds the
   python key when it actually uses python; the value follows the
   newest-viable procedure (recreate the venv on the candidate, sync the
   lock, run the suite). A wheel-gap failure holds the repo at the newest
   WORKING minor with the evidence recorded — never forced. co-architect is
   HELD at `python: "3.14"` (torch 2.14.0 ships cp311–cp314 wheels only, no
   cp315, no sdist — sync failed on CPython 3.15.2; working 3.14.7 venv
   restored and verified). The A-train repos adopt 3.15 where viable.
   `requires-python` floors stay untouched (floor semantics).
8. **Bump mechanics**: to upgrade bun fleet-wide, edit the `bun` value in
   root + templates/common + each fleet `toolchain.json` (or let
   upgrade-project deliver the template copy) and run `--sync` per repo; CI
   picks it up automatically; lockfiles regenerate on the next `bun install`
   and settle in the same PR. Never hand-edit `.tool-versions` and never
   hand-edit a lockfile.

9. **Amendment 1 (2026-12-03) — Dockerfile base images follow the SSOT through a mirrored global ARG.**
   Tracked `Dockerfile`, `Dockerfile.*` and `*.Dockerfile` files (excluding `node_modules/`,
   `external/`, and at L0 `templates/`) are checked for every `FROM` of `oven/bun`, `node` or
   `python`: the tag is either the literal pin (`<bun>[-suffix]`, node major, python prefix) or
   `${BUN_VERSION|NODE_VERSION|PYTHON_VERSION}` backed by a GLOBAL `ARG` default (declared before
   the first `FROM`) equal to the `toolchain.json` value. `1`, `1.4` and `latest` fail. A `FROM`
   line may be marked (on the same line, or on the comment line directly above — Docker has no
   inline comments) with `# toolchain-exempt: <reason> (revisit YYYY-MM-DD)`: it downgrades to WARN and an
   expired date fails. `--sync` rewrites exactly those three global ARG defaults. The ARG exists
   because the JSON cannot be read inside `docker build`; no new generated file is introduced.
10. **Python surfaces.** The `python` key is required where CI installs python
    (`actions/setup-python`) or a Dockerfile uses a `python` image; it is recommended where a repo
    spawns its own python. `setup-python` must read the key through a `Read pinned python
    toolchain` step (`id: py-toolchain`); literal `python-version:` values are flagged. An
    existing `.python-version` must equal the key (`--sync` rewrites only an existing file).
    Skill-bundled helpers, distro `python3` from a package manager, and one-off scripts do not
    trigger the key. `requires-python` floors stay untouched (floor semantics, decision 7); a
    simple `>=X.Y` floor that does not admit the pin is a WARN.
11. **`engines` must admit the pin, never restate it.** For each tracked `package.json`,
    `engines.bun` / `engines.node` must satisfy the pin (`Bun.semver.satisfies`). Floors such as
    `>=1.0.0` are harmless and left alone.
12. **Docs point to `toolchain.json`; they do not restate versions.** No machine guard; stale
    restatements are fixed when found.
13. **Non-goals (additions):** lockfile version uniformity, GitHub Action version pins
    (Dependabot `github-actions` domain), vendored image tags, base-image digest pinning, and
    distro-packaged interpreters.
14. **Rollout of the amendment (enforced 2026-12-03, `toolchain-check.ts` v2.3.0):** v2.2.0 shipped
    the checks as WARN lines tagged `[surface:docker|python|engines]` (with `--strict-surfaces` as an
    opt-in) so existing CI stayed green; the root and then each project was brought into line. On
    2026-12-03 a fleet-wide run (16 variant projects and both template trees) reported zero
    `[surface:*]` findings apart from dated `toolchain-exempt` markers, so v2.3.0 makes enforcement the
    default. `--warn-surfaces` restores WARN-only behavior as an explicit opt-out;
    `--strict-surfaces` is accepted as a no-op. Revert = revert the guard version; the checks are
    additive and add no generated files.

## Consequences

- Root CI's 1.4.0/1.4.4 inconsistency disappears; all root workflows, the
  templates, and the fleet run the JSON-pinned version.
- Floating-pin drift becomes structurally impossible and machine-checked:
  `"1.4.x"` fails `toolchain-check` at CI time, and shim drift vs the JSON
  fails it too.
- Runtime upgrades are one-value changes per repo (+ `--sync` for the shim),
  propagated by upgrade-project delivery, with the lockfile settle as the
  only expected companion diff.
- The transient root(18) vs fleet/templates(26) node divergence is explicit,
  documented, and resolved by the held root PR once the owner syncs
  branch-protection required check names.
- Legacy project-local validators
  (`Projects/co-design`/`co-develop` `validate-ci-bun-pins.ts`) treat the
  `${{ }}` expression as WARN (unparseable spec), not FAIL — they stay green
  untouched; teaching them the JSON form is a possible follow-up.
- The root node SSOT line documents reality rather than driving installs:
  root CI keeps no setup-node; fleet repos with real node spawns (co-deck)
  gain SSOT-reading setup-node steps, bun-only fleet repos do not. The
  EOL-vs-required-check tension for node 18 remains until the owner performs
  the coordinated move.
- Python holds carry machine-checkable evidence in this ADR; newest-viable
  re-attempts (e.g. torch shipping cp315 wheels) follow the same procedure
  without a new ADR.
- Non-goals: shell (POSIX-compat + shellcheck conventions only), PowerShell
  (5.1/pwsh 7 dual-compat syntax convention), Rust (vendored third-party
  hermes-agent in services/co-workspace docker runtime — managed by the
  vendored project), perl/lua (false positives in email/data files).

## References

- Design: docs/designs/2026-11-30-toolchain-version-ssot-design.md (spec
  `2026-11-30-toolchain-version-ssot-design`)
- Incident evidence: root workflows listed in Context; fleet `1.4.x` pins
- Branch-protection coupling: docs/designs/2026-08-30-project-review-remediation-design.md
- Delivery mechanism: scripts/new-project.ts tree-copy; docs/templates/common-contract.json
  (agents/skills only — `.tool-versions` rides the tree copy, no contract edit)
- Node LTS basis: owner-verified 2026-11-30 (node 26 "Lithium", v26.13.1)
- Python wheel evidence: `uv sync` on CPython 3.15.2 failed — torch 2.14.0 cp311–cp314 wheels only (no cp315, no sdist); executed 2026-11-30
- JSON-SSOT rationale: chicken-and-egg (bun absent at read time) + jq absence (test.yml comment), owner design decision 2026-11-30
