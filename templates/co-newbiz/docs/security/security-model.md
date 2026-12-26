---
lang: en
counterpart: security-model_ko.md
---

# Security Model — co-newbiz

**Owner**: security-engineer (with legal-counsel, compliance-officer)
**Design of record**: design v1.0 §4-9-1 (task 4.5), ADR-0038/0039/0040/0012
**Status**: Stage 5 — controls implemented (Waves 5.5-5.7) and re-walked against the trust-boundary diagram below (Wave 5.9, first quarterly threat-model refresh per `docs/security/security-baseline.md` §1). No new trust boundary was introduced since the diagram was drafted (Stage 4): the REST API layer (Wave 5.6A), web SPA (Wave 5.6B), and MCP server (Wave 5.7A) all converge on the repository layer exactly as diagrammed. §9 below records the re-walk's evidence per control.

## 1. Trust Boundaries

```
[AI Client (Claude/Antigravity/Codex)] --stdio--> [MCP server] --REST--> [API layer] --repo layer--> [DB]
[Web Browser] --HTTPS--> [API layer] --repo layer--> [DB]
[CLI] --direct or REST--> [API layer / DB via repo layer]
```

**Single enforcement point**: every path above converges on the repository layer (`db/repositories/*.ts`) for project-membership filtering (FR-SEC-03). No trust boundary above that point is permitted to carry its own, separate authorization logic that could drift from the repository layer's.

## 2. STRIDE Threat Matrix

| Threat | Vector | Control |
|---|---|---|
| **Spoofing** | Stolen session cookie / API token | Hashed token storage, `httpOnly`+`secure`+`SameSite=Lax` cookies, session revocation on password reset (FR-SEC-09) |
| **Spoofing** | Agent service account impersonation | No agent service account exists at all — agents inherit the calling user's session (design non-negotiable boundary #1, FR-SEC-08) |
| **Tampering** | Direct DB write bypassing the repository layer | All access through `db/repositories/*.ts`; code review + static scan for a bypass query path (FR-SEC-03) |
| **Tampering** | Audit log deletion or out-of-band row rewrite | Append-only `audit_log`, no DELETE grant at any DB role, including admin (FR-SEC-07, ADR-0012), plus the tamper-evident hash chain (migration 0235, ADR-0240; optional HMAC-SHA256) verified by the read-only `verify-audit-chain.ts`; suffix truncation (deleting rows and rewriting the head consistently) is detectable only against an off-host anchored head digest |
| **Repudiation** | A user denies performing a sensitive action | `data_access_log` on read access to sensitive tables (not just writes); `audit_log` on every write |
| **Information Disclosure** | Non-member enumerates/discovers a project's existence | Deny-by-default membership; a non-member gets 404, not 403, so existence itself isn't leaked (FR-SEC-01) |
| **Information Disclosure** | `admin` role used to view deal data without membership | Two-axis model (role × membership) — admin grants system administration only (FR-SEC-02) |
| **Information Disclosure** | Individual compensation data exposure | No individual-level rows in `comp_benchmark`; `executive_ref` is a role-based key, never a real name (FR-SEC-05, FR-MA-06) |
| **Information Disclosure** | MNPI project data reaching an unauthorized AI client | `mnpi_flag` excludes the project from default MCP responses; explicit scoped-token override is itself audited (FR-SEC-06) |
| **Information Disclosure** | API key value exposed via the admin console | Console shows presence + last-success timestamp only — no field capable of rendering the key value exists in the UI (design §4-9) |
| **Information Disclosure** | Wall-group-excluded user accesses a project via an indirect path (e.g. a report link) | `wall_group` exclusion enforced at the same repository layer as membership, not just at the primary project endpoint (FR-SEC-04) |
| **Denial of Service** | Uncontrolled outbound fetch loop | `ensure_fresh()`'s cache-first design + `safeFetch()` SSRF guard on every outbound call (FR-DATA-05/06) |
| **Denial of Service** | Unbounded MCP write-tool calls | Per-token rate limiting on ✱-marked tools, tighter than read-tool limits (`docs/architecture/mcp-integration.md` §5) |
| **Elevation of Privilege** | Waiver approval role confusion | Approval-role table fixed per layer (regulation=Group IC, procedure=process-governance-manager, checklist item=domain lead) — not configurable by a lower-privileged actor (`docs/governance/governance-operations.md` §2) |
| **Elevation of Privilege** | MCP tool scope creep | OpenAPI SSOT drift check (`docs/architecture/mcp-integration.md` §6) — a tool exposed without a matching REST endpoint is a CI failure |

## 3. Data Classification and Handling

