// @version 1.72.0
// v1.72.0 (2026-12-27, T-20261227-025 — design docs/designs/2026-12-27-gateguard-platform-coverage-design.md): `.codex/hooks.json` joins JSON_MERGE_FILES so existing projects receive new Codex hook entries by array-union merge while project-only hooks survive. `.codex/config.toml` stays ADD_IF_MISSING.
// v1.71.1 (2026-12-26): comment only — the README pair's one exception to PRESERVE (DISCLAIMER pass).
// v1.71.0 (design 2026-12-23-co-newbiz-variant-template §9.2): templateSourceError — a variant.json that cannot say reliably whether the project is a template source is an error, never silently 'not a source'.
// v1.70.0 (2026-12-23, design docs/designs/2026-12-23-co-newbiz-variant-template-design.md §4/§9): resolveClaim consults lib/variant-delivery.ts first (scaffold-only / add-if-missing classes per variant; empty table = no change); deliveryClassFor, isScaffoldOnly, isScaffoldOnlyDir and isTemplateSourceProject added; claimAllowsScriptDelivery also refuses ADD_IF_MISSING scripts.
// v1.69.0 (2026-12-23, design docs/designs/2026-12-23-variant-upgrade-tool-defects-design.md): LOCAL_PATCH_MARKER_RE matches real markers only; claimAllowsScriptDelivery added.
// v1.68.0 (2026-12-19, design docs/designs/2026-12-19-ai-governance-and-audit-design.md): docs/ai-governance/assessment.template.json and docs/ai-governance/assessment.json are TEMPLATE_ONLY (template-scope assessment evidence is never synced into projects); projects receive their assessment only from the AI GOVERNANCE SEED step rendering assessment.template.json (never overwritten).
// v1.67.0 (2026-12-13, design docs/designs/2026-12-13-co-security-artex-template-seed-design.md §5.3): resolveClaim adds the services/** branch — PROJECT_STATE / "(project-owned service skeleton)", beside the procedures/region-profiles seed branches and above the generic top-dir fall-through. The scaffold delivers the ARTEX consumer starter; an upgrade never seeds, overwrites or backports a services/** file. No existing claim changed.
// v1.66.0 (2026-12-09, U-006/U-007 — design
//          docs/designs/2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage-design.md):
//          delivery truthfulness. (U-006a) censusDivergentBlocks() — the pure
//          block-level out-of-zone census censusInstructionRegions() now builds
//          its rows from (row text byte-identical). (U-006c) the three new
//          verdicts LOCAL_PATCH_COVERAGE (WARN), JSON_IN_SYNC (INFO) and
//          STUB_RESOLVED_IN_SYNC (INFO) / STUB_RESOLVED_DRIFT (WARN), plus the
//          pure missingTemplatePermissionDeny() posture-regression classifier.
//          (U-007C) composedBodyText/composedBodyEquivalent/composedBodyLineDelta —
//          the composed-body canonical for extends-stub paths.
// v1.65.0 (2026-12-09, T-20261209-001 — design
//          docs/designs/2026-12-09-fleet-delivery-integrity-design.md Defect 2):
//          deliverableCommonAssetDirs() + isKnownTopDir() — the pure enumeration
//          behind upgrade-project's VARIANT ASSET DIRS extension for
//          templates/common top-level asset dirs (schemas/, decisions/,
//          governance/, process/). A variant dir of the same name wins; a
//          KNOWN_TOP_DIRS name or a caller-excluded name is dropped. Also
//          COMMON_DIR_DELIVERY (INFO) joins DecisionVerdict +
//          DECISION_SEVERITY_CONTRACT — the row naming a common-dir delivery.
// v1.64.1 (2026-12-07, ADR-0114 renumber): citation-only update — the Orca ADR moved from 0113 to 0114 when a different ADR-0113 landed on main first; no behavior change.
// v1.64.0 (2026-12-07, design docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md
//          §13.3 — ADR-0114): SCHEMA_TEMPLATE_AUTHORITATIVE_KEYS gains
//          `orca_routes`, alongside `models` and `platform_surfaces`. A route table
//          is workspace vocabulary, not project policy: a project-wins divergence
//          would desync `models` from the routes that translate it into Orca ids
//          (the same argument already recorded for `models`).
// v1.63.0 (2026-12-06, keep disposition QA): canonicalizes nested baseline
//          objects before review hashing so JSON key order does not invalidate
//          an otherwise identical keep review.
// v1.62.0 (2026-12-05, project-preserving upgrade dispositions): v3 delivery
//          manifest contract, exact-path keep review hashing, accepted-divergence
//          decision severity, and strict v1/v2/v3 manifest parsing.
// v1.59.0 (2026-12-01, T-20261201-006 — spec
//          docs/designs/2026-12-01-toolchain-upgrade-and-browser-consolidation-design.md):
//          explicit upgrade claims for the ADR-0109 toolchain SSOT files.
//          `toolchain.json` joins JSON_MERGE_FILES (deep-merge delivers template
//          bun/node pin updates while preserving project-only keys such as
//          co-architect's `"python": "3.14"`). `.tool-versions` joins
//          REGENERATED_FILES + PIPELINE_ARTIFACT_PATHS — it is a generated shim
//          from toolchain.json (regenerated post-upgrade by `toolchain-check.ts
//          --sync` in upgrade-project.ts v1.130.0), so TEMPLATE TREE SYNC never
//          wholesale-overwrites it with a bun+node-only common copy.
// v1.58.0 (2026-11-29, U-20261129-003/-004 — adjudication T-20261129-006, spec
//          docs/designs/2026-11-29-variant-json-backfill-design.md): `variant.json`
//          moves PROJECT_STATE_FILES → ADD_IF_MISSING_FILES (seed-when-absent /
//          withhold-when-present on the TEMPLATE TREE SYNC pass — the docs/project.md
//          v1.12.0 and .trail-wiring v1.38.0 precedent). variant.json is the registry
//          SSOT (skill_manifest, hub.consumes, designLint per-variant override,
//          lifecycle) and every variant template carries a copy, but the PROJECT_STATE
//          claim made upgrades preserve-but-never-create it: pre-stub projects
//          (co-hr, co-news — scaffolded via the legacy new-project path, whose final
//          cleanup also deletes the file) lacked it forever and every consumer keyed
//          on it silently degraded. A project copy that exists is never overwritten
//          (project-wins: the engine records SEED_SKIP; the file is project-operated
//          state — consumption stamps, skill_manifest pins, lifecycle blocks stay).
//          Data-only reclassification — no resolver, engine, or verdict change.
// v1.57.0 (2026-11-28, T-20261128-003 — design
//           docs/designs/2026-11-28-origin-l2-drift-design.md §4.2):
//           DecisionVerdict gains "BASE_SECTION_SEEDED" — the DOCS_MERGE
//           additive base-section seeder's INFO row (upgrade-project.ts
//           v1.128.0; one row per inserted template base-region section,
//           naming the section and its anchor; additive-only). No claim or
//           pass semantics change.
// v1.55.0 (2026-11-26, design docs/designs/2026-11-26-skill-drift-structural-fixes-design.md
//          §4.1 S1): verdict SYNC_TEMPLATE_ADVANCE (INFO) — the equal-version
//          content-aware gate: project bytes equal the delivered baseline while the
//          template moved without a version bump → the template copy delivers
//          (per-file, skills lanes only) instead of stranding the edit as
//          DRIFT_PRESERVE forever. Severity contract row added.
// v1.54.0 (2026-11-26, T-20261126-002): stub version backfill — verdict
//          STUB_VERSION_BACKFILL (INFO) and the pure helper `backfillStubVersion`
//          (advance a project extends-stub's top-level `version` to a NEWER
//          template counterpart; existing `last_updated` re-stamped). The MERGE
//          pass calls it only after a CLEAN managed-body merge.
// v1.52.0 (2026-11-25, T-20261124-007 — design
//          docs/designs/2026-11-25-upgrade-runner-machinery-batch-design.md §4.7):
//          `.github/gitleaks-full.toml` joins LOCKED_FILES — the full-scan
//          secrets config is delivered to every fleet repository, and only a
//          LOCKED or MERGE_MANAGED path may enter the fleetParityCarveOut.
// v1.51.0 (2026-11-25, T-20261124-013 / U-20261123-003 — design
//          docs/designs/2026-11-25-upgrade-runner-machinery-batch-design.md §4.6):
//          three decision verdicts for the engine's script lane —
//          UNCLASSIFIED (WARN: a template script file no lane can place),
//          REGISTRY_DRIFT (ERROR: a delivered script whose SCRIPTS.md row
//          version still differs after reconciliation), L0_ONLY_SKIP (INFO: a
//          script whose only row source is the L0 registry at layer L0/L0-only
//          is never copied to a variant target) — plus the pure helpers
//          `escapeRegistryRowPipes` (a literal pipe inside a backtick code span
//          becomes `\\|`, so the row keeps 8 columns),
//          `registryRowVersion` (splits on unescaped pipes) and
//          `isL0OnlyRegistryRow`.
// v1.50.0 (2026-11-25, PM finding 1 — design
//          docs/designs/2026-11-25-upgrade-runner-machinery-batch-design.md §4.8):
//          content-identity fast path. `classifyProjectState` returns the new
//          state CONTENT_EQUIVALENT when a PROJECT_EVOLVED candidate and the
//          deliverable are byte-equal after removing only the YAML frontmatter
//          keys `version` and `last_updated`, the `lifecycle` block and the
//          `@version` value (`contentEquivalentText`). Every body line stays in
//          the comparison, so a real difference still conflicts. The new
//          decision verdict CONTENT_EQUIVALENT is INFO.
// v1.49.0 (2026-11-23, U-20261122-011 — spec
//          docs/designs/2026-11-23-variant-core-script-loss-detection-design.md §5.2):
//          two pure, unit-pinned loss-transparency helpers. lostLocalPatchIds() names
//          the LOCAL-PATCH ticket ids a delivery would lose (id grammar = the existing
//          LOCAL_PATCH_RE; `pending` included) — wired into the MARKER_LOSS row detail
//          and the adopt-grant override ADOPT row so a deliberate loss is attributable
//          forever. evictedDelta() computes the exact project-authored lines a
//          delivery discards vs the recorded delivery baseline (deterministic: lines
//          absent from BOTH the baseline and the deliverable; blank lines ignored;
//          capped at EVICTED_LINES_CAP + truncated count) — consumed by every deliver
//          path and the --audit-core-deltas legacy scan. Verdict/severity matrix
//          unchanged (detection adds attribution, never new blocks).
// v1.48.0 (2026-11-19, T-20261119-009 — design
//          docs/designs/2026-11-19-delivery-riding-records-design.md): DecisionVerdict
//          gains RECORD_BUMP (INFO), SCRIPT_ROW_SYNTHESIZED (INFO) and
//          UNREGISTERED_SCRIPT (ERROR) — the delivery-riding verdicts. All three
//          fall to pendingKindForDecision's default → null, so no backport gate
//          kind ever attaches.
// v1.47.0 (2026-11-19, T-20261118-005 — design
//          docs/designs/2026-11-18-pin-divergence-symmetry-design.md §6):
//          DecisionVerdict gains SEED_LAG (WARN) — the report-only row for a
//          project pin ahead of / diverged from the template-seed pin in the
//          EXTERNAL DEPS pass. Structurally not a backport-gate kind:
//          pendingKindForDecision's default → null (a pin row can never block
//          an upgrade via the pendingBackport machinery).
// v1.46.0 (2026-11-16, T-20261114-005 — spec
//          docs/designs/2026-11-16-ticket-batch-dev-sync-upgrade-drift-design.md §3):
//          globToRegExp supports one-level {a,b} alternation (non-capturing group;
//          nested/unbalanced braces throw); new exported expandGrantGlobs() splits a
//          top-level comma list (`\,` is a literal comma); DispositionFlag gains
//          optional grants/grantFor so ADOPT decision details name the matched grant.
// v1.45.0 (2026-11-16, T-20261114-004 arm (b) — spec
//          docs/designs/2026-11-16-governance-batch-design.md): permission-widening
//          classification — classifyPermissionWidenings() names template allow
//          entries that widen a stricter project posture: a bare wildcard
//          (Tool(*)) over a tool the project scopes with non-wildcard entries.
//          Non-wildcard template additions always merge (acceptance:
//          Bash(bun scripts/foo.ts:*) still merges), and template default
//          allows merge into projects that do not list the tool yet (the
//          engine contract pinned by upgrade-tree-sync's apply test). The
//          upgrade caller strips classified entries from the merged allow
//          array by default and records a WARN decision naming them.
// v1.44.0 (2026-11-12, U-20261112-003): `rewriteTemplateProvenanceVersion(content, version)` — pure helper that
//          rewrites the `- **Template-Version**: X` line inside the `## Template Provenance` footer of
//          docs/<variant>.context.md to the delivered template version. The footer was written once at scaffold
//          time and never refreshed, so it drifted from template-version.txt (co-consult: 0.5.3 vs 0.30.0).
//          Only that single line changes; the rest of the footer and file is untouched.
// v1.43.0 (2026-11-12, U-20261112-011, user decision): `.mcp.json` REMOVED from TRAIL_RETIRED_SEEDS (explicit,
//          documented shrink of the design 2026-10-31-graft-trail-migration R2.4/R2.6 list). Reason: trail 0.29
//          stores its `trail mcp` server in the root `.mcp.json` (the migration no longer deletes it), and the
//          template seed is the single `trail` entry (command trail, args ["mcp"]). A `.trail/` project lacking
//          `.mcp.json` is now re-seeded; an existing one is JSON-merged via JSON_MERGE_FILES (project-local
//          servers preserved). The graft helper seeds stay retired. JSON_MERGE_FILES doc re-centered on trail.
// v1.42.0 (2026-11-12, DEC-20261111-01, design 2026-11-11-upgrade-overwrite-protection PR-B): E3/E4 — PROJECT_AHEAD (WARN) verdict
//          (project version greater than the template: never delivered, pending backport);
//          resolveEqualVersionDisposition (baseline/vintage-proven equal-version restore -> DRIFT_RESTORED INFO;
//          unproven fork -> CONFLICT ERROR; adopt grant -> ADOPT); resolveUnbaselinedDisposition gains a vintage
//          row (vintage-proven -> ADOPT INFO); E4 manifest types (PendingBackportEntry, pendingBackport/templateDirty/
//          engineVersion on DeliveryManifestV2, DecisionBaseline.provenance/blob, DeliveryDecision.grant) plus the pure
//          pendingKindForDecision / mergePendingBackport writer rule (firstSeen carry-forward).
// v1.41.0 (2026-11-11, DEC-20261111-01 / design
//          docs/designs/2026-11-11-upgrade-overwrite-protection-design.md PR-A):
//          E1 — new verdict EVOLVED_PRESERVE (WARN): resolveDisposition no longer
//          delivers a PROJECT_EVOLVED file when the template content is unchanged
//          since the baseline (it preserves and reports; the adopt-template grant
//          is the only restore path). E2 — LOCAL_PATCH_MARKER_RE counts EVERY
//          LOCAL-PATCH form; new countLocalPatchMarkers / markerLoss /
//          markerLossDetail and verdict MARKER_LOSS (ERROR). New supersetCheck
//          (pure; consumed by the `promoted` ack in a later PR).
// v1.40.0 (2026-11-11, T-20261110-009 Scope A1 — DEC-20261110-04 PR-2, design
//          docs/designs/2026-11-10-delivery-gating-hardening-design.md §4 A1):
//          resolveUnbaselinedDisposition — a NO_BASELINE candidate whose project
//          copy differs from the deliverable is no longer silent: a file carrying a
//          LOCAL-PATCH(upstream-request: …) marker → CONFLICT (ERROR, SKIP;
//          --disposition adopt-template grants ADOPT); unmarked divergence → new
//          verdict UNBASELINED_OVERWRITE (WARN, delivers).
// v1.39.0 (2026-11-11, T-20261110-012 Scope C — DEC-20261110-04 PR-3): DecisionVerdict
//          gains UNVERSIONED_SKIP (WARN, C-E), BEHAVIOR_REGRESSION (ERROR, C-A) and
//          VERIFY_SKIPPED (INFO, C-A) with their DECISION_SEVERITY_CONTRACT rows.
// v1.38.0 (2026-11-08, spec docs/designs/2026-11-08-trail-fleet-standard-design.md
//          — DEC-20261108-01 R2): ADD_IF_MISSING_FILES gains the three .trail
//          skeleton wiring files (`.trail/hook.cjs`, `.trail/README.md`,
//          `.trail/.gitignore` — the vendor's tracked-but-tool-owned commit-once
//          wiring, shipped byte-identical at templates/common/.trail/).
//          ADD_IF_MISSING (seed-when-absent, withhold-when-present) is
//          load-bearing here: without the claim these paths fall through to the
//          generic VARIANT ASSET DIRS branch with wholesale SYNC, which would
//          clobber a `trail init`-refreshed hook.cjs (self-managed surface —
//          docs/self-managed-surfaces.json). The TRAIL_RETIRED_SEEDS guard is
//          untouched: it withholds graft-era seeds, not these trail-era ones.
//          TRAVERSAL_SKIP_DIRS intentionally does NOT list `.trail` — the walk
//          must see the skeleton to deliver it.
// v1.37.0 (2026-11-07, spec docs/designs/2026-11-07-external-deps-machinery-design.md
//          — implements the upstream external-dependency machinery): resolveClaim gains the
//          `external-deps.json` claim — policy PROJECT_STATE, pass EXTERNAL
//          DEPS. The manifest is template-seeded (templates/common +
//          templates/<variant>) but project-operated (the upgrade pass rewrites
//          pin/commit on a compat-gated pin move), so a generic SYNC claim would
//          escalate every pass rewrite to CONFLICT (the delivered-baseline
//          matrix has no baseline for it). The dedicated EXTERNAL DEPS pass owns
//          delivery (seed add-if-missing + interim-manifest reconcile) and all
//          rewrites; TEMPLATE TREE SYNC never touches the file.
// v1.36.0 (2026-11-01, spec docs/designs/2026-11-01-hub-consolidation-design.md
//          Phase 1 batch D): PLACEHOLDER_ALLOWLIST gains the 2 co-develop
//          generic-dev-spine agent canonicals that carry derivation tokens
//          (agents/architect.md, agents/test-runner.md). Their
//          {{PROJECT_IMPLEMENTATION_AGENT}} / {{PROJECT_AUDIT_COMMAND}} tokens
//          are hub-doctrine derivation parameters (Spoke Derivation Note in
//          each file defines unfilled defaults + spoke bindings), never
//          scaffold substitutions — same contract as the batch C skill keys
//          below. Agent files get no platform mirrors at L2 (agent mirrors are
//          a workspace-root generator surface), so plain agent-level keys
//          suffice.
// v1.35.0 (2026-11-01, spec docs/designs/2026-11-01-hub-consolidation-design.md
//          Phase 1 batch C): PLACEHOLDER_ALLOWLIST gains the 5 co-security
//          assurance-suite canonical SKILL.md paths. Their {{PROJECT_*}} tokens
//          are hub-doctrine derivation parameters (Co-develop Integration Note
//          in each file defines unfilled defaults + spoke bindings), never
//          scaffold substitutions — the strict placeholder check must not flag
//          them. Skill-level keys cover the platform mirrors via the
//          mirror-prefix strip.
// v1.34.0 (2026-11-01, design addendum
//          docs/designs/2026-10-31-workspace-schema-merge-delivery-design.md
//          §Addendum, U-20261101-001): template-authoritative vocabulary blocks.
//          The 0.26.0 wave proved the shared-block project-wins rule wrong for
//          `models` and `platform_surfaces`: the MERGE pass stamps the
//          template-authoritative GPT-6.x prose into AGENTS.md §3.6 / CODEX.md
//          WORKSPACE-MANAGED blocks while SCHEMA_MERGE withheld the matching
//          `models.codex` rows from every project — the exact-equality gate
//          (validate-model-registry.ts) failed fleet-wide and each project
//          needed a manual 3-value convergence. Fix: SCHEMA_TEMPLATE_
//          AUTHORITATIVE_KEYS — those two blocks land the template value
//          VERBATIM even when present (and diverged) in the project copy; the
//          divergence is recorded as TEMPLATE_DELTA INFO rows (visibility, not
//          withholding; project-only keys inside the block are dropped and
//          logged the same way). designLint STAYS project-wins (the protected
//          token-debt class); project-only blocks stay preserved; template
//          additions still land.
// v1.33.0 (2026-10-31, design
//          docs/designs/2026-10-31-graft-trail-migration-design.md R2.4 arm (b),
//          U-20261031-009): TRAIL_RETIRED_SEEDS + isTrailRetiredSeed(rel) — the
//          graft-era seeds (.mcp.json, .claude/helpers/graft-hooks.cjs,
//          .claude/helpers/graft-statusline.cjs) that a `.trail/`-marked project
//          treats as retired. The upgrade TEMPLATE TREE SYNC pass consults the
//          predicate before every absent-copy delivery: a retired seed is
//          withheld and decision-logged SEED_SKIP (retired-surface) instead of
//          re-seeded over a trail-init-rewritten tree.
// v1.32.0 (2026-10-31, spec
//          docs/designs/2026-10-31-workspace-schema-merge-delivery-design.md):
//          merge-aware delivery for docs/workspace-schema.json (the co-price
//          0.22.1→0.25.0 / co-architect 0.23.0→0.25.0 upgrade halts). (a) The
//          `SCHEMA_MERGE` policy joins UpgradePolicy + isDeliveryPolicy,
//          claimed by exactly docs/workspace-schema.json via
//          SCHEMA_MERGE_FILE (resolveClaim, above the docs/ SYNC fall-through).
//          (b) mergeWorkspaceSchemaData(template, project) — the block-aware
//          three-way top-level merge (design §4): template-owned class
//          (absent-from-project blocks + the metadata scalars $schema/version/
//          description) lands verbatim; project-owned blocks are preserved
//          untouched; shared blocks recurse leaf-wise with project-wins on
//          existing leaves, template-only keys landing, and ARRAYS ATOMIC
//          (never unioned — the deliberate divergence from
//          mergeSettingsData's settings semantics). Pure in (template,
//          project) → idempotent (double merge is a fixed point). Returns the
//          merged object plus landed / preserved top-level key lists and
//          templateDeltas — every shared-block leaf whose final value differs
//          from the template's (a withheld template change), each with a
//          dotted path, both summarized values, and severity (WARN for
//          scalar/array divergences, INFO for structural mismatches) the
//          engine turns into TEMPLATE_DELTA decision rows. (c)
//          mergeWorkspaceSchemaJson — the file-level wrapper with the
//          mergeSettingsJson output convention (2-space indent + trailing
//          newline; key order follows the project copy, template-added keys
//          append in template order). (d) TEMPLATE_DELTA (INFO default; WARN
//          via the per-row severity override) joins DecisionVerdict +
//          DECISION_SEVERITY_CONTRACT — the decision log owns visibility of
//          template changes the merge withheld; the upgrade stays green.
// v1.31.0 (2026-10-29, spec
//          docs/designs/2026-10-29-delivery-bookkeeping-engine-design.md,
//          DEC-20261029-01): TOMBSTONE_CLEARED (INFO) and
//          STUB_VERSION_DIVERGENCE (INFO) join DecisionVerdict +
//          DECISION_SEVERITY_CONTRACT. TOMBSTONE_CLEARED records an applied
//          --clear-tombstone grant that deleted ≥ 1 manifest entry (the
//          retraction becomes auditable in the unified decision log instead of
//          a silent manifest rewrite; schemaVersion stays 2 — additive
//          verdicts only). STUB_VERSION_DIVERGENCE surfaces the stub-frontmatter
//          backfill contract's sanctioned divergence: an existing stub
//          `version` that differs from its template counterpart (a deliberate
//          pin — INFO, never WARN; the backfill never overwrites it).
// v1.30.0 (2026-10-28, design
//          docs/designs/2026-10-28-instruction-ownership-backport-hardening-design.md
//          D1/D2): instruction-file region taxonomy + merge-time region census.
//          REGION_IN_SYNC (INFO) / EVOLVED_REGION (WARN) / TEMPLATE_AHEAD_REGION
//          (WARN) join DecisionVerdict + DECISION_SEVERITY_CONTRACT; pure
//          helpers: INSTRUCTION_FILE_RELS (the five instruction files),
//          scanInstructionRegions (I1 managed zones + skeleton-registry
//          sections / I2 VARIANT-* project-state marker sections / I3 free-form
//          template-echo spans), censusInstructionRegions (out-of-zone LCS diff
//          → per-block rows; identical files produce ZERO rows — the §6
//          dry-run-parity guarantee), spanCarriesProjectAuthoredLines (the
//          write-channel escalation predicate), instructionCensusGate (the
//          shape handed to the managed-block/skeleton merge libs). Data +
//          pure helpers only — the merge libs stay the write channels.
// v1.29.0 (2026-10-28, T-20261028-013 — spec
//          docs/designs/2026-10-28-instruction-ownership-backport-hardening-design.md
//          D9/Q5): STUB_VERSION_BUMP_ADVICE (INFO) joins DecisionVerdict +
//          DECISION_SEVERITY_CONTRACT. The upgrade-project agents/ pass emits it
//          when a stub-composed file reaches the equal-version drift arm with
//          templateChanged — stub-owned fields moved template-side without the
//          stub `version` bump that would have made the change arrive as a
//          normal version-gated ADOPT (design D9 rule). Advisory-only this wave
//          (design §10 Q5 default); the validate-templates enforcement check is
//          a follow-up if drift appears.
// v1.28.0 (2026-10-28, T-20261028-010 — spec
//          docs/designs/2026-10-28-stub-frontmatter-backfill-design.md): stub
//          frontmatter scalar backfill. Exports backfillStubFrontmatter() —
//          fills MISSING top-level scalar tier/version/last_updated keys in a
//          project extends-stub from its template counterpart (tier from the
//          counterpart's scalar, version verbatim, last_updated = the delivery
//          date), and STUB_FM_BACKFILL (INFO) joins DecisionVerdict +
//          DECISION_SEVERITY_CONTRACT. The validate-model-registry v2.1.0
//          missing-tier FAIL flip (template-v0.22.0) turned stubs whose
//          frontmatter predates the field red, and no delivery pass adds a
//          missing key: the v1.24.0 normalizer rewrites an EXISTING tier block
//          only, and the agents/ version-gated passes replace frontmatter
//          wholesale. Guards: the project content must itself be stub-shaped
//          (a column-0 `extends:` in the frontmatter — resolved agent bodies
//          are never touched, the v1.24.0 ownership contract stays intact);
//          MISSING = the column-0 key is absent (existing values are never
//          overwritten — deliberate project divergence stays; empty-value keys
//          stay out of scope; nested lifecycle-block keys are never touched);
//          filled keys append at the end of the frontmatter body; CRLF
//          preserved; idempotent; body bytes untouched (frontmatter scalars
//          only — frontmatter ownership for stubs is template-side, body stays
//          project-owned, cf. U-20261028-001).
// v1.27.0 (2026-10-28, U-20261028-001 — spec
//          docs/designs/2026-10-28-delivery-tombstone-ownership-design.md,
//          D1–D3 + D6): delivery tombstones. Additive data + one pure guard
//          predicate — NO resolver/classifier change (D6 keeps the
//          overwrite-policy boundary). (a) `TombstoneEntry` +
//          `DeliveryManifestV2.tombstones` (optional additive key,
//          schemaVersion stays 2 — the same grace pattern as the v1→v2
//          migration): `{ [rel]: { hash, templateVersion, recordedAt,
//          reason } }`, `hash` the last delivered baseline (baselineKeyFor
//          form) at recording time. (b) `TOMBSTONED` (ERROR — first
//          observation of a project-side deletion of a previously delivered
//          file; delivery refused until an explicit `--tombstone <glob>`
//          confirms the deletion intent) and `TOMBSTONED_SKIP` (INFO — the
//          recorded deletion is honored; the path stays absent) join
//          DecisionVerdict + DECISION_SEVERITY_CONTRACT. (c)
//          `tombstoneGuard(rel, prior, absent)` — the D2 fire condition
//          `absent(project, rel) && (prior.tombstones[rel] ||
//          prior.baselines[rel])` as a pure predicate; consulted by every
//          absent-copy delivery branch BEFORE the copy. The guard never
//          reads the disposition flag — per D3b `--disposition
//          adopt-template` cannot override a tombstone (taking template
//          content back onto a tombstoned path requires
//          `--clear-tombstone`). Firing only for paths a pass actually
//          walks (template-shipped candidates) makes template-side renames
//          false-positive-free — a renamed-away path is no longer a
//          candidate, so nothing fires.
// v1.26.0 (2026-10-28, T-20261028-002 — spec
//          docs/designs/2026-10-28-ticket-runner-mechanical-batch-design.md §3):
//          globToRegExp zero-segment semantics — `/**/` also matches zero
//          intermediate segments (a/**/b matches a/b) and a leading `**/`
//          matches top level (**/b matches b). The old `.*`-substitution
//          demanded literal slashes around the wildcard, so narrowed
//          --disposition adopt-template globs silently skipped exactly those
//          paths. Trailing `/**` and bare `**` semantics unchanged.
// v1.25.0 (2026-10-27, T-20261027-004 — spec
//          docs/designs/2026-10-27-sync-overwrite-policy-design.md): delivery-
//          decision observability data + pure helpers (design D1/D2/D3). New
//          exports, NO classification change (the deny-list resolver above is
//          untouched): DeliveryDecision/DeliveryManifestV2 types (manifest v2
//          schema §7 — `files` array preserved verbatim for isDeliveredDiff and
//          the PR-body compose), DECISION_SEVERITY_CONTRACT (§7 severity
//          contract: INFO mechanics / WARN divergence / ERROR needs explicit
//          disposition), sha256Hex + baselineKeyFor (D1 delivered-baseline
//          provenance keys — raw bytes for plain files, lifecycleless bytes for
//          agents/ so the re-stamp and lifecycle-block preservation never read
//          as project evolution), classifyProjectState (UNTOUCHED == baseline /
//          IN_SYNC == today's deliverable / PROJECT_EVOLVED == both differ /
//          NO_BASELINE = pre-baseline degrade), resolveDisposition (D2 matrix:
//          project-evolved + template-changed under a version-gated overwrite
//          pass escalates to CONFLICT severity ERROR, default SKIP, explicit
//          adopt-template disposition delivers; template-unchanged evolution
//          delivers as EVOLVED WARN), globToRegExp for
//          --disposition adopt-template[=glob], and
//          manifestHasUnresolvedErrors for the dev-sync step 3.9 D3.1 gate.
// v1.24.0 (2026-10-27, T-20261027-005): exports normalizeAgentTierFrontmatter()
//          — the ADR-0102 scalar-tier frontmatter normalizer for the upgrade
//          MERGE (agents/pm.md) and agents/ delivery passes. The post-soak
//          validate-model-registry flip (T-20261027-003) hard-FAILs any project
//          agent whose frontmatter still carries a legacy per-platform tier map,
//          and neither pass touched frontmatter before (MERGE unions managed
//          blocks only; the agents/ pass dead-ended on variant extends-stubs).
//          Pure function: replaces ONLY the legacy tier block with the
//          template's scalar value when the template side is already scalar
//          (template authoritative for the managed key); a project scalar that
//          differs from the template scalar is deliberate divergence — returned
//          as conflict:true, untouched. Idempotent; CRLF-preserving.
// v1.23.0 (2026-10-27, U-20261027-002 + U-20261026-009): two fixes.
//          (U-20261027-002) `scripts-snapshot.json` and
//          `.claude/last-upgrade-pr-body.md` join PIPELINE_ARTIFACT_PATHS —
//          both are regenerated by upgrade-project AFTER the delivery manifest
//          is written (post-upgrade snapshot regen / PR-body compose), so they
//          can never appear in manifest.files; when their content changed, the
//          changed-file list failed isDeliveredDiff() and dev-sync step 3.9
//          hard-blocked a purely template-delivered diff (observed on the
//          2026-10-27 fleet upgrade wave). (U-20261026-009) lifecyclelessText()
//          also strips top-level `last_updated:` lines: the upgrade engine now
//          re-stamps delivered agents' frontmatter date (upgrade-versions.ts
//          bumpFrontmatterLastUpdated), so the agents/ SYNC_IF_NEWER drift
//          compare must ignore bump-only date differences or every re-stamped
//          file would re-report DRIFT (restored to canonical) on the next
//          upgrade — the same tolerance agent-lifecycle-audit's
//          isMetadataOnlyChange already implements.
// v1.22.0 (2026-10-07, U-20261006-001): `scripts-snapshot.json` moves from
//          PROJECT_STATE_FILES to REGENERATED_FILES. The snapshot is generated
//          state — written at scaffold/adopt (new-project §5.5c, adopt-project
//          §15, helpers/write-scripts-snapshot.ts) and now regenerated
//          post-upgrade (upgrade-project) — never template-delivered, and
//          never a frozen-at-scaffold artifact: PROJECT_STATE preserved it
//          forever, so the Script version comparison re-reported the same
//          scaffold-era drift on every upgrade.
// v1.21.0 (2026-10-01, ADR-0076 amendment): the `.claude/skills/graft/**` → TEMPLATE TREE
//          SYNC special case is removed. graft moved into the skills/ SSOT, so it is delivered
//          by the platform-mirror rule (sync-skills.ts) to all five platform dirs like any skill.
// v1.20.0 (2026-10-01, T-20260930-026 PR-A, ADR-0094): `.github/workflows/ci.yml` joins
//          MERGE_MANAGED_FILES (was the final SYNC whole-file overwrite, which erased any
//          project job — co-newbiz lost its unit-test job twice). The MERGE pass routes it
//          to lib/ci-workflow-merge.ts: template-owned jobs stay authoritative, only the
//          validated PROJECT-JOBS region is project-owned; fail-closed, atomic write.
// v1.19.0 (2026-09-30, T-20260927-010): `region-profiles/**` claims ADD_IF_MISSING on
//          the new dedicated REGION PROFILES pass — the ADR-0091 structured regulatory
//          layer is delivered once and never overwritten (project deltas are
//          intentional; prevents the procedures/** clobber class on co-price KR.yaml).
// v1.18.0 (2026-09-27, ADR-0093 — spec
//          docs/designs/2026-09-27-hermes-md-instruction-file-design.md):
//          HERMES.md joins MERGE_MANAGED_FILES — the Hermes member of the
//          CLAUDE/GEMINI/CODEX instruction-file family (a Hermes-specific
//          behavioral file, not an AGENTS.md copy). Same rationale as
//          CODEX.md's v1.13.0 join: resolveClaim('HERMES.md') must hit the
//          MERGE pass so TEMPLATE TREE SYNC never wholesale-overwrites a
//          project's copy; the MERGE push delivers it for hermes/all.
// v1.17.0 (2026-09-25, ADR-0088 W2): `.hermes` joins the platform set —
//          `.hermes/skills` claims SYNC via sync-skills.ts (platform mirror)
//          above every blanket rule (the graft fleet-gap ordering invariant),
//          `.hermes` joins the blanket SYNC claim (no project-owned config
//          exists today; reclassify if one appears) and KNOWN_TOP_DIRS.
// v1.16.0 (2026-09-25, registry & platform-policy completeness batch — spec
//          docs/designs/2026-09-25-registry-policy-completeness-design.md
//          R4): `.agents/mcp.json` joins JSON_MERGE_FILES (design D6) — same
//          genus as root `.mcp.json` (ADR-0076 v1.2.0 precedent): pure JSON
//          carrying MCP server registrations a project may customize; the
//          blanket `.agents` SYNC claim would destroy project-only servers on
//          every upgrade. Fleet copies are byte-identical to the template seed
//          today, so the rollout is a no-op for existing projects and
//          protective for future ones. `.codex/config.toml` deliberately stays
//          ADD_IF_MISSING with the rationale documented at the claim site
//          (design D7).
// v1.15.0 (2026-09-25, T-20260924-003 — spec
//         docs/designs/2026-09-25-inventory-decisions-batch-design.md R2.4):
//         exports isExtendsStub(content) — the ADR-0033 extends-stub shape
//         test the upgrade agents/ SYNC pass now uses to skip template stub
//         files (they resolve at scaffold/adopt time; delivering the 8-line
//         stub over a project's resolved body was the v1.35.0 drift-
//         reconciliation clobber proven on Projects/co-work agents/pm.md).
// v1.14.0 (2026-09-25, T-20260924-011 — spec
//         docs/designs/2026-09-25-codex-merge-claim-routing-design.md D2/D3/R3):
//         exports VARIANT_ASSET_DIRS_PASS (the pass id already returned for every
//         top-level dir outside KNOWN_TOP_DIRS) alongside TEMPLATE_TREE_SYNC_PASS,
//         and resolveClaim uses it at the fallback branch — upgrade-project's
//         VARIANT ASSET DIRS pass now filters every walked file by claim-pass
//         identity, ending the procedures/** inversion (the asset pass's
//         hash-sync overwrite contradicted the PROCEDURES pass's per-entry
//         add-if-missing ownership; the dedicated pass is the sole delivery
//         channel for procedure entries). No classification changed — only the
//         pass-id constant is new.
// v1.13.0 (2026-09-24, platform-parity P1 bug 4 — spec
//         docs/designs/2026-09-24-platform-parity-p1-bugfixes-design.md D4):
//         CODEX.md joins MERGE_MANAGED_FILES — resolveClaim returns
//         { policy: 'MERGE_MANAGED', pass: 'MERGE' }, so the TEMPLATE TREE SYNC
//         pass can no longer wholesale-overwrite a divergent project CODEX.md
//         (the destructive overwrite path is dead; the MERGE pass owns delivery).
// v1.12.0 (2026-09-24, scaffold identity overview — spec
//         2026-09-24-scaffold-identity-overview-design): docs/project.md claims
//         ADD_IF_MISSING on the TEMPLATE TREE SYNC pass (project-owned identity
//         seed — upgrade copies it only when absent, never overwrites); without
//         the explicit claim the deny-list fallback (SYNC) would wholesale-copy
//         the template seed over user content on every upgrade (the co-abap
//         docs/context.md regression class). docs/project.template.md joins
//         TEMPLATE_ONLY (scaffold-removed): new-project renders it into
//         docs/project.md and deletes the raw copy, so an upgrade must never
//         resurrect it. This claim MUST land in the same change set as the
//         docs/context.md 2.13 footer bump — the bump is what makes every
//         project's next upgrade walk the TEMPLATE TREE SYNC pass.
// v1.10.0 (2026-09-21, rollout hardening): isDeliveredDiff() — a changed-file list
//         is fully explained by a recorded upgrade delivery (delivered files ∪
//         pipeline artifacts) so dev-sync step 3.9 can auto-apply E5 (sync-only)
//         instead of blocking routine fleet resyncs.
// v1.8.0 (2026-09-17, T-20260917-009): SCAFFOLD_COMMON_OWNED_FILES exported —
//         new-project's variant-overlay skip and validate-templates WS-07 both
//         derive from this one classification instead of parallel hand lists.
// v1.7.0 (2026-09-17, T-20260917-001): MERGE_MANAGED_FILES exported so the
//         validate-templates managed-block-parity arm (PM-04) enforces
//         common→variant parity over the same file set upgrade MERGE unions.
// v1.6.0 (2026-09-16, T-20260916-010): docs/VERSION_MANIFEST.md joins
//         REGENERATED_FILES. Variant templates stopped shipping the stub
//         manifest (validate-templates `variant-version-manifest` arm retires
//         the stub class); the project manifest is generated state — produced
//         post-delivery by new-project.ts §7.8 and regenerated post-upgrade by
//         upgrade-project.ts. Without this reclassification the deny-list
//         default (TEMPLATE TREE SYNC / SYNC) would deliver any future
//         template copy over a project's generated manifest.
// v1.5.0 (2026-09-12, T-20260912-021): PLACEHOLDER_ALLOWLIST gains
//         skills/explain-me/templates/report.html and skills/explain-me/references/BUILD_GUIDE.md
//         — the skill's own report template + authoring guide substitute their {{tokens}} at
//         project RUNTIME (not scaffold time), so they ship verbatim by design. Context: the
//         files reached templates/common when the explain-me L0↔L1 mirror drift was fixed
//         (only SKILL.md propagated before, leaving a broken half-skill in projects).
// v1.2.0: graft fleet surface (ADR-0076): .mcp.json + opencode.json join JSON_MERGE_FILES
//         (project-owned MCP servers survive the union); .claude/skills/graft/** claims
//         TEMPLATE TREE SYNC before the platform-mirror rule (the skill is hand-maintained
//         outside the SSOT skills/, so sync-skills.ts can never deliver it — the verified
//         fleet-gap root cause); .codex/** is ADD_IF_MISSING (co-abap/co-safety own their
//         config.toml; the graft section is seeded only into projects lacking the file).
// v1.1.0: .env.sample reclassified PRESERVE → SYNC/ENV_SAMPLE SYNC (upgrade-project v1.23.0):
//         the upgrade path now re-delivers template env-key changes with scaffold-parity
//         country pruning applied (shared scripts/lib/env-sample-blocks.ts), so template
//         .env.sample additions reach existing projects without re-injecting pruned
//         country blocks.
// upgrade-policy.ts — Upgrade classification SSOT (2026-09-11-upgrade-policy-coverage-design.md)
// Classifies EVERY project-relative path a template can deliver. The fallback claim is
// TEMPLATE TREE SYNC (deliver by default): coverage is deny-list, not an enumeration, so a
// template file added without any governance decision still reaches existing projects.
//
// Consumers:
//   - scripts/upgrade-project.ts — the TEMPLATE TREE SYNC pass delivers every file whose
//     claim.pass === TEMPLATE_TREE_SYNC_PASS (legacy passes keep owning their classified paths).
//   - scripts/check-upgrade-coverage.ts — reports the classification matrix over the whole
//     effective template tree and gates on the strict checks (placeholders, WS-07, JSON health).

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
// v1.49.0: the LOCAL-PATCH id grammar (U-20261122-011) — same import the engine
// already ships to scaffolds (upgrade-project.ts imports this helper too), so the
// delivery set is unchanged and no @l2-propagate marker is introduced (the
// local-patch-scan v1.0.1 lesson, U-20261012-001).
import { LOCAL_PATCH_RE } from "../helpers/local-patch-scan.ts";
import { type DeliveryClass, VARIANT_DELIVERY, type VariantDeliveryTable } from "./variant-delivery.ts";

