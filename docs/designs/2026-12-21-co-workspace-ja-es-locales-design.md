# Co-workspace Japanese and Spanish UI locales

- **Status:** implemented
- **Date:** 2026-12-21
- **Scope:** Full Japanese (`ja`) and Spanish (`es`) translations of the co-workspace web UI, from the language setting to every screen string.
- **Related:** [co-workspace login i18n](2026-12-20-co-workspace-login-i18n-design.md), `services/co-workspace/web/i18n.js`, `tests/unit/co-workspace-i18n.test.ts`, `tests/unit/co-workspace-atlas-browser.test.ts`

## Summary

The web UI shipped `en` (source) and `ko` (Korean) catalogs with full key parity. This change adds Japanese and Spanish catalogs, ships both locales in the language picker and browser-language detection, and extends the parity/coverage gates so every screen key must resolve in all four locales.

## Design

- **Locales.** `LOCALES` gains `{ code: "ja", label: "日本語", dir: "ltr" }` and `{ code: "es", label: "Español", dir: "ltr" }`; `HTML_LANG_TAGS` maps both codes to their BCP 47 tags. `normalizeLocale` / `detectLocale` resolve `ja-JP`, `es-MX`, `es_ES` and other region variants to their primary subtag, and stored preferences (`gw-locale`) persist as before.
- **Catalogs.** `CATALOGS.ja` and `CATALOGS.es` carry a translation for every one of the 360 `en` keys (workspace, teams, switcher, appearance, login, Atlas, admin console and error codes). Placeholders (`{name}`, `{count}`, …) match the `en` placeholder set exactly; catalog values stay plain text (only the allowlisted `workspace.projectLine` template carries `<b>`).
- **Settings to screens.** The picker is populated from `LOCALES` through `fillLanguageSelect` on the login page, legacy workspace, admin console and the modular `/app` shell, so both locales appear in every settings surface and switch live without a reload.
- **Verification.**
  - `tests/unit/co-workspace-i18n.test.ts`: full key parity for `en`/`ko`/`ja`/`es`, placeholder parity, no HTML/script in values, shared-token ratio, `LOCALES`/`HTML_LANG_TAGS` shape, picker options and `setDocumentLocale` for `ja`/`es`, locale resolution and storage round-trips, and every `data-i18n*` attribute / literal `tr()` key / admin error code resolving in all four catalogs.
  - `tests/unit/co-workspace-atlas-browser.test.ts`: browser flow selects Japanese and Spanish from the picker, checks transliterated login and workspace screens (heading, labels, composer placeholder, send button, new-team/sessions strings), `html lang`, and persistence across reload.

## Platform impact

| Platform | Impact | Files |
|---|---|---|
| Claude Code / Antigravity / Codex | None. No agent, skill, command or hook changes | none |
| `templates/common` | None. `services/co-workspace` is L0-only and never propagated to templates | none |
