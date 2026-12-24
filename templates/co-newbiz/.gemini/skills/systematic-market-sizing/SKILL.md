---
name: systematic-market-sizing
scope: co-newbiz
description: >
  Eight-step systematic market sizing and validation method, distilled from
  the hydraulic-breaker region×segment×scenario engagement (2026-08) and
  applied to every new market sizing task. Covers axis definition, anchor
  triangulation, region×segment allocation, scenario bands, bottom-up vs
  top-down consistency checking, first-party (company filing)
  cross-validation, a limitations register, and formal registration into the
  assumption registry. Since v1.7.0 it also covers the correction write path
  (inputs only, server re-derivation, gate before save, change record), the
  value-chain propagation of a correction (an item for a person, never a
  silent rewrite), CAGR legs (trend first, an accepted break only when the
  data earns it), and the size-weighted forward-demand growth rate.
  Since v1.9.0 it covers the S1 default evidence-acquisition workflow
  (ADR-0235): standard vs lightweight modes, evidence tiers, human evidence
  review and publication, evidence-preserving reruns, and the OT Security v20
  evidence-depth path.

  Use when: "market sizing", "TAM/SAM/SOM", "market matrix", "region×segment
  demand estimate", "market cross-validation against filings", "scenario
  bands for market size", "S1 evidence acquisition", "publisher series
  evidence", "evidence review".
version: 1.9.2
last_reviewed: 2026-12-24
status: active
owner: market-intelligence-agent
prerequisites:
  - proxy-industry-chain
  - scenario-planning
metadata:
  procedure_keys:
    - brownfield-fs
    - greenfield-fs
  type: domain
  triggers:
    - market sizing
    - TAM SAM SOM
    - market matrix
    - region segment demand estimate
    - market cross-validation
    - scenario bands
relates_to:
  - skill: proxy-industry-chain
    type: follows
  - skill: scenario-planning
    type: composes_with
  - skill: evidence-ledger
    type: enables
---

## Default evidence acquisition — standard path for every S1 analysis (ADR-0235)

S1's default new-analysis and standard-rerun path targets the evidence depth of the **OT Security v20** analysis (`manual_curated` lineage preserved, never rewritten) instead of a thin source set. A standard run (`evidence_mode = "standard"`) orchestrates the existing S1 steps inside six evidence stages:

- **E0 — Scope and primary anchor.** Validate declared geography, resolve candidates, pin one adopted primary source with reasons and search diagnostics. Zero qualifying externally grounded candidates stops with `data_source_required` and records failure without incrementing the version number.
- **E1 — Same-edition publisher-series acquisition.** Start bounded publisher-series discovery from the primary source's report edition (or an analyst-supplied public report URL) and persist a version-scoped `s1_publisher_evidence_run` snapshot before review. The adapter family must match the analysis `market_geography`; `global` and `domestic` sources never mix.
- **E2 — Observations, conflicts and coverage review.** Extract source-native observations and calculation operands with locators, units, market definition, geography hierarchy and years. Keep conflicting values as review items; never choose one during extraction. Record derived residuals/calculations and label modeled amounts separately from published observations.
- **E3 — Supporting-source candidates and external-forecast comparability.** Stage supporting-source candidates from publisher/search evidence; only analyst-confirmed candidates are written, and supporting sources never replace the anchor or auto-recompute. Before comparing any external forecast/reference with the adopted anchor, record explicit geography/scope/unit/period comparability and the numeric gaps/conflicts; never auto-supersede the active external reference. No cross-publisher averaging.
- **E4 — Sourced regional model draft.** Build the digest-bound sourced regional model from the adopted world anchor and compatible publisher observations using the ADR-0232 builder/validation/reconciliation. Require explicit human acknowledgement of conflicts, gaps, proxy assumptions and evidence limits; do not silently fall back to legacy default splits.
- **E5 — Consolidated human evidence review and publish.** One review surface combines primary source/pinning, publisher coverage matrix, conflicts/gaps, supporting-source candidates, forecast comparability and the model preview. A person approves or rejects the exact draft digest with a rationale (and evidence-limits acknowledgement when limits remain) or requests more acquisition. Approval records the human decision; publication creates the new version through the existing seed validation path. Agents prepare drafts and pause at `evidence_review_required`; they never approve or publish.

### Modes, tiers, metadata and review states

- **Modes**: `standard` is the default for new analyses and reruns. `lightweight` is explicit opt-in only, requires a non-empty `evidence_mode_reason`, and is labelled `limited`. The rollback switch `S1_DEFAULT_EVIDENCE_ACQUISITION=false|0|off` disables the orchestrator while keeping stored metadata readable. `manual_seed` (`seed_market_analysis` with an externally researched matrix) is an explicit escape hatch labelled `manual_curated`. Older versions without metadata read as `legacy_unknown` without rewriting the payload.
- **Server-derived tier** (`matrix.evidenceAcquisition.tier`):
  - `standard` — verified primary + linked publisher-series run with observations or explicit non-availability records for requested scopes + validated sourced regional model when the publisher provides world/regional evidence + supporting-source coverage (accepted row or recorded exhausted candidate review) + recorded comparability review.
  - `limited` — grounded primary exists but one or more standard artifacts are missing, partial, exhausted or rejected; carries `reasons[]` and `missing_actions[]` (for example `acquire_publisher_series`, `refresh_publisher_evidence`, `resolve_evidence_conflicts`, `build_sourced_model`, `accept_or_review_supporting_source`, `record_comparability_review`, `complete_human_evidence_review`, `restore_provider_quota`).
  - `manual_curated` — manual/agent seed path (OT v10–v20 lineage).
  - `legacy_unknown` — pre-ADR-0235 version read without metadata.
  - No qualifying primary is `data_source_required` (blocked; no version increment), not a saved tier.
