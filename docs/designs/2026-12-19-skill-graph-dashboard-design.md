# Integrated Skill Graph Dashboard

- **Status:** Implemented
- **Date:** 2026-12-19
- **Scope:** Workspace-root dashboard for graph exploration, project comparison, and history, with staged opt-in ingestion from independently cloned projects.

## Context and outcome

The root `deg/v2` snapshot contains 1,423 nodes and 3,642 edges at review time. Scoped IDs identify individual nodes. Capability keys, content hashes, versions, and source paths support cross-project comparisons. The fleet reporter reads project projections and emits separate structure and history pages. It also reports hub-candidacy fan-in. Fan-in measures distribution and does not establish a service-provider or delegation relationship.

A reviewer should be able to find a skill, trace its direct dependencies and users to source evidence, compare a project copy or declared canonical consumption, and inspect a relevant historical change in one session. Trail-Code provides a reference for search-to-focus, directional neighborhoods, and scoped results. The dashboard uses workspace-specific graph and governance sources.

## Service and data contract

1. Reuse the current generator, verifier, compatibility reader, and fleet aggregation functions. Extract presentation-neutral history and structure models from the fleet reporter. Read existing graph and metrics files during transition.
2. Build a local projection per configured repository. Attach a stable repository key to each scoped graph ID across repositories. Keep capability keys for grouping, hashes for content comparison, and original edge types and evidence for drill-down. Missing hashes produce an unknown comparison.
3. Publish immutable validated snapshots with schema version, collection time, per-source revision and status, and a snapshot ID. Refresh changed inputs, build into a temporary index, and swap the active snapshot atomically. Keep the previous usable snapshot on failure and surface its age and the failed source. Historical aggregate-only snapshots support trend queries. Show historical node-level diffs only when both graph snapshots exist.
4. Serve one local web app with read-only, snapshot-pinned APIs. Start with a local file-backed index and in/out adjacency maps. Bind to loopback by default and read configured roots only. A later hosted service requires authenticated project-scoped access on the server, including search, comparisons, aggregates, historical views, and source links. Shared caches must respect the same scope.
5. Retain existing static exports through migration. Compare representative results with both HTML reports before switching the default entry point. Keep the current report commands and snapshot formats compatible while the dashboard is introduced.

| Query | Response |
|---|---|
| `GET /api/snapshots` | Available snapshots, supported detail levels, and source coverage |
| `GET /api/search` | Paged scoped nodes and capability matches |
| `GET /api/neighborhood` | Typed and directed subgraph, bounded depth and edge count, truncation indicators |
| `GET /api/compare` | Project-by-capability cells with declared, observed, and version-comparison evidence |
| `GET /api/changes` | Snapshot diff or supported aggregate changes, with unavailable-detail states |
| `GET /api/topology` | Authorized project, hub, and registered-asset relationships, including evidence and freshness |

Require snapshot IDs for data queries and expose source revision and repository-relative paths where authorized. Treat missing, invalid, stale, and excluded inputs as explicit states. Resolve source links inside configured roots.

## Hub-and-spoke topology

Add a dashboard projection alongside the current skill graph. Load `hub_topology.hubs` and `hub_topology.entries` from the workspace schema and reuse the existing topology validator. Model a hub as a provider role associated with a project. A project can also be a spoke in another domain. Keep an asset registry node keyed by domain and asset so categories such as scripts remain visible even when a skill graph has no matching node.

| Proposed relation | Direction and evidence |
|---|---|
| `provides` | Hub → registered asset. Use the registry domain, provider, category, version and canonical path. Resolve a canonical skill node by scoped identity and path when present. |
| `declared_consumer` | Spoke project → registered asset. Use registry `consumers[]` and its asset-level minimum version. Show conflicts with comparable delivery evidence. |
| `consumes_domain` | Spoke project → hub. Use the project `variant.json` `hub.consumes` domain declaration and domain-level minimum version. |
| `observed_installation` | Project → concrete scoped node. Cite the inspected project graph or existing delivery resolver evidence. Compare version and hash when available. Canonical-only doctrine consumption can be valid without a local copy. |
| `delegation_route` | Spoke project → hub. Use operator-defined routing and explicit policy evidence. Show an eligible route separately from hub availability and actual use. |
| Delegation activity | Optional project-to-hub aggregate from authorized operational records. Publish only approved coarse counts, subject to visibility and small-count suppression. Exclude ticket bodies, private pointers, authorization records, and private incident data. |

Template delivery remains a separate graph dimension. A matching name, shared hash, or large fan-in does not establish a provider, consumer declaration, or routing relationship. A missing registry, manifest, or checkout yields unknown coverage for that source. Availability, if added, comes from the hub lifecycle source and carries expiry. Keep service support distinct from project ownership and preserve spoke PM accountability.

