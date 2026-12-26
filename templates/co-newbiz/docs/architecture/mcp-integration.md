# MCP Integration — co-newbiz

**Owner**: backend-engineer
**Design of record**: design v1.0 §4-11 (task 4.4), ADR-0011
**Contract decision**: ADR-0234 (`docs/adr/0234-mcp-contract-improvements.md`), design `docs/designs/2026-12-17-mcp-contract-improvements-design.md`
**Status**: `mcp/co-newbiz/` is implemented and running on both transports. One shared registry (`mcp/co-newbiz/registry.ts` — `BASE_TOOLS` from `tools/*.ts`, `STAGE_TOOLS` from `tools/stage-tools.ts`, `DECISION_TOOLS` from `tools/decision-tools.ts`, `DEFERRED_CAPABILITY_TOOLS` from `tools/deferred-capabilities.ts`, `JOB_TOOLS` from `tools/jobs.ts`) advertises **126 tools** over stdio (`index.ts`, also shipped as the npm package) and over the OAuth remote transport at `/api/mcp` (ADR-0154): 52 `read`, 36 `write`, 29 `generate`, 7 `propose`, 2 `review`. `tools/list` is scope-aware on OAuth sessions and tools carry MCP annotations and typed `body` schemas; results carry `structuredContent` and REST errors set `isError: true` (ADR-0234, design `docs/designs/2026-12-17-mcp-contract-improvements-design.md`). The coverage gate `bun scripts/co-newbiz/mcp-coverage.ts` reports 0 errors across **61 flow.spec activities** and **38 required artifacts**, with 73 human-only exclusions. §3 lists the current surface by group rather than tool-by-tool, because per-tool inventories go stale; `mcp/co-newbiz/registry.ts` is the authoritative list.

## 1. Non-Negotiable Design Rule

**The MCP server calls the REST API exclusively — it never opens a direct database connection** (ADR-0011, FR-SYS-01). Every permission check, audit log entry, and `mnpi_flag` exclusion is enforced once, at the REST layer, so no AI client can bypass it through a shorter code path. `mcp/co-newbiz/`'s `package.json` must have zero DB-client dependency — this is a Stage 5 dependency-graph gate, not just a design intention.

## 2. Authentication

Bearer API token (same token type as CLI access), scope-limited, hashed at rest. `mnpi_flag=true` projects are excluded from MCP tool responses **by default** — a scoped token with an explicit MNPI grant is required to override, and that access is itself logged to `data_access_log` and reflected in the project's `insider_list` (FR-SEC-06/SYS-02).

**What a token cannot do (ADR-0241).** A token, whatever its scope, cannot delete and is refused on the decision and approval routes listed in `app/web-next/lib/human-only-routes.ts`, plus the record creations and edits whose handlers apply the same rule: those requests answer `403 human_only`. Other record writes stay open to a write-scoped token. Use a `propose_*` tool or `POST /api/proposals`, and a person confirms in the web app.

**Role inheritance (ADR-0146).** The MCP server only relays HTTP calls with the bearer token, so every tool inherits the token owner's role. The write, generate and review tools (for example `create_opportunity` and the S1-S12 stage tools in `tools/stage-tools.ts`) and the `propose_*` tools therefore require an `analyst` token. `admin` accounts cannot issue write-scoped tokens (`POST /api/tokens` → 403 `role_forbidden`), and any admin token receives 403 `role_forbidden` on business routes (opportunities, brownfield, greenfield, companies, market-overview, synergy, our-company, archive, projects). Admin endpoints themselves remain never MCP-exposed (§3).

## 3. Tool Catalog

The registry is the catalog: `mcp/co-newbiz/registry.ts` composes five arrays and every REST-backed tool declares its scope, kind, exactly one REST method+path, and its flow.spec activity/artifact tags; the three async job meta-tools have no REST route by design. At this revision (2026-12-17) it holds **126 tools** — 52 `read`, 36 `write`, 29 `generate`, 7 `propose`, 2 `review`. The grouping below is what each file contributes; the individual names live in the code, not here.

