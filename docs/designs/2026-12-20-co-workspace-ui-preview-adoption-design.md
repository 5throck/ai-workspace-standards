# co-workspace preview visual adoption

- **Spec id**: `2026-12-20-co-workspace-ui-preview-adoption-design`
- **Status**: implemented
- **Source**: owner request to apply the approved UI preview to the running workspace.

The static preview uses a warm paper and green palette, a full-width header and a three-column layout. Adopt those visual elements in the existing modular workspace, retaining its real authorization, teams, chat, artifact and account components. Reuse the existing accessible team-switcher module with the current user's authorized teams and server-scoped search; do not copy the preview's simulated identities or data. The two existing panel toggles and theme and language controls remain functional. At narrow widths the shell stacks without horizontal overflow; hidden panels retain their placement when restored. The legacy route remains available for rollback.

Verify signed-in and signed-out routing, login module loading, team search and keyboard operation, panel toggles, responsive layout and existing chat and artifact contracts. The initial deployment may layer the two UI files on the running gateway image, which already includes the login fix from PR 2675. The full source remains reviewable in this branch and must be merged before a later full rebuild.

## Appearance controls

Add a keyboard-accessible appearance disclosure with system, light and dark themes, four fixed font stacks and four text sizes. Persist only these non-sensitive preferences in the existing namespaced store. Validate stored values against fixed allowlists before applying CSS; escape closes the disclosure and restores focus. Default system theme tracks OS changes. Font and text-size reset does not change the theme. Preserve preferences across reload and keep the workspace usable at 140% text size and 320px viewport width.

### Sidebar sizing and dark palette

The modular shell uses the preview's blue-gray dark palette. Desktop sidebars expose vertical separators that support pointer dragging and arrow keys. Widths are bounded to 180–480 pixels and at most 40% of the viewport when changed, and are stored in local preferences. On narrow screens the separators are hidden and the existing stacked layout remains in effect. The separators expose their orientation, label and current value to assistive technology.

Long team and artifact names truncate within their allocated flex space rather than overlapping adjacent controls. The complete name remains in the title attribute and accessible text. Metadata and delete controls remain visible at narrow panel widths.