Use the `co-architect` and `co-design` declarations as the initial real-data fixture. The variant manifest declares domain consumption of `co-design` with minimum version 1.0.0. The registry separately lists `co-architect` as a consumer of the `accessibility-audit` asset with minimum version 1.1.0. Store the manifest assertion as a domain-scoped project-to-hub link and the registry assertion as an asset-scoped link. Evaluate each version constraint at its declared scope. Open the canonical source and verify that expressing these declarations does not require a local duplicate or assert an observed installation.

## Interaction design

Shared shell with search, project scope, snapshot selector, and **Explore**, **Compare**, and **History** tabs. Preserve selection, filters, and snapshots in deep links. A details panel shows the selected item's scope, version, declared versus observed status, typed relationships, and source evidence. Compare uses a project-by-capability matrix. History filters changes by the current selection and opens each side in its corresponding snapshot.

### 3D sphere

- Place project regions on a sphere using stable registry and project keys. Keep coordinates stable across snapshots and hide filtered regions in place. Start at project and hub level. Offer **Structure** and **Hub support** views with independent relation filters.
- In Structure, bundle cross-project links and expand a selected region to its local graph. In Hub support, identify provider regions with a shape and label. Show bundled declared-consumption links and separately toggle delegation routes. Show counts, direction, and relation labels on focused links. Use an evidence legend and avoid relying on color alone.
- Drag to orbit and scroll or pinch to zoom. Provide keyboard-operable zoom, reset, search, and list navigation. Search or selection focuses a region or node. Expand only its bounded neighborhood, dim surrounding nodes, hide distant labels, and show the active links and source records in the panel. Escape clears focus. Back restores the previous camera and selection. Show individual nodes as small, discrete dots in both the fleet overview and a project's local 3D graph. Vary dot size and opacity subtly with depth so nearby nodes are easier to pick. Keep the selected node, its label and relevant directed edges prominent. Show the hovered node's name without changing selection. Provide the same identification and selection through focusable list entries and 2D controls.
- Offer 2D directional neighborhoods and a sortable table with the same filters, selected node, evidence, and deep links. Use the table when WebGL is unavailable. Honor reduced motion with instant focus changes. Reach nodes on the far side through search or the keyboard list.
- Load summary bundles before fine-grained nodes, cap visible labels and links, and offer expansion on demand. Benchmark on the real root graph and the authorized fleet. Proposed release targets on the documented reference workstation are 30 fps median during orbit and under 200 ms p95 for warmed selection-to-visible-feedback. Record fixture, device, and measurement method. Lower rendering detail when thresholds are missed.

### Orbit and motion controls

The visible 3D sphere starts a slow horizontal orbit in Explore under normal motion preferences. Use the demo's approximately 37-second rotation as the initial reference for production tuning. Provide an explicit, keyboard-operable **Pause rotation** or **Play rotation** control backed by one shared preference for the overview and the project's 3D view. Start paused when reduced motion is requested. Pause when the operating-system setting changes to reduced motion and require explicit Play to restart.

Suspend the animation loop during pointer drag, when the sphere leaves the viewport, while the page is hidden, and in 2D, list, Compare, and History views. On resume, reset the animation clock so there is no catch-up jump. Automatic orbit changes the camera angle only. It preserves selected node, filters and project context. A manual pause survives navigation between overview and project views. Use labels, direction markers, and a keyboard-operable list to communicate relationships and support selection at any angle.

The synthetic Canvas 2D demo is an interaction reference for dot styling and motion. Verify production performance and accessibility on the Three.js/WebGL implementation and with the production graph fixtures.

### Project drill-down

From the sphere, activate a project region to open its snapshot-pinned graph. Preserve the parent camera and selection for Back. Load agents and skills in that project's repository scope, including distinct nodes for same-named skills. Show declared agent requirements and ownership through their original relation types and source paths. Display observed usage only when a permitted, project-scoped source measures the agent–skill pair. Missing observation is unknown. Public weekly capability aggregates cannot establish an agent–skill edge.

Select an agent to view the skills it requires or uses. Select a skill to view its dependent agents. Provide incoming, outgoing and both-direction filters and a declared/observed selector with an evidence label. Keep the same selection in the 2D graph, accessible list and detail panel. Support search, keyboard focus, and a link that carries project, snapshot, node and filters. Enforce project authorization before returning nodes, relations, source paths, or counts. Public external cohort regions open aggregate views only. Verify same-name isolation, stale snapshots, denied direct links, and keyboard-only navigation from project to evidence and back.

### 3D rendering and computation

