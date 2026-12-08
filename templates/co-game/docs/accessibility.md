# co-game Accessibility Baseline

**Language**: **English**

This document states the accessibility baseline for the co-game apps under `projects/`. It separates what the template **checks automatically** from what a human must still check by hand. Read it with [operations.md](operations.md) and [user-guide.md](user-guide.md).

---

## 1. Target standard

The target is **WCAG 2.1 Level AA** for the HTML shell and for any DOM UI around a game. The reusable procedure is `skills/accessibility-audit/SKILL.md`, delivered from the common layer. It defines axe-core rules for the WCAG 2.1 AA tags (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`), DOM audit patterns, and remediation guidance.

The skill is available in every scaffolded co-game project. It is not listed in `variant.json.skills` because it is a common skill, not a variant-owned skill.

## 2. Automated baseline (enforced)

Two files make the baseline executable:

- `scripts/co-game/a11y-baseline.ts` — a dependency-free shell audit. Run it with `bun scripts/co-game/a11y-baseline.ts` (add `--json` for machine output). Exit 0 = clean, 1 = findings.
- `tests/unit/canvas-a11y-baseline.test.ts` — the test suite. It runs the audit over every app, unit-tests the shared helper, and fails when an app copy of `src/a11y.ts` drifts.

What they assert, per app:

| Area | Assertion |
|---|---|
| Document | `<html lang>` is non-empty, a viewport meta tag exists, `<title>` is non-empty |
| Canvas (games) | `tabindex="0"`, `role="application"`, non-empty `aria-label`, `aria-describedby` pointing to the on-screen instructions element |
| Live region | `#a11y-announcer` exists with `role="status"`, `aria-live`, and the `.sr-only` class |
| Wiring | the live region is actually written to: a source file calls `announce(…)` on state changes |
| Keyboard | a `keydown` listener exists in `src/**/*.ts` |
| Portal | controls are native `<button>` elements, the game iframe carries a `title`, launch and return are announced |
| Focus | `src/style.css` defines a `:focus-visible` ring |
| Motion | `src/style.css` carries a `prefers-reduced-motion: reduce` block; `prefersReducedMotion()` is unit-tested |
| Helper parity | all four `projects/*/src/a11y.ts` copies are byte-identical |

The test suite's negative fixtures prove the audit is not vacuous: a shell missing `lang`, canvas semantics, or the live region reports each rule, and a drifted helper copy is reported.

## 3. What is NOT automated, and why

These limits are real. They are not a documentation gap and the template does not claim them:

- **Inside the canvas.** Axe-core audits the DOM. It cannot read canvas pixels, HUD text drawn by game code, or contrast inside a sprite palette. No automated tool in this repository can check them.
- **Browser-driven audits.** axe-core in a real browser needs Playwright plus downloaded browsers. The shared CI does not install browsers, so a browser audit would either fail or silently skip. The template does not wire one.
- **Screen-reader output.** The live region is asserted structurally and the announcer is unit-tested, but the actual speech output of a screen reader is not testable here.
- **In-canvas motion.** The CSS reduced-motion block covers DOM chrome. Sprite animation and flashing are drawn in JS; `prefersReducedMotion()` exposes the preference but the reference games do not yet suppress in-canvas flashing.
- **Keyboard play-through.** The presence of key bindings is checked statically; actually completing a level without a pointer is a manual session.

Do not claim WCAG conformance for a co-game app on the strength of the automated baseline alone. The accurate statement is: the DOM shell invariants are automated and enforced; canvas content and screen-reader output remain manual.

## 4. Manual review checklist

Run this when you change a game shell, the portal, or the shared helper:

- Keyboard: play the game to a level change using only the keyboard, including pause and restart.
- Focus: Tab reaches every portal control; PLAY moves focus into the game iframe; BACK returns focus to the card that was played; the canvas shows a visible focus ring.
- Live region: with a screen reader, confirm launch, pause, life lost, stage clear, and game over are spoken once each.
- Canvas contrast: inspect HUD text and sprites against their backgrounds at 4.5:1 for text and 3:1 for large text. This is a pixel check by eye or a screenshot tool.
- Flashing: confirm no flash or blink loop exceeds 2 Hz.
- Motion: enable the OS reduced-motion preference and confirm DOM transitions stop. Note that in-canvas animation continues (see §3).
- Language: the HTML shell declares its language.

## 5. Internationalization posture

The reference games and the portal UI are **intentionally single-language (English)**. Strings such as `PLAY`, `HIGH SCORES`, and the HUD labels are hardcoded English in the reference implementations.

This is a declared exception for the template's sample games, not an unfinished translation. The `i18n-specialist` agent is available when a project needs localized game UI. A localized derivative should move strings into a catalog and set the shell `lang` value per locale.
