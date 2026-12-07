# co-game Accessibility Baseline

**Language**: **English**

This document states the accessibility baseline for the co-game apps under `projects/`. It records what the template measures today and what it does not measure. Read it with [operations.md](operations.md) and [user-guide.md](user-guide.md).

---

## 1. Target standard

The target is **WCAG 2.1 Level AA** for the HTML shell and for any DOM UI around a game. The reusable procedure is `skills/accessibility-audit/SKILL.md`, delivered from the common layer. It defines axe-core rules for the WCAG 2.1 AA tags (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`), DOM audit patterns, and remediation guidance.

The skill is available in every scaffolded co-game project. It is not listed in `variant.json.skills` because it is a common skill, not a variant-owned skill.

## 2. What the template provides today

- Each game shell declares `<html lang="en">`.
- Every game is keyboard-operable. Pacman, bubble-bobble, and donkey-kong bind `keydown` handlers, and their README files list the controls.
- The portal uses native `<button>` elements for PLAY and BACK, and it hands keyboard focus to the game iframe when a game opens.
- The canvas is the only visual surface. Sprites are drawn in code, so there is no image alt text to author.

## 3. What the template does not measure

The template has **no automated accessibility baseline for the Canvas game surfaces**. These limits are real and are not a documentation gap:

- Axe-core audits the DOM. It cannot evaluate canvas pixels, game HUD text drawn into the canvas, or color contrast inside a sprite palette.
- No screen-reader alternative exists for the game state, score, or level.
- No CI job runs an accessibility audit.
- The portal DOM has no dedicated audit test.

The gap is tracked in `T-20261208-002`. Until that work lands, do not claim WCAG conformance for a co-game app. The accurate statement is: keyboard operability and DOM semantics are in place; Canvas accessibility and automated audit coverage are not.

## 4. Manual review checklist

Use this checklist when you change a game shell or the portal:

- Keyboard: every game is playable without a pointer, and the controls match the game README.
- Focus: the portal moves focus into the game iframe on PLAY and returns it on BACK.
- Semantics: interactive DOM controls are native buttons or links, not clickable divs.
- Language: the HTML shell declares its language.
- Contrast: portal text meets 4.5:1 against its background; check any new palette by hand.
- Motion: a game that flashes or shakes should respect a reduced-motion preference when that option exists.

## 5. Internationalization posture

The reference games and the portal UI are **intentionally single-language (English)**. Strings such as `PLAY`, `HIGH SCORES`, and the HUD labels are hardcoded English in the reference implementations.

This is a declared exception for the template's sample games, not an unfinished translation. The `i18n-specialist` agent is available when a project needs localized game UI. A localized derivative should move strings into a catalog and set the shell `lang` value per locale.