Use Three.js with WebGL as the Phase 4 rendering baseline. Keep camera control, picking, rendering, and accessible DOM state on the main thread. Precompute stable region positions and summary bundles when publishing the graph snapshot. Derive placement from versioned project and region keys. Preserve positions for retained keys and allocate new regions deterministically. Publish only the projection authorized for the viewer. Load summaries first, then fetch bounded neighborhoods on demand. Use a TypeScript worker for any remaining CPU-intensive layout or bundle updates. Pass typed arrays with transferable buffers where practical. Tag responses by snapshot and selection generation, and discard results after the selection or snapshot changes.

Consider a WebAssembly module only inside that worker and only for a profiled layout or bundle kernel. Keep the worker protocol, inputs, output ordering, cancellation behavior, geometry contract, and Three.js rendering path identical. Batch calls across the JS–WebAssembly boundary and account for copies into linear memory. Load the module on demand after capability detection. Keep the TypeScript worker as the fallback for unsupported environments, worker initialization or module failure, and performance regressions. If a worker is unavailable, use precomputed summaries with 2D and table navigation. The separate WebGL fallback still applies.

Run SVD, PageRank, and eigenvector analysis in the service by default. Publish only authorized, suppression-checked analytical outputs. Browser-side analysis can be evaluated for explicitly selected bounded local data or already released aggregate inputs. Keep it off the main thread and apply the same reproducibility rules. Never send underlying protected rows to the client for enrichment.

### WebAssembly verification and adoption gate

1. Profile the precomputed layout plus TypeScript worker baseline first. Use a pinned root snapshot, a representative authorized fleet snapshot, and a synthetic stress fixture. Run the same recorded sequence for both engines. Open the overview, orbit and zoom, search and select a project, expand its neighborhood, switch relation and cohort filters, and switch snapshots.
2. Hold layout algorithms, geometry, browser and hardware constant within each comparison. Test an agreed reference laptop and lower-spec supported device. Run at least 30 comparable sessions per path for the pilot protocol, alternating order. Separate cold starts with uncached assets and a fresh worker from warm runs. Record browser and device versions, dataset sizes, run counts and spread.
3. Record median orbit fps, frame-time p95, dropped frames and main-thread long tasks. Measure selection-to-visible-feedback p95 and mark both interaction start and first visible feedback. Separately time selection-to-final geometry, main-thread preparation, worker queue and compute, structured clone or transferable-buffer round trips, JS–WebAssembly calls and memory copies, and render submission and GPU timing where supported. Report module fetch, compressed payload size, compilation and instantiation time, and peak worker and linear-memory usage. Label GPU time unavailable where unsupported. Use timing traces to locate the bottleneck before attributing a gain to the worker.
4. Compare edge and bundle membership, counts, stable placement, and ordering on the same fixtures. Check coordinates against an agreed numeric tolerance. Test cancellation, rapid filter and snapshot changes, deterministic output, and failure fallback. Repeat keyboard and screen-reader selection, reduced motion, and no-WebGL paths, including project-to-agent-to-skill drill-down. Both engines must preserve accessible controls, focus, table outputs, and deep links.
5. Keep TypeScript when the baseline meets the Phase 4 targets of 30 fps median orbit and warmed selection feedback below 200 ms p95. If a target is missed, trial WebAssembly only when traces identify worker CPU layout or bundling as a material cause. Adopt it only when the repeatable end-to-end result closes the target gap on the affected fixture and device, with no material regression against predeclared cold-start, memory, payload, or responsiveness budgets. A faster isolated kernel is insufficient. Review the added toolchain, build reproducibility, dependency updates, debugging, dual-engine tests, and maintenance owner before adoption. Capture traces and the go/no-go decision in the Phase 4 preview record.

## Multilingual UI

The dashboard UI ships **English** (`en`, source language and fallback) and **Korean** (`ko`) from the flat dotted-key dictionaries in `scripts/skill-graph-dashboard-ui/i18n.js` (`MESSAGES` plus localized short status labels in `STATUS_LABELS`). Values are plain text with `{param}` interpolation; missing keys fall back locale → `en` → the key, and unknown enum statuses pass through unchanged rather than being invented.

Language resolution precedence is an explicit `lang` deep-link parameter (query or hash), then the stored browser preference (`sgd-lang` in `localStorage`), then the primary subtag of `navigator.language`, then English. Language codes match the shipped language prefix case-insensitively with `-`/`_` separators (`ko_KR` → `ko`); unsupported or malformed values are ignored. The header language selector switches the whole interface: it updates `document.documentElement.lang`, re-renders the static `data-i18n` / `data-i18n-attr` attributes and all dynamic views, persists the choice, and round-trips `lang` in deep links alongside snapshot, scope, selection and filters. Reduced-motion, keyboard and accessible-name behavior are unchanged; the language label is an endonym (`English`, `한국어`).