| Sensitivity | Examples | Controls |
|---|---|---|
| Restricted (MNPI) | `mnpi_flag=true` project data | `insider_list`, full access logging, MCP default-exclusion, notification banner on access |
| Confidential | Executive compensation, individual employee pay | Aggregate-only storage where possible, role-based substitute keys, elevated-role API access requirement |
| Internal | Deal financials, DD findings, non-MNPI project data | Project-membership gating |
| Public (within workspace) | Glossary, interpretation registry | No project scoping needed |

## 4. Authentication and Session Security

- PBKDF2-HMAC-SHA256, 210,000 iterations, 16-byte salt, 32-byte key (OWASP 2023) — reused from `scripts/lib/auth.ts` (ADR-0009).
- Plaintext password never logged, including in error messages or audit-log payloads.
- Password reset: admin sets temporary password — `must_change_password=1` + revoke existing sessions — user forced through full-screen change flow before any other action — new password checked against `password_history`.
- Account lockout after N failed attempts: the 30-minute cooldown window is audited, but a correct password still authenticates and every failure returns a uniform `invalid_credentials` (T-20261208-006 class 2) — an unauthenticated party cannot lock a known account out of service and cannot learn the lock state or unlock time. Sessions stored server-side (DB), allowing forced termination.
- Rate-limit and lockout identity: Cloudflare-authored `CF-Connecting-IP`, honoured only when `CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare` **and** the request carries the edge-injected `X-Co-Newbiz-Edge` secret matching `CO_NEWBIZ_EDGE_SECRET` (timing-safe); otherwise one shared fail-closed bucket — X-Forwarded-For is never trusted (T-20261208-006 class 1, T-20261208-007 item 1; deployment precondition in `docs/runbooks/deployment.md` §8).
- Auth-event audit origin and anonymous sentinel (migration 0234, design `2026-12-21-auth-audit-findings-remediation-design`): auth-event `audit_log` rows carry trusted origin metadata (`ip` from the trusted edge identity only, `user_agent`, `route`, bounded `detail`, sanitized `attempted_user_id`). Pre-authentication failures (`login_failed` / `account_locked` / `auth_denied.unauthorized`) use the fixed `(anonymous)` actor sentinel; the caller-chosen user id is recorded only as sanitized data in `target` / `attempted_user_id`, never as `actor_user_id`. Central gate refusals (scope, CSRF, must-change-password, human-only, admin and business-role checks) are audited as `auth_denied.<code>` rows, deduped per trusted identity bucket + route prefix + code within a 60 s window; no header, cookie, bearer token or password is ever recorded. Route-local authorization refusals (role, session, agent-boundary, insider, grant, lead and membership checks) add `auth_denied.<code>` rows through the same dedupe/failure path while keeping their external responses byte-identical.
- Tamper-evident `audit_log` hash chain (migration 0235, ADR-0240, design `2026-12-22-audit-followups-design` §4): append-only triggers remain the base control; every row written through `appendAudit` after migration 0235 is linked to the previous row's full `row_hash` (`sha256:<hex>` by default, or `hmac-sha256:<keyId>:<hex>` when `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY` / `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS` is configured) and the singleton `audit_log_chain_head` advances in the same serialized transaction/savepoint. Pre-0235 rows stay NULL and are honestly reported as the unverifiable legacy prefix (`legacy_prefix_rows`), never rewritten. HMAC configuration falls back to unkeyed SHA-256 with a one-time warning only when no key is set at all; malformed/partial config fails closed and key rotation keeps old ids in the key map so old rows remain verifiable. The read-only `verify-audit-chain.ts` detects row tampering, sequence gaps, linkage breaks, head mismatches and legacy-prefix count changes (exit 1) and reports schema/key configuration errors (exit 2); an unkeyed chain is tamper-evident against naive edits, and production should provision HMAC and run with `--require-hmac`. Limitation: an attacker with database-file write access can delete a chain suffix and rewrite `audit_log_chain_head` consistently — suffix truncation is detectable only against an externally anchored head digest, so operators should periodically capture `verify-audit-chain.ts --json` `head_seq`/`head_hash` off-host.
- Malformed percent-encodings on dynamic paths are rejected by `app/web-next/proxy.ts` with a 400 before route matching decodes `params`; the proxy also puts the security-header baseline on every response, including error responses (T-20261208-007 items 2–3).
- Public edge and browser controls (design `2026-12-18-web-assessment-residual-remediation-design`):
  - `/_next/image*` is blocked at the proxy with a 404 JSON envelope (prefix match covers `/_next/imageX`, subpaths and encoded variants); `images.unoptimized: true` makes Next's own optimizer handler return 404 before optimization (FIND-0031). No `next/image` usage exists.
  - Public OAuth/well-known endpoints (`/api/oauth/register`, `/api/oauth/token`, `/api/oauth/revoke`, `/.well-known/*`) use an explicit CORS origin allowlist (`CO_NEWBIZ_PUBLIC_ORIGIN` plus `CO_NEWBIZ_MCP_ALLOWED_ORIGINS`): an allowed request `Origin` is echoed in normalized form, every response carries `Vary: Origin`, and `Access-Control-Allow-Origin: *` and `Access-Control-Allow-Credentials` are never emitted; non-browser clients (no `Origin`) are unaffected (FIND-0032).
  - All non-API page/RSC `GET`/`HEAD` requests are rate-limited at the proxy by two sliding windows per trusted client identity (`resolveClientIdentity`, fail-closed shared bucket when edge trust is missing): 120 requests per 10 s and 1200 requests per 60 s; over either limit returns 429 with `Retry-After` and `Cache-Control: no-store`. Request headers are not inspected (`RSC`/`Next-Router-Prefetch` are stripped before the proxy and spoofed headers cannot bypass); static assets, `favicon.ico`, `/_next/image*` and `/api/health` are skipped (FIND-0015 SSR limb).
