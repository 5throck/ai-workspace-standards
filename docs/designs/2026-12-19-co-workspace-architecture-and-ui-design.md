# Co-workspace architecture and UI

**Status:** Implemented
**Scope:** The browser application and operator console served by the existing Bun gateway.

## Current model

The gateway provisions a variant team as a tenant project and runs Hermes turns inside that project. The team picker uses tenant IDs. The SQLite registry tracks provisioned tenants, including ownership and the principal/variant creation key. A chat is the user-facing session over the team's persisted history. The native creation endpoint is named `POST /sessions` and creates or returns a team. Product navigation must retain that distinction. Introduce an independent session picker only when the server exposes distinct, authorized session IDs and history for them.

Use **Atlas** as the proposed label for the team index, if the product keeps that name. It lists accessible personal and shared teams and routes users into the existing tenancy model. There is no Atlas domain entity in the reviewed service. The workspace boundary, file visibility, team lifecycle, and membership continue to come from the tenant and its existing policies.

The current UI consists of an inline application in `web/index.html`, separate login and admin entry points, `web/admin.js`, and reusable functions in `web/app-helpers.js`. Bun gateway state includes the tenant and user stores, provisioning promises, per-tenant chat locks, active processes, and turn history. Preserve these responsibilities and the native and provider-compatible protocol routes.

## User experience

| Surface | Behavior |
|---|---|
| Sign-in | Preserve supported sign-in and account recovery. Restore the authorized destination after login. Show expired-session and denied-access states with clear next actions. |
| Atlas and team picker | Show accessible teams grouped by recency or variant, with a visible shared marker. Create a team by choosing a variant and optional name. Show provisioning, ready and failed states independently for each team. Empty results distinguish an empty account from a filter with no matches. |
| Team and current chat | Keep team name and status visible. Restore recent turns before enabling context-sensitive actions. Keep the composer draft scoped to the selected team. Show queued, streaming, stopped, complete and disconnected states only when supported by the underlying signals. |
| Artifacts | Open the current team's files and history beside chat on wide displays. On narrow displays, use an independently navigable full-width view and restore selection, scroll and focus when returning. Provide a recoverable error or safe download when preview fails. |

Prefer a desktop layout with team navigation, chat and an optional artifact panel. On mobile, prioritize the composer and active view, and make team selection and artifacts reachable from the same header. Reuse accessible buttons, alerts, dialogs, menus, tabs, status labels and table controls. Establish CSS tokens for typography, spacing, color, focus, surfaces, and responsive widths. Use text with status color, and honor reduced-motion and text-zoom preferences.

## Multilingual UI (i18n)

The web UI ships **English** (`en`, the source language and fallback for every key) and **Korean** (`ko`, the first shipped translation) from flat dot-namespaced catalogs in `web/i18n.js`. Locale codes are normalized to their BCP 47 primary subtag (`ko-KR` → `ko`); further locales are additive by adding a `LOCALES` entry and a `CATALOGS[code]` block with full key parity. Catalog values are plain text with `{name}` interpolation; the single allowlisted markup key `workspace.projectLine` wraps its escaped name in `<b>`, rendered through `innerHTML`, and every other key is set through `textContent`/`esc()`. Missing keys fall back locale → `en` → the key, so nothing renders blank.

The page locale is a browser UI preference only and never grants access: it is stored under `gw-locale` in `localStorage`. Resolution precedence is a stored supported choice, then the first supported browser language, then English. Switching updates `document.documentElement.lang` and re-renders the visible views immediately. Locale-aware formatting helpers (`formatNumber`, `formatDateTime`, `collatorFor`) live in `web/i18n.js` and are wired into the pages: counts and dates in the admin console, turn/session timestamps and token counts in the workspace (legacy and modular shells), Atlas team/delegation/explore dates, and collation for the team switcher tie-break, variant/session ordering and the Atlas hub ring. Recency bucket labels are translated through catalog keys rather than `Intl`.