The module is served at `/i18n.js` and loaded before `app.js`; server API, MCP and CLI responses remain English, and the locale is a UI preference only, never an authorization input. Adding a language extends `LANGS` with a full dictionary and status-label set; `tests/unit/skill-graph-dashboard-i18n.test.ts` enforces key and placeholder parity between catalogs, detection precedence, persistence/deep-link wiring, and that every static `data-i18n` key and every `T("…")` call in `app.js` resolves in both catalogs.

## External project measurement

Projects created from independently cloned templates have no required connection to the workspace fleet. Provide an optional local reporter that produces a previewable weekly rollup from a supported local measurement source. Collection and upload default to off. Local graph inspection and template use remain available without enrollment. Do not discover projects by scanning unrelated directories or derive identities from Git remotes.

### Collection and privacy contract

- Generate random, service-scoped installation and project identifiers during enrollment. Persist project identity across ordinary moves on the same installation. A fresh independent clone or identity reset gets a new project identity. A shared project can explicitly enroll additional installations under one project identity, with a designated reporter per week. Exclude generated identities from version control and keep enrollment credentials separate. Treat pseudonymous records as restricted data.
- Bind each report to its authorized installation and project. Accept explicit provenance fields for cohort, supported template family/version, measurement schema/version, and source kind. For independent clones, template provenance is self-reported or locally detected from known metadata and labeled accordingly. Classify the fleet from its configured inventory and reserve that cohort for centrally collected projects. Resolve known overlap using an explicit enrollment mapping, never repository names or inferred identity. Where overlap is unresolved, disclose the limit on combined unique-project counts.
- Allowlist envelope fields for schema version, project and installation IDs, ISO week in UTC, measurement capabilities and coverage states, and bounded counters by public catalog capability ID and approved event family. Use a bounded coarse provenance vocabulary. Exclude URLs, repository names, paths, source, prompts, logs, commits, timestamps finer than the bucket, raw event IDs, and free text. Remove unsupported or private capability identifiers locally. Validate the complete payload server-side and reject unknown fields and out-of-range values.
- Upsert one authoritative project/week/schema record using a monotonic revision and a payload digest. Equal revision and digest returns the previous result, conflicting equal revisions are rejected, and lower revisions cannot replace newer data. Reporter rotation needs project authorization and must preserve deduplication. Keep retries local and expire pending reports. Present the exact report and its allowed fields before the pilot upload.
- Record the consent version, granted scope and revocation separately from metrics. Withdrawal stops local collection and upload, clears queued payloads, and revokes the ingestion credential. Offer deletion of prior contributions, including materialized aggregates and derived analytics through invalidation and rebuild. Document retention and backup expiry before enrollment and test deletion propagation. Protect report previews and administrative drills with least-privilege access.
- Suppress externally visible cells below a proposed threshold of five distinct contributing projects. Apply complementary suppression or restrict filter combinations where totals, adjacent buckets, and cohort subtraction would expose small cells. Suppression must carry through tables, charts, exports, derived scores, and API responses. Validate the threshold and retention with the pilot before broader release.

### MCP controls and durable weekly scheduling

Provide public, inspectable collector and MCP packages. MCP exposes local enrollment, consent review, payload preview, status, and an explicit run request over the same local reporting engine. It can report whether the persistent scheduler is installed. Install the scheduler only after enrollment approval. Use a platform-supported persistent per-user scheduler to invoke a local CLI or worker. The worker runs without an open agent, MCP session, or conversation history. The CLI and MCP share consent, queue, locking and revision state. A manual run uses the same eligibility and idempotency checks as a scheduled run.

Persist the original workspace installation weekday and IANA time zone in local installation metadata, independently of project clone dates. For an existing installation with no trustworthy original metadata, ask the enrollee to choose a weekday or visibly default to the enrollment weekday and zone. Persist the scheduling rule. An explicit schedule change affects future executions without renaming report buckets. Derive an intra-day slot deterministically from the local installation ID, within a documented local-time window. Spread eligible projects using bounded concurrency under the same installation coordinator. Keep each project's consent, provenance, designated reporter, credential, revision, and queue isolation independent.

Each scheduled wake processes the previous completed UTC ISO week. Detect overdue eligible buckets after restart, sleep or offline periods and catch up within the allowed late window using a persisted checkpoint. A skipped daylight-saving slot moves to the next valid local instant. A repeated local hour executes only once. Per-project report keys remain fixed across retries and daylight-saving transitions. Use capped exponential backoff with jitter for transient failures. Honor Retry-After and stop when the retry would exceed the late window or consent has been withdrawn. Bound per-installation and per-project request rates, queue length and bytes. Surface backlog, expirations and scheduling errors locally. Validate schedule ownership and reconcile duplicate wake or manual requests through the report revision/digest rules above.

