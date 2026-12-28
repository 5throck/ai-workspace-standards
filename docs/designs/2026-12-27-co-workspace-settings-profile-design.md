# co-workspace settings and profile usability design

- **Date** 2026-12-27
- **Status** Proposed
- **Related** [Usability acceptance](2026-12-27-co-workspace-usability-acceptance-design.md) and [visual usability](2026-12-27-co-workspace-visual-usability-design.md)

Help users find their identity and understand where a setting applies before they change it.

## Findings and proposed grouping

The account card opens settings from a pencil icon. The dialog combines password, email, voice, and sessions. Several input names come from placeholders. A successful password update displays a message while the fields remain populated. The workspace header separately exposes theme, appearance, and language. Voice follows the browser preference used by the composer.

| Scope | Content and entry point |
| --- | --- |
| Account | Provide a visible **Account settings** action beside the signed-in identity. Start with Profile, then group email and password under Sign-in and security. Group session controls under Sessions. |
| This browser | Group interface language, theme, typography, and voice under **Browser preferences**. Keep the existing composer voice control synchronized. State where changes persist. |
| Current team | Include the selected team's settings in the Current team panel. Show the team name and explain when a change applies to other members. Use existing team permissions. |

Show the display name, sign-in identifier, and any email state the current account response already returns. Present unavailable or read-only fields as text with a clear label. Offer editing only where the service supports it. Keep workspace affiliation separate from personal identity.

References — [account dialog](../../services/co-workspace/web/ws/account.js), [workspace header](../../services/co-workspace/web/ws/shell.js), [session routes](../../services/co-workspace/src/routes/auth.ts).

## Direct scope navigation

A 2026-12-28 synthetic Chromium run on the scope-grouped candidate started at the top of workspace home with a selected personal team owned by the signed-in user and focus cleared. At both 375 × 667 and 1280 × 800 CSS pixels, two Tabs and Enter opened settings and the account facts were fully visible. The browser and team headings were below the fold at both sizes. Reaching the language, theme, and team retention controls took 12, 13, and 17 total key presses respectively, including opening settings. The source is the candidate benchmark artifact `evidence/settings-navigation.qa.log` in the local `cw-bench-v1-candidate` bundle.

Show three scope tabs directly beneath the settings title. Open on **Account** with profile facts at the top. Keep **This browser** and **Current team** visible in the same tab strip, even when account forms scroll. Display one panel at a time. Keep the dialog header and Close visible while the panel scrolls. Let labels wrap within their buttons at narrow widths and larger text sizes. Keep interface language and theme first in This browser. In Current team, show the selected team's name and retention state before the first editable control.

### Accessibility

- Target WCAG 2.1 AA. Use a labeled tablist with tab buttons and associated tabpanels. Expose the selected state and keep only the selected tab in the normal Tab order. Hide inactive panels from the accessibility tree and keyboard navigation.
- Focus the Account tab on open. Left and Right focus and activate the adjacent tab, wrapping at the ends. Home and End focus and activate the first and last tabs. Enter, Space, and pointer activation select the focused or clicked tab. Load the panels locally so arrow navigation responds immediately.
- Keep focus on the selected tab when changing scopes. Reset the panel scroll position when a scope becomes active. Tab moves to the first control in the active panel. When a panel contains only explanatory text, make the panel itself keyboard-focusable. Keep the existing modal focus trap, visible focus indicator, Escape behavior, and focus return to Account settings.
- Use the existing English, Korean, Japanese, and Spanish translations for scope names where available. Translate the tablist accessible name in all four locales. Keep the active tab and keyboard focus when the interface language changes. Match the visual and accessible names.
- Keep account forms and their action feedback within Account. Switching tabs keeps unfinished form state while the dialog remains open. Existing success and close cleanup still applies. An action that settles in an inactive panel updates its own feedback without moving focus away from the scope the user is viewing.

### Scope and persistence

Use existing browser preference storage for language, appearance, and voice. Keep the composer synchronized with the voice setting. Reopening settings starts on Account. Scope selection lasts only for the open dialog and changes neither the active team nor any stored setting.