- **Metadata**: every new version payload carries `evidenceAcquisition` with `mode`, `tier`, `status`, `publisher_evidence_run_id`, `evidence_digest`, `model_digest`, `supporting_source_ids`, `coverage_summary`, `comparability`, `limits`, `budget_state`, `review` and `reasons`. Read responses expose top-level `evidence_review` and `awaiting_evidence_review` (missing actions / review state) and a pending `evidence_review_required` status while a person has not decided the draft. Changing the model or base version invalidates approval.
- **Evidence-preserving rerun**: `rerun_market_analysis` / `/rerun` defaults to `standard`. It reuses and refreshes the prior edition/source ledger, re-checks coverage, conflicts, digests and base version, carries forward approved supporting sources (marking unchanged vs new candidates), rebuilds the sourced regional model draft, and requires fresh human approval if the model digest/base changes. It must never silently publish `legacy_default` / `no_split_anywhere` as a successful standard result. An incomplete refresh stays `limited` with reasons; the prior grounded version remains current until a new version is approved. Provider quota/config failures and acquisition limits are distinct failure causes that preserve the prior version.
- **Honesty states**: `restricted`, `unavailable`, `listed_only`/listed without values, `evidence absent after reviewing`, and `budget_exhausted`/incomplete are distinct. Never infer a value; never claim absence from a missing page; never use LLM recollection as a numeric primary. Acquisition is bounded, resumable and idempotent; exhaustion yields a partial `limited` result, not a full one.

### Operating an OT-security-depth analysis

1. Confirm industry scope, market geography (`global` vs `domestic`), base year and horizon. Never mix global publisher pages into a domestic anchor or vice versa.
2. Start the analysis with the default `evidence_mode = "standard"` (MCP `generate_market_sizing_draft`; browser new-analysis action). Wait for completion or `evidence_review_required`; read `get_market_analysis` / `list_market_analyses` for `evidenceAcquisition`, `evidence_review`, `awaiting_evidence_review` and `missing_actions`.
3. Use the `Publisher Evidence` panel / MCP `get_market_publisher_evidence`, `inspect_market_publisher_series` and `draft_market_publisher_model` to inspect a run, its coverage matrix and conflicts, and to produce a digest-bound preview. In the S1 report, Market Size shows the adopted anchor summary, Allocation shows `Geographic Evidence` (published, calculated, conflict-grouped and modeled values distinguished), and the `External data` / `외부 데이터` tab holds the full source ledger and observation rows with role/basis/conflict filters.
4. Audit the publisher evidence with the `market-data-pipeline` checklist: world + regional/country landing pages + vertical tables, report code/edition, page/table locators, original label/value/unit, market definition, geography parent/child, observation/forecast years, stated vs endpoint-implied CAGR, conflict groups, missing leaves, overlap/double-count checks, and the count/share of nonoverlapping qualifying locations. For OT v20 acceptance: keep the Canadian CAGR conflict visible, use comparable APAC and China terms from the same series for APAC-ex-China without double-counting China, and record 23 observations and eight nonoverlapping locations with the 66.86% coverage proxy.
5. Review supporting-source candidates and external-forecast comparability explicitly (`list_market_supporting_sources` / `record_market_supporting_source` only after analyst confirmation; never auto-write candidates). Record any size/CAGR gaps or conflicts as review evidence; do not silently replace the active external reference.
6. A person approves or rejects the exact draft digest in the review surface with rationale and limits acknowledgement; publish only through the human-authorised action. If the standard evidence set is unavailable, read the `limited` missing actions and surface them — do not present it as standard and do not choose `lightweight` unless the reason is recorded.
7. On rerun choose the default standard mode. Verify prior evidence/supporting sources/sourced model were reused or refreshed; approve the new digest if it changed; keep the prior version current if refresh is incomplete or fails. Use `lightweight` only with an explicit reason, and label the result `limited`.
8. If zero grounded primary candidates exist, the analysis stops with `data_source_required` and no version is created. Use the `DataSourceRequiredNotice` search diagnostics, URL/PDF submission or keyword re-search path to obtain a human-recorded external reference, then rerun; never substitute LLM prior numbers or a waiver.

## Source-based regional sizing in the S1 web service

Use the sourced regional model shape (the default standard path builds it automatically and `seed_market_analysis` also accepts the `sourced_regional_model` body for the manual escape hatch) when a single publication supplies the global revenue anchor, sector shares and sector forecasts, and separately scoped reports provide regional evidence. The service stores a new version and applies the standard matrix validation. The S1 Market Size tab shows the source decisions for that version. The Allocation tab shows the modeled regional inputs and their source terms.