- Request-receive and client-version controls (design `2026-12-19-web-assessment-final-residuals-design`):
  - A process-wide `node:http` preload bounds the request-receive phase with `CO_NEWBIZ_REQUEST_TIMEOUT_MS` (default 15000 ms) and `CO_NEWBIZ_HEADERS_TIMEOUT_MS` (default 10000 ms); its `request`-event timer is cleared only when the request body receive phase completes (not on response finish), so a stalled upload gets 408 JSON + `Connection: close` + socket teardown while long streaming responses are not cut (FIND-0015 stalled-upload limb).
  - Client chunks scrub exact Next/React framework versions to `0.0.0` via a Turbopack loader (symbol keys consistent; larger numeric literals preserved). Dev source maps may still contain original versions in `sourcesContent` (dev-only residual); the `/.well-known` issuer hostname remains a spec-required accepted residual (FIND-0018).
- Human-session rule (ADR-0241): a route that records a human decision or approval (list: `app/web-next/lib/human-only-routes.ts`) and every `DELETE` answer `403 human_only` to any bearer credential, personal API token or delegated MCP principal alike. Routes where only some bodies or row states are a human act check this in the handler. Tokens can still record proposals and drafts and start analysis runs.

## 5. Personal Data Minimization (ADR-0039)

- No individual identifiers collected where an aggregate suffices.
- Retention: deal termination/closure + N months — automated purge via `retention_policy`.
- Cross-border transfer: overseas M&A requires a documented transfer basis, recorded on the applicable `region-profiles/<ISO2>.yaml` entry.
- Pseudonymized views (`v_comp_anonymized`) for any analytics/statistical query touching compensation data — direct table access for that purpose is not permitted even for authorized roles.

## 6. MNPI Handling (ADR-0040)

- `mnpi_flag=true` set by `legal-counsel` at project classification time, not inferred.
- `insider_list` auto-generated and maintained; membership grant/revoke is itself audit-logged.
- Access banner displayed on every MNPI-flagged project screen/response.
- MCP default-exclusion with audited scoped-token override (§2 above).
- Share-link creation is refused on MNPI-flagged projects — POST `/api/projects/:id/share-links` returns 403 `mnpi_share_blocked` (review F-11, 2026-11-22): a share link is unauthenticated external delivery, so MNPI never leaves through it regardless of insider status.

## 7. Verification (Design §12 Forward Reference —"One Gap and It Fails")

1. Log in as a non-member; confirm the target project appears in **no** surface — list, search, direct API call, report, or MCP tool response.
2. Log in as `admin` without project membership; confirm deal data remains inaccessible.
3. Attempt a repository-layer bypass via a crafted query; confirm it is rejected or does not exist as a code path.
4. Set `mnpi_flag=true` on a test project; confirm `insider_list` auto-populates, every access logs, and the project is absent from an unscoped MCP token's responses.
5. Insert a row into `comp_benchmark` at individual granularity; confirm the schema/constraint rejects it (not just a lint warning).
6. Insert a real name into `management_package.executive_ref`; confirm rejection.
7. Attempt `audit_log` deletion as any role, including admin/DB-owner; confirm no path succeeds.
8. Recover a password from a direct DB dump; confirm it is not possible (hash-only storage, correct algorithm).

## 8. Wave 5.9 Verification Status (First Quarterly Threat-Model Refresh)

Re-walked against the trust-boundary diagram (§1) for any schema/API change since the last review, per `docs/security/security-baseline.md` §1's quarterly cadence — executed for real against already-built, already-tested code, not a re-read of this document alone.

