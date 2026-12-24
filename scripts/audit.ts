// @version 2.85.0
// v2.85.0 (2026-12-24, co-newbiz template): the §28 hook load check resolves relative imports against
//           the variant template layered over templates/common, as a scaffold lays them out; §28
//           reports a visible SKIP when a hook delivered scaffold-only fails in an uninstalled template. L2 pm.md may carry `role:` when every other agent of the
//           variant declares it (an agent registry built from frontmatter needs the PM row).
// v2.84.0 (2026-12-24): the audit-hook load check treats packages as external. A template has no
//           installed dependencies; local imports must still resolve.
// v2.83.0 (2026-12-22, design 2026-12-22-scaffold-variant-context-invariants-design):
//          root scaffold invariants (variant.json retention list, common-agent
//          context table rows, canonical QA iteration limit) + project variant.json
//          presence check; same pure helpers as validate-templates.ts v1.97.0.
// v2.81.0 (2026-12-14, context-document current-state rule): new WARN-only
//          project arm beside checkProjectDocMarkerDrift — every fleet member's
//          Projects/*/docs/*.context.md is scanned with
//          helpers/context-current-state.ts v1.0.0 for dated history masquerading
//          as current-state prose (dated implementation logs, numbered Wave N
//          markers, post-Wave notes, dated wave markers, legacy multi-version
//          footers). Fleet membership comes from lib/fleet.ts listFleetProjects()
//          (linked worktrees and non-git husk directories are skipped by the
//          membership SSOT), Projects/ is gitignored so L1/L3 copies self-skip,
//          and every finding is a WARN — never a FAIL.
// v2.80.0 (2026-12-10, spec docs/designs/2026-12-10-actionlint-workflow-lint-design.md, PR-1): new
//          actionlint workflow-lint arm, guarded by fs.existsSync("scripts/workflow-lint.ts") so it stays inert
//          wherever the wrapper is absent (it is L0-only and never delivered to templates; hint strings
//          deliberately avoid the literal wrapper command so lifecycle-sync-audit Check X stays green). Mode: WORKFLOW_LINT_MODE env or --workflow-lint-enforce;
//          default shadow (new findings -> WARN, missing binary -> [SKIP], never FAIL). enforce (Stage 3
//          flip, separate PR): new findings and an unavailable tool FAIL. Never installs, never uses the network.
// v2.79.0 (2026-12-07, T-20261005-022, spec docs/designs/2026-12-07-stable-operational-readiness-design.md
//          §Scope C; ADR-0099 Amendment 1): workspace service readiness is now
//          reported in the root audit chain. The check runs
//          validate-variant-readiness.ts --workspace-service --all --json over
//          services/* and prints PASS/NOT-READY per service with the failing
//          criterion ids. Report-only: a service FAIL is a WARN (never gates
//          /sync) until the service audit reaches 0 FAIL — the promotion
//          condition is stated in the design.
// v2.78.0 (2026-12-07, T-20261207-006, spec docs/designs/2026-12-07-record-gate-hardening-design.md):
//          two spec-check arms close record-keeping blind spots the 2026-12-07
//          governance-record audit found under a green battery. Check 7 — stale
//          unadjudicated specs: a non-final status (draft/proposed/planned/approved)
//          older than the 14-day window with an empty review_notes is a claim that
//          may have shipped under a stale label (13 entries were). WARN by default
//          with a documented soak (23 pre-existing entries carry the class on the
//          landing tree — an ERROR would fail every sync); promotion is
//          SPEC_EVIDENCE_ENFORCE=1 or --spec-evidence-enforce. Check 8 — added
//          design registration: every docs/designs/2026-*.md added in the change
//          set must have a docs/specs entry whose `file` field matches (never the
//          id slug — the audit's §3 false positives), FAIL before commit naming the
//          path and the exact spec-register command. Both detectors are pure in
//          lib/spec-record-gates.ts.
// v2.77.0 (2026-12-06, design docs/designs/2026-12-06-country-asset-drift-gate-design.md):
//          new root-only auto-activating gate — country-scoped asset / profile drift,
//          placed after the upgrade-coverage arm. Spawns scripts/audit-country-assets.ts
//          --json --no-strict when `Projects/` exists (scaffolded project and L1
//          contexts have no fleet root and self-skip, so the delivered copy stays
//          tier-neutral); each error finding becomes one Fail row, exit 2/unparseable
//          output is fail-closed, and warnings (missing_expected_asset — a country
//          project may opt out) stay informational. The class runs in BOTH directions:
//          region-neutral projects carrying KR env keys pasted into the
//          upgrade-preserved .env.sample zone, and a genuine KR project with no
//          ACTIVE.md whose assets a cleanup removed. Runs on every invocation, so it
//          gates both dev-sync step 3.9 (--spec-check --lifecycle-only) and qa-gate
//          step 1.
// v2.76.0 (2026-12-02): report ADR-0110 ticket content counts without matched text.
// v2.75.0 (2026-11-29, U-20261129-007 — spec
//          docs/designs/2026-11-29-snapshot-gate-domain-templates-discriminator-design.md):
//          skill-graph snapshot freshness gate discriminator moves from `templates/`
//          exists to `templates/common` exists (hoisted into the lib as the pure
//          snapshotFreshnessGateApplies predicate, v1.1.0). A project-owned DOMAIN
//          `templates/` directory (co-newbiz `templates/deliverables/` business
//          content) collided with the root marker and armed the root-only gate in
//          project audits — "[FAIL] skill-graph snapshot freshness: missing snapshot
//          directory memory/skill-graph-metrics" on every dev-sync step 3.9 call.
//          Root unchanged: root has templates/common AND a live 03:00 sweep, so the
//          gate stays armed and fail-closed for every real fleet target; thresholds,
//          messages, and the every-invocation property are byte-identical.
// v2.73.0 (2026-11-28, U-20261128-006): residual Fail-then-increment double-count
//          sweep — 5 bare `errors++` sites the v2.69.0 pass missed. Each reported
//          through Fail() (which already increments) and then incremented again, so
//          ONE failing check reported as "2 check(s) failed": script version-header
//          gate, script registry gate, language validation, platform parity, pm.md
//          consistency. The bare increments are deleted; Fail() is the sole
//          increment everywhere. The §2 dead-link arm keeps its manual `errors++`
//          (it prints FAIL without calling Fail()). No detection semantics changed.
//          Live repro: 1 seeded Korean-only doc — old summary 2 failed checks vs
//          fixed 1 (FAIL-line count now 1:1 with the summary). Pinned by
//          tests/unit/audit-fail-count-accounting.test.ts.
// v2.71.0 (2026-11-23, T-20261123-008 intent — design
//          docs/designs/2026-11-23-fleet-graph-machinery-batch-design.md §3): new
//          root-only auto-activating gate — skill-graph snapshot freshness,
//          inserted immediately after the skill-graph drift gate (same Fail/
//          Warn/Pass mapping, same every-invocation property incl. dev-sync
//          step 3.9's --spec-check --lifecycle-only call). The 2026-11-20 Friday
//          FULL runner produced its manifest but silently skipped the
//          fleet-report sweep, and the gap surfaced only when a human opened
//          the dashboard; this gate makes staleness mechanical on every audit:
//          filename-date freshness of memory/skill-graph-metrics/
//          snapshot-YYYY-MM-DD.json (clone-stable — never mtime) via the new
//          pure lib snapshot-freshness.ts (one derivation, two callers — this
//          gate + its unit suite): age > 8 days WARN, age > 15 days FAIL,
//          missing or zero-snapshot dir FAIL, fresh → Pass (drift-gate family
//          precedent). Activation discriminator = templates/ exists (the
//          workspace-root marker — the fleet sweep is root-only, so variant and
//          project audits self-skip; the upgrade-coverage gate's posture).
//          Greppable message prefixes "[WARN] skill-graph snapshot freshness:"
//          / "[FAIL] skill-graph snapshot freshness:" — unique tokens in audit
//          output, above the ~98 pre-existing daily WARNs. The KST calendar
//          date (kstDate derivation) is INLINED rather than imported from
//          scripts/helpers/kst-time.ts: kst-time.ts carries no L1 mirror and
//          this file is delivered — a static import would dangle delivered
//          audits (the qa-gate import-safety rule, v2.70.0 header).
// v2.70.0 (2026-11-18, design docs/designs/2026-11-18-subfile-mirror-drift-gate-design.md,
//          T-20261118-002): new check arm — L0↔L1 mirror parity EARLY SIGNAL
//          (workspace root only, placed after the VERSION_MANIFEST gate). Calls the
//          already-exported pure collector qa-gate.ts collectMirrorParityFailures
//          (T-20260912-021) and reports each failure as an audit [FAIL] row — the
//          comparison semantics are unchanged (recursive content compare + one-sided
//          detection over scripts/ and L0+L1 skill dirs, CRLF/CONSTITUTION-scrub
//          tolerant). Motivation (T-20261117-011 chain): skill SUBFILES have no
//          propagation path (propagation-map.json include_pattern "*/SKILL.md" never
//          crosses a slash) and qa-gate step 4 was the only detector, short-circuited
//          behind audit step 1 — drift surfaced only at full qa-gate runs. Import
//          safety: qa-gate.ts is mirrored to L1 alongside audit.ts, so the edge
//          survives delivery in both layers (no layer-filter.ts dangle).
// v2.69.0 (2026-11-18, DEC-20261118-01 direct fix — no ticket): Fail-then-increment
//          double-count sweep across 5 check sites (same class as the v2.68.0 §3.5
//          accounting fix): §3.7 homoglyph, §3.8 zero-width, agent-state sync,
//          variant-skill-sections, agent Required Tools. Each kept an
//          `errors += <counter>` epilogue after reporting via Fail() — which already
//          increments — so N failures were counted 2N in the summary. The epilogues
//          are deleted; Fail() is the sole increment everywhere. §3.7/§3.8 overflow
//          lines (`... and N more`) are one Fail() call each, so their gate counters
//          now count calls, not occurrences; the counters keep their Pass-gate role
//          (=== 0) only. No detection semantics changed. Pinned by
//          tests/unit/audit-fail-count-accounting.test.ts.
// v2.68.0 (2026-11-17, spec docs/designs/2026-11-17-audit-external-scan-fix-design.md):
//          §3.5 UTF-8 BOM check — two fixes. (1) Scan scope: in a scaffolded project
//          (docs/context.md present → searchDirs=["."]) the whole tree was walked with
//          no external/ skip, so BOM-bearing .md files inside a gitignored
//          external-dependency clone (install_dir external/<id>, external-deps
//          machinery D5 — never workspace content) failed the workspace UTF-8 gate
//          (QuickDL: 5 upstream BOM files). The census now lives in
//          lib/encoding-utils.ts v1.4.0 scanMarkdownBomFiles() (extracted verbatim for
//          unit-testability, audit-hook-sweep precedent) with `external` in its skip
//          set. (2) Accounting: the `errors += bomErrors` epilogue double-counted —
//          Fail() already increments, so N BOM files reported as 2N failed checks;
//          the epilogue is deleted and Fail() is the sole increment (pinned by
//          tests/unit/encoding-utils-bom-scan.test.ts).
// v2.67.0 (2026-11-14, spec docs/designs/2026-11-14-consult-output-destination-and-constitution-refs-ruling.md
//          §5-item4, U-20261113-010): L0 Leakage scan-scope extension — .ts and .json under templates/
//          join the sweep at WARN severity (soak-before-FAIL). .ts lines carrying the l0-functional:
//          marker are exempt (functional root-detection guards); .json files in the functional-registry
//          exemption set (workspace-schema.json, propagation-map.json) are skipped. The .md arm keeps
//          ERROR severity unchanged.
// v2.66.1 (2026-11-12, U-20261112-007): the --spec-exempt comment and the invalid-code error message
//          cited "AGENTS.md §5.1.1"; the Design Gate exemption categories now live in
//          docs/governance/agents/execution-plan-templates.md §5.1.1. Strings only, no behavior change.
// v2.66.0 (2026-11-11, T-20261110-012 Scope C-C — DEC-20261110-04 PR-3, design
//          docs/designs/2026-11-10-delivery-gating-hardening-design.md §4 C-C): new
//          WARN arm `hermetic-test-roots` (workspace root only) — flags
//          `const <root-like name> = process.cwd()` in tests/unit/**/*.test.ts and
//          templates/**/tests/**/*.test.ts. A cwd-derived workspace root makes a
//          test pass at the root and fail with a project as cwd (the
//          security-validator.test.ts landmine). Detector:
//          scripts/lib/hermetic-test-roots.ts. WARN-only; generalization is a
//          follow-up.
// v2.65.0 (2026-11-10, design docs/designs/2026-11-09-delivered-scripts-strict-profile-design.md
//          §4.5, U-20261108-001 / DEC-20261109-01): new check arm — Biome strict-profile
//          gate. When @biomejs/biome resolves in the invoking tree, runs `biome check`
//          over the audit's script roots (scripts/ + templates/common/scripts/handbook/)
//          and Fails on any report; when it does not resolve, emits a [SKIP] line
//          (typecheck.ts v1.2.0 convention — a self-skipped gate never reads as a pass;
//          skip is exit-0). Config discovery stays implicit (the invoking tree's own
//          biome.json), so the arm is profile-agnostic: at L0 it enforces L0's profile,
//          in a delivered project that project's. The scoped package's JS entrypoint is
//          spawned through bun — bare `bunx biome` resolves an unrelated stray package
//          (design §4.2 tooling note). No new dev-sync step number consumed (audit runs
//          in dev-sync 4.9 / CI / pre-commit already). Same bump also carries the design's
//          other audit.ts changes: (§4.1) the `'> nul'` redirect ban's Fail/Pass
//          diagnostics now interpolate NUL_REDIRECT_DISPLAY (['>', 'nul'].join(' ')) —
//          no source line contains a matchable literal, so the same-line
//          trailing ignore-marker invariant is DELETED (formatter-robust by
//          construction; the skip mechanism itself stays as the sanctioned escape hatch;
//          pinned by tests/unit/nul-lint-invariant.test.ts) — and the two
//          while-((match=re.exec())) loops (:434/:481 class) rewritten to the typed-let
//          separate-assignment shape (noAssignInExpressions/noImplicitAnyLet).
// v2.64.0 (2026-11-07, spec docs/designs/2026-11-07-fleet-membership-ssot-design.md
//          §5, DEC-20261107-01): fleet membership SSOT —
//          checkProjectDocMarkerDrift (A6) derives fleet members from
//          lib/fleet.ts listFleetProjects() (Projects/co-* minus the
//          docs/fleet-membership.json exclusions — co-abap-plugin carries
//          no COMMON-CLAUDE/GEMINI/CODEX managed-block obligation); a
//          malformed registry emits a controlled FAIL row (fail-closed)
//          instead of guessing membership from the raw glob.
// v2.63.0 (2026-11-06, DEC-20261106-03, docs/designs/2026-11-06-ci-warning-cleanup-design.md):
//          (a) shell-injection source scan skips comment-line matches
//          (helpers/security-validator.ts isSourceCommentLine); (c) workspace-root
//          "docs/context.md not found" is INFO; (d) USER RULING 2026-11-06: the
//          context-commonization heuristic (ADR-0050 Part 3) is INFO, not WARN
//          (check and output retained). New Info() reporter.
// v2.62.0 (2026-11-04, U-20261104-001): §28 standing audit-hook regression
//          check no longer emits a permanent false-positive WARN in variant/
//          PROJECT layouts. The §28 sweep core (templates co-* variant.json
//          manifest parsing + hook resolution) moved verbatim to the new
//          helpers/audit-hook-sweep.ts v1.0.0 collectTemplateAuditHooks()
//          (unit-pinned by tests/unit/audit-hook-sweep.test.ts). When the
//          sweep finds zero template hooks AND §27 resolved + executed the
//          root variant.json audit-variant hook (variantAuditPath), §28 now
//          emits a PASS naming the already-covered hook instead of the
//          legacy "nothing to regression-check" WARN; the WARN survives only
//          when no hook ran anywhere. Also updates the co-abap residual pin
//          comment in tests/unit/hub-topology-legs.test.ts to the re-created
//          ticket id T-20261104-002 (comment-only).
// v2.61.0 (2026-11-01, spec docs/designs/2026-11-01-hub-consolidation-design.md
//          §2.4 leg 3 / §7.3 Phase 1): hub-resolve checker — workspace-root-only
//          additive gate over the docs/workspace-schema.json hub_topology
//          registry. Shared helpers/hub-topology.ts v1.0.0 (same derivation as
//          validate-templates.ts's hub legs and hub-promotion.ts). For each
//          variant template variant.json carrying a hub.consumes block, registry
//          entries are resolved per consumed domain and the declared
//          minimum_version is checked against the canonical entry version
//          (semver): a consumer below its declared minimum FAILs once entries
//          land. hub_topology.entries empty + consumes present → WARN (soak —
//          minimum_version unresolved until promotion batches B-D populate the
//          registry); malformed registry shape FAILs (fail-closed). Additive
//          only — no existing check touched.
// v2.60.0 (2026-10-29, U-20261028-014 — spec
//          docs/designs/2026-10-29-owner-decision-batch-design.md §2):
//          designLint per-variant override — a project's variant.json
//          `designLint` block (shape-checked by the new pure helper
//          helpers/design-lint-roots.ts v1.1.0 validateDesignLintOverride:
//          required boolean `enabled`, optional string[] scanRoots/allowlist)
//          replaces the workspace-schema block as checkDesignLint's effective
//          config (order: variant.json > workspace-schema, whole-block).
//          Invalid block = Fail naming the violation; enabled=false = explicit
//          Skip naming the winning source; override allowlist entries ride the
//          engine's new --allow flag (design-lint.ts v2.5.0) so project-level
//          literal exemptions are real in L3 checkouts with no
//          docs/workspace-schema.json. A malformed variant.json does not fail
//          this gate (other gates own that) — schema behavior applies.
// v2.59.0 (2026-10-29, T-20261029-002 — spec
//          docs/designs/2026-10-29-retro-records-registration-design.md §6):
//          spec-check Check 6 — registry-vs-design-header status consistency.
//          For every docs/specs/registry.json entry whose file exists, the
//          design doc's own Status header must agree with the registry status;
//          mismatch FAILs naming the file (the class where spec-register flips
//          the registry but the doc header stays draft/proposed — 4 instances
//          found by T-20261029-002, repaired in d8d55f8a0). A doc without a
//          parseable Status header line is a WARN (legacy), never a FAIL.
//          Parsing lives in helpers/spec-header-consistency.ts (pure, unit-
//          pinned by tests/unit/spec-header-consistency.test.ts).
// v2.58.0 (2026-10-28, T-20261029-008): agent-mirror parity gate — on the green
//          path, the sync-agent-mirrors --check stdout is logged when it carries the
//          out-of-root WARN degrade, so a CI checkout's unverifiable-parity state is
//          visible in the audit log instead of a silent Pass.
// v2.57.0 (2026-10-28, spec docs/designs/2026-10-28-platform-agent-mirror-design.md,
//          DEC-20261028-06): agent-mirror parity gate — when scripts/sync-agent-mirrors.ts
//          exists, spawn its --check (the same projection code as write mode); nonzero
//          exit = audit failure. Spawn-if-exists keeps pre-delivery projects and the two
//          orphans green until their upgrade visit (the validate-model-registry arm
//          precedent); drift classes are named per file with the one-line repair command.
// v2.56.0 (2026-10-26, U-20261026-006): design-lint scan-root fallback — when no
//           CONFIGURED designLint.scanRoots path exists in the checkout (the
//           L1-delivered schema names templates/co-design/playground/src, which
//           never exists in an instantiated project), the gate runs on
//           design-lint.ts's conventional uiSourceRoots default (./playground/src,
//           ./src) via the pure helper helpers/design-lint-roots.ts v1.0.0 instead
//           of silently skipping; the Pass/Fail message annotates the fallback and
//           the skip branch names both the configured roots and the conventional
//           candidates. Ticket option (b): repairs already-instantiated projects,
//           where a delivered-schema-only change would reach only new scaffolds.
// v2.55.0 (2026-10-26, U-20261026-002): variant-context placement gate — a scaffolded
//           project (variant.json present) must keep docs/<variant>.context.md at the
//           convention path the PM workflow table references; relocations fail with the
//           return-or-register remediation (pure helper helpers/variant-context.ts 1.0.0).
// v2.54.0 (2026-10-13, T-20261013-009 phase 2): command parity expects rendered
//  .gemini/commands/*.toml (Gemini CLI loads TOML only; renderer = render-commands.ts).
// v2.53.0 (2026-10-11, U-20261009-001, spec
//          docs/designs/2026-10-11-backlog-batch-2-design.md): the platform-lifecycle
//          Fail hint names the third-party-skill escape hatches — tool-generated
//          skills like graft are version-exempt via docs/self-managed-surfaces.json
//          or the loader's built-in default (scripts/lib/self-managed-tools.ts
//          v1.1.0), so a graft install can no longer block every /sync. Message-only
//          change; the check wiring is unchanged.
// v2.52.0 (2026-10-09, T-20261009-005/-002): tracked node_modules guard — any
//          git-tracked node_modules path is a hard FAIL (the 7b154db3 symlink
//          incident class; complements the slash-less .gitignore entry).
// v2.51.1 (2026-10-08, T-20261007-001): the designLint.enabled !== true branch
//          joins the Skip verdict — the last Pass-shaped silent skip in the
//          battery; all three design-lint self-skip branches read [SKIP] now.
// v2.51.0 (2026-10-07, U-20261006-004): Skip verdict — self-skipped gates stop
//          reading as passes. New Skip() helper (cyan [SKIP] + skipped counter,
//          distinct from Pass in the summary line); the verify-memory gate now
//          also fires in scaffolded projects (memory/MEMORY.md target, not just
//          the L0 CONSTITUTION.md marker) and emits Skip when the memory target
//          is absent entirely or --skip-memory is passed; the design-lint
//          gate's two self-skip branches (lint script absent, no scan roots)
//          emit Skip instead of Pass. Typecheck's context skip is labeled
//          [SKIP] at the source (scripts/typecheck.ts v1.2.0) so no caller can
//          mistake it for a pass. "All checks passed" can no longer coexist
//          with gates that silently skipped without the summary saying so.
// v2.50.0 (2026-10-05, T-20261005-005, spec docs/designs/2026-10-05-spec-registry-entries-projection-design.md):
//           spec-check Check 5b — docs/specs/registry.json is a generated
//           projection of docs/specs/entries/*.json; when the entries directory
//           exists the projection must match its id set exactly (a stale
//           projection after a same-gap merge FAILs with the --regenerate fix).
//           Skipped for legacy trees without an entries directory.
// v2.49.0 (2026-10-05, T-20261005-002, spec docs/designs/2026-10-05-spec-registry-canonical-order-design.md):
//           spec-check Check 5 — docs/specs/registry.json must be in canonical
//           id order (canonicalOrderViolation from spec-register.ts). The
//           concurrent-registration merge model relies on content-derived
//           insertion; a hand-spliced or tail-appended file fails the gate and
//           is re-sorted by the next spec-register write.
// v2.48.2 (2026-10-05, T-20261004-024): the docs relative-link gate now also
//           enforces `validate-docs-links.ts --all` (every docs/ subdirectory —
//           adr/, designs/, architecture/, governance/). The historical-rot
//           carve-out is retired: all 59 then-broken deep links were repaired to
//           real targets (or dead targets demoted to inline-code text), so the
//           deep scan exits 0 and any regrowth fails the audit. Same spawn
//           contract as before (workspace-root only, existsSync-guarded).
// v2.48.1 (2026-10-04): the manifest-gate spawn is L0-only (workspace-root marker guard) —
//           the E2E caught scaffold-context leakage (project docs/ are project-scoped).
// v2.48.0 (2026-10-04, spec 2026-10-04-docs-folder-manifest-design): docs/ folder
//           manifest gate — spawns validate-doc-folder.ts --workspace (existsSync-guarded,
//           after the doc-command lint): every docs/ top-level entry must be in the
//           docs/README.md manifest, so folder proliferation fails the audit.
// v2.46.0: Docs relative-link gate — spawns scripts/validate-docs-links.ts
//           (workspace root only, placed after the docs-cluster checks) covering
//           docs/ root-level files plus templates/common/docs/** recursively,
//           with the validator's documented post-scaffold resolution allowance
//           (design-foundation v1.2 PR-2; the design-foundation.md §8 stale
//           project path rotted under review-only checking). Fails on any
//           broken relative link or unresolvable anchor fragment.
// v2.45.0: Variant agent sections resolves extends-stubs before checking (spec:
//           docs/designs/2026-09-25-registry-policy-completeness-design.md R2.2)
//           — checkVariantAgentSections composes ADR-0033 stub bodies through
//           helpers/resolve-pm-stub.ts composeResolvedAgentContent (pure, no
//           writes) and validates the RESOLVED content; failures on resolved
//           bodies report against the underlying common file. Section list now
//           imported from helpers/golden-reference-loader.ts
//           AGENT_LAYER1_SECTIONS (inline duplicate deleted). Pairs with the
//           `## Output Format` section added to the common i18n-specialist body
//           (R2.3) — the 13 stub WARNs drop to 0.
// v2.44.0: Marker-zone exemption for the context-overlap checks (spec:
//           docs/designs/2026-09-25-variant-hygiene-batch-design.md, R2) —
//           checkStalePromotedContent() and checkVariantContextCommonization()
//           strip COMMON-CONTEXT marker zones from variant docs/*.context.md
//           copies (stripMarkerZones, helpers/context-sections.ts 1.7.0)
//           before section-splitting. Zone content is the sanctioned ADR-0062
//           delivery channel — dev-sync Step 4.55 already gates its drift — so
//           an in-sync zone must not read as a stale leftover duplicate (the
//           26 post-heal false WARNs this fixes). Non-zone duplicates still
//           warn (fixture: tests/unit/marker-zone-exemption.test.ts).
// v2.43.0: Platform verifier expansion (spec:
//           docs/designs/2026-09-25-verifier-platform-expansion-design.md,
//           sites 2a/2b/2c/2d) — skill-exists sweep iterates PLATFORM_SKILL_BASES
//           (all five bases); command parity gains the .codex/prompts mapping
//           leg (ADR-0077 D4, no skip marker, WARN severity preserved);
//           zero-width/BOM scan dirs gain the .agents/.codex trees; stale-ref
//           scan gains CODEX.md.
// v2.42.0: Live context placeholder WARN gains the remediation path (spec:
//           docs/designs/2026-09-24-scaffold-hygiene-bundle-design.md, R7/D6) —
//           the WARN now names the fix, not just the files: fill the
//           placeholder fields in the listed file(s), or re-scaffold with
//           --description "<one sentence>" --type web|cli|api|mcp to pre-fill
//           docs/project.md. Severity unchanged — WARN is the designed nag for
//           the TODO(project-overview) fallback, and one message continues to
//           serve all scanned files (docs/context.md, docs/*.context.md,
//           docs/project.md).
// v2.41.0: Live context placeholder check gains docs/project.md (spec:
//           docs/designs/2026-09-24-scaffold-identity-overview-design.md, R8) —
//           the project-owned identity seed joins the per-project scan scope
//           (docs/context.md + docs/*.context.md + docs/project.md), same
//           placeholder regex family, still WARN-only: an undescribed project
//           (TODO(project-overview) fallback lines) is a quality signal from its
//           first audit run, not a broken build.
// v2.40.0: Template artifact hygiene check (spec:
//           docs/designs/2026-09-24-template-hygiene-audit-design.md, Decision 2 as
//           amended) — warn-only, read-only sweep of templates/ for artifact
//           DIRECTORIES (node_modules, dist, build, .venv, .bun): topmost-flag,
//           no-descend, depth cap 8, guard `!LIFECYCLE_ONLY &&
//           fs.existsSync('templates')`. Nothing previously flagged artifact
//           accumulation at the source: an 18 MB node_modules/ sat invisibly
//           (gitignored) inside templates/co-design/playground/ until manual
//           cleanup (2026-09-24). TODO(promotion): Warn -> Fail after one soak
//           period if recurrence is observed.
// v2.39.0: VERSION_MANIFEST reconciliation gate
//           (spec: docs/designs/2026-09-16-registry-version-parity-hardening-design.md,
//           T-20260915-004 / finding M7) — when scripts/generate-version-manifest.ts
//           exists, spawn it with --check: the committed docs/VERSION_MANIFEST.md
//           must match a fresh in-memory regeneration (timestamp line normalized,
//           so the comparison is deterministic). Auto-activating, mirroring the
//           skill-graph drift gate (ADR-0060); the collector self-skips (exit 0)
//           in contexts that carry no committed manifest, mirroring the ADR-0073
//           Amendment 1 pattern. docs/VERSION_MANIFEST.md was previously generated
//           with no reconciliation gate, so a stale projection audited green.
// v2.38.1: S-03 (.githooks parity) suppression note updated — the gap is now
//          covered by lifecycle-sync-audit Check G (v1.12.0: .githooks vs
//          templates/common/.githooks, CRLF-normalized byte parity), which
//          runs in every full audit. No behavior change in audit.ts itself.
// v2.38.0: Model registry gate (spec: docs/designs/2026-09-15-agent-metadata-drift-check-design.md) —
//           when scripts/validate-model-registry.ts exists, spawn it: agents/*.md
//           frontmatter model comments AND the tier→model mapping prose
//           (AGENTS.md §3.6 / CLAUDE.md / GEMINI.md / CODEX.md) must match
//           docs/workspace-schema.json `models`. validate-model-registry was
//           previously manual-only, so a tier/model rename could leave comments
//           and prose behind undetected (the non-atomic-update class that hid
//           the 2026-09 PM tier drift).
// v2.37.0: L0 Leakage check exemption is now occurrence-scoped (T-20260912-006) — an
//           intentional-duplicate marker exempts only the line carrying it, not the
//           whole file, so a real CONSTITUTION reference can no longer hide in a file
//           that also carries a marker (found masking the templates/common
//           docs/context.md version footer leak). Scan moved to shared
//           helpers/l0-ref-policy.ts (findL0LeakLines) alongside new-project.ts's
//           sanitizer; Fail lines now carry :<lineNo>.
// v2.36.1 (merged from PR #904): variant audit hook priority comparison
//           normalizes path separators (path.join backslash vs JSON forward
//           slash) — a same-path mismatch on Windows is a false positive, not
//           a regression.
// v2.33.0: Validator-hardening batch (T-20260910-013/016/017/026). New standing
//           regression check checkVariantAuditHookRegression() — every variant.json
//           that declares an audit-variant hook (script_manifest) must resolve to a
//           real file in its template mirror, must be the path audit.ts §27's
//           candidate simulation would select, and must load (bun build module-graph
//           smoke, no side effects) — the co-safety "dead variant audit hook" class
//           can no longer silently no-op. New checkAgentsMdSkillTable() — every
//           `skills/<name>/` backtick path in AGENTS.md resolves, and the
//           VERSION_MANIFEST.md Skills registry (AGENTS.md §6's declared complete
//           registry) covers exactly the skills/ directory. Schema validation now
//           also covers the workspace's own agents/ and skills/ frontmatter
//           (CONSTITUTION §11.4 previously only exercised templates/co-*), skipping
//           `_`-prefixed agent partials. hasSkillMdRecursive() skips symlinks so a
//           cyclic link cannot send the walker into unbounded recursion.
// v2.32.0: Adds skipped-file counting for scan walkers and warns on live context placeholders.
// v2.31.0: Stray-artifact check fails loud (T-20260909-006/021) — a missing
//           docs/workspace-schema.json or a schema without a valid rootAllowlist
//           ({files: [], dirs: []}) now FAILs the audit instead of silently scanning
//           with an empty allowlist (which flagged every tracked root item as stray)
//           or warn-skipping the check entirely.
// v2.30.0: Auto-activating skill-graph drift gate (ADR-0060) — when
//           scripts/verify-skill-graph.ts exists in the audited context, the audit
//           spawns it and FAILs on drift between the committed docs/skill-graph.json
//           projection and the agents/skills/procedures SSOTs. Any project that has
//           the graph feature therefore gets the gate enforced on every audit without
//           per-project wiring; contexts that also wire it into their variant audit
//           simply run the check twice (harmless).
// v2.28.0: nul-redirect lint no longer scans .bat/.cmd — cmd.exe `>nul` targets the NUL device and
//           is the idiomatic, safe Windows batch redirect; the literal-file hazard is POSIX-only.
// v2.26.0: New checkProjectDocMarkerDrift() (WARN-only, local-only) — detects when a
//           Projects/co-*/CLAUDE.md or GEMINI.md has fewer COMMON-CLAUDE/COMMON-GEMINI managed
//           blocks than templates/common/{CLAUDE,GEMINI}.md, meaning upgrade-project.ts has lost
//           its merge point for that file (happened to co-price/co-abap in 2026-08 when both
//           files were hand-rewritten without preserving the marker comments).
// v2.25.1: (previous)
// v2.25.0: Variant-scanning checks now skip untracked templates/co-* directories so
//           WIP template scaffolds on disk do not block commits. Tracked variant set
//           is computed once via git ls-files at module load.
// v2.21.1: fix(lint+types): stripComment now strips trailing \r before matching — under
//           core.autocrlf checkouts the $ anchors never matched, so the > nul lint flagged
//           its own prose comments (ported from co-abap 2.21.2); validators import switched
//           to a non-literal specifier so variant checkouts type-check (L0-only module)
// v2.15.0: New checkStalePromotedContent() — WARN-only check flagging docs/<variant>.context.md
//   sections that duplicate a same-heading section already present in the common
//   templates/common/docs/context.md. checkVariantContextCommonization() only ever compared
//   variants against EACH OTHER, so a section promoted into the common file (ADR-0050 Part 3)
//   but left behind in one or more variant files went undetected once fewer than 2 variants
//   still carried it — exactly the gap that let co-abap/co-architect/co-consult/co-game's
//   "Git / PR Workflow" duplicates linger unnoticed after the promotion PR (ai-workspace-standards
//   #578/#579) until a manual follow-up review caught them.
// v2.14.1: checkVariantContextCommonization()'s section-parsing extracted to
//   helpers/context-sections.ts (shared with the new promote-context-section.ts) —
//   behavior-preserving refactor, no output change.
// v2.14.0: New checkVariantContextCommonization() — WARN-only cross-variant check flagging
//   docs/<variant>.context.md sections that duplicate the same-heading section in another
//   variant's context.md by >50% overlap (ADR-0050 Part 3, mirrors checkVariantScriptDrift()).
// v2.13.3: docs/context.md missing now FAILs (not just Warns) for L2/L3 projects —
//   previously any project without it was silently assumed to be the workspace root,
//   letting create-l3-scaffold.ts's missing-context.md defect pass audit undetected.
// v2.13.1: Homoglyph check (3.7) now skips docs/adr/ and docs/designs/ — these
//   legitimately use Greek letters as math notation, not homoglyph-attack candidates.
import { $ } from "bun";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import * as crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { parsePmMd, extractVariantOverrides } from "./helpers/pm-md-parser.ts";
import { canonicalOrderViolation } from "./spec-register.ts";
import { findStaleUnadjudicatedSpecs, findUnregisteredDesigns } from "./lib/spec-record-gates.ts";
import { AGENT_LAYER1_SECTIONS } from "./helpers/golden-reference-loader.ts";
import { composeResolvedAgentContent } from "./helpers/resolve-pm-stub.ts";
import { sourceShellInjectionPatterns, isSourceCommentLine } from "./helpers/security-validator.ts";
import { collectTemplateAuditHooks } from "./helpers/audit-hook-sweep.ts";
import { VARIANT_DELIVERY } from "./lib/variant-delivery.ts";
import { splitIntoSections, getContentLines, stripMarkerZones } from "./helpers/context-sections.ts";
import { findL0LeakLines } from "./helpers/l0-ref-policy.ts";
import { findContextHistoryFindings } from "./helpers/context-current-state.ts";
import {
  CANONICAL_QA_ITERATION_LIMIT,
  REQUIRED_CONTEXT_COMMON_AGENTS,
  findMissingCommonAgentContextRows,
  findQaIterationLimitFindings,
  isTransientTestFixture,
  newProjectVariantJsonRetentionIssues,
} from "./helpers/scaffold-markers.ts";
import { classifySpecHeader } from "./helpers/spec-header-consistency.ts";
import * as url from "node:url";
import { safeFetch } from "./lib/ssrf.ts";
import { listFleetProjects } from "./lib/fleet.ts";
import { resolveExtendsTarget } from "./lib/extends-resolution.ts";
// v2.70.0 (T-20261118-002): the L0↔L1 mirror parity early signal reuses qa-gate's
// exported pure collector — audit-time and qa-gate-time verdicts share one
// implementation and can never disagree. qa-gate.ts is itself mirrored to L1
// alongside audit.ts, so this import survives delivery in both layers.
import { collectMirrorParityFailures } from "./qa-gate.ts";
import { assessSnapshotFreshness, snapshotFreshnessGateApplies } from "./lib/snapshot-freshness.ts";
import { findCwdRootAssignments, isContractTestPath } from "./lib/hermetic-test-roots.ts";
import {
  detectEncoding,
  detectAuditHomoglyphs,
  detectZeroWidthChars,
  readUTF8File,
  scanMarkdownBomFiles,
} from "./lib/encoding-utils.ts";
import { variantContextPlacement } from "./helpers/variant-context.ts";
import {
  resolveDesignLintRoots,
  validateDesignLintOverride,
  type DesignLintOverride,
} from "./helpers/design-lint-roots.ts";
import { PLATFORM_SKILL_BASES } from "./lib/platforms.ts";
import {
  loadHubTopology,
  validateHubTopologyShape,
  checkConsumerMinimumVersions,
  loadConsumingVariants,
} from "./helpers/hub-topology.ts";