1. Record every source considered, including sources with no compatible market estimate. Select one adopted world anchor. Mark other sources comparison or excluded and record the original market definition, year and decision reason. Link any corresponding supporting source.
2. Enter the adopted source's shares as percentages and its CAGR values as fractions. Keep grouped categories intact unless a comparable source provides a defensible split.
3. Use like-for-like, same-year source values to calculate fixed region estimates and forecast endpoints. Enter signed source terms in USD billions with their observation years. For example, subtract China from Asia Pacific using the same publisher's definitions. Treat the derived region as provisional and record unresolved geography differences.
4. Allocate the world remainder after fixed amounts in proportion to sourced regional base amounts. Record an explicit residual category and its signed calculation. Omit the model if the residual cannot be supported.
5. Enter same-year regional sector shares as optional priors when a comparable source is available. Label reported or calculated inputs and record the calculation. Use the global mix as a proxy for missing inputs. Balance the initial regional cells so they sum to the source-based regional totals and the published global sector totals.
6. Use source endpoints for relative regional growth. Normalize each sector's regional endpoints to its global forecast, then derive the cell CAGR. Treat the results as modeled regional estimates. Check that regional baseline amounts sum to the adopted global anchor and that every sector's terminal total is preserved.

Before applying a proxy, audit the publisher's world, region and country landing pages and vertical tables using the `market-data-pipeline` checklist. Use qualifying published observations from the same report family before modeled allocations. Track report and source locators, missing leaves, hierarchy, overlaps, CAGR conflicts, and the count and share of nonoverlapping qualifying locations. Treat estimates from other publishers as comparisons. Label modeled amounts and distinguish evidence coverage from modeled allocation.

For the OT security v20 acceptance example (MarketsandMarkets TC8139: USD 27.39 billion 2026 baseline, USD 58.94 billion 2031 projection, 16.6% stated CAGR; 29 distinct URLs, 19 source decisions, 2 supporting sources, 2 publisher evidence runs, 6 external-reference rows (5 superseded, 1 active) across v10–v20), keep the Canadian CAGR conflict visible rather than silently selecting a rate. Check that the APAC-ex-China calculation uses comparable APAC and China terms from the same series and does not double-count China. Record the eight nonoverlapping locations and their 66.86% coverage proxy alongside the 23 observations. The existing OT v20 version remains `manual_curated` lineage and is never rewritten or relabelled.

The service validates input structure and arithmetic. The analyst checks report scope, observation comparability and provenance before registration. Regional models and considered-source ledgers are stored with the version. Preserve earlier versions and the active calibration reference.

The S1 web report also exposes the bounded publisher evidence workflow through the `Publisher Evidence` panel and the shared REST/MCP tools (`inspect_market_publisher_series`, `get_market_publisher_evidence`, `draft_market_publisher_model`). Discovery persists a version-scoped evidence run with public excerpts, table locators, limits and conflict candidates. A model draft is digest-bound and must be approved or rejected by a person with a rationale and an acknowledgement of missing evidence, conflicts and assumptions; changing the model or base version invalidates approval. Supporting sources are recorded separately from the active reference through `record_market_supporting_source` and `list_market_supporting_sources`. The `Market Size` tab summarizes the adopted anchor and source role counts, and the `Allocation` tab shows the key rows of `Geographic Evidence` with published, calculated, conflict-grouped and modeled values distinguished. The full source ledger and geographic observations live in the report's `External data` / `외부 데이터` tab with role, basis and conflict filters; use it when auditing rather than expanding the main sizing tabs.

## Context

This skill fixes the PROCEDURE that produced the co-newbiz hydraulic-breaker
market matrix so future sizings follow the same discipline instead of being
re-derived ad hoc. The deliverable of the procedure is always a frozen
research document (`docs/research/<topic>-<year>-<descriptor>.md`) whose
final tables are registered into the assumption registry — a sizing that
never reaches the registry is not finished.

## When to Use

- This skill eight-step systematic market sizing and validation method, distilled from the hydraulic-breaker region×segment×scenario engagement (2026-08) and applied to every new market sizing task. Covers axis definition, anchor triangulation, region×segment allocation, scenario bands, bottom-up vs top-down consistency checking, first-party (company filing) cross-validation, a limitations register, and formal registration into the assumption registry. Since v1.7.0 it also covers the correction write path (inputs only, server re-derivation, gate before save, change record), the value-chain propagation of a correction (an item for a person, never a silent rewrite), CAGR legs (trend first, an accepted break only when the data earns it), and the size-weighted forward-demand growth rate. Since v1.9.0 it covers the S1 default evidence-acquisition workflow (ADR-0235): standard vs lightweight modes, evidence tiers, human evidence review and publication, evidence-preserving reruns, and the OT Security v20 evidence-depth path.
- Trigger phrases: "market sizing", "TAM/SAM/SOM", "market matrix", "region×segment demand estimate", "market cross-validation against filings", "scenario bands for market size", "S1 evidence acquisition", "publisher series evidence", "evidence review".

## Execution Steps

The eight steps: apply in order and document each in the research doc.

**Scope note (v1.9.0).** In the S1 web service, the default evidence-acquisition workflow above runs around these steps and ADR-0217 single-source pinning governs: one adopted primary source sets the anchor, region axis, segments, growth rates and external forecast; other estimates stay comparison/supporting evidence and are never averaged into the anchor. The multi-source triangulation and model-allocation instructions below describe the standalone research-document method and do not override the S1 web rules (use the sourced regional model with publisher observations for the standard evidence path).