### Official service boundary

Only authorized workspace operators deploy and configure the official service, control production deployment and infrastructure credentials, and administer stored data and access policy. A public collector distribution conveys no production administration privilege. Issue revocable, least-privilege ingestion credentials bound to an enrolled installation and project. Store them in approved local credential storage, outside the checkout, and omit them from logs and previews. Enforce destination and project binding at both request and enrollment boundaries. Operator access and credential rotation are audited and production data stays inside the official access boundary.

Show the exact destination and data policy before opt-in. Fail closed on an unexpected destination or policy version and prevent automatic or redirected submission to a new destination. Resume only after explicit re-consent and credential rebinding. Preview uses local data or synthetic fixtures. Browser and MCP views display redacted enrollment status without exposing credentials. Release to a controlled cohort only after validating deployment permissions, credential issuance, rotation and revocation, destination mismatch, re-consent, queue isolation and data deletion.

### Hosted deployment through Cloudflare Tunnel

The official endpoint is `https://graph.bizknights.org`. Add a Published Application route on the existing Cloudflare Tunnel with origin `http://host.docker.internal:9040`. The existing `cloudflared` container reaches the dashboard through the Docker host address. The gateway also joins the external Docker network `cloudflare_default` with its unique `graph-app` alias. Publish the gateway on host loopback port 9040 and add no host listeners on ports 80 or 443. Scope the deployment to this hostname and app stack. Leave existing published routes and origin mappings intact.

Cloudflare terminates public HTTPS at the edge and conveys requests through the existing tunnel. The documented HTTP origin hop runs on the shared Docker network. Treat that network as a restricted connector-to-origin boundary and verify its membership. Keep the data store on a separate private app network with no connector attachment or published port. Grant the dashboard only the store permissions it needs. Keep dashboard, store, connector, and ingestion credentials independently scoped. Store runtime credentials using the operator-approved secret mechanism.

Illustrative Compose network attachment for the dashboard service:

```yaml
services:
  graph-app:
    networks:
      tunnel:
        aliases: [graph-app]
      app-private: {}

networks:
  tunnel:
    external: true
    name: cloudflare_default
  app-private:
    internal: true
```

The gateway binds port 9040 inside its container and publishes 127.0.0.1:9040 on the host. Attach the data store only to `app-private`. In production, operators control the Tunnel route, deployment, and administrative policy. Apply human operator access policy to operator routes. Keep the machine ingestion endpoint narrowly scoped and authenticated with the enrolled project and installation credential. If an edge service identity is required by policy, use an ingestion-specific identity alongside application credential validation. Do not give collectors any operator privileges or interactive sign-in dependency. Public aggregate permissions and private project authorization still apply at the application.

Before enabling the route, verify connector health and actual network membership, existing route and DNS state, host.docker.internal resolution from the connector network and origin readiness on port 9040. Verify the store is reachable from the app and isolated from the connector network. Record existing route state and inspect the rendered Compose configuration for host port mappings. After rollout, verify public TLS, representative anonymous or authorized views, operator denial, registered machine submission and replay behavior, invalid credential rejection, and unchanged health of other published routes. Use a dedicated test enrollment for the ingestion check.

If validation fails, remove or revert only the dashboard Published Application route and its associated DNS change as applicable. Revert only the dashboard app deployment and preserve the data volume and known-good snapshot. Leave the existing connector, shared network, and other hostnames in service. Verify their health again after rollback.

### Metrics and cohorts

Track capability presence separately from observed use. Define an observed count per event family at a measurable local boundary, such as a supported invocation signal. A complete supported week with no matching events is zero. A missing submission, partial coverage, disabled measurement, or unsupported source is unknown and must carry its reason. Track week, collector version, coverage window, distinct observed projects, and eligible projects when the denominator exists. Compare event families only across consistent definitions and coverage. Do not infer invocations from static graph edges.

Offer **Fleet**, **External opt-in**, and **Combined** filters in Explore, Compare, and History. Fleet penetration uses the configured projects eligible for that measurement and displays reporting coverage. External penetration uses eligible reporting opt-in projects and reports enrolled coverage separately where enrollment is known. It does not estimate adoption across all independent clones. Combined sums eligible, deduplicated project counts for identical metric definitions and displays both cohort denominators. Exclude unknowns from observed-rate denominators and expose them alongside numerators. Use cohort aggregates and public capability IDs in 3D. External projects have no public individual regions or source drill-down.

