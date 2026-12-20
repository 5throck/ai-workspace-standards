# Workspace artifacts scrollbar

- **Spec id**: `2026-12-21-workspace-artifacts-scrollbar-design`
- **Status**: implemented

Use the browser-standard thin scrollbar and theme text/surface tokens only for the workspace artifacts scroll region. Browsers without scrollbar styling retain native controls. Restore system colors and default width in forced-colors mode so operating-system accessibility preferences take precedence. Keep the hit target and scrolling behavior otherwise native.