/** Delivery policies. `SYNC` is the default fallback (deliver with conflict warning). */
export type UpgradePolicy =
  | "LOCKED"
  | "MERGE_MANAGED"
  | "OVERWRITE"
  | "VERSIONED_SYNC"
  | "HASH_SYNC"
  | "ADD_IF_MISSING"
  | "REGENERATED"
  | "PRESERVE"
  | "PROJECT_STATE"
  | "TEMPLATE_ONLY"
  | "JSON_MERGE"
  | "SCHEMA_MERGE"
  | "WORKSPACE"
  | "SYNC";

export interface UpgradeClaim {
  policy: UpgradePolicy;
  /** Which upgrade-project.ts pass owns (or, for TEMPLATE_TREE_SYNC_PASS, should deliver) this path. */
  pass: string;
}

/** Pass id of the default-policy delivery pass in scripts/upgrade-project.ts. */
export const TEMPLATE_TREE_SYNC_PASS = "TEMPLATE TREE SYNC";

/** Pass id of the generic VARIANT ASSET DIRS delivery pass in scripts/upgrade-project.ts
 *  (every top-level template dir outside KNOWN_TOP_DIRS — co-safety's workflows/,
 *  co-design's decisions/, …). Exported so the pass's per-file claim filter compares
 *  identities, not a second hard-coded literal — the same drift class
 *  TEMPLATE_TREE_SYNC_PASS exists to prevent (T-20260924-011, design D2/D3). */
export const VARIANT_ASSET_DIRS_PASS = "VARIANT ASSET DIRS";

/** Pass id of the dedicated REGION PROFILES delivery pass (T-20260927-010): add-if-missing
 *  per file for `region-profiles/**` — the ADR-0091 structured regulatory layer. Project
 *  deltas (Tooling & Skill Mapping, maintainer fields — ADR-0091 R2) are intentional, so a
 *  template update must never overwrite a delivered file (the procedures/** clobber class,
 *  T-20260924-011). Without the claim the resolveClaim fallthrough assigned these paths
 *  plain SYNC on the VARIANT ASSET DIRS pass. */
export const REGION_PROFILES_PASS = "REGION PROFILES";

// ── Legacy pass inventories (mirrored from scripts/upgrade-project.ts; drift-guarded by tests) ──

/** GOVERNANCE FILES SYNC list (upgrade-project.ts). SECURITY.md added per design D5. */
export const GOVERNANCE_FILES = ["LICENSE", "SECURITY.md"] as const;

/** docs/ subdirectories that are PROJECT WORKSPACES: template seeds are add-if-missing only;
 *  project artifacts there are never overwritten and never pruned. `specs` (ADR-0074): the
 *  registry seed is what activates the Universal Design Gate in a project — it MUST ride the
 *  TEMPLATE TREE SYNC pass (a named pass with no delivery code is silently never delivered:
 *  the 2026-09-12 DESIGN GATE SEED incident). */
export const WORKSPACE_DOC_DIRS = [
  "designs",
  "drafts",
  "reports",
  "research",
  "findings",
  "threat-models",
  "lifecycle",
  "specs",
] as const;

/** Platform settings files merged (not overwritten) by the TEMPLATE TREE SYNC pass.
 *  ADR-0076 (originally the graft registration, now the `trail` MCP server — root `.mcp.json`
 *  holds a single `trail` server with args ["mcp"]): .mcp.json and opencode.json carry MCP server registrations — projects
 *  may hold project-only servers (co-newbiz, co-safety, co-abap), so they deep-merge like
 *  the platform settings instead of syncing. `.agents/mcp.json` joined in v1.16.0 (registry
 *  completeness R4.1, design D6): same genus as root `.mcp.json` — pure JSON of the same
 *  shape carrying MCP server registrations. The blanket `.agents` SYNC claim below would
 *  have destroyed project-only servers on every upgrade; fleet copies are byte-identical
 *  to the templates/common seed today, so the merge is a no-op rollout (ADR-0076 v1.2.0
 *  precedent). */