Show team settings for the selected team alone. When no team is selected, show a brief explanation in Current team. Preserve the existing retention policy. A team owner or a password-set administrator can save an eligible team's setting. Other members see the effective state and read-only explanation. Keep server authorization and shared-team attestation checks, as well as the pending, saved, and failed feedback. A request for one team must never update another team's visible settings.

### Preview verification and keyboard targets

Replay the same synthetic starting state with an authorized shared-team owner in Chromium. Count key presses from the blurred home screen until each target first receives focus. Reopen from this starting state for each target. Use ordinary keyboard events and keep each target fully visible when focused.

| Target | Baseline total keys | Maximum total keys | Expected sequence |
| --- | ---: | ---: | --- |
| Interface language | 12 | 5 | Tab, Tab, Enter, Right, Tab |
| Theme | 13 | 6 | Tab, Tab, Enter, Right, Tab, Tab |
| Question retention | 17 | 5 | Tab, Tab, Enter, End, Tab |

Independent Chromium verification measured 5, 6, and 5 keys for language, theme, and question retention, respectively, at both widths and both text sizes; the settings regression suite also passed. Run at 375 × 667 and 1280 × 800 CSS pixels with default and 140% workspace text size. At each size, verify that the Account profile facts and all three scope labels are visible immediately, without scrolling or horizontal overflow. Verify selection by pointer and keyboard, the tab stop in read-only Current team, and focus return after Escape or Close. Check layout and translated names in all four locales. Run the existing account, browser-context persistence, locale change, and team privilege checks through the tabs. Verify that the locale, theme, and retention state survive reload at their respective scopes. Record before-and-after key counts and capture the rendered dialog at both breakpoints with synthetic profile and team data.

## Form and session behavior

- Give every field a visible label that remains when it contains text. Associate guidance and errors with the appropriate field. Keep password inputs masked and use appropriate browser autofill semantics.
- Give each change its own action and in-progress, saved, or failed feedback. Prevent repeat submissions while the request is pending. Announce the settled result and preserve the user's place. Clear credential inputs after a successful change and on leaving the dialog. Verify current backend behavior before writing session-effect copy for password changes.
- Explain that requesting an email verification key leaves the email change pending. After confirmation, refresh the displayed email state from the service. Clear the verification key after success or close. Show an error without claiming a change took effect when it failed.
- Label the current session and distinguish it from other sessions. Explain that signing out other sessions keeps the current one. Confirm before signing out everywhere and explain that it includes this browser. Verify each action with the actual session state.
- Use existing semantic controls, text and surface tokens, and focus treatments. Keep the dialog scrollable at narrow widths. Move focus into the dialog on open, keep keyboard navigation inside it, and return focus to the opener on close. Route focus to a relevant field on validation failure.

## Synthetic acceptance

Run against a disposable local gateway with a fake mail outbox, test accounts, and two browser contexts. Keep credentials, verification keys, and session identifiers out of screenshots and logs.

1. Start on the workspace home. Find the visible account entry, identify the signed-in account, and explain the scope of account, browser, and team controls.
2. Change theme and the voice preference. Confirm both survive reload in the same browser, the composer reflects voice, and the second browser keeps its settings. Check that a team setting is visible only to the appropriate role.
3. Submit an invalid password change, then complete a valid one with test credentials. Verify associated field feedback, visible labels, one submitted request, and cleared password inputs on success and reopen. Use local mail to complete a synthetic email verification and check pending, error, and confirmed states.
4. With two signed-in sessions, revoke the other session and verify the current session still works. Set up the second session again, confirm sign-out everywhere, and verify both sessions now require sign-in.
5. Render in English and Korean at 375 and 1280 CSS pixels, including the 140% text setting. Open, submit, resolve an error, and close using keyboard only. At mobile width verify reachable controls, readable labels, and visible feedback. Capture synthetic evidence for both widths. Target WCAG 2.1 AA.

## Platform impact

The assessment covers the gateway's account and preferences UI. Claude Code and Antigravity keep their runtime contracts and instructions. No common-template propagation is required.