Language pickers live on the login page, the workspace header, the Atlas navigation and the admin console header. Covered surfaces are the login page, workspace/chat chrome (sidebar, composer, artifacts, account modal, voice, delete confirms), the team switcher, Atlas shell and views, and admin console chrome (navigation and page titles). Admin console page bodies and server API error strings remain English because the API contract is machine-readable; there is no server-side locale. The catalog is served at `/i18n.js` with `no-cache` and is exempt from the login gate so the login page can load it before a session exists; the Atlas bundle imports the same module through `/admin/atlas/i18n.js` under the admin/Atlas asset gate (`no-store`, `Vary: Cookie`). `tests/unit/co-workspace-i18n.test.ts` enforces catalog key-set parity and non-empty values, the text-only rule with the `workspace.projectLine` allowlist, the `Intl` helpers, and that every `data-i18n` attribute variant (`-placeholder`/`-title`/`-aria-label`), literal `tr("…")`/`t("…")` call and admin `TITLES` key referenced by the served pages resolves in both catalogs; it does not compare `{…}` placeholders across catalogs. The user-facing summary lives in [`services/co-workspace/README.md`](../../services/co-workspace/README.md#languages-i18n).

## Atlas hub and spoke navigation

The local Skill Graph Dashboard's Explore view provides a concrete interaction reference. Its shell exposes a pinned snapshot and freshness indicators, Structure and Hub support modes, direction and evidence filters, a selected-item evidence panel, and an equivalent list. Apply that navigation pattern to operational teams. Keep chat as a separate destination and preserve the path back to the originating team. Start with a list and a compact 2D relationship view. A sphere is optional after pilot data shows that a larger topology benefits from it.

In Atlas, open a team as a spoke and inspect its available support providers. Selecting a provider shows domain, current support status, source revision, and related asset evidence. Switching to a hub view shows authorized requesting projects and work items. Use a shared selection panel with relation, direction and evidence controls, stable deep links, and a keyboard-selectable list. On small screens, open the panel as a dedicated view. Keep hub support, team membership, template delivery, and governance ownership distinct. A hub supplies domain services, the spoke owns its project and routine QA, and the workspace-root PM adjudicates inter-project conflict.

### Topology and source model

| Evidence facet | Source and UI meaning |
|---|---|
| Registered provider and asset | Workspace schema `hub_topology.hubs` and `entries`. Identify the registered provider and canonical asset by domain and scoped key. The reviewed registry names co-develop, co-design, co-security, and co-work. |
| Declared consumption | Keep variant manifest `hub.consumes` domain minimums separate from registry asset `consumers[]` minimums. Show provenance and conflicting or missing evidence. |
| Observed delivery | Use revisioned project metadata or projection with canonical path, observed version, and hash where available. Canonical-only consumers may legitimately have no local copy. Use unknown for unavailable observations. |
| Eligible route and hub availability | Compute eligibility from the existing routing rules and authorized project identity. Show a separately sourced hub lifecycle status, timestamp and lease expiry. Do not infer eligibility, present capacity or delegation from shared capability names or high fan-in. |
| Actual delegation | Use authorized service ticket metadata for requester, target, lane and permitted references. Keep the existing ticket lifecycle and decisions authoritative. An eligible route or attached session alone does not indicate that work was requested. |

Keep repository, variant, gateway tenant, hub role, and delegation identifiers distinct. Connect them only when an authoritative mapping exists. In particular a provisioned variant tenant commonly has no bound spoke checkout. Render incomplete mappings as unknown. Each result carries a source kind, revision or observation time and freshness. Static topology queries may use a pinned projection. Operational queue details show live status separately and invalidate when permissions change. Reuse or adapt the dashboard's projection semantics through an internal read contract. Do not call its localhost URL from a deployed browser or couple either product to the other's rendering code.

### Delegation and attach boundary

Start with read-only authorized status and links to the existing operations workflow. Spoke PMs file and track through the existing delegation tooling. Hub PMs triage their own provider queue, follow registered lanes and priority rules, and route a required mid-delegation approval back to the authorized spoke approver. The workspace-root store remains the authoritative ticket store and the hub ticket-queue mount is an execution boundary. Display only allowlisted ticket metadata and action eligibility. Exclude bodies, evidence attachments, credentials, private pointers, sensitive incident records, and authorization materials from this projection. Drill-down access uses the existing role, scope and ticket rules at query time. An admin console role does not assign a hub PM or spoke PM role, and knowledge of a ticket ID confers no access.

Attach mode is a distinct existing gateway pathway for authorized spoke work on a hub checkout. `POST /sessions` accepts `attach_dir` or `existing_project` under that contract. The gateway derives the spoke identity from its verified scoped key and enforces Docker bind-mode requirements and attach caps. Keep attach keys out of browser clients and keep the general team creator on normal provisioning. Distinguish detach from tenant deletion and preserve the gateway's refusal of full delete for attached tenants. Any future in-app filing, approval or attach action requires a separately reviewed authorization contract that calls the existing operations layer with authenticated identity, audit and idempotency.

### Identity, visibility and evidence contract

| Mapping | Authority and change owner |
|---|---|
| Browser session to gateway principal | Verified gateway session and user store. Account/session administrators revoke access through the existing gateway account lifecycle. |
| Principal to tenant and shared team access | Tenant registry and effective membership policy, evaluated by the gateway. Use the current ownership and group policy mechanisms. |
| Principal to hub or spoke PM scope | A new operator-maintained server-side binding keyed by stable gateway principal, role and registered project/domain. Require explicit approval and audited grant, expiry and revocation. Resolve against current session and project entitlement. Gateway admin and attach credentials do not imply a PM binding. |
| Tenant to repository, variant or attached checkout | Tenant registry, provisioning metadata and validated attach mapping. The gateway owns identity. Operators reconcile unknown or conflicting records. |
| Project to hub, registered asset and ticket | Validated workspace topology for registered identity, project declarations for consumption, and the workspace delegation store for actual work. Existing topology and ticket operators own their respective sources. |

Filter the projection server-side by the principal's current tenant and PM scope before calculating counts, producing cursors or serializing results. Invalidate scoped caches and selections on entitlement changes, role switch or logout, then resolve any retained deep link against fresh authorization. A missing or denied target returns the same opaque response and presentation. Within an authorized scope, **absent** means a validated complete source contains no record, while **unavailable** means its coverage or freshness cannot support a conclusion. A denial can be recorded in an operator audit and shown for a known authorized operation, without disclosing a hidden target. Include source time and expiry in accessible evidence detail and downgrade an expired status to unavailable.

The ticket projection permits only opaque reference, authorized requesting project key, authorized receiving hub key, normalized lane and lifecycle status enums, priority enum, coarse created/updated timestamps, and a computed list of permissible action identifiers. Omit any field whose subject lies outside the viewer's scope. Exclude title, body, rationale, comments, actor text, raw IDs where confidential, parent links, private pointers and arbitrary metadata. Resolve ticket actions server-side from the opaque reference and recheck eligibility at execution. Defer attach health UI until its source, status meanings and authorizations have a separate contract.

Default to declared plus observed evidence. Give declaration and observation separate labeled line patterns or icons and textual alternatives, with direction markers and an explicit toggle for routing and operational activity. A role switch replaces the permitted node and edge set before selection is restored. Evaluate a sphere only if a timed pilot of at least ten representative operators finds that it improves cross-domain discovery success by at least ten percentage points over list and 2D while preserving keyboard task completion and focus behavior. Record sample and task order before evaluating.

## Browser architecture

Keep the existing HTML entry points and migrate to native ES modules served by Bun. Extract the team directory, provisioning, chat, artifacts, voice and admin features in vertical slices. Keep `app-helpers.js` as the initial home for pure shared functions. When mounted, each feature owns its DOM listeners and async lifetime. A shared request client handles response validation, structured errors, CSRF headers and authentication expiry. Keep module boundaries testable and use plain DOM for current routes. Reconsider a framework only if maintainers can point to sustained state composition or rendering costs after modularization.

Store active view and filters separately from data caches. Key team data by authenticated principal and tenant, and future session data by the server-issued session ID when supported. Scope preview by tenant and path. Abort obsolete reads with AbortController and guard async results with view-generation IDs. Stop duplicate provisioning polls per tenant. Clear scoped caches, drafts with private contents, object URLs and pending UI effects on sign-out or entitlement loss. Avoid persisting privileged content in local storage.

### Chat, replay and cancellation

- Submit native chat through `POST /tenants/:id/chat`. Keep the active turn's tenant ID fixed at dispatch. Process SSE incrementally, including partial frame boundaries and terminal events. Limit render frequency and update an accessible status region with milestones instead of token-level announcements.
- Separate local stream detach from server cancellation. Team navigation or a network failure detaches the view. Stop calls the existing tenant cancel endpoint for the captured tenant. Reconcile the terminal state against the server response and history, including completion racing with cancellation.
- On reconnect, fetch `/tenants/:id/history` and merge finalized turns with tentative display state using server-provided identifiers where available. Use a versioned additive turn identifier if the current history lacks one needed for deterministic reconciliation. An interrupted stream shows unknown completion until reconciled. Never silently retry turn creation or claim live event resumption without a durable server replay contract.
- Preserve native REST paths and wire formats for OpenAI, Anthropic and Gemini clients. Use additive, documented gateway responses only where existing data cannot support the workflow. Keep chat serialization and process lifecycle in the gateway.

### Concurrent creation and stream ownership

Coalesce duplicate team creation in a tab by provisioning key and use notifications between tabs only as an optimization. The server serializes creation by the authoritative principal/variant key for normal teams and retains the documented shared-team creation semantics. Any new shared-create idempotency key is bound to the authorized principal, operation and payload with a stable response for a repeated key. Verify simultaneous creates from independent tabs and timeout retries against the authoritative result.

Before enabling targeted Stop, assign a server-issued run ID to queued and running turns, bound to tenant and submitting principal. Add a run-scoped cancel contract that authorizes the exact run and distinguishes cancelling a queued item from terminating its active process. A repeated Stop reports the same terminal outcome. Retain the legacy tenant cancel route for existing clients under its existing policy. The new UI does not guess the active run or fall back to tenant-wide cancellation. Recheck authorization on stream delivery using entitlement invalidation and write-time checks, close an affected SSE stream on revocation, and prevent further writes and authorized replay. Where policy permits an administrative stop, audit the actor independently of the run owner. On authorization loss, abort in-flight artifact reads and discard buffered client responses. Recheck access before response headers and when streaming chunks. Bytes already delivered remain subject to the retention and cache policy.

## Operator console

Retain the separate entry point and existing `user` and `admin` semantics. Add an operational landing view that links to existing Users, Groups, Tenants, Policies, Loop, Audit and System views. Build the work queue from already authorized status and audit sources, with filters for provisioning failures, tenant loop eligibility or failures, and other actionable items supported by the APIs. The queue is a navigation view. An item opens its existing detail and owner context.

Keep named policy creation and editing within the current group-policy model. Show inherited and effective values with their sources, including tenant, turn and token limits and allowed variants where defined. Preserve server-side resolution. Separate preview from mutation for group/loop changes and bulk operations. Display partial results per target. Require existing confirmations and permissions for destructive actions and sensitive credential operations. Preserve audit evidence and server-side entitlement checks on every request, including detail, filters and exports.

## Artifact and access boundaries

Use server-enforced tenant ownership and shared-team permissions for history, files, previews, and cancellation. Authorize before path resolution and confine file access to the current tenant root. Render plain text as text and Markdown through a restricted renderer. Keep raw HTML and scripts disabled. Serve unsupported or active file formats as downloads with appropriate content headers. Avoid sharing app cookies with active previews if such previews are later approved, and define a separate isolated origin and content policy for that phase. Preserve upload limits and existing runtime isolation. Keep secrets, cookies and remote credentials out of browser state and logs.

Reference the existing sign-in, CSRF, quota, and loop restrictions rather than duplicating permission logic in the UI. Prevent stale responses or deep links from exposing a previous tenant's content. Do not fetch external assets embedded in artifact previews by default.

Resolve artifacts against the gateway-authorized effective root. For attached tenants, explicitly select the permitted subtree and exclude connector mounts, ticket queues, credentials and sibling paths. Validate canonical path and every component. Open relative to an authorized directory handle using no-follow and beneath-root semantics on supported platforms, then validate the opened descriptor and stream from it without reopening a path. Reject symlinks and untrusted hard-linked files, special files, and any platform/path case where safe resolution cannot be proven. Cover concurrent path replacement in tests. Use server-selected content type, `X-Content-Type-Options: nosniff`, private no-store caching for protected content, disposition appropriate to preview or download, and restrictive CSP for application-rendered previews. Prevent user-controlled header injection. Test revoked permissions during a download.

## Stages and acceptance

| Stage | Scope and exit check |
|---|---|
| 1. Shared shell and request lifecycle | Add the token sheet, accessible primitives, request wrapper, and per-feature state scopes. Existing endpoints and login flows pass. A delayed response from Team A cannot paint Team B. |
| 2. Atlas, chat and artifact navigation | Migrate the end-to-end workflow. Verify team creation and re-entry, personal/shared visibility, duplicate poll prevention, partial SSE frames, switch-mid-stream, Stop/completion races, network disconnect and history reconciliation. Verify draft and focus restoration. |
| 3. Operator work queue and policies | Reuse authorized admin views and named policy sources. Compare effective policy with existing server output. Verify non-admin denial and preview/confirm/partial-failure semantics against fixtures. |
| 4. Atlas support topology and delegation preview | Add scoped read models for providers, declared and observed evidence, and permitted queue states. Verify the co-architect to co-design domain and accessibility-audit asset minimums independently. Test missing source, expired lease, same-name isolation, cross-spoke denied deep links, queue redaction, and 2D/list parity. Confirm normal team creation and attach behavior remain compatible. |
| 5. Preview and controlled default rollout | Test desktop and narrow mobile, keyboard-only use, screen-reader announcements, contrast, focus, 200% zoom and reduced motion against WCAG 2.1 AA. Include loading, empty, expired login, provisioning failure, streaming disconnect, blocked artifact and oversized preview. Record unresolved areas and measurements before enabling by default. |

Keep the existing application entry point available during migration behind an operator-controlled rollout choice. Revert the UI route selection if navigation, streaming, permissions or artifact verification regresses. Preserve tenant data and the runtime API so a rollback does not need an on-disk migration. Verify account and provider API compatibility, authorization, and workspace state before retiring the previous UI.

### Proposed rollout criteria

Validate on a ten-account pilot across normal users, shared-team members, scoped hub and spoke operators, and administrators. Run at least 50 scripted end-to-end scenarios against both entry points, including mixed old and new tabs sharing a session. Require all authorization, CSRF, sign-out propagation, Stop ownership and artifact containment cases to pass. Require at least 95% success across other core workflow trials and p95 team-switch latency within 20% of the current shell on the same fixture and device. Confirm these thresholds before recruitment. One confirmed access leak, cross-run cancellation, or unrecoverable tenant-state corruption triggers immediate UI rollback. Otherwise revert the rollout flag when the pilot falls below the agreed targets. Mixed entry points must issue the same supported CSRF markers, obey session expiry and revocation, and clear local privileged state on sign-out. Retest legacy entry and provider protocol paths after any rollback.

## References

- [Service design](2026-09-27-co-workspace-service-design.md)
- [Hardening](2026-09-27-co-workspace-phase2-hardening-design.md)
- [Usability design](2026-09-28-co-workspace-usability-wave-design.md)
- [Operational readiness](2026-12-08-co-workspace-operational-readiness-design.md)
- [Service routes and behavior](../../services/co-workspace/README.md)
- [Current application](../../services/co-workspace/web/index.html)
- [Operator console](../../services/co-workspace/web/admin.js)
- [Shared helpers](../../services/co-workspace/web/app-helpers.js)
- [Gateway state](../../services/co-workspace/src/state.ts)
- [Hub operator guide](../guides/hub-operator-guide.md)
- [Workspace topology registry](../workspace-schema.json)
- [Hub consolidation design](2026-11-01-hub-consolidation-design.md)
- [Gateway attach design](2026-11-01-coworkspace-attach-mode-design.md)