## Temporal graph analysis

Build versioned weekly analytical inputs from authorized, sufficiently covered cohorts. Keep static dependency and observed-use inputs independent. Show sample size, coverage, window, cohort, normalization and method with every output. Treat scores as exploratory signals for human review.

| Method | Input and interpretation | Controls |
|---|---|---|
| Truncated SVD | Project × public capability matrix for a selected week or time window, using one declared metric at a time. Expose explained variance and strongest loadings as evidence for co-adoption patterns. | Use a common feature vocabulary, documented scaling, and comparable coverage. Preserve missingness with a fixed eligible panel or documented masked fit. Align signs and components across comparable windows. Flag weak or unstable components and suppress ineligible drill-downs. |
| Direction-specific PageRank and eigenvector centrality | Run per selected relation family. For edges from user to dependency, forward PageRank emphasizes dependencies. Reversing the edges emphasizes dependents. Expose the orientation used for eigenvector scores and relevant components. | Fix edge weights, damping, dangling-node handling and normalization across weeks. Report convergence and component sensitivity. Skip unstable eigenvector results on fragmented or degenerate inputs. Keep observed-use bipartite measures separate from declared dependency measures. |

Expose time-window, cohort, relation family, direction and metric controls. Compare scores against simple usage and in/out-degree baselines. Show changes with coverage and cohort composition beside them. Test fixed-cohort, missingness, and parameter sensitivity before publishing a trend. Provide aggregate SVD loadings and centrality deltas in the history table. Apply a selected analytic value to the 3D view only with an explicit legend and an accessible table equivalent.

Pilot with synthetic graphs of known directional behavior plus a consented volunteer sample with locally reviewed weekly counts. Check clone enrollment, identity isolation, known overlap, intentional zeros, unavailable collectors, delayed retry, withdrawal and deletion. Reconcile projected counts to the pilot ground truth, confirm that direction reversal produces the expected ranking on fixtures, and review stability against coverage shifts and baseline results before enabling production analytics.

## Accessibility and preview verification

Target WCAG 2.1 AA for the application. Verify keyboard-only workflows, visible focus, contrast, accessible names and status announcements, text zoom and narrow-width reflow. Opening or dismissing a detail panel preserves a predictable focus location. Every graph-only operation has an equivalent searchable and keyboard-operable 2D or tabular route.

Review an interactive preview with a local representative graph and a synthetic external pilot fixture. Record desktop and narrow-screen routes, keyboard and screen-reader checks, empty, stale, partial, filtered and suppressed results, reduced motion, and WebGL-disabled behavior. In overview and project views, check hover and keyboard identification, shared Pause/Play state, and zero automatic camera movement during drag, offscreen, hidden-tab, and alternate-view intervals. Confirm deep links and browser back restore scope and snapshot, exported data respects suppression, and no pilot payload is sent during preview unless explicitly enrolled. Record measurements and unresolved issues against the phase exit checks.

## Implementation phases and acceptance

| Phase | Scope | Exit check |
|---|---|---|
| 1. Shared projection and explorer | Extract read models, add snapshot index and local shell, implement search, 2D, table and evidence panel. | Trace a skill from search to a dependency and its source. Counts match the current projection. Invalid input leaves the previous snapshot usable. |
| 2. Comparison and topology | Add project comparison, the validated registry projection, manifest declarations, and observed evidence as available. Render hub routes and asset relationships in 2D and tables. | Verify the co-architect fixture. Cover missing manifests, name collisions, incompatible versions, and providers that also consume elsewhere. |
| 3. History and migration | Integrate metrics history and graph diffs where supported. Preserve selection between tabs. Compare against legacy report outputs. | Navigate from a historical change to a source-backed node. Explain missing historical detail. Switch the default only after report parity review. |
| 4. Spherical exploration | Implement region placement, bundles, progressive expansion, accessible controls, and shared selection. Benchmark actual data. | Test pointer and keyboard flows, reduced motion, no-WebGL fallback, stable comparison across snapshots, and responsiveness under the proposed budget. Record the TypeScript baseline and the WebAssembly go/no-go decision. |
| 5. Shared service and opt-in pilot | Add authenticated operation, consent and preview, allowlisted weekly report ingestion, coverage-aware cohorts, and suppression. | Confirm independent clones can enroll, retries are idempotent, incomplete reports remain unknown, withdrawal halts uploads, deletion rebuilds views, and aggregates resist small-cell disclosure. |
| 6. Temporal analysis and aggregate visualization | Pilot SVD and directional centrality with time controls, baselines, sensitivity checks, accessible tables and optional 3D aggregate overlays. | Match pilot ground truth, verify orientation and convergence on known fixtures, demonstrate stable results under documented controls, and complete accessibility and preview checks before wider rollout. |

