# Co-workspace architecture and UI

**Status:** Proposed
**Scope:** The browser application and operator console served by the existing Bun gateway.

## Current model

The gateway provisions a variant team as a tenant project and runs Hermes turns inside that project. The team picker uses tenant IDs. The SQLite registry tracks provisioned tenants, including ownership and the principal/variant creation key. A chat is the user-facing session over the team's persisted history. The native creation endpoint is named `POST /sessions` and creates or returns a team. Product navigation must retain that distinction. Introduce an independent session picker only when the server exposes distinct, authorized session IDs and history for them.

Use **Atlas** as the proposed label for the administrator's team index, if the product keeps that name. Atlas covers the team index, hub and spoke exploration, typed relationships, evidence, and delegation history. Atlas and the operator console are visible to administrators only, and the server enforces this (see [Admin-only access](#admin-only-access)). Owner decision: members and shared-team members use the same team switcher, and the server scopes it to the teams each principal can access. There is no Atlas domain entity in the reviewed service. The workspace boundary, file visibility, team lifecycle, and membership continue to come from the tenant and its existing policies.

The current UI consists of an inline application in `web/index.html`, separate login and admin entry points, `web/admin.js`, and reusable functions in `web/app-helpers.js`. Bun gateway state includes the tenant and user stores, provisioning promises, per-tenant chat locks, active processes, and turn history. Preserve these responsibilities and the native and provider-compatible protocol routes.

## User experience