| Group | File(s) | What it covers |
|---|---|---|
| Base tools | `registry.ts` `BASE_TOOLS` (handlers in `tools/{analysis,glossary,governance,monitoring,pipeline,process,committee,ic-package,portfolio-scorecard,dd-checklist}.ts`) | Governance reads (`search_interpretations`, `get_procedure`, `lookup_term`), monitoring (`list_notifications`, `get_pipeline_status`), S1 market reads (`list_market_analyses`, `get_market_analysis`, `search_series`, `get_observations`, `list_data_changes`, `get_value_chain_graph`), opportunity and gate reads (`list_opportunities`, `get_opportunity`, `get_process_evaluation`, `get_gate_decisions`, `get_project_gate_decisions`, route/business-case/charter reads), committee sessions, the project IC package, the portfolio scorecard, the DD workspace, and the our-company profile reads |
| S1–S12 stage tools | `tools/stage-tools.ts` | Market analysis (candidate creation, link records, `rerun_market_analysis`, `seed_market_analysis`, `generate_market_sizing_draft`, `update_market_industry`, and `record_market_external_reference`), opportunity factors and candidate universe records, synergy and capability-register records, route drafts and recommendations, greenfield and brownfield screening/candidate drafting, business case and business-model sketch, DD records and waiver requests, deal-structure and deal-shape records, charter amendments, establishment records, PMI planning drafts, site/permit/incentive records, and the monitoring brief. Each declares the activities it serves (`stageActivities`) and, where the spec requires an artifact, the `stage:S#:N` tag |
| Proposals | `tools/decision-tools.ts` | `propose_gate_decision`, `propose_route_decision`, `propose_case_adoption`, `propose_target_selection`, `propose_transition_decision`, `propose_approval` (subjects `charter_baseline`, `dd_checklist_judgment`, `four_axis_completion`, `dd_target_open`), `propose_establishment_mode`; plus `get_proposal_status` and `list_my_proposals` |
| Review | `tools/decision-tools.ts` | `request_review` (AI 1st), `request_ai_second_review`, `get_review_buckets` |
| Deferred capabilities | `tools/deferred-capabilities.ts` | Thin wrappers over existing REST routes: `get_financial_analysis` (project financial-analysis bridge), `get_proxy_chain`, `get_customer_risk` (`customer-coc`), `get_compensation_gap` (`comp-parity`), `get_projection` (`business-case/bep`) and `generate_report` (`reports/compose`, draft only). No DB access and no human-only route. |
| Async jobs | `tools/jobs.ts` + `shared/jobs.ts` | `start_job`, `get_job`, `cancel_job` — run any registered non-job tool asynchronously in the per-server, owner-scoped `JobManager`; poll results, observe progress, abort cooperatively. The target tool's own scope/validation/refusals still run through `callTool`. |

Cross-cutting conventions:

- **One tool, one REST route.** A tool relays a single REST method+path through the `RestPort`; all permission checks, audits and MNPI exclusions happen at the REST layer (§1).
- **Write, generate and review tools need an `analyst` token.** `admin` accounts cannot issue write-scoped tokens and receive 403 `role_forbidden` on business routes (§2).
- **`propose_*` tools never decide.** Each writes one `decision_proposal` row and returns `confirm_url` (`/proposals/{id}/confirm`); a human confirms in their own web session, which then runs the existing decision route, so the decider of record is the person. Proposals expire after 72 hours.
- **Prompts and resources.** `prompts/list` / `prompts/get` advertise the twelve stage guides (`stage-guides.generated.ts`, regenerated from `process/flow.spec.yaml`), and `flowspec://` / `glossary://` resources serve the read-only stage slice and the glossary through the same REST paths as the tools. Both are scope-checked like tools.
- **Human-only routes are refused at the port.** The routes listed in `scripts/co-newbiz/mcp-coverage.exclusions.yaml` (gate confirm/reject, project closure, PMI kickoff, and the other human-only actions) are refused by the in-process port and are never wrapped by a tool.
- **Typed body schemas.** Every body-bearing tool advertises `inputSchema.properties.body` from `mcp/co-newbiz/body-schemas.ts` (field names, types, enums, required keys, limits) instead of an opaque object; the route remains the validation authority and the handler still forwards the body unchanged.
- **Annotations.** Every tool definition carries `annotations` (`title`, `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), derived from kind with explicit overrides (for example `exclude_candidate` is destructive; `start_job`/`cancel_job` are not read-only).
- **Structured results.** Successful calls return the existing JSON text plus `structuredContent`; a REST error envelope or thrown MCP error (validation/scope/unknown tool) returns `isError: true`, structured error `{code, message}` and the same text fallback.
- **Scope-aware listing and optional profiles.** On OAuth HTTP sessions `tools/list` filters to the granted scopes (`read` token → 52 read tools, never write/propose tools); stdio keeps the full catalogue. `CO_NEWBIZ_MCP_PROFILE` optionally narrows the static catalogue to `read`, `core` (cross-cutting + propose tools, alias `governance`), `s1-s4`, `s5-s7` or `s8-s12`; `all` is the default. The shared `locale` argument description is short and still states the stored-profile override.
- **Async jobs.** `start_job` accepts `{tool, arguments}` and returns a `job_id`; `get_job` returns status/progress/result/error; `cancel_job` aborts the job signal. Jobs are isolated per `(user, token family)` (stdio: single process owner), capped at 100 per owner and pruned after a one-hour terminal TTL. `progressToken` progress notifications are best-effort; the target tool's own scope is checked before starting.
- **Cancellation propagation.** The MCP request `signal` flows through `RestPort` to HTTP `fetch` and in-process `Request`; a client cancelling a tool request or calling `cancel_job` aborts the signal cooperatively (already-started REST-side work is not rolled back).
- **Recent additions.** `update_market_industry` (ADR-0226) wraps `PATCH /api/market-overview/industry/{industryId}` and sends only the fields to change (`name_ko` / `name_en` / `ksic_code` / `pinned`; `name_en` — ADR-0229 — is the English name S1 uses for English searches: an explicit string wins, `null` asks the server to suggest one, and a `name_ko` change re-suggests it only when the stored value was never human-set). `record_market_external_reference` (ADR-0227) wraps `PUT /api/market-overview/industry/{industryId}/external-reference`: it registers a user-supplied market data source as a human-recorded reference attributed to the calling user (audited `market_external_reference.set`), after which the caller runs `rerun_market_analysis`; the supersede/retire `DELETE` handler is not exposed and is human-only at the in-process port.

**Explicitly never MCP-exposed**: user management, database administration, batch/schedule management, regulation/procedure authoring, master-data correction, and the S1 source-domain registry (`/api/admin/source-domains*`, ADR-0225) — all admin-console-only (design §4-11, ADR-0154).

## 4. Client Registration

| Client | Config Location |
|---|---|
| Claude Code | project `.mcp.json` |
| Claude Desktop | `claude_desktop_config.json` → `mcpServers` |
| Antigravity / Gemini CLI | `.gemini/settings.json` |
| Codex App / CLI | `~/.codex/config.toml` → `[mcp_servers.*]` |

Common stdio command, all clients: `{"command":"bun","args":["run","--env-file",".env","./mcp/co-newbiz/index.ts"],"timeout":300000}` — one server binary covers every client since all support stdio (design §4-11).

**Package distribution (no checkout)** — for consumers outside a repository clone, the same stdio server ships as a public npm package, published to **both** registries on one `mcp-vX.Y.Z` tag (design `docs/designs/2026-11-18-mcp-package-distribution-design.md`).

Primary path — npmjs.com: install with **no `.npmrc` and no PAT**; the only prerequisite is `bun`. Then `bunx @co-newbiz/co-newbiz-mcp` (or `bun x @co-newbiz/co-newbiz-mcp`). npmjs serves public packages anonymously, which is why this is the default path; `1.0.1` onwards is the npmjs line (`1.0.0` exists only on GitHub Packages).

Secondary path — GitHub Packages: the same version is also published to `npm.pkg.github.com` (`--access public`, public visibility since 2026-11-18) for anyone who prefers or already has that auth route. It needs `~/.npmrc` with the `@co-newbiz:registry=https://npm.pkg.github.com` scope mapping plus a `//npm.pkg.github.com/:_authToken=` line holding a `read:packages` PAT — GitHub Packages npm authenticates every registry request even for public packages, so this path can never be token-free. Any GitHub account's own PAT works (no org membership or package-level access grant required for a public package).

Either way, the client entry and env contract are identical. Client entry: `{"command":"bunx","args":["-y","@co-newbiz/co-newbiz-mcp"],"env":{"CO_NEWBIZ_API_BASE_URL":"…","CO_NEWBIZ_API_TOKEN":"…"}}` — the env contract is unchanged (§2, personal API token, consumer-supplied; no repo paths). Optional `CO_NEWBIZ_MCP_PROFILE` narrows the advertised catalogue as described in §3 (default `all`). Publishing runs in `.github/workflows/mcp-package.yml` on `mcp-vX.Y.Z` tags. The OAuth-only remote transport at `/api/mcp` (ADR-0154) remains the path for OAuth-implementing clients; the package path exists for clients without an MCP OAuth flow.

## 5. Rate Limiting and Retry

`shared/rate-limiter.ts` applies per-token limits independent of web-session limits (write-scoped tools get a tighter budget than read tools). `shared/retry.ts` wraps outbound REST calls with backoff; a persistent 403 (membership/MNPI denial) is never retried — it is a terminal response, not a transient failure. Async job cancellation and HTTP request cancellation propagate through `RestRequestOptions.signal`; a write is never retried automatically.

## 6. What Actually Gates the MCP Surface

The OpenAPI document is the REST side's contract, not a generator for the tool definitions. Three executable gates hold the surface together, and each checks a different thing:

1. **`tests/unit/openapi.test.ts` — REST spec equality.** It asserts set equality between `docs/architecture/openapi.yaml` (OpenAPI 3.1, the as-built REST surface) and the route declarations in both directions, so an implemented route missing from the spec (or a documented route that is not built) fails. This gate knows nothing about MCP tools.
2. **`bun scripts/co-newbiz/mcp-coverage.ts` (run by the variant audit hook) — coverage and the human-only boundary.** It loads `process/flow.spec.yaml` plus the shared registry and fails when an S1–S12 activity has no tool listing it in `stageActivities`, when a required artifact (`stage:S#:N`) is uncovered, when a tool references an activity/artifact the spec does not define, when a tool's `scope` disagrees with its `kind` or a `propose_*` tool declares a route other than `POST /api/proposals`, and when any human-only exclusion in `scripts/co-newbiz/mcp-coverage.exclusions.yaml` gains a tool or is not refused by the in-process port.
3. **`tests/unit/mcp-stage-tools.test.ts` and `tests/unit/mcp-oauth.test.ts` — route resolvability.** For every registry tool they assert that each declared REST route resolves in the in-process route table (`app/web-next/lib/mcp/in-process-port.ts`'s `matchRoute`) and that the route module exports the declared method, so a tool cannot name a path/method that no handler answers. The same suites pin the `HUMAN_ONLY_ROUTES` refusals and the rule that no tool name or route matches close/kickoff/confirm/reject.

Together: the spec gates REST, the coverage script gates activities/artifacts, scope/kind parity and the human-only boundary (route-less job meta-tools are explicitly exempt from the route requirement), and the test suites gate route resolvability, typed body schemas, annotations, structured results, scope/profile filtering and the async job lifecycle (`tests/unit/mcp-contract-improvements.test.ts`). A new tool is therefore expected to add its registry entry, its route-table entry (if the pattern is new), and — when it serves a new activity or artifact — a coverage-exclusion decision rather than a silent gap.

## 7. Verification (Design §12 Forward Reference)

- Tool call → REST call → `audit_log` entry, for every tool, including read-only ones.
- A scoped token without write permission attempting a write tool → rejected, logged.
- `mnpi_flag=true` project → absent from membership-filtered reads (`list_opportunities`, `get_opportunity`, `search_*`) for a token without the explicit MNPI grant.
- At least one real call succeeds from each of Claude Desktop, Antigravity, and Codex CLI before this integration is considered complete.
- A REST 4xx envelope surfaces as `isError: true` with `structuredContent.error.code`; a read-scoped token sees only read tools in `tools/list`; `start_job` → `get_job` returns the target result and `cancel_job` aborts a running job.

## 8. Related

- `docs/architecture/api-spec.md` — the REST surface this server proxies
- `docs/security/security-model.md` — threat model covering MCP-specific risks (token leakage, scope escalation)