const _TRACKED_CO_VARIANTS: Set<string> | null = (() => {
  try {
    const out = execFileSync("git", ["ls-files", "--cached", "--", "templates/"], { encoding: "utf-8" }).trim();
    const dirs = new Set<string>();
    if (!out) return dirs;
    for (const line of out.split("\n")) {
      const m = line.match(/^templates\/(co-[^/]+)\//);
      if (m) dirs.add(m[1]);
    }
    return dirs;
  } catch {
    return null;
  }
})();

function isCoVariantTracked(name: string): boolean {
  if (!_TRACKED_CO_VARIANTS) return true;
  return _TRACKED_CO_VARIANTS.has(name);
}

// Check for --lifecycle-only flag
const LIFECYCLE_ONLY = process.argv.includes("--lifecycle-only");
const SKIP_MEMORY = process.argv.includes("--skip-memory");
const SPEC_CHECK = process.argv.includes("--spec-check");
const GOVERNANCE_CHECK = process.argv.includes("--governance-check");

// ADR-0055 Stage 2: spec-relevance exemption escape hatch (--spec-exempt=E3[,E5] or SYNC_SPEC_EXEMPT env).
// Valid codes map 1:1 to the docs/governance/agents/execution-plan-templates.md §5.1.1 Design Gate exemption categories.
const SPEC_EXEMPT_CATEGORIES: Record<string, string> = {
  E1: "memory-log",
  E2: "changelog",
  E3: "hotfix-typo",
  E4: "pure-readme",
  E5: "sync-only",
};
const specExemptArg = process.argv.find((a) => a.startsWith("--spec-exempt="));
const SPEC_EXEMPT_RAW = specExemptArg
  ? specExemptArg.slice("--spec-exempt=".length)
  : (process.env.SYNC_SPEC_EXEMPT ?? "");
const SPEC_EXEMPT_CODES = SPEC_EXEMPT_RAW.split(/[,\s]+/)
  .map((c) => c.trim())
  .filter(Boolean);

// Project context path (used in multiple checks)
const projectCtxPath = path.join("docs", "context.md");

// Color helpers
const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const CYAN = "\x1b[36m";
const RESET = "\x1b[0m";

let errors = 0;
let skippedChecks = 0;
let skippedFileCount = 0;
const skippedFileSamples: string[] = [];
function recordSkippedFile(filePath: string, reason: string) {
  skippedFileCount++;
  if (skippedFileSamples.length < 10) skippedFileSamples.push(`${filePath} (${reason})`);
}

function Pass(msg: string) {
  console.log(`${GREEN}[PASS] ${msg}${RESET}`);
}
function Fail(msg: string) {
  console.error(`${RED}[FAIL] ${msg}${RESET}`);
  errors++;
}
function Warn(msg: string) {
  console.log(`${YELLOW}[WARN] ${msg}${RESET}`);
}
// U-20261006-004: a gate that determines it does not apply in this context is
// SKIPPED, not PASSED — the verdict is counted separately so the summary can
// distinguish "all gates ran and passed" from "some gates did not run".
// DEC-20261106-03: informational result — printed, never a WARN annotation.
function Info(msg: string) {
  console.log(`${CYAN}[INFO] ${msg}${RESET}`);
}
function Skip(msg: string) {
  console.log(`${CYAN}[SKIP] ${msg}${RESET}`);
  skippedChecks++;
}

console.log(`${CYAN}=== audit.ts - workspace standards check ===${RESET}`);
if (LIFECYCLE_ONLY) {
  console.log(`${CYAN}Running lifecycle-only checks (fast pre-commit mode)${RESET}\n`);
}

// 1. CHANGELOG.md must exist
if (fs.existsSync("CHANGELOG.md")) {
  Pass("CHANGELOG.md exists");
} else {
  Fail("CHANGELOG.md missing");
}

// 2. CONSTITUTION.md must be accessible (workspace root / L1 template context only —
//    L2 variant templates and L3 projects intentionally omit CONSTITUTION.md and use
//    docs/context.md instead; variant.json, when present, also marks a generated project copy)
// isWorkspaceRoot is reused below (§6-8) to tell "we ARE the workspace root" apart from
// "we're a scaffolded project that's simply missing its docs/context.md" — the two cases
// look identical if you only check for docs/context.md's absence.
const isWorkspaceRoot =
  fs.existsSync("CONSTITUTION.md") || fs.existsSync("../CONSTITUTION.md") || fs.existsSync("../../CONSTITUTION.md");
if (isWorkspaceRoot) {
  Pass("CONSTITUTION.md accessible");
} else if (fs.existsSync("docs/context.md") || fs.existsSync("variant.json")) {
  Pass("CONSTITUTION.md check skipped (L2/L3 project — uses docs/context.md)");
} else {
  Fail("CONSTITUTION.md not found (expected at ./, ../, or ../../)");
}

// 2.5. Constitution section files must exist and be non-empty (workspace root only)
if (fs.existsSync("CONSTITUTION.md") && fs.existsSync("docs/constitution")) {
  const content = readUTF8File("CONSTITUTION.md");
  const regex = /docs\/constitution\/([\w.-]+\.md)/g;
  let match: RegExpExecArray | null = regex.exec(content);
  while (match !== null) {
    const ref = match[1];
    const filePath = path.join("docs", "constitution", ref);
    if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
      Pass(`constitution section: ${ref}`);
    } else {
      Fail(`constitution section missing or empty: ${filePath}`);
    }
    match = regex.exec(content);
  }
}

// 2.6. Web URL link validation
if (!LIFECYCLE_ONLY) {
  // Collect all files to scan for web URLs
  const urlCheckFiles: string[] = [];
  if (fs.existsSync("AGENTS.md")) urlCheckFiles.push("AGENTS.md");
  const ctxPath = path.join("templates", "common", "docs", "context.md");
  if (fs.existsSync(ctxPath)) urlCheckFiles.push(ctxPath);

  // Add variant AGENTS.md files (templates/co-*/AGENTS.md)
  const templateDir = path.join("templates");
  if (fs.existsSync(templateDir)) {
    for (const entry of fs.readdirSync(templateDir, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith("co-")) {
        const variantAgents = path.join(templateDir, entry.name, "AGENTS.md");
        if (fs.existsSync(variantAgents)) urlCheckFiles.push(variantAgents);
      }
    }
  }

  // Add constitution docs (docs/constitution/*.md)
  const constitutionDir = path.join("docs", "constitution");
  if (fs.existsSync(constitutionDir)) {
    for (const entry of fs.readdirSync(constitutionDir, { withFileTypes: true })) {
      if (!entry.isDirectory() && entry.name.endsWith(".md")) {
        urlCheckFiles.push(path.join(constitutionDir, entry.name));
      }
    }
  }

  if (urlCheckFiles.length > 0) {
    let linkErrors = 0;
    const urlRegex =
      /https:\/\/raw\.githubusercontent\.com\/5throck\/ai-workspace-standards\/main\/CONSTITUTION\.md#[\w-]+/g;

    for (const filePath of urlCheckFiles) {
      const content = readUTF8File(filePath);
      let match: RegExpExecArray | null = urlRegex.exec(content);
      while (match !== null) {
        const url = match[0];
        try {
          // Route through the repo's SSRF guard (safeFetch) — a bare
          // fetch() here bypassed the validateUrl/pinned-DNS protection
          // used by every other outbound fetch in the workspace.
          const response = await safeFetch(url, { signal: AbortSignal.timeout(5000) });
          if (!response.ok) throw new Error("Bad status");
        } catch {
          linkErrors++;
          errors++;
          console.log(`${RED}FAIL${RESET} Dead link detected in ${filePath}: ${url}`);
        }
        match = urlRegex.exec(content);
      }
      urlRegex.lastIndex = 0;
    }

    if (linkErrors === 0) {
      Pass("Web URL validation: all external links resolve");
    }
  }
}

// 3. CHANGELOG.md must have [Unreleased] section
if (fs.existsSync("CHANGELOG.md")) {
  const cl = readUTF8File("CHANGELOG.md");
  if (cl.includes("[Unreleased]")) {
    Pass("CHANGELOG.md has [Unreleased] section");
  } else {
    Fail("CHANGELOG.md is missing '[Unreleased]' section");
  }
}

// 3.2. Decision records soft-check (ADR-0061): fires only when docs/decisions/
// exists — adoption is per-project opt-in, never a day-one gate. Validates the
// DEC frontmatter shape (required keys + status vocabulary) and warns, never
// fails, so malformed prose cannot block a pipeline; it just becomes visible.
if (fs.existsSync("docs/decisions") && fs.statSync("docs/decisions").isDirectory()) {
  const decFiles = fs
    .readdirSync("docs/decisions")
    .filter((f) => /^DEC-\d{8}-\d{2}\.md$/.test(f))
    .sort();
  if (decFiles.length === 0) {
    Warn("Decision records: docs/decisions/ exists but holds no DEC-YYYYMMDD-NN.md files");
  } else {
    let decWarns = 0;
    const REQUIRED_DEC_FIELDS = ["id", "date", "agent", "decision", "alternatives", "status"];
    for (const f of decFiles) {
      const relPath = "docs/decisions/" + f;
      const raw = readUTF8File(relPath);
      const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
      if (!fmMatch) {
        Warn(`Decision record ${f}: no frontmatter block`);
        decWarns++;
        continue;
      }
      // Deliberately regex-based, not yaml.load: audit.ts runs in L2/L3
      // projects where js-yaml may not be installed, and every REQUIRED
      // DEC field is a plain scalar line.
      const fmText = fmMatch[1];
      const scalar = (field: string): string | undefined => {
        const m = new RegExp(`^${field}:\\s*(.*)$`, "m").exec(fmText);
        const v = m ? m[1].trim() : undefined;
        return v && v !== "" && v !== "<...>" ? v : undefined;
      };
      const fm: Record<string, string | undefined> = {};
      for (const field of REQUIRED_DEC_FIELDS) fm[field] = scalar(field);
      for (const field of REQUIRED_DEC_FIELDS) {
        if (fm[field] === undefined) {
          Warn(`Decision record ${f}: missing required field '${field}'`);
          decWarns++;
        }
      }
      if (fm["id"] !== undefined && fm["id"] !== f.replace(/\.md$/, "")) {
        Warn(`Decision record ${f}: frontmatter id does not match filename`);
        decWarns++;
      }
      const status = fm["status"] ?? "";
      if (status && !["proposed", "accepted", "superseded"].includes(status)) {
        Warn(`Decision record ${f}: status '${status}' outside proposed|accepted|superseded`);
        decWarns++;
      }
    }
    if (decWarns === 0) {
      Pass(`Decision records: ${decFiles.length} file(s), frontmatter shape valid`);
    }
  }
}

// 3.5. UTF-8 BOM check for Markdown files
if (!LIFECYCLE_ONLY) {
  let searchDirs = ["."];
  let rootMdScan = false;
  if (!fs.existsSync(projectCtxPath) && fs.existsSync("templates")) {
    // Zero-width/homoglyph scan dirs gain the .agents and .codex platform trees
    // too — whole-tree by design: .codex/prompts/*.md is as much an injection
    // surface as a skill mirror (spec 2026-09-25-verifier-platform-expansion-design
    // site 2c; .json/.toml files are outside the Markdown/YAML scan filter).
    searchDirs = ["agents", "docs", "memory", "scripts", "skills", "templates", ".claude", ".agents", ".codex"];
    rootMdScan = true;
  }
  // Census extracted to lib/encoding-utils.ts v1.4.0 (spec
  // 2026-11-17-audit-external-scan-fix): unit-testable, skips gitignored
  // external-dependency install trees (D5 — external/<id> is never workspace
  // content), and counts each BOM file exactly once — Fail() is the sole
  // increment; the old `errors += bomErrors` epilogue double-counted.
  const { bomFiles, skipped: bomSkipped } = scanMarkdownBomFiles({ searchDirs, rootMdScan });
  for (const s of bomSkipped) recordSkippedFile(s.path, s.reason);
  for (const file of bomFiles) {
    Fail(`UTF-8 BOM found in ${file} - files must be UTF-8 without BOM`);
  }
  if (bomFiles.length === 0) {
    Pass("UTF-8 BOM check: all markdown files are clean");
  }

  function walkDir(dir: string, callback: (fPath: string) => void, depth = 0) {
    // Symlink + depth guards (T-20260910-026): statSync FOLLOWS symlinks, so a
    // cyclic directory link (dir → ancestor) recursed without bound. lstatSync
    // reports the link itself — symlinks are never followed; depth is capped as
    // defense-in-depth against deep generated trees.
    if (depth > 64) return;
    if (!fs.existsSync(dir)) return;
    const SKIP_DIRS = new Set(["node_modules", ".git", ".bun", ".temp"]);
    for (const f of fs.readdirSync(dir)) {
      if (SKIP_DIRS.has(f)) continue;
      const dirPath = path.join(dir, f);
      if (!fs.existsSync(dirPath)) continue;
      try {
        const st = fs.lstatSync(dirPath);
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) {
          walkDir(dirPath, callback, depth + 1);
        } else {
          callback(dirPath);
        }
      } catch (e: any) {
        recordSkippedFile(dirPath, e?.code || e?.message || "stat/read error");
      }
    }
  }

  // 3.6. CRLF line ending check for source files
  if (!LIFECYCLE_ONLY) {
    let crlfFound = 0;
    const CRLF_DIRS = ["agents", "docs", "memory", "scripts", "skills", "tests"];
    const CRLF_EXTENSIONS = new Set([".md", ".ts", ".tsx", ".js", ".jsx", ".json", ".yaml", ".yml"]);
    const CRLF_SKIP_PREFIXES = ["node_modules/", ".git/", "templates/", "memory/archive/"];

    for (const dir of CRLF_DIRS) {
      if (!fs.existsSync(dir)) continue;
      const stat = fs.statSync(dir);
      if (!stat.isDirectory()) continue;

      walkDir(dir, (filePath) => {
        const ext = path.extname(filePath);
        if (!CRLF_EXTENSIONS.has(ext)) return;

        const normalizedPath = filePath.replace(/\\/g, "/");
        if (CRLF_SKIP_PREFIXES.some((p) => normalizedPath.includes(p))) return;

        try {
          const detection = detectEncoding(filePath);
          if (detection.lineEndings === "crlf" || detection.lineEndings === "mixed") {
            // WARN during initial rollout — workspace has widespread CRLF on Windows.
            // Upgrade to FAIL after bulk normalization is complete.
            Warn(`CRLF/Mixed line endings in ${filePath} — use LF only`);
            crlfFound++;
          }
        } catch {
          /* skip unreadable files */
        }
      });
    }

    if (crlfFound === 0) {
      Pass("CRLF line ending check: all source files use LF");
    }
  }

  // 3.7. Homoglyph detection for source files
  if (!LIFECYCLE_ONLY) {
    let homoglyphErrors = 0;
    const HOMOGLYPH_DIRS = ["agents", "docs", "memory", "scripts", "skills", "tests"];
    const HOMOGLYPH_EXTENSIONS = new Set([".md", ".ts", ".tsx", ".js", ".jsx"]);
    // docs/adr/ and docs/designs/ legitimately use Greek letters (sigma, theta,
    // gamma, etc.) as mathematical notation in architecture/algorithm documentation
    // — not homoglyph-attack candidates. Excluded rather than flagged per-occurrence.
    const HOMOGLYPH_SKIP_PREFIXES = [
      "node_modules/",
      ".git/",
      "templates/",
      "memory/archive/",
      "docs/adr/",
      "docs/designs/",
    ];

    for (const dir of HOMOGLYPH_DIRS) {
      if (!fs.existsSync(dir)) continue;
      const stat = fs.statSync(dir);
      if (!stat.isDirectory()) continue;

      walkDir(dir, (filePath) => {
        const ext = path.extname(filePath);
        if (!HOMOGLYPH_EXTENSIONS.has(ext)) return;

        const normalizedPath = filePath.replace(/\\/g, "/");
        if (HOMOGLYPH_SKIP_PREFIXES.some((p) => normalizedPath.includes(p))) return;

        try {
          const content = readUTF8File(filePath);
          const matches = detectAuditHomoglyphs(content, normalizedPath);
          if (matches.length > 0) {
            // Report first 5 matches per file to avoid spam
            const shown = matches.slice(0, 5);
            for (const m of shown) {
              Fail(`Homoglyph (${m.range}) in ${filePath}:${m.line}:${m.column} — '${m.char}' (${m.codePoint})`);
            }
            if (matches.length > 5) {
              Fail(`... and ${matches.length - 5} more homoglyph(s) in ${filePath}`);
            }
            // Gate counter only (Pass iff every file was clean) — Fail() is the
            // sole increment for the error summary (v2.69.0 double-count sweep);
            // the overflow line above is one Fail() call, not N.
            homoglyphErrors++;
          }
        } catch {
          /* skip unreadable files */
        }
      });
    }

    if (homoglyphErrors === 0) {
      Pass("Homoglyph check: no confusable Unicode characters found");
    }
  }

  // 3.8. Zero-width character detection
  if (!LIFECYCLE_ONLY) {
    let zwErrors = 0;
    const ZW_DIRS = ["agents", "docs", "memory", "scripts", "skills", "tests"];
    const ZW_EXTENSIONS = new Set([".md", ".ts", ".tsx", ".js", ".jsx", ".json", ".yaml", ".yml"]);
    const ZW_SKIP_PREFIXES = ["node_modules/", ".git/", "templates/", "memory/archive/"];

    for (const dir of ZW_DIRS) {
      if (!fs.existsSync(dir)) continue;
      const stat = fs.statSync(dir);
      if (!stat.isDirectory()) continue;

      walkDir(dir, (filePath) => {
        const ext = path.extname(filePath);
        if (!ZW_EXTENSIONS.has(ext)) return;

        const normalizedPath = filePath.replace(/\\/g, "/");
        if (ZW_SKIP_PREFIXES.some((p) => normalizedPath.includes(p))) return;

        try {
          const content = readUTF8File(filePath);
          const matches = detectZeroWidthChars(content);
          // U+FEFF (BOM) and U+2060 (word joiner) have legitimate uses in
          // source code (BOM-stripping regexes, code-fence escapes).
          // Report as WARN, not FAIL. All other zero-width chars are FAIL.
          const BENIGN_CODEPOINTS = new Set(["U+FEFF", "U+2060"]);
          if (matches.length > 0) {
            const shown = matches.slice(0, 5);
            for (const m of shown) {
              if (BENIGN_CODEPOINTS.has(m.codePoint)) {
                Warn(`Zero-width char in ${filePath}:${m.line}:${m.column} — ${m.description} (${m.codePoint})`);
              } else {
                Fail(`Zero-width char in ${filePath}:${m.line}:${m.column} — ${m.description} (${m.codePoint})`);
                zwErrors++;
              }
            }
            if (matches.length > 5) {
              Fail(`... and ${matches.length - 5} more zero-width char(s) in ${filePath}`);
              zwErrors++;
            }
          }
        } catch {
          /* skip unreadable files */
        }
      });
    }

    if (zwErrors === 0) {
      Pass("Zero-width character check: no invisible Unicode characters found");
    }
    // Fail() is the sole increment for the error summary (v2.69.0 double-count
    // sweep); zwErrors stays a Pass-gate counter only.
  }
}

// 4. AGENTS.md must exist
if (fs.existsSync("AGENTS.md")) {
  Pass("AGENTS.md exists");
} else {
  Fail("AGENTS.md missing (required for agent-first projects)");
}

// 5. At least one agent file must exist in agents/
if (fs.existsSync("agents") && fs.readdirSync("agents").some((f) => f.endsWith(".md"))) {
  Pass("agents/ has agent files");
} else {
  Fail("agents/ is empty or missing - create at least agents/pm.md");
}

// 6-8. Project-level checks
if (!LIFECYCLE_ONLY) {
  if (fs.existsSync(projectCtxPath)) {
    const ctx = readUTF8File(projectCtxPath);
    if (/^## Coding Guidelines/m.test(ctx)) {
      Pass("docs/context.md has ## Coding Guidelines");
    } else {
      Fail("docs/context.md is missing '## Coding Guidelines' section");
    }

    if (fs.existsSync(".env.sample")) {
      Pass(".env.sample exists");
    } else {
      Warn(".env.sample not found - add one if this project uses environment variables");
    }

    // S-02: .sh/.ps1 parity check removed (dead code after ADR-0036 TypeScript migration)

    // S-03: .githooks parity check — superseded by lifecycle-sync-audit Check G
    // (.githooks vs templates/common/.githooks, CRLF-normalized byte parity),
    // running in every full audit since lifecycle-sync-audit v1.12.0 (2026-09-15).

    // Check: no non-standard .md files at project root (file organization policy)
    const STANDARD_ROOT_MD = new Set([
      "README.md",
      "README_ko.md",
      "CHANGELOG.md",
      "AGENTS.md",
      "SECURITY.md",
      "CONSTITUTION.md",
      "CLAUDE.md",
      "GEMINI.md",
      "CODEX.md",
      "HERMES.md",
      "PROMOTION_CHECKLIST.md",
      "_ORIGIN.md",
      "_COMMON_VERSION.md",
    ]);
    const rootMdFiles = fs.readdirSync(".").filter((f) => f.endsWith(".md") && !STANDARD_ROOT_MD.has(f));
    if (rootMdFiles.length > 0) {
      Fail(
        `Non-standard .md files found at project root: ${rootMdFiles.join(", ")} — move to docs/ or memory/ per File Organization Policy`,
      );
    } else {
      Pass("Project root: no non-standard .md files (File Organization Policy compliant)");
    }

    // Check: live context files should not retain scaffold placeholders
    {
      const files: string[] = [];
      if (fs.existsSync(projectCtxPath)) files.push(projectCtxPath);
      if (fs.existsSync("docs")) {
        for (const f of fs.readdirSync("docs")) {
          if (f.endsWith(".context.md")) files.push(path.join("docs", f));
        }
      }
      // R8 (2026-09-24-scaffold-identity-overview-design): the project-owned
      // identity seed joins the scan scope — same regex family, WARN-only.
      if (fs.existsSync(path.join("docs", "project.md"))) files.push(path.join("docs", "project.md"));
      const placeholderRe = /\[(Project Name|One-sentence description[^\]]*|TODO|TBD)\]|<variant-name>|<project-name>/i;
      const hits: string[] = [];
      for (const file of files) {
        try {
          const content = readUTF8File(file);
          if (placeholderRe.test(content)) hits.push(file);
        } catch (e: any) {
          recordSkippedFile(file, e?.code || e?.message || "read error");
        }
      }
      // R7 (2026-09-24-scaffold-hygiene-bundle-design): the WARN names the
      // remediation, not just the files. One generic message serves all
      // scanned files (docs/context.md, docs/*.context.md, docs/project.md);
      // severity stays WARN — the nag is designed (D6).
      if (hits.length > 0)
        Warn(
          `Live context placeholder check: ${hits.length} file(s) still contain scaffold placeholders: ${hits.join(", ")} — fill the placeholder fields (project name, one-sentence description, TODO/TBD items) in the listed file(s), or re-scaffold with --description "<one sentence>" --type web|cli|api|mcp to pre-fill docs/project.md`,
        );
      else Pass("Live context placeholder check: no unfilled scaffold placeholders found");
    }

    // Check: docs/research/*.md files should have a ## References section (Research Standards)
    const researchDir = path.join("docs", "research");
    if (fs.existsSync(researchDir)) {
      const researchFiles = fs.readdirSync(researchDir).filter((f) => f.endsWith(".md"));
      const missingRefs = researchFiles.filter((f) => {
        const content = readUTF8File(path.join(researchDir, f));
        return !content.includes("## References") && !content.includes("## Sources");
      });
      if (missingRefs.length > 0) {
        Warn(
          `Research files missing ## References section: ${missingRefs.join(", ")} — add citations per Research Standards policy`,
        );
      } else if (researchFiles.length > 0) {
        Pass("docs/research/: all research files have ## References section");
      }
    }
  } else if (isWorkspaceRoot) {
    Info("docs/context.md not found - workspace root: project-level checks not applicable");
  } else {
    Fail(
      "docs/context.md missing — every scaffolded L2/L3 project must carry an immutable docs/context.md (SSOT: templates/common/docs/context.md). This usually means the project was created before create-l3-scaffold.ts copied this file (fixed in v1.10.1) — copy templates/common/docs/context.md into docs/context.md to repair it.",
    );
  }
}