## Release contracts from design review

The limits and gates below are proposed release criteria. Confirm them before recruitment with a published measurement plan and fixture set. Record observed results during delivery and document any approved change to a gate.

### Snapshot publication, query limits, and access

Publish a manifest with a cutoff, per-source revision and observed time, and completeness flags. Classify each source as fresh, stale carried forward, invalid, excluded, or missing. A partial refresh may carry forward validated rows with their original timestamps. Abort promotion if the core graph fails validation. For a multi-source diff or comparison, show the source times and return insufficient coverage when an input is stale beyond the configured skew window. Pilot defaults are 24 hours for operational graph freshness and one week for telemetry, which uses a separate reporting watermark. Apply bounded snapshot retention, initially 90 days for hosted detailed snapshots and 12 months for release-approved weekly aggregate history, subject to consent and deletion.

Bind opaque cursors to snapshot, normalized filter, sort and authorization scope. Start with a default of 50 and cap of 200 records per page, neighborhood depth at two, and neighborhood output at 500 edges. Return a continuation or explicit truncation. Return 400 for unsupported filters or limits, 404 for unavailable or unauthorized resources with the same response shape, and 410 for a withdrawn snapshot only where its prior visibility is already established. Suppressed aggregate cells return a generic unavailable value with no underlying count, score, cursor count, or distinct-project total. Use the same contract in exports and derived responses.

Project readers see only granted project detail. Aggregate consumers see released cohort outputs only. A project reporter can submit only to its enrolled project and cannot list submissions. Operators manage enrollment, deletion, and reconciliation with audited access. Enforce authorization before lookup and aggregation. Include principal scope, entitlement epoch, snapshot generation, suppression policy version and query in cache keys. Disable shared caching for evidence and private responses. Test cross-project paths, forged cursors, revoked entitlements, cache reuse, compare/diff rows, source URLs, and filter subtraction as explicit negative cases.

### Enrollment, finalization, and deletion

Record known overlap by explicit ownership-approved linkage. Use one canonical project record and one designated reporting installation per project/week. Verify installation authorization independently of project identity. For Combined, exclude unresolved overlap from unique-project rates and disclose the excluded coverage. Permit cohort classification or mapping changes only with versioned audit evidence and recompute affected denominators. Record provenance separately from verification status. A cloned local configuration or reinstallation is not proof that two project records are distinct.

Close each weekly bucket 14 days after week end during the pilot. Accept higher revisions within the window and mark the bucket provisional until close. Discard queued reports older than the same window. Reject late arrivals after close unless an audited correction issues a new aggregate generation. Bound payload bytes, counters, capabilities per report, requests per credential, and pending queue size before admission. Reject the whole report when a limit is exceeded. Exercise clock skew, week boundaries, and delayed reporter rotation in the pilot.

Default withdrawal to stop collection, revoke credentials, clear pending payloads, and invalidate public release eligibility immediately. Offer deletion by default with explicit confirmation if participants choose to retain previously submitted data under the approved consent terms. A deletion starts with a restricted project tombstone and generation invalidation. The tombstone blocks ingestion, historical reads, cache hits, and exports while rebuilding. Immutable published snapshots stay immutable as objects. Revoke the affected generation and build a replacement, then purge affected artifacts. Proposed service gates are access blocked within one hour, live store and derived products purged or rebuilt within seven days, and encrypted backup expiry within 30 days. Reapply tombstones before serving restored backups. Audit completion without preserving payloads. External raw exports are excluded. Service-controlled aggregate exports expire and are revoked with affected generations. Previously downloaded copies cannot be recalled, which must be disclosed before consent.

### Pilot feasibility and analytical validity

The pilot first tests collection with recorded local ground truth under restricted access. Use synthetic data for the public preview. Recruit enough volunteers to exceed the proposed five-project release minimum in selected coarse cells after opt-outs and unknown coverage. Before recruitment, define a coarse capability panel, target at least ten distinct opt-in projects with four consecutive comparable weeks, and require at least 80% expected reporting coverage for an analytical window. These are proposed gates, not measured feasibility. If the sample falls short, keep metrics restricted and report coverage or suppression only. Never lower the disclosure threshold to show a result. Exercise reconstruction through overlapping filters, adjacent buckets and Combined minus Fleet before releasing any external cells. Counts, derived rankings and retained export generations must pass the same checks.

For SVD, use a fixed eligible project panel and vocabulary for cross-window comparison. Center each capability using a fixed reference window and document the scaling by metric family. Treat zero-variance columns explicitly and use a separate sensitivity run for alternate normalization. Preserve unsupported cells as missing. Align component signs and near-degenerate subspaces against the reference, reporting unstable or unidentifiable components without rank movement claims.

