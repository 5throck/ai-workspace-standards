# Code Scanning (CodeQL) Remediation for Public Repos — Design

- **Status**: implemented (2026-12-07). Phase 1 shipped — root and `templates/common` remediation in PRs #2380, #2384 and #2386. The project-side propagation stage ran on 2026-12-05 and 2026-12-06 (dedicated upgrade-sync PRs, then the `0.33.0` wave) and is verified in [`docs/reports/2026-12-07-codeql-propagation-verification.md`](../reports/2026-12-07-codeql-propagation-verification.md): every fleet member carries the remediated content and 0 open alerts remain on the 13 analysed public repositories. One disposition diverged from §5.5: `Humanize` closed its clear-text-storage class as accepted risk. The owner ruling on 2026-12-07 (`T-20261207-012`) **rejected** that acceptance and directed the §5.5 remedy (Amendment 1, below); §10 Q3 is resolved and the persistence change is carried by `T-20261207-014`.
- **Date**: 2026-12-05
- **Owner**: architect (dispatched by PM)
- **Related**: learning `2026-12-04-fleet-security-settings-alignment-scope-is-mark` (fleet = 16 co-* template repos for Security & quality settings; alert remediation in `Projects/co-*` is separate); today's `resync-audit` CodeQL fix (literal string match, not `escapeRegExp`); ADR-0074 (Universal Design Gate); CLAUDE.md §9 / CONSTITUTION workspace boundary (root vs templates not in one specialist session); ADR-0110 / design `2026-12-02-no-security-sensitive-tickets-design` (generic wording only in tracked tickets)
- **UI exemption**: Non-UI security remediation (scripts, tests, workflows, storage helpers). No product UI surface. Exempt per ADR-0065 and ADR-0070.
- **Accessibility**: N/A — this work does not change any UI, component, or interactive surface.
- **Preview verification**: N/A — no visual or interactive preview surface; verification is CodeQL alert closure plus existing unit/audit gates.
- **Secrecy rule**: this document names rule IDs and remediation *patterns* only. It does not paste PoCs, vulnerable snippets that enable exploitation, or real credential/path values from open alerts.

## 0. Conclusion

1. **Close ~41 `severity=error` CodeQL alerts first**, then shared warning-class patterns that repeat across the public fleet (~280 open alerts total under `5throck/*`).
2. **Phase 1 SSOT**: fix ERROR alerts in `ai-workspace-standards` (L0 root `scripts/` + `tests/`, then L1 `templates/common` and any L2 overlays that own the same pattern) so common delivered files are correct once.
3. **Propagate** common fixes to fleet public projects (`co-*`, QuickDL, handbooks, Humanize, setup) via upgrade / project-resync or separate project PRs — never by editing root and `templates/` in the same specialist session.
4. **Remediation is pattern substitution, not new features**: prefer literal string ops over `RegExp(userInput)`, bounded/line parsers over nested quantifiers, path resolve+constrain, fixture helpers instead of code-from-path in tests, no API keys in `localStorage`, generic client errors, explicit workflow `permissions:`.
5. **Dismissals** are allowed only for true false-positives with a written rationale on the alert; "escapeRegExp should be enough" is **not** a valid dismissal for `js/regex-injection` (CodeQL still flags it — proven by the 2026-12-05 `resync-audit` fix). An **accepted-risk ("won't fix") acceptance is not an admissible disposition** for a sink that persists a credential in clear text in durable client storage (§5.5 Amendment 1, owner ruling 2026-12-07).

## 1. Problem

Public repositories under the `5throck` org show on the order of **~280 open GitHub Code scanning (CodeQL) alerts**. Roughly **~41** are `severity=error`. The rest are mostly warning/note-class findings that cluster into a few repeated rule families.

Left open, these alerts:

- Block or confuse Security / quality dashboards used for fleet hygiene.
- Create false confidence that "settings alignment" alone fixed security posture (settings enable scanning; they do not close findings).
- Recur on every scaffold or upgrade when the **template SSOT** still carries the flagged pattern.

A concrete precedent landed today: `scripts/resync-audit.ts` cleared a `js/regex-injection` alert by switching to a **literal** link/path match (`startsWith` / equality) instead of `new RegExp(escapeRegExp(...))`. Escape helpers do not satisfy CodeQL for this rule family.