export const JSON_MERGE_FILES = [
  ".claude/settings.json",
  ".gemini/settings.json",
  ".codex/hooks.json",
  ".mcp.json",
  "opencode.json",
  ".agents/mcp.json",
  "toolchain.json",
] as const;

/** Graft-era seeds retired by the trail migration (design
 *  docs/designs/2026-10-31-graft-trail-migration-design.md R2.4 arm (b),
 *  U-20261031-009). When the project carries `.trail/` — the trail-migration
 *  marker that `trail init` creates — these template seeds are treated as
 *  RETIRED: `trail init` rewrote the same surfaces (MCP entries swapped,
 *  helpers replaced by `.trail/hook.cjs`) and deliberately deleted the project
 *  copies, so an absent-copy re-seed would resurrect pre-migration state. The
 *  upgrade TEMPLATE TREE SYNC pass withholds them and decision-logs
 *  `SEED_SKIP` (retired-surface) instead. Kept as a data export so the guard is
 *  unit-pinnable; the list never shrinks silently (design R2.6: graft-era
 *  tolerance stays while any project is pre-migration). Shrink record: v1.43.0
 *  (2026-11-12) removed `.mcp.json` — trail 0.29 keeps its `trail mcp` server there
 *  and `trail init` no longer deletes it, so it is a live seed (JSON-merged). */
export const TRAIL_RETIRED_SEEDS = [".claude/helpers/graft-hooks.cjs", ".claude/helpers/graft-statusline.cjs"] as const;

/** True when `rel` is a graft-era seed retired by the trail migration. */
export function isTrailRetiredSeed(rel: string): boolean {
  return (TRAIL_RETIRED_SEEDS as readonly string[]).includes(rel.replace(/\\/g, "/"));
}

/** Normalise a relative path's separators to `/`.
 *
 *  Directory walkers disagree by OS: `readdirSync` + name joins give `/` on every
 *  platform, while `Bun.Glob.scanSync` yields `\` on Windows. Every manifest key,
 *  decision path, policy key and registry row is POSIX-style, so a walker result
 *  must pass through here before it is compared, recorded or printed. A backslash
 *  is not a legal filename character on Windows, so the rewrite there is lossless;
 *  on POSIX it is a no-op (a backslash can be a literal filename character).
 *  `platform` is a parameter so the Windows arm is unit-testable on any OS. */
export function toPosixPath(rel: string, platform: string = process.platform): string {
  return platform === "win32" ? rel.split("\\").join("/") : rel;
}

/** The one file the SCHEMA_MERGE delivery policy claims (spec
 *  2026-10-31-workspace-schema-merge-delivery-design §3): docs/workspace-schema.json —
 *  the fleet SSOT for platform/model registries, route-audit tripwires, and design-lint
 *  gate config, read directly by six consumer scripts (an override-only route cannot
 *  serve them). Generic SYNC whole-content delivery clobbered project-evolved gate
 *  config (co-price's 131-entry designLint allowlist + tokenSources) and the
 *  conflict-skip path blocked the 0.25.0 upgrades entirely; SCHEMA_MERGE delivers
 *  template-added blocks (platform_surfaces, routeAudit) while the merge preserves
 *  project-owned content (design §4). */
export const SCHEMA_MERGE_FILE = "docs/workspace-schema.json";

/** Files whose scaffold-delivered copy was intentionally left unsubstituted — `{{tokens}}` are
 *  expected content, so the coverage validator's placeholder check must not flag them. */
export const PLACEHOLDER_ALLOWLIST = new Set([
  "docs/README.template.md",
  "docs/README_ko.template.md",
  // explain-me ships its own report TEMPLATE + authoring guide; the {{tokens}} are
  // substituted by the skill itself at project runtime (report generation), never by
  // scaffolding — exactly the "ships verbatim unrendered by design" contract above.
  // (T-20260912-021: the files reached templates/common when the skill's L0↔L1
  // mirror drift was fixed; before that only SKILL.md propagated and projects got a
  // broken half-skill.)
  "skills/explain-me/templates/report.html",
  "skills/explain-me/references/BUILD_GUIDE.md",
  // co-security assurance-suite canonicals (hub doctrine, spec
  // 2026-11-01-hub-consolidation-design Phase 1 batch C): the {{PROJECT_*}}
  // tokens are hub-doctrine derivation parameters substituted when a spoke
  // variant adopts the doctrine (each SKILL.md's "Co-develop Integration Note"
  // defines the unfilled defaults and bindings) — never by scaffolding. Same
  // "ships verbatim unrendered by design" contract as explain-me above; the
  // mirror-prefix strip in check-upgrade-coverage.ts covers the platform
  // mirrors via these skill-level keys.
  "skills/samm-maturity/SKILL.md",
  "skills/sarif-exporter/SKILL.md",
  "skills/spdx-sbom/SKILL.md",
  "skills/stride-threat-matrix/SKILL.md",
  "skills/finding-reconciliation/SKILL.md",
  // co-develop generic-dev-spine agent canonicals (hub doctrine, spec
  // 2026-11-01-hub-consolidation-design Phase 1 batch D): derivation tokens
  // per the batch C contract above; agent files carry no L2 platform mirrors.
  "agents/architect.md",
  "agents/test-runner.md",
]);

// ── Scaffold-parity facts (mirrored from scripts/new-project.ts) ─────────────────────────────

/** Staging zones the scaffold DELETES after copying (mirrored from scripts/new-project.ts
 *  L1_ONLY_DIRS + the template-only docs removal loop) — template-side only; upgrading them
 *  into a project would resurrect files the scaffold deliberately removed. docs/specs left
 *  this list in ADR-0074 Amendment 2: its registry seed activates the Universal Design Gate
 *  in projects and rides the WORKSPACE seed semantics above. */
const TEMPLATE_ONLY_DIRS = ["docs/_common", "docs/_templates", "docs/_examples", "docs/variants", "docs/adr"];

const TEMPLATE_ONLY_FILES = new Set([
  "docs/variant.context.template.md",
  "docs/project.template.md", // rendered into docs/project.md at scaffold time, then removed (spec 2026-09-24-scaffold-identity-overview-design)
  "docs/ai-governance/assessment.template.json", // rendered into docs/ai-governance/assessment.json at scaffold/upgrade time; never delivered raw (design 2026-12-19-ai-governance-and-audit-design)
  "docs/ai-governance/assessment.json", // template-scope promotion assessment is template-side evidence only; never synced into projects (project seed comes from assessment.template.json)
  "agents/lifecycle-manager.md",
  "agents/_COMMON.md",
  "agents/pm.md.backup",
  "scripts/propagation-map.json",
]);

/** Project-owned identity seed (spec 2026-09-24-scaffold-identity-overview-design,
 *  §13.2 guard retention): DEFENSIVE NO-OP as a claim — the TEMPLATE TREE SYNC
 *  walk enumerates template-side files only, so this claim never fires (the seed
 *  is delivered by upgrade-project's dedicated IDENTITY SEED step). It stays as
 *  the guard: if a future change ever put docs/project.md template-side, the
 *  deny-list fallback (SYNC) would wholesale-copy over user content, and this
 *  claim still blocks that (the co-abap docs/context.md regression class). */
const ADD_IF_MISSING_FILES = new Set([
  "docs/project.md",
  // v1.61.0 (spec docs/designs/2026-12-02-dependabot-template-delivery-design.md §4.1):
  // seed-when-absent. Fleet repos hand-shape this file (nested manifests), so SYNC
  // would fight them on every wave; a present file is never touched or deleted.
  ".github/dependabot.yml",
  // Trail skeleton wiring (design 2026-11-08-trail-fleet-standard-design §5.2,
  // DEC-20261108-01 R2): seed-when-absent, withhold-when-present — a project
  // whose copies exist (scaffold-delivered or `trail init`-refreshed) keeps
  // them byte-for-byte. Unlike docs/project.md this claim FIRES: the files
  // exist template-side at templates/common/.trail/ from this design on.
  ".trail/hook.cjs",
  ".trail/README.md",
  ".trail/.gitignore",
  // v1.58.0 (U-20261129-003/-004 — adjudication T-20261129-006, spec
  // docs/designs/2026-11-29-variant-json-backfill-design.md): the registry
  // SSOT joins the seed-when-absent class. Every variant template carries
  // templates/<variant>/variant.json, so the effective-template walk
  // enumerates it per variant project: absent → seeded (NEW decision row,
  // byte copy of the template manifest); present → withheld (SEED_SKIP,
  // project-wins — consumption stamps, skill_manifest pins, lifecycle
  // blocks and designLint overrides are project-operated state). Fixes the
  // permanent delivery gap on pre-stub projects (co-hr, co-news — the
  // legacy new-project path also deletes the file in its final cleanup,
  // scaffold-markers NEW_PROJECT_CLEANUP_FILES; the first post-v1.58.0
  // upgrade heals that shape too). Fleet-excluded non-members
  // (co-abap-plugin, DEC-20261107-01) are unreachable through fleet
  // machinery — the reclassification cannot reach them.
  "variant.json",
  // v1.68.0: docs/ai-governance/assessment.json is NOT an ADD_IF_MISSING delivery path.
  // The template copy is template-promotion evidence (scope: template) and lives in
  // TEMPLATE_ONLY_FILES; the project assessment is seeded by the dedicated AI GOVERNANCE
  // SEED step in upgrade-project / new-project §5.2b from assessment.template.json.
]);

/** Project runtime / generated state — exists in projects but is never template-delivered.
 *  v1.58.0: variant.json left this set for ADD_IF_MISSING_FILES (seed-when-absent,
 *  withhold-when-present) — see the claim-site comment above. */
const PROJECT_STATE_FILES = new Set(["package.json", "bun.lock", "bun.lockb", "package-lock.json"]);

/** Project files the scaffold/upgrade flows REGENERATE in place
 *  (T-20260916-010: docs/VERSION_MANIFEST.md joined — templates stopped
 *  shipping the stub manifest; the full manifest is generated post-delivery
 *  (new-project §7.8) and regenerated post-upgrade (upgrade-project),
 *  never template-delivered).
 *  (U-20261006-001: scripts-snapshot.json joined — same genus: generated
 *  post-delivery (new-project §5.5c, adopt-project §15 via
 *  helpers/write-scripts-snapshot.ts) and now regenerated post-upgrade
 *  (upgrade-project), never template-delivered; PROJECT_STATE preservation
 *  froze it at scaffold/adopt, so the Script version comparison re-reported
 *  the same stale snapshot drift on every upgrade.) */
const REGENERATED_FILES = new Set([
  "docs/skill-graph.json",
  ".claude/template-version.txt",
  "docs/VERSION_MANIFEST.md",
  "scripts-snapshot.json",
  ".tool-versions",
]);

// README.md / README_ko.md stay project-owned. One exception (design
// 2026-12-26-project-disclaimer-delivery): upgrade-project's DISCLAIMER pass writes
// the marked COMMON-DISCLAIMER block into them; no pass delivers a whole README.
const PRESERVE_FILES = new Set(["README.md", "README_ko.md", "CHANGELOG.md", "docs/README.md", "docs/README_ko.md"]);

// v1.52.0 (2026-11-25, T-20261124-007 — design
// docs/designs/2026-11-25-upgrade-runner-machinery-batch-design.md §4.7): the
// full-scan secrets config joins the locked set. It is delivered to every fleet
// repository from templates/common/.github/gitleaks-full.toml (byte copy of the
// root file) so the runner's merge predicate 4 can run there, and it must carry
// the engine's LOCKED claim: the fleetParityCarveOut parity guard
// (verify-prompt-integrity.ts --parity-closure, runner-hardening design §3.6.4)
// admits only LOCKED or MERGE_MANAGED paths into the carve-out.
const LOCKED_FILES = new Set([".gitattributes", ".gitleaks.toml", ".github/gitleaks-full.toml"]);

/**
 * Files whose WORKSPACE-MANAGED blocks upgrade MERGE unions into projects. Exported
 * so the validate-templates managed-block-parity arm (PM-04) enforces common→variant
 * parity over exactly this set — one SSOT for "which files carry managed blocks"
 * (T-20260917-001).
 *
 * CODEX.md joined in v1.13.0 (platform-parity P1 bug 4 — spec
 * docs/designs/2026-09-24-platform-parity-p1-bugfixes-design.md D4): without it
 * resolveClaim('CODEX.md') fell through to the blanket root-file SYNC claim and
 * the TEMPLATE TREE SYNC pass wholesale-overwrote every project CODEX.md edit on
 * upgrade (CODEX.md carries no inline version footer, so the hash branch always
 * fired). MERGE membership makes the MERGE pass — which already lists CODEX.md —
 * the sole delivery channel. (History note, corrected 2026-10-25 per spec
 * 2026-10-25-managed-platform-skeleton-design.md: an earlier revision of this
 * comment said "the merge is a no-op today" — stale since
 * lib/managed-block-merge v1.2.0/v1.3.0 added COMMON-CODEX and COMMON-HERMES
 * to MANAGED_PATTERNS, so the CODEX/HERMES zone merges are ACTIVE. No claim
 * change was needed, as predicted.)
 */
export const MERGE_MANAGED_FILES = new Set([
  "CLAUDE.md",
  "GEMINI.md",
  "CODEX.md",
  "HERMES.md",
  ".gitignore",
  "AGENTS.md",
  "agents/pm.md",
  ".github/workflows/ci.yml",
]);

/** Common-owned scaffold files: delivered by templates/common/ and sacred to the
 *  project — a variant template must never carry them (WS-07) and new-project's
 *  variant overlay must skip them (defense-in-depth against a variant copy
 *  clobbering the canonical common file just laid down). One SSOT for both
 *  consumers; extend here, never with a local hand list. (T-20260917-009,
 *  design docs/designs/2026-09-17-governance-backlog-batch-design.md) */
export const SCAFFOLD_COMMON_OWNED_FILES = new Set(["docs/context.md", "docs/security.md"]);

const OVERWRITE_FILES = new Set(["docs/phase-definitions.md", "docs/security.md"]);

const TRAVERSAL_SKIP_DIRS = new Set(["node_modules", ".git", ".gateguard-state"]);

/** Top-level dirs claimed by dedicated upgrade passes / platform machinery (everything else at
 *  top level belongs to the generic VARIANT ASSET DIRS pass). */
const KNOWN_TOP_DIRS = new Set([
  "agents",
  "skills",
  "scripts",
  "docs",
  "procedures",
  ".claude",
  ".gemini",
  ".agents",
  ".codex",
  ".hermes",
  ".githooks",
  ".github",
  ".git",
  "memory",
  "node_modules",
]);

/** True when a top-level directory name is owned by a dedicated pass (so the generic
 *  VARIANT ASSET DIRS enumerator must not claim it). Exported for the upgrade engine's
 *  templates/common enumeration (2026-12-09-fleet-delivery-integrity Defect 2). */
export function isKnownTopDir(name: string): boolean {
  return KNOWN_TOP_DIRS.has(name);
}

/**
 * templates/common top-level asset directories the VARIANT ASSET DIRS pass must ALSO
 * deliver (2026-12-09-fleet-delivery-integrity Defect 2). The pass historically
 * enumerated only `templates/<variant>` top-level dirs, so common-owned dirs outside
 * KNOWN_TOP_DIRS (schemas/, decisions/, governance/, process/) were delivered by NOBODY:
 * not TEMPLATE TREE SYNC (they are not under docs/), not VARIANT ASSET DIRS (not
 * enumerated).
 *
 * Rules, in priority order:
 *  - a VARIANT template dir of the same name wins (`variantDirNames` exclusion) — the
 *    variant owns the shape and the common copy must not shadow it;
 *  - a KNOWN_TOP_DIRS name is excluded — a dedicated pass owns that content;
 *  - a name in `exclude` (the engine's VARIANT_ASSET_DIR_SKIP set) is excluded.
 * Per-file pass-identity filtering (resolveClaim) still gates every delivered file, so
 * e.g. procedures/** can never slip through even if this list were wrong.
 * Pure; input order preserved (callers sort for stable output).
 */
export function deliverableCommonAssetDirs(
  commonDirNames: readonly string[],
  variantDirNames: readonly string[],
  exclude: ReadonlySet<string>,
): string[] {
  const variantSet = new Set(variantDirNames);
  return commonDirNames.filter((name) => !variantSet.has(name) && !KNOWN_TOP_DIRS.has(name) && !exclude.has(name));
}

function underDir(rel: string, dir: string): boolean {
  return rel === dir || rel.startsWith(`${dir}/`);
}

// ── Variant-scoped delivery classes (design 2026-12-23-co-newbiz-variant-template §4) ────────

/** Pass id of a path that a variant declares scaffold-only. */
export const SCAFFOLD_ONLY_PASS = "(project-owned application)";