// S-04: Script modification parity check based on SCRIPTS.md
if (!LIFECYCLE_ONLY && fs.existsSync(path.join("scripts", "SCRIPTS.md"))) {
  const statusOutput = (await $`git status --porcelain scripts/`.quiet().nothrow()).text();
  const modifiedScripts = new Set<string>();
  for (const line of statusOutput.split("\n")) {
    if (line.length < 4) continue;
    const fileStr = line.substring(3);
    const files = fileStr.split(" -> ");
    const filePath = files[files.length - 1].trim().replace(/^"|"$/g, "");
    if (filePath.startsWith("scripts/")) {
      modifiedScripts.add(filePath.substring(8));
    }
  }

  if (modifiedScripts.size > 0) {
    const scriptsMd = readUTF8File(path.join("scripts", "SCRIPTS.md"));
    const registryLines = scriptsMd.split("\n").filter((l) => l.startsWith("| `"));

    let pairErrors = 0;
    for (const line of registryLines) {
      const parts = line.split("|").map((p) => p.trim());
      if (parts.length >= 9) {
        const scriptName = parts[1].replace(/`/g, "");
        const pairField = parts[8];

        if (modifiedScripts.has(scriptName) && pairField.startsWith("pair: ")) {
          const pairName = pairField.substring(6).trim();
          if (!modifiedScripts.has(pairName)) {
            Fail(`script modification parity: ${scriptName} is modified but its pair ${pairName} is not`);
            pairErrors++;
          }
        }
      }
    }
    if (pairErrors === 0) {
      Pass("script modification parity: all paired scripts are modified together");
    }
  }
}

// Skills registry cross-check (nested-layout aware: variants like co-safety group
// skills under category directories — daily/, domains/<axis>/<domain>/, … — that
// carry no SKILL.md themselves. A directory with no direct SKILL.md whose subtree
// contains one is a category directory, not a broken skill.)
function hasSkillMdRecursive(dir: string): boolean {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    if (fs.existsSync(path.join(dir, e.name, "SKILL.md"))) return true;
    if (hasSkillMdRecursive(path.join(dir, e.name))) return true;
  }
  return false;
}
// skill-exists sweep covers all five bases (skills/ SSOT + the four platform
// mirrors) via the SSOT constant — spec
// 2026-09-25-verifier-platform-expansion-design site 2a.
for (const skillsDir of PLATFORM_SKILL_BASES) {
  if (fs.existsSync(skillsDir)) {
    for (const dir of fs.readdirSync(skillsDir)) {
      const fullDir = path.join(skillsDir, dir);
      if (fs.statSync(fullDir).isDirectory()) {
        const skillMd = path.join(fullDir, "SKILL.md");
        if (fs.existsSync(skillMd)) {
          Pass(`skill exists: ${skillMd}`);
        } else if (dir === "_meta" || hasSkillMdRecursive(fullDir)) {
          Pass(`skill category/metadata directory: ${fullDir}${path.sep}`);
        } else {
          Fail(`skill directory missing SKILL.md: ${fullDir}${path.sep}`);
        }
      }
    }
  }
}

// Lifecycle Audits
const hasBun = (await $`bun --version`.quiet().nothrow()).exitCode === 0;
if (hasBun) {
  if (fs.existsSync(path.join("scripts", "agent-lifecycle-audit.ts"))) {
    const out = await $`bun ${path.join("scripts", "agent-lifecycle-audit.ts")} --json`.quiet().nothrow();
    if (/"errors":\s*\[\]/.test(out.text())) {
      Pass("Agent audit: all agents healthy");
    } else {
      Fail("Agent audit detected issues (run 'bun scripts/agent-lifecycle-audit.ts' to see details)");
    }
  }
  if (fs.existsSync(path.join("scripts", "skill-lifecycle-audit.ts"))) {
    const out = await $`bun ${path.join("scripts", "skill-lifecycle-audit.ts")} --json`.quiet().nothrow();
    if (/"errors":\s*\[\]/.test(out.text())) {
      Pass("Skill audit: all skills healthy");
    } else {
      Fail("Skill audit detected issues (run 'bun scripts/skill-lifecycle-audit.ts' to see details)");
    }
  }
  // Variant registry validators (scripts/validators/ — the framework CONSTITUTION.md §6.6
  // documents as audit-enforced). This wiring is L0-only: `scripts/validators/` is a layer-L0
  // directory and is not propagated to templates/common/scripts/, so the existsSync guard
  // makes the L1 copy of this file skip the check rather than crash.
  // First wired 2026-08-21 — before that the framework was imported by nothing (dead code),
  // which is how `phase: active`/`beta` drift and 6 unparseable SKILL.md frontmatters went
  // unnoticed. Error-severity findings Fail the audit; warnings stay visible as WARN.
  if (fs.existsSync(path.join("scripts", "validators", "index.ts")) && fs.existsSync("templates")) {
    // Non-literal specifier: scripts/validators/ is L0-only (never propagated), and a
    // literal specifier is statically resolved by tsc in variant checkouts — TS2307 even
    // though this existsSync guard makes the import unreachable there. Resolved to a
    // file URL so runtime ESM resolution is cwd/module-independent.
    const validatorsUrl = new URL("./validators/index.ts", import.meta.url).href;
    const { runAllValidators, schemaValidator } = await import(validatorsUrl);
    let validatorErrors = 0;
    let validatorWarnings = 0;
    for (const variant of fs.readdirSync("templates").filter((d) => d.startsWith("co-") && isCoVariantTracked(d))) {
      const variantDir = path.join("templates", variant);
      const vjPath = path.join(variantDir, "variant.json");
      if (!fs.existsSync(vjPath)) continue;
      let variantJson: Record<string, unknown>;
      try {
        variantJson = JSON.parse(readUTF8File(vjPath));
      } catch {
        continue;
      }
      const agentsDir = path.join(variantDir, "agents");
      const agentFiles = fs.existsSync(agentsDir)
        ? fs.readdirSync(agentsDir).filter((f) => f.endsWith(".md") && !f.startsWith("README"))
        : [];
      const rawSkills = (variantJson as { skills?: unknown }).skills ?? [];
      const skillFiles = (rawSkills as unknown[]).map((s) =>
        typeof s === "string" ? s : ((s as { name?: string })?.name ?? ""),
      );
      const results = await runAllValidators({
        variantDir,
        variantType: (variantJson as { variant_type?: string }).variant_type ?? variant,
        variantJson: variantJson as Record<string, any>,
        agentFiles,
        skillFiles,
        policy: null,
      });
      for (const r of results) {
        if (r.skipped) continue;
        for (const issue of r.issues ?? []) {
          if (issue.severity === "error") {
            Fail(`Variant registry validation [${variant}] ${issue.category}: ${issue.message}`);
            validatorErrors++;
          } else if (issue.severity === "warning") {
            validatorWarnings++;
          }
        }
      }
    }
    if (validatorErrors === 0) {
      Pass(`Variant registry validation: all variants clean (${validatorWarnings} warning(s) surfaced)`);
    }

    // L0 workspace frontmatter schema validation (T-20260910-017). CONSTITUTION
    // §11.4 routes agent/skill/command frontmatter through schema-validator, but
    // the per-variant loop above only ever exercised templates/co-* — the
    // workspace's own agents/ and skills/ frontmatter (the 8 root agents, 38
    // workspace skills) went unvalidated. `_`-prefixed agent files are skeleton
    // partials (templates/common/agents/_COMMON.md), not agents — skip them the
    // same way README* files are skipped.
    if (fs.existsSync("agents") || fs.existsSync("skills")) {
      const l0AgentFiles = fs.existsSync("agents")
        ? fs.readdirSync("agents").filter((f) => f.endsWith(".md") && !f.startsWith("README") && !f.startsWith("_"))
        : [];
      const l0SkillFiles = fs.existsSync("skills")
        ? fs.readdirSync("skills").filter((d) => {
            const p = path.join("skills", d);
            try {
              return fs.statSync(p).isDirectory() && fs.existsSync(path.join(p, "SKILL.md"));
            } catch {
              return false;
            }
          })
        : [];
      const l0Result = await schemaValidator.validate({
        variantDir: process.cwd(),
        variantType: "workspace-root",
        variantJson: {},
        agentFiles: l0AgentFiles,
        skillFiles: l0SkillFiles,
        policy: null,
      });
      let l0Errors = 0;
      for (const issue of l0Result.issues ?? []) {
        if (issue.severity === "error") {
          Fail(`Workspace frontmatter schema [L0] ${issue.category}: ${issue.message}`);
          l0Errors++;
        } else if (issue.severity === "warning") {
          validatorWarnings++;
        }
      }
      if (l0Errors === 0) {
        Pass(`Workspace frontmatter schema: L0 agents/ + skills/ clean (${l0Result.checks} field check(s))`);
      }
    }
  }
  if (fs.existsSync(path.join("scripts", "verify-scripts.ts"))) {
    const out = await $`bun ${path.join("scripts", "verify-scripts.ts")} --verify`.quiet().nothrow();
    if (out.exitCode !== 0)
      Fail("Script registry detected issues (run 'bun scripts/verify-scripts.ts --verify' to see details)");
    else Pass("Script registry: all scripts verified");
  }
  if (fs.existsSync(path.join("scripts", "validate-skills.ts"))) {
    const out = await $`bun ${path.join("scripts", "validate-skills.ts")}`.quiet().nothrow();
    if (out.exitCode !== 0)
      Fail("Skill validation detected issues (run 'bun scripts/validate-skills.ts' to see details)");
    else Pass("Skill validation: all skills valid");
  }
  if (fs.existsSync(path.join("scripts", "validate-agents.ts"))) {
    const out = await $`bun ${path.join("scripts", "validate-agents.ts")}`.quiet().nothrow();
    if (out.exitCode !== 0)
      Fail("Agent validation detected issues (run 'bun scripts/validate-agents.ts' to see details)");
    else Pass("Agent validation: all agents valid");
  }
  if (fs.existsSync(path.join("scripts", "readme-lifecycle-audit.ts")) && fs.existsSync("templates")) {
    const out = await $`bun ${path.join("scripts", "readme-lifecycle-audit.ts")} --json`.quiet().nothrow();
    if (out.exitCode !== 0)
      Fail("README lifecycle audit detected issues (run 'bun scripts/readme-lifecycle-audit.ts' to see details)");
    else Pass("README lifecycle audit: all READMEs healthy");
  }
  // U-20261006-004: the gate fires wherever a memory target exists — the L0
  // workspace root (CONSTITUTION.md marker) or a scaffolded project's
  // memory/MEMORY.md. A context with verify-memory.ts but no memory target
  // at all is a Skip, not a silent non-event or a Pass.
  if (fs.existsSync(path.join("scripts", "verify-memory.ts")) && !SKIP_MEMORY) {
    if (fs.existsSync("CONSTITUTION.md") || fs.existsSync(path.join("memory", "MEMORY.md"))) {
      // explicitly skip any files located in memory/archive/
      const memoryFiles = fs
        .readdirSync("memory")
        .filter((f) => f.endsWith(".md") && fs.statSync(path.join("memory", f)).isFile())
        .map((f) => path.join("memory", f));

      // We do not pass explicit files to verify-memory.ts to avoid triggering its pre-commit mode (which only checks the last entry),
      // but verify-memory.ts natively only reads files in memory/ directly.
      const out = await $`bun ${path.join("scripts", "verify-memory.ts")}`.quiet().nothrow();
      if (out.exitCode !== 0)
        Warn("Memory log format issues detected (run 'bun scripts/verify-memory.ts' to see details)");
      else Pass("Memory logs: format valid");
    } else {
      Skip("Memory logs: no memory target in this context (no CONSTITUTION.md, no memory/MEMORY.md) — skipped");
    }
  } else if (SKIP_MEMORY) {
    // Skip memory check when --skip-memory flag is provided
    Skip("Memory logs: check skipped (--skip-memory flag)");
  }
  if (fs.existsSync(path.join("scripts", "lifecycle-sync-audit.ts"))) {
    const out = await $`bun ${path.join("scripts", "lifecycle-sync-audit.ts")} --json`.quiet().nothrow();
    if (out.exitCode !== 0)
      Fail("Lifecycle sync audit detected issues (run 'bun scripts/lifecycle-sync-audit.ts' to see details)");
    else Pass("Lifecycle sync audit: all artifacts in sync");
  }
  // Platform lifecycle verification (Check E/F/G/H)
  if (fs.existsSync(path.join("scripts", "verify-platform-lifecycle.ts"))) {
    const out = await $`bun ${path.join("scripts", "verify-platform-lifecycle.ts")}`.nothrow();
    if (out.exitCode !== 0)
      Fail(
        "Platform lifecycle verification failed (run 'bun scripts/verify-platform-lifecycle.ts' to see details; third-party tool skills like graft are version-exempt via docs/self-managed-surfaces.json or the built-in default in scripts/lib/self-managed-tools.ts)",
      );
  }

  // Script lifecycle verification: version headers
  if (fs.existsSync("scripts") && fs.existsSync(path.join("scripts", "SCRIPTS.md"))) {
    const versionHeaderPass = verifyScriptVersionHeaders();
    if (!versionHeaderPass) {
      // Fail() is the sole increment (v2.73.0 double-count sweep) — the helper's
      // only false return already called Fail(); the old bare `errors++` here
      // made one failing script report as 2 failed checks.
    }
  }

  // Script lifecycle verification: registry consistency
  if (fs.existsSync("scripts") && fs.existsSync(path.join("scripts", "SCRIPTS.md"))) {
    const registryConsistencyPass = verifyScriptRegistryConsistency();
    if (!registryConsistencyPass) {
      // Fail() is the sole increment (v2.73.0 double-count sweep) — every false
      // return in the helper is preceded by a Fail() call; the old bare
      // `errors++` here double-counted that single failure.
    }
  }
} else {
  Warn("Bun not installed - skipping lifecycle audits");
}

/**
 * Verify that all TypeScript scripts have @version headers
 */
function verifyScriptVersionHeaders(): boolean {
  const scriptsDir = path.join("scripts");
  if (!fs.existsSync(scriptsDir)) {
    return true; // Not applicable
  }

  const scripts = fs.readdirSync(scriptsDir).filter((f) => f.endsWith(".ts"));
  for (const script of scripts) {
    const scriptPath = path.join(scriptsDir, script);
    const content = readUTF8File(scriptPath);
    if (!content.match(/@version\s+\d+\.\d+\.\d+/)) {
      Fail(`Missing @version header in ${script}`);
      return false;
    }
  }
  Pass("All scripts have version headers");
  return true;
}

/**
 * Verify that SCRIPTS.md matches actual script versions
 */
function verifyScriptRegistryConsistency(): boolean {
  const scriptsDir = path.join("scripts");
  const scriptsMdPath = path.join(scriptsDir, "SCRIPTS.md");

  if (!fs.existsSync(scriptsMdPath)) {
    return true; // Not applicable
  }

  const scripts = fs.readdirSync(scriptsDir).filter((f) => f.endsWith(".ts") && !f.startsWith("test-"));
  const scriptsMdContent = readUTF8File(scriptsMdPath);

  for (const script of scripts) {
    const scriptPath = path.join(scriptsDir, script);
    const scriptContent = readUTF8File(scriptPath);
    const versionMatch = scriptContent.match(/@version\s+(\d+\.\d+\.\d+)/);

    if (!versionMatch) {
      Fail(`${script} has no version`);
      return false;
    }

    const version = versionMatch[1];
    const scriptName = path.basename(script);

    // Check if script is mentioned in SCRIPTS.md
    if (!scriptsMdContent.includes(scriptName)) {
      Fail(`${scriptName} not found in SCRIPTS.md`);
      return false;
    }

    // Check if version is mentioned in SCRIPTS.md
    if (!scriptsMdContent.includes(version)) {
      Fail(`${scriptName} @${version} not found in SCRIPTS.md`);
      return false;
    }
  }
  Pass("SCRIPTS.md consistency verified");
  return true;
}

// 3.7. Language validation: Korean-only markdown files outside ko/ and locales/ko/
if (!LIFECYCLE_ONLY) {
  console.log(""); // Add spacing before language validation output
  const langValidate = await $`bun ${path.join("scripts", "validate-md-language.ts")}`.nothrow();
  if (langValidate.exitCode === 0) {
    Pass("Language validation: no Korean-only markdown files found");
  } else {
    // Fail() is the sole increment (v2.73.0 double-count sweep) — the old bare
    // `errors++` after this Fail() made one failing check report as 2 failed
    // checks (the U-20261128-006 live repro).
    Fail("Language validation: Korean-only markdown files detected");
  }
}

// Agent/Skill State Synchronization Check
if (!LIFECYCLE_ONLY && fs.existsSync("AGENTS.md") && fs.existsSync("agents")) {
  let syncErrors = 0;
  const agentsContent = readUTF8File("AGENTS.md");

  for (const file of fs.readdirSync("agents")) {
    if (!file.endsWith(".md")) continue;
    const agentFile = path.join("agents", file);
    const agentName = path.basename(file, ".md");
    const content = readUTF8File(agentFile);

    const statusMatch = /^status:\s*(.+)$/m.exec(content);
    if (statusMatch) {
      const fileStatus = statusMatch[1].trim();
      const agentsRegex = new RegExp(`\`${agentName}\\.md\`[\\s\\S]*?status:\\s*(\\w+)`);
      const agentsMatch = agentsRegex.exec(agentsContent);
      if (agentsMatch) {
        const agentsMdStatus = agentsMatch[1].trim();
        if (fileStatus !== agentsMdStatus) {
          Fail(`Agent state mismatch: ${agentName} (file=${fileStatus}, AGENTS.md=${agentsMdStatus})`);
          syncErrors++;
        }
      }
    }
  }

  if (syncErrors === 0) {
    Pass("Agent state synchronization: all agents in sync");
  }
  // Fail() is the sole increment for the error summary (v2.69.0 double-count
  // sweep); the old `errors += syncErrors` epilogue double-counted.
}

// Cross-Platform Command Parity Check
const claudeCommandsDir = path.join(".claude", "commands");
if (!LIFECYCLE_ONLY && fs.existsSync(claudeCommandsDir)) {
  let parityWarnings = 0;
  for (const file of fs.readdirSync(claudeCommandsDir)) {
    if (!file.endsWith(".md")) continue;
    const filePath = path.join(claudeCommandsDir, file);
    const content = readUTF8File(filePath);
    if (/^gemini-parity:\s*skip/m.test(content)) continue;

    // Gemini custom commands are TOML-only (T-20261013-009 phase 2):
    // scripts/render-commands.ts renders .gemini/commands/<name>.toml from the
    // .claude/commands SSOT.
    const geminiCmd = path.join(".gemini", "commands", file.replace(/\.md$/, ".toml"));
    if (!fs.existsSync(geminiCmd)) {
      Warn(
        `Command parity gap: .claude/commands/${file} has no matching .gemini/commands/${file.replace(/\.md$/, ".toml")} (run bun scripts/render-commands.ts; add 'gemini-parity: skip' to frontmatter for intentional Claude-only commands)`,
      );
      parityWarnings++;
    }
  }
  if (parityWarnings === 0) {
    Pass("Command parity: all .claude/commands/ files have matching .gemini/commands/ files");
  }

  // .codex leg (spec 2026-09-25-verifier-platform-expansion-design site 2b):
  // the ADR-0077 D4 mapping — .claude/commands is the commands SSOT and
  // sync-skills Phase 1b mirrors it to .codex/prompts UNCONDITIONALLY, so the
  // gemini-parity: skip marker does NOT apply here (documented asymmetry).
  // WARN severity preserved (this check is non-blocking). .agents/commands is
  // excluded — L0-resident by design (spec
  // docs/designs/2026-09-25-propagation-engine-batch-design.md §6-D8, ticket
  // T-20260925-003); its consumer is the Antigravity CLI at the workspace root.
  const codexPromptsDir = path.join("templates", "common", ".codex", "prompts");
  if (fs.existsSync(codexPromptsDir)) {
    let codexWarnings = 0;
    const codexPrompts = new Set(fs.readdirSync(codexPromptsDir).filter((f) => f.endsWith(".md")));
    for (const file of fs.readdirSync(claudeCommandsDir)) {
      if (!file.endsWith(".md")) continue;
      if (!codexPrompts.has(file)) {
        Warn(
          `Command parity gap (codex mapping): .claude/commands/${file} has no templates/common/.codex/prompts/${file} counterpart`,
        );
        codexWarnings++;
      }
    }
    if (codexWarnings === 0) {
      Pass("Command parity (codex): all .claude/commands/ files have .codex/prompts counterparts");
    }
  }
}

// L2 variant structural integrity check
function checkL2VariantIntegrity() {
  const templatesDir = "templates";
  if (!fs.existsSync(templatesDir)) return;

  const variants = fs
    .readdirSync(templatesDir)
    .filter(
      (d) => d.startsWith("co-") && fs.statSync(path.join(templatesDir, d)).isDirectory() && isCoVariantTracked(d),
    );

  if (variants.length === 0) return;

  // Required files every L2 variant must have
  const requiredFiles = [
    "AGENTS.md",
    "README.md",
    "variant.json",
    "agents", // directory
    ".claude/settings.json",
    ".gemini/settings.json",
  ];

  let missingCount = 0;
  for (const variant of variants) {
    const variantDir = path.join(templatesDir, variant);
    for (const required of requiredFiles) {
      const fullPath = path.join(variantDir, required);
      if (!fs.existsSync(fullPath)) {
        Warn(`L2 integrity: templates/${variant}/${required} is missing`);
        missingCount++;
      }
    }

    const pmMdPath = path.join(variantDir, "agents", "pm.md");
    if (fs.existsSync(pmMdPath)) {
      const pmContent = readUTF8File(pmMdPath);
      const hasVariantOverrides = pmContent.includes("variant_overrides:");
      const hasExtendsPattern = pmContent.includes("extends:");
      const isResolved = pmContent.startsWith("# @resolved-from:");
      if (
        !hasVariantOverrides &&
        !hasExtendsPattern &&
        !isResolved &&
        !pmContent.includes("<!-- VARIANT-SECTION: governance-workflow -->")
      ) {
        Fail(
          `L2 integrity: templates/${variant}/agents/pm.md is missing '<!-- VARIANT-SECTION: governance-workflow -->' block`,
        );
        missingCount++;
      }
      const lineCount = pmContent.split("\n").length;
      if (lineCount >= 200) {
        Fail(
          `L2 integrity: templates/${variant}/agents/pm.md has ${lineCount} lines (must be < 200 to prevent L0 duplication bug)`,
        );
        missingCount++;
      }
    }
  }

  if (missingCount === 0) {
    Pass(`L2 variant integrity: all ${variants.length} variants have required structure`);
  }
}

// Check: Variant context.md guidelines section
function checkVariantContextGuidelinesSection() {
  const templatesDir = "templates";
  if (!fs.existsSync(templatesDir)) return;

  const variants = fs
    .readdirSync(templatesDir)
    .filter(
      (d) => d.startsWith("co-") && fs.statSync(path.join(templatesDir, d)).isDirectory() && isCoVariantTracked(d),
    );

  if (variants.length === 0) return;

  const missing: string[] = [];
  for (const variant of variants) {
    const docsDir = path.join(templatesDir, variant, "docs");
    if (!fs.existsSync(docsDir)) continue;
    for (const file of fs.readdirSync(docsDir)) {
      if (!file.endsWith(".context.md")) continue;
      const filePath = path.join(docsDir, file);
      const content = readUTF8File(filePath);
      if (!content.includes("VARIANT-INJECT: guidelines [REQUIRED]")) {
        missing.push(`templates/${variant}/docs/${file}`);
      }
    }
  }

  if (missing.length === 0) {
    const total = variants.reduce((count, variant) => {
      const docsDir = path.join(templatesDir, variant, "docs");
      if (!fs.existsSync(docsDir)) return count;
      return count + fs.readdirSync(docsDir).filter((f) => f.endsWith(".context.md")).length;
    }, 0);
    Pass(
      `Variant guidelines section: all ${total} variant context.md files have VARIANT-INJECT: guidelines [REQUIRED]`,
    );
  } else {
    Fail(
      `Variant guidelines section: missing VARIANT-INJECT: guidelines [REQUIRED] in:\n${missing.map((f) => `  - ${f}`).join("\n")}`,
    );
  }
}

// Check: Variant specialist agent files have all 7 required Layer 1 sections
// v2.45.0 (registry completeness R2.2): resolves ADR-0033 extends-stubs through
// the pure compose path (helpers/resolve-pm-stub.ts composeResolvedAgentContent)
// and checks the RESOLVED body instead of the raw stub file — an empty stub is
// no longer a false WARN, and a regression in the underlying common body still
// is one (reported against the common file). The section list is the
// golden-reference-loader SSOT (AGENT_LAYER1_SECTIONS); the inline duplicate is
// deleted.
function checkVariantAgentSections() {
  const REQUIRED_SECTIONS = AGENT_LAYER1_SECTIONS;

  const templatesDir = "templates";
  if (!fs.existsSync(templatesDir)) return;

  const variants = fs
    .readdirSync(templatesDir)
    .filter(
      (d) => d.startsWith("co-") && fs.statSync(path.join(templatesDir, d)).isDirectory() && isCoVariantTracked(d),
    );

  if (variants.length === 0) return;

  const failures: string[] = [];
  // Resolved-stub failures group by the underlying common file (R2.2: report
  // against the common body when the resolved content lacks a section).
  const resolvedFailures = new Map<string, { sections: Set<string>; stubs: string[] }>();
  for (const variant of variants) {
    const agentsDir = path.join(templatesDir, variant, "agents");
    if (!fs.existsSync(agentsDir)) continue;
    const agentFiles = fs
      .readdirSync(agentsDir)
      .filter((f) => f.endsWith(".md") && f !== "pm.md" && !f.startsWith("_") && !f.startsWith("README"));
    for (const file of agentFiles) {
      const filePath = path.join(agentsDir, file);
      const rawContent = readUTF8File(filePath);
      // ADR-0033 extends-stub detection (regex, not js-yaml — audit.ts runs in
      // L2/L3 projects where js-yaml may not be installed).
      const fmMatch = rawContent.match(/^---\n([\s\S]*?)\n---\n?/);
      const extendsMatch = fmMatch ? fmMatch[1].match(/^extends:\s*["']?([^"'\n]+?)["']?\s*$/m) : null;
      let content = rawContent;
      let resolvedFrom: string | null = null;
      if (extendsMatch) {
        // v2.74.0 (U-20261128-003): shared canonical extends resolution — the
        // old file-dir-relative math landed one ancestor short in the
        // skill-documented worktree layout, silently skipping this section
        // check for every stub (silent coverage loss). The resolver strips the
        // `../` run and anchors the remainder at the discovered workspace root;
        // on a still-unresolved target the raw-content fallback below stays,
        // but a WARN now names the searched candidates (no more silent skip).
        const resolution = resolveExtendsTarget({
          stubPath: filePath,
          extendsRaw: extendsMatch[1].trim(),
          projectRoot: path.dirname(filePath),
        });
        if (resolution.target) {
          const commonPath = resolution.target;
          const composed = composeResolvedAgentContent(filePath, commonPath, variant);
          // missingL1 (common body absent): fall back to the raw content — the
          // resolver would leave the stub untouched in that case.
          if (!composed.missingL1) {
            content = composed.content;
            resolvedFrom = path.relative(".", commonPath);
          }
        } else {
          Warn(
            `Agent section check: templates/${variant}/agents/${file} extends pointer "${extendsMatch[1].trim()}" unresolved — ` +
              `searched candidates: ${resolution.candidates.join(", ")}` +
              (resolution.searchedAncestors.length > 0
                ? `; ancestors: ${resolution.searchedAncestors.join(", ")}`
                : "") +
              ` — section check skipped for this stub (repair: restore the body at the extends target or inline it)`,
          );
        }
      }
      const missing = REQUIRED_SECTIONS.filter((s) => !content.includes(s));
      if (missing.length > 0) {
        if (resolvedFrom) {
          const entry = resolvedFailures.get(resolvedFrom) ?? { sections: new Set<string>(), stubs: [] };
          for (const s of missing) entry.sections.add(s);
          entry.stubs.push(`templates/${variant}/agents/${file}`);
          resolvedFailures.set(resolvedFrom, entry);
        } else {
          failures.push(`templates/${variant}/agents/${file}: missing ${missing.map((s) => `"${s}"`).join(", ")}`);
        }
      }
    }
  }
  for (const [commonFile, entry] of resolvedFailures) {
    failures.push(
      `${commonFile} (resolved body for stubs ${entry.stubs.join(", ")}): missing ${[...entry.sections].map((s) => `"${s}"`).join(", ")}`,
    );
  }

  if (failures.length === 0) {
    Pass("Variant agent sections: all specialist agents have required Layer 1 sections");
  } else {
    // Warn (not Fail) until all variants complete migration to canonical agent structure
    failures.forEach((f) => Warn(`Variant agent sections: ${f}`));
  }
}

// Check: Variant skill SKILL.md files have all 5 required sections and 7 required frontmatter fields
function checkVariantSkillSections() {
  const REQUIRED_SECTIONS = [
    "## Context",
    "## When to Use",
    "## Execution Steps",
    "## Output Format",
    "## Related Skills",
  ];
  const REQUIRED_FRONTMATTER = ["name", "description", "version", "status", "owner", "last_reviewed", "prerequisites"];

  const templatesDir = "templates";
  if (!fs.existsSync(templatesDir)) return;

  const variants = fs
    .readdirSync(templatesDir)
    .filter(
      (d) => d.startsWith("co-") && fs.statSync(path.join(templatesDir, d)).isDirectory() && isCoVariantTracked(d),
    );

  if (variants.length === 0) return;

  const sectionFailures: string[] = [];
  const frontmatterFailures: string[] = [];

  for (const variant of variants) {
    const skillsDir = path.join(templatesDir, variant, "skills");
    if (!fs.existsSync(skillsDir)) continue;
    const slugs = fs.readdirSync(skillsDir).filter((d) => fs.statSync(path.join(skillsDir, d)).isDirectory());
    for (const slug of slugs) {
      const skillPath = path.join(skillsDir, slug, "SKILL.md");
      if (!fs.existsSync(skillPath)) continue;
      const content = readUTF8File(skillPath);

      // Skip files marked with audit_exception (e.g., PM reference cards that use a different structure)
      if (/^audit_exception:/m.test(content)) continue;

      const missingSections = REQUIRED_SECTIONS.filter((s) => !content.includes(s));
      if (missingSections.length > 0) {
        sectionFailures.push(
          `templates/${variant}/skills/${slug}/SKILL.md: missing ${missingSections.map((s) => `"${s}"`).join(", ")}`,
        );
      }

      const fmMatch = content.match(/^---\n([\s\S]+?)\n---/);
      if (fmMatch) {
        const fm = fmMatch[1];
        const missingFields = REQUIRED_FRONTMATTER.filter((f) => !new RegExp(`^${f}:`, "m").test(fm));
        if (missingFields.length > 0) {
          frontmatterFailures.push(
            `templates/${variant}/skills/${slug}/SKILL.md: missing frontmatter fields: ${missingFields.join(", ")}`,
          );
        }
      } else {
        frontmatterFailures.push(`templates/${variant}/skills/${slug}/SKILL.md: no YAML frontmatter found`);
      }
    }
  }

  const allFailures = [...sectionFailures, ...frontmatterFailures];
  if (allFailures.length === 0) {
    Pass("Variant skill sections: all skills have required sections and frontmatter");
  } else {
    // Fail() is the sole increment for the error summary (v2.69.0 double-count
    // sweep); the old `errors += allFailures.length` epilogue double-counted.
    allFailures.forEach((f) => Fail(`Variant skill sections: ${f}`));
  }
}

// Variant JSON schema validation
function checkVariantJsonSchema() {
  const schemaPath = path.join("docs", "templates", "variant.schema.json");
  const templatesDir = "templates";
  if (!fs.existsSync(schemaPath) || !fs.existsSync(templatesDir)) return;

  const variants = fs
    .readdirSync(templatesDir)
    .filter(
      (d) => d.startsWith("co-") && fs.statSync(path.join(templatesDir, d)).isDirectory() && isCoVariantTracked(d),
    );

  if (variants.length === 0) return;

  let schemaWarnings = 0;
  for (const variant of variants) {
    const variantJsonPath = path.join(templatesDir, variant, "variant.json");
    if (!fs.existsSync(variantJsonPath)) continue;

    try {
      const content = readUTF8File(variantJsonPath);
      const variantData = JSON.parse(content);

      // Validate required fields per variant.schema.json
      const required = ["name", "description", "status", "version", "lifecycle"];
      const missing = required.filter((f) => !(f in variantData));
      if (missing.length > 0) {
        Warn(`Variant schema: templates/${variant}/variant.json missing required field(s): ${missing.join(", ")}`);
        schemaWarnings++;
      }

      // Validate name pattern: ^co-[a-z]+$
      if (variantData.name && !/^co-[a-z]+$/.test(variantData.name)) {
        Warn(
          `Variant schema: templates/${variant}/variant.json name "${variantData.name}" does not match pattern ^co-[a-z]+$`,
        );
        schemaWarnings++;
      }

      // Validate status enum
      const validStatuses = ["draft", "beta", "stable", "deprecated"];
      if (variantData.status && !validStatuses.includes(variantData.status)) {
        Warn(
          `Variant schema: templates/${variant}/variant.json has invalid status "${variantData.status}" (expected: ${validStatuses.join(", ")})`,
        );
        schemaWarnings++;
      }

      // Validate version semver pattern
      if (variantData.version && !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(variantData.version)) {
        Warn(
          `Variant schema: templates/${variant}/variant.json version "${variantData.version}" does not match semver pattern MAJOR.MINOR.PATCH`,
        );
        schemaWarnings++;
      }

      // Validate lifecycle required fields
      if (variantData.lifecycle) {
        const lcRequired = ["statusSince", "lastTransition"];
        const lcMissing = lcRequired.filter((f) => !(f in variantData.lifecycle));
        if (lcMissing.length > 0) {
          Warn(
            `Variant schema: templates/${variant}/variant.json lifecycle missing required field(s): ${lcMissing.join(", ")}`,
          );
          schemaWarnings++;
        }
      }

      // Conditional: beta requires betaEngagements
      if (variantData.status === "beta" && variantData.lifecycle && !("betaEngagements" in variantData.lifecycle)) {
        Warn(`Variant schema: templates/${variant}/variant.json status=beta but lifecycle.betaEngagements is missing`);
        schemaWarnings++;
      }

      // Conditional: stable requires stablePromotedOn
      if (variantData.status === "stable" && variantData.lifecycle && !("stablePromotedOn" in variantData.lifecycle)) {
        Warn(
          `Variant schema: templates/${variant}/variant.json status=stable but lifecycle.stablePromotedOn is missing`,
        );
        schemaWarnings++;
      }

      // Conditional: deprecated requires deprecatedOn
      if (variantData.status === "deprecated" && variantData.lifecycle && !("deprecatedOn" in variantData.lifecycle)) {
        Warn(
          `Variant schema: templates/${variant}/variant.json status=deprecated but lifecycle.deprecatedOn is missing`,
        );
        schemaWarnings++;
      }

      // skills[].file convention check
      if (Array.isArray(variantData.skills)) {
        for (const skill of variantData.skills) {
          if (skill.name && !skill.file) {
            Warn(
              `Variant schema: templates/${variant}/variant.json skills[] entry "${skill.name}" missing "file" field (expected: "skills/${skill.name}/SKILL.md")`,
            );
            schemaWarnings++;
          }
        }
      }
    } catch (e: any) {
      Warn(`Variant schema: templates/${variant}/variant.json parse error: ${e.message}`);
      schemaWarnings++;
    }
  }

  if (schemaWarnings === 0) {
    Pass(`Variant JSON schema: all ${variants.length} variant.json files validated`);
  }
}

// Template dependency mirror check
function checkTemplateDependencyMirror() {
  const rootPkgPath = path.join("package.json");
  const templatePkgPath = path.join("templates", "common", "package.json");

  // Skip if template package.json doesn't exist (L1/L3 context)
  if (!fs.existsSync(templatePkgPath)) {
    return;
  }

  // Parse both package.json files
  let rootPkg: any;
  let templatePkg: any;
  try {
    rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, "utf-8"));
    templatePkg = JSON.parse(fs.readFileSync(templatePkgPath, "utf-8"));
  } catch (e: any) {
    Fail(`Template dependency mirror: failed to parse package.json files — ${e.message}`);
    return;
  }

  const sections: Array<"dependencies" | "devDependencies"> = ["dependencies", "devDependencies"];
  let driftFound = false;

  for (const section of sections) {
    const rootSection = rootPkg[section] || {};
    const templateSection = templatePkg[section] || {};

    // Check shared keys for drift
    for (const key of Object.keys(templateSection)) {
      if (key in rootSection) {
        const rootVersion = rootSection[key];
        const templateVersion = templateSection[key];

        if (rootVersion !== templateVersion) {
          Fail(
            `Template dep drift: templates/common/package.json ${section}.${key} "${templateVersion}" != root "${rootVersion}" — fix: bun scripts/sync-template-deps.ts --apply`,
          );
          driftFound = true;
        }
      }
    }
  }

  // Check engines drift
  if (rootPkg.engines && templatePkg.engines) {
    for (const field of Object.keys(rootPkg.engines)) {
      if (field in templatePkg.engines && templatePkg.engines[field] !== rootPkg.engines[field]) {
        Fail(
          `Template dep drift: templates/common/package.json engines.${field} "${templatePkg.engines[field]}" != root "${rootPkg.engines[field]}" — fix: bun scripts/sync-template-deps.ts --apply`,
        );
        driftFound = true;
      }
    }
  }

  if (!driftFound) {
    Pass("template dependency mirror: shared dep versions match root package.json");
  }
}