| # | §7 Verification Item | Evidence |
|---|---|---|
| 1 | Non-member sees the project on no surface | `tests/unit/security.test.ts` §7-1 (repository layer); `tests/unit/mnpi-mcp-exclusion.test.ts` (a) — live REST + MCP control: the project is absent from the machine-principal listing and its detail dispatch resolves to `not_found` over the real in-process MCP/REST path (REST + MCP layers; evidence regenerated 2026-11-22 — the previous row cited api.test.ts/mcp.test.ts anchors that no longer exist after ADR-0094/ADR-0069 surface changes) |
| 2 | Admin without membership sees no deal data | `tests/unit/security.test.ts` §7-2 (repository layer); `tests/unit/admin-business-read-guard.test.ts` "admin -> 403 role_forbidden" (ADR-0146 central guard over the live business routes — evidence regenerated 2026-11-22 against the current tree) |
| 3 | No repository-layer bypass path exists | `tests/unit/security.test.ts` §7-3 asserts `project.repository.ts`'s exact exported-function set (`createProject`/`getProjectIfVisible`/`listVisibleProjects`) — an added bypass export would fail this test |
| 4 | MNPI: `insider_list` auto-populates, access logged, excluded from unscoped MCP responses | `tests/unit/security.test.ts` §7-4 (repository layer); `tests/unit/mnpi-mcp-exclusion.test.ts` — live MCP/REST control over the wired-by-principal exclusion (lib/project-visibility.ts, FR-SYS-02): (a) flagged project absent from bearer/MCP listing and detail by default, (b) present under the explicit `include_mnpi` override with the `mnpi_scope_override` audit row fired, (c) web session unchanged (evidence regenerated 2026-11-22, review F-2 — the previous row cited api.test.ts/mcp.test.ts anchors that do not exist in the live tree) |
| 5 | `comp_benchmark` individual-granularity rejected by schema | `tests/unit/security.test.ts` §7-5 (`PRAGMA table_info` confirms the k-anonymity CHECK, not a lint warning) |
| 6 | `management_package.executive_ref` real-name rejected | `tests/unit/security.test.ts` §7-6 (byte-based surrogate-key CHECK) |
| 7 | `audit_log` deletion impossible for any role; tampering detected | `tests/unit/security.test.ts` §7-7 (DB trigger rejection); the API layer has no delete route either — `app/web-next/app/api/admin/audit-log/route.ts` serves GET only (read-only console surface) and the route-audit scan (audit-variant.ts, FR-SEC-07) would flag any state-changing audit-log route without an append — two independent enforcement layers, not one (evidence path regenerated 2026-11-22; `app/server/` was removed by ADR-0069). Chain tamper/gap/head/legacy-count detection: `tests/unit/audit-chain.test.ts`, `tests/unit/verify-audit-chain.test.ts`, `tests/unit/migration-0235-audit-log-chain.test.ts` |
| 8 | Password unrecoverable from a DB dump | `tests/unit/security.test.ts` §7-8 (hash-only storage, PBKDF2-HMAC-SHA256 confirmed, not just "a hash exists") |

STRIDE-row spot checks against code not covered by the numbered list above:

- **DoS / Unbounded MCP write-tool calls**: `mcp/co-newbiz/shared/rest-client.ts`'s separate read (60/min) and write (10/min) token buckets, confirmed in `tests/unit/mcp.test.ts`'s scope-enforcement tests
- **Elevation / MCP tool scope creep**: the MCP layer is a REST client only (ADR-0011 — never direct DB; enforcement point under Next.js per ADR-0070) — every tool handler reaches the Route Handler surface through the RestPort seam (`mcp/co-newbiz/shared/rest-port.ts`, ADR-0154): `/api/mcp`'s InProcessRestPort invokes the same `app/web-next/app/api/**` handlers the stdio server's HttpRestPort reaches over bearer-authenticated REST (`app/server/` was removed by ADR-0069), so permission checks, audit, and MNPI exclusion stay at the single REST enforcement layer (evidence path regenerated 2026-11-22). ADR-0234 extends the MCP contract (described-only typed body schemas, MCP annotations, scope-aware `tools/list`, owner-scoped in-memory async jobs with abort/TTL) without adding a trust boundary or DB path; job meta-tools are read-kind with no REST route and the target tool's own scope, validation and human-only refusals still execute through `callTool`
- **Tampering / audit log deletion**: confirmed twice as noted in item 7 above (DB trigger + no API route)

No control listed in §2 was found to have regressed or gone unimplemented during this re-walk. No new trust boundary requiring a new STRIDE row was introduced by Waves 5.6-5.9's actual implementation.

## 9. Related

- `docs/security/security-baseline.md` — the recurring operational security cadence (scans, patching, access review)
- `docs/architecture/api-spec.md` §1 — the access-control rules this model justifies
- `docs/architecture/db-schema.md` §9 — the information-protection tables this model governs
- `docs/runbooks/backup-restore.md` — the DR-drill counterpart to this quarterly refresh