function normalizeRel(relPath: string): string {
  return relPath.replace(/\\/g, "/").replace(/^\.\//, "");
}

/** The declared class of a path: the exact file entry, else the deepest directory entry. */
export function deliveryClassFor(
  relPath: string,
  variant: string,
  delivery: VariantDeliveryTable = VARIANT_DELIVERY,
): DeliveryClass | null {
  if (!variant || !Object.hasOwn(delivery, variant)) return null;
  const entries = delivery[variant]!;
  const rel = normalizeRel(relPath);
  if (Object.hasOwn(entries, rel)) return entries[rel]!;
  const parts = rel.split("/");
  for (let i = parts.length - 1; i > 0; i--) {
    const dir = `${parts.slice(0, i).join("/")}/`;
    if (Object.hasOwn(entries, dir)) return entries[dir]!;
  }
  return null;
}

/** True when the variant declares this path scaffold-only: never delivered, never pruned. */
export function isScaffoldOnly(relPath: string, variant: string, delivery?: VariantDeliveryTable): boolean {
  return deliveryClassFor(relPath, variant, delivery) === "scaffold-only";
}

/** True when everything under a directory is scaffold-only (no entry inside says otherwise). */
export function isScaffoldOnlyDir(
  dirPath: string,
  variant: string,
  delivery: VariantDeliveryTable = VARIANT_DELIVERY,
): boolean {
  const dir = `${normalizeRel(dirPath).replace(/\/+$/, "")}/`;
  if (deliveryClassFor(`${dir}_`, variant, delivery) !== "scaffold-only") return false;
  return Object.entries(delivery[variant]!).every(([key, cls]) => !key.startsWith(dir) || cls === "scaffold-only");
}

/**
 * Why a project's variant.json text cannot be trusted to decide the template-source
 * role for `variant`, or null when it can. Callers abort on a message: ignoring it
 * would treat a source project as an ordinary upgrade target.
 */
export function templateSourceError(variantJsonText: string, variant: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(variantJsonText.replace(/^\uFEFF/, ""));
  } catch {
    return "variant.json is not valid JSON";
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    return "variant.json is not a JSON object";
  const vj = parsed as { name?: unknown; template_role?: unknown };
  if (vj.template_role === undefined) return null;
  if (vj.template_role !== "source")
    return `variant.json template_role must be "source" (found ${JSON.stringify(vj.template_role)})`;
  if (vj.name !== variant)
    return `variant.json has template_role "source" but its name ${JSON.stringify(vj.name ?? null)} is not the detected variant '${variant}'`;
  return null;
}

/**
 * True while a project is the source of a template that is still being built
 * (design §9.2): its variant.json carries `template_role: "source"` and names the
 * variant. The upgrade then stays common-only. The field is temporary — the source
 * removes it when the template is finished and is an ordinary target afterwards.
 */
export function isTemplateSourceProject(variantJson: unknown, variant: string): boolean {
  if (typeof variantJson !== "object" || variantJson === null) return false;
  const vj = variantJson as { name?: unknown; template_role?: unknown };
  return variant !== "" && vj.template_role === "source" && vj.name === variant;
}

/**
 * Resolve the upgrade claim for a project-relative path (forward slashes, no leading './').
 * `variant` enables the `docs/<variant>.context.md` DOCS_MERGE classification and the
 * variant's delivery classes, which win over every general rule. Pass `delivery = {}`
 * for a template-source project (common-only).
 * Never returns null — the fallback is the default-policy delivery claim by design.
 */
export function resolveClaim(
  relPath: string,
  variant = "",
  delivery: VariantDeliveryTable = VARIANT_DELIVERY,
): UpgradeClaim {
  const rel = normalizeRel(relPath);
  if (!rel || rel === ".") return { policy: "PROJECT_STATE", pass: "(none)" };

  // Variant-scoped delivery classes come first; "upgrade-managed" falls through.
  const declared = deliveryClassFor(rel, variant, delivery);
  if (declared === "scaffold-only") return { policy: "PROJECT_STATE", pass: SCAFFOLD_ONLY_PASS };
  if (declared === "add-if-missing") return { policy: "ADD_IF_MISSING", pass: TEMPLATE_TREE_SYNC_PASS };

  // Platform-machinery artifacts the scaffold strips or generates
  if (rel.endsWith(".cmd")) return { policy: "TEMPLATE_ONLY", pass: "(platform profile)" };

  if (PROJECT_STATE_FILES.has(rel)) return { policy: "PROJECT_STATE", pass: "(project state)" };
  // external-deps.json (design docs/designs/2026-11-07-external-deps-machinery-design.md
  // D1/D3): the manifest is template-SEEDED (common + variant)
  // but project-OPERATED — the pass rewrites pin/commit on a compat-gated pin move, so a
  // generic SYNC claim would escalate every rewrite to CONFLICT. The dedicated EXTERNAL
  // DEPS pass owns delivery (seed add-if-missing + interim-manifest reconcile) and all
  // rewrites; TEMPLATE TREE SYNC never touches it.
  if (rel === "external-deps.json") return { policy: "PROJECT_STATE", pass: "EXTERNAL DEPS" };
  if (underDir(rel, "memory")) return { policy: "PROJECT_STATE", pass: "(project memory)" };
  if (rel === "docs/countries/ACTIVE.md") return { policy: "PROJECT_STATE", pass: "(country runtime state)" };

  // Universal Design Gate seed (ADR-0074): docs/specs/* claims fall through to the
  // WORKSPACE branch below (add-if-missing seed, never overwrite/prune project entries).

  if (TEMPLATE_ONLY_FILES.has(rel)) return { policy: "TEMPLATE_ONLY", pass: "(scaffold-removed)" };
  for (const dir of TEMPLATE_ONLY_DIRS) {
    if (underDir(rel, dir)) return { policy: "TEMPLATE_ONLY", pass: "(scaffold-removed)" };
  }

  if (REGENERATED_FILES.has(rel)) return { policy: "REGENERATED", pass: "(regenerated in place)" };
  // .env.sample delivery is country-aware (ENV_SAMPLE SYNC pass): scaffold-time pruning
  // (prune-country-scoped-assets.ts, shared lib/env-sample.ts) strips country-scoped env
  // blocks from the project copy, so upgrades must re-deliver with the same pruning
  // applied — never a wholesale copy (that would re-inject pruned country profiles). The
  // pass MERGES (lib/env-sample.ts): template keys updated, project-only keys preserved.
  if (rel === ".env.sample") return { policy: "SYNC", pass: "ENV_SAMPLE SYNC" };
  if (PRESERVE_FILES.has(rel)) return { policy: "PRESERVE", pass: "(project-owned)" };
  if ((GOVERNANCE_FILES as readonly string[]).includes(rel)) {
    return { policy: "ADD_IF_MISSING", pass: "GOVERNANCE FILES" };
  }
  // Project-owned identity seed — claim must sit ABOVE the docs/ fallback SYNC
  // branch below (spec 2026-09-24-scaffold-identity-overview-design, R6/D2).
  if (ADD_IF_MISSING_FILES.has(rel)) {
    return { policy: "ADD_IF_MISSING", pass: TEMPLATE_TREE_SYNC_PASS };
  }

  if (LOCKED_FILES.has(rel) || underDir(rel, ".githooks")) return { policy: "LOCKED", pass: "LOCKED" };
  if (MERGE_MANAGED_FILES.has(rel)) return { policy: "MERGE_MANAGED", pass: "MERGE" };
  if (variant && rel === `docs/${variant}.context.md`) {
    return { policy: "MERGE_MANAGED", pass: "DOCS_MERGE" };
  }
  if (OVERWRITE_FILES.has(rel)) return { policy: "OVERWRITE", pass: "DOCS_OVERWRITE" };
  // The former VARIANT_DOCS_SYNC pass (docs/context.md and friends) was folded into the
  // TEMPLATE TREE SYNC pass in v1.22.0 — these files carry inline `*<file> version: X.Y`
  // footers (or hash fallback) and the default SYNC policy reproduces the old semantics
  // exactly, so no explicit claim is needed (deny-list inversion).

  if (underDir(rel, ".claude/commands") || underDir(rel, ".gemini/commands")) {
    return { policy: "HASH_SYNC", pass: "COMMANDS_SYNC" };
  }
  if ((JSON_MERGE_FILES as readonly string[]).includes(rel)) {
    return { policy: "JSON_MERGE", pass: TEMPLATE_TREE_SYNC_PASS };
  }
  // docs/workspace-schema.json (spec 2026-10-31-workspace-schema-merge-delivery-design):
  // the fleet SSOT for platform/model registries, route-audit tripwires, and design-lint
  // gate config. Whole-content SYNC clobbered project-evolved blocks (co-price's 131-entry
  // designLint allowlist + tokenSources, co-architect's 122-entry allowlist) and the
  // conflict-skip blocked the 0.25.0 upgrades entirely; SCHEMA_MERGE delivers template
  // additions (platform_surfaces, routeAudit) while the merge preserves project-owned
  // content. Claim must sit ABOVE the docs/ SYNC fall-through below.
  if (rel === SCHEMA_MERGE_FILE) {
    return { policy: "SCHEMA_MERGE", pass: TEMPLATE_TREE_SYNC_PASS };
  }

  if (underDir(rel, "procedures")) return { policy: "ADD_IF_MISSING", pass: "PROCEDURES" };

  // region-profiles/** (T-20260927-010): the ADR-0091 structured regulatory layer is
  // delivered once (scaffold or first upgrade carrying it) and is never overwritten —
  // project deltas are intentional (ADR-0091 R2). Dedicated REGION PROFILES pass.
  if (underDir(rel, "region-profiles")) return { policy: "ADD_IF_MISSING", pass: REGION_PROFILES_PASS };

  // services/** — the ARTEX consumer starter (design 2026-12-13-co-security-artex-
  // template-seed-design). Delivered by the SCAFFOLD copy only: the template ships the
  // starter, the project owns the deployment after creation (host-specific volumes,
  // secrets, its own app service). Never seeded into an existing project and never
  // overwritten — an upgrade must not deliver a second .env.sample or a stale compose.
  if (underDir(rel, "services")) return { policy: "PROJECT_STATE", pass: "(project-owned service skeleton)" };

  // Platform skill mirrors are distributed by the post-upgrade sync-skills.ts run, not file
  // passes. Codex mirrors (ADR-0077 W1/W4) joined them in the 2026-09-21 review (C-1); the
  // Hermes mirror (ADR-0088 W2) joins the same group. This group MUST stay ABOVE the blanket
  // `.codex/**` rule below, or the blanket ADD_IF_MISSING swallows the mirrors and fleet projects
  // never receive skill/prompt updates (graft fleet-gap class).
  if (
    underDir(rel, ".claude/skills") ||
    underDir(rel, ".gemini/skills") ||
    underDir(rel, ".agents/skills") ||
    underDir(rel, ".codex/skills") ||
    underDir(rel, ".codex/prompts") ||
    underDir(rel, ".hermes/skills")
  ) {
    return { policy: "SYNC", pass: "sync-skills.ts (platform mirror)" };
  }
  // Codex project config is per-project by nature (project MCP servers + codex config, e.g.
  // co-abap/co-safety): seed add-if-missing only, never overwrite an existing file (ADR-0076 D4).
  // `.codex/hooks.json` is the exception: it resolves JSON_MERGE above (T-20261227-025), so new
  // template hook entries reach existing projects while project-only hooks are preserved.
  //
  // Rationale for keeping ADD_IF_MISSING (registry completeness R4.2, design D7, v1.16.0):
  // `.codex/config.toml` project copies are genuinely customized (co-abap carries
  // `[features] codex_hooks = true` plus additions; co-consult has diverged ADR references
  // and content), no TOML parser exists in package.json, and a comment-preserving semantic
  // TOML merge is new delivery machinery that is deliberately out of scope. Accepted
  // trade-off: template-side config.toml changes intentionally reach only NEW projects —
  // existing projects drift by design; a drift DETECTOR is a candidate follow-up.
  if (underDir(rel, ".codex")) return { policy: "ADD_IF_MISSING", pass: TEMPLATE_TREE_SYNC_PASS };

  // Registration pointers + platform settings extras: default sync (static today, format may evolve).
  // `.hermes` (ADR-0088) is skills-mirror-only today — the mirror claim above owns `.hermes/skills`;
  // anything else under `.hermes` (none exists yet) defaults to SYNC like the other registration dirs.
  if (underDir(rel, ".claude") || underDir(rel, ".gemini") || underDir(rel, ".agents") || underDir(rel, ".hermes")) {
    return { policy: "SYNC", pass: TEMPLATE_TREE_SYNC_PASS };
  }

  if (underDir(rel, "agents")) return { policy: "SYNC", pass: "SYNC_IF_NEWER: agents/" };
  if (underDir(rel, "skills")) return { policy: "SYNC", pass: "SYNC_IF_NEWER: skills/" };
  if (underDir(rel, "scripts")) return { policy: "SYNC", pass: "SYNC_IF_NEWER: scripts/" };

  if (underDir(rel, "docs")) {
    const second = rel.split("/")[1] ?? "";
    if ((WORKSPACE_DOC_DIRS as readonly string[]).includes(second)) {
      return { policy: "WORKSPACE", pass: TEMPLATE_TREE_SYNC_PASS };
    }
    return { policy: "SYNC", pass: TEMPLATE_TREE_SYNC_PASS };
  }

  // Any other top-level directory (e.g. co-safety's workflows/, regulations/) is the
  // generic VARIANT ASSET DIRS pass's territory. A path deeper than one segment can only
  // get here from such a directory (all known tops are claimed above).
  const top = rel.split("/")[0];
  if (!KNOWN_TOP_DIRS.has(top) && rel.includes("/")) {
    return { policy: "SYNC", pass: VARIANT_ASSET_DIRS_PASS };
  }

  // Root-level files with no dedicated pass (.editorconfig, …): the inversion —
  // deliver by default instead of silently dropping.
  return { policy: "SYNC", pass: TEMPLATE_TREE_SYNC_PASS };
}

/** Claim consultation for the script delivery lanes: a path claimed as project
 *  state, template-only or add-if-missing is never delivered by these lanes. */
export function claimAllowsScriptDelivery(relPath: string, variant = "", delivery?: VariantDeliveryTable): boolean {
  const { policy } = resolveClaim(relPath, variant, delivery);
  // ADD_IF_MISSING is delivered by TEMPLATE TREE SYNC, never by a lane that overwrites.
  return policy !== "PROJECT_STATE" && policy !== "TEMPLATE_ONLY" && policy !== "ADD_IF_MISSING";
}

/** True when a claim's policy delivers file content into the project (validator placeholder check scope). */
export function isDeliveryPolicy(policy: UpgradePolicy): boolean {
  return [
    "LOCKED",
    "MERGE_MANAGED",
    "OVERWRITE",
    "VERSIONED_SYNC",
    "HASH_SYNC",
    "ADD_IF_MISSING",
    "JSON_MERGE",
    "SCHEMA_MERGE",
    "WORKSPACE",
    "SYNC",
  ].includes(policy);
}

// ── Effective template tree (scaffold parity: variant overlay over common) ────────────────────

export interface EffectiveFile {
  rel: string;
  source: "variant" | "common";
  abs: string;
}

function* walkFiles(root: string, prefix = ""): Generator<string> {
  if (!existsSync(root)) return;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (TRAVERSAL_SKIP_DIRS.has(entry.name) || entry.name === ".DS_Store") continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const abs = join(root, entry.name);
    if (statSync(abs).isDirectory()) yield* walkFiles(abs, rel);
    else yield rel;
  }
}

/**
 * Walk the effective template tree for a project: the variant template overlaid on
 * templates/common (variant wins), replicating scaffold overlay facts — the variant never
 * provides docs/context.md (VARIANT_OVERLAY_SKIP / WS-07).
 */
export function* iterEffectiveTemplateFiles(commonDir: string, variantDir: string | null): Generator<EffectiveFile> {
  const seen = new Set<string>();
  if (variantDir && existsSync(variantDir)) {
    for (const rel of walkFiles(variantDir)) {
      if (rel === "docs/context.md") continue; // WS-07: common is the SSOT
      seen.add(rel);
      yield { rel, source: "variant", abs: join(variantDir, rel) };
    }
  }
  for (const rel of walkFiles(commonDir)) {
    if (seen.has(rel)) continue;
    yield { rel, source: "common", abs: join(commonDir, rel) };
  }
}

// ── JSON_MERGE (platform settings) ────────────────────────────────────────────────────────────

export interface JsonMergeResult {
  changed: boolean;
  merged: string;
  /** Project-only keys/entries the merge preserved (logged by the caller). */
  preserved: string[];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Deep-merge template settings over project settings (design D4):
 *  - objects recurse (template wins conflicts),
 *  - arrays are unioned — project-only entries survive (protects project permission grants),
 *  - scalars: template wins.
 *  Project-only keys anywhere in the tree are preserved and reported (dot paths from the root). */
export function mergeSettingsData(
  template: unknown,
  project: unknown,
  path = "",
): { merged: unknown; preserved: string[] } {
  const preserved: string[] = [];
  const childPath = (key: string) => (path ? `${path}.${key}` : key);

  if (isPlainObject(template) && isPlainObject(project)) {
    const out: Record<string, unknown> = { ...project };
    for (const [key, tVal] of Object.entries(template)) {
      if (!(key in project)) {
        out[key] = tVal;
        continue;
      }
      const sub = mergeSettingsData(tVal, project[key], childPath(key));
      out[key] = sub.merged;
      preserved.push(...sub.preserved);
    }
    for (const key of Object.keys(project)) {
      if (!(key in template)) preserved.push(childPath(key));
    }
    return { merged: out, preserved };
  }

  if (Array.isArray(template) && Array.isArray(project)) {
    // Union with template first: template entries present, project-only entries kept.
    const merged = [...template];
    for (const item of project) {
      if (!merged.some((m) => JSON.stringify(m) === JSON.stringify(item))) {
        merged.push(item);
        preserved.push(`${path}[]`);
      }
    }
    return { merged, preserved };
  }

  return { merged: template, preserved };
}

/** Merge the template settings file over the project's copy on disk. Read-only on the template. */
export function mergeSettingsJson(projectFile: string, templateFile: string): JsonMergeResult {
  const template = JSON.parse(readFileSync(templateFile, "utf8"));
  const projectRaw = readFileSync(projectFile, "utf8");
  const project = JSON.parse(projectRaw);
  const { merged, preserved } = mergeSettingsData(template, project);
  const out = `${JSON.stringify(merged, null, 2)}\n`;
  return { changed: out !== projectRaw, merged: out, preserved };
}

// ── SCHEMA_MERGE: merge-aware delivery for docs/workspace-schema.json ─────────────────────────
// Spec 2026-10-31-workspace-schema-merge-delivery-design (§3/§4, v1.34.0 addendum
// U-20261101-001). mergeSettingsData above has the WRONG semantics for this file:
// array-union would append the template's playground scanRoot to co-price's ["src"]
// (the token lint would scan both trees) and template-wins scalars would clobber
// project-evolved leaf values. The schema merge is block-aware, three-way over
// top-level keys, project-wins on existing leaves EXCEPT the template-authoritative
// vocabulary blocks (models, platform_surfaces — they pair with template-managed
// prose and land verbatim), arrays ATOMIC — a pure function of (template, project)
// and therefore idempotent (design §4).

/** Metadata scalars the template owns verbatim on the SCHEMA_MERGE path (design §4 rule 1):
 *  even when present in the project copy, the template value lands (schema-version
 *  evolution must reach every project). Everything else absent from the project copy is
 *  also template-owned (template-ADDED blocks land through that rule). */
export const SCHEMA_TEMPLATE_OWNED_KEYS = ["$schema", "version", "description"] as const;

/** Template-authoritative vocabulary blocks (v1.34.0, U-20261101-001 addendum):
 *  top-level blocks the template owns VERBATIM even when present in the project
 *  copy. They are the schema-side half of template-managed prose pairs —
 *  `models.*` rows feed validate-model-registry.ts's exact-equality gate
 *  against the AGENTS.md §3.6 / CODEX.md WORKSPACE-MANAGED model vocabulary the
 *  MERGE pass stamps verbatim — so a project-wins divergence here desyncs the
 *  pair and fails the gate. The template value lands; divergence is logged
 *  (TEMPLATE_DELTA INFO), never withheld. Everything else (notably
 *  `designLint`, the protected token-debt class) stays project-wins. */
export const SCHEMA_TEMPLATE_AUTHORITATIVE_KEYS = ["models", "platform_surfaces", "orca_routes"] as const;

/** One withheld template change: a shared-block leaf whose final (project-won) value
 *  differs from the template's value. The engine turns these into TEMPLATE_DELTA
 *  decision-log rows (design §4 — the decision log owns visibility of what did not land;
 *  the upgrade stays green). */
export interface SchemaMergeLeafDelta {
  /** Dotted path from the schema root (e.g. `designLint.scanRoots`). */
  path: string;
  /** JSON-serialized template value (truncated for log readability). */
  template: string;
  /** JSON-serialized project value that won (truncated for log readability). */
  project: string;
  /** WARN for scalar/array divergences (a reshaped value the template wanted to deliver);
   *  INFO for structural mismatches (an object replaced by a non-object or vice versa). */
  severity: "WARN" | "INFO";
}

export interface SchemaMergeResult {
  merged: Record<string, unknown>;
  /** Template-owned top-level keys that landed verbatim (absent from the project copy). */
  landed: string[];
  /** Project-only top-level keys preserved untouched (never pruned by delivery). */
  preserved: string[];
  /** Shared-block leaves where the project value won — the withheld template changes. */
  templateDeltas: SchemaMergeLeafDelta[];
}

function isSchemaPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Structural deep-equality (order-insensitive for object keys; arrays compare element-wise
 *  as ordered values). JSON.stringify comparison would report key-order-only differences
 *  between template and project copies of the same content as real deltas. */
function schemaDeepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => schemaDeepEqual(item, b[i]));
  }
  if (isSchemaPlainObject(a) && isSchemaPlainObject(b)) {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    return aKeys.length === bKeys.length && aKeys.every((k) => k in b && schemaDeepEqual(a[k], b[k]));
  }
  return false;
}

/** Truncate a serialized value for decision-log readability (a 131-entry allowlist must not
 *  flood the manifest). Deterministic: same value → same summary. */
function summarizeSchemaValue(v: unknown, max = 120): string {
  const raw = JSON.stringify(v) ?? String(v);
  if (raw.length <= max) return raw;
  return `${raw.slice(0, max - 1)}… (${raw.length} chars)`;
}

/** Shared-block leaf merge (design §4 rule 3). Both sides are present: objects recurse
 *  (project order first, template-only keys append in template order); every non-object
 *  leaf — scalars AND arrays — is project-wins when present (arrays are ATOMIC: template
 *  and project arrays are alternative choices, never unioned). Deltas record every leaf
 *  present on both sides whose final value differs from the template's. */
function mergeSchemaNode(t: unknown, p: unknown, path: string, deltas: SchemaMergeLeafDelta[]): unknown {
  if (isSchemaPlainObject(t) && isSchemaPlainObject(p)) {
    const out: Record<string, unknown> = { ...p };
    for (const [key, tVal] of Object.entries(t)) {
      const childPath = path ? `${path}.${key}` : key;
      if (!(key in p)) {
        out[key] = tVal; // template-only key inside a shared block still reaches evolved projects
        continue;
      }
      out[key] = mergeSchemaNode(tVal, p[key], childPath, deltas);
    }
    return out;
  }
  if (!schemaDeepEqual(t, p)) {
    const structural = isSchemaPlainObject(t) || isSchemaPlainObject(p);
    deltas.push({
      path,
      template: summarizeSchemaValue(t),
      project: summarizeSchemaValue(p),
      severity: structural ? "INFO" : "WARN",
    });
  }
  return p;
}

/** Divergence recorder for template-authoritative blocks (v1.34.0, U-20261101-001
 *  addendum): walks the (template, project) subtree pair and records every leaf
 *  where the project copy differs from the template's — all at INFO severity,
 *  because these rows document a landing (the template value won), not a
 *  withholding. Template-only keys inside the block land silently (they are the
 *  template's vocabulary); project-only keys inside the block are DROPPED by the
 *  verbatim landing and logged (template '(absent)') so the removal is loud. */
function recordTemplateAuthoritativeDeltas(t: unknown, p: unknown, path: string, deltas: SchemaMergeLeafDelta[]): void {
  if (isSchemaPlainObject(t) && isSchemaPlainObject(p)) {
    for (const [key, tVal] of Object.entries(t)) {
      if (key in p) recordTemplateAuthoritativeDeltas(tVal, p[key], `${path}.${key}`, deltas);
    }
    for (const key of Object.keys(p)) {
      if (!(key in t)) {
        deltas.push({
          path: `${path}.${key}`,
          template: "(absent — project-only key dropped by the template-authoritative landing)",
          project: summarizeSchemaValue(p[key]),
          severity: "INFO",
        });
      }
    }
    return;
  }
  if (!schemaDeepEqual(t, p)) {
    deltas.push({ path, template: summarizeSchemaValue(t), project: summarizeSchemaValue(p), severity: "INFO" });
  }
}

/**
 * Merge-aware delivery merge for docs/workspace-schema.json (design §4, v1.34.0
 * addendum): block-aware, three-way over top-level keys, project-wins on existing
 * leaves EXCEPT the template-authoritative vocabulary blocks, arrays atomic.
 *
 * For each top-level key K in union(template, project):
 *  1. Template-owned — K absent from the project copy, plus the metadata scalars
 *     `$schema`/`version`/`description`: the template value lands verbatim.
 *  2. Template-authoritative (U-20261101-001) — K in SCHEMA_TEMPLATE_AUTHORITATIVE_KEYS
 *     (`models`, `platform_surfaces`, `orca_routes`) and present on both sides: the template value
 *     lands verbatim (it pairs with template-managed prose downstream); every
 *     divergence is recorded as a TEMPLATE_DELTA INFO row.
 *  3. Project-owned — K present only in the project copy: preserved untouched.
 *  4. Shared (everything else, notably designLint) — recursive leaf merge,
 *     project-wins on existing leaves, template-only keys land, arrays atomic
 *     (never unioned).
 *
 * Pure in (template, project): `merge(merge(T, P), T)` deep-equals `merge(T, P)` (rules
 * 3–4 are pure functions of the two trees; rules 1–2 are set-stable). Throws on
 * non-object input — the engine hard-SKIPs on malformed JSON with an explicit error
 * (no silent fallback).
 */
export function mergeWorkspaceSchemaData(template: unknown, project: unknown): SchemaMergeResult {
  if (!isSchemaPlainObject(template)) {
    throw new Error("SCHEMA_MERGE: template docs/workspace-schema.json is not a JSON object");
  }
  if (!isSchemaPlainObject(project)) {
    throw new Error("SCHEMA_MERGE: project docs/workspace-schema.json is not a JSON object");
  }
  const deltas: SchemaMergeLeafDelta[] = [];
  const merged: Record<string, unknown> = { ...project };
  const landed: string[] = [];
  const preserved: string[] = [];
  for (const [key, tVal] of Object.entries(template)) {
    if (!(key in project)) {
      merged[key] = tVal;
      landed.push(key);
      continue;
    }
    if ((SCHEMA_TEMPLATE_OWNED_KEYS as readonly string[]).includes(key)) {
      merged[key] = tVal; // metadata scalars land verbatim (schema-version evolution)
      continue;
    }
    if ((SCHEMA_TEMPLATE_AUTHORITATIVE_KEYS as readonly string[]).includes(key)) {
      // Template-authoritative vocabulary block (U-20261101-001): the template value
      // lands verbatim — project-wins here desynced the schema rows from the
      // template-managed prose the MERGE pass stamps (fleet-wide exact-equality gate
      // failures). Divergence is logged, not withheld.
      recordTemplateAuthoritativeDeltas(tVal, project[key], key, deltas);
      merged[key] = tVal;
      continue;
    }
    merged[key] = mergeSchemaNode(tVal, project[key], key, deltas);
  }
  for (const key of Object.keys(project)) {
    if (!(key in template)) preserved.push(key);
  }
  return { merged, landed, preserved, templateDeltas: deltas };
}

/** File-level SCHEMA_MERGE result (the mergeSettingsJson convention): the serialized
 *  output replaces the merged object in `merged` (2-space indent + trailing newline). */
export interface SchemaMergeJsonResult {
  changed: boolean;
  /** Serialized merged output (2-space indent + trailing newline). */
  merged: string;
  /** Template-owned top-level keys that landed verbatim (absent from the project copy). */
  landed: string[];
  /** Project-only top-level keys preserved untouched (never pruned by delivery). */
  preserved: string[];
  /** Shared-block leaves where the project value won — the withheld template changes. */
  templateDeltas: SchemaMergeLeafDelta[];
}

export function mergeWorkspaceSchemaJson(projectFile: string, templateFile: string): SchemaMergeJsonResult {
  const template = JSON.parse(readFileSync(templateFile, "utf8"));
  const projectRaw = readFileSync(projectFile, "utf8");
  const project = JSON.parse(projectRaw);
  const result = mergeWorkspaceSchemaData(template, project);
  const out = `${JSON.stringify(result.merged, null, 2)}\n`;
  return { ...result, changed: out !== projectRaw, merged: out };
}