Define PageRank as a damped walk on the selected edge direction with a fixed baseline damping of 0.85 and documented teleportation and dangling policy. Use incoming-weight eigenvector centrality on the same orientation as a separate method and explicitly test reversed orientation. There is no damping in the eigenvector method. Account for component dominance and do not publish an eigenvector ranking when the solution is non-unique, fails convergence or changes materially under the predeclared sensitivity sweep. Use a fixed-panel run to isolate topology changes from enrollment churn. Record ground-truth count reconciliation, convergence, coverage and simple baseline comparisons before publishing.

### Verification fixtures and measurable phase gates

| Phase | Additional measurable gate |
|---|---|
| 1 | Match node and edge counts and exact typed neighborhood IDs on a pinned root fixture. Simulate failed core and partial source refreshes. Confirm atomic rollback and stale/skew indicators. |
| 2 | Verify co-architect against both independent assertions. Exercise conflicting path or minimum version, a canonical-only asset, unresolved identity, an expired availability lease, and an eligible route without delegation activity. Each has an explicit expected relation and evidence status. |
| 3 | Compare representative fleet totals and history rows to both legacy reports at the same cutoff. Verify old links never silently resolve to a different snapshot and test retention and revoked-generation behavior. |
| 4 | Compare region keys and coordinates across successive snapshots of the same fixture. Verify stable placement for retained regions and deterministic positions for additions. Run the pointer, keyboard, reduced-motion, no-WebGL, WCAG 2.1 AA and preview checklist and measure the stated orbit and selection targets. Verify dot sizes increase monotonically with projected depth on a fixed fixture, and verify the hovered name and selected label and edges at several camera angles. Assert the camera advances only during the permitted active state, stays unchanged after Pause and during drag suspension without input, and resumes without a catch-up jump. |
| 5 | Pass the pilot privacy and access matrix, including duplicate/reordered submissions, unauthorized project and cache access, partial measurement, late arrivals, deletion and restore. Verify fresh and migrated installation schedules, time zones and daylight-saving transitions, restart and wake recovery, offline catch-up, independent multi-project withdrawal, Retry-After, destination re-consent and operation without an agent session. Reconcile every unsuppressed fixture count with ground truth before a controlled release. |
| 6 | Pass synthetic known-direction graph fixtures and predeclared sample and coverage gates. Publish methodology and sensitivity results with the pilot review. Keep unstable or suppressed outputs unavailable in every view. |

## References

- [Scoped graph identity](2026-10-08-skill-graph-v2-scoped-identity-design.md)
- [Existing history report](2026-11-23-skill-graph-history-report-design.md)
- [Fleet reporter](../../scripts/skill-graph-fleet-report.ts)
- [Hub consolidation](2026-11-01-hub-consolidation-design.md)
- [Hub operator guide](../guides/hub-operator-guide.md)
- [Workspace topology registry](../workspace-schema.json)
- [Co-architect variant manifest](../../templates/co-architect/variant.json)
- [Trail-Code viewer](https://github.com/trailhq/Trail-Code#visualize-it-trail-viz)
- [Cloudflare Published Applications](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/)
- [Docker Compose networks](https://docs.docker.com/reference/compose-file/networks/)

### Single-operator hosted gateway

The initial hosted deployment grants the workspace operator full access to the local workspace and configured fleet project projections. It supports exactly one configured email and does not implement multi-user project grants, public aggregates, or ingestion. Cloudflare Access enforces the operator policy at the edge. A gateway verifies the Access JWT signature against the team's published JWKS, issuer, audience, expiry, issue time and operator email on every request. It denies missing or invalid assertions before proxying to the dashboard. The backend listens only on loopback in the gateway's network namespace, so other tunnel-network containers cannot reach it directly. The gateway rewrites Host and validates browser Origin before forwarding. The issuer and application audience are operator-supplied and startup fails when absent. TLS terminates at Cloudflare and the connector-to-gateway hop remains restricted to the connector network. This backend-only change does not affect UI accessibility or layout.

The operator requested an additional Docker host origin at `http://host.docker.internal:9040`. The gateway listens on port 9040 in its container and publishes port 9040 on host loopback only and continues to require the Access JWT on every request. The authenticated external hostname remains `graph.bizknights.org`.

The local operator view uses separate local-only dashboard and proxy containers published on host loopback. The proxy restricts Host and Origin to loopback. The local view does not use Cloudflare Access and is accessible to local machine users. The public gateway retains JWT validation. The graph image is built separately from the co-workspace image.
