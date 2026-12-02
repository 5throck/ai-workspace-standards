# security.md

Security policy for tracked project content and data sanitization.

> For project context, architecture, and agent instructions, see [context.md](context.md).
> For private vulnerability disclosure, see the repository-root `SECURITY.md`.

---

## Tracked Configuration and Credentials

Never commit `.env`, browser-cookie exports, local-only agent or MCP configuration,
or any configuration that contains a credential. Secret-free, project-owned
configuration may be tracked when the project needs it; for example, a reviewed
`.mcp.json` seed and `*.sample` files are allowed when they contain no credentials.

Load credentials at runtime from environment variables, a managed secret store, or
the operating-system keychain. Commit an `.env.sample` only when it documents
required variable names without values. Keep actual values in ignored local files or
the approved secret-management system.

---

## Sanitize Policy for Tracked Docs, Tests, and Examples

Use generic wording in public tracked content. Do not include any of these classes:

- A real client, customer, counterparty, or unique identifier such as a private
  domain, hostname, or account identifier.
- Credential material: a token, key, password, hash, cookie, or other secret value.
- Details that would make an unfixed weakness exploitable, such as a proof of concept,
  payload, raw scanner output, or an exploitable path.
- Uncontained incident specifics, including what was exposed, where, when, or for how
  long.
- Personal data.

Use neutral placeholders such as `client A`, `dev.example.local`, and `TEST_USER`.
Keep operational scratch, debugging transcripts, and material with real identifiers
under an ignored path. Redact it before referring to it from a tracked file.

---

## Dependency Overrides

The project manifest may set security floors for shared dependencies. Keep the
following generic floors unless a reviewed project decision changes them:

- `hono`: `>=4.12.25`
- `esbuild`: `>=0.28.1`

Record the current floor in `package.json` and review an override when its upstream
package or the project's compatibility requirements change. Do not duplicate
advisory-specific rationale in variant documentation.

---

## Pre-Commit Scan

Before every commit, review staged files for sensitive content. The workspace
`.githooks/pre-commit` hook scans for `.env` files and runs gitleaks when available.

If a stranger reading a tracked file could identify a private system, person, or
customer, or could bypass an authentication control, redact the material and keep the
unredacted record out of the repository.

## Tickets, upstream requests and incident reports

Tickets, upstream requests, pull requests and commits carry generic wording or an opaque `PRIV-` pointer only; never client identity, credentials, unfixed vulnerability detail or incident specifics. Report SEV1/SEV2 findings to the user directly and keep the detail in a private record outside the repository.

See the ADR-0110 subsection in `docs/context.md` for the full rule.