/** Remove an agent/markdown file's top-level `lifecycle:` frontmatter block
 *  (a YAML mapping at column 0 inside the frontmatter, terminated by the next
 *  key at column 0 or the closing `---`) AND its top-level `last_updated:` line
 *  from the comparison text. Used for drift comparisons where the project's
 *  lifecycle block is preserved by design and must not count, and — since
 *  U-20261026-009 — the top-level `last_updated` date is re-stamped on every
 *  content delivery (upgrade-versions.ts bumpFrontmatterLastUpdated), so a
 *  bump-only date difference must not read as content drift either (the same
 *  tolerance agent-lifecycle-audit's isMetadataOnlyChange implements). */
export function lifecyclelessText(text: string): string {
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  if (!fm) return text;
  const lines = fm[1].split("\n");
  const kept: string[] = [];
  let skipping = false;
  for (const line of lines) {
    if (/^lifecycle:\s*$/.test(line)) {
      skipping = true;
      continue;
    }
    if (skipping) {
      if (/^[^\s#]/.test(line)) {
        skipping = false;
        // The block terminator itself may be the top-level `last_updated:` line.
        if (/^last_updated:\s*/.test(line)) continue;
        kept.push(line);
      }
      continue;
    }
    // Top-level `last_updated:` (column 0) is re-stamped per delivery — not content.
    if (/^last_updated:\s*/.test(line)) continue;
    kept.push(line);
  }
  return text.replace(fm[0], `---\n${kept.join("\n")}\n---`);
}

/**
 * True iff the content is an ADR-0033 extends-stub: a frontmatter block whose
 * body declares `extends:` (the pointer, not a resolved file — a project's
 * resolved agent never carries the field). T-20260924-003 R2.4: the upgrade
 * agents/ SYNC pass must skip these template files — the v1.35.0 equal-version
 * drift reconciliation compared the 8-line template stub against the project's
 * resolved full body and "restored" the stub over it (the proven pm.md
 * 349→8-line clobber). Stubs are resolved at scaffold/adopt time by
 * helpers/resolve-pm-stub.ts.
 */
export function isExtendsStub(content: string): boolean {
  const fm = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return !!fm && /^extends:\s*\S/m.test(fm[1]);
}

// ── ADR-0102 agent tier frontmatter normalization (T-20261027-005) ────────────

export interface AgentTierNormalization {
  /** Project content after normalization (identical to the input when nothing changed). */
  content: string;
  /** True when the legacy per-platform tier map was replaced by the template scalar. */
  changed: boolean;
  /** True when the project tier is already scalar and differs from the template scalar —
   *  deliberate project divergence, left untouched (the caller logs a conflict line). */
  conflict: boolean;
  /** True when the project frontmatter carried a legacy per-platform tier map. */
  legacy: boolean;
  /** The template's scalar tier value ('' when the template side is not scalar). */
  templateTier: string;
  /** The project's scalar tier value when conflict:true ('' otherwise). */
  projectTier: string;
}

/** Extract the YAML frontmatter body of a markdown file (must start at byte 0). */
function frontmatterBody(content: string): { body: string; start: number; end: number; eol: string } | null {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m || m.index === undefined) return null;
  return {
    body: m[1],
    start: m.index,
    end: m.index + m[0].length,
    eol: m[0].includes("\r\n") ? "\r\n" : "\n",
  };
}

/** Strip a trailing YAML comment from a scalar tier value (`medium # claude:sonnet` → `medium`). */
function stripTierComment(value: string): string {
  return value.replace(/\s+#.*$/, "").trim();
}

/**
 * Normalize a project agent's legacy per-platform tier frontmatter block to the
 * template's scalar tier (T-20261027-005, ADR-0102). The template is authoritative
 * for the managed `tier` key — but ONLY the tier block is ever rewritten:
 *
 *  - template side not scalar (map-form or absent)  → no-op (never invent a value);
 *  - project tier is a legacy map (`tier:` line with indented per-platform keys)
 *    → the whole block is replaced by `tier: <template scalar>`;
 *  - project tier is scalar and EQUAL               → no-op (idempotent);
 *  - project tier is scalar and DIFFERENT           → conflict:true, untouched
 *    (deliberate divergence is never silently overwritten);
 *  - project has no `tier` key                      → no-op (normalization never
 *    adds frontmatter that was never there).
 *
 * Body text and all other frontmatter keys are byte-preserved; CRLF line endings
 * are detected and preserved. Stale model-ID trailing comments on a scalar tier
 * value are ignored for the comparison (the v1.57.0 tier-comment migration
 * precedent) and dropped when a map block is rewritten.
 */
export function normalizeAgentTierFrontmatter(projectContent: string, templateContent: string): AgentTierNormalization {
  const untouched: AgentTierNormalization = {
    content: projectContent,
    changed: false,
    conflict: false,
    legacy: false,
    templateTier: "",
    projectTier: "",
  };
  const tplFm = frontmatterBody(templateContent);
  if (!tplFm) return untouched;
  const tplScalar = tplFm.body.match(/^tier:[ \t]*(\S[^\r\n]*)$/m);
  if (!tplScalar) return untouched; // template side is map-form or absent — nothing to normalize TO
  const templateTier = stripTierComment(tplScalar[1]);
  const projFm = frontmatterBody(projectContent);
  if (!projFm) return untouched;
  const lines = projFm.body.split(/\r?\n/);
  const tierIdx = lines.findIndex((l) => /^tier:[ \t]*(\S.*)?$/.test(l));
  if (tierIdx === -1) return { ...untouched, templateTier };
  const scalarMatch = lines[tierIdx].match(/^tier:[ \t]*(\S.*)$/);
  if (scalarMatch) {
    const projectTier = stripTierComment(scalarMatch[1]);
    if (projectTier === templateTier) return { ...untouched, templateTier };
    return { ...untouched, templateTier, conflict: true, projectTier };
  }
  // `tier:` with no inline value — legacy per-platform map iff at least one
  // indented continuation line follows (until the next column-0 key or the
  // closing delimiter, both of which fail the indented test).
  let blockEnd = tierIdx + 1;
  while (blockEnd < lines.length && /^[ \t]+\S/.test(lines[blockEnd])) blockEnd++;
  if (blockEnd === tierIdx + 1) return { ...untouched, templateTier }; // empty tier key — never invent structure
  const rebuilt = [...lines.slice(0, tierIdx), `tier: ${templateTier}`, ...lines.slice(blockEnd)];
  const fmText = `---${projFm.eol}${rebuilt.join(projFm.eol)}${projFm.eol}---`;
  return {
    content: projectContent.slice(0, projFm.start) + fmText + projectContent.slice(projFm.end),
    changed: true,
    conflict: false,
    legacy: true,
    templateTier,
    projectTier: "",
  };
}

// ── Stub version backfill (T-20261126-002) ────────────────────────────────────

export interface StubVersionBackfill {
  /** Project content after the backfill (identical to the input when nothing changed). */
  content: string;
  /** True when the version line was rewritten. */
  changed: boolean;
  oldVersion: string;
  newVersion: string;
}

/**
 * Advance the top-level `version` of a project extends-stub to its template
 * counterpart's version when the counterpart is NEWER (T-20261126-002).
 *
 * Before this, the stub version was a permanent pin: the MERGE pass refreshed the
 * managed body on every run but never the frontmatter, so every project stub
 * stayed at its scaffold version while the template ladder moved on, and
 * verify-delivered-versions reported one stale `agents/pm.md` row per project
 * forever.
 *
 * Contract:
 *  - the PROJECT content must be stub-shaped (a column-0 `extends:` in the
 *    frontmatter) — a resolved agent body is never touched;
 *  - only the top-level `version:` line is rewritten, and only when BOTH sides
 *    parse as X.Y.Z and the template's is strictly greater (three numeric parts).
 *    Equal, newer-on-project or unparsable values leave the content byte-identical;
 *  - the template scalar is copied verbatim (quotes preserved);
 *  - an existing top-level `last_updated:` is set to deliveryDate (never
 *    injected; nested lifecycle dates are never touched — the delivered-agent
 *    re-stamp convention). CRLF frontmatter is preserved; idempotent.
 * The CALLER decides whether the managed-body merge was clean — this helper is
 * the pure rewrite.
 */
export function backfillStubVersion(
  projectContent: string,
  templateContent: string,
  deliveryDate: string,
): StubVersionBackfill {
  const unchanged: StubVersionBackfill = { content: projectContent, changed: false, oldVersion: "", newVersion: "" };
  const projFm = frontmatterBody(projectContent);
  if (!projFm || !/^extends:[ \t]*\S/m.test(projFm.body)) return unchanged; // not a stub — never touch
  const tplFm = frontmatterBody(templateContent);
  if (!tplFm) return unchanged;
  const SEMVER = "(\\d+\\.\\d+\\.\\d+)";
  const projRe = new RegExp(`^version:[ \t]*["']?` + SEMVER + `["']?[ \t]*$`, "m");
  const tplRe = new RegExp(`^version:[ \t]*(["']?` + SEMVER + `["']?)[ \t]*$`, "m");
  const projLine = projFm.body.match(projRe);
  const tplLine = tplFm.body.match(tplRe);
  if (!projLine || !tplLine) return unchanged;
  const oldVersion = projLine[1]!;
  const newVersion = tplLine[2]!;
  const [om, on, op] = oldVersion.split(".").map(Number);
  const [nm, nn, np] = newVersion.split(".").map(Number);
  const newer = om !== nm ? om < nm : on !== nn ? on < nn : op < np;
  if (!newer) return { ...unchanged, oldVersion, newVersion };
  const lines = projFm.body.split(projFm.eol);
  const idx = lines.findIndex((l) => l === projLine[0]);
  lines[idx] = `version: ${tplLine[1]}`;
  const stamp = /^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) ? deliveryDate : "";
  const li = lines.findIndex((l) => /^last_updated:(?:[ \t].*)?$/.test(l));
  if (stamp && li >= 0) lines[li] = `last_updated: ${stamp}`;
  const fmText = `---${projFm.eol}${lines.join(projFm.eol)}${projFm.eol}---`;
  return {
    content: projectContent.slice(0, projFm.start) + fmText + projectContent.slice(projFm.end),
    changed: true,
    oldVersion,
    newVersion,
  };
}

// ── Stub frontmatter scalar backfill (T-20261028-010) ─────────────────────────

export interface StubFrontmatterBackfill {
  /** Project content after the backfill (identical to the input when nothing changed). */
  content: string;
  /** True when at least one missing scalar was filled. */
  changed: boolean;
  /** The filled top-level keys, in fill order (subset of tier/version/last_updated). */
  filled: string[];
}

/**
 * Backfill MISSING top-level scalar frontmatter keys (tier / version /
 * last_updated) in a project extends-stub from its template counterpart
 * (T-20261028-010 — spec docs/designs/2026-10-28-stub-frontmatter-backfill-
 * design.md). The validate-model-registry v2.1.0 missing-tier FAIL flip
 * (T-20261027-003, template-v0.22.0) turned stubs whose frontmatter predates
 * the field red, and no delivery pass adds a missing key: the MERGE normalizer
 * above rewrites an EXISTING tier block only, and the agents/ version-gated
 * passes replace frontmatter wholesale — the agents/ STUB skip branch is the
 * only place a stub-shaped file survives a run untouched.
 *
 * Contract:
 *  - the PROJECT content must itself be stub-shaped (a column-0 `extends:`
 *    inside the frontmatter) — resolved agent bodies are never touched even
 *    when a caller mis-wires the branch (the helper-level ownership guard);
 *  - MISSING = the top-level (column-0) key is absent from the project
 *    frontmatter. Existing values are NEVER overwritten (deliberate project
 *    divergence — a pinned older version — stays); an empty-value key is
 *    treated as present (the v1.24.0 contract: never invent structure); nested
 *    keys (the `lifecycle:` block's `last_updated:`) are never touched;
 *  - field sources: `tier` from the template counterpart's scalar
 *    (comment-stripped; a map-form template side fills nothing), `version`
 *    from the counterpart's scalar verbatim (quotes preserved), `last_updated`
 *    from the DELIVERY DATE (not the counterpart's authoring date — the same
 *    convention as the post-delivery re-stamp); all three require the
 *    counterpart to declare the key, and an invalid deliveryDate leaves
 *    last_updated unfilled;
 *  - filled keys append at the end of the frontmatter body (YAML mapping key
 *    order is insignificant; append keeps the diff minimal and never reorders
 *    existing keys); CRLF line endings are detected and preserved; idempotent;
 *  - body bytes are untouched — frontmatter scalars only.
 */
export function backfillStubFrontmatter(
  projectContent: string,
  templateContent: string,
  deliveryDate: string,
): StubFrontmatterBackfill {
  const unchanged: StubFrontmatterBackfill = { content: projectContent, changed: false, filled: [] };
  const projFm = frontmatterBody(projectContent);
  if (!projFm || !/^extends:[ \t]*\S/m.test(projFm.body)) return unchanged; // not a stub — never touch
  const tplFm = frontmatterBody(templateContent);
  if (!tplFm) return unchanged;
  const present = (key: string): boolean =>
    projFm.body.split(/\r?\n/).some((l) => new RegExp(`^${key}:(?:[ \\t].*)?$`).test(l));
  const tplScalar = (key: string): string => {
    const m = tplFm.body.match(new RegExp(`^${key}:[ \\t]*(\\S[^\\r\\n]*)$`, "m"));
    return m ? m[1].trim() : "";
  };
  const fills: string[] = [];
  if (!present("tier")) {
    const tier = stripTierComment(tplScalar("tier"));
    if (tier) fills.push(`tier: ${tier}`);
  }
  if (!present("version")) {
    const version = tplScalar("version");
    if (version) fills.push(`version: ${version}`);
  }
  if (!present("last_updated") && /^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)) {
    fills.push(`last_updated: ${deliveryDate}`);
  }
  if (fills.length === 0) return unchanged;
  const rebuilt = [...projFm.body.split(/\r?\n/), ...fills];
  const fmText = `---${projFm.eol}${rebuilt.join(projFm.eol)}${projFm.eol}---`;
  return {
    content: projectContent.slice(0, projFm.start) + fmText + projectContent.slice(projFm.end),
    changed: true,
    filled: fills.map((f) => f.split(":")[0]!),
  };
}

// ── Legacy full-body stub conversion (T-20261126-003, design
//    docs/designs/2026-11-26-skill-drift-structural-fixes-design.md §4.5) ──────

export interface StubShapeConversion {
  /** Project content after the conversion (identical to the input when no-op/blocked). */
  content: string;
  /** True when the project copy was converted to the template stub shape. */
  changed: boolean;
  /** Frontmatter-superset violation naming the project-only key(s) when blocked. */
  blockedBy?: string;
}

/** Column-0 (top-level) YAML mapping keys of a frontmatter body, in file order. */
function topLevelFrontmatterKeys(fmBody: string): string[] {
  return fmBody
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Za-z_][\w-]*):/)?.[1])
    .filter((k): k is string => typeof k === "string");
}

/**
 * Convert a legacy FULL-BODY resolved agent copy to its template counterpart's
 * extends-stub shape (T-20261126-003). The 2026-11-26 wave 2 needed hand
 * frontmatter advances in five projects whose `agents/pm.md` bodies were
 * byte-identical to the template's — the MERGE pass refreshed the managed body
 * but nothing ever swapped the SHAPE, so a legacy resolved copy stayed resolved
 * forever and every stub-shape template change re-reported [stale] rows.
 *
 * Contract (the caller enforces the clean-merge preconditions — pass === "MERGE",
 * rel under agents/, no census escalation on either channel, markerLossBlocks
 * already passed, frontmatter byte-identical through the merge; a DIRTY merge
 * never converts):
 *  - the TEMPLATE counterpart must be stub-shaped (isExtendsStub) and both
 *    frontmatters must parse — otherwise a byte-identical no-op (a resolved
 *    counterpart never converts);
 *  - FRONTMATTER-SUPERSET guard: every top-level key in the project frontmatter
 *    must exist in the counterpart's; any project-only key blocks the conversion
 *    (`blockedBy` names them) — the shape swap is wholesale, so it inherits
 *    STUB_VERSION_BACKFILL's philosophy of never destroying frontmatter state it
 *    does not understand. Design-mechanism refinement (documented per the
 *    dispatch contract): the variant counterpart is an extends-only stub that
 *    SHADOWS the marker-rich common file (the merge pass's own composition rule,
 *    mergeWorkspaceManaged), so "the template counterpart's frontmatter" is
 *    realized as the stub ∪ common key union when the caller supplies the common
 *    content — a resolved copy's L1-filled keys (formal_name, tier_semantics,
 *    session_hosted, color, examples) must not read as project-only;
 *  - the conversion result is the TEMPLATE stub content verbatim (its `version`
 *    is already carried by the stub) with an existing top-level `last_updated`
 *    re-stamped to the delivery date (never injected; nested lifecycle dates
 *    untouched); CRLF frontmatter preserved; idempotent (a stub-shaped project
 *    never reaches this helper — the caller's backfill arm owns that path).
 */
export function convertLegacyStubShape(
  projectContent: string,
  templateContent: string,
  deliveryDate: string,
  templateCommonContent?: string,
): StubShapeConversion {
  const unchanged: StubShapeConversion = { content: projectContent, changed: false };
  if (!isExtendsStub(templateContent)) return unchanged; // resolved counterpart — never converts
  const projFm = frontmatterBody(projectContent);
  const tplFm = frontmatterBody(templateContent);
  if (!projFm || !tplFm) return unchanged; // unparsable frontmatter — never touch
  const tplKeys = new Set(topLevelFrontmatterKeys(tplFm.body));
  if (templateCommonContent !== undefined) {
    const commonFm = frontmatterBody(templateCommonContent);
    if (commonFm) for (const k of topLevelFrontmatterKeys(commonFm.body)) tplKeys.add(k);
  }
  const projectOnly = topLevelFrontmatterKeys(projFm.body).filter((k) => !tplKeys.has(k));
  if (projectOnly.length > 0) {
    return {
      content: projectContent,
      changed: false,
      blockedBy: `project-only frontmatter key(s) not present in the template counterpart: ${projectOnly.join(", ")}`,
    };
  }
  const lines = tplFm.body.split(tplFm.eol);
  const stamp = /^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) ? deliveryDate : "";
  if (stamp) {
    const li = lines.findIndex((l) => /^last_updated:(?:[ \t].*)?$/.test(l));
    if (li >= 0) lines[li] = `last_updated: ${stamp}`;
  }
  const fmText = `---${tplFm.eol}${lines.join(tplFm.eol)}${tplFm.eol}---`;
  return {
    content: templateContent.slice(0, tplFm.start) + fmText + templateContent.slice(tplFm.end),
    changed: true,
  };
}

/** Pipeline-generated paths that never count as hand-authored code in a diff.
 *  (U-20261027-002): `scripts-snapshot.json` and `.claude/last-upgrade-pr-body.md`
 *  join the set — both are regenerated by upgrade-project AFTER
 *  `.claude/last-upgrade-delivery.json` is written (the post-upgrade snapshot
 *  regen and the T-20261007-018 PR-body compose), so they can never appear in
 *  manifest.files; when their content changed, isDeliveredDiff() rejected the
 *  diff and dev-sync step 3.9 hard-blocked a purely delivered diff. */
export const PIPELINE_ARTIFACT_PATHS: readonly string[] = [
  "CHANGELOG.md",
  "docs/VERSION_MANIFEST.md",
  "docs/skill-graph.json",
  "docs/skill-graph.md",
  ".claude/last-upgrade-delivery.json",
  ".claude/last-upgrade-pr-body.md",
  "scripts-snapshot.json",
  ".tool-versions",
];

export function isPipelineArtifact(rel: string): boolean {
  return PIPELINE_ARTIFACT_PATHS.includes(rel) || rel.startsWith("memory/");
}

/**
 * True iff the changed-file list is non-empty and fully covered by the recorded
 * upgrade delivery ∪ pipeline artifacts (dev-sync step 3.9 auto-E5).
 */
export function isDeliveredDiff(changedFiles: string[], deliveredFiles: string[]): boolean {
  if (changedFiles.length === 0 || deliveredFiles.length === 0) return false;
  const delivered = new Set(deliveredFiles);
  // Requires at least one delivered file in the diff — a changelog/memory-only
  // diff is not an upgrade delivery.
  return (
    changedFiles.some((f) => delivered.has(f)) && changedFiles.every((f) => delivered.has(f) || isPipelineArtifact(f))
  );
}

// ── Delivery-decision log (sync-overwrite-policy design, spec 2026-10-27-sync-overwrite-policy) ─
// Design D1/D2/D3: provenance baselines in the delivery manifest, a disposition
// matrix for project-evolved files under version-gated overwrite passes, and a
// unified per-run decision log. DATA + pure helpers only — the deny-list
// resolver above is untouched (design §8: "No classification change").

/** Severity contract (design §7): INFO = expected mechanics; WARN = divergence
 *  worth reading; ERROR = requires explicit disposition before the delivery can
 *  be considered clean. MERGE defaults INFO (uncontested union); the engine
 *  overrides to WARN when a destructive in-zone replace wrote a snapshot. */
export type DecisionSeverity = "INFO" | "WARN" | "ERROR";

/** Verdicts of the unified decision log (design D3/D2 matrix). TOMBSTONED /
 *  TOMBSTONED_SKIP joined in v1.27.0 (tombstone-ownership design D3);
 *  STUB_FM_BACKFILL joined in v1.28.0 (T-20261028-010 — missing stub-frontmatter
 *  scalar backfill from the template counterpart);
 *  STUB_VERSION_BUMP_ADVICE joined in v1.29.0 (T-20261028-013 — D9 stub-composed
 *  compare: advisory-only INFO suggesting a stub `version` bump when stub-owned
 *  fields changed template-side without the bump that would have version-gated
 *  the re-delivery; the validate-templates enforcement check is a follow-up per
 *  the approved design's Q5 default, advisory-first);
 *  REGION_IN_SYNC / EVOLVED_REGION / TEMPLATE_AHEAD_REGION joined in v1.30.0
 *  (instruction-ownership design D1/D2 — the instruction-file region census;
 *  CONFLICT (ERROR) for a census-gated adapted-span replace is recorded by the
 *  engine under the existing CONFLICT verdict); TOMBSTONE_CLEARED /
 *  STUB_VERSION_DIVERGENCE joined in v1.31.0 (delivery-bookkeeping-engine
 *  design B1/D1 — the auditable --clear-tombstone retraction row and the
 *  sanctioned-pin stub version divergence row); TEMPLATE_DELTA joined in
 *  v1.32.0 (workspace-schema merge-delivery design — one row per template
 *  change the SCHEMA_MERGE merge withheld under project-wins; INFO default,
 *  WARN via the per-row override for scalar/array divergences). DELETE joined
 *  in v1.34.0 (T-20261101-001 adjudication — a registry-curated prune deletion
 *  must never be silent; DELETE is contractually WARN, the floor the
 *  adjudication set for destructive rows). */