### Step 1 — Define the axes and the proxy structure
Fix the three axes up front: **region × end-use segment × scenario**. Choose
region groupings that match how data actually disaggregates (e.g. China
separated from APAC when China dominates unit volume). Identify the proxy
chain (per `proxy-industry-chain`) and note which hops are statistical vs
analytical — the statistical-hop count caps the chain grade (A/B/C) and that
grade caps every downstream conclusion.

**Chain-direction rule**: determine WHERE the industry sits in the value
chain — that decides which adjacent industries to analyze.
- Downstream / end-product industries analyze FORWARD industries (the
  direct customers and the customers' customers) to understand demand
  structure.
- Upstream (raw-material / components) industries analyze BACKWARD
  industries (the direct suppliers and the suppliers' suppliers) to
  understand supply and cost structure.
  Korean relation labels (jeonbang/jeonjeonbang vs hubang/huhubang) live in
  the matrix data and the glossary — not in this English file.
Record the position (upstream/midstream/downstream) and 3–5 adjacent
industries with relation labels; the qualitative opportunity/risk factors
must stay consistent with that direction.

### Step 2 — Anchor the total with triangulation, not a single source
Collect at least 2–3 independent vendor/analyst estimates of the baseline-year
total. Pick a rounded consensus anchor; **explicitly exclude outliers** and
record the exclusion. The anchor total is the one number all later
allocations must reconcile to.

**Deterministic outlier rule**: outlier exclusion MUST NOT rest on analyst or
LLM judgement alone. Compute the median of the source estimates; any source
deviating beyond 3× (or below ⅓ of) the median is mechanically excluded, with
the reason recorded on the source entry. The anchor total is then recomputed
as the mean of the REMAINING consensus sources — a total quoted by the
estimating party is never trusted, because it cannot be guaranteed to exclude
the outlier. Each source entry carries its methodology, source URL (when
known), and as-of date so a reviewer can re-check the exclusion decision.

**Same-source rule.** Two entries are one source when they share a URL, share a
label, or share a URL path or a label once years, editions and generic words
are dropped. The pipeline merges them before the median and the mean are
computed: a web-extracted entry wins over a model-recalled one, and within one
kind the earlier entry wins. The merged-out entry stays in the list as
excluded, with a note naming the entry it was merged into, so it casts no vote
in either calculation. Count sources after merging and outlier exclusion. When
fewer than two consensus sources remain, the step-2 summary carries a
single-source label meaning "one source in effect — not a cross-check": the
mean rests on one number (or on the fallback) and the anchor must not be
presented as multi-source. Read the merge notes before trusting a source
count — a merged-out entry can be a different report that shares a label or a
URL path, and that is a merge to reverse by hand in the research doc.

**Web grounding of the quantitative steps (v1.6.0).** Before it asks the model,
the pipeline searches the web in steps 2, 3, 4, 5 and 5-B. The priority for a
value is an analyst-recorded reference > a value extracted from an excerpt and
validated item by item against that excerpt > the model's prior knowledge > not
entered. A value that cannot be traced to an excerpt is discarded item by item.
By step:
- Step 2: validated size estimates (at most 3) join the model-recalled sources
  (at most 4) in one pool. Only the web-extracted entries carry a URL.
- Steps 3 and 4: excerpts are context for the prompt only (step 3: regional
  share; step 4: growth outlook). No value is taken from them and the cells
  carry no excerpt provenance.
- Steps 5 and 5-B: web extraction is tried only when no recorded reference
  applies. With no excerpts the model prior is used; when that is also
  unavailable, the consensus stays "not entered".
An unconfigured, failed or empty search yields no excerpts and the step runs on
the model prior as before — so a missing web trail is not evidence of absence.
What the analyst still checks: open the URL behind every web-extracted entry
before citing it; record the reference yourself when it must survive re-runs
(step 5-B); and treat an `llm-estimate` matrix as capped at Amber (step 7-A).

### Step 2-A — Demand pipeline tiering (when project-level demand is visible)
Where discrete future orders/projects can be identified (plant construction,
fleet procurement, licensing rounds), list them as a DEMAND PIPELINE with a
per-project confidence tier: Tier 1 = contracted/under construction, Tier 2 =
final approval/early contracting, Tier 3 = bidding/proposal, Tier 4 =
non-binding MOU/early review. Each entry names its source (URL); tier-N
(N>1) demand may only be treated as UPSIDE evidence, never folded into the
baseline anchor.

### Step 2-B — Regulatory environment comparison (when regulation gates demand)
Compare permitting/certification status across the jurisdictions that gate
demand (e.g. KR/US/EU/JP/CN). Mark each item `confirmedDirectly` ONLY when a
primary legal source was read; unconfirmed items are labelled indirect and
cannot be cited as legal conclusions (boundary: inference is disallowed for
regulatory conclusions — confirm against source texts).

### Step 2-C — Forward-demand growth is a size-weighted mean (v1.7.0)
The demand line the pipeline injects into the quantitative steps carries each
linked forward/forward-forward industry's anchor total and growth rate. That
growth figure is the **size-weighted mean of the cells**, never a flat average
over cells:

```
w(r,s) = baseline2026[r][s]     // same industry, same version, same region×segment cell
V      = Σ (w · g) / Σ w        // over cells with a usable g and a usable w
```

Rules:
- The weight is the **2026 baseline cell of the same region/segment** — the one
  stored value that reflects that industry's own revenue mix. No other weight
  source exists, and a weight is never back-solved from a region total, a
  region share or the anchor: an inferred weight is a manufactured number.
- A cell whose weight is `0`, missing, non-numeric or NaN is **dropped from the
  terms** — mathematically identical to a zero-weight term, and the honest count
  of adopted cells stays visible in tests and logs.
- The growth filter stays: a cell enters only with a finite `g > 0`. The
  pipeline clamps stored growth to 0–0.25, so `0` means "no outlook", not
  "0 % growth" — including it would drag the mean toward the clamp floor.
- When the weight sum is zero, the value is **`미측정` with its reason**, never a
  fallback to the unweighted mean. Changing the method while keeping the label
  makes the label false.
- A legacy matrix with no `baseline2026`, or with keys that do not pair with
  `cagrBase`, contributes no weight and reads as `미측정`.
- The reader is told the method in one sentence at the head of the block, with
  the reason in brackets when the value is absent.
- Stated limit: because of the growth filter, a shrinking segment never appears
  in the demand evidence. That is a limit of the evidence, not of the market.

### Step 3 — Allocate region weights and segment mix
Regional weights are model (LLM) estimates, not sourced data. The pipeline
offers web-search excerpts on regional share as background only and instructs
the model not to copy weights or mixes from them; no mechanical check enforces
that instruction, and when the search returns nothing the step runs without
that context. The nearest adjacent market with real disclosure (e.g.
construction-equipment regional splits for an attachments category) is the
comparison an analyst uses to verify the weights afterwards — it is not where
the weights come from.
Segment mix per region is a **qualitative allocation calibrated to the global
cross-check**, not a bottom-up sum — say so in the doc; do not present it as
sourced data. The "key adjustment applied" entry of each region must name its
basis in one sentence: which forward-demand industry's geography, which
calibration driver, or which excerpt it leans on. When the model returns no
rationale, the cell is labelled "rationale not provided" and the weight stays
flagged as unverified — record that fact as it is; do not substitute a
placeholder that reads like a basis. Only a missing rationale is detected: a
rationale that is present is a claim to check, not a source. Never present
such a weight as disclosed-market evidence.

### Step 4 — Differentiate CAGRs by region×segment; set scenario bands
One CAGR per region×segment cell, not one global rate. Scenario bands
(down/base/up) follow one documented band shape around base unless specific
cells have **documented disagreement between source classes** — those get an
explicit wider override band, and the disagreement is the first item to
resolve if better data arrives.

**CAGR legs — trend first, a break only when the data earns it (v1.7.0).**
A growth rate computed from a series is a claim about a shape, so the shape is
established before the number is printed:
- **Fit the whole series first**, with a robust estimator — Theil–Sen, the
  median of the pairwise slopes, applied to the **level** series — and record
  both its sign and its size. A least-squares slope over five points rides on
  the last point; the median resists it.
- **Consider at most one break**, at an interior point that leaves at least
  **3 points in each leg**. Accept it only when **all four** hold: (a) the
  per-leg point minimum above, (b) the two legs' trends have **opposite
  signs** (neither zero), (c) the relative SSE reduction against the single
  trend is at least **60 %**, (d) the second leg's level move is at least
  **30 %** of the first leg's. Any failed condition rejects the break. Condition
  (b) is the one doing the real work: a monotone series can still produce a
  large SSE reduction, so an improvement threshold alone lets a steady grower
  be split into a "slowing" story the data never told.
- **Information criteria are not used** for this decision: at n = 5 the
  four-parameter piecewise model has no defined AICc, and at n = 6 the
  correction penalizes a genuine reversal.
- **Leg CAGR** = `(to / from) ^ (1 / n) − 1`, where `n` is the **period distance
  between the two endpoints in years** — not the number of points. Missing
  years are named as gaps and are **not interpolated**.
- **Every surface names the break year and each leg's own years** and value.
  When a break is accepted, **no single headline growth rate is printed**: one
  number spanning a reversal is a wrong number, not a summary. When no break is
  accepted, the behaviour is exactly the single-trend value it always was —
  a rule that quietly changes every number would be worse than the defect.
- **The composition invariant must hold** for the reported legs:

  ```
  (1 + g₁)^n₁ × (1 + g₂)^n₂ = end / start
  ```

  It holds exactly because each leg's `n` is the period distance between its
  own endpoints, and it is the check that a missing year does not inflate the
  rate. If it does not hold, the legs are not a description of the series.
- **Boundaries**: fewer than 2 points → no CAGR and an "insufficient points"
  status; a leg whose start or end is non-positive → that leg's rate is empty
  with its reason, and the leg is still reported with its years; an all-flat
  series → one leg, direction flat, rate `0` (which is true); only annual,
  quarterly and monthly labels are supported — day-grain and free-text labels
  are refused rather than silently reinterpreted.

Scenarios are applied REGION-RESOLVED, never as a single global CAGR: each
region's down/base/up 2030 projection compounds its own cell CAGRs (4-year
compound from the baseline), and the global roll-up per scenario is the sum
of those regional projections. A global-rate shortcut would erase the
regional character the matrix exists to capture.

**Degenerate-tie and fallback check.** After the cells are computed, the
pipeline flags two kinds of region and records them without repairing them:
regions whose stored baselines and CAGRs are identical in every cell (a
degenerate tie — the rows carry no regional information), and regions where
the model left any cell out and the uniform-baseline or default 0.05 CAGR
fallback filled it. The step-4 summary names the flagged regions and adds a
pending input for them. The values are never spread or jittered to break a
tie; the marker reports a fact, it does not fix it. Check before the matrix is
frozen: enter real estimates for every flagged region, and record the entry in
the limitations list (step 7). A flagged region is a mandatory pending input,
not a cosmetic marker.

### Step 4-A — Track year-by-year market share (separate report section)
Between growth rates (step 4) and verification (step 5), present the market
structure's evolution OVER TIME as its own report section: compound each
cell's base CAGR year by year and show region shares and sizes for every
year of the horizon (stacked area of shares, stacked bars of sizes, and a
per-year share table with the global total row). This makes structural
shifts (which region gains / loses share, and when) visible instead of
collapsing the horizon to a single end-year delta.

### Step 5 — Run the bottom-up vs top-down consistency check
Roll the matrix up to an implied global CAGR and compare against the top-down
consensus rate. Retrieve the consensus rate from public market-research
outlook; if none is obtainable, record the comparison as NOT AVAILABLE rather
than defaulting to zero. Within tolerance → it is an **internal consistency
check only**; both sides ultimately trace to the same class of vendor reports, so
it must NOT be described as independent confirmation. Outside tolerance →
stop and reconcile the allocation before proceeding.

### Step 5-B — External forecast gap analysis (when a future estimate exists)
Our projections are CAGR extrapolations of historical drivers. When a PUBLIC
future estimate for the industry can be obtained (vendor forecast for a
target year), compare it against our extrapolation for the same year:
record the external source, target-year size, and implied CAGR; compute our
size and the gap %. If the two diverge, the historical drivers alone do not
explain the future — analyze WHICH factors close the gap (new or
strengthened drivers: demand triggers, regulation, technology shifts,
substitutes) and record them as `newDrivers` alongside the gap analysis.
If no external forecast is obtainable, keep the CAGR extrapolation as-is —
never invent one. The gap analysis feeds S2 (opportunity discovery) as market insight:
opportunity growth-rate and attractiveness scoring should use the
gap-aware driver view, not the naive extrapolation.

**Recorded reference preference (v1.2.0).** An analyst-recorded external
reference (source label + external CAGR %) takes precedence over the model's
prior knowledge and is reused verbatim on every re-run; a prior-based forecast
is persisted once (`llm_prior`) so later runs stop re-rolling it.

**Calibration trigger (≥20% relative CAGR gap).** When
`|our CAGR − external CAGR| / external CAGR ≥ 20%`, run Step 5-C: attribute
the gap to 2–5 named drivers with a numeric estimated CAGR contribution
(percentage points) and rationale, and store them as PROPOSALS. A person
accepts or dismisses each proposal; accepted drivers plus the recorded
reference and the previous gap are injected as constraints into the next
re-run's anchor/CAGR steps, so successive versions converge instead of
repeating. The version payload records `calibration {gapPct, previousGapPct,
appliedDrivers}` — report the gap trend across versions. Acceptance is a
person's action; the pipeline never applies a driver adjustment by itself.

### Re-analysis and versioning
An analysis is a versioned artifact, never a one-shot. Re-run the pipeline
(a new append-only version) when: the previous run FAILED mid-pipeline, the
analysis date goes stale (default guidance: >90 days), or a better source
arrives. Every re-run lands `version N+1` with a changelog line; prior
versions are preserved so decisions can cite the exact version they relied
on. Freezing + registry registration (step 8) applies to the version an
analyst has confirmed — unconfirmed pipeline output stays flagged as
`llm-estimate` and must not be cited as verified.

### Correction — the one write path, and the server does the arithmetic (v1.7.0)
A person is allowed to be right after the matrix is stored. The correction path
lets them change **inputs only** — the anchor, a region weight, a segment mix,
or one cell's growth rate — and nothing else:

- **One write path.** The server re-derives every cell and every stored derived
  number from the corrected inputs, using the same derivation function the
  pipeline uses. A second implementation of the arithmetic is the defect the
  path exists to remove.
- **Derived, not edited.** Cells, the bottom-up growth rate, the
  external-reference size and gap, the calibration block, the positive-weight
  region scope and the degenerate groups are all recomputed. Changing the
  weight of one region renormalises the others proportionally, and every moved
  value is shown.
- **Preview before save.** The preview runs the same derivation and the same
  gate as the save; the person saves from what the preview showed. A preview
  and a save that can disagree are two implementations again.
- **The consistency gate runs before the new version is stored** (step 5's
  checks over the values about to be written) and refuses: the matrix is not
  stored because a person asked for it. The refusal names the violations.
- **A new version, never an edit.** The correction lands as version N+1; the
  base version is untouched, so a decision recorded against the old version
  stays reproducible.
- **The change record quotes stored values.** From and to are read back after
  the derivation — a requested `26 → 32` that actually stores `30.231` is
  recorded as `26 → 30.231`, and the renormalised neighbours are listed once.
  The record and one audit row are written in the same transaction as the
  version.
- **Model prose is kept and annotated, not rewritten.** A region whose text
  explained the pre-correction numbers gets a mechanical note appended, and a
  region the person supplied a number for is no longer marked as a fallback.
- **Legacy grids are re-entered, never silently repaired.** A matrix stored
  before the gate existed reads with a non-blocking warning, and one that
  predates the derivation rule is re-entered by hand.

### Propagation — a correction raises an item, it never rewrites a neighbour (v1.7.0)
Industries are linked, and one industry's stored numbers do reach another: when
the origin is the analysed industry's **customer** (forward/forward-forward),
its anchor and growth rates feed that industry's context and sensitivity; when
the origin is its **supplier** (backward/backward-backward), no value flows.
So:

- **A correction never rewrites another industry's stored version.** The
  correction's own transaction raises **propagation items** for the industries
  one and two hops away, and that is the whole mechanism — no model call, no
  cascade. The graph is read with two flat queries; depth caps at 2; the origin
  and same-direction siblings get no item.
- **Direction decides the character.** Origin is that industry's customer →
  **action needed** (`반영 필요`): it should be re-analysed against the
  corrected origin. Origin is its supplier → **reference only** (`참고`): no
  re-analysis recommended, and it is still dismissible, because a notice that
  cannot be closed is noise forever.
- **A person starts the update.** Either the item's re-analysis action or a
  batch reflection. Nothing re-analyses itself — this is the one place where
  the workspace's automatic re-analysis policy is deliberately not applied, and
  saying so is part of the rule rather than an omission from it.
- **The chain closes on a successful save.** A neighbour's new stored version
  closes its open items as done and, for depth-1 items only, raises the depth-2
  items for that neighbour's next industries (excluding the origin direction,
  and skipping any industry that already holds an open item for the same
  origin). A failed re-analysis leaves the item marked as re-running and
  records the failure — it is never silently reopened or silently closed.