// Stale shell/script reference check
if (!LIFECYCLE_ONLY) {
  function checkStaleShellReferences() {
    const filesToScan: string[] = [
      "CLAUDE.md",
      "README.md",
      "AGENTS.md",
      "GEMINI.md",
      "CODEX.md",
      "docs/constitution/09-operations-workflow.md",
      ".githooks/pre-push",
      ".githooks/commit-msg",
    ];

    // Add any .md files in docs/governance/
    const govDir = path.join("docs", "governance");
    if (fs.existsSync(govDir)) {
      for (const f of fs.readdirSync(govDir)) {
        if (f.endsWith(".md")) filesToScan.push(path.join(govDir, f));
      }
    }

    // Add any SKILL.md files in skills/*/
    if (fs.existsSync("skills")) {
      for (const dir of fs.readdirSync("skills")) {
        const skillMd = path.join("skills", dir, "SKILL.md");
        if (fs.existsSync(skillMd)) filesToScan.push(skillMd);
      }
    }

    let staleErrors = 0;
    for (const filePath of filesToScan) {
      if (!fs.existsSync(filePath)) continue;
      const content = readUTF8File(filePath);
      const lines = content.split("\n");
      lines.forEach((line, idx) => {
        // Skip lines that are documentation examples (e.g. anti-pattern tables with backtick-quoted examples)
        // A line is an example if the pattern only appears inside backticks
        const strippedLine = line.replace(/`[^`]*`/g, "");
        const re = /(?:bash|node)\s+scripts\/([\w.-]+\.(sh|ps1|ts))/g;
        let match: RegExpExecArray | null = re.exec(strippedLine);
        while (match !== null) {
          const refFile = match[1];
          const refExt = match[2];
          // For .ts files, only flag when invoked with 'node' (bun is fine)
          const runner = match[0].split(" ")[0];
          if (refExt === "ts" && runner !== "node") {
            match = re.exec(strippedLine);
            continue;
          }
          const scriptPath = path.join("scripts", refFile);
          if (!fs.existsSync(scriptPath)) {
            Fail(`Stale shell reference: ${filePath}:${idx + 1} references non-existent scripts/${refFile}`);
            staleErrors++;
          }
          match = re.exec(strippedLine);
        }
      });
    }

    if (staleErrors === 0) {
      Pass("Stale shell reference check: no stale references found");
    }
  }
  checkStaleShellReferences();

  // Shell-injection-shaped source scan (WARN-only, first-pass heuristic).
  // See docs/designs/2026-08-16-august-regression-coverage-design.md for full
  // FAIL-vs-WARN reasoning and pattern-calibration notes. TODO: revisit
  // promoting this to Fail() once the false-positive rate is empirically known
  // after a full audit cycle.
  function checkShellInjectionPatterns() {
    // Self-contained recursive directory walk (the module-level `walkDir` is
    // block-scoped to an earlier `if (!LIFECYCLE_ONLY)` block and is not
    // visible here).
    function walkScanDir(dir: string, callback: (fPath: string) => void, depth = 0) {
      // Symlink + depth guards (T-20260910-026) — see module-level walkDir().
      if (depth > 64) return;
      if (!fs.existsSync(dir)) return;
      const SKIP_DIRS = new Set(["node_modules", ".git", ".bun", ".temp"]);
      for (const f of fs.readdirSync(dir)) {
        if (SKIP_DIRS.has(f)) continue;
        const dirPath = path.join(dir, f);
        if (!fs.existsSync(dirPath)) continue;
        try {
          const st = fs.lstatSync(dirPath);
          if (st.isSymbolicLink()) continue;
          if (st.isDirectory()) {
            walkScanDir(dirPath, callback, depth + 1);
          } else {
            callback(dirPath);
          }
        } catch {
          // Ignore transient files deleted during concurrent test runs
        }
      }
    }

    const scanRoots = ["scripts"];
    if (fs.existsSync("templates")) {
      for (const variant of fs.readdirSync("templates")) {
        if (!variant.startsWith("co-") || !isCoVariantTracked(variant)) continue;
        const variantScriptsDir = path.join("templates", variant, "scripts");
        if (fs.existsSync(variantScriptsDir)) scanRoots.push(variantScriptsDir);
      }
    }

    let warnCount = 0;
    for (const root of scanRoots) {
      if (!fs.existsSync(root)) continue;
      walkScanDir(root, (filePath) => {
        if (filePath.includes("node_modules")) return;
        const normalized = filePath.replace(/\\/g, "/");
        if (!normalized.endsWith(".ts")) return;
        if (normalized.endsWith(".test.ts") || normalized.endsWith(".d.ts")) return;

        let content: string;
        try {
          content = readUTF8File(filePath);
        } catch {
          return;
        }

        for (const sourcePattern of sourceShellInjectionPatterns) {
          sourcePattern.pattern.lastIndex = 0;
          const matches = content.matchAll(sourcePattern.pattern);
          for (const foundMatch of matches) {
            const matchIndex = foundMatch.index ?? 0;
            if (isSourceCommentLine(content, matchIndex)) continue;
            const upToMatch = content.slice(0, matchIndex);
            const lineNo = upToMatch.split("\n").length;
            const remediationText = sourcePattern.remediation;
            const patternLabel = sourcePattern.name;
            Warn(`Shell injection pattern: ${filePath}:${lineNo} matched "${patternLabel}" - ${remediationText}`);
            warnCount++;
          }
        }
      });
    }

    if (warnCount === 0) {
      Pass("Shell injection pattern scan: no matches found");
    } else {
      Warn(`Shell injection pattern scan: ${warnCount} match(es) found (WARN-only, first-pass heuristic)`);
    }
  }
  checkShellInjectionPatterns();

  // Design-lint gate (blocking): token SSOT compliance for UI source directories.
  // Scope/escape-hatch are schema-driven (docs/workspace-schema.json `designLint`:
  // { enabled, scanRoots, allowlist }) so variants/projects without UI sources or
  // with grandfathered literals are not false-failed. Runs the promoted L0+L1
  // scripts/design-lint.ts (token-usage-lint skill companion). Blocking per the
  // 2026-09-06 unified plan decision; see
  // docs/designs/2026-09-06-universal-design-extension-design.md §3.
  function checkDesignLint() {
    const lintScript = path.join("scripts", "design-lint.ts");
    if (!fs.existsSync(lintScript)) {
      Skip("Design-lint gate: scripts/design-lint.ts not present — skipped");
      return;
    }
    // U-20261028-014: a project's variant.json `designLint` block (shape-checked
    // by helpers/design-lint-roots.ts validateDesignLintOverride) REPLACES the
    // workspace-schema block as the gate's effective config — order:
    // variant.json > workspace-schema, whole-block (`enabled` is required so no
    // partial-merge ambiguity). An invalid block Fails naming the violation (an
    // explicit wrong config must not silently fall back); a malformed
    // variant.json does NOT fail this gate (other gates own that failure) and
    // the gate falls back to schema behavior.
    let override: DesignLintOverride | null = null;
    if (fs.existsSync("variant.json")) {
      let rawVariant: unknown = null;
      try {
        rawVariant = JSON.parse(readUTF8File("variant.json") || "{}");
      } catch {
        /* malformed variant.json — schema behavior; owners are told elsewhere */
      }
      const block = (rawVariant as Record<string, unknown> | null)?.designLint;
      if (block !== undefined) {
        const checked = validateDesignLintOverride(block);
        if (!checked.ok) {
          Fail(
            `Design-lint gate: ${checked.error} — fix the block or remove it (order: variant.json > workspace-schema)`,
          );
          return;
        }
        override = checked.config;
      }
    }
    const schemaPath = path.join("docs", "workspace-schema.json");
    let config: { enabled?: boolean; scanRoots?: string[]; allowlist?: string[] } = {};
    if (override) {
      config = { enabled: override.enabled, scanRoots: override.scanRoots ?? [], allowlist: override.allowlist ?? [] };
    } else if (fs.existsSync(schemaPath)) {
      try {
        config = JSON.parse(readUTF8File(schemaPath) || "{}")?.designLint ?? {};
      } catch {
        /* schema unreadable — treat as disabled below */
      }
    } else {
      // L3 scaffolded projects have no workspace-schema.json — apply the
      // conventional default so the gate functions there (playground/src is
      // the template-delivered UI source location).
      const defaults = ["./playground/src", "./src"].filter((r) => fs.existsSync(r));
      if (defaults.length > 0) config = { enabled: true, scanRoots: defaults };
    }

    if (config.enabled !== true) {
      // T-20261007-001: the last Pass-shaped silent skip — all three
      // design-lint self-skip branches now read [SKIP] consistently.
      // U-20261028-014: the disabled message names the winning source.
      Skip(
        `Design-lint gate: disabled (${override ? "variant.json" : "workspace-schema.json"} designLint.enabled) — skipped`,
      );
      return;
    }
    const resolved = resolveDesignLintRoots(config.scanRoots ?? [], (r) => fs.existsSync(r));
    if (resolved.status === "skip") {
      // U-20261026-006: the skip names BOTH the configured scanRoots and the
      // conventional candidates — a stale configured path can no longer
      // masquerade as a sanctioned no-UI verdict without saying why.
      Skip(`Design-lint gate: ${resolved.message}`);
      return;
    }
    const roots = resolved.roots;
    // U-20261026-006: when the fallback fires (configured roots absent, e.g. the
    // L1-delivered schema names templates/co-design/playground/src — a
    // workspace-root path that never exists in an instantiated project), the
    // gate RUNS on design-lint.ts's conventional uiSourceRoots default instead
    // of silently skipping. Option (b) of the ticket, chosen over rewriting the
    // delivered schema because the fallback repairs already-instantiated
    // projects too (a schema-only change reaches only new scaffolds/upgrades)
    // and mirrors the no-schema defaults branch above — the two consumers of
    // the same schema now agree on roots. The Pass/Fail messages below annotate
    // the fallback so the run is visible, never silent.
    const fallbackNote =
      resolved.source === "conventional-fallback" ? " (conventional fallback — configured scan roots absent)" : "";
    const overrideNote = override ? " (variant.json designLint override)" : "";
    // U-20261028-014: override allowlist entries ride the engine's --allow
    // (design-lint.ts v2.5.0) so project-level literal exemptions are real in
    // L3 checkouts that have no docs/workspace-schema.json for the engine to read.
    const allowArgs = (config.allowlist ?? []).flatMap((a) => ["--allow", a]);
    const result = spawnSync("bun", [lintScript, "--dir", ...roots, ...allowArgs], { encoding: "utf-8" });
    if (result.status === 0) {
      Pass(
        `Design-lint gate: token SSOT compliance CLEAN across ${roots.length} scan root(s)${fallbackNote}${overrideNote}`,
      );
    } else {
      Fail(
        `Design-lint gate: should-be-token finding(s) in UI source${fallbackNote} — run: bun scripts/design-lint.ts --dir ${roots.join(" --dir ")} (exempt literals with a "design-token-exempt: <reason>" comment or list them in workspace-schema.json designLint${override ? " or the variant.json designLint override" : ""})`,
      );
    }
  }
  checkDesignLint();

  // Biome strict-profile gate (design 2026-11-09-delivered-scripts-strict-profile-design
  // §4.5, U-20261108-001 / DEC-20261109-01): the producer's own battery enforces the
  // strict profile every delivered project measures. Config discovery stays implicit —
  // biome reads the invoking tree's own biome.json, so at L0 the arm enforces L0's
  // profile and in a delivered project it enforces that project's (profile-agnostic
  // by construction). When @biomejs/biome is absent the arm degrades to a [SKIP]
  // line (scripts/typecheck.ts v1.2.0 convention: a self-skipped gate must never
  // read as a pass; skip is exit-0). The scoped package's JS entrypoint is spawned
  // through bun directly — never the bare `biome`/`bunx biome` name (that resolves
  // an unrelated stray package, verified 2026-11-09, design §4.2 tooling note).
  function checkBiomeProfile() {
    const biomeEntry = path.join("node_modules", "@biomejs", "biome", "bin", "biome");
    if (!fs.existsSync(biomeEntry)) {
      Skip("Biome profile gate: @biomejs/biome not installed in this tree — skipped");
      return;
    }
    const roots = ["scripts", path.join("templates", "common", "scripts", "handbook")].filter((r) => fs.existsSync(r));
    if (roots.length === 0) {
      Skip("Biome profile gate: no script roots in this tree — skipped");
      return;
    }
    const result = spawnSync("bun", [biomeEntry, "check", ...roots], { encoding: "utf-8" });
    if (result.status !== 0) {
      if (result.stdout) console.log(result.stdout);
      if (result.stderr) console.error(result.stderr);
      Fail(
        "Biome profile gate: biome check reported violations — run bun run format:scripts (safe fixes) and repair any remaining lint errors",
      );
    } else {
      Pass(`Biome profile gate: biome check clean over ${roots.join(", ")}`);
    }
  }
  checkBiomeProfile();

  // T-20261026-002 (upstream U-20261026-002): the variant context file carries the PM
  // workflow table — a silent relocation (co-newbiz moved it to docs/meta/ for 9 days)
  // strands the reference. Gate the convention path.
  function checkVariantContextPlacement() {
    const finding = variantContextPlacement(process.cwd(), readUTF8File, (p) => fs.existsSync(p));
    if (finding.status === "pass") Pass(`Variant context placement: ${finding.message}`);
    else if (finding.status === "skip") Skip(`Variant context placement: ${finding.message} — skipped`);
    else Fail(`Variant context placement: ${finding.message}`);
  }
  checkVariantContextPlacement();

  // T-20261002-008 (review H1 doc-command lint): governance docs may only name
  // ticket.ts subcommands that exist — the CLI's usage line is the SSOT, so a doc
  // referencing a removed/renamed/never-shipped subcommand fails the audit.
  // Remedy: fix the doc (or, if the CLI changed intentionally, update §3.12 / pm.md).
  if (fs.existsSync(path.join("scripts", "validate-ticket-doc-commands.ts"))) {
    const { status, stdout, stderr } = spawnSync("bun", ["scripts/validate-ticket-doc-commands.ts"], {
      encoding: "utf-8",
    });
    if (status !== 0) {
      if (stdout) console.log(stdout);
      if (stderr) console.error(stderr);
      Fail(
        "ticket.ts doc-command lint: governance docs reference non-existent ticket.ts subcommands (see output above)",
      );
    } else {
      Pass("ticket.ts doc-command lint: governance docs name only real ticket.ts subcommands");
    }
  }

  // 2026-10-04 (spec 2026-10-04-docs-folder-manifest-design): docs/ top-level folder
  // governance — every directory and loose file under docs/ must be in the manifest
  // (docs/README.md); unknown entries fail instead of accreting. Remedy: move the
  // content to its default home, or add manifest row + decision reference + allowlist.
  // L0-only: scaffolded projects deliver validate-doc-folder.ts (project mode) but
  // their docs/ tree is project-scoped — the workspace manifest must not apply there.
  if (fs.existsSync(path.join("scripts", "validate-doc-folder.ts")) && fs.existsSync(path.join("CONSTITUTION.md"))) {
    const { status, stdout, stderr } = spawnSync("bun", ["scripts/validate-doc-folder.ts", "--workspace"], {
      encoding: "utf-8",
    });
    if (status !== 0) {
      if (stdout) console.log(stdout);
      if (stderr) console.error(stderr);
      Fail("docs/ folder manifest: unmanifested entries present (see output above)");
    } else {
      Pass("docs/ folder manifest: tree matches docs/README.md");
    }
  }

  // T-20261002-011: variant .claude/.gemini settings.json managed hook entries
  // (pm-role-bootstrap, pm-dispatch-gate) must stay in sync with templates/common —
  // a stale hook on 13 variants is exactly the drift class the propagation map exists to close.
  // Remedy: bun scripts/sync-variant-settings.ts
  if (fs.existsSync(path.join("scripts", "sync-variant-settings.ts"))) {
    const { status, stdout, stderr } = spawnSync("bun", ["scripts/sync-variant-settings.ts", "--check"], {
      encoding: "utf-8",
    });
    if (status !== 0) {
      if (stdout) console.log(stdout);
      if (stderr) console.error(stderr);
      Fail("variant settings.json managed-hook drift — run: bun scripts/sync-variant-settings.ts");
    } else {
      Pass("variant settings.json: managed hook entries in sync with templates/common");
    }
  }

  // Variant script drift detection (WARN-only, first-pass heuristic).
  // Flags templates/co-*/scripts files that duplicate templates/common/scripts files by >50% content overlap.
  // See docs/designs/2026-08-16-august-regression-coverage-design.md §2 for design, rationale, and denominator choice.
  function checkVariantScriptDrift() {
    // Build a map of basename -> full path for all templates/common/scripts/**/*.ts
    const commonScriptMap = new Map<string, string>();

    function populateCommonMap() {
      const commonDir = path.join("templates", "common", "scripts");
      if (!fs.existsSync(commonDir)) return;

      function walkDir(dir: string, depth = 0) {
        // Symlink + depth guards (T-20260910-026) — see module-level walkDir().
        if (depth > 64) return;
        for (const entry of fs.readdirSync(dir)) {
          const fullPath = path.join(dir, entry);
          try {
            const st = fs.lstatSync(fullPath);
            if (st.isSymbolicLink()) continue;
            if (st.isDirectory()) {
              walkDir(fullPath, depth + 1);
            } else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts") && !entry.endsWith(".d.ts")) {
              const basename = path.basename(fullPath);
              // Store the first occurrence; later ones are ignored (unlikely in practice)
              if (!commonScriptMap.has(basename)) {
                commonScriptMap.set(basename, fullPath);
              }
            }
          } catch {
            // Ignore transient files
          }
        }
      }
      walkDir(commonDir);
    }

    populateCommonMap();

    // Helper: extract non-blank, non-comment-only trimmed lines
    function getContentLines(content: string): Set<string> {
      const lines = new Set<string>();
      for (const line of content.split("\n")) {
        const trimmed = line.trim();
        // Skip blank lines and comment-only lines
        if (trimmed && !trimmed.startsWith("//") && !trimmed.startsWith("/*") && !trimmed.startsWith("*")) {
          lines.add(trimmed);
        }
      }
      return lines;
    }

    // Helper: compute line-overlap similarity using |intersection| / min(|A|,|B|)
    function computeSimilarity(contentA: string, contentB: string): number {
      const linesA = getContentLines(contentA);
      const linesB = getContentLines(contentB);

      if (linesA.size === 0 || linesB.size === 0) return 0;

      // Compute intersection
      let intersection = 0;
      for (const line of linesA) {
        if (linesB.has(line)) intersection++;
      }

      // Denominator: min(|A|, |B|) to catch copy-paste-then-extend patterns
      const denominator = Math.min(linesA.size, linesB.size);
      return denominator > 0 ? intersection / denominator : 0;
    }

    // Scan templates/co-*/scripts/**/*.ts
    let warnCount = 0;
    const templatesDir = path.join("templates");
    if (fs.existsSync(templatesDir)) {
      for (const variant of fs.readdirSync(templatesDir)) {
        if (!variant.startsWith("co-") || !isCoVariantTracked(variant)) continue;
        const variantScriptsDir = path.join(templatesDir, variant, "scripts");
        if (!fs.existsSync(variantScriptsDir)) continue;

        function walkVariantScripts(dir: string) {
          for (const entry of fs.readdirSync(dir)) {
            const fullPath = path.join(dir, entry);
            try {
              const stat = fs.statSync(fullPath);
              if (stat.isDirectory()) {
                walkVariantScripts(fullPath);
              } else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts") && !entry.endsWith(".d.ts")) {
                const basename = path.basename(fullPath);
                const commonPath = commonScriptMap.get(basename);
                if (commonPath) {
                  let variantContent: string;
                  let commonContent: string;
                  try {
                    variantContent = readUTF8File(fullPath);
                    commonContent = readUTF8File(commonPath);
                  } catch {
                    return;
                  }

                  const similarity = computeSimilarity(commonContent, variantContent);
                  if (similarity > 0.5) {
                    const percent = (similarity * 100).toFixed(1);
                    const remediationNote =
                      "ADR-0050 Part 1: variant-local scripts must not duplicate common/ logic; compose/call common instead.";
                    Warn(
                      `Script drift detected: ${fullPath} (${percent}% similar to ${commonPath}) - ${remediationNote}`,
                    );
                    warnCount++;
                  }
                }
              }
            } catch {
              // Ignore transient files
            }
          }
        }
        walkVariantScripts(variantScriptsDir);
      }
    }

    if (warnCount === 0) {
      Pass("Variant script drift check: no high-similarity duplicates found");
    } else {
      Warn(`Variant script drift check: ${warnCount} match(es) found (WARN-only, first-pass heuristic)`);
    }
  }
  checkVariantScriptDrift();

  // ── 28. Variant audit-hook resolution regression (T-20260910-013) ────────────
  // Standing regression guard for §27's pluggable audit hook. The 2026-09-10
  // project review (finding C1) caught co-safety's declared hook silently
  // no-op'ing because audit.ts hardcoded scripts/audit-variant.ts while the
  // declaration lived elsewhere. §27 is runtime resolution in a *scaffolded
  // project*; this check is its workspace-side twin: for every tracked variant
  // whose variant.json declares an audit-variant hook, verify that
  //   (a) the declared path exists in the variant's template mirror (a scaffolded
  //       project root projects templates/<variant>/ 1:1), and
  //   (b) §27's candidate order (declared → scripts/audit-variant.ts →
  //       scripts/<variant>/audit-variant.ts) still selects the DECLARED path —
  //       a regression that demotes the declared path below the conventional
  //       fallbacks, or a shadowed/duplicate declaration, fails here, and
  //   (c) the hook still LOADS — `bun build` resolves the module graph without
  //       executing top-level side effects (the full run needs a scaffolded
  //       project sandbox, which the workspace root does not provide).
  function checkVariantAuditHookRegression(): void {
    if (!fs.existsSync("templates")) return;
    let declaredHooks = 0;
    for (const variant of fs.readdirSync("templates").filter((d) => d.startsWith("co-") && isCoVariantTracked(d))) {
      const variantDir = path.join("templates", variant);
      const vjPath = path.join(variantDir, "variant.json");
      if (!fs.existsSync(vjPath)) continue;
      let manifest: {
        script_manifest?: { variant_scripts_dir?: string; local?: Array<{ name?: string; path?: string }> };
        name?: string;
      };
      try {
        manifest = JSON.parse(readUTF8File(vjPath));
      } catch {
        continue;
      } // malformed variant.json is variant-json-validator's finding

      const sm = manifest.script_manifest;
      // Declaration signal mirrors §27 exactly: only a script_manifest.local
      // entry named 'audit-variant' DECLARES a hook (that is the sole branch
      // that sets §27's variantDeclaresAuditHook). variant_scripts_dir only
      // contributes a probe candidate — treating its existence as a
      // declaration would fail every scripted variant that never had an
      // audit-variant.ts (co-abap/co-consult/co-game/co-deck false positives,
      // fixed same-day as introduced).
      const declared: string[] = [];
      if (Array.isArray(sm?.local)) {
        for (const entry of sm.local) {
          if (entry?.name === "audit-variant" && typeof entry.path === "string" && entry.path) {
            if (!declared.includes(entry.path)) declared.push(entry.path);
          }
        }
      }
      if (declared.length === 0) continue;

      declaredHooks += declared.length;
      const mirrorPath = path.join(variantDir, declared[0]);
      if (!fs.existsSync(mirrorPath)) {
        Fail(
          `Variant audit-hook regression [${variant}]: variant.json declares audit hook '${declared[0]}' but templates/${variant}/${declared[0]} does not exist — the hook would silently no-op in scaffolded projects (§27)`,
        );
        continue;
      }

      // (b) §27 candidate simulation, in §27's exact order: the
      // variant_scripts_dir probe first, then the declared path, then the
      // conventional fallbacks. A candidate that outranks and shadows the
      // declaration is the regression class this check exists for.
      const candidates: string[] = [];
      if (typeof sm?.variant_scripts_dir === "string" && sm.variant_scripts_dir) {
        candidates.push(path.join(sm.variant_scripts_dir, "audit-variant.ts"));
      }
      candidates.push(
        declared[0],
        path.join("scripts", "audit-variant.ts"),
        path.join("scripts", manifest.name ?? variant, "audit-variant.ts"),
      );
      const selected = candidates.find((c) => fs.existsSync(path.join(variantDir, c)));
      // Compare with separators normalized: path.join emits the OS separator
      // (backslash on Windows) while declared[0] comes verbatim from JSON
      // (forward slashes) — a same-path mismatch here is a false positive,
      // not a real priority regression.
      const norm = (p: string | undefined) => p?.replace(/\\/g, "/");
      if (norm(selected) !== norm(declared[0])) {
        Fail(
          `Variant audit-hook regression [${variant}]: §27 candidate simulation selects '${selected}' instead of declared '${declared[0]}' — declared hooks must keep candidate priority`,
        );
        continue;
      }

      // (c) Load smoke — module graph resolves, zero side effects executed. A
      //     scaffolded project is templates/common with the variant on top, so a
      //     relative import may resolve from either layer. Nothing is written.
      try {
        execFileSync(
          "bun",
          [
            path.join(import.meta.dir, "helpers", "audit-hook-sweep.ts"),
            variantDir,
            path.join("templates", "common"),
            mirrorPath,
          ],
          { stdio: "pipe" },
        );
        Pass(
          `Variant audit-hook regression [${variant}]: declared hook ${declared[0]} resolves, keeps §27 priority, and loads`,
        );
      } catch (e: any) {
        Fail(
          `Variant audit-hook regression [${variant}]: declared hook ${declared[0]} does not load (bun build failed: ${String(e?.stderr ?? e?.message).slice(0, 200)})`,
        );
      }
    }
    if (declaredHooks === 0) {
      Pass(
        "Variant audit-hook regression: no variant.json declares an audit-variant hook (conventional fallback applies)",
      );
    }
  }
  checkVariantAuditHookRegression();

  // ── 29. AGENTS.md §6 skill-table + VERSION_MANIFEST registry coverage (T-20260910-016) ──
  // AGENTS.md §6 presents skill locations as `skills/<name>/` backtick paths and
  // points at docs/VERSION_MANIFEST.md as "the complete registry". Both claims
  // were unenforced: backtick paths rotted after renames/removals, and the
  // manifest's Skills table drifted from the skills/ directory it claims to
  // enumerate (the manifest summary-count drift is T-20260910-028's scope; this
  // check enforces set coverage, which is the §6 contract).
  function checkAgentsMdSkillTable(): void {
    if (!fs.existsSync("AGENTS.md")) return;

    // (a) Every `skills/<name>/` backtick path in AGENTS.md must resolve.
    const agentsMd = readUTF8File("AGENTS.md");
    const backtickRefs = new Set<string>();
    for (const m of agentsMd.matchAll(/`skills\/([A-Za-z0-9_-]+)\/`/g)) {
      backtickRefs.add(m[1]);
    }
    let brokenRefs = 0;
    for (const name of [...backtickRefs].sort()) {
      if (!fs.existsSync(path.join("skills", name, "SKILL.md"))) {
        Fail(
          `AGENTS.md references \`skills/${name}/\` but skills/${name}/SKILL.md does not exist — stale §6 skill-table path`,
        );
        brokenRefs++;
      }
    }
    if (backtickRefs.size > 0 && brokenRefs === 0) {
      Pass(`AGENTS.md skill-table: all ${backtickRefs.size} \`skills/<name>/\` reference(s) resolve`);
    }

    // (b) VERSION_MANIFEST.md Skills rows must cover exactly the skills/ directory.
    //     L1 context has no docs/VERSION_MANIFEST.md — the claim is an L0 §6 contract.
    const manifestPath = path.join("docs", "VERSION_MANIFEST.md");
    if (!fs.existsSync(manifestPath) || !fs.existsSync("skills")) return;
    const manifest = readUTF8File(manifestPath);
    const manifestWorkspaceSkills = new Set<string>();
    for (const m of manifest.matchAll(
      /^\| `?([A-Za-z0-9_-]+)`? \|[^|]*\|[^|]*\| skills\/[A-Za-z0-9_-]+\/SKILL\.md/gm,
    )) {
      manifestWorkspaceSkills.add(m[1]);
    }
    const dirSkills = new Set<string>();
    for (const entry of fs.readdirSync("skills")) {
      if (fs.existsSync(path.join("skills", entry, "SKILL.md"))) dirSkills.add(entry);
    }
    const unregistered = [...dirSkills].filter((s) => !manifestWorkspaceSkills.has(s)).sort();
    const stale = [...manifestWorkspaceSkills].filter((s) => !dirSkills.has(s)).sort();
    for (const s of unregistered) {
      Fail(
        `VERSION_MANIFEST.md Skills registry (AGENTS.md §6 "complete registry") is missing skills/${s}/ — regenerate the manifest or fix the registry row`,
      );
    }
    for (const s of stale) {
      Fail(
        `VERSION_MANIFEST.md Skills registry lists skills/${s}/ which does not exist in skills/ — stale registry row`,
      );
    }
    if (unregistered.length === 0 && stale.length === 0) {
      Pass(`VERSION_MANIFEST.md Skills registry covers skills/ exactly (${dirSkills.size} skill(s))`);
    }
  }
  checkAgentsMdSkillTable();

  // Project CLAUDE.md / GEMINI.md managed-block drift detection (WARN-only, local-only).
  // upgrade-project.ts syncs the COMMON-CLAUDE:START/END and COMMON-GEMINI:START/END managed
  // blocks in each project's CLAUDE.md / GEMINI.md against templates/common/{CLAUDE,GEMINI}.md.
  // If a project's file is ever hand-rewritten without preserving those markers (as happened to
  // co-price and co-abap in 2026-08), upgrade-project.ts silently loses its merge point and the
  // file drifts out of sync forever after. Projects/ is gitignored and not present in CI, so this
  // only runs against whatever `Projects/co-*` checkouts exist on the local machine.
  function checkProjectDocMarkerDrift() {
    const projectsDir = "Projects";
    if (!fs.existsSync(projectsDir)) {
      Pass("Project CLAUDE.md/GEMINI.md marker drift check: Projects/ not present locally, skipped");
      return;
    }

    function countMarkers(filePath: string, markerLabel: string): number {
      if (!fs.existsSync(filePath)) return -1; // file absent, not a drift signal
      try {
        const content = readUTF8File(filePath);
        const matches = content.match(new RegExp(`<!-- ${markerLabel}:START -->`, "g"));
        return matches ? matches.length : 0;
      } catch {
        return -1;
      }
    }

    const expectedClaude = countMarkers(path.join("templates", "common", "CLAUDE.md"), "COMMON-CLAUDE");
    const expectedGemini = countMarkers(path.join("templates", "common", "GEMINI.md"), "COMMON-GEMINI");
    const expectedCodex = countMarkers(path.join("templates", "common", "CODEX.md"), "COMMON-CODEX");

    let warnCount = 0;
    // Fleet membership SSOT (design docs/designs/2026-11-07-fleet-membership-ssot-design.md
    // §5, DEC-20261107-01): fleet members come from lib/fleet.ts listFleetProjects()
    // (Projects/co-* minus the docs/fleet-membership.json exclusions —
    // co-abap-plugin carries no managed-block obligation, A6); no co-
    // prefix filter here. Malformed registry → controlled FAIL (fail-closed,
    // never guess membership from the raw glob).
    let fleetDirs: string[];
    try {
      fleetDirs = listFleetProjects();
    } catch (err) {
      Fail(
        `Project CLAUDE.md/GEMINI.md marker drift check: fleet registry failed to load — ${err instanceof Error ? err.message : String(err)}`,
      );
      return;
    }
    for (const projectDir of fleetDirs) {
      const entry = path.basename(projectDir);

      if (expectedClaude > 0) {
        const actual = countMarkers(path.join(projectDir, "CLAUDE.md"), "COMMON-CLAUDE");
        if (actual >= 0 && actual < expectedClaude) {
          Warn(
            `CLAUDE.md drift: Projects/${entry}/CLAUDE.md has ${actual}/${expectedClaude} COMMON-CLAUDE managed blocks vs templates/common/CLAUDE.md — run 'bun scripts/upgrade-project.ts Projects/${entry}' or verify markers were not stripped by a hand rewrite.`,
          );
          warnCount++;
        }
      }
      if (expectedGemini > 0) {
        const actual = countMarkers(path.join(projectDir, "GEMINI.md"), "COMMON-GEMINI");
        if (actual >= 0 && actual < expectedGemini) {
          Warn(
            `GEMINI.md drift: Projects/${entry}/GEMINI.md has ${actual}/${expectedGemini} COMMON-GEMINI managed blocks vs templates/common/GEMINI.md — run 'bun scripts/upgrade-project.ts Projects/${entry}' or verify markers were not stripped by a hand rewrite.`,
          );
          warnCount++;
        }
      }
      if (expectedCodex > 0) {
        const actual = countMarkers(path.join(projectDir, "CODEX.md"), "COMMON-CODEX");
        if (actual >= 0 && actual < expectedCodex) {
          Warn(
            `CODEX.md drift: Projects/${entry}/CODEX.md has ${actual}/${expectedCodex} COMMON-CODEX managed blocks vs templates/common/CODEX.md — run 'bun scripts/upgrade-project.ts Projects/${entry}' or verify markers were not stripped by a hand rewrite.`,
          );
          warnCount++;
        }
      }
    }

    if (warnCount === 0) {
      Pass("Project CLAUDE.md/GEMINI.md marker drift check: no drift found");
    } else {
      Warn(
        `Project CLAUDE.md/GEMINI.md marker drift check: ${warnCount} project file(s) drifted from the template baseline`,
      );
    }
  }
  checkProjectDocMarkerDrift();

  // Context-document current-state rule (WARN-only, 2026-12-14).
  // Fleet members' docs/*.context.md are current-state documents: dated
  // implementation logs, numbered Wave N markers, post-Wave notes, dated wave
  // markers, and legacy multi-version footers belong in memory/YYYY-MM-DD.md or
  // CHANGELOG.md. Detection is the pure helpers/context-current-state.ts — one
  // derivation shared with validate-templates.ts Check CN-01. Projects/ is
  // gitignored, so L1/L3 copies self-skip; fleet membership comes from
  // listFleetProjects() (linked worktrees and .git-less husk dirs are skipped).
  function checkProjectContextCurrentState() {
    const projectsDir = "Projects";
    if (!fs.existsSync(projectsDir)) {
      Skip("Project context current-state check: Projects/ not present locally, skipped");
      return;
    }

    let fleetDirs: string[];
    try {
      fleetDirs = listFleetProjects();
    } catch (err) {
      Fail(
        `Project context current-state check: fleet registry failed to load — ${err instanceof Error ? err.message : String(err)}`,
      );
      return;
    }

    let scanned = 0;
    let findingCount = 0;
    for (const projectDir of fleetDirs) {
      const docsDir = path.join(projectDir, "docs");
      if (!fs.existsSync(docsDir)) continue;
      let files: string[];
      try {
        files = fs.readdirSync(docsDir).filter((f) => f.endsWith(".context.md"));
      } catch (err) {
        recordSkippedFile(docsDir, err instanceof Error ? err.message : String(err));
        continue;
      }
      for (const file of files) {
        const filePath = path.join(docsDir, file);
        let content: string;
        try {
          content = readUTF8File(filePath);
        } catch (err) {
          recordSkippedFile(filePath, err instanceof Error ? err.message : String(err));
          continue;
        }
        scanned++;
        for (const finding of findContextHistoryFindings(content, filePath)) {
          // Warn() applies the [WARN] label; strip the helper's own prefix.
          Warn(finding.replace(/^\[WARN\]\s*/, ""));
          findingCount++;
        }
      }
    }

    if (findingCount === 0) {
      Pass(`Project context current-state check: ${scanned} context file(s) carry current-state prose only`);
    } else {
      Warn(
        `Project context current-state check: ${findingCount} dated-history finding(s) across ${scanned} context file(s) — move the history to memory/YYYY-MM-DD.md or CHANGELOG.md and keep current-state prose`,
      );
    }
  }
  checkProjectContextCurrentState();

  // Cross-variant context commonization check (INFO-only since 2026-11-06, DEC-20261106-03, first-pass heuristic).
  // Flags docs/<variant>.context.md sections that duplicate the SAME-heading section in
  // another variant's context.md by >50% content overlap — a candidate for promotion into
  // the shared docs/context.md (ADR-0050 Part 3), or extraction into a shared skill if only
  // a subset of variants need it. Mirrors checkVariantScriptDrift()'s similarity heuristic,
  // scoped per markdown section instead of per whole file.
  function checkVariantContextCommonization() {
    const templatesDir = "templates";
    if (!fs.existsSync(templatesDir)) return;

    const variants = fs
      .readdirSync(templatesDir)
      .filter(
        (d) => d.startsWith("co-") && fs.statSync(path.join(templatesDir, d)).isDirectory() && isCoVariantTracked(d),
      );
    if (variants.length < 2) return; // nothing to compare cross-variant

    type Section = { variant: string; heading: string; lines: Set<string> };
    const sections: Section[] = [];

    for (const variant of variants) {
      const docsDir = path.join(templatesDir, variant, "docs");
      if (!fs.existsSync(docsDir)) continue;
      for (const file of fs.readdirSync(docsDir)) {
        if (!file.endsWith(".context.md")) continue;
        const content = stripMarkerZones(readUTF8File(path.join(docsDir, file)));
        for (const { heading, body } of splitIntoSections(content)) {
          const bodyLines = getContentLines(body);
          if (bodyLines.size >= 3) {
            // skip trivial/near-empty sections
            sections.push({ variant, heading, lines: bodyLines });
          }
        }
      }
    }

    // Group by normalized heading — only compare sections that answer the same question.
    const byHeading = new Map<string, Section[]>();
    for (const s of sections) {
      if (!byHeading.has(s.heading)) byHeading.set(s.heading, []);
      byHeading.get(s.heading)!.push(s);
    }

    // Aggregate per heading rather than reporting every pair — a heading shared across
    // N variants produces up to N*(N-1)/2 pairwise matches, which buries the one decision
    // that actually matters ("is this heading common enough to promote?") under noise.
    let flaggedHeadings = 0;
    const totalVariantCount = variants.length;
    for (const [heading, group] of byHeading) {
      const involved = new Set<string>();
      let minSim = 1,
        maxSim = 0;
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          const a = group[i],
            b = group[j];
          if (a.variant === b.variant) continue;
          let intersection = 0;
          for (const line of a.lines) if (b.lines.has(line)) intersection++;
          const denominator = Math.min(a.lines.size, b.lines.size);
          const similarity = denominator > 0 ? intersection / denominator : 0;
          if (similarity > 0.5) {
            involved.add(a.variant);
            involved.add(b.variant);
            minSim = Math.min(minSim, similarity);
            maxSim = Math.max(maxSim, similarity);
          }
        }
      }
      if (involved.size > 0) {
        flaggedHeadings++;
        const range =
          minSim === maxSim
            ? `${(minSim * 100).toFixed(0)}%`
            : `${(minSim * 100).toFixed(0)}-${(maxSim * 100).toFixed(0)}%`;
        const variantList = [...involved].sort().join(", ");
        Info(
          `Context commonization candidate: "${heading}" section is >50% similar (${range} overlap) across ${involved.size}/${totalVariantCount} variants: ${variantList} — consider promoting to docs/context.md if shared by most variants, or a shared skill if only a subset (ADR-0050 Part 3)`,
        );
      }
    }

    if (flaggedHeadings === 0) {
      Pass("Context commonization check: no high-similarity cross-variant sections found");
    } else {
      Info(
        `Context commonization check: ${flaggedHeadings} section heading(s) flagged across variants (INFO-only, first-pass heuristic — see ADR-0050 Part 3 Addendum, DEC-20261106-03)`,
      );
    }
  }
  checkVariantContextCommonization();

  // Stale promoted-content check (WARN-only). Complements checkVariantContextCommonization():
  // that check only compares variants against EACH OTHER, so once a shared section is promoted
  // into the common docs/context.md (ADR-0050 Part 3) and cleaned up in most variants, a single
  // remaining variant-file duplicate falls below the "2+ variants" threshold and goes silently
  // undetected. This check instead compares every docs/<variant>.context.md section directly
  // against templates/common/docs/context.md's own sections — a >50% overlap here means the
  // variant's copy is stale and should simply be deleted (promote-context-section.ts already did
  // the promotion; nothing left to decide).
  // v2.44.0: COMMON-CONTEXT marker zones are stripped from variant copies before
  // section-splitting (stripMarkerZones, helpers/context-sections.ts 1.7.0) — zone
  // content is the sanctioned ADR-0062 delivery channel whose drift dev-sync Step
  // 4.55 already gates, not a promotion leftover. Duplicates OUTSIDE a zone still
  // warn (spec: docs/designs/2026-09-25-variant-hygiene-batch-design.md, R2).
  function checkStalePromotedContent() {
    const commonContextPath = path.join("templates", "common", "docs", "context.md");
    if (!fs.existsSync(commonContextPath)) return;

    const templatesDir = "templates";
    if (!fs.existsSync(templatesDir)) return;
    const variants = fs
      .readdirSync(templatesDir)
      .filter(
        (d) => d.startsWith("co-") && fs.statSync(path.join(templatesDir, d)).isDirectory() && isCoVariantTracked(d),
      );
    if (variants.length === 0) return;

    const commonSections = splitIntoSections(readUTF8File(commonContextPath));
    const commonByHeading = new Map<string, Set<string>>();
    for (const { heading, body } of commonSections) {
      const bodyLines = getContentLines(body);
      if (bodyLines.size >= 3) commonByHeading.set(heading, bodyLines);
    }
    if (commonByHeading.size === 0) return;

    let flaggedCount = 0;
    for (const variant of variants) {
      const docsDir = path.join(templatesDir, variant, "docs");
      if (!fs.existsSync(docsDir)) continue;
      for (const file of fs.readdirSync(docsDir)) {
        if (!file.endsWith(".context.md")) continue;
        const filePath = path.join(docsDir, file);
        const content = stripMarkerZones(readUTF8File(filePath));
        for (const { heading, body } of splitIntoSections(content)) {
          const commonLines = commonByHeading.get(heading);
          if (!commonLines) continue;
          const variantLines = getContentLines(body);
          if (variantLines.size < 3) continue;
          let intersection = 0;
          for (const line of variantLines) if (commonLines.has(line)) intersection++;
          const denominator = Math.min(variantLines.size, commonLines.size);
          const similarity = denominator > 0 ? intersection / denominator : 0;
          if (similarity > 0.5) {
            flaggedCount++;
            Warn(
              `Stale promoted content: ${filePath} § "${heading}" is ${(similarity * 100).toFixed(0)}% similar to the already-promoted docs/context.md § "${heading}" — this variant copy is likely a leftover duplicate and should be removed (ADR-0050 Part 3)`,
            );
          }
        }
      }
    }

    if (flaggedCount === 0) {
      Pass("Stale promoted content check: no variant sections duplicate already-promoted common content");
    } else {
      Warn(
        `Stale promoted content check: ${flaggedCount} variant section(s) duplicate content already promoted to docs/context.md (WARN-only — see ADR-0050 Part 3)`,
      );
    }
  }
  checkStalePromotedContent();

  // Script sync: validated by bun scripts/propagate-to-templates.ts --dry-run --domain scripts
  checkL2VariantIntegrity();
  checkVariantContextGuidelinesSection();
  checkVariantAgentSections();
  checkVariantSkillSections();
  checkVariantJsonSchema();
  checkTemplateDependencyMirror();
}

