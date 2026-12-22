# Web Proxy, Request-Bound and SSRF Hardening Patterns

Reusable patterns distilled from the co-newbiz web-assessment remediation and
the co-security assessment-service SSRF fix (learning tickets T-20261222-011,
T-20261222-012, T-20261222-013, T-20261222-018).

Source references:
- co-newbiz `ae7f9c1d12` — Next.js proxy security hardening (`#1285`)
- co-newbiz `3e8ddc75dc` — two-window public-page limiter + single-arg proxy (`#1286`)
- co-newbiz `9b4aa60ac4` — bounded request-receive preload + version scrub loader (`#1287`)
- co-security `cf328b4c54` — scoped IPv6 SSRF ranges (`#317`)
- Promoted L0+L1 implementation: `scripts/lib/ssrf.ts` v1.3.0 (`isBlockedIp` / `validateUrl` / `safeFetch`)

## 1. Next.js proxy security baseline

Keep the exported proxy entrypoint **single-argument** (`production` /
`tests` may use a separate deterministic helper such as `proxyAt(request, now)`).
Next's server adapter invokes the handler as `handler(request, event)`; a
second parameter can be mistaken for an injected clock/limit value.

In the proxy, before pass-through:

1. **Reject malformed percent-encoding** in the raw pathname with a 400 JSON
   envelope (`invalid_path`), so dynamic-route decoding cannot throw a 5xx below
   the handler.
2. **Block the image optimizer endpoint** at prefix level: any path starting
   with `/_next/image` (including `/_next/imageX` and encoded variants) returns
   404 JSON with `Cache-Control: no-store`. Set `images.unoptimized: true` so
   Next's own optimizer handler also refuses before optimization. Do not add
   `_next/image` to the matcher exclusion list.
3. **Apply security headers on every response**, including 400/404/429 and
   errors thrown later: attach the baseline to the proxy's own responses and to
   `NextResponse.next()` (Next copies proxy headers to the final response), with
   route-handler error envelopes carrying the baseline as belt-and-suspenders.
4. Exclude only `_next/static` and `favicon.ico` from the matcher so path checks
   and headers still run for document and image paths.

## 2. Public-page two-window sliding limiter

Bound unauthenticated public document/page requests per trusted client
identity with two sliding windows:

- burst: 120 requests / 10 s; sustained: 1200 requests / 60 s.
- Key by `resolveClientIdentity(request)`: the edge secret authenticates
  `CF-Connecting-IP`; without edge trust every caller shares one fail-closed
  bucket (`untrusted-direct`), so a forged forwarding header cannot mint a
  fresh bucket.
- Do not trust `rsc`/prefetch headers for classification: Next's adapter
  strips them before the proxy runs. Count every non-API `GET`/`HEAD` page
  request; skip `/api/*` (including `/api/health`), `/_next/static`,
  `favicon.ico` and `/_next/image*`.
- Keep the timestamp map bounded: past `MAX_TRACKED_PAGE_IDENTITIES` new keys
  share one overflow bucket, and accepted timestamps are pruned to the longest
  window.
- On rejection return 429 JSON with `Retry-After` and `Cache-Control: no-store`.
- Provide server-side test overrides (named env ceilings) while keeping strict
  production defaults.

## 3. Explicit OAuth / well-known CORS allowlist

Never emit `Access-Control-Allow-Origin: *` or combine wildcard with
credentials. Define an explicit origin allowlist from deployment env
(`CO_NEWBIZ_PUBLIC_ORIGIN` + extra allowed origins). For an allowed `Origin`,
echo the normalized origin with `Vary: Origin`; non-browser clients send no
`Origin` and are unaffected. Reject unknown origins by omitting CORS headers.

## 4. Bounded request-receive preload (`node:http`)

Stalled uploads can hold connections open indefinitely. Patch
`node:http.createServer` in a process-wide preload loaded via
`BUN_OPTIONS="--preload …/http-timeout-preload.cjs"`:

- Set `server.requestTimeout` (default 15 000 ms) and `server.headersTimeout`
  (default 10 000 ms) from env values, plus a defense-in-depth timer started on
  the `request` event. Bun ignores the server properties for stalled request
  bodies, so the timer is the active bound there; Node honors both.
- Clear the timer only when the **request receive phase** completes
  (`end`/`aborted`/`error`/`close`) — never on response finish, so long
  streaming responses are not cut after the request body arrived.
- On expiry, answer 408 JSON with `Connection: close` if the response is still
  writable, then destroy request/response/socket. Mark the patch with a
  `Symbol.for(...)` guard so double-loading is a no-op.

## 5. Framework-version scrub loader (Turbopack)

Exact Next.js/React version literals in client chunks reveal the framework
version. Add a small Turbopack loader that replaces each version string with
the neutral placeholder `0.0.0`:

- Pass the exact versions and placeholder through loader options from
  `next.config.ts` (the loader does no file I/O).
- Normalize/dedupe versions, sort longest first so a shorter version cannot
  partially replace a longer one, and match only standalone tokens
  (`(^|[^0-9A-Za-z._-])<version>(?![0-9A-Za-z._-])`) so larger numbers and
  identifiers are preserved and symbol keys stay consistent across chunks.
- The transform is idempotent. Accept the residual that development sourcemaps
  may keep original versions in `sourcesContent` (dev-only).

## 6. SSRF address filter: scoped IPv6 and IPv4-embedded literals

Use the shared `scripts/lib/ssrf.ts` (v1.3.0+) rather than a local classifier.
`isBlockedIp()` rejects:

- IPv4 private/loopback/link-local/CGNAT/benchmarking/multicast/reserved
  ranges (existing table);
- IPv6 special-purpose ranges: unspecified `::/128`, loopback `::1/128`,
  deprecated IPv4-compatible `::/96`, NAT64 `64:ff9b::/32`, discard-only
  `100::/64`, unique-local `fc00::/7`, link-local `fe80::/10`, site-local
  `fec0::/10`, IETF protocol assignments `2001::/23` (Teredo and peers),
  documentation `2001:db8::/32` and `3fff::/20`, 6to4 `2002::/16`, SRv6
  `5f00::/16`, IPv4-mapped `::ffff:0:0/96` and multicast `ff00::/8`;
- IPv6 literals carrying a dotted IPv4 suffix (for example `::ffff:127.0.0.1`,
  `0:0:0:0:0:ffff:10.0.0.1`, `64:ff9b::192.168.1.1`) are judged by the embedded
  IPv4 first.

Public IPv6 space (`2001:4860::/32`, `2606::/16`, etc.) remains allowed. When
implementing IPv6 CIDR tables, use full 128-bit bounds — 64-bit constants never
match a `net.isIPv6` address.

## Verification checklist

- Proxy tests: malformed encoding → 400; `/_next/image*` variants → 404; limiter
  429 carries `Retry-After`/`no-store`; headers present on error responses;
  single-arg `proxy` entrypoint assertion.
- Limiter tests: two-window boundaries, fail-closed untrusted identity, bounded
  map overflow, skipped paths (API, static, favicon, image).
- Preload tests: stalled request body → 408 JSON framed with `Connection: close`
  after the timeout; long streaming response not cut; Node and Bun behavior.
- Scrub tests: exact literals replaced, larger numbers/identifiers preserved,
  idempotence, symbol keys consistent.
- SSRF tests: `bun test tests/unit/ssrf-safe-fetch.test.ts` (scoped IPv6,
  IPv4-embedded, public-IPv6 allow list).