export type DecisionVerdict =
  | "NEW"
  | "UPDATE"
  | "ADOPT"
  | "SKIP"
  | "MERGE"
  | "TEMPLATE_DELTA"
  | "CONTEXT_PRESERVE"
  | "DRIFT_PRESERVE"
  | "DRIFT_RESTORED"
  | "STUB_SKIP"
  | "STUB_FM_BACKFILL"
  | "STUB_VERSION_BUMP_ADVICE"
  | "STUB_VERSION_DIVERGENCE"
  // Stub-version backfill (2026-11-26, T-20261126-002): the MERGE pass wrote the
  // template's newer `version` into a project extends-stub after a CLEAN
  // managed-body merge — names old → new.
  | "STUB_VERSION_BACKFILL"
  | "REGION_IN_SYNC"
  | "EVOLVED_REGION"
  | "TEMPLATE_AHEAD_REGION"
  | "SEED_SKIP"
  | "SKELETON_COLLISION"
  | "EVOLVED"
  | "TOMBSTONED"
  | "TOMBSTONED_SKIP"
  | "TOMBSTONE_CLEARED"
  | "CONFLICT"
  | "DELETE"
  // T-20261110-012 Scope C (DEC-20261110-04 PR-3): a template script with no
  // @version cannot pass the SYNC_IF_NEWER gate and never delivers (C-E).
  | "UNVERSIONED_SKIP"
  // C-A: a delivered script broke a sibling test that passed before delivery.
  | "BEHAVIOR_REGRESSION"
  // C-A: post-delivery verification could not run (runner unavailable).
  | "VERIFY_SKIPPED"
  // A1 (T-20261110-009): first-time delivery over unmarked, never-baselined
  // project divergence — delivered, but no longer silent.
  | "UNBASELINED_OVERWRITE"
  // Overwrite-protection design E1 (DEC-20261111-01 D1): the project file evolved
  // past the template while the template content did not change since the
  // baseline — the engine preserves the project copy (SKIP) and reports it.
  | "EVOLVED_PRESERVE"
  // Origin-L2 drift design §4.2 (2026-11-28, T-20261128-003): the DOCS_MERGE
  // additive base-section seeder inserted a template base-region section
  // (heading + body) missing from the project copy — one INFO row per
  // insertion naming the section and its anchor (additive-only, never
  // deletes project content).
  | "BASE_SECTION_SEEDED"
  // Machinery batch §4.8 (2026-11-25): a PROJECT_EVOLVED candidate that equals
  // the deliverable apart from its version line, last_updated and lifecycle
  // block — delivered as the template copy without a sign-off step.
  | "CONTENT_EQUIVALENT"
  // Machinery batch §4.6 (2026-11-25): engine script-lane gaps.
  | "UNCLASSIFIED"
  | "REGISTRY_DRIFT"
  | "L0_ONLY_SKIP"
  // Overwrite-protection design E2 (DEC-20261111-01 D4): a delivery write would
  // lower the file's LOCAL-PATCH marker count — the write is skipped.
  | "MARKER_LOSS"
  // Overwrite-protection design E3 (PR-B): the project file's version is GREATER
  // than the template's — never delivered, recorded for backport (pendingBackport).
  | "PROJECT_AHEAD"
  // Pin-divergence symmetry design (T-20261118-005 §4/§5.1): a project pin ahead
  // of / diverged from the template-seed pin — report-only WARN in the EXTERNAL
  // DEPS pass. Dedicated verdict (option b): structurally cannot block —
  // pendingKindForDecision's default → null, so no gate kind ever attaches.
  | "SEED_LAG"
  // Delivery-riding design (2026-11-19-delivery-riding-records-design R1): the
  // project's docs/lifecycle/skills/<name>.md was reconciled in the same pass that
  // delivered the SKILL.md (marker-record refresh or hand-authored metadata align).
  | "RECORD_BUMP"
  // Delivery-riding design R2: a delivered main-registry-governed script's
  // SCRIPTS.md row was synthesized in-pass from the variant sub-registry
  // (unique bare-basename match; deck-precedent row shape).
  | "SCRIPT_ROW_SYNTHESIZED"
  // Delivery-riding design R2 fail-loud arm: a delivered main-registry-governed
  // script has no row in L0, L1 common, or the variant sub-registry — the copy is
  // SKIPPED (fail-closed) so a delivery can no longer ship an "Unregistered
  // script" audit failure. pendingKindForDecision default → null (no gate kind).
  | "UNREGISTERED_SCRIPT"
  // S1 equal-version content-aware gate (2026-11-26, design
  // docs/designs/2026-11-26-skill-drift-structural-fixes-design.md §4.1): the
  // project file's bytes still equal its delivered baseline while the template
  // moved without a version bump — the template copy is delivered (per-file,
  // skills lanes only) so an un-bumped template edit is recoverable instead of
  // permanently stranded (the d82a73649/bdb72db58 strand class). ADR-0085 D3's
  // protective DRIFT_PRESERVE stays for every unattributable case.
  | "SYNC_TEMPLATE_ADVANCE"
  // Legacy full-body stub conversion (2026-11-26, T-20261126-003, design
  // docs/designs/2026-11-26-skill-drift-structural-fixes-design.md §4.5): after a
  // CLEAN managed-body merge of a legacy resolved agent copy whose template
  // counterpart is stub-shaped, the project copy converts to the stub shape
  // (frontmatter-superset guard; a dirty merge never converts).
  | "STUB_SHAPE_CONVERSION"
  | "PROJECT_DIVERGENCE_ACCEPTED"
  | "PROJECT_KEEP_STALE"
  | "PROJECT_KEEP_REVOKED"
  // Fleet-delivery integrity (2026-12-09, T-20261209-001, design
  // docs/designs/2026-12-09-fleet-delivery-integrity-design.md Defect 2): a
  // templates/common top-level asset directory (outside KNOWN_TOP_DIRS, so no
  // dedicated pass claims it) was enumerated by the VARIANT ASSET DIRS pass —
  // the row names the directory so the delivery channel is auditable.
  | "COMMON_DIR_DELIVERY"
  // U-006a (2026-12-09, design docs/designs/2026-12-09-delivery-truthfulness-
  // local-patch-and-manifest-coverage-design.md): a file carrying LOCAL-PATCH
  // markers has project-authored divergent blocks that no marker covers — the
  // coverage measurement is report-only (WARN never blocks; ERROR does).
  | "LOCAL_PATCH_COVERAGE"
  // U-006b: a JSON_MERGE target whose deep merge is a no-op — the file is
  // delivered and in sync; the INFO row names it (and the project-only entries
  // the merge preserved) so an in-sync platform settings file is visible.
  | "JSON_IN_SYNC"
  // U-007(C): an extends-stub path whose project body equals the composed
  // canonical body — recorded ALONGSIDE the delivery verdict (STUB_SKIP) so the
  // composed-body canonical is provable from the decision log.
  | "STUB_RESOLVED_IN_SYNC"
  // U-007(C): an extends-stub path whose project body diverges from the
  // composed canonical body — the real line delta is named; WARN, report-only
  // (the existing D4 CONFLICT behaviour for project-authored bodies is
  // unchanged).
  | "STUB_RESOLVED_DRIFT";

export const DECISION_SEVERITY_CONTRACT: Record<DecisionVerdict, DecisionSeverity> = {
  BASE_SECTION_SEEDED: "INFO",
  COMMON_DIR_DELIVERY: "INFO",
  LOCAL_PATCH_COVERAGE: "WARN",
  JSON_IN_SYNC: "INFO",
  STUB_RESOLVED_IN_SYNC: "INFO",
  STUB_RESOLVED_DRIFT: "WARN",
  NEW: "INFO",
  UPDATE: "INFO",
  ADOPT: "INFO",
  SKIP: "INFO",
  MERGE: "INFO",
  TEMPLATE_DELTA: "INFO",
  SEED_SKIP: "INFO",
  STUB_SKIP: "INFO",
  STUB_FM_BACKFILL: "INFO",
  STUB_VERSION_BUMP_ADVICE: "INFO",
  STUB_VERSION_DIVERGENCE: "INFO",
  STUB_VERSION_BACKFILL: "INFO",
  REGION_IN_SYNC: "INFO",
  EVOLVED_REGION: "WARN",
  TEMPLATE_AHEAD_REGION: "WARN",
  CONTEXT_PRESERVE: "WARN",
  DRIFT_PRESERVE: "WARN",
  DRIFT_RESTORED: "WARN",
  SKELETON_COLLISION: "WARN",
  EVOLVED: "WARN",
  TOMBSTONED: "ERROR",
  TOMBSTONED_SKIP: "INFO",
  TOMBSTONE_CLEARED: "INFO",
  CONFLICT: "ERROR",
  DELETE: "WARN",
  UNVERSIONED_SKIP: "WARN",
  BEHAVIOR_REGRESSION: "ERROR",
  VERIFY_SKIPPED: "INFO",
  UNBASELINED_OVERWRITE: "WARN",
  EVOLVED_PRESERVE: "WARN",
  CONTENT_EQUIVALENT: "INFO",
  UNCLASSIFIED: "WARN",
  REGISTRY_DRIFT: "ERROR",
  L0_ONLY_SKIP: "INFO",
  MARKER_LOSS: "ERROR",
  PROJECT_AHEAD: "WARN",
  SEED_LAG: "WARN",
  RECORD_BUMP: "INFO",
  SCRIPT_ROW_SYNTHESIZED: "INFO",
  UNREGISTERED_SCRIPT: "ERROR",
  SYNC_TEMPLATE_ADVANCE: "INFO",
  STUB_SHAPE_CONVERSION: "INFO",
  PROJECT_DIVERGENCE_ACCEPTED: "WARN",
  PROJECT_KEEP_STALE: "ERROR",
  PROJECT_KEEP_REVOKED: "INFO",
};

/** One decision entry of the unified decision log (design §7 schema). */
export interface DeliveryDecision {
  path: string;
  policy: string;
  pass: string;
  verdict: DecisionVerdict;
  severity: DecisionSeverity;
  /** The delivered-baseline provenance this decision was judged against (when one exists). */
  baseline?: DecisionBaseline;
  detail: string;
  /** E4: the explicit grant that produced this row (adopt-template glob). Lets L1 and
   *  audits find granted overwrites without parsing `detail`. */
  grant?: "adopt-template" | "backport-ack";
  /** Hashes captured for a reviewed keep-project decision. */
  reviewedHashes?: {
    projectSha256: string;
    effectiveTemplateSha256: string;
  };
}

/** Per-file delivered-baseline provenance (design D1): SHA-256 of the delivered
 *  content key (see baselineKeyFor) + the template revision it came from. */
export interface DecisionBaseline {
  hash: string;
  templateVersion: string;
  /** E4: how the baseline was established. Missing means "delivered". */
  provenance?: "delivered" | "parity" | "vintage";
  /** E4: git blob id of the delivered bytes (three-way-merge base lookup, P3). */
  blob?: string;
}

/** E4 backport-ack verdict (the ack file itself lands with the backport gate, PR-C). */
export type AckVerdict = "promoted" | "stays-project" | "adopt";

export type PendingBackportKind = "PROJECT_AHEAD" | "EVOLVED_PRESERVE" | "UNBASELINED" | "MARKER_LOSS" | "CONFLICT";

/** One path awaiting a backport verdict (E4). */
export interface PendingBackportEntry {
  path: string;
  kind: PendingBackportKind;
  /** baselineKeyFor(rel, projectBytes). */
  projectHash: string;
  /** baselineKeyFor(rel, deliverable), when a deliverable exists. */
  deliverableHash?: string;
  projectVersion?: string;
  templateVersion?: string;
  /** ISO date, carried forward while the path stays pending. */
  firstSeen: string;
  firstSeenTemplateVersion: string;
  ack?: { verdict: AckVerdict; ref?: string };
}

/** Gate-set kind of a decision row, or null when the row is not a backport candidate. */
export function pendingKindForDecision(
  verdict: DecisionVerdict,
  severity: DecisionSeverity,
): PendingBackportKind | null {
  switch (verdict) {
    case "PROJECT_AHEAD":
      return "PROJECT_AHEAD";
    case "EVOLVED_PRESERVE":
      return "EVOLVED_PRESERVE";
    case "UNBASELINED_OVERWRITE":
      return "UNBASELINED";
    case "MARKER_LOSS":
      return "MARKER_LOSS";
    case "CONFLICT":
      return severity === "ERROR" ? "CONFLICT" : null;
    default:
      return null;
  }
}

/**
 * Writer rule (E4): `pendingBackport` is recomputed on every apply from this run's
 * candidates. `firstSeen` / `firstSeenTemplateVersion` carry forward from the prior
 * manifest while the path stays pending; a path that left the gate set drops out.
 * One entry per path (first candidate wins). Sorted by path.
 */
export function mergePendingBackport(
  current: Array<Omit<PendingBackportEntry, "firstSeen" | "firstSeenTemplateVersion">>,
  prior: PendingBackportEntry[] | undefined,
  today: string,
  templateVersion: string,
): PendingBackportEntry[] {
  const priorByPath = new Map((prior ?? []).map((e) => [e.path, e]));
  const seen = new Set<string>();
  const out: PendingBackportEntry[] = [];
  for (const c of current) {
    if (seen.has(c.path)) continue;
    seen.add(c.path);
    const p = priorByPath.get(c.path);
    out.push({
      ...c,
      firstSeen: p?.firstSeen ?? today,
      firstSeenTemplateVersion: p?.firstSeenTemplateVersion ?? templateVersion,
    });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** One recorded delivery tombstone (tombstone-ownership design D1): the
 *  project deliberately deleted a previously delivered file and the deletion
 *  intent was confirmed with `--tombstone <glob>` (apply mode only — there is
 *  no auto-record path). `hash` is the last delivered baseline (baselineKeyFor
 *  form) at detection time; `recordedAt` is the ISO date of the confirming
 *  run; `reason` is the operator-supplied or decision-referenced rationale. */
export interface TombstoneEntry {
  hash: string;
  templateVersion: string;
  recordedAt: string;
  reason: string;
}

/** Delivery manifest v2 (design §7). The top-level `files` array is preserved
 *  verbatim so every v1 consumer (dev-sync step 3.9 isDeliveredDiff, PR-body
 *  compose) keeps working unchanged. `tombstones` (tombstone-ownership design
 *  D1) is an ADDITIVE OPTIONAL key — schemaVersion stays 2; manifests without
 *  the key stay valid (the same tolerance as the v1→v2 migration), and the
 *  writer rule is `tombstones = (prior ∪ newly recorded) − paths delivered
 *  this run` (delivering a path is the natural clear event). */
export interface DeliveryManifestV2 {
  schemaVersion: 2;
  timestamp: string;
  project: string;
  templateVersion: string;
  /** git SHA of the workspace templates at delivery time (workspace HEAD). */
  templateSha: string;
  /** project git HEAD at delivery ('' for fresh scaffolds with no commits). */
  baseSha: string;
  files: string[];
  baselines: Record<string, DecisionBaseline>;
  decisions: DeliveryDecision[];
  tombstones?: Record<string, TombstoneEntry>;
  /** E4: paths awaiting a backport verdict (recomputed on every apply). */
  pendingBackport?: PendingBackportEntry[];
  /** E4: workspace templates/ had uncommitted changes at delivery time. */
  templateDirty?: boolean;
  /** E4: upgrade-project.ts @version that wrote the manifest. */
  engineVersion?: string;
}

/** Hash-pinned evidence for a project-owned divergence deliberately retained. */
export interface ProjectKeepEntry {
  status: "accepted-divergence";
  acceptedAt: string;
  projectSha256: string;
  effectiveTemplateSha256: string;
  templateSource: string;
  templateVersion: string;
  reviewHash: string;
  priorBaseline: DecisionBaseline | null;
}

/** Delivery manifest v3. Normal delivery files and baselines retain v2 semantics. */
export interface DeliveryManifestV3 extends Omit<DeliveryManifestV2, "schemaVersion"> {
  schemaVersion: 3;
  projectKeeps: Record<string, ProjectKeepEntry>;
}

export type DeliveryManifestV1 = {
  schemaVersion?: 1;
  files?: string[];
  baselines?: Record<string, DecisionBaseline>;
  tombstones?: Record<string, TombstoneEntry>;
  decisions?: DeliveryDecision[];
  [key: string]: unknown;
};

export type DeliveryManifest = DeliveryManifestV1 | DeliveryManifestV2 | DeliveryManifestV3;

/** Thrown rather than ignored so an older writer cannot discard a newer contract. */
export class UnsupportedDeliveryManifestVersionError extends Error {
  constructor(version: unknown) {
    super(`unsupported delivery manifest schemaVersion ${JSON.stringify(version)} (supported: 1, 2, 3)`);
    this.name = "UnsupportedDeliveryManifestVersionError";
  }
}

/** Strictly parse the manifest contract while retaining v1/v2 compatibility. */
export function parseDeliveryManifest(raw: string): DeliveryManifest {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("delivery manifest must be a JSON object");
  }
  const value = parsed as Record<string, unknown>;
  const version = value.schemaVersion;
  if (version === undefined || version === 1) return value as DeliveryManifestV1;
  if (version === 2) return value as unknown as DeliveryManifestV2;
  if (version === 3) {
    const keeps = value.projectKeeps;
    if (!keeps || typeof keeps !== "object" || Array.isArray(keeps)) {
      throw new Error("schemaVersion 3 delivery manifest requires a projectKeeps object");
    }
    return value as unknown as DeliveryManifestV3;
  }
  if (typeof version === "number" && Number.isInteger(version) && version > 3) {
    throw new UnsupportedDeliveryManifestVersionError(version);
  }
  throw new Error(`invalid delivery manifest schemaVersion ${JSON.stringify(version)}`);
}

/** How a project file relates to its delivered baseline and today's deliverable (design D1). */
export type ProjectStateClassification =
  "UNTOUCHED" | "IN_SYNC" | "PROJECT_EVOLVED" | "NO_BASELINE" | "CONTENT_EQUIVALENT";

export interface ProjectStateVerdict {
  state: ProjectStateClassification;
  /** True when the project content already equals what the pass would deliver today. */
  matchesDeliverable: boolean;
  /** True when today's deliverable differs from the recorded baseline — i.e. the
   *  template content changed since this file was last delivered. False without
   *  a baseline (unknown). */
  templateChanged: boolean;
}

/** SHA-256 of UTF-8 content (baseline keys, decision-log fingerprints). */
export function sha256Hex(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

/** Validate a single normalized POSIX project-relative path; this is not a glob parser. */
export function exactProjectRelativePath(path: string): string {
  if (
    !path ||
    path.startsWith("/") ||
    path.startsWith("\\") ||
    /^[A-Za-z]:/.test(path) ||
    path.includes("\\") ||
    /[\0-\x1f\x7f]/.test(path) ||
    [...path].some((ch) => "*?[]{}!()+@".includes(ch))
  ) {
    throw new Error("path must be one normalized exact project-relative path");
  }
  const segments = path.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new Error("path must not contain empty, '.' or '..' segments");
  }
  return path;
}

export interface ProjectKeepReviewTuple {
  path: string;
  projectIdentity: string;
  variant: string;
  projectSha256: string;
  effectiveTemplateSha256: string;
  templateSource: string;
  templateVersion: string;
  priorBaseline: DecisionBaseline | null;
}

/** Stable review pin over the exact project/template/identity/baseline tuple. */
export function projectKeepReviewHash(tuple: ProjectKeepReviewTuple): string {
  const canonical = {
    path: exactProjectRelativePath(tuple.path),
    projectIdentity: tuple.projectIdentity,
    variant: tuple.variant,
    projectSha256: tuple.projectSha256,
    effectiveTemplateSha256: tuple.effectiveTemplateSha256,
    templateSource: tuple.templateSource,
    templateVersion: tuple.templateVersion,
    priorBaseline: tuple.priorBaseline,
  };
  const sortObjectKeys = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sortObjectKeys);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, sortObjectKeys((value as Record<string, unknown>)[key])]),
    );
  };
  return sha256Hex(JSON.stringify(sortObjectKeys(canonical)));
}

/**
 * The delivered-baseline content key for a project-relative path (design D1).
 * Plain files: the raw written bytes. agents/ (frontmatter-carrying files the
 * pass delivers through lifecycle-block preservation + the post-delivery
 * `last_updated` re-stamp): the lifecycleless bytes — otherwise the project's
 * own lifecycle block and the mechanical date bump would read as project
 * evolution on the very next run (the same tolerance the agents/ drift compare
 * implements via lifecyclelessText). The key form is deterministic from the
 * path, so writer and classifier always agree.
 */
export function baselineKeyFor(rel: string, content: string): string {
  return rel.startsWith("agents/") ? sha256Hex(lifecyclelessText(content)) : sha256Hex(content);
}

/**
 * Classify a delivery candidate against its delivered baseline (design D1/D2).
 * `projectContent` is the project's current bytes; `deliverableContent` is the
 * exact bytes the pass would deliver today (rendered/merged/pruned form — the
 * same content a delivery would write); `baseline` is the recorded provenance
 * or undefined (first run after the policy lands — degrade, design §8).
 */
/** v1.51.0 (§4.6 d): escape every unescaped pipe INSIDE a backtick code span of a
 *  registry row as `\\|`, so a literal `a|b` in a cell does not split the row.
 *  Pipes outside code spans (the cell separators) are untouched. Pure. */
export function escapeRegistryRowPipes(row: string): string {
  let out = "";
  let inCode = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch === "`") {
      inCode = !inCode;
      out += ch;
    } else if (ch === "\\" && row[i + 1] === "|") {
      out += "\\|"; // already escaped
      i++;
    } else if (ch === "|" && inCode) {
      out += "\\|";
    } else {
      out += ch;
    }
  }
  return out;
}

