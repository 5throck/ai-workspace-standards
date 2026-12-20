# co-workspace login translation module authentication

- **Spec id**: `2026-12-20-co-workspace-login-i18n-design`
- **Status**: implemented

When API keys are enabled, the login page imports `/i18n.js` before a session exists. The login-required gate already exempts that path, but the earlier API-key gate rejects it. The module fails to load and neither the login nor signup handler is registered. Exempt only `GET /i18n.js` from the API-key gate: it is a static translation catalog without user or tenant data. Preserve authentication for other routes and methods. A regression test exercises both authentication gates with API keys and login required, and verifies that tenant and Atlas access remain denied without credentials.
