# Design: Fleet browser consolidation (declared optional playwright + canonical browser store)

- **Spec ID**: `2026-11-30-fleet-browser-consolidation`
- **Date**: 2026-11-30
- **Author**: Automation Engineer (Design Gate Row 0)
- **Status**: implemented
- **Related**: T-012 triage (optional-peer design of `scripts/render-pdf-deck.ts`); `Projects/co-deck/package.json` optionalDependencies (read-only reference); `scripts/contained-run.ts` v1.2.0 (U-20261128-001)

## 0. Conclusion

The workspace root carries a stale, undeclared playwright install (1.61.0 in `node_modules`, absent from `package.json` and `bun.lock`) that any `bun install` silently prunes, while co-deck declares `playwright ^1.65.1` as an optional dependency. This design declares `playwright ^1.65.1` at the root as an optionalDependency — mirroring co-deck exactly — so the install is lockfile-tracked and version-aligned. One chromium build is downloaded once into playwright's machine-global default cache and shared by root and co-deck. `contained-run.ts` v1.3.0 defaults `PLAYWRIGHT_BROWSERS_PATH` to that cache when the caller does not set it, so browser-gated suites run under containment without per-invocation plumbing. Chrome headless (puppeteer-core + system Chrome via `findChrome`) is unchanged — zero downloads by design.

## 1. Problem

- Root `node_modules/playwright` + `node_modules/playwright-core` are v1.61.0 (dated 2026-06-22) but appear in neither root `package.json` nor `bun.lock`. They exist only because `scripts/render-pdf-deck.ts:141-151, 216-225` dynamically imports playwright as a deliberate-but-undeclared optional peer (graceful degradation, "installed locally / absent in CI" design from the T-012 triage). Because the packages are not lockfile-tracked, any `bun install` at the root silently prunes them — the renderer degrades to `[WARN]` until someone reinstalls by hand.
- Version drift: root has 1.61.0, co-deck declares and installs ^1.65.1. Two playwright majors across the fleet means two potential browser-revision expectations.
- Browser binaries: zero installed anywhere (`~/Library/Caches/ms-playwright`, `~/.cache/ms-playwright`, `~/.cache/puppeteer` all empty; no `.local-browsers`). Playwright-based scripts cannot run their bundled-chromium path today even where the package is installed.
- `scripts/contained-run.ts` v1.2.0 forwards `PLAYWRIGHT_BROWSERS_PATH` only when the caller sets it. Nothing sets a canonical value (root `.env` does not define it), and contained suites redirect `HOME` to a scratch dir, so playwright's homedir-derived cache lookup breaks under containment unless the caller remembers to pass the variable every time.

## 2. Goals and Non-goals

**Goals**

1. Root playwright is lockfile-tracked and version-aligned with co-deck; `bun install` can no longer prune it.
2. Exactly one chromium build on the machine, in playwright's default machine-global cache, shared by root and co-deck scripts.
3. Browser-gated contained suites work without the caller setting `PLAYWRIGHT_BROWSERS_PATH` by hand; caller override still wins.
4. Chrome headless stays zero-download (system Chrome via `findChrome`) — nothing to change, nothing duplicated.

**Non-goals**

- Deduplicating `scripts/render-pdf-deck.ts` against its co-deck mirror. The mirror is deliberate; both copies stay.
- Shipping browser binaries in CI. The optional-peer degradation design (absent in CI → `[WARN]`, not a failure) is preserved; only the local-install fragility is fixed.
- Changing the `contained-run.ts` DENIED list, allowlist shape, lifecycle refusal, deadline kill, or dirty-tree assertion.

## 3. Current state