// Workspace root detection: presence of CONSTITUTION.md (and absence of variant.json)
// distinguishes the governance root from generated project copies.
const IS_WORKSPACE_ROOT = fs.existsSync("CONSTITUTION.md") && !fs.existsSync("variant.json");

// ── Scaffold variant/context invariants (v2.83.0, 2026-12-22 design) ─────────
// Root: new-project must retain variant.json, every variant context.md Agents
// table must list the delivered common platform agents, and QA/review-cycle
// iteration limits must agree on the canonical 2. Project: a scaffolded project
// must carry its variant.json manifest.
if (IS_WORKSPACE_ROOT) {
  const retention = newProjectVariantJsonRetentionIssues();
  if (retention.length > 0) {
    for (const issue of retention) {
      Fail(`Scaffold invariant scaffold-variant-json-retention: ${issue}`);
    }
  } else {
    Pass("Scaffold invariant scaffold-variant-json-retention: new-project retains variant.json");
  }

  let contextChecked = 0;
  let contextBad = 0;
  if (fs.existsSync("templates")) {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync("templates", { withFileTypes: true });
    } catch (err) {
      recordSkippedFile("templates", err instanceof Error ? err.message : String(err));
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith("co-") || isTransientTestFixture(entry.name)) continue;
      const rel = `templates/${entry.name}/docs/${entry.name}.context.md`;
      if (!fs.existsSync(rel)) continue;
      contextChecked++;
      let content = "";
      try {
        content = fs.readFileSync(rel, "utf-8");
      } catch (err) {
        recordSkippedFile(rel, err instanceof Error ? err.message : String(err));
        continue;
      }
      const missing = findMissingCommonAgentContextRows(content);
      if (missing.length > 0) {
        contextBad++;
        Fail(
          `Scaffold invariant context-common-agents: ${rel} Agents tables miss delivered common agent rows: ${missing.join(", ")} (expected ${REQUIRED_CONTEXT_COMMON_AGENTS.join(", ")})`,
        );
      }
    }
  }
  if (contextChecked > 0 && contextBad === 0) {
    Pass(
      `Scaffold invariant context-common-agents: ${contextChecked} variant context doc(s) list common platform agents`,
    );
  }

  const qaRels = new Set<string>([
    "agents/pm.md",
    "templates/common/agents/pm.md",
    "templates/common/docs/governance/agents/workflows.md",
    "templates/common/docs/phase-definitions.md",
  ]);
  if (fs.existsSync("templates")) {
    for (const entry of fs.readdirSync("templates", { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith("co-") || isTransientTestFixture(entry.name)) continue;
      qaRels.add(`templates/${entry.name}/agents/pm.md`);
      qaRels.add(`templates/${entry.name}/docs/phase-definitions.md`);
      qaRels.add(`templates/${entry.name}/docs/${entry.name}.context.md`);
    }
  }
  let qaChecked = 0;
  let qaBad = 0;
  for (const rel of qaRels) {
    if (!fs.existsSync(rel)) continue;
    qaChecked++;
    let content = "";
    try {
      content = fs.readFileSync(rel, "utf-8");
    } catch (err) {
      recordSkippedFile(rel, err instanceof Error ? err.message : String(err));
      continue;
    }
    for (const finding of findQaIterationLimitFindings(rel, content)) {
      qaBad++;
      Fail(
        `Scaffold invariant qa-iteration-consistency: ${finding.path}:${finding.line} declares "${finding.match}" but the canonical QA/review-cycle limit is ${CANONICAL_QA_ITERATION_LIMIT}`,
      );
    }
  }
  if (qaChecked > 0 && qaBad === 0) {
    Pass(
      `Scaffold invariant qa-iteration-consistency: canonical QA limit ${CANONICAL_QA_ITERATION_LIMIT} across ${qaChecked} document(s)`,
    );
  }
} else if (fs.existsSync(path.join("docs", "context.md"))) {
  if (fs.existsSync("variant.json")) {
    Pass("Scaffold invariant project-variant-manifest: variant.json present");
  } else {
    Fail(
      "Scaffold invariant project-variant-manifest: variant.json is missing from this scaffolded project — variant overlay/cleanup dropped the identity manifest; restore it from the variant template or re-run upgrade-project",
    );
  }
}

// ── Tracked node_modules guard (T-20261009-005 follow-through; design
//    2026-10-09-scaffold-package-merge-and-baseline-surfacing-design.md D4) ─────
// The 2026-10-08 incident (7b154db3, reverted cfa72c07) committed a node_modules
// SYMLINK through the dir-only .gitignore hole. The slash-less ignore entry closed
// the ignore gap; this check makes any tracked node_modules path a hard FAIL so a
// `git add -A` recurrence surfaces in the battery instead of in CI.
{
  const ls = Bun.spawnSync(["git", "ls-files"], { stdout: "pipe", stderr: "pipe" });
  if (ls.exitCode === 0) {
    const tracked = new TextDecoder()
      .decode(ls.stdout)
      .split("\n")
      .filter((f) => f === "node_modules" || f.startsWith("node_modules/"));
    if (tracked.length > 0) {
      Fail(
        `Tracked node_modules paths present (${tracked.length}): ${tracked.slice(0, 5).join(", ")}${tracked.length > 5 ? " …" : ""} — untrack them (git rm -r --cached) before landing; .gitignore cannot be trusted for this tree`,
      );
    } else {
      Pass("Tracked node_modules guard: clean");
    }
  } else {
    Warn("Tracked node_modules guard skipped (git ls-files failed — not a git worktree?)");
  }
}

// ── hermetic-test-roots (v2.66.0; T-20261110-012 Scope C-C) ──────────────────
// Workspace root only, WARN-only: tests must not derive the workspace root from
// process.cwd(). Tracked files only (git ls-files), so scratch trees never warn.
if (IS_WORKSPACE_ROOT) {
  const ls = Bun.spawnSync(["git", "ls-files", "--", "tests", "templates"], { stdout: "pipe", stderr: "pipe" });
  if (ls.exitCode === 0) {
    const files = new TextDecoder().decode(ls.stdout).split("\n").filter(isContractTestPath);
    const hits: string[] = [];
    for (const rel of files) {
      try {
        for (const line of findCwdRootAssignments(fs.readFileSync(rel, "utf8"))) hits.push(`${rel}:${line}`);
      } catch {
        // unreadable (deleted in the worktree) — not a contract violation
      }
    }
    if (hits.length > 0) {
      Warn(
        `hermetic-test-roots: ${hits.length} cwd-derived workspace root(s) in tests — ${hits.slice(0, 5).join(", ")}${hits.length > 5 ? " …" : ""} — derive the root from the test file location (import.meta.dir), not process.cwd()`,
      );
    } else {
      Pass(`hermetic-test-roots: clean (${files.length} test file(s) scanned)`);
    }
  } else {
    Warn("hermetic-test-roots skipped (git ls-files failed — not a git worktree?)");
  }
}