/** v1.51.0 (§4.6 d): split a registry row into cells on unescaped pipes. */
export function splitRegistryRow(row: string): string[] {
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < row.length; i++) {
    if (row[i] === "\\" && row[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (row[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += row[i];
    }
  }
  return cells.slice(1); // drop the empty cell before the first pipe
}

/** v1.51.0 (§4.6 b): the version cell of the project registry row for `name`
 *  (path relative to scripts/), or null when the row is absent. */
export function registryRowVersion(registryText: string, name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const row = registryText.match(new RegExp(`^\\| \`${escaped}\` \\|.*\\r?$`, "m"))?.[0];
  if (!row) return null;
  return splitRegistryRow(row)[2] ?? null;
}

/** v1.51.0 (§4.6 c): true when the L0 registry holds the row, the L1 common
 *  registry does not, and the L0 row's layer cell is L0 or L0-only. Such a
 *  script is never copied to a variant target. */
export function isL0OnlyRegistryRow(l0Row: string | undefined, l1Row: string | undefined): boolean {
  if (!l0Row || l1Row) return false;
  return /^(L0|L0-only)$/.test(splitRegistryRow(l0Row)[1] ?? "");
}

/**
 * v1.50.0 (machinery batch §4.8): the content-identity form of a file. Removes
 * ONLY the frontmatter keys `version` and `last_updated`, the `lifecycle` block
 * and the value of the first `@version` token. Every other byte — the whole
 * body, changelog lines included — stays in the comparison. Pure.
 */
export function contentEquivalentText(text: string): string {
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  if (!fm) return text.replace(/@version\s+\d+\.\d+\.\d+/, "@version");
  const lines = fm[1].split("\n");
  const kept: string[] = [];
  let skipping = false;
  for (const line of lines) {
    if (/^lifecycle:\s*$/.test(line)) {
      skipping = true;
      continue;
    }
    if (skipping) {
      if (/^[^\s#]/.test(line)) skipping = false;
      else continue;
    }
    if (/^(version|last_updated):\s*/.test(line)) continue;
    kept.push(line);
  }
  const body = text.slice(fm[0].length);
  return `---\n${kept.join("\n")}\n---${body}`.replace(/@version\s+\d+\.\d+\.\d+/, "@version");
}

/** v1.66.0 (U-007(C), design 2026-12-09-delivery-truthfulness-…): the BODY of
 *  an agent/markdown file for composed-body comparison — frontmatter stripped
 *  entirely (composed stubs own the frontmatter), CRLF normalized, trailing
 *  blank lines dropped. Line-leading whitespace inside the body is preserved:
 *  indentation can change Markdown semantics. Pure. */
export function composedBodyText(text: string): string {
  const normalized = text.replace(/\r\n/g, "\n");
  const fm = normalized.match(/^---\n[\s\S]*?\n---(?:\n|$)/);
  return (fm ? normalized.slice(fm[0].length) : normalized).replace(/\n+$/, "");
}

/** True when a project file's body equals the composed-canonical body of an
 *  extends-stub path (U-007(C)). Only the body is compared — the stub and the
 *  project carry different frontmatter by design. Pure; never writes. */
export function composedBodyEquivalent(projectContent: string, composedContent: string): boolean {
  return composedBodyText(projectContent) === composedBodyText(composedContent);
}

/** Count of differing body lines (multiset symmetric difference) — the "real
 *  line delta" named by a STUB_RESOLVED_DRIFT row. Pure; never writes. */
export function composedBodyLineDelta(projectContent: string, composedContent: string): number {
  const count = (text: string): Map<string, number> => {
    const map = new Map<string, number>();
    for (const line of composedBodyText(text).split("\n")) {
      if (line.trim() === "") continue;
      map.set(line, (map.get(line) ?? 0) + 1);
    }
    return map;
  };
  const a = count(projectContent);
  const b = count(composedContent);
  let delta = 0;
  for (const [line, n] of a) delta += Math.abs(n - (b.get(line) ?? 0));
  for (const [line, n] of b) if (!a.has(line)) delta += n;
  return delta;
}

export function classifyProjectState(
  rel: string,
  projectContent: string,
  deliverableContent: string,
  baseline: DecisionBaseline | undefined,
): ProjectStateVerdict {
  const projectKey = baselineKeyFor(rel, projectContent);
  const deliverableKey = baselineKeyFor(rel, deliverableContent);
  const matchesDeliverable = projectKey === deliverableKey;
  if (!baseline) {
    return { state: "NO_BASELINE", matchesDeliverable, templateChanged: false };
  }
  if (projectKey === baseline.hash) {
    return { state: "UNTOUCHED", matchesDeliverable, templateChanged: deliverableKey !== baseline.hash };
  }
  if (matchesDeliverable) {
    return { state: "IN_SYNC", matchesDeliverable, templateChanged: deliverableKey !== baseline.hash };
  }
  if (contentEquivalentText(projectContent) === contentEquivalentText(deliverableContent)) {
    // §4.8 fast path: version line, last_updated and lifecycle block are the only
    // differences — the body is the template's own content.
    return { state: "CONTENT_EQUIVALENT", matchesDeliverable, templateChanged: true };
  }
  return { state: "PROJECT_EVOLVED", matchesDeliverable, templateChanged: deliverableKey !== baseline.hash };
}

/** The CLI disposition flag state (design D2): default (CONFLICT → SKIP) or an
 *  explicit adopt-template grant, optionally narrowed by a glob. */
export type DispositionFlag =
  | { mode: "default" }
  | {
      mode: "adopt-template";
      matches: (rel: string) => boolean;
      /** Every grant value given on the command line (repeatable flag, OR semantics). */
      grants?: string[];
      /** The grant that covers `rel` (named in the ADOPT decision detail). */
      grantFor?: (rel: string) => string | undefined;
    };

/** Suffix naming the matched grant in an ADOPT decision detail (empty when the flag carries none). */
function grantSuffix(disposition: DispositionFlag, rel: string): string {
  if (disposition.mode !== "adopt-template" || !disposition.grantFor) return "";
  const g = disposition.grantFor(rel);
  return g ? ` [grant: ${g}]` : "";
}

export interface DispositionOutcome {
  /** True when the pass may deliver (per the disposition matrix). */
  deliver: boolean;
  /** Verdict for the decision entry when the matrix fired (PROJECT_EVOLVED). */
  verdict: DecisionVerdict;
  severity: DecisionSeverity;
  /** Detail suffix describing the fired matrix row. */
  detail: string;
}

/**
 * D2 disposition resolution for a PROJECT_EVOLVED candidate under a
 * version-gated or hash-gated content-delivering pass (amended by the
 * overwrite-protection design E1, DEC-20261111-01 D1):
 *  - template content unchanged since delivery → EVOLVED_PRESERVE (WARN):
 *    SKIP, project copy preserved, baseline kept. An explicit
 *    --disposition adopt-template[=glob] grant delivers as ADOPT (INFO);
 *  - template content ALSO changed → CONFLICT (ERROR): default SKIP (project
 *    copy preserved, delivery skipped, decision recorded), or deliver as ADOPT
 *    (INFO) under the same explicit grant.
 * Callers use this ONLY when state === 'PROJECT_EVOLVED' (other states keep the
 * pass's normal verdict; the agents/ equal-version drift arm forces the
 * CONFLICT row unconditionally per the design's dedicated matrix row).
 */
export function resolveDisposition(
  classification: ProjectStateVerdict,
  rel: string,
  disposition: DispositionFlag,
): DispositionOutcome {
  if (classification.state !== "PROJECT_EVOLVED") {
    return { deliver: true, verdict: "UPDATE", severity: "INFO", detail: "" };
  }
  const granted = disposition.mode === "adopt-template" && disposition.matches(rel);
  if (granted) {
    return {
      deliver: true,
      verdict: "ADOPT",
      severity: "INFO",
      detail: classification.templateChanged
        ? `project-evolved + template changed — delivered via explicit --disposition adopt-template (decision recorded)${grantSuffix(disposition, rel)}`
        : `project-evolved + template unchanged — delivered via explicit --disposition adopt-template (decision recorded)${grantSuffix(disposition, rel)}`,
    };
  }
  if (!classification.templateChanged) {
    return {
      deliver: false,
      verdict: "EVOLVED_PRESERVE",
      severity: "WARN",
      detail:
        "project-evolved since delivery; template content unchanged since the baseline — EVOLVED_PRESERVE: delivery SKIPPED, project copy preserved, baseline kept (re-run with --disposition adopt-template[=glob] to take the template copy)",
    };
  }
  return {
    deliver: false,
    verdict: "CONFLICT",
    severity: "ERROR",
    detail:
      "project-evolved since the last delivery AND template changed — CONFLICT disposition: delivery SKIPPED, project copy preserved",
  };
}

/** LOCAL-PATCH marker (pm.md "Upstream Reporting Duty"): positive proof of intentional local content.
 *  Overwrite-protection design E2 (DEC-20261111-01 D4): EVERY form counts —
 *  `LOCAL-PATCH(upstream-request: …)`, `LOCAL-PATCH (design: …)`,
 *  `LOCAL-PATCH(project-local)` and the bare `LOCAL-PATCH U-…` form.
 *  Only real markers count: instruction text that names the marker (inline
 *  code, `<id>` placeholders, running prose) does not. */
export const LOCAL_PATCH_MARKER_RE =
  /(?<!`)LOCAL-PATCH(?:[ \t]*\((?![^)\n]*<)|[ \t]+(?:[UT]-\d|—))|(?:\/\/|\/\*|<!--|#)[ \t]*LOCAL-PATCH(?=[ \t]*(?::|-->|\*\/|\r?$))/m;

/**
 * U-20261112-003: refresh the `- **Template-Version**: X` line of the `## Template Provenance` footer.
 * Pure. Returns `changed: false` when there is no footer, no version line inside it, or the version
 * already matches. The version line is only matched inside the footer section (up to the next `## `
 * heading), so a `Template-Version` mention elsewhere in the file is never touched.
 */
export function rewriteTemplateProvenanceVersion(
  content: string,
  version: string,
): { content: string; changed: boolean; from?: string } {
  if (!version || version === "unknown") return { content, changed: false };
  const head = content.match(/^## Template Provenance[ \t]*\r?$/m);
  if (!head || head.index === undefined) return { content, changed: false };
  const start = head.index + head[0].length;
  const rest = content.slice(start);
  const next = rest.search(/^## /m);
  const section = next === -1 ? rest : rest.slice(0, next);
  const line = /^(- \*\*Template-Version\*\*:[ \t]*)(\S+)([ \t]*)$/m.exec(section);
  if (!line || line[2] === version) return { content, changed: false };
  const newSection =
    section.slice(0, line.index) + line[1] + version + line[3] + section.slice(line.index + line[0].length);
  return { content: content.slice(0, start) + newSection + rest.slice(section.length), changed: true, from: line[2] };
}

/** Count of LOCAL-PATCH markers (every form) in `text`. */
export function countLocalPatchMarkers(text: string): number {
  return (text.match(new RegExp(LOCAL_PATCH_MARKER_RE.source, "gm")) ?? []).length;
}

/**
 * E2 marker-loss predicate: non-null when delivering `afterText` over
 * `projectText` would LOWER the LOCAL-PATCH marker count. A count delta (not a
 * presence test) so template prose that mentions the term, delivered over a
 * project copy with the same mentions, loses nothing.
 */
export function markerLoss(
  projectText: string,
  afterText: string,
): { lost: number; before: number; after: number } | null {
  const before = countLocalPatchMarkers(projectText);
  const after = countLocalPatchMarkers(afterText);
  return after < before ? { lost: before - after, before, after } : null;
}

/** Detail text of a MARKER_LOSS decision. `lostIds` (v1.49.0, U-20261122-011) names
 *  the LOCAL-PATCH ticket ids the delivery would lose — appended when non-empty so
 *  the loss is attributable to filed upstream tickets, not just counted. */
export function markerLossDetail(loss: { lost: number; before: number; after: number }, lostIds?: string[]): string {
  const base = `delivery would lower the LOCAL-PATCH marker count ${loss.before} → ${loss.after} (${loss.lost} marker(s) lost) — MARKER_LOSS: write SKIPPED, project copy preserved (re-run with --disposition adopt-template[=glob] only once the template carries the patch hunk)`;
  return lostIds && lostIds.length > 0 ? `${base}; lost LOCAL-PATCH ids: ${lostIds.join(", ")}` : base;
}

/**
 * v1.49.0 (U-20261122-011, design §5.2a): the LOCAL-PATCH ticket ids present in
 * `projectText` and absent from `afterText` (the text a delivery would leave).
 * Id grammar is the existing LOCAL_PATCH_RE (`LOCAL-PATCH(upstream-request:
 * <U-id|pending>)`); `pending` is a valid id. Deterministic: first-occurrence
 * order in the project copy, deduplicated. Pure.
 */
export function lostLocalPatchIds(projectText: string, afterText: string): string[] {
  const idsOf = (text: string): Set<string> => {
    const out = new Set<string>();
    for (const m of text.matchAll(LOCAL_PATCH_RE)) out.add(m[1]);
    return out;
  };
  const kept = idsOf(afterText);
  const lost: string[] = [];
  for (const id of idsOf(projectText)) {
    if (!kept.has(id)) lost.push(id);
  }
  return lost;
}

/** v1.49.0 (U-20261122-011): cap of the evicted-line listing (first N lines,
 *  remainder reported as `truncated`). Retuning is an owner decision (design O-1). */
export const EVICTED_LINES_CAP = 10;

/**
 * v1.49.0 (U-20261122-011, design §5.2b): the exact project-authored lines a
 * delivery discards — lines present in `projectText`, absent from the recorded
 * delivery baseline `baselineText` ("" when no baseline exists: every
 * non-deliverable project line is then project-authored), and absent from
 * `afterText` (the text the delivery would leave). No-op by construction when
 * the project bytes equal the baseline (nothing project-authored exists). Blank
 * lines and trailing whitespace are ignored (supersetCheck normalization);
 * duplicates collapse to the first occurrence. Deterministic output in
 * first-occurrence order, capped: `lines` carries at most EVICTED_LINES_CAP
 * entries and `truncated` the remaining count. Pure — loss transparency, not an
 * ownership claim: the listing says "these project-authored lines disappear",
 * the human adjudicates.
 */
export function evictedDelta(
  projectText: string,
  baselineText: string,
  afterText: string,
): { lines: string[]; truncated: number } {
  const norm = (t: string): string[] =>
    t
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((l) => l.trimEnd());
  const baseSet = new Set(norm(baselineText));
  const afterSet = new Set(norm(afterText));
  const seen = new Set<string>();
  const all: string[] = [];
  for (const l of norm(projectText)) {
    if (l.trim() === "") continue;
    if (baseSet.has(l)) continue;
    if (afterSet.has(l)) continue;
    if (seen.has(l)) continue;
    seen.add(l);
    all.push(l);
  }
  return { lines: all.slice(0, EVICTED_LINES_CAP), truncated: Math.max(0, all.length - EVICTED_LINES_CAP) };
}

/**
 * E1 superset check (the automated half of audit remedy R8; consumed by the
 * `promoted` backport ack in a later PR): every line the project authored must
 * appear in the deliverable. Project-authored lines are the project lines absent
 * from every `baseTexts` entry (the baseline bytes / vintage blobs). Blank lines
 * are ignored. Returns the project-authored lines the deliverable lacks.
 */
export function supersetCheck(
  projectText: string,
  baseTexts: string[],
  deliverable: string,
): { ok: boolean; missing: string[] } {
  const norm = (t: string): string[] =>
    t
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((l) => l.trimEnd());
  const baseSet = new Set<string>();
  for (const b of baseTexts) for (const l of norm(b)) baseSet.add(l);
  const deliverableSet = new Set(norm(deliverable));
  const missing: string[] = [];
  for (const l of norm(projectText)) {
    if (l.trim() === "") continue;
    if (baseSet.has(l)) continue;
    if (!deliverableSet.has(l)) missing.push(l);
  }
  return { ok: missing.length === 0, missing };
}

/** Provenance of a project file's bytes (E3): `baseline` = UNTOUCHED against the delivered
 *  baseline, `vintage` = equals a historical template blob, `none` = neither. */
export type FileProvenance = "baseline" | "vintage" | "none";

/**
 * E3 equal-version arm resolver (scripts / variant scripts): the project and template
 * versions are equal but the bytes differ.
 *
 * | provenance          | grant | verdict          | severity | delivery |
 * |---------------------|-------|------------------|----------|----------|
 * | baseline / vintage  | —     | DRIFT_RESTORED   | INFO     | restore  |
 * | none                | no    | CONFLICT         | ERROR    | SKIP     |
 * | none                | yes   | ADOPT            | INFO     | restore  |
 *
 * A provenance-proven restore destroys no project content, so it is INFO (the
 * suppress rule for the unbumped Biome-reformat noise).
 */
export function resolveEqualVersionDisposition(
  cls: ProjectStateVerdict,
  provenance: FileProvenance,
  granted: boolean,
): DispositionOutcome {
  if (provenance === "baseline" || provenance === "vintage") {
    return {
      deliver: true,
      verdict: "DRIFT_RESTORED",
      severity: "INFO",
      detail:
        provenance === "baseline"
          ? "equal-version content drift on a baseline-untouched file — restored to the template copy (no project-authored content)"
          : "equal-version content drift; project bytes equal a historical template revision (vintage-proven) — restored to the template copy",
    };
  }
  if (granted) {
    return {
      deliver: true,
      verdict: "ADOPT",
      severity: "INFO",
      detail:
        "equal-version drift on unproven content — template copy delivered via explicit --disposition adopt-template (decision recorded)",
    };
  }
  return {
    deliver: false,
    verdict: "CONFLICT",
    severity: "ERROR",
    detail: `equal-version drift with no provenance (${cls.state === "PROJECT_EVOLVED" ? "project-evolved since the last delivery" : "no delivery baseline and no template-vintage match"}) — CONFLICT disposition: restore SKIPPED, project copy preserved (a content change must bump the version template-side; re-run with --disposition adopt-template[=glob] to take the template copy)`,
  };
}

/**
 * A1 (T-20261110-009, DEC-20261110-04 PR-2): disposition for a NO_BASELINE
 * candidate whose project copy differs from the deliverable (callers check
 * `state === "NO_BASELINE" && !matchesDeliverable`). Independent of any upstream
 * resolution record — the marker alone decides (the U-20261110-001 suppression
 * is fixed structurally).
 *
 * | marker | adopt grant | outcome |
 * |---|---|---|
 * | yes | no  | CONFLICT (ERROR), SKIP |
 * | yes | yes | ADOPT (INFO), deliver |
 * | no  | no  | UNBASELINED_OVERWRITE (WARN), deliver |
 * | no  | yes | ADOPT (INFO), deliver |
 *
 * E3 (PR-B): `vintageProven` (project bytes equal a historical template blob)
 * short-circuits to ADOPT (INFO) when no grant applies.
 */
export function resolveUnbaselinedDisposition(
  rel: string,
  hasLocalPatchMarker: boolean,
  disposition: DispositionFlag,
  vintageProven = false,
): DispositionOutcome {
  const granted = disposition.mode === "adopt-template" && disposition.matches(rel);
  if (vintageProven && !granted) {
    // E3 (PR-B): the project bytes equal a historical template revision — untouched
    // template vintage, no project content to lose. Plain ADOPT (INFO), no marker check.
    return {
      deliver: true,
      verdict: "ADOPT",
      severity: "INFO",
      detail:
        "no delivery baseline; project bytes equal a historical revision of the template (vintage-proven — no project-authored content) — delivered",
    };
  }
  if (granted) {
    return {
      deliver: true,
      verdict: "ADOPT",
      severity: "INFO",
      detail: `no delivery baseline + project content differs — delivered via explicit --disposition adopt-template (baseline recorded at manifest write)${grantSuffix(disposition, rel)}`,
    };
  }
  if (hasLocalPatchMarker) {
    return {
      deliver: false,
      verdict: "CONFLICT",
      severity: "ERROR",
      detail:
        "no delivery baseline + project copy carries a LOCAL-PATCH marker — CONFLICT disposition: delivery SKIPPED, project copy preserved (re-run with --disposition adopt-template[=glob] once the upstream fix is verified in the template)",
    };
  }
  return {
    deliver: true,
    verdict: "UNBASELINED_OVERWRITE",
    severity: "WARN",
    detail:
      "no delivery baseline + project content differs (unmarked — usually pre-policy template vintage) — delivered over the project copy; review the diff (--rollback restores the committed copy)",
  };
}

// Translate a glob (`**`, `*`, `?`, one-level `{a,b}`) into an anchored RegExp
// for --disposition adopt-template=<glob> path narrowing. An interior
// doublestar between slashes also matches zero intermediate segments (a/**/b
// matches a/b) and a leading doublestar slash matches top level (**/b matches
// b). `{x,y}` is alternation (does not nest); nested or unbalanced braces throw.
export function globToRegExp(glob: string): RegExp {
  // Sentinels keep brace syntax out of the regex-escape pass below.
  let marked = "";
  let inBrace = false;
  for (const ch of glob) {
    if (ch === "{") {
      if (inBrace) throw new Error(`nested '{' in glob '${glob}' (brace alternation does not nest)`);
      inBrace = true;
      marked += "\u0001";
    } else if (ch === "}") {
      if (!inBrace) throw new Error(`unbalanced '}' in glob '${glob}'`);
      inBrace = false;
      marked += "\u0003";
    } else if (ch === "," && inBrace) {
      marked += "\u0002";
    } else {
      marked += ch;
    }
  }
  if (inBrace) throw new Error(`unbalanced '{' in glob '${glob}'`);
  const src = marked
    .replace(/[.+^$()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "\u0000")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/\/\u0000\//g, "(?:/.*)?/")
    .replace(/^\u0000\//, "(?:.*/)?")
    .replace(/\u0000/g, ".*")
    .replace(/\u0001/g, "(?:")
    .replace(/\u0002/g, "|")
    .replace(/\u0003/g, ")");
  return new RegExp(`^${src}$`);
}

/**
 * Split one --disposition adopt-template=<value> into its globs: a top-level
 * comma list (`a,b`) becomes separate globs; commas inside `{...}` stay with
 * their brace group (globToRegExp expands them); `\,` is a literal comma.
 * Empty items are dropped. Unbalanced/nested braces throw.
 */
export function expandGrantGlobs(value: string): string[] {
  const out: string[] = [];
  let cur = "";
  let depth = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === "\\" && value[i + 1] === ",") {
      cur += ",";
      i++;
    } else if (ch === "{") {
      depth++;
      cur += ch;
    } else if (ch === "}") {
      depth--;
      cur += ch;
    } else if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  const globs = out.map((g) => g.trim()).filter(Boolean);
  for (const g of globs) globToRegExp(g); // validates brace balance
  return globs;
}

/** ERROR-severity decisions of a run (design D3.1 — these block silent landing). */
export function unresolvedErrorDecisions(decisions: DeliveryDecision[]): DeliveryDecision[] {
  return decisions.filter((d) => d.severity === "ERROR");
}

/**
 * D3.1 gate predicate for dev-sync step 3.9: true when a parsed delivery
 * manifest carries unresolved ERROR-severity decisions (its auto-E5 attribution
 * must be refused). Tolerates v1-shaped manifests (no decisions key → false).
 */
export function manifestHasUnresolvedErrors(manifest: unknown): boolean {
  if (!manifest || typeof manifest !== "object") return false;
  const decisions = (manifest as { decisions?: unknown }).decisions;
  if (!Array.isArray(decisions)) return false;
  return decisions.some((d) => !!d && typeof d === "object" && (d as { severity?: unknown }).severity === "ERROR");
}

// ── Delivery tombstones (tombstone-ownership design, spec 2026-10-28-delivery-tombstone-ownership) ─
// Design D2/D3: a project-side deletion of a previously delivered file must
// never be re-delivered silently. The guard is a PURE predicate — the deny-list
// resolver, the baseline classifier, and the severity contract's existing rows
// keep their shapes (design D6).

/** The prior-manifest state the guard reads (a parsed
 *  `.claude/last-upgrade-delivery.json`). Both keys optional: v1-shaped
 *  manifests carry no baselines, manifests without tombstones carry no
 *  tombstones — both parse and degrade to not-firing. */
export interface PriorDeliveryState {
  baselines?: Record<string, DecisionBaseline>;
  tombstones?: Record<string, TombstoneEntry>;
}

export interface TombstoneGuardOutcome {
  /** True when the guard fires and the absent-copy delivery must be skipped. */
  fires: boolean;
  /** The verdict for the decision entry when the guard fires; null otherwise. */
  verdict: DecisionVerdict | null;
  /** Severity from the §7 contract when the guard fires; null otherwise. */
  severity: DecisionSeverity | null;
  /** Detail for the decision entry (names the resolution path on TOMBSTONED). */
  detail: string;
}

const TOMBSTONE_NOT_FIRING: TombstoneGuardOutcome = {
  fires: false,
  verdict: null,
  severity: null,
  detail: "",
};

/**
 * D2/D3 tombstone guard for an absent-copy delivery candidate (tombstone
 * -ownership design §4). Fire condition: `absent(project, rel) &&
 * (prior.tombstones[rel] || prior.baselines[rel])` —
 *  - recorded tombstone → `TOMBSTONED_SKIP` (INFO): the deletion intent was
 *    confirmed in an earlier run; delivery skipped, the path stays absent;
 *  - delivered baseline without a tombstone → `TOMBSTONED` (ERROR): first
 *    observation of the deletion; delivery REFUSED until the operator either
 *    confirms with `--tombstone <glob>` (apply mode) or restores the project
 *    copy and re-runs.
 * Not firing when the project copy exists (the version-gated passes' own
 * evolvedDeliveryGuard owns those rows), when the path was never delivered
 * (scaffold-time absent files, REGENERATED/PROJECT_STATE classes — no
 * baseline, no fire), or when no prior manifest exists (first run after
 * landing). The guard never reads the disposition flag: per D3b
 * `--disposition adopt-template` cannot override a tombstone — taking
 * template content back onto a tombstoned path requires `--clear-tombstone`.
 * The caller structure provides the template-ships-this-path bound: the guard
 * is consulted only from absent-copy branches of passes walking template-side
 * files, so a template-side rename (old path no longer a candidate) never
 * fires (design §4.5).
 */
export function tombstoneGuard(
  rel: string,
  prior: PriorDeliveryState | null | undefined,
  absent: boolean,
): TombstoneGuardOutcome {
  if (!absent || !prior) return TOMBSTONE_NOT_FIRING;
  const entry = prior.tombstones?.[rel];
  if (entry) {
    return {
      fires: true,
      verdict: "TOMBSTONED_SKIP",
      severity: "INFO",
      detail: `tombstoned deletion honored (recorded ${entry.recordedAt}${entry.reason ? ` — ${entry.reason}` : ""}) — delivery skipped, project copy stays absent`,
    };
  }
  if (prior.baselines?.[rel]) {
    return {
      fires: true,
      verdict: "TOMBSTONED",
      severity: "ERROR",
      detail:
        "project deleted a previously delivered file — delivery REFUSED (severity ERROR): confirm with --tombstone <path>, or restore the project copy and re-run",
    };
  }
  return TOMBSTONE_NOT_FIRING;
}

// ═══════════════════════════════════════════════════════════════════════════════
// Instruction-file region taxonomy + census (design D1/D2, spec
// docs/designs/2026-10-28-instruction-ownership-backport-hardening-design.md).
// The delivery engine owns regions INSIDE agents/*.md (the tombstone design's
// R1–R3) — this section extends the same ownership model to the five
// instruction files (AGENTS.md, CLAUDE.md, GEMINI.md, CODEX.md, HERMES.md):
//
//   I1 — engine zones: every MANAGED_PATTERNS marker zone plus every
//        ADR-0101 skeleton-registry section. Template-authoritative; the
//        MERGE/DOCS_MERGE passes deliver them exactly as today.
//   I2 — project-state marker sections: scaffold-rendered VARIANT-* marker
//        spans NOT in MANAGED_PATTERNS. Project state; preserved; census-only
//        (never diffed for content beyond existence — Q2 default).
//   I3 — free-form template-echo regions: all remaining out-of-zone content.
//        Template-canonical by default, project adaptation is a first-class,
//        classified disposition (EVOLVED_REGION, WARN) and promotion runs
//        through the adjudicated-port procedure (overwrite-policy §6, D4).
//
// Pure layer only: scanning, diffing, and classification. The write channels
// (unlabeled reconcile, skeleton replace) stay in the merge libs, which consult
// instructionCensusGate; the engine records the decision rows.
// ═══════════════════════════════════════════════════════════════════════════════

import { MANAGED_PATTERNS } from "./managed-block-merge.ts";
import { MANAGED_SKELETON_SECTIONS } from "./platform-skeleton-merge.ts";
import { VARIANT_SCAFFOLD_MARKER_NAMES } from "../helpers/scaffold-markers.ts";

/** The five instruction files the D1 taxonomy covers (tombstone-design D4
 *  extended from agents/*.md). */
export const INSTRUCTION_FILE_RELS: readonly string[] = [
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  "CODEX.md",
  "HERMES.md",
];

/** D1 region kinds. */
export type InstructionRegionKind = "I1" | "I2" | "I3";

/** One classified region: a half-open line-index span [start, end) over
 *  `content.split('\n')`. */
export interface InstructionRegion {
  kind: InstructionRegionKind;
  /** Human name: managed-zone label, VARIANT marker name, skeleton-registry
   *  section id, or `free-form #N`. */
  name: string;
  start: number;
  end: number;
}

interface LineSpan {
  start: number;
  end: number; // exclusive
}

const trimmedLines = (content: string): string[] => content.split("\n").map((l) => l.trim());

function zoneLineSpans(lines: string[]): LineSpan[] {
  const spans: LineSpan[] = [];
  const trimmed = lines.map((l) => l.trim());
  for (let i = 0; i < lines.length; i++) {
    const open = MANAGED_PATTERNS.find((p) => p.open.test(trimmed[i]!));
    if (!open) continue;
    for (let j = i + 1; j < lines.length; j++) {
      if (trimmed[j] === open.close) {
        spans.push({ start: i, end: j + 1 });
        i = j;
        break;
      }
    }
  }
  return spans;
}

function variantMarkerLineSpans(lines: string[]): LineSpan[] {
  const spans: LineSpan[] = [];
  const trimmed = lines.map((l) => l.trim());
  for (const name of VARIANT_SCAFFOLD_MARKER_NAMES) {
    const open = `<!-- ${name}-START -->`;
    const close = `<!-- ${name}-END -->`;
    const start = trimmed.indexOf(open);
    if (start < 0) continue;
    const end = trimmed.indexOf(close, start + 1);
    if (end < 0) continue; // unterminated — treated as free-form, not project state
    spans.push({ start, end: end + 1 });
  }
  return spans;
}

function overlaps(spans: LineSpan[], idx: number): boolean {
  return spans.some((s) => idx >= s.start && idx < s.end);
}

/**
 * D1 region resolution (design §4.1): parse `content` into I1 / I2 / I3 line
 * spans. Pure. Zone membership is structural — read off the content's own
 * markers and the existing registries; no per-project claim manifest, no new
 * marker syntax.
 */
export function scanInstructionRegions(content: string, rel: string): InstructionRegion[] {
  const lines = content.split("\n");
  const regions: InstructionRegion[] = [];
  const claimed = new Array<boolean>(lines.length).fill(false);

  // I1 — managed marker zones.
  for (const span of zoneLineSpans(lines)) {
    const label = MANAGED_PATTERNS.find((p) => openLineMatches(p, lines[span.start]!))?.label ?? "managed-zone";
    regions.push({ kind: "I1", name: label, ...span });
    for (let i = span.start; i < span.end; i++) claimed[i] = true;
  }

  // I1 — ADR-0101 skeleton-registry sections for this rel (out-of-zone heading
  // spans; the same span shape the guarded skeleton replace uses).
  const entries = MANAGED_SKELETON_SECTIONS.filter((e) => e.rel === rel);
  if (entries.length > 0) {
    const registeredHeadings = new Set(entries.map((e) => e.heading));
    const trimmed = trimmedLines(content);
    for (const entry of entries) {
      const start = lines.findIndex((l, i) => !claimed[i] && l.trim() === entry.heading);
      if (start < 0) continue;
      let end = lines.length;
      for (let i = start + 1; i < lines.length; i++) {
        const t = trimmed[i]!;
        if (registeredHeadings.has(t) || MANAGED_PATTERNS.some((p) => p.open.test(t))) {
          end = i;
          break;
        }
      }
      regions.push({ kind: "I1", name: entry.id, start, end });
      for (let i = start; i < end; i++) claimed[i] = true;
    }
  }

  // I2 — VARIANT-* project-state marker sections (scaffold-rendered, NOT in
  // MANAGED_PATTERNS; Q2 default: project state, no ownership change).
  for (const span of variantMarkerLineSpans(lines)) {
    const name = lines[span.start]!.trim().match(/^<!-- ([A-Z-]+)-START -->$/)?.[1] ?? "VARIANT-marker";
    regions.push({ kind: "I2", name, ...span });
    for (let i = span.start; i < span.end; i++) claimed[i] = true;
  }

  // I3 — everything else, as contiguous runs.
  let runStart = -1;
  for (let i = 0; i <= lines.length; i++) {
    if (i < lines.length && !claimed[i]) {
      if (runStart < 0) runStart = i;
    } else if (runStart >= 0) {
      regions.push({
        kind: "I3",
        name: `free-form #${regions.filter((r) => r.kind === "I3").length + 1}`,
        start: runStart,
        end: i,
      });
      runStart = -1;
    }
  }

  return regions;
}

function openLineMatches(p: { open: RegExp }, line: string): boolean {
  return p.open.test(line.trim());
}

/** Census verdicts (D2). CONFLICT (ERROR) is NOT a census row verdict — it is
 *  recorded by the engine when a write channel (unlabeled reconcile, skeleton
 *  replace) targets a span carrying EVOLVED_REGION content and no
 *  --disposition adopt-template grant covers the path. */
export type RegionCensusVerdict = "REGION_IN_SYNC" | "EVOLVED_REGION" | "TEMPLATE_AHEAD_REGION";

export interface RegionCensusRow {
  verdict: RegionCensusVerdict;
  severity: "INFO" | "WARN";
  detail: string;
}

export interface InstructionCensus {
  rows: RegionCensusRow[];
  /** True when at least one WARN-grade region row exists (the file carries
   *  out-of-zone divergence). */
  divergent: boolean;
}

/** Nearest preceding out-of-zone ATX heading (or `start of file`) — the human
 *  anchor a census row names. */
function contextAnchor(lines: string[], claimed: boolean[], idx: number): string {
  for (let i = Math.min(idx, lines.length - 1); i >= 0; i--) {
    if (claimed[i]) continue;
    if (/^#{1,6}\s+/.test(lines[i]!.trim())) return lines[i]!.trim();
  }
  return "start of file";
}

/**
 * D2 merge-time region census (design §4.1): out-of-zone line diff between the
 * project copy and the template side of one instruction file.
 *
 *   project-authored line-block (absent from the template) → EVOLVED_REGION
 *     (WARN — project adaptation preserved; port candidate, D4).
 *   template line-block absent from the project → TEMPLATE_AHEAD_REGION (WARN
 *     — template content the project never received, or a deliberate project
 *     deletion; Q1 default: WARN, never silently reverted, ERROR only when a
 *     write channel targets the span).
 *   identical out-of-zone content → ZERO rows (the §6 dry-run-parity
 *     guarantee: a fleet with no I3 divergence reports zero census rows).
 *
 * I1 zones and I2 marker sections are never diffed (I1 is engine-owned and
 * delivered as today; I2 is project state per Q2).
 */
/** One divergent out-of-zone block (U-006a, design 2026-12-09-delivery-
 *  truthfulness-…). `start`/`end` are ORIGINAL project line indexes
 *  (end-exclusive); a `removed` block is a zero-length insertion point where
 *  the template content would sit (`start === end`), so a marker on the two
 *  lines immediately above still covers it. */
export interface DivergentBlock {
  kind: "added" | "removed";
  start: number;
  end: number;
  lines: string[];
}

interface CensusHunk extends DivergentBlock {
  /** First project line index — the nearest-heading anchor. */
  at: number;
}

interface CensusAnalysis {
  hunks: CensusHunk[];
  syncLines: number;
  total: number;
  projAll: string[];
  claimedFlags: boolean[];
}

/** Shared out-of-zone LCS analysis for the instruction census. Pure. */
function analyzeInstructionCensus(projectContent: string, templateContent: string, rel: string): CensusAnalysis {
  const projRegions = scanInstructionRegions(projectContent, rel);
  const tplRegions = scanInstructionRegions(templateContent, rel);

  const outOfZoneLines = (content: string, regions: InstructionRegion[]): Array<{ line: string; at: number }> => {
    const all = content.split("\n");
    const claimed = new Array<boolean>(all.length).fill(false);
    for (const r of regions) {
      if (r.kind === "I3") continue;
      for (let i = r.start; i < r.end && i < all.length; i++) claimed[i] = true;
    }
    // Non-blank trimmed lines only: the census classifies CONTENT, and blank
    // placement differences would shrapnel the diff into noise hunks. `at`
    // keeps the ORIGINAL line index so census rows can name the nearest
    // preceding heading.
    const out: Array<{ line: string; at: number }> = [];
    for (let i = 0; i < all.length; i++) {
      if (claimed[i]) continue;
      const t = all[i]!.trim();
      if (t === "") continue;
      out.push({ line: t, at: i });
    }
    return out;
  };

  const proj = outOfZoneLines(projectContent, projRegions);
  const tpl = outOfZoneLines(templateContent, tplRegions);
  const projAll = projectContent.split("\n");
  const claimedFlags = new Array<boolean>(projAll.length).fill(false);
  for (const r of projRegions) {
    if (r.kind === "I3") continue;
    for (let i = r.start; i < r.end && i < projAll.length; i++) claimedFlags[i] = true;
  }

  // LCS line diff (exact-match) over the out-of-zone sequences.
  const a = proj.map((p) => p.line);
  const b = tpl.map((p) => p.line);
  const n = a.length;
  const m = b.length;
  // DP table of LCS lengths (n+1) x (m+1) — instruction files are ≤ ~600
  // out-of-zone lines, so the flat Int32Array is bounded and cheap.
  const dp = new Int32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * (m + 1) + j] =
        a[i] === b[j]
          ? dp[(i + 1) * (m + 1) + j + 1]! + 1
          : Math.max(dp[(i + 1) * (m + 1) + j]!, dp[i * (m + 1) + j + 1]!);
    }
  }
  interface RawHunk {
    kind: "added" | "removed";
    lines: string[];
    at: number;
    end: number;
  }
  const raw: RawHunk[] = [];
  let syncLines = 0;
  {
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        syncLines++;
        i++;
        j++;
      } else if (dp[(i + 1) * (m + 1) + j]! >= dp[i * (m + 1) + j + 1]!) {
        const at = proj[i]!.at;
        raw.push({ kind: "added", lines: [a[i]!], at, end: at + 1 });
        i++;
      } else {
        const at = proj[Math.min(i, n - 1)]?.at ?? 0;
        raw.push({ kind: "removed", lines: [b[j]!], at, end: at });
        j++;
      }
    }
    while (i < n) {
      const at = proj[i]!.at;
      raw.push({ kind: "added", lines: [a[i]!], at, end: at + 1 });
      i++;
    }
    while (j < m) {
      const at = proj[Math.min(i, n - 1)]?.at ?? 0;
      raw.push({ kind: "removed", lines: [b[j]!], at, end: at });
      j++;
    }
  }
  // Merge hunks separated by fewer than 3 common lines (same kind merges;
  // opposite kinds stay adjacent rows) so a one-word edit does not shrapnel
  // into per-line rows.
  const hunks: CensusHunk[] = [];
  for (const h of raw) {
    const last = hunks[hunks.length - 1];
    if (last && last.kind === h.kind && h.at - last.at < 6) {
      last.lines.push(...h.lines);
      last.end = Math.max(last.end, h.end);
    } else {
      hunks.push({ kind: h.kind, start: h.at, end: h.end, at: h.at, lines: [...h.lines] });
    }
  }
  return { hunks, syncLines, total: n, projAll, claimedFlags };
}

/**
 * U-006a (design 2026-12-09-delivery-truthfulness-…): the divergent out-of-zone
 * blocks of one instruction file, as a pure value. `censusInstructionRegions`
 * builds its decision rows from this same analysis, so the block census and the
 * row text can never drift apart. `added` = project-authored (EVOLVED_REGION
 * material); `removed` = template content absent from the project
 * (TEMPLATE_AHEAD_REGION material — a SEPARATE class, never counted against
 * LOCAL-PATCH marker compliance).
 */
export function censusDivergentBlocks(projectContent: string, templateContent: string, rel: string): DivergentBlock[] {
  return analyzeInstructionCensus(projectContent, templateContent, rel).hunks.map((h) => ({
    kind: h.kind,
    start: h.start,
    end: h.end,
    lines: h.lines,
  }));
}

export function censusInstructionRegions(
  rel: string,
  projectContent: string,
  templateContent: string,
): InstructionCensus {
  const { hunks, syncLines, total, projAll, claimedFlags } = analyzeInstructionCensus(
    projectContent,
    templateContent,
    rel,
  );

  if (hunks.length === 0) {
    return { rows: [], divergent: false };
  }

  const PORT_HINT =
    "land it template-side inside a managed zone or skeleton-registry section per the adjudicated-port procedure (sync-overwrite-policy §6)";
  const rows: RegionCensusRow[] = [
    {
      verdict: "REGION_IN_SYNC",
      severity: "INFO",
      detail: `${syncLines} of ${total} out-of-zone lines byte-equal — in-sync regions carry no write channel; ${hunks.length} divergent block(s) below`,
    },
  ];
  for (const h of hunks) {
    const anchor = contextAnchor(projAll, claimedFlags, h.at);
    if (h.kind === "added") {
      rows.push({
        verdict: "EVOLVED_REGION",
        severity: "WARN",
        detail: `project-authored line-block (${h.lines.length} line(s)) after '${anchor}' — preserved (WARN — port candidate: ${PORT_HINT})`,
      });
    } else {
      rows.push({
        verdict: "TEMPLATE_AHEAD_REGION",
        severity: "WARN",
        detail: `template line-block (${h.lines.length} line(s)) absent from the project copy after '${anchor}' — template content the project never received, or a deliberate project deletion (WARN — never silently reverted; ERROR only when a write channel targets the span)`,
      });
    }
  }
  return { rows, divergent: true };
}

/**
 * D2 write-channel predicate: true when `spanContent` carries at least one
 * non-blank OUT-OF-ZONE line the template side does not contain anywhere
 * (project-authored content — EVOLVED_REGION material). Lines inside managed
 * marker zones are engine-zone (I1) delivery — the merge replaces their
 * interiors anyway, so they are stripped before the check and never count as
 * adaptation evidence. A span whose remaining lines are all
 * template-vocabulary (an older template version of the same prose, zone
 * markers, whitespace) is NOT adapted and the write channel proceeds as
 * today.
 */
export function spanCarriesProjectAuthoredLines(spanContent: string, templateContent: string): boolean {
  const tplLines = new Set(
    templateContent
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l !== ""),
  );
  const lines = spanContent.split("\n");
  const claimed = new Array<boolean>(lines.length).fill(false);
  for (const span of zoneLineSpans(lines)) {
    for (let i = span.start; i < span.end && i < lines.length; i++) claimed[i] = true;
  }
  return lines.some((l, i) => !claimed[i] && l.trim() !== "" && !tplLines.has(l.trim()));
}

/** The gate shape handed to mergeManagedBlocks / mergeSkeletonSections (the
 *  two write channels that can reach an adapted out-of-zone span). */
export interface InstructionCensusGate {
  /** True when this file's census found out-of-zone divergence (the gate is
   *  closed entirely for in-sync files — their reconcile/replace behavior is
   *  unchanged). */
  divergent: boolean;
  /** True when the span carries project-authored content. */
  isSpanAdapted: (spanContent: string) => boolean;
  /** True when --disposition adopt-template[=glob] covers the path (the
   *  replace proceeds and re-baselines, ADOPT row recorded by the engine). */
  dispositionGranted: boolean;
}

export interface PermissionWidening {
  /** The tool the entry grants, e.g. `WebFetch`. */
  tool: string;
  /** The raw template allow entry, e.g. `WebFetch(*)`. */
  entry: string;
  /** bare-wildcard: template Tool(*) over a tool the project scopes with non-wildcard entries. */
  kind: "bare-wildcard";
}

function toolOfAllowEntry(entry: string): string | null {
  const m = /^([A-Za-z][A-Za-z0-9_]*)\(/.exec(entry);
  return m ? m[1] : (/^([A-Za-z][A-Za-z0-9_]*)$/.exec(entry.trim())?.[1] ?? null);
}

function isWildcardAllowEntry(entry: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_]*\(\*\)$/.test(entry.trim()) || /^[A-Za-z][A-Za-z0-9_]*$/.test(entry.trim());
}

/**
 * Permission-widening classification for the upgrade JSON_MERGE pass (pure;
 * fixture-testable; T-20261114-004 arm (b)). Compares the TEMPLATE
 * permissions.allow entries against the PROJECT's and returns the template
 * entries that widen a stricter project posture. Non-wildcard template
 * entries are never classified — they merge as before. Never mutates input.
 */
export function classifyPermissionWidenings(template: unknown, project: unknown): PermissionWidening[] {
  const tRoot = isPlainObject(template) ? template : {};
  const pRoot = isPlainObject(project) ? project : {};
  const tPerms = isPlainObject(tRoot.permissions) ? tRoot.permissions : {};
  const pPerms = isPlainObject(pRoot.permissions) ? pRoot.permissions : {};
  const tAllow = Array.isArray(tPerms.allow) ? tPerms.allow.filter((x): x is string => typeof x === "string") : [];
  const pAllow = Array.isArray(pPerms.allow) ? pPerms.allow.filter((x): x is string => typeof x === "string") : [];
  if (tAllow.length === 0) return [];
  const pByTool = new Map<string, { scoped: boolean; wildcard: boolean }>();
  for (const entry of pAllow) {
    const tool = toolOfAllowEntry(entry);
    if (!tool) continue;
    const cur = pByTool.get(tool) ?? { scoped: false, wildcard: false };
    if (isWildcardAllowEntry(entry)) cur.wildcard = true;
    else cur.scoped = true;
    pByTool.set(tool, cur);
  }
  const out = new Map<string, PermissionWidening>();
  for (const entry of tAllow) {
    const tool = toolOfAllowEntry(entry);
    if (!tool || !isWildcardAllowEntry(entry)) continue;
    // bare-wildcard only (T-20261114-004 review fix): a template wildcard over a
    // tool the project scopes with non-wildcard entries. The unlisted-tool arm was
    // dropped — the engine contract (upgrade-tree-sync apply test) requires template
    // default allows to merge into projects that do not list the tool yet, and the
    // dangerous template wildcards were swept from the templates (arm (c)).
    const cur = pByTool.get(tool);
    if (cur && cur.scoped && !cur.wildcard) {
      out.set(entry, { tool, entry, kind: "bare-wildcard" });
    }
  }
  return [...out.values()];
}

/** U-006c (design 2026-12-09-delivery-truthfulness-…): the template
 *  `permissions.deny` entries ABSENT from the project copy — a posture
 *  regression when non-empty (the merge re-adds them, but the project had lost
 *  a template deny guard). Pure; never mutates input. Entries are returned in
 *  template order, deduped. */
export function missingTemplatePermissionDeny(template: unknown, project: unknown): string[] {
  const append = (root: unknown): string[] => {
    const perms = isPlainObject(root) && isPlainObject(root.permissions) ? root.permissions : {};
    return Array.isArray(perms.deny) ? perms.deny.filter((x): x is string => typeof x === "string") : [];
  };
  const tDeny = append(template);
  if (tDeny.length === 0) return [];
  const pDeny = new Set(append(project));
  return [...new Set(tDeny.filter((entry) => !pDeny.has(entry)))];
}
