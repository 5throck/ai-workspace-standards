---
governance_doc_id: gov-des-02
layer: docs-content
title: "Design Guide — Tokens, Typography, Spacing"
scope: co-newbiz
owner_agent: design-system-agent
version: "1.0.0"
effective_from: "2026-09-05"
lang: en
counterpart: design-tokens_ko.md
---
# Why colors, typography, and spacing are never hard-coded in screen code

If you write a raw color value into screen code — "this button is blue" — then later, when the brand color changes or dark mode needs to be supported, you have to hunt down and fix hundreds of screens one by one. So co-newbiz pre-defines values such as colors, spacing, and font sizes as labeled variables called **design tokens**, and screen code only ever references those labels.

The single source of truth for these tokens is `app/styles.css`, used by the actual product screens (`app/web-next`), and `docs/design-system/design-guide.md` is the written record of that design intent. This `/library` screen you are reading now also loads the very same `app/styles.css` directly, exactly like every other app screen (ADR-0108 — the separately built documentation portal is gone and the app itself is the only rendering surface), so there is no separate "color matching" work to do at all — these are the same screens looking at the same CSS in the first place.

## Color tokens

Token names describe "where the value is used," not "what color it is." For example, `--accent` does not mean "blue"; it means "the color used wherever emphasis is needed" — so even if the brand color changes later, the name stays the same and changing only the value propagates it across all screens.

| Token | Purpose |
|---|---|
| `--bg`, `--fg`, `--surface`, `--surface-2`, `--surface-elevated` | Base background, body text, and the 3-level surface elevation (panel / subtle-fill / elevated) |
| `--muted-bg`, `--muted-fg` | Muted fill and secondary explanatory text |
| `--border`, `--border-subtle`, `--border-bright` | Border colors — default / subtle divider / emphasized outline |
| `--primary` (+ `--primary-h/s/l` channels, `--primary-dim/-bg/-border`) | The brand/emphasis color, defined over HSL channels so variants derive with dynamic opacity |
| `--accent`, `--accent-fg` | Emphasis color for elements the user interacts with (links, the currently selected tab). `--accent-fg` is the foreground used **on** accent backgrounds — `#ffffff` in light theme — so accent-filled buttons keep 4.5:1 contrast |
| `--success`, `--warning`, `--danger` (+ `-bg` variants) | Status colors for approval/caution/risk signals. These are fill/border colors; text uses `--green-fg`/`--amber-fg`/`--red-fg`. |
| `--green-bg/-fg/-border`, `--amber-*`, `--red-*` | RAG grade chip colors (light- and dark-tuned pairs) |
| `--input-bg`, `--hover-bg`, `--sidebar-bg` | Theme-scoped interaction surfaces (no hardcoded whites/blacks) |

When building screens, colors must be specified only through these tokens; raw color values like `#0000FF` are never written into code. The product screens switch light/dark via the `[data-theme="dark"]` attribute, while this documentation portal switches in three steps: `:root` (default) → `prefers-color-scheme` (auto-detected device setting) → `.dark` (manually enabled by the user) — the trigger for switching differs between the two screens, but the resulting color values themselves are kept identical.

## Font sizes and spacing

> Wave U-2: `--fs-body` 0.875rem (14px floor), `--fs-caption` 0.8125rem (13px, captions/source/units only), `--lh-body` 1.55 (bumped from 1.5 to close the design-guide ≥1.55 drift, 2026-10-22 review), `--lh-table` 1.35; spacing `--space-1..4,6,8` = 4/8/12/16/24/32px. `design:lint` rejects font-size below 14px outside these tokens.

- Heading scale (2026-10-29): `--fs-h1` 1.375rem / 800 (one per page), `--fs-h2` 1.0625rem / 700, `--fs-h3` 1rem / 700, set once by `@layer base` heading rules in `app/web-next/app/styles.css` (Tailwind preflight otherwise resets headings to inherited body size). Scoped heading rules and `.sizing-step-title`-style classes override them; pages must not size headings with utility classes.
- Body text is 14px (`--fs-body`, 0.875rem) with 1.55× line height (tables 1.35×, `--lh-table`); long-form reading text may use 15–16px. Captions, sources and units are 13px (`--fs-caption`, 0.8125rem) — the floor for secondary metadata, never used for values. There is no micro tier below 13px (the former 12px micro text was removed in Wave U-2). Stepper labels, tab labels and table cells are 14px. These size differences are what let the screen communicate "is this a heading, body text, or a side note?"
- Spacing follows the `--space-1..8` token scale (4/8/12/16/24/32px; `--space-5` and `--space-7` are intentionally unused) — new CSS uses these tokens instead of ad hoc rem values, so margins keep a steady rhythm across screens. Arbitrary numbers (e.g., 13px, 17px) are avoided.
- Corner radius uses the token scale — `--radius-sm`, `--radius-md` (0.625rem), `--radius-lg`, and `--radius-full` (pills/circles) — never a raw px value; `--radius-md` is the default for interactive controls (buttons, inputs, chips).
- Topbar height is the `--topbar-h` token (`primitive.size.topbarH` 3.2rem; `topbarHPhone` 3.9rem at 880px and below). Every sticky offset that tucks under the topbar derives from it (`top: var(--topbar-h)` or `calc(var(--topbar-h) + var(--space-8))`) — never a literal like 2.7rem, 3.2rem or 5.2rem.
- Touch targets: `--touch-target` (44px, `primitive.size.touchTarget`) is the minimum height (and, for icon-only controls, width) of interactive controls under a coarse pointer at 880px and below. Form controls on coarse pointers use `--fs-input` (1rem, `primitive.font.sizeInput`) so iOS does not zoom on focus; the 14px floor of `design:lint` is unaffected.
- Amounts are written as integers without decimals, in units of a million KRW, with commas every three digits (e.g., 9,000). This notation is standardized across all screens.

## 🌐 External Reference — How design tokens are managed in the industry

As of 2026, the industry standard is the W3C-defined common format (the specification that solved the problem of design tools and code exporting tokens in incompatible formats) together with a three-tier structure of **raw value → semantic name → component-specific value**. For example, layering `blue-500` (raw value) → `action-color` (semantic name) → `button-bg-primary` (button-specific value) means changing a single value propagates cleanly to every screen that references it. co-newbiz's `--bg`/`--fg`/`--border`/`--accent` system already follows the "purpose-based semantic naming" tier and is in line with this trend. The industry also recommends starting small, with roughly 30–50 tokens, and treating token changes with the same weight as a breaking shared-API change. For sources and details, see [docs/research/design-token-architecture.md] (surveyed 2026-09-05).

## Source Mapping

| Claim | Basis |
|---|---|
| Token list | app/web-next/app/styles.css, docs/design-system/design-guide.md |
| Amount notation | ADR-0061 (dd value_impact units), 2026-09-05 design cleanup PR #219 |
| Token architecture practice | docs/research/design-token-architecture.md |
| Single rendering surface (no separate theme sync needed) | ADR-0108, app/web-next/app/library/page.tsx |