## 2. Goals / Non-goals

### Goals

| ID | Goal |
|----|------|
| G1 | Drive **error-severity** alerts on Phase-1 surfaces to **closed** (fix) or **dismissed with rationale** (true FP only). |
| G2 | Fix each **common SSOT** occurrence once in L0 scripts/tests and/or `templates/common` (and L2 overlays only when the variant owns a divergent copy). |
| G3 | Propagate the same patterns to fleet public consumers listed in §4 without inventing parallel one-off "security frameworks". |
| G4 | Document reusable remediation recipes (§5) so automation-engineer / security-expert sessions stay consistent. |
| G5 | Keep tracked tickets and PRs free of exploit detail (generic rule IDs + file paths only). |

### Non-goals

| ID | Non-goal |
|----|----------|
| N1 | New product features, scanners, or a custom CodeQL query pack. |
| N2 | Changing Code scanning *enablement* / org security settings (already a separate fleet settings track). |
| N3 | Closing every warning in Phase 1 (warnings follow after ERROR + shared pattern batches). |
| N4 | Editing root L0 files and `templates/**` in the **same** specialist session (workspace boundary). |
| N5 | Rewriting git history or force-closing alerts without a fix or FP rationale. |
| N6 | UI, a11y, or visual-preview work (explicitly N/A for this design). |

## 3. Priority order

```text
1. severity=error  (~41)     → fix or true-FP dismiss
2. Shared warning patterns   → batch by rule ID across SSOT + fleet
3. One-off / low-noise warnings → opportunistically with nearby edits
```

Within ERROR and shared warnings, prefer:

1. Findings in **delivered** paths (`scripts/`, `tests/`, template-owned workflow YAML, shared helpers).
2. Findings that **fan out** to many repos via upgrade (highest ROI).
3. Project-local app code (Humanize, QuickDL, setup) that is not template-delivered.

## 4. Scope

### 4.1 Phase 1 — `ai-workspace-standards` (this repository)

| Layer | Surfaces | Session rule |
|-------|----------|--------------|
| L0 | Root `scripts/**`, `tests/**`, root `.github/workflows/**` when they own the alert | Root-only specialist session |
| L1 | `templates/common/**` copies of the same scripts/workflows/helpers | Templates-only specialist session (or L0→L1 publish via `/sync` when the file is pipeline-published, not hand-edited under `templates/`) |
| L2 | Variant overlays that diverge from common for the flagged path | Templates-only; only touch variants that own the divergent file |

Phase 1 acceptance for this repo: every ERROR alert attributed to the above surfaces is closed or dismissed per §7.

### 4.2 Phase 1 propagation — fleet public consumers

After SSOT fixes land (and L1 publish where applicable), propagate to public consumers:

| Consumer class | Examples (illustrative) | Delivery |
|----------------|-------------------------|----------|
| Fleet `co-*` | Template-derived projects under `Projects/co-*` (fleet membership per `docs/fleet-membership.json`) | `upgrade-project` / `project-resync`, or project-local PR when the file is project-owned |
| QuickDL | Public QuickDL app/service repos | Project PR applying §5 patterns |
| Handbooks | Public handbook repos that share scripts/workflows | Project PR or upgrade if template-derived |
| Humanize | Humanize client (clear-text-storage class) | Project PR |
| setup | Setup / bootstrap repos (missing-workflow-permissions) | Project PR |

Exact repo inventory and alert counts are taken from GitHub Code scanning at implementation time (`gh` / Security API); this design does not freeze a stale count into SSOT.

### 4.3 Out of scope for Phase 1 implementation sessions

- Private-only repos not in the public alert set.
- Dependabot / dependency version bumps (separate hygiene track).
- Enabling or reconfiguring CodeQL workflow packs beyond adding missing `permissions:` blocks called out in §5.7.

## 5. Remediation patterns (normative)

All remediations are **mechanical substitutions**. Do not add frameworks, wrappers, or "security utility" packages unless an existing shared helper already covers the case.

### 5.1 `js/regex-injection`

**Problem**: `new RegExp(userControlledOrExternalString)` — including after `escapeRegExp` — is flagged.

**Fix**: Prefer **literal string operations**:

- `startsWith`, `endsWith`, `includes`, `===` / `!==`
- `indexOf` with fixed needles
- Split/parse on fixed delimiters, then compare segments

**Do not**: "sanitize then `RegExp`" as the primary fix. Today's `resync-audit` change is the reference: literal prefix/equality match cleared the alert where escape did not.

**Tests**: Assert behavior with strings that would have been regex metacharacters under the old path.

### 5.2 `js/redos` / `py/redos`

**Problem**: Nested, overlapping, or ambiguous quantifiers on attacker-influenced input.

**Fix**:

- Replace with **line-based** or **bounded** parsers (fixed max length, non-backtracking loops, simple split + validate).
- Prefer explicit state machines / token scans over "clever" regex.
- If a regex remains, keep it **anchored**, **non-overlapping**, and on **length-capped** buffers — and re-run CodeQL; if still flagged, delete the regex.

### 5.3 `js/path-injection`

**Problem**: User/relative segments joined into filesystem paths without a root jail.

**Fix**:

1. `path.resolve(root, userSegment)` (or platform equivalent).
2. Confirm the result is still under the intended root (prefix check on the resolved canonical path).
3. **Reject** any segment or result that escapes (`..`, absolute override, symlink escape if the API makes that observable).

Reuse existing workspace helpers when present; do not invent a second path-jail API in the same tree.

### 5.4 `js/bad-code-sanitization` (tests)

**Problem**: Tests build executable code (or `eval`-adjacent strings) from filesystem paths / names.

**Fix**:

- Prefer `appendFileSync` (or equivalent) to write **import lines** and static harness code.
- Pass data only through `JSON.stringify` (data, never code identifiers derived from raw path strings without a strict allowlist).
- Prefer shared **fixture helpers** that take structured options over string-built modules.

### 5.5 Humanize — clear-text-storage (API keys)

**Problem**: Persisting API keys (or equivalent secrets) in `localStorage`.

**Fix** (pick the weakest persistence that still works):

1. **Memory-only** for the session when UX allows, or
2. **`sessionStorage`** if tab-lifetime persistence is required, or
3. Store a **masked** placeholder in durable storage and keep the secret in memory / OS secret store — never the raw key in `localStorage`.

Do not add a new crypto scheme in Phase 1 unless an existing project pattern already requires it.

#### Amendment 1 (2026-12-07, owner ruling on `T-20261207-012`) — accepted risk is not an admissible outcome for this class