// ── Hub-resolve checker (v2.61.0; hub-consolidation design §2.4 leg 3 / §7.3) ─
// Workspace root only (the registry lives in docs/workspace-schema.json, which
// project contexts do not carry at this path). For each variant template
// variant.json with a hub.consumes block, resolve registry entries per domain
// and verify the declared minimum_version against the canonical entry version.
// entries[] empty + consumes present → WARN (soak: minimum_version is
// unresolved until promotion batches B-D land registry rows); real violations
// FAIL once populated; malformed registry shape FAILs (fail-closed). Additive
// only — validate-templates.ts carries the same three legs as template-side
// FAILs via the shared helper (helpers/hub-topology.ts).
if (IS_WORKSPACE_ROOT && fs.existsSync(path.join("docs", "workspace-schema.json"))) {
  const loaded = loadHubTopology(".");
  if (!loaded.ok) {
    if (loaded.error !== "absent-file" && loaded.error !== "absent-section") {
      Fail(`hub-resolve: ${loaded.error}`);
    }
    // absent file/section (legacy checkout): the registry has not landed here — skip silently
  } else {
    const topology = loaded.topology!;
    const shapeErrors = validateHubTopologyShape(topology);
    for (const e of shapeErrors) {
      Fail(
        `hub-resolve: hub_topology registry malformed: ${e} — reconcile the hand-maintained root + L1 schema pair in the same commit`,
      );
    }
    const consumers = loadConsumingVariants(".");
    const entriesCount = Array.isArray(topology.entries) ? topology.entries.length : 0;
    if (shapeErrors.length === 0 && consumers.length > 0 && entriesCount === 0) {
      Warn(
        `hub-resolve: ${consumers.length} variant.json hub.consumes declaration(s) but hub_topology.entries is empty — minimum_version unresolved until promotion batches B-D land registry rows (declared soak, hub-consolidation design §12 Phase 1)`,
      );
    }
    const leg = checkConsumerMinimumVersions(topology, consumers);
    for (const f of leg.fails) Fail(`hub-resolve: ${f}`);
    for (const w of leg.warns) Warn(`hub-resolve: ${w}`);
    if (shapeErrors.length === 0 && leg.fails.length === 0 && leg.warns.length === 0) {
      Pass(
        `hub-resolve: ${consumers.length} consuming variant(s) resolved against ${entriesCount} registry entr(ies) — no violations`,
      );
    }
  }
}

// ── Docs relative-link gate (design-foundation v1.2 PR-2; T-20261004-024) ─────
// design-foundation.md §8 previously shipped a stale project path and rotted
// under review-only checking (stale path fixed in PR #1102). Spawn the existing
// validator — the same gate dev-sync runs as pre-flight — in BOTH scopes:
// default (docs/ root-level files plus templates/common/docs/** recursive, with
// the documented post-scaffold resolution allowance) and --all (every docs/
// subdirectory: adr/, designs/, architecture/, governance/ — T-20261004-024
// retired the historical-rot carve-out by repairing all of it; the deep scan
// exits 0 and is enforced here so the count cannot regrow). Workspace-root
// only: the validator is hard-scoped to the L0 docs layout, so project (L2)
// contexts self-skip.
if (IS_WORKSPACE_ROOT && fs.existsSync(path.join("scripts", "validate-docs-links.ts"))) {
  const linkScopes: Array<{ args: string[]; label: string }> = [
    { args: [], label: "relative links in docs/ root and templates/common/docs resolve" },
    { args: ["--all"], label: "deep scan (--all): all docs/ relative links resolve" },
  ];
  for (const scope of linkScopes) {
    const { status, stdout, stderr } = spawnSync("bun", ["scripts/validate-docs-links.ts", ...scope.args], {
      encoding: "utf-8",
    });
    if (status !== 0) {
      if (stdout) console.log(stdout);
      if (stderr) console.error(stderr);
      Fail(
        `docs link validation failed (scope: ${scope.args.join(" ") || "default"}) — run scripts/validate-docs-links.ts ${scope.args.join(" ")} for details`,
      );
    } else {
      Pass(`Docs link gate: ${scope.label}`);
    }
  }
}

// Check: Agent files must have a non-empty ## Required Tools section (workspace root only)
if (IS_WORKSPACE_ROOT && fs.existsSync("agents")) {
  const agentFiles = fs
    .readdirSync("agents")
    .filter((f) => f.endsWith(".md") && f !== "_COMMON.md" && f !== "README.md");
  let missingSection = 0;
  let emptySection = 0;
  for (const file of agentFiles) {
    const filePath = path.join("agents", file);
    const content = readUTF8File(filePath);
    const sectionIdx = content.indexOf("## Required Tools");
    if (sectionIdx === -1) {
      Fail(`Agent file missing Required Tools section: ${file}`);
      missingSection++;
    } else {
      // Check if the section has any table rows: look for a '|' line after the header
      const afterSection = content.slice(sectionIdx + "## Required Tools".length);
      const hasTableRow = /^\|[^|]+\|/m.test(afterSection.split(/^##\s/m)[0]);
      if (!hasTableRow) {
        Warn(`Agent Required Tools section is empty: ${file}`);
        emptySection++;
      }
    }
  }
  if (missingSection === 0 && emptySection === 0) {
    Pass("Agent Required Tools sections: all present");
  }
  // Fail() is the sole increment for the error summary (v2.69.0 double-count
  // sweep); the old `errors += missingSection` epilogue double-counted.
}

// Check: AGENTS.md PM Direct Execution Scope synced to templates/co-*/AGENTS.md (workspace root only)
if (IS_WORKSPACE_ROOT && fs.existsSync("AGENTS.md")) {
  const agentsMdContent = readUTF8File("AGENTS.md");
  const hasPmScope = agentsMdContent.includes("### PM Direct Execution Scope");
  if (hasPmScope) {
    const templatesDir = "templates";
    let syncWarnings = 0;
    let checkedVariants = 0;
    if (fs.existsSync(templatesDir)) {
      for (const entry of fs.readdirSync(templatesDir)) {
        if (!entry.startsWith("co-") || !isCoVariantTracked(entry)) continue;
        const variantAgentsMd = path.join(templatesDir, entry, "AGENTS.md");
        if (!fs.existsSync(variantAgentsMd)) continue;
        const variantContent = readUTF8File(variantAgentsMd);
        // Only check variants that have a pm agent entry
        const hasPmEntry =
          /\|\s*pm\s*\|/.test(variantContent) || /pm\.md/.test(variantContent) || /\*\*pm\*\*/.test(variantContent);
        if (!hasPmEntry) continue;
        checkedVariants++;
        if (!variantContent.includes("### PM Direct Execution Scope")) {
          Warn(`AGENTS.md PM Direct Execution Scope not synced to: templates/${entry}/AGENTS.md`);
          syncWarnings++;
        }
        // Check for §-numbered structure and VARIANT-* placeholder markers (required for l3-to-variant-pipeline.ts injection)
        const requiredMarkers = [
          "VARIANT-AGENTS-START",
          "VARIANT-AGENT-DETAILS-START",
          "VARIANT-DISPATCH-TRIGGERS-START",
          "VARIANT-PHASE-GATE-START",
          "VARIANT-SUBAGENT-ROSTER-START",
          "VARIANT-ROLE-BOUNDARY-START",
        ];
        const missingMarkers = requiredMarkers.filter((m) => !variantContent.includes(`<!-- ${m} -->`));
        if (missingMarkers.length > 0) {
          Fail(
            `templates/${entry}/AGENTS.md missing VARIANT-* markers: ${missingMarkers.join(", ")} — regenerate using L0 workspace script: regenerate-agents-md.ts --variant ${entry}`,
          );
          syncWarnings++;
        }
        if (
          !variantContent.includes("## §1:") ||
          !variantContent.includes("## §3:") ||
          !variantContent.includes("## §5:")
        ) {
          Fail(
            `templates/${entry}/AGENTS.md missing §-numbered section structure (§1/§3/§5) — regenerate using L0 workspace script: regenerate-agents-md.ts --variant ${entry}`,
          );
          syncWarnings++;
        }
      }
    }
    if (syncWarnings === 0) {
      Pass("AGENTS.md PM Direct Scope: synced");
    }
  }
}

// Check: Workspace root should not contain stray test artifacts or unauthorized files
if (IS_WORKSPACE_ROOT) {
  // Windows reserved device names. Observed producers (2026-08-21): a `bun build` whose output
  // path resolved to `nul` left a physical file inside templates/co-deck/, which — gitignored
  // and thus invisible to review — copyDir shipped into every scaffold from that variant.
  // The sweep below therefore covers tracked trees, not just untracked scratch dirs.
  const WINDOWS_DEVICE_NAMES = new Set([
    "nul",
    "NUL",
    "con",
    "CON",
    "prn",
    "PRN",
    "aux",
    "AUX",
    "com1",
    "com2",
    "com3",
    "com4",
    "com5",
    "com6",
    "com7",
    "com8",
    "com9",
    "COM1",
    "COM2",
    "COM3",
    "COM4",
    "COM5",
    "COM6",
    "COM7",
    "COM8",
    "COM9",
    "lpt1",
    "lpt2",
    "lpt3",
    "lpt4",
    "lpt5",
    "lpt6",
    "lpt7",
    "lpt8",
    "lpt9",
    "LPT1",
    "LPT2",
    "LPT3",
    "LPT4",
    "LPT5",
    "LPT6",
    "LPT7",
    "LPT8",
    "LPT9",
  ]);

  let strayFound = 0;
  try {
    const schemaRaw = readUTF8File(path.join("docs", "workspace-schema.json"));
    const schema = JSON.parse(schemaRaw);
    // Fail-loud guard (T-20260909-006 / T-20260909-021): an empty-allowlist fallback
    // here would flag every tracked root item as stray, burying the real problem
    // (schema drift) under misleading per-file errors. Missing schema or a missing
    // rootAllowlist block is a governance-file defect and must fail the audit.
    const rootAllowlist = schema?.rootAllowlist;
    if (!rootAllowlist || !Array.isArray(rootAllowlist.files) || !Array.isArray(rootAllowlist.dirs)) {
      Fail(
        "docs/workspace-schema.json does not define a valid rootAllowlist ({files: [], dirs: []}) — add it to the schema; refusing to scan with an empty allowlist",
      );
      strayFound++;
      throw new Error("rootAllowlist missing — stray-artifact check aborted");
    }
    const allowedFiles: string[] = rootAllowlist.files;
    const allowedDirs: string[] = rootAllowlist.dirs;

    // Only scan git-tracked top-level items — ignore untracked local directories (e.g. test projects)
    const gitLsResult = spawnSync("git", ["ls-files", "--cached"], { encoding: "utf-8" });
    const trackedItems = new Set(
      (gitLsResult.stdout || "")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((f) => f.split("/")[0]),
    );
    const items = fs.readdirSync(".");
    for (const item of items) {
      // Check and auto-delete Windows device name artifacts regardless of tracking status
      if (WINDOWS_DEVICE_NAMES.has(item)) {
        try {
          let rmResult = spawnSync("bash", ["-c", 'rm -f -- "$1"', "rm", item], { encoding: "utf-8" });
          // Shell-free fallback — never interpolate filenames into a command line
          if (rmResult.status !== 0) {
            try {
              fs.rmSync(item, { force: true });
              rmResult = { ...rmResult, status: 0, stderr: "" };
            } catch (e) {
              rmResult = { ...rmResult, status: 1, stderr: String(e) };
            }
          }
          if (rmResult.status === 0) {
            Warn(`Auto-deleted Windows device name artifact: ${item} (external tool wrote to Git Bash "nul" filename)`);
            continue;
          } else {
            Fail(`Windows device name artifact '${item}' could not be deleted: ${rmResult.stderr}`);
            strayFound++;
          }
        } catch (e) {
          Fail(`Windows device name artifact '${item}' could not be deleted: ${e}`);
          strayFound++;
        }
      }

      // Skip untracked local items entirely
      if (!trackedItems.has(item)) continue;
      const isDir = fs.statSync(item).isDirectory();
      if (isDir) {
        if (!allowedDirs.includes(item)) {
          // Exception: valid project directories (have AGENTS.md or variant.json)
          const hasAgentsMd = fs.existsSync(path.join(item, "AGENTS.md"));
          const hasVariantJson = fs.existsSync(path.join(item, "variant.json"));
          if (hasAgentsMd || hasVariantJson) {
            // Valid project directory — skip
            continue;
          }
          Fail(`Stray directory in workspace root: ${item} (not in rootAllowlist — check workspace-schema.json)`);
          strayFound++;
        }
      } else {
        if (!allowedFiles.includes(item)) {
          Fail(`Stray file in workspace root: ${item} (not in rootAllowlist — move to tests/ or scripts/)`);
          strayFound++;
        }
      }
    }
    // Sweep RECURSIVELY into local project directories too. The root-level loop above only
    // sees './nul'; in practice these artifacts land inside scaffolded project dirs (observed
    // 2026-08-21 in two of six freshly scaffolded projects), where nothing ever cleaned them.
    // They then block deletion of the whole directory from PowerShell — Remove-Item resolves
    // 'nul' to the Win32 device rather than the file — which is the actual user-visible pain.
    // Depth matters: a device-name file at ANY depth blocks deleting every parent above it,
    // so a one-level sweep would leave the same symptom one directory down.
    // No repo script writes '> nul' (verified by full-tree scan; Check "nul redirect" below
    // now enforces that), so the producer is an external tool and cannot be fixed at the
    // source from here — sweeping is what makes recurrence self-healing.
    // Closes Layer 3 of the 2026-08-07 meeting
    // (memory/archive/meeting-2026-08-07-prevent-nul-file-creation.md).
    const SWEEP_SKIP_DIRS = new Set(["node_modules", ".git", ".venv", ".bun", "dist", "build", ".next", "coverage"]);
    let nestedSwept = 0;
    const sweepDeviceNames = (dir: string, depth: number): void => {
      if (depth > 8) return; // guard against pathological trees / symlink loops
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const entryPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (SWEEP_SKIP_DIRS.has(entry.name)) continue;
          sweepDeviceNames(entryPath, depth + 1);
          continue;
        }
        if (!WINDOWS_DEVICE_NAMES.has(entry.name)) continue;
        // Shell-free: never interpolate the filename into a command line. Pass a
        // FORWARD-SLASH path: Git Bash's rm treats backslashes as escapes/quoting quirks.
        // Trust only the exit status for success — fs.existsSync() is unreliable here
        // because Win32 device-name resolution makes it return true for paths that
        // no longer exist (and false for backslash forms that do). Observed live:
        // rm exited 0 and the file was gone, yet existsSync(path.join(...)) was true,
        // producing a false "could not be auto-deleted" warning.
        const posixPath = entryPath.split(path.sep).join("/");
        const rm = spawnSync("bash", ["-c", 'rm -f -- "$1"', "rm", posixPath], { encoding: "utf-8" });
        if (rm.status === 0) {
          Warn(`Auto-deleted Windows device name artifact: ${entryPath} (blocks directory deletion from PowerShell)`);
          nestedSwept++;
        } else {
          Warn(
            `Windows device name artifact '${entryPath}' could not be auto-deleted — remove it from Git Bash with: rm -f -- "${posixPath}"`,
          );
        }
      }
    };
    // Sweep EVERY top-level directory, tracked or not. Tracked trees matter as much as
    // untracked ones — a device-name file inside templates/ is gitignored (the template's
    // own .gitignore lists NUL), so it never shows in git status, yet the scaffold's
    // copyDir ignores .gitignore and ships it into every project made from that variant.
    // That exact case (templates/co-deck/nul, created 2026-08-17, propagated into every
    // co-deck scaffold) is why this sweep covers templates/ now.
    for (const item of fs.readdirSync(".")) {
      if (item.startsWith(".") || SWEEP_SKIP_DIRS.has(item)) continue;
      let isDir = false;
      try {
        isDir = fs.statSync(item).isDirectory();
      } catch {
        continue;
      }
      if (isDir) sweepDeviceNames(item, 1);
    }
    if (strayFound === 0 && nestedSwept === 0) {
      Pass("Workspace root is clean from stray test artifacts");
    }
  } catch (_e) {
    // Fail-loud (T-20260909-006): a missing/unparseable schema silently disabled the
    // stray-artifact check. The schema is a required governance file at the workspace
    // root — skipping the check quietly is how drift ships.
    if (_e instanceof Error && _e.message === "rootAllowlist missing — stray-artifact check aborted") {
      // Fail already recorded where the invalid allowlist was detected.
    } else {
      Fail(
        `Could not read/parse docs/workspace-schema.json for stray-artifact check: ${_e instanceof Error ? _e.message : String(_e)}`,
      );
      strayFound++;
    }
  }
}