| Fact | Where I checked |
|---|---|
| Root `node_modules/playwright` and `node_modules/playwright-core` are v1.61.0, absent from root `package.json` and `bun.lock` | root `package.json`, `node_modules/playwright/package.json` (2026-11-30) |
| `render-pdf-deck.ts` imports playwright via a variable-held specifier so tsc never resolves it statically; comment says "deliberately undeclared ... installed locally / absent in CI (T-012 triage)" | `scripts/render-pdf-deck.ts:141-151`, `:216-225` |
| co-deck declares `"optionalDependencies": { "playwright": "^1.65.1", "pdf-to-png-converter": "^4.3.0" }` | `Projects/co-deck/package.json:29-32` |
| Zero browser binaries: all three cache dirs empty, no `.local-browsers` | filesystem listing, 2026-11-30 |
| `contained-run.ts` v1.2.0 forwards `PLAYWRIGHT_BROWSERS_PATH` only when set; nothing at the root sets it | `scripts/contained-run.ts:161`, root `.env` |
| co-deck `html-to-pdf.ts` uses puppeteer-core with `findChrome()` → system Chrome; `/Applications/Google Chrome.app` exists | `Projects/co-deck/scripts/co-deck/html-to-pdf.ts` (T-012 triage record) |

## 4. Decisions

### 4.1 Declare `playwright ^1.65.1` as a root optionalDependency

Root `package.json` gains `"optionalDependencies": { "playwright": "^1.65.1" }`, matching co-deck's exact form. `bun install` at the root then tracks the package in `bun.lock` and replaces the stale 1.61.0 in `node_modules` with 1.65.1. Optional (not dev) keeps the CI posture: a host that skips optional deps, or a CI runner, still sees the graceful-degradation path of `render-pdf-deck.ts` rather than a hard failure. The undeclared-peer fragility ("any `bun install` prunes it") is closed because the dependency is now a declared install input.

### 4.2 Canonical browser store: playwright's machine-global default cache

The canonical store is `~/Library/Caches/ms-playwright` (darwin) / `~/.cache/ms-playwright` (linux) — playwright's own default. One chromium build is downloaded once (`bunx playwright install chromium` from the root, ~150–200 MB). Because root and co-deck are version-aligned at ^1.65.1, both resolve the same browser revision, so one build serves both. Stale revision directories from the 1.61.0 era are removed (regenerable cache artifacts). The cache lives outside the repo and is never committed.

### 4.3 `contained-run.ts` v1.3.0: default the browser-cache path

When `PLAYWRIGHT_BROWSERS_PATH` is unset, the contained env now defaults it to the canonical cache path (computed with `node:path` from `os.homedir()`; darwin and linux forms). When the caller sets it, the caller's value wins — the v1.2.0 pass-through semantics are unchanged. This fixes the scratch-HOME breakage: playwright no longer derives a cache location under the scratch home. The variable remains a filesystem path, not a credential; the DENIED list is untouched.

### 4.4 Chrome headless: unchanged

`Projects/co-deck`'s puppeteer-core path uses `findChrome()` against the system Chrome install — zero downloads, nothing shared to consolidate, nothing to change.

## 5. Implementation notes

- The `render-pdf-deck.ts` dynamic-specifier pattern is kept verbatim: the import still goes through a variable so tsc never resolves it statically. With the dependency now declared, the comment's "deliberately undeclared" wording becomes stale; the script copy keeps its version and only the registry/docs wording updates ("declared optional, lockfile-tracked"). The mirror copies (root + co-deck) are not edited in this change — a doc-only clarification lands with the next touching change to avoid mirror churn.
- `.env.sample` gains `PLAYWRIGHT_BROWSERS_PATH=` (empty value) with a one-line comment: canonical shared browser store default, override per-invocation. Setting it is optional; v1.3.0 supplies the same default when unset.
- Verification: `bun scripts/typecheck.ts` green, `bun scripts/render-pdf-deck.ts --check` prints the `[PASS] Playwright Chromium engine is available` line, `bun scripts/audit.ts` green, `bun scripts/dev-sync.ts` battery green, `contained-run.ts` usage smoke (no full contained suite).

## 6. Platform coverage (owner directive, 2026-11-30)

The canonical store value is the same directory playwright would pick by default on each platform; declaring the variable explicitly removes the homedir-derivation dependency so scratch-HOME environments and non-interactive shells behave identically.