- **The gap is an estimate until the neighbour is re-run.** Whether the change
  crosses the noise band cannot be known before the re-analysis, so the notice
  says so instead of predicting a number.
- **Dismissal is a person's act and carries a reason**, and closed items stay
  visible as applied or dismissed with that reason.

### Step 6 — Cross-validate against first-party company sources
Go to the actual annual reports / interim reports / filings of listed players
in the category. Validate each matrix claim that CAN be validated
(direction of segment growth, regional market rankings, M&A signaling segment
importance) with quoted language. Then **explicitly list what could NOT be
validated** — when a category is bundled inside larger reporting units
(attachments within a tools division, a brand within a parent's equipment
revenue), region×segment revenue is structurally unavailable from public
filings; record this as a structural disclosure limit, not a search gap, and
name the paid sources (e.g. Off-Highway Research, KHL Yellow Table) that
would close it.

### Step 7 — Register the limitations
The research doc carries a numbered "Known Limitations" section. Each
judgmental calibration, source disagreement, and non-extrapolatable signal
(e.g. a low-base rebound) gets its own numbered entry. Re-state the chain
grade cap so no consumer of the matrix presents it above its confidence.

### Step 7-A — Confidence and risk attachments (always)
Every sizing carries four structured attachments so consumers can see how much
of the matrix is verified:
- **Verification ledger** — each matrix claim mapped to confirmed /
  needs-judgement / could-NOT-verify. Silence is never read as approval:
  unverified claims stay explicitly labelled, and the "could not verify"
  entries must be declared, not dropped.
