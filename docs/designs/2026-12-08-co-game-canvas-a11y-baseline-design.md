# co-game Canvas Accessibility Baseline — Design

- **Status**: implemented (2026-12-08, T-20261208-002, half 2 of 2)
- **Date**: 2026-12-08
- **Owner**: architect (design) / automation-engineer (execution)
- **Ticket**: `T-20261208-002`
- **Related**: `docs/designs/2026-12-08-service-template-readiness-design.md` (S7), `skills/accessibility-audit/SKILL.md`, `templates/co-game/docs/accessibility.md`

## Problem

`T-20261208-002` recorded two gaps for `templates/co-game`. The build half closed on
2026-12-08 when the shared CI gained an `App Build` job. The second half — **no automated
accessibility baseline for the Canvas games** — stayed open.

Investigation found the prior a11y work had a shorter life than the ticket trail suggests.
`T-20261201-018` (2026-12-01, `Projects/co-game` commit `38269e1`) added a
`GameStateEventBus`, an ARIA announcer, `prefersReducedMotion()`, canvas
`role`/`aria-label`/`tabindex`, and `#a11y-announcer` regions — but only in the
`Projects/co-game` checkout. It was never promoted to the template. The 2026-12-05
workspace sync (`28a250f`, "workspace sync (132 files)") then **evicted the helper code and
the index.html attributes**, because `src/ecs/arcade-puzzle-template.ts` is
template-managed and the project addition carried no `LOCAL-PATCH` marker. The remaining
baseline in both the template and the project was: `lang`, keyboard `keydown` handlers,
native portal buttons, and an iframe `title`. No live region, no canvas semantics, no
reduced-motion support, no test.

This design lands the baseline where it survives — **in the template** — and makes the
checkable part executable.

## Decision

Automate the part a DOM-level check can actually reach, and document the rest as manual
checks with reasons. Specifically:

1. **One shared helper per app**: `projects/<app>/src/a11y.ts` (identical in all four apps).
   `createAnnouncer` writes a message to the `#a11y-announcer` live region, switching
   `aria-live` between `polite` and `assertive` per event; `prefersReducedMotion` reads the
   media query with a fail-closed default; `initCanvasA11y` applies role, name, focus, and
   instructions idempotently. Apps are standalone Vite builds with `include: ["src"]`, so a
   module outside the app root would break `tsc`/dev-server resolution. Duplication is
   therefore deliberate and is enforced by a parity check, not left to discipline.
2. **Shell markup**: every game canvas gets `tabindex="0"`, `role="application"`,
   `aria-label`, `aria-describedby` → a visible-or-hidden instructions element. Every app,
   including the portal, gets `#a11y-announcer` (`role="status"`, `aria-live="polite"`,
   visually hidden). Every stylesheet gets `.sr-only`, a `:focus-visible` ring, and a
   `prefers-reduced-motion` block.
3. **Real wiring, not decoration**: each game announces state transitions (start, pause,
   life lost, stage clear, game over) and the portal announces launch and return plus
   returns focus to the played card. Score rides on the transition announcements instead of
   per-dot spam.
4. **Two-layer test**:
   - `templates/co-game/tests/unit/canvas-a11y-baseline.test.ts` — delivered to projects; runs
     the audit, unit-tests the helper, and includes negative fixtures proving the audit
     fails on a broken shell and on drifted helpers.
   - `tests/unit/co-game-canvas-a11y-baseline.test.ts` — a root shim importing the same
     file, so the workspace-root unit suite (the only root entry point that sees
     `templates/`) runs it too. No duplicate assertions.
5. **Script**: `scripts/co-game/a11y-baseline.ts` is the single source of the shell rules,
   CLI-capable (`--root`, `--projects`, `--json`, exit 0/1), declared in
   `variant.json.script_manifest.local` and registered in `scripts/co-game/SCRIPTS.md`.

## Covered vs manual (explicit)