- **macOS — landed fact.** `~/.zshrc` lines 83–90 export `PLAYWRIGHT_BROWSERS_PATH="$HOME/Library/Caches/ms-playwright"` (backup `~/.zshrc.bak-20261130`; verified via `zsh -ic`). Interactive shells now pin the store explicitly.
- **Linux — documented convention only, no machine action taken here.** Basis: Ubuntu, default shell bash. Declaration: `export PLAYWRIGHT_BROWSERS_PATH="$HOME/.cache/ms-playwright"` in `~/.profile` — the Ubuntu-standard user-level env location; login shells and the desktop session read it at login, and terminal emulators inherit from the session cascade. A zsh-only alternative (`~/.zshenv`, non-interactive-safe) exists only if the user switched shells; bash is the documented default. Fallback note: non-cascading contexts (cron, systemd units) must set it explicitly.
- **Windows — DECIDED (owner directive), not yet executed on a Windows host.** User-level global environment variable: `setx PLAYWRIGHT_BROWSERS_PATH "%LOCALAPPDATA%\ms-playwright"` (PowerShell equivalent: `[Environment]::SetEnvironmentVariable('PLAYWRIGHT_BROWSERS_PATH', "$env:LOCALAPPDATA\ms-playwright", 'User')`). Permanent for future shells; already-open sessions need a restart to see it; user-level scope needs no admin rights. The value equals playwright's Windows default — the explicit-pinning rationale is identical to macOS.
- **CI runners (ubuntu / windows / macos) — no action.** Playwright is absent in CI by design (T-012 optional-peer degradation); tests never launch browsers, so no env declaration is needed or wanted in CI.

### WSL (Windows Subsystem for Linux)

WSL is Linux userland, and WSL distros are typically Ubuntu with default shell bash — so the primary declaration happens **natively inside the distro, in the same `~/.profile`**: `export PLAYWRIGHT_BROWSERS_PATH="$HOME/.cache/ms-playwright"` (`~/.zshenv` remains the alternative if the distro's user switched to zsh). The value equals playwright's Linux default — explicit pinning, same rationale as the other platforms.

**DECIDED non-goal — do not chain the Windows variable into WSL via WSLENV** (`WSLENV=PLAYWRIGHT_BROWSERS_PATH/u`). Rationale: the inherited value is a Windows path (`%LOCALAPPDATA%\ms-playwright`), unusable by Linux playwright; and browser binaries are OS-specific builds (Windows chromium ≠ Linux chromium), so cross-boundary store sharing is functionally impossible even with a correct path.

Consequences:

- The Windows store (`%LOCALAPPDATA%\ms-playwright`, Windows binaries) and the WSL store (`~/.cache/ms-playwright`, Linux binaries) are **independent by design**.
- Per-distro isolation: each WSL distro has its own `$HOME`, so there is one store per distro — unavoidable, documented.

### Layered defense

| Layer | Mechanism | What it guarantees |
|---|---|---|
| Shell level | per-platform env declaration (macOS `.zshrc` landed; Linux `~/.profile` primary; Windows `setx` user-level) | interactive and non-interactive shells resolve the same canonical store |
| Runner level | `contained-run.ts` v1.3.1 default (`~/Library/Caches/ms-playwright` darwin / `~/.cache/ms-playwright` linux / `%LOCALAPPDATA%\ms-playwright` win32 when unset; caller override wins) | browser-gated suites run under scratch-HOME containment without per-invocation plumbing |
| Package level | root + co-deck `optionalDependencies: playwright ^1.65.1`, lockfile-tracked | one playwright version across the fleet; `bun install` can no longer prune the install; both resolve the same browser revision |
| Disk level | one chromium build in the machine-global store (bun-managed package cache hardlinks into `node_modules`; browsers live once in the canonical cache) | no duplicated binaries; stale revisions are pruned, not accumulated |

ADR-0108 records the standardization decision; this section records the per-platform state.