- **Kill criteria proposals** — the assumptions whose collapse invalidates
  the analysis (with numeric thresholds and severity). These are PROPOSALS
  for analyst review, not automatic verdicts.
- **Per-section confidence grades** (A/B/B-/C/C-/D) — one grade per section,
  not one for the whole matrix; the grade basis (LLM estimate vs web-research
  vs primary source) is stated in the note.
- **RAG cap recommendation** — data confidence caps the overall grade
  (boundary 4): an `llm-estimate` matrix is capped at Amber until the anchor
  triangulation (step 2) and filing cross-validation (step 6) are done and
  the matrix is frozen.

### Step 8 — Formally register into the assumption registry
Per the registry-backed evidence plane (`docs/evidence/README.md`) and the
research doc's "Next Steps for Formal Registration" section, once a project
run exists:
- one row per combination (`kind='assumed'`), key naming
  `<product>.<metric>.<scenario>.<region>.<segment>`
- every row carries `rationale` (including the adjustment basis) and
  `anchor_ref` pointing at the source doc's section
- rows get a `ttl_days` appropriate to the data's freshness horizon
- write through `recordAssumption` (the FR-DATA-07 enforcement path)
- the registry is append-only: corrections land as new rows under the
  supersede discipline, never as edits

## Output Format

A sizing is complete when ALL of the following exist:
1. `docs/research/<topic>-<year>-<descriptor>.md` with the eight steps
   documented, frozen tables, full source list, and limitations register.