| Capability | Decision | Reason |
|---|---|---|
| DOM-shell invariants (lang, viewport, title, canvas role/name/focus/instructions, live region, native buttons, iframe title, focus ring, reduced-motion CSS) | **Automated** | Static file assertions are deterministic and need no browser. |
| Announcer behaviour and reduced-motion helper | **Automated** | Pure functions over injected objects; unit-testable without a DOM. |
| Live-region wiring exists and is called | **Automated** (structural) | Proves the region is not decorative; does not prove speech output. |
| Keyboard bindings exist | **Automated** (structural) | Source-level `keydown` assertion. |
| Keyboard play-through / focus transfer end-to-end | **Manual** | Needs a real browser and a human playing. |
| axe-core DOM audit in a browser | **Rejected for now** | Requires Playwright plus downloaded browsers; the shared CI installs neither, so the job would fail or silently skip. The shell invariants above cover the failure classes axe would find outside the canvas. |
| Canvas pixel contrast / HUD text / sprite palette | **Manual** | Axe cannot read canvas pixels; no tool in this repo can. |
| Flash rate ≤ 2 Hz and reduced-motion gameplay suppression | **Manual** | In-canvas drawing is JS; `prefersReducedMotion()` is exposed but the reference games do not yet branch on it. |
| Screen-reader speech output | **Manual** | Not observable from the test harness. |

## Alternatives considered

| Option | Pro | Con | Decision |
|---|---|---|---|
| Playwright + axe-core browser sweep | Real axe rules on the portal DOM | Adds a browser download to CI; the templates' CI has no browser step and browser-less legs skip, so the gate is unreliable. Heavier dependency surface for a template. | Rejected |
| jsdom + axe-core unit audit | No browser | Adds two dependencies to a template whose apps have none for a11y; jsdom does not render canvas or CSS, so contrast checks still do not run. | Rejected |
| Document-only scope exception | Zero code | The ticket exists precisely because documentation alone was rejected as insufficient. | Rejected |
| Per-app bespoke helpers | Fits each game | Four divergent implementations with no contract; the eviction incident shows ad-hoc code does not survive upgrades. | Rejected; identical copies plus parity check |
| Single shared module outside the apps | No duplication | Breaks each standalone app's `tsc` (`include: ["src"]`) and Vite dev-server root; the portal's `build:games` copies each app independently. | Rejected |

## Platform Impact

| Platform | Impact | Files Affected |
|---|---|---|
| Claude Code | None — template app code and docs only; no agent, skill, hook, or command changed. | N/A |
| Antigravity (GEMINI.md) | None — no instruction surface changed. | N/A |
| templates/common | None — the change is variant-owned under `templates/co-game/`. The delivered common `accessibility-audit` skill is referenced, not modified. | N/A |
| templates/co-game | New helper in four apps, shell markup, styles, state announcements, one script, one test, docs. | See below |

Files: `projects/{pacman,donkey-kong,bubble-bobble,portal}/src/a11y.ts` (new),
`projects/*/index.html`, `projects/*/src/style.css`, `projects/*/src/main.ts`,
`projects/{pacman,bubble-bobble}/src/engine/GameEngine.ts` or equivalent state hook,
`projects/donkey-kong/src/game.ts` (`onDeath` callback), `scripts/co-game/a11y-baseline.ts`,
`scripts/co-game/SCRIPTS.md`, `tests/unit/canvas-a11y-baseline.test.ts`, `variant.json`,
`docs/accessibility.md`, `docs/operations.md`, root `tests/unit` shim.

## Acceptance

- `bun scripts/co-game/a11y-baseline.ts` exits 0 on the template.
- `bun test ./templates/co-game/tests/unit/canvas-a11y-baseline.test.ts` passes, including the
  negative fixtures.
- Root `bun scripts/test-runner.ts all` runs the shim and passes.
- `audit.ts`, `validate-templates.ts`, `typecheck.ts` pass.
- Each app still builds (`tsc && vite build`) under the App Build job.
- `docs/accessibility.md` states the automated/manual split and claims no canvas automation.

## Risks

- **Duplicated helper drift.** Mitigated by byte-parity in both the audit and the test.
- **Announcement noise.** Score is announced at transitions only; a future per-event bus can
  refine this without changing the shell contract.
- **Structural checks can be gamed.** A `keydown` listener could exist and do nothing. The
  manual checklist covers real play-through; the automated layer is a floor, not a ceiling.
