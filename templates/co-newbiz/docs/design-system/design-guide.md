---
governance_doc_id: gov-des-00
layer: docs-content
title: "Design Guide — Onyx 3.0"
scope: co-newbiz
owner_agent: design-system-agent
version: "1.0.0"
lang: en
counterpart: design-guide_ko.md
---
# Design Guide — co-newbiz Onyx 3.0

> **Status**: v1.0 — the design policy of record for the web app
> (`app/web-next`). Derived from co-price's `docs/design.md` (UI/UX Design
> System v6.0) and adapted to co-newbiz's deal-review domain. The runtime
> tokens live in `app/web-next/app/styles.css`; this document is the spec the
> tokens implement. `bun run design:lint` enforces the mechanical rules.

---

## 1. Design Philosophy

1. **Clarity-first** — every screen answers "what am I looking at, what can I
   do, what happens next" within one glance. Dense but never cramped.
2. **Evidence-driven** — numbers, sources, and provenance are first-class.
   Financial figures align with `tabular-nums` in the sans stack (JetBrains
   Mono is reserved for code/IDs — see §4); every material value links to its
   evidence (source tooltip / anchor_ref).
3. **Stage-guided** — the UI reflects the S1–S7 process: the user is always
   shown where the deal stands and what the current stage requires.
4. **Agentic-first, Human-final** — agents execute and recommend; the UI is a
   workbench for reviewing agent output. Human input is confirmation and
   correction, not data entry from scratch.
5. **Trust through consistency** — identical semantics render identically
   everywhere (RAG colors, status chips, gate badges, date/number formats).
6. **Accessible by default** — WCAG AA contrast, visible focus, status never
   conveyed by color alone (icon + label + color).

## 2. Design Principles (operating rules)

| # | Principle | Rule |
|---|---|---|
| P1 | Definition-driven UI | Screen structure comes from `process/flow.spec.yaml`; no stage hardcoding in components |
| P2 | Light default, dark equal | `:root` is light; `[data-theme="dark"]` is a first-class equal theme. Never hardcode white/black — use tokens |
| P3 | One source per fact | A value is rendered from its persisted record, never recomputed in the UI |
| P4 | Write paths are explicit | Every create/update/delete has a form/dialog, an audit trail, and visible success/failure feedback |
| P5 | Signals are multi-encoded | Status = color + icon + text (signal lights: ● done / ◐ current / ○ pending / ✕ terminated) |
| P6 | Derived state is computed | `currentStage` and similar are calculated (evaluateProcess), never stored or hand-edited |

## 3. Color System (HSL semantic tokens)

All colors live as CSS custom properties in `styles.css`. Hardcoded hex/rgba
values in components are lint errors (`design:lint`).

### 3.1 Base (light `:root` / dark `[data-theme="dark"]`)
| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#f6f7f9` | `#0a0c10` | page background |
| `--surface` | `#ffffff` | `#12151b` | cards, panels |
| `--surface-2` / `--surface-elevated` | `#f1f3f6` / `#ffffff` | `#181c24` / `#1a1f2a` | raised content |
| `--fg` / `--muted-fg` | `#171a21` / `#5d6572` | `#eceef2` / `#9aa1ad` | text hierarchy |
| `--border` (+`-subtle`, `-bright`) | rgba(16,22,34,…) | rgba(255,255,255,…) | separation scale |
| `--primary` | `hsl(217 91% 45%)` | `hsl(217 91% 60%)` | actions, links, active nav |

### 3.2 Status colors (never color-only)
| Token pair | Meaning | Always paired with |
|---|---|---|
| `--green-bg/fg/border` + `status-green` | pass / GO / complete | ✓ or ● icon + label |
| `--amber-bg/fg/border` + `status-amber` | hold / stale / warning | ⚠ or ◐ icon + label |
| `--red-bg/fg/border` + `status-red` | fail / kill / error | ✕ or ● icon + label |
| `status-not-started` | pending / locked | ○ icon + label |

### 3.3 Derived interaction tokens
`--input-bg`, `--hover-bg`, `--sidebar-bg`, `--placeholder-fg`,
`--scrollbar-thumb(-hover)`, `--glass-bg`, `--glass-inset` — one definition per
theme; components reference tokens only.

