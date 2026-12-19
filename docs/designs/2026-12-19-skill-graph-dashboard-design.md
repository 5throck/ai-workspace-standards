# Integrated Skill Graph Dashboard

- **Status:** Proposed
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
- Drag to orbit and scroll or pinch to zoom. Provide keyboard-operable zoom, reset, search, and list navigation. Search or selection focuses a region or node. Expand only its bounded neighborhood, dim surrounding nodes, hide distant labels, and show the active links and source records in the panel. Escape clears focus. Back restores the previous camera and selection. Keep automatic rotation off.
- Offer 2D directional neighborhoods and a sortable table with the same filters, selected node, evidence, and deep links. Use the table when WebGL is unavailable. Honor reduced motion with instant focus changes. Reach nodes on the far side through search or the keyboard list.
- Load summary bundles before fine-grained nodes, cap visible labels and links, and offer expansion on demand. Benchmark on the real root graph and the authorized fleet. Proposed release targets on the documented reference workstation are 30 fps median during orbit and under 200 ms p95 for warmed selection-to-visible-feedback. Record fixture, device, and measurement method. Lower rendering detail when thresholds are missed.

## External project measurement

Projects created from independently cloned templates have no required connection to the workspace fleet. Provide an optional local reporter that produces a previewable weekly rollup from a supported local measurement source. Collection and upload default to off. Local graph inspection and template use remain available without enrollment. Do not discover projects by scanning unrelated directories or derive identities from Git remotes.

### Collection and privacy contract

- Generate random, service-scoped installation and project identifiers during enrollment. Persist project identity across ordinary moves on the same installation. A fresh independent clone or identity reset gets a new project identity. A shared project can explicitly enroll additional installations under one project identity, with a designated reporter per week. Exclude generated identities from version control and keep enrollment credentials separate. Treat pseudonymous records as restricted data.
- Bind each report to its authorized installation and project. Accept explicit provenance fields for cohort, supported template family/version, measurement schema/version, and source kind. For independent clones, template provenance is self-reported or locally detected from known metadata and labeled accordingly. Classify the fleet from its configured inventory and reserve that cohort for centrally collected projects. Resolve known overlap using an explicit enrollment mapping, never repository names or inferred identity. Where overlap is unresolved, disclose the limit on combined unique-project counts.
- Allowlist envelope fields for schema version, project and installation IDs, ISO week in UTC, measurement capabilities and coverage states, and bounded counters by public catalog capability ID and approved event family. Use a bounded coarse provenance vocabulary. Exclude URLs, repository names, paths, source, prompts, logs, commits, timestamps finer than the bucket, raw event IDs, and free text. Remove unsupported or private capability identifiers locally. Validate the complete payload server-side and reject unknown fields and out-of-range values.
- Upsert one authoritative project/week/schema record using a monotonic revision and a payload digest. Equal revision and digest returns the previous result, conflicting equal revisions are rejected, and lower revisions cannot replace newer data. Reporter rotation needs project authorization and must preserve deduplication. Keep retries local and expire pending reports. Present the exact report and its allowed fields before the pilot upload.
- Record the consent version, granted scope and revocation separately from metrics. Withdrawal stops local collection and upload, clears queued payloads, and revokes the ingestion credential. Offer deletion of prior contributions, including materialized aggregates and derived analytics through invalidation and rebuild. Document retention and backup expiry before enrollment and test deletion propagation. Protect report previews and administrative drills with least-privilege access.
- Suppress externally visible cells below a proposed threshold of five distinct contributing projects. Apply complementary suppression or restrict filter combinations where totals, adjacent buckets, and cohort subtraction would expose small cells. Suppression must carry through tables, charts, exports, derived scores, and API responses. Validate the threshold and retention with the pilot before broader release.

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

Review an interactive preview with a local representative graph and a synthetic external pilot fixture. Record desktop and narrow-screen routes, keyboard and screen-reader checks, empty, stale, partial, filtered and suppressed results, reduced motion, and WebGL-disabled behavior. Confirm deep links and browser back restore scope and snapshot, exported data respects suppression, and no pilot payload is sent during preview unless explicitly enrolled. Record measurements and unresolved issues against the phase exit checks.

## Implementation phases and acceptance

| Phase | Scope | Exit check |
|---|---|---|
| 1. Shared projection and explorer | Extract read models, add snapshot index and local shell, implement search, 2D, table and evidence panel. | Trace a skill from search to a dependency and its source. Counts match the current projection. Invalid input leaves the previous snapshot usable. |
| 2. Comparison and topology | Add project comparison, the validated registry projection, manifest declarations, and observed evidence as available. Render hub routes and asset relationships in 2D and tables. | Verify the co-architect fixture. Cover missing manifests, name collisions, incompatible versions, and providers that also consume elsewhere. |
| 3. History and migration | Integrate metrics history and graph diffs where supported. Preserve selection between tabs. Compare against legacy report outputs. | Navigate from a historical change to a source-backed node. Explain missing historical detail. Switch the default only after report parity review. |
| 4. Spherical exploration | Implement region placement, bundles, progressive expansion, accessible controls, and shared selection. Benchmark actual data. | Test pointer and keyboard flows, reduced motion, no-WebGL fallback, stable comparison across snapshots, and responsiveness under the proposed budget. |
| 5. Shared service and opt-in pilot | Add authenticated operation, consent and preview, allowlisted weekly report ingestion, coverage-aware cohorts, and suppression. | Confirm independent clones can enroll, retries are idempotent, incomplete reports remain unknown, withdrawal halts uploads, deletion rebuilds views, and aggregates resist small-cell disclosure. |
| 6. Temporal analysis and aggregate visualization | Pilot SVD and directional centrality with time controls, baselines, sensitivity checks, accessible tables and optional 3D aggregate overlays. | Match pilot ground truth, verify orientation and convergence on known fixtures, demonstrate stable results under documented controls, and complete accessibility and preview checks before wider rollout. |

## References

- [Scoped graph identity](2026-10-08-skill-graph-v2-scoped-identity-design.md)
- [Existing history report](2026-11-23-skill-graph-history-report-design.md)
- [Fleet reporter](../../scripts/skill-graph-fleet-report.ts)
- [Hub consolidation](2026-11-01-hub-consolidation-design.md)
- [Hub operator guide](../guides/hub-operator-guide.md)
- [Workspace topology registry](../workspace-schema.json)
- [Co-architect variant manifest](../../templates/co-architect/variant.json)
- [Trail-Code viewer](https://github.com/trailhq/Trail-Code#visualize-it-trail-viz)
