# co-design Accessibility Baseline

**Language**: **English**

This document states the accessibility baseline for the co-design `playground/` app. It records what the template measures today and what it does not measure. Read it with [operations.md](operations.md) and [screen-patterns.md](screen-patterns.md).

---

## 1. Target standard

The target is **WCAG 2.1 Level AA** for UI components. `docs/co-design.context.md` (design principle 3) and `docs/screen-patterns.md` both state this target. The design tokens carry the mechanisms the target needs: focus tokens, a high-contrast theme, semantic status colors, and per-component state tokens.

Every screen-pattern change must ship its accessibility requirements with the pattern. A pattern pull request without that evidence is not mergeable.

## 2. Audit procedure

The reusable procedure is `skills/accessibility-audit/SKILL.md`, delivered from the common layer. It defines axe-core rules for the WCAG 2.1 AA tags (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`), DOM audit patterns, and remediation guidance.

`playground/package.json` declares `axe-core` as a devDependency so an audit can run against the playground with the skill's rules. The template does not yet wire axe-core into an automated test. Section 5 records that limit.

## 3. What the template measures today

`tests/unit/playground-smoke.test.ts` enforces these checks:

- All nine screen patterns render: list, form, detail, dashboard, modal, table, feedback, tabs, report.
- Each pattern carries its declared accessibility roles and attributes. Examples: `role="dialog"` and `aria-modal` on the modal, `aria-sort` and a `caption` on the table, `tablist` and `aria-selected` on tabs, `role="alert"` and `aria-invalid` on the form, `aria-busy` on the feedback pattern.
- The production bundle, when `playground/dist/` exists, carries the pattern roles, the `data-theme` blocks for `dark` and `high-contrast`, and the focus and state tokens.

Run the source-level checks from the project root:

```bash
bun run test
```

Run the bundle-level checks after a build:

```bash
cd playground && bun run build && cd ..
bun run test
```

## 4. Manual review checklist

Use this checklist for a pattern that changes interaction or layout:

- Keyboard: every control is reachable with Tab and operable with Enter or Space.
- Focus: focus is visible against every theme, including `high-contrast`.
- Dialog: Escape closes a modal and focus returns to the trigger.
- Status: alerts and toasts use a live region, and they do not rely on color alone.
- Text: body text meets a 4.5:1 contrast ratio and large text meets 3:1.
- Tables: the table has a caption, and sortable headers expose `aria-sort`.

## 5. Known limits

- The automated test asserts markup markers. It does not run axe-core over a rendered page.
- No CI job runs an accessibility audit. The shared CI runs the unit suite, which includes the marker assertions above.
- The playground is a design-time preview. Accessibility of a delivered product UI depends on the project that consumes these patterns and tokens.

These limits are recorded so a reader does not treat the marker assertions as full WCAG coverage.

## 6. Internationalization posture

The playground UI is **intentionally single-language (English)**. Its labels are developer-facing demo text for token and pattern review. It has no runtime locale switch and no translation catalog.

Product UI localization is a per-project concern. The `i18n-specialist` agent owns locale configuration, locale-specific formatting, and text-layout guidance when a project needs more than one locale. The token layer already emits locale-safe typography: `keep-all` word breaking and explicit line-height steps.

This single-language scope is a declared exception, not an unfinished translation.
