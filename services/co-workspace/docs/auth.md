# Authentication and Google SSO - co-workspace

**Audience**: operator and developer. **Scope**: one page that describes how a caller is
authenticated, what Google SSO requires, how accounts link, and how each failure is
reported. The authoritative code is `src/auth.ts`, `src/routes/auth.ts`,
`src/google-sso.ts`, `src/users.ts`, and the gates in `src/server.ts` and `src/access.ts`.

---

## 1. Surfaces and gates

| Caller | Credential | Gate |
|---|---|---|
| Browser user | `gw_session` cookie | session resolved per request; login gate demands one when `CO_WORKSPACE_LOGIN_REQUIRED=true` |
| API client | Bearer key, `x-api-key`, or `x-goog-api-key` | constant-time compare over SHA-256 of the presented value |
| Both | either satisfies the gate | a valid key satisfies the login gate without a session (ADR-0092 Addendum 15) |

Exempt routes: `GET /`, `GET /health`, `GET /login`, `GET /app-helpers.js`, `GET /admin`,
`GET /admin.js`. `/health` and `/login` stay reachable keyless and sessionless so a fresh
browser can sign in and the container healthcheck can probe.

`POST /auth/*` is always reachable. The credential and mail routes carry their own rate
limits: signup and login per client IP, login also per login ID.

CSRF: any non-GET request that does not present a valid API key must carry
`x-requested-with: co-workspace` when `CO_WORKSPACE_CSRF_REQUIRED=true` (the compose
default). The web app adds it; a script must add it explicitly. A missing header answers
`403 missing x-requested-with header (CSRF guard)`.

---

## 2. Local accounts

- Signup collects a login ID, an email address, and a password. The account is created
  pending and becomes usable only after the verification key is entered
  (`POST /auth/verify`).
- The raw email lives only in the pending row. The account keeps a SHA-256 `email_hash`
  for duplicate detection and never the address.
- Passwords are hashed with `Bun.password` (argon2id).
- Sign-in is login ID plus password. An unverified account cannot sign in.
- Sign-in failures are audited (`login.failed`); success is audited (`login.success`).
- Rate limits: per client IP for signup and login, plus per login ID for login. Behind
  Docker bridge NAT every client shares one IP, so the per-IP limit is effectively global
  unless a reverse proxy is trusted (`CO_WORKSPACE_TRUST_PROXY=true`).
- Password change (self-service) requires the current password and invalidates the other
  sessions. A passwordless account (SSO or admin bootstrap) sets its first password through
  `PATCH /auth/me` without a current-password check.
- Admin-issued one-time password: 15-minute expiry, purges the target's sessions, and
  forces a change at first sign-in. Completing the change keeps the session that performed
  it and invalidates the rest.

### Sessions

| Property | Value |
|---|---|
| Cookie | `gw_session` |
| Flags | `HttpOnly; Path=/; SameSite=Lax`, `Secure` per `CO_WORKSPACE_COOKIE_SECURE` (`auto` = on for HTTPS, or behind a trusted proxy with `X-Forwarded-Proto: https`) |
| Stored form | SHA-256 hash of a 32-byte random token |
| Absolute lifetime | `CO_WORKSPACE_SESSION_TTL_HOURS`, default 24 h |
| Idle timeout | `CO_WORKSPACE_SESSION_IDLE_HOURS`, default 4 h; activity slides it, never past the absolute cap |
| Revocation | `POST /auth/logout`, `/auth/sessions/revoke-others`, `/auth/sessions/revoke-all`, admin password reset |

An expired or revoked token is deleted when presented. There is no signing secret: the
token is opaque and the store holds only its hash.

---

## 3. API keys

Sources:

- `CO_WORKSPACE_API_KEYS`: a process-immutable list.
- `CO_WORKSPACE_API_KEYS_FILE` (compose: `/seed/.env.keys`): re-read by `POST /admin/reload`.

Key-file entry grammar:

```
key:label
key:label,expires,spoke-id
```

- `label` becomes the trusted principal for that key.
- `expires` is an ISO timestamp. An expired key, or one whose expiry cannot be parsed,
  answers 401 (fail closed).
- `spoke-id` scopes the key to one spoke and becomes the principal for attached-team
  ownership. The gateway derives identity from the verified key; a client-asserted identity
  is ignored.

A key's label shares the principal namespace with login IDs. A signup may not claim a
reserved word, an account-id-shaped string, or a configured key label.

Reload refuses a request that would empty the pool while auth is on.

---

## 4. Admin

