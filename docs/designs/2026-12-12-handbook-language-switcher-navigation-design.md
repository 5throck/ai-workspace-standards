# Handbook Language Switcher Navigation Safety

- **Spec ID**: 2026-12-12-handbook-language-switcher-navigation-design
- **Date**: 2026-12-12
- **Status**: implemented
- **Scope**: common handbook language switcher and its regression tests

## Problem and decision

Code scanning alerts 102 and 103 identify navigation from language values derived from the DOM. A pathname beginning with `//` can also be interpreted as a different host when used as a relative navigation target.

Accept only the supported language codes. Map each accepted code to a fixed filename suffix; reject other values before storing a preference or navigating. Build the destination from the current URL and assign its pathname, keeping its origin. Clear the query and fragment as before. Preserve `file:` URL support.

Constructing a relative URL directly is shorter, but it can interpret a double-slash pathname as an authority. Assigning the pathname on the current URL avoids that ambiguity and preserves the existing filename convention.

## Files and acceptance criteria

| File | Change |
|---|---|
| `templates/common/skills/handbook/assets/js/lang-switcher.js` | Validate language codes and construct a same-origin destination. |
| `tests/unit/handbook-lang-switcher.test.ts` | Exercise navigation and untrusted values. |

- Supported languages navigate to the expected localized filename.
- Invalid option and stored values do not cause unsafe navigation.
- A pathname beginning with `//` cannot change the host.
- Local `file:` URLs continue to navigate correctly.
- Query and fragment clearing remains consistent with existing behavior.
- GitHub CodeQL reanalysis confirms whether both alerts are resolved.

## Platform Impact

| Platform | Impact |
|---|---|
| Claude Code | No platform instructions change. The handbook asset is shared. |
| Antigravity | No platform instructions change. The handbook asset is shared. |
| templates/common | The canonical handbook asset and its tests change. Projects receive the asset through the normal upgrade path. |

The change uses browser URL APIs on Windows and Unix systems. It adds no shell-specific behavior.