**Ruling**: the owner **rejected** the accepted-risk disposition taken on the one Instance in this class (repository `Humanize`, alert #4: `state=dismissed`, `dismissed_reason=won't fix`, dismissed 2026-12-05, `security_severity_level=high`) and directed the option-3 remedy below. A `won't fix` acceptance is **not** an admissible outcome for a sink that persists a credential in clear text in durable client storage. The dismissal rationale rested on four facts that are all true — the key is user-supplied (bring-your-own), it is written only to the user's own browser profile, the vendor stores nothing server-side, and the project README warns against saving it on a shared machine — and none of them changes the property the rule reports.

**Why the rationale does not reach the sink**:

| Rationale | Architectural reading |
|---|---|
| "User-supplied" | Bounds *whose* credential it is, not who can read the record. The reader of a credential in client storage is the code running beside it, not the person who typed it. |
| "User's own browser" | The storage medium, not a control. It puts no encryption or access boundary between the application origin and the record. |
| "No server-side storage" | True of the vendor, not of the application. An application of this shape already owns a **local credential store on the same host** — its own gitignored configuration file, written through its own save endpoint, injected server-side, never returned to the browser. Durability for the credential already exists without a browser copy. |
| "README warns" | A disclosure, not a mitigation, and unenforceable by the code. |

The residual exposure is concrete: a billable, long-lived credential sits in clear text in the user's profile, readable by any script that runs on that origin, surviving the session, with no expiry and no revocation the application controls.

**Remedy (normative, this class)** — apply option 3, with the application's local credential store as the durability path:

1. Keep the credential **in memory for the session only**, or in the owner's OS secret store where one already exists.
2. The **durable browser record carries no credential** — base URL, model name, and non-secret identifiers only. A masked placeholder is permitted; the raw value is not.
3. Where the application already has a **local server-side credential store**, that store is the durability mechanism. Do not add a browser-side encryption scheme to keep the credential on the client.
4. **Scrub on first load**: a credential written by an earlier build is removed from the record and the record is rewritten — not merely ignored. Ignoring it leaves the exposure the fix exists to close.
5. Update the project's own user-facing copy (README and in-app settings text) in the same change, so the documented storage location matches the code.

**Named condition for the admitted alternative**: an accepted-risk ("won't fix") disposition is admissible only when the stored value is **not** a credential — a masked placeholder, a public key, a non-secret identifier, or a value that cannot authenticate to any service. Such an Instance is a **true false positive**, dismissed as such under §7 A1 with that property stated on the alert; it is not dismissed as `won't fix`. Every Instance that persists a value capable of authenticating to a provider follows the remedy above. Implementation of the rejected Instance is carried by `T-20261207-014`.

### 5.6 QuickDL — stack-trace-exposure

**Problem**: Client-facing responses include stack traces or internal exception detail.

**Fix**: Return **generic** error messages to clients; log detail server-side only (existing logger). Preserve status codes; strip `stack`, `cause` chains, and filesystem paths from serialized errors on the public boundary.

### 5.7 setup — missing-workflow-permissions

**Problem**: GitHub Actions workflows omit top-level (or job-level) `permissions:`.

**Fix**: Add explicit `permissions:` blocks with **least privilege** for the jobs present (commonly `contents: read` at workflow top; elevate per job only when required for `pull-requests`, `security-events`, etc.). Match the posture already used in maintained template workflows under `templates/common/.github/workflows/` when this is a template-delivered file.

## 6. Execution plan (implementation phases)

Workspace boundary (**mandatory**): each specialist session modifies **either** root (L0) **or** `templates/**` (L1/L2), never both. Fleet `Projects/**` patches are separate sessions or upgrade waves.

| Step | Work | Agent | Notes |
|------|------|-------|-------|
| 0 | This design + `spec-register` (`designed`) | architect | This document |
| 1 | Inventory ERROR alerts on `ai-workspace-standards` via GitHub Code scanning; group by rule ID + path | security-expert or automation-engineer | Read-only `gh`; no secrets in tickets |
| 2a | Fix ERROR + shared patterns in **root** `scripts/` / `tests/` / root workflows | automation-engineer | Root-only session |
| 2b | Fix ERROR + shared patterns in **`templates/common`** (and L2 overlays if needed) **or** rely on L0→L1 publish for pipeline-published scripts | automation-engineer | Templates-only session if hand-editing under `templates/` |
| 3 | Unit tests for each substituted pattern; `bun scripts/audit.ts` | automation-engineer | |
| 4 | `/sync` PR for standards repo | automation-engineer | Design Gate already satisfied by this spec |
| 5 | Propagate to fleet `co-*` via upgrade/resync; project PRs for QuickDL / handbooks / Humanize / setup | automation-engineer (+ project PMs as needed) | Separate sessions per boundary |
| 6 | Re-scan: ERROR closed/dismissed; file follow-ups for remaining warnings | security-expert / PM | Update this spec to `implemented` when Phase 1 ERROR bar is met |

### 6.1 PR slicing

- **PR-A (root)**: L0 script/test/workflow fixes only.
- **PR-B (templates)**: template tree fixes only — **after** PR-A merges when L1 is a published mirror; or standalone when the finding exists only under `templates/`.
- **PR-C+ (fleet/apps)**: one PR per consumer repo or one upgrade wave with a written decision log — never mixed with PR-A/B file sets in one specialist checkout task.

## 7. Acceptance criteria

| # | Criterion |
|---|-----------|
| A1 | Every Phase-1 **error-severity** alert on `ai-workspace-standards` (in-scope paths) is **fixed** or **dismissed** only as a true false-positive with a short rationale on the GitHub alert (rule + why not reachable). |
| A2 | Common SSOT occurrences of the §5 patterns are fixed **once** in L0 and/or `templates/common` (L2 only when overlay-owned). |
| A3 | No new features; diffs are limited to remediation of flagged sinks/sources and tests that lock the new behavior. |
| A4 | Workspace boundary held: no specialist session edits both root and `templates/` files. |
| A5 | Fleet/public consumer propagation either lands via upgrade/resync or explicit project PRs; remaining ERROR alerts on those repos are tracked as follow-ups with rule ID + repo only. |
| A6 | Accessibility = N/A and Preview verification = N/A remain accurate (no UI introduced). |
| A7 | Tracked tickets/PRs use generic wording (rule IDs, paths) — no PoC payloads (ADR-0110 posture). |

## 8. Verification

| Check | How |
|-------|-----|
| CodeQL | GitHub Code scanning UI / `gh` API: ERROR count for in-scope repos/paths drops to 0 open (except documented FP dismissals). |
| Tests | Existing unit suites for touched scripts; add focused cases for string/path/error-boundary behavior. |
| Audit | `bun scripts/audit.ts` on the standards repo after root/template PRs. |
| Accessibility | N/A — skip a11y tooling. |
| Preview | N/A — skip visual preview. |

## 9. Risks

| Risk | Mitigation |
|------|------------|
| Escape-based "fixes" reopen or leave alerts open | §5.1 forbids RegExp+escape as the primary remedy for `js/regex-injection`. |
| Boundary violation (root + templates one session) | §6 PR slicing; PM plan tables list separate rows/sessions. |
| Over-broad path rejects break legitimate `..`-free relative APIs | Constrain after `resolve`; unit-test allowed relative forms under root. |
| Generic QuickDL errors hinder support | Keep detailed logs server-side; correlate via request id if one already exists. |
| sessionStorage still XSS-readable | Accepted Phase-1 improvement over `localStorage` persistence; document residual risk in the Humanize PR — full secret-store integration is a follow-up if required. |
| Removing the browser-side credential copy (`T-20261207-014`) makes a key typed in the settings dialog session-scoped where no local server is reachable | The documented flow writes the key to the application's local store on save and the server injects it on later calls, so the served path loses no durability; only the static/`file://` mode, which cannot write that store, keeps the key for the session. Recorded as an accepted UX cost, not a security regression — the alternative is the exposure §5.5 Amendment 1 closes. |
| Alert counts drift | Re-inventory at implementation start; do not treat §1 "~280 / ~41" as a frozen SLA. |

## 10. Open questions

1. **Q1**: Should warning-class shared patterns that appear in L0 SSOT be fixed in the same root PR as ERROR fixes when the file is already open, or strictly deferred to a Phase-2 warning batch? **Recommendation**: fix opportunistic same-file warnings; defer cross-file warning-only work to Phase 2.
2. **Q2**: For pipeline-published L0↔L1 script mirrors, is L0 edit + `/sync` publish sufficient (no hand edit under `templates/`), consistent with other script deliveries? **Recommendation**: yes — prefer publish over dual hand-edits.
3. **Q3 — RESOLVED 2026-12-07 (owner ruling, `T-20261207-012`)** — Humanize: is `sessionStorage` acceptable to product owners, or is memory-only required? **Ruling**: neither alone, and the accepted-risk dismissal is not admitted. The durable store for the credential is the application's **own local server-side configuration file** — already the documented recommended path and already written by its save endpoint — while the browser keeps the key **in memory only** and the durable browser record carries no credential (§5.5 Amendment 1). The earlier recommendation (default to `sessionStorage` if UX requires refresh survival within the tab) is **withdrawn**: server-side durability already covers that case, so `sessionStorage` would add client-side exposure without adding a capability. Implementation is carried by `T-20261207-014`.

## 11. References

- GitHub Code scanning / CodeQL rule families named in §5 (vendor docs for `js/regex-injection`, `js/redos`, `py/redos`, `js/path-injection`, `js/bad-code-sanitization`, clear-text-storage, stack-trace-exposure, missing-workflow-permissions).
- In-repo precedent: `scripts/resync-audit.ts` literal match fix (2026-12-05 session / changelog).
- Fleet settings vs alert remediation split: `.trail/learnings/2026-12-04-fleet-security-settings-alignment-scope-is-mark.md`.
- Workspace boundary: CLAUDE.md §9; Design Gate: ADR-0074.
- Propagation verification (file parity per fleet member, alert state per public repository, delivery path per consumer): `docs/reports/2026-12-07-codeql-propagation-verification.md`.