2. A registration script (or direct `recordAssumption` calls) that lands the
   matrix rows in the assumption registry, committed alongside the doc.
3. A CHANGELOG entry recording the sizing and its registration.
4. A /market report page section set covering all steps — including the
   region-resolved scenario projections (step 4) and the year-by-year
   market-share section (step 4-A) — with a live step-8 registry status view.

## Terminology (use these labels consistently)

This skill file is English-only per the workspace language policy; the
approved Korean UI labels for each step live in the `STEPS` constant of
`app/web-next/lib/market-sizing.ts` — that constant is the single source of
truth for step labels in UI and Korean deliverables. When writing or
referring to steps, use the concepts below (not the deprecated jargon):

| Step | Concept | Deprecated jargon (do not use) |
|---|---|---|
| 1 | Axis and proxy-structure definition | — |
| 2 | Baseline market sizing via multi-source cross-estimation | "anchor triangulation" |
| 2-A | Demand-pipeline confidence tiering | — |
| 2-B | Regulatory environment comparison | — |
| 2-C | Forward-demand growth as a size-weighted mean (v1.7.0) | bare "average growth rate" |
| 3 | Region and segment allocation | — |
| 4 | Per-cell CAGRs and scenario bands | — |
| 4-A | Year-by-year market-share trend | — |
| 5 | Growth-rate consistency check (bottom-up vs top-down) | bare "consistency check" |
| 6 | Cross-validation against company filings | "first-party source cross-validation" |
| 7 | Known-limitations list | "limitations register" |
| 7-A | Confidence and risk attachments (verification ledger, kill criteria, section grades, RAG cap) | — |
| 8 | Assumption-registry registration | bare "registry registration" |