| Surface | Behavior |
|---|---|
| Sign-in | Preserve supported sign-in and account recovery. Restore the authorized destination after login. Drop a saved Atlas or console destination silently for non-admins, who land in the workspace. Show expired-session and denied-access states with clear next actions. |
| Team switcher | List only the teams the user can access, pinned teams first and then most recent, with a visible shared marker, initials avatars and server-backed search. Open it as a Cmd/Ctrl-K command palette with full keyboard navigation. Create a team by choosing a variant and optional name. Open an attached session only where the existing attach policy already grants the user access. The switcher never performs attach or holds attach keys. Show provisioning, ready and failed status chips independently for each team. Switch optimistically: show the target team's shell at once, and render its data only after the authorized response for that team arrives. Empty results distinguish an empty account from a search with no matches. The team, session and artifact flow is unchanged. |
| Atlas and operator console | Administrators only. Non-admin users see no Atlas or console navigation, and a direct link redirects them to the workspace. See [Admin-only access](#admin-only-access). |
| Team and current chat | Keep team name and status visible. Restore recent turns before enabling context-sensitive actions. Keep the composer draft scoped to the selected team. Show queued, streaming, stopped, complete and disconnected states only when supported by the underlying signals. |
| Artifacts | Open the current team's files and history beside chat on wide displays. On narrow displays, use an independently navigable full-width view and restore selection, scroll and focus when returning. Provide a recoverable error or safe download when preview fails. |

Prefer a desktop layout with team navigation, chat and an optional artifact panel. On mobile, prioritize the composer and active view, and make the team switcher and artifacts reachable from the same header. Reuse accessible buttons, alerts, dialogs, menus, tabs, status labels and table controls. Establish CSS tokens for typography, spacing, color, focus, surfaces, and responsive widths. Use text with status color, and honor reduced-motion and text-zoom preferences.

## Atlas hub and spoke navigation

The local Skill Graph Dashboard's Explore view provides a concrete interaction reference. Its shell exposes a pinned snapshot and freshness indicators, Structure and Hub support modes, direction and evidence filters, a selected-item evidence panel, and an equivalent list. Apply that navigation pattern to operational teams. Keep chat as a separate destination and preserve the path back to the originating team. Opening a team's chat from Atlas uses the administrator's existing tenant entitlement, and Atlas grants no extra access. Start with a list and a compact 2D relationship view. A sphere is optional after pilot data shows that a larger topology benefits from it.

In Atlas, open a team as a spoke and inspect its available support providers. Selecting a provider shows domain, current support status, source revision, and related asset evidence. Switching to a hub view shows authorized requesting projects and work items. Use a shared selection panel with relation, direction and evidence controls, stable deep links, and a keyboard-selectable list. On small screens, open the panel as a dedicated view. Keep hub support, team membership, template delivery, and governance ownership distinct. A hub supplies domain services, the spoke owns its project and routine QA, and the workspace-root PM adjudicates inter-project conflict.

### Admin-only access

Atlas and the operator console use the gateway's existing `admin` semantics. The UI hides them from other users, but the server is authoritative. The gateway checks the admin role on every Atlas, projection and admin request and stream. It checks before it evaluates the Atlas flag, resolves the target, runs queries, computes counts or sends response headers. Responses depend on the request kind.

| Request | Response |
|---|---|
| Signed-out API request | `401`, as for other gateway APIs. |
| Signed-in non-admin API request | `403` with a uniform body and no data. |
| Non-admin page navigation, including a cached or bookmarked deep link | Redirect to the workspace without a target-specific message. A signed-out navigation passes through sign-in first. |
| Saved Atlas or console destination after login | Restored for administrators. Dropped silently for non-admins. |

The uniform `403` is identical whether or not the target exists, so it reveals no team, ticket, user or project. This existence rule protects targets. It does not hide the existence of the admin and Atlas routes themselves. Serve Atlas and admin modules only from the admin entry point, so the user bundle carries no Atlas routes. This is defense in depth, not the control.

The admin role is a single global role. There is no per-admin entitlement scope. Every administrator sees all tenants and teams, hubs, members, runs and delegation history, so two administrators see identical Atlas data. "Account administrators" and "account/session administrators" in this document refer to this same admin role. Because administrators read everything, the controls are field-level minimization and read auditing (see [Admin user awareness](#admin-user-awareness)), not data scoping.

Hub and spoke PMs and ordinary members cannot open Atlas or its ticket projection. The current UI gives PMs no topology view, so this decision removes nothing. PMs keep their existing work through the `delegate-to-hub` skill, the hub ticket-queue workflow and the [hub operator guide](../guides/hub-operator-guide.md). Administrators review delegation history in Atlas and the admin views. Atlas adds no role and no PM binding. A PM-facing "my hub queue" view outside Atlas is future work that needs its own review.

The gateway keeps a per-principal entitlement version. It changes on every admin-role grant or revocation, every entitlement change and logout. Each admin session, stream, cursor and pinned-projection handle records the version it was issued under. The server compares that version with the current one on every admin request and every SSE heartbeat. Admin streams send heartbeats at most 5 seconds apart, and the server closes a revoked stream within 5 seconds of revocation. After a mismatch the server rejects the request with the response for the new state. It also invalidates cursors and pinned-projection handles issued under the old version. The client closes open Atlas views, clears selections, scoped caches and retained deep links, and returns to the workspace. It notifies other tabs through `BroadcastChannel`, with a `storage` event fallback, and they do the same. Logout follows the same path.

Send `Cache-Control: no-store` and `Vary: Cookie` on every admin and Atlas response, including the admin HTML. Register no service worker on the admin entry point. When a `pageshow` event reports `persisted`, the admin entry point hides content and re-checks authorization before it renders again.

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

Start with read-only authorized status for administrators and links to the existing operations workflow. Outside Atlas, nothing changes for PMs (see [Admin-only access](#admin-only-access)). Spoke PMs file and track through the existing delegation tooling. Hub PMs triage their own provider queue, follow registered lanes and priority rules, and route a required mid-delegation approval back to the authorized spoke approver. The workspace-root store remains the authoritative ticket store and the hub ticket-queue mount is an execution boundary. Display only allowlisted ticket metadata and action eligibility. Exclude bodies, evidence attachments, credentials, private pointers, sensitive incident records, and authorization materials from this projection. Drill-down access checks the global admin role at query time and returns only the allowlisted fields. Knowledge of a ticket ID confers no access.

Attach mode is a distinct existing gateway pathway for authorized spoke work on a hub checkout. `POST /sessions` accepts `attach_dir` or `existing_project` under that contract. The gateway derives the spoke identity from its verified scoped key and enforces Docker bind-mode requirements and attach caps. Keep attach keys out of browser clients and keep the general team creator on normal provisioning. Distinguish detach from tenant deletion and preserve the gateway's refusal of full delete for attached tenants. Any future in-app filing, approval or attach action requires a separately reviewed authorization contract that calls the existing operations layer with authenticated identity, audit and idempotency.

### Identity, visibility and evidence contract

| Mapping | Authority and change owner |
|---|---|
| Browser session to gateway principal | Verified gateway session and user store. Account/session administrators revoke access through the existing gateway account lifecycle. |
| Principal to tenant and shared team access | Tenant registry and effective membership policy, evaluated by the gateway. Use the current ownership and group policy mechanisms. |
| Principal to Atlas and operator console access | Existing gateway `admin` semantics in the user store, checked server-side on each request and stream. The role is global and carries no per-admin scope. Account administrators grant and revoke the role through the existing account lifecycle. Hub or spoke PM roles do not grant Atlas access. The admin role does not assign a PM role. Attach credentials imply neither. |
| Tenant to repository, variant or attached checkout | Tenant registry, provisioning metadata and validated attach mapping. The gateway owns identity. Operators reconcile unknown or conflicting records. |
| Project to hub, registered asset and ticket | Validated workspace topology for registered identity, project declarations for consumption, and the workspace delegation store for actual work. Existing topology and ticket operators own their respective sources. |

The server checks the global admin role first, then returns the full data set. Counts, cursors and serialized results cover all tenants and teams, and field-level minimization still applies. Non-admin responses, revocation and cursor invalidation follow [Admin-only access](#admin-only-access). Resolve any retained deep link against fresh authorization. A target that does not exist returns a normal `404`, and only administrators ever receive it. For administrators, **absent** means a validated complete source contains no record, while **unavailable** means its coverage or freshness cannot support a conclusion. A non-admin denial can be recorded in an operator audit without disclosing whether the target exists. Include source time and expiry in accessible evidence detail and downgrade an expired status to unavailable.

The ticket projection permits only opaque reference, authorized requesting project key, authorized receiving hub key, normalized lane and lifecycle status enums, priority enum, coarse created/updated timestamps, and a computed list of permissible action identifiers. Delegation actors appear only as described in [Admin user awareness](#admin-user-awareness). The allowlist is the same for every administrator. Exclude title, body, rationale, comments, free-text actor fields, raw IDs where confidential, parent links, private pointers and arbitrary metadata. Resolve ticket actions server-side from the opaque reference and recheck eligibility at execution. Defer attach health UI until its source, status meanings and authorizations have a separate contract.

Default to declared plus observed evidence. Give declaration and observation separate labeled line patterns or icons and textual alternatives, with direction markers and an explicit toggle for routing and operational activity. Evaluate a sphere only if a timed pilot of at least ten representative administrators finds that it improves cross-domain discovery success by at least ten percentage points over list and 2D while preserving keyboard task completion and focus behavior. Record sample and task order before evaluating.

### Admin user awareness

Atlas and the admin views show how users relate to teams. All of these views are read-only.

| View | Content and source |
|---|---|
| Members and roles | Members of each team, with role and grant source: ownership, group membership, shared-team policy or admin role. The source is the tenant registry and effective membership policy. |
| Runs | The current run owner, plus active and queued runs for each team. This uses the server-issued run ID bound to the submitting principal (see [Concurrent creation and stream ownership](#concurrent-creation-and-stream-ownership)). Show unknown until that contract exists. |
| Delegation history | Requested, approved and closed actors, each with a coarse timestamp. Show a gateway principal only where an authoritative mapping exists. Otherwise show the recorded role label or unknown. |
| Per-user lens | What one user can access and why: each team and admin capability with its grant source. Changes link to the existing Users, Groups and Policies screens. |

Identify every user, including the run owner and delegation actors, by display name and role only. Atlas never shows email, which appears only on the existing admin user screens, and shows no free-text fields. Because every administrator can read all of this data, the server audit-logs each admin read. Audited reads are per-user lens views, team member lists, delegation history, user and member searches, and exports. Each record captures the administrator, the subject user or team (or the search terms or export scope), and the time. Admin-read records follow the existing audit retention period, and no admin view can edit or delete them. Impersonation ("view as user") is out of scope. The per-user lens describes grants and never acts as that user. Paginate user and member lists and search them on the server. User search requires at least two characters and has a per-administrator rate limit. Do not load a full user roster into the browser. Lens and member views show an "as of" time and refresh after a policy edit. Atlas makes no changes. Grants, revocations and policy edits go through the existing policy screens and their confirmations and audit. Revocation behavior follows [Admin-only access](#admin-only-access).

## Browser architecture

Keep the existing HTML entry points and migrate to native ES modules served by Bun. Extract the team switcher, provisioning, chat, artifacts, voice, admin and Atlas features in vertical slices. Only the admin entry point mounts the admin and Atlas slices. Keep `app-helpers.js` as the initial home for pure shared functions. When mounted, each feature owns its DOM listeners and async lifetime. A shared request client handles response validation, structured errors, CSRF headers and authentication expiry. Keep module boundaries testable and use plain DOM for current routes. Reconsider a framework only if maintainers can point to sustained state composition or rendering costs after modularization.

Store active view and filters separately from data caches. Key team data by authenticated principal and tenant, and future session data by the server-issued session ID when supported. Scope preview by tenant and path. Page the team switcher, Atlas team index, delegation history and work queue with server cursors over a stable sort that ends in a unique key. Bind each cursor to the principal and entitlement version, and reject it after either changes. Abort obsolete reads with AbortController and guard async results with view-generation IDs. Stop duplicate provisioning polls per tenant. Clear scoped caches, drafts with private contents, object URLs and pending UI effects on sign-out or entitlement loss. Avoid persisting privileged content in local storage.

### Chat, replay and cancellation

- Submit native chat through `POST /tenants/:id/chat`. Keep the active turn's tenant ID fixed at dispatch. Process SSE incrementally, including partial frame boundaries and terminal events. Limit render frequency and update an accessible status region with milestones instead of token-level announcements.
- Separate local stream detach from server cancellation. Team navigation or a network failure detaches the view. Stop calls the existing tenant cancel endpoint for the captured tenant. Reconcile the terminal state against the server response and history, including completion racing with cancellation.
- On reconnect, fetch `/tenants/:id/history` and merge finalized turns with tentative display state using server-provided identifiers where available. Use a versioned additive turn identifier if the current history lacks one needed for deterministic reconciliation. An interrupted stream shows unknown completion until reconciled. Never silently retry turn creation or claim live event resumption without a durable server replay contract.
- Preserve native REST paths and wire formats for OpenAI, Anthropic and Gemini clients. Use additive, documented gateway responses only where existing data cannot support the workflow. Keep chat serialization and process lifecycle in the gateway.

### Concurrent creation and stream ownership

Coalesce duplicate team creation in a tab by provisioning key and use notifications between tabs only as an optimization. The server serializes creation by the authoritative principal/variant key for normal teams and retains the documented shared-team creation semantics. Any new shared-create idempotency key is bound to the authorized principal, operation and payload with a stable response for a repeated key. Verify simultaneous creates from independent tabs and timeout retries against the authoritative result.

Before enabling targeted Stop, assign a server-issued run ID to queued and running turns, bound to tenant and submitting principal. Add a run-scoped cancel contract that authorizes the exact run and distinguishes cancelling a queued item from terminating its active process. A repeated Stop reports the same terminal outcome. Retain the legacy tenant cancel route for existing clients under its existing policy. The new UI does not guess the active run or fall back to tenant-wide cancellation. Recheck authorization on stream delivery using entitlement invalidation and write-time checks, close an affected SSE stream on revocation, and prevent further writes and authorized replay. Where policy permits an administrative stop, audit the actor independently of the run owner. On authorization loss, abort in-flight artifact reads and discard buffered client responses. Recheck access before response headers and when streaming chunks. Bytes already delivered remain subject to the retention and cache policy.

## Operator console

Retain the separate entry point. The console requires `admin`, and `user` semantics apply only to the workspace entry point. "Account administrators" are holders of this same admin role. Atlas lives in this entry point behind the same admin gate (see [Admin-only access](#admin-only-access)). Add an operational landing view that links to Atlas, the admin user-awareness views and the existing Users, Groups, Tenants, Policies, Loop, Audit and System views. Build the work queue from already authorized status and audit sources, with filters for provisioning failures, tenant loop eligibility or failures, and other actionable items supported by the APIs. The queue is a navigation view. An item opens its existing detail and owner context.

Show a persistent "Admin mode" indicator in the console header, with the data's as-of time and source freshness. Persist filter chips in the URL and let administrators save named views. URLs and saved views hold filter definitions only, never result data, and every load re-authorizes. Offer a density toggle and skeleton loading states. A "Why does this user have access?" action opens the grant-source explanation from the per-user lens.

Keep named policy creation and editing within the current group-policy model. Show inherited and effective values with their sources, including tenant, turn and token limits and allowed variants where defined. Preserve server-side resolution. Separate preview from mutation for group/loop changes and bulk operations. Display partial results per target. Require existing confirmations and permissions for destructive actions and sensitive credential operations. Preserve audit evidence and server-side admin-role checks on every request, including detail, filters and exports. Searches and exports write the admin-read audit records described in [Admin user awareness](#admin-user-awareness).

## Artifact and access boundaries

Use server-enforced tenant ownership and shared-team permissions for history, files, previews, and cancellation. Authorize before path resolution and confine file access to the current tenant root. Render plain text as text and Markdown through a restricted renderer. Keep raw HTML and scripts disabled. Serve unsupported or active file formats as downloads with appropriate content headers. Avoid sharing app cookies with active previews if such previews are later approved, and define a separate isolated origin and content policy for that phase. Preserve upload limits and existing runtime isolation. Keep secrets, cookies and remote credentials out of browser state and logs.

Reference the existing sign-in, CSRF, quota, and loop restrictions rather than duplicating permission logic in the UI. Prevent stale responses or deep links from exposing a previous tenant's content. Do not fetch external assets embedded in artifact previews by default.

Resolve artifacts against the gateway-authorized effective root. For attached tenants, explicitly select the permitted subtree and exclude connector mounts, ticket queues, credentials and sibling paths. Validate canonical path and every component. Open relative to an authorized directory handle using no-follow and beneath-root semantics on supported platforms, then validate the opened descriptor and stream from it without reopening a path. Reject symlinks and untrusted hard-linked files, special files, and any platform/path case where safe resolution cannot be proven. Cover concurrent path replacement in tests. Use server-selected content type, `X-Content-Type-Options: nosniff`, private no-store caching for protected content, disposition appropriate to preview or download, and restrictive CSP for application-rendered previews. Prevent user-controlled header injection. Test revoked permissions during a download.

## Stages and acceptance

| Stage | Scope and exit check |
|---|---|
| 1. Shared shell and request lifecycle | Add the token sheet, accessible primitives, request wrapper, and per-feature state scopes. Existing endpoints and login flows pass. A delayed response from Team A cannot paint Team B. |
| 2. Team switcher, chat and artifact navigation | Migrate the end-to-end workflow. Verify that the switcher lists only accessible teams for members and shared-team members, including pinned, recent, search and permitted attached sessions. Verify stable cursor pagination, Cmd/Ctrl-K keyboard navigation, and that an optimistic switch never paints another team's data. Verify that the user bundle and navigation contain no Atlas or console entry. Verify team creation and re-entry, personal/shared visibility, duplicate poll prevention, partial SSE frames, switch-mid-stream, Stop/completion races, network disconnect and history reconciliation. Verify draft and focus restoration. |
| 3. Operator work queue, policies and admin user awareness | Reuse authorized admin views and named policy sources. Compare effective policy with existing server output. Verify preview/confirm/partial-failure semantics against fixtures. Verify member, role and grant-source views, the per-user lens, and run-owner views against server fixtures. Verify server-side cursor pagination, the two-character search minimum and the search rate limit. Verify that email appears only on existing admin user screens and that Atlas shows no email or free text. Verify that each per-user lens view, member list read, delegation history read, user or member search and export writes an audit record. Each record holds the administrator, subject or query scope and time, under the existing audit retention. Verify the "as of" time and refresh after a policy edit. Confirm that no "view as user" route exists and that Atlas exposes no mutation. |
| 4. Atlas support topology and delegation history (admin-only) | Add admin-gated read models for providers, declared and observed evidence, queue states and delegation actors. Verify the co-architect to co-design domain and accessibility-audit asset minimums independently. Test missing source, expired lease, same-name isolation, queue redaction, and 2D/list parity. Verify that two different administrators receive identical Atlas data, including lists, counts, cursors and detail, for the same snapshot. Verify that a nonexistent target returns `404` to administrators. Confirm normal team creation and attach behavior remain compatible. |
| Negative access gate (from stage 1) | Applies to existing admin routes from Stage 1, and to each Atlas and projection route as it lands in Stages 3-4. For non-admin accounts, including hub and spoke PMs, verify `403` with a uniform body and no data on every such route. Verify `401` for signed-out API requests. Include direct URLs, cached and bookmarked deep links, and existing versus nonexistent targets. Verify identical status, body, headers and counts. For timing, send at least 200 requests per class and find no statistically significant difference (two-sided, α = 0.05). Verify that non-admin navigation redirects to the workspace and that a non-admin login drops a saved admin destination. Verify `403` for non-admins with the Atlas flag on and off. Verify `no-store` and `Vary: Cookie` headers, no admin service worker, and an auth re-check on a `pageshow` restore. Revoke an admin during an open SSE stream, during a paginated read, and with a second tab open. Within 5 seconds, verify that streams close and Atlas views close in both tabs. Also verify that caches and selections clear, old cursors and pinned-projection handles fail, and later requests return `403`. |
| 5. Preview and controlled default rollout | Test desktop and narrow mobile, keyboard-only use, screen-reader announcements, contrast, focus, 200% zoom and reduced motion against WCAG 2.1 AA. Cover the team switcher, Atlas list and 2D views, the selection panel, paginated user lists, and the revocation and redirect states. Include loading, empty, expired login, provisioning failure, streaming disconnect, blocked artifact and oversized preview. Record unresolved areas and measurements before enabling by default. |

Keep the existing application entry point available during migration behind an operator-controlled rollout choice. Give Atlas its own operator-controlled flag inside the admin entry point. The gateway checks the admin role before the flag, so non-admins always receive the responses in [Admin-only access](#admin-only-access), whatever the flag state. With the flag off, administrators get a "disabled" page on navigation and `404` from Atlas APIs. The team switcher and existing admin views keep working. Revert the UI route selection if navigation, streaming, permissions or artifact verification regresses. Preserve tenant data and the runtime API so a rollback does not need an on-disk migration. Verify account and provider API compatibility, authorization, and workspace state before retiring the previous UI.

### Proposed rollout criteria

Validate on a ten-account pilot:

- three ordinary users with personal teams only
- two shared-team members, one with a permitted attached session
- two non-admin hub or spoke PM accounts, to confirm Atlas denial while their existing delegation work continues
- two administrators, to confirm they see identical Atlas data
- one administrator whose admin role is revoked during an active Atlas session

Run at least 50 scripted end-to-end scenarios against both entry points, including mixed old and new tabs sharing a session. Require all authorization, CSRF, sign-out propagation, Stop ownership and artifact containment cases to pass. Require every case in the negative access gate to pass. Require at least 95% success across other core workflow trials and p95 team-switch latency within 20% of the current shell on the same fixture and device. Confirm these thresholds before recruitment. One confirmed access leak, cross-run cancellation, or unrecoverable tenant-state corruption triggers immediate UI rollback. A non-admin response that returns any Atlas or admin data or existence signal counts as an access leak. So does an admin view, stream, cursor or pinned-projection handle that survives revocation beyond the 5-second bound. Either case also turns off the Atlas flag. Otherwise revert the rollout flag when the pilot falls below the agreed targets. Mixed entry points must issue the same supported CSRF markers, obey session expiry and revocation, and clear local privileged state on sign-out. Retest legacy entry and provider protocol paths after any rollback.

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
