# Variables tab — manual accessibility checklist (WCAG 2.1 Level AA)

Target: **Team settings → Variables** tab in `web/index.html` (stage 5B, design
`2026-12-19-co-workspace-environment-variables-design.md` §5 / §10).

Run this checklist on every UI change that touches the Variables tab or its shared modal
helpers (`showModal`-adjacent `openTeamSettings` code). Automated static assertions live in
`tests/unit/co-workspace-variables-ui.test.ts`; an optional axe-core browser scan may be
run locally when `playwright`/`axe-core` are installed, but no new npm dependency is added.

## Keyboard and focus

- [ ] **Entry point:** Tab to the header **Team settings** button. It is reachable by
      keyboard, has a visible focus indicator (`--ts-focus`), and is hidden/disabled when no
      team is selected (`currentTenantId` empty).
- [ ] **Dialog open:** Activating the button opens the modal titled "Team settings". Focus
      moves into the dialog (the **Variables** tab), `role="dialog"`, `aria-modal="true"`,
      `aria-labelledby="tsTitle"` are present.
- [ ] **Tab order:** Tab through toolbar → search → kind → source → New variable →
      Import .env → file input → Export → Stop active turn → Refresh → table actions. No
      focus stops on hidden panels (editor/import/export/history when collapsed).
- [ ] **Focus trap:** With focus at the last focusable control in the dialog, Tab wraps to the
      first; Shift+Tab from the first wraps to the last. Focus never escapes behind the
      overlay.
- [ ] **Escape:** Escape closes the topmost open panel (Import, History, Export) first, and
      closes the dialog otherwise. Focus returns to the **Team settings** trigger on close.
- [ ] **Close controls:** The header close button (aria-label "Close team settings"), Export
      Close, Import Cancel and History Close are keyboard operable and return focus to a
      sensible trigger.

## Labels, roles and announcements

- [ ] Toolbar controls have visible labels bound with `for`/`id`: Search by name, Kind,
      Source, Import .env file (`accept=".env,text/plain"`).
- [ ] Variables table is semantic: `<caption>`, `<th scope="col">` for Name, Kind, Effective
      value, Source, Description, Last modified, Last injected, Actions.
- [ ] Row actions have accessible names that include the variable name (Copy name, Edit /
      Replace, History, Delete). Overrides toggle exposes `aria-expanded` and `aria-controls`.
- [ ] Status changes ("Saved …", "Deleted …", "Stopped the team's active turn." / "No active
      turn to stop.", rollback result, copy result, import completion) are announced via
      `role="status" aria-live="polite"`.
- [ ] Errors (save failure, 409 version conflict, import preview/confirm errors, rollback
      errors) are announced via `role="alert"`; messages never include submitted values.
- [ ] Classification feedback and short-secret warning use live regions; the "Sensitive"
      checkbox explains the recommendation ("name contains TOKEN", PEM, URL userinfo) and
      allows override.
- [ ] Secret wording is read in context when editing a secret: "This secret is available to
      the agent in every turn on this team. It cannot be viewed in the UI or API after
      saving."

## Secret and import safety

- [ ] Secret effective values render only as "set — write-only", never a value or
      value-derived dots/length.
- [ ] Edit/Replace never loads a secret value into the form; the value field starts empty and
      clears after save.
- [ ] Import preview renders Added / Changed / Unchanged / Replace / Rejected groups with
      names, line numbers and reason codes only; no submitted values are echoed.
- [ ] Confirm import sends `expectedVersions` for every non-rejected item and shows
      "row changed; preview again" on 409 without storing anything.
- [ ] Export shows plain values and `# NAME=<secret, not exported>` lines; secret values are
      never rendered or copied.
- [ ] History timeline is metadata only (time, actor, action, version, rollbackable) with no
      values; secrets show no rollback controls.
- [ ] All mutating requests send `x-requested-with: co-workspace`.

## Screen reader spot-check (VoiceOver / NVDA)

- [ ] Dialog title and tab label are announced when the dialog opens; tabpanel is reachable.
- [ ] Table caption and column headers are announced when navigating cells; badges read as
      text (Kind, Source) with readable context.
- [ ] Banners (isolation, attach plain-only, scrub status, variables disabled) are readable
      and not conveyed by colour alone. When personal rows/source are shown, the personal
      shared-files warning banner (`role="note"`) is announced and readable.
- [ ] Import preview group headings announce counts; rejected reason codes are read.
- [ ] Error/status messages are spoken without moving focus unexpectedly.

## Visual and contrast (WCAG 2.1 AA)

- [ ] Text and badge contrast meet 4.5:1 (normal text) and 3:1 (large text/UI components) in
      both dark and light themes (`[data-theme="light"]` overrides `--ts-*` variables).
- [ ] Focus indicators are visible on all interactive controls (2px `--ts-focus` outline with
      offset), not removed by `outline: none`.
- [ ] Colours are never the only signal: banners use text labels, status messages have
      words, markers include "Used in last turn".
- [ ] Zoom to 200% / narrow viewport (360px): toolbar wraps, table scrolls horizontally
      inside `.ts-table-wrap`, no content is clipped and controls remain operable.
- [ ] `prefers-reduced-motion` is respected (no new motion/animation introduced by the
      Variables tab).