## 4. Typography

| Role | Font | Size / Weight | Notes |
|---|---|---|---|
| Page title (h1) | Pretendard | 1.25–1.5rem / 800 | one per page |
| Section title (h2/h3) | Pretendard | 1–1.15rem / 700 | |
| Body | Pretendard | 0.85–0.9rem / 400 | line-height ≥ 1.55 |
| Sub-label / meta | Pretendard | 0.8125–0.875rem (`--fs-caption` is the floor) | `--muted-fg`, uppercase for column headers |
| Financial figures | Pretendard (sans) | any / 700 | `tabular-nums`, KRM unit label nearby |
| Code / IDs | JetBrains Mono | 0.8125rem (`--fs-caption`) | `code` element |

> **2026-10-22 review reconcile (품평회 잔여 #5)**: the former sub-label range
> `0.72–0.8rem` (11.5–12.8px) sat below the Wave U-2 13px floor
> (`--fs-caption` 0.8125rem — "no micro tier below 13px", design-tokens.md).
> The floor is now stated as `--fs-caption`; the guide text and the shipped
> tokens agree. Financial figures are of-record **sans + `tabular-nums`** —
> the code never rendered them in JetBrains Mono, so the mono claim was
> doc-side drift; JetBrains Mono stays scoped to code/IDs.

Spacing follows an 8px base grid (`0.25rem` steps): card padding 16–24px,
list gaps 8–10px, section separation 24px+.

## 5. Layout Architecture

- **App shell**: collapsible sidebar (S1–S7 phase groups, admin section) +
  topbar (menu toggle leftmost only while the sidebar is hidden; theme
  toggle, user, logout right — on phones (≤640px) only the menu toggle, back
  link and notification bell stay in the topbar, the rest moves to the
  drawer's utility group) + scrollable content pane. Two
  platform-typical modes driven by the `data-sidebar-state` attribute on
  `.app-shell`:
  - **Desktop — push collapse**: `docked` (sticky, `--sidebar-width`) ⇄
    `closed` (in-flow `width → 0`, content reflows in sync — no scrim, no
    overlay). Collapse preference persists in localStorage (`"cn-sidebar"`).
  - **Mobile (≤880px) — overlay drawer**: `open` (fixed panel slides in over
    a fading `.drawer-backdrop` scrim, ESC/backdrop/route-change close,
    focus trap via `useModalFocus`) ⇄ `closed` (off-canvas + `inert`).
  - **Toggle dual-home**: the collapse control lives in the sidebar header
    (`.sidebar-head`) while the sidebar is visible; the topbar button
    (`.topbar-icon-btn`) appears only when the sidebar is hidden. Both are
    quiet **outline** icon buttons (1px border, transparent fill,
    full-contrast icon) — more discoverable than a ghost, calmer than the
    one-shot action pills.
- **Content width**: the content pane fills available width (`max-width: none`)
  — centered max-width variants caused the squeezed-column defect and are
  removed. Dense tables may span the full pane.
- **Deal detail** is stage-guided: sticky progress header (S1–S7 signal lights
  + gate badges) above the tab bar; the Workflow tab is the default.
- **Responsive**: ≤880px the sidebar is drawer-only (the old horizontal icon
  strip is retired); grids collapse to 1 column.
  - The drawer uses an opaque `--surface` background with no backdrop blur
    (the desktop `--sidebar-bg` tint was unreadable over the scrim in the light
    theme; dark was legible). Overlay panels (modal, drawer) use `--surface`
    with `--shadow-xl`; small popovers use `--surface-elevated` with
    `--shadow-md`.
  - At ≤640px the content gutter is the 1rem `.app-content` padding only
    (`main` drops its own side padding, including pages that set utility
    padding such as `p-6`); 641px and wider keep each page's own padding.
  - The topbar is one row at every width ≤880px. Its height is the
    `--topbar-h` token (3.2rem; 3.9rem at ≤880px): menu toggle, back link
    (flexible, label truncated with an ellipsis, full label kept in the
    accessible name) and the notification bell (non-admin) at ≤640px;
    language, theme, change password, log out and the user id render in the
    drawer utility group instead. Every sticky offset under the topbar derives
    from `--topbar-h`; `html` carries `scroll-padding-top: var(--topbar-h)`.
  - At ≤880px the compact stage stepper is `position: static` (it is a
    collapsed disclosure and was never visible while stuck under the topbar).
  - Touch screens (`(pointer: coarse)`): form controls use `--fs-input` (16px) at
    any width; at ≤880px the shared interactive classes get
    `min-height: var(--touch-target)` (44px) and checkbox/radio label rows are
    the target. Padding and font size of the button classes do not change;
    iPad landscape and desktop keep the dense sizes.

## 6. Component Standard

| Component | Spec |
|---|---|
| Card | `.card` / `.glass` — surface + border + radius-3xl, hover lift ≤4px |
| Button | `.btn-primary` (primary action, one per view — the class `PrimaryAction` renders; `.btn-premium` is a DEPRECATED alias with 2026-10-22 review — migrate its remaining call sites, do not use in new code), `.btn-ghost` (secondary), destructive = confirm dialog required. **AI를 제공하는 버튼의 형태(2026-10-22 사용자 리포트)**: `아이콘 + 기능 + (AI)` — 생성·재생성 계열은 "🤖 추천 생성 (AI)", AI 초안 보조 동작은 "초안 버리기 (AI)"; 🤖는 icon-vocabulary의 경계 #2 마커이며 사람이 AI 개입 여부를 버튼에서 즉시 식별하게 한다 |
| Head action | 모든 단계 화면의 머리 우상단 버튼 = **다음 단계 내비게이션**("다음: {스테이지명} →", StageFrame 렌더·트랙 인지 스킵). 단계의 기록·생성 액션은 본문 작업 면에 둔다 — design-screens.md 표준 해부 순서 참조 |
| Table | `.data-table` — border-b rows; **header cells centered by default** (`.data-table th`), body cells left-aligned, numeric columns right via `.col-num` (header+cell); wide tables wrapped in `.table-scroll` with `min-width`; `tabular-nums` for figures, `caption.sr-only`. Header alignment exceptions are per-column overrides only — never re-left the default |
| Badge / chip | `.status-chip status-*` — icon + text, never color-only |
| Form control | token background/border, focus ring `--primary` 3px, label mandatory |
| Tabs | `.tab-nav` / `.stage-stepper` — `aria-current`, state preserved in URL |
| Modal | `.modal-backdrop` + `.modal-panel` — ESC/backdrop close, focus trap |
| Sidebar drawer | `.app-sidebar` under `data-sidebar-state` — desktop push collapse (width → 0, no scrim); mobile overlay + `.drawer-backdrop` with the ESC/backdrop/focus-trap contract; `inert` when closed. At ≤640px both variants (business and admin) also render the utility group (`.sidebar-utility`: user id, language, theme, change password, log out) above the footer (business) or at the end (admin); it is rendered only at ≤640px — never duplicated and hidden with CSS — and the topbar copies are not rendered then |
| Signal light | `.process-light pl-*` — icon + stage id + status label |

## 7. Accessibility

- Contrast ≥ AA (light theme tokens are tuned for it; verify with design:lint
  report).
- Every icon-only control carries `aria-label`; every table a `caption.sr-only`;
  status conveyed by icon+text+color together.
- Focus is always visible (focus ring token); dialogs move focus and restore it.

## 8. Design Lint (mechanical enforcement)

`bun run design:lint` (scripts/co-newbiz/design-lint.ts) fails CI on:
- hardcoded hex/rgba colors in `components/**` and `app/**` (outside
  styles.css token definitions),
- `onInput=` handlers (Korean IME composition bug),
- `<main>` nesting inside `.app-content`,
- icon-only buttons without `aria-label`,
- `window.confirm`-less delete handlers on `api.delete` calls.

### Display conventions (not lint-enforced)

Percentage formatting is governed by one project-wide rule — every percentage is
shown with two decimals — recorded in
[`docs/guidelines/number-format.md`](../guidelines/number-format.md). The count
of decimals comes from a named constant (`PCT_DECIMALS`) in the shared
formatting utility, never from an inline `toFixed(2)` at a call site. Design
lint does not check this yet; a reviewer does. Money, `$B` sizes, dates and
counts are outside that rule.