// Check: `> nul` redirect linting — prevent the artifact at the source
// Layer 4 of the 2026-08-07 meeting (memory/archive/meeting-2026-08-07-prevent-nul-file-creation.md).
// The sweep above is remediation; this is prevention. On Windows, `> nul` / `2> nul` in a shell
// context can materialize a physical file named `nul` that then blocks deleting the whole
// directory tree from PowerShell. CONSTITUTION.md §8 bans the pattern outright: use
// `> /dev/null 2>&1` in Bash, or `$null` / `Out-Null` in PowerShell.
//
// A full-tree scan on 2026-08-21 found zero violations in workspace source, so this check starts
// clean and exists to keep it that way. Scanning is limited to executable file types — .md is
// deliberately excluded because the governance docs quote the banned pattern in order to ban it.
// Comment lines are stripped before matching for the same reason (audit.ts's own comments above
// discuss `> nul` at length).
if (!LIFECYCLE_ONLY) {
  const NUL_REDIRECT = /(?:^|[^\w/])(?:[12]|&)?>\s*nul(?![\w./\\-])/i;
  /** Display form of the banned redirect, constructed so no line of this file contains
   *  the contiguous sequence — the lint must never match its own diagnostic (design
   *  2026-11-09-delivered-scripts-strict-profile-design §4.1). Correctness no longer
   *  depends on any ignore marker's line position. */
  const NUL_REDIRECT_DISPLAY = [">", "nul"].join(" ");
  // .bat/.cmd are excluded: cmd.exe `>nul` redirects to the NUL *device* and
  // can never materialize a file named `nul` — the hazard this lint targets
  // only exists in POSIX shells (bash creates a literal file). Flagging the
  // idiomatic Windows batch redirect was a false positive (observed on
  // co-architect's setup.bat, 2026-08-29).
  const LINT_EXTS = [".ts", ".js", ".mjs", ".sh", ".ps1"];
  const LINT_SKIP_DIRS = new Set([
    "node_modules",
    ".git",
    ".venv",
    ".bun",
    "dist",
    "build",
    ".next",
    "coverage",
    "Projects",
  ]);
  const LINT_ROOTS = ["scripts", "templates", ".githooks", "tests"];

  /** Strip line comments so prose *about* the banned pattern isn't mistaken for a use of it.
   * Trailing \r is removed first: under core.autocrlf checkouts lines end CRLF, and the
   * end-anchors below would otherwise fail to match, leaving comments unstripped. */
  const stripComment = (line: string): string =>
    line
      .replace(/\r$/, "")
      .replace(/^\s*(?:\/\/|#|<#|\*).*$/, "")
      .replace(/\s+(?:\/\/|#)\s.*$/, "");

  let nulLintHits = 0;
  let nulLintScanned = 0;
  const lintDir = (dir: string, depth: number): void => {
    if (depth > 10) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (LINT_SKIP_DIRS.has(entry.name)) continue;
        lintDir(entryPath, depth + 1);
        continue;
      }
      const isHook = dir.includes(".githooks");
      if (!isHook && !LINT_EXTS.some((ext) => entry.name.endsWith(ext))) continue;
      let content: string;
      try {
        content = fs.readFileSync(entryPath, "utf-8");
      } catch {
        continue;
      }
      nulLintScanned++;
      content.split("\n").forEach((line, i) => {
        // Escape hatch for lines that must quote shell syntax containing the
        // banned pattern (sanctioned marker; this file itself no longer needs it).
        if (line.includes("nul-lint-ignore")) return;
        if (NUL_REDIRECT.test(stripComment(line))) {
          Fail(
            `Banned '${NUL_REDIRECT_DISPLAY}' redirect at ${entryPath}:${i + 1} — creates an undeletable Windows device-name file. Use '> /dev/null 2>&1' (Bash) or '$null' / 'Out-Null' (PowerShell).`,
          );
          nulLintHits++;
        }
      });
    }
  };
  for (const root of LINT_ROOTS) {
    if (fs.existsSync(root)) lintDir(root, 1);
  }
  if (nulLintHits === 0) {
    Pass(`'${NUL_REDIRECT_DISPLAY}' redirect check: no banned redirects found (${nulLintScanned} files scanned)`);
  }
}

// Check: templates/ artifact hygiene — flag dependency/build residue at the SOURCE.
// On 2026-09-24 an 18 MB node_modules/ tree (a vite dev dependency) plus a dist/ directory
// were found inside templates/co-design/playground/ — someone had run `bun install` in the
// playground during template development, and both sat invisibly (gitignored, 0 tracked
// files) until manual cleanup. Downstream purge defenses already exist at the delivery
// points (scripts/helpers/scaffold-markers.ts NEW_PROJECT_COPY_SKIP_ENTRIES /
// L3_COMMON_OVERLAY_EXCLUDE, scripts/new-project.ts purge SKIP set ~line 766,
// scripts/create-l3-scaffold.ts COMMON_OVERLAY_EXCLUDE), so nothing user-facing breaks —
// but nothing flagged accumulation at the source, and detection required a human noticing
// disk growth. This check closes that gap. It is deliberately READ-ONLY and Warn-only: a
// name match cannot distinguish untracked residue from content a future template
// legitimately tracks, so auto-delete here could destroy tracked content (unlike the
// device-name sweep above, whose targets carry no legitimate content by definition).
// DIRECTORIES only, per Amendment 1 (2026-09-24) of
// docs/designs/2026-09-24-template-hygiene-audit-design.md: an earlier draft also flagged
// artifact FILES (bun.lock, bun.lockb, package-lock.json, propagation-map.json), but those
// basenames are TRACKED, maintained template assets — templates/common/bun.lock (kept
// current by dependabot sync, commit 7df3b437), templates/common/scripts/
// propagation-map.json (PM-03 propagation feature, commit 60686c8f), and
// templates/co-game/projects/*/bun.lock (game-project template content, commit d551e96a);
// the same basenames are also tracked at the workspace root. Flagging them Warned on
// legitimate content on every run. Do NOT re-add file names without re-checking
// `git ls-files templates/` first.
// TODO(promotion): promote Warn -> Fail after one soak period if recurrence is observed
// (docs/designs/2026-09-24-template-hygiene-audit-design.md, Decision 2 as amended).
// The fs.existsSync guard is CRITICAL, not cosmetic: variant projects (L2/L3) have no
// templates/ directory and this core script must stay byte-identical across tiers, so the
// check must no-op silently wherever templates/ is absent.
if (!LIFECYCLE_ONLY && fs.existsSync("templates")) {
  // Local Set, not an import of NEW_PROJECT_COPY_SKIP_ENTRIES: delivery-exclusion and
  // source-hygiene are different semantics. All five entries appear in new-project.ts's
  // purge SKIP set above; .git is deliberately NOT flagged (it cannot occur nested
  // without a deliberate submodule). Re-derive consistency against the downstream lists
  // when editing either side: scaffold-markers.ts NEW_PROJECT_COPY_SKIP_ENTRIES (~line
  // 240) and L3_COMMON_OVERLAY_EXCLUDE (~line 233), plus the purge SKIP set.
  const TEMPLATE_ARTIFACT_DIRS = new Set(["node_modules", "dist", "build", ".venv", ".bun"]);
  let templateArtifactWarns = 0;
  const sweepTemplateArtifacts = (dir: string, depth: number): void => {
    if (depth > 8) return; // guard against pathological trees / symlink loops (mirrors the sweep above)
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const entryPath = path.join(dir, entry.name);
      if (!entry.isDirectory()) continue;
      if (TEMPLATE_ARTIFACT_DIRS.has(entry.name)) {
        // Flag the topmost occurrence only — node_modules/ alone can hold 10k+
        // entries, so Warn once and do NOT descend (mirrors SWEEP_SKIP_DIRS above).
        Warn(
          `Template artifact directory: ${entryPath} — remove it (never run package-manager installs inside templates/; artifacts ship into every scaffolded project)`,
        );
        templateArtifactWarns++;
        continue;
      }
      sweepTemplateArtifacts(entryPath, depth + 1);
    }
  };
  // Iterate templates/ entries — never hardcode variant names, so future variants are
  // covered without touching this check.
  sweepTemplateArtifacts("templates", 1);
  if (templateArtifactWarns === 0) {
    Pass("Template artifact hygiene: no dependency/build artifacts in templates/");
  }
}

// Check: L0 Leakage (CONSTITUTION.md references in templates)
if (!LIFECYCLE_ONLY && fs.existsSync("templates")) {
  let leakageErrors = 0;
  // Pattern + occurrence-scoped scan shared with new-project.ts's scaffold
  // sanitizer (helpers/l0-ref-policy.ts).
  const SKIP_DIRS = new Set(["node_modules", ".git", ".bun"]);
  const checkLeakage = (dir: string) => {
    for (const item of fs.readdirSync(dir)) {
      const itemPath = path.join(dir, item);
      const stat = fs.statSync(itemPath);
      if (stat.isDirectory()) {
        if (SKIP_DIRS.has(item)) continue;
        const dirName = path.basename(itemPath);
        if (dirName.startsWith("co-") && !isCoVariantTracked(dirName)) continue;
        checkLeakage(itemPath);
      } else if (stat.isFile() && itemPath.endsWith(".md")) {
        const content = readUTF8File(itemPath);
        // Occurrence-scoped exemption (T-20260912-006): an intentional-duplicate
        // marker exempts only the line carrying it (its `source:` attribution
        // legitimately names docs/constitution/) — the rest of the file is still
        // scanned. The previous whole-file exemption let real leaks hide in any
        // file that also happened to carry a marker (e.g. the templates/common
        // docs/context.md version footer leaking CONSTITUTION.md §8.15).
        for (const { lineNo } of findL0LeakLines(content)) {
          Fail(`L0 Leakage: ${itemPath}:${lineNo} contains unauthorized reference to CONSTITUTION`);
          leakageErrors++;
        }
      }
    }
  };
  checkLeakage("templates");
  if (leakageErrors === 0) {
    Pass("L0 Leakage check: no unauthorized CONSTITUTION references in templates");
  }

  // v1.107.0 (2026-11-14, spec docs/designs/2026-11-14-consult-output-destination-and-constitution-refs-ruling.md
  //          §5-item4, U-20261113-010): scan-scope extension — .ts and .json under templates/ join the
  //          L0 Leakage sweep (WARN severity first per the ruling's soak-before-FAIL posture). .ts lines
  //          carrying the l0-functional: marker are exempt (functional root-detection guards);
  //          .json files in the functional-registry exemption set are skipped (their CONSTITUTION.md
  //          values are read by code). The .md arm above keeps its ERROR severity.
  const codeLeakWarn = (msg: string) => {
    Warn(`L0 Leakage (code/json scan): ${msg}`);
  };
  const CODE_SKIP_DIRS = new Set(["node_modules", ".git", ".bun"]);
  const JSON_FILE_EXEMPT = new Set(["workspace-schema.json", "propagation-map.json"]);
  const functionalMarker = /\/\/ l0-functional:/;
  let codeLeakWarns = 0;
  const walkCodeLeak = (dir: string): void => {
    for (const item of fs.readdirSync(dir)) {
      const itemPath = path.join(dir, item);
      const stat = fs.statSync(itemPath);
      if (stat.isDirectory()) {
        if (CODE_SKIP_DIRS.has(item)) continue;
        const dirName = path.basename(itemPath);
        if (dirName.startsWith("co-") && !isCoVariantTracked(dirName)) continue;
        walkCodeLeak(itemPath);
      } else if (stat.isFile() && (itemPath.endsWith(".ts") || itemPath.endsWith(".json"))) {
        const content = readUTF8File(itemPath);
        const isJson = itemPath.endsWith(".json");
        for (const { lineNo, line } of findL0LeakLines(content)) {
          if (isJson && JSON_FILE_EXEMPT.has(path.basename(itemPath))) continue;
          if (functionalMarker.test(line)) continue;
          codeLeakWarn(
            `${itemPath}:${lineNo} carries an unannotated CONSTITUTION reference (WARN soak — annotate with // l0-functional: if functional, or remove the reference)`,
          );
          codeLeakWarns++;
        }
      }
    }
  };
  for (const root of ["templates"]) {
    if (fs.existsSync(root)) walkCodeLeak(root);
  }
  if (codeLeakWarns === 0) {
    Pass("L0 Leakage code/json extension: no unannotated CONSTITUTION references under templates");
  }
}

// Check: GitHub Actions workflow permission hygiene (workspace root and templates)
if (!LIFECYCLE_ONLY) {
  const workflowDirs = [".github/workflows"];
  if (fs.existsSync("templates")) {
    workflowDirs.push("templates/common/.github/workflows");
  }
  let permChecked = 0;
  let permErrors = 0;
  for (const wfDir of workflowDirs) {
    if (!fs.existsSync(wfDir)) continue;
    for (const item of fs.readdirSync(wfDir)) {
      if (!item.endsWith(".yml") && !item.endsWith(".yaml")) continue;
      const wfPath = path.join(wfDir, item);
      // Skip comment-only lines so commented-out examples don't trigger
      const content = readUTF8File(wfPath)
        .split(String.fromCharCode(10))
        .filter((l: string) => !l.trimStart().startsWith("#"))
        .join(String.fromCharCode(10));
      permChecked++;
      if (/permissions:[\s\S]{0,60}(all|write-all)|write-all/i.test(content)) {
        Fail(`Workflow permission over-grant: ${wfPath} requests write-all/all permissions`);
        permErrors++;
      } else if (!/permissions:/.test(content)) {
        Warn(`Workflow without explicit permissions block (defaults may over-grant): ${wfPath}`);
      }
    }
  }
  if (permChecked > 0 && permErrors === 0) {
    Pass(`Workflow permission hygiene: ${permChecked} workflow files checked, no write-all grants`);
  }
}

// Check: L0-only agent files should not exist in templates/co-*/agents/
if (fs.existsSync("templates")) {
  const L0_ONLY_AGENTS = ["lifecycle-manager.md"];
  let l0OnlyErrors = 0;
  const templatesDir = "templates";

  for (const entry of fs.readdirSync(templatesDir)) {
    if (!entry.startsWith("co-") || !isCoVariantTracked(entry)) continue;
    const variantAgentsDir = path.join(templatesDir, entry, "agents");
    if (!fs.existsSync(variantAgentsDir)) continue;

    for (const l0OnlyAgent of L0_ONLY_AGENTS) {
      const agentPath = path.join(variantAgentsDir, l0OnlyAgent);
      if (fs.existsSync(agentPath)) {
        Fail(
          `L0-only agent: ${l0OnlyAgent} found in templates/${entry}/agents/ - this agent should only exist at workspace root (agents/)`,
        );
        l0OnlyErrors++;
      }
    }
  }

  if (l0OnlyErrors === 0) {
    Pass("L0-only agent check: no L0-only agents found in templates/co-*/agents/");
  }
}

// Check: Template scripts must retain executable bit
if (fs.existsSync("templates")) {
  let executableErrors = 0;
  const checkExecutable = (dir: string) => {
    const SKIP_DIRS = new Set(["node_modules", ".git", ".bun"]);
    for (const item of fs.readdirSync(dir)) {
      if (SKIP_DIRS.has(item)) continue;
      const itemPath = path.join(dir, item);
      const stat = fs.statSync(itemPath);
      if (stat.isDirectory()) {
        checkExecutable(itemPath);
      } else if (stat.isFile()) {
        if (item.endsWith(".sh") || item.endsWith(".ps1")) {
          try {
            const out = execFileSync("git", ["ls-files", "--stage", itemPath.replace(/\\/g, "/")], {
              encoding: "utf-8",
            });
            if (out.startsWith("100644")) {
              Fail(`Template script lost executable bit: ${itemPath}`);
              executableErrors++;
            }
          } catch (e) {
            // Ignore if file is untracked or git command fails
          }
        }
      }
    }
  };
  checkExecutable("templates");
  if (executableErrors === 0) {
    Pass("Templates executable bit check: all scripts retain executable bit");
  }
}

// Check: templates/VERSION must have a corresponding git tag
// v2.72.0 (T-20261127-006, spec docs/designs/2026-11-27-version-advance-lane-coverage-design.md
// §4.3): the existence-only check passed through the entire 2026-11-08 → 11-27 window
// while 238 commits moved templates/ (the release-layer version-advance defect). After
// the tag is confirmed, the check now compares tree state: git diff --name-only
// template-v<VERSION> HEAD -- templates/ non-empty → Warn naming the drift count and
// the release procedure (bump templates/VERSION — feat → minor, fix/docs → patch —
// then bun scripts/tag-template.ts). Warn, not Fail, BY DESIGN: the tag publishes only
// after a merge lands on main, so a Fail would deadlock every ordinary templates/**
// landing (the fixing PR can never carry its own tag); the per-landing bump discipline
// is enforced separately by lifecycle-sync-audit Check J2 (release-pending WARN) and
// Check J1 (per-file version bumps, ERROR). An empty diff → Pass naming the tag as
// current.
if (fs.existsSync("templates")) {
  const versionFile = "templates/VERSION";
  if (fs.existsSync(versionFile)) {
    try {
      const version = readUTF8File(versionFile).trim();
      const tagOut = execFileSync("git", ["tag", "-l", `template-v${version}`], { encoding: "utf-8" }).trim();
      if (tagOut === "") {
        Warn(
          `Template version ${version} in templates/VERSION has no corresponding git tag. Run: bun scripts/tag-template.ts`,
        );
      } else {
        const driftOut = execFileSync(
          "git",
          ["diff", "--name-only", `template-v${version}`, "HEAD", "--", "templates/"],
          { encoding: "utf-8" },
        ).trim();
        if (driftOut === "") {
          Pass(`Template version tag: template-v${version} published and current (no templates/ drift since the tag)`);
        } else {
          const driftCount = driftOut.split("\n").length;
          Warn(
            `Template release stale: template-v${version} is published but ${driftCount} file(s) under templates/ changed since the tag. ` +
              "Cut the release: bump templates/VERSION (feat → minor, fix/docs → patch) then run: bun scripts/tag-template.ts",
          );
        }
      }
    } catch (e) {
      Warn(`Could not verify template version tag: ${e}`);
    }
  }
}

// Check: shellcheck on .sh files (optional — warn only if shellcheck not installed)
{
  const shFiles = fs.existsSync("scripts")
    ? fs
        .readdirSync("scripts")
        .filter((f) => f.endsWith(".sh"))
        .map((f) => `scripts/${f}`)
    : [];
  if (shFiles.length > 0) {
    try {
      execFileSync(process.platform === "win32" ? "where" : "which", ["shellcheck"], { stdio: "ignore" });
      // shellcheck available
      let scErrors = 0;
      for (const shFile of shFiles) {
        try {
          execFileSync("shellcheck", ["--shell=bash", shFile], { encoding: "utf-8", stdio: "pipe" });
        } catch (e: any) {
          Fail(`shellcheck: ${shFile}\n${e.stdout || e.message}`);
          scErrors++;
        }
      }
      if (scErrors === 0) Pass(`shellcheck: all ${shFiles.length} shell scripts passed`);
    } catch {
      Warn("shellcheck not installed — skipping shell lint (install via: brew install shellcheck)");
    }
  }
}

// Check: Platform parity (ADR-0033) - L0 → L1/L2 file synchronization
if (!LIFECYCLE_ONLY && fs.existsSync(path.join("scripts", "test-platform-parity.ts"))) {
  const parityCheck = await $`bun ${path.join("scripts", "test-platform-parity.ts")}`.quiet().nothrow();
  if (parityCheck.exitCode === 0) {
    Pass("Platform parity: L0 → L1/L2 files in sync");
  } else if (parityCheck.exitCode === 2) {
    Warn("Platform parity: warnings detected (run with --verbose for details)");
  } else {
    // Fail() is the sole increment (v2.73.0 double-count sweep) — the old bare
    // `errors++` after this Fail() double-counted the single parity failure.
    Fail("Platform parity: L0 → L1/L2 files out of sync (run: bun scripts/test-platform-parity.ts --verbose)");
  }
}

// Check: pm.md consistency (L0 → L1 → L2 alignment)
if (!LIFECYCLE_ONLY && IS_WORKSPACE_ROOT) {
  function checkPmConsistency(): boolean {
    const l0PmPath = "agents/pm.md";
    const l1PmPath = "templates/common/agents/pm.md";

    if (!fs.existsSync(l0PmPath) || !fs.existsSync(l1PmPath)) {
      return true; // Not applicable
    }

    const l0Content = readUTF8File(l0PmPath);
    const l1Content = readUTF8File(l1PmPath);

    // Extract YAML frontmatter sections
    const extractYamlSection = (content: string, sectionStart: string, sectionEnd: string): string => {
      const startIdx = content.indexOf(sectionStart);
      if (startIdx === -1) return "";
      const endIdx = content.indexOf(sectionEnd, startIdx);
      if (endIdx === -1) return "";
      return content.slice(startIdx, endIdx + sectionEnd.length);
    };

    // Extract core YAML fields from L0 (excluding L0-only fields)
    const l0YamlMatch = l0Content.match(/^---\n([\s\S]+?)\n---/);
    if (!l0YamlMatch) {
      Fail("L0 pm.md: missing YAML frontmatter");
      return false;
    }
    const l0Yaml = l0YamlMatch[1];

    // L1 YAML should have L1-only fields: formal_name, multi-line description
    const l1YamlMatch = l1Content.match(/^---\n([\s\S]+?)\n---/);
    if (!l1YamlMatch) {
      Fail("L1 pm.md: missing YAML frontmatter");
      return false;
    }
    const l1Yaml = l1YamlMatch[1];

    // Check for L1-only fields presence
    if (!l1Yaml.includes("formal_name:")) {
      Fail('L1 pm.md: missing L1-only field "formal_name"');
      return false;
    }

    // Check that L0-only fields are NOT in L1
    const l0OnlyFields = ["lifecycle:", "role:"];
    for (const field of l0OnlyFields) {
      const fieldRegex = new RegExp(`^${field}`, "m");
      if (fieldRegex.test(l1Yaml)) {
        Fail(`L1 pm.md: contains L0-only field "${field}" - should be removed`);
        return false;
      }
    }

    // L1 extends pattern validation (ADR-0033)
    // L1 can use pure YAML extends pattern OR VARIANT-SECTION markers
    const l1Parsed = parsePmMd(l1PmPath);

    // Define required variant sections for L2 validation (used below)
    const requiredVariantSections = ["governance-workflow", "agent-roster", "dispatch-protocol"];

    if (l1Parsed.isValid && l1Parsed.extendsPath) {
      // L1 uses new extends pattern - validate YAML fields only
      Pass("L1 pm.md: uses YAML extends pattern (ADR-0033)");

      // Check that extends points to L0
      // l1Parsed.extendsPath is absolute path, extract filename to check
      const extendsBasename = path.basename(l1Parsed.extendsPath);
      if (extendsBasename !== "pm.md" || !l1Parsed.extendsPath.includes("agents")) {
        Fail(`L1 pm.md: extends should point to "../../agents/pm.md" or "../../../agents/pm.md"`);
        return false;
      }

      // Check for remove_sections if present
      if (Object.keys(l1Parsed.variantOverrides).length > 0) {
        Pass("L1 pm.md: has remove_sections configured");
      }
    } else {
      // Legacy L1 pattern - require VARIANT-SECTION markers
      for (const section of requiredVariantSections) {
        const marker = `<!-- VARIANT-SECTION: ${section} -->`;
        const endMarker = `<!-- END VARIANT-SECTION -->`;
        if (!l1Content.includes(marker) || !l1Content.includes(endMarker)) {
          Fail(`L1 pm.md: missing VARIANT-SECTION markers for "${section}"`);
          return false;
        }
      }
    }

    // Check L2 variants
    const templatesDir = "templates";
    if (fs.existsSync(templatesDir)) {
      const variants = fs
        .readdirSync(templatesDir)
        .filter(
          (d) => d.startsWith("co-") && fs.statSync(path.join(templatesDir, d)).isDirectory() && isCoVariantTracked(d),
        );

      for (const variant of variants) {
        const l2PmPath = path.join(templatesDir, variant, "agents", "pm.md");
        if (!fs.existsSync(l2PmPath)) continue;

        const l2Content = readUTF8File(l2PmPath);

        const hasVariantOverrides = l2Content.includes("variant_overrides:");
        const hasExtendsPattern = l2Content.includes("extends:");
        const isResolved = l2Content.startsWith("# @resolved-from:");
        if (!hasVariantOverrides && !hasExtendsPattern && !isResolved) {
          // L2 should have VARIANT-SECTION markers (if not using extends: skeleton)
          for (const section of requiredVariantSections) {
            const marker = `<!-- VARIANT-SECTION: ${section} -->`;
            if (!l2Content.includes(marker)) {
              Fail(`L2 ${variant}/agents/pm.md: missing VARIANT-SECTION marker for "${section}"`);
              return false;
            }
          }
        }

        // L2 should NOT have full L0 content (line count check)
        const l2Lines = l2Content.split("\n").length;
        if (l2Lines >= 200) {
          Fail(`L2 ${variant}/agents/pm.md: ${l2Lines} lines (too long - may contain L0 duplication bug)`);
          return false;
        }

        // L2 YAML should NOT have L0-only fields, except `lifecycle:` for variants
        // whose nested agents/domains/** and agents/_shared/** trees are full
        // agent definitions carrying lifecycle frontmatter with
        // docs/lifecycle/agents/ governance records (e.g. co-safety) — see
        // docs/architecture/extends-pattern.md schema table. Note: co-safety
        // does NOT ship a recursive validate-agents.ts (the delivered script is
        // a project-cwd flat scan of agents/); template-side recursive
        // enforcement of scalar tier + body completeness lives in
        // validate-templates.ts `agent-quality-recursive` (T-20261027-001).
        const variantsAllowingLifecycle = new Set(["co-safety"]);
        // `role:` is allowed where the variant's roster schema requires it: every
        // other top-level agent of that variant declares it, so a registry built
        // from agent frontmatter would otherwise miss the PM.
        const l2AgentsDir = path.join(templatesDir, variant, "agents");
        const siblings = fs
          .readdirSync(l2AgentsDir)
          .filter((f) => f.endsWith(".md") && f !== "pm.md" && !f.startsWith("README"));
        const rosterDeclaresRole =
          siblings.length > 0 &&
          siblings.every((f) => /^---\r?\n(?:(?!---)[^\n]*\n)*?role:/.test(readUTF8File(path.join(l2AgentsDir, f))));
        const l2OnlyFields = l0OnlyFields.filter(
          (f) =>
            !(f === "lifecycle:" && variantsAllowingLifecycle.has(variant)) && !(f === "role:" && rosterDeclaresRole),
        );
        const l2YamlMatch = l2Content.match(/^---\n([\s\S]+?)\n---/);
        if (l2YamlMatch) {
          const l2Yaml = l2YamlMatch[1];
          for (const field of l2OnlyFields) {
            const fieldRegex = new RegExp(`^${field}`, "m");
            if (fieldRegex.test(l2Yaml)) {
              Fail(`L2 ${variant}/agents/pm.md: contains L0-only field "${field}"`);
              return false;
            }
          }

          // L2 YAML variant_overrides validation (if present)
          if (l2Yaml.includes("variant_overrides:")) {
            const parsed = parsePmMd(l2PmPath);
            if (parsed.isValid && Object.keys(parsed.variantOverrides).length > 0) {
              Pass(`L2 ${variant}/agents/pm.md: has valid variant_overrides`);

              // With YAML variant_overrides, VARIANT-SECTION markers are no longer required
              // in L2 files, so we don't warn about them missing.
            } else {
              Warn(`L2 ${variant}/agents/pm.md: variant_overrides field present but parsing failed`);
            }
          }
        }
      }
    }

    Pass("pm.md consistency: L0 → L1 → L2 alignment verified");
    return true;
  }

  const pmConsistencyPass = checkPmConsistency();
  if (!pmConsistencyPass) {
    // Fail() is the sole increment (v2.73.0 double-count sweep) — every false
    // return in checkPmConsistency() is preceded by a Fail() call; the old bare
    // `errors++` here double-counted that single failure.
  }
}

// 27. Variant-specific audit checks
// Hook path resolution: the pluggable audit hook may live at the scripts root
// (scripts/audit-variant.ts — the original convention) or nested under the
// variant's own scripts directory (e.g. co-safety declares
// scripts/co-safety/audit-variant.ts via variant.json's script_manifest /
// variant_scripts_dir). Probe candidates in order — declared path first, then
// the conventional locations — so the hook actually executes instead of
// silently no-op'ing. A declared-but-missing hook WARNs rather than passes
// silently.
let variantAuditPath: string | null = null;
let variantDeclaresAuditHook = false;
{
  const auditHookCandidates: string[] = [];
  let variantName: string | null = null;
  if (fs.existsSync(path.join("variant.json"))) {
    try {
      const variantManifest = JSON.parse(readUTF8File(path.join("variant.json")));
      const scriptManifest = variantManifest?.script_manifest;
      if (scriptManifest) {
        if (typeof scriptManifest.variant_scripts_dir === "string" && scriptManifest.variant_scripts_dir) {
          auditHookCandidates.push(path.join(scriptManifest.variant_scripts_dir, "audit-variant.ts"));
        }
        if (Array.isArray(scriptManifest.local)) {
          for (const entry of scriptManifest.local) {
            if (entry?.name === "audit-variant" && typeof entry.path === "string" && entry.path) {
              auditHookCandidates.push(entry.path);
              variantDeclaresAuditHook = true;
            }
          }
        }
      }
      if (typeof variantManifest?.name === "string" && variantManifest.name) {
        variantName = variantManifest.name;
      }
    } catch {
      // Malformed variant.json — fall through to conventional path probing.
    }
  }
  auditHookCandidates.push(path.join("scripts", "audit-variant.ts"));
  if (variantName) {
    auditHookCandidates.push(path.join("scripts", variantName, "audit-variant.ts"));
  }
  variantAuditPath = auditHookCandidates.find((p) => fs.existsSync(p)) ?? null;
}
if (variantAuditPath) {
  console.log(`\n${CYAN}🔄 Running variant-specific audit checks via ${variantAuditPath}...${RESET}`);
  try {
    execFileSync("bun", [variantAuditPath], { stdio: "inherit" });
    Pass("Variant-specific audit checks passed");
  } catch (e) {
    Fail("Variant-specific audit checks failed");
  }
} else if (variantDeclaresAuditHook) {
  Warn(
    "variant.json declares an audit-variant hook but no candidate file exists (checked variant.json-declared path, scripts/audit-variant.ts, scripts/<variant>/audit-variant.ts) — variant-specific audit checks skipped",
  );
}

// 28. Standing variant audit-hook regression check (T-20260910-013)
// Section 27 only runs when the audit itself executes inside a variant (variant.json in
// CWD). At the L0 workspace scope nothing executed the hooks a variant declares via
// script_manifest.local, so a hook that stopped resolving or started crashing went
// unnoticed until someone ran an in-variant audit. This standing check sweeps every
// templates/*/variant.json: each declared audit-variant hook must resolve to a file AND
// execute cleanly (spawned the same way section 27 runs it, from the workspace root).
// U-20261104-001: in a variant/PROJECT layout there are no templates/co-* manifests,
// but §27 above may have resolved and executed the project's own variant.json
// audit-variant hook. When the sweep finds zero template hooks AND §27 executed a
// hook, the standing regression check already ran there — emit a PASS noting the
// coverage instead of the legacy permanent false-positive WARN.
{
  const templatesDir = path.join("templates");
  if (fs.existsSync(templatesDir)) {
    const sweep = collectTemplateAuditHooks(templatesDir);
    for (const hook of sweep.hooks) {
      if (!fs.existsSync(hook.resolvedPath)) {
        Fail(
          `Variant audit hook regression: ${hook.variant}/variant.json declares audit-variant hook at '${hook.declaredPath}' but templates/${hook.variant}/${hook.declaredPath} does not exist`,
        );
        continue;
      }
      const { status, stdout, stderr } = spawnSync("bun", [hook.resolvedPath], { encoding: "utf-8", timeout: 120_000 });
      // A hook delivered scaffold-only is part of the variant's application (design D4). A
      // template never installs that application, so such a hook cannot pass here. §28 still
      // checks that it loads, and a scaffolded project runs it (§27).
      const hookTemplate = path.join(templatesDir, hook.variant);
      const appHook = Object.entries(VARIANT_DELIVERY[hook.variant] ?? {}).some(
        ([claim, kind]) => kind === "scaffold-only" && claim.endsWith("/") && hook.declaredPath.startsWith(claim),
      );
      if (status !== 0 && appHook && !fs.existsSync(path.join(hookTemplate, "node_modules"))) {
        Skip(
          `Variant audit hook: ${hook.variant} (${hook.declaredPath}) belongs to the variant's application, which a template does not install — not verified here; run it in a scaffolded project`,
        );
      } else if (status !== 0) {
        if (stdout) console.log(stdout);
        if (stderr) console.error(stderr);
        Fail(
          `Variant audit hook regression: ${hook.variant} hook (${hook.declaredPath}) exited with status ${status} — the hook must execute cleanly`,
        );
      } else {
        Pass(`Variant audit hook: ${hook.variant} (${hook.declaredPath}) resolves and executes`);
      }
    }
    if (sweep.hooks.length === 0) {
      if (variantAuditPath) {
        Pass(
          `Variant audit hook regression: no templates/co-* manifest declares an audit-variant hook — the root variant.json hook (${variantAuditPath}) was already resolved and executed by §27 (U-20261104-001)`,
        );
      } else {
        Warn("No variant declares an audit-variant hook in script_manifest.local — nothing to regression-check");
      }
    }
  }
}

// 29. AGENTS.md §6 skill-table integrity (T-20260910-016)
// §6 embeds a curated skill table whose Location column names backtick paths
// (`skills/<name>/`), and declares docs/VERSION_MANIFEST.md the complete registry of all
// workspace-level skills. Neither claim was machine-checked: a renamed/removed skill left a
// dead row in AGENTS.md, and a new skills/ directory could exist without any registry row.
{
  const agentsMdPath = path.join("AGENTS.md");
  if (fs.existsSync(agentsMdPath)) {
    const agentsMd = readUTF8File(agentsMdPath);
    const sectionMatch = agentsMd.match(/^## §6: Skills[\s\S]*?(?=^## §7:)/m);
    if (!sectionMatch) {
      Warn("AGENTS.md §6: Skills section not found — skill-table integrity check skipped");
    } else {
      // 29a. Every backtick `skills/...` path referenced in §6 must resolve on disk.
      // Placeholder patterns like `skills/<name>/SKILL.md` are documentation, not paths.
      const section = sectionMatch[0];
      const backtickPaths = [...section.matchAll(/`(skills\/[^`]+)`/g)].map((m) => m[1]);
      const uniquePaths = [...new Set(backtickPaths)].filter(
        (p) => !p.includes("<") && !p.includes("$") && !p.includes("*"),
      );
      let badPaths = 0;
      for (const p of uniquePaths) {
        const skillName = p.split("/")[1];
        const ok = p.endsWith("/SKILL.md") ? fs.existsSync(p) : fs.existsSync(path.join(p, "SKILL.md"));
        if (!ok) {
          Fail(`AGENTS.md §6 references '${p}' but skills/${skillName}/SKILL.md does not exist on disk`);
          badPaths++;
        }
      }
      if (badPaths === 0 && uniquePaths.length > 0) {
        Pass(`AGENTS.md §6 skill paths: all ${uniquePaths.length} referenced skill path(s) resolve`);
      }

      // 29b. Registry ↔ directory parity: VERSION_MANIFEST.md is declared the complete
      // registry, so every skills/ directory must have a row there, and every
      // VERSION_MANIFEST row pointing into skills/ must exist on disk.
      const manifestPath = path.join("docs", "VERSION_MANIFEST.md");
      if (fs.existsSync(manifestPath)) {
        const manifestMd = readUTF8File(manifestPath);
        const manifestSkills = new Set<string>();
        for (const line of manifestMd.split("\n")) {
          if (!line.startsWith("|")) continue; // Skills table rows only
          // Workspace rows only — the Location cell must be exactly skills/<name>/SKILL.md
          // (common-template rows point at templates/common/skills/... and platform rows
          // at .claude|.gemini|.agents/skills/..., which are different inventories).
          const cell = line.match(/\|\s*skills\/([A-Za-z0-9][A-Za-z0-9._-]*)\/SKILL\.md\s*\|/);
          if (cell) manifestSkills.add(cell[1]);
        }
        const diskSkills = fs
          .readdirSync("skills", { withFileTypes: true })
          .filter((e) => e.isDirectory() && fs.existsSync(path.join("skills", e.name, "SKILL.md")))
          .map((e) => e.name);
        const notInManifest = diskSkills.filter((s) => !manifestSkills.has(s));
        const notOnDisk = [...manifestSkills].filter((s) => !fs.existsSync(path.join("skills", s, "SKILL.md")));
        for (const s of notOnDisk) {
          Fail(
            `VERSION_MANIFEST.md lists skill '${s}' but skills/${s}/SKILL.md does not exist — regenerate the manifest`,
          );
        }
        if (notInManifest.length > 0) {
          Fail(
            `skills/ has ${notInManifest.length} skill(s) missing from docs/VERSION_MANIFEST.md (declared complete registry): ${notInManifest.join(", ")} — regenerate the manifest from the live skills/ tree`,
          );
        }
        if (notInManifest.length === 0 && notOnDisk.length === 0) {
          Pass(`VERSION_MANIFEST.md ↔ skills/ parity: ${diskSkills.length} workspace skill(s) match the registry`);
        }
      } else {
        Warn("docs/VERSION_MANIFEST.md not found — registry parity check skipped");
      }
    }
  }
}

// ── Spec Registry Checks (--spec-check mode) ─────────────────────
// ADR-0055 Stage 2 (2026-08-23): relevance check is FAIL; stale/missing-spec stay WARN.
// NOTE: guarded by SPEC_CHECK alone (not !LIFECYCLE_ONLY) because dev-sync.ts's
// only call site passes --spec-check --lifecycle-only together; gating on
// !LIFECYCLE_ONLY here made this block permanently unreachable.
if (SPEC_CHECK) {
  // Validate exemption codes (runs whenever SPEC_CHECK is active OR if codes were provided without --spec-check)
  if (SPEC_EXEMPT_CODES.length > 0) {
    const invalidCodes = SPEC_EXEMPT_CODES.filter((c) => !SPEC_EXEMPT_CATEGORIES[c]);
    if (invalidCodes.length > 0) {
      Fail(
        `Invalid --spec-exempt code(s): ${invalidCodes.join(", ")} — valid codes: E1 (memory-log), E2 (changelog), E3 (hotfix-typo), E4 (pure-readme), E5 (sync-only) (docs/governance/agents/execution-plan-templates.md §5.1.1)`,
      );
      // Skip the rest of spec-check on invalid codes (the Fail alone produces exit 1)
      // Note: we must exit the SPEC_CHECK block early here
    } else {
      console.log(
        "── spec relevance EXEMPT: " +
          SPEC_EXEMPT_CODES.map((c) => `${c} (${SPEC_EXEMPT_CATEGORIES[c]})`).join(", ") +
          " ──",
      );
    }
  }

  // Only proceed if exemption codes were valid (or none provided)
  const invalidCodes = SPEC_EXEMPT_CODES.filter((c) => !SPEC_EXEMPT_CATEGORIES[c]);
  if (invalidCodes.length === 0) {
    const SPEC_REGISTRY = path.join("docs", "specs", "registry.json");
    if (!fs.existsSync(SPEC_REGISTRY)) {
      Warn("Spec registry not found at docs/specs/registry.json — run: bun scripts/spec-register.ts to initialize");
    } else {
      interface SpecEntry {
        id: string;
        file: string;
        status: string;
        created: string;
        last_updated: string;
      }
      interface Registry {
        specs: SpecEntry[];
      }
      const registry: Registry = JSON.parse(readUTF8File(SPEC_REGISTRY));

      // Check 1: modified code files with no associated spec
      let changedFiles: string[] = [];
      try {
        const { stdout } = await $`git diff --name-only HEAD`.quiet().nothrow();
        changedFiles = stdout.toString().trim().split("\n").filter(Boolean);
      } catch (err) {
        console.error(`[audit] Error: ${err}`);
      }

      const codeChangedDirs = ["scripts/", "templates/", "agents/"];
      const changedCode = changedFiles.filter((f) => codeChangedDirs.some((d) => f.startsWith(d)));
      const changedSpecArea = changedFiles.some((f) => f.startsWith("docs/specs/") || f.startsWith("docs/designs/"));
      if (changedCode.length > 0) {
        const RECENT_DAYS = 7;
        const now = Date.now();
        const recentActiveSpec = registry.specs.some((s) => {
          if (s.status !== "approved" && s.status !== "implemented") return false;
          const updated = Date.parse(s.last_updated);
          return !isNaN(updated) && now - updated <= RECENT_DAYS * 86400 * 1000;
        });
        // Relevance is diff-recency-based, not true per-file spec-to-code mapping
        // (out of scope for this pass — see docs/designs/2026-08-16-spec-registry-enforcement-design.md).
        const relevant = changedSpecArea || recentActiveSpec;
        if (!relevant) {
          if (SPEC_EXEMPT_CODES.length > 0 && SPEC_EXEMPT_CODES.every((c) => SPEC_EXEMPT_CATEGORIES[c])) {
            console.log("ℹ️  spec relevance check skipped (exempt)");
          } else {
            Fail(
              `Spec check: ${changedCode.length} code file(s) changed but no recent/relevant spec activity (diff doesn't touch docs/specs|docs/designs, and no approved/implemented spec updated within ${RECENT_DAYS}d) — consider running the brainstorming skill or spec-register.ts`,
            );
          }
        } else {
          Pass("Spec check: code changes covered by spec registry activity");
        }
      }

      // Check 2: stale approved specs (approved but not implemented after 14 days)
      const STALE_DAYS = 14;
      const now = Date.now();
      const staleSpecs = registry.specs.filter((s) => {
        if (s.status !== "approved") return false;
        const created = Date.parse(s.created);
        return !isNaN(created) && now - created > STALE_DAYS * 86400 * 1000;
      });
      if (staleSpecs.length > 0) {
        for (const s of staleSpecs) {
          Warn(
            `Spec check: "${s.id}" has been approved for >${STALE_DAYS} days without implementation — update status or implement`,
          );
        }
      } else if (registry.specs.length > 0) {
        Pass("Spec check: no stale approved specs");
      }

      // Check 3: spec file existence
      let missingSpecFiles = 0;
      for (const s of registry.specs) {
        if (!fs.existsSync(s.file)) {
          Warn(`Spec check: registered spec file missing: ${s.file} (id: ${s.id})`);
          missingSpecFiles++;
        }
      }
      if (missingSpecFiles === 0 && registry.specs.length > 0) {
        Pass(`Spec check: all ${registry.specs.length} spec file(s) exist`);
      }

      // Check 4 (T-20261003-013): status vocabulary — the registry previously accepted
      // out-of-enum casts (superseded/planned/designed) that no gate saw, and a
      // `superseded` row without a successor pointer could strand forever.
      const SPEC_STATUS_VOCABULARY = [
        "draft",
        "proposed",
        "approved",
        "planned",
        "implemented",
        "superseded",
        "drifted",
        "archived",
      ];
      const badStatus = registry.specs.filter((s) => !SPEC_STATUS_VOCABULARY.includes(s.status));
      if (badStatus.length > 0) {
        for (const s of badStatus) {
          Fail(
            `Spec check: "${s.id}" carries illegal status "${s.status}" (legal: ${SPEC_STATUS_VOCABULARY.join("|")}) — fix via spec-register.ts --update`,
          );
        }
      }
      const supersededNoPointer = registry.specs.filter(
        (s) => s.status === "superseded" && !(s as { superseded_by?: string }).superseded_by,
      );
      if (supersededNoPointer.length > 0) {
        for (const s of supersededNoPointer) {
          Fail(`Spec check: "${s.id}" is superseded but has no superseded_by pointer — record the successor spec id`);
        }
      }
      if (badStatus.length === 0 && supersededNoPointer.length === 0 && registry.specs.length > 0) {
        Pass(`Spec check: all ${registry.specs.length} spec status(es) within the vocabulary`);
      }

      // Check 5 (T-20261005-002): canonical id order — concurrent registrations
      // merge cleanly only while every writer inserts content-derived (sorted);
      // a hand-spliced or tail-appended file breaks that model. The next
      // spec-register write canonicalizes the array (saveRegistry re-sorts).
      const orderViolation = canonicalOrderViolation(registry.specs);
      if (orderViolation) {
        Fail(
          `Spec check: docs/specs/registry.json is not in canonical id order (${orderViolation}) — the next spec-register.ts write re-sorts it`,
        );
      } else if (registry.specs.length > 0) {
        Pass(`Spec check: all ${registry.specs.length} registry entries in canonical id order`);
      }

      // Check 5b (T-20261005-005): projection drift — docs/specs/registry.json is a
      // generated projection of docs/specs/entries/*.json; a stale projection means
      // an entry file landed without regeneration (e.g. after a same-gap merge).
      const ENTRIES_DIR = path.join("docs", "specs", "entries");
      if (fs.existsSync(ENTRIES_DIR)) {
        const entryIds = fs
          .readdirSync(ENTRIES_DIR)
          .filter((f) => f.endsWith(".json"))
          .map((f) => f.replace(/\.json$/, ""))
          .sort();
        const projectionIds = registry.specs.map((s) => s.id).sort();
        const drift = entryIds.length !== projectionIds.length || entryIds.some((id, i) => id !== projectionIds[i]);
        if (drift) {
          Fail(
            `Spec check: docs/specs/registry.json is stale vs docs/specs/entries/ (${entryIds.length} entry file(s) vs ${projectionIds.length} projected) — run: bun scripts/spec-register.ts --regenerate`,
          );
        } else {
          Pass(`Spec check: registry projection matches ${entryIds.length} entry file(s)`);
        }
      }

      // Check 6 (T-20261029-002): registry-vs-design-header status consistency —
      // the registry SSOT and the design doc's own Status header must agree.
      // The failure class: spec-register flips the registry but the doc header
      // stays draft/proposed (4 instances repaired in d8d55f8a0). Docs without
      // a parseable Status header line are legacy — aggregated WARN, never FAIL.
      const headerMismatches: string[] = [];
      const headerLegacy: string[] = [];
      let headerCompared = 0;
      for (const s of registry.specs) {
        if (!fs.existsSync(s.file)) continue; // missing file already warned by Check 3
        let docText: string | null = null;
        try {
          docText = readUTF8File(s.file);
        } catch {
          docText = null;
        }
        const v = classifySpecHeader(s.status, docText);
        if (v.verdict === "match") {
          headerCompared++;
        } else if (v.verdict === "mismatch") {
          headerCompared++;
          headerMismatches.push(s.file);
          Fail(
            `Spec check: design doc Status header disagrees with registry — ${s.file} doc says "${v.docStatus}", registry says "${v.registryStatus}" (id: ${s.id}) — update the doc's Status header via the spec-register flip (T-20261029-002)`,
          );
        } else {
          headerLegacy.push(s.file);
        }
      }
      if (headerMismatches.length === 0) {
        if (headerLegacy.length > 0) {
          const shown = headerLegacy.slice(0, 5).join(", ");
          const more = headerLegacy.length > 5 ? ` (+${headerLegacy.length - 5} more)` : "";
          Warn(
            `Spec check: ${headerLegacy.length} registered design doc(s) have no parseable Status header line (legacy — add a "- **Status**: ..." header on next edit): ${shown}${more}`,
          );
        }
        if (headerCompared > 0) {
          Pass(
            `Spec check: all ${headerCompared} spec doc Status header(s) agree with the registry${headerLegacy.length > 0 ? `; ${headerLegacy.length} legacy doc(s) without a header (WARN)` : ""}`,
          );
        }
      }

      // Check 7 (T-20261207-006): stale unadjudicated specs — a non-final status
      // (draft/proposed/planned/approved) older than the 14-day adjudication
      // window with an empty review_notes may describe work that already shipped
      // (13 such entries were corrected by the 2026-12-07 record audit). MODE:
      // WARN by default with a documented soak — 23 pre-existing entries carry
      // the class on the landing tree, so an ERROR would fail every sync. Promote
      // to FAIL with --spec-evidence-enforce or SPEC_EVIDENCE_ENFORCE=1 once the
      // sweep lands (the message names the exact command either way).
      const staleUnadjudicated = findStaleUnadjudicatedSpecs(registry.specs, new Date());
      const evidenceEnforced =
        process.argv.includes("--spec-evidence-enforce") || process.env.SPEC_EVIDENCE_ENFORCE === "1";
      if (staleUnadjudicated.length > 0) {
        for (const finding of staleUnadjudicated) {
          const message =
            `Spec check: "${finding.id}" has been ${finding.status} for ${finding.ageDays} days with no review_notes ` +
            `adjudication (created ${finding.created}) — adjudicate with: bun scripts/spec-register.ts --update ${finding.id} ` +
            `--status implemented --review-notes "<PR #N | commit <sha> | T-YYYYMMDD-NNN>" ` +
            `(or --status superseded --superseded-by <successor-id>, or re-confirm with --status ${finding.status} --review-notes "<why still open>")`;
          if (evidenceEnforced) {
            Fail(message);
          } else {
            Warn(message);
          }
        }
        if (!evidenceEnforced) {
          Warn(
            `Spec check: ${staleUnadjudicated.length} stale unadjudicated spec(s) — WARN soak (T-20261207-006); promote with --spec-evidence-enforce or SPEC_EVIDENCE_ENFORCE=1 once the sweep is complete`,
          );
        }
      } else if (registry.specs.length > 0) {
        Pass("Spec check: no stale unadjudicated spec entries (all non-final statuses adjudicated)");
      }

      // Check 8 (T-20261207-006): a docs/designs/2026-*.md added in this change
      // set must have a docs/specs row. The commit that registers was the only
      // one guarded before; commit c68c361cd landed three designs and one ADR
      // with zero registry rows. Added = staged/unstaged additions vs HEAD plus
      // untracked files under docs/designs, so the gate sees the pre-commit
      // worktree (dev-sync step 3.9 runs before staging). Match on the entry
      // `file` field — never the id slug (the false positives in the audit's §3).
      let addedDesignPaths: string[] = [];
      try {
        const addedRes = await $`git diff --name-only --diff-filter=A HEAD -- docs/designs`.quiet().nothrow();
        if (addedRes.exitCode === 0) {
          addedDesignPaths.push(...addedRes.stdout.toString().split("\n").filter(Boolean));
        }
        const untrackedRes = await $`git ls-files --others --exclude-standard -- docs/designs`.quiet().nothrow();
        if (untrackedRes.exitCode === 0) {
          addedDesignPaths.push(...untrackedRes.stdout.toString().split("\n").filter(Boolean));
        }
      } catch (err) {
        Warn(`Spec check: could not enumerate added design docs via git (${String(err)}) — registration check skipped`);
        addedDesignPaths = [];
      }
      const unregisteredDesigns = findUnregisteredDesigns(addedDesignPaths, registry.specs);
      if (unregisteredDesigns.length > 0) {
        for (const designPath of unregisteredDesigns) {
          Fail(
            `Spec check: design doc ${designPath} was added but has no docs/specs entry — register it: ` +
              `bun scripts/spec-register.ts --file ${designPath} --source manual --status draft ` +
              `--review-notes "<PR #N | commit <sha> | T-YYYYMMDD-NNN>"`,
          );
        }
      } else if (addedDesignPaths.length > 0) {
        Pass(`Spec check: all ${addedDesignPaths.length} added design doc(s) have registry rows`);
      }
    }
  }
}