## Anti-patterns (refuse these)

- Treating a `limited` or `legacy_unknown` version as `standard`, advertising a `lightweight` run as standard, or running `lightweight` without a recorded reason.
- Auto-approving or auto-publishing a sourced regional model, bypassing exact-digest human approval and evidence-limits acknowledgement, or treating an agent draft as a gate decision.
- Letting a standard rerun silently downgrade an evidence-backed version to `legacy_default` / `no_split_anywhere`, or losing prior supporting sources/sourced model evidence on rerun.
- Averaging publisher totals, silently choosing one value from a conflict, or comparing external forecasts numerically without geography/scope/unit/period comparability.
- Mixing global and domestic sources in one matrix, inferring a value for an unreadable cell, claiming absence from a missing page, or writing supporting-source candidates before analyst confirmation.
- A single-source total presented as the market size.
- An anchor total quoted by the estimating party trusted as-is, or outlier
  exclusion left to judgement alone without the deterministic median rule
  (step 2).
- Region×segment tables presented as bottom-up sums when they are calibrated
  allocations.
- A source count that includes merged duplicates, or a single-source anchor
  presented as multi-source (step 2).
- A region weight presented as disclosed-market evidence, or a region whose
  rationale is "rationale not provided" cited with a basis (step 3).
- A degenerate-tie or fallback region frozen as estimated, or values spread by
  hand to make tied rows look different (step 4).
- Scenarios applied as one global CAGR instead of region-resolved cell CAGRs
  (step 4) — this erases the regional differentiation the matrix exists to
  capture.
- Collapsing the projection horizon to a single end-year delta with no
  year-by-year share view (step 4-A).
- Cross-validation against vendor reports described as independent
  confirmation.
- A finished matrix left unregistered because "no project run exists yet" —
  write the registration script anyway (Step 8), so registration is one
  command once the run appears.
- A correction that edits stored cells or derived numbers, or a preview and a
  save that compute the result twice (v1.7.0).
- Another industry's matrix rewritten because the origin industry was
  corrected — the propagation item is the output, not a cascade.
- A propagation notice that starts a re-analysis by itself, or one that cannot
  be dismissed with a reason (v1.7.0).
- A forward-demand growth figure averaged flat across cells, or a weighted mean
  that falls back to the flat average when every weight is zero (Step 2-C).
- A break-year split accepted on fit improvement alone while both legs trend
  the same way, or a single headline growth rate printed across an accepted
  reversal (Step 4).

## Route branches after this skill (meta-model v2)

This skill produces the market insight that feeds S2 opportunities. What
happens AFTER an opportunity is selected depends on the ROUTE DECISION —
and the two branches are structurally different:

- **Brownfield ≠ M&A.** Brownfield means ANY entry that leverages existing
  companies/assets: M&A, JV, strategic investment, minority investment,
  partnership, R&BD combination, corporate venture. M&A is one route among
  seven. The promote/project flow must ask which Brownfield route is intended.
- **Brownfield core object = the Target Company.** After route decision:
  Target Universe → Target Company Long List → screening (strategic fit,
  capability fit, financial, ownership/availability, regulatory) → Target
  Company Short List → DD → Deal/Investment → Project. The Long List →
  Short List narrowing is an independent, repeatable process stage (not a
  loose artifact): candidate universe defined, minimum coverage, attributes
  populated, sources attached; screening evidence, ranking, and exclusion
  reasons recorded. In the product this is the S5 Target Screening panel
  (project_company rows: candidate → target) and /synergy (S3).
- **Greenfield has no Target Company object.** Its questions are "can we
  enter this opportunity with our own capabilities?" and "what must we
  build?": Internal Capability Assessment → Capability Gap → Build / Partner
  / Hire / Invest → Entry Strategy → Business Case → Project. Its S6 gate is
  feasibility/capability-gap verification, NOT due diligence. CDD/TDD must
  never appear before the Brownfield Short List.
- **Project is the shared execution unit** of both branches; only the path
  from Route Decision to Project differs.

## Related Skills

- `proxy-industry-chain` — prerequisite; this skill follows it
- `scenario-planning` — composes with this skill
- `evidence-ledger` — enabled by this skill
