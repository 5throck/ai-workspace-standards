# SSR / HTML Hardening Patterns

Reusable patterns distilled from the co-security assessment-service hardening
wave (2026-12-19, PRs #307/#311/#314/#315; learning tickets T-20261222-014 to
T-20261222-017). Each pattern is small, dependency-free, and applicable to any
server-rendered HTML app (TSX/Hono, Express, plain template strings).

Source of each pattern:
- co-security `a8f07706bf` — raw static `<style>` injection (`#314`)
- co-security `6dc721ead8` — `Cache-Control: no-store` on HTML documents (`#311`)
- co-security `d34f8714aa` — poll-reload `busy()` guard (`#315`)
- co-security `21812551dd` — delegated `data-action` handler + `script-src-attr 'none'` (`#307`)

## 1. Inject static CSS through `dangerouslySetInnerHTML`, not a JSX child

A JSX `<style>{STYLES}</style>` child is SSR-entity-escaped, and raw-text
elements do not decode entities: quoted-attribute selectors such as
`[data-theme="dark"]`, `input[type="search"]` and `aria-current` silently stop
matching in the browser. Inject the constant raw:

```tsx
<style dangerouslySetInnerHTML={{ __html: STYLES }} />
```

Keep the CSS content unchanged and keep static styles in a module constant with
no interpolation. The same rule applies to `<script>` islands: render a static
constant via `dangerouslySetInnerHTML` and authorize it by CSP hash rather than
building script text per request. Apply this at every render site (shared shell,
login page, standalone documents). Pin it with a rendered-output test that
asserts raw selectors and no `&quot;` in the HTML.

## 2. `Cache-Control: no-store` on every HTML document

Without an explicit cache directive a browser can resurrect a stale pre-deploy
HTML document from the bfcache/disk cache whose inline handlers or bundle
hashes no longer exist. Set `no-store` on the response, keyed on the response
`content-type` so every HTML producer is covered (pages, standalone report
documents, HTML API routes) while JSON/CSS keep their own semantics:

```ts
app.use("*", async (c, next) => {
  await next();
  if (!isProxyPassThroughPath(c.req.path) &&
      (c.res.headers.get("content-type") ?? "").startsWith("text/html")) {
    c.header("Cache-Control", "no-store");
  }
});
```

Keep streaming/proxy pass-through paths exempt so upstream headers and
incremental streams flow untouched. Put this in the same global security-header
middleware as CSP/HSTS/nosniff/X-Frame-Options so error responses carry it too.

## 3. Poll-reload guard: defer reload while the user is editing

A 30s visibility-aware `location.reload()` poll wipes in-progress form input.
Gate the reload on a `busy()` check and reschedule instead of reloading when:

- `document.activeElement` is an `INPUT`, `TEXTAREA` or `SELECT`; or
- any control is dirty versus its initial state: `value !== defaultValue`,
  `checked !== defaultChecked`, or `select` selection differs from the
  `selected` attributes (single and `multiple`; skip hidden/submit/button/reset
  inputs).

Keep the script a static, hash-pinned constant (no `${}` interpolation) so the
CSP hash inventory stays deterministic, and leave the hidden-document branch
unchanged.

## 4. Delegated `data-action` handler + `script-src-attr 'none'`

Replace inline `onclick=`/`oninput=` attributes with `data-action` attributes
handled by one static IIFE that registers document-level `click` and `input`
listeners. Remove the inline-handler attribute channel entirely:

- CSP emits `script-src-attr 'none'` alongside `script-src 'self' <sha256…>`;
  engines that know the directive block attribute handlers, engines that do not
  fall back to hash-only `script-src` (which does not authorize attributes) —
  fail-closed everywhere without `'unsafe-hashes'`.
- Keep the handler body a static constant (no interpolation); hash it once at
  module load together with the other script constants and render it through
  `dangerouslySetInnerHTML`.
- Under document-level delegation `this` is `event.target`, not
  `event.currentTarget` (`document`). Read `data-action` from
  `event.target.closest('[data-action]')` and use `data-*` parameters (for
  example `data-copy-target`) instead of positional arguments.
- For `confirm()` actions call `event.preventDefault()` when cancelled.
- Add a CI/render guard that fails on any `on*=` attribute in web sources and in
  rendered page families, so an un-migrated handler cannot slip back in.

## Verification checklist

- Rendered-page test: raw quoted-attribute CSS selectors present, no escaped
  `&quot;`, every script island matches its CSP hash source.
- Header test: HTML responses carry `Cache-Control: no-store`; JSON/CSS and
  proxy pass-through do not; `script-src-attr 'none'` is emitted.
- Poll-script behavior test: focused field and each dirty-control class defer
  the reload; clean state reloads; hidden document stays deferred.
- Handler behavior test: each `data-action` path works from a document-level
  listener; zero inline `on*=` attributes in sources.