// ── ADR Governance Linkage Checks (--governance-check mode, warn-only) ─────────────
// NOTE: dev-sync step 3.97 now invokes `verify-adr-governance.ts --strict` as a
// blocking gate on ADR-linkage findings (Stage 2 of ADR-0059). This audit flag path
// remains a non-blocking diagnostic — no flags forwarded to the spawned script here.
if (GOVERNANCE_CHECK) {
  const { status, stdout, stderr } = spawnSync("bun", ["scripts/verify-adr-governance.ts"], {
    encoding: "utf-8",
  });
  console.log(stdout);
  if (stderr) {
    console.error(stderr);
  }
  if (status !== 0) {
    Fail("ADR governance linkage check failed with operational error — script exited non-zero");
  }
}

// ── Skill-graph drift gate (ADR-0060) — auto-activating ──────────────────────
// Any context that ships a committed skill graph (L0 root or an L3 project with
// docs/skill-graph.json) gets its drift gate enforced here automatically: when
// scripts/verify-skill-graph.ts exists, it re-derives the graph from the
// agents/skills/procedures SSOTs and exits non-zero on drift, so a project
// cannot silently audit green while its committed projection is stale.
// Contexts that additionally wire the gate into their variant audit run the
// check twice — harmless. Remedy on failure: bun scripts/generate-skill-graph.ts
// (review + commit the regenerated projection).
if (fs.existsSync(path.join("scripts", "verify-skill-graph.ts"))) {
  const { status, stdout, stderr } = spawnSync("bun", ["scripts/verify-skill-graph.ts"], {
    encoding: "utf-8",
  });
  if (status !== 0) {
    if (stdout) console.log(stdout);
    if (stderr) console.error(stderr);
    Fail(
      "Skill-graph drift detected: docs/skill-graph.json is stale — run bun scripts/generate-skill-graph.ts, review, and commit",
    );
  } else {
    Pass("Skill-graph drift gate: committed projection matches SSOTs");
  }
}

// ── Skill-graph snapshot freshness gate (T-20261123-008 intent, design
//    docs/designs/2026-11-23-fleet-graph-machinery-batch-design.md §3) ─────────
// Root-only auto-activating gate, on EVERY audit invocation (the drift gate's
// property: dev-sync step 3.9's --spec-check --lifecycle-only call runs it
// too). The 03:00 runner's fleet sweep writes one snapshot per KST calendar
// date into memory/skill-graph-metrics/; on 2026-11-20 the Friday FULL run
// silently skipped the sweep and the gap surfaced only when a human opened
// the dashboard — this gate makes staleness mechanical: age > 8 days WARN,
// age > 15 days FAIL, missing/zero-snapshot dir FAIL, fresh → Pass (the
// drift-gate family precedent). Freshness signal = committed filename date
// (clone-stable, never mtime); all semantics live in lib/snapshot-freshness.ts
// (one derivation, two callers: this gate + tests/unit/snapshot-freshness.test.ts).
// Activation discriminator = templates/common exists (v2.75.0, U-20261129-007 —
// spec docs/designs/2026-11-29-snapshot-gate-domain-templates-discriminator-design.md):
// the bare `templates/` marker collided with project-owned DOMAIN `templates/`
// directories (co-newbiz tracks `templates/deliverables/` business content) and
// armed this root-only gate in project audits, FAILing every dev-sync on the
// snapshot dir the project legitimately lack — against this block's own stated
// intent. The unambiguous root marker is the template TREE's common subtree;
// the fleet sweep and its snapshot dir are root-only, so variant/project
// audits must not FAIL on a directory they legitimately lack (the
// upgrade-coverage gate's project-context self-skip posture). The truth table
// lives in lib/snapshot-freshness.ts snapshotFreshnessGateApplies (unit-pinned).
// Greppable prefixes: "[WARN] skill-graph snapshot freshness:" / "[FAIL] skill-graph
// snapshot freshness:" — unique tokens in audit output.
if (
  snapshotFreshnessGateApplies({
    templatesDirExists: fs.existsSync(path.join("templates")),
    templatesCommonDirExists: fs.existsSync(path.join("templates", "common")),
  })
) {
  // KST calendar date (UTC+09:00, arithmetic offset — host-TZ independent),
  // the same derivation as scripts/helpers/kst-time.ts kstDate(). Inlined
  // because kst-time.ts carries no L1 mirror and this file is delivered — a
  // static import would dangle at delivered contexts (the qa-gate
  // import-safety rule, v2.70.0 header).
  const kstDateStr = (): string => new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const freshness = assessSnapshotFreshness({
    dir: path.join("memory", "skill-graph-metrics"),
    todayIso: kstDateStr(),
  });
  if (freshness.status === "fail") {
    const suffix =
      freshness.latest === null
        ? "the 03:00 runner fleet sweep has never produced a snapshot"
        : "two missed weeks of the 03:00 runner fleet sweep; check the runner";
    Fail(`skill-graph snapshot freshness: ${freshness.detail} — ${suffix}`);
  } else if (freshness.status === "warn") {
    Warn(
      `skill-graph snapshot freshness: ${freshness.detail} — the 03:00 runner fleet sweep has not written a snapshot in over a week; check the runner log`,
    );
  } else {
    Pass(`Skill-graph snapshot freshness gate: ${freshness.detail} — the 03:00 runner fleet sweep is current`);
  }
}

// ── Upgrade coverage gate (2026-09-11-upgrade-policy-coverage-design.md D6) ───
// When scripts/check-upgrade-coverage.ts exists, every file in the effective template
// tree must keep a delivery claim — --strict fails on {{placeholder}} tokens in delivered
// files, WS-07 contamination (docs/context.md inside a variant template), and broken
// JSON_MERGE targets. At project (L2) context the checker self-skips (no templates/
// tree) or when the L0-only checker is absent (ADR-0073 Amendment 1 — projects carry no copy).
if (fs.existsSync(path.join("scripts", "check-upgrade-coverage.ts"))) {
  const { status, stdout, stderr } = spawnSync("bun", ["scripts/check-upgrade-coverage.ts", "--strict"], {
    encoding: "utf-8",
  });
  if (status !== 0) {
    if (stdout) console.log(stdout);
    if (stderr) console.error(stderr);
    Fail(
      "Upgrade coverage gate failed — bun scripts/check-upgrade-coverage.ts (without --strict) lists the violations",
    );
  } else {
    Pass("Upgrade coverage gate: every effective template file keeps a delivery claim (strict checks clean)");
  }
}

// ── Country-scoped asset / profile drift gate (design
//    docs/designs/2026-12-06-country-asset-drift-gate-design.md) ──────────────
// Root-only auto-activating fleet gate: runs only where the fleet checkout root
// exists (`Projects/`), so L1 template and L3 project contexts (no Projects/)
// self-skip and the delivered audit stays tier-neutral. The 2026-12 fleet drift
// ran in BOTH directions: KR env keys pasted into the upgrade-preserved
// `.env.sample` zone of region-neutral projects (Direction A), and a genuine KR
// project with no ACTIVE.md whose assets a cleanup removed (Direction B) — the
// scaffold pruner cannot see the preserved zone and upgrade only prunes the
// template tree, so nothing detected either. scripts/audit-country-assets.ts is
// the detector and owns all semantics (registry SSOT, profile parsing, judging);
// this arm only maps its report. Fail-closed: exit 2 / unparseable output is a
// Fail. Each error finding is one Fail row (sole-increment rule). Warnings are
// informational and never fail — a country project may legitimately opt out of
// a registered asset. Spawned with --no-strict so findings map to rows instead
// of an early exit code; the JSON report is the machine surface.
if (fs.existsSync("Projects") && fs.existsSync(path.join("scripts", "audit-country-assets.ts"))) {
  const { status, stdout, stderr } = spawnSync(
    "bun",
    ["scripts/audit-country-assets.ts", "--root", "Projects", "--json", "--no-strict"],
    { encoding: "utf-8" },
  );
  if (status === 2 || status === null || !stdout) {
    if (stderr) console.error(stderr);
    Fail(
      "Country-asset drift gate failed with an operational error — run bun scripts/audit-country-assets.ts --root Projects",
    );
  } else {
    interface CountryAssetReport {
      projects?: Array<{
        name: string;
        findings: Array<{ code: string; severity: string; asset: string; path: string; message: string }>;
      }>;
      summary?: { projects: number; errors: number; warnings: number };
    }
    let countryReport: CountryAssetReport | null = null;
    try {
      countryReport = JSON.parse(stdout) as CountryAssetReport;
    } catch {
      countryReport = null;
    }
    if (countryReport === null || !countryReport.summary) {
      Fail(
        "Country-asset drift gate produced unparseable output — run bun scripts/audit-country-assets.ts --root Projects",
      );
    } else {
      const errorRows = (countryReport.projects ?? []).flatMap((project) =>
        project.findings
          .filter((finding) => finding.severity === "error")
          .map((finding) => `${project.name}: ${finding.code} (${finding.asset} @ ${finding.path})`),
      );
      if (errorRows.length > 0) {
        for (const row of errorRows) Fail(`Country-asset drift: ${row}`);
      } else if (countryReport.summary.warnings > 0) {
        Pass(
          `Country-asset drift gate: 0 errors across ${countryReport.summary.projects} project(s); ${countryReport.summary.warnings} informational missing_expected_asset warning(s) (opt-out tolerated)`,
        );
      } else {
        Pass(`Country-asset drift gate: ${countryReport.summary.projects} project(s) clean`);
      }
    }
  }
}

// ── §11.0 surface registry gate (T-20261001-018, ADR-0097) ────────────────────
// When scripts/validate-surface-registry.ts exists, the CONSTITUTION §11.0 registry
// must be backed by the filesystem: instruction files at L0/L1 (+ static L2 files),
// platform dirs per family, L2 skill mirroring (mirror:false honored), and the
// templates/common/docs/context.md table identical to CONSTITUTION (one source).
// Documented gaps (docs/surface-gaps.json) surface as WARNs; undocumented gaps FAIL.
if (fs.existsSync(path.join("scripts", "validate-surface-registry.ts"))) {
  const { status, stdout, stderr } = spawnSync("bun", ["scripts/validate-surface-registry.ts", "--strict"], {
    encoding: "utf-8",
  });
  if (status !== 0) {
    if (stdout) console.log(stdout);
    if (stderr) console.error(stderr);
    Fail("Surface registry gate failed — bun scripts/validate-surface-registry.ts lists the violations");
  } else {
    Pass("Surface registry gate: §11.0 coverage verified at L0/L1/L2 (strict)");
  }
}

// ── Model registry gate (2026-09-15-agent-metadata-drift-check-design.md) ─────
// When scripts/validate-model-registry.ts exists, agents/*.md frontmatter model
// comments AND the tier→model mapping prose (AGENTS.md §3.6 / CLAUDE.md /
// GEMINI.md / CODEX.md) must match docs/workspace-schema.json `models`.
if (fs.existsSync(path.join("scripts", "validate-model-registry.ts"))) {
  const { status, stdout, stderr } = spawnSync("bun", ["scripts/validate-model-registry.ts"], {
    encoding: "utf-8",
  });
  if (status !== 0) {
    if (stdout) console.log(stdout);
    if (stderr) console.error(stderr);
    Fail(
      "Model registry gate failed — model comments / tier→model prose disagree with docs/workspace-schema.json models (bun scripts/validate-model-registry.ts lists them)",
    );
  } else {
    Pass("Model registry gate: model comments + tier→model mapping prose match the models registry");
  }
}

// ── Agent-mirror parity gate (2026-10-28-platform-agent-mirror-design.md §4.3.1) ──
// When scripts/sync-agent-mirrors.ts exists, its --check (the same projection code
// as write mode) is the mirror↔SSOT parity gate: any missing / extra-managed /
// differing mirror fails the audit. Spawn-if-exists keeps pre-delivery projects and
// the two orphans audit-green until their upgrade visit (the validate-model-registry
// precedent); at the workspace root the check is a green no-op (mirrors are
// project-scoped by design).
if (fs.existsSync(path.join("scripts", "sync-agent-mirrors.ts"))) {
  const { status, stdout, stderr } = spawnSync("bun", ["scripts/sync-agent-mirrors.ts", "--check"], {
    encoding: "utf-8",
  });
  if (status !== 0) {
    if (stdout) console.log(stdout);
    if (stderr) console.error(stderr);
    Fail(
      "Agent-mirror parity gate failed — bun scripts/sync-agent-mirrors.ts --check lists the drifted mirrors (repair: bun scripts/sync-agent-mirrors.ts)",
    );
  } else {
    // T-20261029-008: surface the out-of-root WARN degrade on the green path
    // too — a CI checkout cannot verify mirror parity, and a silent Pass
    // would hide that from the audit log.
    if (stdout && stdout.includes("WARN:")) console.log(stdout.trim());
    Pass("Agent-mirror parity gate: generated mirrors match the agents/ SSOT (or root is mirror-less by design)");
  }
}

// ADR-0110: report rule counts only; the scanner never prints ticket content.
if (IS_WORKSPACE_ROOT && fs.existsSync("scripts/validate-ticket-content.ts")) {
  const { status, stdout, stderr } = spawnSync("bun", ["scripts/validate-ticket-content.ts", "--all", "--report"], {
    encoding: "utf-8",
  });
  if (stdout) console.log(stdout.trim());
  if (stderr) console.error(stderr.trim());
  if (status !== 0) Fail("Ticket content audit found enforced findings or a configuration error");
  else Pass("Ticket content audit completed");
}

// ── VERSION_MANIFEST reconciliation gate (T-20260915-004, 2026-09-16-registry-version-parity-hardening-design.md) ──
// When scripts/generate-version-manifest.ts exists, the committed
// docs/VERSION_MANIFEST.md must match a fresh in-memory regeneration
// (--check; the **Generated** timestamp line is normalized so the comparison is
// deterministic). Auto-activating in the same style as the skill-graph drift
// gate (ADR-0060): the collector self-skips (exit 0) in contexts that carry no
// committed manifest. Remedy on failure: bun scripts/generate-version-manifest.ts
// (review + commit the regenerated manifest).
if (fs.existsSync(path.join("scripts", "generate-version-manifest.ts"))) {
  const { status, stdout, stderr } = spawnSync("bun", ["scripts/generate-version-manifest.ts", "--check"], {
    encoding: "utf-8",
  });
  if (status !== 0) {
    if (stdout) console.log(stdout);
    if (stderr) console.error(stderr);
    Fail(
      "VERSION_MANIFEST drift detected: docs/VERSION_MANIFEST.md is stale — run bun scripts/generate-version-manifest.ts, review, and commit",
    );
  } else {
    Pass("VERSION_MANIFEST gate: committed manifest matches regenerated output");
  }
}

// ── L0↔L1 mirror parity EARLY SIGNAL (v2.70.0, T-20261118-002; design
//    docs/designs/2026-11-18-subfile-mirror-drift-gate-design.md) ──
// Same collector as qa-gate step 4 (collectMirrorParityFailures, T-20260912-021):
// recursive content comparison + one-sided detection over scripts/ vs
// templates/common/scripts/ and, per L0+L1 skill, skills/<skill>/** vs
// templates/common/skills/<skill>/** — including the non-SKILL.md SUBFILES that
// have no automated propagation path (propagation-map.json's skills
// include_pattern "*/SKILL.md" is segment-bound, never crosses a slash).
// Surfacing the same verdict at audit time removes the short-circuit mask
// (qa-gate step 4 never ran when audit step 1 failed — the T-20261117-011
// masking history). Workspace-root scoping follows the IS_WORKSPACE_ROOT
// convention; in L2/L3 contexts the gate self-skips and the audit verdict there
// is unchanged. Comparison semantics are qa-gate's, byte for byte.
if (IS_WORKSPACE_ROOT) {
  const l0ScriptsDir = "scripts";
  const l1ScriptsDir = path.join("templates", "common", "scripts");
  const l0SkillsDir = "skills";
  const l1SkillsDir = path.join("templates", "common", "skills");
  if (
    fs.existsSync(l0ScriptsDir) &&
    fs.existsSync(l1ScriptsDir) &&
    fs.existsSync(l0SkillsDir) &&
    fs.existsSync(l1SkillsDir)
  ) {
    const mirrorFailures = collectMirrorParityFailures(l0ScriptsDir, l1ScriptsDir, l0SkillsDir, l1SkillsDir);
    for (const failure of mirrorFailures) {
      // One Fail() call per failure — the sole-increment accounting rule (v2.69.0).
      Fail(failure);
    }
    if (mirrorFailures.length === 0) {
      Pass(
        "L0↔L1 mirror parity early signal: scripts tree + L0+L1 skill dirs (incl. subfiles) match templates/common/",
      );
    }
  } else {
    Skip("L0↔L1 mirror parity early signal skipped (scripts/ or skills/ mirror trees not present in this checkout)");
  }
}

// ── Workspace service readiness (report-only) ───────────────────────────────
// ADR-0099 Amendment 1 / design 2026-12-07-stable-operational-readiness §Scope C:
// the workspace's own service (services/*, ADR-0092) gets the same operational
// verdict as a template. Report-only at the root: a FAIL is a WARN, not a /sync
// gate, because the service is currently short of a runbook/backup policy and a
// hard gate would block unrelated landings. Flip this Warn to Fail once the
// service audit brings it to 0 FAIL.
{
  const servicesRoot = "services";
  const hasService =
    fs.existsSync(servicesRoot) &&
    fs.statSync(servicesRoot).isDirectory() &&
    fs.readdirSync(servicesRoot, { withFileTypes: true }).some((e) => e.isDirectory());
  if (!hasService) {
    Skip("Workspace service readiness: services/ has no service directories");
  } else {
    const res = spawnSync("bun", ["scripts/validate-variant-readiness.ts", "--workspace-service", "--all", "--json"], {
      encoding: "utf-8",
    });
    try {
      const parsed = JSON.parse(res.stdout || "{}") as {
        reports?: Array<{
          name: string;
          counts: { pass: number; fail: number; skip: number };
          criteria: Array<{ id: string; status: string }>;
        }>;
      };
      const reports = parsed.reports ?? [];
      if (reports.length === 0) {
        Skip("Workspace service readiness: no service reports produced");
      }
      for (const rep of reports) {
        const failing = rep.criteria.filter((c) => c.status === "FAIL");
        if (failing.length === 0) {
          Pass(`Workspace service readiness (${rep.name}): READY (${rep.counts.pass} pass, ${rep.counts.skip} skip)`);
        } else {
          Warn(
            `Workspace service readiness (${rep.name}): NOT-READY — ${failing.length} FAIL (${failing
              .slice(0, 5)
              .map((c) => c.id)
              .join(
                ", ",
              )}) — report-only, does not gate /sync; run: bun scripts/validate-variant-readiness.ts --workspace-service ${rep.name}`,
          );
        }
      }
    } catch {
      Warn("Workspace service readiness: report could not be parsed (report-only, does not gate)");
    }
  }
}

// Check: actionlint workflow lint (design 2026-12-10-actionlint-workflow-lint-design.md). Shadow by default:
// findings WARN, an unavailable pinned binary SKIPs. The wrapper owns verification; this arm only reports.
if (!LIFECYCLE_ONLY && fs.existsSync(path.join("scripts", "workflow-lint.ts"))) {
  const lintMode = process.argv.includes("--workflow-lint-enforce")
    ? "enforce"
    : process.env.WORKFLOW_LINT_MODE === "enforce" || process.env.WORKFLOW_LINT_MODE === "off"
      ? process.env.WORKFLOW_LINT_MODE
      : "shadow";
  if (lintMode === "off") {
    Skip("Workflow lint: disabled (WORKFLOW_LINT_MODE=off)");
  } else {
    const res = spawnSync("bun", ["scripts/workflow-lint.ts", "--mode", lintMode], { encoding: "utf-8" });
    const summaryLine = (res.stdout ?? "").split(/\r?\n/).find((l) => l.startsWith("WORKFLOW-LINT-SUMMARY"));
    const field = (name: string) => summaryLine?.match(new RegExp(`${name}=(\\S+)`))?.[1];
    if (!summaryLine) {
      const message = `Workflow lint: no summary line produced (exit ${res.status}); see the workflow-lint wrapper usage header (--status)`;
      if (lintMode === "enforce") Fail(message);
      else Warn(message);
    } else {
      const skipped = field("skipped") ?? "none";
      const newCount = Number(field("new") ?? 0);
      const stale = Number(field("stale") ?? 0);
      if (lintMode === "enforce" && res.status !== 0) {
        Fail(`Workflow lint (enforce): exit ${res.status} — ${summaryLine}`);
      } else if (skipped !== "none") {
        Skip(`Workflow lint: ${skipped} — ${summaryLine}`);
      } else if (newCount > 0) {
        Warn(
          `Workflow lint (shadow): ${newCount} finding(s) outside the baseline — see the workflow-lint wrapper usage header (--mode enforce) for the exact command`,
        );
      } else {
        Pass(`Workflow lint: ${summaryLine.replace("WORKFLOW-LINT-SUMMARY ", "")}`);
      }
      if (stale > 0)
        Warn(
          `Workflow lint: ${stale} stale baseline entr${stale === 1 ? "y" : "ies"} — see the workflow-lint wrapper usage header (--update-baseline --prune)`,
        );
    }
  }
}

if (skippedFileCount > 0) {
  Warn(
    `Skipped/unreadable files during scan: ${skippedFileCount}${skippedFileSamples.length ? ` (samples: ${skippedFileSamples.join("; ")})` : ""}`,
  );
}

// U-20261006-004: skipped gates are reported in the summary so "All checks
// passed" can never silently coexist with gates that did not run.
if (skippedChecks > 0) {
  console.log(
    `\n${CYAN}ℹ️  ${skippedChecks} check(s) skipped (see [SKIP] lines above) — skipped gates are distinct from passed gates.${RESET}`,
  );
}

console.log("");
if (errors === 0) {
  console.log(`${GREEN}✅ All checks passed.${RESET}`);
  if (import.meta.main) {
    process.exit(0);
  }
} else {
  console.log(`${RED}❌ ${errors} check(s) failed. Fix before committing.${RESET}`);
  if (import.meta.main) {
    process.exit(1);
  }
}
