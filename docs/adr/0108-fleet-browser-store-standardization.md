---
status: Accepted
date: 2026-11-30
author: automation-engineer
---

# ADR-0108: Fleet Browser Store Standardization — One Canonical Machine-Global Browser Store with Declared, Version-Aligned Playwright Installations

## Context

The workspace root carried a stale, undeclared playwright install: `node_modules/playwright`
and `node_modules/playwright-core` at v1.61.0 (dated 2026-06-22), present in neither the
root `package.json` nor `bun.lock`. The packages existed only because
`scripts/render-pdf-deck.ts` dynamically imports playwright as a deliberate-but-undeclared
optional peer (graceful degradation, "installed locally / absent in CI" design from the
T-012 triage). Because the install was not a declared dependency, any `bun install` at the
root silently pruned it — the renderer degraded to a `[WARN]` until someone reinstalled by
hand. Version drift compounded this: root had 1.61.0 while Projects/co-deck declared and
installed `playwright ^1.65.1`, so two playwright majors coexisted across the fleet with
two potential browser-revision expectations.

Meanwhile zero browser binaries existed anywhere on the machine (`~/Library/Caches/
ms-playwright`, `~/.cache/ms-playwright`, `~/.cache/puppeteer` all empty), so
playwright-based scripts could not run their bundled-chromium path at all. And contained
suites broke independently of both: `scripts/contained-run.ts` redirects `HOME` to a
scratch directory, playwright derives its browser cache from `os.homedir()`, and v1.2.0
forwarded `PLAYWRIGHT_BROWSERS_PATH` only when the caller set it — nothing set a canonical
value, so every browser-gated contained run needed per-invocation plumbing to work.

Per-platform environment pinning was decided at the same time (owner directive,
2026-11-30): macOS pins the variable in `~/.zshrc` (landed, verified via `zsh -ic`);
Linux (Ubuntu, bash default) declares it in `~/.profile` (primary; `~/.zshenv` only
if switched to zsh); Windows uses a
user-level global variable (`setx PLAYWRIGHT_BROWSERS_PATH "%LOCALAPPDATA%\ms-playwright"`,
no admin required, effective for future shells); CI runners take no action because
playwright is absent in CI by design (T-012) and tests never launch browsers.

## Decision

**1. One canonical, machine-global browser store: playwright's own default cache.**
`~/Library/Caches/ms-playwright` (darwin) / `~/.cache/ms-playwright` (linux) /
`%LOCALAPPDATA%\ms-playwright` (windows). Exactly one chromium build is downloaded, shared
by every playwright consumer on the machine. Because all fleet declarations are
version-aligned, every consumer resolves the same browser revision — one build serves all.
Stale revision directories are pruned (regenerable cache artifacts); the store lives
outside every repository and is never committed.

**2. Playwright is a declared, version-aligned, lockfile-tracked optional dependency
everywhere it is used.** The root declares `optionalDependencies: { "playwright":
"^1.65.1" }`, mirroring `Projects/co-deck` exactly. Optional — not dev — keeps the CI
posture: a host that skips optional dependencies still gets the renderer's
graceful-degradation path, not a hard failure. The undeclared-peer fragility is closed
because the dependency is now an install input the lockfile tracks.

**3. Platform env declaration policy for `PLAYWRIGHT_BROWSERS_PATH`.**
macOS: `~/.zshrc` export (landed 2026-11-30, backup `~/.zshrc.bak-20261130`). Linux
(Ubuntu, bash default): `~/.profile` — the session cascade covers terminal emulators;
non-cascading contexts (cron, systemd units) set it explicitly. Windows: user-level
global env via `setx` / `[Environment]::SetEnvironmentVariable(..., 'User')`. WSL
(Ubuntu distro): distro-local `~/.profile` declaration, NOT via WSLENV inheritance —
OS-specific browser builds make cross-boundary sharing a non-goal (the inherited value
is a Windows path, and Windows chromium ≠ Linux chromium). CI: none. Every declared
value equals the platform's playwright default; the point of declaring is to remove the
homedir-derivation dependency, not to relocate the store. The Windows store and each WSL
distro's store are independent by design; one store per WSL distro follows from
per-distro `$HOME`.

**4. Contained environments default to the canonical store.**
`scripts/contained-run.ts` v1.3.0 defaults `PLAYWRIGHT_BROWSERS_PATH` to the platform's
canonical store when the caller does not set it (caller override wins; the DENIED list is
untouched). Chrome-headless rendering (puppeteer-core + system Chrome via `findChrome`)
stays zero-download and out of scope.

## Consequences

- `bun install` at the root can no longer silently break `render-pdf-deck.ts`; the
  lockfile pins 1.65.1 and replaces the stale 1.61.0 tree.
- One chromium build on the machine (~150–200 MB once) replaces the zero-builds state;
  root and co-deck VR suites resolve the same revision, so no second download appears
  when a version-aligned project installs.
- Browser-gated contained suites run without the caller exporting anything; the default
  is a cache-location path, not a credential, and the containment DENIED list is
  unchanged.
- The renderer's dynamic-specifier import stays verbatim (tsc never resolves it
  statically) so the CI-absent degradation path keeps typechecking; only the docs wording
  moves from "undeclared peer" to "declared optional".
- Per-platform declarations are machine-state, not repo-state: the repository carries
  only `.env.sample` documentation, and a fresh host needs the one-time pin (or nothing —
  the store path is still playwright's default, so an unpinned host merely re-derives the
  same directory).
- Future playwright major bumps must land on root and co-deck together to keep the
  one-build property; a drift re-creates the two-revision problem this ADR closes.

## References

- Design: `docs/designs/2026-11-30-fleet-browser-consolidation-design.md` (§4 decisions,
  §6 per-platform coverage and layered-defense table).
- Related: T-012 triage (optional-peer design of `scripts/render-pdf-deck.ts`),
  U-20261128-001 (`contained-run.ts` v1.2.0 pass-through that v1.3.0 extends), ADR-0074
  (Design Gate), ADR-0036 (TypeScript scripts, versioned by `@version`).
