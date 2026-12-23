# Auth Audit Patterns: Origin Context, Refusal Auditing and Trusted Actor Attribution

Reusable patterns distilled from co-newbiz landing `ac95e94cc3` (PR #1317,
`fix(security): remediate web assessment dev findings`; learning ticket
T-20261223-002). Sources: `app/web-next/lib/auth-refusal-audit.ts`,
`db/migrations/0234_audit_origin_context.sql`,
`docs/designs/2026-12-21-auth-audit-findings-remediation-design.md`
(DEC-20261221-02).

## 1. Audit origin context (additive columns)

Give the append-only `audit_log` bounded origin columns instead of a free-form
metadata blob:

| Column | Value | Bound / sanitization |
|---|---|---|
| `ip` | trusted normalized client IP from `resolveClientIdentity(request).ip` | stored only when `node:net` `isIP()` accepts it, else NULL; never a caller-supplied forwarding header |
| `user_agent` | request `User-Agent` | C0/DEL/U+2028/U+2029 replaced with a space, trimmed, max 256 chars |
| `route` | `"<METHOD> <pathname>"` (query stripped) | sanitized, trimmed, max 256 chars |
| `detail` | fixed-enum sub-reason (`unknown_user`, `wrong_password`, `account_disabled`, `account_pending`, `lockout_threshold`) | sanitized, max 128 chars |
| `attempted_user_id` | sanitized claimed login user id for pre-auth events | sanitized, max 128 chars |

Add a partial index for forensics: `(attempted_user_id, created_at DESC) WHERE
attempted_user_id IS NOT NULL`. Do **not** add `outcome` (the `action` name
already encodes it) or `request_id` (no request-id propagation exists; a fresh
local id would defeat refusal dedupe). The migration stays purely additive and
reversible (drop index + columns).

Writer compatibility: probe `PRAGMA table_info(audit_log)` once per `Database`
connection (WeakMap cache); insert the full column set when present and fall
back to the legacy 5-column insert on pre-migration schemas so backups, CLIs and
stub-table tests keep working. Empty sanitized values become NULL.

## 2. Central auth-gate refusal auditing

Every 401/403 refusal of the central gate writes one bounded
`auth_denied.<code>` row (`unauthorized`, `insufficient_scope`, `csrf_rejected`,
`csrf_missing`, `csrf_token_mismatch`, `must_change_password`, `human_only`,
`admin_required`, `role_forbidden`, `role_required`).

- Propagate one request context (`ip`, `userAgent`, `route`, `method`, `path`,
  trusted `identityKey`) from `resolveClientIdentity` down through the gate;
  synthetic contexts without it skip auditing.
- **Bounded dedupe**: in-memory window keyed by
  `identityKey|actor|routePrefix|code` (anonymous rows omit `actor`),
  `routePrefix` = first two non-empty pathname segments, 60 s window, max 5,000
  keys (sweep expired, then evict oldest). Mark seen before the insert attempt
  so a failing audit write cannot cause a retry storm.
- Never let audit failure change the refusal response: catch and log one
  structured JSON line (`event: "auth_refusal_audit_failed"`), then return the
  original 401/403.
- Never write headers, cookies, bearer tokens, CSRF values or passwords into
  audit fields — only fixed enum codes/details and the bounded request context.
- Keep `data_access_log.ip` populated at route-owned call sites and membership /
  MNPI writers via an optional `ip` parameter; omit it (NULL) for library/CLI
  callers.

## 3. Pre-auth actor attribution (anti-spoofing)

An unauthenticated caller's chosen `userId` must never be stored as
`actor_user_id`. Use a fixed sentinel `ANONYMOUS_ACTOR = "(anonymous)"`:

| Event | `actor_user_id` | `target` | `attempted_user_id` | `detail` |
|---|---|---|---|---|
| `login_failed` (unknown user, wrong password, disabled, pending, lockout arm) | `(anonymous)` | sanitized attempted id | sanitized attempted id | fixed enum reason |
| `account_locked` | `(anonymous)` | sanitized attempted id | sanitized attempted id | `lockout_threshold` |
| `auth_denied.unauthorized` (pre-auth) | `(anonymous)` | request path | NULL | fixed enum |
| `login` (success) | verified account id | session id | NULL | NULL |

The attempted id is sanitized with the same bounded text helper before being
written to `target` / `attempted_user_id`. Verify the password before
disclosing account status: unknown-user logins still run a dummy PBKDF2
verification at the shared iteration cost (`PBKDF2_ITERATIONS` exported from
`scripts/lib/auth.ts`), and wrong-password responses are uniform for
disabled/pending accounts.

Update admin audit readers so the documented lookup
`?action=login_failed&actor=<id>` matches
`actor_user_id = ? OR attempted_user_id = ?`, and expose the origin columns
additively in the audit-log JSON without changing existing keys or UI columns.

## Verification checklist

- Migration: additive columns + index; rollback drops them; append-only
  triggers still present; pre-migration schema fallback inserts 5 columns.
- Refusal audit: each gate branch writes `auth_denied.<code>`; same
  identity/route-prefix/code repeats inside 60 s are deduped; a simulated audit
  write failure returns the original 401/403 and logs one error line.
- Actor attribution: failed login with an arbitrary `userId` stores
  `(anonymous)` as actor and the sanitized value only in
  `target`/`attempted_user_id`; success stores the verified user id.
- Origin: trusted-edge IP is stored; untrusted/direct requests store NULL IP
  (never `X-Forwarded-For`); control characters/newlines are stripped and caps
  hold.