- The `admin` role is granted by `CO_WORKSPACE_ADMIN_EMAIL` at startup (bootstrap, idempotent)
  or by `POST /admin/users/bulk` with `action: "set-role"` (which requires password
  re-confirmation).
- An admin who has not set a password (bootstrap or SSO-only) can sign in but cannot use an
  admin action until a password is set. This prevents an SSO identity from taking over
  admin-wide surfaces without a second credential.
- Destructive admin operations and credential changes require the password again, in the
  `x-admin-password` header. Attempts share the login limiter budget, so a stolen session
  cannot brute-force the password.

---

## 5. Google SSO contract

### 5.1 Configuration

All three variables must be set; otherwise the routes answer 501 and `/health` reports
`googleSso: false`:

| Variable | Meaning |
|---|---|
| `GOOGLE_CLIENT_ID` | OAuth client id |
| `GOOGLE_CLIENT_SECRET` | OAuth client secret |
| `GOOGLE_REDIRECT_URI` | the public callback URL, exactly as registered, for example `https://gw.example.com/auth/google/callback` |

Scopes requested: `openid email profile`. Prompt: `select_account`.

### 5.2 Flow

1. `GET /auth/google/login`
   - generates `state` (16 random bytes, hex);
   - generates a PKCE verifier (32 random bytes, base64url) and its S256 challenge;
   - redirects to `https://accounts.google.com/o/oauth2/v2/auth` with `client_id`,
     `redirect_uri`, `response_type=code`, the three scopes, `state`,
     `code_challenge`, `code_challenge_method=S256`, `prompt=select_account`;
   - sets two HttpOnly `SameSite=Lax` cookies, `gw_oauth_state` and `gw_oauth_verifier`,
     with `Max-Age=600`.
2. `GET /auth/google/callback`
   - requires `code`, a returned `state`, the `gw_oauth_state` cookie, the
     `gw_oauth_verifier` cookie, and a constant-time match between the returned state and
     the cookie;
   - exchanges the code at the Google token endpoint with the PKCE verifier;
   - fetches the user profile from the OpenID userinfo endpoint;
   - requires `email_verified`;
   - resolves or creates the account (5.3), checks it is not disabled, issues a session,
     and redirects to `/`;
   - clears both OAuth cookies.

### 5.3 Account resolution and linking

| Situation | Result |
|---|---|
| `google_sub` already linked | sign in to that account |
| No `google_sub` match, but an account with the same email hash exists and has no Google link, and its email was verified | link the Google identity to that account, sign in |
| Same email, account already linked to a different `google_sub` | `409 account is linked to a different Google identity` |
| Same email, account not yet verified | `409 an unverified account uses this email - sign in with your ID and password to link Google` |
| No account | create one: principal derived from the email local part (lowercased, non-alphanumerics replaced with `-`), no password, `google_sub` set |
| Derived principal collides with a reserved login id, an account-id shape, or a configured key label | `409 this Google account cannot create an account - contact an administrator` |
| Account disabled | `403 account_disabled` |

Linking by verified email is deliberate: it lets an existing password account attach SSO
without a second account, and it never binds an identity to an unverified address.

### 5.4 Failure modes

| Symptom | Status | Cause and action |
|---|---|---|
| `Google SSO not configured ...` | 501 | one of the three env vars is missing; set all three and recreate the container |
| `invalid OAuth state` | 400 | state cookie missing, expired (10 min), or mismatched; the user retried on a different browser, blocked cookies, or the callback URL does not match the registered redirect URI |
| `Google email not verified` | 401 | the Google identity's email is unverified; use a verified Google account |
| `account is linked to a different Google identity` | 409 | the account is already bound to another Google `sub`; resolve with the account owner |
| `an unverified account uses this email ...` | 409 | finish the local verification first, then link from a signed-in session |
| `account_disabled` | 403 | an admin suspended the account |
| `internal error` with a 500 log line | 500 | the token exchange or userinfo call failed (network, wrong secret, revoked client). The server logs the real error; the client sees a generic body |
| Button missing on `/login` | - | `googleSso` is false in `/health`; configure SSO |

The SSO path is not yet verified end to end against a real Google client (see the
operator runbook's known limitations). Treat the first live configuration as a test.

---

## 6. What does not exist

- No multi-factor authentication.
- No SMTP. Verification mail is written to `<data>/mail-outbox/`; an operator or admin must
  relay the key or link.
- No email-based password reset. Recovery is an admin one-time password or Google SSO.
- No self-service account deletion.
- No OAuth providers other than Google.
- No session signing key to rotate; revoke sessions instead.
