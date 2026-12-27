#!/usr/bin/env bun
// @version 1.153.3
// v1.153.3 (2026-12-27, trail 0.32.0 propagation): delivered instruction files refresh a
//          tool-owned trail block that diverged from the template (refreshTrailBlock), and an
//          unmodified delivered .trail/{hook.cjs,README.md,.gitignore} skeleton (project hash ==
//          recorded baseline) follows a template refresh; trail-init-modified copies stay untouched.
// v1.153.2 (2026-12-27, design docs/designs/2026-12-27-variant-owned-skill-precedence-design.md):
//          the common skills pass no longer delivers a skill the variant ships. It overwrote an
//          untouched variant copy, which the VARIANT SKILLS pass then preserved as drift.
// v1.153.1 (2026-12-27, design docs/designs/2026-12-27-former-source-gate-workspace-claim-design.md):
//          the former-source baseline gate skips WORKSPACE (seed-only) files, which delivery never
//          overwrites. Skill records stay gated: the skills pass may rewrite them.
// v1.153.0 (2026-12-26, design docs/designs/2026-12-26-ai-governance-legal-delegation-design.md): the AI GOVERNANCE SEED carries the obligations the variant template delegated; an existing assessment is left unchanged and gets a notice per delegated row that is still open or missing.
// v1.152.0 (2026-12-26, design docs/designs/2026-12-26-project-disclaimer-delivery-design.md):
//          DISCLAIMER pass writes the marked common block into README.md / README_ko.md.
// v1.151.0 (2026-12-26, design docs/designs/2026-12-26-instruction-bootstrap-followups-design.md):
//          the skeleton step can require a project file to name a hook before
//          delivering a section that claims the hook is wired. Delivered Markdown also
//          has workspace-only references blanked, as the scaffold does.
// v1.150.0 (2026-12-25, design docs/designs/2026-12-25-upgrade-project-name-and-script-registry-design.md):
//          a linked worktree takes the project name from the main checkout folder, and
//          the existing main-registry row of a scripts/<variant>/ file follows its @version.
// v1.149.0 (2026-12-25, design docs/designs/2026-12-25-upgrade-delivery-placeholder-render-design.md):
//          delivered text is rendered with the scaffold placeholder map, so an upgrade
//          no longer puts `<variant>` tokens back into a scaffolded project.
// v1.148.0 (2026-12-24): warns about MCP settings the merge keeps but the templates retired
//           (lib/retired-mcp-settings.ts). Report-only.
// v1.147.0 (2026-12-24): a seed pin move carries the seed's commit and checksum into the install
//           and the project manifest; without them a download dependency could not be verified.
// v1.146.0 (2026-12-23, design docs/designs/2026-12-23-co-newbiz-variant-template-design.md §4.5):
//          when a run changes the directory a variant's generated files are built
//          from, print the variant's refresh commands (VARIANT_REFRESH data).
// v1.145.0 (2026-12-23, design docs/designs/2026-12-23-co-newbiz-variant-template-design.md §4/§9):
//          every writing pass honours scaffold-only (verified and restored after
//          the passes); a removed template_role without delivery baselines refuses
//          the run; an unreliable variant.json aborts.
// v1.144.0 (2026-12-23, design docs/designs/2026-12-23-co-newbiz-variant-template-design.md):
//          variant delivery classes — script lanes, asset dirs and prune leave
//          scaffold-only paths alone (one summary line); a project with
//          variant.json template_role "source" stays common-only while its
//          template is being built.
// v1.143.0 (2026-12-23, design docs/designs/2026-12-23-variant-upgrade-tool-defects-design.md): apply mode refuses a dirty tree instead of stashing it; the run records HEAD and changed paths (helpers/upgrade-rollback.ts) and --rollback restores exactly those.
// v1.142.0 (2026-12-21, T-20261219-004 — design docs/designs/2026-12-21-ai-governance-fleet-assessment-design.md): the AI GOVERNANCE SEED subject resolves to the canonical project repo name from the git origin remote URL (fallback basename(projectDir)) instead of the raw checkout directory name, so an upgrade run in a linked worktree (e.g. co-newbiz-upgrade-wt) no longer stamps a worktree name into the project-owned assessment and fails the fleet auditor's subject check.
// v1.141.0 (2026-12-19, design docs/designs/2026-12-19-ai-governance-and-audit-design.md): AI GOVERNANCE SEED step renders templates/common/docs/ai-governance/assessment.template.json into docs/ai-governance/assessment.json only when absent (existing project assessments never overwritten; dry-run aware; delivery manifest recorded).
// v1.140.0 (2026-12-09, ADR-0115 invariant 1 / design
//           docs/designs/2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage-design.md F5):
//           the BASE_SECTION_SEEDED honesty comparison is extracted to the pure
//           helpers/seed-claim-honesty.ts verifySeedClaims() (v1.0.0) so the
//           claimed-but-absent FAIL path is unit-tested directly (present → pass;
//           absent → mismatch; multiple files) instead of only being reachable
//           through a full upgrade fixture. The engine keeps the final-content
//           read, the MISSING log lines and the CONFLICT (ERROR) rows; behavior
//           is unchanged (same heading identity, same per-file grouping).
// v1.139.0 (2026-12-09, U-006/U-007 — design
//           docs/designs/2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage-design.md):
//           delivery truthfulness. U-006a: the LOCAL-PATCH report gains block-level
//           coverage (scripts/helpers/local-patch-coverage.ts) — one line per
//           marker-carrying file plus a LOCAL_PATCH_COVERAGE (WARN) row per
//           under-covered file (report-only; never blocks). U-006b: an in-sync
//           JSON_MERGE file records JSON_IN_SYNC (INFO) naming its preserved
//           project-only entries instead of disappearing. U-006c: the .gemini graft
//           verdict is scoped to mcpServers (settings divergence is the JSON_MERGE
//           census row), and permission-deny posture is classified (project-only =
//           INFO hardening; template deny absent from the project = WARN regression).
//           U-007(C): STUB_RESOLVED_IN_SYNC (INFO) / STUB_RESOLVED_DRIFT (WARN line
//           delta) prove the composed-body canonical on MERGE_MANAGED extends-stub
//           paths (agents/pm.md, on POST-merge content), and the i18n-only
//           equivalence guard generalises to every composed stub agent.
// v1.138.0 (2026-12-09, T-20261209-001 — design
//          docs/designs/2026-12-09-fleet-delivery-integrity-design.md):
//          (D1/F1) the DOCS_MERGE base-section seeder runs on the POST-merge
//          content (seedBaseSections(finalContent, tplContent)) instead of the
//          pre-merge bytes whose output was then assigned back over
//          finalContent, discarding every restamped managed block; finalMerged
//          latches on a seed-only change. (D2/F3) CONTEXT_COMMONIZATION never
//          auto-removes a section whose heading is part of the VARIANT
//          TEMPLATE's base region (KEEP (template-authored section) line) —
//          commonization prunes project-authored duplication, never
//          template-owned shape; the 0.65 threshold is unchanged. (F4) dry-run
//          classifies the post-seed content so [DRY RUN] shows the same
//          REMOVE/KEEP verdicts the apply run performs. (F5) a post-pass
//          BASE_SECTION_SEEDED honesty check asserts every claimed section is
//          present in the delivered file and records a CONFLICT (ERROR) + non-zero
//          exit otherwise. (Defect 2) VARIANT ASSET DIRS also enumerates
//          templates/common top-level dirs outside KNOWN_TOP_DIRS
//          (schemas/, decisions/, governance/, process/ — previously delivered
//          by NO pass), with variant dirs still winning on name collision and a
//          COMMON_DIR_DELIVERY decision row per common dir.
// v1.137.0 (2026-12-07, T-20261207-023): country-scoped skill LIFECYCLE RECORDS are
//          gated with their skill. The COUNTRY-SCOPED SKILL PRUNE deleted
//          skills/<name>/ + mirrors for a non-matching project country but left
//          docs/lifecycle/skills/<name>.md to the TEMPLATE TREE SYNC WORKSPACE claim
//          (add-if-missing, runs EARLIER) — so region-neutral projects kept the six
//          KR records and a project that deliberately deleted them got six
//          TOMBSTONED (ERROR) rows on every upgrade (co-work). The WORKSPACE branch
//          now withholds a registry-mismatched record before the tombstone guard,
//          with one loud SKIP line per record naming skill + country, the shared
//          KEEP rule for variant.json skill_manifest.variant_specific, and an INFO
//          decision row. Registry read hoisted (one SSOT read for both passes);
//          decision logic shared with the scaffold pass via
//          lib/country-scoped-skill-records.ts.

// v1.136.0 (2026-12-07, T-20261207-020 — the two cheap P5 engine defects):
//          (A) the PROJECT_KEEP_STALE abort printed a bare verdict line and exited
//          1 with no framing and no "project files were not modified" assurance —
//          it now prints an ERROR summary naming the count and the re-review
//          command, then the same pre-stash refusal + no-write assurance the other
//          refusal paths print (naming the v3 delivery-manifest row append when that
//          is the only write). (B) the missing-template-version.txt decline printed
//          a bare "Aborted." and exited 0 — a success-shaped failure indistinguishable
//          from a completed upgrade — now a non-zero exit with the reason and the same
//          no-write assurance. Verdicts, plan counters, and dry-run wording unchanged.

// v1.135.0 (2026-12-06, image type): the EXTERNAL DEPS pass reports image entries as manual pin moves and never runs the git pin-move machinery on them.
// v1.134.0 (2026-12-06, Trail MCP corrective): GRAFT→TRAIL MCP corrective pass —
//          add Trail MCP registrations across scaffold, upgrade, and variant
//          promotion without replacing unrelated settings; honor selected
//          platforms, custom registrations and delivery tombstones; guard a
//          pre-upgrade dirty/customized Trail config (.zcode/config.json
//          override) and write config atomically.
// v1.133.0 (2026-12-06, keep disposition QA): an explicit adopt-template
//          bypasses stale-keep blocking and supersedes keep state only after
//          guarded delivery; core-delta audit uses schema-aware manifest parsing.
//          Existing adoption, tombstone, marker-loss, and dirty-target guards
//          remain in force for their ordinary paths.
// v1.132.0 (2026-12-05, project-preserving upgrade dispositions): exact-path,
//          hash-pinned keep-project review and revoke flows; v3 manifest keeps;
//          pre-stash stale-review and dirty-target refusal; accepted divergence
//          remains WARN-only, non-delivering, and baseline-neutral.
// v1.131.0 (2026-12-03, T-20261203-003): preserve semantically equivalent
//   composed i18n agents without recording a false conflict or rewriting their
//   project-owned dates. The conservative parser fails closed for unsupported
//   frontmatter; it never delivers or refreshes a baseline on this path.
// v1.130.0 (2026-12-01, T-20261201-006 — design
//           docs/designs/2026-12-01-toolchain-upgrade-and-browser-consolidation-design.md):
//           post-upgrade `.tool-versions` regeneration (`bun scripts/toolchain-check.ts
//           --sync --root <projectDir>`). Pairs with lib/upgrade-policy.ts v1.59.0
//           (`toolchain.json` JSON_MERGE + `.tool-versions` REGENERATED): after
//           TEMPLATE TREE SYNC merges template bun/node updates while preserving
//           project-only keys (e.g. co-architect's python pin), this step regenerates
//           `.tool-versions` from the merged `toolchain.json` so the mise/asdf shim
//           stays byte-equal to the JSON SSOT without clobbering per-repo pins.
//           Non-fatal (same contract as VERSION_MANIFEST / scripts-snapshot).
// v1.129.0 (2026-11-29, T-20261129-001 — design
//           docs/designs/2026-11-28-external-llm-config-design.md D2/D6):
//           EXTERNAL DEPS pass — the V11 external-config presence gate and
//           D5-generalized gitignore coverage. (1) Per-dep loop, BEFORE the
//           upstream check / compatibility_test / any pin move: a dep
//           declaring config.mode "required" without a present, parseable,
//           requires-complete config file FAILs the dep — pin HELD, selftest
//           NOT run, remediation message recorded (an honest gate cannot
//           bless a pin whose declared runtime config is absent;
//           optional-degrade → one INFO line, proceed). File-based, so the
//           verdict is identical in the operator session and the 03:00
//           batch. (2) The D5 gitignore coverage call now also covers
//           declared external-config paths (files appended as exact lines).
//           Dormant for the current fleet — no dependency declares config
//           (design G6 zero behavior change).
// v1.128.0 (2026-11-28, T-20261128-003 — design
//           docs/designs/2026-11-28-origin-l2-drift-design.md §4.2/§4.3):
//           additive base-section seeding in DOCS_MERGE. Template base-region
//           additions (e.g. the Computational Integrity policy section) were
//           dead letters for existing instances — mergeManagedBlocks touches
//           only managed zones, and the section sits in the base region
//           outside every VARIANT-INJECT zone, so it was delivered every wave
//           and never restored (10/16 variant templates carry it; 1/18
//           instances did). After mergeWorkspaceManaged's zone merge (and
//           before the MERGE_DROP accounting), a context-doc claim
//           (docs/<variant>.context.md — the DOCS_MERGE pass's context-doc
//           shape) runs the pure additive seeder
//           (lib/managed-block-merge.ts seedBaseSections v1.8.0): every
//           template H2/H3 base section whose exact heading line is absent
//           from the project copy is inserted at its anchored position
//           (template-preceding heading present in the project) or appended;
//           nothing is deleted or reordered; zone spans are never entered on
//           either side. One BASE_SECTION_SEEDED (INFO) decision row per
//           insertion naming the section and its anchor; dry-run lists the
//           planned insertions and writes nothing. Seeds-only ruling
//           (DEC-20261128-001 Q3): a template-side EDIT to a section an
//           instance already has does not propagate — refresh semantics stay
//           with VARIANT-INJECT zones or a signed wave. Engine site only for
//           the context-doc claim (AGENTS.md and the MERGE-pass
//           MERGE_MANAGED_FILES keep their existing channels — the
//           skeleton-merge registry owns instruction-file section seeding).
// v1.126.0 (2026-11-28, T-20261127-010 follow-up — design
//           docs/designs/2026-11-28-common-agent-roster-regen-design.md):
//           DOCS_MERGE country-aware agent scrub — after the AGENTS.md
//           managed-zone merge, roster rows for country-scoped common agents
//           (registry: country_scoped_assets.agents) are scrubbed for a
//           non-matching detectedCountry (link lines + the managed details/
//           phase-gate forms, lib/country-scoped-agents.ts v1.2.0). Without
//           it, the v1.6.0 regenerated template roster (which ships the
//           superset incl. public-data-analyst) would dangle on
//           region-neutral/mismatched projects — the v1.10.1 skill
//           re-injection class, agents edition. The pre-delivery file guard
//           (v1.105.0 R2) already withholds the agent file/lifecycle record.
// v1.125.0 (2026-11-27, T-20261127-006 — design
//           docs/designs/2026-11-27-version-advance-lane-coverage-design.md §4.1):
//           version-advance lane coverage — S1's content-aware equal-version
//           attribution (SYNC_TEMPLATE_ADVANCE) reaches the remaining lanes.
//           (a) resolveEqualVersionDrift gains optional delivery hooks
//           (deliverable/tplContent/write) so lanes whose delivery is not a
//           verbatim copy reuse the attribution; skills call sites unchanged.
//           (b) agents/ equal-version drift arm: the UNTOUCHED (baseline-clean)
//           shape routes through the helper — verdict SYNC_TEMPLATE_ADVANCE
//           (INFO) instead of the DRIFT_RESTORED (WARN) mislabel, and the arm
//           gains the helper's uncommitted-edit CONFLICT guard; the D9 stub
//           bump advisory rides the advance. PROJECT_EVOLVED/NO_BASELINE/
//           tier-only dispositions unchanged.
//           (c) TEMPLATE TREE SYNC versioned docs: equal footer version +
//           differing bytes no longer fall through SILENTLY (the T-20261001-021
//           strand class, live at co-develop/docs/privacy-design-checklist_ko.md)
//           — docs/context.md flows through its ownership-preserve/splice chain
//           with the deliver row upgraded to SYNC_TEMPLATE_ADVANCE when
//           baseline-clean; every other versioned doc attributes through the
//           helper (DRIFT_PRESERVE now visible for project-moved copies).
//           (d) scripts equalVersionRestore: the baseline-proven verdict joins
//           the S1 vocabulary (SYNC_TEMPLATE_ADVANCE, INFO); vintage stays
//           DRIFT_RESTORED; resolveEqualVersionDisposition in the policy lib
//           untouched.
// v1.124.0 (2026-11-26, T-20261126-003 — design
//           docs/designs/2026-11-26-skill-drift-structural-fixes-design.md §4.5):
//           STUB SHAPE CONVERSION — sibling arm beside STUB_VERSION_BACKFILL in the
//           MERGE pass: a legacy FULL-BODY resolved agent copy (agents/*) whose
//           template counterpart is stub-shaped converts to the stub shape after a
//           CLEAN managed-body merge (convertLegacyStubShape in lib/upgrade-policy
//           v1.56.0: frontmatter-superset guard — any project-only top-level key
//           blocks at INFO with the copy preserved; existing top-level last_updated
//           re-stamped; a stub-shaped project never enters — the backfill owns that
//           path; a resolved counterpart never triggers; a dirty merge never
//           converts). Heals the wave-2 hand-advance class (co-design/co-hr/
//           co-learning/co-news/co-work agents/pm.md, bodies byte-identical).
// v1.123.0 (2026-11-26, design docs/designs/2026-11-26-skill-drift-structural-fixes-design.md
//           §4.1 S1): the content-aware equal-version gate — shared helper
//           `resolveEqualVersionDrift` routes every same-version drifted file in BOTH
//           skills lanes (common `SYNC_IF_NEWER: skills/` and VARIANT SKILLS): project
//           bytes == delivered baseline → the template copy of that one file delivers
//           verbatim with verdict SYNC_TEMPLATE_ADVANCE (INFO) and noteDelivered
//           refreshes the manifest baseline row; no baseline / project-moved keeps
//           DRIFT_PRESERVE (ADR-0085 D3); markerLossBlocks runs FIRST (UR-2 stays
//           protected — new guard, since the drift loop never delivered before S1);
//           uncommitted local modifications keep the CONFLICT (WARN) path. MERGE
//           MANAGED paths never enter this arm — managed-block merges keep flowing
//           through the MERGE pass with their own census + marker gates (S1/S3+S4
//           interaction named in the helper doc). Heals the d82a73649 and bdb72db58
//           stranded template-edit classes on the next delivery.
// v1.122.0 (2026-11-26, T-20261126-002): stub version backfill. A MERGE_MANAGED
//          variant agent stub (agents/pm.md) whose managed-body merge is CLEAN —
//          no census-blocked escalation, no marker loss, frontmatter untouched
//          by the merge — takes the template counterpart's NEWER `version` (and
//          an existing top-level `last_updated`), logged as STUB_VERSION_BACKFILL
//          (INFO) old → new. Before this the stub version never advanced, so
//          verify-delivered-versions reported one stale agents/pm.md row per
//          project on every run. Non-clean merges keep the pin (the
//          STUB_VERSION_DIVERGENCE row, message updated to name this contract).
//          Dry run reports the row and writes nothing.
// v1.121.0 (2026-11-25, T-20261125-003): tombstone flags are previewable under
//          --dry-run. (1) The hard refusal ("--tombstone / --clear-tombstone are
//          apply-mode only") is replaced by a read-only preview: tombstoneSkip reports
//          the would-be TOMBSTONED_SKIP ("🪦 TOMBSTONE (would be recorded)") naming the
//          grant that matched, records the decision in the dry-run log, and writes
//          nothing (the manifest write stays inside the apply-only block). (2) New
//          grant-coverage WARN — a --tombstone glob that matched no candidate, and a
//          --clear-tombstone glob matching no recorded tombstone/baseline, are named
//          before the summary: that typo class previously cost a full apply run and
//          refused again with no diagnostic. The fidelity half of the ticket (a
//          dry-run not emitting the TOMBSTONED row at all) was already satisfied at
//          HEAD and is pinned by tests/unit/upgrade-dry-run-tombstone.test.ts.
// v1.119.0 (2026-11-25, T-20261124-007 — design
//          docs/designs/2026-11-25-upgrade-runner-machinery-batch-design.md §4.7):
//          `.github/gitleaks-full.toml` joins the LOCKED always-take-template
//          list — the full-scan secrets config reaches every fleet repository as
//          a byte copy of templates/common/.github/gitleaks-full.toml.
// v1.118.0 (2026-11-25, T-20261124-013 / U-20261123-003 — design
//          docs/designs/2026-11-25-upgrade-runner-machinery-batch-design.md §4.6):
//          four script-lane gaps. (a) UNVISITED SCRIPTS — collectScriptFiles
//          also enumerates `.py` (the co-work deck scripts live outside both
//          lanes and were copied by hand); after both script lanes every file
//          under templates/<variant>/scripts and templates/common/scripts that
//          no lane placed gets an UNCLASSIFIED (WARN) decision row.
//          (b) REGISTRY ROWS — after the last script pass one loop compares the
//          @version of each script whose project copy equals the template with
//          its scripts/SCRIPTS.md row, calls reconcileScriptRegistry on a
//          mismatch, and records REGISTRY_DRIFT (ERROR) when the row still
//          disagrees. (c) L0-ONLY SCRIPTS — scriptRowGate skips a script whose
//          only row source is the L0 registry at layer L0/L0-only with
//          L0_ONLY_SKIP (INFO); the L0→L3 layer rewrite on append is removed.
//          (d) RAW PIPE — an appended registry row escapes a pipe inside a
//          backtick code span as `\|` (upgrade-policy.ts v1.51.0 helpers).
// v1.117.0 (2026-11-25, PM finding 1 — design
//          docs/designs/2026-11-25-upgrade-runner-machinery-batch-design.md §4.8):
//          content-identity fast path in `evolvedDeliveryGuard` — a
//          CONTENT_EQUIVALENT candidate (project and deliverable byte-equal apart
//          from the version line, `last_updated` and the lifecycle block; decided
//          in upgrade-policy.ts v1.50.0) delivers the template copy with verdict
//          CONTENT_EQUIVALENT at INFO, no adopt grant needed. `markerLossBlocks`
//          still runs first: a project marker the template lacks blocks the
//          delivery. The baseline resets at manifest write, as for an adopt.
// v1.116.0 (2026-11-23, U-20261122-011 — spec
//          docs/designs/2026-11-23-variant-core-script-loss-detection-design.md §5-§6):
//          loss-attribution + eviction transparency + legacy core-delta scan.
//          (a) LOST IDS: every MARKER_LOSS row detail and the adopt-grant override
//          ADOPT row now name the LOCAL-PATCH ticket ids the delivery would lose
//          (lostLocalPatchIds, upgrade-policy v1.49.0) — a deliberate loss is
//          attributable to filed upstream tickets forever, not just counted
//          ("2 → 0 (2 lost)"). Verdict/severity matrix byte-identical.
//          (b) EVICTED LINES: on every deliver path that discards differing
//          project content — UNBASELINED_OVERWRITE, adopt-override of MARKER_LOSS,
//          ADOPT over PROJECT_EVOLVED, adopt of an unproven fork (equal-version
//          arm), and the core-locked canonical restores — the decision detail
//          carries a capped evictedDelta listing (first 10 lines + remaining
//          count) vs the recorded delivery baseline (baseline text recovered from
//          the manifest's blob id, else hash-matched against template git history;
//          unrecoverable baseline = no listing, no false positives by
//          construction; vintage-proven copies never list — the UNTOUCHED and
//          vintage short-circuits are preserved) and the exit summary gains an
//          EVICTED LINES block grouped by path.
//          (c) --audit-core-deltas [--project <path>]... (read-only, report-only,
//          exits before any pass runs): diffs each project's CORE_LOCKED_SCRIPTS
//          copies (scripts/dev-sync.ts, scripts/audit.ts — the const hoists here,
//          shared with the SYNC_IF_NEWER pass) against their recorded delivery
//          baselines and reports the PROJECT-AUTHORED DELTA (line count + capped
//          listing + LOCAL-PATCH ids inside the delta) — content equal to the last
//          delivered baseline cannot be variant-authored, so committed unmarked
//          variant blocks are found with zero false positives by construction
//          (G3 legacy discovery; the co-newbiz 0a701b29 loss class).
// v1.115.0 (2026-11-21, spec docs/designs/2026-11-21-co-utility-dedup-and-adoption-role-design.md
//          §5.3-§5.5): adoption-only engine gate — the engine is the single funnel every
//          caller passes through (manual CLI, skill-driven resync waves, gateway spawn, any
//          cron), so the gate is ENGINE-LEVEL and FAIL-CLOSED. Before any write, in every
//          mode, the target's delivered variant.json is read LAZY and FLAG-PRESENT-ONLY
//          (tenant-guard v1.98.0 §3.4 pattern): absent file / absent key / malformed JSON =
//          zero behavior change (a normal fleet target performs zero extra IO and a malformed
//          variant.json elsewhere can never fail an ordinary upgrade). consumption:
//          "adoption-only" → REFUSE with the curated-path pointer (design §5.5) — refusal-
//          grade, NOT bypassable by --yes (the outside-Projects H14 prompt is prompt-grade
//          and stays --yes-bypassable; this gate is the refusal above it). Override is
//          per-invocation only, never persisted, no config can set it: --confirm-curated
//          unlocks the target for THIS invocation; dry-run remains the default until
//          --confirm is ALSO passed (two explicit tokens, mirroring the tenant guard);
//          a non-adoption target gets a no-op WARN (behavior otherwise byte-identical).
//          New --surfaces <claim-classes> (only valid with --confirm-curated): comma list
//          validated against the dry-run plan's upgrade-policy claims (the distinct
//          resolveClaim pass ids over the effective template tree — unknown token = error
//          listing the inventory); when set, claim-classed delivery is narrowed to the
//          selected passes (TEMPLATE TREE SYNC / VARIANT ASSET DIRS / REGION PROFILES /
//          PROCEDURES / GOVERNANCE FILES / SYNC_IF_NEWER agents·skills·scripts) — the
//          pass identity constants come from upgrade-policy, never string literals where
//          an export exists. Scope note (documented, not silent): passes OUTSIDE the claim
//          vocabulary (LOCKED/MERGE/DOCS_MERGE/DOCS_OVERWRITE/COMMANDS_SYNC, platform
//          merges, add-if-missing seeds) still run — the curated runbook reviews the
//          dry-run plan first and uses --platform for platform surfaces.
// v1.114.0 (2026-11-20, T-20261120-003 — design
//          docs/designs/2026-11-20-upgrade-adopt-row-truthfulness-design.md):
//          VARIANT-SCRIPTS WALK-ABORT FIX — DECISION ROWS NOW COVER EVERY OWNED
//          PATH. The nested `syncVariantScripts` walk aborted on the FIRST
//          evolvedDeliveryGuard conflict-skip: `if (!proceeded) return;` (the
//          versioned arm and the unversioned arm alike) returned out of the
//          recursive walk function, so every scripts/<variant>/ file visited
//          after the first skip got NO decision row, NO CONFLICT/SKIP line, and
//          NO copy from the variant channel — the 2026-11-19 co-deck 0.30.0
//          wave's persisted manifest carried VARIANT SCRIPTS rows for exactly
//          one walked file (auto-calibrate.ts, the alphabetically-first
//          conflict-skip) while the pass owns ~34, and the .mjs/.json surfaces
//          the common scripts pass never collects (collectScriptFiles is .ts
//          only) lost both channels at once. An adopt-template grant is parsed
//          and honored up to that abort, so granted paths after the first skip
//          were silently dropped on the variant channel — the grant accepted,
//          the row (via the common channel or a dry run) reading resolved, the
//          copy never happening. Both arms now use the overlay arm's
//          `if (proceeded) { ... }` shape: a guard-skip skips ONE file, the
//          walk continues, and every owned path gets exactly one truthful row
//          (no double-count — the 2026-11-18 audit 2.69.0 sole-increment
//          precedent). Also made truthful in the same family: the VARIANT
//          OVERLAY arm's syncChanged++ no longer counts conflict-skipped files
//          (moved inside `if (proceeded)`); the common scripts pass's
//          equal-version and CORE-LOCKED restore arms print the delivered
//          project path (`scripts/...`) instead of the variant-root-relative
//          key in their DRIFT/FORK/COPIED lines and pass relPath to
//          reconcileScriptRegistry. Verified-not-a-bug (row-vs-copy audit, no
//          change): evolvedDeliveryGuard's PROJECT_EVOLVED arm and
//          equalVersionRestore both run markerLossBlocks BEFORE recordDecision;
//          the NO_BASELINE arm's every deliver=true outcome reaches its copy
//          (a granted marker loss records the override ADOPT row and proceeds);
//          PROJECT_AHEAD under a grant stays PROJECT_AHEAD (adoption would
//          downgrade the project copy — the WARN row already states it).
//          Unit-pinned by tests/unit/upgrade-variant-scripts-walk.test.ts.
// v1.113.0 (2026-11-20, T-20261120-001 — design
//          docs/designs/2026-11-20-adoption-gaps-batch-design.md): VARIANT-SCOPE
//          SKILL PRUNE gains a leading source-variant adoption-residue arm
//          (U-20261119-002 gap 3). An adopted project re-based to a different
//          variant keeps the ADOPTION variant's own skills — the registry-driven
//          arm covers only variant_scoped_skills entries, and the manifest-seeded
//          KEEP protects exactly the skills the adoption seeded. The new arm
//          reads the adoption provenance (.claude/adopt-project-decisions.json,
//          written by every adopt-project run) and, when the project's variant.json
//          identity has been FLIPPED away from the adoption variant, prunes
//          proven source-variant-seeded skills — a candidate must be
//          simultaneously: declared by the source variant template, present in
//          the project, NOT in the current project manifest (PROJECT_STATE wins),
//          NOT a recorded foreign skill, NOT declared by the target variant, NOT
//          common-owned. Pure selection logic in
//          scripts/helpers/adoption-provenance.ts (unit-tested); any missing or
//          malformed input skips the arm (fail-safe, never guesses). Identity NOT
//          flipped → loud INFO only; the manifest-seeded KEEP stays the
//          documented adoption-protection behavior.
// v1.112.0 (2026-11-19, T-20261119-005 residual + T-20261119-009 — design
//          docs/designs/2026-11-19-delivery-riding-records-design.md):
//          DELIVERY-RIDING RECORDS AND REGISTRY ROWS. R1: a delivered
//          skills/<name>/SKILL.md (NEW/UPDATE arm, version-gated or hash-based,
//          common or variant pass) reconciles the project's
//          docs/lifecycle/skills/<name>.md in the same pass — generated-marker
//          records refresh to the template bytes (the marker's own contract),
//          hand-authored records get surgical Version/Owner line alignment
//          (the alignSkillRegistryRowsWithFrontmatter precedent; the record is
//          otherwise never rewritten), an absent record stays with the
//          WORKSPACE seeding channel. Decisions land as RECORD_BUMP (INFO).
//          R2: reconcileScriptRegistry consults the variant sub-registry
//          (templates/<variant>/scripts/<variant>/SCRIPTS.md, unique
//          bare-basename match — the deck/ppt-master-adapter precedent row)
//          after L0 and L1 common, synthesizing the 8-column main-registry row
//          in-pass (SCRIPT_ROW_SYNTHESIZED, INFO); a delivered script governed
//          by the MAIN registry with no row in any upstream registry FAILS
//          LOUD — the copy is skipped (fail-closed) with an UNREGISTERED_SCRIPT
//          (ERROR) row and remediation text, so an upgrade can no longer ship
//          the "Unregistered script" audit failure it used to deliver. Paths
//          under scripts/<variant>/ stay governed by the sub-registry that
//          ships alongside them (verify-scripts walkScripts rule) — no
//          per-file reconcile, silent no-op preserved. Spec-registry standing
//          seeds were evaluated and DROPPED: E5 (sync-only) is
//          acceptable-by-design for pure sync deliveries — the relevance gate
//          is recency-based (7d), so no static seed can satisfy it durably
//          (design §2 R3).
// v1.111.0 (2026-11-19, T-20261118-005 — design
//          docs/designs/2026-11-18-pin-divergence-symmetry-design.md §5-§6):
//          pin-divergence symmetry in the EXTERNAL DEPS pass (D3). Arm 2 —
//          seed-target adoption: the seed parsed once next to the channel
//          parses (invalid seed → absent, the 2c precedent);
//          resolveSeedTarget picks the compat-test target with the max-rule
//          (upstream.newer wins when present; the seed pin becomes the target
//          when the upstream check failed / found nothing and the seed pin is
//          a semver tag strictly newer than the project pin — and, when
//          upstream answered, present among upstream tags). A seed target runs
//          compatibility_test from the PROJECT root (no gate bypass): pass
//          moves pin+commit (ADOPT + changed++), fail/hold + WARN +
//          failures++ — symmetric with the upstream arm; dry-run emits an
//          UPDATE would-run row and writes nothing. Commit-only / non-semver
//          seed pins never become targets (report-only; install templates are
//          tag-only). Arm 1 — SEED_LAG reporting: classifySeedDivergence runs
//          per dep on the FINAL pin state (after every move/hold verdict
//          path) and emits report-only rows (SEED_LAG WARN for project-ahead /
//          non-semver divergence; SKIP WARN for same-pin commit divergence /
//          repo mismatch; nothing for in-sync / project-behind). Rows never
//          write, never move a seed, never increment changed/failures.
// v1.110.0 (2026-11-17, T-20261117-001 — spec
//          docs/designs/2026-11-17-root-machinery-batch-design.md §3):
//          EXTERNAL DEPS pass channel 2c — SEED-ID ADOPTION. The pass had three
//          write channels (absent-file seed copy, parse-failure reconcile,
//          v1→v2 migration) and NONE fired for a valid schema-v2 manifest
//          missing template-seed ids — the co-deck/quickdl drift class (fixed
//          one-off by co-deck PR #248; any project scaffolded before its
//          variant seed gained deps has no adoption path). Channel 2c fires
//          after the v1→v2 migration (2b) when the manifest parsed
//          successfully and a valid seed exists: the current manifest text is
//          adopted into via the pure adoptSeedEntries core
//          (helpers/external-deps-reconcile.ts v1.2.0) — add-if-missing per
//          seed id in seed order, the seed entry verbatim (the template's
//          attestation is a declared fact), existing project entries never
//          modified/reordered/dropped, schema_version stays the project's own.
//          Zero adoptions → no row, no write (byte-identical pass for the
//          16-dep-free fleet majority). One UPDATE decision row per adopted id
//          ("seed-id adoption"); --dry-run prints the rows and writes nothing
//          (existing dryTag machinery). 2c runs BEFORE the D5 gitignore
//          coverage pass (3), so adopted install_dirs get `external/<dir>/`
//          coverage on arrival — the second half of the co-deck one-off closes
//          automatically. No CLI reconcile subcommand (owner default O-5 — the
//          upgrade pass is the only adoption vehicle; it produces the decision
//          rows and honors dry-run framing). upgrade-project.ts and the
//          reconcile helper are L0-only (no templates/common mirrors).
// v1.109.0 (2026-11-16, T-20261114-005 — spec
//          docs/designs/2026-11-16-ticket-batch-dev-sync-upgrade-drift-design.md §3):
//          (a) --disposition is repeatable — grants accumulate (OR semantics, a bare
//          adopt-template stays "all"); ADOPT decision details name the matched
//          grant. (b) grant values accept {a,b} alternation and comma lists.
//          (c) an apply run on a tree that still holds the previous run's
//          UNCOMMITTED delivery (.claude/last-upgrade-delivery.json dirty) now
//          REFUSES (exit 1) before the stash instead of silently un-adopting the
//          previous run's files; guidance: commit/restore/stash the previous
//          delivery, then re-run once with all grants. A conflicted run prints the stash name. (d) the
//          preUpgradeDirty parser now reuses the -z parseStatusPorcelain helper —
//          the old line.trim() + slice(3) turned ' M AGENTS.md' into 'GENTS.md',
//          so unstaged edits were never seen as locally modified (isLocallyModified
//          now flags them: some dry-run UPDATE verdicts become CONFLICT, the H1 intent).
// v1.108.0 (2026-11-16, T-20261114-010 — spec
//          docs/designs/2026-11-16-governance-batch-design.md): the WORKSPACE seed
//          branch consults assetGate.agents for docs/lifecycle/agents/<name>.md —
//          a record for an agent the variant.json registry withholds is skipped
//          (INFO decision row) instead of seeded dangling. Already-seeded orphans
//          are not auto-deleted; cleanup rides the T-20261112-008 wave.
// v1.107.0 (2026-11-16, T-20261114-004 — spec
//          docs/designs/2026-11-16-governance-batch-design.md): settings JSON_MERGE
//          guard extension. Arm (a): the pre-merge filter extends from hooks to
//          command-bearing top-level keys (statusLine, subagentStatusLine, ...) via
//          dropMissingPathCommandEntries (lib/hook-dedupe.ts v1.2.0) — template
//          commands referencing paths absent from the project are dropped with a
//          GUARD row instead of resurrecting dead helper references. Arm (b):
//          classifyPermissionWidenings (lib/upgrade-policy.ts v1.45.0) names
//          template allow entries that widen a stricter project posture (bare
//          wildcard over a scoped tool, wildcard for an unlisted tool); they are
//          stripped from the merged payload by default with a GUARD row and a
//          WARN-severity MERGE decision; narrow additions still merge; project
//          entries are never removed.
// v1.105.0 (2026-11-13, T-20261113-002, design
//          docs/designs/2026-11-13-skill-audit-self-managed-registry-design.md):
//          SKILLS_REGISTRY_RECONCILE skips self-managed skill dirs (e.g. skills/graft/,
//          external-deps install_dirs; checked against projectDir) — no registry row is
//          synthesized for them, so a project's audit no longer re-fails after every upgrade.
// v1.106.0 (2026-11-14, spec docs/designs/2026-11-14-country-scoped-agents-registry-and-prune-design.md
//          R2, T-20261112-004): SYNC_IF_NEWER: agents/ gains the pre-delivery country guard — the
//          scaffold-time prune (prune-country-scoped-assets.ts) removes country-scoped common agents
//          (public-data-analyst, KR-scoped) for non-matching countries, but this pass re-delivered them
//          on the next upgrade visit (template has the file, pruned project lacks it → NEW copy). A
//          deliver-then-prune post-pass was tried first and REJECTED by the fixtures: the delivered
//          bytes left a stale baseline behind, re-firing TOMBSTONED (ERROR) on the next visit
//          (upgrade-decision-log caught it). Final shape: the agents pass WITHHOLDS the country-scoped
//          agent for a non-matching detectedCountry (CORRECTIVE/INFO decision row, no copy, no
//          baseline) and the workspace-seed pass withholds the agent's lifecycle record the same way;
//          no baselines are created, so nothing re-fires. Companion: country-scoped-agents.ts v1.1.0
//          reads the registry from the schema pair (T-20261112-005, R1).
// v1.104.0 (2026-11-13, U-20261112-010, design
//          docs/designs/2026-11-12-abap-delivery-docs-batch-design.md §U-010):
//          delivered-side graft→trail tool-block swap — after the MERGE and
//          DOCS_MERGE passes touch an instruction file (the five
//          AGENTS/CLAUDE/GEMINI/CODEX/HERMES docs), swapGraftForTrail
//          (lib/trail-block-parity.ts v1.1.0) replaces any graft-era
//          `<!-- graft:start -->…<!-- graft:end -->` block in the delivered
//          copy with the template's trail block (ADOPT decision row
//          TOOL_ERA_SWAP). The tool-owned block sits outside every
//          COMMON-*/WORKSPACE-MANAGED zone, so the MERGE pass preserved the
//          project's graft-era prose forever and delivered docs taught a CLI
//          absent from PATH (`graft` → `trail`, vendor rename 0.28; `trail
//          init` wires the hooks but never rewrites doc blocks). Refused when
//          the template side itself still carries a graft block; idempotent;
//          dry-run reports only.
// v1.103.0 (2026-11-12, U-20261112-003): after the template-version.txt write, the `## Template Provenance`
//          footer of docs/<variant>.context.md has its `Template-Version` line rewritten to the delivered
//          version (policy helper rewriteTemplateProvenanceVersion). The footer was scaffold-only and drifted
//          (co-consult read 0.5.3 vs template-version.txt 0.30.0). Single-line edit; dry-run reports only.
// v1.102.0 (2026-11-12, DEC-20261111-01 — design 2026-11-11-upgrade-overwrite-protection PR-B):
//          (E3) lib/template-vintage.ts — a project file whose bytes equal ANY historical
//          template revision (git blob history, CRLF-normalized, horizon 2026-06-01) is
//          vintage-proven. The scripts / variant-scripts equal-version arm now uses
//          resolveEqualVersionDisposition: baseline/vintage-proven restore is DRIFT_RESTORED
//          INFO; an unproven fork is CONFLICT (ERROR, skipped); vintage-proven
//          UNBASELINED_OVERWRITE becomes ADOPT (INFO). (E3) PROJECT_AHEAD (WARN) wherever the
//          project version exceeds the template (scripts, variant/overlay scripts, agents, skills
//          + variant skills incl. the catch-up rows, TEMPLATE TREE SYNC inline-version docs);
//          never delivered. (E3) MERGE_DROP — ci.yml and DOCS_MERGE merges override the MERGE row
//          to WARN when project-authored lines are dropped. (E4) manifest gains pendingBackport[]
//          (firstSeen carry-forward), templateDirty, engineVersion; baselines gain provenance and
//          blob; decisions gain grant. The exit summary prints a PENDING BACKPORT block.
// v1.101.1 (2026-11-12, core-locked fork arm fix): the CORE_LOCKED_SCRIPTS arm compared the unprefixed `rel` against `scripts/…` entries and never matched, so a version-bumped fork of dev-sync.ts / audit.ts fell through to a silent OK; it now compares `relPath`. Intended semantics (T-20260921-010, AGENTS.md Pluggable Variant Audit Hooks): canonical copy wins, loudly (CORE-SCRIPT FORK, DRIFT_RESTORED WARN); a LOCAL-PATCH-marked fork is MARKER_LOSS (ERROR) and kept. Fleet dry-run (6 Projects/co-*): zero verdict deltas.
// v1.101.0 (2026-11-11, DEC-20261111-01 — design
//          docs/designs/2026-11-11-upgrade-overwrite-protection-design.md PR-A):
//          (E1) EVOLVED_PRESERVE — a PROJECT_EVOLVED file whose template content is
//          unchanged since the baseline is no longer re-delivered with an EVOLVED
//          WARN: evolvedDeliveryGuard preserves it (SKIP, baseline kept) and
//          records EVOLVED_PRESERVE (WARN); --disposition adopt-template is the
//          only restore path. (E2) MARKER_LOSS (ERROR) — a marker-count guard
//          (every LOCAL-PATCH form) runs before every write that replaces an
//          existing project file: guarded whole-file deliveries, equal-version and
//          core-locked script restores, agents/ drift restores, skill-directory
//          copies, ci.yml MERGE, DOCS_MERGE / instruction-file MERGE, docs/context.md
//          splices, JSON/SCHEMA merges, LOCKED files, prune, and the platform
//          skill-mirror regeneration; the write is skipped and the project copy
//          kept. The A1 marker test recognizes every LOCAL-PATCH form. The
//          LOCAL-PATCH report prints per-file protection status.
// v1.100.0 (2026-11-11, T-20261110-009 Scope A — DEC-20261110-04 PR-2, design
//          docs/designs/2026-11-10-delivery-gating-hardening-design.md §4 A1/A2):
//          (A1) evolvedDeliveryGuard consults resolveUnbaselinedDisposition when a
//          candidate is NO_BASELINE and its project copy differs from the
//          deliverable — a LOCAL-PATCH-marked copy is CONFLICT (ERROR, SKIP;
//          --disposition adopt-template grants ADOPT), unmarked divergence records
//          UNBASELINED_OVERWRITE (WARN) and delivers (the caller's own row stays,
//          the EVOLVED guard-row + caller-row convention). First-time delivery over
//          committed project divergence is no longer a silent ADOPT/INFO.
//          (A2) parity baselining — raw-bytes passes (SYNC_IF_NEWER: scripts/,
//          VARIANT SCRIPTS, TEMPLATE TREE SYNC SYNC) note NO_BASELINE files whose
//          project bytes equal the template bytes; the manifest writer records a
//          baseline for them (provenance provable) WITHOUT adding them to files[]
//          (files[] drives isDeliveredDiff / E5 attribution at dev-sync 3.9).
//          Later divergence then classifies PROJECT_EVOLVED instead of NO_BASELINE.
// v1.99.0 (2026-11-11, T-20261110-012 Scope C — DEC-20261110-04 PR-3, design
//          docs/designs/2026-11-10-delivery-gating-hardening-design.md §4 C-A/C-E):
//          (C-A) post-delivery behavior verification in APPLY mode — before the
//          first delivery write the run hashes every colocated-test subject under
//          the project's scripts/ tree and runs its sibling `X.test.ts` in the
//          project checkout; after the passes it re-runs the siblings of every
//          delivered subject whose bytes changed (this includes the equal-version
//          DRIFT_RESTORED class). Test cases failing post-delivery that did not fail
//          pre-delivery record BEHAVIOR_REGRESSION (ERROR) → unresolved ERROR →
//          non-zero exit and D3.1 landing refusal. A runner that cannot start
//          records VERIFY_SKIPPED (INFO). Dry-run never verifies (documented
//          limitation — nothing was written). Helpers: scripts/lib/post-delivery-verify.ts.
//          (C-E) the silent `SKIP (no version)` arms of SYNC_IF_NEWER: scripts/ and
//          the VARIANT SCRIPTS overlay record UNVERSIONED_SKIP (WARN).
// v1.98.1 (2026-11-09, rogue-commit incident): all git spawns now go through a
//          local `spawnSync` shim that injects scripts/lib/git-env.ts
//          gitCleanEnv(). Historically the 23 direct spawnSync('git', …) calls
//          inherited GIT_DIR from a hook context, so fixture seeding / baselines /
//          snapshot committed into the INVOKING repository (10 rogue commits on the
//          PR branch, ~393 files, three L1 core scripts deleted).
// v1.98.0 (2026-11-09, CI fix PR #1935): the tenant-loop registry read is LAZY
//          and PATH-SCOPED — only a target whose real path contains a gw-<12hex>
//          segment (tenant projectDirs always sit under .../<principal>/gw-<12hex>/
//          project, design §3.4) consults .pipeline-state/tenant-loop-registry.json;
//          every other outside-Projects target performs zero registry IO, so a
//          stale/malformed registry can no longer fail an ordinary upgrade (the
//          CI incident where a sibling suite left a malformed repo-root registry
//          and later upgrade-project spawns inherited the fail-closed refusal).
//          Registry path seam: CO_WORKSPACE_TENANT_LOOP_REGISTRY_FILE (absolute
//          path to the registry FILE) replaces the repo-root path when set —
//          resolved at the single point lib/fleet.ts tenantLoopRegistryPath, so
//          tests keep fixture registries in mkdtemp dirs and never write the
//          real repo's gitignored state (T-20261104-003 discipline). All
//          refusal messages for plausible-tenant paths are byte-identical to
//          v1.97.0.
// v1.97.0 (2026-11-08, spec docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md
//          §3.4, WP1): tenant upgrade guard. When the resolved target matches a
//          REGISTERED tenant (lib/fleet.ts tenantForProjectPath — realpath prefix
//          match on the gateway's .pipeline-state/tenant-loop-registry.json export),
//          the guard fires BEFORE any write, in every mode: registry status must be
//          active, scopes.upgrade must be true, and isTenantWithinWindows() must be
//          satisfied at execution time (the design's §4.3 double-enforcement — the
//          same fleet.ts helper the gateway checks server-side). Each failed
//          condition is printed as the refusal reason with the tenant id and the
//          registry path (run-log rows). Tenant mode defaults to --dry-run unless
//          the NEW --confirm flag is passed (deliberately distinct from --yes,
//          which stays the outside-Projects prompt consent): --confirm alone
//          executes. Because a registered tenant lives OUTSIDE Projects/ by
//          construction, a guard-passing tenant target skips the outside-Projects
//          --yes prompt — the registry gates + --confirm are that target's consent.
//          A tenant registry that exists but fails to load (malformed) refuses
//          outside-Projects targets fail-closed (a tenant target could never be
//          verified); absent/stale/schema-major registries mean zero tenants and
//          leave non-tenant behavior byte-identical. Inside-Projects targets stay
//          governed by the fleet membership guard only (namespace separation,
//          design §2).
// v1.96.0 (2026-11-08, spec docs/designs/2026-11-08-graft-mcp-corrective-pass-design.md,
//          T-20261108-010 follow-through): GRAFT→TRAIL MCP CORRECTIVE pass — gated on
//          the migration marker (.trail/ present), it removes graft-era server entries
//          from the four delivered MCP surfaces (.mcp.json, .gemini/settings.json,
//          .codex/config.toml, opencode.json) and ensures a trail entry exists, while
//          preserving every non-graft server (co-abap's abap routing, co-newbiz's
//          project server). Needed because each surface was stuck for a different
//          delivery reason (.codex ADD_IF_MISSING never updates; .gemini/opencode
//          locally-modified CONFLICT-SKIP; .mcp.json retired-never-touched), so the
//          template flip alone can never reach delivered projects. Idempotent;
//          decision row per corrected file (INFO). R2: validate-templates gains
//          the graft-mcp-surfaces check pinning the template flip.
// v1.95.0 (2026-11-08, spec docs/designs/2026-11-08-variant-scripts-delivery-prune-design.md,
//          T-20261108-007 + T-20261108-008): variant-overlay scripts become visible to
//          delivery and prune. (R1) SYNC_IF_NEWER: scripts/ enumerates BOTH
//          templates/<variant>/scripts and templates/common/scripts (variant-preferred
//          precedence, resolveTemplate-consistent) — variant-template scripts, including
//          subdirectory trees like templates/co-work/scripts/deck/, are now delivered;
//          previously only common was walked, so templates/co-work/scripts/deck/
//          ppt-master-adapter.ts shipped to no project and blocked co-work's 0.30.0
//          landing on the external-deps V4 adapter gate. (R2) PRUNE REMOVED's scripts/
//          category consults templates/<variant>/scripts as upstream (agents/ and
//          skills/ already did) — variant-overlay scripts (co-abap's sap-*.ts,
//          registered L0+L2 per DEC-20261106-03) were classified "retired upstream
//          delivery" on the strength of their root-registry row alone and pruned with
//          their registry rows dropped, twice (11-07 + 11-08 waves), silently deleting
//          validate-abap-platform-parity.ts which co-abap's ci.yml invokes.
// v1.94.0 (2026-11-07, spec docs/designs/2026-11-07-external-deps-standard-design.md
//          §5.4 E5 / §5.6, T-20261107-005): EXTERNAL DEPS pass — (a) schema
//          v1 → v2 migration: seed ids get the v2 contract fields from the
//          template seed with the project's pin/commit kept; project-only ids
//          keep their entry with NO license (never invented; WARN row, verify
//          fails until a human declares it); always written as v2; one decision
//          row per entry. (b) E5 pre-install gate (lib/external-deps.ts v1.1.0
//          preInstallGate — license policy + R3 install-dir convention) runs
//          before the upstream check: a gated entry is never fetched or moved
//          (WARN row, counted as a failure). Review-class licenses without a
//          license_decision emit a WARN row.
// v1.93.0 (2026-11-07, spec docs/designs/2026-11-07-external-deps-standard-design.md
//          §2 item 8 / §5.6 / Addendum A.3, T-20261107-005): EXTERNAL DEPS
//          reconcile data-loss fix — the legacy/interim reconcile built its
//          result from the template SEED entries only (a project entry whose id
//          was not in the seed was silently dropped) and wrote a literal
//          schema_version 1. The core moves to helpers/external-deps-reconcile.ts
//          v1.0.0: project-only entries are PRESERVED (valid ones join the pass;
//          invalid ones are kept verbatim with a WARN row), schema_version comes
//          from the schema the reconciled document conforms to, and a project
//          file that is not valid JSON is never overwritten (SKIP + WARN).
// v1.92.0 (2026-11-07, spec docs/designs/2026-11-07-fleet-membership-ssot-design.md
//          §6.2, DEC-20261107-01): fleet membership SSOT B1 guard — an
//          inside-Projects target that is NOT a fleet member
//          (docs/fleet-membership.json via lib/fleet.ts isFleetProjectPath)
//          is REFUSED by default in every mode (preflight/dry-run/apply):
//          an upgrade would re-impose the template obligations the
//          exclusion removed. --allow-non-member is the sanctioned one-off
//          override and emits a WARN row for the run log. Malformed
//          registry → refusal (fail-closed).
// v1.91.1 (2026-11-07): variant SCRIPTS sync mkdir guard — dest scripts/<variant>/
//          may not exist in projects (co-work has no scripts/co-work/); the
//          registry copyFileSync crashed with a raw copyfile ENOENT (Node names
//          the SOURCE in `path`; the missing dest dir is the actual cause).
//          Exposed by templates/co-work/scripts/co-work/SCRIPTS.md (lifecycle
//          Check V registry). Surrounding variant-script copies already guard
//          or require an existing project file — this was the only gap.
// v1.91.0 (2026-11-07, spec docs/designs/2026-11-07-external-deps-machinery-design.md
//          — implements the upstream external-dependency machinery): new EXTERNAL DEPS pass
//          AFTER the TEMPLATE TREE SYNC pass (D3) — per dependency: git
//          ls-remote upstream tag check (semver-aware; a tag not newer than the
//          pin short-circuits to "current") → compatibility_test from the
//          project root on a newer tag → pin move (manifest pin+commit rewrite,
//          install_dir re-fetch) on test pass, or hold + WARN on fail. Every
//          dependency yields a decision-log row. --dry-run compatible (reports
//          what it would do, touches nothing; the upstream ls-remote itself is
//          read-only). NEW --external-deps-only flag runs JUST this pass
//          (documented scaffold-retry path, D2; exit 1 on failures). The pass
//          also seeds external-deps.json from the template seed when absent and
//          reconciles a legacy/interim manifest shape into the generic schema
//          (D1/D8 — the co-work interim manifest instance was reconciled by the
//          first real upgrade run, 2026-11-07), validates install_dir .gitignore coverage with auto-append
//          (D5), and TEMPLATE TREE SYNC / VARIANT ASSET DIRS now hard-skip any
//          path under a manifest install_dir (D4 — external code never flows
//          template → project). Core in scripts/lib/external-deps.ts v1.0.0.
// v1.90.0 (2026-11-03, spec docs/designs/2026-11-01-hub-consolidation-design.md
//          §15.4, ticket T-20261103-003-2): hub-consumption preflight legs —
//          after the templatesDir invariants and before the --preflight
//          apply-blockers block, upgrade runs the SAME two legs new-project
//          runs (checkConsumerMinimumVersions over the template variant.json
//          hub block + checkHubDoctrineDuplication over templatesDir via the
//          shared helpers/hub-topology.ts derivation — no copied logic).
//          Guarded by !commonOnlySync (a common-only sync delivers no variant
//          assets, so the legs are vacuous) and skipped when the workspace
//          has no valid hub_topology section (vacuously clean, fail-open on
//          registry absence). Read-only over the template tree and registry —
//          runs unconditionally in BOTH --dry-run and apply mode; a FAIL
//          prints each violation and exits 1 before any delivery-plan
//          computation.
// v1.89.0 (2026-11-01, addendum
//          docs/designs/2026-10-31-registry-platform-vocabulary-design.md
//          §Addendum): managed-block restamp decision rows + landed-vs-withheld
//          TEMPLATE_DELTA wording. (a) mergeWorkspaceManaged records one
//          TEMPLATE_DELTA (INFO) decision row per lib/managed-block-merge
//          v1.6.0 `restamps[]` entry — a managed block whose project content
//          diverged from the template and was restamped template-wins (the
//          AGENTS.md tier-model-mapping / CODEX.md COMMON-CODEX vocabulary
//          class). Decision-log parity with the PR #1787 schema precedent: the
//          MERGE pass always restamped these blocks template-wins, but only on
//          the console, so the 0.26.0 vocabulary wave's convergence state was
//          invisible in the persisted decision log. (b) the SCHEMA_MERGE
//          reporting no longer calls template-authoritative landings
//          "withheld (project-wins)": INFO-severity deltas are landing
//          documentation and print/record as "landed (template wins)"; only
//          non-INFO deltas keep the withheld wording and the withheld count.
// v1.88.0 (2026-11-01, T-20261101-001 adjudication, design addendum
//          docs/designs/2026-10-31-workspace-schema-merge-delivery-design.md
//          §Addendum): VARIANT-SCOPE SKILL PRUNE loudness + adoption guard —
//          the co-develop 0.26.0 incident (3 adopted skills / 15 paths silently
//          `git rm`-ed while the earlier SYNC_IF_NEWER pass had logged PRESERVE
//          rows) was a pass-ordering artifact between two ownership models.
//          (a) Every destructive action now records a decision row — DELETE
//          (WARN, new verdict) per pruned path; DELETE verdicts are never
//          silent. (b) Cross-variant adoption protection: a skill whose skills/
//          SSOT dir exists but which has NEITHER a variant.json
//          skill_manifest.variant_specific entry NOR a counterpart in the
//          project's delivery lineage (templates/common/skills +
//          templates/<variant>/skills) is a project-adopted asset — SKIPPED
//          with a WARN row ("unregistered project-adopted skill — seed
//          variant.json to opt into pruning") instead of deleted. Pruning
//          proceeds for registry-detected foreign skills the project did not
//          adopt: promotion-mistake copies that DO have a template counterpart,
//          and mirror-only residue (no SSOT dir). Manifest-seeded skills keep
//          the v1.43.0 KEEP behavior, now with a decision row too.
// v1.87.0 (2026-10-31, design
//          docs/designs/2026-10-31-graft-trail-migration-design.md R2.4,
//          U-20261031-009): the two trail-migration upgrade-pass tolerance
//          rules. (a) JSON_MERGE hook-entry guard: the TEMPLATE side of the
//          .claude/.gemini settings merge is pre-filtered via
//          dropMissingPathHookEntries (lib/hook-dedupe.ts v1.1.0) before the
//          deep merge — a template hook entry whose command references a
//          repo-relative path absent from the project is dropped, so a
//          trail-init-rewritten project (graft helper deleted, hooks re-pointed
//          at .trail/hook.cjs) never gets graft-era hook entries re-merged; the
//          dropped entries are reported (GUARD line) and named in the MERGE
//          decision row. (b) Retired-seed guard: when the project carries
//          .trail/ (the migration marker), the graft-era seeds .mcp.json /
//          .claude/helpers/graft-hooks.cjs / .claude/helpers/graft-statusline.cjs
//          are RETIRED (isTrailRetiredSeed, lib/upgrade-policy.ts v1.33.0) — an
//          absent-copy delivery is withheld and decision-logged SEED_SKIP
//          (retired-surface) instead of re-seeded over the rewritten tree.
//          Projects without the marker keep today's behavior byte-for-byte.
// v1.86.0 (2026-10-31, spec
//          docs/designs/2026-10-31-template-security-hardening-design.md R2.6
//          arm 1, U-20261031-008): the JSON_MERGE pass now collapses
//          exact-duplicate (event, matcher, command) hook entries in
//          .claude/settings.json via lib/hook-dedupe.ts (dedupeClaudeSettingsHooks)
//          before the merged payload lands — the array-union merge previously
//          accumulated variant graft-install hook blocks (co-consult/co-deck
//          5-SessionStart drift). The normalization applies even when the merge
//          itself is a no-op, so already-accumulated project copies heal on
//          their next upgrade visit; first occurrence wins, distinct commands
//          preserved, cross-event repeats untouched. All other passes untouched.
// v1.85.0 (2026-10-31, spec
//          docs/designs/2026-10-31-workspace-schema-merge-delivery-design.md):
//          SCHEMA_MERGE delivery policy for docs/workspace-schema.json — the
//          co-price 0.22.1→0.25.0 / co-architect 0.23.0→0.25.0 upgrade halts.
//          The TEMPLATE TREE SYNC pass gains a dedicated branch (modeled on
//          JSON_MERGE) that merge-delivers the schema instead of the
//          whole-content SYNC copy + conflict-skip path: template-owned blocks
//          (platform_surfaces, routeAudit — absent from the project) and the
//          metadata scalars ($schema/version/description) land verbatim via
//          mergeWorkspaceSchemaJson (lib v1.32.0); project-owned blocks are
//          preserved; shared blocks leaf-merge project-wins with arrays atomic
//          (never unioned). The content-level evolvedDeliveryGuard CONFLICT
//          (ERROR) is bypassed on this path by design — committed project
//          evolution is exactly what the merge absorbs; the uncommitted-local-
//          modifications CONFLICT (WARN) guard stays (pre-upgrade stash covers
//          rollback). Every withheld template change (a shared leaf whose
//          project value won) logs a TEMPLATE_DELTA decision row (WARN for
//          scalar/array divergences, INFO otherwise) — the decision log owns
//          visibility of what did not land, the upgrade stays green.
//          --disposition adopt-template=docs/workspace-schema.json remains the
//          wholesale-adopt escape hatch (ADOPT row + template bytes verbatim).
//          Malformed JSON on either side hard-SKIPs with an explicit error.
//          Dry-run parity is inherent: both sides are read from disk, nothing
//          is written, and the MERGE verdict lists landed/preserved/withheld.
// v1.84.0 (2026-10-29, spec
//          docs/designs/2026-10-29-delivery-bookkeeping-engine-design.md,
//          DEC-20261029-01 — PR1 of five): delivery bookkeeping engine, four
//          groups in one engine unit. (A1) NESTED LIFECYCLE RE-STAMP: the
//          post-delivery re-stamp applies BOTH change-date primitives to each
//          delivered ∩ git-dirty file — the existing top-level
//          bumpFrontmatterLastUpdated AND the new
//          bumpNestedLifecycleLastUpdated (helpers/upgrade-versions.ts v1.2.0),
//          so a version-gated delivery no longer leaves
//          `lifecycle.last_updated` claiming a pre-delivery date (the
//          co-abap staleness class); `last_reviewed` is NEVER engine-stamped
//          (DEC-20261029-01 condition 1). The T-20261028-002
//          deliveredRels ∩ git-dirty restriction is the honesty guard — a
//          write that leaves the tree clean is not re-stamped. (A3) OPT-IN
//          CHANGELOG SCAFFOLDING: new `--changelog-entry` flag (apply-mode
//          only, default OFF — CHANGELOG.md is project-owned) inserts one
//          editable chore(upgrade) bullet at the top of the project
//          CHANGELOG's first [Unreleased] section (section created when
//          absent) via helpers/upgrade-versions.ts scaffoldChangelogEntry;
//          idempotent per template version; runs BEFORE the manifest write so
//          the CHANGELOG change rides the recorded delivery (files[]
//          attribution; PIPELINE_ARTIFACT_PATHS membership keeps dev-sync
//          step 3.9 tolerant). (B1) TOMBSTONE_CLEARED (INFO, lib
//          v1.31.0): an applied --clear-tombstone grant that deletes ≥ 1
//          manifest entry now records an auditable decision row naming the
//          glob and the dropped paths — the retraction is visible in the
//          unified decision log instead of a silent manifest rewrite; the
//          shipped baseline-drop semantics (v1.79.0, 94a390945) are unchanged
//          and pinned by regression tests. (B2) TOMBSTONE PRUNE SYMMETRY:
//          the tombstones carry-forward now prunes entries whose template
//          counterpart left the template tree — the exact mirror of the
//          baselines rule (v1.79.0); a template-departed tombstone is provably
//          inert (tombstoneGuard is reachable only from template-walking
//          passes) and the deletion-intent history lives in past decision
//          logs and ticket records. (D1) STUB_VERSION_DIVERGENCE (INFO, lib
//          v1.31.0): the agents/ STUB skip arm reports a stub whose existing
//          `version` differs from its template counterpart's — the backfill
//          contract blesses the pin (never overwrites) but the divergence was
//          invisible; placed after the primary skip rows so a consumer reading
//          a path's first decision row still sees the verdict.
// v1.83.0 (2026-10-28, design
//          docs/designs/2026-10-28-instruction-ownership-backport-hardening-design.md
//          D6): `--port-candidates` — the mechanical would-revert list.
//          Dry-run-only (the flag REFUSES in apply mode — design §10 Q3
//          default; §5.2's "apply ignores the flag" is intentionally
//          strengthened to a usage error so a silent no-op can never be
//          mistaken for a clean report). In --dry-run --port-candidates mode
//          the normal pass output is suppressed and the run ends with a
//          machine-readable inventory (--json: one document per project;
//          default: markdown operator view) of exactly which project deltas
//          the next apply would revert or escalate, composed from the data the
//          dry-run already computed — the unified decision log + the D9
//          stub-composed drift set:
//
//            { schemaVersion: 1, project, generatedAt, templateVersion,
//              sections: {
//                conflict_bound:           CONFLICT rows (agents/ version-gt
//                                          + equal-version escalation, D2
//                                          census-gated adapted-span replaces),
//                tombstone_candidates:     TOMBSTONED rows (first observation —
//                                          needs --tombstone or restore),
//                stub_composed_mismatches: D9 stub-composed drift rows (the
//                                          one-time composed-byte heal),
//                adapted_span_candidates:  EVOLVED_REGION rows (the D2 census
//                                          port-backlog feed) },
//              summary: { per-section counts + errorCount } }
//
//          each item {path, surface, trigger, disposition} (design §5.2). The
//          report is exit-0 report-only — it informs the operator/nightly, it
//          never gates.
// v1.82.0 (2026-10-28, design
//          docs/designs/2026-10-28-instruction-ownership-backport-hardening-design.md
//          D1-D4): instruction-file region taxonomy + merge-time region census
//          + skeleton registry widening. (D1) the five instruction files
//          (AGENTS.md/CLAUDE.md/GEMINI.md/CODEX.md/HERMES.md) get the region
//          taxonomy of lib/upgrade-policy v1.30.0: I1 managed marker zones +
//          skeleton-registry sections (template-authoritative, delivered as
//          today), I2 VARIANT-* project-state marker sections (project state,
//          census-only per Q2), I3 free-form template-echo content.
//          (D2) mergeWorkspaceManaged computes the out-of-zone census (project
//          copy vs template side) BEFORE the merge and records its rows into
//          the unified decision log: REGION_IN_SYNC (INFO, only when the file
//          also carries divergence), EVOLVED_REGION (WARN — project adaptation
//          preserved; port candidate), TEMPLATE_AHEAD_REGION (WARN — template
//          content the project never received, or a deliberate project
//          deletion; Q1: never silently reverted, ERROR only via a write
//          channel). An in-sync file produces ZERO census rows. The two write
//          channels that can reach an adapted out-of-zone span now consult the
//          census gate: the destructive unlabeled-block count-mismatch
//          reconcile and the guarded skeleton section replace skip with a
//          CONFLICT (ERROR) decision when the span carries project-authored
//          content and no --disposition adopt-template[=glob] grant covers the
//          path (D4: the decision names the adjudicated-port procedure — land
//          the content template-side inside a managed zone or
//          skeleton-registry section with a version bump); under an explicit
//          grant the replace proceeds with its recovery snapshot and records
//          ADOPT. (D3) the ADR-0101 skeleton step widens from CLAUDE.md /
//          GEMINI.md to ALL FIVE instruction files (lib
//          platform-skeleton-merge v1.2.0); with zero registry entries for a
//          rel it is a no-op — entries land per adjudicated-port decision,
//          never big-bang. Dry-run classifies + prints the census without
//          writing (rows ride the dry-run decision summary, nothing persisted).
// v1.81.0 (2026-10-28, T-20261028-013 — spec
//          docs/designs/2026-10-28-instruction-ownership-backport-hardening-design.md
//          D9): stub-composed compare and delivery at upgrade time. When the
//          agents/ pass resolves an extends-stub to its target, the compare AND
//          delivery content is now composeResolvedAgentContent(stub, target,
//          variant) — the exact bytes the scaffold (new-project §2.3b) and the
//          adopt settling pass wrote — instead of the bare extends-target bytes
//          that re-read variant-scoped stub frontmatter (co-design i18n
//          phases:[4], co-develop [5]) as permanent PROJECT_EVOLVED drift. The
//          version gate reads the composed frontmatter (stub version wins), so
//          future stub-field changes arrive as normal version-gated ADOPT via
//          the stub version ladder; a stub-composed file that reaches the
//          equal-version drift arm with templateChanged emits one
//          STUB_VERSION_BUMP_ADVICE (INFO) row (design Q5 — advisory-only this
//          wave, no validate-templates check). MERGE_MANAGED files stay
//          excluded (pm.md — the MERGE pass owns the body) and the v1.80.0
//          STUB_SKIP/STUB_FM_BACKFILL dead-end branch is unchanged.
// v1.80.0 (2026-10-28, T-20261028-010 — spec
//          docs/designs/2026-10-28-stub-frontmatter-backfill-design.md):
//          STUB FM BACKFILL in the agents/ pass. When a template extends-stub
//          dead-ends in the STUB skip branch (MERGE_MANAGED files such as
//          agents/pm.md, or stubs whose `extends:` target does not resolve)
//          and the PROJECT file at that rel is itself stub-shaped, missing
//          top-level scalar tier/version/last_updated frontmatter keys are
//          backfilled from the template counterpart (last_updated = the
//          delivery date) via lib/upgrade-policy backfillStubFrontmatter
//          (v1.28.0, pure), the stub is written back, the path counts as
//          delivered (TIER NORMALIZED precedent), and one STUB_FM_BACKFILL
//          (INFO) decision row records the fields + source. The
//          validate-model-registry v2.1.0 missing-tier FAIL flip
//          (T-20261027-003, template-v0.22.0) turned stale project stubs red —
//          co-price/co-export/co-security agents/pm.md lacked `tier:`
//          (frontmatter predates the field; the MERGE pass never touches
//          frontmatter beyond the tier block, delivery never touches
//          MERGE_MANAGED pm.md, and normalizeAgentTierFrontmatter never ADDS a
//          missing field), so the three stubs were hand-mirrored during the
//          v0.22.0 wave — this change makes the delivery pass do it
//          mechanically. Scope: frontmatter scalars only, bodies untouched
//          (frontmatter ownership for stubs is template-side; body stays
//          project-owned, cf. U-20261028-001); the v1.75.0 extends-target arm
//          is deliberately NOT wired — every untouched branch there either
//          replaces frontmatter wholesale (fields present afterward) or
//          preserves the file under an explicit CONFLICT (ERROR) disposition.
// v1.79.0 (2026-10-28, T-20261028-014 — U-20261028-001 D4 integration defect):
//          BASELINES CARRY-FORWARD at manifest write. The writer rebuilt
//          `baselines` from the delivered set alone (T-20261027-004 D1), which
//          dropped the provenance of every path this run did NOT deliver
//          (conflict-skipped, tombstoned, disposition-skipped). The next run
//          then classified those paths NO_BASELINE, and for an agents/
//          equal-version drift the designed CONFLICT (ERROR) preservation
//          degraded into the overwrite-policy §8 migration-window WARN-deliver
//          — the 0.22.1 co-design canary proved it end-to-end: the
//          conflict-skipped agents/i18n-specialist.md lost its baseline and the
//          follow-up dry-run showed DRIFT-restore WARN + COPIED, i.e. the next
//          wave would clobber the project-canonical phases:[4] frontmatter at
//          WARN. Rule now mirrors the D1 tombstones carry-forward exactly:
//          baselines = (prior ∪ freshly delivered) − paths delivered this run;
//          delivered paths already receive fresh baselines above; prior
//          entries whose path left the template tree are pruned (never a
//          classification candidate again — the same bound that stops firing a
//          tombstone whose template counterpart is gone). schemaVersion stays
//          2; the reader side (priorBaselines, classifyProjectState) is
//          unchanged.
// v1.78.0 (2026-10-28, U-20261028-001 — spec
//          docs/designs/2026-10-28-delivery-tombstone-ownership-design.md):
//          delivery tombstones + agents/*.md project-ownership escalation
//          (PR-1a + PR-1b as ONE engine change set, design §7 rows 1–2).
//          (D1) TOMBSTONE MANIFEST KEY: the delivery manifest v2 gains the
//          additive optional `tombstones` key (schemaVersion stays 2) —
//          `{ [rel]: { hash, templateVersion, recordedAt, reason } }` — with
//          the carry-forward rule `tombstones = (prior ∪ newly recorded) −
//          paths delivered this run` (delivering a path is the natural clear
//          event). (D2/D3) TOMBSTONE GUARD: tombstoneSkip() consults
//          lib/upgrade-policy.ts tombstoneGuard in EVERY absent-copy delivery
//          branch BEFORE the copy — TEMPLATE TREE SYNC SYNC-absent / WORKSPACE
//          seed / ADD_IF_MISSING seed / JSON_MERGE seed, DOCS_OVERWRITE,
//          COMMANDS_SYNC, agents/ NEW, skills/ whole-directory NEW (common +
//          variant passes), VARIANT ASSET DIRS, ENV_SAMPLE. First observation
//          (baseline without a tombstone) logs `TOMBSTONED` (ERROR) — delivery
//          refused, run exits non-zero (design §4.4 acceptance shape);
//          recorded tombstones log `TOMBSTONED_SKIP` (INFO). Resolution flags:
//          `--tombstone <glob>` (repeatable — records the deletion as intended
//          with a reason; the confirmed run honors it immediately; under
//          --dry-run it is previewed read-only — T-20261125-003) and `--clear-tombstone <glob>` (drops entries so the
//          next run delivers the path as NEW). Per D3b `--disposition
//          adopt-template` does NOT override a tombstone — the guard never
//          reads the disposition flag. (D4) AGENTS OWNERSHIP: the agents/
//          version-gt delivery arm's EVOLVED (WARN) + deliver row is
//          reclassified to CONFLICT (ERROR) regardless of templateChanged
//          (body is template-canonical; project evolution is an explicit
//          disposition via --disposition adopt-template or the adjudicated
//          port), and the NO_BASELINE equal-version restore's decision detail
//          names the migration window ("baseline absent — verify this restore
//          against project intent"). (D6) NO resolver/classifier change —
//          resolveClaim, the baseline classifier shapes, and the severity
//          contract's existing rows are untouched. Dry-run reports candidates
//          and persists nothing (the manifest stays apply-mode-only).
// v1.77.0 (2026-10-28, T-20261028-002 — spec
//          docs/designs/2026-10-28-ticket-runner-mechanical-batch-design.md
//          §3): POST-DELIVERY RE-STAMP scope — the last_updated re-stamp walks
//          deliveredRels (expanded to files, same recursion as the manifest
//          baseline expansion) intersected with git status, instead of every
//          dirty worktree file. Pre-existing user changes open during an
//          upgrade no longer receive the delivery date; directory-delivered
//          skill roots keep full re-stamp coverage via the expansion.
// v1.76.0 (2026-10-27, T-20261027-004 — spec
//          docs/designs/2026-10-27-sync-overwrite-policy-design.md): sync/
//          overwrite policy — merge-or-preserve delivery decisions (design
//          §4–§7). (D1) PROVENANCE BASELINES: the delivery manifest gains
//          per-file baselines {hash, templateVersion} keyed by
//          baselineKeyFor (raw bytes for plain files, lifecycleless bytes for
//          agents/ so the re-stamp never reads as evolution); schemaVersion 2
//          keeps the top-level `files` array verbatim (isDeliveredDiff and the
//          PR-body compose are untouched). (D1/D2) NEXT-RUN CLASSIFICATION +
//          DISPOSITION MATRIX: every version-gated whole-content delivery
//          candidate (TEMPLATE TREE SYNC SYNC branch, DOCS_OVERWRITE both
//          sites, VARIANT ASSET DIRS, ENV_SAMPLE, scripts/ + variant-scripts +
//          overlay version-gt, agents/ + skills/ version-gt) classifies
//          against the baseline via classifyProjectState; PROJECT_EVOLVED +
//          template-changed escalates to a CONFLICT disposition (severity
//          ERROR): default SKIP — project copy preserved, delivery skipped,
//          decision recorded, run exits non-zero with an actionable summary
//          naming the §6 adjudicated-port procedure; --disposition
//          adopt-template[=glob] flips the default to adopt (deliver +
//          re-baseline). PROJECT_EVOLVED with template content unchanged
//          delivers as today, logged EVOLVED (WARN). NO_BASELINE (first run
//          after landing) degrades to today's behavior with an INFO decision.
//          (D3) UNIFIED DECISION LOG: every pass writes {path, policy, pass,
//          verdict, severity, baseline?, detail} entries — SEED_SKIP /
//          STUB_SKIP / SKELETON_COLLISION / CONTEXT_PRESERVE / DRIFT_PRESERVE
//          / DRIFT_RESTORED / MERGE / SKIP joins the delivery verdicts; the
//          manifest records decisions[] and the composed PR body gains a
//          Decisions section (counts by severity, ERROR items verbatim).
//          T-20261027-005 integration: TIER NORMALIZED / TIER DRIFT deliveries
//          log ADOPT (INFO); the MERGE-pass TIER CONFLICT keep logs EVOLVED
//          (WARN) — no duplicate or changed verdicts. agents/ equal-version
//          drift on a PROJECT_EVOLVED file reclassifies to CONFLICT (ERROR)
//          per the design's dedicated matrix row (restoring "canonical" over
//          evolved content is not self-evidently right); skills/ DRIFT
//          (preserved) keeps semantics as DRIFT_PRESERVE (WARN); scripts/
//          equal-version + CORE-SCRIPT FORK keep the ADR-0085 D3 canonical
//          restore, logged DRIFT_RESTORED (WARN). Dry-run classifies and logs
//          without writing, and previews the non-zero exit on ERROR.
// v1.75.0 (2026-10-27, T-20261027-005): ADR-0102 legacy agent tier normalization
//          in two delivery passes. (a) The MERGE pass (agents/pm.md) now
//          normalizes the project copy's legacy per-platform tier frontmatter
//          block to the template's scalar tier after the managed-block merge —
//          the merge never touches frontmatter, so the post-soak
//          validate-model-registry flip (T-20261027-003) hard-FAILed every
//          project still holding a map-form tier. Tier block ONLY; a project
//          scalar that differs from the template scalar is deliberate
//          divergence → left untouched with a TIER CONFLICT line. (b) The
//          agents/ pass no longer dead-ends on variant extends-stubs: the
//          stub's `extends:` target (the resolved template-side counterpart the
//          scaffold wrote into the project) is processed instead, so common-side
//          agent updates reach stub-shielded agents (the 13 variant
//          i18n-specialist.md files). MERGE_MANAGED files stay excluded from
//          the fall-through (their body delivery is the MERGE pass's contract —
//          the v1.49.0 stub-over-resolved-body clobber class). And the
//          equal-version drift reconcile now recognizes the tier-block-only
//          drift with a focused TIER DRIFT verdict before delivering the
//          template copy. Normalizer: lib/upgrade-policy.ts
//          normalizeAgentTierFrontmatter (v1.24.0, pure + idempotent).
// v1.74.0 (2026-10-27, U-20261026-009): POST-DELIVERY RE-STAMP — after every
//          content pass and before the delivery manifest, the engine re-stamps
//          the top-level frontmatter `last_updated` of every changed file
//          (git status) to the delivery date via
//          helpers/upgrade-versions.ts bumpFrontmatterLastUpdated. Upgrade
//          deliveries mechanically rewrote agent bodies without advancing the
//          date, so agent-lifecycle-audit emitted stale-date warnings after
//          every wave (8/9 agent files warned 2026-10-26). Scope guardrails:
//          version-touch-only writes leave the tree clean and are NOT
//          re-stamped (content change required); lifecycle-block dates and
//          files without a top-level `last_updated` key are untouched; the
//          agents/ drift compare now ignores bump-only date differences
//          (upgrade-policy lifecyclelessText, v1.23.0) so the re-stamp does
//          not manufacture drift on the next upgrade.
// v1.73.0 (2026-10-25, spec docs/designs/2026-10-25-managed-platform-skeleton-design.md,
//          ADR-0101): the MERGE pass now delivers the OUT-OF-ZONE skeleton of
//          CLAUDE.md/GEMINI.md. mergeWorkspaceManaged runs the new pure
//          lib/platform-skeleton-merge.ts (canonical-section registry v1:
//          CLAUDE §2/§3/§4.5/§5/§6, GEMINI §5) strictly AFTER
//          mergeManagedBlocks — missing registered sections are inserted at
//          template-relative anchors, drifted bodies replaced only under
//          guards G1 (no project-only heading/comment in the span) and G2
//          (≤120-line span cap), with the number-collision guard keeping
//          old-vintage renumbering (### 2. Pre-Edit Quality Gate) intact.
//          Replaced spans are snapshotted to `<target>.pre-skeleton.bak`
//          BEFORE the write, fail-closed (T-20260917-010 pattern); inserts
//          delete nothing and a second run is a silent no-op. Section content
//          is read from templates/common/<rel> at merge time — no template
//          markers added, no project file edited directly (ADR-0031); the
//          nightly project-resync wave normalizes the fleet.
// v1.72.0 (2026-10-24, T-20261024-001): Upgrade Complete summary emits the
//          copy-safe /sync landing command (git add + dev-sync with --body-file as
//          a separate argument) so operators cannot swap the argument order.
// v1.71.0 (2026-10-17, T-20261017-001 canary): VARIANT SCRIPTS SYNC gains the
//          variant OVERLAY top-level walk — templates/<variant>/scripts/*.ts deliver
//          to project scripts/ root (new-project §6.6 parity; co-abap's
//          validate-abap-platform-parity.ts was CI-referenced but never delivered).
// v1.70.6 (2026-10-14, T-20261014-002): reconcileScriptRegistry's append arm
//          delegates its boundary scan to helpers/registry-append.ts
//          registryAppendIndex (1.1.0) — retires the second inline
//          registry-append implementation with divergent boundary semantics
//          (the old scan was not ## Registry-anchored).
// v1.70.5 (2026-10-13, T-20261013-009 phase 2): COMMANDS_SYNC delivers the .gemini
//          surface's rendered <name>.toml files (extension-aware) — the toml-only
//          template conversion otherwise reached no upgraded project.
// v1.70.4 (2026-10-13, T-20261013-001): registry-append mechanics extracted to
//          helpers/registry-append.ts (L0+L1, shared with new-project §6.6).
// v1.70.3 (2026-10-13, T-20261013-010): mergeGitleaksToml extracted to
//          helpers/gitleaks-merge.ts (L0+L1) with a replacer-FUNCTION merge — a `$'`
//          sequence in a `$1`-interpolated replacement string substituted the
//          text-after-match and corrupted `$''`-anchored allowlist entries
//          (co-abap .gitleaks.toml, 0.18.0 wave).
// v1.70.2 (2026-10-13, T-20261013-006): VARIANT SCRIPTS SYNC registry rows carry
//          the <variant>/-prefixed key (scan starts at rel=variant) — bare
//          basenames duplicated the existing nested rows as ghost entries
//          (co-safety 0.18.0 canary: 15 ghosts failed the project's first
//          verify-scripts). v1.70.1 (2026-10-12, T-20261012-001): the VARIANT SCRIPTS SYNC pass appends
//          registry rows for delivered variant scripts missing from the
//          project scripts/SCRIPTS.md — co-abap's sap-mcp-proxy.ts delivered
//          without a row failed the project's first verify-scripts (nightly
//          E2E red 2026-10-11). Rows carry the script's own @version,
//          source/layer L2-only.
// v1.70.0 (2026-10-11, T-20261011-014): pre-upgrade stash inventory warning —
//          `git stash push -u` snapshots untracked but NOT gitignored files, so
//          machine-local tooling (co-abap's vsp binary — observed casualty)
//          falls outside the rollback snapshot and a delivery pass replacing
//          their directory destroys it. Before the stash, gitignored untracked
//          files are enumerated via scripts/helpers/ignored-tooling.ts
//          (unit-tested selection heuristic) and tooling-like entries are
//          warned with an inventory; the stash behavior itself is unchanged.
// v1.69.0 (2026-10-10, eight-platform coverage — spec docs/designs/2026-10-10-eight-platform-coverage-design.md):
//          --platform accepts a comma-separated list (lib/platforms.ts parsePlatformList;
//          legacy `both` = all). MERGE_FILES and COMMANDS_DIRS are the union of the selected
//          profiles. template-version.txt writes the canonical list.
// v1.68.0 (2026-10-08, T-20261007-028 + T-20261007-018): --preflight flag —
//          checks the three apply-blockers (clean working tree, open PRs on
//          the current branch, template-version.txt present/parseable) and
//          exits 0/1 WITHOUT applying; the delivery manifest write now also
//          composes .claude/last-upgrade-pr-body.md from THIS delivery at
//          delivery time (the co-deck PR #166 stale-carried-body class).
// v1.67.0 (2026-10-08, T-20261006-009 + T-20261006-010): the PRUNE REMOVED
//          agents/ category consults the workspace-root agents/ SSOT (mirroring
//          skills/ v1.35.0) — root-SSOT-delivered agents no longer get the
//          factually wrong "project-owned" KEEP basis; the VARIANT-SCOPE SKILL
//          PRUNE's registry-curated deletion exemption (the registry IS the
//          ADR-0080 record) is documented in the v1.64.0 block and the pass
//          ordering is pinned by tests/unit/upgrade-prune-order.test.ts.
// v1.66.0 (2026-10-07, spec docs/designs/2026-10-07-registry-provenance-normalization-design.md):
//          new POST-UPGRADE PROVENANCE NORMALIZE pass — after the scripts-snapshot
//          regeneration, `normalize-registry-provenance.ts` relabels fossil
//          provenance stamps in the project's scripts/SCRIPTS.md (variant-delivered
//          rows → `L2 | L2-only`, project-local rows → `L3 | L3`). Fossil `L0 | common`
//          stamps from the pre-restructure era survived every upgrade because no pass
//          touched the provenance columns (fleet inspection 2026-10-07: co-deck 60,
//          co-safety 33, co-consult 9, co-architect 6, co-game 3, co-price 2,
//          co-design 1, co-abap 1 rows). Non-fatal, dry-run aware — same contract as
//          the snapshot/manifest regeneration blocks.
// v1.65.0 (2026-10-07, U-20261006-001): scripts-snapshot.json is regenerated
//          post-upgrade. The snapshot (the L2 script-version baseline the
//          Script version comparison reads) was written only at scaffold/adopt
//          and PROJECT_STATE-preserved forever, so every upgrade after the
//          first re-reported the same stale snapshot drift. Reclassified
//          REGENERATED (upgrade-policy v1.22.0) and regenerated in place via
//          the same helper new-project §5.5c / adopt-project §15 use, with the
//          workspace-root cwd the helper's SCRIPTS.md read requires. Non-fatal:
//          a failed regeneration warns and continues (same contract as the
//          VERSION_MANIFEST / skill-graph regeneration blocks below).
// v1.64.0 (2026-10-06, U-20261006-005 upstream request from co-develop):
//          PRUNE REMOVED goes preserve-by-default for project-owned (L3)
//          agents/ and skills/ roster entries. The 2026-09-12 fleet-sync
//          hard-deleted Projects/co-develop agents/exam-bank-steward.md +
//          skills/exam-bank-operations/ (commit 43dc0c4) with no ADR-0080
//          decision record. Ownership test (no agents/skills delivery
//          registry exists — skills/SKILLS.md dropped its layer column):
//          a project file absent from EVERY template tree (variant + common
//          + root SSOT) and not manifest-blessed is project-owned → KEEP
//          ("project-owned, kept") + a pointer at the ADR-0080 deprecation
//          procedure; deletion fires only for skills with an explicit
//          retirement record (the isRetiredSkill discriminator the
//          retired-mirror sweep already uses — hoisted and shared). The
//          scripts/ registry-aware retirement path (scriptIsRetiredDelivery)
//          is unchanged.
//          T-20261006-010 ordering note: the VARIANT-SCOPE SKILL PRUNE pass
//          (registry-curated, docs/workspace-schema.json variant_scoped_skills)
//          runs BEFORE this preservation walk by design — a foreign-variant
//          skill is deleted on the strength of the owner-curated registry
//          itself, which IS the ADR-0080 decision record (the registry-curated
//          deletion exemption), so it never reaches the project-owned KEEP
//          verdict. The ordering is pinned by tests/unit/upgrade-prune-order.test.ts.
// v1.63.0 (2026-10-05, spec docs/designs/2026-10-05-country-prune-context-scrub-design.md):
//          the COUNTRY-SCOPED SKILL PRUNE context-doc scrub filter now matches
//          bold table rows (**k-dart**) and skill-path mentions
//          (skills/k-dart/SKILL.md) in addition to inline-code names — parity
//          with helpers/prune-country-scoped-assets.ts v0.4.0. Pre-fix
//          region-neutral scaffolds (e.g. co-consult's dangling `**k-dart**`
//          row) self-heal on the next upgrade. AGENTS.md filter unchanged.
// v1.61.0 (2026-10-01, T-20260930-026 PR-A, ADR-0094): `.github/workflows/ci.yml` joins the
//          MERGE pass (upgrade-policy v1.20.0 claim) via lib/ci-workflow-merge.ts —
//          template-owned jobs authoritative, PROJECT-JOBS region preserved, legacy
//          marker-less files migrated by text-slice copy. Fail-closed: any validation
//          error prints `code: detail`, writes nothing, and the run exits 1 after the
//          MERGE pass; writes go temp file -> re-validate -> atomic rename. New flag
//          `--accept-ci-perm-diff` accepts template `on`/`permissions` replacing differing
//          project values. --dry-run never writes and prints a per-project diff summary.
// v1.60.0 (2026-09-30, T-20260930-025): docs/context.md re-delivery renders the scaffold
//          placeholder map (applySubstitutions — [Project Name], <variant-name>) before
//          every write (wholesale + PRESERVE splice), so version-bumped template copies
//          stop regressing the substituted project identity that trips the audit
//          placeholder WARN every upgrade. Decision recorded: description/type stay
//          explicit human input (scaffold --description/--type or hand-fill) — they are
//          not deterministically derivable, and upgrades never overwrite project.md.
// v1.59.0 (2026-09-30, T-20260927-010): new REGION PROFILES SYNC pass — per-file
//          add-if-missing delivery of region-profiles/** (the v1.19.0 upgrade-policy
//          claim routes the paths here, out of the VARIANT ASSET DIRS hash-sync), so a
//          template update never overwrites a project-customized profile (ADR-0091 R2).
// v1.58.0 (2026-09-29): agents/ SYNC renders `[Project Name]` / `{{PROJECT_NAME}}` with the
//          project name before the drift compare and on every write — raw template text
//          made scaffolded names read as drift and reverted them to the placeholder
//          (co-work v0.8.1 upgrade; co-deck/co-design/co-develop agents already hit).
//          Delivery manifest now parses `git status --porcelain -uall` by column, so
//          unstaged-only paths lose their status prefix and new directories list files.
// v1.57.0 (2026-09-29): agent tier-comment migration — strips stale `# <model-id>`
//          comments from project agents/*.md tier lines (scaffold-time copies such as
//          i18n-specialist.md are never re-delivered); the registry resolves models.
// v1.56.0 (2026-09-28): SKILLS_REGISTRY_RECONCILE also aligns each row's
//          status/owner with the delivered SKILL.md frontmatter via
//          alignSkillRegistryRowsWithFrontmatter (previously scaffold-only).
//          An upgrade that replaced a project-local skill with the L0 copy
//          (co-architect service-design: owner service-designer → pm) left
//          the registry row stale and failed the project's skill audit with
//          `Registry owner drift`.
// v1.55.0 (2026-09-28, ADR-0093 Amendment 2): legacy `Hermes.md` is renamed to
//          `HERMES.md` before the MERGE pass. Hermes discovers only
//          `.hermes.md`/`HERMES.md` (agent/prompt_builder.py), so the mixed-case
//          name was invisible on case-sensitive filesystems (Linux, Docker).
//          Two-step rename via a temp name so case-insensitive filesystems
//          (macOS/Windows) also record the new case.
// v1.54.0 (2026-09-27, ADR-0093 — spec
//          docs/designs/2026-09-27-hermes-md-instruction-file-design.md):
//          HERMES.md joins the MERGE push for platform hermes/all — the Hermes
//          member of the CLAUDE/GEMINI/CODEX instruction-file family; the
//          COMMON-HERMES managed block makes the MERGE pass its delivery
//          channel (resolveClaim returns MERGE_MANAGED via upgrade-policy
//          v1.18.0).
// v1.51.0 (2026-09-25, ADR-0088 W2): `.hermes` joins the platform set — usage/
//          validation lists, VARIANT_ASSET_DIR_SKIP, upstream skill-name sources,
//          and both mirrorRoot sweeps (prune + retirement discriminator) cover the
//          fifth platform mirror.
// v1.50.0 (2026-09-25, Design Gate delivery repair — spec
//          docs/designs/2026-09-25-registry-policy-completeness-design.md W5
//          follow-up): SYNC_IF_NEWER scripts/ walk is fully recursive — the
//          flat one-level walk could not reach helpers/registries/*, so
//          golden-reference-loader's transitive imports shipped broken in
//          every project upgrade and the project-side Design Gate spec-check
//          crashed on import.
// v1.49.0 (2026-09-25, T-20260924-003 — spec
//          docs/designs/2026-09-25-inventory-decisions-batch-design.md R2.4):
//          the agents/ SYNC pass skips template files whose frontmatter
//          carries `extends:` (pure isExtendsStub from lib/upgrade-policy.ts),
//          logging `STUB (resolved at scaffold)`. Fixes the v1.35.0 drift
//          reconciliation clobber: an apply-mode upgrade compared the 8-line
//          template pm.md stub against the project's resolved 349-line body at
//          equal version and overwrote it ("DRIFT (restored to canonical)",
//          proven by Projects/co-work dry-run). Also protects the 13 new
//          variant i18n-specialist.md stubs.
// v1.48.0 (2026-09-25, T-20260924-011 — spec
//          docs/designs/2026-09-25-codex-merge-claim-routing-design.md D2/R4-R6):
//          the VARIANT ASSET DIRS pass consults resolveClaim per walked file and
//          delivers only files whose claim pass equals VARIANT_ASSET_DIRS_PASS —
//          the same pass-identity filter the TEMPLATE TREE SYNC pass applies.
//          Behavior delta at this commit: exactly procedures/** (claim
//          ADD_IF_MISSING / pass PROCEDURES) drops out of the pass, ending the
//          inversion where this pass's hash-sync overwrote modified project
//          procedure files before the dedicated PROCEDURES pass could preserve
//          them; skipped files log one summary line per directory (co-safety's
//          684-file dry-run stays readable). Generic asset dirs keep their
//          NEW/UPDATE/CONFLICT/COPIED verdicts; `.codex` stays in the skip set.
// v1.47.0 (2026-09-24, platform-parity P1 bugfixes — spec
//          docs/designs/2026-09-24-platform-parity-p1-bugfixes-design.md D2+D3):
//          two .codex omissions closed. (D2) The VARIANT-SCOPE SKILL PRUNE
//          iterates PLATFORM_SKILL_BASES instead of a 4-element literal — a
//          foreign-variant skill's .codex copy no longer survives every prune
//          run. (D3) `.codex` joins VARIANT_ASSET_DIR_SKIP — the variant's
//          top-level .codex/ stops being hash-synced over project-owned Codex
//          config (co-abap/co-safety, ADR-0076 D4); .codex/** delivery returns
//          to the ADD_IF_MISSING claim via TEMPLATE TREE SYNC. The pass's
//          general resolveClaim bypass is ticketed (T-20260924-011), not fixed.
// v1.46.2 (2026-09-24, spec docs/designs/2026-09-24-platform-ssot-constant-design.md):
//          behavior-neutral constant adoption — the two canonical 5-element
//          skill-base literals (country-prune loop, workspace-only sweep)
//          become PLATFORM_SKILL_BASES (lib/platforms.ts). NO behavior change.
// v1.46.1 (2026-09-24, T-20260924-008 / spec
//          2026-09-24-skills-registry-overlay-reconcile): mechanical move only —
//          extractFrontmatterVersionAndReviewed() relocates VERBATIM to
//          helpers/skills-registry.ts v1.1.0 (shared with new-project's
//          post-settle registry reconcile) and is imported back. NO behavior
//          change: the SKILLS_REGISTRY_RECONCILE delivery loop, its
//          version-less skip, and every other pass are untouched.
// v1.46.0 (2026-09-24, scaffold identity overview — spec
//          docs/designs/2026-09-24-scaffold-identity-overview-design.md §13):
//          IDENTITY SEED step after the TEMPLATE TREE SYNC pass — renders
//          templates/common/docs/project.template.md into docs/project.md ONLY
//          when absent (existing file → no write, no verdict; AC4 never
//          overwritten). The sync pass's template-side walk can never deliver
//          that path (no template-side counterpart; the ADD_IF_MISSING claim is
//          a defensive no-op), so without this step the v2.13 context.md pointer
//          upgrade would dangle in every existing project. Rendering reuses
//          applySubstitutions() (one render path with new-project §5.2) from the
//          run's resolved commonDir (H6 parity); TODO(project-overview) fallback
//          lines survive — seeded undescribed projects land audit-WARN-visible.
//          A present-but-uncommitted docs/project.md also skips the seed (the
//          pre-upgrade stash push -u hides it from the fs check; isLocallyModified
//          still sees it), so AC4 holds for dirty trees too.
// v1.45.3 (2026-09-23, root-debris incident hardening): templatesDir invariant —
//          an empty variant collapsing templatesDir onto the templates ROOT now
//          fails closed before any pass runs (see the invariant comment below).
// v1.45.2 (2026-09-23, T-20260923-003 fleet hardening 2): the walk-based prune
//          sets re-union the manifest protections the tplBasenames build used —
//          agents declared in variant.json assetGate.agents survive even when
//          the variant template does not ship their persona file (co-architect
//          design-lead/ux-researcher). The skills/ category keeps its original
//          tplBasenames path (asset gate + project manifest + upstream union).
// v1.45.1 (2026-09-23, T-20260923-003 fleet hardening): the KEEP verdict
//          switches from the project row's source cell (unreliable —
//          project-local scripts are frequently hand-registered with source
//          `L0`; the first recursive-prune fleet pass misread them as retired
//          deliveries and was reverted uncommitted) to the UPSTREAM registry:
//          prune only scripts rowed in the L0/L1 SCRIPTS.md registries;
//          unregistered and project-sourced scripts survive. Unregistered-file
//          hygiene stays with verify-scripts at audit time.
// v1.45.0 (2026-09-23, same spec 2026-09-23-upgrade-engine-l0-only-completion):
//          (1) PRUNE REMOVED's scripts/ category walks the project and template
//          trees RECURSIVELY — the pass docstring always said "recursively" but
//          the implementation only read the top level, so subdir engine helpers
//          delivered by the pre-Amendment-1 tree-sync (helpers/skills-registry.ts)
//          could never be retired; the template side walks with the same
//          recursion so delivered subdir scripts (lib/upgrade-policy.ts,
//          helpers/upgrade-versions.ts) are never misread as prunable.
//          (2) HARD-GUARD FIX: the pre-execution guards (missing project path,
//          target-not-found, realpath failure, workspace-ROOT target) now exit
//          UNCONDITIONALLY. They previously exited only under import.meta.main,
//          so a module IMPORT with a missing/ROOT target logged the error and
//          FELL THROUGH into a full upgrade against the CWD — discovered after
//          import-probe runs executed real upgrades against the workspace root
//          (stashes + workspace-skill sweep deletions, all reverted).
// v1.44.0 (2026-09-23, upgrade-engine L0-only completion — spec
//          2026-09-23-upgrade-engine-l0-only-completion-design, T-20260923-003):
//          PRUNE REMOVED's scripts/ category becomes registry-aware. A
//          scripts/SCRIPTS.md row whose source cell names the project variant
//          marks a project-local script (ADR-0031 engagement output) — absence
//          from the template is its normal state, so the prune now logs KEEP
//          instead of deleting it (the skills/ category has consulted the
//          variant manifest since its first fleet catch, 2026-09-12; the
//          scripts/ category consulted nothing and `git rm`-ed co-newbiz's
//          registered deploy-web.ts during this cycle's fleet run). A pruned
//          registered script also gets its registry row dropped
//          (dropScriptRegistryRows, legitimate-prune-only by construction) —
//          ghost rows outliving prunes were hand-remediated in the 2026-09-16
//          resync (sync-agent-status, 10 projects). Scope note: with the L1
//          engine mirror retired (same spec, T-20260923-004) the prune is what
//          retires engine copies already delivered to projects.
// @version 1.43.0
// v1.43.0 (2026-09-23, adopt-project engine prerequisites — spec
//          2026-09-23-adopt-project-conversion): two safety patches that external-project
//          adoption depends on. (1) VARIANT-SCOPE SKILL PRUNE now honors the
//          v1.17.1 safety: a skill declared in the project's variant.json
//          skill_manifest.variant_specific is kept (an adoption run seeds the manifest
//          precisely so foreign-domain skills survive the registry prune; previously
//          this pass had NO manifest check and silently `git rm`-ed adopted skills).
//          (2) .gitattributes moves out of the blind LOCKED overwrite into
//          mergeGitattributes() — merge-aware delivery on the mergeGitleaksToml
//          (v1.10.0) pattern: project-only attribute lines (GitLFS trackers, custom
//          merge drivers, the scaffold-time `docs/context.md merge=ours` rule) survive
//          the template overwrite instead of being silently stripped on every upgrade.
// @version 1.53.0
// v1.52.0 (2026-09-26, T-20260926-021): W2 HARVEST line computation extracted to the
//           pure helper `harvestVariantOnlyLines` (helpers/context-sections.ts v1.8.0)
//           and unit-tested; the harvest report now states the comparison is against
//           the single best-match common section ("not in best-match common ## X").
//           No behavioral change to the removal pass itself.
// @version 1.42.0
// v1.42.0 (2026-09-22, T-20260922-001 follow-up): W2 HARVEST in CONTEXT_COMMONIZATION —
//           lines UNIQUE to the variant copy inside a removed near-duplicate section are
//           now computed (trimmed non-empty line set difference vs the matched common
//           section) and reported as backport candidates ("W2 HARVEST — backport
//           candidates" block + summary count) instead of being silently deleted with
//           the section. Informational only — the removal itself is unchanged
//           (behavior-additive; design NG1/NG2 revised, see
//           docs/designs/2026-09-10-context-purification-design.md addendum).
// v1.41.0 (2026-09-21, T-20260922-001): SKILLS_REGISTRY_RECONCILE now ADDS rows for
//           newly delivered skills (previously skipped — T-007 contract-skill delivery
//           needed a manual backfill across 11 projects) via helpers/skills-registry.ts
//           (shape-based parser handling ## Registry, duplicated headings, and
//           category-sectioned formats; emitted cells always unquoted).
// v1.40.0 (2026-09-21, ticket batch T-20260921-007/010/016/019): (1) CONTRACT
//           common_skills bypass the frozen variant.json allowlist gate + loud
//           CONTRACT PARITY report (T-007); (2) CORE-SCRIPT FORK arm — a
//           version-bumped fork of dev-sync.ts/audit.ts is restored to canonical
//           instead of printing OK forever (T-010); (3) post-upgrade sync-skills
//           timeout 30s → 120s with explicit partial-sync warning (T-016).
// v1.39.0 (2026-09-21, ticket batch T-20260921-001/006): (1) pre-upgrade stash
//           skips gracefully on repos with no initial commit (fresh scaffolds
//           could not receive any upgrade); (2) country prune scrubs AGENTS.md
//           skill-path lines and variant context mentions of pruned k-* skills
//           — region-neutral scaffolds no longer fail their own audit.
// v1.38.0 (2026-09-21, rollout hardening — 2026-09-21-upgrade-project-rollout-
//           hardening-design): (1) SKILLS_REGISTRY_RECONCILE moved after ALL
//           skill-mutating passes — it previously ran before the skills delivery,
//           reconciling pre-delivery state and guaranteeing registry drift on
//           every version-changing delivery (co-game/co-architect rollout
//           failures). (2) Variant-skills pass gains equal-version CATCH-UP/DRIFT
//           via the shared catchUpDir helper (company-intelligence terms-ko.json
//           incident). (3) Apply-mode writes .claude/last-upgrade-delivery.json
//           recording the delivered diff so project /sync can auto-apply E5.
// v1.37.1 (2026-09-21): CATCH-UP DRIFT paths are normalized to POSIX separators
//           before printing, so Windows runs report `references/x.md` not
//           `references\x.md` (cross-platform log parity + test assertions).
// v1.37.0 (2026-09-21, skill sub-file sync): the common-skills SYNC_IF_NEWER
//           pass delivered only skills/<name>/SKILL.md, so skill sub-files
//           (references/, assets/, examples/) never reached existing projects —
//           the 2026-09-20 handbook v0.6.0 fleet upgrade shipped SKILL.md while
//           KOREAN_LANGUAGE.md and the localized copy-code.js stayed absent
//           fleet-wide (8 emergency re-delivery PRs on 2026-09-21). NEW/UPDATE
//           now copy the whole skill directory via cpSync (template files
//           overwrite same-named files, project-only files are preserved), and
//           equal-version skills get additive catch-up: missing files are
//           delivered, same-version content differences are warned as DRIFT and
//           left untouched. Variant-skills copySkillDir is now recursive so
//           depth ≥ 3 files (references/validation/*) are delivered too.
// v1.36.0 (2026-09-20, E2E refinements to T-20260920-003): retired-mirror sweep
//           hardened — a project-authored skills/<name>/ SSOT (co-newbiz: 100+
//           standalone-track skills) now preserves its mirrors, and only names
//           with an explicit retirement marker (root lifecycle record retired/
//           deprecated, or mirror SKILL.md status) are pruned; project-authored
//           orphans without a retirement decision are kept for human review.
// v1.35.0 (2026-09-20, T-20260920-001/-002/-003): three hardening changes —
//           (1) DEPENDENCY GUARD pass: scan delivered scripts' bare-package
//           imports against project package.json and report missing packages
//           (report-only, lib/dependency-guard.ts; pm-md-parser/js-yaml fleet
//           incident). (2) agents/ SYNC_IF_NEWER gains equal-version content-
//           drift reconciliation mirroring the scripts pass v1.17.2 rule
//           (lifecycle-stripped comparison — T-20260920-002 i18n-specialist).
//           (3) --prune-removed: skills/ category consults L0 root skills/ as
//           upstream, and platform mirror dirs (.claude/.gemini/.agents/.codex
//           skills) whose name has no upstream source are pruned as retired-
//           skill residue (T-20260920-003 validate-docs-links class).
// v1.34.0: --platform 'both' renamed to 'all' and expanded to cover all three
//          platforms (claude+antigravity+codex, not just the first two) —
//          added the missing `codex` value and a CODEX.md MERGE branch that
//          new-project.ts already had but this script never picked up.
// v1.33.0: ADR-0081 fleet sweep / T-20260919-003 — COMMON-CONTEXT block splice
//          under CONTEXT PRESERVE. When the wholesale docs/context.md copy is
//          skipped (project-only top-level sections) the template's
//          COMMON-CONTEXT managed block is now spliced into the preserved copy
//          (spliceCommonContextBlock, helpers/context-sections.ts v1.5.0), so
//          managed-zone policy content (e.g. the ADR-0080 authority section)
//          delivers without --force-context-sync. Project-only sections and
//          everything outside the managed block stay untouched. Dry-run logs
//          the splice without writing.
// v1.32.0: T-20260917-010 — pre-reconcile recovery snapshots. When the merge
//          lib reports replaced unlabeled span(s) (result.snapshots), the
//          wrapper writes them to `<target>.pre-reconcile.bak` BEFORE the
//          merged content lands and logs the SNAPSHOT line; a snapshot write
//          failure aborts fail-closed before that file's destructive
//          reconcile. Dry-run never writes. Design:
//          docs/designs/2026-09-17-governance-backlog-batch-design.md.
// v1.31.0: T-20260916-012 — managed-block merge extraction + keyed-block
//          destruction fix (design docs/designs/2026-09-16-managed-block-merge-fix-design.md):
//          the merge core moved to the new pure lib/managed-block-merge.ts
//          (mergeManagedBlocks; this file keeps only fs concerns) because
//          mergeWorkspaceManaged's unlabeled-blocks reconciliation phase had
//          two compounding defects: (1) projOccurrences counted ALL pattern
//          matches — keyed WORKSPACE-MANAGED/VARIANT-INJECT blocks included —
//          against a template count of UNLABELED blocks only, so a project
//          file whose only managed blocks were keyed (real case: co-develop
//          .gitignore / AGENTS.md, 2026-09-16) hit the count-mismatch branch
//          and the reconcile replaced the first-to-last span with an EMPTY
//          join — deleting the .gitignore secrets block (.env/*.pem; caught
//          only because the upgrade's own security gate failed) and AGENTS.md's
//          43-line graft block; (2) reconcile/positional offsets were captured
//          BEFORE the keyed replacements mutated the content, so legitimate
//          reconciles sliced stale positions. The lib tracks keyed and
//          unlabeled project occurrences separately, slices unlabeled spans
//          only, and re-scans unlabeled occurrences AFTER the keyed phase
//          (fresh offsets); zero-unlabeled-template reconciles still remove
//          stale unlabeled project blocks by design but can never touch keyed
//          blocks. All log lines unchanged (verbatim from the lib); COMMON-*
//          zones are key-less and byte-identical in behavior.
// v1.30.0: T-20260916-006 — upgrade-target realpath guard (H14, design
//          docs/designs/2026-09-16-upgrade-target-realpath-guard-design.md):
//          the target is canonicalized with fs.realpathSync AFTER the existsSync
//          pre-check (so the not-found error keeps firing first, unchanged, on
//          the lexical form), workspaceRoot and Projects/ are canonicalized once
//          at resolution time, and the root guard + containment check compare
//          canonical forms only — a symlink resolving to the workspace root now
//          hits the unchanged hard-fail root guard instead of slipping past
//          lexical comparison into the symlink-following existsSync/git checks.
//          The outside-Projects WARN gains a fail-closed confirm-prompt
//          (default N, precedent-style 'Proceed? [y/N]' from the
//          template-version.txt flow): it names the canonical target, fires for
//          dry-run too, and EOF/non-y answers abort with exit 1 (policy refusal,
//          not the optional-prompt exit 0); --yes stays the single scripted
//          consent token. No new flags.
// v1.29.0: T-20260916-010 — post-upgrade docs/VERSION_MANIFEST.md regeneration
//          (mirrors the skill-graph regeneration): the upgrade refreshed
//          agents/skills/scripts, so the project manifest is stale until the
//          next /sync — regenerate now via the project's own
//          scripts/generate-version-manifest.ts (cwd = projectDir, non-fatal
//          warn-and-continue). Also retires the stub-manifest class: variant
//          templates no longer ship docs/VERSION_MANIFEST.md and the file
//          joined lib/upgrade-policy.ts REGENERATED_FILES (never
//          template-delivered), so a project still carrying an old stub gets
//          a full generated manifest on its next upgrade instead.
// v1.28.0: Conflict-semantics + snapshot-honesty set (2026-09-15 project review,
//          docs/reports/2026-09-15-project-review-template-fleet.md). C2/H1: the
//          pre-upgrade stash now includes untracked files (git stash push -u) and
//          the locally-modified set is snapshotted BEFORE the stash runs, so
//          --dry-run's CONFLICT verdicts match apply instead of being silently
//          downgraded to UPDATE once the tree is stashed clean. M4: a failed
//          stash is a hard error (exit 1) — it previously masqueraded as "working
//          tree clean", leaving the upgrade without rollback coverage. H3:
//          --rollback exits 1 when the restore fails and is a no-op plan under
//          --dry-run. H2: --prune-removed falls back to a direct delete when
//          `git rm` fails on untracked files (sibling VARIANT-SCOPE SKILL PRUNE
//          pattern) and no longer counts failed prunes. M1: the script exits 1
//          when the security summary is FAILED instead of always exiting 0.
// v1.27.0: Root-target guard — a <project-path> that resolves to the workspace ROOT is
//           rejected with an error, and targets outside Projects/ print a warning. The
//           root passes both pre-flight guards (existsSync, git-repo check), and the
//           2026-09-12 root-upgrade incident (memory/2026-09-12.md) delivered the whole
//           template/L1 tree into the repo root through exactly this hole.
// v1.26.0: MANAGED_PATTERNS gains COMMON-CONTEXT (START/END) so the DOCS_MERGE
//           pass merges the common coding-guidelines zone in docs/<variant>.context.md
//           into project copies — previously projects had no delivery channel for
//           that zone (only scaffold-time copies carried it, and inconsistently).
// v1.25.0: docs/context.md project-only preservation in the TEMPLATE TREE SYNC SYNC branch —
//           a footer-bump overwrite used to clobber PROJECT-ONLY content with at most a
//           warning-only CONFLICT (and no warning at all when the copy was git-clean, which
//           every fleet project is). The SYNC branch now runs findProjectOnlySections()
//           (helpers/context-sections.ts v1.3.0) on the destination vs the incoming template:
//           project-only top-level sections (headings absent from the template, outside
//           COMMON-*/VARIANT-INJECT managed zones) or a missing version footer
//           (wholeFileOwned — fully restructured file) trigger CONTEXT PRESERVE — the copy
//           is SKIPPED with a loud per-section log — unless --force-context-sync is given,
//           in which case the overwrite proceeds and logs the discarded section count.
//           Files without project-only content keep the exact UPDATE/CONFLICT behavior;
//           dry-run produces the identical PRESERVE verdict.
// v1.24.0: graft fleet surface (ADR-0076, upgrade-policy v1.2.0) — the TEMPLATE TREE SYNC
//           pass gains an ADD_IF_MISSING branch (seed-only, PROCEDURES semantics) so
//           .codex/config.toml seeds into projects without one while co-abap/co-safety's
//           project-owned Codex config is never touched. .mcp.json/opencode.json now
//           JSON_MERGE via the existing branch; .claude/skills/graft delivers via the
//           pass's SYNC policy (hand-maintained skill, outside sync-skills' SSOT).
// v1.23.1: mainline fixes (#894 design-gate seed delivery, #895 country provenance
//           fallback) integrated in this merge.
// v1.23.0: New ENV_SAMPLE SYNC pass — .env.sample is no longer PRESERVE. Scaffold-time
//           country pruning (prune-country-scoped-assets.ts) strips country-scoped env
//           blocks from the project copy, so a wholesale template re-copy would re-inject
//           them; the pass instead delivers the template content through the shared
//           lib/env-sample.ts with the project's detected country applied (region-neutral
//           = all blocks stripped), so template env-key additions reach existing projects
//           without resurrecting pruned country profiles. Delivery is a MERGE, not an
//           overwrite (the mergeGitleaksToml lesson, v1.10.0 — Projects/co-price carries 16
//           project-only keys): template re-delivered lines drop the project's byte-equal
//           boilerplate and supersede same-NAME keys (placeholder normalization), while
//           project-only keys, their section dividers, inline notes, and commented-out
//           documentation keys are preserved verbatim under a marker section. Idempotent;
//           standard conflict warning on locally-modified copies; --dry-run parity.
// v1.22.1: Data-loss fix in --prune-removed — the skills prune category consulted only
//           templates/common/skills, so variant-owned skills delivered by the VARIANT SKILLS
//           pass (e.g. co-abap's sap-*) were marked prunable for projects without a
//           variant.json manifest. The category now also accepts the variant template's
//           skills/ directory as a template source (identity-separated projects unaffected —
//           the missing dir is filtered out).
// v1.22.0: Folded VARIANT_DOCS_SYNC into the TEMPLATE TREE SYNC pass (Phase C of
//           2026-09-11-upgrade-policy-coverage-design.md) — the 5 hardcoded files are claimed
//           by the default SYNC policy with identical inline-version/hash/conflict semantics,
//           removing the last duplicated hardcoded docs list. No behavior change; the files
//           now report under "TEMPLATE TREE SYNC" and treeChanged instead of syncChanged.
// v1.21.0: New TEMPLATE TREE SYNC pass (2026-09-11-upgrade-policy-coverage-design.md) — upgrade
//           coverage used to be enumeration, so template files with no claiming pass were
//           silently never delivered to existing projects (most of the variant docs tree —
//           user-guide, handoff-spec, VERSION_MANIFEST, skill-graph.overrides.json, variant
//           domain docs, countries/KR.md — plus .github/, .claude|gemini/settings.json,
//           .editorconfig, skills.json). Classification moved to scripts/lib/upgrade-policy.ts
//           with the fallback policy SYNC (deliver by default): this pass delivers every file
//           whose claim names it — add-if-missing, then inline-version/hash update with the
//           standard conflict warning; WORKSPACE seeds (docs/designs, docs/lifecycle, …) are
//           add-if-missing only; platform settings.json are deep-merged with project-only
//           array entries preserved. GOVERNANCE_FILES gains SECURITY.md. New companion
//           scripts/check-upgrade-coverage.ts reports (and can gate) the classification matrix.
// v1.20.0: New CONTEXT_COMMONIZATION pass (after VARIANT_DOCS_SYNC) — near-duplicate
//           sections of docs/<variant>.context.md are pruned once the refreshed
//           docs/context.md supersedes them: token-overlap >= 0.65 → REMOVE (logged),
//           >= 0.30 → REVIEW (manual Context Commonization Review, ADR-0050 Part 3 —
//           never auto-removed), below → silent. COMMON-*/VARIANT-INJECT zones and the
//           version footer are excluded; sections containing managed-zone content are
//           never auto-removed. Honors --dry-run; opt-out via
//           --skip-context-commonization. Comparison reads the template source so
//           dry-run verdicts match apply. Thresholds tuned on the real fleet
//           (docs/designs/2026-09-10-context-purification-design.md D2).
// v1.19.2: --prune-removed preserves project-declared variant-owned agents/skills
//           from variant.json in common-only sync mode (identity-separated forks
//           such as co-architect have no templates/<variant>/ source directory).
// v1.19.0: Registry-row reconciliation fixes in reconcileScriptRegistry() — (1) fall back to the
//           templates/common/scripts/SCRIPTS.md registry when the L0 row misses (scripts shipped
//           from common under variant-prefixed upstream names, e.g. the handbook/ suite, were
//           silently never registered — verify-scripts "Unregistered script" ×26 on
//           co-abap-plugin/co-architect/co-price during the 2026-09-06 fleet resync); (2) rewrite
//           an appended row's layer cell from L0/L0-only → L3, since layer-L0 rows are skipped by
//           verify-scripts at project context while the file ships on disk (upgrade-project.ts
//           itself hit this); (3) drop stale duplicate rows for the same script during version
//           update instead of first-match-only replace (lifecycle-sync-audit Check A failures on
//           co-export dispatch* rows); (4) the row version written is the delivered template
//           file's own @version (L0's row can be newer than the L1 snapshot — writing L0's
//           number tripped lifecycle-sync-audit Check A).
// v1.19.1: VARIANT_DOCS_SYNC gains the co-develop privacy-design-checklist pair (EN+KO) —
//           generalized template-grade residue of the harness-assessment privacy ADRs.
// v1.17.0: Identity-separated fork support — a project whose variant.json self-declares a variant
//           with no templates/<variant>/ dir (e.g. co-architect from co-work) is accepted in
//           "common-only" sync mode: templates/common + project-owned files only, no readiness
//           gate against a nonexistent variant template, variant-template passes no-op.
// v1.17.2: Equal-version content-drift reconciliation — SYNC_IF_NEWER scripts pass now hashes
//           same-version files and restores the canonical L1 copy when content differs (drifted
//           local forks were invisible to version-gated sync forever).
// v1.17.1: Country-prune safety — a skill the project variant.json registers in
//           skill_manifest.variant_specific is kept (with a KEEP notice) even when the detected
//           country doesn't match its scope; manifest adoption beats country inference.
// v1.16.0: New project asset allowlist gate — SYNC_IF_NEWER add-if-missing of common skills/agents now
//           consults the project variant.json (skill_manifest.allowlist / agents[].file) and SKIPS
//           unregistered NEW assets instead of injecting them (0.6.0 i18n wave tripped audit-variant
//           allowlist/parity checks in 3 projects). Existing-file updates stay ungated; variant-skills
//           pass is exempt (variant template is the authority); projects without variant.json ungated.
// v1.15.0: New PROCEDURES SYNC pass — add-if-missing delivery of the variant workflow corpus (ADR-0063); legacy projects scaffolded before the procedures wave receive procedures/ entries with project-owned preservation.
// v1.13.0: New VARIANT-SCOPE SKILL PRUNE pass — a skill present in
//           templates/common/skills/ AND in exactly one templates/co-*/skills/ is a
//           variant-exclusive skill mistakenly duplicated into common; removed from
//           projects whose variant is not the owner (skills/ SSOT + platform mirrors).
//           Closes the sound-synth leak class (docs/designs/2026-08-28-skill-hygiene-
//           and-conventions-design.md).
// v1.12.0: New GOVERNANCE FILES SYNC pass — add-if-missing delivery of top-level
//           governance files (LICENSE) that fell through every other pass (the
//           LOCKED/MERGE/DOCS/SYNC passes are path-specific and VARIANT ASSET DIRS
//           SYNC only discovers directories). Source: variant template, then
//           templates/common. Strictly add-if-missing: an existing project file is
//           always preserved (licenses are intentionally forkable — co-price's
//           commercial appendix, co-safety's filled-in copyright line).
// v1.11.0: New VARIANT ASSET DIRS SYNC pass — generically discovers and hash-syncs any
//           top-level variant template directory not already covered by the existing
//           agents/skills/scripts/docs passes (e.g. co-safety's workflows/, regulations/,
//           evidence-models/, industry-profiles/). Previously such directories had no
//           upgrade path at all: a project scaffolded before the directory existed in the
//           template (or missing it from a promotion gap) never received it, and template
//           updates to that content never reached existing projects. New/changed files are
//           copied; project-only files are left alone (no deletion — that stays a manual or
//           future --prune-removed extension).
// v1.10.1: Country-profile awareness (ADR-0057/0058) on the UPGRADE path — previously
//           only the scaffold path (new-project.ts / create-l3-scaffold.ts) knew about
//           country-scoped assets, so:
//           (1) the skills/ SYNC_IF_NEWER pass re-injected k-dart/k-law/k-kosis into
//               region-neutral projects on every upgrade, undoing scaffold-time pruning
//               (prune-country-scoped-assets.ts). A registry-driven prune pass now runs
//               after ALL skill-copy passes, with an isLocallyModified() conflict guard
//               so a project that intentionally forked a scoped skill keeps its fork.
//           (2) the post-upgrade template-version.txt rewrite dropped the country= line,
//               erasing the project's country provenance; it is now preserved (or
//               country=none written, matching the region-neutral default posture).
// v1.10.0: Two gaps found while upgrading 7 real projects in one session:
//   (1) .gitleaks.toml moved out of blind LOCKED overwrite into mergeGitleaksToml() —
//         co-abap's project-specific allowlist entries (vendored-ABAP false-positive
//         exclusion, SAP trial default-credential regex) were silently dropped by the
//         old LOCKED behavior, breaking the pre-push secret scan on the next push.
//   (2) SYNC_IF_NEWER: scripts/ now calls reconcileScriptRegistry() after every copy —
//         previously file CONTENT was synced by version but the project's own
//         scripts/SCRIPTS.md registry was never updated, so verify-scripts.ts/
//         lifecycle-sync-audit.ts failed after every single upgrade (stale version
//         numbers on existing rows, "Unregistered script" for newly-added files) and
//         required manual reconciliation every time.
// upgrade-project.ts — Upgrade an existing project to the current template version
// Usage: bun scripts/upgrade-project.ts <project-path> [--variant <variant>] [--platform <profile>[,<profile>...]|all] [--preflight] [--dry-run] [--prune-removed] [--rollback] [--yes] [--disposition keep-project=<exact-path> --keep-review=<sha256>] [--revoke-keep <exact-path>] [--allow-non-member] [--skip-context-commonization] [--force-context-sync] [--accept-ci-perm-diff]
// v1.9.0: Moved docs/context.md from DOCS_MERGE (managed-block merge) to VARIANT_DOCS_SYNC
//           (version-footer sync) — the common template carries no managed-block markers,
//           so the merge path was a silent no-op despite the file's *context.md version: X.Y*
//           footer existing specifically for this comparison. VARIANT_DOCS_SYNC's src resolution
//           generalized from a variant-dir-only join() to resolveTemplate() (variant, then common)
//           to support docs/context.md's common-only SSOT.
// v1.3.0: Added multi-pattern managed block support (WORKSPACE-MANAGED, COMMON-CLAUDE, COMMON-GEMINI);
//           removed stale agent MERGE references and CONSTITUTION.md
// v1.6.0: Added --prune-removed, --rollback, conflict detection for SYNC files, auto-discovery for script subdirs
// v1.7.0: Added DOCS_MERGE (variant/common docs), VARIANT_DOCS_SYNC, COMMANDS_SYNC;
//           extended managed block markers (VARIANT-INJECT, COMMON-AGENTS, DYNAMIC_SKILLS);
//           added sync-skills.ts post-invoke for platform skill distribution
// v1.8.0: extractScriptVersion now falls back to JSDoc `* @version` headers (files like
//           security-validator.ts were silently never synced); added variant scripts/skills
//           sync (templates/<variant>/scripts/<variant>/ and skills/<variant>/ → project);
//           agent overwrites preserve the project's local `lifecycle:` frontmatter block.
// v1.8.1: fix(mergeWorkspaceManaged): match managed blocks positionally (template's Nth
//           occurrence of a marker <-> project's Nth occurrence) instead of blindly
//           replacing every occurrence with each template block in turn — the latter
//           clobbered all N blocks with the last-processed block's content whenever a
//           single marker type (e.g. COMMON-CLAUDE) wraps multiple distinct sections.
//
// Migrated from upgrade-project.sh/ps1 per ADR-0036. No file permission manipulation.

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  copyFileSync,
  cpSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  statSync,
  rmSync,
  realpathSync,
  renameSync,
  unlinkSync,
  lstatSync,
  type Stats,
} from "node:fs";
import { findRetiredMcpSettings } from "./lib/retired-mcp-settings.ts";
import { resolve, join, dirname, basename, isAbsolute, relative } from "node:path";
import { tmpdir } from "node:os";
import { DeliveryManifestConflictError, writeDeliveryManifestIfUnchanged } from "./helpers/clear-delivery-tombstone.ts";
import { beginRollbackRecord, finalizeRollbackRecord, rollbackLastUpgrade } from "./helpers/upgrade-rollback.ts";
import { spawnSync as nodeSpawnSync } from "node:child_process";
// ── git spawn choke point (2026-11-09 rogue-commit incident) ─────────────────────
// Every `git` invocation in this engine goes through the local `spawnSync` shim
// below, which injects gitCleanEnv() so the command targets ITS OWN cwd/-C repo
// no matter what the caller exported. Without it, an engine run started from a
// hook context (pre-push exports GIT_DIR) redirected fixture seeding, stash
// baselines and snapshots into the CALLER's repository — that is exactly how 10
// rogue `Test <test@example.com>` commits landed on the PR branch. Non-git
// spawns pass through untouched.
const spawnSync = ((cmd: string, args?: readonly string[], opts?: Record<string, unknown>) =>
  nodeSpawnSync(cmd, args as string[], cmd === "git" ? { ...opts, env: gitCleanEnv() } : opts)) as typeof nodeSpawnSync;
import { createHash } from "node:crypto";
import {
  extractScriptVersion,
  preserveLifecycleFrontmatter,
  bumpFrontmatterLastUpdated,
  bumpNestedLifecycleLastUpdated,
  scaffoldChangelogEntry,
} from "./helpers/upgrade-versions.ts";
import { LOCAL_PATCH_RE, scanLocalPatches } from "./helpers/local-patch-scan.ts";
import { deliverDisclaimer, type DisclaimerResult } from "./sync-disclaimer.ts";
import { localDateISO } from "./lib/local-date.ts";
import {
  declaredSkillNames,
  isAdoptionIdentityFlipped,
  listSkillDirNames,
  loadAdoptionProvenance,
  selectSourceVariantPruneCandidates,
} from "./helpers/adoption-provenance.ts";
import {
  agentsToPrune,
  agentPrunePaths,
  loadCountryScopedAgents,
  scrubAgentReferenceLines,
  scrubAgentDetailBlocks,
} from "./lib/country-scoped-agents.ts";
import { countryScopedSkillRecordWithholding, loadCountryScopedSkills } from "./lib/country-scoped-skill-records.ts";
import {
  adoptSeedEntries,
  reconcileExternalDepsManifest,
  splitValidEntries,
} from "./helpers/external-deps-reconcile.ts";
import { blankL0Refs } from "./helpers/l0-ref-policy.ts";
import { applySubstitutions, PLACEHOLDER_TEXT_EXTENSIONS } from "./helpers/substitute-placeholders.ts";
import {
  deriveAssessmentSubjectFromRemote,
  openDelegatedRows,
  parseVariantAssessment,
  renderAssessmentSeed,
} from "./lib/ai-governance.ts";
import { selectIgnoredToolingArtifacts } from "./helpers/ignored-tooling.ts";
import { mergeGitleaksToml } from "./helpers/gitleaks-merge.ts";
import {
  dedupeClaudeSettingsHooks,
  removeRetiredHookCommands,
  dropMissingPathCommandEntries,
  dropMissingPathHookEntries,
} from "./lib/hook-dedupe.ts";
import { resolveExtendsTarget } from "./lib/extends-resolution.ts";

/** Plain-object narrow for the settings-guard call sites (T-20261114-004). */
function isPlainObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
import {
  isFleetProjectPath,
  isTenantWithinWindows,
  TENANT_ID_RE,
  tenantForProjectPath,
  type TenantLoopTenant,
} from "./lib/fleet.ts";
import { gitCleanEnv } from "./lib/git-env.ts";
import { addTrailJson, addTrailToml, addTrailZcodeJson } from "./helpers/trail-mcp.ts";
import { isSelfManagedPath } from "./lib/self-managed-tools.ts";
import { appendRegistryRows, registryAppendIndex } from "./helpers/registry-append.ts";
import {
  extractFrontmatterVersionAndReviewed,
  reconcileSkillRegistry,
  alignSkillRegistryRowsWithFrontmatter,
} from "./helpers/skills-registry.ts";
// Delivery-riding helpers (v1.112.0, T-20261119-009 — spec
// docs/designs/2026-11-19-delivery-riding-records-design.md): SKILL.md deliveries
// carry their lifecycle-record bump (R1) and script deliveries carry their
// SCRIPTS.md row (R2) in the same pass. Pure decisions live in the helper; this
// module only touches the filesystem.
import {
  buildMainRegistryRow,
  isSubRegistryGoverned,
  loadSkillOwnerMap,
  recordBumpPlan,
  variantSubRegistryRowFor,
} from "./helpers/delivery-riding.ts";
import { parseSkillFrontmatter } from "./generate-skill-lifecycle-records.ts";
import {
  splitIntoSections,
  splitContextFileSections,
  splitOffVersionFooter,
  stripVersionFooter,
  findProjectOnlySections,
  spliceCommonContextBlock,
  classifyCommonizationSection,
  harvestVariantOnlyLines,
  W2_REMOVE_THRESHOLD,
  W2_REVIEW_FLOOR,
} from "./helpers/context-sections.ts";
import {
  DECISION_SEVERITY_CONTRACT,
  TEMPLATE_TREE_SYNC_PASS,
  VARIANT_ASSET_DIRS_PASS,
  REGION_PROFILES_PASS,
  MERGE_MANAGED_FILES,
  deliverableCommonAssetDirs,
  backfillStubFrontmatter,
  backfillStubVersion,
  baselineKeyFor,
  classifyProjectState,
  convertLegacyStubShape,
  exactProjectRelativePath,
  escapeRegistryRowPipes,
  isL0OnlyRegistryRow,
  registryRowVersion,
  globToRegExp,
  expandGrantGlobs,
  INSTRUCTION_FILE_RELS,
  isExtendsStub,
  isTrailRetiredSeed,
  iterEffectiveTemplateFiles,
  lifecyclelessText,
  censusInstructionRegions,
  censusDivergentBlocks,
  composedBodyEquivalent,
  composedBodyLineDelta,
  spanCarriesProjectAuthoredLines,
  classifyPermissionWidenings,
  missingTemplatePermissionDeny,
  mergeSettingsData,
  mergeWorkspaceSchemaJson,
  normalizeAgentTierFrontmatter,
  resolveClaim,
  claimAllowsScriptDelivery,
  isScaffoldOnly,
  isScaffoldOnlyDir,
  isTemplateSourceProject,
  templateSourceError,
  SCAFFOLD_ONLY_PASS,
  resolveDisposition,
  resolveEqualVersionDisposition,
  resolveUnbaselinedDisposition,
  parseDeliveryManifest,
  projectKeepReviewHash,
  UnsupportedDeliveryManifestVersionError,
  pendingKindForDecision,
  mergePendingBackport,
  LOCAL_PATCH_MARKER_RE,
  EVICTED_LINES_CAP,
  evictedDelta,
  lostLocalPatchIds,
  markerLoss,
  markerLossDetail,
  rewriteTemplateProvenanceVersion,
  tombstoneGuard,
  type DecisionBaseline,
  type DecisionVerdict,
  type DeliveryDecision,
  type DeliveryManifest,
  type DispositionFlag,
  type FileProvenance,
  type PendingBackportEntry,
  type ProjectKeepEntry,
  type ProjectKeepReviewTuple,
  type PriorDeliveryState,
  type ProjectStateVerdict,
  toPosixPath,
  type TombstoneEntry,
} from "./lib/upgrade-policy.ts";
import { VARIANT_DELIVERY, VARIANT_REFRESH, type VariantDeliveryTable } from "./lib/variant-delivery.ts";
import {
  blobIdOf,
  blobIdsFor,
  loadTemplateBlobHistory,
  readBlobTexts,
  vintageMatch,
  type TemplateBlobHistory,
} from "./lib/template-vintage.ts";
import { missingDependencies, scanDeliveredScripts } from "./lib/dependency-guard.ts";
import {
  parseExternalDepsManifest,
  checkUpstreamTags,
  checkPinDrift,
  runCompatibilityTest,
  installDependency,
  seedPinAnchors,
  ensureGitignoreCoverage,
  isUnderAnyInstallDir,
  extractInstallDirsLoose,
  migrateManifestV1ToV2,
  preInstallGate,
  evaluateLicensePolicy,
  evaluateConfigRequirement,
  classifySeedDivergence,
  resolveSeedTarget,
  isGitDep,
  isImageDep,
  type ExternalDepEntry,
  type ExternalDepsManifest,
  type GitExternalDepEntry,
} from "./lib/external-deps.ts";
import { mergeEnvSample, pruneCountryScopedEnvBlocks } from "./lib/env-sample.ts";
import { PLATFORM_SKILL_BASES, parsePlatformList, type PlatformProfile } from "./lib/platforms.ts";
import {
  buildMergedTemplateBlocks,
  mergeManagedBlocks,
  seedBaseSections,
  isTemplateAuthoredSection,
  templateBaseSectionKeys,
} from "./lib/managed-block-merge.ts";
import { mergeSkeletonSections } from "./lib/platform-skeleton-merge.ts";
import { applyCiWorkflowMerge } from "./lib/ci-workflow-merge.ts";
import { extractTrailBlock, refreshTrailBlock, swapGraftForTrail } from "./lib/trail-block-parity.ts";
import {
  capturePreDelivery,
  changedDeliveredSubjects,
  diffNewFailures,
  type PreDeliverySnapshot,
  runTestFile,
} from "./lib/post-delivery-verify.ts";
import { composeResolvedAgentContent } from "./helpers/resolve-pm-stub.ts";
import { equivalentComposedAgent } from "./helpers/agent-frontmatter-equivalence.ts";
import { measureLocalPatchCoverage } from "./helpers/local-patch-coverage.ts";
import { verifySeedClaims } from "./helpers/seed-claim-honesty.ts";
import { parseStatusPorcelain } from "./lib/git-status.ts";

// ── Argument parsing ───────────────────────────────────────────────────────────
let projectPath = "";
let variant = "";
let platform = "all";
let dryRun = false;
// D6 (--port-candidates): dry-run-only would-revert inventory mode (see the
// v1.83.0 header). Suppressed-output classification run + terminal report.
let portCandidates = false;
// D6: --json switches the --port-candidates report to the machine-readable form.
let reportJson = false;
// v1.116.0 (U-20261122-011, design §6): --audit-core-deltas runs the read-only
// legacy scan (CORE_LOCKED_SCRIPTS copies vs their recorded delivery baselines)
// and exits BEFORE any pass runs — no gates, no stash, no writes in any mode.
// --project <path> (repeatable) selects scan roots; without it the positional
// target (or cwd) is the single root.
let auditCoreDeltas = false;
const auditProjectRoots: string[] = [];

// D6 (--port-candidates): the classification run is silent — pass output is
// suppressed from the validation block until the terminal report (restored on
// every exit path the report mode can reach).
let passOutputSuppressed = false;
const passConsole = { log: console.log, error: console.error, warn: console.warn };
function suppressPassOutput(): void {
  if (passOutputSuppressed) return;
  passOutputSuppressed = true;
  console.log = () => {};
  console.error = () => {};
  console.warn = () => {};
}
function restorePassOutput(): void {
  if (!passOutputSuppressed) return;
  console.log = passConsole.log;
  console.error = passConsole.error;
  console.warn = passConsole.warn;
  passOutputSuppressed = false;
}

/** D6: stub-originated files whose D9 composed compare found drift this run —
 *  the next apply re-delivers the composed expectation (one-time heal), so
 *  they belong in the would-revert inventory. */
const stubComposedDriftRels = new Set<string>();
let preflight = false; // T-20261007-028: check apply-blockers (clean tree, open PRs, template-version.txt) without applying
let pruneRemoved = false;
let rollback = false;
let yesFlag = false;
// v1.97.0 (tenant-loop design §3.4): explicit execute consent for a REGISTERED
// TENANT target — deliberately distinct from --yes (the outside-Projects prompt
// consent, untouched). Tenants default to dry-run without it.
let confirmFlag = false;
// v1.115.0 (adoption-role design §5.3-§5.5): per-invocation curated unlock for an
// ADOPTION-ONLY target (variant.json "consumption": "adoption-only"). Never persisted;
// no project config can set it. Dry-run remains the default until --confirm is ALSO
// passed (two explicit tokens).
let confirmCuratedFlag = false;
// v1.115.0: comma list of claim classes for a curated narrow delivery (--surfaces).
// Validated AFTER variant resolution against the effective tree's upgrade-policy
// claims; null = no selection (full plan).
let surfacesArg: string | null = null;
// Fleet membership SSOT (design docs/designs/2026-11-07-fleet-membership-ssot-design.md
// §6.2, DEC-20261107-01): operator agency for a sanctioned one-off upgrade
// into a NON-member project (e.g. cleaning up co-abap-plugin's resync
// residue). Default behavior is the refusal below; this flag emits a WARN
// row for the run log instead.
let allowNonMember = false;
let skipContextCommonization = false;
let forceContextSync = false;
let acceptCiPermDiff = false;
// v1.91.0 (external-deps design D2/D3): run JUST the EXTERNAL DEPS pass — the
// documented retry path for a scaffold whose §7.9 fetch WARNed (network down,
// git missing). Report-only decision log (the persisted manifest write belongs
// to a full upgrade); exit 1 when any dependency failed, 0 otherwise.
let externalDepsOnly = false;
// A3 (delivery-bookkeeping-engine design, spec 2026-10-29-...-design): opt-in
// CHANGELOG entry scaffolding, default OFF — CHANGELOG.md is project-owned
// (PIPELINE_ARTIFACT_PATHS member) and an unconditional engine write would
// churn every wave. Apply-mode only (refused under --dry-run, like the
// tombstone grants, so a silently-lost write can never be mistaken for a
// clean scaffold).
let changelogEntry = false;
// T-20261027-004 (D2): --disposition adopt-template[=glob] flips the CONFLICT
// (ERROR) default SKIP to deliver-and-adopt, optionally narrowed to paths
// matching the glob. Accepts `--disposition <value>` and `--disposition=<value>`.
let disposition: DispositionFlag = { mode: "default" };
// T-20261114-005 (a): every --disposition value accumulates here (OR semantics).
const dispositionGrants: string[] = [];
/** keep-project grants are exact paths; each must have a matching review hash on apply. */
const keepProjectGrants: string[] = [];
const keepReviewArgs: string[] = [];
let revokeKeepPath: string | null = null;
// U-20261028-001 (D3): tombstone grants (--tombstone, repeatable) record the
// project-side deletion of a delivered path as intended; clear grants
// (--clear-tombstone, repeatable) drop entries so the next run delivers the
// path as NEW. Both mutate the manifest, so only apply mode persists them; under
// --dry-run they are accepted as a read-only preview (T-20261125-003).
const tombstoneGrants: Array<{ re: RegExp; source: string }> = [];
// B1: each clear grant keeps its source glob so the TOMBSTONE_CLEARED decision
// row can name it (the retraction must be auditable, not just silent state).
const clearTombstoneGrants: Array<{ re: RegExp; source: string }> = [];
let tombstoneReason = "confirmed deletion intent via --tombstone (delivery-tombstone-ownership design D3)";
/** Tombstone entries recorded THIS run (grant-matched first observations) —
 *  merged into the manifest at write time (D1 carry-forward). */
const newlyTombstoned = new Map<string, string>();

const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--variant" && args[i + 1]) {
    variant = args[++i];
    continue;
  }
  if (args[i] === "--platform" && args[i + 1]) {
    platform = args[++i];
    continue;
  }
  if (args[i] === "--disposition") {
    const raw = args[i + 1]?.startsWith("--") ? "" : (args[++i] ?? "");
    applyDispositionArg(raw);
    continue;
  }
  if (args[i]?.startsWith("--disposition=")) {
    applyDispositionArg(args[i].slice("--disposition=".length));
    continue;
  }
  if (args[i] === "--keep-review") {
    const raw = args[i + 1]?.startsWith("--") ? "" : (args[++i] ?? "");
    keepReviewArgs.push(raw);
    continue;
  }
  if (args[i]?.startsWith("--keep-review=")) {
    keepReviewArgs.push(args[i].slice("--keep-review=".length));
    continue;
  }
  if (args[i] === "--revoke-keep") {
    const raw = args[i + 1]?.startsWith("--") ? "" : (args[++i] ?? "");
    setRevokeKeepPath(raw);
    continue;
  }
  if (args[i]?.startsWith("--revoke-keep=")) {
    setRevokeKeepPath(args[i].slice("--revoke-keep=".length));
    continue;
  }
  if (args[i] === "--dry-run") {
    dryRun = true;
    continue;
  }
  if (args[i] === "--port-candidates") {
    portCandidates = true;
    continue;
  }
  // v1.116.0 (U-20261122-011): legacy committed-delta scan over core scripts.
  // Accepts --project <path> and --project=<path> (repeatable).
  if (args[i] === "--audit-core-deltas") {
    auditCoreDeltas = true;
    continue;
  }
  if (args[i] === "--project" && args[i + 1]) {
    auditProjectRoots.push(args[++i]);
    continue;
  }
  if (args[i]?.startsWith("--project=")) {
    auditProjectRoots.push(args[i].slice("--project=".length));
    continue;
  }
  if (args[i] === "--json") {
    reportJson = true;
    continue;
  }
  if (args[i] === "--preflight") {
    preflight = true;
    continue;
  }
  if (args[i] === "--prune-removed") {
    pruneRemoved = true;
    continue;
  }
  if (args[i] === "--rollback") {
    rollback = true;
    continue;
  }
  if (args[i] === "--yes" || args[i] === "-y") {
    yesFlag = true;
    continue;
  }
  // v1.97.0 (tenant-loop design §3.4): execute consent for a registered TENANT
  // target. Parsed on every invocation; a non-tenant run only gets a WARN that
  // the flag is a no-op there (non-tenant behavior is otherwise unchanged).
  if (args[i] === "--confirm") {
    confirmFlag = true;
    continue;
  }
  // v1.115.0 (adoption-role design §5.4): curated unlock for an adoption-only target —
  // per-invocation only, pairs with the existing --confirm execute consent and the new
  // --surfaces claim-class selection. Accepts --surfaces <v> and --surfaces=<v>.
  if (args[i] === "--confirm-curated") {
    confirmCuratedFlag = true;
    continue;
  }
  if (args[i] === "--surfaces" && args[i + 1]) {
    surfacesArg = args[++i];
    continue;
  }
  if (args[i]?.startsWith("--surfaces=")) {
    surfacesArg = args[i].slice("--surfaces=".length);
    continue;
  }
  if (args[i] === "--allow-non-member") {
    allowNonMember = true;
    continue;
  }
  if (args[i] === "--skip-context-commonization") {
    skipContextCommonization = true;
    continue;
  }
  if (args[i] === "--force-context-sync") {
    forceContextSync = true;
    continue;
  }
  if (args[i] === "--accept-ci-perm-diff") {
    acceptCiPermDiff = true;
    continue;
  }
  // v1.91.0 (external-deps design D2/D3): EXTERNAL DEPS pass only.
  if (args[i] === "--external-deps-only") {
    externalDepsOnly = true;
    continue;
  }
  // A3 (delivery-bookkeeping-engine design): opt-in CHANGELOG entry
  // scaffolding for THIS delivery — apply-mode only, no value argument.
  if (args[i] === "--changelog-entry") {
    changelogEntry = true;
    continue;
  }
  // U-20261028-001 (D3): --tombstone <glob> (repeatable) confirms the deletion
  // intent of a previously delivered path; --clear-tombstone <glob> (repeatable)
  // drops entries so the next run delivers the path as NEW. Both apply-mode
  // only; --tombstone-reason labels the recorded entries.
  if (args[i] === "--tombstone") {
    const raw = args[i + 1]?.startsWith("--") ? "" : (args[++i] ?? "");
    applyTombstoneArg(raw);
    continue;
  }
  if (args[i]?.startsWith("--tombstone=")) {
    applyTombstoneArg(args[i].slice("--tombstone=".length));
    continue;
  }
  if (args[i] === "--tombstone-reason" && args[i + 1]) {
    tombstoneReason = args[++i].trim() || tombstoneReason;
    continue;
  }
  if (args[i]?.startsWith("--tombstone-reason=")) {
    tombstoneReason = args[i].slice("--tombstone-reason=".length).trim() || tombstoneReason;
    continue;
  }
  if (args[i] === "--clear-tombstone") {
    const raw = args[i + 1]?.startsWith("--") ? "" : (args[++i] ?? "");
    applyClearTombstoneArg(raw);
    continue;
  }
  if (args[i]?.startsWith("--clear-tombstone=")) {
    applyClearTombstoneArg(args[i].slice("--clear-tombstone=".length));
    continue;
  }
  if (!projectPath && !args[i].startsWith("--")) {
    projectPath = args[i];
    continue;
  }
}

/** Parse one --disposition value. keep-project accepts one normalized exact path, never a glob. */
function setRevokeKeepPath(raw: string): void {
  try {
    const path = exactProjectRelativePath((raw ?? "").trim());
    if (revokeKeepPath !== null) throw new Error("--revoke-keep may be supplied once");
    revokeKeepPath = path;
  } catch (e) {
    console.error(`ERROR: --revoke-keep: ${(e as Error).message}`);
    process.exit(1);
  }
}

/** Parse one --disposition value ('' | adopt-template forms | keep-project=<exact-path>).
 *  Repeated flags accumulate; `{a,b}` and comma lists expand to several globs. */
function applyDispositionArg(raw: string): void {
  const value = (raw ?? "").trim();
  if (value === "") return; // flag with no value — keep the current disposition
  if (value.startsWith("keep-project=")) {
    try {
      const path = exactProjectRelativePath(value.slice("keep-project=".length));
      if (keepProjectGrants.includes(path)) throw new Error("duplicate exact path");
      keepProjectGrants.push(path);
    } catch (e) {
      console.error(`ERROR: --disposition ${value}: ${(e as Error).message}`);
      process.exit(1);
    }
    return;
  }
  if (value === "adopt-template") {
    dispositionGrants.push("adopt-template");
  } else if (value.startsWith("adopt-template=")) {
    const glob = value.slice("adopt-template=".length).trim();
    if (!glob) {
      console.error('ERROR: --disposition adopt-template=<glob>: the glob after "=" is empty.');
      process.exit(1);
    }
    try {
      if (expandGrantGlobs(glob).length === 0) throw new Error("no glob after '='");
    } catch (e) {
      console.error(`ERROR: --disposition ${value}: ${(e as Error).message}`);
      process.exit(1);
    }
    dispositionGrants.push(value);
  } else {
    console.error(
      `ERROR: unknown --disposition value '${value}' (supported: adopt-template[=<glob>], keep-project=<exact-path>).`,
    );
    process.exit(1);
  }
  const compiled: Array<{ source: string; test: (rel: string) => boolean }> = [];
  for (const g of dispositionGrants) {
    if (g === "adopt-template") {
      compiled.push({ source: g, test: () => true });
      continue;
    }
    for (const glob of expandGrantGlobs(g.slice("adopt-template=".length))) {
      const re = globToRegExp(glob);
      compiled.push({ source: `adopt-template=${glob}`, test: (rel: string) => re.test(rel) });
    }
  }
  disposition = {
    mode: "adopt-template",
    matches: (rel: string) => compiled.some((c) => c.test(rel)),
    grants: [...dispositionGrants],
    grantFor: (rel: string) => compiled.find((c) => c.test(rel))?.source,
  };
}

// U-20261028-001 (D3/D1): tombstone confirmation and clearing mutate the
// persisted manifest, so they are APPLY-mode operations — but refusing them in a
// dry-run made the dry-run review gate unfaithful (T-20261125-003): a reviewer
// holding a dry-run that says `confirm with --tombstone <path>` could not check
// that a grant glob actually matches the tombstoned path before spending an
// apply run on it, and a typo'd glob simply refused again with no diagnostic.
// Under --dry-run the grants are therefore accepted as a READ-ONLY PREVIEW: the
// tombstone guard reports the would-be TOMBSTONED_SKIP when the grant matches,
// and an unmatched grant is reported as a WARN. Nothing is written — the
// manifest write lives inside the apply-only block, so a preview cannot persist.
const tombstoneGrantPreview = dryRun && (tombstoneGrants.length > 0 || clearTombstoneGrants.length > 0);
/** --tombstone globs that matched at least one tombstoned path this run. */
const matchedTombstoneGrants = new Set<string>();
if (tombstoneGrantPreview) {
  console.log(
    "\n  ℹ️  tombstone grants under --dry-run are previewed read-only — no entry is recorded or cleared; the apply run with the same flags performs the write.",
  );
}

// A3: --changelog-entry mutates the project CHANGELOG — apply-mode only, so a
// dry-run cannot mistake the flag for a scaffolded entry.
if (dryRun && changelogEntry) {
  console.error("ERROR: --changelog-entry is apply-mode only — re-run without --dry-run.");
  process.exit(1);
}

// D6 (design §10 Q3 default): --port-candidates is a dry-run-only report mode.
// Apply mode REFUSES the flag (a stricter reading than §5.2's "apply ignores
// it"): a silent no-op must never be mistaken for a clean report.
if (portCandidates && !dryRun) {
  console.error("ERROR: --port-candidates is a dry-run-only report mode — re-run with --dry-run --port-candidates.");
  process.exit(1);
}

// v1.115.0 (adoption-role design §5.4): --surfaces is a curated-path-only flag — it
// shapes the delivery plan for an explicitly unlocked adoption-only target, so using
// it anywhere else is a mistake, not a narrowing. Fail fast before any target IO.
if (surfacesArg !== null && !confirmCuratedFlag) {
  console.error(
    "ERROR: --surfaces is a curated-path-only flag — it is only valid together with --confirm-curated (an adoption-only target unlocked for this invocation).",
  );
  process.exit(1);
}
const reportPortCandidates = portCandidates && dryRun;
if (reportPortCandidates) {
  console.error("[port-candidates] pass output suppressed — the would-revert inventory follows on stdout.");
  suppressPassOutput();
}

/** Parse one --tombstone value: a required path glob (repeatable). */
function applyTombstoneArg(raw: string): void {
  const glob = (raw ?? "").trim();
  if (!glob) {
    // (example is deliberately neutral — docs/governance/agents/workflows.md was
    //  retired as an example because that path is re-delivered at L1, never
    //  tombstoned: spec 2026-10-28-l0-only-governance-doc-cleanup §5.1)
    console.error("ERROR: --tombstone requires a path glob (e.g. --tombstone docs/deprecated/**).");
    process.exit(1);
  }
  tombstoneGrants.push({ re: globToRegExp(glob), source: glob });
}

/** Parse one --clear-tombstone value: a required path glob (repeatable). */
function applyClearTombstoneArg(raw: string): void {
  const glob = (raw ?? "").trim();
  if (!glob) {
    console.error("ERROR: --clear-tombstone requires a path glob (e.g. --clear-tombstone docs/governance/**).");
    process.exit(1);
  }
  clearTombstoneGrants.push({ re: globToRegExp(glob), source: glob });
}

// ── --audit-core-deltas: legacy committed-delta scan (v1.116.0, U-20261122-011) ──
// Design §6 (docs/designs/2026-11-23-variant-core-script-loss-detection-design.md):
// diff each project's CORE_LOCKED_SCRIPTS copies against their recorded delivery
// baselines and report the PROJECT-AUTHORED DELTA — content equal to the last
// delivered baseline cannot be variant-authored, so committed unmarked variant
// blocks are found with zero false positives by construction. READ-ONLY and
// REPORT-ONLY: the scan runs here — BEFORE path resolution, guards, gates, the
// pre-upgrade stash or any pass — and exits 0 in every mode (findings are
// informational; the human adjudicates). This placement also lets the flag scan
// OTHER roots via --project without a positional target: a fleet sweep
// (`--audit-core-deltas --project Projects/co-a --project Projects/co-b …`) from
// the workspace root never trips the root-target guard.
const CORE_LOCKED_SCRIPTS = ["scripts/dev-sync.ts", "scripts/audit.ts"];

/** One root's scan row for runCoreDeltaAudit. */
function auditBaselineTextOf(
  workspaceRoot: string,
  templateRoots: string[],
  getHistory: () => TemplateBlobHistory,
  rel: string,
  baseline: DecisionBaseline,
): string | null {
  // 1) the manifest's recorded blob id (E4, three-way-merge base lookup) — the
  //    exact delivered bytes when the workspace object store still holds them.
  if (baseline.blob) {
    for (const t of readBlobTexts(workspaceRoot, [baseline.blob])) {
      if (baselineKeyFor(rel, t) === baseline.hash) return t;
    }
  }
  // 2) hash-match against historical template revisions: delivered core-script
  //    bytes are raw template bytes, so the baseline revision is (almost) always
  //    a committed template blob.
  const candidatePaths = templateRoots.map((r) => `${r}/${rel}`);
  for (const t of readBlobTexts(workspaceRoot, blobIdsFor(candidatePaths, getHistory()))) {
    if (baselineKeyFor(rel, t) === baseline.hash) return t;
  }
  return null; // unrecoverable — no listing (no false positives by construction)
}

/** --audit-core-deltas entry (v1.116.0): scan roots, report, exit 0. */
function runCoreDeltaAudit(): void {
  const root = realpathSync(resolve(import.meta.dir, ".."));
  const roots = auditProjectRoots.length > 0 ? auditProjectRoots : [projectPath || process.cwd()];
  console.log("# core-delta audit — committed project-authored delta vs delivered baselines");
  console.log(
    "  spec: docs/designs/2026-11-23-variant-core-script-loss-detection-design.md §6 (read-only, report-only — exit 0, nothing gates)",
  );
  let scannedRoots = 0;
  let deltaPaths = 0;
  let deltaLines = 0;
  for (const rawRoot of roots) {
    let projRoot: string;
    try {
      projRoot = realpathSync(resolve(rawRoot));
    } catch {
      console.log(`\nproject: ${rawRoot}\n  SKIP — cannot resolve the real path`);
      continue;
    }
    if (!existsSync(projRoot)) {
      console.log(`\nproject: ${rawRoot}\n  SKIP — directory not found`);
      continue;
    }
    scannedRoots++;
    console.log(`\nproject: ${projRoot}`);
    // The project's own provenance marker names its variant (canonical root copy
    // first, then the legacy .claude/ copy) — template candidates follow it.
    let rootVariant = "";
    for (const marker of [join(projRoot, "template-version.txt"), join(projRoot, ".claude", "template-version.txt")]) {
      if (!existsSync(marker)) continue;
      rootVariant = (readFileSync(marker, "utf8").match(/^variant=(.*)$/m)?.[1] ?? "").trim();
      if (rootVariant) break;
    }
    const templateRoots =
      rootVariant && rootVariant !== "common" ? [`templates/${rootVariant}`, "templates/common"] : ["templates/common"];
    let history: TemplateBlobHistory | null = null;
    const getHistory = (): TemplateBlobHistory => (history ??= loadTemplateBlobHistory(root, templateRoots));
    const manifestPath = join(projRoot, ".claude", "last-upgrade-delivery.json");
    let baselines: Record<string, DecisionBaseline> = {};
    try {
      baselines = parseDeliveryManifest(readFileSync(manifestPath, "utf8")).baselines ?? {};
    } catch (err) {
      if (err instanceof UnsupportedDeliveryManifestVersionError) throw err;
      baselines = {};
    }
    if (!existsSync(manifestPath)) console.log("  (no delivery manifest — nothing to diff)");
    for (const rel of CORE_LOCKED_SCRIPTS) {
      const copyPath = join(projRoot, rel);
      if (!existsSync(copyPath)) {
        console.log(`  ${rel} — no project copy — nothing to audit`);
        continue;
      }
      const baseline = baselines[rel];
      if (!baseline) {
        console.log(`  ${rel} — no recorded delivery baseline (never delivered under the manifest) — nothing to diff`);
        continue;
      }
      let projectText = "";
      try {
        projectText = readFileSync(copyPath, "utf8");
      } catch {
        console.log(`  ${rel} — unreadable project copy — skipped`);
        continue;
      }
      const baselineText = auditBaselineTextOf(root, templateRoots, getHistory, rel, baseline);
      if (baselineText === null) {
        console.log(
          `  ${rel} — baseline text unrecoverable (baseline ${baseline.hash.slice(0, 12)}… matches no readable blob or template revision) — no listing (compare against git history manually)`,
        );
        continue;
      }
      const delta = evictedDelta(projectText, baselineText, "");
      if (delta.lines.length === 0 && delta.truncated === 0) {
        console.log(`  ${rel} — no project-authored delta`);
        continue;
      }
      const total = delta.lines.length + delta.truncated;
      deltaPaths++;
      deltaLines += total;
      // Marker ids over the FULL authored delta (uncapped) — ids inside truncated
      // lines must not be missed.
      const keptIds = new Set([...baselineText.matchAll(LOCAL_PATCH_RE)].map((m) => m[1]));
      const ids = [
        ...new Set([...projectText.matchAll(LOCAL_PATCH_RE)].map((m) => m[1]).filter((id) => !keptIds.has(id))),
      ];
      console.log(
        `  ${rel} — PROJECT-AUTHORED DELTA: ${total} line(s) vs the delivered baseline${ids.length > 0 ? ` [LOCAL-PATCH ids: ${ids.join(", ")}]` : " (unmarked)"}`,
      );
      for (const l of delta.lines) console.log(`      - ${l.length > 160 ? `${l.slice(0, 157)}…` : l}`);
      if (delta.truncated > 0) console.log(`      (+${delta.truncated} more line(s) truncated)`);
    }
  }
  console.log(
    `\nsummary: ${scannedRoots} project(s) scanned · ${deltaPaths} path(s) with project-authored delta · ${deltaLines} authored line(s) (report-only — exit 0, nothing gates)`,
  );
  process.exit(0);
}
if (auditCoreDeltas) runCoreDeltaAudit();

if (!projectPath) {
  console.error(
    "Usage: bun scripts/upgrade-project.ts <project-path> [--variant <variant>] [--platform <profile>[,<profile>...]|all] [--dry-run] [--confirm] [--confirm-curated [--surfaces <claim-classes>]] [--prune-removed] [--rollback] [--yes] [--skip-context-commonization] [--force-context-sync] [--accept-ci-perm-diff] [--external-deps-only] [--disposition adopt-template[=<glob>[,<glob>...]]|keep-project=<exact-path>]... [--keep-review <sha256>|<exact-path>=<sha256>]... [--revoke-keep <exact-path>] [--tombstone <glob>]... [--tombstone-reason <text>] [--clear-tombstone <glob>]... [--changelog-entry] [--port-candidates [--json]] [--audit-core-deltas [--project <path>]...]",
  );
  process.exit(1);
}
let selectedProfiles: PlatformProfile[] = [];
try {
  const parsed = parsePlatformList(platform);
  selectedProfiles = parsed.profiles;
  platform = parsed.canonical;
  for (const w of parsed.warnings) console.warn(`WARN: --platform: ${w}`);
} catch (e) {
  console.error(`ERROR: --platform: ${(e as Error).message}`);
  process.exit(1);
}

// ── Resolve paths ──────────────────────────────────────────────────────────────
// Canonical root (H14, design 2026-09-16-upgrade-target-realpath-guard):
// canonicalized ONCE here so every guard and every downstream join compares or
// operates on the real path, not a lexical form that a symlinked checkout could
// diverge from.
const workspaceRoot = realpathSync(resolve(import.meta.dir, ".."));
const projectDirLexical = isAbsolute(projectPath) ? projectPath : resolve(projectPath);

// Existence pre-check BEFORE canonicalization: fs.realpathSync throws ENOENT on
// missing paths, and the not-found error must keep firing first, unchanged,
// naming the path the user typed (lexical form — kept only for this message).
if (!existsSync(projectDirLexical)) {
  console.error(`ERROR: Project directory not found: ${projectDirLexical}`);
  process.exit(1);
}

// Canonicalize the target: path.resolve is purely lexical — it does not follow
// symlinks, so a symlink named Projects/link pointing at the workspace root used
// to compare unequal under the root guard and slip through to the
// symlink-following existsSync/git checks. All guards below compare canonical
// forms only.
let projectDir = projectDirLexical;
try {
  projectDir = realpathSync(projectDirLexical);
} catch (err) {
  // existsSync just passed, so this is extraordinary (race, permissions) —
  // fail closed rather than guard on a half-resolved path.
  console.error(
    `ERROR: Could not resolve the real path of the target: ${projectDirLexical} (${(err as Error).message})`,
  );
  process.exit(1);
}

/** The project name written into delivered files and the delivery manifest. A linked
 *  worktree has an arbitrary folder name, so it takes the main checkout's folder
 *  name; anything else (bare repository, submodule, no git) keeps its folder name. */
function resolveProjectName(dir: string): string {
  const dotGit = join(dir, ".git");
  if (existsSync(dotGit) && statSync(dotGit).isFile()) {
    const r = spawnSync("git", ["-C", dir, "rev-parse", "--git-common-dir"], { encoding: "utf8" });
    const common = r.status === 0 ? resolve(dir, (r.stdout ?? "").trim()) : "";
    if (basename(common) === ".git") return basename(dirname(common));
  }
  return basename(dir);
}
const resolvedProjectName = resolveProjectName(projectDir);

// Root-target guard (incident 2026-09-12): the workspace root is L0, not a project.
// It passes the existsSync and git-repo checks below, so reject it before any
// delivery step runs; a run against the root copies the whole template/L1 tree
// into the repo root. Canonical equality: a symlink resolving to the root hits
// this guard too. Hard-fail, no bypass flag.
if (projectDir === workspaceRoot) {
  console.error(
    "ERROR: Refusing to target the workspace ROOT — root is L0, not a project (incident 2026-09-12). Pass a project directory under Projects/ instead.",
  );
  process.exit(1);
}
const projectsRoot = (() => {
  const lexical = join(workspaceRoot, "Projects");
  try {
    return realpathSync(lexical);
  } catch {
    // Projects/ is gitignored and absent on a fresh checkout — nothing to
    // canonicalize; any existing target then correctly classifies as outside.
    return lexical;
  }
})();
const relToProjects = relative(projectsRoot, projectDir);
// Windows portability (CI 2026-11-07): path.relative() CANNOT relativize
// across drives/UNC roots and returns the ABSOLUTE target path instead —
// treat that as outside (it is), or the membership guard below would
// misclassify an outside-drive target as inside-Projects and refuse it.
const targetInsideProjects = relToProjects.length > 0 && !relToProjects.startsWith("..") && !isAbsolute(relToProjects);

// ── Tenant-loop guard (v1.97.0, design 2026-11-08-gw-tenant-loop-and-hardening-design §3.4) ──
// A REGISTERED TENANT target (gateway storage, outside Projects/ by construction)
// is gated BEFORE any write, in every mode (preflight / dry-run / apply):
// registry status active + scopes.upgrade + within gateway windows, then the
// dry-run default with --confirm as the execute consent. Every failed condition
// is printed with the tenant id + registry path for the run log. Inside-Projects
// targets are fleet-namespace territory (design §2) — the guard below does not
// engage for them.
let tenantTarget: TenantLoopTenant | null = null;
if (!targetInsideProjects) {
  // v1.98.0 (CI 2026-11-09, PR #1935): the registry read is LAZY and
  // PATH-SCOPED — only a tenant-SHAPED target consults the registry at all.
  // Shape test (pure, no IO): the target's real path contains a segment
  // matching TENANT_ID_RE (gw-<12hex>), because gateway tenant projectDirs
  // always sit under .../<principal>/gw-<12hex>/project (design §3.4). A
  // non-tenant-shaped outside-Projects target performs ZERO registry IO, so a
  // stale or malformed registry file can never fail an ordinary upgrade — the
  // exact CI failure class where a sibling suite left a malformed repo-root
  // registry and every later upgrade-project spawn inherited the refusal.
  // Registry path seam for tests/fixtures: CO_WORKSPACE_TENANT_LOOP_REGISTRY_FILE
  // (absolute path to the registry FILE) replaces the repo-root path entirely
  // (resolved at the single point lib/fleet.ts tenantLoopRegistryPath).
  const tenantShapedTarget = projectDir.split(/[\\/]+/).some((seg) => TENANT_ID_RE.test(seg));
  if (tenantShapedTarget) {
    try {
      tenantTarget = tenantForProjectPath(projectDir, workspaceRoot);
    } catch (err) {
      // Fail-closed (design §6): the tenant registry exists but is unusable, so a
      // tenant target can never be verified — refuse; the message names the registry.
      console.error(
        `ERROR: tenant-loop registry failed to load — refusing to proceed (fail-closed, .pipeline-state/tenant-loop-registry.json): ${err instanceof Error ? err.message : String(err)}`,
      );
      process.exit(1);
    }
  }
  if (tenantTarget) {
    const guardReasons: string[] = [];
    if (tenantTarget.status !== "active") {
      guardReasons.push(`status=${tenantTarget.status} (registered tenants must be active)`);
    }
    if (!tenantTarget.scopes.upgrade) {
      guardReasons.push("scopes.upgrade=false");
    }
    if (!isTenantWithinWindows(tenantTarget, new Date())) {
      const w = tenantTarget.windows;
      guardReasons.push(
        `outside gateway windows (${w.tz} ${w.start}-${w.end} days=[${w.days.join(",")}] now=${new Date().toISOString()})`,
      );
    }
    if (guardReasons.length > 0) {
      // Design §3.4: the refusal rows record the tenant id + the reason
      // (suspended / scope off / out-of-window) for the run log.
      for (const r of guardReasons)
        console.warn(
          `WARN: tenant ${tenantTarget.id}: guard condition failed — ${r} (.pipeline-state/tenant-loop-registry.json) [recorded for the run log]`,
        );
      console.error(
        `ERROR: tenant ${tenantTarget.id} is not upgradeable (.pipeline-state/tenant-loop-registry.json): ${guardReasons.join("; ")}.`,
      );
      process.exit(1);
    }
    // Tenant mode defaults to dry-run; --confirm is the explicit execute consent
    // (design §3.4) — a NEW flag, distinct from --yes (prompt suppression).
    if (!dryRun && !confirmFlag) {
      console.warn(
        `WARN: tenant ${tenantTarget.id}: upgrade defaults to dry-run — pass --confirm to execute (design 2026-11-08-gw-tenant-loop-and-hardening-design §3.4).`,
      );
      dryRun = true;
    }
  } else if (confirmFlag) {
    console.warn(
      "WARN: --confirm only gates a registered tenant-loop target — ignored for this target (use --yes for the outside-Projects consent).",
    );
  }
}

// ── Adoption-only consumption gate (v1.115.0, design 2026-11-21-co-utility-dedup-and-adoption-role-design §5.3-§5.5) ──
// The engine is the single funnel every caller passes through (manual CLI, skill-driven
// resync waves, gateway spawn, any cron), so the gate lives HERE — engine-level,
// fail-closed, in every mode (preflight / dry-run / apply / rollback / external-deps-only).
// Lazy, FLAG-PRESENT-ONLY read (tenant-guard v1.98.0 pattern): a target with no
// variant.json, no `consumption` key, or an unparseable manifest performs zero behavior
// change — a normal fleet target and a malformed variant.json elsewhere can never fail an
// ordinary upgrade. `consumption: "adoption-only"` → REFUSE (refusal-grade: NOT bypassable
// by --yes, unlike the prompt-grade H14 check below) with the curated-path pointer; the
// ONLY override is --confirm-curated for this invocation, and even then dry-run remains
// the default until --confirm is also passed (two explicit tokens — design §5.3(4)).
let adoptionOnlyTarget = false;
{
  const targetVariantJsonPath = join(projectDir, "variant.json");
  if (existsSync(targetVariantJsonPath)) {
    try {
      const tvj = JSON.parse(readFileSync(targetVariantJsonPath, "utf8")) as Record<string, unknown>;
      adoptionOnlyTarget = tvj?.consumption === "adoption-only";
    } catch {
      /* malformed target variant.json — not this gate's concern (variant.json is
         PROJECT_STATE, project-owned; the fleet guard + operator cover the rest) */
    }
  }
}
if (adoptionOnlyTarget) {
  if (!confirmCuratedFlag) {
    const targetName = basename(projectDir);
    console.error(
      `ERROR: '${targetName}' declares "consumption": "adoption-only" in its variant.json — refusing the template wave (fail-closed, docs/designs/2026-11-21-co-utility-dedup-and-adoption-role-design.md §5.3).`,
    );
    console.error(
      "   Adoption projects are structurally heterogeneous (their platform docs/layout are their own); automated delivery is out of scope by default.",
    );
    console.error("   The curated manual path (design §5.5):");
    console.error(
      `     1. Review the plan:  bun scripts/upgrade-project.ts ${projectPath} --confirm-curated --dry-run`,
    );
    console.error("     2. Decide per-surface applicability (structure mapping is human curation).");
    console.error(
      "     3. Execute narrowly: append --confirm --surfaces <claim-classes> --platform <p>  (keep --confirm-curated)",
    );
    console.error("     4. Commit manually — adoption projects never auto-commit.");
    process.exit(1);
  }
  // Curated unlock active — dry-run default until --confirm (two explicit tokens).
  if (!dryRun && !confirmFlag) {
    console.warn(
      "WARN: curated unlock active — upgrade defaults to dry-run — pass --confirm to execute (design 2026-11-21-co-utility-dedup-and-adoption-role-design.md §5.5).",
    );
    dryRun = true;
  }
  console.log(
    `INFO: curated unlock active for '${basename(projectDir)}' (variant.json "consumption": "adoption-only") — delivery is operator-curated this invocation${
      surfacesArg !== null ? `; --surfaces selection: ${surfacesArg}` : ""
    }; adoption projects never auto-commit.`,
  );
} else if (confirmCuratedFlag) {
  console.warn(
    'WARN: --confirm-curated only unlocks an adoption-only target (variant.json "consumption": "adoption-only") — ignored for this target.',
  );
}

if (!targetInsideProjects && !tenantTarget) {
  console.warn(`WARN: Target is outside ${projectsRoot} — the canonical project layout is Projects/<name>.`);
  // H14: a warning the run continues past is invisible in scripts — that was the
  // 2026-09-12 incident class. Fail-closed confirm (design §4.2), reusing the
  // template-version.txt prompt precedent: EOF/closed stdin yields null → abort;
  // any non-y answer aborts; --yes is the single scripted consent token; the
  // prompt names the CANONICAL target and fires for dry-run too. Exit 1 on
  // refusal (policy refusal, deliberately not the precedent's exit 0).
  // v1.97.0: a guard-PASSING tenant target skips this prompt — the registry
  // gates + --confirm above are that target's consent (design §3.4).
  if (import.meta.main && !yesFlag) {
    const answer = prompt(`    Proceed with upgrade into ${projectDir}? [y/N] `);
    if (answer === null || !["y", "Y"].includes(answer)) {
      console.error(
        "ERROR: Outside-Projects target refused — explicit confirmation required (re-run with --yes for scripted consent).",
      );
      process.exit(1);
    }
  }
}

// Fleet membership SSOT guard (design docs/designs/2026-11-07-fleet-membership-ssot-design.md
// §6.2, DEC-20261107-01): a silent upgrade into a NON-member project would
// re-impose exactly the template obligations the user removed — upgrade-project
// is the only fleet tool that writes into a project, so the boundary is
// visible at the moment of risk. Inside-Projects targets that are not fleet
// members are refused by default; --allow-non-member keeps operator agency for
// sanctioned one-offs and emits a WARN row for the run log. Fires in every
// mode (preflight / dry-run / apply). Malformed registry → refuse
// (fail-closed, never guess membership).
if (targetInsideProjects) {
  let isMember = false;
  try {
    isMember = isFleetProjectPath(projectDir, workspaceRoot);
  } catch (err) {
    console.error(
      `ERROR: Fleet registry failed to load — refusing to proceed (fail-closed, docs/fleet-membership.json): ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exit(1);
  }
  if (!isMember) {
    const projectName = basename(projectDir);
    if (!allowNonMember) {
      console.error(
        `ERROR: '${projectName}' is not a fleet member (docs/fleet-membership.json, DEC-20261107-01) — refusing to upgrade: an upgrade would re-impose template obligations the exclusion removed. Re-run with --allow-non-member for a sanctioned one-off.`,
      );
      process.exit(1);
    }
    console.warn(
      `WARN: --allow-non-member — upgrading '${projectName}' although it is not a fleet member (docs/fleet-membership.json, DEC-20261107-01). Recorded for the run log.`,
    );
  }
}

// Validate git repo
const gitCheck = spawnSync("git", ["-C", projectDir, "rev-parse", "--git-dir"], { encoding: "utf8" });
if (gitCheck.status !== 0) {
  console.error(`ERROR: Not a git repository: ${projectDir}`);
  process.exit(1);
}

// ── Version resolution ─────────────────────────────────────────────────────────
const versionFile = join(workspaceRoot, "templates", "VERSION");
const currentVersion = existsSync(versionFile) ? readFileSync(versionFile, "utf8").trim() : "unknown";

// Platform-independent provenance marker (2026-10-01): canonical at the project root,
// with the pre-move .claude/template-version.txt still read and migrated on rewrite.
const canonicalMarker = join(projectDir, "template-version.txt");
const legacyMarker = join(projectDir, ".claude", "template-version.txt");
const templateVersionFile = existsSync(canonicalMarker) ? canonicalMarker : legacyMarker;
const legacyMarkerPresent = existsSync(legacyMarker);
let detectedVersion = "unknown";
let detectedVariant = "";
// Country provenance (ADR-0057/0058): scaffold-time country= line is the primary
// signal; docs/countries/ACTIVE.md (written by new-project.ts when a country was
// selected) is the fallback for projects whose template-version.txt predates
// country tracking — including projects upgraded by upgrade-project.ts < v1.10.1,
// which rewrote the file WITHOUT the country= line.
let countryFromVersionFile = "";

if (existsSync(templateVersionFile)) {
  const tvContent = readFileSync(templateVersionFile, "utf8");
  detectedVariant = (tvContent.match(/^variant=(.*)$/m)?.[1] ?? "").trim();
  detectedVersion = (tvContent.match(/^version=(.*)$/m)?.[1] ?? "unknown").trim();
  countryFromVersionFile = (tvContent.match(/^country=(.*)$/m)?.[1] ?? "").trim();
} else {
  console.log("\nWARNING: template-version.txt not found in this project.");
  console.log("    This project may have been created before version tracking was introduced.");
  console.log(`    Treating as: unknown -> current (${currentVersion})\n`);
  if (import.meta.main && !yesFlag) {
    const answer = prompt("    Proceed? [y/N] ") ?? "";
    if (!["y", "Y"].includes(answer)) {
      // Success-shaped failure fixed (T-20261207-020): this path used to print a
      // bare "Aborted." and exit 0, so a scripted caller could not tell a refusal
      // from a completed upgrade. A missing version baseline declined by the
      // operator is a refusal: name it, assure the tree is untouched, exit 1.
      console.error(
        "ERROR: template-version.txt is missing at the project root and the operator declined 'Treating as: unknown -> current' — no upgrade baseline, refusing the upgrade.",
      );
      console.error("Missing-baseline preflight refused before stash or delivery; project files were not modified.");
      process.exit(1);
    }
  }
}

if (!variant) {
  if (detectedVariant) {
    variant = detectedVariant;
    console.log(`Auto-detected variant: ${variant}`);
  } else {
    console.error("ERROR: Could not detect variant from template-version.txt. Specify --variant explicitly.");
    process.exit(1);
  }
}

// ── Country detection (ADR-0057/0058) ─────────────────────────────────────────
// Resolve the project's target country before any skill-copy pass runs, so the
// post-copy prune (below) can undo country-scoped skill re-injection. Precedence:
//   1. template-version.txt `country=` line (written by new-project.ts; may be
//      'none' for region-neutral projects — an explicit value is authoritative)
//   2. docs/countries/ACTIVE.md "Active jurisdiction: <CODE>" pointer (legacy
//      projects scaffolded with a country before the country= line existed)
//   2.5 variant.json country_config (single supported country or explicit default) —
//      v1.23.1: a scaffold-era country=none must not mute a project that declares
//      its jurisdiction in variant.json (co-safety class, found 2026-09-12)
//   3. 'none' (region-neutral default posture)
let detectedCountry = "none";
if (countryFromVersionFile && (countryFromVersionFile === "none" || /^[A-Z]{2,4}$/.test(countryFromVersionFile))) {
  detectedCountry = countryFromVersionFile;
} else {
  const activeMdPath = join(projectDir, "docs", "countries", "ACTIVE.md");
  if (existsSync(activeMdPath)) {
    const activeContent = readFileSync(activeMdPath, "utf8");
    // new-project.ts format: "Active jurisdiction: KR — Republic of Korea. See docs/countries/KR.md. ..."
    const activeMatch = activeContent.match(/^Active jurisdiction:\s*([A-Z]{2,4})\b/m);
    if (activeMatch) detectedCountry = activeMatch[1];
  }
}
if (detectedCountry === "none") {
  // v1.23.1 fallback: infer from the project's own country_config declaration.
  try {
    const vJson = JSON.parse(readFileSync(join(projectDir, "variant.json"), "utf8")) as Record<string, any>;
    const cc = (vJson?.country_config ?? {}) as { supported?: unknown[]; default?: unknown };
    const supported = Array.isArray(cc.supported)
      ? (cc.supported as unknown[]).filter((x): x is string => typeof x === "string" && /^[A-Z]{2,4}$/.test(x))
      : [];
    if (supported.length === 1) detectedCountry = supported[0];
    else if (typeof cc.default === "string" && /^[A-Z]{2,4}$/.test(cc.default)) detectedCountry = cc.default;
  } catch {
    /* variant.json absent or invalid — stay region-neutral */
  }
}
console.log(`Country profile: ${detectedCountry === "none" ? "region-neutral" : detectedCountry}`);

// Validate variant. A project whose variant.json declares itself as a variant
// with no template directory (identity-separated fork, e.g. co-architect from
// co-work) is accepted in "common-only" mode: it syncs from templates/common
// and its own files, and never from a variant template it did not come from.
const validVariants = existsSync(join(workspaceRoot, "templates"))
  ? readdirSync(join(workspaceRoot, "templates"))
      .filter((d) => d.startsWith("co-"))
      .sort()
  : [];
let commonOnlySync = false;
// Template source (design 2026-12-23-co-newbiz-variant-template §9.2): while the
// template this project is the source of is being built, the project declares
// `template_role: "source"` and stays common-only, template directory or not.
const variantJsonPath = join(projectDir, "variant.json");
const variantJsonText = existsSync(variantJsonPath) ? readFileSync(variantJsonPath, "utf8") : null;
const variantJsonProblem = variantJsonText === null ? null : templateSourceError(variantJsonText, variant);
if (variantJsonProblem) {
  console.error(`ERROR: ${variantJsonProblem}. Fix variant.json, then re-run. No project file was modified.`);
  process.exit(1);
}
const templateSource =
  variantJsonText !== null && isTemplateSourceProject(JSON.parse(variantJsonText.replace(/^\uFEFF/, "")), variant);
/** Variant delivery classes of this run; a template source gets none (common-only). */
const delivery: VariantDeliveryTable = templateSource ? {} : VARIANT_DELIVERY;
/** Directory under templates/ that the variant passes read. For a template source it
 *  names a directory that does not exist, so every variant pass no-ops. */
const variantTemplateName = templateSource ? `${variant}.template-source` : variant;

/** Paths a pass left alone because the variant declares them scaffold-only. */
const scaffoldOnlySkipped = new Set<string>();
/** True when `rel` is scaffold-only: every writing pass asks before it touches a path. */
function scaffoldSkip(rel: string): boolean {
  if (!isScaffoldOnly(rel, variant, delivery)) return false;
  scaffoldOnlySkipped.add(rel);
  return true;
}
/** cpSync filter for whole-directory deliveries. */
function scaffoldCopyFilter(src: string, dst: string): boolean {
  const rel = relative(projectDir, dst).replace(/\\/g, "/");
  return statSync(src).isDirectory() ? !isScaffoldOnlyDir(rel, variant, delivery) : !scaffoldSkip(rel);
}
if (templateSource) {
  commonOnlySync = true;
  console.log(
    `NOTE: '${variant}' is the source of a template that is being built (variant.json template_role: "source") — ` +
      `this upgrade syncs from templates/common + project-owned files only. The field is temporary: the source ` +
      `removes it, with a delivery baseline at the export commit, when the template is finished.`,
  );
} else if (!validVariants.includes(variant)) {
  const selfDeclared = (() => {
    try {
      const vj = JSON.parse(readFileSync(join(projectDir, "variant.json"), "utf8"));
      return vj?.name === variant;
    } catch {
      return false;
    }
  })();
  if (selfDeclared) {
    commonOnlySync = true;
    console.log(
      `NOTE: variant '${variant}' has no templates/<variant>/ directory — ` +
        `project self-declares this identity (variant.json name), so this upgrade syncs from ` +
        `templates/common + project-owned files only (variant-template passes will no-op).`,
    );
  } else {
    console.error(`ERROR: Invalid variant: ${variant}`);
    console.error(`   Valid variants: ${validVariants.join(" ")}`);
    process.exit(1);
  }
}

// Variant Readiness Gate (pre-flight): refuse to upgrade against a template
// variant that is not READY (broken agent/skill manifest paths, missing
// PROMOTION_CHECKLIST.md, missing README/AGENTS.md, inconsistent country_config).
const gateScript = join(workspaceRoot, "scripts", "validate-variant-readiness.ts");
if (existsSync(gateScript) && import.meta.main && !commonOnlySync) {
  console.log(`\nRunning Variant Readiness Gate for template variant '${variant}'...`);
  const gateResult = spawnSync(process.execPath, [gateScript, "--variant", variant], { encoding: "utf8" });
  if (gateResult.status !== 0) {
    console.error(`\nERROR: Template variant '${variant}' failed the Variant Readiness Gate.`);
    console.error("   A project may only be upgraded against a READY variant.");
    console.error(`   Run: bun scripts/validate-variant-readiness.ts --variant ${variant}`);
    process.exit(1);
  } else {
    console.log(`✅ Template variant '${variant}' passed the Variant Readiness Gate.`);
  }
}

const templatesDir = join(workspaceRoot, "templates", variantTemplateName);
const commonDir = join(workspaceRoot, "templates", "common");
// v1.45.3 invariant: an empty/whitespace variant would collapse templatesDir
// onto the templates ROOT itself — every variant template (and common/) then
// reads as a "variant asset directory" of the project and gets materialized
// into the target CWD (the 2026-09-23 root-debris incident: import probes with
// no --variant materialized templates/common + all 13 templates/co-* into the
// workspace root). Fail closed instead.
if (templatesDir === join(workspaceRoot, "templates") || !variant.trim()) {
  console.error(
    `ERROR: Variant '${variant}' would resolve the template dir to the templates ROOT — refusing (incident 2026-09-23).`,
  );
  process.exit(1);
}

if (!commonOnlySync && !existsSync(templatesDir)) {
  console.error(`ERROR: Template variant not found: ${templatesDir}`);
  process.exit(1);
}

// ── --surfaces validation (v1.115.0, adoption-role design §5.4) ───────────────
// Validate the curated claim-class selection against THE DRY-RUN PLAN's upgrade-policy
// claims: the distinct resolveClaim pass ids over the effective template tree for this
// variant (delivery-bearing classes only — bookkeeping classes in "(...)" and
// PROJECT_STATE/TEMPLATE_ONLY policies are not selectable surfaces). Unknown token =
// error listing the inventory (a typo must never silently widen or narrow the plan).
// The helpers below gate the claim-classed delivery passes; when no selection is made
// every pass keeps today's behavior byte-identically.
const surfacesSelected: Set<string> | null = (() => {
  if (surfacesArg === null) return null;
  const requested = surfacesArg
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (requested.length === 0) {
    console.error(
      'ERROR: --surfaces requires a comma-separated list of claim classes (e.g. --surfaces "TEMPLATE TREE SYNC,PROCEDURES").',
    );
    process.exit(1);
  }
  const inventory = new Set<string>();
  if (!commonOnlySync) {
    for (const { rel } of iterEffectiveTemplateFiles(commonDir, existsSync(templatesDir) ? templatesDir : null)) {
      const claim = resolveClaim(rel, variant);
      if (claim.pass.startsWith("(")) continue; // "(project state)", "(scaffold-removed)", … — bookkeeping, not delivery
      if (claim.policy === "PROJECT_STATE" || claim.policy === "TEMPLATE_ONLY") continue;
      inventory.add(claim.pass);
    }
  }
  const unknown = requested.filter((r) => !inventory.has(r));
  if (unknown.length > 0) {
    console.error(`ERROR: --surfaces: unknown claim class(es): ${unknown.map((u) => `'${u}'`).join(", ")}.`);
    console.error(
      `   Valid claim classes for this run's plan (variant '${variant}'): ${[...inventory].sort().join(" | ") || "(none)"}`,
    );
    process.exit(1);
  }
  return new Set(requested);
})();
/** Pass gate for braced claim-classed delivery blocks: true when the pass may run. */
function surfacesAllowsPass(pass: string): boolean {
  return surfacesSelected === null || surfacesSelected.has(pass);
}
/** Inverse for in-loop guards (break/continue style). */
function surfacesBlocked(pass: string): boolean {
  return surfacesSelected !== null && !surfacesSelected.has(pass);
}
if (surfacesSelected !== null) {
  console.log(
    `INFO: --surfaces selection active — claim-classed delivery narrowed to: ${[...surfacesSelected].join(", ")}.`,
  );
  console.log(
    "      Passes outside the claim vocabulary (LOCKED/MERGE/DOCS_MERGE/DOCS_OVERWRITE/COMMANDS_SYNC, platform merges, add-if-missing seeds) still run — review the dry-run plan and use --platform for platform surfaces (design §5.5).",
  );
}

// ── Hub-consumption preflight (§15.4, T-20261103-003-2) ──────────────────────
// An existing project must not be upgraded against a template carrying
// unsanctioned hub-doctrine duplication or unsatisfiable hub.consumes
// minimum_versions — the SAME two legs new-project runs at create time
// (new-project.ts hub consumption preflight), via the shared
// helpers/hub-topology.ts derivation (one derivation, no copied logic).
// Read-only over the template tree and the registry: runs unconditionally in
// BOTH --dry-run and apply mode (mirrors the Variant Readiness Gate, which is
// also mode-independent). Guarded by !commonOnlySync — a common-only sync
// delivers no variant assets, so the legs are vacuous there. Guarded on
// topoResult.ok exactly as new-project does: a workspace without a valid
// hub_topology section skips the legs (vacuously clean) rather than blocking
// upgrades (fail-open on registry absence).
if (!commonOnlySync) {
  const { loadHubTopology, loadCommonContractNames, checkConsumerMinimumVersions, checkHubDoctrineDuplication } =
    await import("./helpers/hub-topology.ts");
  const topoResult = loadHubTopology(workspaceRoot);
  if (topoResult.ok && topoResult.topology) {
    console.log(`\nRunning hub consumption preflight for variant '${variant}'...`);
    const preflightFails: string[] = [];

    // (1) consumes/minimum_version declarations resolve against the registry
    //     (identical derivation to new-project's leg 3).
    const variantJsonPath = join(templatesDir, "variant.json");
    if (existsSync(variantJsonPath)) {
      try {
        const vj = JSON.parse(readFileSync(variantJsonPath, "utf8")) as Record<string, unknown>;
        const hub = vj["hub"];
        if (hub && typeof hub === "object" && !Array.isArray(hub)) {
          const legA = checkConsumerMinimumVersions(topoResult.topology, [
            { variant, hubBlock: hub as Record<string, unknown> },
          ]);
          preflightFails.push(...legA.fails);
          if (legA.warns.length > 0) for (const w of legA.warns) console.warn(`  ⚠️  ${w}`);
        }
      } catch {
        // malformed variant.json — the readiness gate and schema checks own that failure
      }
    }

    // (2) unregistered hub-doctrine duplication in the template → FAIL
    //     (identical derivation to new-project's leg 2).
    const dup = checkHubDoctrineDuplication(topoResult.topology, {
      variantName: variant,
      templateDir: templatesDir,
      commonNames: loadCommonContractNames(workspaceRoot),
    });
    preflightFails.push(...dup.fails);

    if (preflightFails.length > 0) {
      for (const f of preflightFails) console.error(`  ❌ ${f}`);
      console.error(`\n❌ Hub consumption preflight FAILED for variant '${variant}' (design §6.2).`);
      console.error(
        "   Declare consumption in the template variant.json hub.consumes or remove the unsanctioned copy.",
      );
      process.exit(1);
    } else {
      console.log(`✅ Hub consumption preflight passed for variant '${variant}'.`);
    }
  }
}

// ── Preflight (T-20261007-028): --preflight checks the three apply-blockers ──
// clean tree / open PRs on the current branch / template-version.txt, then
// exits 0 (safe to apply) or 1 (blockers) WITHOUT touching the project. The
// 2026-10-08 wave landed upgrades into trees that were dirty or already under
// review — this makes the pre-apply state machine-checked instead of remembered.
if (preflight) {
  console.log("--- Preflight (no changes will be applied) ---");
  let failures = 0;
  const porcelain = spawnSync("git", ["-C", projectDir, "status", "--porcelain"], { encoding: "utf8" });
  const dirty = (porcelain.stdout || "").split("\n").filter(Boolean);
  if (dirty.length === 0) {
    console.log("  ✅ working tree clean");
  } else {
    console.log(`  ❌ working tree has ${dirty.length} uncommitted file(s) — commit or stash before upgrading`);
    failures++;
  }
  const branchOut = spawnSync("git", ["-C", projectDir, "rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" });
  const branch = (branchOut.stdout || "").trim() || "?";
  const remoteUrl = (
    spawnSync("git", ["-C", projectDir, "remote", "get-url", "origin"], { encoding: "utf8" }).stdout || ""
  ).trim();
  const slug = remoteUrl.match(/[:/]([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?$/);
  let openPrs = -1;
  if (slug) {
    const gh = spawnSync(
      "gh",
      ["pr", "list", "-R", `${slug[1]}/${slug[2]}`, "--head", branch, "--state", "open", "--json", "number"],
      { encoding: "utf8" },
    );
    try {
      openPrs = (JSON.parse(gh.stdout || "[]") as Array<unknown>).length;
    } catch {
      openPrs = -1;
    }
  }
  if (openPrs === 0) {
    console.log(`  ✅ no open PRs on '${branch}'`);
  } else if (openPrs < 0) {
    console.log("  ⚠️  open-PR check unavailable (no origin remote or gh error) — verify manually before applying");
  } else {
    console.log(`  ❌ ${openPrs} open PR(s) on '${branch}' — an upgrade would tangle the review`);
    failures++;
  }
  const tvPath = join(projectDir, "template-version.txt");
  const tvMatch = existsSync(tvPath) ? readFileSync(tvPath, "utf8").match(/^version=(.*)$/m) : null;
  if (tvMatch && tvMatch[1].trim()) {
    console.log(`  ✅ template-version.txt present (version=${tvMatch[1].trim()})`);
  } else {
    console.log("  ❌ template-version.txt missing or unparseable at the project root");
    failures++;
  }
  console.log(failures === 0 ? "Preflight PASSED — safe to apply." : `Preflight FAILED with ${failures} blocker(s).`);
  process.exit(failures === 0 ? 0 : 1);
}
if (!existsSync(commonDir)) {
  console.error(`ERROR: Common templates directory not found: ${commonDir}`);
  process.exit(1);
}

// ── --external-deps-only: run JUST the EXTERNAL DEPS pass (v1.91.0, design D2/D3) ──
// The documented retry path for a scaffold whose §7.9 fetch WARNed. Deliberately
// placed BEFORE the pre-upgrade snapshot/stash: this is a fetch-only flavor —
// no stash, no full delivery machinery, no persisted delivery manifest (its
// decision rows are reported on stdout instead). Exit 1 when any dependency
// failed (so CI can gate on it), 0 otherwise; --dry-run reports without writing.
if (externalDepsOnly) {
  const onlyDecisions: string[] = [];
  const outcome = runExternalDepsPass({
    projectDir,
    commonDir,
    templatesDir,
    dryRun,
    record: (_path, _policy, _pass, verdict, detail, severity) => {
      onlyDecisions.push(`[${severity ?? "INFO"}] ${verdict}: ${detail}`);
    },
  });
  console.log(`\n--- EXTERNAL DEPS pass (--external-deps-only) complete ---`);
  console.log(
    `  changes: ${outcome.changed}  failures: ${outcome.failures}${dryRun ? "  (dry-run — nothing written)" : ""}`,
  );
  for (const d of onlyDecisions) console.log(`  ${d}`);
  process.exit(outcome.failures > 0 ? 1 : 0);
}

// ── Script version comparison ──────────────────────────────────────────────────
const scriptsSnapshot = join(projectDir, "scripts-snapshot.json");
const scriptsMd = join(workspaceRoot, "scripts", "SCRIPTS.md");
if (existsSync(scriptsSnapshot) && existsSync(scriptsMd)) {
  console.log("\n--- Script version comparison (L2 snapshot vs L1 current) ---");
  try {
    const snapshot = JSON.parse(readFileSync(scriptsSnapshot, "utf8"));
    const l2Scripts: Record<string, { version: string }> = snapshot.scripts || {};
    console.log(`  Snapshot created: ${snapshot.created ?? "unknown"}  (${Object.keys(l2Scripts).length} scripts)`);

    const mdContent = readFileSync(scriptsMd, "utf8");
    const registryMatch = mdContent.match(/## Registry\n.*?\n\|[-| ]+\|\n([\s\S]*?)(?=\n##|\Z)/);
    const l1Scripts: Record<string, { version: string; status: string }> = {};
    if (registryMatch) {
      for (const line of registryMatch[1].trim().split("\n")) {
        const parts = line
          .split("|")
          .map((p) => p.trim())
          .filter(Boolean);
        if (parts.length >= 4 && /^\d+\.\d+\.\d+$/.test(parts[2])) {
          l1Scripts[parts[0].replace(/`/g, "")] = { version: parts[2], status: parts[3] };
        }
      }
    }

    const outdated: [string, string, string][] = [];
    const deprecated: [string, string][] = [];
    for (const [name, l2Info] of Object.entries(l2Scripts)) {
      const l1Info = l1Scripts[name];
      if (!l1Info) continue;
      if (l2Info.version !== l1Info.version) outdated.push([name, l2Info.version, l1Info.version]);
      if (l1Info.status === "deprecated") deprecated.push([name, l1Info.version]);
    }

    if (!outdated.length && !deprecated.length) {
      console.log("  ✅ All scripts up-to-date with L1 SCRIPTS.md");
    } else {
      if (outdated.length) {
        console.log(`  ⚠️  ${outdated.length} script(s) have newer versions:`);
        outdated.forEach(([n, o, nv]) => console.log(`     ${n.padEnd(40)} ${o} → ${nv}`));
      }
      if (deprecated.length) {
        console.log(`  ⚠️  ${deprecated.length} script(s) deprecated in L1:`);
        deprecated.forEach(([n, v]) => console.log(`     ${n.padEnd(40)} ${v}  (deprecated)`));
      }
    }
    console.log("");
  } catch (e) {
    console.log(`  WARN: Could not parse scripts-snapshot.json: ${(e as Error).message}`);
  }
}

// ── Header ─────────────────────────────────────────────────────────────────────
const dryTag = dryRun ? "[DRY RUN] " : "";
console.log("\n========================================================");
console.log(`  ${dryRun ? "[DRY RUN] " : ""}upgrade-project.ts`);
console.log(`  Project : ${projectDir}`);
console.log(`  Variant : ${variant}`);
console.log(`  Platform: ${platform}`);
console.log(`  From    : ${detectedVersion}`);
console.log(`  To      : ${currentVersion}`);
console.log("========================================================\n");

// ── Pre-upgrade snapshot ───────────────────────────────────────────────────────

// G12: --rollback convenience flag. Restores exactly the paths the last apply
// run changed, to the HEAD it started from (helpers/upgrade-rollback.ts).
if (rollback) {
  if (dryRun) {
    console.log("--- [DRY RUN] --rollback would restore the paths the last upgrade delivered. No changes made.");
    if (import.meta.main) process.exit(0);
  }
  console.log("--- Rolling back last upgrade ---");
  const result = rollbackLastUpgrade(projectDir);
  if (result.ok) {
    console.log(`✅ ${result.message}`);
    for (const path of result.restored) console.log(`   ${path}`);
    if (import.meta.main) process.exit(0);
  } else {
    // A rollback that restored nothing must not read as success.
    console.error(`ERROR: ${result.message}`);
    if (import.meta.main) process.exit(1);
  }
}

// H1 (2026-09-15 project review): capture the locally-modified set BEFORE any
// stash runs. Apply mode stashes the tree, so consulting live git status from
// the CONFLICT branches afterwards made every dry-run CONFLICT verdict
// silently become UPDATE on the run that matters. Both modes now judge
// against the same pre-upgrade snapshot of the tree.
const preUpgradeDirty = new Set<string>();
{
  // T-20261114-005 (d): -z porcelain via the shared parser. The previous
  // line.trim() + slice(3) mangled worktree-only entries (' M AGENTS.md' ->
  // 'GENTS.md') and C-quoted paths with spaces.
  const st = spawnSync("git", ["-C", projectDir, "status", "--porcelain=v1", "-z", "-uall"], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  for (const dirtyPath of parseStatusPorcelain(st.stdout || "")) preUpgradeDirty.add(dirtyPath);
}

// Parse the delivery manifest before the stash. v3 contains state that an older
// writer could silently discard, so unsupported newer schemas are a hard refusal.
const deliveryManifestPath = join(projectDir, ".claude", "last-upgrade-delivery.json");
let priorManifest: DeliveryManifest | null = null;
try {
  priorManifest = parseDeliveryManifest(readFileSync(deliveryManifestPath, "utf8"));
} catch (err) {
  if (err instanceof UnsupportedDeliveryManifestVersionError || /schemaVersion 3/.test(String(err))) {
    console.error(
      `ERROR: refusing to upgrade with an unsupported or invalid delivery manifest: ${(err as Error).message}`,
    );
    if (import.meta.main) process.exit(1);
  }
}
const priorBaselines: Record<string, DecisionBaseline> = priorManifest?.baselines ?? {};

// Design §9.3: a former template source (the role is in its variant.json history
// and no longer in the file) needs a delivery baseline for every template file it
// holds a different copy of. Without one an upgrade overwrites the newer source work.
if (
  !templateSource &&
  !commonOnlySync &&
  spawnSync("git", ["log", "-1", "--format=%H", "-G", "template_role", "--", "variant.json"], {
    cwd: projectDir,
    encoding: "utf8",
  })
    .stdout?.toString()
    .trim()
) {
  const normalized = (abs: string): string => readFileSync(abs, "utf8").replace(/\r\n/g, "\n");
  const unbaselined: string[] = [];
  for (const { rel, source, abs } of iterEffectiveTemplateFiles(commonDir, templatesDir)) {
    if (source !== "variant" || rel === "variant.json" || priorBaselines[rel]) continue;
    const { policy } = resolveClaim(rel, variant, delivery);
    if (["PROJECT_STATE", "TEMPLATE_ONLY", "ADD_IF_MISSING", "PRESERVE"].includes(policy)) continue;
    // WORKSPACE is seed-only too, except the skill records reconcileSkillLifecycleRecord rewrites.
    if (policy === "WORKSPACE" && !rel.startsWith("docs/lifecycle/skills/")) continue;
    const dest = join(projectDir, rel);
    if (existsSync(dest) && normalized(dest) !== normalized(abs)) unbaselined.push(rel);
  }
  if (unbaselined.length > 0) {
    console.error(
      `${dryRun ? "[DRY RUN] an apply run would be refused" : "ERROR"}: this project was the source of the '${variant}' template ` +
        `(variant.json had template_role) and ${unbaselined.length} differing file(s) have no delivery baseline:`,
    );
    for (const rel of unbaselined) console.error(`  - ${rel}`);
    console.error(
      "  Record a delivery baseline at the export commit in .claude/last-upgrade-delivery.json (design §9.3 step 1), then re-run.",
    );
    if (!dryRun) {
      console.error("No project file was modified.");
      process.exit(1);
    }
  }
}
const priorProjectKeeps: Record<string, ProjectKeepEntry> =
  priorManifest?.schemaVersion === 3 ? priorManifest.projectKeeps : {};
const keepReviewTuples = new Map<string, ProjectKeepReviewTuple>();
const activeKeepValidity = new Map<string, { valid: boolean; tuple: ProjectKeepReviewTuple | null }>();

function readKeepReviewTuple(rel: string): ProjectKeepReviewTuple {
  const exactPath = exactProjectRelativePath(rel);
  if (CORE_LOCKED_SCRIPTS.includes(exactPath)) {
    throw new Error(`${exactPath} is core-script integrity protected and cannot use keep-project`);
  }
  if (priorManifest?.tombstones?.[exactPath]) {
    throw new Error(`${exactPath} has a delivery tombstone; keep-project cannot create, clear, or override tombstones`);
  }
  if (
    tombstoneGrants.some(({ re }) => re.test(exactPath)) ||
    clearTombstoneGrants.some(({ re }) => re.test(exactPath))
  ) {
    throw new Error(
      `${exactPath} overlaps a tombstone grant; keep-project cannot create, clear, or override tombstones`,
    );
  }
  const projectFile = join(projectDir, exactPath);
  const projectReal = realpathSync(projectFile);
  const projectRel = relative(projectDir, projectReal);
  if (!projectRel || /^\.\.(?:[\\/]|$)/.test(projectRel) || isAbsolute(projectRel)) {
    throw new Error(`${exactPath} resolves outside the project root`);
  }
  if (!statSync(projectReal).isFile()) throw new Error(`${exactPath} is not a regular project file`);

  const variantTemplate = join(templatesDir, exactPath);
  const commonTemplate = join(commonDir, exactPath);
  const sourceFile = !commonOnlySync && existsSync(variantTemplate) ? variantTemplate : commonTemplate;
  if (!existsSync(sourceFile)) throw new Error(`${exactPath} has no effective template counterpart`);
  const templateReal = realpathSync(sourceFile);
  const sourceRoot = sourceFile === variantTemplate ? templatesDir : commonDir;
  const templateRel = relative(sourceRoot, templateReal);
  if (!templateRel || /^\.\.(?:[\\/]|$)/.test(templateRel) || isAbsolute(templateRel)) {
    throw new Error(`${exactPath} template source resolves outside its template root`);
  }
  if (!statSync(templateReal).isFile()) throw new Error(`${exactPath} template source is not a regular file`);
  const hashFile = (file: string): string => createHash("sha256").update(readFileSync(file)).digest("hex");
  return {
    path: exactPath,
    projectIdentity: projectDir,
    variant,
    projectSha256: hashFile(projectReal),
    effectiveTemplateSha256: hashFile(templateReal),
    templateSource: sourceRoot === templatesDir ? `templates/${variant}/${exactPath}` : `templates/common/${exactPath}`,
    templateVersion: currentVersion,
    priorBaseline: priorBaselines[exactPath] ?? null,
  };
}

for (const [rel, entry] of Object.entries(priorProjectKeeps)) {
  try {
    const tuple = readKeepReviewTuple(rel);
    const valid =
      entry.status === "accepted-divergence" &&
      entry.projectSha256 === tuple.projectSha256 &&
      entry.effectiveTemplateSha256 === tuple.effectiveTemplateSha256 &&
      entry.templateSource === tuple.templateSource &&
      entry.templateVersion === tuple.templateVersion &&
      projectKeepReviewHash({ ...tuple, priorBaseline: entry.priorBaseline }) === projectKeepReviewHash(tuple) &&
      entry.reviewHash === projectKeepReviewHash(tuple);
    const classification = classifyProjectState(
      rel,
      readFileSync(join(projectDir, rel), "utf8"),
      readFileSync(join(workspaceRoot, tuple.templateSource), "utf8"),
      priorBaselines[rel],
    );
    activeKeepValidity.set(rel, {
      valid: valid && classification.state === "PROJECT_EVOLVED" && classification.templateChanged,
      tuple,
    });
  } catch {
    activeKeepValidity.set(rel, { valid: false, tuple: null });
  }
}

if (keepProjectGrants.length > 0 && keepReviewArgs.length > 0 && dryRun) {
  console.error("ERROR: --keep-review is apply-only; omit it from the dry-run review command.");
  if (import.meta.main) process.exit(1);
}
if (keepReviewArgs.length > 0 && keepProjectGrants.length === 0) {
  console.error("ERROR: --keep-review requires a matching --disposition keep-project=<exact-path>.");
  if (import.meta.main) process.exit(1);
}
if (revokeKeepPath && (keepProjectGrants.length > 0 || keepReviewArgs.length > 0 || dispositionGrants.length > 0)) {
  console.error("ERROR: --revoke-keep is a standalone, non-delivering operation.");
  if (import.meta.main) process.exit(1);
}
if (keepProjectGrants.length > 0) {
  const suppliedReviews = new Map<string, string>();
  for (const raw of keepReviewArgs) {
    const mapped = /^(.+)=([0-9a-f]{64})$/.exec(raw);
    if (mapped) {
      try {
        const path = exactProjectRelativePath(mapped[1]);
        if (suppliedReviews.has(path)) throw new Error(`duplicate --keep-review for ${path}`);
        suppliedReviews.set(path, mapped[2]);
      } catch (err) {
        console.error(`ERROR: --keep-review ${raw}: ${(err as Error).message}`);
        if (import.meta.main) process.exit(1);
      }
    } else if (/^[0-9a-f]{64}$/.test(raw) && keepProjectGrants.length === 1) {
      suppliedReviews.set(keepProjectGrants[0], raw);
    } else {
      console.error("ERROR: --keep-review must be a SHA-256, or <exact-path>=<SHA-256> for multiple paths.");
      if (import.meta.main) process.exit(1);
    }
  }
  for (const rel of keepProjectGrants) {
    if (dispositionAdopts(rel)) {
      console.error(`ERROR: ${rel} has both keep-project and adopt-template grants.`);
      if (import.meta.main) process.exit(1);
    }
    try {
      const tuple = readKeepReviewTuple(rel);
      keepReviewTuples.set(rel, tuple);
      const classification = classifyProjectState(
        rel,
        readFileSync(join(projectDir, rel), "utf8"),
        readFileSync(join(workspaceRoot, tuple.templateSource), "utf8"),
        priorBaselines[rel],
      );
      if (classification.state !== "PROJECT_EVOLVED" || !classification.templateChanged) {
        throw new Error("keep-project is only valid for a project-evolved/template-changed conflict");
      }
      console.log(
        [
          `KEEP REVIEW ${rel}`,
          `  project_sha256=${tuple.projectSha256}`,
          `  effective_template_sha256=${tuple.effectiveTemplateSha256}`,
          `  template_source=${tuple.templateSource}`,
          `  template_version=${tuple.templateVersion}`,
          `  project_identity=${tuple.projectIdentity}`,
          `  variant=${tuple.variant}`,
          `  prior_baseline=${JSON.stringify(tuple.priorBaseline)}`,
          `  review_hash=${projectKeepReviewHash(tuple)}`,
        ].join("\n"),
      );
      if (!dryRun) {
        const expected = projectKeepReviewHash(tuple);
        if (suppliedReviews.get(rel) !== expected) {
          throw new Error(`missing or stale --keep-review for ${rel}; rerun the dry-run and review its exact tuple`);
        }
      }
    } catch (err) {
      console.error(`ERROR: keep-project review for ${rel}: ${(err as Error).message}`);
      if (import.meta.main) process.exit(1);
    }
  }
  if (!dryRun && suppliedReviews.size !== keepProjectGrants.length) {
    console.error("ERROR: every keep-project path needs exactly one matching review hash.");
    if (import.meta.main) process.exit(1);
  }
}

const staleKeeps = revokeKeepPath
  ? []
  : Object.entries(priorProjectKeeps).filter(
      ([rel]) => !activeKeepValidity.get(rel)?.valid && !keepProjectGrants.includes(rel) && !dispositionAdopts(rel),
    );
if (staleKeeps.length > 0) {
  const staleDecisions: DeliveryDecision[] = staleKeeps.map(([rel, entry]) => ({
    path: rel,
    policy: "PROJECT_KEEP",
    pass: "KEEP_PROJECT",
    verdict: "PROJECT_KEEP_STALE",
    severity: "ERROR",
    reviewedHashes: {
      projectSha256: entry.projectSha256,
      effectiveTemplateSha256: entry.effectiveTemplateSha256,
    },
    detail:
      `accepted keep is stale; blocking conflict until exact-path re-review ` +
      `(accepted project=${entry.projectSha256}, effective template=${entry.effectiveTemplateSha256}, ` +
      `source=${entry.templateSource}, version=${entry.templateVersion}); no delivery or baseline advance`,
  }));
  for (const decision of staleDecisions) {
    console.error(`PROJECT_KEEP_STALE ${decision.path} — ${decision.detail}`);
  }
  console.error(
    `ERROR: ${staleDecisions.length} accepted keep-project review(s) are stale — refusing the upgrade until each exact path is re-reviewed against the current template tuple (rerun the dry-run and pass --keep-review <path>=<hash>).`,
  );
  let appendedStaleRows = false;
  if (!dryRun && priorManifest?.schemaVersion === 3) {
    if (preUpgradeDirty.has(".claude/last-upgrade-delivery.json")) {
      console.error("ERROR: delivery manifest is dirty; refusing to append stale-keep decisions.");
      console.error("Stale keep preflight refused before stash or delivery; project files were not modified.");
      if (import.meta.main) process.exit(1);
    }
    const next = {
      ...priorManifest,
      timestamp: new Date().toISOString(),
      decisions: [...(priorManifest.decisions ?? []), ...staleDecisions],
    };
    writeFileSync(deliveryManifestPath, `${JSON.stringify(next, null, 2)}\n`);
    appendedStaleRows = true;
  }
  console.error(
    appendedStaleRows
      ? "Stale keep preflight refused before stash or delivery; no project file was modified (the stale-keep verdict rows above were appended to .claude/last-upgrade-delivery.json when it is the v3 manifest)."
      : "Stale keep preflight refused before stash or delivery; project files were not modified.",
  );
  if (import.meta.main) process.exit(1);
}

// A target file must remain live in the project, not hidden in the pre-upgrade
// stash. Refuse all dirty accepted/proposed keep targets before the stash begins.
if (!dryRun) {
  const keepPaths = new Set([
    ...keepProjectGrants,
    ...(priorManifest?.schemaVersion === 3
      ? Object.keys(priorProjectKeeps).filter((rel) => !dispositionAdopts(rel))
      : []),
  ]);
  for (const rel of keepPaths) {
    if (preUpgradeDirty.has(rel)) {
      console.error(`ERROR: keep-project target ${rel} is dirty; commit or otherwise preserve it before applying.`);
      if (import.meta.main) process.exit(1);
    }
  }
}

// --revoke-keep edits only v3 disposition metadata and its audit row. It does
// not enter the ordinary upgrade/stash path or advance files/baselines.
if (revokeKeepPath) {
  const entry = priorProjectKeeps[revokeKeepPath];
  if (!entry || !priorManifest || priorManifest.schemaVersion !== 3) {
    console.error(`ERROR: no active keep-project record for exact path ${revokeKeepPath}.`);
    if (import.meta.main) process.exit(1);
  }
  if (!dryRun && preUpgradeDirty.has(".claude/last-upgrade-delivery.json")) {
    console.error("ERROR: delivery manifest is dirty; refusing to overwrite it while revoking a keep.");
    if (import.meta.main) process.exit(1);
  }
  console.log(
    `${dryRun ? "[DRY RUN] " : ""}PROJECT_KEEP_REVOKED ${revokeKeepPath} — active keep removed; no delivery or baseline change`,
  );
  if (!dryRun && priorManifest && priorManifest.schemaVersion === 3) {
    const next = {
      ...priorManifest,
      timestamp: new Date().toISOString(),
      projectKeeps: { ...priorManifest.projectKeeps },
      decisions: [...(priorManifest.decisions ?? [])],
    };
    delete next.projectKeeps[revokeKeepPath];
    next.decisions.push({
      path: revokeKeepPath,
      policy: "PROJECT_KEEP",
      pass: "KEEP_PROJECT",
      verdict: "PROJECT_KEEP_REVOKED",
      severity: "INFO",
      detail: "exact-path keep revoked; no delivery or baseline change in this invocation",
    });
    writeFileSync(deliveryManifestPath, `${JSON.stringify(next, null, 2)}\n`);
  }
  if (import.meta.main) process.exit(0);
}

// T-20261114-005 (c, owner decision O-3 Option R): a tree that still holds the
// previous apply run's UNCOMMITTED delivery cannot take another apply run — the
// stash below would hide that delivery (and its baseline manifest) and the next
// classification would silently un-adopt it. Refuse before any write.
if (!dryRun && preUpgradeDirty.has(".claude/last-upgrade-delivery.json")) {
  const hasHeadForGuard =
    spawnSync("git", ["-C", projectDir, "rev-parse", "--verify", "-q", "HEAD"], { encoding: "utf8" }).status === 0;
  if (hasHeadForGuard) {
    console.error(
      "ERROR: the working tree still holds a previous upgrade run's uncommitted delivery (.claude/last-upgrade-delivery.json is modified or untracked).",
    );
    console.error("  A second apply run would stash that delivery and silently un-adopt its files. Choose one:");
    console.error("    1. commit the previous delivery, then re-run;");
    console.error(
      "    2. discard the previous delivery (run with --rollback), then re-run ONCE with every grant, e.g.",
    );
    console.error(
      "         --disposition adopt-template=<fileA> --disposition adopt-template=<fileB>   (or adopt-template={<fileA>,<fileB>});",
    );
    console.error("    3. stash the previous delivery yourself (git stash push -u), then re-run.");
    if (import.meta.main) process.exit(1);
  }
}

// Trail configuration must be checked before the stash and template merge. A
// later corrective cannot recover custom entries that JSON_MERGE already
// replaced, nor can it see dirty files hidden by the pre-upgrade stash.
const trailConfigSurfaces = [
  ".agents/mcp.json",
  ".zcode/config.json",
  ...(selectedProfiles.includes("claude") ? [".mcp.json"] : []),
  ...(selectedProfiles.includes("antigravity") ? [".gemini/settings.json"] : []),
  ...(selectedProfiles.includes("codex") ? [".codex/config.toml"] : []),
];
const hasHeadForTrail =
  spawnSync("git", ["-C", projectDir, "rev-parse", "--verify", "-q", "HEAD"], { encoding: "utf8" }).status === 0;
const trailConfigIssues: string[] = [];
for (const rel of trailConfigSurfaces) {
  if (hasHeadForTrail && preUpgradeDirty.has(rel)) {
    trailConfigIssues.push(`${rel}: uncommitted configuration requires review before upgrade`);
    continue;
  }
  const path = join(projectDir, rel);
  if (!existsSync(path)) continue;
  try {
    const text = readFileSync(path, "utf8");
    if (rel === ".zcode/config.json") addTrailZcodeJson(text);
    else if (rel.endsWith(".toml")) addTrailToml(text);
    else addTrailJson(text);
  } catch {
    trailConfigIssues.push(`${rel}: invalid or customized Trail MCP configuration requires review`);
  }
}
if (trailConfigIssues.length > 0) {
  for (const issue of trailConfigIssues) console.error(`ERROR: ${issue}`);
  console.error("Trail MCP preflight refused before stash or delivery; project files were not modified.");
  if (import.meta.main) process.exit(1);
}

// Apply mode requires a clean tree: rollback restores exactly what this run
// changed, which is only well defined when nothing was changed before it.
if (!dryRun) {
  // A fresh scaffold has no initial commit: there is nothing to roll back to
  // (rollback equals re-scaffolding), so neither check applies.
  const hasHead =
    spawnSync("git", ["-C", projectDir, "rev-parse", "--verify", "-q", "HEAD"], { encoding: "utf8" }).status === 0;
  if (!hasHead) {
    console.log("  INFO: no commits yet (fresh scaffold) — no rollback record.");
  } else if (preUpgradeDirty.size > 0) {
    console.error(`ERROR: the working tree has ${preUpgradeDirty.size} uncommitted file(s):`);
    for (const path of [...preUpgradeDirty].slice(0, 10)) console.error(`    ${path}`);
    console.error("  Commit or stash them before upgrading; project files were not modified.");
    if (import.meta.main) process.exit(1);
  } else {
    // T-20261011-014: gitignored files are outside the rollback record, and a
    // delivery pass replacing their directory destroys them — warn up front.
    const ignoredList = spawnSync(
      "git",
      ["-C", projectDir, "ls-files", "--others", "--ignored", "--exclude-standard"],
      { encoding: "utf8" },
    );
    const toolingArtifacts = selectIgnoredToolingArtifacts(String(ignoredList.stdout ?? "").split("\n"));
    if (toolingArtifacts.length > 0) {
      const samples = toolingArtifacts.slice(0, 5).join(", ");
      console.log(
        `  ⚠️  ${toolingArtifacts.length} gitignored tooling-like artifact(s) are NOT covered by --rollback: ${samples}${toolingArtifacts.length > 5 ? ` … (+${toolingArtifacts.length - 5} more)` : ""}`,
      );
      console.log(
        "     If these are machine-local setup (project tool binaries), back them up before upgrading — a delivery pass may replace their directory.",
      );
    }
    beginRollbackRecord(projectDir);
    // Every later exit (success, conflict ERROR, crash) records what changed.
    process.on("exit", () => finalizeRollbackRecord(projectDir));
  }
  console.log("");
} else if (preUpgradeDirty.size > 0) {
  console.log(
    `  NOTE: ${preUpgradeDirty.size} uncommitted file(s) — the apply run will refuse until they are committed.\n`,
  );
}

// ── Version utilities ─────────────────────────────────────────────────────────
function semverGt(a: string, b: string): boolean {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) > (pb[i] ?? 0)) return true;
    if ((pa[i] ?? 0) < (pb[i] ?? 0)) return false;
  }
  return false;
}

// extractScriptVersion / preserveLifecycleFrontmatter are imported from
// ./helpers/upgrade-versions.ts (testable pure helpers).

function extractFrontmatterVersion(filePath: string): string {
  if (!existsSync(filePath)) return "";
  const content = readFileSync(filePath, "utf8");
  return content.match(/^version:\s*["']?(\d+\.\d+\.\d+)/m)?.[1] ?? "";
}

// extractFrontmatterVersionAndReviewed moved VERBATIM to
// ./helpers/skills-registry.ts (v1.46.1, T-20260924-008) so the fresh-scaffold
// path shares the same parser; imported back above. No behavior change.

function fileHash(filePath: string): string {
  if (!existsSync(filePath)) return "";
  return createHash("md5").update(readFileSync(filePath)).digest("hex");
}

/**
 * Upstream row resolution for one delivered script (v1.112.0, delivery-riding
 * design R2): L0 registry first, then the L1 common-template registry (the
 * variant-prefixed-name fallback that makes the handbook/ suite reconcile),
 * then the variant sub-registry (templates/<variant>/scripts/<variant>/SCRIPTS.md,
 * unique bare-basename match — the deck/ppt-master-adapter precedent). Paths
 * under scripts/<variant>/ are sub-registry governed (verify-scripts walkScripts
 * skips a co-* directory holding its own SCRIPTS.md), so their rows ride inside
 * the delivered sub-registry file and per-file reconciliation is out of scope.
 */
type ScriptRowResolution =
  | {
      kind: "registry";
      sourceRow: string;
      sourceVersion: string;
      /** v1.118.0 (§4.6 c): true when only the L0 registry holds the row and its layer is L0/L0-only. */
      l0Only: boolean;
    }
  | { kind: "sub-registry"; subRow: string; subVersion: string; description: string }
  | { kind: "ambiguous"; rows: string[] }
  | { kind: "absent" };

function resolveUpstreamScriptRow(scriptRelPath: string): ScriptRowResolution {
  // Registry rows key scripts by path relative to scripts/ (no "scripts/" prefix).
  const name = scriptRelPath.replace(/^scripts\//, "");
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rowLookupRe = new RegExp(`^\\| \`${escaped}\` \\| [^|]*\\| ([^|]+) \\|.*\\r?$`, "m");

  // Row source: L0 (workspace root) registry first, then the L1 common-template
  // registry. Scripts delivered from templates/common but registered upstream
  // under a variant-prefixed name (e.g. `co-deck/handbook/check-links.ts` at L0
  // vs plain `handbook/check-links.ts` in the project) only match the common
  // registry, so the fallback is what makes the handbook/ suite reconcile.
  {
    const l1Registry = join(commonDir, "scripts", "SCRIPTS.md");
    const l0Row = existsSync(scriptsMd) ? readFileSync(scriptsMd, "utf8").match(rowLookupRe)?.[0] : undefined;
    const l1Row = existsSync(l1Registry) ? readFileSync(l1Registry, "utf8").match(rowLookupRe)?.[0] : undefined;
    const row = l0Row ?? l1Row; // L0 registry first, then L1 — the pre-v1.118.0 order
    if (row) {
      const m = row.match(rowLookupRe);
      if (m) {
        return {
          kind: "registry",
          sourceRow: row,
          sourceVersion: m[1].trim(),
          l0Only: isL0OnlyRegistryRow(l0Row, l1Row),
        };
      }
    }
  }

  // Variant sub-registry fallback (v1.112.0): scripts delivered from
  // templates/<variant>/scripts/<subdir>/ are registered under a bare basename
  // in the variant's own sub-registry — match by exact basename, unique only.
  if (!isSubRegistryGoverned(scriptRelPath, variant)) {
    const subRegistryPath = join(templatesDir, "scripts", variant, "SCRIPTS.md");
    if (existsSync(subRegistryPath)) {
      const lookup = variantSubRegistryRowFor(readFileSync(subRegistryPath, "utf8"), basename(scriptRelPath));
      if (lookup.kind === "unique")
        return {
          kind: "sub-registry",
          subRow: lookup.row,
          subVersion: lookup.version,
          description: subRowDescription(lookup.row),
        };
      if (lookup.kind === "ambiguous") return { kind: "ambiguous", rows: lookup.rows };
    }
    return { kind: "absent" };
  }
  return { kind: "absent" };
}

/** The variant sub-registry's description cell (4th column onward in the 5-column
 *  shape; heuristically the longest cell after the name) for the synthesized row's
 *  provenance text. */
function subRowDescription(subRow: string): string {
  const cells = subRow
    .replace(/^\|/, "")
    .split("|")
    .map((c) => c.trim());
  let best = "";
  for (const c of cells.slice(1)) {
    if (/^\d+\.\d+\.\d+$/.test(c) || c === "active" || c === "deprecated" || c === "—") continue;
    if (c.length > best.length) best = c;
  }
  return best;
}

/**
 * Fail-loud pre-copy gate (v1.112.0, delivery-riding design R2): a delivered
 * MAIN-registry-governed script must resolve to an upstream row (L0, L1 common,
 * or a unique variant sub-registry row) BEFORE the copy — otherwise the delivery
 * is skipped fail-closed with an UNREGISTERED_SCRIPT (ERROR) row and remediation
 * text, so an upgrade can no longer ship the "Unregistered script" audit failure.
 * Sub-registry-governed paths always pass (their rows ride the sub-registry file).
 */
function scriptRowGate(scriptRelPath: string): boolean {
  if (isSubRegistryGoverned(scriptRelPath, variant)) return true;
  const res = resolveUpstreamScriptRow(scriptRelPath);
  if (res.kind === "registry" && res.l0Only) {
    // v1.118.0 (§4.6 c): an L0-only script is workspace machinery — it is never
    // copied to a variant target (U-20261123-003 a).
    console.log(
      `  ⏭️  L0-ONLY SKIP ${scriptRelPath} — its only registry row is L0/${res.sourceRow.split("|")[2]?.trim()}; not delivered to a variant`,
    );
    recordDecision(
      scriptRelPath,
      "SYNC",
      "SYNC_IF_NEWER: scripts/",
      "L0_ONLY_SKIP",
      `only registry row is the L0 scripts/SCRIPTS.md row (layer ${res.sourceRow.split("|")[2]?.trim()}) — L0-only script, delivery skipped for a variant target`,
    );
    return false;
  }
  if (res.kind === "registry" || res.kind === "sub-registry") return true;
  const detail =
    res.kind === "ambiguous"
      ? `ambiguous variant sub-registry rows for \`${basename(scriptRelPath)}\` (${res.rows.length} bare-basename matches) — delivery skipped fail-closed (delivery-riding design R2); disambiguate the rows template-side`
      : `no SCRIPTS.md row in L0 scripts/SCRIPTS.md, templates/common/scripts/SCRIPTS.md, or templates/${variant}/scripts/${variant}/SCRIPTS.md — delivery skipped fail-closed (delivery-riding design R2)`;
  console.log(`  ⛔ UNREGISTERED SCRIPT ${scriptRelPath} — copy SKIPPED: ${detail}`);
  console.log(
    `      remediation: register the script row template-side (L0 scripts/SCRIPTS.md, templates/common/scripts/SCRIPTS.md, or templates/${variant}/scripts/${variant}/SCRIPTS.md), then re-run the upgrade`,
  );
  recordDecision(scriptRelPath, "SYNC", "SYNC_IF_NEWER: scripts/", "UNREGISTERED_SCRIPT", detail);
  return false;
}

/**
 * Reconcile the project's local scripts/SCRIPTS.md registry after SYNC_IF_NEWER
 * copies an updated (or brand-new) script file into the project.
 *
 * Previously this script synced FILE CONTENT by version comparison but never touched
 * the project's own SCRIPTS.md — every upgrade left `verify-scripts.ts`/`lifecycle-sync-
 * audit.ts` failing on stale version numbers (existing rows) or "Unregistered script"
 * (new files like a newly-added helper), requiring manual reconciliation every time.
 * The L0 (workspace root) registry is the version source of truth: if a row for this
 * script already exists in the project registry, only its version column is replaced,
 * preserving every project-specific column (layer label conventions differ project to
 * project — e.g. "L0+L1" vs "common" — this must never silently normalize those). If no
 * row exists yet, the L0 registry's row is copied in verbatim (same shape, since the
 * project's registry format is itself derived from L0) and appended after the last
 * script row in the table.
 *
 * v1.112.0 (delivery-riding design R2): when L0/L1 carry no row, a MAIN-registry-
 * governed script resolves through the variant sub-registry (unique bare-basename
 * match) and its 8-column main-registry row is SYNTHESIZED in-pass
 * (SCRIPT_ROW_SYNTHESIZED, INFO — the deck-precedent shape). Absent/ambiguous
 * upstream rows land an UNREGISTERED_SCRIPT (ERROR) row here as defense-in-depth:
 * the pre-copy scriptRowGate should already have skipped the delivery.
 */
/** v1.118.0 (§4.6 b): index just after the `## Registry` table's separator row
 *  (`|---|---|`), or -1 when the heading or its header row is absent. */
function afterRegistrySeparator(lines: string[]): number {
  const regStart = lines.findIndex((l) => /^## Registry\s*$/.test(l));
  if (regStart < 0) return -1;
  let sawHeader = false;
  for (let i = regStart + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i]) || /^####\s+`/.test(lines[i])) break;
    if (/^\|\s*-{3,}/.test(lines[i])) return sawHeader ? i + 1 : -1;
    if (/^\|\s*[^|]/.test(lines[i])) sawHeader = true;
  }
  return -1;
}

/** v1.122.0 (T-20261126-002): a registry row is never lowered below the
 *  `@version` of the script file present in the project — that file is the
 *  source of truth (lifecycle-sync-audit Check A compares row vs project file).
 *  Returns `proposed`, or the project file's higher version. No project copy or
 *  an unparsable header → `proposed` unchanged. */
function floorAtProjectScriptVersion(scriptRelPath: string, proposed: string): string {
  const projFile = join(projectDir, scriptRelPath);
  if (!existsSync(projFile)) return proposed;
  const projVersion = extractScriptVersion(projFile);
  return projVersion && semverGt(projVersion, proposed) ? projVersion : proposed;
}

function reconcileScriptRegistry(scriptRelPath: string): void {
  if (scaffoldSkip("scripts/SCRIPTS.md")) return;
  const registryPath = join(projectDir, "scripts", "SCRIPTS.md");
  if (!existsSync(registryPath)) return;
  // Registry rows key scripts by path relative to scripts/ (no "scripts/" prefix).
  const name = scriptRelPath.replace(/^scripts\//, "");
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Sub-registry governed: the delivered sub-registry file owns the row, but a
  // project's main registry may hold one too. Keep that version equal to the
  // file's @version (lifecycle-sync-audit Check A); never add a row here.
  if (isSubRegistryGoverned(scriptRelPath, variant)) {
    const fileVersion = extractScriptVersion(join(projectDir, scriptRelPath));
    if (!fileVersion) return;
    const content = readFileSync(registryPath, "utf8");
    const next = content.replace(
      new RegExp(`^\\| \`${escaped}\` \\| [^|]*\\| ([^|]+) \\|.*\\r?$`, "gm"),
      (matched, ver) => matched.replace(`| ${ver.trim()} |`, `| ${fileVersion} |`),
    );
    if (next !== content) {
      writeFileSync(registryPath, next, "utf8");
      console.log(`    📝 scripts/SCRIPTS.md: ${name} → v${fileVersion}`);
    }
    return;
  }

  const resolution = resolveUpstreamScriptRow(scriptRelPath);
  if (resolution.kind === "absent") {
    // Defense-in-depth (design R2): the pre-copy gate should have skipped this.
    console.log(
      `    ⛔ scripts/SCRIPTS.md: ${name} has no upstream registry row — row not reconciled (UNREGISTERED_SCRIPT)`,
    );
    recordDecision(
      scriptRelPath,
      "SYNC",
      "SYNC_IF_NEWER: scripts/",
      "UNREGISTERED_SCRIPT",
      "delivered without any upstream SCRIPTS.md row (gate bypassed?) — register template-side and re-run",
    );
    return;
  }
  if (resolution.kind === "ambiguous") {
    console.log(
      `    ⛔ scripts/SCRIPTS.md: ${name} matches ${resolution.rows.length} variant sub-registry rows — row not synthesized (ambiguous)`,
    );
    recordDecision(
      scriptRelPath,
      "SYNC",
      "SYNC_IF_NEWER: scripts/",
      "UNREGISTERED_SCRIPT",
      `ambiguous bare-basename matches in templates/${variant}/scripts/${variant}/SCRIPTS.md — disambiguate template-side`,
    );
    return;
  }
  if (resolution.kind === "sub-registry") {
    // Synthesize the 8-column main-registry row (deck-precedent shape). An
    // existing project row (prior synth or hand-add) only gets its version cell
    // updated — never duplicated.
    const tplFile = resolveTemplate(scriptRelPath);
    const fileVersion = tplFile && existsSync(tplFile) ? extractScriptVersion(tplFile) : "";
    const targetVersion = floorAtProjectScriptVersion(scriptRelPath, fileVersion || resolution.subVersion);
    const content = readFileSync(registryPath, "utf8");
    const rowRe = new RegExp(`^\\| \`${escaped}\` \\| [^|]*\\| ([^|]+) \\|.*\\r?(?:\\n|$)`, "gm");
    let seen = 0;
    const deduped = content.replace(rowRe, (matched, ver) => {
      seen++;
      return seen > 1 ? "" : matched.replace(`| ${ver.trim()} |`, `| ${targetVersion} |`);
    });
    if (seen > 0) {
      if (deduped !== content) {
        writeFileSync(registryPath, deduped, "utf8");
        console.log(`    📝 scripts/SCRIPTS.md: ${name} → v${targetVersion}`);
      }
      return;
    }
    const row = buildMainRegistryRow({
      script: name,
      version: targetVersion,
      variant,
      subRowDescription: resolution.description,
    });
    if (appendRegistryRows(registryPath, [row])) {
      console.log(`    📝 scripts/SCRIPTS.md: registered ${name} (v${targetVersion}, variant sub-registry)`);
      recordDecision(
        scriptRelPath,
        "SYNC",
        "SYNC_IF_NEWER: scripts/",
        "SCRIPT_ROW_SYNTHESIZED",
        `main-registry row synthesized from templates/${variant}/scripts/${variant}/SCRIPTS.md (unique bare-basename match; deck-precedent shape)`,
      );
    }
    return;
  }

  const targetVersion = floorAtProjectScriptVersion(
    scriptRelPath,
    (() => {
      // Prefer the version of the file actually being delivered (the resolved
      // template copy) over the registry-lookup version: L0's row can be newer
      // than the L1 snapshot the project receives, and writing L0's number would
      // trip lifecycle-sync-audit Check A (@version vs registry row).
      const tplFile = resolveTemplate(scriptRelPath);
      const fileVersion = tplFile && existsSync(tplFile) ? extractScriptVersion(tplFile) : "";
      return fileVersion || resolution.sourceVersion;
    })(),
  );

  const content = readFileSync(registryPath, "utf8");
  // Consume the trailing newline on removal matches so dropped duplicate rows
  // don't leave blank lines inside the markdown table.
  const rowRe = new RegExp(`^\\| \`${escaped}\` \\| [^|]*\\| ([^|]+) \\|.*\\r?(?:\\n|$)`, "gm");
  let seen = 0;
  let removed = 0;
  const deduped = content.replace(rowRe, (matched, ver) => {
    seen++;
    if (seen > 1) {
      removed++;
      return "";
    }
    // Replace the version cell textually. Deliberately NOT a `$1`-template
    // replacement string: under Bun/JSC a `$<digit>` sequence in the
    // replacement is resolved against capture groups (or emitted literally
    // when out of range), so `$1` + `1.19.0` corrupted rows into `$11.19.0…`.
    return matched.replace(`| ${ver.trim()} |`, `| ${targetVersion} |`);
  });
  if (seen > 0) {
    if (deduped !== content) {
      writeFileSync(registryPath, deduped, "utf8");
      console.log(
        `    📝 scripts/SCRIPTS.md: ${name} → v${targetVersion}${removed > 0 ? ` (removed ${removed} stale duplicate row(s))` : ""}`,
      );
    }
    return;
  }

  // No row at all — append the upstream row at the shared registry boundary
  // (helpers/registry-append.ts registryAppendIndex; the same `## Registry`
  // anchor + first-`#### \`` bound the prune helpers respect).
  // v1.118.0 (§4.6 c): the L0→L3 layer rewrite on append is removed — an
  // L0-only row never reaches this point (scriptRowGate skips the delivery), so
  // a rewritten L3 row can no longer hide an undeliverable script.
  // v1.118.0 (§4.6 d): a literal pipe inside a backtick code span is escaped, so
  // the row keeps its 8 columns (U-20261123-003 b).
  const appendedRow = escapeRegistryRowPipes(resolution.sourceRow);
  const lines = content.split("\n");
  // v1.118.0 (§4.6 b): a registry table with a heading and a header row but no
  // data row yet has no "last row" for registryAppendIndex — insert right after
  // the separator row so a first delivery can register its row.
  let insertAt = registryAppendIndex(lines);
  if (insertAt < 0) insertAt = afterRegistrySeparator(lines);
  if (insertAt > 0) {
    lines.splice(insertAt, 0, appendedRow);
    writeFileSync(registryPath, lines.join("\n"), "utf8");
    console.log(`    📝 scripts/SCRIPTS.md: registered ${name} (v${targetVersion})`);
  }
}

// ── Delivery-riding lifecycle records (v1.112.0, design R1) ──────────────────
/**
 * Reconcile the project's docs/lifecycle/skills/<name>.md in the SAME pass that
 * delivered skills/<name>/SKILL.md (T-20261119-005 residual + T-20261119-009).
 * Three arms (pure decision in helpers/delivery-riding.ts recordBumpPlan):
 *   1. record absent      → nothing (the TEMPLATE TREE SYNC WORKSPACE claim owns
 *                           seeding; this never duplicates that channel);
 *   2. generated record   → refresh to the current template projection when one
 *                           resolves (the marker's own contract: hand edits are
 *                           overwritten at the next publish); no template record
 *                           → re-derive from the delivered frontmatter;
 *   3. hand-authored      → surgical Version/Owner line alignment ONLY — the
 *                           record is never rewritten wholesale (the
 *                           alignSkillRegistryRowsWithFrontmatter precedent).
 * Called after every copyWholeSkillDir() in the common and variant skills passes
 * (apply mode only — the call sites are inside !dryRun blocks). Derivation
 * failure (unresolvable owner) is a WARN with remediation; the delivery itself
 * is not rolled back.
 */
function reconcileSkillLifecycleRecord(skillName: string, tplSkillFile: string, passLabel: string): void {
  const recordRel = `docs/lifecycle/skills/${skillName}.md`;
  const projRecordPath = join(projectDir, recordRel);
  const existingRecord = existsSync(projRecordPath) ? readFileSync(projRecordPath, "utf8") : null;
  if (existingRecord === null) return; // arm 1: WORKSPACE seeding owns the first copy
  if (scaffoldSkip(recordRel)) return;
  const tplRecordPath = resolveTemplate(recordRel);
  const templateRecord = tplRecordPath && existsSync(tplRecordPath) ? readFileSync(tplRecordPath, "utf8") : null;
  const fm = parseSkillFrontmatter(readFileSync(tplSkillFile, "utf8"));
  const plan = recordBumpPlan({
    existingRecord,
    templateRecord,
    frontmatter: fm,
    skill: skillName,
    variant,
    ownerMap: loadSkillOwnerMap(workspaceRoot),
  });
  switch (plan.action) {
    case "noop":
      return;
    case "refresh-template":
    case "derive":
    case "metadata-align": {
      writeFileSync(projRecordPath, plan.content, "utf8");
      const detail =
        plan.action === "metadata-align"
          ? `hand-authored record metadata aligned to the delivered SKILL.md: ${plan.notes.join("; ")}`
          : plan.action === "refresh-template"
            ? "generated record refreshed to the current template projection (marker contract)"
            : "generated record re-derived from the delivered SKILL.md frontmatter (no template record)";
      console.log(`    📝 ${recordRel}: record bumped in-pass (${plan.action})`);
      recordDecision(recordRel, "SYNC", passLabel, "RECORD_BUMP", detail);
      return;
    }
    case "derive-failed": {
      console.log(`    ⚠️  ${recordRel}: record bump FAILED — ${plan.reason}`);
      console.log(
        "        remediation: resolve the owner template-side (SKILL.md frontmatter owner or scripts/data/skill-owner-map.json); the project record stays untouched",
      );
      recordDecision(
        recordRel,
        "SYNC",
        passLabel,
        "RECORD_BUMP",
        `derivation failed: ${plan.reason} — record left untouched`,
        undefined,
        "WARN",
      );
      return;
    }
  }
}

// ── Prune registry helpers (v1.44.0, T-20260923-003) ─────────────────────────
// The project SCRIPTS.md row's source cell is the ownership verdict: `L0`/`L1`
// for template-delivered scripts, the variant name (e.g. `co-newbiz`) for
// project-local scripts. Both helpers are bounded to the registry table region
// (before the first `#### \` detail header) — the same boundary
// reconcileScriptRegistry's append scan respects.
function scriptRegistryTableRegion(): string {
  const registryPath = join(projectDir, "scripts", "SCRIPTS.md");
  if (!existsSync(registryPath)) return "";
  const content = readFileSync(registryPath, "utf8");
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (/^####\s+`/.test(lines[i])) return lines.slice(0, i).join("\n");
  }
  return content;
}

function scriptIsRetiredDelivery(name: string): boolean {
  // Deleting needs two proofs (2026-12-23 design §7): this project really
  // received the file (delivery baseline), and an UPSTREAM registry row of a
  // delivered layer names it. An L0-only row describes a workspace tool that is
  // never delivered — a project script of the same name is the project's own.
  // The project row's source cell is not consulted (v1.45.1: unreliable).
  if (!priorBaselines[`scripts/${name.replace(/\\/g, "/")}`]) return false;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rowRe = new RegExp(`^\\| \`${escaped}\` \\|.*$`, "gm");
  for (const reg of [scriptsMd, join(commonDir, "scripts", "SCRIPTS.md")]) {
    if (!existsSync(reg)) continue;
    const content = readFileSync(reg, "utf8");
    const detail = content.search(/^####\s+`/m);
    for (const row of (detail === -1 ? content : content.slice(0, detail)).match(rowRe) ?? []) {
      const cells = row.trim().split("|");
      const layer = (cells[cells.length - 3] ?? "").trim();
      if (layer !== "L0" && layer !== "L0-only") return true;
    }
  }
  return false;
}

// Drop every registry row for `name`. Called ONLY from the branch that actually
// deleted the file, so a ghost row can never outlive a legitimate prune (the
// sync-agent-status ghost class hand-remediated in the 2026-09-16 resync).
function dropScriptRegistryRows(name: string): void {
  const registryPath = join(projectDir, "scripts", "SCRIPTS.md");
  if (!existsSync(registryPath)) return;
  const content = readFileSync(registryPath, "utf8");
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rowRe = new RegExp(`^\\| \`${escaped}\` \\| [^|]*\\| [^|]*\\|.*\\r?\\n?`, "gm");
  const dropped = content.replace(rowRe, "");
  if (dropped !== content) {
    writeFileSync(registryPath, dropped, "utf8");
    console.log(`    📝 scripts/SCRIPTS.md: dropped \`${name}\` registry row(s) (pruned)`);
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
// Delivered text must read as the scaffold wrote it: new-project substitutes the
// placeholders, so a raw template copy put `<variant>` tokens back into projects.
// The token values are those of new-project; description, characteristics and
// country are not known here and stay as written.
function renderDeliveryTokens(content: string): string {
  return applySubstitutions(content, {
    projectName: resolvedProjectName,
    description: "{{PROJECT_DESCRIPTION}}",
    characteristics: "{{PROJECT_CHARACTERISTICS}}",
    variantName: variant || "<variant-name>",
    countryDisplayName: "{{COUNTRY}}",
  });
}

/** A delivered file as new-project writes it: tokens rendered and, in Markdown,
 *  workspace-only references blanked — else an upgrade undoes the scaffold text. */
function renderDeliveryText(content: string, name: string): string {
  const rendered = renderDeliveryTokens(content);
  return name.endsWith(".md") ? blankL0Refs(rendered) : rendered;
}

// Rendering where a template file is resolved (not after the copy) keeps drift
// compares, writes and recorded baselines on the same bytes.
const renderedTemplates = new Map<string, string>();
let renderedTemplateRoot = "";
function renderRoot(): string {
  if (!renderedTemplateRoot) {
    renderedTemplateRoot = mkdtempSync(join(tmpdir(), "upgrade-render-"));
    process.on("exit", () => rmSync(renderedTemplateRoot, { recursive: true, force: true }));
  }
  return renderedTemplateRoot;
}

function renderedTemplate(abs: string): string {
  if (!variant || !PLACEHOLDER_TEXT_EXTENSIONS.some((ext) => abs.endsWith(ext))) return abs;
  const known = renderedTemplates.get(abs);
  if (known) return known;
  const content = readFileSync(abs, "utf8");
  const rendered = renderDeliveryText(content, abs);
  let result = abs;
  if (rendered !== content) {
    result = join(renderRoot(), String(renderedTemplates.size), basename(abs));
    mkdirSync(dirname(result), { recursive: true });
    writeFileSync(result, rendered);
  }
  renderedTemplates.set(abs, result);
  return result;
}

function originalTemplatePath(path: string): string {
  for (const [original, copy] of renderedTemplates) if (copy === path) return original;
  return path;
}

/** `renderedTemplate` for a directory that is compared and copied as a whole (skills). */
function renderedTree(dir: string): string {
  if (!variant || !existsSync(dir)) return dir;
  const changed: Array<[string, string]> = [];
  for (const rel of readdirSync(dir, { recursive: true }) as string[]) {
    const abs = join(dir, rel);
    if (!PLACEHOLDER_TEXT_EXTENSIONS.some((ext) => rel.endsWith(ext)) || !statSync(abs).isFile()) continue;
    const content = readFileSync(abs, "utf8");
    const rendered = renderDeliveryText(content, rel);
    if (rendered !== content) changed.push([rel, rendered]);
  }
  if (changed.length === 0) return dir;
  const copy = join(renderRoot(), `tree-${renderedTemplates.size}-${basename(dir)}`);
  renderedTemplates.set(dir, copy);
  cpSync(dir, copy, { recursive: true });
  for (const [rel, rendered] of changed) writeFileSync(join(copy, rel), rendered);
  return copy;
}

function resolveTemplate(rel: string): string {
  const vf = join(templatesDir, rel);
  const cf = join(commonDir, rel);
  if (existsSync(vf)) return renderedTemplate(vf);
  if (existsSync(cf)) return renderedTemplate(cf);
  return "";
}

function diffSummary(old: string, src: string): void {
  if (!existsSync(old)) {
    console.log("    (project file does not exist — will create)");
    return;
  }
  const oldArr = readFileSync(old, "utf8").split("\n");
  const newArr = readFileSync(src, "utf8").split("\n");
  const { added, removed } = lineDiffCounts(oldArr, newArr);
  console.log(`    Lines: ${oldArr.length} -> ${newArr.length}  (+${added}/-${removed})`);
}

// LCS-based line diff counts — cross-platform (no external `diff` dependency,
// which is absent on Windows PATH and previously crashed with null stdout).
function lineDiffCounts(a: string[], b: string[]): { added: number; removed: number } {
  const n = a.length,
    m = b.length;
  // dp[i][j] = length of the longest common subsequence of a[i..] and b[j..]
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const lcs = dp[0][0];
  return { removed: n - lcs, added: m - lcs };
}

/**
 * E3 MERGE_DROP (PR-B): count the project-authored lines a merge drops. A line counts when it
 * is present in the project copy, absent from the merged text, absent from the current
 * template(s), and absent from every historical (vintage) blob of the path. Blank lines and
 * trailing whitespace are ignored. Vintage blobs are read only when candidates remain.
 */
function countMergeDrop(rel: string, projectText: string, mergedText: string, templateTexts: string[]): number {
  const lines = (t: string): string[] =>
    t
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((l) => l.trimEnd());
  const keep = new Set<string>(lines(mergedText));
  for (const t of templateTexts) for (const l of lines(t)) keep.add(l);
  let candidates = new Set(lines(projectText).filter((l) => l.trim() !== "" && !keep.has(l)));
  if (candidates.size === 0) return 0;
  const blobTexts = readBlobTexts(workspaceRoot, blobIdsFor(vintageCandidates(rel), getVintageHistory()));
  for (const t of blobTexts) {
    for (const l of lines(t)) candidates.delete(l);
    if (candidates.size === 0) return 0;
  }
  return candidates.size;
}
function mergeDropDetail(n: number): string {
  return `MERGE_DROP: ${n} project-authored line(s) dropped outside the project region (absent from the merged text, the template and every template revision) — review the diff and port or restore`;
}

/** Managed-block merge (WORKSPACE-MANAGED / COMMON-* / VARIANT-INJECT /
 *  DYNAMIC_SKILLS zones): marker patterns, keyed+positional merge semantics,
 *  and the merge core live in scripts/lib/managed-block-merge.ts (T-20260916-012
 *  extraction). This wrapper keeps only the filesystem concerns: template and
 *  common file loading, the not-yet-created project copy path, and writing the
 *  merged content back in apply mode. All log lines come verbatim from the lib.
 *  For CLAUDE.md/GEMINI.md the wrapper additionally runs the OUT-OF-ZONE
 *  skeleton step (lib/platform-skeleton-merge.ts, spec
 *  2026-10-25-managed-platform-skeleton-design.md) strictly AFTER the
 *  managed-block merge, with section content read from templates/common/<rel>
 *  at merge time; replaced spans are snapshotted to `<target>.pre-skeleton.bak`
 *  before the write (fail-closed). */
function mergeWorkspaceManaged(
  projectFile: string,
  templateFile: string,
  rel: string,
  pass: "MERGE" | "DOCS_MERGE",
): { merged: boolean; snapshotCount: number; skeletonLog: string[]; dropped?: number } {
  const tplContent = readFileSync(templateFile, "utf8");
  let commonContent: string | null = null;

  // For per-key union: load common blocks if variant is being used, so we can merge them.
  // (variant may be an extends-only file that shadows the marker-rich common version).
  if (templateFile.startsWith(templatesDir) || templateFile === renderedTemplates.get(join(templatesDir, rel))) {
    const commonFile = join(commonDir, rel);
    if (existsSync(commonFile)) {
      commonContent = readFileSync(renderedTemplate(commonFile), "utf8");
    }
  }

  const mergedTplBlocks = buildMergedTemplateBlocks(tplContent, commonContent);
  if (mergedTplBlocks.length === 0) {
    console.log(`    INFO: Template has no managed markers — skipping ${rel}`);
    return { merged: false, snapshotCount: 0, skeletonLog: [] };
  }

  if (!existsSync(projectFile)) {
    console.log("    INFO: Project file does not exist, will create with template content");
    if (!dryRun) {
      mkdirSync(dirname(projectFile), { recursive: true });
      copyFileSync(templateFile, projectFile);
      noteDelivered(rel);
    }
    console.log(`    ${dryTag}CREATED: ${rel}`);
    return { merged: true, snapshotCount: 0, skeletonLog: [] };
  }

  const projContent = readFileSync(projectFile, "utf8");

  // D2 (design §4.1): the instruction-region census — computed BEFORE any
  // merge mutation, classifying the out-of-zone delta between the project
  // copy and the template side. Rows land in the unified decision log (and
  // print for the dry-run census table); an in-sync file produces zero rows.
  const census = INSTRUCTION_FILE_RELS.includes(rel) ? censusInstructionRegions(rel, projContent, tplContent) : null;
  if (census) {
    for (const row of census.rows) {
      console.log(`    CENSUS [${row.verdict}] ${rel} — ${row.detail}`);
      recordDecision(rel, "MERGE_MANAGED", pass, row.verdict, row.detail, undefined, row.severity);
    }
  }
  // D2 §4.2: the census gate for the two write channels that can reach an
  // adapted out-of-zone span (unlabeled reconcile, skeleton replace). Closed
  // entirely for in-sync files — their reconcile/replace behavior is unchanged.
  const censusGate =
    census && census.divergent
      ? {
          divergent: true,
          isSpanAdapted: (span: string) => spanCarriesProjectAuthoredLines(span, tplContent),
          dispositionGranted: dispositionAdopts(rel),
        }
      : undefined;

  const result = mergeManagedBlocks(projContent, tplContent, commonContent, rel, dryRun, censusGate);
  for (const line of result.log) console.log(line);
  // v1.89.0 (registry-platform-vocabulary addendum): one TEMPLATE_DELTA (INFO)
  // row per genuinely diverged managed block the merge restamped template-wins
  // (lib/managed-block-merge v1.6.0 restamps[]). Block-level, not per-line —
  // the tier-vocabulary class (AGENTS.md tier-model-mapping, CODEX.md
  // COMMON-CODEX) converges whole-block, and the row documents the landing the
  // same way the SCHEMA_MERGE template-authoritative rows do (PR #1787
  // precedent). Byte-equal blocks produce no row, so a converged project's
  // next visit logs zero restamp rows (idempotent).
  for (const rs of result.restamps) {
    recordDecision(
      rel,
      "MERGE_MANAGED",
      pass,
      "TEMPLATE_DELTA",
      `template-authoritative managed block restamped (template wins): ${rs.label}${rs.key ? `:${rs.key}` : ""} — project block diverged from the template and was restamped (${rs.linesBefore} line(s) → ${rs.linesAfter} line(s))`,
      undefined,
      "INFO",
    );
  }
  // D2/D4: a census-blocked adapted-span reconcile records CONFLICT (ERROR) —
  // the decision names the adjudicated-port procedure as the sanctioned path.
  for (const esc of result.escalated) {
    recordDecision(
      rel,
      "MERGE_MANAGED",
      pass,
      "CONFLICT",
      `adapted out-of-zone span replace BLOCKED by the instruction-region census (${esc.content.split("\n").length} line(s)) — delivery SKIPPED, project copy preserved (non-zero exit at completion) — proceed with --disposition adopt-template[=glob], or port the content template-side per the adjudicated-port procedure (sync-overwrite-policy design §6): land it inside a managed zone or skeleton-registry section with a version bump`,
      undefined,
      "ERROR",
    );
  }
  if (result.adaptedReplaces > 0) {
    recordDecision(
      rel,
      "MERGE_MANAGED",
      pass,
      "ADOPT",
      `adapted out-of-zone span reconcile delivered via explicit --disposition adopt-template (instruction-region census gate; recovery snapshot written)`,
    );
  }

  // spec 2026-10-25-managed-platform-skeleton-design.md (ADR-0101): the
  // skeleton step runs strictly AFTER mergeManagedBlocks so zone markers and
  // anchors are guaranteed present before skeleton anchors resolve against
  // them. Section content comes from templates/common/<rel> at merge time —
  // never a hardcoded copy, never the variant shadow.
  let finalContent = result.content;
  let finalMerged = result.merged;
  let snapshotCount = result.snapshots.length;
  const skeletonLog: string[] = [];
  let skeletonSnapshots: { content: string }[] = [];
  let skeletonEscalated = 0; // census-blocked skeleton replaces (read by the stub version backfill)
  // D3: the skeleton step widens from CLAUDE.md/GEMINI.md to ALL FIVE
  // instruction files (platform-skeleton-merge v1.2.0). With zero registry
  // entries for a rel the call is a no-op — entries land per adjudicated-port
  // decision (D4), never big-bang.
  if (INSTRUCTION_FILE_RELS.includes(rel)) {
    const skeleton = mergeSkeletonSections(
      result.content,
      commonContent ?? tplContent,
      rel,
      dryRun,
      undefined,
      censusGate,
      (path, text) => {
        const file = join(dirname(projectFile), path);
        return existsSync(file) && readFileSync(file, "utf8").includes(text);
      },
    );
    for (const line of skeleton.log) console.log(line);
    skeletonLog.push(...skeleton.log);
    finalContent = skeleton.content;
    finalMerged = result.merged || skeleton.merged;
    // D2/D4: census-blocked adapted section spans record CONFLICT (ERROR).
    for (const esc of skeleton.escalated) {
      recordDecision(
        rel,
        "MERGE_MANAGED",
        pass,
        "CONFLICT",
        `adapted skeleton section replace BLOCKED by the instruction-region census (${esc.content.split("\n").length} line(s)) — delivery SKIPPED, project copy preserved (non-zero exit at completion) — proceed with --disposition adopt-template[=glob], or port the content template-side per the adjudicated-port procedure (sync-overwrite-policy design §6): land it inside a managed zone or skeleton-registry section with a version bump`,
        undefined,
        "ERROR",
      );
    }
    if (skeleton.adaptedReplaces > 0) {
      recordDecision(
        rel,
        "MERGE_MANAGED",
        pass,
        "ADOPT",
        `adapted skeleton section replace delivered via explicit --disposition adopt-template (instruction-region census gate; pre-skeleton.bak snapshot written)`,
      );
    }
    skeletonSnapshots = skeleton.snapshots;
    skeletonEscalated = skeleton.escalated.length;
  }

  // E2 (DEC-20261111-01 D4): the merged text must not drop LOCAL-PATCH markers.
  // Runs in dry-run too (parity) and BEFORE any recovery snapshot or write.
  if (finalMerged && markerLossBlocks(rel, "MERGE_MANAGED", pass, projectFile, finalContent)) {
    return { merged: false, snapshotCount: 0, skeletonLog };
  }
  // v1.122.0 (2026-11-26, T-20261126-002): stub version backfill. A variant
  // agent stub (agents/pm.md) is MERGE_MANAGED: this pass refreshed the managed
  // body on every run but never the frontmatter, so the project stub stayed at
  // its scaffold `version` while the template ladder advanced, and
  // verify-delivered-versions reported one stale row per project forever. When
  // the managed-body merge is CLEAN the template's NEWER `version` is written
  // into the project stub (lib/upgrade-policy backfillStubVersion: the version
  // line and an existing top-level last_updated only). CLEAN means: no
  // census-blocked escalation on either channel, no marker loss, and the
  // merge left the frontmatter byte-identical (the only zone this step writes;
  // the managed body is template-owned, everything else is the project's).
  // A non-clean merge keeps the earlier behaviour — the pin stands and the
  // SYNC_IF_NEWER STUB_VERSION_DIVERGENCE row reports it.
  let stubBackfill: { changed: boolean; oldVersion: string; newVersion: string } | null = null;
  let stubConversionApplied = false;
  if (pass === "MERGE" && rel.startsWith("agents/") && result.escalated.length === 0 && skeletonEscalated === 0) {
    const fmOf = (text: string): string => text.match(/^---\r?\n[\s\S]*?\r?\n---/)?.[0] ?? "";
    if (fmOf(finalContent) === fmOf(projContent) && isExtendsStub(projContent)) {
      const backfill = backfillStubVersion(finalContent, tplContent, new Date().toISOString().slice(0, 10));
      if (backfill.changed) {
        finalContent = backfill.content;
        stubBackfill = backfill;
        console.log(
          `    ${dryTag}STUB VERSION BACKFILL: ${rel} — version ${backfill.oldVersion} → ${backfill.newVersion} (template counterpart newer; clean managed-body merge; frontmatter version line + last_updated only)`,
        );
        recordDecision(
          rel,
          "MERGE_MANAGED",
          "MERGE",
          "STUB_VERSION_BACKFILL",
          `stub version ${backfill.oldVersion} → ${backfill.newVersion} — template counterpart is newer and the managed-body merge was clean (no conflict, no marker loss, project out-of-zone content preserved); version line and existing top-level last_updated written`,
          undefined,
          "INFO",
        );
      }
    }
    // v1.124.0 (2026-11-26, T-20261126-003): sibling arm — legacy FULL-BODY stub
    // conversion. The backfill above owns stub-SHAPED project files; a legacy
    // RESOLVED copy (scaffold-era full body) never converts, so every
    // stub-shape template change re-reported [stale] rows and wave 2 needed hand
    // frontmatter advances in five projects whose bodies were byte-identical to
    // the template's. Same preconditions (clean census on both channels, no
    // marker loss — a marker-loss-blocked merge returned early above, frontmatter
    // byte-identical through the merge) plus the shape test: project NOT
    // stub-shaped and the template counterpart IS. The conversion swaps in the
    // template stub (frontmatter-superset guard; existing top-level last_updated
    // re-stamped) — a census-clean body is template-owned text, so the stub shape
    // carries the same information and nothing is lost. A dirty merge never
    // converts: the pin stands and the existing CONFLICT rows report. A
    // stub-shaped project never enters (the backfill above owns it); a resolved
    // counterpart never triggers (convertLegacyStubShape no-ops).
    else if (fmOf(finalContent) === fmOf(projContent) && !isExtendsStub(projContent) && isExtendsStub(tplContent)) {
      const conversion = convertLegacyStubShape(
        projContent,
        tplContent,
        new Date().toISOString().slice(0, 10),
        commonContent ?? undefined,
      );
      if (conversion.changed) {
        // Marker guard for the in-sync case: an in-sync managed body (finalMerged
        // false) skips the merge's own markerLossBlocks above, but the shape swap
        // is WHOLESALE — run the same guard on the exact text the swap would leave
        // before touching anything (records MARKER_LOSS/ADOPT itself; refused = the
        // project copy keeps its LOCAL-PATCH prose and no conversion row fires).
        if (markerLossBlocks(rel, "MERGE_MANAGED", pass, projectFile, conversion.content)) {
          stubConversionApplied = false;
        } else {
          finalContent = conversion.content;
          stubConversionApplied = true;
          console.log(
            `    ${dryTag}STUB SHAPE CONVERSION: ${rel} — legacy resolved copy converted to the template extends-stub shape (clean managed-body merge; frontmatter-superset guard passed; existing top-level last_updated re-stamped)`,
          );
          recordDecision(
            rel,
            "MERGE_MANAGED",
            "MERGE",
            "STUB_SHAPE_CONVERSION",
            "legacy full-body agent copy converted to the template extends-stub shape — the managed-body merge was clean (no census escalation, no marker loss, frontmatter byte-identical through the merge), so the body is template-owned text and the stub shape carries the same information; version taken from the template counterpart, existing top-level last_updated re-stamped to the delivery date",
            undefined,
            "INFO",
          );
        }
      } else if (conversion.blockedBy) {
        console.log(`    ${dryTag}STUB SHAPE CONVERSION withheld: ${rel} — ${conversion.blockedBy}`);
        recordDecision(
          rel,
          "MERGE_MANAGED",
          "MERGE",
          "STUB_SHAPE_CONVERSION",
          `legacy stub-shape conversion WITHHELD — ${conversion.blockedBy}; the project copy is preserved (the shape swap is wholesale and never destroys frontmatter state it does not understand)`,
          undefined,
          "INFO",
        );
      }
    }
  }
  // U-007(C) (design 2026-12-09-delivery-truthfulness-… §D): composed-body
  // canonical for extends-stub paths. The stub itself never delivers through the
  // agents/ pass (STUB_SKIP records that delivery verdict); this row proves
  // whether the POST-MERGE body equals the composed canonical body. Equal →
  // STUB_RESOLVED_IN_SYNC (INFO); different → STUB_RESOLVED_DRIFT (WARN) naming
  // the real line delta. Report-only — the existing D4 CONFLICT behaviour for
  // project-authored agent bodies is untouched.
  if (pass === "MERGE" && isExtendsStub(tplContent)) {
    const composedExtendsPath = tplContent.match(/^extends:[ \t]*(\S+)/m)?.[1] ?? "";
    const composedResolution = composedExtendsPath
      ? resolveExtendsTarget({
          // A rendered copy lives outside the template tree; `extends:` resolves from the original.
          stubPath: originalTemplatePath(templateFile),
          extendsRaw: composedExtendsPath,
          projectRoot: projectDir,
        })
      : null;
    const composedTarget = composedResolution?.target ?? "";
    if (composedTarget && existsSync(composedTarget)) {
      const composed = composeResolvedAgentContent(templateFile, composedTarget, variant);
      if (composed.composed) {
        const composedRendered = renderAgentTokens(composed.content);
        if (composedBodyEquivalent(finalContent, composedRendered)) {
          console.log(
            `    ${dryTag}STUB RESOLVED (in sync): ${rel} — post-merge body equals the composed extends-target body`,
          );
          recordDecision(
            rel,
            "MERGE_MANAGED",
            pass,
            "STUB_RESOLVED_IN_SYNC",
            `composed-body canonical: post-merge body equals the composed extends-target body ("${composedExtendsPath}") — the stub path resolves to one canonical body`,
            undefined,
            "INFO",
          );
        } else {
          const delta = composedBodyLineDelta(finalContent, composedRendered);
          console.log(
            `    ${dryTag}STUB RESOLVED (drift): ${rel} — post-merge body differs from the composed body by ${delta} line(s)`,
          );
          recordDecision(
            rel,
            "MERGE_MANAGED",
            pass,
            "STUB_RESOLVED_DRIFT",
            `composed-body canonical: post-merge body differs from the composed extends-target body ("${composedExtendsPath}") by ${delta} line(s) — project-authored out-of-zone body content preserved (WARN — report-only; port template-side or adopt via --disposition adopt-template)`,
            undefined,
            "WARN",
          );
        }
      }
    }
  }
  // v1.128.0 (T-20261128-003): additive base-section seeding for context-doc
  // claims — see the version header. Runs AFTER the zone merge (and the stub
  // arms, which are agents/-only) so the seeded text never interacts with
  // managed-zone machinery; the write reuses the finalContent/finalMerged
  // channel below. Seeds-only: existing headings are never refreshed.
  // v1.138.0 (T-20261209-001, design 2026-12-09-fleet-delivery-integrity D1/F1):
  // the seeder input is the POST-merge content, not the pre-merge bytes. The
  // pre-merge call seeded against stale text AND then assigned that stale text
  // back over finalContent (`finalContent = seed.content`), discarding every
  // restamped managed block the merge had just produced — the context-doc seed
  // loss in the same run. `finalMerged` also latches on a seed-only change so
  // an otherwise in-sync file is still written.
  if (pass === "DOCS_MERGE" && /\.context\.md$/.test(rel)) {
    const seed = seedBaseSections(finalContent, tplContent);
    if (seed.seeded.length > 0) {
      finalContent = seed.content;
      finalMerged = true;
      for (const s of seed.seeded) {
        seededExpectations.push({ rel, heading: s.heading });
        console.log(
          `    ${dryTag}BASE_SECTION_SEEDED: ${rel} — "${s.heading}"${
            s.anchor ? ` (after "${s.anchor}")` : " (appended at base-region end)"
          }`,
        );
        recordDecision(
          rel,
          "MERGE_MANAGED",
          pass,
          "BASE_SECTION_SEEDED",
          `base section seeded from the template base region: "${s.heading}" — ${
            s.anchor
              ? `inserted after the project's "${s.anchor}" section`
              : "appended at the base-region end (no anchor present)"
          }; additive-only, project content preserved`,
          undefined,
          "INFO",
        );
      }
    }
  }

  // E3 MERGE_DROP (PR-B): DOCS_MERGE only (ci.yml has its own call site).
  const dropped =
    pass === "DOCS_MERGE" && finalMerged
      ? countMergeDrop(rel, projContent, finalContent, commonContent ? [tplContent, commonContent] : [tplContent])
      : 0;
  if (!dryRun && skeletonSnapshots.length > 0) {
    // T-20260917-010 pattern: persist the replaced span(s) BEFORE the merged
    // content lands — a recovery copy that cannot be written means the
    // guarded skeleton replace must not proceed (fail-closed abort).
    const bakPath = `${projectFile}.pre-skeleton.bak`;
    try {
      writeFileSync(bakPath, skeletonSnapshots.map((s) => s.content).join("\n\n"), "utf8");
    } catch (err) {
      throw new Error(
        `[upgrade-project] cannot write the recovery snapshot ${bakPath} — aborting before the skeleton section replace of ${rel} (${(err as Error).message})`,
      );
    }
    console.log(
      `    SNAPSHOT: replaced skeleton section(s) of ${rel} saved to ${rel}.pre-skeleton.bak (overwritten per run; gitignored via *.bak)`,
    );
    snapshotCount += skeletonSnapshots.length;
  }
  if (!dryRun && finalMerged) {
    // T-20260917-010: persist the replaced span(s) BEFORE the merged content
    // lands — a recovery copy that cannot be written means the destructive
    // unlabeled reconcile must not proceed (fail-closed abort; files merged
    // earlier in this run stay merged, matching error-time behavior elsewhere
    // in the run — the rollback pass remains the recovery path).
    for (const snap of result.snapshots) {
      const bakPath = `${projectFile}.pre-reconcile.bak`;
      try {
        writeFileSync(bakPath, snap.content, "utf8");
      } catch (err) {
        throw new Error(
          `[upgrade-project] cannot write the recovery snapshot ${bakPath} — aborting before the destructive unlabeled reconcile of ${rel} (${(err as Error).message})`,
        );
      }
      console.log(
        `    SNAPSHOT: replaced unlabeled span(s) of ${rel} saved to ${rel}.pre-reconcile.bak (overwritten per run; gitignored via *.bak)`,
      );
    }
    writeFileSync(projectFile, finalContent, "utf8");
    noteDelivered(rel);
  } else if (!dryRun && stubBackfill) {
    // v1.122.0: an in-sync managed body (finalMerged false) still lands the
    // stub version backfill — the only delta is the frontmatter version line.
    writeFileSync(projectFile, finalContent, "utf8");
    noteDelivered(rel);
  } else if (!dryRun && stubConversionApplied) {
    // v1.124.0 (T-20261126-003): an in-sync managed body still lands the shape
    // conversion — the wave-2 shape is exactly this (bodies already byte-identical;
    // only the shape changes).
    writeFileSync(projectFile, finalContent, "utf8");
    noteDelivered(rel);
  }
  return { merged: finalMerged, snapshotCount, skeletonLog, dropped };
}

/** SKELETON_COLLISION decisions (design D6b): the skeleton lib reports guarded
 *  skips as log lines — surface them as persistent WARN entries here so a
 *  heading-collision skip survives the stdout scroll (the claude-s2 drift
 *  class). Line formats are the lib's stable outputs. */
function recordSkeletonCollisions(rel: string, skeletonLog: string[]): void {
  for (const line of skeletonLog) {
    if (line.includes("SKELETON HEADING COLLISION") || line.includes("SKELETON REPLACE SKIPPED")) {
      recordDecision(
        rel,
        "MERGE_MANAGED",
        "MERGE",
        "SKELETON_COLLISION",
        `skeleton insert/replace skipped by guard — ${line.trim()}`,
      );
    }
  }
}

const CI_WORKFLOW_REL = ".github/workflows/ci.yml";

/** ci.yml MERGE (ADR-0094): fail-closed, atomic. Returns false on validation failure
 *  (nothing written). Dry-run prints the per-project summary and never writes. */
function mergeCiWorkflowFile(projectFile: string, templateFile: string, rel: string): boolean {
  // E2 (DEC-20261111-01 D4): probe the merged text (dry-run applyCiWorkflowMerge
  // computes it without writing) so the marker-loss guard runs identically in
  // dry-run and apply. A skip is not a validation failure (returns true) — the
  // MARKER_LOSS (ERROR) row drives the non-zero exit.
  const probe = applyCiWorkflowMerge(projectFile, templateFile, {
    dryRun: true,
    allowTriggerPermDiff: acceptCiPermDiff,
  });
  if (
    probe.status === "would-update" &&
    probe.result?.content != null &&
    markerLossBlocks(rel, "MERGE_MANAGED", "MERGE", projectFile, probe.result.content)
  ) {
    return true;
  }
  // E3 MERGE_DROP input: the project bytes BEFORE the (apply-mode) merge replaces them.
  let projectBefore: string | null = null;
  try {
    projectBefore = readFileSync(projectFile, "utf8");
  } catch {
    /* absent project copy — nothing to drop */
  }
  const outcome = applyCiWorkflowMerge(projectFile, templateFile, { dryRun, allowTriggerPermDiff: acceptCiPermDiff });
  const r = outcome.result;
  for (const w of r?.warnings ?? []) console.log(`    WARN: ${w}`);
  if (r?.diff) for (const line of r.diff.split("\n")) console.log(`    DIFF ${line}`);
  switch (outcome.status) {
    case "error":
      for (const e of outcome.errors) console.error(`    ERROR ${rel} ${e.code}: ${e.detail}`);
      return false;
    case "unchanged":
      console.log(`    ${dryTag}no change: ${rel}`);
      break;
    case "would-create":
    case "created":
      console.log(`    ${dryTag}CREATED: ${rel}`);
      break;
    default: {
      const migrated = r && r.migrated.length > 0 ? ` — MIGRATED PROJECT-JOBS: ${r.migrated.join(", ")}` : "";
      console.log(`    ${dryTag}${outcome.status === "would-update" ? "WOULD UPDATE" : "UPDATED"}: ${rel}${migrated}`);
      // E3 MERGE_DROP (PR-B): project-authored lines the merged text drops.
      let dropped = 0;
      if (probe.result?.content != null) {
        try {
          const tplTexts = [readFileSync(templateFile, "utf8")];
          const commonCi = join(commonDir, rel);
          if (existsSync(commonCi) && commonCi !== templateFile) tplTexts.push(readFileSync(commonCi, "utf8"));
          if (projectBefore !== null) dropped = countMergeDrop(rel, projectBefore, probe.result.content, tplTexts);
        } catch {
          /* unreadable — no MERGE_DROP signal */
        }
      }
      recordDecision(
        rel,
        "MERGE_MANAGED",
        "MERGE",
        "MERGE",
        `ci.yml merge delivered — template-owned jobs authoritative, PROJECT-JOBS region preserved${migrated}${dropped > 0 ? ` — ${mergeDropDetail(dropped)}` : ""}`,
        undefined,
        dropped > 0 ? "WARN" : undefined,
      );
    }
  }
  return true;
}

/** Check if a project file had local modifications at upgrade start (H1: judged
 *  against the pre-upgrade dirty snapshot, NOT live git status — apply mode
 *  stashes the tree, which would otherwise erase the CONFLICT verdicts the
 *  operator reviewed in --dry-run). */
function isLocallyModified(filePath: string): boolean {
  const rel = relative(projectDir, filePath).replace(/\\/g, "/");
  return preUpgradeDirty.has(rel);
}

// ── Delivery-decision collector + provenance baselines (T-20261027-004, D1/D2/D3) ──
// Every pass records its verdicts here; apply mode persists them in the
// delivery manifest (v2) together with per-file delivered baselines. Spec:
// docs/designs/2026-10-27-sync-overwrite-policy-design.md.
const decisions: DeliveryDecision[] = [];
/** v1.138.0 (T-20261209-001, design 2026-12-09-fleet-delivery-integrity D2/F5):
 *  every BASE_SECTION_SEEDED row's (file, heading) expectation. Verified against
 *  the final on-disk content after every content-mutating pass — a claimed-but-
 *  absent section is recorded as an ERROR and fails the run, so the manifest can
 *  no longer report a delivery the file does not carry. */
const seededExpectations: Array<{ rel: string; heading: string }> = [];
const deliveredRels = new Set<string>(); // content deliveries this run (apply mode) — baseline source
const acceptedProjectKeeps = new Map<string, ProjectKeepEntry>();
const keepGrantPathsUsed = new Set<string>();
const keepDecisionsRecorded = new Set<string>();

/** Prior manifest baselines (D1): classified against on this run, replaced at
 *  the next apply delivery. A v1-shaped manifest (no baselines key) degrades
 *  gracefully — NO_BASELINE classification, today's behavior (design §8).
 *  Tombstones (U-20261028-001 D1) ride the same parse: an additive optional
 *  key, absent on v1/v2-without-tombstones manifests (no entries → no guard
 *  fire). */
const priorManifestBytes = existsSync(deliveryManifestPath) ? readFileSync(deliveryManifestPath, "utf8") : null;
/** Record one decision entry, defaulting severity from the §7 contract. */
function recordDecision(
  path: string,
  policy: string,
  pass: string,
  verdict: DecisionVerdict,
  detail: string,
  baseline?: DecisionBaseline,
  severityOverride?: DeliveryDecision["severity"],
  grant?: DeliveryDecision["grant"],
  reviewedHashes?: DeliveryDecision["reviewedHashes"],
): void {
  const severity = severityOverride ?? DECISION_SEVERITY_CONTRACT[verdict];
  decisions.push({
    path,
    policy,
    pass,
    verdict,
    detail,
    ...(baseline ? { baseline } : {}),
    ...(grant ? { grant } : {}),
    ...(reviewedHashes ? { reviewedHashes } : {}),
    severity,
  });
  notePendingCandidate(path, verdict, severity);
}

// ── Eviction transparency (v1.116.0, U-20261122-011, design §5.2b) ───────────
// Every deliver path that discards differing project content records WHAT it
// discards: the evicted lines go into the decision detail (capped) and the
// EVICTED LINES exit-summary block (grouped by path). Loss transparency, not an
// ownership claim — the human adjudicates. Vintage-proven copies never list
// (provenance proves template content, not project authorship — AC-5 noise
// floor), and an unrecoverable baseline lists nothing (no false positives by
// construction).
interface EvictedLinesRow {
  rel: string;
  policy: string;
  pass: string;
  lines: string[];
  truncated: number;
}
const evictedRows: EvictedLinesRow[] = [];
const evictedSeen = new Set<string>(); // one listing per path per run

/** Recover the TEXT of a recorded delivery baseline. 1) the manifest's blob id;
 *  2) hash-match against historical template revisions (delivered raw-bytes
 *  content is a committed template blob). Null = unrecoverable → no listing. */
function resolveBaselineText(rel: string): string | null {
  const baseline = priorBaselines[rel];
  if (!baseline) return ""; // no baseline: every non-deliverable project line is project-authored
  if (baseline.blob) {
    for (const t of readBlobTexts(workspaceRoot, [baseline.blob])) {
      if (baselineKeyFor(rel, t) === baseline.hash) return t;
    }
  }
  const candidatePaths = vintageCandidates(rel);
  for (const t of readBlobTexts(workspaceRoot, blobIdsFor(candidatePaths, getVintageHistory()))) {
    if (baselineKeyFor(rel, t) === baseline.hash) return t;
  }
  return null;
}

/** Decision-detail suffix naming the project-authored lines a delivery discards
 *  ("" when: the copy is vintage-proven, the baseline text is unrecoverable, or
 *  the delta is empty). One listing per path per run — the first deliver-path
 *  caller records it; later rows for the same path stay clean. */
function evictionSuffix(rel: string, policy: string, pass: string, projectText: string, afterText: string): string {
  if (evictedSeen.has(rel)) return "";
  if (isVintageProven(rel, projectText)) return "";
  const baselineText = resolveBaselineText(rel);
  if (baselineText === null) return "";
  const delta = evictedDelta(projectText, baselineText, afterText);
  if (delta.lines.length === 0 && delta.truncated === 0) return "";
  evictedSeen.add(rel);
  evictedRows.push({ rel, policy, pass, lines: delta.lines, truncated: delta.truncated });
  const total = delta.lines.length + delta.truncated;
  const listed = delta.lines.map((l) => `\n      · ${l.length > 160 ? `${l.slice(0, 157)}…` : l}`).join("");
  const more = delta.truncated > 0 ? `\n      · (+${delta.truncated} more line(s) truncated)` : "";
  return `; EVICTED: ${total} project-authored line(s) discarded vs the delivered baseline (design §5.2):${listed}${more}`;
}

// ── E3 template-vintage provenance (PR-B) ────────────────────────────────────
// A project file whose bytes equal ANY historical revision of its template counterpart is
// untouched template vintage (no project-authored content). History is loaded lazily — one
// `git log --raw` per template root — the first time a classification needs it.
let vintageHistory: TemplateBlobHistory | null = null;
function getVintageHistory(): TemplateBlobHistory {
  if (!vintageHistory) {
    vintageHistory = loadTemplateBlobHistory(workspaceRoot, [`templates/${variantTemplateName}`, "templates/common"]);
  }
  return vintageHistory;
}
/** Workspace-relative template paths a project path may descend from (variant, then common). */
function vintageCandidates(rel: string): string[] {
  return [`templates/${variantTemplateName}/${rel}`, `templates/common/${rel}`];
}
/** Vintage-proven: raw-bytes passes only — rendered / merged deliverables never match (design §4.4). */
function isVintageProven(rel: string, projectContent: string): boolean {
  if (rel === "docs/context.md" || rel.startsWith("agents/")) return false;
  return vintageMatch(rel, projectContent, vintageCandidates(rel), getVintageHistory());
}
/** Vintage-proven paths observed this run (apply mode) — their baselines carry provenance "vintage". */
const vintageRels = new Set<string>();
function noteVintage(rel: string): void {
  if (!dryRun) vintageRels.add(rel);
}

// ── E4 pendingBackport candidates (PR-B) ─────────────────────────────────────
// Every decision whose verdict is a backport-gate kind records a candidate; the hashes are
// taken from the project file at decision time (before any write). Enriched by call sites that
// know the deliverable / versions.
type PendingNote = Omit<PendingBackportEntry, "firstSeen" | "firstSeenTemplateVersion">;
const pendingNotes = new Map<string, PendingNote>();
function notePendingCandidate(path: string, verdict: DecisionVerdict, severity: DeliveryDecision["severity"]): void {
  const kind = pendingKindForDecision(verdict, severity);
  if (!kind || pendingNotes.has(path)) return;
  let projectHash = "";
  try {
    projectHash = baselineKeyFor(path, readFileSync(join(projectDir, path), "utf8"));
  } catch {
    /* directory or unreadable path — no content hash */
  }
  pendingNotes.set(path, { path, kind, projectHash });
}
/** Enrich a pending candidate with the deliverable hash and the two versions. */
function enrichPending(
  path: string,
  info: { deliverable?: string; projectVersion?: string; templateVersion?: string },
): void {
  const n = pendingNotes.get(path);
  if (!n) return;
  if (info.deliverable !== undefined) n.deliverableHash = baselineKeyFor(path, info.deliverable);
  if (info.projectVersion) n.projectVersion = info.projectVersion;
  if (info.templateVersion) n.templateVersion = info.templateVersion;
}
/** The recomputed pendingBackport[] (E4 writer rule): this run's candidates with firstSeen
 *  carried forward from the prior manifest while the path stays pending. */
function pendingBackportList(): PendingBackportEntry[] {
  return mergePendingBackport(
    [...pendingNotes.values()],
    (priorManifest as { pendingBackport?: PendingBackportEntry[] } | null)?.pendingBackport,
    new Date().toISOString().slice(0, 10),
    currentVersion,
  );
}
/** PROJECT_AHEAD (E3): the project version exceeds the template's — never delivered. */
function recordProjectAhead(
  rel: string,
  policy: string,
  pass: string,
  projVer: string,
  tplVer: string,
  deliverable?: string,
): void {
  recordDecision(
    rel,
    policy,
    pass,
    "PROJECT_AHEAD",
    `project version ${projVer} is ahead of the template ${tplVer} — never delivered over a newer project copy; port the content template-side (pendingBackport)`,
    priorBaselines[rel],
  );
  enrichPending(rel, { deliverable, projectVersion: projVer, templateVersion: tplVer });
  console.log(
    `  🔼 PROJECT_AHEAD: ${rel}  project ${projVer} > template ${tplVer} — preserved, backport pending (WARN)`,
  );
}

/** Mark a delivered path (apply mode only) — baselines are hashed from disk at manifest time. */
function noteDelivered(rel: string): void {
  if (!dryRun) deliveredRels.add(rel);
}

/** A2 (T-20261110-009): NO_BASELINE files observed byte-identical to the template
 *  in a raw-bytes pass. Baselined at manifest write; NEVER added to files[]. */
const parityRels = new Set<string>();
function noteParity(rel: string): void {
  if (dryRun || priorBaselines[rel]) return;
  parityRels.add(rel);
}

/** Classify a delivery candidate (D1) — null when the project copy does not exist (NEW). */
function classifyCandidate(rel: string, projectFile: string, deliverableContent: string): ProjectStateVerdict | null {
  if (!existsSync(projectFile)) return null;
  let projectContent = "";
  try {
    projectContent = readFileSync(projectFile, "utf8");
  } catch {
    return null;
  }
  return classifyProjectState(rel, projectContent, deliverableContent, priorBaselines[rel]);
}

/**
 * D2 disposition guard for a version-gated whole-content delivery (design §4
 * SYNC/OVERWRITE rows). Returns true when delivery may proceed; on the
 * CONFLICT (ERROR) row it logs the decision, calls `onConflictSkip` (the
 * pass's skip output) and returns false — the project copy is preserved.
 * `policy`/`pass` label the decision entry. `agentsOwnership` (U-20261028-001
 * D4): agents/ bodies are template-canonical with project evolution as a
 * first-class disposition — the matrix's EVOLVED (WARN) + deliver row is
 * reclassified to CONFLICT (ERROR) regardless of templateChanged, matching
 * the equal-version arm's existing rationale ("restoring canonical over
 * evolved content is not self-evidently right"); `--disposition
 * adopt-template[=glob]` still grants the delivery.
 */
function evolvedDeliveryGuard(input: {
  rel: string;
  policy: string;
  pass: string;
  projectFile: string;
  deliverableContent: string;
  agentsOwnership?: boolean;
  onConflictSkip: () => void;
}): boolean {
  const explicitKeep = keepProjectGrants.includes(input.rel);
  const existingKeep = priorProjectKeeps[input.rel];
  const keepState = activeKeepValidity.get(input.rel);
  if (existingKeep && keepState?.valid && !explicitKeep && !dispositionAdopts(input.rel)) {
    // Keep never waives LOCAL-PATCH marker-loss checks, even on a later run.
    if (markerLossBlocks(input.rel, input.policy, input.pass, input.projectFile, input.deliverableContent))
      return false;
    if (!keepDecisionsRecorded.has(input.rel)) {
      const tuple = keepState.tuple!;
      recordDecision(
        input.rel,
        "PROJECT_KEEP",
        "KEEP_PROJECT",
        "PROJECT_DIVERGENCE_ACCEPTED",
        "accepted project/template divergence remains in place — not delivered; baseline unchanged",
        priorBaselines[input.rel],
        "WARN",
        undefined,
        { projectSha256: existingKeep.projectSha256, effectiveTemplateSha256: existingKeep.effectiveTemplateSha256 },
      );
      keepDecisionsRecorded.add(input.rel);
      console.warn(`  ⚠️  ACCEPTED DIVERGENCE (not delivered): ${input.rel} — baseline unchanged`);
    }
    return false;
  }
  const cls = classifyCandidate(input.rel, input.projectFile, input.deliverableContent);
  if (explicitKeep && cls?.state === "PROJECT_EVOLVED") {
    const outcome = resolveDisposition(cls, input.rel, { mode: "default" });
    if (!outcome.deliver && outcome.verdict === "CONFLICT") {
      if (markerLossBlocks(input.rel, input.policy, input.pass, input.projectFile, input.deliverableContent))
        return false;
      const tuple = keepReviewTuples.get(input.rel)!;
      const entry: ProjectKeepEntry = {
        status: "accepted-divergence",
        acceptedAt: new Date().toISOString(),
        projectSha256: tuple.projectSha256,
        effectiveTemplateSha256: tuple.effectiveTemplateSha256,
        templateSource: tuple.templateSource,
        templateVersion: tuple.templateVersion,
        reviewHash: projectKeepReviewHash(tuple),
        priorBaseline: tuple.priorBaseline,
      };
      acceptedProjectKeeps.set(input.rel, entry);
      keepGrantPathsUsed.add(input.rel);
      recordDecision(
        input.rel,
        "PROJECT_KEEP",
        "KEEP_PROJECT",
        "PROJECT_DIVERGENCE_ACCEPTED",
        "accepted project/template divergence remains in place — not delivered; baseline unchanged",
        priorBaselines[input.rel],
        "WARN",
        undefined,
        { projectSha256: tuple.projectSha256, effectiveTemplateSha256: tuple.effectiveTemplateSha256 },
      );
      keepDecisionsRecorded.add(input.rel);
      console.warn(`  ⚠️  ACCEPTED DIVERGENCE (not delivered): ${input.rel} — baseline unchanged`);
      return false;
    }
  }
  if (!cls) return true; // NEW — nothing evolved
  if (cls.state === "NO_BASELINE" && !cls.matchesDeliverable) {
    // A1 (T-20261110-009): first-time delivery over committed divergence.
    // E2 (DEC-20261111-01 D4): every LOCAL-PATCH form counts as a marker.
    let marked = false;
    let vintage = false;
    let projectText = "";
    try {
      projectText = readFileSync(input.projectFile, "utf8");
      marked = LOCAL_PATCH_MARKER_RE.test(projectText);
      // E3: vintage-proven (project bytes equal a historical template revision) — raw-bytes
      // passes only; agents/ and docs/context.md are rendered deliverables.
      vintage = !input.agentsOwnership && isVintageProven(input.rel, projectText);
    } catch {
      /* unreadable — treat as unmarked */
    }
    const outcome = resolveUnbaselinedDisposition(input.rel, marked, disposition, vintage);
    const adoptGranted = dispositionAdopts(input.rel);
    // v1.116.0 (U-20261122-011): deliver paths name the project-authored lines
    // they discard (no baseline — every non-deliverable project line is
    // authored); vintage-proven copies list nothing (AC-5 noise floor).
    const evSuffix =
      outcome.deliver && !vintage
        ? evictionSuffix(input.rel, input.policy, input.pass, projectText, input.deliverableContent)
        : "";
    recordDecision(
      input.rel,
      input.policy,
      input.pass,
      outcome.verdict,
      `${outcome.detail}${evSuffix}`,
      undefined,
      undefined,
      adoptGranted && outcome.verdict === "ADOPT" ? "adopt-template" : undefined,
    );
    if (!outcome.deliver) {
      enrichPending(input.rel, { deliverable: input.deliverableContent });
      input.onConflictSkip();
      return false;
    }
    if (vintage && !adoptGranted) {
      noteVintage(input.rel);
      return true; // provenance proves no project-authored content — nothing for E2 to protect
    }
    if (outcome.verdict === "UNBASELINED_OVERWRITE")
      enrichPending(input.rel, { deliverable: input.deliverableContent });
    if (markerLossBlocks(input.rel, input.policy, input.pass, input.projectFile, input.deliverableContent))
      return false;
    return true;
  }
  if (cls.state === "CONTENT_EQUIVALENT") {
    // §4.8 fast path (v1.117.0): the body IS the template's — the only differences
    // are version line, last_updated and lifecycle block. Guard kept: a project
    // LOCAL-PATCH marker the template lacks still blocks.
    if (markerLossBlocks(input.rel, input.policy, input.pass, input.projectFile, input.deliverableContent))
      return false;
    recordDecision(
      input.rel,
      input.policy,
      input.pass,
      "CONTENT_EQUIVALENT",
      "project copy equals the template apart from its version line, last_updated and lifecycle block — template copy delivered (baseline refreshed at manifest write)",
      priorBaselines[input.rel],
    );
    return true;
  }
  if (cls.state !== "PROJECT_EVOLVED") return true;
  const outcome = resolveDisposition(cls, input.rel, disposition);
  const baseline = priorBaselines[input.rel];
  if (outcome.deliver) {
    // E2: an adopt grant overrides the marker-loss guard (DEC-20261111-01 D4),
    // but the override is recorded so the lost markers stay visible.
    if (markerLossBlocks(input.rel, input.policy, input.pass, input.projectFile, input.deliverableContent))
      return false;
    // v1.116.0 (U-20261122-011): an adopt grant over evolved content delivers
    // over project-authored lines — name them (the grant arm is the only deliver
    // verdict here; vintage-proven copies list nothing, AC-5).
    let evolvedProjectText = "";
    try {
      evolvedProjectText = readFileSync(input.projectFile, "utf8");
    } catch {
      /* unreadable — eviction listing degrades to empty */
    }
    const evSuffix =
      outcome.verdict === "ADOPT"
        ? evictionSuffix(input.rel, input.policy, input.pass, evolvedProjectText, input.deliverableContent)
        : "";
    recordDecision(
      input.rel,
      input.policy,
      input.pass,
      outcome.verdict,
      `${outcome.detail}${evSuffix}`,
      baseline,
      undefined,
      outcome.verdict === "ADOPT" ? "adopt-template" : undefined,
    );
    if (outcome.verdict === "ADOPT") {
      console.log(
        `  ✅ DISPOSITION (adopt-template): ${input.rel} — project-evolved content superseded by the template copy (decision recorded; baseline refreshed at manifest write)`,
      );
    }
    return true;
  }
  if (outcome.verdict === "EVOLVED_PRESERVE" && input.agentsOwnership) {
    // D4 (tombstone-ownership design; kept by the overwrite-protection design
    // §4.2): agents/ bodies are template-canonical with project evolution as a
    // first-class disposition — the preserve cell stays CONFLICT (ERROR)
    // regardless of templateChanged. --disposition adopt-template still grants.
    recordDecision(
      input.rel,
      input.policy,
      input.pass,
      "CONFLICT",
      "project-evolved since the last delivery — version-gated agents/ delivery reclassified to CONFLICT (ERROR) regardless of templateChanged (D4: the body is template-canonical; project evolution is an explicit disposition)",
      baseline,
    );
    enrichPending(input.rel, { deliverable: input.deliverableContent });
    input.onConflictSkip();
    return false;
  }
  recordDecision(input.rel, input.policy, input.pass, outcome.verdict, outcome.detail, baseline);
  enrichPending(input.rel, { deliverable: input.deliverableContent });
  if (outcome.verdict === "EVOLVED_PRESERVE") {
    // E1 (DEC-20261111-01 D1): preserved, not a conflict — the CONFLICT wording
    // does not apply and onConflictSkip is not called.
    console.log(
      `  🛡️  PRESERVE (project-evolved, template unchanged): ${input.rel} — project copy kept, baseline kept (decision recorded, WARN); --disposition adopt-template[=glob] takes the template copy`,
    );
    return false;
  }
  input.onConflictSkip();
  return false;
}

/**
 * E2 marker-loss guard (DEC-20261111-01 D4). `afterText` is the exact text a
 * delivery would leave in `projectFile`. Returns true when the write must be
 * SKIPPED (MARKER_LOSS recorded at ERROR, project copy kept). A missing project
 * file never loses markers. An --disposition adopt-template grant for `rel`
 * overrides: the write proceeds and the override is recorded (ADOPT).
 */
function markerLossBlocks(rel: string, policy: string, pass: string, projectFile: string, afterText: string): boolean {
  let projectText: string;
  try {
    if (!existsSync(projectFile)) return false;
    projectText = readFileSync(projectFile, "utf8");
  } catch {
    return false;
  }
  // UNTOUCHED (project bytes == the last delivered bytes): no project-authored
  // content exists, so any marker text came from the template itself — a template
  // that legitimately drops marker prose must not read as marker loss.
  const priorBaseline = priorBaselines[rel];
  if (priorBaseline && baselineKeyFor(rel, projectText) === priorBaseline.hash) return false;
  const loss = markerLoss(projectText, afterText);
  if (!loss) return false;
  // E3: vintage-proven bytes carry no project-authored content — any marker text came from an
  // older template revision (checked only on an actual loss: the lookup is lazy).
  if (isVintageProven(rel, projectText)) return false;
  // v1.116.0 (U-20261122-011): name the ticket ids the delivery would lose — the
  // count alone ("2 → 0") is not attributable; the ids are.
  const lostIds = lostLocalPatchIds(projectText, afterText);
  const lostIdNote = lostIds.length > 0 ? `; lost ids: ${lostIds.join(", ")}` : "";
  if (dispositionAdopts(rel)) {
    // Deliver path (grant override): the evicted-lines listing rides the ADOPT
    // row (design §5.2b — a deliberate loss is attributable forever).
    const evSuffix = evictionSuffix(rel, policy, pass, projectText, afterText);
    recordDecision(
      rel,
      policy,
      pass,
      "ADOPT",
      `LOCAL-PATCH marker count ${loss.before} → ${loss.after} (${loss.lost} lost) overridden by explicit --disposition adopt-template (decision recorded); superseded by the template copy${lostIdNote}${evSuffix}`,
      priorBaselines[rel],
      undefined,
      "adopt-template",
    );
    console.log(
      `  ✅ DISPOSITION (adopt-template): ${rel} — ${loss.lost} LOCAL-PATCH marker(s) superseded by the template copy (decision recorded${lostIds.length > 0 ? `; lost ids: ${lostIds.join(", ")}` : ""})`,
    );
    return false;
  }
  recordDecision(rel, policy, pass, "MARKER_LOSS", markerLossDetail(loss, lostIds), priorBaselines[rel]);
  enrichPending(rel, { deliverable: afterText });
  console.log(
    `  ⏭️  MARKER_LOSS (SKIP): ${rel} — delivery would drop ${loss.lost} LOCAL-PATCH marker(s) (${loss.before} → ${loss.after}); project copy PRESERVED (non-zero exit at completion)`,
  );
  console.log(
    "      proceed with --disposition adopt-template[=glob] once the template carries the patch hunk, or port the content template-side per design §6",
  );
  return true;
}

/**
 * E3 equal-version restore decision (scripts / variant scripts; DEC-20261111-01 PR-B).
 * Project and template versions are equal but the bytes differ. Provenance decides:
 * baseline-untouched or vintage-proven -> DRIFT_RESTORED (INFO), restore; an unproven fork
 * -> CONFLICT (ERROR), skipped; an adopt grant -> ADOPT. Returns true when the template
 * copy should be delivered. Logs the verdict line; the caller performs the copy.
 */
function equalVersionRestore(
  rel: string,
  policy: string,
  pass: string,
  projFile: string,
  deliverable: string,
  version: string,
): boolean {
  const cls = classifyCandidate(rel, projFile, deliverable);
  if (!cls) return true;
  let projectText = "";
  try {
    projectText = readFileSync(projFile, "utf8");
  } catch {
    /* unreadable — treated as provenance none */
  }
  let provenance: FileProvenance = "none";
  if (cls.state === "UNTOUCHED") provenance = "baseline";
  else if (projectText !== "" && isVintageProven(rel, projectText)) provenance = "vintage";
  const granted = dispositionAdopts(rel);
  const outcome = resolveEqualVersionDisposition(cls, provenance, granted);
  // E2 first (PR-A behavior kept): a restore never drops LOCAL-PATCH markers — a marked
  // unproven fork reports the more specific MARKER_LOSS (UNTOUCHED / vintage bytes are exempt
  // inside the guard; an adopt grant overrides and is recorded).
  if (markerLossBlocks(rel, policy, pass, projFile, deliverable)) return false;
  if (!outcome.deliver) {
    recordDecision(rel, policy, pass, outcome.verdict, outcome.detail, priorBaselines[rel], outcome.severity);
    enrichPending(rel, { deliverable, projectVersion: version, templateVersion: version });
    console.log(
      `  ⏭️  CONFLICT DISPOSITION (SKIP): ${rel}  ${version}  — equal-version content drift with no provenance (project-evolved or unbaselined non-vintage); project copy PRESERVED (non-zero exit at completion)`,
    );
    console.log(
      "      bump the version template-side if the template content is intended, port the project content template-side, or re-run with --disposition adopt-template[=glob]",
    );
    return false;
  }
  // v1.116.0 (U-20261122-011): the grant arm (ADOPT over an unproven fork)
  // delivers over project-authored lines — name them. The provenance-proven
  // arms destroy no authored content and list nothing (AC-5).
  const evSuffix = outcome.verdict === "ADOPT" ? evictionSuffix(rel, policy, pass, projectText, deliverable) : "";
  // v1.125.0 (design docs/designs/2026-11-27-version-advance-lane-coverage-design.md
  // §4.1 row 3): baseline-proven equal-version drift IS a template advance — the
  // project file still equals its delivered baseline, so the un-bumped template
  // edit delivers. The verdict joins the S1 fleet vocabulary (SYNC_TEMPLATE_ADVANCE,
  // INFO) so all four lanes report the discipline miss identically; vintage-proven
  // keeps DRIFT_RESTORED (its attribution is historical-revision, not baseline).
  const baselineAdvance = provenance === "baseline" && outcome.verdict === "DRIFT_RESTORED";
  const verdict: DecisionVerdict = baselineAdvance ? "SYNC_TEMPLATE_ADVANCE" : outcome.verdict;
  const detail = baselineAdvance
    ? "equal-version content drift on a baseline-untouched file — the project copy still equals its delivered baseline (hash match), so the un-bumped template edit delivers verbatim; noteDelivered refreshes the manifest baseline row (the equal-version re-stamp)"
    : outcome.detail;
  recordDecision(
    rel,
    policy,
    pass,
    verdict,
    `${version} ${detail}${evSuffix}`,
    priorBaselines[rel],
    outcome.severity,
    outcome.verdict === "ADOPT" ? "adopt-template" : undefined,
  );
  if (provenance === "vintage") noteVintage(rel);
  console.log(
    outcome.verdict === "DRIFT_RESTORED"
      ? `  ♻️  DRIFT (restored, ${provenance}-proven) ${rel}  ${version} (equal-version content differs — no project-authored content lost)`
      : `  ✅ DISPOSITION (adopt-template): ${rel}  ${version} (equal-version drift — template copy delivered)`,
  );
  return true;
}

/** MARKER_LOSS guard for a DELETION (prune): removing a file or directory drops
 *  every LOCAL-PATCH marker it carries (after-text is empty). `abs` is the file
 *  or directory about to be removed; `rel` its project-relative path. Returns
 *  true when any file would lose markers (the deletion is then skipped). */
function deletionMarkerLossBlocks(rel: string, policy: string, pass: string, abs: string): boolean {
  let blocked = false;
  const visit = (relPath: string, absPath: string): void => {
    let isDir = false;
    try {
      isDir = statSync(absPath).isDirectory();
    } catch {
      return;
    }
    if (isDir) {
      let names: string[] = [];
      try {
        names = readdirSync(absPath);
      } catch {
        return;
      }
      for (const n of names) {
        if (n === ".git" || n === "node_modules") continue;
        visit(`${relPath}/${n}`, join(absPath, n));
      }
      return;
    }
    if (markerLossBlocks(relPath, policy, pass, absPath, "")) blocked = true;
  };
  visit(rel, abs);
  return blocked;
}

/** MARKER_LOSS guard for a whole template directory copied over a project directory
 *  (skills/<name>/): every template file overwrites its project counterpart, so
 *  every counterpart's marker count is checked, not just SKILL.md. Returns true
 *  when any file would lose markers (the whole-directory copy is then skipped). */
function dirMarkerLossBlocks(relBase: string, policy: string, pass: string, srcDir: string, dstDir: string): boolean {
  let blocked = false;
  const walk = (sub: string): void => {
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(join(srcDir, sub), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const rel2 = sub ? `${sub}/${e.name}` : e.name;
      if (e.isDirectory()) {
        walk(rel2);
        continue;
      }
      if (!e.isFile()) continue;
      if (!sub && e.name === "SKILL.md") continue; // already covered by evolvedDeliveryGuard
      let after: string;
      try {
        after = readFileSync(join(srcDir, rel2), "utf8");
      } catch {
        continue; // unreadable/binary — cannot carry a text marker
      }
      if (markerLossBlocks(`${relBase}/${rel2}`, policy, pass, join(dstDir, rel2), after)) blocked = true;
    }
  };
  walk("");
  return blocked;
}

/** The ERROR-severity decisions of this run (D3.1 — they force the non-zero exit). */
const errorDecisions = (): DeliveryDecision[] => decisions.filter((d) => d.severity === "ERROR");

/** Adopt-template grant for `rel` (D2). Reads the disposition flag through a
 *  locally annotated binding — tsc's control-flow analysis keeps the
 *  initializer's {mode:'default'} narrowing on the module-level let across the
 *  parser's callback mutation, so a direct `.mode` comparison mis-narrows. */
function dispositionAdopts(rel: string): boolean {
  const flag: DispositionFlag = disposition;
  return flag.mode === "adopt-template" && flag.matches(rel);
}

/** True when a --tombstone grant covers `rel` (D3, U-20261028-001). */
function tombstoneGranted(rel: string): boolean {
  return tombstoneGrants.some((g) => g.re.test(rel));
}

/**
 * D2/D3 tombstone guard for an absent-copy delivery (tombstone-ownership
 * design §4, spec 2026-10-28-delivery-tombstone-ownership). Consult BEFORE the
 * copy in every absent-copy delivery branch. Returns true when delivery must
 * be SKIPPED (a decision is recorded and the skip logged); false when the copy
 * proceeds. Firing is keyed on the prior delivery manifest only:
 *  - recorded tombstone   → TOMBSTONED_SKIP (INFO): deletion intent was
 *    confirmed in an earlier run; the path stays absent;
 *  - delivered baseline without a tombstone → TOMBSTONED (ERROR): first
 *    observation — delivery REFUSED, the run exits non-zero; resolved by
 *    `--tombstone <glob>` (apply mode; the entry is recorded THIS run and the
 *    skip is honored immediately) or by restoring the project copy.
 * The predicate never reads the disposition flag — per D3b
 * `--disposition adopt-template` cannot override a tombstone; taking template
 * content back onto a tombstoned path requires `--clear-tombstone`.
 */
function tombstoneSkip(rel: string, policy: string, pass: string): boolean {
  if (existsSync(join(projectDir, rel))) return false; // present — not an absent-copy delivery
  const outcome = tombstoneGuard(rel, priorManifest, true);
  if (!outcome.fires || !outcome.verdict || !outcome.severity) return false;
  if (outcome.verdict === "TOMBSTONED" && tombstoneGranted(rel)) {
    for (const grant of tombstoneGrants) if (grant.re.test(rel)) matchedTombstoneGrants.add(grant.source);
    if (dryRun) {
      // T-20261125-003: preview the apply outcome without recording the entry.
      recordDecision(
        rel,
        policy,
        pass,
        "TOMBSTONED_SKIP",
        `dry-run preview — --tombstone would record this deletion intent (reason: ${tombstoneReason}) and skip the delivery; no entry is written by a dry-run`,
        priorBaselines[rel],
      );
      console.log(
        `  🪦 TOMBSTONE (would be recorded): ${rel} — grant matched; the apply run with --tombstone records the entry and skips this delivery (dry-run writes nothing)`,
      );
      return true;
    }
    newlyTombstoned.set(rel, tombstoneReason);
    recordDecision(
      rel,
      policy,
      pass,
      "TOMBSTONED_SKIP",
      `tombstone recorded via --tombstone (reason: ${tombstoneReason}) — deletion honored from this run on`,
      priorBaselines[rel],
    );
    console.log(
      `  🪦 TOMBSTONE (recorded): ${rel} — deletion intent confirmed; delivery skipped (entry persists in the manifest)`,
    );
    return true;
  }
  recordDecision(
    rel,
    policy,
    pass,
    outcome.verdict,
    outcome.detail,
    outcome.verdict === "TOMBSTONED" ? priorBaselines[rel] : undefined,
  );
  if (outcome.verdict === "TOMBSTONED") {
    console.log(
      `  ⏭️  TOMBSTONE (SKIP): ${rel} — project deleted a previously delivered file; delivery refused (severity ERROR)`,
    );
    console.log(`      confirm with --tombstone ${rel}, or restore the project copy and re-run`);
  } else {
    console.log(`  🪦 TOMBSTONE (SKIP): ${rel} — tombstoned deletion honored; delivery skipped`);
  }
  return true;
}

/**
 * The tombstone entry hash for a newly recorded entry (D1: the last delivered
 * baseline, baselineKeyFor form). Falls back to today's template deliverable's
 * key when the path was never baseline-tracked; '' when neither exists (an
 * entry with no provenance never fires TOMBSTONED_SKIP's detail richer form —
 * the entry still honors the deletion).
 */
function tombstoneEntryHash(rel: string): string {
  const priorHash = priorBaselines[rel]?.hash;
  if (priorHash) return priorHash;
  const tplAbs = existsSync(join(templatesDir, rel)) ? join(templatesDir, rel) : join(commonDir, rel);
  if (existsSync(tplAbs)) {
    try {
      return baselineKeyFor(rel, readFileSync(tplAbs, "utf8"));
    } catch {
      /* unreadable */
    }
  }
  return "";
}

// ── T-20261002-015: LOCAL-PATCH report ────────────────────────────────────────
// Scanned BEFORE any delivery write: the whole point is to surface local patches
// this upgrade is about to overwrite (after the pass they are already gone).
const localPatchFindings = scanLocalPatches(projectDir);
if (localPatchFindings.length > 0) {
  console.log("\n--- LOCAL-PATCH report (upstream-request markers in this project) ---");
  console.log(`  ⚠️  ${localPatchFindings.length} LOCAL-PATCH marker(s) found:`);
  // E2 (DEC-20261111-01 D4): per-file protection status. `granted` — an adopt grant
  // covers the file (its markers may be superseded); `no delivery` — the template
  // carries no counterpart, so no pass overwrites it; `protected` — the MARKER_LOSS
  // guard and the A1 CONFLICT skip keep it unless an adopt grant is given.
  const protectionOf = (file: string): string =>
    dispositionAdopts(file) ? "granted" : resolveTemplate(file) ? "protected" : "no delivery";
  for (const f of localPatchFindings.slice(0, 40))
    console.log(`    ${f.file} — ticket ${f.id}  [${protectionOf(f.file)}]`);
  if (localPatchFindings.length > 40) console.log(`    …and ${localPatchFindings.length - 40} more`);
  console.log("  Marked files are protected: a delivery that would lower a file's LOCAL-PATCH marker");
  console.log("  count is skipped (MARKER_LOSS). Confirm the template carries the patch hunk BEFORE");
  console.log("  granting --disposition adopt-template for a marked file.");

  // U-006a (design 2026-12-09-delivery-truthfulness-local-patch-and-manifest-
  // coverage-design §A): block-level coverage. A per-file marker count says
  // nothing about how much intentional divergence is registered — one marker
  // "covers" a file with many evolved blocks. Report each marker-carrying file's
  // MARKED/EVOLVED block and line coverage. Report-only: under-coverage records
  // a WARN row (never blocks — only ERROR does); TEMPLATE_AHEAD blocks are named
  // separately and never counted against marker compliance.
  const markerCounts = new Map<string, number>();
  for (const f of localPatchFindings) markerCounts.set(f.file, (markerCounts.get(f.file) ?? 0) + 1);
  const coverageRows: string[] = [];
  for (const [file, markerCount] of [...markerCounts.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const tplPath = resolveTemplate(file);
    const projPath = join(projectDir, file);
    if (!tplPath || !existsSync(projPath)) continue;
    const coverage = measureLocalPatchCoverage(readFileSync(projPath, "utf8"), readFileSync(tplPath, "utf8"), file);
    const line =
      `    ${file} — ${markerCount} marker(s) cover ${coverage.markedBlocks}/${coverage.evolvedBlocks} evolved block(s) ` +
      `(${coverage.markedLines}/${coverage.evolvedLines} line(s)); ${coverage.unregisteredBlocks} block(s)/` +
      `${coverage.unregisteredLines} line(s) unregistered; ${coverage.templateAheadBlocks} template-ahead block(s) reported separately`;
    coverageRows.push(line);
    if (coverage.unregisteredBlocks > 0) {
      recordDecision(
        file,
        "LOCAL_PATCH",
        "LOCAL_PATCH_COVERAGE",
        "LOCAL_PATCH_COVERAGE",
        `${coverage.unregisteredBlocks} of ${coverage.evolvedBlocks} project-authored block(s) ` +
          `(${coverage.unregisteredLines} of ${coverage.evolvedLines} line(s)) carry no LOCAL-PATCH marker — ` +
          `register each intentional divergence with LOCAL-PATCH(upstream-request: <id|pending>) or port it template-side ` +
          `(sync-overwrite-policy §6); report-only, never blocks`,
        undefined,
        "WARN",
      );
    }
  }
  if (coverageRows.length > 0) {
    console.log("  Block-level marker coverage:");
    for (const row of coverageRows) console.log(row);
  }
  console.log("");
}

let lockedChanged = 0,
  mergeChanged = 0,
  preserveListed = 0,
  syncChanged = 0;
let treeChanged = 0;
let w2HarvestLines = 0; // v1.42.0 — variant-only lines found inside W2-removed sections

/**
 * .gitattributes is shared boilerplate but routinely carries project-specific attribute
 * lines (GitLFS trackers, custom merge drivers, project-added eol pins — and the
 * scaffold-time `docs/context.md merge=ours` rule, which the template itself does not
 * ship) — a plain LOCKED overwrite silently deletes those, and LFS-tracked files then
 * round-trip as pointer blobs. Same lesson as mergeGitleaksToml (v1.10.0): preserve any
 * project-only non-comment attribute lines by appending them into the template content
 * before writing, rather than dropping them.
 */
function mergeGitattributes(dest: string, src: string): void {
  if (!existsSync(dest)) {
    if (!dryRun) {
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(src, dest);
    }
    console.log(`  ${dryTag}WROTE: .gitattributes (new)`);
    return;
  }
  const destContent = readFileSync(dest, "utf8");
  const srcContent = readFileSync(src, "utf8");
  const srcLines = new Set(
    srcContent
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean),
  );
  const projectOnly = destContent
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#") && !srcLines.has(l));
  if (projectOnly.length === 0) {
    diffSummary(dest, src);
    if (!dryRun) copyFileSync(src, dest);
    console.log(`  ${dryTag}WROTE: .gitattributes`);
    return;
  }
  const merged =
    srcContent.trimEnd() +
    "\n\n" +
    "# Preserved from this project's prior .gitattributes (not in the current template):\n" +
    projectOnly.join("\n") +
    "\n";
  diffSummary(dest, src);
  if (!dryRun) writeFileSync(dest, merged, "utf8");
  console.log(
    `  ⚠️  Preserved ${projectOnly.length} project-specific attribute line${projectOnly.length === 1 ? "" : "s"} that the template overwrite would have dropped`,
  );
  console.log(`  ${dryTag}WROTE: .gitattributes`);
}

// ── External-dependency install_dirs (v1.91.0, design D4) ─────────────────────
// Best-effort parse (extractInstallDirsLoose — must work even on a legacy/
// interim manifest shape like co-work's pre-machinery instance, which used
// install_path); strict validation is the EXTERNAL DEPS pass's job. Consumed by
// the TEMPLATE TREE SYNC / VARIANT ASSET DIRS hard-skips: no template file may
// deliver into an external clone's directory (external code never flows
// template → project, D4).
const externalInstallDirs: string[] = (() => {
  const p = join(projectDir, "external-deps.json");
  if (!existsSync(p)) return [];
  return extractInstallDirsLoose(readFileSync(p, "utf8"));
})();

/**
 * EXTERNAL DEPS pass (v1.91.0, design 2026-11-07-external-deps-machinery D3).
 * Runs in the main flow (after TEMPLATE TREE SYNC /
 * IDENTITY SEED) and standalone under --external-deps-only. Structure:
 *   1. Seed delivery — project manifest absent → copy the effective template
 *      seed (variant > common) add-if-missing.
 *   2. Parse + strict validation; a legacy/interim shape is RECONCILED into the
 *      generic schema (D1/D8): template seed entries authoritative, per-id
 *      operative pin/commit preserved, non-schema fields dropped with a WARN
 *      decision row.
 *   2b. Schema v1 → v2 migration (standard §5.6): contract fields from the
 *      seed, project pin/commit preserved, unattested ids kept and WARNed.
 *   2c. SEED-ID ADOPTION (v1.110.0, design 2026-11-17-root-machinery-batch §3):
 *      a VALID manifest missing template-seed ids gains them add-if-missing,
 *      verbatim, via the pure adoptSeedEntries core — one UPDATE decision row
 *      per adopted id; existing project entries are never touched. Runs BEFORE
 *      gitignore coverage so adopted install_dirs are covered on arrival (D5).
 *   3. install_dir .gitignore coverage validation with auto-append (D5).
 *   4. Per dependency (D3): git ls-remote upstream tag check (semver-aware) →
 *      current short-circuits to a hold no-op (with a pin-drift tripwire
 *      report); a newer tag runs compatibility_test from the project root —
 *      pass moves the pin (manifest rewrite + install_dir re-fetch), fail holds
 *      + WARN. Dry-run reports what it WOULD do without writing (the
 *      ls-remote itself is read-only). Every dependency yields a decision row.
 */
interface ExternalDepsPassCtx {
  projectDir: string;
  commonDir: string;
  templatesDir: string;
  dryRun: boolean;
  record: (
    path: string,
    policy: string,
    pass: string,
    verdict: string,
    detail: string,
    severity?: "INFO" | "WARN" | "ERROR",
  ) => void;
}

function runExternalDepsPass(ctx: ExternalDepsPassCtx): { changed: number; failures: number } {
  const { projectDir, commonDir, templatesDir, dryRun, record } = ctx;
  const dryTag = dryRun ? "[DRY RUN] " : "";
  console.log(
    "--- EXTERNAL DEPS: pinned external-dependency manifest (design 2026-11-07-external-deps-machinery, D3) ---",
  );
  let changed = 0;
  let failures = 0;
  const MANIFEST_REL = "external-deps.json";
  const manifestPath = join(projectDir, MANIFEST_REL);
  const variantSeed = join(templatesDir, MANIFEST_REL);
  const commonSeed = join(commonDir, MANIFEST_REL);
  const seedPath = existsSync(variantSeed) ? variantSeed : existsSync(commonSeed) ? commonSeed : "";

  // 1. Seed delivery (add-if-missing) — D1 placement table: existing projects
  //    receive the manifest convention via this pass.
  if (!existsSync(manifestPath)) {
    if (!seedPath) {
      console.log("  (no external-deps.json on the project or template side — pass vacuous)");
      return { changed, failures };
    }
    console.log(`  NEW    ${MANIFEST_REL}  (template seed delivered)`);
    if (!dryRun) copyFileSync(seedPath, manifestPath);
    record(MANIFEST_REL, "PROJECT_STATE", "EXTERNAL DEPS", "NEW", "template seed delivered (project copy absent)");
    console.log(`  ${dryTag}COPIED: ${MANIFEST_REL}`);
    changed++;
  }

  // 2. Parse; reconcile a legacy/interim shape (D8 — the co-work interim
  //    instance was reconciled by the first real upgrade run, 2026-11-07).
  let manifest: ExternalDepsManifest | null = null;
  // Effective manifest text: under --dry-run the seed delivery above did not
  // copy, so the would-be delivered seed stands in for the absent project file.
  const manifestRaw = existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : readFileSync(seedPath, "utf8");
  try {
    manifest = parseExternalDepsManifest(manifestRaw, MANIFEST_REL);
  } catch (err) {
    const reason = (err as Error).message;
    let seedManifest: ExternalDepsManifest | null = null;
    if (seedPath) {
      try {
        seedManifest = parseExternalDepsManifest(readFileSync(seedPath, "utf8"), "template seed");
      } catch {
        seedManifest = null;
      }
    }
    if (!seedManifest) {
      console.log(
        `  ⚠️  SKIP   ${MANIFEST_REL}  (not a valid external-deps manifest${seedPath ? " and the template seed is also invalid" : " and no template seed exists to reconcile from"}: ${reason})`,
      );
      record(
        MANIFEST_REL,
        "PROJECT_STATE",
        "EXTERNAL DEPS",
        "SKIP",
        `invalid manifest, reconciliation unavailable: ${reason}`,
        "WARN",
      );
      failures++;
      return { changed, failures };
    }
    // v1.93.0 (external-deps standard §5.6 / Addendum A.3): the reconcile core
    // lives in helpers/external-deps-reconcile.ts — seed entries authoritative
    // per id with the project's operative pin/commit preserved, project-only
    // entries PRESERVED (never silently dropped), schema_version taken from the
    // schema the reconciled document conforms to (never a literal), and a
    // project file that is not valid JSON is never overwritten.
    const rec = reconcileExternalDepsManifest(manifestRaw, seedManifest);
    if (!rec.ok) {
      console.log(`  ⚠️  SKIP   ${MANIFEST_REL}  (${rec.error})`);
      record(
        MANIFEST_REL,
        "PROJECT_STATE",
        "EXTERNAL DEPS",
        "SKIP",
        `invalid manifest not overwritten: ${rec.error}`,
        "WARN",
      );
      failures++;
      return { changed, failures };
    }
    const droppedNote =
      rec.droppedLegacyKeys.length > 0
        ? `; non-schema fields not promoted (dropped): ${rec.droppedLegacyKeys.join(", ")}`
        : "";
    const keptNote =
      rec.preservedProjectOnly.length > 0
        ? `; project-only entr${rec.preservedProjectOnly.length === 1 ? "y" : "ies"} preserved: ${rec.preservedProjectOnly.join(", ")}`
        : "";
    const invalidNote =
      rec.invalidProjectOnly.length > 0
        ? `; project-only entr${rec.invalidProjectOnly.length === 1 ? "y" : "ies"} kept VERBATIM but invalid (excluded from this pass — manual fix required): ${rec.invalidProjectOnly.map((e) => `${e.id} (${e.reason})`).join("; ")}`
        : "";
    console.log(
      `  RECONCILE ${MANIFEST_REL}  (legacy/interim manifest reconciled with the template seed — operative pin/commit preserved per id${keptNote}${invalidNote}${droppedNote})`,
    );
    if (!dryRun) writeFileSync(manifestPath, `${JSON.stringify(rec.document, null, 2)}\n`, "utf8");
    record(
      MANIFEST_REL,
      "PROJECT_STATE",
      "EXTERNAL DEPS",
      "MERGE",
      `interim/legacy manifest reconciled into the generic schema (design D1/D8, standard §5.6) — template seed authoritative per id, operative pin/commit preserved, schema_version ${rec.document.schema_version}${keptNote}${invalidNote}${droppedNote}`,
      "WARN",
    );
    for (const bad of rec.invalidProjectOnly) {
      record(
        MANIFEST_REL,
        "PROJECT_STATE",
        "EXTERNAL DEPS",
        "SKIP",
        `project-only entry ${bad.id} preserved verbatim but invalid — excluded from the pass: ${bad.reason}`,
        "WARN",
      );
    }
    console.log(`  ${dryTag}WROTE: ${MANIFEST_REL}`);
    changed++;
    manifest = rec.manifest;
  }

  // 2b. v1.94.0 — schema v1 → v2 migration (external-deps standard §5.6). For
  //     an id in the template seed the v2 contract fields (license, usage,
  //     adapter, excluded_components, license_decision) come from the seed and
  //     the project's own fields (pin/commit included) are kept; an id NOT in
  //     the seed keeps its entry with NO license — an attestation is never
  //     invented, so `verify` FAILs until a human declares it. One decision row
  //     per entry. The migrated document is always written as schema v2.
  //     v1.110.0: the migrated document is kept in `migratedDocument` so channel
  //     2c below adopts into the POST-migration text even under --dry-run
  //     (where nothing was written to disk).
  let migratedDocument: Record<string, unknown> | null = null;
  if (manifest && manifest.schema_version === 1) {
    let seedForMigration: ExternalDepsManifest = { schema_version: 2, dependencies: [] };
    if (seedPath) {
      try {
        seedForMigration = parseExternalDepsManifest(readFileSync(seedPath, "utf8"), "template seed");
      } catch {
        /* invalid seed — migrate without attestations */
      }
    }
    const currentRaw = existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : manifestRaw;
    const mig = migrateManifestV1ToV2(currentRaw, seedForMigration);
    migratedDocument = mig.document;
    console.log(
      `  MIGRATE ${MANIFEST_REL}  schema v1 → v2 (standard §5.6)${mig.migrated.length ? ` — contract fields from the seed for: ${mig.migrated.join(", ")}` : ""}${mig.unattested.length ? ` — NOT attested (no seed entry; declare license/usage/adapter by hand): ${mig.unattested.join(", ")}` : ""}`,
    );
    if (!dryRun) writeFileSync(manifestPath, `${JSON.stringify(mig.document, null, 2)}\n`, "utf8");
    if (mig.migrated.length === 0 && mig.unattested.length === 0) {
      record(
        MANIFEST_REL,
        "PROJECT_STATE",
        "EXTERNAL DEPS",
        "UPDATE",
        "schema v1 → v2 (empty manifest — schema_version bump only; standard §5.6)",
      );
    }
    for (const id of mig.migrated) {
      record(
        MANIFEST_REL,
        "PROJECT_STATE",
        "EXTERNAL DEPS",
        "UPDATE",
        `dep ${id}: schema v1 → v2 — license/usage/adapter/excluded_components/license_decision taken from the template seed; project pin/commit preserved (standard §5.6)`,
      );
    }
    for (const id of mig.unattested) {
      record(
        MANIFEST_REL,
        "PROJECT_STATE",
        "EXTERNAL DEPS",
        "SKIP",
        `dep ${id}: schema v1 → v2 — no template seed entry, license NOT declared (never invented); \`bun scripts/external-deps.ts verify\` fails until a human adds license/usage/adapter (standard §5.6)`,
        "WARN",
      );
    }
    console.log(`  ${dryTag}WROTE: ${MANIFEST_REL}`);
    changed++;
    const split = splitValidEntries(mig.document["dependencies"] as unknown[], 2);
    manifest = { schema_version: 2, dependencies: split.valid };
  }

  // 2c. v1.110.0 — SEED-ID ADOPTION (design 2026-11-17-root-machinery-batch §3,
  //     T-20261117-001). Fires when the manifest parsed successfully (post-
  //     migration, `manifest !== null`) and a valid seed exists: a valid
  //     manifest missing template-seed ids gains them add-if-missing, verbatim,
  //     via the pure adoptSeedEntries core (helpers/external-deps-reconcile.ts
  //     v1.2.0). One UPDATE decision row per adopted id; zero adoptions → no
  //     row, no write (the fleet majority stays byte-identical). Ordered BEFORE
  //     the D5 gitignore coverage (3) so adopted install_dirs are covered on
  //     arrival. NO CLI reconcile subcommand exists for this (owner default
  //     O-5) — the upgrade pass is the only adoption vehicle.
  if (manifest && seedPath) {
    let seedForAdoption: ExternalDepsManifest | null = null;
    try {
      seedForAdoption = parseExternalDepsManifest(readFileSync(seedPath, "utf8"), "template seed");
    } catch {
      seedForAdoption = null; // invalid seed — 2c does not fire (R-C3: adoption cannot write an invalid entry)
    }
    if (seedForAdoption) {
      // Effective current text: after a 2b migration the post-migration
      // document is the base to adopt into (under --dry-run nothing was
      // written, so the disk file would still be the v1 original); otherwise
      // the on-disk file, or the dry-run stand-in used for parsing.
      const currentRaw = migratedDocument
        ? JSON.stringify(migratedDocument, null, 2)
        : existsSync(manifestPath)
          ? readFileSync(manifestPath, "utf8")
          : manifestRaw;
      const adopt = adoptSeedEntries(currentRaw, seedForAdoption);
      if (!adopt.ok) {
        console.log(`  ⚠️  SKIP   ${MANIFEST_REL}  (seed-id adoption unavailable: ${adopt.error})`);
        record(
          MANIFEST_REL,
          "PROJECT_STATE",
          "EXTERNAL DEPS",
          "SKIP",
          `seed-id adoption unavailable — manifest does not strictly revalidate: ${adopt.error}`,
          "WARN",
        );
      } else if (adopt.adopted.length > 0) {
        console.log(
          `  ADOPT   ${MANIFEST_REL}  (seed-id adoption, add-if-missing per id, seed entry verbatim: ${adopt.adopted.join(", ")})`,
        );
        if (!dryRun) writeFileSync(manifestPath, `${JSON.stringify(adopt.document, null, 2)}\n`, "utf8");
        console.log(`  ${dryTag}WROTE: ${MANIFEST_REL}`);
        for (const id of adopt.adopted) {
          record(
            MANIFEST_REL,
            "PROJECT_STATE",
            "EXTERNAL DEPS",
            "UPDATE",
            `seed-id adoption: dep \`${id}\` adopted from the template seed verbatim (no project entry existed)`,
          );
        }
        changed++;
        manifest = { schema_version: 2, dependencies: adopt.document.dependencies as ExternalDepEntry[] };
      }
    }
  }

  // 3. install_dir + external-config .gitignore coverage (D5, generalized by
  //    v1.129.0 / T-20261129-001 to declared config paths — design
  //    docs/designs/2026-11-28-external-llm-config-design.md D2) — an external
  //    clone committed into the project defeats the entire distribution model,
  //    and a committed config file would leak the secret it carries.
  const gi = ensureGitignoreCoverage(
    projectDir,
    manifest!.dependencies.filter(isGitDep).map((d) => d.install_dir),
    { dryRun, configPaths: manifest!.dependencies.filter((d) => d.config).map((d) => d.config!.path) },
  );
  if (gi.appended.length > 0) {
    console.log(`  GITIGNORE  appended coverage for: ${gi.appended.join(", ")}${dryRun ? "  (would append)" : ""}`);
    record(
      MANIFEST_REL,
      "PROJECT_STATE",
      "EXTERNAL DEPS",
      "UPDATE",
      `.gitignore coverage appended for install_dir(s)${manifest!.dependencies.some((d) => d.config) ? " / config path(s)" : ""}: ${gi.appended.join(", ")} (D5/D2 — an external clone and a declared config file must never be committed)`,
      "WARN",
    );
    changed++;
  }

  // 4. Per-dependency upstream check → compat test → pin move / hold (D3) —
  //    with pin-divergence symmetry (v1.111.0, T-20261118-005 — design
  //    docs/designs/2026-11-18-pin-divergence-symmetry-design.md §5):
  //    Arm 2 — seed-target adoption: the compat-test target is the max-rule
  //    selection (resolveSeedTarget); when the upstream arm has no target, a
  //    strictly-newer semver seed pin becomes the target and compatibility_test
  //    runs from the PROJECT root (no gate bypass — the project adapter
  //    environment differs from the template gate). Pass moves pin+commit
  //    (ADOPT + changed++), fail holds + WARN + failures++ — symmetric with the
  //    upstream arm. Arm 1 — SEED_LAG reporting: classifySeedDivergence runs on
  //    the dep's FINAL pin state (after every move/hold verdict path) and emits
  //    report-only rows (never writes, never moves a seed, never increments
  //    changed/failures).
  const seedForPins: ExternalDepsManifest | null = (() => {
    if (!seedPath) return null;
    try {
      return parseExternalDepsManifest(readFileSync(seedPath, "utf8"), "template seed");
    } catch {
      return null; // invalid seed → treated as absent (the channel-2c precedent)
    }
  })();
  const seedDepsById = new Map<string, ExternalDepEntry>((seedForPins?.dependencies ?? []).map((d) => [d.id, d]));
  // Row-text framing (design §5.5): the seed path in its workspace-relative
  // form — the session reading the row is workspace-side.
  const seedFile = seedPath ? relative(workspaceRoot, seedPath).replace(/\\/g, "/") : "";
  const heldState = (dep: GitExternalDepEntry): { pin: string; commit?: string } => ({
    pin: dep.pin,
    commit: dep.commit,
  });
  // Manifest rewrite after a successful pin-move fetch (shared by both arms —
  // mechanics identical; a rewrite failure leaves the clone refreshed at the
  // target while the manifest holds, i.e. manual fix required).
  const rewriteManifestPin = (
    dep: GitExternalDepEntry,
    target: string,
    commit?: string,
    checksum?: string,
  ): boolean => {
    try {
      const doc = JSON.parse(readFileSync(manifestPath, "utf8")) as { dependencies?: Array<Record<string, unknown>> };
      const row = doc.dependencies?.find((d) => d["id"] === dep.id);
      if (row) {
        row["pin"] = target;
        if (commit) row["commit"] = commit;
        if (checksum) row["checksum"] = checksum;
        writeFileSync(manifestPath, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
      }
      return true;
    } catch (err) {
      console.log(
        `  ⚠️  ${dep.id}: manifest rewrite failed (${(err as Error).message}) — clone refreshed to ${target}; fix the manifest manually`,
      );
      record(
        MANIFEST_REL,
        "PROJECT_STATE",
        "EXTERNAL DEPS",
        "SKIP",
        `dep ${dep.id}: manifest rewrite failed after the pin-move fetch (${(err as Error).message}) — manual fix required`,
        "WARN",
      );
      failures++;
      return false;
    }
  };
  for (const dep of manifest!.dependencies) {
    if (isImageDep(dep)) {
      const gate = preInstallGate(dep);
      if (!gate.ok) {
        console.log(`  ⚠️  ${dep.id}: pre-install gate FAILED — ${gate.reasons.join("; ")}; image pin ${dep.pin} held`);
        record(
          MANIFEST_REL,
          "PROJECT_STATE",
          "EXTERNAL DEPS",
          "SKIP",
          `dep ${dep.id}: pre-install gate failed (license policy) — ${gate.reasons.join("; ")}; image pin ${dep.pin} held`,
          "WARN",
        );
        failures++;
        continue;
      }
      const cfgGateImage = evaluateConfigRequirement(dep, projectDir);
      if (cfgGateImage && cfgGateImage.severity === "fail") {
        console.log(`  ⚠️  ${cfgGateImage.message} — image pin ${dep.pin} HELD (V11)`);
        record(
          MANIFEST_REL,
          "PROJECT_STATE",
          "EXTERNAL DEPS",
          "SKIP",
          `dep ${dep.id}: required external config failed the V11 presence gate — ${cfgGateImage.message}; image pin ${dep.pin} held`,
          "WARN",
        );
        failures++;
        continue;
      }
      if (cfgGateImage) console.log(`  INFO   ${cfgGateImage.message}`);
      console.log(
        `  INFO   ${dep.id}: image dependency ${dep.image}:${dep.pin} — pin moves are manual (bun scripts/external-deps.ts install --id ${dep.id}); image tag discovery is out of scope, no clone to refresh`,
      );
      record(
        MANIFEST_REL,
        "PROJECT_STATE",
        "EXTERNAL DEPS",
        "SKIP",
        `dep ${dep.id}: image dependency ${dep.image}:${dep.pin} — pin moves are manual (external-deps install); no upstream tag discovery for images`,
      );
      continue;
    }
    // v1.94.0 — E5 (external-deps standard §5.4): license gate + R3 install-dir
    // convention BEFORE any fetch or pin move. A gated entry is never moved.
    const gate = preInstallGate(dep);
    if (!gate.ok) {
      console.log(
        `  ⚠️  ${dep.id}: pre-install gate FAILED — ${gate.reasons.join("; ")}; no upstream check, no pin move`,
      );
      record(
        MANIFEST_REL,
        "PROJECT_STATE",
        "EXTERNAL DEPS",
        "SKIP",
        `dep ${dep.id}: pre-install gate failed (license policy / install-dir convention) — ${gate.reasons.join("; ")}; pin ${dep.pin} held, nothing fetched`,
        "WARN",
      );
      failures++;
      continue;
    }
    const licVerdict = evaluateLicensePolicy(dep);
    if (licVerdict.severity === "warn") {
      console.log(`  ⚠️  ${licVerdict.message}`);
      record(MANIFEST_REL, "PROJECT_STATE", "EXTERNAL DEPS", "SKIP", `dep ${dep.id}: ${licVerdict.message}`, "WARN");
    }
    // v1.129.0 — V11 external-config presence gate (T-20261129-001, design
    // docs/designs/2026-11-28-external-llm-config-design.md D6): a dep
    // declaring config.mode "required" must have its config file present,
    // parseable and complete BEFORE the upstream check, the compatibility
    // test, or any pin move — an honest gate cannot bless a pin whose
    // declared runtime config is absent. FAIL → dep fails, pin HELD, the
    // selftest is NOT run. optional-degrade → one INFO line, proceed.
    // File-based, so the verdict is identical in the operator session and in
    // the 03:00 batch. Dormant for the current fleet (no dep declares config).
    const cfgGate = evaluateConfigRequirement(dep, projectDir);
    if (cfgGate && cfgGate.severity === "fail") {
      console.log(`  ⚠️  ${cfgGate.message} — pin ${dep.pin} HELD, compatibility test not run (V11)`);
      record(
        MANIFEST_REL,
        "PROJECT_STATE",
        "EXTERNAL DEPS",
        "SKIP",
        `dep ${dep.id}: required external config failed the V11 presence gate — ${cfgGate.message}; pin ${dep.pin} held, compatibility_test not run (T-20261129-001)`,
        "WARN",
      );
      failures++;
      continue;
    }
    if (cfgGate) console.log(`  INFO   ${cfgGate.message}`);
    const upstream = checkUpstreamTags(dep);
    const seedDep = seedDepsById.get(dep.id);
    const seedRes = resolveSeedTarget(dep, seedDep, upstream);
    // The dep's final operative pin state for this run — Arm 1 consumes it
    // after the move/hold arms below (design §5.1: post-move lag must not
    // vanish, the T-20261117-012 lesson).
    let finalState = heldState(dep);
    if (seedRes.target && seedRes.source === "seed") {
      // ── Arm 2: seed-target adoption (compat-gated, project-root execution) ──
      const target = seedRes.target;
      if (dryRun) {
        const upstreamNote = upstream.ok ? "" : `, upstream check failed: ${upstream.error}`;
        console.log(
          `  UPDATE ${dep.id}: seed pin ${target} is newer than the project pin ${dep.pin} (seed target${upstreamNote}) — compatibility_test would run from the project root (${dep.compatibility_test ?? "<none declared>"}); pin would move to ${target} on pass, hold + WARN on fail`,
        );
        record(
          MANIFEST_REL,
          "PROJECT_STATE",
          "EXTERNAL DEPS",
          "UPDATE",
          `dep ${dep.id}: seed pin ${target} is newer than the project pin ${dep.pin} (seed target${upstreamNote}) — compatibility_test would run from the project root; pin would move to ${target} on pass, hold + WARN on fail`,
        );
      } else {
        const compat = runCompatibilityTest({ ...dep, pin: target }, projectDir);
        if (!compat.ok) {
          console.log(
            `  ⚠️  ${dep.id}: compatibility test ${compat.ran ? `FAILED (${compat.error})` : `did not run (${compat.error})`} against the seed pin ${target} — pin ${dep.pin} HELD, no changes`,
          );
          record(
            MANIFEST_REL,
            "PROJECT_STATE",
            "EXTERNAL DEPS",
            "SKIP",
            `dep ${dep.id}: seed pin ${target} REJECTED — compatibility_test ${compat.ran ? `failed (${compat.error})` : `did not run (${compat.error})`}; pin ${dep.pin} held`,
            "WARN",
          );
          failures++;
        } else {
          const anchors = seedPinAnchors(dep, seedDep, target);
          const refreshed = installDependency({ ...dep, pin: target, ...anchors }, projectDir);
          if (refreshed.status === "failed") {
            console.log(`  ⚠️  ${dep.id}: seed-pin fetch to ${target} failed — ${refreshed.error}; pin ${dep.pin} HELD`);
            record(
              MANIFEST_REL,
              "PROJECT_STATE",
              "EXTERNAL DEPS",
              "SKIP",
              `dep ${dep.id}: seed pin ${target} REJECTED — pin-move fetch failed (${refreshed.error}); pin ${dep.pin} held`,
              "WARN",
            );
            failures++;
          } else if (rewriteManifestPin(dep, target, refreshed.commit ?? anchors.commit, anchors.checksum)) {
            console.log(
              `  ✅ ${dep.id}: compatibility test passed — pin ${dep.pin} → ${target} (seed target; commit ${refreshed.commit?.slice(0, 12) ?? "?"})`,
            );
            record(
              MANIFEST_REL,
              "PROJECT_STATE",
              "EXTERNAL DEPS",
              "ADOPT",
              `dep ${dep.id}: compatibility_test passed — pin ${dep.pin} → ${target} (seed target; commit ${refreshed.commit ?? "unknown"} recorded)`,
            );
            changed++;
            finalState = { pin: target, commit: refreshed.commit ?? dep.commit };
          }
        }
      }
    } else if (!upstream.ok) {
      console.log(`  ⚠️  ${dep.id}: upstream tag check FAILED — ${upstream.error}; pin ${dep.pin} held`);
      record(
        MANIFEST_REL,
        "PROJECT_STATE",
        "EXTERNAL DEPS",
        "SKIP",
        `dep ${dep.id}: upstream check failed (${upstream.error}) — pin ${dep.pin} held`,
        "WARN",
      );
      failures++;
    } else if (!upstream.newer) {
      const drift = checkPinDrift(dep, projectDir);
      const driftNote =
        drift.checked && drift.drifted
          ? `; PIN DRIFT: clone HEAD ${drift.resolved?.slice(0, 12) ?? "?"} != recorded ${dep.commit?.slice(0, 12) ?? "?"} (the pin tag remains the contract)`
          : "";
      console.log(
        `  OK     ${dep.id}: pin ${dep.pin} is current (upstream tags: ${upstream.tags.length}) — hold, no-op${driftNote}`,
      );
      record(
        MANIFEST_REL,
        "PROJECT_STATE",
        "EXTERNAL DEPS",
        "SKIP",
        `dep ${dep.id}: upstream check — pin ${dep.pin} is current (latest of ${upstream.tags.length} upstream tags) — hold, no-op${driftNote}`,
        drift.checked && drift.drifted ? "WARN" : undefined,
      );
      if (seedRes.reason) {
        // Seed pin newer but absent from upstream tags — the seed is out of
        // sync with upstream; report-only, never adopted (design §5.1 rule 2).
        console.log(`  ⚠️  ${dep.id}: ${seedRes.reason}`);
        record(MANIFEST_REL, "PROJECT_STATE", "EXTERNAL DEPS", "SKIP", `dep ${dep.id}: ${seedRes.reason}`, "WARN");
      }
    } else {
      const target = upstream.newer;
      if (dryRun) {
        console.log(
          `  UPDATE ${dep.id}: newer tag ${target} available (pin ${dep.pin}) — compatibility_test would run from the project root (${dep.compatibility_test ?? "<none declared>"}); pin would move on pass, hold + WARN on fail`,
        );
        record(
          MANIFEST_REL,
          "PROJECT_STATE",
          "EXTERNAL DEPS",
          "UPDATE",
          `dep ${dep.id}: newer tag ${target} — compatibility_test would run from the project root; pin ${dep.pin} would move to ${target} on pass, hold + WARN on fail`,
        );
      } else {
        const compat = runCompatibilityTest(dep, projectDir);
        if (!compat.ok) {
          console.log(
            `  ⚠️  ${dep.id}: compatibility test ${compat.ran ? `FAILED (${compat.error})` : `did not run (${compat.error})`} — pin ${dep.pin} HELD, no changes`,
          );
          record(
            MANIFEST_REL,
            "PROJECT_STATE",
            "EXTERNAL DEPS",
            "SKIP",
            `dep ${dep.id}: newer tag ${target} REJECTED — compatibility_test ${compat.ran ? `failed (${compat.error})` : `did not run (${compat.error})`}; pin ${dep.pin} held`,
            "WARN",
          );
          failures++;
        } else {
          const refreshed = installDependency({ ...dep, pin: target }, projectDir);
          if (refreshed.status === "failed") {
            console.log(`  ⚠️  ${dep.id}: pin-move fetch to ${target} failed — ${refreshed.error}; pin ${dep.pin} HELD`);
            record(
              MANIFEST_REL,
              "PROJECT_STATE",
              "EXTERNAL DEPS",
              "SKIP",
              `dep ${dep.id}: pin-move fetch to ${target} failed (${refreshed.error}); pin ${dep.pin} held`,
              "WARN",
            );
            failures++;
          } else if (rewriteManifestPin(dep, target, refreshed.commit)) {
            console.log(
              `  ✅ ${dep.id}: compatibility test passed — pin ${dep.pin} → ${target} (commit ${refreshed.commit?.slice(0, 12) ?? "?"})`,
            );
            record(
              MANIFEST_REL,
              "PROJECT_STATE",
              "EXTERNAL DEPS",
              "ADOPT",
              `dep ${dep.id}: compatibility_test passed — pin ${dep.pin} → ${target} (commit ${refreshed.commit ?? "unknown"} recorded)`,
            );
            changed++;
            finalState = { pin: target, commit: refreshed.commit ?? dep.commit };
          }
        }
      }
    }
    // ── Arm 1: SEED_LAG detection on the FINAL pin state (report-only —
    //    never writes, never moves a seed, never increments changed/failures,
    //    never affects exit codes; design §5.1 Arm 1 table / §5.5 row texts).
    const seedGit = seedDep && isGitDep(seedDep) ? seedDep : null;
    if (seedGit) {
      const cls = classifySeedDivergence(finalState, seedGit, dep.repo);
      if (cls.kind === "project-ahead") {
        console.log(
          `  ⚠️  ${dep.id}: project pin ${finalState.pin} is ahead of the template seed pin ${seedGit.pin} (${seedFile}) — seed lag`,
        );
        record(
          MANIFEST_REL,
          "PROJECT_STATE",
          "EXTERNAL DEPS",
          "SEED_LAG",
          `dep ${dep.id}: project pin ${finalState.pin} is ahead of the template seed pin ${seedGit.pin} (${seedFile}) — seed lag; new scaffolds inherit the older pin; file a governance ticket to move the seed (compat-gated template PR)`,
          "WARN",
        );
      } else if (cls.kind === "non-semver-divergence") {
        console.log(
          `  ⚠️  ${dep.id}: project pin ${finalState.pin} and template seed pin ${seedGit.pin} diverge non-semver — inspect and align manually`,
        );
        record(
          MANIFEST_REL,
          "PROJECT_STATE",
          "EXTERNAL DEPS",
          "SEED_LAG",
          `dep ${dep.id}: project pin ${finalState.pin} and template seed pin ${seedGit.pin} diverge non-semver (${seedFile}) — not auto-comparable; inspect and align manually`,
          "WARN",
        );
      } else if (cls.kind === "same-pin-commit-divergence") {
        console.log(
          `  ⚠️  ${dep.id}: seed and project record different commits for tag ${dep.pin} — tag likely re-cut upstream`,
        );
        record(
          MANIFEST_REL,
          "PROJECT_STATE",
          "EXTERNAL DEPS",
          "SKIP",
          `dep ${dep.id}: seed records commit ${seedGit.commit} for tag ${dep.pin} while the project records ${finalState.commit} — tag likely re-cut upstream; review the re-cut, then refresh manually: bun scripts/external-deps.ts install --id ${dep.id} (a same-tag refresh runs no compat gate)`,
          "WARN",
        );
      } else if (cls.kind === "repo-mismatch") {
        console.log(
          `  ⚠️  ${dep.id}: seed entry repo differs from the project entry (${seedGit.repo} vs ${dep.repo}) — pin comparison skipped`,
        );
        record(
          MANIFEST_REL,
          "PROJECT_STATE",
          "EXTERNAL DEPS",
          "SKIP",
          `dep ${dep.id}: seed entry repo differs from the project entry (${seedGit.repo} vs ${dep.repo}) — pin comparison skipped`,
          "WARN",
        );
      }
      // in-sync / project-behind → no row (G4 byte-identical; the behind
      // direction is Arm 2's).
    }
  }
  return { changed, failures };
}

// ── C-A pre-delivery capture (T-20261110-012, DEC-20261110-04 PR-3) ────────────
// Apply mode only, before the first delivery write: hash every colocated-test
// subject under scripts/ and run its sibling test, so the post-delivery pass can
// count only NEW failures. Dry-run: no capture (nothing is written to verify).
const preDeliveryVerify: PreDeliverySnapshot | null = (() => {
  if (dryRun || process.env.UPGRADE_SKIP_BEHAVIOR_VERIFY === "1") return null;
  try {
    const snap = capturePreDelivery(projectDir);
    if (snap.outcomes.size > 0) {
      const preFailing = [...snap.outcomes.values()].filter((o) => o.ran && o.failures.length > 0).length;
      console.log(
        `--- BEHAVIOR VERIFY (pre-delivery): ${snap.outcomes.size} colocated test file(s) run; ${preFailing} already failing (baseline, not attributed to this delivery) ---\n`,
      );
    }
    return snap;
  } catch (e) {
    console.log(`  ⚠️  BEHAVIOR VERIFY pre-delivery capture failed: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
})();

// ── Scaffold-only snapshot (design §4) ────────────────────────────────────────
/** Every project file the variant declares scaffold-only, by path. */
function scaffoldOnlyFiles(): string[] {
  const found: string[] = [];
  const walk = (rel: string): void => {
    const abs = join(projectDir, rel);
    if (!existsSync(abs)) return;
    if (!lstatSync(abs).isDirectory()) {
      if (isScaffoldOnly(rel, variant, delivery)) found.push(rel);
      return;
    }
    for (const name of readdirSync(abs)) {
      if (name !== "node_modules" && name !== ".git") walk(`${rel}/${name}`);
    }
  };
  for (const [key, cls] of Object.entries(delivery[variant] ?? {})) {
    if (cls === "scaffold-only") walk(key.replace(/\/+$/, ""));
  }
  return found;
}
const scaffoldOnlyBefore = new Map<string, Buffer>(
  dryRun
    ? []
    : scaffoldOnlyFiles()
        .filter((rel) => !lstatSync(join(projectDir, rel)).isSymbolicLink())
        .map((rel) => [rel, readFileSync(join(projectDir, rel))]),
);

// ── Generated-file refresh (design §4.5) ──────────────────────────────────────
const refresh = templateSource ? undefined : VARIANT_REFRESH[variant];
/** Content hash of every file under the refresh trigger directory. */
function refreshInputs(): string {
  const hash = createHash("sha256");
  const walk = (rel: string): void => {
    const abs = join(projectDir, rel);
    if (!existsSync(abs)) return;
    if (!statSync(abs).isDirectory()) {
      hash.update(`${rel}\0`).update(readFileSync(abs));
      return;
    }
    for (const name of readdirSync(abs).sort()) walk(`${rel}/${name}`);
  };
  if (refresh) walk(refresh.trigger.replace(/\/+$/, ""));
  return hash.digest("hex");
}
const refreshInputsBefore = refreshInputs();

// ── LOCKED files ───────────────────────────────────────────────────────────────
// (D6: pass output was already suppressed at the validation block when
// --port-candidates mode is active; the terminal report restores it.)
console.log("--- LOCKED files (always overwrite) ---");
const LOCKED_FILES = [
  ".githooks/pre-commit",
  ".githooks/pre-push",
  ".githooks/commit-msg",
  ".githooks/post-checkout",
  ".githooks/pre-rebase",
  // v1.119.0 (design 2026-11-25-upgrade-runner-machinery-batch §4.7): the full-scan
  // secrets config is delivered to every project as a byte copy of the template
  // (itself a byte copy of the root file), so the runner's merge predicate 4 can
  // run in fleet repositories. No merge: there is one scanning configuration.
  ".github/gitleaks-full.toml",
];
for (const rel of LOCKED_FILES) {
  if (scaffoldSkip(rel)) continue;
  const src = resolveTemplate(rel);
  const dest = join(projectDir, rel);
  if (!src) {
    console.log(`  SKIP (no template): ${rel}`);
    continue;
  }
  // E2 (DEC-20261111-01 D4): even a LOCKED always-overwrite never drops LOCAL-PATCH markers.
  if (markerLossBlocks(rel, "LOCKED", "LOCKED", dest, readFileSync(src, "utf8"))) continue;
  console.log(`  LOCKED: ${rel}`);
  diffSummary(dest, src);
  if (!dryRun) {
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(src, dest);
    noteDelivered(rel);
  }
  console.log(`  ${dryTag}WROTE: ${rel}`);
  lockedChanged++;
}
// .gitleaks.toml: same "always take the template" intent as LOCKED, but merge-aware —
// see mergeGitleaksToml() for why a blind overwrite is unsafe for this specific file.
{
  const rel = ".gitleaks.toml";
  const src = resolveTemplate(rel);
  const dest = join(projectDir, rel);
  if (scaffoldSkip(rel)) {
    // project-owned
  } else if (!src) {
    console.log(`  SKIP (no template): ${rel}`);
  } else {
    console.log(`  LOCKED (merge-aware): ${rel}`);
    mergeGitleaksToml(dest, src, { dryRun });
    lockedChanged++;
  }
}
// .gitattributes: moved out of blind LOCKED overwrite (v1.43.0) — same merge-aware
// treatment, for the same reason (see mergeGitattributes()).
{
  const rel = ".gitattributes";
  const src = resolveTemplate(rel);
  const dest = join(projectDir, rel);
  if (scaffoldSkip(rel)) {
    // project-owned
  } else if (!src) {
    console.log(`  SKIP (no template): ${rel}`);
  } else {
    console.log(`  LOCKED (merge-aware): ${rel}`);
    mergeGitattributes(dest, src);
    lockedChanged++;
  }
}
console.log("");

// ── Legacy Hermes.md → HERMES.md rename (ADR-0093 Amendment 2) ─────────────────
{
  const names = readdirSync(projectDir);
  if (names.includes("Hermes.md") && !names.includes("HERMES.md")) {
    console.log(`  ${dryTag}RENAME: Hermes.md → HERMES.md`);
    if (!dryRun) {
      // git with core.ignorecase keeps the old index case after a plain fs
      // rename, so tracked files go through `git mv` (two steps, same reason).
      const tracked = spawnSync("git", ["ls-files", "--error-unmatch", "Hermes.md"], { cwd: projectDir }).status === 0;
      const tmpName = ".hermes-md-rename.tmp";
      if (tracked) {
        spawnSync("git", ["mv", "Hermes.md", tmpName], { cwd: projectDir, stdio: "inherit" });
        spawnSync("git", ["mv", tmpName, "HERMES.md"], { cwd: projectDir, stdio: "inherit" });
      } else {
        renameSync(join(projectDir, "Hermes.md"), join(projectDir, tmpName));
        renameSync(join(projectDir, tmpName), join(projectDir, "HERMES.md"));
      }
    }
  }
}

// ── MERGE files ────────────────────────────────────────────────────────────────
console.log("--- MERGE files (WORKSPACE-MANAGED sections) ---");
const MERGE_FILES: string[] = [];
// U-20261112-010 (v1.104.0): delivered-side graft→trail tool-block swap. The
// graft/trail marker block is TOOL-OWNED and sits outside every
// COMMON-*/WORKSPACE-MANAGED zone, so mergeWorkspaceManaged can neither see
// nor repair it — a delivered copy keeps teaching the graft CLI after the
// vendor renamed the tool to trail (0.28). When the template side has already
// moved to the trail era (it carries a trail block and no graft block), swap
// the delivered graft block for the template's trail block; ADOPT decision row,
// idempotent, dry-run-safe.
const ERA_SWAP_RELS = new Set(["AGENTS.md", "CLAUDE.md", "GEMINI.md", "CODEX.md", "HERMES.md"]);
function swapDeliveredEraBlocks(rel: string, templatePath: string, destPath: string, pass: string): void {
  if (!ERA_SWAP_RELS.has(rel) || !existsSync(destPath)) return;
  const templateContent = readFileSync(templatePath, "utf8");
  const templateTrail = extractTrailBlock(templateContent);
  if (templateTrail === null) return; // not-yet-migrated template — refuse to push a swap
  const destContent = readFileSync(destPath, "utf8");
  const swapped = swapGraftForTrail(destContent, templateContent, templateTrail);
  if (swapped === null) return;
  console.log(
    `  ${dryTag}ERA SWAP: ${rel} — graft-era tool-owned doc block replaced with the template trail block (graft CLI absent from PATH; U-20261112-010)`,
  );
  if (!dryRun) {
    writeFileSync(destPath, swapped, "utf8");
    noteDelivered(rel);
  }
  recordDecision(
    rel,
    "TOOL_ERA_SWAP",
    pass,
    "ADOPT",
    "graft-era tool-owned doc block swapped for the template trail block (block sits outside every managed zone — the MERGE pass cannot see it; trail init wires hooks but never rewrites doc blocks)",
  );
}

// Trail upgrade propagation: the tool-owned trail block sits outside every managed zone, so a
// vendor text update (trail 0.32.0 Learnings section) landed template-side never reached delivered
// instruction files. Refresh a divergent trail block to the template block (only when the project
// carries exactly one block; missing/duplicate stay validator findings).
function refreshDeliveredTrailBlock(rel: string, templatePath: string, destPath: string, pass: string): void {
  if (!ERA_SWAP_RELS.has(rel) || !existsSync(destPath)) return;
  const templateContent = readFileSync(templatePath, "utf8");
  const destContent = readFileSync(destPath, "utf8");
  const updated = refreshTrailBlock(destContent, templateContent);
  if (updated === null) return;
  console.log(`  ${dryTag}TRAIL BLOCK REFRESH: ${rel} — tool-owned trail block refreshed to the template block`);
  if (!dryRun) {
    writeFileSync(destPath, updated, "utf8");
    noteDelivered(rel);
  }
  recordDecision(
    rel,
    "TOOL_ERA_SWAP",
    pass,
    "ADOPT",
    "tool-owned trail doc block refreshed to the template block (trail upgrade propagation)",
  );
}

// Union of the selected profiles' instruction files (literal sites: upgrade-policy drift guard).
if (selectedProfiles.includes("claude")) MERGE_FILES.push("CLAUDE.md");
if (selectedProfiles.includes("antigravity")) MERGE_FILES.push("GEMINI.md");
if (selectedProfiles.includes("codex")) MERGE_FILES.push("CODEX.md");
if (selectedProfiles.includes("hermes")) MERGE_FILES.push("HERMES.md");
MERGE_FILES.push(".gitignore", "agents/pm.md", CI_WORKFLOW_REL);
let ciMergeFailed = false;
for (const rel of MERGE_FILES) {
  const src = resolveTemplate(rel);
  const dest = join(projectDir, rel);
  if (!src) {
    console.log(`  SKIP (no template): ${rel}`);
    continue;
  }
  console.log(`  MERGE: ${rel}`);
  if (rel === CI_WORKFLOW_REL) {
    if (!mergeCiWorkflowFile(dest, src, rel)) ciMergeFailed = true;
    continue;
  }
  const mergeResult = mergeWorkspaceManaged(dest, src, rel, "MERGE");
  recordSkeletonCollisions(rel, mergeResult.skeletonLog);
  if (mergeResult.merged) {
    // D3 decision log: an in-zone replace (snapshot written) is WARN — divergence
    // worth reading; a non-destructive union/insert stays INFO.
    recordDecision(
      rel,
      "MERGE_MANAGED",
      "MERGE",
      "MERGE",
      mergeResult.snapshotCount > 0
        ? `managed-zone merge delivered (in-zone replace — ${mergeResult.snapshotCount} recovery snapshot(s) written)`
        : "managed-zone merge delivered (non-destructive union/insert)",
      undefined,
      mergeResult.snapshotCount > 0 ? "WARN" : undefined,
    );
  }
  // v1.75.0 (T-20261027-005 a): agents/pm.md is MERGE_MANAGED — the managed-block
  // merge above never touches frontmatter, so a legacy per-platform tier map
  // survived every upgrade and the post-soak ADR-0102 recursive agent-quality
  // check (validate-model-registry, T-20261027-003) hard-FAILed every
  // project still holding a map-form tier. The template is authoritative for
  // the managed `tier` key: when the template side is already scalar, normalize
  // the project copy's tier block to the template scalar (tier block ONLY — no
  // other frontmatter; a project scalar that differs from the template scalar
  // is deliberate divergence → untouched, logged as a conflict). Idempotent via
  // normalizeAgentTierFrontmatter (lib/upgrade-policy v1.24.0).
  if (rel.startsWith("agents/") && existsSync(dest)) {
    const tierNorm = normalizeAgentTierFrontmatter(readFileSync(dest, "utf8"), readFileSync(src, "utf8"));
    if (tierNorm.conflict) {
      console.log(
        `  ⚠️ TIER CONFLICT: ${rel} project tier '${tierNorm.projectTier}' differs from template scalar '${tierNorm.templateTier}' — left untouched (deliberate divergence)`,
      );
      // T-20261027-004 decision log: a deliberate scalar divergence kept is an
      // EVOLVED (WARN) entry — visible in the manifest, not just stdout.
      recordDecision(
        rel,
        "MERGE_MANAGED",
        "MERGE",
        "EVOLVED",
        `tier scalar divergence kept (project '${tierNorm.projectTier}' vs template '${tierNorm.templateTier}') — deliberate divergence, untouched`,
      );
    } else if (tierNorm.changed) {
      console.log(
        `  ${dryTag}TIER NORMALIZED: ${rel} → tier: ${tierNorm.templateTier} (legacy per-platform block replaced — template authoritative, ADR-0102)`,
      );
      if (!dryRun) {
        writeFileSync(dest, tierNorm.content, "utf8");
        noteDelivered(rel);
      }
      recordDecision(
        rel,
        "MERGE_MANAGED",
        "MERGE",
        "ADOPT",
        `tier frontmatter normalized to template scalar '${tierNorm.templateTier}' (ADR-0102, T-20261027-005 delivery)`,
      );
    }
  }
  swapDeliveredEraBlocks(rel, src, dest, "MERGE");
  refreshDeliveredTrailBlock(rel, src, dest, "MERGE");
  mergeChanged++;
}
if (ciMergeFailed) {
  restorePassOutput();
  console.error(
    `\nERROR: ${CI_WORKFLOW_REL} merge failed validation — nothing was written for it. Fix the listed problems (or migrate manually) and re-run.`,
  );
  process.exit(1);
}
console.log("");

// ── Inline version parsing utility ──────────────────────────────────────────────
function extractInlineVersion(filePath: string): string {
  if (!existsSync(filePath)) return "";
  const content = readFileSync(filePath, "utf8");
  const fname = basename(filePath).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return content.match(new RegExp(`\\*${fname}\\s+version:\\s*(\\d+\\.\\d+)`, "m"))?.[1] ?? "";
}

function parseInlineVersion(ver: string): [number, number] {
  const parts = ver.split(".").map(Number);
  return [parts[0] ?? 0, parts[1] ?? 0];
}

function inlineVersionGt(a: string, b: string): boolean {
  const [amajor, aminor] = parseInlineVersion(a);
  const [bmajor, bminor] = parseInlineVersion(b);
  return amajor > bmajor || (amajor === bmajor && aminor > bminor);
}

// ── DOCS_MERGE: common/variant docs with managed blocks ───────────────────────
console.log("--- DOCS_MERGE: common and variant docs (managed blocks) ---");
const DOCS_MERGE_FILES: string[] = ["AGENTS.md"];
// Auto-discover variant-specific context file
const variantContextRel = `docs/${variant}.context.md`;
if (existsSync(join(templatesDir, variantContextRel)) || existsSync(join(commonDir, "docs", `${variant}.context.md`))) {
  DOCS_MERGE_FILES.push(variantContextRel);
}
// Common docs without managed blocks → plain overwrite
const DOCS_OVERWRITE_FILES: string[] = ["docs/phase-definitions.md"];

for (const rel of DOCS_MERGE_FILES) {
  if (scaffoldSkip(rel)) continue;
  const src = resolveTemplate(rel);
  const dest = join(projectDir, rel);
  if (!src) {
    console.log(`  SKIP (no template): ${rel}`);
    continue;
  }
  console.log(`  MERGE: ${rel}`);
  const mergeResult = mergeWorkspaceManaged(dest, src, rel, "DOCS_MERGE");
  recordSkeletonCollisions(rel, mergeResult.skeletonLog);
  if (mergeResult.merged) {
    recordDecision(
      rel,
      "MERGE_MANAGED",
      "DOCS_MERGE",
      "MERGE",
      (mergeResult.snapshotCount > 0
        ? `managed-zone merge delivered (in-zone replace — ${mergeResult.snapshotCount} recovery snapshot(s) written)`
        : "managed-zone merge delivered (non-destructive union/insert)") +
        ((mergeResult.dropped ?? 0) > 0 ? ` — ${mergeDropDetail(mergeResult.dropped ?? 0)}` : ""),
      undefined,
      mergeResult.snapshotCount > 0 || (mergeResult.dropped ?? 0) > 0 ? "WARN" : undefined,
    );
  }
  // v1.126.0 (T-20261127-010 follow-up): country-aware agent scrub on the
  // merged AGENTS.md. The regenerated template roster carries the
  // country-scoped common agents (public-data-analyst); the pre-delivery
  // guards withhold the agent FILE for a non-matching detectedCountry
  // (v1.105.0 R2), so without this scrub the merged roster rows would dangle
  // on region-neutral/KR-mismatched projects (v1.10.1 skill re-injection
  // class). Same pure helpers the scaffold-time prune uses
  // (lib/country-scoped-agents.ts v1.2.0). Recorded AFTER the merge row so
  // the merge's own MERGE verdict stays the first MERGE row for this path
  // (decision-log consumers key on first-row semantics).
  if (rel === "AGENTS.md") {
    const prunedAgents = agentsToPrune(loadCountryScopedAgents(), detectedCountry).map((a) => a.name);
    if (prunedAgents.length > 0 && existsSync(dest)) {
      const before = readFileSync(dest, "utf8");
      const linkScrub = scrubAgentReferenceLines(before, prunedAgents);
      const detailScrub = scrubAgentDetailBlocks(linkScrub.output, prunedAgents);
      if (detailScrub.output !== before) {
        if (!dryRun) writeFileSync(dest, detailScrub.output, "utf8");
        const scrubbed = linkScrub.removed + detailScrub.removed;
        recordDecision(
          rel,
          "MERGE_MANAGED",
          "DOCS_MERGE",
          "MERGE",
          `country-scoped agent roster rows scrubbed post-merge (${prunedAgents.join(", ")}; ${scrubbed} line(s), detectedCountry: ${detectedCountry})`,
          undefined,
          "INFO",
        );
        console.log(`  ✂️  AGENTS.md: scrubbed ${scrubbed} country-scoped agent row(s) (${prunedAgents.join(", ")})`);
      }
    }
  }
  swapDeliveredEraBlocks(rel, src, dest, "DOCS_MERGE");
  refreshDeliveredTrailBlock(rel, src, dest, "DOCS_MERGE");
  mergeChanged++;
}
for (const rel of DOCS_OVERWRITE_FILES) {
  if (scaffoldSkip(rel)) continue;
  const src = resolveTemplate(rel);
  const dest = join(projectDir, rel);
  if (!src) {
    console.log(`  SKIP (no template): ${rel}`);
    continue;
  }
  if (!existsSync(dest)) {
    // D2 (U-20261028-001): tombstone guard before the copy — a deleted,
    // previously delivered overwrite-policy doc is not silently re-delivered.
    if (tombstoneSkip(rel, "OVERWRITE", "DOCS_OVERWRITE")) continue;
    console.log(`  NEW    ${rel}`);
    recordDecision(rel, "OVERWRITE", "DOCS_OVERWRITE", "NEW", "delivered — project copy did not exist");
  } else {
    // D2 matrix (OVERWRITE row): a whole-content overwrite under a template
    // change escalates committed project evolution to a CONFLICT (ERROR)
    // disposition — default SKIP preserves the project copy.
    diffSummary(dest, src);
    const deliverable = readFileSync(src, "utf8");
    const proceeded = evolvedDeliveryGuard({
      rel,
      policy: "OVERWRITE",
      pass: "DOCS_OVERWRITE",
      projectFile: dest,
      deliverableContent: deliverable,
      onConflictSkip: () => {
        console.log(
          `  ⏭️  CONFLICT DISPOSITION (SKIP): ${rel} — project-evolved since the last delivery AND template changed; project copy PRESERVED (run exited non-zero at completion — see the delivery-conflicts summary)`,
        );
        console.log(
          "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
        );
      },
    });
    if (!proceeded) continue;
    if (fileHash(dest) === fileHash(src)) {
      recordDecision(
        rel,
        "OVERWRITE",
        "DOCS_OVERWRITE",
        "ADOPT",
        "project copy already matches the template (in sync)",
        priorBaselines[rel],
      );
    } else if (isLocallyModified(dest)) {
      console.log(`  ⚠️  CONFLICT ${rel}  (local modifications exist — template will overwrite)`);
      recordDecision(
        rel,
        "OVERWRITE",
        "DOCS_OVERWRITE",
        "CONFLICT",
        "uncommitted local modifications overwritten by the template copy (apply refuses a dirty tree until they are committed)",
        priorBaselines[rel],
        "WARN",
      );
    } else {
      recordDecision(
        rel,
        "OVERWRITE",
        "DOCS_OVERWRITE",
        "ADOPT",
        "template copy delivered over the delivered baseline (version-gated)",
        priorBaselines[rel],
      );
    }
  }
  if (!dryRun) {
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(src, dest);
    noteDelivered(rel);
  }
  console.log(`  ${dryTag}WROTE: ${rel}`);
  mergeChanged++;
}
console.log("");

// ── (v1.22.0) VARIANT_DOCS_SYNC folded into TEMPLATE TREE SYNC ────────────────
// The former dedicated pass (docs/context.md, engagement-orchestration.md,
// team-configuration-guide.md, privacy-design-checklist(+_ko)) is fully reproduced by the
// TEMPLATE TREE SYNC pass's default SYNC policy — same inline-version/hash semantics, same
// conflict warning, same variant-over-common resolution (docs/context.md's SSOT stays
// templates/common per WS-07; the walk already takes it from common since variants never
// carry it). Classification lives in scripts/lib/upgrade-policy.ts; re-adding a dedicated
// pass for these paths would reopen the drift-duplication class the policy engine removed.
console.log("");

// ── CONTEXT_COMMONIZATION: variant-context boilerplate prune (v1.20.0) ─────────
// docs/designs/2026-09-10-context-purification-design.md D2. After the TEMPLATE TREE SYNC pass
// refreshes docs/context.md, near-duplicate sections in docs/<variant>.context.md
// become redundant. For each top-level section (COMMON-* zones, VARIANT-INJECT
// blocks, and the version footer excluded), token-overlap similarity vs the common
// template decides: >= W2_REMOVE_THRESHOLD → REMOVE; >= W2_REVIEW_FLOOR → REVIEW
// (manual Context Commonization Review per ADR-0050 Part 3 — NEVER auto-removed);
// below → untouched, silent. Comparison reads the TEMPLATE source so --dry-run
// sees the same verdicts the apply run would produce.
console.log("--- CONTEXT_COMMONIZATION: variant context commonization (boilerplate prune) ---");
if (skipContextCommonization) {
  console.log("  SKIP   (--skip-context-commonization)");
} else {
  const variantContextPath = join(projectDir, "docs", `${variant}.context.md`);
  const commonContextSrc = resolveTemplate("docs/context.md");
  if (scaffoldSkip(`docs/${variant}.context.md`)) {
    console.log(`  SKIP   (scaffold-only): docs/${variant}.context.md`);
  } else if (!existsSync(variantContextPath)) {
    console.log(`  SKIP   (no variant context file): docs/${variant}.context.md`);
  } else if (!commonContextSrc) {
    console.log("  SKIP   (no common docs/context.md template)");
  } else {
    const commonSections = splitIntoSections(stripVersionFooter(readFileSync(commonContextSrc, "utf8")));
    // v1.138.0 (T-20261209-001, design 2026-12-09-fleet-delivery-integrity D2/F3+F4):
    // (F3) the variant template's base-region headings are TEMPLATE-OWNED shape.
    // Commonization prunes PROJECT-authored duplication; a section the template
    // itself authors is never an auto-remove candidate, at any overlap score.
    // Without this guard the DOCS_MERGE seed was deleted in the SAME run
    // (`## Computational Integrity`, overlap 0.67 >= 0.65). The threshold is
    // unchanged by design — ownership decides, not similarity.
    // (F4) dry-run parity: apply mode runs this pass AFTER DOCS_MERGE wrote the
    // seeded content, so dry-run classifies the same post-seed text instead of
    // the pre-seed on-disk bytes.
    const variantContextTplSrc = resolveTemplate(`docs/${variant}.context.md`);
    const variantContextTpl = variantContextTplSrc ? readFileSync(variantContextTplSrc, "utf8") : "";
    const templateBaseKeys = new Set(variantContextTpl ? templateBaseSectionKeys(variantContextTpl) : []);
    const onDiskContent = readFileSync(variantContextPath, "utf8");
    const originalContent =
      dryRun && variantContextTpl ? seedBaseSections(onDiskContent, variantContextTpl).content : onDiskContent;
    const { body: originalBody, footer: originalFooter } = splitOffVersionFooter(originalContent);
    const originalLines = originalBody.split("\n");
    const sections = splitContextFileSections(originalBody, { includeVariantInject: true });

    // Collect removal ranges (original line coordinates). Sections whose body
    // contains managed-zone content are never auto-removed — deleting them would
    // eat engine-managed blocks; they downgrade to REVIEW.
    const removalRanges: Array<{
      start: number;
      end: number;
      heading: string;
      similarity: number;
      matched: string | null;
    }> = [];
    // v1.42.0 (T-20260922-001 follow-up): W2 HARVEST — variant-only lines inside
    // sections the pass removes. Set difference on trimmed non-empty lines vs the
    // matched common section; reported as backport candidates instead of being
    // silently deleted. Informational only — the removal still happens.
    const harvest: Array<{ heading: string; matched: string | null; lines: string[] }> = [];
    for (const { section, headingInManagedZone, bodyContainedManagedZone, startLine, endLineExclusive } of sections) {
      if (headingInManagedZone) continue;
      const verdict = classifyCommonizationSection(section, commonSections, {
        removeThreshold: W2_REMOVE_THRESHOLD,
        reviewFloor: W2_REVIEW_FLOOR,
      });
      // v1.138.0 (F3): template-owned shape is never pruned. Checked before the
      // remove branch so no overlap score can delete a template-authored section.
      if (verdict.verdict === "remove" && isTemplateAuthoredSection(section.heading, templateBaseKeys)) {
        console.log(
          `  KEEP (template-authored section): ${section.heading} (overlap ${verdict.maxSimilarity.toFixed(2)} — the variant template's base region authors this section; commonization prunes project-authored duplication, never template-owned shape)`,
        );
        continue;
      }
      if (verdict.verdict === "remove") {
        if (bodyContainedManagedZone) {
          console.log(
            `  REVIEW (manual commonization): ${section.heading} (overlap ${verdict.maxSimilarity.toFixed(2)} — kept: section contains managed COMMON-*/VARIANT-INJECT content)`,
          );
        } else {
          removalRanges.push({
            start: startLine,
            end: endLineExclusive,
            heading: section.heading,
            similarity: verdict.maxSimilarity,
            matched: verdict.matchedCommonHeading,
          });
          const harvested = harvestVariantOnlyLines(section.body, verdict.matchedCommonHeading, commonSections);
          if (harvested.lines.length > 0)
            harvest.push({ heading: section.heading, matched: harvested.matched, lines: harvested.lines });
        }
      } else if (verdict.verdict === "review") {
        console.log(
          `  REVIEW (manual commonization): ${section.heading} (overlap ${verdict.maxSimilarity.toFixed(2)})`,
        );
      }
      // verdict 'keep': below report floor — untouched, silent
    }

    if (removalRanges.length === 0) {
      console.log("  OK     no near-duplicate sections to remove");
    } else {
      // Splice removal ranges out, then restore blank-line hygiene (collapse any
      // 2+ consecutive blank lines left behind down to one).
      const removed = new Set<number>();
      for (const range of removalRanges) {
        for (let i = range.start; i < range.end; i++) removed.add(i);
        console.log(
          `  ${dryTag}REMOVE docs/${variant}.context.md ## ${range.heading} (overlap ${range.similarity.toFixed(2)} vs common ## ${range.matched})`,
        );
      }
      const keptLines = originalLines
        .filter((_, i) => !removed.has(i))
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .split("\n");
      const cleaned = keptLines.join("\n").replace(/^\n+|\n+$/g, "");
      let mergedContent = cleaned + originalFooter;
      // preserve EOF newline hygiene so the write doesn't churn the final line
      if (originalContent.endsWith("\n") && !mergedContent.endsWith("\n")) mergedContent += "\n";
      if (!dryRun) writeFileSync(variantContextPath, mergedContent);
      console.log(`  ${dryTag}WROTE: docs/${variant}.context.md (commonization)`);
      syncChanged++;
    }

    // v1.42.0 W2 HARVEST report — informational, never blocks the removal.
    if (harvest.length > 0) {
      console.log("");
      console.log("  W2 HARVEST — backport candidates (variant-only lines inside removed sections):");
      for (const h of harvest) {
        // "best-match" disclosure (T-20260926-021): the comparison is against
        // the single best-match common section — a line that moved to a
        // different common section still reports here.
        console.log(
          `    HARVEST docs/${variant}.context.md ## ${h.heading} — ${h.lines.length} line(s) not in best-match common ## ${h.matched}`,
        );
        for (const sample of h.lines.slice(0, 3)) console.log(`      - ${sample}`);
        if (h.lines.length > 3) console.log(`      … and ${h.lines.length - 3} more`);
        w2HarvestLines += h.lines.length;
      }
      console.log(
        "    Genuinely unique lines belong back in the common template or a variant context file — review manually (no auto-migration, design NG1/NG2).",
      );
    }
  }
}
console.log("");

// ── COMMANDS_SYNC: platform command files (.claude/commands, .gemini/commands) ──
console.log("--- COMMANDS_SYNC: platform commands (hash-based) ---");
const COMMANDS_DIRS: string[] = [];
if (selectedProfiles.includes("claude")) COMMANDS_DIRS.push(".claude/commands");
if (selectedProfiles.includes("antigravity")) COMMANDS_DIRS.push(".gemini/commands");

for (const cmdDir of COMMANDS_DIRS) {
  // Check variant template first, then common
  const tplCmdDir = existsSync(join(templatesDir, cmdDir)) ? join(templatesDir, cmdDir) : join(commonDir, cmdDir);
  if (!existsSync(tplCmdDir)) {
    console.log(`  SKIP (no template): ${cmdDir}/`);
    continue;
  }
  for (const fname of readdirSync(tplCmdDir)) {
    // Gemini custom commands are TOML-only (T-20261013-009 phase 2): the .gemini
    // surface stores rendered `<name>.toml`, the .claude surface keeps `<name>.md`.
    const isMd = fname.endsWith(".md");
    const isToml = cmdDir === ".gemini/commands" && fname.endsWith(".toml");
    if (!isMd && !isToml) continue;
    const rel = `${cmdDir}/${fname}`;
    const src = join(tplCmdDir, fname);
    const dest = join(projectDir, rel);
    if (scaffoldSkip(rel)) continue;
    if (!existsSync(dest)) {
      // D2 (U-20261028-001): tombstone guard before the copy — a deleted,
      // previously delivered command file is not silently re-delivered.
      if (tombstoneSkip(rel, "HASH_SYNC", "COMMANDS_SYNC")) continue;
      console.log(`  NEW    ${rel}`);
      if (!dryRun) {
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(src, dest);
      }
      recordDecision(rel, "HASH_SYNC", "COMMANDS_SYNC", "NEW", "command file delivered (project copy absent)");
      noteDelivered(rel);
      console.log(`  ${dryTag}COPIED: ${rel}`);
      syncChanged++;
    } else {
      const tplHash = fileHash(src);
      const projHash = fileHash(dest);
      if (tplHash !== projHash) {
        // E2 (DEC-20261111-01 D4): the hash-gated command overwrite never drops LOCAL-PATCH markers.
        if (markerLossBlocks(rel, "HASH_SYNC", "COMMANDS_SYNC", dest, readFileSync(src, "utf8"))) continue;
        diffSummary(dest, src);
        if (!dryRun) copyFileSync(src, dest);
        recordDecision(
          rel,
          "HASH_SYNC",
          "COMMANDS_SYNC",
          "UPDATE",
          "hash-gated command delivery over the delivered baseline",
          priorBaselines[rel],
        );
        noteDelivered(rel);
        console.log(`  ${dryTag}COPIED: ${rel}`);
        syncChanged++;
      } else {
        console.log(`  OK     ${rel}`);
      }
    }
  }
}
console.log("");

// ── PRESERVE files ─────────────────────────────────────────────────────────────
// One exception (design docs/designs/2026-12-26-project-disclaimer-delivery-design.md):
// the DISCLAIMER pass writes one marked block into the README pair. No pass ever
// delivers a whole README.
console.log("--- PRESERVE files (listed only; README.md/README_ko.md get the marked disclaimer block) ---");
const PRESERVE_FILES = ["README.md", "README_ko.md"];
for (const rel of PRESERVE_FILES) {
  if (existsSync(join(projectDir, rel))) {
    console.log(`  PRESERVE: ${rel}`);
    recordDecision(
      rel,
      "PRESERVE",
      "PRESERVE",
      "SKIP",
      "preserve-listed — project-owned; only the marked disclaimer block is written (DISCLAIMER pass)",
    );
    preserveListed++;
  }
}
if (existsSync(join(projectDir, "src"))) {
  console.log("  PRESERVE: src/ (directory — not touched)");
  recordDecision("src/", "PRESERVE", "PRESERVE", "SKIP", "preserve-listed directory — never touched");
  preserveListed++;
}
console.log("");

// ── SKILLS.md schema migration (layer column removal) ─────────────────────────
console.log("--- SKILLS.md schema migration (layer column removal) ---");
const skillsMdPath = join(projectDir, "skills", "SKILLS.md");
if (existsSync(skillsMdPath) && !scaffoldSkip("skills/SKILLS.md")) {
  const skillsMdContent = readFileSync(skillsMdPath, "utf8");
  const lines = skillsMdContent.split("\n");

  // Find ## Registry section and locate its header row
  const registryLineIdx = lines.findIndex((l) => l.trim() === "## Registry");
  if (registryLineIdx !== -1) {
    // Find first | row after ## Registry (the header)
    let headerIdx = -1;
    for (let i = registryLineIdx + 1; i < lines.length; i++) {
      if (lines[i].trimStart().startsWith("|")) {
        headerIdx = i;
        break;
      }
    }

    if (headerIdx !== -1) {
      const headerCells = lines[headerIdx].split("|").map((c) => c.trim());
      // headerCells[0] === '', headerCells[1..n-1] are column names, headerCells[n] === ''
      const layerColIndex = headerCells.findIndex((c, i) => i > 0 && c.toLowerCase() === "layer");

      if (layerColIndex !== -1) {
        // Remove layer column from every | row in the Registry section (until next ## or EOF)
        const newLines = [...lines];
        for (let i = headerIdx; i < newLines.length; i++) {
          if (i > headerIdx && newLines[i].trim().startsWith("##")) break;
          if (!newLines[i].trimStart().startsWith("|")) continue;
          const cells = newLines[i].split("|");
          // cells[0] = '' (before first |), cells[layerColIndex] = the layer cell, cells[last] = ''
          cells.splice(layerColIndex, 1);
          newLines[i] = cells.join("|");
        }

        // Inject comment before ## Registry heading
        const comment = "<!-- propagation controlled via SKILL.md l2_propagate/scope -->";
        newLines.splice(registryLineIdx, 0, comment);

        const newContent = newLines.join("\n");
        if (!dryRun) {
          writeFileSync(skillsMdPath, newContent, "utf8");
        }
        console.log(`  ${dryTag}MIGRATED: skills/SKILLS.md — removed stale 'layer' column`);
      } else {
        console.log("  INFO: skills/SKILLS.md — no 'layer' column found (already migrated)");
      }
    } else {
      console.log("  INFO: skills/SKILLS.md — ## Registry section has no table header");
    }
  } else {
    console.log("  INFO: skills/SKILLS.md — no ## Registry section found");
  }
} else {
  console.log("  INFO: skills/SKILLS.md not found — skipping migration");
}
console.log("");

// ── Agent tier-comment migration (model IDs live only in the registry) ────────
// Agent tier lines carry the tier word only; docs/workspace-schema.json resolves
// the model. Scaffold-time agent copies (e.g. i18n-specialist.md) are never
// re-delivered, so strip their stale `# <model-id>` comments here.
console.log("--- Agent tier-comment migration ---");
const agentsDirPath = join(projectDir, "agents");
let tierCommentsStripped = 0;
if (existsSync(agentsDirPath)) {
  for (const name of readdirSync(agentsDirPath)
    .filter((f) => f.endsWith(".md"))
    .sort()) {
    if (scaffoldSkip(`agents/${name}`)) continue;
    const agentPath = join(agentsDirPath, name);
    const before = readFileSync(agentPath, "utf8");
    const after = before.replace(/^(  [a-z-]+: *(?:high|medium|low)) *#.*$/gm, "$1");
    if (after !== before) {
      if (!dryRun) writeFileSync(agentPath, after, "utf8");
      console.log(`  ${dryTag}MIGRATED: agents/${name} — tier-line model comments removed`);
      tierCommentsStripped++;
    }
  }
}
if (tierCommentsStripped === 0) console.log("  INFO: no agent tier-line model comments found");
console.log("");

// ── SYNC_IF_NEWER: scripts/ ───────────────────────────────────────────────────
console.log("--- SYNC_IF_NEWER: scripts/ ---");

// T-20260921-010: the two AGENTS.md-locked core scripts. A project-side fork with
// a bumped @version used to fall through every restore branch into a silent OK.
// v1.116.0: the constant hoisted to the --audit-core-deltas block near the CLI
// front (top of file) — the legacy scan consumes the same list; no behavior change.

// G11: Auto-discover script subdirectories from template instead of hardcoding.
// v1.50.0 (Design Gate delivery repair, spec docs/designs/2026-09-25-registry-policy-completeness-design.md
// W5 follow-up): the walk is now fully recursive — the flat one-level walk could
// not reach second-level template dirs (helpers/registries/*), so
// golden-reference-loader's transitive imports shipped broken in every project
// upgrade. Exclusions preserved: dot-dirs, node_modules, temp.
const tplScriptsRoot = join(commonDir, "scripts");
// v1.95.0 (R1, T-20261108-007): the variant overlay joins the delivery walk —
// variant-preferred precedence (same rule as resolveTemplate). Subdirectory trees
// (templates/co-work/scripts/deck/) enumerate like any other level.
const variantScriptsRoot = join(templatesDir, "scripts");
const scriptSourceRoots = existsSync(variantScriptsRoot) ? [variantScriptsRoot, tplScriptsRoot] : [tplScriptsRoot];
const scriptSourceMap = new Map<string, string>();
for (const srcRoot of scriptSourceRoots) {
  for (const rel of collectScriptFiles(srcRoot, dryTag)) {
    if (!scriptSourceMap.has(rel)) scriptSourceMap.set(rel, srcRoot);
  }
}

/** Collect every template .ts file under `root` as `scripts/<relPath>` entries. */
function collectScriptFiles(root: string, dryTag: string): string[] {
  const found: string[] = [];
  const walk = (dir: string, rel: string): void => {
    let entries: string[] = [];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.startsWith(".") || entry === "node_modules" || entry === "temp") continue;
      const fullPath = join(dir, entry);
      let stat: Stats;
      try {
        stat = statSync(fullPath);
      } catch {
        continue;
      }
      if (stat.isDirectory()) {
        walk(fullPath, rel ? `${rel}/${entry}` : entry);
      } else if (stat.isFile() && (entry.endsWith(".ts") || entry.endsWith(".py"))) {
        // v1.118.0 (§4.6 a): `.py` joins the walk — version-gated through its
        // `@version` docstring line (extractScriptVersion reads the same token).
        found.push(rel ? `${rel}/${entry}` : entry);
      }
    }
  };
  walk(root, "");
  return found.sort();
}

/** Script paths a lane walked and left alone because the variant declares them scaffold-only. */
const scaffoldOnlyScripts = new Set<string>();

for (const [rel, relSourceRoot] of [...scriptSourceMap.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  // v1.115.0: --surfaces claim-class gate — the pass id matches resolveClaim's scripts/** branch.
  if (surfacesBlocked("SYNC_IF_NEWER: scripts/")) {
    console.log("  withheld — --surfaces selection does not include 'SYNC_IF_NEWER: scripts/'");
    break;
  }
  const relPath = `scripts/${rel}`;
  if (!claimAllowsScriptDelivery(relPath, variant, delivery)) {
    if (isScaffoldOnly(relPath, variant, delivery)) scaffoldOnlyScripts.add(relPath);
    continue;
  }
  const tplFile = join(relSourceRoot, rel);
  const projFile = join(projectDir, relPath);
  const tplVer = extractScriptVersion(tplFile);
  if (!tplVer) {
    // C-E (T-20261110-012, DEC-20261110-04 PR-3): the skip used to be silent —
    // an unversioned template script can never pass this version gate.
    console.log(`  SKIP (no version): ${relPath}`);
    recordDecision(
      relPath,
      "SYNC",
      "SYNC_IF_NEWER: scripts/",
      "UNVERSIONED_SKIP",
      "template script carries no @version header — the SYNC_IF_NEWER gate cannot deliver it; add @version template-side",
    );
    continue;
  }
  const projVer = extractScriptVersion(projFile);
  if (!existsSync(projFile)) {
    if (!scriptRowGate(relPath)) continue; // delivery-riding R2 fail-loud: no upstream registry row
    console.log(`  NEW   ${relPath}  (none) → ${tplVer}`);
    if (!dryRun) {
      mkdirSync(dirname(projFile), { recursive: true });
      copyFileSync(tplFile, projFile);
      reconcileScriptRegistry(relPath);
    }
    recordDecision(relPath, "SYNC", "SYNC_IF_NEWER: scripts/", "NEW", `delivered (none) → ${tplVer}`);
    noteDelivered(relPath);
    console.log(`  ${dryTag}COPIED: ${relPath}`);
    syncChanged++;
  } else if (semverGt(tplVer, projVer)) {
    if (!scriptRowGate(relPath)) continue; // delivery-riding R2 fail-loud: no upstream registry row
    // D2 matrix: a version-gated whole-content overwrite escalates committed
    // project evolution (PROJECT_EVOLVED vs the delivered baseline + template
    // changed) to a CONFLICT (ERROR) disposition — default SKIP.
    const deliverable = readFileSync(tplFile, "utf8");
    const proceeded = evolvedDeliveryGuard({
      rel: relPath,
      policy: "SYNC",
      pass: "SYNC_IF_NEWER: scripts/",
      projectFile: projFile,
      deliverableContent: deliverable,
      onConflictSkip: () => {
        console.log(
          `  ⏭️  CONFLICT DISPOSITION (SKIP): ${relPath}  ${projVer} → ${tplVer}  — project-evolved since the last delivery AND template changed; project copy PRESERVED (non-zero exit at completion)`,
        );
        console.log(
          "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
        );
      },
    });
    if (!proceeded) continue;
    // G05: Warn if project file has local modifications.
    if (isLocallyModified(projFile)) {
      console.log(
        `  ⚠️  CONFLICT ${relPath}  ${projVer} → ${tplVer}  (local modifications exist — template will overwrite)`,
      );
      recordDecision(
        relPath,
        "SYNC",
        "SYNC_IF_NEWER: scripts/",
        "CONFLICT",
        `${projVer} → ${tplVer} — uncommitted local modifications overwritten (apply refuses a dirty tree until they are committed)`,
        priorBaselines[relPath],
        "WARN",
      );
    } else {
      console.log(`  UPDATE ${relPath}  ${projVer} → ${tplVer}`);
      recordDecision(
        relPath,
        "SYNC",
        "SYNC_IF_NEWER: scripts/",
        "ADOPT",
        `${projVer} → ${tplVer} — version-gated delivery over the delivered baseline`,
        priorBaselines[relPath],
      );
    }
    if (!dryRun) {
      copyFileSync(tplFile, projFile);
      reconcileScriptRegistry(relPath);
    }
    noteDelivered(relPath);
    console.log(`  ${dryTag}COPIED: ${relPath}`);
    syncChanged++;
  } else if (tplVer === projVer && fileHash(tplFile) !== fileHash(projFile)) {
    if (!scriptRowGate(relPath)) continue; // delivery-riding R2 fail-loud: no upstream registry row
    // v1.17.2 drift reconciliation: equal version but content differs means a
    // locally forked core script that upgrades could never see (version-gated
    // sync skipped it forever — found across Projects/co-* on 2026-08-29 with
    // 11 drifted forks in a single project). Core scripts are canonical: the
    // template copy wins, unconditionally (the integrity rule "core scripts
    // must not be modified" already forbids the local fork).
    // E2 (DEC-20261111-01 D4): a restore never drops LOCAL-PATCH markers.
    // E3 (PR-B): non-core scripts restore only on baseline / vintage provenance (INFO), an
    // unproven fork is CONFLICT (ERROR). Locked core scripts keep the unconditional restore.
    if (CORE_LOCKED_SCRIPTS.includes(relPath)) {
      if (markerLossBlocks(relPath, "SYNC", "SYNC_IF_NEWER: scripts/", projFile, readFileSync(tplFile, "utf8")))
        continue;
      console.log(
        `  ⚠️  DRIFT (restored to canonical) ${relPath}  ${projVer} (content differs from L1 at same version — ADR-0085 D3)`,
      );
      // D3 decision log: the canonical restore is sanctioned (ADR-0085 D3) but
      // always worth reading — DRIFT_RESTORED (WARN).
      // v1.116.0 (U-20261122-011): the unconditional canonical restore is a
      // deliver path over differing project content — the unmarked fork lines it
      // discards are named (the marker-loss override case is already listed by
      // the guard's own ADOPT row; one listing per path per run).
      const evSuffix = evictionSuffix(
        relPath,
        "SYNC",
        "SYNC_IF_NEWER: scripts/",
        readFileSync(projFile, "utf8"),
        readFileSync(tplFile, "utf8"),
      );
      recordDecision(
        relPath,
        "SYNC",
        "SYNC_IF_NEWER: scripts/",
        "DRIFT_RESTORED",
        `${projVer} equal-version content drift — restored to canonical (ADR-0085 D3 integrity rule)${evSuffix}`,
        priorBaselines[relPath],
      );
    } else if (
      !equalVersionRestore(relPath, "SYNC", "SYNC_IF_NEWER: scripts/", projFile, readFileSync(tplFile, "utf8"), projVer)
    ) {
      continue;
    }
    if (!dryRun) {
      copyFileSync(tplFile, projFile);
      reconcileScriptRegistry(relPath);
      noteDelivered(relPath);
    }
    console.log(`  ${dryTag}COPIED: ${relPath}`);
    syncChanged++;
  } else if (CORE_LOCKED_SCRIPTS.includes(relPath) && projVer !== tplVer) {
    if (!scriptRowGate(relPath)) continue; // delivery-riding R2 fail-loud: no upstream registry row
    // T-20260921-010 (review H-4): a version-bumped fork of a locked core script
    // (project @version != template @version in either direction) matched no
    // restore branch above and printed OK forever — the fork survived every
    // future upgrade. AGENTS.md "Pluggable Variant Audit Hooks" forbids
    // modifying dev-sync.ts / audit.ts in L2 projects: the canonical template
    // copy wins, loudly. E2 (DEC-20261111-01 D4): a marked fork is MARKER_LOSS
    // (ERROR) instead of being erased — surfaces the project's own gate.
    if (markerLossBlocks(relPath, "SYNC", "SYNC_IF_NEWER: scripts/", projFile, readFileSync(tplFile, "utf8"))) continue;
    console.log(
      `  ⚠️  CORE-SCRIPT FORK ${relPath}  project ${projVer} vs template ${tplVer} — locked core script must not be modified; restored to canonical`,
    );
    // v1.116.0 (U-20261122-011): deliver path over differing project content —
    // name the discarded fork lines (dedupe keeps the guard's ADOPT listing the
    // only one when an adopt grant already recorded it).
    const evSuffix = evictionSuffix(
      relPath,
      "SYNC",
      "SYNC_IF_NEWER: scripts/",
      readFileSync(projFile, "utf8"),
      readFileSync(tplFile, "utf8"),
    );
    recordDecision(
      relPath,
      "SYNC",
      "SYNC_IF_NEWER: scripts/",
      "DRIFT_RESTORED",
      `locked core script fork (project ${projVer} vs template ${tplVer}) — restored to canonical${evSuffix}`,
      priorBaselines[relPath],
    );
    if (!dryRun) {
      copyFileSync(tplFile, projFile);
      reconcileScriptRegistry(relPath);
      noteDelivered(relPath);
    }
    console.log(`  ${dryTag}COPIED: ${relPath}`);
    syncChanged++;
  } else if (semverGt(projVer, tplVer)) {
    // E3 (PR-B): project-ahead — never delivered, recorded for backport. Locked core scripts
    // were handled by the restore arm above (they keep the both-directions restore).
    recordProjectAhead(relPath, "SYNC", "SYNC_IF_NEWER: scripts/", projVer, tplVer, readFileSync(tplFile, "utf8"));
  } else {
    console.log(`  OK     ${rel}  ${projVer}`);
    if (fileHash(tplFile) === fileHash(projFile)) noteParity(relPath); // A2
  }
}
console.log("");

// ── VARIANT SCRIPTS SYNC: scripts/<variant>/ ─────────────────────────────────
// Variant-specific scripts (scripts/<variant>/) are not part of the L1 common
// registry; sync them from templates/<variant>/scripts/<variant>/ so template
// improvements (e.g. handbook validation scripts) reach the project. Version-
// based where an @version header exists (line or JSDoc style); hash-based for
// unversioned files (template is canonical). Project-only files are preserved.
const variantScriptsSrc = join(templatesDir, "scripts", variant);
// v1.118.0 (§4.6 a): the variant-lane walk, as paths relative to templates/<variant>/scripts.
const seenVariantScriptsAll = new Set<string>();
if (existsSync(variantScriptsSrc)) {
  console.log(`--- VARIANT SCRIPTS: scripts/${variant}/ ---`);
  // v1.115.0: --surfaces claim-class gate — variant scripts/** carry the same
  // "SYNC_IF_NEWER: scripts/" claim class as the common pool (resolveClaim).
  if (surfacesBlocked("SYNC_IF_NEWER: scripts/")) {
    console.log("  withheld — --surfaces selection does not include 'SYNC_IF_NEWER: scripts/'");
  } else {
    const variantScriptsDst = join(projectDir, "scripts", variant);
    const seenVariantScripts = new Set<string>();
    const syncVariantScripts = (dir: string, rel: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === ".git" || entry.name === "node_modules" || entry.name === "temp") continue;
        const abs = join(dir, entry.name);
        const entryRel = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          syncVariantScripts(abs, entryRel);
        } else if (
          entry.isFile() &&
          (entry.name.endsWith(".ts") || entry.name.endsWith(".mjs") || entry.name.endsWith(".json"))
        ) {
          // .json included since 1.44.0: variant config files (atc-rulepack.json,
          // tsconfig.json) were scaffold-delivered but had no upgrade delivery
          // path, so post-scaffold template updates never reached live projects.
          // Unversioned .json flows through the hash-compare branch below.
          seenVariantScripts.add(entryRel);
          seenVariantScriptsAll.add(entryRel);
          const rel2 = `scripts/${variant}/${entryRel}`;
          if (!claimAllowsScriptDelivery(rel2, variant, delivery)) {
            if (isScaffoldOnly(rel2, variant, delivery)) scaffoldOnlyScripts.add(rel2);
            continue;
          }
          const projFile = join(projectDir, rel2);
          const tplVer = extractScriptVersion(abs);
          if (tplVer) {
            const projVer = existsSync(projFile) ? extractScriptVersion(projFile) : "";
            if (!existsSync(projFile)) {
              console.log(`  NEW   ${rel2}  (none) → ${tplVer}`);
              if (!dryRun) {
                mkdirSync(dirname(projFile), { recursive: true });
                copyFileSync(abs, projFile);
                reconcileScriptRegistry(rel2);
              }
              recordDecision(rel2, "SYNC", "VARIANT SCRIPTS", "NEW", `delivered (none) → ${tplVer}`);
              noteDelivered(rel2);
              console.log(`  ${dryTag}COPIED: ${rel2}`);
              syncChanged++;
            } else if (semverGt(tplVer, projVer)) {
              const deliverable = readFileSync(abs, "utf8");
              const proceeded = evolvedDeliveryGuard({
                rel: rel2,
                policy: "SYNC",
                pass: "VARIANT SCRIPTS",
                projectFile: projFile,
                deliverableContent: deliverable,
                onConflictSkip: () => {
                  console.log(
                    `  ⏭️  CONFLICT DISPOSITION (SKIP): ${rel2}  ${projVer} → ${tplVer}  — project-evolved since the last delivery AND template changed; project copy PRESERVED (non-zero exit at completion)`,
                  );
                  console.log(
                    "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
                  );
                },
              });
              // v1.114.0 (T-20261120-003): the guard-skip used to `return` out of the
              // recursive walk, aborting every remaining scripts/<variant>/ file in this
              // directory frame — no decision row, no copy, no CONFLICT/SKIP line for any
              // of them (the 2026-11-19 co-deck wave: only auto-calibrate.ts carried a
              // VARIANT SCRIPTS row; the .mjs/.json walk-only surfaces lost both channels).
              // A conflict-skip skips ONE file, not the walk — the overlay arm's
              // `if (proceeded)` shape, so the walk continues and every owned path gets
              // exactly one truthful row.
              if (proceeded) {
                if (isLocallyModified(projFile)) {
                  console.log(
                    `  ⚠️  CONFLICT ${rel2}  ${projVer} → ${tplVer}  (local modifications exist — template will overwrite)`,
                  );
                  recordDecision(
                    rel2,
                    "SYNC",
                    "VARIANT SCRIPTS",
                    "CONFLICT",
                    `${projVer} → ${tplVer} — uncommitted local modifications overwritten (apply refuses a dirty tree until they are committed)`,
                    priorBaselines[rel2],
                    "WARN",
                  );
                } else {
                  console.log(`  UPDATE ${rel2}  ${projVer} → ${tplVer}`);
                  recordDecision(
                    rel2,
                    "SYNC",
                    "VARIANT SCRIPTS",
                    "ADOPT",
                    `${projVer} → ${tplVer} — version-gated delivery over the delivered baseline`,
                    priorBaselines[rel2],
                  );
                }
                if (!dryRun) {
                  copyFileSync(abs, projFile);
                  reconcileScriptRegistry(rel2);
                  noteDelivered(rel2);
                }
                console.log(`  ${dryTag}COPIED: ${rel2}`);
                syncChanged++;
              }
            } else if (projVer === tplVer && fileHash(abs) !== fileHash(projFile)) {
              // E3 (PR-B): equal-version fork — restore only on baseline / vintage provenance.
              if (equalVersionRestore(rel2, "SYNC", "VARIANT SCRIPTS", projFile, readFileSync(abs, "utf8"), projVer)) {
                if (!dryRun) {
                  copyFileSync(abs, projFile);
                  reconcileScriptRegistry(rel2);
                  noteDelivered(rel2);
                }
                console.log(`  ${dryTag}COPIED: ${rel2}`);
                syncChanged++;
              }
            } else if (semverGt(projVer, tplVer)) {
              recordProjectAhead(rel2, "SYNC", "VARIANT SCRIPTS", projVer, tplVer, readFileSync(abs, "utf8"));
            } else {
              console.log(`  OK     ${rel2}  ${projVer}`);
              if (fileHash(abs) === fileHash(projFile)) noteParity(rel2); // A2
            }
          } else {
            // Unversioned file — template is canonical; compare by content hash.
            if (!existsSync(projFile)) {
              console.log(`  NEW   ${rel2}  (hash)`);
              if (!dryRun) {
                mkdirSync(dirname(projFile), { recursive: true });
                copyFileSync(abs, projFile);
              }
              recordDecision(rel2, "SYNC", "VARIANT SCRIPTS", "NEW", "delivered (hash-based, project copy absent)");
              noteDelivered(rel2);
              console.log(`  ${dryTag}COPIED: ${rel2}`);
              syncChanged++;
            } else if (fileHash(abs) !== fileHash(projFile)) {
              const deliverable = readFileSync(abs, "utf8");
              const proceeded = evolvedDeliveryGuard({
                rel: rel2,
                policy: "SYNC",
                pass: "VARIANT SCRIPTS",
                projectFile: projFile,
                deliverableContent: deliverable,
                onConflictSkip: () => {
                  console.log(
                    `  ⏭️  CONFLICT DISPOSITION (SKIP): ${rel2}  (unversioned, content changed) — project-evolved since the last delivery AND template changed; project copy PRESERVED (non-zero exit at completion)`,
                  );
                  console.log(
                    "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
                  );
                },
              });
              // v1.114.0 (T-20261120-003): same walk-abort fix as the versioned arm —
              // a guard-skip here also used to kill the whole recursive walk.
              if (proceeded) {
                if (isLocallyModified(projFile)) {
                  console.log(
                    `  ⚠️  CONFLICT ${rel2}  (unversioned, local modifications exist — template will overwrite)`,
                  );
                  recordDecision(
                    rel2,
                    "SYNC",
                    "VARIANT SCRIPTS",
                    "CONFLICT",
                    "unversioned hash change over uncommitted local modifications (apply refuses a dirty tree until they are committed)",
                    priorBaselines[rel2],
                    "WARN",
                  );
                } else {
                  console.log(`  UPDATE ${rel2}  (hash changed)`);
                  recordDecision(
                    rel2,
                    "SYNC",
                    "VARIANT SCRIPTS",
                    "ADOPT",
                    "unversioned hash-gated delivery over the delivered baseline",
                    priorBaselines[rel2],
                  );
                }
                if (!dryRun) copyFileSync(abs, projFile);
                noteDelivered(rel2);
                console.log(`  ${dryTag}COPIED: ${rel2}`);
                syncChanged++;
              }
            } else {
              console.log(`  OK     ${rel2}  (hash match)`);
              noteParity(rel2); // A2
            }
          }
        }
      }
    };
    syncVariantScripts(variantScriptsSrc, "");
    // Preserve project-only variant scripts (files in the project not in the template).
    const preserveVariantScripts = (dir: string, rel: string): void => {
      if (!existsSync(dir)) return;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === ".git" || entry.name === "node_modules" || entry.name === "temp") continue;
        const abs = join(dir, entry.name);
        const entryRel = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          preserveVariantScripts(abs, entryRel);
        } else if (
          entry.isFile() &&
          (entry.name.endsWith(".ts") || entry.name.endsWith(".mjs") || entry.name.endsWith(".json")) &&
          !seenVariantScripts.has(entryRel)
        ) {
          console.log(`  PRESERVE (project-only): scripts/${variant}/${entryRel}`);
        }
      }
    };
    preserveVariantScripts(variantScriptsDst, "");

    // T-20261012-001 completion (T-20261017-001 canary): variant OVERLAY top-level
    // scripts (templates/<variant>/scripts/*.ts, e.g. co-abap's
    // validate-abap-platform-parity.ts) had no upgrade delivery path — new-project
    // §6.6 delivers them at scaffold time, upgrades never did, so the variant's CI
    // job referencing the script failed with Module-not-found. Same NEW/UPDATE
    // semantics as the nested walk, delivered to project scripts/ root.
    const overlayScriptsTop = join(templatesDir, "scripts");
    if (existsSync(overlayScriptsTop)) {
      for (const entry of readdirSync(overlayScriptsTop, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
        const rel2 = `scripts/${entry.name}`;
        if (!claimAllowsScriptDelivery(rel2, variant, delivery)) {
          if (isScaffoldOnly(rel2, variant, delivery)) scaffoldOnlyScripts.add(rel2);
          continue;
        }
        const src = join(overlayScriptsTop, entry.name);
        const projFile = join(projectDir, rel2);
        const tplVer = extractScriptVersion(src);
        if (!tplVer) {
          // C-E: overlay arm — same silent-skip class as the common scripts walk.
          console.log(`  SKIP (no version): ${rel2}`);
          recordDecision(
            rel2,
            "SYNC",
            "VARIANT SCRIPTS",
            "UNVERSIONED_SKIP",
            "overlay script carries no @version header — cannot be version-gated or delivered; add @version template-side",
          );
          continue;
        }
        const projVer = existsSync(projFile) ? extractScriptVersion(projFile) : "";
        if (!existsSync(projFile)) {
          console.log(`  NEW   ${rel2}  (none) → ${tplVer}`);
          if (!dryRun) {
            mkdirSync(dirname(projFile), { recursive: true });
            copyFileSync(src, projFile);
          }
          recordDecision(rel2, "SYNC", "VARIANT SCRIPTS", "NEW", `delivered overlay script (none) → ${tplVer}`);
          noteDelivered(rel2);
          console.log(`  ${dryTag}COPIED: ${rel2}`);
          syncChanged++;
        } else if (semverGt(tplVer, projVer)) {
          const deliverable = readFileSync(src, "utf8");
          const proceeded = evolvedDeliveryGuard({
            rel: rel2,
            policy: "SYNC",
            pass: "VARIANT SCRIPTS",
            projectFile: projFile,
            deliverableContent: deliverable,
            onConflictSkip: () => {
              console.log(
                `  ⏭️  CONFLICT DISPOSITION (SKIP): ${rel2}  ${projVer} → ${tplVer}  — project-evolved since the last delivery AND template changed; project copy PRESERVED (non-zero exit at completion)`,
              );
              console.log(
                "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
              );
            },
          });
          if (proceeded) {
            if (isLocallyModified(projFile)) {
              console.log(
                `  ⚠️  CONFLICT ${rel2}  ${projVer} → ${tplVer}  (local modifications exist — template will overwrite)`,
              );
              recordDecision(
                rel2,
                "SYNC",
                "VARIANT SCRIPTS",
                "CONFLICT",
                `${projVer} → ${tplVer} — uncommitted local modifications overwritten (apply refuses a dirty tree until they are committed)`,
                priorBaselines[rel2],
                "WARN",
              );
            } else {
              console.log(`  UPDATE ${rel2}  ${projVer} → ${tplVer}`);
              recordDecision(
                rel2,
                "SYNC",
                "VARIANT SCRIPTS",
                "ADOPT",
                `${projVer} → ${tplVer} — version-gated delivery over the delivered baseline`,
                priorBaselines[rel2],
              );
            }
            if (!dryRun) copyFileSync(src, projFile);
            noteDelivered(rel2);
            console.log(`  ${dryTag}COPIED: ${rel2}`);
            // v1.114.0 (T-20261120-003): moved inside `if (proceeded)` — a
            // conflict-skipped overlay script never changed anything, so counting it
            // inflated the pass's changed-files summary.
            syncChanged++;
          }
        } else if (semverGt(projVer, tplVer)) {
          recordProjectAhead(rel2, "SYNC", "VARIANT SCRIPTS", projVer, tplVer, readFileSync(src, "utf8"));
        } else {
          console.log(`  OK     ${rel2}`);
        }
        // Auto-register the delivered top-level script (same contract as the
        // nested scan below): a delivered script without a row fails the
        // project's first verify-scripts (T-20261012-001 lesson).
        const regPath = join(projectDir, "scripts", "SCRIPTS.md");
        if (!dryRun && existsSync(regPath)) {
          const regText = readFileSync(regPath, "utf-8");
          if (!regText.split("\n").some((l) => l.includes(`\`${entry.name}\``))) {
            const ver = tplVer;
            appendRegistryRows(regPath, [
              `| \`${entry.name}\` | L2-only | ${ver} | active | Variant-delivered top-level script (auto-registered at upgrade, T-20261012-001) | —| L2-only | —|`,
            ]);
            console.log(`  📝 SCRIPTS.md: registered ${entry.name} (v${ver})`);
          }
        }
      }
    }

    // T-20261012-001: variant top-level/nested-delivered scripts need registry
    // rows in the project scripts/SCRIPTS.md — the L1 snapshot has no rows for
    // them (co-abap's sap-mcp-proxy.ts failed the project's first verify-scripts).
    // Append a row per delivered variant script the registry lacks, versioned
    // from the script's own @version header. Rows land at the end of the FIRST
    // registry table; source/layer stay L2-only (variant-delivered).
    const projectRegPath = join(projectDir, "scripts", "SCRIPTS.md");
    if (existsSync(projectRegPath)) {
      const reg = readFileSync(projectRegPath, "utf-8");
      const existingRows = new Set(
        reg
          .split("\n")
          .filter((l) => /^\|\s*`[A-Za-z0-9][A-Za-z0-9._/-]*`\s*\|/.test(l))
          .map((l) => l.split("|")[1]?.replace(/`/g, "").trim())
          .filter(Boolean) as Array<string>,
      );
      const missingRows: string[] = [];
      const scanVariantScripts = (dir: string, rel: string): void => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          const childRel = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) {
            if (e.name === "hooks" || e.name === "temp") continue;
            scanVariantScripts(join(dir, e.name), childRel);
            continue;
          }
          if (!e.name.endsWith(".ts")) continue;
          if (existingRows.has(childRel) || existingRows.has(e.name)) continue;
          const header = readFileSync(join(dir, e.name), "utf-8");
          const version = header.match(/@version\s+(\d+\.\d+\.\d+)/)?.[1] ?? "1.0.0";
          missingRows.push(
            `| \`${childRel}\` | L2-only | ${version} | active | Variant-delivered script (auto-registered at upgrade, T-20261012-001) | —| L2-only | —|`,
          );
        }
      };
      // v1.91.0 guard: projects without a scripts/<variant>/ directory (co-work's
      // variant scripts live at scripts/deck/, delivered via the top-level scripts/
      // passes) crashed this walk with a raw ENOENT (reproduced at v1.90.0 HEAD —
      // the block predates the external-deps wave; the guard is the minimal fix
      // that unblocks any dry-run/apply of such projects).
      if (existsSync(variantScriptsDst)) scanVariantScripts(variantScriptsDst, variant);
      // A dry run writes nothing: a dirtied registry would make the apply run refuse.
      if (missingRows.length > 0 && (dryRun || appendRegistryRows(projectRegPath, missingRows))) {
        console.log(
          `  📝 ${dryTag}SCRIPTS.md: registered ${missingRows.length} variant-delivered script(s) (T-20261012-001)`,
        );
      }
    }
    // Sync the variant SCRIPTS.md registry from the template.
    const variantRegSrc = join(variantScriptsSrc, "SCRIPTS.md");
    const variantRegDst = join(variantScriptsDst, "SCRIPTS.md");
    if (
      existsSync(variantRegSrc) &&
      claimAllowsScriptDelivery(`scripts/${variant}/SCRIPTS.md`, variant, delivery) &&
      (!existsSync(variantRegDst) || fileHash(variantRegSrc) !== fileHash(variantRegDst)) &&
      // E2 (DEC-20261111-01 D4): the registry overwrite never drops LOCAL-PATCH markers.
      !markerLossBlocks(
        `scripts/${variant}/SCRIPTS.md`,
        "SYNC",
        "VARIANT SCRIPTS",
        variantRegDst,
        readFileSync(variantRegSrc, "utf8"),
      )
    ) {
      console.log(`  UPDATE scripts/${variant}/SCRIPTS.md  (registry)`);
      // v1.91.1 mkdir guard: the project may not have a scripts/<variant>/ directory
      // at all (co-work's variant scripts live at scripts/deck/), so the dest dir
      // for this registry copy cannot be assumed. Node's copyfile ENOENT names the
      // SOURCE in `path` — the missing dest dir is the actual cause.
      if (!dryRun) mkdirSync(dirname(variantRegDst), { recursive: true });
      if (!dryRun) copyFileSync(variantRegSrc, variantRegDst);
      console.log(`  ${dryTag}COPIED: scripts/${variant}/SCRIPTS.md`);
      syncChanged++;
    }
    console.log("");
  }
}

// ── v1.118.0 (§4.6 a + b): script-lane coverage and registry-row lockstep ─────
// (a) Every file under the two script source roots that no lane placed is named
//     in an UNCLASSIFIED (WARN) row — a file the engine silently never visited
//     was the 2026-11-24 co-work deck gap.
// (b) One loop compares the @version of each script whose project copy equals
//     the template copy with its scripts/SCRIPTS.md row (a sub-registry governed
//     scripts/<variant>/ file only when that row exists). A
//     mismatch is reconciled once; a mismatch that remains is REGISTRY_DRIFT
//     (ERROR). Apply mode only — a dry run writes nothing to reconcile.
{
  for (const srcRoot of scriptSourceRoots) {
    for (const rawEntry of new Bun.Glob("**/*").scanSync({ cwd: srcRoot, absolute: false })) {
      // Bun.Glob yields `\`-separated paths on Windows; the lanes' keys (readdirSync +
      // name joins), the filters below and the decision row are POSIX-style. Without
      // this, every delivered script read as unplaced and nested registry files
      // were named UNCLASSIFIED on Windows (PR #2177 Windows CI).
      const entry = toPosixPath(rawEntry);
      if (entry.split("/").some((part) => part.startsWith(".") || part === "node_modules" || part === "temp")) continue;
      if (!existsSync(join(srcRoot, entry)) || statSync(join(srcRoot, entry)).isDirectory()) continue;
      const placedByCommonLane = scriptSourceMap.get(entry) === srcRoot;
      const placedByVariantLane = srcRoot === variantScriptsRoot && seenVariantScriptsAll.has(entry);
      if (placedByCommonLane || placedByVariantLane) continue;
      if (entry === "SCRIPTS.md" || entry.endsWith("/SCRIPTS.md")) continue; // registry files, not scripts
      // README.md / README_ko.md under scripts/ are documentation — a docs lane delivers them.
      if (/(^|[\\/])README(_[a-z]{2})?\.md$/.test(entry)) continue;
      if (isScaffoldOnly(`scripts/${entry}`, variant, delivery)) continue;
      recordDecision(
        `scripts/${entry}`,
        "SYNC",
        "SYNC_IF_NEWER: scripts/",
        "UNCLASSIFIED",
        "template file under a script source root that no script lane places (not .ts/.py in the common lane, not .ts/.mjs/.json/.py under scripts/<variant>/) — not delivered by this run; deliver it through an asset lane or register a delivery claim",
      );
      console.log(`  ❔ UNCLASSIFIED scripts/${entry} — no script lane places this file (not delivered)`);
    }
  }
  if (!dryRun) {
    const registryPath = join(projectDir, "scripts", "SCRIPTS.md");
    for (const [rel] of [...scriptSourceMap.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      if (isScaffoldOnly(`scripts/${rel}`, variant, delivery)) continue;
      const projFile = join(projectDir, "scripts", rel);
      const tplFile = join(scriptSourceMap.get(rel)!, rel);
      if (!existsSync(projFile) || fileHash(projFile) !== fileHash(tplFile)) continue;
      // No registry file: nothing to reconcile against (the registry itself is
      // not a script-lane deliverable) — not a drift of a delivered script.
      if (!existsSync(registryPath)) continue;
      let rowVersion = registryRowVersion(readFileSync(registryPath, "utf8"), rel);
      // A scripts/<variant>/ file needs no main row; only an existing one is checked.
      if (isSubRegistryGoverned(`scripts/${rel}`, variant) && (rowVersion === null || !extractScriptVersion(projFile)))
        continue;
      if (rowVersion === extractScriptVersion(projFile)) continue;
      reconcileScriptRegistry(`scripts/${rel}`);
      rowVersion = registryRowVersion(readFileSync(registryPath, "utf8"), rel);
      const fileVersion = extractScriptVersion(projFile);
      if (rowVersion !== fileVersion) {
        recordDecision(
          `scripts/${rel}`,
          "SYNC",
          "SYNC_IF_NEWER: scripts/",
          "REGISTRY_DRIFT",
          `file @version ${fileVersion} but scripts/SCRIPTS.md row ${rowVersion ?? "absent"} after reconciliation — bump the row template-side or remove the stale project row`,
        );
        console.log(`  ✗ REGISTRY DRIFT scripts/${rel} — file v${fileVersion}, registry row ${rowVersion ?? "absent"}`);
      }
    }
  }
}

if (scaffoldOnlyScripts.size > 0) {
  console.log(
    `SKIPPED (scaffold-only) ${scaffoldOnlyScripts.size} script file(s) — part of the project-owned application, never delivered by an upgrade`,
  );
  console.log("");
}

// ── Project asset allowlist (v1.16.0) ────────────────────────────────────────
// The project's own variant.json is the SSOT for which assets the project wants
// (skill_manifest.allowlist for skills/, agents[].file for agents/). Without
// this gate, add-if-missing delivery of NEW common assets (e.g. the 0.6.0
// i18n-specialist agent and i18n-* skills) landed in projects whose variant
// rosters never registered them — tripping audit-variant allowlist/parity
// failures on the project's very next audit. Existing project files are always
// updated (registration is only consulted for brand-new additions), and
// projects without a variant.json keep the ungated behavior.
function loadProjectAssetGate(): { skills: Set<string>; agents: Set<string> } | null {
  const gatePath = join(projectDir, "variant.json");
  if (!existsSync(gatePath)) return null;
  try {
    const v = JSON.parse(readFileSync(gatePath, "utf8"));
    const allow = Array.isArray(v?.skill_manifest?.allowlist) ? (v.skill_manifest.allowlist as string[]) : [];
    const skills = Array.isArray(v?.skills) ? (v.skills as Array<{ name?: string; file?: string }>) : [];
    const agents = Array.isArray(v?.agents) ? (v.agents as Array<{ file?: string }>) : [];
    if (allow.length === 0 && skills.length === 0 && agents.length === 0) return null;
    const skillNames = new Set(allow);
    for (const skill of skills) {
      if (skill.name) skillNames.add(skill.name);
      const fileName = (skill.file ?? "").replace(/^skills\//, "").replace(/\/SKILL\.md$/, "");
      if (fileName) skillNames.add(fileName);
    }
    return {
      skills: skillNames,
      agents: new Set(agents.map((a) => (a.file ?? "").replace(/^agents\//, "")).filter(Boolean)),
    };
  } catch {
    return null; // invalid JSON — don't let the gate break the upgrade
  }
}
const assetGate = loadProjectAssetGate();

// T-20260921-007 (review H-1): common_skills declared in docs/templates/common-contract.json
// are the fleet-standard set — the frozen variant.json allowlist of projects scaffolded
// before a common skill landed must not withhold it forever (handbook, handbook-sync-audit,
// i18n-audit never reached projects whose allowlist predated them). Contract skills bypass
// the gate below (add-if-missing only); the CONTRACT PARITY report tells the operator which
// project skill_manifest entries to refresh.
const contractCommonSkills: Set<string> = (() => {
  try {
    const contract = JSON.parse(readFileSync(join(workspaceRoot, "docs", "templates", "common-contract.json"), "utf8"));
    const skills = contract?.common_skills;
    return new Set(skills && typeof skills === "object" ? Object.keys(skills) : []);
  } catch {
    return new Set(); // unreadable contract — keep the strict gate rather than guess
  }
})();

// Skills the project's own variant.json deliberately registers in
// skill_manifest.variant_specific (v1.17.1) — the country-prune pass must not
// delete these even when the detected country doesn't match the skill's scope.
const projectManifestSkills: Set<string> = (() => {
  try {
    const v = JSON.parse(readFileSync(join(projectDir, "variant.json"), "utf8"));
    const list = Array.isArray(v?.skill_manifest?.variant_specific)
      ? (v.skill_manifest.variant_specific as Array<{ name?: string }>)
      : [];
    return new Set(list.map((e) => e.name ?? "").filter(Boolean));
  } catch {
    return new Set();
  }
})();

// ── Country-scoped skill LIFECYCLE RECORDS (v1.137.0, T-20261207-023) ─────────
// The COUNTRY-SCOPED SKILL PRUNE pass deletes a registry-listed skill's own
// directories for a non-matching project country, but the per-skill lifecycle
// record (docs/lifecycle/skills/<name>.md) rides the TEMPLATE TREE SYNC
// `WORKSPACE` claim — an add-if-missing seed that runs EARLIER in this file than
// that prune pass. Ungated, a region-neutral project kept the six KR records
// (co-deck/co-design/co-develop) and a project that deliberately deleted them got
// six TOMBSTONED (ERROR) rows on EVERY upgrade (co-work, observed 2026-12-07) —
// the engine forever re-offering files the project intentionally removed.
// The registry read is hoisted here (one SSOT read reused by the prune pass) and
// the withholding decision is shared with the scaffold pass via
// lib/country-scoped-skill-records.ts. Same KEEP safety rule: a skill declared in
// variant.json skill_manifest.variant_specific is adopted, so its record is kept.
const countryScopedSkillsRegistry: Record<string, string> = (() => {
  const schemaPath = join(workspaceRoot, "docs", "workspace-schema.json");
  if (!existsSync(schemaPath)) return {};
  try {
    return loadCountryScopedSkills(schemaPath);
  } catch (e) {
    console.log(`  WARN: could not parse docs/workspace-schema.json — country prune skipped (${(e as Error).message})`);
    return {};
  }
})();
const withheldCountrySkillRecords: Map<string, { skill: string; scopedCountry: string }> = new Map(
  countryScopedSkillRecordWithholding(countryScopedSkillsRegistry, detectedCountry, projectManifestSkills).map((r) => [
    r.rel,
    { skill: r.skill, scopedCountry: r.scopedCountry },
  ]),
);

// ── SYNC_IF_NEWER: agents/ ────────────────────────────────────────────────────
// Writes the template agent content over the project file, preserving the
// project's local `lifecycle:` frontmatter block (L3 governance records).
// Agent templates carry scaffold placeholders (`[Project Name]`, `<variant>`); render
// them so the drift compare and every write see what the scaffold produced — raw
// template text reverted substituted names on each upgrade.
// v1.81.0 (D9, T-20261028-013): the token render and the lifecycle-preserving
// write are split out on content so the stub-composed delivery path can feed
// composed bytes (not just a template file path) through the same arms.
function renderAgentTokens(content: string): string {
  return renderDeliveryTokens(content);
}

function writeAgentContentWithLifecycle(content: string, projFile: string): void {
  if (existsSync(projFile)) {
    writeFileSync(projFile, preserveLifecycleFrontmatter(content, readFileSync(projFile, "utf8")));
  } else {
    writeFileSync(projFile, content);
  }
}

console.log("--- SYNC_IF_NEWER: agents/ ---");
const tplAgentsDirs = [join(templatesDir, "agents"), join(commonDir, "agents")];
const seenAgents = new Set<string>();
for (const agentsDir of tplAgentsDirs) {
  // v1.115.0: --surfaces claim-class gate — the pass id matches resolveClaim's agents/** branch.
  if (surfacesBlocked("SYNC_IF_NEWER: agents/")) {
    console.log("  withheld — --surfaces selection does not include 'SYNC_IF_NEWER: agents/'");
    break;
  }
  if (!existsSync(agentsDir)) continue;
  for (const fname of readdirSync(agentsDir)) {
    if (!fname.endsWith(".md") || seenAgents.has(fname)) continue;
    if (fname === "README.md" || fname === "README_ko.md" || fname === "_COMMON.md") {
      console.log(`  PRESERVE (README): agents/${fname}`);
      seenAgents.add(fname);
      continue;
    }
    seenAgents.add(fname);
    const tplFile = join(agentsDir, fname);
    if (!statSync(tplFile).isFile()) continue;
    const rel = `agents/${fname}`;
    if (scaffoldSkip(rel)) continue;
    // v1.105.0 (R2, T-20261112-004): pre-delivery country guard — a country-scoped
    // common agent (registry from the schema pair, lib/country-scoped-agents.ts v1.1.0)
    // is SKIPPED for a non-matching detectedCountry instead of being delivered and then
    // post-pruned (the deliver-then-prune shape left a stale delivered baseline behind,
    // which re-fired TOMBSTONED (ERROR) on the next visit — caught by
    // upgrade-decision-log fixture). Absent project copy stays absent; decision row
    // CORRECTIVE/INFO; idempotent. The workspace-seed pass applies the same guard for
    // the agent's lifecycle record.
    if (agentsToPrune(loadCountryScopedAgents(), detectedCountry).some((a) => a.name === fname.replace(/\.md$/, ""))) {
      recordDecision(
        rel,
        "CORRECTIVE",
        "SYNC_IF_NEWER: agents/",
        "SKIP",
        `country-scoped agent withheld (non-matching detectedCountry: ${detectedCountry}) — scaffold-prune coverage mirrored at upgrade time (T-20261112-004)`,
        undefined,
        "INFO",
      );
      console.log(`  ${dryTag}SKIP   ${rel}  (country-scoped; project country: ${detectedCountry})`);
      continue;
    }
    const projFile = join(projectDir, rel);
    // T-20260924-003 R2.4 (spec 2026-09-25-inventory-decisions-batch-design):
    // template extends-stubs (variant pm.md, the 13 variant i18n-specialist.md)
    // resolve at scaffold/adopt time into self-contained project files. The
    // v1.35.0 equal-version drift reconciliation below compared the 8-line
    // template stub against the project's resolved full body and reported
    // `DRIFT (restored to canonical)` — an apply-mode upgrade clobbered the
    // project's 349-line resolved PM agent with the stub (proven by dry-run on
    // Projects/co-work). The stub itself never delivers through this pass.
    //
    // v1.75.0 (T-20261027-005 b): a stub dead-end also shielded the RESOLVED
    // counterpart from every delivery — the variant i18n-specialist.md stubs
    // left project copies frozen at their scaffold version, legacy per-platform
    // tier blocks included, which the post-soak ADR-0102 recursive
    // agent-quality check hard-FAILs. A stub's `extends:` target IS the
    // resolved template-side counterpart the scaffold wrote into the project,
    // so the pass now processes that target instead of skipping. MERGE_MANAGED
    // files (agents/pm.md) stay excluded: their body delivery is the MERGE
    // pass's contract, and a whole-file agents/ write would clobber
    // out-of-zone project content (the v1.49.0 clobber class).
    const rawTpl = readFileSync(tplFile, "utf8");
    let tplSource = tplFile;
    // D9 (T-20261028-013): when the template file is an extends-stub whose
    // target resolves, this variable carries the stub-composed content — the
    // exact bytes the scaffold (new-project §2.3b) and the adopt settling pass
    // wrote into the project. The version gate, drift compare, and delivery all
    // run against composed tokens so variant-scoped stub frontmatter (co-design
    // i18n `phases: [4]`, co-develop `phases: [5]`) exists on BOTH sides of the
    // compare instead of re-reading as permanent PROJECT_EVOLVED drift. The L1
    // common target itself never carries variant values — they live in the stub
    // frontmatter only. MERGE_MANAGED files stay excluded below (pm.md — the
    // MERGE pass owns the body).
    let stubComposed: string | null = null;
    if (isExtendsStub(rawTpl)) {
      const extendsPath = rawTpl.match(/^extends:[ \t]*(\S+)/m)?.[1] ?? "";
      // v1.127.0 (U-20261128-003): shared canonical extends resolution — the old
      // file-dir-relative math landed one ancestor short when an upgrade ran from
      // the skill-documented worktree layout, delivering raw stub bytes instead of
      // the composed persona. The resolver anchors `../`-pointers at the discovered
      // workspace root, then falls back to the exact legacy target, then the
      // convention path (identical to the legacy math at depth 2).
      const resolution = extendsPath
        ? resolveExtendsTarget({
            stubPath: tplFile,
            extendsRaw: extendsPath,
            projectRoot: projectDir,
          })
        : {
            target: null as string | null,
            source: null,
            candidates: [] as string[],
            searchedAncestors: [] as string[],
          };
      const resolvedTarget = resolution.target ?? "";
      if (!resolvedTarget || !existsSync(resolvedTarget) || MERGE_MANAGED_FILES.has(rel)) {
        console.log(`  STUB (resolved at scaffold): ${rel}`);
        // D3 decision log (STUB_SKIP, INFO): the stub never delivers — the
        // resolved project body is the content (the v1.49.0 clobber lesson).
        recordDecision(
          rel,
          "SYNC",
          "SYNC_IF_NEWER: agents/",
          "STUB_SKIP",
          "template extends-stub never delivers through this pass — resolved at scaffold" +
            (MERGE_MANAGED_FILES.has(rel) ? " (MERGE pass owns the body)" : ""),
        );
        // v1.80.0 (T-20261028-010): stub frontmatter scalar backfill. This
        // branch is the only path where a stub-shaped project file survives a
        // run untouched — the extends-target arm below either replaces the
        // frontmatter wholesale (fields present afterward) or preserves the
        // file under an explicit CONFLICT disposition. Frontmatter ownership
        // for stubs is template-side: fill MISSING top-level scalar
        // tier/version/last_updated from the template counterpart
        // (last_updated = the delivery date); bodies stay project-owned and
        // are never touched here (U-20261028-001). Idempotent — a stub whose
        // frontmatter already carries the fields is byte-identical (no write,
        // no decision row).
        if (existsSync(projFile)) {
          const backfill = backfillStubFrontmatter(
            readFileSync(projFile, "utf8"),
            rawTpl,
            new Date().toISOString().slice(0, 10),
          );
          if (backfill.changed) {
            console.log(
              `  ${dryTag}STUB FM BACKFILL: ${rel} — filled ${backfill.filled.join(", ")} (template counterpart; frontmatter only, body untouched)`,
            );
            if (!dryRun) {
              writeFileSync(projFile, backfill.content, "utf8");
              noteDelivered(rel);
            }
            recordDecision(
              rel,
              "SYNC",
              "SYNC_IF_NEWER: agents/",
              "STUB_FM_BACKFILL",
              `backfilled missing stub frontmatter scalar(s) ${backfill.filled.join(", ")} from the template counterpart (last_updated = delivery date) — frontmatter only, body untouched`,
            );
          }
          // D1 (v1.84.0, delivery-bookkeeping-engine design): surface the
          // backfill contract's sanctioned divergence. A stub `version` that
          // differs from its template counterpart is a deliberate pin —
          // backfill never overwrites it — but the divergence was invisible:
          // the decision log showed only the STUB skip. INFO, not WARN (a pin
          // is sanctioned); placed after the primary skip rows so a consumer
          // reading a path's first decision row still sees the verdict (same
          // placement rule as STUB_VERSION_BUMP_ADVICE). Repeat-per-run is
          // accepted (same as the existing advisory).
          const stubPinnedVersion = extractFrontmatterVersion(projFile);
          const counterpartVersion = rawTpl.match(/^version:[ \t]*["']?(\d+\.\d+\.\d+)/m)?.[1] ?? "";
          if (stubPinnedVersion && counterpartVersion && stubPinnedVersion !== counterpartVersion) {
            recordDecision(
              rel,
              "SYNC",
              "SYNC_IF_NEWER: agents/",
              "STUB_VERSION_DIVERGENCE",
              `stub version ${stubPinnedVersion} pinned vs counterpart ${counterpartVersion} — the MERGE pass backfills a NEWER counterpart version after a clean managed-body merge, so a surviving divergence means the merge was not clean or the project pin is ahead; bump the stub version to re-arm version-gated delivery, or adopt via --disposition adopt-template`,
            );
          }
        }
        continue;
      }
      // D9 (T-20261028-013): compose the stub over its extends target. If the
      // composer declines (no frontmatter / missing L1 — both unreachable here:
      // isExtendsStub passed and existsSync(resolvedTarget) passed), fall back
      // to the pre-1.81.0 behavior of delivering the target bytes.
      const composed = composeResolvedAgentContent(tplFile, resolvedTarget, variant);
      if (composed.composed) {
        stubComposed = composed.content;
        console.log(
          `  STUB → delivers composed extends target: ${relative(tplFile, resolvedTarget).replace(/\\/g, "/")} (stub frontmatter merged — D9)`,
        );
      } else {
        console.log(`  STUB → delivers extends target: ${relative(tplFile, resolvedTarget).replace(/\\/g, "/")}`);
      }
      tplSource = resolvedTarget;
    }
    // D9: the raw content this pass compares and delivers for this file — the
    // composed stub-over-target bytes for extends-stubs, the template bytes
    // otherwise. The version gate reads THIS content's frontmatter (the stub's
    // `version` wins in the composed merge), so the stub version ladder gates
    // stub-owned re-delivery; gating on the target's version instead would
    // re-adopt an unchanged file on every run once the ladders diverge.
    const tplContent = stubComposed ?? readFileSync(tplSource, "utf8");
    const tplContentVersion = tplContent.match(/^version:\s*["']?(\d+\.\d+\.\d+)/m)?.[1] ?? "";
    const deliverableContent = (): string => renderAgentTokens(tplContent);
    const deliverAgentContent = (): void => {
      if (!dryRun) writeAgentContentWithLifecycle(deliverableContent(), projFile);
    };
    const tplVer = tplContentVersion;
    if (!tplVer) {
      console.log(`  SKIP (no version): ${rel}`);
      continue;
    }
    const projVer = extractFrontmatterVersion(projFile);
    if (!existsSync(projFile)) {
      // D2 (U-20261028-001): tombstone guard before the copy — a deleted,
      // previously delivered agent is not silently re-delivered.
      if (tombstoneSkip(rel, "SYNC", "SYNC_IF_NEWER: agents/")) continue;
      if (assetGate && !assetGate.agents.has(fname)) {
        console.log(`  SKIP (not in variant.json agent registry): ${rel}`);
        recordDecision(
          rel,
          "SYNC",
          "SYNC_IF_NEWER: agents/",
          "SKIP",
          "not in the variant.json agent registry — new-asset injection withheld",
        );
        continue;
      }
      console.log(`  NEW   ${rel}  (none) → ${tplVer}`);
      if (!dryRun) {
        mkdirSync(dirname(projFile), { recursive: true });
        writeAgentContentWithLifecycle(deliverableContent(), projFile);
      }
      recordDecision(rel, "SYNC", "SYNC_IF_NEWER: agents/", "NEW", `delivered (none) → ${tplVer}`);
      noteDelivered(rel);
      console.log(`  ${dryTag}COPIED: ${rel}`);
      syncChanged++;
    } else if (!projVer) {
      console.log(`  UPDATE ${rel}  (no version) → ${tplVer}`);
      deliverAgentContent();
      recordDecision(
        rel,
        "SYNC",
        "SYNC_IF_NEWER: agents/",
        "UPDATE",
        "project copy carried no frontmatter version — template copy delivered",
        priorBaselines[rel],
      );
      noteDelivered(rel);
      console.log(`  ${dryTag}COPIED: ${rel}`);
      syncChanged++;
    } else if (semverGt(tplVer, projVer)) {
      // D2 matrix: version-gated agents/ delivery over committed project
      // evolution (PROJECT_EVOLVED + template changed) escalates to CONFLICT
      // (ERROR) — default SKIP. D4 (U-20261028-001): agents/ bodies are
      // template-canonical, so the EVOLVED (WARN) + deliver row is also
      // reclassified to CONFLICT (ERROR) regardless of templateChanged —
      // equal-version and version-gated arms behave identically for agents/.
      const deliverable = deliverableContent();
      if (stubComposed !== null) stubComposedDriftRels.add(rel);
      const proceeded = evolvedDeliveryGuard({
        rel,
        policy: "SYNC",
        pass: "SYNC_IF_NEWER: agents/",
        projectFile: projFile,
        deliverableContent: deliverable,
        agentsOwnership: true,
        onConflictSkip: () => {
          console.log(
            `  ⏭️  CONFLICT DISPOSITION (SKIP): ${rel}  ${projVer} → ${tplVer}  — project-evolved since the last delivery (agents/ version-gated delivery is CONFLICT (ERROR) regardless of templateChanged — D4); project copy PRESERVED (non-zero exit at completion)`,
          );
          console.log(
            "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
          );
        },
      });
      if (!proceeded) continue;
      // G05: Warn if project file has local modifications.
      if (isLocallyModified(projFile)) {
        console.log(
          `  ⚠️  CONFLICT ${rel}  ${projVer} → ${tplVer}  (local modifications exist — template will overwrite)`,
        );
        recordDecision(
          rel,
          "SYNC",
          "SYNC_IF_NEWER: agents/",
          "CONFLICT",
          `${projVer} → ${tplVer} — uncommitted local modifications overwritten (apply refuses a dirty tree until they are committed)`,
          priorBaselines[rel],
          "WARN",
        );
      } else {
        console.log(`  UPDATE ${rel}  ${projVer} → ${tplVer}`);
        recordDecision(
          rel,
          "SYNC",
          "SYNC_IF_NEWER: agents/",
          "ADOPT",
          `${projVer} → ${tplVer} — version-gated delivery over the delivered baseline (lifecycle block preserved)`,
          priorBaselines[rel],
        );
      }
      if (!dryRun) deliverAgentContent();
      noteDelivered(rel);
      console.log(`  ${dryTag}COPIED: ${rel}`);
      syncChanged++;
    } else if (stubComposed === null && semverGt(projVer, tplVer) && !dispositionAdopts(rel)) {
      // E3 (PR-B): the project agent is AHEAD of the template — never restored over a newer
      // project copy; recorded for backport (an explicit adopt grant falls through to the
      // drift arm below and delivers, as before). Extends-stub deliveries (D9) keep the drift
      // arm: the composed stub version can sit below the bare extends-target's version, so a
      // pre-D9 bare-target copy reads "ahead" numerically yet must still heal to composed bytes.
      recordProjectAhead(rel, "SYNC", "SYNC_IF_NEWER: agents/", projVer, tplVer, deliverableContent());
    } else if (lifecyclelessText(deliverableContent()) !== lifecyclelessText(readFileSync(projFile, "utf8"))) {
      // v1.35.0 drift reconciliation (T-20260920-002): equal frontmatter version
      // but lifecycle-stripped content differs — the same version-gated skip that
      // v1.17.2 fixed for scripts/ (i18n-specialist's 2026-09-15 codex-tier update
      // shipped without a version bump and never reached six projects). Agents are
      // canonical like core scripts; the project lifecycle block stays preserved
      // by writeAgentContentWithLifecycle, so the comparison strips it on both sides.
      // v1.75.0 (T-20261027-005 b): focused comparison first — when the ONLY
      // content difference is a legacy-to-scalar tier block, the drift is pure
      // ADR-0102 normalization debt and the template copy delivers with a
      // dedicated TIER DRIFT verdict (deliver, never skip: ADR-0085 D3 leaves
      // genuine same-version content drift to the canonical restore above).
      const projRaw = readFileSync(projFile, "utf8");
      const rendered = deliverableContent();
      // U-007(C) (design 2026-12-09-delivery-truthfulness-… §D): ANY composed
      // extends-stub agent may serialize identical YAML fields in a different
      // order while project-maintained dates advance (this started as the
      // i18n-specialist special case). Only suppress the false conflict when
      // strict parsing proves the remaining content equivalent; the project file
      // and its existing delivery baseline stay untouched.
      if (stubComposed !== null && !isLocallyModified(projFile) && equivalentComposedAgent(rendered, projRaw)) {
        recordDecision(
          rel,
          "SYNC",
          "SYNC_IF_NEWER: agents/",
          "SKIP",
          "semantically equivalent composed stub agent; project file and delivery baseline preserved (frontmatter ordering and project dates only)",
          priorBaselines[rel],
          "INFO",
        );
        console.log(`  ✅ EQUIVALENT (preserved): ${rel} — semantic content matches; project file and dates unchanged`);
        continue;
      }
      const tierNorm = normalizeAgentTierFrontmatter(projRaw, rendered);
      const tierOnlyDrift = tierNorm.legacy && lifecyclelessText(tierNorm.content) === lifecyclelessText(rendered);
      // D6: a stub-composed file reaching the drift arm re-delivers composed
      // bytes on the next apply — the would-revert inventory needs the path.
      if (stubComposed !== null) stubComposedDriftRels.add(rel);
      const cls = classifyCandidate(rel, projFile, rendered)!;
      // v1.125.0 (design docs/designs/2026-11-27-version-advance-lane-coverage-design.md
      // §4.1 row 1): UNTOUCHED — the project file still equals its delivered
      // baseline — means the content difference is TEMPLATE-side. Route through
      // the shared S1 helper with delivery hooks (rendered/composed bytes via the
      // lifecycle-preserving writer) so the verdict is SYNC_TEMPLATE_ADVANCE (INFO)
      // instead of a DRIFT_RESTORED (WARN) mislabel, and the arm gains the
      // helper's uncommitted-edit CONFLICT guard. PROJECT_EVOLVED / NO_BASELINE /
      // tier-only keep their documented dispositions below (D2/D4/ADR-0102).
      if (!tierOnlyDrift && cls.state === "UNTOUCHED") {
        const advanced = resolveEqualVersionDrift(rel, "SYNC_IF_NEWER: agents/", tplFile, projFile, {
          deliverable: rendered,
          tplContent: rendered,
          write: deliverAgentContent,
        });
        if (advanced === "delivered") syncChanged++;
        // D9 stub version-bump advisory rides the advance too — a stub-owned
        // field changed template-side without a stub `version` bump (same
        // placement rule: after the primary verdict row).
        if (stubComposed !== null && cls.templateChanged) {
          recordDecision(
            rel,
            "SYNC",
            "SYNC_IF_NEWER: agents/",
            "STUB_VERSION_BUMP_ADVICE",
            "stub-owned fields changed template-side without a stub `version` bump — bump the stub version in the port PR so future changes re-deliver as version-gated ADOPT (design D9/Q5, advisory)",
            priorBaselines[rel],
            "INFO",
          );
        }
        continue;
      }
      // D2 matrix (agents/ equal-version row): a PROJECT_EVOLVED file — content
      // differing from BOTH the delivered baseline and today's template — is a
      // CONFLICT (ERROR) disposition regardless of which side moved (restoring
      // "canonical" over evolved content is not self-evidently right). Baseline-
      // clean files route to the SYNC_TEMPLATE_ADVANCE helper arm above.
      let proceed = true;
      let verdict: DecisionVerdict = "DRIFT_RESTORED";
      let severity: DeliveryDecision["severity"] = "WARN";
      let detail = `${projVer} equal-version content drift — restored to canonical (ADR-0085 D3)`;
      if (cls.state === "PROJECT_EVOLVED") {
        const granted = dispositionAdopts(rel);
        if (granted) {
          verdict = "ADOPT";
          severity = "INFO";
          detail =
            "equal-version drift on project-evolved content — template copy delivered via explicit --disposition adopt-template (decision recorded)";
        } else {
          proceed = false;
          verdict = "CONFLICT";
          severity = "ERROR";
          detail =
            "equal-version drift on project-evolved content — CONFLICT disposition: restore-to-canonical SKIPPED, project copy preserved";
        }
      } else if (cls.state === "NO_BASELINE") {
        // D4 (U-20261028-001): the NO_BASELINE equal-version restore keeps its
        // WARN degrade (the documented overwrite-policy §8 migration window),
        // but the decision detail must name it — the restore ran without
        // delivered-baseline proof that the project had not evolved the body.
        detail = `${projVer} equal-version content drift — restored to canonical (ADR-0085 D3); baseline absent — verify this restore against project intent (NO_BASELINE migration window, overwrite-policy design §8)`;
      } else if (tierOnlyDrift) {
        verdict = "ADOPT";
        severity = "INFO";
        detail = "tier-block-only drift normalized to the template scalar (ADR-0102, T-20261027-005 delivery)";
      }
      // E2 (DEC-20261111-01 D4): the canonical restore never drops LOCAL-PATCH markers.
      if (proceed && markerLossBlocks(rel, "SYNC", "SYNC_IF_NEWER: agents/", projFile, rendered)) continue;
      recordDecision(rel, "SYNC", "SYNC_IF_NEWER: agents/", verdict, detail, priorBaselines[rel], severity);
      // D9 stub version-bump advisory (design §10 Q5 — INFO-only this wave, no
      // validate-templates check): the composed expectation moved since the
      // last delivery while the version gate did NOT fire — stub-owned fields
      // changed template-side without the stub `version` bump that would have
      // made the change arrive as a normal version-gated ADOPT (design D9
      // rule). Recorded AFTER the primary verdict row so a consumer reading a
      // path's first decision row still sees the verdict, not the advisory.
      if (stubComposed !== null && cls.templateChanged) {
        recordDecision(
          rel,
          "SYNC",
          "SYNC_IF_NEWER: agents/",
          "STUB_VERSION_BUMP_ADVICE",
          "stub-owned fields changed template-side without a stub `version` bump — bump the stub version in the port PR so future changes re-deliver as version-gated ADOPT (design D9/Q5, advisory)",
          priorBaselines[rel],
          "INFO",
        );
      }
      if (!proceed) {
        console.log(
          `  ⏭️  CONFLICT DISPOSITION (SKIP): ${rel}  ${projVer}  — project-evolved since the last delivery (equal-version drift); project copy PRESERVED (non-zero exit at completion)`,
        );
        console.log(
          "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
        );
        continue;
      }
      if (tierOnlyDrift) {
        console.log(
          `  ⚠️  TIER DRIFT (normalized to template scalar) ${rel}  ${projVer}  (only difference is the legacy per-platform tier block — ADR-0102; template copy delivers)`,
        );
      } else {
        console.log(
          `  ⚠️  DRIFT (restored to canonical) ${rel}  ${projVer} (content differs from template at same version — ADR-0085 D3)`,
        );
      }
      if (!dryRun) deliverAgentContent();
      noteDelivered(rel);
      console.log(`  ${dryTag}COPIED: ${rel}`);
      syncChanged++;
    } else {
      console.log(`  OK     ${rel}  ${projVer}`);
    }
  }
}
// List project-only agents as PRESERVE
const projAgentsDir = join(projectDir, "agents");
if (existsSync(projAgentsDir)) {
  for (const fname of readdirSync(projAgentsDir)) {
    if (fname.endsWith(".md") && !seenAgents.has(fname)) {
      console.log(`  PRESERVE (project-only): agents/${fname}`);
      recordDecision(
        `agents/${fname}`,
        "PRESERVE",
        "SYNC_IF_NEWER: agents/",
        "SKIP",
        "project-only agent — no template counterpart, preserved",
      );
    }
  }
}
console.log("");

// ── SYNC_IF_NEWER: skills/ ────────────────────────────────────────────────────

// ── SYNC_IF_NEWER: skills/ ────────────────────────────────────────────────────
// v1.37.0: NEW/UPDATE copy the skill's WHOLE directory (template files overwrite
// same-named project files; project-only files are preserved). Equal-version
// skills get additive catch-up — missing files are delivered, same-version
// content differences are warned as DRIFT and left untouched. Before v1.37.0
// only skills/<name>/SKILL.md was delivered, so skill sub-files (references/,
// assets/, examples/) never reached existing projects after scaffolding.
console.log("--- SYNC_IF_NEWER: skills/ ---");
const tplSkillsDir = renderedTree(join(commonDir, "skills"));
const variantSkillsSrc = renderedTree(join(templatesDir, "skills"));
const seenSkills = new Set<string>();
// Recursively deliver template files missing from the project skill directory
// without overwriting anything that already exists (dry-run counts only).
// v1.38.0: generic recursive catch-up, shared by the common and variant skill passes
const catchUpDir = (srcRoot: string, dstRoot: string): { copied: number; drifted: string[] } => {
  let copied = 0;
  const drifted: string[] = [];
  const walk = (srcDir: string, dstDir: string): void => {
    const projSkillDir = dstRoot;
    void projSkillDir;
    for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
      const src = join(srcDir, entry.name);
      const dst = join(dstDir, entry.name);
      if (entry.isDirectory()) {
        if (!dryRun) mkdirSync(dst, { recursive: true });
        walk(src, dst);
      } else if (entry.isFile()) {
        if (scaffoldSkip(relative(projectDir, dst).replace(/\\/g, "/"))) continue;
        if (!existsSync(dst)) {
          if (!dryRun) copyFileSync(src, dst);
          copied++;
        } else if (fileHash(src) !== fileHash(dst)) {
          drifted.push(dst.slice(dstRoot.length + 1).replace(/\\/g, "/"));
        }
      }
    }
  };
  walk(srcRoot, dstRoot);
  return { copied, drifted };
};
const catchUpSkillDir = (skillName: string): { copied: number; drifted: string[] } =>
  catchUpDir(join(tplSkillsDir, skillName), join(projectDir, "skills", skillName));
/**
 * S1 — the content-aware equal-version gate (design
 * docs/designs/2026-11-26-skill-drift-structural-fixes-design.md §4.1). Both skills
 * lanes (common `SYNC_IF_NEWER: skills/` and VARIANT SKILLS) route every
 * same-version drifted file through here INSTEAD of the unconditional
 * DRIFT_PRESERVE row. Attribution against the delivery baseline:
 *
 *  1. isLocallyModified (pre-upgrade dirty set) → CONFLICT (WARN), no delivery:
 *     an uncommitted edit is by definition project-side (design guard 3; the
 *     version-gated arms' local-modification conflict semantics). This check runs
 *     FIRST because the pre-upgrade stash means the bytes ON DISK during the pass
 *     are the committed state — the dirty set, not the bytes, carries the truth
 *     about project-side work.
 *  2. NO baseline row, or project bytes ≠ baseline hash → DRIFT_PRESERVE
 *     (unchanged): a project-side difference wins, and unknown attribution keeps
 *     ADR-0085 D3's protective default (design §4.1 decision a). This ordering is
 *     also what keeps marker-bearing project work safe: a genuinely project-
 *     authored LOCAL-PATCH marker means the bytes left the baseline, so the file
 *     never reaches the delivery path at all (UR-2 stays protected — the
 *     equal-version arm never delivers what it cannot attribute).
 *  3. Positive attribution + clean tree → markerLossBlocks (design guard 1, run
 *     before any delivery exactly as the version-gated arms run it), then deliver
 *     the TEMPLATE copy of that one file verbatim, record SYNC_TEMPLATE_ADVANCE
 *     (INFO), and noteDelivered(rel) so the manifest flow re-hashes the delivered
 *     bytes and refreshes the baseline row — that refresh IS the re-stamp for
 *     equal versions (the version line already matches; design §4.1). Under
 *     hash-equality attribution the shared guard's UNTOUCHED rule classifies the
 *     file as carrying no project-authored content (its own doctrine: marker
 *     prose that came from the template may be dropped by the template), so the
 *     guard is defense in depth here — adopt grants and future baseline semantics
 *     still route through its single decision point. MERGE_MANAGED paths never
 *     enter this arm: managed-block files keep flowing through the MERGE pass,
 *     whose own markerLossBlocks and census gates are untouched by S1
 *     (interaction named per the dispatch contract).
 *
 * Returns "delivered" (sync accounting) or "preserved" (row recorded here).
 *
 * v1.125.0 (design docs/designs/2026-11-27-version-advance-lane-coverage-design.md
 *           §4.1): optional `hooks` extend the helper to lanes whose delivery is
 *           not a verbatim file copy — `deliverable` carries the exact bytes a
 *           delivery would write (token-rendered agents, composed stubs,
 *           rendered context.md), `tplContent` the marker-loss comparison
 *           source, `write` the lane's delivery writer (lifecycle-preserving
 *           agents write, rendered context write). Attribution is UNCHANGED —
 *           always the project file vs its delivered baseline via baselineKeyFor
 *           (path-aware: lifecycleless for agents/, raw bytes elsewhere) — so
 *           the skills call sites (:7532, :7827) passing no hooks are
 *           byte-identical. The agents (§4.1 row 1) and versioned-docs
 *           (§4.1 row 2) arms route through here with hooks; the scripts lane
 *           keeps equalVersionRestore and renames only the baseline-proven
 *           verdict (§4.1 row 3).
 */
function resolveEqualVersionDrift(
  rel: string,
  pass: string,
  tplFile: string,
  projFile: string,
  hooks?: {
    deliverable?: string;
    tplContent?: string;
    write?: () => void;
  },
): "delivered" | "preserved" {
  if (isLocallyModified(projFile)) {
    console.log(
      `  ⚠️  CONFLICT ${rel}  (same-version template advance withheld — uncommitted local modifications exist)`,
    );
    recordDecision(
      rel,
      "SYNC",
      pass,
      "CONFLICT",
      "SYNC_TEMPLATE_ADVANCE withheld — the project file has uncommitted local modifications (project-side by definition); commit/stash and re-run",
      priorBaselines[rel],
      "WARN",
    );
    return "preserved";
  }
  const baseline = priorBaselines[rel];
  let projectText = "";
  try {
    projectText = readFileSync(projFile, "utf8");
  } catch {
    /* drifted implies the file exists; unreadable → unattributable */
  }
  const attributed = baseline !== undefined && baselineKeyFor(rel, projectText) === baseline.hash;
  if (!attributed) {
    console.log(`  ⚠️  DRIFT (preserved) ${rel}  (same-version content differs — left untouched; ADR-0085 D3)`);
    recordDecision(
      rel,
      "SYNC",
      pass,
      "DRIFT_PRESERVE",
      "same-version content drift — project copy PRESERVED (ADR-0085 D3)",
      priorBaselines[rel],
    );
    return "preserved";
  }
  // Design guard 1 — markerLossBlocks runs before the delivery write, exactly as
  // the version-gated arms run it (records MARKER_LOSS/ADOPT itself; true = refused).
  // The marker source is the lane's comparison content: hooks.tplContent (rendered/
  // composed deliverable) when provided, the raw template file otherwise.
  if (markerLossBlocks(rel, "SYNC", pass, projFile, hooks?.tplContent ?? readFileSync(tplFile, "utf8")))
    return "preserved";
  if (!dryRun) {
    if (hooks?.write) hooks.write();
    else copyFileSync(tplFile, projFile);
  }
  console.log(
    `  ${dryTag}ADVANCE ${rel}  (same version, project bytes == delivered baseline → template-side edit delivers; SYNC_TEMPLATE_ADVANCE)`,
  );
  recordDecision(
    rel,
    "SYNC",
    pass,
    "SYNC_TEMPLATE_ADVANCE",
    "same-version content drift attributed TEMPLATE-side — the project file still equals its delivered baseline (hash match), so the un-bumped template edit delivers verbatim; noteDelivered refreshes the manifest baseline row (the equal-version re-stamp)",
    baseline,
  );
  if (!dryRun) noteDelivered(rel);
  return "delivered";
}
if (existsSync(tplSkillsDir)) {
  // v1.115.0: --surfaces claim-class gate — the pass id matches resolveClaim's skills/** branch.
  if (surfacesBlocked("SYNC_IF_NEWER: skills/")) {
    console.log("  withheld — --surfaces selection does not include 'SYNC_IF_NEWER: skills/'");
  } else
    for (const skillName of readdirSync(tplSkillsDir)) {
      const tplSkillFile = join(tplSkillsDir, skillName, "SKILL.md");
      if (!existsSync(tplSkillFile)) continue;
      seenSkills.add(skillName);
      if (scaffoldSkip(`skills/${skillName}/SKILL.md`)) continue;
      // v1.153.2: a skill the variant ships is the variant's — scaffolding overlays it on the common
      // copy, so only the VARIANT SKILLS pass delivers it. Delivering common here overwrote an
      // untouched variant copy (baseline match), which the variant pass then preserved as drift.
      if (existsSync(join(variantSkillsSrc, skillName, "SKILL.md"))) {
        console.log(`  SKIP (variant-owned — delivered by VARIANT SKILLS): skills/${skillName}/`);
        continue;
      }
      const projSkillFile = join(projectDir, "skills", skillName, "SKILL.md");
      const tplVer = extractFrontmatterVersion(tplSkillFile);
      const copyWholeSkillDir = (): void => {
        if (dryRun) return;
        mkdirSync(dirname(projSkillFile), { recursive: true });
        cpSync(join(tplSkillsDir, skillName), join(projectDir, "skills", skillName), {
          recursive: true,
          filter: scaffoldCopyFilter,
        });
      };
      if (tplVer) {
        const projVer = extractFrontmatterVersion(projSkillFile);
        if (!existsSync(projSkillFile)) {
          // D2 (U-20261028-001): tombstone guard before the whole-directory copy —
          // a deleted, previously delivered skill is not silently re-delivered.
          if (tombstoneSkip(`skills/${skillName}/SKILL.md`, "SYNC", "SYNC_IF_NEWER: skills/")) continue;
          const contractCommonDelivery =
            assetGate && !assetGate.skills.has(skillName) && contractCommonSkills.has(skillName);
          if (assetGate && !assetGate.skills.has(skillName) && !contractCommonDelivery) {
            console.log(`  SKIP (not in variant.json skill allowlist): skills/${skillName}/SKILL.md`);
            recordDecision(
              `skills/${skillName}/SKILL.md`,
              "SYNC",
              "SYNC_IF_NEWER: skills/",
              "SKIP",
              "not in the variant.json skill allowlist — new-asset injection withheld",
            );
            continue;
          }
          if (contractCommonDelivery) {
            console.log(
              `  ℹ️  contract common_skill delivered despite variant.json allowlist — refresh skill_manifest.allowlist to record it`,
            );
          }
          console.log(`  NEW   skills/${skillName}/SKILL.md  (none) → ${tplVer}`);
          copyWholeSkillDir();
          recordDecision(
            `skills/${skillName}/SKILL.md`,
            "SYNC",
            "SYNC_IF_NEWER: skills/",
            "NEW",
            `whole skill directory delivered (none) → ${tplVer}${contractCommonDelivery ? " (contract common_skill bypassed the allowlist)" : ""}`,
          );
          if (!dryRun) reconcileSkillLifecycleRecord(skillName, tplSkillFile, "SYNC_IF_NEWER: skills/"); // delivery-riding R1
          noteDelivered(`skills/${skillName}`);
          console.log(`  ${dryTag}COPIED: skills/${skillName}/ (whole directory)`);
          syncChanged++;
        } else if (semverGt(tplVer, projVer)) {
          // D2 matrix: version-gated whole-directory delivery over committed
          // project evolution escalates to CONFLICT (ERROR) — default SKIP.
          const deliverable = readFileSync(tplSkillFile, "utf8");
          const skillRel = `skills/${skillName}/SKILL.md`;
          const proceeded = evolvedDeliveryGuard({
            rel: skillRel,
            policy: "SYNC",
            pass: "SYNC_IF_NEWER: skills/",
            projectFile: projSkillFile,
            deliverableContent: deliverable,
            onConflictSkip: () => {
              console.log(
                `  ⏭️  CONFLICT DISPOSITION (SKIP): skills/${skillName}/  ${projVer || "(none)"} → ${tplVer}  — project-evolved since the last delivery AND template changed; whole-directory delivery SKIPPED, project copies PRESERVED (non-zero exit at completion)`,
              );
              console.log(
                "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
              );
            },
          });
          if (!proceeded) continue;
          // E2 (DEC-20261111-01 D4): the whole-directory copy overwrites every template file —
          // check every counterpart's marker count, not just SKILL.md.
          if (
            dirMarkerLossBlocks(
              `skills/${skillName}`,
              "SYNC",
              "SYNC_IF_NEWER: skills/",
              join(tplSkillsDir, skillName),
              join(projectDir, "skills", skillName),
            )
          )
            continue;
          // G05: Warn if project file has local modifications.
          if (isLocallyModified(projSkillFile)) {
            console.log(
              `  ⚠️  CONFLICT skills/${skillName}/SKILL.md  ${projVer || "(none)"} → ${tplVer}  (local modifications exist)`,
            );
            recordDecision(
              skillRel,
              "SYNC",
              "SYNC_IF_NEWER: skills/",
              "CONFLICT",
              `${projVer || "(none)"} → ${tplVer} — uncommitted local modifications overwritten by the whole-directory copy (apply refuses a dirty tree until they are committed)`,
              priorBaselines[skillRel],
              "WARN",
            );
          } else {
            console.log(`  UPDATE skills/${skillName}/SKILL.md  ${projVer || "(none)"} → ${tplVer}`);
            recordDecision(
              skillRel,
              "SYNC",
              "SYNC_IF_NEWER: skills/",
              "ADOPT",
              `${projVer || "(none)"} → ${tplVer} — version-gated whole-directory delivery over the delivered baseline`,
              priorBaselines[skillRel],
            );
          }
          copyWholeSkillDir();
          if (!dryRun) reconcileSkillLifecycleRecord(skillName, tplSkillFile, "SYNC_IF_NEWER: skills/"); // delivery-riding R1
          noteDelivered(`skills/${skillName}`);
          console.log(`  ${dryTag}COPIED: skills/${skillName}/ (whole directory)`);
          syncChanged++;
        } else {
          const { copied, drifted } = catchUpSkillDir(skillName);
          if (copied > 0) {
            console.log(
              `  CATCH-UP skills/${skillName}/  ${copied} missing file(s) delivered (same version ${projVer})`,
            );
            recordDecision(
              `skills/${skillName}/`,
              "SYNC",
              "SYNC_IF_NEWER: skills/",
              "NEW",
              `additive catch-up — ${copied} missing file(s) delivered at the same version ${projVer} (nothing overwritten)`,
            );
            noteDelivered(`skills/${skillName}`);
            syncChanged++;
          } else if (drifted.length === 0 && !semverGt(projVer, tplVer)) {
            console.log(`  OK     skills/${skillName}/SKILL.md  ${projVer}`);
          }
          // S1 (design docs/designs/2026-11-26-skill-drift-structural-fixes-design.md
          // §4.1): the content-aware gate owns the EQUAL-VERSION case only. A
          // project-ahead skill (projVer > tplVer) keeps the unconditional
          // DRIFT_PRESERVE rows — its version pins newer content, and delivering
          // the template copy over it would clobber exactly the project work the
          // PROJECT_AHEAD arm below exists to protect (vintage-pending fixture
          // regression proof: a seeded 99.0.0 baseline must never advance).
          if (semverGt(projVer, tplVer)) {
            for (const d of drifted) {
              console.log(
                `  ⚠️  DRIFT (preserved) skills/${skillName}/${d}  (same-version content differs — left untouched; ADR-0085 D3)`,
              );
              recordDecision(
                `skills/${skillName}/${d}`,
                "SYNC",
                "SYNC_IF_NEWER: skills/",
                "DRIFT_PRESERVE",
                "same-version content drift — project copy PRESERVED (ADR-0085 D3)",
                priorBaselines[`skills/${skillName}/${d}`],
              );
            }
          } else {
            for (const d of drifted) {
              if (
                resolveEqualVersionDrift(
                  `skills/${skillName}/${d}`,
                  "SYNC_IF_NEWER: skills/",
                  join(tplSkillsDir, skillName, d),
                  join(projectDir, "skills", skillName, d),
                ) === "delivered"
              ) {
                syncChanged++;
              }
            }
          }
          // E3 (PR-B): the additive catch-up above still ran; a project-ahead skill also gets the
          // PROJECT_AHEAD row (after the catch-up row).
          if (semverGt(projVer, tplVer)) {
            recordProjectAhead(
              `skills/${skillName}/SKILL.md`,
              "SYNC",
              "SYNC_IF_NEWER: skills/",
              projVer,
              tplVer,
              readFileSync(tplSkillFile, "utf8"),
            );
          }
        }
      } else {
        // No explicit version — compare by content hash
        const tplHash = fileHash(tplSkillFile);
        const projHash = fileHash(projSkillFile);
        if (!existsSync(projSkillFile)) {
          // D2 (U-20261028-001): tombstone guard before the whole-directory copy
          // (hash-based arm) — same refusal as the version-based NEW above.
          if (tombstoneSkip(`skills/${skillName}/SKILL.md`, "SYNC", "SYNC_IF_NEWER: skills/")) continue;
          const contractCommonDelivery =
            assetGate && !assetGate.skills.has(skillName) && contractCommonSkills.has(skillName);
          if (assetGate && !assetGate.skills.has(skillName) && !contractCommonDelivery) {
            console.log(`  SKIP (not in variant.json skill allowlist): skills/${skillName}/SKILL.md`);
            recordDecision(
              `skills/${skillName}/SKILL.md`,
              "SYNC",
              "SYNC_IF_NEWER: skills/",
              "SKIP",
              "not in the variant.json skill allowlist — new-asset injection withheld (hash-based)",
            );
            continue;
          }
          if (contractCommonDelivery) {
            console.log(
              `  ℹ️  contract common_skill delivered despite variant.json allowlist — refresh skill_manifest.allowlist to record it`,
            );
          }
          console.log(`  NEW   skills/${skillName}/SKILL.md  (hash-based)`);
          copyWholeSkillDir();
          recordDecision(
            `skills/${skillName}/SKILL.md`,
            "SYNC",
            "SYNC_IF_NEWER: skills/",
            "NEW",
            "whole skill directory delivered (hash-based, project copy absent)",
          );
          if (!dryRun) reconcileSkillLifecycleRecord(skillName, tplSkillFile, "SYNC_IF_NEWER: skills/"); // delivery-riding R1
          noteDelivered(`skills/${skillName}`);
          console.log(`  ${dryTag}COPIED: skills/${skillName}/ (whole directory)`);
          syncChanged++;
        } else if (tplHash !== projHash) {
          const deliverable = readFileSync(tplSkillFile, "utf8");
          const skillRel = `skills/${skillName}/SKILL.md`;
          const proceeded = evolvedDeliveryGuard({
            rel: skillRel,
            policy: "SYNC",
            pass: "SYNC_IF_NEWER: skills/",
            projectFile: projSkillFile,
            deliverableContent: deliverable,
            onConflictSkip: () => {
              console.log(
                `  ⏭️  CONFLICT DISPOSITION (SKIP): skills/${skillName}/  (content changed) — project-evolved since the last delivery AND template changed; whole-directory delivery SKIPPED, project copies PRESERVED (non-zero exit at completion)`,
              );
              console.log(
                "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
              );
            },
          });
          if (!proceeded) continue;
          // E2 (DEC-20261111-01 D4): the whole-directory copy overwrites every template file —
          // check every counterpart's marker count, not just SKILL.md.
          if (
            dirMarkerLossBlocks(
              `skills/${skillName}`,
              "SYNC",
              "SYNC_IF_NEWER: skills/",
              join(tplSkillsDir, skillName),
              join(projectDir, "skills", skillName),
            )
          )
            continue;
          console.log(`  UPDATE skills/${skillName}/SKILL.md  (content changed)`);
          recordDecision(
            skillRel,
            "SYNC",
            "SYNC_IF_NEWER: skills/",
            "ADOPT",
            "hash-gated whole-directory delivery over the delivered baseline",
            priorBaselines[skillRel],
          );
          copyWholeSkillDir();
          if (!dryRun) reconcileSkillLifecycleRecord(skillName, tplSkillFile, "SYNC_IF_NEWER: skills/"); // delivery-riding R1
          noteDelivered(`skills/${skillName}`);
          console.log(`  ${dryTag}COPIED: skills/${skillName}/ (whole directory)`);
          syncChanged++;
        } else {
          const { copied, drifted } = catchUpSkillDir(skillName);
          if (copied > 0) {
            console.log(`  CATCH-UP skills/${skillName}/  ${copied} missing file(s) delivered (hash match)`);
            recordDecision(
              `skills/${skillName}/`,
              "SYNC",
              "SYNC_IF_NEWER: skills/",
              "NEW",
              `additive catch-up — ${copied} missing file(s) delivered (hash match, nothing overwritten)`,
            );
            noteDelivered(`skills/${skillName}`);
            syncChanged++;
          } else if (drifted.length === 0) {
            console.log(`  OK     skills/${skillName}/SKILL.md  (hash match)`);
          }
          for (const d of drifted) {
            console.log(
              `  ⚠️  DRIFT (preserved) skills/${skillName}/${d}  (same-version content differs — left untouched; ADR-0085 D3)`,
            );
            recordDecision(
              `skills/${skillName}/${d}`,
              "SYNC",
              "SYNC_IF_NEWER: skills/",
              "DRIFT_PRESERVE",
              "same-version content drift — project copy PRESERVED (ADR-0085 D3)",
              priorBaselines[`skills/${skillName}/${d}`],
            );
          }
        }
      }
    }
}
// List project-only skills as PRESERVE
const projSkillsDir = join(projectDir, "skills");
if (existsSync(projSkillsDir)) {
  for (const skillName of readdirSync(projSkillsDir)) {
    if (!seenSkills.has(skillName) && existsSync(join(projSkillsDir, skillName, "SKILL.md"))) {
      console.log(`  PRESERVE (project-only): skills/${skillName}/`);
      recordDecision(
        `skills/${skillName}/`,
        "PRESERVE",
        "SYNC_IF_NEWER: skills/",
        "SKIP",
        "project-only skill — no template counterpart, preserved",
      );
    }
  }
}
console.log("");

// ── VARIANT SKILLS SYNC: skills/<variant>/ ───────────────────────────────────
// Variant-specific skills (skills/<variant>/) are not in the L1 common pool;
// mirror them from templates/<variant>/skills/<name>/ so skill improvements
// (e.g. handbook skill content) reach the project. Version/hash-based on the
// SKILL.md frontmatter; the whole skill directory is mirrored on update.
if (existsSync(variantSkillsSrc)) {
  console.log(`--- VARIANT SKILLS: skills/${variant}/ ---`);
  // v1.115.0: --surfaces claim-class gate — variant skills/** carry the same
  // "SYNC_IF_NEWER: skills/" claim class as the common pool (resolveClaim).
  if (surfacesBlocked("SYNC_IF_NEWER: skills/")) {
    console.log("  withheld — --surfaces selection does not include 'SYNC_IF_NEWER: skills/'");
  } else
    for (const skillName of readdirSync(variantSkillsSrc)) {
      const tplSkillFile = join(variantSkillsSrc, skillName, "SKILL.md");
      if (!existsSync(tplSkillFile)) continue;
      if (scaffoldSkip(`skills/${skillName}/SKILL.md`)) continue;
      const tplSkillDir = join(variantSkillsSrc, skillName);
      const projSkillDir = join(projectDir, "skills", skillName);
      const projSkillFile = join(projSkillDir, "SKILL.md");
      const tplVer = extractFrontmatterVersion(tplSkillFile);
      const projVer = existsSync(projSkillFile) ? extractFrontmatterVersion(projSkillFile) : "";
      const copySkillDir = (): void => {
        mkdirSync(projSkillDir, { recursive: true });
        // v1.37.0: recursive merge — the old two-level walk skipped files at
        // depth ≥ 3 (e.g. references/validation/*).
        cpSync(tplSkillDir, projSkillDir, { recursive: true, filter: scaffoldCopyFilter });
      };
      if (tplVer) {
        if (!existsSync(projSkillFile)) {
          // D2 (U-20261028-001): tombstone guard before the whole-directory copy —
          // variant skills follow the common skills pass's refusal semantics.
          if (tombstoneSkip(`skills/${skillName}/SKILL.md`, "SYNC", "VARIANT SKILLS")) continue;
          console.log(`  NEW   skills/${skillName}/SKILL.md  (none) → ${tplVer}`);
          if (!dryRun) copySkillDir();
          recordDecision(
            `skills/${skillName}/SKILL.md`,
            "SYNC",
            "VARIANT SKILLS",
            "NEW",
            `variant skill directory delivered (none) → ${tplVer}`,
          );
          if (!dryRun) reconcileSkillLifecycleRecord(skillName, tplSkillFile, "VARIANT SKILLS"); // delivery-riding R1
          noteDelivered(`skills/${skillName}`);
          console.log(`  ${dryTag}COPIED: skills/${skillName}/`);
          syncChanged++;
        } else if (semverGt(tplVer, projVer)) {
          const deliverable = readFileSync(tplSkillFile, "utf8");
          const skillRel = `skills/${skillName}/SKILL.md`;
          const proceeded = evolvedDeliveryGuard({
            rel: skillRel,
            policy: "SYNC",
            pass: "VARIANT SKILLS",
            projectFile: projSkillFile,
            deliverableContent: deliverable,
            onConflictSkip: () => {
              console.log(
                `  ⏭️  CONFLICT DISPOSITION (SKIP): skills/${skillName}/  ${projVer} → ${tplVer}  — project-evolved since the last delivery AND template changed; whole-directory delivery SKIPPED, project copies PRESERVED (non-zero exit at completion)`,
              );
              console.log(
                "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
              );
            },
          });
          if (!proceeded) continue;
          // E2 (DEC-20261111-01 D4): the whole-directory copy overwrites every template file —
          // check every counterpart's marker count, not just SKILL.md.
          if (dirMarkerLossBlocks(`skills/${skillName}`, "SYNC", "VARIANT SKILLS", tplSkillDir, projSkillDir)) continue;
          if (isLocallyModified(projSkillFile)) {
            console.log(
              `  ⚠️  CONFLICT skills/${skillName}/SKILL.md  ${projVer} → ${tplVer}  (local modifications exist — template will overwrite)`,
            );
            recordDecision(
              skillRel,
              "SYNC",
              "VARIANT SKILLS",
              "CONFLICT",
              `${projVer} → ${tplVer} — uncommitted local modifications overwritten by the whole-directory copy (apply refuses a dirty tree until they are committed)`,
              priorBaselines[skillRel],
              "WARN",
            );
          } else {
            console.log(`  UPDATE skills/${skillName}/SKILL.md  ${projVer} → ${tplVer}`);
            recordDecision(
              skillRel,
              "SYNC",
              "VARIANT SKILLS",
              "ADOPT",
              `${projVer} → ${tplVer} — version-gated variant-skill delivery over the delivered baseline`,
              priorBaselines[skillRel],
            );
          }
          if (!dryRun) copySkillDir();
          if (!dryRun) reconcileSkillLifecycleRecord(skillName, tplSkillFile, "VARIANT SKILLS"); // delivery-riding R1
          noteDelivered(`skills/${skillName}`);
          console.log(`  ${dryTag}COPIED: skills/${skillName}/`);
          syncChanged++;
        } else {
          // v1.38.0: equal-version catch-up, same policy as the common skills pass
          const { copied, drifted } = catchUpDir(tplSkillDir, projSkillDir);
          if (copied > 0) {
            console.log(
              `  CATCH-UP skills/${skillName}/  ${copied} missing file(s) delivered (same version ${projVer})`,
            );
            recordDecision(
              `skills/${skillName}/`,
              "SYNC",
              "VARIANT SKILLS",
              "NEW",
              `additive catch-up — ${copied} missing file(s) delivered at the same version ${projVer} (nothing overwritten)`,
            );
            noteDelivered(`skills/${skillName}`);
            syncChanged++;
          } else if (drifted.length === 0 && !semverGt(projVer, tplVer)) {
            console.log(`  OK     skills/${skillName}/SKILL.md  ${projVer}`);
          }
          // S1: same content-aware gate as the common skills lane (shared helper) —
          // equal-version case only; a project-ahead variant skill keeps the
          // unconditional preserve rows (see the common lane comment).
          // Pass id differs so the rows stay pass-comparable.
          if (semverGt(projVer, tplVer)) {
            for (const d of drifted) {
              console.log(
                `  ⚠️  DRIFT (preserved) skills/${skillName}/${d}  (same-version content differs — left untouched; ADR-0085 D3)`,
              );
              recordDecision(
                `skills/${skillName}/${d}`,
                "SYNC",
                "VARIANT SKILLS",
                "DRIFT_PRESERVE",
                "same-version content drift — project copy PRESERVED (ADR-0085 D3)",
                priorBaselines[`skills/${skillName}/${d}`],
              );
            }
          } else {
            for (const d of drifted) {
              if (
                resolveEqualVersionDrift(
                  `skills/${skillName}/${d}`,
                  "VARIANT SKILLS",
                  join(tplSkillDir, d),
                  join(projSkillDir, d),
                ) === "delivered"
              ) {
                syncChanged++;
              }
            }
          }
          if (semverGt(projVer, tplVer)) {
            recordProjectAhead(
              `skills/${skillName}/SKILL.md`,
              "SYNC",
              "VARIANT SKILLS",
              projVer,
              tplVer,
              readFileSync(tplSkillFile, "utf8"),
            );
          }
        }
      } else {
        const tplHash = fileHash(tplSkillFile);
        const projHash = existsSync(projSkillFile) ? fileHash(projSkillFile) : "";
        if (!existsSync(projSkillFile)) {
          // D2 (U-20261028-001): tombstone guard before the whole-directory copy
          // (variant, hash-based arm).
          if (tombstoneSkip(`skills/${skillName}/SKILL.md`, "SYNC", "VARIANT SKILLS")) continue;
          console.log(`  NEW   skills/${skillName}/SKILL.md  (hash)`);
          if (!dryRun) copySkillDir();
          recordDecision(
            `skills/${skillName}/SKILL.md`,
            "SYNC",
            "VARIANT SKILLS",
            "NEW",
            "variant skill directory delivered (hash-based, project copy absent)",
          );
          if (!dryRun) reconcileSkillLifecycleRecord(skillName, tplSkillFile, "VARIANT SKILLS"); // delivery-riding R1
          noteDelivered(`skills/${skillName}`);
          console.log(`  ${dryTag}COPIED: skills/${skillName}/`);
          syncChanged++;
        } else if (tplHash !== projHash) {
          const deliverable = readFileSync(tplSkillFile, "utf8");
          const skillRel = `skills/${skillName}/SKILL.md`;
          const proceeded = evolvedDeliveryGuard({
            rel: skillRel,
            policy: "SYNC",
            pass: "VARIANT SKILLS",
            projectFile: projSkillFile,
            deliverableContent: deliverable,
            onConflictSkip: () => {
              console.log(
                `  ⏭️  CONFLICT DISPOSITION (SKIP): skills/${skillName}/  (content changed) — project-evolved since the last delivery AND template changed; whole-directory delivery SKIPPED, project copies PRESERVED (non-zero exit at completion)`,
              );
              console.log(
                "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
              );
            },
          });
          if (!proceeded) continue;
          // E2 (DEC-20261111-01 D4): the whole-directory copy overwrites every template file —
          // check every counterpart's marker count, not just SKILL.md.
          if (dirMarkerLossBlocks(`skills/${skillName}`, "SYNC", "VARIANT SKILLS", tplSkillDir, projSkillDir)) continue;
          console.log(`  UPDATE skills/${skillName}/SKILL.md  (content changed)`);
          recordDecision(
            skillRel,
            "SYNC",
            "VARIANT SKILLS",
            "ADOPT",
            "hash-gated variant-skill delivery over the delivered baseline",
            priorBaselines[skillRel],
          );
          if (!dryRun) copySkillDir();
          if (!dryRun) reconcileSkillLifecycleRecord(skillName, tplSkillFile, "VARIANT SKILLS"); // delivery-riding R1
          noteDelivered(`skills/${skillName}`);
          console.log(`  ${dryTag}COPIED: skills/${skillName}/`);
          syncChanged++;
        } else {
          const { copied, drifted } = catchUpDir(tplSkillDir, projSkillDir);
          if (copied > 0) {
            console.log(`  CATCH-UP skills/${skillName}/  ${copied} missing file(s) delivered (hash match)`);
            recordDecision(
              `skills/${skillName}/`,
              "SYNC",
              "VARIANT SKILLS",
              "NEW",
              `additive catch-up — ${copied} missing file(s) delivered (hash match, nothing overwritten)`,
            );
            noteDelivered(`skills/${skillName}`);
            syncChanged++;
          } else if (drifted.length === 0) {
            console.log(`  OK     skills/${skillName}/SKILL.md  (hash match)`);
          }
          for (const d of drifted) {
            console.log(
              `  ⚠️  DRIFT (preserved) skills/${skillName}/${d}  (same-version content differs — left untouched; ADR-0085 D3)`,
            );
            recordDecision(
              `skills/${skillName}/${d}`,
              "SYNC",
              "VARIANT SKILLS",
              "DRIFT_PRESERVE",
              "same-version content drift — project copy PRESERVED (ADR-0085 D3)",
              priorBaselines[`skills/${skillName}/${d}`],
            );
          }
        }
      }
    }
  console.log("");
}

// ── VARIANT ASSET DIRS SYNC: any other top-level variant-owned directory ──────
// Some variants ship top-level asset directories beyond agents/skills/scripts/docs
// (e.g. co-safety's workflows/, regulations/, evidence-models/, industry-profiles/ —
// EHS workflow schemas, regulation YAMLs, evidence-record JSON schemas, industry
// profile configs). Those directories are project-owned in Projects/<name>/ and were
// historically synced to templates/<variant>/ only by a one-off manual `cp -r`
// during Phase B promotion (see templates/co-safety's own history) — with no upgrade
// path, a project scaffolded before such a directory existed in the template, or one
// missing it due to a promotion gap, never received it via `upgrade-project`. This
// section discovers any such directory generically (not hardcoded to co-safety) so
// the fix covers every current and future variant that grows one.
const VARIANT_ASSET_DIR_SKIP = new Set([
  "agents",
  "skills",
  "scripts",
  "docs",
  ".claude",
  ".gemini",
  ".agents",
  ".codex",
  ".hermes",
  ".git",
  ".github",
  ".githooks",
  "memory",
  "node_modules",
  // v1.138.0 (T-20261209-001, Defect 2): `.trail` is a tool-owned self-managed
  // surface (docs/self-managed-surfaces.json) whose three wiring files are
  // ADD_IF_MISSING on TEMPLATE TREE SYNC. Without this entry the new
  // templates/common enumeration below would announce it as a generic asset dir
  // and then skip all 3 files at the pass-identity filter — a misleading
  // COMMON DIR row for a directory this pass never delivers.
  ".trail",
  // 2026-12-13 (design docs/designs/2026-12-13-co-security-artex-template-seed-design):
  // co-security's services/ ships the ARTEX consumer starter, and resolveClaim returns
  // PROJECT_STATE for every services/** rel (scaffold-only delivery — the project owns
  // the deployment after creation). Without this entry the pass announces services/ and
  // then skips every file at the pass-identity filter, and the fleet static guard
  // (tests/unit/variant-asset-claim-collision.test.ts) fails: a PROJECT_STATE pass is
  // foreign to its allowed set (VARIANT ASSET DIRS / PROCEDURES / REGION PROFILES).
  "services",
]);
// ^ `.codex` joined in v1.47.0 (platform-parity P1 bug 3 — spec
//   docs/designs/2026-09-24-platform-parity-p1-bugfixes-design.md D3): without
//   it the variant's top-level .codex/ was treated as a generic asset dir and
//   hash-synced over project-owned Codex config, contradicting the .codex/**
//   ADD_IF_MISSING claim (upgrade-policy). The general resolveClaim bypass of
//   this pass is a filed follow-up (T-20260924-011), not fixed here.
const variantTopDirs = existsSync(templatesDir)
  ? readdirSync(templatesDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !VARIANT_ASSET_DIR_SKIP.has(e.name))
      .map((e) => e.name)
  : [];
// v1.138.0 (T-20261209-001, design 2026-12-09-fleet-delivery-integrity Defect 2):
// templates/common's own top-level asset dirs (schemas/, decisions/, governance/,
// process/) were delivered by NO pass — TEMPLATE TREE SYNC walks docs//agents//skills//
// scripts/, and this pass only enumerated templates/<variant>. 12/16 projects never
// received schemas/** or the *_template seeds. Common dirs outside KNOWN_TOP_DIRS join
// the pass; a variant dir of the same name still wins (it is already in the list), and
// the per-file resolveClaim pass-identity filter below still gates every copy.
// A directory the variant declares scaffold-only is not walked. This is a per-variant
// filter, not a VARIANT_ASSET_DIR_SKIP entry: another variant's directory of the
// same name keeps its delivery.
const variantAssetDirs = variantTopDirs.filter((d) => !isScaffoldOnlyDir(d, variant, delivery));
const commonAssetDirs = (
  existsSync(commonDir)
    ? deliverableCommonAssetDirs(
        readdirSync(commonDir, { withFileTypes: true })
          .filter((e) => e.isDirectory())
          .map((e) => e.name),
        variantTopDirs,
        VARIANT_ASSET_DIR_SKIP,
      )
    : []
).filter((d) => !isScaffoldOnlyDir(d, variant, delivery));
// v1.115.0: --surfaces claim-class gate — the pass is withheld when its class is not selected.
if ((variantAssetDirs.length > 0 || commonAssetDirs.length > 0) && surfacesAllowsPass(VARIANT_ASSET_DIRS_PASS)) {
  console.log(`--- VARIANT ASSET DIRS: ${[...variantAssetDirs, ...commonAssetDirs].join(", ")} ---`);
  for (const dirName of commonAssetDirs) {
    console.log(`  COMMON DIR ${dirName}/ — templates/common top-level asset dir (no dedicated pass claims it)`);
    recordDecision(
      `${dirName}/`,
      "SYNC",
      VARIANT_ASSET_DIRS_PASS,
      "COMMON_DIR_DELIVERY",
      `templates/common/${dirName}/ enumerated for delivery — outside KNOWN_TOP_DIRS (no dedicated upgrade pass claims it) and absent from the variant template, so VARIANT ASSET DIRS is its delivery channel; per-file resolveClaim pass identity still gates every copy`,
      undefined,
      "INFO",
    );
  }
  // v1.48.0 (T-20260924-011 — spec docs/designs/2026-09-25-codex-merge-claim-routing-design.md
  // D2/R4-R6): the pass consults resolveClaim per walked file and delivers only
  // files whose claim pass equals VARIANT_ASSET_DIRS_PASS — the same pass-identity
  // filter the TEMPLATE TREE SYNC pass applies. procedures/** (claim
  // ADD_IF_MISSING / pass PROCEDURES) drops out: the dedicated PROCEDURES pass is
  // the sole delivery channel for procedure entries, so a project's committed edit
  // under an owned `procedures/<entry>/` is no longer overwritten here. The skip
  // set above stays an independent guard (R5). Skipped files are summarized as one
  // line per top-level directory, keeping co-safety's 684-file dry-run readable.
  const syncAssetDir = (srcDir: string, dstDir: string, label: string): number => {
    let skippedForeignClaim = 0;
    for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const srcPath = join(srcDir, entry.name);
      const dstPath = join(dstDir, entry.name);
      const relPath = `${label}/${entry.name}`;
      if (entry.isDirectory()) {
        skippedForeignClaim += syncAssetDir(srcPath, dstPath, relPath);
        continue;
      }
      const claim = resolveClaim(relPath, variant, delivery);
      // ZCode's project override is user-owned; its effective Trail entry is
      // merged by the corrective pass instead of overwriting the whole file.
      if (relPath === ".zcode/config.json" && existsSync(dstPath)) {
        skippedForeignClaim++;
        continue;
      }
      if (claim.pass !== VARIANT_ASSET_DIRS_PASS) {
        skippedForeignClaim++;
        continue;
      }
      // v1.91.0 (external-deps design D4): propagation exclusion — an external
      // clone under a manifest install_dir never flows template → project.
      if (externalInstallDirs.length > 0 && isUnderAnyInstallDir(relPath, externalInstallDirs)) {
        skippedForeignClaim++;
        continue;
      }
      if (!existsSync(dstPath)) {
        // D2 (U-20261028-001): tombstone guard before the copy — a deleted,
        // previously delivered variant asset is not silently re-delivered.
        if (tombstoneSkip(relPath, "SYNC", "VARIANT ASSET DIRS")) continue;
        console.log(`  NEW    ${relPath}`);
        if (!dryRun) {
          mkdirSync(dirname(dstPath), { recursive: true });
          copyFileSync(srcPath, dstPath);
        }
        recordDecision(relPath, "SYNC", "VARIANT ASSET DIRS", "NEW", "delivered — project copy absent");
        noteDelivered(relPath);
        console.log(`  ${dryTag}COPIED: ${relPath}`);
        syncChanged++;
      } else if (fileHash(srcPath) !== fileHash(dstPath)) {
        // D2 matrix (SYNC / VARIANT ASSET DIRS row): hash-gated whole-content
        // overwrite over committed project evolution escalates to CONFLICT (ERROR).
        const deliverable = readFileSync(srcPath, "utf8");
        const proceeded = evolvedDeliveryGuard({
          rel: relPath,
          policy: "SYNC",
          pass: "VARIANT ASSET DIRS",
          projectFile: dstPath,
          deliverableContent: deliverable,
          onConflictSkip: () => {
            console.log(
              `  ⏭️  CONFLICT DISPOSITION (SKIP): ${relPath}  — project-evolved since the last delivery AND template changed; project copy PRESERVED (non-zero exit at completion)`,
            );
            console.log(
              "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
            );
          },
        });
        if (!proceeded) continue;
        if (isLocallyModified(dstPath)) {
          console.log(
            `  ⚠️  CONFLICT ${relPath}  (content changed, local modifications exist — template will overwrite)`,
          );
          recordDecision(
            relPath,
            "SYNC",
            "VARIANT ASSET DIRS",
            "CONFLICT",
            "hash change over uncommitted local modifications (apply refuses a dirty tree until they are committed)",
            priorBaselines[relPath],
            "WARN",
          );
        } else {
          console.log(`  UPDATE ${relPath}  (content changed)`);
          recordDecision(
            relPath,
            "SYNC",
            "VARIANT ASSET DIRS",
            "ADOPT",
            "hash-gated delivery over the delivered baseline",
            priorBaselines[relPath],
          );
        }
        if (!dryRun) copyFileSync(srcPath, dstPath);
        noteDelivered(relPath);
        console.log(`  ${dryTag}COPIED: ${relPath}`);
        syncChanged++;
      }
    }
    return skippedForeignClaim;
  };
  for (const dirName of variantAssetDirs) {
    const skippedForeignClaim = syncAssetDir(join(templatesDir, dirName), join(projectDir, dirName), dirName);
    if (skippedForeignClaim > 0) {
      console.log(
        `  SKIPPED (claim) ${dirName}/ — ${skippedForeignClaim} file(s) owned by another upgrade pass (not delivered here)`,
      );
    }
  }
  for (const dirName of commonAssetDirs) {
    const skippedForeignClaim = syncAssetDir(join(commonDir, dirName), join(projectDir, dirName), dirName);
    if (skippedForeignClaim > 0) {
      console.log(
        `  SKIPPED (claim) ${dirName}/ — ${skippedForeignClaim} file(s) owned by another upgrade pass (not delivered here)`,
      );
    }
  }
  console.log(
    "  (project-only files under these directories are preserved — not deleted; run with --prune-removed awareness manually if needed)",
  );
  console.log("");
}

// ── CONTRACT PARITY (T-20260921-007, review H-1) ─────────────────────────────
// Loud post-pass report: docs/templates/common-contract.json common_skills are the
// fleet-standard skill set. Report any still missing from the project (the
// add-if-missing passes deliver them, so a miss means the gate withheld it or the
// contract drifted) and count delivered ones the project's variant.json does not
// declare (the project-side allowlist is operator-owned and should be refreshed).
console.log("--- CONTRACT PARITY (common-contract.json common_skills) ---");
{
  let missing = 0;
  let undeclared = 0;
  for (const skillName of [...contractCommonSkills].sort()) {
    const projSkillFile = join(projectDir, "skills", skillName, "SKILL.md");
    if (!existsSync(projSkillFile)) {
      console.log(`  ⚠️  MISSING skills/${skillName}/  (declared in common-contract.json, absent from the project)`);
      missing++;
      continue;
    }
    if (assetGate && !assetGate.skills.has(skillName)) undeclared++;
  }
  if (missing === 0 && undeclared === 0) {
    console.log("  OK  project satisfies the contract common_skills set");
  } else {
    if (missing > 0) console.log(`  ${missing} contract skill(s) missing from the project`);
    if (undeclared > 0)
      console.log(`  ℹ️  ${undeclared} contract skill(s) present but not declared in variant.json skill_manifest`);
  }
  if (dryRun) console.log("  (dry run — reflects pre-upgrade state; planned deliveries are not applied yet)");
  console.log("");
}

// ── GOVERNANCE FILES SYNC: top-level add-if-missing files (LICENSE, …) ────────
// Templates ship top-level governance files (LICENSE) that no other pass covers:
// LOCKED/MERGE/DOCS_*/TEMPLATE TREE SYNC/SYNC_IF_NEWER all operate on hardcoded or
// directory paths, and VARIANT ASSET DIRS SYNC only discovers directories — a
// top-level file fell through every pass and never reached legacy projects. The
// source is the variant template first, then templates/common (scaffold parity).
// Semantics are strictly ADD-IF-MISSING: a project that already has the file keeps
// its own — licenses are intentionally forkable (co-price carries a commercial
// appendix, co-safety a filled-in copyright line), so an existing file is never
// overwritten, never conflict-checked, and never updated to the template version.
console.log("--- GOVERNANCE FILES SYNC (add-if-missing) ---");
// SECURITY.md added per 2026-09-11-upgrade-policy-coverage-design.md D5 — template-shipped
// policy text, forkable like LICENSE. Mirrored in scripts/lib/upgrade-policy.ts (drift-guarded
// by tests/unit/upgrade-policy.test.ts).
const GOVERNANCE_FILES = ["LICENSE", "SECURITY.md"];
let govFilesCopied = 0;
for (const fileName of GOVERNANCE_FILES) {
  // v1.115.0: --surfaces claim-class gate — the pass id matches resolveClaim's GOVERNANCE_FILES branch.
  if (surfacesBlocked("GOVERNANCE FILES")) break;
  const src = existsSync(join(templatesDir, fileName)) ? join(templatesDir, fileName) : join(commonDir, fileName);
  const dst = join(projectDir, fileName);
  if (!existsSync(src) || scaffoldSkip(fileName)) continue;
  if (existsSync(dst)) {
    console.log(`  OK     ${fileName}  (project-owned — preserved)`);
    recordDecision(
      fileName,
      "ADD_IF_MISSING",
      "GOVERNANCE FILES",
      "SEED_SKIP",
      "project copy exists — add-if-missing seed withheld (licenses are intentionally forkable)",
    );
    continue;
  }
  console.log(
    `  NEW    ${fileName}  (from ${existsSync(join(templatesDir, fileName)) ? "variant template" : "templates/common"})`,
  );
  if (!dryRun) copyFileSync(src, dst);
  recordDecision(fileName, "ADD_IF_MISSING", "GOVERNANCE FILES", "NEW", "seeded (project copy absent)");
  noteDelivered(fileName);
  console.log(`  ${dryTag}COPIED: ${fileName}`);
  govFilesCopied++;
  syncChanged++;
}
console.log("");

// ── DISCLAIMER: the one marked block an upgrade writes into the README pair ──
// Source: templates/common README pair. Project text outside the block, the
// Last Updated date and a previously valid hash field is never changed. An
// edited block, a project's own notice or a broken marker pair is held.
console.log("--- DISCLAIMER (marked block in README.md / README_ko.md) ---");
const DISCLAIMER_REASON: Record<DisclaimerResult, string> = {
  inserted: "common disclaimer block appended",
  updated: "common disclaimer block updated to the template text",
  current: "block already matches the template",
  "held-edited": "block edited by the project — left alone",
  "held-own-notice": "project has its own disclaimer heading — left alone",
  "held-malformed": "missing, duplicated or misordered marker (or an unclosed code fence) — not written",
  "held-pair": "not written because the paired README is held",
};
for (const row of deliverDisclaimer(projectDir, commonDir, { write: !dryRun, today: localDateISO() })) {
  const verdict: DecisionVerdict = !row.changed ? "SKIP" : row.result === "inserted" ? "NEW" : "UPDATE";
  const reason = `${row.result}: ${DISCLAIMER_REASON[row.result]}`;
  const malformed = row.result === "held-malformed";
  console.log(`  ${malformed ? "⚠️ " : ""}${dryTag}${verdict.padEnd(6)} ${row.file}  (${reason})`);
  recordDecision(row.file, "MARKED_BLOCK", "DISCLAIMER", verdict, reason, undefined, malformed ? "WARN" : undefined);
  if (row.changed) {
    noteDelivered(row.file);
    syncChanged++;
  }
}
console.log("");

// ── PROCEDURES SYNC: variant workflow corpus (add-if-missing) ─────────────────
// Procedures (ADR-0063) are the canonical workflow source and MUST be present in
// every project (reledgev pipeline-coverage review 2026-08-29). Legacy projects
// scaffolded before the procedures wave lack them entirely, and no other pass
// covers the procedures/ directory. Semantics: ADD-IF-MISSING per procedure entry —
// a project that already has `procedures/<name>/` keeps its own (project-local
// workflow edits are intentional); missing entries are copied whole from the
// variant template first, then templates/common. `_output-types.yaml` is seeded
// if absent (it is the closed output-type vocabulary validators rely on).
console.log("--- PROCEDURES SYNC (add-if-missing) ---");
let proceduresCopied = 0;
// v1.115.0: --surfaces claim-class gate ("PROCEDURES" has no upgrade-policy export —
// the pass id lives only in resolveClaim's procedures/** branch).
if (surfacesAllowsPass("PROCEDURES")) {
  const projProcDir = join(projectDir, "procedures");
  const variantProcDir = join(templatesDir, "procedures");
  const commonProcDir = join(commonDir, "procedures");
  const sources = [variantProcDir, commonProcDir];

  // Seed _output-types.yaml if the project has no procedures vocabulary at all
  if (!dryRun && !existsSync(projProcDir)) mkdirSync(projProcDir, { recursive: true });
  const otypesDst = join(projProcDir, "_output-types.yaml");
  if (!existsSync(otypesDst) && !scaffoldSkip("procedures/_output-types.yaml")) {
    for (const srcDir of sources) {
      const otypesSrc = join(srcDir, "_output-types.yaml");
      if (existsSync(otypesSrc)) {
        console.log(`  NEW    procedures/_output-types.yaml`);
        if (!dryRun) copyFileSync(otypesSrc, otypesDst);
        proceduresCopied++;
        syncChanged++;
        break;
      }
    }
  }

  for (const srcDir of sources) {
    if (!existsSync(srcDir)) continue;
    for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith("_")) continue; // _template stays template-only
      const dst = join(projProcDir, entry.name);
      if (isScaffoldOnlyDir(`procedures/${entry.name}`, variant, delivery)) {
        scaffoldOnlySkipped.add(`procedures/${entry.name}/`);
        continue;
      }
      if (existsSync(dst)) {
        console.log(`  OK     procedures/${entry.name}/  (project-owned — preserved)`);
        recordDecision(
          `procedures/${entry.name}/`,
          "ADD_IF_MISSING",
          "PROCEDURES",
          "SEED_SKIP",
          "project-owned procedure entry exists — add-if-missing seed withheld (project-local workflow edits are intentional)",
        );
        continue;
      }
      console.log(
        `  NEW    procedures/${entry.name}/  (from ${srcDir === variantProcDir ? "variant template" : "templates/common"})`,
      );
      if (!dryRun) cpSync(join(srcDir, entry.name), dst, { recursive: true, filter: scaffoldCopyFilter });
      recordDecision(
        `procedures/${entry.name}/`,
        "ADD_IF_MISSING",
        "PROCEDURES",
        "NEW",
        "procedure entry seeded (absent from the project)",
      );
      noteDelivered(`procedures/${entry.name}`);
      proceduresCopied++;
      syncChanged++;
    }
  }
  if (proceduresCopied === 0) console.log("  OK     procedures/ already in sync");
}
console.log("");

// ── REGION PROFILES SYNC: ADR-0091 structured regulatory layer (add-if-missing) ──
// `region-profiles/**` (T-20260927-010) is delivered once and never overwritten:
// project deltas on a delivered profile (Tooling & Skill Mapping, maintainer
// fields — ADR-0091 R2) are intentional, and re-delivering a template update
// would clobber them (the procedures/** clobber class, T-20260924-011). The
// v1.19.0 upgrade-policy claim routes these paths to THIS pass (dropping them
// out of the VARIANT ASSET DIRS hash-sync); per-file add-if-missing semantics
// match the claim. Variant template is the only source — region profiles are
// variant-specific (no templates/common counterpart).
console.log("--- REGION PROFILES SYNC (add-if-missing) ---");
let regionProfilesCopied = 0;
// v1.115.0: --surfaces claim-class gate (pass id from upgrade-policy's export).
if (surfacesAllowsPass(REGION_PROFILES_PASS)) {
  // templatesDir is already the variant template dir (templates/<variant>).
  const srcDir = join(templatesDir, "region-profiles");
  const dstDir = join(projectDir, "region-profiles");
  if (existsSync(srcDir)) {
    for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
      if (entry.isDirectory()) continue; // the corpus is flat files (KR.yaml, _schema.yaml, _validate.ts)
      const rel = `region-profiles/${entry.name}`;
      if (scaffoldSkip(rel)) continue;
      if (existsSync(join(dstDir, entry.name))) {
        console.log(`  OK     ${rel}  (project-owned — preserved)`);
        recordDecision(
          rel,
          "ADD_IF_MISSING",
          "REGION PROFILES",
          "SEED_SKIP",
          "delivered profile exists — add-if-missing withheld (project deltas are intentional, ADR-0091 R2)",
        );
        continue;
      }
      console.log(`  NEW    ${rel}`);
      if (!dryRun) {
        mkdirSync(dstDir, { recursive: true });
        copyFileSync(join(srcDir, entry.name), join(dstDir, entry.name));
      }
      recordDecision(
        rel,
        "ADD_IF_MISSING",
        "REGION PROFILES",
        "NEW",
        "region profile seeded (absent from the project)",
      );
      noteDelivered(rel);
      regionProfilesCopied++;
      syncChanged++;
    }
  }
  if (regionProfilesCopied === 0) console.log("  OK     region-profiles/ already in sync");
}
console.log("");

// ── TEMPLATE TREE SYNC: template files no dedicated pass claims (default policy) ──────────────
// 2026-09-11-upgrade-policy-coverage-design.md: upgrade coverage used to be enumeration, so
// files with no claiming pass were silently never delivered (most of the variant docs tree,
// .github/, platform settings.json, .editorconfig, skills.json, …). Classification lives in
// scripts/lib/upgrade-policy.ts with the fallback policy SYNC (deliver by default); this pass
// delivers exactly the files whose claim names THIS pass:
//   SYNC       — add-if-missing, then inline-version/hash update with the standard conflict
//                warning on locally-modified files (the contract of the former VARIANT_DOCS_SYNC pass).
//   WORKSPACE  — docs/ project workspaces (designs/, drafts/, lifecycle/, …): seed
//                add-if-missing only, never overwrite, never prune.
//   JSON_MERGE — platform settings: deep merge, template wins conflicts, arrays unioned so
//                project-only entries (e.g. permissions.allow grants) survive.
//   SCHEMA_MERGE — docs/workspace-schema.json (spec 2026-10-31-workspace-schema-merge-
//                delivery-design): merge-aware delivery via mergeWorkspaceSchemaJson —
//                template-owned blocks + metadata scalars land verbatim, project-owned
//                blocks preserved, shared blocks leaf-merge project-wins (arrays atomic);
//                withheld template changes log TEMPLATE_DELTA rows; wholesale adoption via
//                --disposition adopt-template=<glob>.
console.log("--- TEMPLATE TREE SYNC: uncovered template files (default policy) ---");
// v1.115.0: --surfaces claim-class gate (pass id from upgrade-policy's export).
if (surfacesAllowsPass(TEMPLATE_TREE_SYNC_PASS)) {
  const variantTplDir = existsSync(templatesDir) ? templatesDir : null;
  for (const { rel, abs: templateAbs } of iterEffectiveTemplateFiles(commonDir, variantTplDir)) {
    const claim = resolveClaim(rel, variant, delivery);
    if (!claim || claim.pass !== TEMPLATE_TREE_SYNC_PASS) continue;
    const abs = renderedTemplate(templateAbs);

    // v1.91.0 (external-deps design D4): propagation exclusion — no template
    // file may deliver into an external-dependency install_dir (external code
    // never flows template → project; the vendoring guard in
    // validate-templates.ts closes the template-side direction).
    if (externalInstallDirs.length > 0 && isUnderAnyInstallDir(rel, externalInstallDirs)) {
      console.log(
        `  SKIP   ${rel}  (external-dep install_dir — propagation exclusion, design 2026-11-07-external-deps-machinery D4)`,
      );
      recordDecision(
        rel,
        claim.policy,
        TEMPLATE_TREE_SYNC_PASS,
        "SKIP",
        "path under an external-deps.json install_dir — template→project delivery excluded (design D4)",
      );
      continue;
    }

    // Country-profile parity with scaffold-time pruning (ADR-0057/0058): don't re-inject a
    // country profile that doesn't match the project's detected country. Region-neutral
    // projects receive all profiles (they were never pruned).
    const countryMatch = rel.match(/^docs\/countries\/([A-Z]{2})\.md$/);
    if (countryMatch && detectedCountry !== "none" && detectedCountry !== countryMatch[1]) continue;

    const dest = join(projectDir, rel);

    // U-20261031-009 (design docs/designs/2026-10-31-graft-trail-migration-design.md
    // R2.4 arm (b)): `.trail/` is the trail-migration marker — `trail init` rewrote
    // these graft-era surfaces (MCP entries swapped, helpers replaced by
    // `.trail/hook.cjs`) and deliberately deleted the project copies. An
    // absent-copy re-seed would resurrect pre-migration state, so a retired seed is
    // withheld and decision-logged — never silently skipped, never re-seeded.
    // Projects without the marker (pre-migration fleet majority) keep today's
    // behavior byte-for-byte.
    if (!existsSync(dest) && isTrailRetiredSeed(rel) && existsSync(join(projectDir, ".trail"))) {
      console.log(`  SKIP   ${rel}  (retired-surface — .trail/ migration marker present, graft-era seed withheld)`);
      recordDecision(
        rel,
        claim.policy,
        TEMPLATE_TREE_SYNC_PASS,
        "SEED_SKIP",
        "retired-surface — trail migration marker (.trail/) present; graft-era seed withheld (design 2026-10-31-graft-trail-migration, U-20261031-009)",
      );
      continue;
    }

    if (claim.policy === "JSON_MERGE") {
      if (!existsSync(dest)) {
        // D2 (U-20261028-001): tombstone guard before the copy — a deleted,
        // previously delivered settings file is not silently re-seeded.
        if (tombstoneSkip(rel, claim.policy, TEMPLATE_TREE_SYNC_PASS)) continue;
        console.log(`  NEW    ${rel}`);
        if (!dryRun) {
          mkdirSync(dirname(dest), { recursive: true });
          copyFileSync(abs, dest);
        }
        recordDecision(rel, claim.policy, TEMPLATE_TREE_SYNC_PASS, "NEW", "seeded (project copy absent)");
        noteDelivered(rel);
        console.log(`  ${dryTag}COPIED: ${rel}`);
      } else {
        try {
          // U-20261031-009 (design docs/designs/2026-10-31-graft-trail-migration-design.md
          // R2.4 arm (a)): the TEMPLATE side is pre-filtered before the deep merge —
          // hook entries whose command references a repo-relative path that does not
          // exist in the project are dropped (existsSync-style guard on the helper
          // path), so a trail-init-rewritten project (`.claude/helpers/graft-hooks.cjs`
          // deliberately deleted, hooks re-pointed at `.trail/hook.cjs`) never gets
          // graft-era hook entries re-merged. Inert for healthy projects: every path
          // a current template hook references is delivered everywhere.
          // T-20261114-004 arm (a) (spec docs/designs/2026-11-16-governance-batch-design.md):
          // the pre-merge filter extends from hooks to any command-bearing top-level
          // key (statusLine, subagentStatusLine, ...) — a template command referencing
          // a path absent from the project is dropped instead of resurrecting dead
          // helper references. Arm (b): template allow entries classified as widening
          // a stricter project posture (bare wildcard over a scoped tool, wildcard
          // for an unlisted tool) are stripped from the merged payload by default and
          // recorded as a WARN decision naming them; narrow additions still merge.
          const templateData = JSON.parse(readFileSync(abs, "utf8"));
          const cmdGuarded = dropMissingPathCommandEntries(templateData, (p) => existsSync(join(projectDir, p)));
          const guardedTemplate = dropMissingPathHookEntries(cmdGuarded.settings, (p) =>
            existsSync(join(projectDir, p)),
          );
          const projectData = JSON.parse(readFileSync(dest, "utf8"));
          const mergedPre = mergeSettingsData(guardedTemplate.settings, projectData);
          const widenings = classifyPermissionWidenings(guardedTemplate.settings, projectData);
          let mergedData = mergedPre.merged;
          if (
            widenings.length > 0 &&
            isPlainObj(mergedData) &&
            isPlainObj(mergedData.permissions) &&
            Array.isArray(mergedData.permissions.allow)
          ) {
            mergedData = {
              ...mergedData,
              permissions: {
                ...mergedData.permissions,
                allow: (mergedData.permissions.allow as string[]).filter(
                  (entry) => !widenings.some((w) => w.entry === entry),
                ),
              },
            };
          }
          const preserved = mergedPre.preserved;
          // U-20261031-008 (spec docs/designs/2026-10-31-template-security-hardening-design.md
          // R2.6 arm 1): the array-union merge appends template hook entries without
          // deduping — variant graft installs accumulated exact-duplicate (event, matcher,
          // command) hook entries (co-consult / co-deck carried 5 SessionStart entries vs the
          // template's 2). Collapse exact duplicates (first occurrence wins, distinct commands
          // preserved) before the merged payload lands, and apply the normalization even when
          // the merge itself is a no-op so already-accumulated files heal on their next
          // upgrade visit.
          const deduped = dedupeClaudeSettingsHooks(mergedData);
          // Retired hooks (e.g. the broken WorktreeCreate git-config hook) are removed so
          // already-deployed projects stop carrying them; the merge alone only adds entries.
          const retiredRemoved = removeRetiredHookCommands(deduped.settings);
          for (const r of retiredRemoved.removed) {
            console.log(`  RETIRE ${rel}  (removed retired ${r.event} hook: ${r.command})`);
          }
          const merged = `${JSON.stringify(retiredRemoved.settings, null, 2)}\n`;
          const changed = merged !== readFileSync(dest, "utf8");
          // U-006c (design 2026-12-09-delivery-truthfulness-… §C): permission-deny
          // posture. Project-only deny entries are project HARDENING (INFO); a
          // template deny entry ABSENT from the project is a posture REGRESSION
          // (WARN) even though the merge re-adds it — the missing guard was real
          // between upgrades. Runs in both the changed and the in-sync arm.
          const denyOf = (root: unknown): string[] => {
            const perms =
              isPlainObj(root) && isPlainObj((root as Record<string, unknown>).permissions)
                ? ((root as Record<string, unknown>).permissions as Record<string, unknown>)
                : {};
            return Array.isArray(perms.deny) ? perms.deny.filter((x): x is string => typeof x === "string") : [];
          };
          const missingDeny = missingTemplatePermissionDeny(guardedTemplate.settings, projectData);
          if (missingDeny.length > 0) {
            recordDecision(
              rel,
              claim.policy,
              TEMPLATE_TREE_SYNC_PASS,
              "MERGE",
              `permission-deny posture REGRESSION — template deny entr(ies) absent from the project, re-added by this merge: ${missingDeny.slice(0, 8).join(", ")}${missingDeny.length > 8 ? ` …and ${missingDeny.length - 8} more` : ""}`,
              undefined,
              "WARN",
            );
          }
          const templateDeny = denyOf(guardedTemplate.settings);
          const projectOnlyDeny = [...new Set(denyOf(projectData).filter((e) => !templateDeny.includes(e)))];
          if (projectOnlyDeny.length > 0) {
            recordDecision(
              rel,
              claim.policy,
              TEMPLATE_TREE_SYNC_PASS,
              "MERGE",
              `project-only permission-deny entr(ies) preserved (project hardening): ${projectOnlyDeny.slice(0, 8).join(", ")}${projectOnlyDeny.length > 8 ? ` …and ${projectOnlyDeny.length - 8} more` : ""}`,
              undefined,
              "INFO",
            );
          }
          if (!changed) {
            // U-006b: an in-sync JSON_MERGE file is a DELIVERY, not a skip — make it
            // visible. The row names the preserved project-only entries (deduped,
            // capped); the file is deliberately NOT added to files[] (the manifest's
            // files array stays the set of paths this run wrote).
            const preservedUnique = [...new Set(preserved)];
            recordDecision(
              rel,
              claim.policy,
              TEMPLATE_TREE_SYNC_PASS,
              "JSON_IN_SYNC",
              preservedUnique.length > 0
                ? `in sync — deep merge is a no-op; ${preservedUnique.length} project-only entr${preservedUnique.length === 1 ? "y" : "ies"} preserved: ${preservedUnique.slice(0, 8).join(", ")}${preservedUnique.length > 8 ? ` …and ${preservedUnique.length - 8} more` : ""}`
                : "in sync — deep merge is a no-op; no project-only entries",
            );
            console.log(`  OK     ${rel}  (json merge — in sync)`);
            continue;
          }
          // E2 (DEC-20261111-01 D4): the merged settings text must not drop LOCAL-PATCH markers.
          if (markerLossBlocks(rel, claim.policy, TEMPLATE_TREE_SYNC_PASS, dest, merged)) continue;
          console.log(
            `  MERGE  ${rel}${preserved.length > 0 ? `  (preserved project-only: ${preserved.join(", ")})` : ""}`,
          );
          if (guardedTemplate.dropped.length > 0) {
            console.log(
              `  GUARD  ${rel}  (dropped ${guardedTemplate.dropped.length} template hook entr(ies) referencing paths absent from the project: ${[...new Set(guardedTemplate.dropped.map((d) => d.missingPath))].join(", ")})`,
            );
          }
          if (cmdGuarded.dropped.length > 0) {
            console.log(
              `  GUARD  ${rel}  (dropped ${cmdGuarded.dropped.length} template command key(s) referencing paths absent from the project: ${[...new Set(cmdGuarded.dropped.map((d) => d.key))].join(", ")})`,
            );
          }
          if (widenings.length > 0) {
            console.log(
              `  GUARD  ${rel}  (stripped ${widenings.length} template permission widening(s): ${widenings.map((w) => w.entry).join(", ")})`,
            );
          }
          if (deduped.removed.length > 0) {
            console.log(
              `  DEDUPE ${rel}  (collapsed ${deduped.removed.length} duplicate hook command(s): ${[...new Set(deduped.removed.map((r) => r.command))].join(", ")})`,
            );
          }
          if (!dryRun) writeFileSync(dest, merged, "utf8");
          if (widenings.length > 0 && !dryRun) {
            recordDecision(
              rel,
              claim.policy,
              TEMPLATE_TREE_SYNC_PASS,
              "MERGE",
              `permission widening stripped by default (T-20261114-004 arm b): ${widenings.map((w) => w.entry).join(", ")}`,
              undefined,
              "WARN",
            );
          }
          recordDecision(
            rel,
            claim.policy,
            TEMPLATE_TREE_SYNC_PASS,
            "MERGE",
            guardedTemplate.dropped.length > 0
              ? `settings deep-merged — ${guardedTemplate.dropped.length} template hook entr(ies) dropped referencing paths absent from the project (trail-migration guard, U-20261031-009)${deduped.removed.length > 0 ? `; ${deduped.removed.length} duplicate hook command(s) collapsed (U-20261031-008)` : ""}`
              : deduped.removed.length > 0
                ? `settings deep-merged — ${deduped.removed.length} duplicate hook command(s) collapsed (U-20261031-008)`
                : preserved.length > 0
                  ? `settings deep-merged — project-only entries preserved: ${preserved.join(", ")}`
                  : "settings deep-merged (template keys arrived, no project-only entries to preserve)",
          );
          noteDelivered(rel);
          console.log(`  ${dryTag}WROTE: ${rel}`);
        } catch (err) {
          console.log(`  ⚠️  SKIP   ${rel}  (json merge failed: ${(err as Error).message})`);
          continue;
        }
      }
      treeChanged++;
      continue;
    }

    if (claim.policy === "SCHEMA_MERGE") {
      // Merge-aware delivery for docs/workspace-schema.json (spec
      // 2026-10-31-workspace-schema-merge-delivery-design): the generic SYNC path here is
      // whole-content, conflict-or-overwrite — it clobbered project-evolved designLint
      // gate config (co-price's 131-entry allowlist + tokenSources) and the conflict skip
      // blocked the 0.25.0 upgrades entirely. The merge absorbs committed project
      // evolution, so the evolvedDeliveryGuard CONFLICT (ERROR) is bypassed on this path
      // by design; the uncommitted-local-modifications CONFLICT (WARN) guard stays below.
      if (!existsSync(dest)) {
        // Same D2 tombstone guard as the JSON_MERGE seed path above.
        if (tombstoneSkip(rel, claim.policy, TEMPLATE_TREE_SYNC_PASS)) continue;
        console.log(`  NEW    ${rel}`);
        if (!dryRun) {
          mkdirSync(dirname(dest), { recursive: true });
          copyFileSync(abs, dest);
        }
        recordDecision(rel, claim.policy, TEMPLATE_TREE_SYNC_PASS, "NEW", "seeded (project copy absent)");
        noteDelivered(rel);
        console.log(`  ${dryTag}COPIED: ${rel}`);
        treeChanged++;
        continue;
      }
      // Escape hatch (design §4): --disposition adopt-template[=glob] takes the template
      // file wholesale — the explicit, decision-logged clobber for the "template reshape
      // should propagate to a project that never customized the block" case.
      if (dispositionAdopts(rel)) {
        console.log(
          `  ✅ DISPOSITION (adopt-template): ${rel} — schema wholesale-adopted from the template (SCHEMA_MERGE escape hatch; decision recorded; baseline refreshed at manifest write)`,
        );
        if (!dryRun) {
          copyFileSync(abs, dest);
          noteDelivered(rel);
        }
        recordDecision(
          rel,
          claim.policy,
          TEMPLATE_TREE_SYNC_PASS,
          "ADOPT",
          "wholesale template adoption via explicit --disposition adopt-template (SCHEMA_MERGE escape hatch — the merge is bypassed; any project-only schema content is discarded)",
          priorBaselines[rel],
        );
        treeChanged++;
        continue;
      }
      try {
        const result = mergeWorkspaceSchemaJson(dest, abs);
        if (!result.changed) {
          console.log(`  OK     ${rel}  (schema merge — in sync)`);
          continue;
        }
        // E2 (DEC-20261111-01 D4): the merged schema text must not drop LOCAL-PATCH markers.
        if (markerLossBlocks(rel, claim.policy, TEMPLATE_TREE_SYNC_PASS, dest, result.merged)) continue;
        const deltas = result.templateDeltas;
        // v1.89.0: INFO-severity deltas are template-authoritative landing
        // documentation (the template value WON and landed — PR #1787 class);
        // only non-INFO deltas are genuine withholdings (project-wins).
        const withheld = deltas.filter((d) => d.severity !== "INFO");
        const landedDeltas = deltas.filter((d) => d.severity === "INFO");
        const landedList = result.landed.join(", ") || "—";
        const preservedList = result.preserved.join(", ") || "—";
        console.log(
          `  MERGE  ${rel}  (landed: ${landedList}; preserved: ${preservedList}; landed template deltas: ${landedDeltas.length}; withheld template changes: ${withheld.length})`,
        );
        for (const delta of landedDeltas) {
          console.log(
            `      TEMPLATE_DELTA (landed — template wins) ${delta.path}  project ${delta.project} vs template ${delta.template}`,
          );
        }
        for (const delta of withheld) {
          console.log(
            `      TEMPLATE_DELTA (withheld — project wins) ${delta.path}  project ${delta.project} vs template ${delta.template}`,
          );
        }
        // House CONFLICT (WARN) guard: uncommitted local modifications survive only via the
        // pre-upgrade stash — the merge applies over them, visibly.
        if (isLocallyModified(dest)) {
          recordDecision(
            rel,
            claim.policy,
            TEMPLATE_TREE_SYNC_PASS,
            "CONFLICT",
            "uncommitted local modifications — schema merge applied over them (apply refuses a dirty tree until they are committed)",
            priorBaselines[rel],
            "WARN",
          );
        }
        recordDecision(
          rel,
          claim.policy,
          TEMPLATE_TREE_SYNC_PASS,
          "MERGE",
          `schema merge — landed: ${landedList}; preserved: ${preservedList}; landed template deltas: ${landedDeltas.length}; template changes withheld (project-wins): ${withheld.length}`,
        );
        if (!dryRun) writeFileSync(dest, result.merged, "utf8");
        noteDelivered(rel);
        // One TEMPLATE_DELTA row per template delta (design §4 + v1.89.0): the
        // decision log owns visibility of what landed template-wins (INFO
        // landing documentation) and what did not land (non-INFO withheld);
        // the upgrade stays green.
        for (const delta of deltas) {
          recordDecision(
            rel,
            claim.policy,
            TEMPLATE_TREE_SYNC_PASS,
            "TEMPLATE_DELTA",
            delta.severity === "INFO"
              ? `template-authoritative vocabulary landed (template wins): ${delta.path} — project ${delta.project} vs template ${delta.template}`
              : `template change withheld (project-wins): ${delta.path} — project ${delta.project} vs template ${delta.template}`,
            undefined,
            delta.severity,
          );
        }
        console.log(`  ${dryTag}WROTE: ${rel}`);
        treeChanged++;
      } catch (err) {
        // Hard skip (design §4): malformed JSON on either side is an explicit, logged
        // skip — never a silent fallback to the whole-content copy.
        console.log(`  ⚠️  SKIP   ${rel}  (schema merge failed: ${(err as Error).message})`);
        recordDecision(
          rel,
          claim.policy,
          TEMPLATE_TREE_SYNC_PASS,
          "SKIP",
          `schema merge hard-skip (malformed JSON or non-object input; no fallback): ${(err as Error).message}`,
        );
        continue;
      }
      continue;
    }

    if (claim.policy === "WORKSPACE") {
      if (existsSync(dest)) {
        // D3 decision log: the seed-skip is recorded, not silent (SEED_SKIP, INFO).
        recordDecision(
          rel,
          claim.policy,
          TEMPLATE_TREE_SYNC_PASS,
          "SEED_SKIP",
          "project workspace file exists — seed-only claim withheld (never overwritten, never pruned)",
        );
        continue;
      }
      // v1.105.0 (R2, T-20261112-004): the country guard mirrors the agents/ pass —
      // a lifecycle record seeded for a country-scoped agent is withheld for a
      // non-matching detectedCountry (the agent file itself is withheld upstream).
      if (
        rel.startsWith("docs/lifecycle/agents/") &&
        agentsToPrune(loadCountryScopedAgents(), detectedCountry).some(
          (a) => rel === `docs/lifecycle/agents/${a.name}.md`,
        )
      ) {
        recordDecision(
          rel,
          "CORRECTIVE",
          TEMPLATE_TREE_SYNC_PASS,
          "SKIP",
          `country-scoped agent lifecycle record withheld (non-matching detectedCountry: ${detectedCountry}) — T-20261112-004`,
          undefined,
          "INFO",
        );
        console.log(`  ${dryTag}SKIP   ${rel}  (country-scoped; project country: ${detectedCountry})`);
        continue;
      }
      // T-20261114-010: the asset-gate guard mirrors the agents/ pass — a lifecycle
      // record for an agent the variant.json registry withholds is not seeded (the
      // record would dangle with no agent file and no audit signal). Already-seeded
      // orphans are NOT auto-deleted (the owner owns deletions); they surface in the
      // T-20261112-008 cleanup wave.
      if (
        rel.startsWith("docs/lifecycle/agents/") &&
        assetGate &&
        !assetGate.agents.has(rel.replace(/^docs\/lifecycle\/agents\//, ""))
      ) {
        recordDecision(
          rel,
          "CORRECTIVE",
          TEMPLATE_TREE_SYNC_PASS,
          "SKIP",
          "agent withheld by variant.json registry — lifecycle record withheld (T-20261114-010)",
          undefined,
          "INFO",
        );
        console.log(`  ${dryTag}SKIP   ${rel}  (agent withheld by variant.json registry — lifecycle record withheld)`);
        continue;
      }
      // v1.137.0 (T-20261207-023): the country gate above only covered the
      // AGENT records (docs/lifecycle/agents/). The skill records
      // (docs/lifecycle/skills/<name>.md) are the same genus: the skill
      // directories are pruned for a non-matching project country, so the
      // record must follow them — never seeded, and never re-offered as a
      // TOMBSTONE when the project deliberately removed it. The decision is
      // precomputed above (lib/country-scoped-skill-records.ts) so this branch
      // runs BEFORE the tombstone guard, which is where the six co-work ERROR
      // rows were born.
      const withheldRecord = withheldCountrySkillRecords.get(rel);
      if (withheldRecord) {
        console.log(
          `  ${dryTag}SKIP   ${rel}  (${withheldRecord.scopedCountry}-scoped skill lifecycle record — skill '${withheldRecord.skill}', project country: ${detectedCountry})`,
        );
        recordDecision(
          rel,
          "CORRECTIVE",
          TEMPLATE_TREE_SYNC_PASS,
          "SKIP",
          `country-scoped skill lifecycle record withheld — skill '${withheldRecord.skill}' is registered ${withheldRecord.scopedCountry}-scoped and the project country is ${detectedCountry}; the record follows its pruned skill (never re-seeded, never tombstoned) — T-20261207-020`,
          undefined,
          "INFO",
        );
        continue;
      }
      // D2 (U-20261028-001): tombstone guard before the seed — a deleted,
      // previously delivered workspace seed is not silently re-delivered.
      if (tombstoneSkip(rel, claim.policy, TEMPLATE_TREE_SYNC_PASS)) continue;
      console.log(`  NEW    ${rel}  (workspace seed)`);
      if (!dryRun) {
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(abs, dest);
      }
      recordDecision(
        rel,
        claim.policy,
        TEMPLATE_TREE_SYNC_PASS,
        "NEW",
        "workspace seed delivered (absent from the project)",
      );
      noteDelivered(rel);
      console.log(`  ${dryTag}COPIED: ${rel}`);
      treeChanged++;
      continue;
    }

    if (claim.policy === "ADD_IF_MISSING") {
      // ADR-0076 (upgrade-policy v1.2.0): .codex/** seeds — projects owning their Codex
      // config (co-abap, co-safety) are never touched; the graft section there is a
      // one-time manual TOML edit, not a file overwrite.
      if (existsSync(dest)) {
        // Trail upgrade propagation: an unmodified delivered trail skeleton (project bytes equal
        // the recorded baseline) follows a template refresh; a trail-init-modified copy keeps
        // its own bytes (project hash != baseline) and stays SEED_SKIP.
        if (rel === ".trail/hook.cjs" || rel === ".trail/README.md" || rel === ".trail/.gitignore") {
          const prior = priorBaselines[rel];
          const destText = readFileSync(dest, "utf8");
          if (prior && baselineKeyFor(rel, destText) === prior.hash) {
            const templateText = readFileSync(abs, "utf8");
            if (destText !== templateText) {
              console.log(`  ${dryTag}TRAIL SKELETON REFRESH: ${rel} — refreshed to the template copy`);
              if (!dryRun) writeFileSync(dest, templateText, "utf8");
              recordDecision(
                rel,
                claim.policy,
                TEMPLATE_TREE_SYNC_PASS,
                "ADOPT",
                "unmodified delivered trail skeleton refreshed to the template copy (trail upgrade propagation)",
              );
              noteDelivered(rel);
              treeChanged++;
              continue;
            }
          }
        }
        // D3 decision log: SEED_SKIP (INFO) — project-owned, seed withheld.
        recordDecision(
          rel,
          claim.policy,
          TEMPLATE_TREE_SYNC_PASS,
          "SEED_SKIP",
          "project copy exists — add-if-missing seed withheld (project-owned config)",
        );
        continue;
      }
      // D2 (U-20261028-001): tombstone guard before the seed — a deleted,
      // previously delivered add-if-missing file is not silently re-seeded.
      if (tombstoneSkip(rel, claim.policy, TEMPLATE_TREE_SYNC_PASS)) continue;
      console.log(`  NEW    ${rel}  (add-if-missing seed)`);
      if (!dryRun) {
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(abs, dest);
      }
      recordDecision(
        rel,
        claim.policy,
        TEMPLATE_TREE_SYNC_PASS,
        "NEW",
        "add-if-missing seed delivered (absent from the project)",
      );
      noteDelivered(rel);
      console.log(`  ${dryTag}COPIED: ${rel}`);
      treeChanged++;
      continue;
    }

    // claim.policy === 'SYNC'
    if (!existsSync(dest)) {
      // D2 (U-20261028-001): tombstone guard before the copy — the U-001
      // resurrection vector (docs/governance/agents/workflows.md re-delivered
      // as NEW while the manifest proved the deletion) is refused here.
      if (tombstoneSkip(rel, claim.policy, TEMPLATE_TREE_SYNC_PASS)) continue;
      console.log(`  NEW    ${rel}`);
      if (!dryRun) {
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(abs, dest);
      }
      recordDecision(rel, claim.policy, TEMPLATE_TREE_SYNC_PASS, "NEW", "delivered — project copy absent");
      noteDelivered(rel);
      console.log(`  ${dryTag}COPIED: ${rel}`);
      treeChanged++;
      continue;
    }
    const tplInlineVer = extractInlineVersion(abs);
    let reason = "";
    if (tplInlineVer) {
      const projVer = extractInlineVersion(dest);
      if (!projVer) reason = `(no version) → v${tplInlineVer}`;
      else if (inlineVersionGt(tplInlineVer, projVer)) reason = `v${projVer} → v${tplInlineVer}`;
      else if (inlineVersionGt(projVer, tplInlineVer)) {
        // E3 (PR-B): the project doc's inline version exceeds the template's — preserved (it
        // never delivered; was a silent reason === ""), now recorded for backport.
        recordProjectAhead(rel, claim.policy, TEMPLATE_TREE_SYNC_PASS, `v${projVer}`, `v${tplInlineVer}`);
      } else if (fileHash(abs) !== fileHash(dest)) {
        // v1.125.0 (design docs/designs/2026-11-27-version-advance-lane-coverage-design.md
        // §4.1 row 2): equal footer version + differing bytes — the version gate's
        // reason string used to stay empty and the file fell through SILENTLY (no
        // delivery, no decision row): the T-20261001-021 strand class, live at
        // co-develop/docs/privacy-design-checklist_ko.md. Attribute against the
        // delivered baseline: docs/context.md keeps its ownership-preserve /
        // splice / force chain (it flows through the reason-block below), every
        // other versioned doc routes to the shared S1 helper — baseline-clean →
        // SYNC_TEMPLATE_ADVANCE delivers the un-bumped template edit;
        // project-moved or baseline-less → DRIFT_PRESERVE (WARN, now visible).
        if (rel === "docs/context.md") {
          reason = "(equal-version content drift)";
        } else {
          const advanced = resolveEqualVersionDrift(rel, TEMPLATE_TREE_SYNC_PASS, abs, dest);
          if (advanced === "delivered") treeChanged++;
          continue;
        }
      }
    } else if (fileHash(abs) !== fileHash(dest)) {
      reason = "(content changed)";
    }
    // A2: raw copies only — the rendered docs/context.md never parity-baselines.
    if (reason === "" && rel !== "docs/context.md" && fileHash(abs) === fileHash(dest)) noteParity(rel);
    if (reason !== "") {
      // v1.25.0 docs/context.md project-only preservation (T-20260912-001): before
      // overwriting, detect content the overwrite would destroy. Project-only top-level
      // sections (headings absent from the template, outside managed zones) or a missing
      // version footer (wholeFileOwned — fully restructured file) → SKIP the copy with a
      // loud CONTEXT PRESERVE log, unless --force-context-sync takes the template version
      // anyway (the forced overwrite logs the discarded section count so the action stays
      // visible). Scoped to exactly docs/context.md — docs/<variant>.context.md
      // (MERGE_MANAGED) and every other file keep their existing semantics. Dry-run parity
      // is inherent: both sides are read from disk and nothing is written on the preserve
      // path, so dry-run and apply produce the identical verdict.
      if (rel === "docs/context.md") {
        const ownership = findProjectOnlySections(readFileSync(dest, "utf8"), readFileSync(abs, "utf8"));
        if ((ownership.wholeFileOwned || ownership.sections.length > 0) && !forceContextSync) {
          console.log(`  ⚠️  CONTEXT PRESERVE ${rel}  ${reason}`);
          if (ownership.wholeFileOwned) {
            console.log("      project-only: (entire file — no version footer; treated as project-owned)");
          }
          for (const section of ownership.sections) {
            console.log(`      project-only: ${section.heading}`);
          }
          console.log(
            "      preserved — re-run with --force-context-sync to take the template version, or merge manually",
          );
          // D3 decision log: the preserve verdict becomes a persistent WARN entry
          // (divergence worth reading — the template wanted to deliver and was refused).
          recordDecision(
            rel,
            claim.policy,
            TEMPLATE_TREE_SYNC_PASS,
            "CONTEXT_PRESERVE",
            `${reason} — preserved: ${ownership.wholeFileOwned ? "entire file project-owned (no version footer)" : `${ownership.sections.length} project-only section(s): ${ownership.sections.map((s) => s.heading).join(", ")}`}`,
            priorBaselines[rel],
          );
          // ADR-0081 / T-20260919-003: managed-zone policy content still delivers
          // under PRESERVE — splice the template's COMMON-CONTEXT block into the
          // preserved copy so project-only sections are protected AND policy
          // sections (e.g. PM Team-Management Authority) are never starved.
          const spliced = spliceCommonContextBlock(readFileSync(dest, "utf8"), readFileSync(abs, "utf8"));
          if (spliced.changed) {
            // Same placeholder render as the wholesale write below — a template block
            // carrying tokens must not regress the substituted name under PRESERVE.
            const splicedRendered = applySubstitutions(spliced.content, {
              projectName: resolvedProjectName,
              description: "",
              characteristics: "",
              variantName: variant,
              countryDisplayName: "",
            });
            // E2 (DEC-20261111-01 D4): the splice must not drop LOCAL-PATCH markers.
            if (!markerLossBlocks(rel, claim.policy, TEMPLATE_TREE_SYNC_PASS, dest, splicedRendered)) {
              if (!dryRun) {
                writeFileSync(dest, splicedRendered);
                noteDelivered(rel);
              }
              console.log(
                `      ${dryTag}MERGED COMMON-CONTEXT block in: ${rel} (managed-zone policy content delivers under PRESERVE)`,
              );
              treeChanged++;
            }
          }
          continue; // skip the wholesale copy; intentionally NOT counted in treeChanged
        }
        if (ownership.wholeFileOwned || ownership.sections.length > 0) {
          console.log(
            `  FORCED OVERWRITE ${rel}  ${reason}  (--force-context-sync — ${ownership.sections.length} project-only section(s) discarded)`,
          );
        }
      }
      // D2 matrix (SYNC / TEMPLATE TREE SYNC row): a version-gated whole-content
      // overwrite escalates committed project evolution to CONFLICT (ERROR).
      // The deliverable is the exact bytes a delivery would write (context.md is
      // rendered through the scaffold placeholder map first).
      const deliverable =
        rel === "docs/context.md"
          ? applySubstitutions(readFileSync(abs, "utf8"), {
              projectName: resolvedProjectName,
              description: "",
              characteristics: "",
              variantName: variant,
              countryDisplayName: "",
            })
          : readFileSync(abs, "utf8");
      const proceeded = evolvedDeliveryGuard({
        rel,
        policy: claim.policy,
        pass: TEMPLATE_TREE_SYNC_PASS,
        projectFile: dest,
        deliverableContent: deliverable,
        onConflictSkip: () => {
          console.log(
            `  ⏭️  CONFLICT DISPOSITION (SKIP): ${rel}  ${reason}  — project-evolved since the last delivery AND template changed; project copy PRESERVED (non-zero exit at completion)`,
          );
          console.log(
            "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
          );
        },
      });
      if (!proceeded) continue;
      if (isLocallyModified(dest)) {
        console.log(`  ⚠️  CONFLICT ${rel}  ${reason}  (local modifications exist)`);
        recordDecision(
          rel,
          claim.policy,
          TEMPLATE_TREE_SYNC_PASS,
          "CONFLICT",
          `${reason} — uncommitted local modifications overwritten (apply refuses a dirty tree until they are committed)`,
          priorBaselines[rel],
          "WARN",
        );
      } else {
        console.log(`  UPDATE ${rel}  ${reason}`);
        // v1.125.0 (§4.1 row 2): an equal-version drift that survives the ownership
        // guard (no project-only sections) and the evolved guard is baseline-proven —
        // the S1 vocabulary applies instead of the version-gated ADOPT label.
        const eqAdvance =
          reason === "(equal-version content drift)" &&
          classifyCandidate(rel, dest, deliverable)?.state === "UNTOUCHED";
        recordDecision(
          rel,
          claim.policy,
          TEMPLATE_TREE_SYNC_PASS,
          eqAdvance ? "SYNC_TEMPLATE_ADVANCE" : "ADOPT",
          eqAdvance
            ? "same footer version, project file still equals its delivered baseline (hash match) — the un-bumped template edit delivers verbatim (noteDelivered refreshes the baseline row)"
            : `${reason} — version-gated delivery over the delivered baseline`,
          priorBaselines[rel],
        );
      }
      if (!dryRun) {
        if (rel === "docs/context.md") {
          // T-20260930-025: render the scaffold placeholder map ([Project Name],
          // <variant-name>, …) before every write — the template bytes carry
          // `[Project Name]` in the H1, so each version-bumped re-delivery regressed
          // the substituted name and re-tripped the audit placeholder WARN (v1.58.0
          // agents/ precedent; one render path with new-project §5 via the shared
          // applySubstitutions). Pure and token-idempotent for already-rendered text.
          writeFileSync(
            dest,
            applySubstitutions(readFileSync(abs, "utf8"), {
              projectName: resolvedProjectName,
              description: "",
              characteristics: "",
              variantName: variant,
              countryDisplayName: "",
            }),
          );
        } else {
          copyFileSync(abs, dest);
        }
        noteDelivered(rel);
      }
      console.log(`  ${dryTag}COPIED: ${rel}`);
      treeChanged++;
    }
  }
  if (treeChanged === 0) console.log("  (no uncovered template files — project already at parity)");
  console.log("");
}

// ── GRAFT→TRAIL MCP CORRECTIVE (migration marker: .trail/) ───────────────────
console.log("--- GRAFT→TRAIL MCP CORRECTIVE ---");
{
  {
    let correctedCount = 0;
    const migratedToTrail = existsSync(join(projectDir, ".trail"));
    const isGraftEntry = (name: string, cfg: Record<string, unknown>): boolean => {
      if (!migratedToTrail) return false;
      if (name === "graft") return true;
      const argv = [String(cfg.command ?? ""), ...((cfg.args as unknown[] | undefined) ?? []).map(String)].join(" ");
      return argv.includes("@nanonets/graft");
    };
    const TRAIL_ENTRY = { command: "trail", args: ["mcp"] };

    // JSON surfaces: .mcp.json (retired surface — corrected in place, never
    // re-seeded), .gemini/settings.json (mcpServers object form), opencode.json
    // (mcp key, command ARRAY form — v1.96.0 revision after the co-price dry-run
    // showed the object-form pass missing its graft entry entirely)
    for (const rel of [".agents/mcp.json", ".mcp.json", ".gemini/settings.json", "opencode.json"]) {
      if (rel === ".mcp.json" && !selectedProfiles.includes("claude")) continue;
      if (rel === ".gemini/settings.json" && !selectedProfiles.includes("antigravity")) continue;
      const abs = join(projectDir, rel);
      if (!existsSync(abs)) {
        if (rel === "opencode.json" || tombstoneSkip(rel, "CORRECTIVE", "GRAFT_TRAIL_MCP")) continue;
        const seeded = addTrailJson("{}");
        if (!dryRun) {
          mkdirSync(dirname(abs), { recursive: true });
          const tmp = `${abs}.trail-${process.pid}.tmp`;
          writeFileSync(tmp, seeded);
          renameSync(tmp, abs);
        }
        recordDecision(
          rel,
          "CORRECTIVE",
          "GRAFT_TRAIL_MCP",
          "UPDATE",
          "Trail MCP registration added to absent config",
          undefined,
          "INFO",
        );
        correctedCount++;
        continue;
      }
      let doc: { mcpServers?: Record<string, Record<string, unknown>>; mcp?: Record<string, Record<string, unknown>> };
      try {
        const original = readFileSync(abs, "utf8");
        // Validate customized Trail entries before the migration edits anything.
        if (rel !== "opencode.json") addTrailJson(original);
        doc = JSON.parse(original);
      } catch {
        recordDecision(
          rel,
          "CORRECTIVE",
          "GRAFT_TRAIL_MCP",
          "CONFLICT",
          "invalid JSON, unsupported server shape, or custom Trail registration — left untouched (manual review required)",
          undefined,
          "ERROR",
        );
        continue;
      }
      const isOpencode = rel === "opencode.json";
      let servers = isOpencode ? doc.mcp : doc.mcpServers;
      if (!servers && !isOpencode) servers = doc.mcpServers = {};
      if (!servers || typeof servers !== "object" || Array.isArray(servers)) continue;
      const isGraftArray = (name: string, cfg: Record<string, unknown>): boolean => {
        if (!migratedToTrail) return false;
        if (name === "graft") return true;
        const arr = (cfg.command as unknown[] | undefined) ?? [];
        return arr.map(String).some((a) => a.includes("@nanonets/graft") || a === "graft");
      };
      const removed: string[] = [];
      for (const [name, cfg] of Object.entries(servers)) {
        const graft = isOpencode ? isGraftEntry(name, cfg) || isGraftArray(name, cfg) : isGraftEntry(name, cfg);
        if (graft) {
          delete servers[name];
          removed.push(name);
        }
      }
      let injected = false;
      if (isOpencode) {
        if (!servers.trail) {
          servers.trail = { type: "local", command: ["trail", "mcp"] };
          injected = true;
        }
      } else if (!servers.trail) {
        servers.trail = { ...TRAIL_ENTRY };
        injected = true;
      }
      if (removed.length > 0 || injected) {
        if (!dryRun) {
          const tmp = `${abs}.trail-${process.pid}.tmp`;
          writeFileSync(tmp, JSON.stringify(doc, null, 2) + "\n");
          renameSync(tmp, abs);
        }
        const detail = [
          removed.length ? `graft-era entries removed: ${removed.join(", ")}` : "",
          injected ? "trail entry injected (absent)" : "",
        ]
          .filter(Boolean)
          .join("; ");
        recordDecision(rel, "CORRECTIVE", "GRAFT_TRAIL_MCP", "UPDATE", detail, undefined, "INFO");
        console.log(`  ${dryTag}CORRECTED: ${rel}  (${detail})`);
        correctedCount++;
      } else {
        recordDecision(
          rel,
          "CORRECTIVE",
          "GRAFT_TRAIL_MCP",
          "SKIP",
          "clean — no graft-era MCP entries (mcpServers only); file-level settings divergence is reported by the JSON_MERGE census row",
          undefined,
          "INFO",
        );
      }
    }

    // TOML surface: .codex/config.toml — textual block surgery
    tomlSurface: {
      const rel = ".codex/config.toml";
      const abs = join(projectDir, rel);
      if (
        selectedProfiles.includes("codex") &&
        (!existsSync(abs) ? !tombstoneSkip(rel, "CORRECTIVE", "GRAFT_TRAIL_MCP") : true)
      ) {
        const text = existsSync(abs) ? readFileSync(abs, "utf8") : "";
        let ensured: string;
        try {
          ensured = addTrailToml(text);
        } catch {
          recordDecision(
            rel,
            "CORRECTIVE",
            "GRAFT_TRAIL_MCP",
            "CONFLICT",
            "invalid TOML or custom Trail registration — manual review required",
            undefined,
            "ERROR",
          );
          break tomlSurface;
        }
        const lines = text.split("\n");
        const out: string[] = [];
        let removedBlock = false;
        let skipBlock = false;
        const hasTrail = ensured === text;
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (migratedToTrail && /^\[mcp_servers\.graft\]/.test(line)) {
            skipBlock = true;
            removedBlock = true;
            continue;
          }
          if (skipBlock) {
            if (/^\[/.test(line)) {
              skipBlock = false;
              out.push(line);
            }
            continue;
          }
          out.push(line);
        }
        let injected = false;
        if (!hasTrail) {
          out.push("", "[mcp_servers.trail]", 'command = "trail"', 'args = ["mcp"]');
          injected = true;
        }
        if (removedBlock || injected) {
          if (!dryRun) {
            mkdirSync(dirname(abs), { recursive: true });
            const tmp = `${abs}.trail-${process.pid}.tmp`;
            writeFileSync(tmp, out.join("\n"));
            renameSync(tmp, abs);
          }
          const detail = [
            removedBlock ? "graft block removed: [mcp_servers.graft]" : "",
            injected ? "trail block injected (absent)" : "",
          ]
            .filter(Boolean)
            .join("; ");
          recordDecision(rel, "CORRECTIVE", "GRAFT_TRAIL_MCP", "UPDATE", detail, undefined, "INFO");
          console.log(`  ${dryTag}CORRECTED: ${rel}  (${detail})`);
          correctedCount++;
        } else {
          recordDecision(
            rel,
            "CORRECTIVE",
            "GRAFT_TRAIL_MCP",
            "SKIP",
            "clean — no graft-era entries, trail present",
            undefined,
            "INFO",
          );
        }
      }
    }
    // ZCode prefers its project override over .agents/mcp.json when present.
    // Do not create an override when absent, as that would hide the fallback.
    {
      const rel = ".zcode/config.json";
      const abs = join(projectDir, rel);
      if (existsSync(abs)) {
        const before = readFileSync(abs, "utf8");
        try {
          const after = addTrailZcodeJson(before);
          if (after !== before) {
            if (!dryRun) {
              const tmp = `${abs}.trail-${process.pid}.tmp`;
              writeFileSync(tmp, after);
              renameSync(tmp, abs);
            }
            recordDecision(
              rel,
              "CORRECTIVE",
              "GRAFT_TRAIL_MCP",
              "UPDATE",
              "Trail MCP added to existing ZCode override",
              undefined,
              "INFO",
            );
            console.log(`  ${dryTag}CORRECTED: ${rel}  (Trail MCP added to existing ZCode override)`);
            correctedCount++;
          }
        } catch {
          recordDecision(
            rel,
            "CORRECTIVE",
            "GRAFT_TRAIL_MCP",
            "CONFLICT",
            "invalid or customized ZCode Trail registration — manual review required",
            undefined,
            "ERROR",
          );
        }
      }
    }
    if (correctedCount === 0) console.log("  OK     all MCP surfaces clean");
  }
}
console.log("");

// ── IDENTITY SEED: docs/project.md (add-if-missing render — spec
//    2026-09-24-scaffold-identity-overview-design.md §13.2) ─────────────────────
// The TEMPLATE TREE SYNC walk above enumerates TEMPLATE-SIDE files only, so the
// upgrade-policy ADD_IF_MISSING claim for docs/project.md can never fire there
// (the path has no template-side counterpart — only the .template.md SSOT, which
// stays TEMPLATE_ONLY/scaffold-removed). This dedicated step closes that delivery
// gap. Seed ONLY when docs/project.md is absent: an existing file (fresh scaffold,
// or any project that already filled it) produces no write and no verdict
// (AC4: never overwritten). Rendering reuses the SAME applySubstitutions() path
// new-project §5.2 uses, read from THIS run's resolved commonDir (H6 parity —
// the tag-extracted copy under --version <tag>); the TODO(project-overview)
// fallback lines are not tokens and survive rendering untouched, so a seeded
// undescribed project lands in exactly the audit-WARN-visible state R4 intends.
{
  const identityTplPath = join(commonDir, "docs", "project.template.md");
  const identityDestPath = join(projectDir, "docs", "project.md");
  // isLocallyModified covers the dirty-tree corner: a user-edited but UNCOMMITTED
  // docs/project.md is snapshotted into preUpgradeDirty before the pre-upgrade
  // stash (push -u) removes it from disk — without this guard the seed would fire
  // on the stashed-clean tree and the pop would leave the seeded form on top
  // (AC4 violation for uncommitted identity content). Present-but-dirty → skip.
  if (
    !scaffoldSkip("docs/project.md") &&
    existsSync(identityTplPath) &&
    !existsSync(identityDestPath) &&
    !isLocallyModified(identityDestPath)
  ) {
    console.log("  NEW    docs/project.md  (identity seed — add-if-missing)");
    if (!dryRun) {
      const identityRendered = applySubstitutions(readFileSync(identityTplPath, "utf8"), {
        projectName: resolvedProjectName,
        description: "A new project",
        characteristics: "",
        variantName: variant,
        countryDisplayName: "",
      });
      mkdirSync(dirname(identityDestPath), { recursive: true });
      writeFileSync(identityDestPath, identityRendered, "utf8");
      noteDelivered("docs/project.md");
    }
    recordDecision(
      "docs/project.md",
      "ADD_IF_MISSING",
      "IDENTITY SEED",
      "NEW",
      "identity seed rendered (absent from the project — AC4: existing files are never overwritten)",
    );
    console.log(`  ${dryTag}COPIED: docs/project.md`);
    treeChanged++;
  }
}

// ── AI GOVERNANCE SEED: docs/ai-governance/assessment.json (add-if-missing
//    render — design docs/designs/2026-12-19-ai-governance-and-audit-design.md) ─
// The template seed is docs/ai-governance/assessment.template.json (TEMPLATE_ONLY)
// and the project assessment is project-owned state (ADD_IF_MISSING defensive no-op).
// Dedicated seed step (same shape as IDENTITY SEED): seed ONLY when absent; an
// existing project assessment is never overwritten.
function resolveAssessmentSubject(dir: string): string {
  // Linked worktrees (e.g. Projects/co-newbiz-upgrade-wt used by upgrade waves)
  // carry a checkout directory name that is NOT the canonical project identity;
  // the fleet auditor expects subject == project repository name. Derive it from
  // the origin remote URL (no network), falling back to basename(dir).
  let remoteUrl: string | undefined;
  try {
    const r = spawnSync("git", ["-C", dir, "remote", "get-url", "origin"], { encoding: "utf8" });
    if (r.status === 0) remoteUrl = (r.stdout ?? "").trim();
  } catch {
    /* fall through to directory basename */
  }
  return deriveAssessmentSubjectFromRemote(remoteUrl, resolvedProjectName);
}
{
  const assessmentTplPath = join(commonDir, "docs", "ai-governance", "assessment.template.json");
  const assessmentDestPath = join(projectDir, "docs", "ai-governance", "assessment.json");
  // A common-only sync (template source) has no variant template to read.
  const variantAssessmentPath = join(templatesDir, "docs", "ai-governance", "assessment.json");
  const variantAssessmentText = existsSync(variantAssessmentPath) ? readFileSync(variantAssessmentPath, "utf8") : null;
  if (existsSync(assessmentDestPath)) {
    const obligations = parseVariantAssessment(variantAssessmentText)?.obligations ?? [];
    for (const id of openDelegatedRows(readFileSync(assessmentDestPath, "utf8"), obligations)) {
      console.log(
        `  NOTICE ${dryTag}docs/ai-governance/assessment.json: '${id}' is delegated by template ${variant} and still open (file not changed)`,
      );
    }
  }
  if (
    !scaffoldSkip("docs/ai-governance/assessment.json") &&
    existsSync(assessmentTplPath) &&
    !existsSync(assessmentDestPath) &&
    !isLocallyModified(assessmentDestPath)
  ) {
    console.log("  NEW    docs/ai-governance/assessment.json  (AI governance seed — add-if-missing)");
    if (!dryRun) {
      const rendered = renderAssessmentSeed(readFileSync(assessmentTplPath, "utf8"), {
        subject: resolveAssessmentSubject(projectDir),
        scope: "project",
        ...(commonOnlySync ? {} : { variant: { name: variant, assessmentText: variantAssessmentText } }),
        onWarning: (message) => console.warn(`  ⚠️  ${message}`),
      });
      mkdirSync(dirname(assessmentDestPath), { recursive: true });
      writeFileSync(assessmentDestPath, rendered, "utf8");
      noteDelivered("docs/ai-governance/assessment.json");
    }
    recordDecision(
      "docs/ai-governance/assessment.json",
      "ADD_IF_MISSING",
      "AI GOVERNANCE SEED",
      "NEW",
      "AI governance assessment seed rendered (absent from the project — existing assessments are never overwritten)",
    );
    console.log(`  ${dryTag}COPIED: docs/ai-governance/assessment.json`);
    treeChanged++;
  }
}

// ── EXTERNAL DEPS: pinned external-dependency manifest pass (v1.91.0, D3) ─────
// Runs AFTER the TEMPLATE TREE SYNC pass (design 2026-11-07-external-deps-
// machinery D3) — the tree delivery is settled, so the manifest rewrites here
// can never be clobbered by a same-run delivery. Core in runExternalDepsPass()
// (shared with the --external-deps-only early branch above).
{
  const depsOutcome = runExternalDepsPass({
    projectDir,
    commonDir,
    templatesDir,
    dryRun,
    record: (path, policy, pass, verdict, detail, severity) => {
      recordDecision(
        path,
        policy,
        pass,
        verdict as DecisionVerdict,
        detail,
        undefined,
        severity as DeliveryDecision["severity"] | undefined,
      );
    },
  });
  treeChanged += depsOutcome.changed;
  if (depsOutcome.failures > 0) {
    console.log(
      `  ⚠️  EXTERNAL DEPS: ${depsOutcome.failures} failure(s) this run — see the WARN rows above (retry: bun scripts/upgrade-project.ts <project> --external-deps-only)`,
    );
  }
  console.log("");
}

// ── ENV_SAMPLE SYNC: .env.sample (country-aware template delivery, merge-based) ───────────
// Formerly a PRESERVE file (removed from upgrade-policy.ts PRESERVE_FILES in v1.23.0):
// scaffold-time country pruning (prune-country-scoped-assets.ts) strips country-scoped
// env blocks from the project copy, so a wholesale template re-copy would re-inject them
// (same failure shape as the skill re-injection prune below). Deliver the template content
// through the shared lib with the project's detected country applied — new template env
// keys reach existing projects without resurrecting pruned country profiles. Region-neutral
// projects (country 'none') receive the all-blocks-stripped form, exactly as the scaffold
// left them. Delivery is a MERGE (lib/env-sample.ts mergeEnvSample): the template body is
// delivered, same-NAME keys are superseded by the template line, and project-only keys,
// their section dividers, inline notes, and commented-out documentation keys are preserved
// verbatim under a marker section — a customized .env.sample like co-price's 16 project
// keys survives an upgrade (the mergeGitleaksToml lesson).
console.log("--- ENV_SAMPLE SYNC: .env.sample (country-aware) ---");
{
  const envTplPath = resolveTemplate(".env.sample");
  const envDestPath = join(projectDir, ".env.sample");
  if (scaffoldSkip(".env.sample")) {
    console.log("  SKIP   .env.sample  (scaffold-only)");
  } else if (!envTplPath) {
    console.log("  (no template .env.sample — nothing to sync)");
  } else {
    const envPrune = pruneCountryScopedEnvBlocks(readFileSync(envTplPath, "utf8"), detectedCountry);
    for (const warn of envPrune.warnings) console.log(`  ⚠️  template .env.sample: ${warn}`);
    if (envPrune.unbalanced) {
      console.log("  ⚠️  SKIP   .env.sample  (unbalanced country-scoped markers in template — not delivered)");
    } else if (!existsSync(envDestPath)) {
      if (tombstoneSkip(".env.sample", "SYNC", "ENV_SAMPLE SYNC")) {
        // D2 (U-20261028-001): tombstoned — delivery refused, nothing written.
      } else {
        console.log("  NEW    .env.sample");
        if (!dryRun) writeFileSync(envDestPath, envPrune.output, "utf8");
        recordDecision(
          ".env.sample",
          "SYNC",
          "ENV_SAMPLE SYNC",
          "NEW",
          `delivered (country profile: ${detectedCountry === "none" ? "region-neutral" : detectedCountry})`,
        );
        noteDelivered(".env.sample");
        console.log(
          `  ${dryTag}WROTE: .env.sample  (country profile: ${detectedCountry === "none" ? "region-neutral" : detectedCountry})`,
        );
        treeChanged++;
      }
    } else {
      const currentEnv = readFileSync(envDestPath, "utf8");
      const envMerge = mergeEnvSample(envPrune.output, currentEnv);
      if (envMerge.output === currentEnv) {
        console.log("  OK     .env.sample  (in sync)");
      } else {
        // D2 matrix (ENV_SAMPLE row): the country-aware merge delivery over
        // committed project evolution escalates to CONFLICT (ERROR) — default SKIP.
        const proceeded = evolvedDeliveryGuard({
          rel: ".env.sample",
          policy: "SYNC",
          pass: "ENV_SAMPLE SYNC",
          projectFile: envDestPath,
          deliverableContent: envMerge.output,
          onConflictSkip: () => {
            console.log(
              "  ⏭️  CONFLICT DISPOSITION (SKIP): .env.sample  — project-evolved since the last delivery AND template changed; project copy PRESERVED (non-zero exit at completion)",
            );
            console.log(
              "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
            );
          },
        });
        if (proceeded) {
          if (isLocallyModified(envDestPath)) {
            console.log(
              "  ⚠️  CONFLICT .env.sample  (content changed — local modifications exist; apply refuses a dirty tree until they are committed)",
            );
            recordDecision(
              ".env.sample",
              "SYNC",
              "ENV_SAMPLE SYNC",
              "CONFLICT",
              "merge delivery over uncommitted local modifications (apply refuses a dirty tree until they are committed)",
              priorBaselines[".env.sample"],
              "WARN",
            );
          } else {
            console.log("  UPDATE .env.sample");
            recordDecision(
              ".env.sample",
              "SYNC",
              "ENV_SAMPLE SYNC",
              "MERGE",
              "country-aware merge delivered — template keys re-delivered, project-only keys preserved",
              priorBaselines[".env.sample"],
            );
          }
          const { added, removed } = lineDiffCounts(currentEnv.split("\n"), envMerge.output.split("\n"));
          console.log(
            `    Lines: ${currentEnv.split("\n").length} -> ${envMerge.output.split("\n").length}  (+${added}/-${removed})`,
          );
          if (envMerge.overriddenKeys.length > 0) {
            console.log(`    Template-superseded keys: ${envMerge.overriddenKeys.join(", ")}`);
          }
          if (envMerge.preservedKeys.length > 0) {
            const shown = envMerge.preservedKeys.slice(0, 8).join(", ");
            const rest = envMerge.preservedKeys.length - Math.min(8, envMerge.preservedKeys.length);
            console.log(`    Preserved project-only keys: ${shown}${rest > 0 ? ` +${rest} more` : ""}`);
          }
          if (!dryRun) writeFileSync(envDestPath, envMerge.output, "utf8");
          noteDelivered(".env.sample");
          console.log(
            `  ${dryTag}WROTE: .env.sample  (country profile: ${detectedCountry === "none" ? "region-neutral" : detectedCountry})`,
          );
          treeChanged++;
        }
      }
    }
  }
}
console.log("");

// ── COUNTRY-SCOPED SKILL PRUNE (ADR-0057/0058) ────────────────────────────────
// The skill-copy passes above sync from templates/common/skills/ and, for variant
// skills, templates/<variant>/skills/ with no country awareness — they re-inject
// registry-listed country-scoped skills (k-dart/k-law/k-kosis) into projects whose
// target country doesn't match, silently undoing scaffold-time pruning. Mirror the
// registry logic of scripts/helpers/prune-country-scoped-assets.ts here instead of
// spawning it: the upgrade path needs --dry-run parity and a conflict guard the
// scaffold-time helper lacks. Registry scripts/ (currently empty) are NOT pruned here —
// the upgrade path syncs scripts only from the (unscoped) registry. Country-scoped
// .env.sample blocks are handled upstream by the ENV_SAMPLE SYNC pass (shared
// lib/env-sample-blocks.ts), so they arrive already pruned.
// v1.137.0 (T-20261207-023): the per-skill lifecycle record
// (docs/lifecycle/skills/<name>.md) is gated by the TEMPLATE TREE SYNC WORKSPACE
// claim ABOVE, from the same precomputed registry (withheldCountrySkillRecords) —
// the registry read is hoisted, not duplicated here.
// MUST run before the post-upgrade sync-skills.ts invoke so platform mirrors are
// regenerated from the already-pruned skills/ root.
console.log("--- COUNTRY-SCOPED SKILL PRUNE ---");
let countryPrunedSkills = 0;
{
  const scopedSkills = countryScopedSkillsRegistry;
  const prunedCountrySkills: string[] = [];
  for (const [skillName, scopedCountry] of Object.entries(scopedSkills)) {
    if (detectedCountry !== "none" && detectedCountry === scopedCountry) continue; // country matches — keep
    // SAFETY (v1.17.1): a skill the project's own variant.json deliberately
    // registers in skill_manifest.variant_specific is an adopted asset, not
    // scaffold residue (observed 2026-08-29: co-newbiz's manifest declares
    // k-law, yet an upgrade with an undetected country silently pruned it).
    if (projectManifestSkills.has(skillName)) {
      console.log(
        `  ⚠️  KEEP ${skillName}/  (${scopedCountry}-scoped, project country ${detectedCountry})  — declared in the project variant.json skill_manifest`,
      );
      continue;
    }
    for (const skillBase of PLATFORM_SKILL_BASES) {
      const projSkillDir = join(projectDir, skillBase, skillName);
      if (!existsSync(projSkillDir) || scaffoldSkip(`${skillBase}/${skillName}/SKILL.md`)) continue;
      const skillMd = join(projSkillDir, "SKILL.md");
      if (existsSync(skillMd)) {
        // Stock template content (any source the copy passes above would use) is
        // always safe to prune — this covers freshly re-injected copies, which are
        // UNTRACKED and therefore look "locally modified" to git status.
        const isStockCopy = [
          join(commonDir, "skills", skillName, "SKILL.md"),
          join(templatesDir, "skills", skillName, "SKILL.md"),
        ].some((src) => existsSync(src) && fileHash(src) === fileHash(skillMd));
        // SAFETY: a scoped skill that diverged from the template AND carries local
        // modifications is a legacy intentional fork (e.g. a project that forked
        // k-law before the registry existed) — keep it and surface the conflict.
        if (!isStockCopy && isLocallyModified(skillMd)) {
          console.log(
            `  ⚠️  CONFLICT ${skillBase}/${skillName}/  ${scopedCountry}-scoped, project country ${detectedCountry}  (locally modified, kept)`,
          );
          continue;
        }
      }
      console.log(
        `  ${dryTag}PRUNE  ${skillBase}/${skillName}/  (${scopedCountry}-scoped, project country: ${detectedCountry})`,
      );
      // E2 (DEC-20261111-01 D4): a prune never silently deletes LOCAL-PATCH markers.
      if (
        deletionMarkerLossBlocks(
          `${skillBase}/${skillName}`,
          "COUNTRY_SCOPED_PRUNE",
          "COUNTRY-SCOPED SKILL PRUNE",
          projSkillDir,
        )
      )
        continue;
      prunedCountrySkills.push(skillName);
      if (!dryRun) rmSync(projSkillDir, { recursive: true, force: true });
      countryPrunedSkills++;
    }
  }
  if (Object.keys(scopedSkills).length === 0) {
    console.log("  (no country-scoped skills registered — nothing to check)");
  } else if (countryPrunedSkills === 0) {
    console.log("  (no country-scoped skills needed pruning)");
  }

  // v1.39.0 (T-20260921-006): pruned skills must not survive as dangling
  // references — scrub AGENTS.md skill-path lines and variant context mentions.
  if (!dryRun && prunedCountrySkills.length > 0) {
    const agentsPath = join(projectDir, "AGENTS.md");
    if (existsSync(agentsPath)) {
      const lines = readFileSync(agentsPath, "utf8").split("\n");
      const kept = lines.filter(
        (line) => !prunedCountrySkills.some((n: string) => line.includes(`skills/${n}/SKILL.md`)),
      );
      if (kept.length !== lines.length) {
        writeFileSync(agentsPath, kept.join("\n"), "utf8");
        console.log(`  SCRUB  AGENTS.md — removed ${lines.length - kept.length} pruned-skill reference line(s)`);
      }
    }
    const ctxPath = join(projectDir, "docs", `${variant}.context.md`);
    if (existsSync(ctxPath)) {
      const lines = readFileSync(ctxPath, "utf8").split("\n");
      // Match all three reference shapes the context docs use (spec
      // 2026-10-05-country-prune-context-scrub-design.md) — inline-code name,
      // bold table row, skill-path mention — so pre-fix scaffolds lose their
      // dangling row on the next upgrade.
      const kept = lines.filter(
        (line) =>
          !prunedCountrySkills.some(
            (n: string) =>
              line.includes(`\`${n}\``) || line.includes(`**${n}**`) || line.includes(`skills/${n}/SKILL.md`),
          ),
      );
      if (kept.length !== lines.length) {
        writeFileSync(ctxPath, kept.join("\n"), "utf8");
        console.log(`  SCRUB  docs/${variant}.context.md — removed ${lines.length - kept.length} pruned-skill line(s)`);
      }
    }
  }
}
console.log("");

// ── VARIANT-SCOPE SKILL PRUNE (docs/designs/2026-08-28-skill-hygiene-and-conventions-design.md;
//    T-20261101-001 adjudication, v1.88.0)
// Owner-curated registry: docs/workspace-schema.json `variant_scoped_skills` maps
// variant → skills exclusive to that variant. If such a skill reaches a project whose
// variant does not own it (typically via a mistaken promotion into templates/common
// followed by the SYNC_IF_NEWER skills pass), prune it from the project's skills/
// SSOT + the platform mirrors. Registry-driven (ADR-0057/0058 pattern) — heuristics
// cannot safely distinguish variant-exclusive skills from genuinely common ones.
//
// T-20261101-001 adjudication (v1.88.0): the 0.26.0 co-develop incident — 3 adopted
// skills silently `git rm`-ed while the earlier SYNC_IF_NEWER pass had logged PRESERVE
// rows for the same paths — was a pass-ordering artifact between two ownership models.
// Two fixes, per the ruling:
//   (a) LOUDNESS — every destructive action records a decision row (DELETE, contractually
//       WARN). A PRESERVE row from an earlier pass next to a silent deletion is now
//       impossible; the decision log owns the full prune story.
//   (b) CROSS-VARIANT ADOPTION PROTECTION — a skill whose skills/ SSOT dir exists but
//       which has NEITHER a variant.json skill_manifest.variant_specific entry NOR a
//       counterpart in the project's delivery lineage (templates/common/skills +
//       templates/<variant>/skills) is a project-adopted asset, not scaffold residue —
//       the same ownership model PRUNE REMOVED applies. It is SKIPPED with a WARN row
//       ("unregistered project-adopted skill — seed variant.json to opt into pruning")
//       instead of deleted. Pruning still proceeds for the pass's real job — registry-
//       detected foreign skills the project did not adopt: promotion-mistake copies that
//       DO have a template counterpart, and mirror-only residue (no SSOT dir).
//       Manifest-seeded skills keep the v1.43.0 KEEP behavior (now with a decision row).
const VARIANT_SCOPE_PRUNE_PASS = "VARIANT-SCOPE SKILL PRUNE";
console.log("--- VARIANT-SCOPE SKILL PRUNE ---");
// ── source-variant adoption-residue arm (v1.113.0, T-20261120-001 — design
//    docs/designs/2026-11-20-adoption-gaps-batch-design.md; U-20261119-002 gap 3).
// Runs BEFORE the registry-driven loop below: an adoption-residue prune removes
// exactly the skills the registry arm's cross-variant protection would SKIP loudly
// (manifest-seeded / unregistered project-adopted), so running it first keeps the
// decision log contradiction-free. Fail-safe: the arm fires only on the full proof
// chain (adoption provenance present + source template exists + variant.json
// identity flipped away from the adoption variant + target differs); every skill
// additionally passes the six-way conjunction in selectSourceVariantPruneCandidates.
{
  const provenance = loadAdoptionProvenance(projectDir);
  const projectVariantName = (() => {
    try {
      const vj = JSON.parse(readFileSync(join(projectDir, "variant.json"), "utf-8")) as { name?: unknown };
      return typeof vj?.name === "string" && vj.name ? vj.name : null;
    } catch {
      return null;
    }
  })();
  // NOTE: templatesDir is templates/<variant> (the TARGET) in this engine — the
  // SOURCE variant root must be rebuilt from the templates root.
  const templatesRoot = join(workspaceRoot, "templates");
  const sourceDir = provenance ? join(templatesRoot, provenance.sourceVariant) : null;
  const armArmed =
    provenance !== null &&
    sourceDir !== null &&
    existsSync(sourceDir) &&
    isAdoptionIdentityFlipped(projectVariantName, provenance.sourceVariant) === true &&
    variant !== provenance.sourceVariant;
  if (!armArmed) {
    if (
      provenance &&
      variant !== provenance.sourceVariant &&
      isAdoptionIdentityFlipped(projectVariantName, provenance.sourceVariant) === false
    ) {
      console.log(
        `  ℹ️  adoption provenance: variant.json still self-declares the adoption variant '${provenance.sourceVariant}' while upgrading to '${variant}' — manifest-seeded skills keep their KEEP; flip the identity to enable source-variant residue pruning`,
      );
      recordDecision(
        "skills/ (adoption residue)",
        "VARIANT_SCOPE_PRUNE",
        VARIANT_SCOPE_PRUNE_PASS,
        "SKIP",
        `identity not flipped — variant.json still self-declares the adoption variant '${provenance.sourceVariant}'; source-variant residue pruning requires the flip (fail-safe, never guesses)`,
      );
    }
  } else {
    const sourceJsonPath = join(sourceDir!, "variant.json");
    const sourceDeclared = new Set(
      existsSync(sourceJsonPath) ? declaredSkillNames(readFileSync(sourceJsonPath, "utf-8")) : [],
    );
    const targetJsonPath = join(templatesDir, "variant.json");
    const targetDeclared = new Set(
      existsSync(targetJsonPath) ? declaredSkillNames(readFileSync(targetJsonPath, "utf-8")) : [],
    );
    const commonSkills = new Set(listSkillDirNames(join(commonDir, "skills")));
    const presentSkills = new Set<string>();
    for (const base of PLATFORM_SKILL_BASES) {
      for (const name of listSkillDirNames(join(projectDir, base))) presentSkills.add(name);
    }
    const selection = selectSourceVariantPruneCandidates({
      provenance,
      projectVariantName,
      targetVariant: variant,
      projectManifestSkills,
      presentSkills,
      sourceDeclaredSkills: sourceDeclared,
      targetDeclaredSkills: targetDeclared,
      commonSkills,
    });
    for (const { skill, reason } of selection.keep) {
      console.log(`  ⚠️  RESIDUE KEEP ${skill}/  (adoption variant: ${provenance.sourceVariant})  — ${reason}`);
      recordDecision(
        `skills/${skill}`,
        "VARIANT_SCOPE_PRUNE",
        VARIANT_SCOPE_PRUNE_PASS,
        "SKIP",
        `source-variant adoption residue kept — ${reason} (adoption variant: ${provenance.sourceVariant})`,
      );
    }
    let residuePruned = 0;
    for (const skill of selection.prune) {
      for (const dir of PLATFORM_SKILL_BASES) {
        const target = join(projectDir, dir, skill);
        if (!existsSync(target) || scaffoldSkip(`${dir}/${skill}/SKILL.md`)) continue;
        // E2 (DEC-20261111-01 D4): a prune never silently deletes LOCAL-PATCH markers.
        if (deletionMarkerLossBlocks(`${dir}/${skill}`, "VARIANT_SCOPE_PRUNE", VARIANT_SCOPE_PRUNE_PASS, target))
          continue;
        console.log(
          `  ${dryTag}PRUNE  ${dir}/${skill}/  (adoption variant: ${provenance.sourceVariant} — residue after identity flip)`,
        );
        recordDecision(
          `${dir}/${skill}`,
          "VARIANT_SCOPE_PRUNE",
          VARIANT_SCOPE_PRUNE_PASS,
          "DELETE",
          `source-variant adoption residue pruned (adoption variant: ${provenance.sourceVariant}; variant.json identity flipped to '${projectVariantName}'; proven source-variant-seeded and undeclared by the project manifest, the target variant, and common — T-20261120-001 residue arm, decision-logged per the T-20261101-001 adjudication: DELETE verdicts are never silent)`,
        );
        if (!dryRun) {
          const gitRm = spawnSync("git", ["-C", projectDir, "rm", "-rf", "--quiet", `${dir}/${skill}`], {
            encoding: "utf8",
          });
          if (gitRm.status !== 0) rmSync(target, { recursive: true, force: true });
        }
        residuePruned++;
      }
    }
    if (selection.prune.length === 0) console.log(`  (no source-variant adoption residue — proven set clean)`);
    else
      console.log(
        `  residue pruned: ${residuePruned} path(s) across ${selection.prune.length} source-variant skill(s)`,
      );
    syncChanged += residuePruned;
  }
}
{
  const schemaPath = join(workspaceRoot, "docs", "workspace-schema.json");
  const ownedByOther: Array<{ skill: string; owner: string }> = [];
  if (existsSync(schemaPath)) {
    try {
      const schema = JSON.parse(readFileSync(schemaPath, "utf-8"));
      const map = schema?.variant_scoped_skills || {};
      for (const [ownerVariant, skills] of Object.entries(map as Record<string, string[]>)) {
        if (ownerVariant === "description" || !Array.isArray(skills)) continue;
        if (ownerVariant === variant) continue;
        for (const skill of skills as string[]) ownedByOther.push({ skill, owner: ownerVariant });
      }
    } catch (err) {
      console.log(`  ⚠️  could not parse docs/workspace-schema.json — skipping prune (${String(err)})`);
    }
  }
  if (ownedByOther.length === 0) {
    console.log("  (no variant_scoped_skills registered for other variants — nothing to check)");
  } else {
    let foreignPruned = 0;
    for (const { skill, owner } of ownedByOther) {
      // SAFETY (v1.43.0, v1.17.1 symmetry): a skill the project's own variant.json
      // deliberately registers in skill_manifest.variant_specific is an adopted
      // asset, not scaffold residue — an adoption run seeds the manifest precisely
      // so that foreign-domain skills survive this registry-driven prune.
      // v1.88.0: the KEEP is decision-logged (SKIP, INFO) — no silent survivals either.
      if (projectManifestSkills.has(skill)) {
        console.log(
          `  ⚠️  KEEP ${skill}/  (owning variant: ${owner})  — declared in the project variant.json skill_manifest`,
        );
        recordDecision(
          `skills/${skill}`,
          "VARIANT_SCOPE_PRUNE",
          VARIANT_SCOPE_PRUNE_PASS,
          "SKIP",
          `KEEP — declared in the project variant.json skill_manifest.variant_specific (owning variant: ${owner}) — manifest-seeded adoption survives the registry-driven prune`,
        );
        continue;
      }
      // Cross-variant adoption protection (v1.88.0, T-20261101-001): a skill present
      // in the SSOT with no manifest entry AND no counterpart in the project's
      // delivery lineage is a project-adopted asset. The earlier SYNC_IF_NEWER pass
      // classified it PRESERVE ('project-only skill — no template counterpart');
      // deleting it here repeated the co-develop incident. Skip loudly — seeding
      // variant.json skill_manifest.variant_specific is the explicit adoption record.
      const ssotDir = join(projectDir, "skills", skill);
      if (existsSync(ssotDir)) {
        const hasTemplateCounterpart =
          existsSync(join(commonDir, "skills", skill)) || existsSync(join(templatesDir, "skills", skill));
        if (!hasTemplateCounterpart) {
          console.log(
            `  ⚠️  SKIP ${skill}/  (owning variant: ${owner})  — unregistered project-adopted skill — seed variant.json to opt into pruning`,
          );
          recordDecision(
            `skills/${skill}`,
            "VARIANT_SCOPE_PRUNE",
            VARIANT_SCOPE_PRUNE_PASS,
            "SKIP",
            `unregistered project-adopted skill — no variant.json skill_manifest.variant_specific entry and no template counterpart (templates/common/skills, templates/${variant}/skills) — the project's copy is project-owned (owning variant: ${owner}); seed variant.json to opt into pruning`,
            undefined,
            "WARN",
          );
          continue;
        }
      }
      for (const dir of PLATFORM_SKILL_BASES) {
        const target = join(projectDir, dir, skill);
        if (!existsSync(target) || scaffoldSkip(`${dir}/${skill}/SKILL.md`)) continue;
        // E2 (DEC-20261111-01 D4): a prune never silently deletes LOCAL-PATCH markers.
        if (deletionMarkerLossBlocks(`${dir}/${skill}`, "VARIANT_SCOPE_PRUNE", VARIANT_SCOPE_PRUNE_PASS, target))
          continue;
        console.log(`  ${dryTag}PRUNE  ${dir}/${skill}/  (owning variant: ${owner})`);
        recordDecision(
          `${dir}/${skill}`,
          "VARIANT_SCOPE_PRUNE",
          VARIANT_SCOPE_PRUNE_PASS,
          "DELETE",
          `foreign variant-scoped skill pruned (owning variant: ${owner}; registry-curated deletion — decision-logged per the T-20261101-001 adjudication: DELETE verdicts are never silent)`,
        );
        if (!dryRun) {
          const gitRm = spawnSync("git", ["-C", projectDir, "rm", "-rf", "--quiet", `${dir}/${skill}`], {
            encoding: "utf8",
          });
          if (gitRm.status !== 0) rmSync(target, { recursive: true, force: true });
        }
        foreignPruned++;
      }
    }
    if (foreignPruned === 0) console.log("  (project clean — no foreign variant skills present)");
    syncChanged += foreignPruned;
  }
}
console.log("");

// ── SKILLS_REGISTRY_RECONCILE: version, last_reviewed, and missing rows ───────
console.log("--- SKILLS_REGISTRY_RECONCILE: version, last_reviewed, status/owner, missing rows ---");
const projSkillsPath = join(projectDir, "skills");
const registryPath = join(projectDir, "skills", "SKILLS.md");
if (existsSync(registryPath) && existsSync(projSkillsPath) && !scaffoldSkip("skills/SKILLS.md")) {
  const registryContent = readFileSync(registryPath, "utf8");
  const delivered: Array<{
    skill: string;
    version: string;
    status?: string;
    owner?: string;
    lastReviewed?: string;
  }> = [];

  // For each SKILL.md in the project, collect the delivered frontmatter
  for (const skillName of readdirSync(projSkillsPath)) {
    const skillMdPath = join(projSkillsPath, skillName, "SKILL.md");
    if (!existsSync(skillMdPath)) continue;
    // T-20261113-002: self-managed skills are tool-owned; rows for them are optional,
    // so never synthesize or rewrite one. rootDir MUST be projectDir (cwd is the L0 root).
    if (isSelfManagedPath(`skills/${skillName}/SKILL.md`, projectDir)) {
      console.log(`  INFO: skills/${skillName} is self-managed — no registry row synthesized`);
      continue;
    }

    const fm = extractFrontmatterVersionAndReviewed(skillMdPath);
    if (!fm.version) continue;
    delivered.push({
      skill: skillName,
      version: fm.version,
      status: fm.status,
      owner: fm.owner,
      lastReviewed: fm.last_reviewed,
    });
  }

  // Reconcile: update existing rows in place; ADD rows for newly delivered
  // skills — the old behavior skipped missing rows ("don't synthesize"), which
  // forced a manual backfill across 11 projects when T-007 contract-skill
  // delivery landed new skills (T-20260922-001). Emitted cells are always
  // unquoted (helpers/skills-registry.ts).
  const reconciled = reconcileSkillRegistry(registryContent, delivered);
  const { updated, added } = reconciled;
  // SKILL.md frontmatter is the source of truth the skill audit checks rows
  // against; the delivered frontmatter can change owner/status (e.g. a local
  // skill replaced by the L0 copy), so align those cells too.
  const { content: updatedRegistry, aligned } = alignSkillRegistryRowsWithFrontmatter(reconciled.content, delivered);
  for (const skill of updated) {
    console.log(`  ${dryTag}RECONCILED: ${skill} (version/last_reviewed updated)`);
  }
  for (const skill of added) {
    console.log(`  ${dryTag}ADDED ROW: ${skill} (newly delivered skill had no registry row)`);
  }
  for (const skill of aligned) {
    console.log(`  ${dryTag}ALIGNED: ${skill} (status/owner set from SKILL.md frontmatter)`);
  }
  const registryChanged = updated.length + added.length + aligned.length > 0;

  if (registryChanged && !dryRun) {
    writeFileSync(registryPath, updatedRegistry, "utf8");
  }
} else {
  if (!existsSync(registryPath)) {
    console.log("  INFO: skills/SKILLS.md not found — skipping reconciliation");
  } else {
    console.log("  INFO: skills/ directory not found — skipping reconciliation");
  }
}
console.log("");

// ── OVERWRITE: docs/_common/ (allowlist) ──────────────────────────────────────
console.log("--- OVERWRITE: docs/_common/ (governance files) ---");
const DOCS_OVERWRITE = ["security.md"];
const DOCS_PRESERVE = ["phase-definitions.md", "context.md", "README.md", "README_ko.md"];
for (const fname of DOCS_OVERWRITE) {
  const src = join(commonDir, "docs", "_common", fname);
  const dest = join(projectDir, "docs", fname);
  if (!existsSync(src)) {
    console.log(`  SKIP (no template): docs/${fname}`);
    continue;
  }
  const rel = `docs/${fname}`;
  if (scaffoldSkip(rel)) continue;
  if (!existsSync(dest)) {
    console.log(`  NEW   docs/${fname}`);
    recordDecision(rel, "OVERWRITE", "DOCS_OVERWRITE", "NEW", "delivered — project copy did not exist");
  } else {
    // D2 matrix (OVERWRITE row): the docs/security.md whole-content overwrite
    // (upgrade-policy OVERWRITE claim, DOCS_OVERWRITE pass) escalates committed
    // project evolution to a CONFLICT (ERROR) disposition — default SKIP.
    diffSummary(dest, src);
    const deliverable = readFileSync(src, "utf8");
    const proceeded = evolvedDeliveryGuard({
      rel,
      policy: "OVERWRITE",
      pass: "DOCS_OVERWRITE",
      projectFile: dest,
      deliverableContent: deliverable,
      onConflictSkip: () => {
        console.log(
          `  ⏭️  CONFLICT DISPOSITION (SKIP): ${rel} — project-evolved since the last delivery AND template changed; project copy PRESERVED (non-zero exit at completion — see the delivery-conflicts summary)`,
        );
        console.log(
          "      proceed with --disposition adopt-template[=glob], or port the content template-side per design §6 (adjudicated-port procedure)",
        );
      },
    });
    if (proceeded) {
      if (isLocallyModified(dest)) {
        console.log(`  ⚠️  CONFLICT ${rel}  (local modifications exist — template will overwrite)`);
        recordDecision(
          rel,
          "OVERWRITE",
          "DOCS_OVERWRITE",
          "CONFLICT",
          "uncommitted local modifications overwritten by the template copy (apply refuses a dirty tree until they are committed)",
          priorBaselines[rel],
          "WARN",
        );
      } else {
        recordDecision(
          rel,
          "OVERWRITE",
          "DOCS_OVERWRITE",
          "ADOPT",
          "template copy delivered over the delivered baseline (version-gated)",
          priorBaselines[rel],
        );
      }
    } else {
      continue; // conflict-skip — do NOT overwrite, do not count
    }
  }
  if (!dryRun) {
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(src, dest);
    noteDelivered(rel);
  }
  console.log(`  ${dryTag}WROTE: ${rel}`);
  syncChanged++;
}
for (const fname of DOCS_PRESERVE) {
  if (existsSync(join(projectDir, "docs", fname))) {
    console.log(`  PRESERVE: docs/${fname}`);
    recordDecision(`docs/${fname}`, "PRESERVE", "OVERWRITE", "SKIP", "preserve-listed — never modified by the upgrade");
  }
}
console.log("");

// ── G10: --prune-removed (files in project but absent from template) ─────────────
let prunedCount = 0;
// ── DEPENDENCY GUARD (v1.35.0, T-20260920-001) ────────────────────────────────
// Delivered scripts may import bare packages (js-yaml, …) that live in the
// project-owned package.json — PROJECT_STATE_FILES the upgrader never writes.
// Report every missing package with its importers so the gap is loud in the
// plan (dry-run and apply alike) instead of surfacing as CI `Cannot find
// package` after merge. Report-only: no network, no lockfile churn.
{
  console.log("--- DEPENDENCY GUARD ---");
  const pkgFile = join(projectDir, "package.json");
  const declared = new Set<string>();
  if (existsSync(pkgFile)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
      for (const k of Object.keys(pkg.dependencies ?? {})) declared.add(k);
      for (const k of Object.keys(pkg.devDependencies ?? {})) declared.add(k);
    } catch (e) {
      console.error(`  ERROR: failed to parse package.json: ${(e as Error).message}`);
    }
  } else {
    console.log("  (no package.json — nothing delivered scripts can depend on)");
  }
  if (existsSync(pkgFile)) {
    const deliveredRoots = [join(templatesDir, "scripts"), join(commonDir, "scripts")];
    const imports = scanDeliveredScripts(deliveredRoots, workspaceRoot);
    const allPkgs = new Set(imports.map((i) => i.pkg));
    const missing = missingDependencies(declared, allPkgs);
    for (const pkg of missing) {
      const info = imports.find((i) => i.pkg === pkg)!;
      const files = info.importedBy.slice(0, 3).join(", ");
      const more = info.importedBy.length > 3 ? ` +${info.importedBy.length - 3} more` : "";
      console.log(`  MISSING  ${pkg}  (imported by ${files}${more})`);
    }
    if (missing.length > 0) {
      console.log(`  → run inside the project: bun add ${missing.join(" ")}`);
      console.log(`  Dependency guard: ${missing.length} missing package(s)`);
    } else {
      console.log("  OK: all delivered-script dependencies declared");
    }
  }
  console.log("");
}

if (pruneRemoved) {
  console.log("--- PRUNE REMOVED: files present in project but absent from template ---");
  // Check scripts/
  const pruneCategories = [
    // v1.95.0 (R2, T-20261108-008): the variant overlay counts as upstream — a
    // variant-template script present in the project is template-owned, not a
    // retired delivery, even when the root registry carries its L0+L2 row
    // (DEC-20261106-03 co-abap registration).
    {
      projDir: join(projectDir, "scripts"),
      tplDirs: [join(templatesDir, "scripts"), join(commonDir, "scripts")].filter((d) => existsSync(d)),
      ext: ".ts",
      label: "scripts/",
    },
    // v1.66.0 (T-20261006-009): consult the workspace-root agents/ SSOT too —
    // mirroring the skills/ category's v1.35.0 fix. An agent delivered from
    // the root SSOT (in agents/ but absent from variant/L1 trees) otherwise
    // hits the KEEP verdict with a factually wrong "project-owned" basis.
    {
      projDir: join(projectDir, "agents"),
      tplDirs: [join(templatesDir, "agents"), join(commonDir, "agents"), join(workspaceRoot, "agents")].filter(
        existsSync,
      ),
      ext: ".md",
      label: "agents/",
      skipFiles: ["README.md", "README_ko.md", "_COMMON.md"],
    },
    // v1.22.1: the skills category MUST consult the variant template's skills/ too —
    // variant-owned skills (e.g. co-abap's sap-*) are delivered by the VARIANT SKILLS
    // pass and are template-owned; consulting only templates/common/skills marked them
    // prunable for projects without variant.json (fleet dry-run catch, 2026-09-12).
    // v1.35.0 (T-20260920-003): consult L0 root skills/ too — a project skill
    // delivered from the workspace-root SSOT (not present in variant/L1 trees)
    // must never count as prunable; upstream = any source that delivers.
    {
      projDir: join(projectDir, "skills"),
      tplDirs: [join(templatesDir, "skills"), join(commonDir, "skills"), join(workspaceRoot, "skills")].filter(
        existsSync,
      ),
      ext: "/SKILL.md",
      label: "skills/",
      isSkill: true,
    },
  ];
  // v1.64.0 (U-20261006-005): retirement discriminator hoisted from the
  // retired-mirror sweep below so the skills/ SSOT prune shares it — a skill
  // absent from every upstream source is deleted ONLY when an explicit
  // retirement record marks it retired/deprecated; anything else is
  // project-owned content that must never be silently deleted (ADR-0080:
  // deprecation is the default exit, hard delete needs a recorded decision).
  const isRetiredSkill = (name: string): boolean => {
    const record = join(workspaceRoot, "docs", "lifecycle", "skills", `${name}.md`);
    if (existsSync(record) && / retired | deprecated /i.test(readFileSync(record, "utf8").slice(0, 4000))) return true;
    const mirrorSkill = join(projectDir, "skills", name, "SKILL.md");
    if (existsSync(mirrorSkill)) return false;
    let status = "";
    for (const mirrorRoot of [".claude", ".gemini", ".agents", ".codex", ".hermes"]) {
      const mf = join(projectDir, mirrorRoot, "skills", name, "SKILL.md");
      if (existsSync(mf)) {
        const m = readFileSync(mf, "utf8").match(/^status:\s*(\S+)/m);
        if (m) {
          status = m[1].toLowerCase();
          break;
        }
      }
    }
    return status === "retired" || status === "deprecated";
  };
  for (const cat of pruneCategories) {
    if (!existsSync(cat.projDir)) continue;
    // Collect all template file basenames. For identity-separated/common-only
    // projects, templates/<variant>/ may not exist; in that case the project's
    // own variant.json is the authority for variant-owned agents/skills that
    // must survive --prune-removed.
    const tplBasenames = new Set<string>();
    for (const td of cat.tplDirs) {
      if (!existsSync(td)) continue;
      if (cat.isSkill) {
        for (const d of readdirSync(td)) {
          if (existsSync(join(td, d, "SKILL.md"))) tplBasenames.add(d);
        }
      } else {
        for (const f of readdirSync(td)) {
          if (f.endsWith(cat.ext)) tplBasenames.add(f);
        }
      }
    }
    if (cat.label === "agents/" && assetGate) {
      for (const agentFile of assetGate.agents) tplBasenames.add(agentFile);
    }
    if (cat.label === "skills/") {
      if (assetGate) {
        for (const skill of assetGate.skills) tplBasenames.add(skill);
      }
      for (const skill of projectManifestSkills) tplBasenames.add(skill);
    }
    // Walk project dir recursively (for scripts/) or shallowly
    if (cat.isSkill) {
      for (const d of readdirSync(cat.projDir)) {
        if (!tplBasenames.has(d) && existsSync(join(cat.projDir, d, "SKILL.md"))) {
          // v1.64.0 (U-20261006-005): absence from every upstream source no
          // longer means "prunable". Without an explicit retirement record the
          // skill is project-owned (L3) — the 2026-09-12 fleet-sync run here
          // hard-deleted co-develop's exam-bank-operations with no ADR-0080
          // decision. Prune only retired upstream deliveries (the shared
          // isRetiredSkill discriminator below); everything else is kept with
          // a pointer at the deprecation procedure.
          if (!isRetiredSkill(d)) {
            console.log(
              `  KEEP   ${cat.label}${d}/  (project-owned, kept: not template-delivered — if stale, retire via the ADR-0080 deprecation procedure, never auto-delete)`,
            );
            continue;
          }
          if (isScaffoldOnly(`${cat.label}${d}/SKILL.md`, variant, delivery)) continue;
          // E2 (DEC-20261111-01 D4): a prune never silently deletes LOCAL-PATCH markers.
          if (deletionMarkerLossBlocks(`${cat.label}${d}`, "PRUNE", "PRUNE REMOVED", join(cat.projDir, d))) continue;
          console.log(`  PRUNE  ${cat.label}${d}/  (retired upstream skill — explicit retirement record)`);
          if (!dryRun) {
            const rm = spawnSync("git", ["-C", projectDir, "rm", "-rf", `${cat.label}${d}`], { encoding: "utf8" });
            if (rm.status !== 0) {
              // H2 (2026-09-15 project review): git rm fails for untracked
              // files — fall back to a direct delete so the PRUNE verdict in
              // this log matches disk state (same pattern as the VARIANT-SCOPE
              // SKILL PRUNE pass).
              try {
                rmSync(join(projectDir, `${cat.label}${d}`), { recursive: true, force: true });
              } catch (e) {
                console.error(`  ERROR: failed to prune ${cat.label}${d}: ${(e as Error).message}`);
                continue; // not pruned — do not count it
              }
            }
          }
          prunedCount++;
        }
      }
    } else {
      // v1.45.0: recursive tree walk (see header note) — template side walks
      // with the same recursion so delivered subdir scripts are never misread
      // as prunable.
      const walkTs = (root: string, prefix = ""): string[] => {
        if (!existsSync(root)) return [];
        const out: string[] = [];
        for (const e of readdirSync(root, { withFileTypes: true })) {
          const rel = prefix ? `${prefix}/${e.name}` : e.name;
          if (e.isDirectory()) out.push(...walkTs(join(root, e.name), rel));
          else if (e.name.endsWith(cat.ext)) out.push(rel);
        }
        return out;
      };
      const projRels = walkTs(cat.projDir);
      const tplRels = new Set(cat.tplDirs.flatMap((td) => walkTs(td)));
      // v1.45.2: the walk-based sets must keep the manifest protections the
      // tplBasenames build used to union in — agents declared in variant.json
      // assetGate.agents are manifest-blessed project agents even when the
      // variant template does not ship their persona file (co-architect
      // design-lead/ux-researcher were nearly pruned by v1.45.1 without this).
      const manifestKeep = new Set<string>();
      if (cat.label === "agents/" && assetGate) {
        for (const agentFile of assetGate.agents) manifestKeep.add(agentFile);
      }
      for (const rel of projRels) {
        if (tplRels.has(rel) || manifestKeep.has(rel) || (cat.skipFiles || []).includes(rel)) {
          continue;
        }
        const f = rel;
        if (isScaffoldOnly(`${cat.label}${f}`, variant, delivery)) {
          console.log(`  KEEP   ${cat.label}${f}  (scaffold-only: part of the project-owned application)`);
          continue;
        }
        // v1.45.1 (T-20260923-003, hardened after the first fleet pass):
        // prune ONLY scripts with an UPSTREAM registry row (L0 or L1) —
        // those were template-delivered and their absence from the template
        // tree means a retired delivery (the Amendment-1 engine copies).
        // Everything else — unregistered strays and project-owned scripts
        // whatever their source cell claims — is KEEP-uncertain and
        // survives (ADR-0031); verify-scripts flags genuinely unregistered
        // files at audit time.
        if (cat.label === "scripts/" && !scriptIsRetiredDelivery(f)) {
          console.log(
            `  KEEP   ${cat.label}${f}  (project-owned: no delivery baseline with a delivered-layer upstream row)`,
          );
          continue;
        }
        // v1.64.0 (U-20261006-005): agents/ has no upstream delivery registry
        // to consult, so a persona file absent from the template trees is
        // project-owned (L3) by construction — never pruned here. The
        // 2026-09-12 fleet-sync run deleted co-develop's exam-bank-steward.md
        // at this exact branch with no ADR-0080 decision record. A suspected-
        // stale agent is retired through the ADR-0080 deprecation procedure
        // (recorded decision), never by an upgrade pass.
        if (cat.label === "agents/") {
          console.log(
            `  KEEP   ${cat.label}${f}  (project-owned, kept: not template-delivered — if stale, retire via the ADR-0080 deprecation procedure, never auto-delete)`,
          );
          continue;
        }
        // E2 (DEC-20261111-01 D4): a prune never silently deletes LOCAL-PATCH markers.
        if (deletionMarkerLossBlocks(`${cat.label}${f}`, "PRUNE", "PRUNE REMOVED", join(cat.projDir, f))) continue;
        console.log(`  PRUNE  ${cat.label}${f}`);
        if (!dryRun) {
          const rm = spawnSync("git", ["-C", projectDir, "rm", "-f", `${cat.label}${f}`], { encoding: "utf8" });
          if (rm.status !== 0) {
            try {
              rmSync(join(projectDir, `${cat.label}${f}`), { force: true });
            } catch (e) {
              console.error(`  ERROR: failed to prune ${cat.label}${f}: ${(e as Error).message}`);
              continue; // not pruned — do not count it
            }
          }
        }
        prunedCount++;
        // v1.44.0: a pruned registered script must not leave a ghost row —
        // verify-scripts reads any row whose file is gone as a registry
        // error. Row-drop is legitimate-prune-only by construction (it
        // fires only inside the branch that actually deleted the file).
        if (cat.label === "scripts/" && !dryRun) dropScriptRegistryRows(f);
      }
    }
  }
  if (prunedCount === 0) console.log("  (no stale files found)");

  // ── Retired-skill mirror sweep (v1.35.0, T-20260920-003) ──
  // Platform skill mirrors are distributed by sync-skills.ts, not by file
  // passes, so the tree prunes above never own them — a skill retired at
  // L0/L1 (validate-docs-links, 2026-09-12) left 46 orphan mirror dirs across
  // the fleet. A mirror dir is pruned when its skill name resolves from NO
  // upstream source: root SSOT skills/, root platform mirrors, variant
  // skills/, variant platform mirrors, templates/common/skills/, and the L1
  // platform mirrors. Variant-owned names resolve through the variant trees
  // and the asset gate, so they are never touched.
  const upstreamSkillNames = new Set<string>();
  const upstreamNameSources = [
    join(workspaceRoot, "skills"),
    join(workspaceRoot, ".claude", "skills"),
    join(workspaceRoot, ".gemini", "skills"),
    join(workspaceRoot, ".agents", "skills"),
    join(workspaceRoot, ".hermes", "skills"),
    join(commonDir, "skills"),
    join(commonDir, ".claude", "skills"),
    join(commonDir, ".gemini", "skills"),
    join(commonDir, ".agents", "skills"),
    join(commonDir, ".hermes", "skills"),
    join(templatesDir, "skills"),
    join(templatesDir, ".claude", "skills"),
    join(templatesDir, ".gemini", "skills"),
    join(templatesDir, ".agents", "skills"),
    join(templatesDir, ".codex", "skills"),
    join(templatesDir, ".hermes", "skills"),
  ];
  for (const src of upstreamNameSources) {
    if (!existsSync(src)) continue;
    for (const d of readdirSync(src)) {
      if (existsSync(join(src, d, "SKILL.md"))) upstreamSkillNames.add(d);
    }
  }
  const mirrorPruneCount = { n: 0 };
  for (const mirrorRoot of [".claude", ".gemini", ".agents", ".codex", ".hermes"]) {
    const projMirror = join(projectDir, mirrorRoot, "skills");
    if (!existsSync(projMirror)) continue;
    // A project-authored skills/<name>/ SSOT (standalone-track projects like
    // co-newbiz have 100+ skills that exist nowhere upstream) is a legitimate
    // source for its own mirrors — only upstream-orphaned names are residue.
    const projSsotSkills = join(projectDir, "skills");
    const projSsotNames = new Set<string>(
      existsSync(projSsotSkills)
        ? readdirSync(projSsotSkills).filter((d) => existsSync(join(projSsotSkills, d, "SKILL.md")))
        : [],
    );
    // Retirement discriminator (E2E fleet catch, 2026-09-20): orphaned mirrors
    // split into upstream-RETIRED skills (meeting, audit-workspace, … — safe to
    // prune) and project-authored orphans whose SSOT vanished without a
    // retirement decision (co-newbiz domain skills — content may exist ONLY in
    // the mirror; KEEP-uncertain, needs human review). Prune only the former:
    // a root lifecycle record marked retired/deprecated, or a mirror SKILL.md
    // that self-declares retired/deprecated.
    // v1.64.0 (U-20261006-005): the discriminator is hoisted above the prune
    // categories loop (shared with the skills/ SSOT prune) — same logic.
    for (const d of readdirSync(projMirror)) {
      if (!existsSync(join(projMirror, d, "SKILL.md"))) continue;
      if (upstreamSkillNames.has(d) || projSsotNames.has(d)) continue;
      if (!isRetiredSkill(d)) continue;
      // E2 (DEC-20261111-01 D4): a prune never silently deletes LOCAL-PATCH markers.
      if (deletionMarkerLossBlocks(`${mirrorRoot}/skills/${d}`, "PRUNE", "PRUNE REMOVED", join(projMirror, d)))
        continue;
      console.log(`  PRUNE  ${mirrorRoot}/skills/${d}/  (no upstream source — retired skill)`);
      if (!dryRun) {
        const rm = spawnSync("git", ["-C", projectDir, "rm", "-rf", `${mirrorRoot}/skills/${d}`], { encoding: "utf8" });
        if (rm.status !== 0) {
          try {
            rmSync(join(projMirror, d), { recursive: true, force: true });
          } catch (e) {
            console.error(`  ERROR: failed to prune ${mirrorRoot}/skills/${d}: ${(e as Error).message}`);
            continue;
          }
        }
      }
      mirrorPruneCount.n++;
    }
  }
  prunedCount += mirrorPruneCount.n;
  if (prunedCount === 0) console.log("");
  console.log("");
}

// ── Post-upgrade: write template-version.txt ───────────────────────────────────
// country= is preserved from the pre-upgrade detection above — rewriting the file
// without it (pre-v1.10.1 behavior) erased the project's country provenance and
// downgraded KR projects to region-neutral on the next upgrade.
if (!dryRun) {
  writeFileSync(
    canonicalMarker,
    `variant=${variant}\nversion=${currentVersion}\nplatform=${platform}\ncountry=${detectedCountry}\nupgraded=${new Date().toISOString()}\n`,
    "utf8",
  );
  if (legacyMarkerPresent) unlinkSync(legacyMarker); // one-time legacy → canonical migration
  console.log(
    `Written: template-version.txt (version=${currentVersion}, country=${detectedCountry}${legacyMarkerPresent ? ", migrated from .claude/" : ""})`,
  );
} else {
  console.log(
    `[DRY RUN] Would write: template-version.txt (version=${currentVersion}, country=${detectedCountry}${legacyMarkerPresent ? ", migrated from .claude/" : ""})`,
  );
}
// U-20261112-003: keep the docs/<variant>.context.md provenance footer in step with template-version.txt.
{
  const provenancePath = join(projectDir, "docs", `${variant}.context.md`);
  if (existsSync(provenancePath)) {
    const rewritten = rewriteTemplateProvenanceVersion(readFileSync(provenancePath, "utf8"), currentVersion);
    if (rewritten.changed) {
      if (!dryRun) writeFileSync(provenancePath, rewritten.content, "utf8");
      console.log(
        `${dryRun ? "[DRY RUN] Would update" : "Updated"}: docs/${variant}.context.md Template Provenance (Template-Version ${rewritten.from} -> ${currentVersion})`,
      );
    }
  }
}
console.log("");

// ── Security Bootstrap Verification ───────────────────────────────────────────
console.log("--- Security Bootstrap Verification ---");
let securityPass = true;
function secCheck(label: string, ok: boolean): void {
  console.log(`  ${ok ? "OK " : "FAIL"} ${label}`);
  if (!ok) securityPass = false;
}

if (dryRun) {
  // 2026-09-15 project review follow-up: bootstrap artifacts (.gitleaks.toml
  // etc.) are only materialized on apply — verifying their existence during a
  // dry run reported spurious FAILED verdicts (and, since the M1 exit-code fix
  // in this same version, a spurious exit 1). Apply mode verifies for real.
  console.log("  SKIP (dry-run): bootstrap artifacts are materialized on apply — verified there.");
} else {
  secCheck(".gitleaks.toml exists", existsSync(join(projectDir, ".gitleaks.toml")));
  secCheck(".githooks/pre-commit exists", existsSync(join(projectDir, ".githooks", "pre-commit")));
  const ga = existsSync(join(projectDir, ".gitattributes"))
    ? readFileSync(join(projectDir, ".gitattributes"), "utf8")
    : "";
  secCheck(".gitattributes has eol=lf", ga.includes("eol=lf"));
  const gi = existsSync(join(projectDir, ".gitignore")) ? readFileSync(join(projectDir, ".gitignore"), "utf8") : "";
  secCheck(".gitignore has .env pattern", gi.includes(".env"));

  const hooksPath = spawnSync("git", ["-C", projectDir, "config", "core.hooksPath"], {
    encoding: "utf8",
  }).stdout.trim();
  if (hooksPath === ".githooks") {
    console.log("  OK  git core.hooksPath = .githooks");
  } else {
    console.log(`  WARN git core.hooksPath = '${hooksPath}' (expected .githooks)`);
    spawnSync("git", ["-C", projectDir, "config", "core.hooksPath", ".githooks"]);
    console.log("       -> Auto-fixed: set core.hooksPath to .githooks");
  }
}
console.log("");

// ── WORKSPACE-ONLY SKILL SWEEP (2026-09-21 review C-1) ────────────────────────
// l2_propagate:false skills (create-variant, promote-variant, release-template,
// simulate-pipeline, …) are workspace/L0 lifecycle tooling and must never ship into
// projects. Older scaffolds and the former .codex TEMPLATE TREE SYNC claim leaked
// them into the platform mirrors; sweep every base so existing projects self-heal.
// Stock copies (byte-equal to the L1 mirror or a variant overlay) are removed;
// diverged + locally-modified copies surface a CONFLICT and are kept, mirroring the
// country-prune safety model. MUST run before the post-upgrade sync-skills.ts invoke so mirrors are regenerated
// from the already-swept skill set.
console.log("--- WORKSPACE-ONLY SKILL SWEEP (l2_propagate: false) ---");
{
  const sweepBases = PLATFORM_SKILL_BASES;
  // Keep in sync with NEW_PROJECT_LEGACY_L0_SKILLS in helpers/scaffold-markers.ts.
  const LEGACY_L0_SKILLS = ["simulate-project-creation"];
  let sweptSkills = 0;
  for (const sweepBase of sweepBases) {
    const sweepDir = join(projectDir, sweepBase);
    if (!existsSync(sweepDir)) continue;
    for (const skillName of readdirSync(sweepDir)) {
      const sweepSkillMd = join(sweepDir, skillName, "SKILL.md");
      if (!existsSync(sweepSkillMd)) continue;
      let flagged = false;
      try {
        flagged =
          LEGACY_L0_SKILLS.includes(skillName) || /^l2_propagate:\s*false\b/m.test(readFileSync(sweepSkillMd, "utf8"));
      } catch {
        continue; // unreadable — leave for the next run rather than guess
      }
      if (!flagged) continue;
      const isStockCopy = [
        join(commonDir, ".claude/skills", skillName, "SKILL.md"),
        join(commonDir, "skills", skillName, "SKILL.md"),
        join(templatesDir, "skills", skillName, "SKILL.md"),
      ].some((src) => existsSync(src) && fileHash(src) === fileHash(sweepSkillMd));
      if (!isStockCopy && isLocallyModified(sweepSkillMd)) {
        console.log(`  ⚠️  CONFLICT ${sweepBase}/${skillName}/  workspace-only skill, locally modified — kept`);
        continue;
      }
      console.log(`  ${dryTag}SWEEP  ${sweepBase}/${skillName}/  (l2_propagate: false — workspace-only)`);
      if (!dryRun) rmSync(join(sweepDir, skillName), { recursive: true, force: true });
      sweptSkills++;
    }
  }
  if (sweptSkills === 0) console.log("  (no workspace-only skills found — nothing to sweep)");
}
console.log("");

// ── SCAFFOLD-ONLY VERIFY (design §4) ──────────────────────────────────────────
// The passes above each skip scaffold-only paths. This holds the rule for any
// writer that does not: restore the project copy, drop a delivered file, fail the run.
if (!dryRun) {
  const restored: string[] = [];
  for (const [rel, content] of scaffoldOnlyBefore) {
    const abs = join(projectDir, rel);
    if (existsSync(abs) && readFileSync(abs).equals(content)) continue;
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
    restored.push(rel);
  }
  for (const rel of scaffoldOnlyFiles()) {
    if (scaffoldOnlyBefore.has(rel) || lstatSync(join(projectDir, rel)).isSymbolicLink()) continue;
    rmSync(join(projectDir, rel), { force: true });
    restored.push(rel);
  }
  for (const rel of restored) {
    console.log(`  ✗ SCAFFOLD-ONLY VIOLATION ${rel} — a pass changed a project-owned file; project state restored`);
    recordDecision(
      rel,
      "PROJECT_STATE",
      SCAFFOLD_ONLY_PASS,
      "CONFLICT",
      "a pass wrote a scaffold-only path; restored",
      undefined,
      "ERROR",
    );
  }
}
if (scaffoldOnlySkipped.size > 0) {
  console.log(
    `SKIPPED (scaffold-only) ${scaffoldOnlySkipped.size} other path(s) — project-owned, never delivered by an upgrade`,
  );
  console.log("");
}

// ── C-A post-delivery behavior verification (T-20261110-012, DEC-20261110-04 PR-3) ──
// After every delivery pass, before the manifest is written (so the rows persist):
// re-run the sibling tests of delivered subjects whose bytes changed and record
// only the cases that fail now but did not fail before delivery.
if (preDeliveryVerify) {
  const changed = changedDeliveredSubjects(projectDir, preDeliveryVerify, deliveredRels);
  if (changed.length > 0) {
    console.log("--- BEHAVIOR VERIFY (post-delivery): sibling tests of changed delivered scripts ---");
    let regressions = 0;
    for (const subject of changed) {
      const testFile = `${subject.slice(0, -".ts".length)}.test.ts`;
      const post = runTestFile(projectDir, testFile);
      if (!post.ran) {
        recordDecision(
          testFile,
          "VERIFY",
          "BEHAVIOR VERIFY",
          "VERIFY_SKIPPED",
          `test runner could not start — behavior of delivered ${subject} not verified`,
        );
        console.log(`  ⏭️  VERIFY_SKIPPED: ${testFile} (runner unavailable)`);
        continue;
      }
      const found = diffNewFailures(subject, testFile, preDeliveryVerify.outcomes.get(testFile), post);
      for (const r of found) {
        regressions++;
        recordDecision(
          r.testFile,
          "VERIFY",
          "BEHAVIOR VERIFY",
          "BEHAVIOR_REGRESSION",
          `delivered ${r.subject} breaks "${r.test}" (passed before delivery, fails after) — adjudicate: fix the project test or port the behavior change; rerun after resolving`,
        );
        console.log(`  ❌ BEHAVIOR_REGRESSION: ${r.testFile} — "${r.test}" (subject ${r.subject})`);
      }
      if (found.length === 0) console.log(`  ✅ ${testFile}: no new failures`);
    }
    console.log(`  ${changed.length} subject(s) verified, ${regressions} new failure(s)\n`);
  }
}

// ── Post-upgrade: sync-skills.ts for platform skill distribution ──────────────
const syncSkillsScript = join(projectDir, "scripts", "sync-skills.ts");
if (syncChanged > 0 && existsSync(syncSkillsScript)) {
  console.log("--- Post-upgrade: Running sync-skills.ts for platform skill distribution ---");
  // E2 (DEC-20261111-01 D4): sync-skills replaces each platform mirror directory
  // with its skills/ SSOT copy and has no exclude option — so when any mirror
  // file carries LOCAL-PATCH markers its SSOT counterpart lacks, the whole invoke
  // is skipped and one MARKER_LOSS row is recorded per affected mirror file.
  // Evaluated in dry-run too, against the on-disk SSOT (a dry run cannot see
  // not-yet-delivered SSOT bytes — documented limitation).
  const mirrorMarkerLossFiles = (): number => {
    let blocked = 0;
    const ssotRoot = join(projectDir, "skills");
    if (!existsSync(ssotRoot)) return 0;
    for (const name of readdirSync(ssotRoot)) {
      const ssotSkillDir = join(ssotRoot, name);
      const skillMd = join(ssotSkillDir, "SKILL.md");
      if (!existsSync(skillMd)) continue;
      const head = readFileSync(skillMd, "utf8");
      if (/^security-gate:\s*true\b/m.test(head) || /^mirror:\s*false\b/m.test(head)) continue;
      for (const mirrorRoot of [".claude", ".gemini", ".agents", ".codex", ".hermes"]) {
        const mirrorDir = join(projectDir, mirrorRoot, "skills", name);
        if (!existsSync(mirrorDir)) continue;
        const walkMirror = (sub: string): void => {
          for (const e of readdirSync(join(mirrorDir, sub), { withFileTypes: true })) {
            const rel2 = sub ? `${sub}/${e.name}` : e.name;
            if (e.isDirectory()) {
              walkMirror(rel2);
              continue;
            }
            if (!e.isFile()) continue;
            let after = "";
            try {
              const ssotFile = join(ssotSkillDir, rel2);
              if (existsSync(ssotFile)) after = readFileSync(ssotFile, "utf8");
            } catch {
              /* unreadable SSOT side — treated as absent */
            }
            if (
              markerLossBlocks(
                `${mirrorRoot}/skills/${name}/${rel2}`,
                "SYNC",
                "SKILL MIRROR SYNC",
                join(mirrorDir, rel2),
                after,
              )
            )
              blocked++;
          }
        };
        walkMirror("");
      }
    }
    return blocked;
  };
  const mirrorBlocked = mirrorMarkerLossFiles();
  if (mirrorBlocked > 0) {
    console.log(
      `  ⏭️  sync-skills.ts invoke SKIPPED — ${mirrorBlocked} platform mirror file(s) carry LOCAL-PATCH markers their skills/ SSOT lacks (MARKER_LOSS, non-zero exit at completion)`,
    );
  } else if (!dryRun) {
    // T-20260921-016 (review M-18): 30s was too tight for large skill deliveries —
    // a timeout returns status === null, which the old check treated as any other
    // failure. Treat it explicitly as a partial-sync warning and raise the budget.
    const syncResult = spawnSync("bun", ["scripts/sync-skills.ts"], {
      cwd: projectDir,
      encoding: "utf8",
      timeout: 120000,
    });
    if (syncResult.status === 0) {
      console.log("  ✅ sync-skills.ts completed successfully");
    } else if (syncResult.status === null && syncResult.signal === "SIGTERM") {
      console.log(
        "  ⚠️  sync-skills.ts TIMED OUT after 120s — platform mirrors may be PARTIALLY synced. Re-run: bun scripts/sync-skills.ts (inside the project)",
      );
      if (syncResult.stderr) console.log(`  STDERR: ${syncResult.stderr.trim()}`);
    } else {
      console.log(`  ⚠️  sync-skills.ts exited with status ${syncResult.status}`);
      if (syncResult.stderr) console.log(`  STDERR: ${syncResult.stderr.trim()}`);
    }
  } else {
    console.log("  [DRY RUN] Would run: bun scripts/sync-skills.ts");
  }
  console.log("");
}

// ── Post-delivery re-stamp (U-20261026-009; nested lifecycle dates since v1.84.0) ──
// Every content delivery above can rewrite a frontmatter-carrying file (agents/
// above all) without advancing its `last_updated` date, so
// agent-lifecycle-audit reported stale-date warnings after every upgrade wave
// (8/9 agent files warned 2026-10-26; commits 548ca96/5361921/2a48945 touched
// agent bodies with zero date bumps). Re-stamp the files THIS RUN delivered
// (deliveredRels ∩ git status — the git-status leg still restricts to content
// that actually changed on disk, so a write that leaves the tree clean is not
// re-stamped; T-20261028-002 narrowed the set from every dirty worktree file
// so pre-existing user changes keep their dates) to the delivery date.
// v1.84.0 (spec 2026-10-29-delivery-bookkeeping-engine, DEC-20261029-01
// condition 1 — the change/review date split): BOTH change-date primitives
// apply — bumpFrontmatterLastUpdated moves the TOP-LEVEL frontmatter key and
// the new bumpNestedLifecycleLastUpdated moves the nested
// `lifecycle.last_updated` key — so a version-gated delivery no longer leaves
// the lifecycle block claiming a pre-delivery date. `last_reviewed` is NEVER
// engine-stamped (an engine write is not a review); files without the keys
// are untouched (no injection). Runs BEFORE the delivery manifest so the
// re-stamped files ride the recorded delivery (dev-sync step 3.9 attribution).
// Non-fatal: a status/IO failure warns and leaves the dates as delivered.
/** Expand the delivered rels (directories recurse — same semantics as the
 *  manifest's baseline expansion below) into the set of delivered files.
 *  Shared by the re-stamp step and the --changelog-entry scaffolding. */
const collectDeliveredFiles = (): Set<string> => {
  const deliveredFiles = new Set<string>();
  const expandDelivered = (rel: string): void => {
    const abs = join(projectDir, rel);
    let st: Stats;
    try {
      st = statSync(abs);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      for (const entry of readdirSync(abs, { withFileTypes: true })) {
        if (entry.name === ".git" || entry.name === "node_modules") continue;
        expandDelivered(rel.endsWith("/") ? `${rel}${entry.name}` : `${rel}/${entry.name}`);
      }
      return;
    }
    if (st.isFile()) deliveredFiles.add(rel);
  };
  for (const rel of deliveredRels) expandDelivered(rel);
  return deliveredFiles;
};
if (!dryRun) {
  try {
    const restampDate = new Date().toISOString().slice(0, 10);
    // T-20261028-002: re-stamp only files THIS run delivered. The original
    // walk re-stamped every dirty worktree file, so pre-existing user changes
    // (unrelated WIP open during the upgrade) silently received the delivery
    // date.
    const deliveredFiles = collectDeliveredFiles();
    const por = spawnSync("git", ["-C", projectDir, "status", "--porcelain", "-uall"], { encoding: "utf8" });
    const changed = (por.stdout || "")
      .split("\n")
      .map((l) =>
        l
          .slice(3)
          .replace(/^.* -> /, "")
          .trim()
          .replace(/^"|"$/g, ""),
      )
      .filter(Boolean)
      .filter((rel) => deliveredFiles.has(rel));
    let restamped = 0;
    for (const rel of changed) {
      if (rel.endsWith("/")) continue;
      const absPath = join(projectDir, rel);
      let st: Stats;
      try {
        st = statSync(absPath);
      } catch {
        continue;
      } // deleted since status
      if (!st.isFile()) continue;
      let text: string;
      try {
        text = readFileSync(absPath, "utf8");
      } catch {
        continue;
      } // non-UTF8 / binary
      const res = bumpFrontmatterLastUpdated(text, restampDate);
      const nested = bumpNestedLifecycleLastUpdated(res.text, restampDate);
      if (res.bumped || nested.bumped) {
        writeFileSync(absPath, nested.text);
        restamped++;
        console.log(
          `  Re-stamped last_updated → ${restampDate}: ${rel}${nested.bumped && !res.bumped ? " (lifecycle block)" : ""}`,
        );
      }
    }
    if (restamped > 0) {
      console.log(
        `  Delivery re-stamp: ${restamped} file(s) — frontmatter last_updated advanced to ${restampDate} (top-level + nested lifecycle)`,
      );
    }
  } catch (err) {
    console.log(`  ⚠️  re-stamp step failed (${String(err)}) — non-fatal, delivered dates stay as-is`);
  }
}

// ── CHANGELOG entry scaffolding (--changelog-entry, A3, v1.84.0) ──────────────
// Opt-in (default OFF — CHANGELOG.md is project-owned, PIPELINE_ARTIFACT_PATHS
// member): when set, insert ONE editable chore(upgrade) bullet at the top of
// the project CHANGELOG's first [Unreleased] section (created when absent) via
// scaffoldChangelogEntry (helpers/upgrade-versions.ts). Idempotent per
// template version. Runs BEFORE the manifest write so the CHANGELOG change
// rides the recorded delivery (files[] attribution); the file's
// PIPELINE_ARTIFACT_PATHS membership keeps dev-sync step 3.9 attribution
// tolerant. Non-fatal: a failure warns and leaves the CHANGELOG untouched.
if (!dryRun && changelogEntry) {
  try {
    const changelogPath = join(projectDir, "CHANGELOG.md");
    if (!existsSync(changelogPath)) {
      console.log("  --changelog-entry: no CHANGELOG.md in the project — nothing scaffolded");
    } else {
      const deliveredCount = collectDeliveredFiles().size;
      const current = readFileSync(changelogPath, "utf8");
      const scaffold = scaffoldChangelogEntry(current, {
        date: new Date().toISOString().slice(0, 10),
        templateVersion: currentVersion,
        deliveredCount,
      });
      if (scaffold.changed) {
        writeFileSync(changelogPath, scaffold.text);
        console.log(
          `  CHANGELOG entry scaffolded: [Unreleased] ← template sync v${currentVersion} (${deliveredCount} file(s) delivered) — edit or merge before commit`,
        );
      } else {
        console.log(
          `  --changelog-entry: a template sync v${currentVersion} entry is already in [Unreleased] — skipped (idempotent)`,
        );
      }
    }
  } catch (err) {
    console.log(`  ⚠️  CHANGELOG scaffolding failed (${String(err)}) — non-fatal, CHANGELOG untouched`);
  }
}

// ── BASE_SECTION_SEEDED honesty check (v1.138.0) ──────────────────────────────
// design 2026-12-09-fleet-delivery-integrity D2/F5. Every section the DOCS_MERGE
// seeder claimed this run must still exist in the final on-disk file. The seed
// loss the design fixes was invisible because the row said BASE_SECTION_SEEDED
// while the file did not contain the heading: "claimed but absent" was
// shippable. After every content-mutating pass (commonization runs above), a
// missing claimed heading is an ERROR and the run exits non-zero. Dry runs write
// nothing, so the check is apply-mode only by construction.
if (!dryRun && seededExpectations.length > 0) {
  // v1.140.0 (ADR-0115 invariant 1 / design F5): the comparison is the pure
  // helpers/seed-claim-honesty.ts verifySeedClaims() — this block owns the
  // final-content read, the log lines and the ERROR rows; the helper owns the
  // "claimed heading present in the final file?" decision (unit-pinned by
  // tests/unit/seed-claim-honesty.test.ts, including the absent → mismatch and
  // multi-file FAIL paths the engine's end-to-end shape relies on).
  const finalContents = new Map<string, string>();
  for (const exp of seededExpectations) {
    if (finalContents.has(exp.rel)) continue;
    const abs = join(projectDir, exp.rel);
    let finalText = "";
    try {
      finalText = existsSync(abs) ? readFileSync(abs, "utf8") : "";
    } catch {
      finalText = "";
    }
    finalContents.set(exp.rel, finalText);
  }
  const missing = verifySeedClaims(seededExpectations, finalContents);
  if (missing.length > 0) {
    console.log("");
    for (const m of missing) {
      console.log(
        `  ❌ BASE_SECTION_SEEDED MISSING: ${m.rel} — claimed "${m.heading}" but the delivered file does not carry it`,
      );
      recordDecision(
        m.rel,
        "MERGE_MANAGED",
        "DOCS_MERGE",
        "CONFLICT",
        `BASE_SECTION_SEEDED honesty check FAILED — the seeder claimed "${m.heading}" and the final on-disk file does not contain it (a later pass removed the just-seeded section, or the write did not land); the delivery claim is false, so the run must not report success`,
        undefined,
        "ERROR",
      );
    }
  } else {
    console.log(
      `  ✅ BASE_SECTION_SEEDED honesty check: all ${seededExpectations.length} claimed section(s) present in the delivered file(s)`,
    );
  }
}

// ── Delivery manifest (v1.38.0; v2 schema since v1.76.0 / T-20261027-004) ─────
// Record the delivered diff so the project's /sync can recognize an
// upgrade-explained change set (dev-sync step 3.9 auto-E5, R4 of the rollout
// hardening design). Written in apply mode only, before sync-skills runs.
// v2 (design §7, spec 2026-10-27-sync-overwrite-policy): schemaVersion 2 adds
// per-file delivered baselines (D1 provenance — the next run classifies each
// candidate as UNTOUCHED / PROJECT_EVOLVED / IN_SYNC against them) and the
// unified decisions[] log (D3). The top-level `files` array is preserved
// verbatim so every v1 consumer (isDeliveredDiff, PR-body compose) keeps
// working; v1-shaped manifests stay valid until the next delivery rewrites
// them (graceful migration, design §8).
for (const rel of keepProjectGrants) {
  if (keepGrantPathsUsed.has(rel)) continue;
  if (decisions.some((d) => d.path === rel && d.severity === "ERROR")) continue;
  recordDecision(
    rel,
    "PROJECT_KEEP",
    "KEEP_PROJECT",
    "CONFLICT",
    "keep-project review did not reach an eligible conflict gate; no keep disposition was applied",
    priorBaselines[rel],
  );
}
if (!dryRun) {
  try {
    const por = spawnSync("git", ["-C", projectDir, "status", "--porcelain", "-uall"], { encoding: "utf8" });
    const files = (por.stdout || "")
      .split("\n")
      // XY status is two columns + space; the first column is blank for unstaged-only
      // changes, so strip by position. -uall lists new files, not their directories.
      .map((l) =>
        l
          .slice(3)
          .replace(/^.* -> /, "")
          .trim()
          .replace(/^"|"$/g, ""),
      )
      .filter((rel) => Boolean(rel) && !keepProjectGrants.includes(rel));
    // D1 baselines: hash the exact bytes on disk for every content this run
    // delivered (post re-stamp), keyed by the pass-comparable content key.
    const baselines: Record<string, DecisionBaseline> = {};
    const expand = (rel: string): void => {
      const abs = join(projectDir, rel);
      let st: Stats;
      try {
        st = statSync(abs);
      } catch {
        return;
      }
      if (st.isDirectory()) {
        for (const entry of readdirSync(abs, { withFileTypes: true })) {
          if (entry.name === ".git" || entry.name === "node_modules") continue;
          expand(rel.endsWith("/") ? `${rel}${entry.name}` : `${rel}/${entry.name}`);
        }
        return;
      }
      if (!st.isFile()) return;
      try {
        const text = readFileSync(abs, "utf8");
        baselines[rel] = {
          hash: baselineKeyFor(rel, text),
          templateVersion: currentVersion,
          ...(vintageRels.has(rel) ? { provenance: "vintage" as const } : {}),
          blob: blobIdOf(text),
        };
      } catch {
        /* unreadable — no baseline for this file */
      }
    };
    for (const rel of [...deliveredRels].sort()) expand(rel);
    // D1 carry-forward (U-20261028-001): tombstones = (prior ∪ newly recorded)
    // − paths delivered this run. Delivering a path is the natural clear event
    // (no separate cleanup pass); --clear-tombstone grants drop entries so the
    // next run delivers the path as NEW. Directory rels (skills/<name>) expand
    // recursively so a whole-skill delivery clears the skill's sub-file
    // tombstones too. v1.84.0 (B2 prune symmetry): entries whose template
    // counterpart left the template tree are pruned — the exact mirror of the
    // baselines carry-forward rule below. A template-departed tombstone is
    // provably inert: tombstoneGuard is consulted exclusively from
    // absent-copy branches of passes walking template-side files, so the path
    // can never again be a candidate and the entry is dead state polluting the
    // manifest and the fleet census. The deletion-intent history survives in
    // past decision logs and ticket records (delivery-bookkeeping-engine
    // design §3.B2); if the template re-adds the path, delivery is a plain NEW.
    const deliveredFileSet = new Set<string>(deliveredRels);
    const expandTombstoneClear = (rel: string): void => {
      const abs = join(projectDir, rel);
      let st: Stats;
      try {
        st = statSync(abs);
      } catch {
        return;
      }
      if (st.isDirectory()) {
        for (const entry of readdirSync(abs, { withFileTypes: true })) {
          if (entry.name === ".git" || entry.name === "node_modules") continue;
          expandTombstoneClear(rel.endsWith("/") ? `${rel}${entry.name}` : `${rel}/${entry.name}`);
        }
        return;
      }
      if (st.isFile()) deliveredFileSet.add(rel);
    };
    for (const rel of deliveredRels) expandTombstoneClear(rel);
    // Baselines carry-forward (T-20261028-014 — U-20261028-001 D4 integration
    // defect): (prior ∪ freshly delivered) − paths delivered this run, the
    // exact mirror of the tombstones rule below. The writer previously rebuilt
    // `baselines` from the delivered set alone, dropping the provenance of
    // every path this run did NOT deliver — conflict-skipped, tombstoned,
    // disposition-skipped — so the NEXT run classified those paths NO_BASELINE
    // and the agents/ equal-version arm degraded the designed CONFLICT (ERROR)
    // preservation into the §8 migration-window WARN-deliver (proven by the
    // 0.22.1 co-design canary: the skipped agents/i18n-specialist.md lost its
    // baseline and the follow-up dry-run showed DRIFT-restore WARN + COPIED).
    // Delivered paths already hold fresh baselines above; non-delivered paths
    // keep theirs verbatim; entries whose path left the template tree are
    // pruned (no template counterpart → never a classification candidate
    // again — the same bound that stops firing a tombstone whose path is no
    // longer shipped). schemaVersion stays 2 (additive behavior, no new key).
    for (const [rel, entry] of Object.entries(priorManifest?.baselines ?? {})) {
      if (deliveredFileSet.has(rel)) continue; // delivered this run — fresh baseline above
      if (!existsSync(join(templatesDir, rel)) && !existsSync(join(commonDir, rel))) continue; // template-departed — pruned
      baselines[rel] = entry;
    }
    // A2 parity baselines (T-20261110-009): hashed from disk; baselines only —
    // parity rels must never enter files[] (isDeliveredDiff / E5 attribution).
    for (const rel of [...parityRels].sort()) {
      if (baselines[rel]) continue;
      try {
        const text = readFileSync(join(projectDir, rel), "utf8");
        baselines[rel] = {
          hash: baselineKeyFor(rel, text),
          templateVersion: currentVersion,
          provenance: "parity",
          blob: blobIdOf(text),
        };
      } catch {
        /* unreadable — no baseline */
      }
    }
    // E3 vintage baselines (PR-B): a vintage-proven path that was NOT delivered this run (so it
    // holds no fresh baseline) is baselined from disk with provenance "vintage". Same A2 seam:
    // baselines only, never files[].
    for (const rel of [...vintageRels].sort()) {
      if (baselines[rel]) continue;
      try {
        const text = readFileSync(join(projectDir, rel), "utf8");
        baselines[rel] = {
          hash: baselineKeyFor(rel, text),
          templateVersion: currentVersion,
          provenance: "vintage",
          blob: blobIdOf(text),
        };
      } catch {
        /* unreadable — no baseline */
      }
    }
    const projectKeeps: Record<string, ProjectKeepEntry> = { ...priorProjectKeeps };
    for (const [rel, entry] of acceptedProjectKeeps) projectKeeps[rel] = entry;
    // A successful ordinary ADOPT may supersede a keep, but only when the path
    // was actually delivered under its existing guards and a normal ADOPT row
    // was recorded. Otherwise retain the accepted hashes for the next run.
    for (const rel of Object.keys(projectKeeps)) {
      if (
        deliveredRels.has(rel) &&
        decisions.some((d) => d.path === rel && d.verdict === "ADOPT" && d.grant === "adopt-template")
      ) {
        delete projectKeeps[rel];
        continue;
      }
      const keep = projectKeeps[rel];
      if (keep?.priorBaseline) baselines[rel] = keep.priorBaseline;
      else delete baselines[rel];
    }
    const tombstones: Record<string, TombstoneEntry> = {};
    for (const [rel, entry] of Object.entries(priorManifest?.tombstones ?? {})) {
      if (deliveredFileSet.has(rel)) continue; // delivered this run — the clear event
      if (!existsSync(join(templatesDir, rel)) && !existsSync(join(commonDir, rel))) continue; // template-departed — pruned (v1.84.0 B2, mirrors the baselines rule)
      tombstones[rel] = entry;
    }
    for (const [rel, reason] of newlyTombstoned) {
      if (deliveredFileSet.has(rel)) continue;
      tombstones[rel] = {
        hash: tombstoneEntryHash(rel),
        templateVersion: currentVersion,
        recordedAt: new Date().toISOString().slice(0, 10),
        reason,
      };
    }
    for (const { re, source } of clearTombstoneGrants) {
      const droppedTombstones: string[] = [];
      for (const rel of Object.keys(tombstones)) {
        if (re.test(rel)) {
          delete tombstones[rel];
          droppedTombstones.push(rel);
        }
      }
      // T-20261028-014: the clear grant also resets carried-forward baselines —
      // the D2 fire condition is `absent && (tombstones[rel] || baselines[rel])`,
      // so a retained baseline would re-fire TOMBSTONED (ERROR) next run and
      // break the documented contract ("drops entries so the next run delivers
      // the path as NEW"). Resetting provenance IS the grant's semantics: the
      // operator retracts the deletion and the next delivery is a clean NEW.
      const droppedBaselines: string[] = [];
      for (const rel of Object.keys(baselines)) {
        if (re.test(rel)) {
          delete baselines[rel];
          droppedBaselines.push(rel);
        }
      }
      // B1 (v1.84.0): an applied grant that deleted ≥ 1 entry is auditable —
      // one TOMBSTONE_CLEARED (INFO) row naming the glob and the dropped
      // paths. Without this the retraction was a silent manifest rewrite. The
      // documented NO_BASELINE consequence for subsequent direct placement
      // (overwrite-policy §8 migration window) is the grant's accepted
      // semantics and the row makes it traceable.
      const dropped = [...droppedTombstones, ...droppedBaselines];
      if (dropped.length > 0) {
        recordDecision(
          source,
          "TOMBSTONE",
          `--clear-tombstone ${source}`,
          "TOMBSTONE_CLEARED",
          `--clear-tombstone ${source} retracted ${dropped.length} manifest entr${dropped.length === 1 ? "y" : "ies"} (${dropped.join(", ")}) — deletion intent withdrawn, the next delivery of these path(s) is a clean NEW (NO_BASELINE migration window, overwrite-policy design §8)`,
        );
      }
    }
    // D3 unified decision log, persisted with the delivery.
    const manifestV2 = {
      schemaVersion: priorManifest?.schemaVersion === 3 || Object.keys(projectKeeps).length > 0 ? 3 : 2,
      timestamp: new Date().toISOString(),
      project: resolvedProjectName,
      templateVersion: currentVersion,
      templateSha: (
        spawnSync("git", ["-C", workspaceRoot, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout || ""
      ).trim(),
      baseSha: (spawnSync("git", ["-C", projectDir, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout || "").trim(),
      files: files.filter((rel) => !projectKeeps[rel]),
      baselines,
      decisions,
      tombstones,
      ...(priorManifest?.schemaVersion === 3 || Object.keys(projectKeeps).length > 0 ? { projectKeeps } : {}),
      pendingBackport: pendingBackportList(),
      templateDirty:
        (
          spawnSync("git", ["-C", workspaceRoot, "status", "--porcelain", "--", "templates"], { encoding: "utf8" })
            .stdout || ""
        ).trim() !== "",
      engineVersion: extractScriptVersion(import.meta.path),
    };
    mkdirSync(join(projectDir, ".claude"), { recursive: true });
    writeDeliveryManifestIfUnchanged(
      deliveryManifestPath,
      priorManifestBytes,
      JSON.stringify(manifestV2, null, 2) + "\n",
    );
    const errors = errorDecisions().length;
    const warns = decisions.filter((d) => d.severity === "WARN").length;
    console.log(
      `  Delivery manifest written: .claude/last-upgrade-delivery.json (${files.length} path(s), ${Object.keys(baselines).length} baseline(s), ${Object.keys(tombstones).length} tombstone(s), ${decisions.length} decision(s): ${errors} ERROR / ${warns} WARN / ${decisions.length - errors - warns} INFO)`,
    );
    // T-20261007-018: compose the upgrade PR body from THIS delivery at
    // delivery time — the co-deck PR #166 class shipped a body carried over
    // from a prior attempt describing a different wave. The project session
    // passes it to /sync verbatim (--body-file .claude/last-upgrade-pr-body.md)
    // instead of hand-composing or reusing a stale one.
    try {
      const byDir = new Map<string, number>();
      for (const f of files) {
        const top = f.includes("/") ? `${f.split("/")[0]}/` : "(root)";
        byDir.set(top, (byDir.get(top) ?? 0) + 1);
      }
      const groups = [...byDir.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([dir, n]) => `- ${dir} — ${n} file(s)`)
        .join("\n");
      // Design §7 consumer: the PR body gains a Decisions section — counts by
      // severity, ERROR items listed verbatim.
      const bySeverity = (s: DeliveryDecision["severity"]) => decisions.filter((d) => d.severity === s).length;
      const errorList = errorDecisions()
        .map((d) => `- \`${d.path}\` (${d.pass}) — ${d.detail}`)
        .join("\n");
      const acceptedKeepList = decisions
        .filter((d) => d.verdict === "PROJECT_DIVERGENCE_ACCEPTED")
        .map((d) => `- \`${d.path}\` — not delivered; baseline unchanged`)
        .join("\n");
      const decisionsSection = [
        "",
        "### Decisions",
        "",
        `- INFO: ${bySeverity("INFO")} / WARN: ${bySeverity("WARN")} / ERROR: ${bySeverity("ERROR")}`,
        ...(acceptedKeepList
          ? ["", "**Accepted project divergence (WARN; not delivered, baseline unchanged):**", acceptedKeepList]
          : []),
        ...(errorList
          ? [
              "",
              "**Unresolved ERROR dispositions** (CONFLICT/TOMBSTONED: delivery skipped, project copy preserved; BEHAVIOR_REGRESSION: delivered, new sibling-test failure):",
              errorList,
            ]
          : []),
        "",
      ].join("\n");
      const body = [
        "## Upgrade delivery",
        "",
        `Auto-composed from \`.claude/last-upgrade-delivery.json\` at delivery time — this body describes exactly the merged content.`,
        "",
        `- Variant: ${variant}`,
        `- Template: ${detectedVersion || "?"} → ${currentVersion || "?"}`,
        `- Delivered: ${files.length} file(s) at ${new Date().toISOString()}`,
        "",
        "### Delivery footprint",
        "",
        groups,
        decisionsSection,
        "_Full inventory: `.claude/last-upgrade-delivery.json` (dev-sync Step 3.9 auto-E5 diff attribution; ERROR dispositions block auto-E5 until resolved)._",
        "",
      ].join("\n");
      writeFileSync(join(projectDir, ".claude", "last-upgrade-pr-body.md"), body);
      console.log("  PR body composed: .claude/last-upgrade-pr-body.md (pass --body-file to the project /sync)");
    } catch (err) {
      console.log(`  ⚠️  could not compose the PR body (${String(err)}) — compose it from the manifest manually`);
    }
  } catch (err) {
    if (err instanceof DeliveryManifestConflictError) {
      console.error(
        `  ERROR: delivery manifest changed or is locked; upgrade may be partially applied (${String(err)}). Review the working tree before retrying.`,
      );
      process.exit(1);
    }
    console.log(`  ⚠️  could not write delivery manifest (${String(err)}) — /sync auto-E5 unavailable for this wave`);
  }
}

// ── Post-upgrade: regenerate the project skill graph ──────────────────────────
// The upgrade just refreshed skills/agents/scripts, so the project-local graph
// is stale until the next /sync — regenerate now (reledgev pipeline-coverage
// review 2026-08-29). Non-fatal: missing bun/generator warns and continues.
const graphGenScript = join(projectDir, "scripts", "generate-skill-graph.ts");
if (existsSync(graphGenScript)) {
  console.log("--- Post-upgrade: Regenerating docs/skill-graph.json ---");
  if (!dryRun) {
    const graphGen = spawnSync("bun", ["scripts/generate-skill-graph.ts"], {
      cwd: projectDir,
      encoding: "utf8",
      timeout: 60000,
    });
    if (graphGen.status === 0) {
      console.log("  ✅ Project skill graph regenerated");
    } else {
      console.log(
        `  ⚠️  generate-skill-graph.ts exited with status ${graphGen.status} — the project's next /sync (step 4.65) will regenerate it`,
      );
      if (graphGen.stderr) console.log(`  STDERR: ${graphGen.stderr.trim()}`);
    }
  } else {
    console.log("  [DRY RUN] Would run: bun scripts/generate-skill-graph.ts");
  }
  console.log("");
}

// ── Post-upgrade: regenerate .tool-versions from toolchain.json (T-20261201-006)
// toolchain.json rides JSON_MERGE (preserving project-only pins such as co-architect's
// python line), and .tool-versions is REGENERATED (never template-overwritten). Run
// toolchain-check.ts --sync so the generated shim stays byte-equal to the merged JSON.
// Non-fatal: missing bun/script warns and continues (same contract as VERSION_MANIFEST).
const projectToolchainJson = join(projectDir, "toolchain.json");
const toolchainSyncScript = existsSync(join(projectDir, "scripts", "toolchain-check.ts"))
  ? join(projectDir, "scripts", "toolchain-check.ts")
  : join(workspaceRoot, "scripts", "toolchain-check.ts");
if (existsSync(projectToolchainJson) && existsSync(toolchainSyncScript)) {
  console.log("--- Post-upgrade: Regenerating .tool-versions from toolchain.json ---");
  if (!dryRun) {
    const tcSync = spawnSync(process.execPath, [toolchainSyncScript, "--sync", "--root", projectDir], {
      cwd: projectDir,
      encoding: "utf8",
      timeout: 60000,
      stdio: "pipe",
    });
    if (tcSync.status === 0) {
      console.log("  ✅ Project .tool-versions regenerated from toolchain.json (per-repo pins preserved)");
    } else {
      console.log(
        `  ⚠️  toolchain-check.ts --sync exited with status ${tcSync.status} — run \`bun scripts/toolchain-check.ts --sync\` in the project`,
      );
      if (tcSync.stderr) console.log(`  STDERR: ${tcSync.stderr.trim()}`);
    }
  } else {
    console.log("  [DRY RUN] Would run: bun scripts/toolchain-check.ts --sync --root <project-dir>");
  }
  console.log("");
}

// ── Post-upgrade: regenerate docs/VERSION_MANIFEST.md (T-20260916-010) ────────
// The upgrade just refreshed agents/skills/scripts, so the project's manifest
// (skills↔manifest parity + --check drift gates) is stale until the next
// /sync — regenerate now. This also REPLACES any stub manifest a project
// still carries from the retired template stub class: the generator writes
// the full manifest unconditionally. Non-fatal: missing bun/generator warns
// and continues (same contract as the skill-graph regeneration above).
const manifestGenScript = join(projectDir, "scripts", "generate-version-manifest.ts");
if (existsSync(manifestGenScript)) {
  console.log("--- Post-upgrade: Regenerating docs/VERSION_MANIFEST.md ---");
  if (!dryRun) {
    const bunCheck = spawnSync("bun", ["--version"], { encoding: "utf8", stdio: "pipe" });
    if (bunCheck.error || bunCheck.status !== 0) {
      console.log(
        "  ⚠️  bun not available — skipping manifest regeneration (the project's next /sync step 4.7 will regenerate it)",
      );
    } else {
      const manifestGen = spawnSync("bun", ["scripts/generate-version-manifest.ts"], {
        cwd: projectDir,
        encoding: "utf8",
        timeout: 60000,
      });
      if (manifestGen.status === 0) {
        console.log("  ✅ Project VERSION_MANIFEST regenerated (full manifest — replaces any retired stub)");
      } else {
        console.log(
          `  ⚠️  generate-version-manifest.ts exited with status ${manifestGen.status} — the project's next /sync (step 4.7) will regenerate it`,
        );
        if (manifestGen.stderr) console.log(`  STDERR: ${manifestGen.stderr.trim()}`);
      }
    }
  } else {
    console.log("  [DRY RUN] Would run: bun scripts/generate-version-manifest.ts");
  }
  console.log("");
}

// ── Post-upgrade: regenerate scripts-snapshot.json (U-20261006-001) ───────────
// The upgrade just refreshed scripts/, so the project's scripts-snapshot.json
// (the L2 script-version baseline the Script version comparison above reads)
// is stale until the next upgrade otherwise re-reports the same drift.
// Regenerate in place via the same helper the scaffold/adopt flows use
// (new-project §5.5c, adopt-project §15). The helper reads scripts/SCRIPTS.md
// from process.cwd(), so it runs with cwd = workspace root and receives the
// project dir as an argument, exactly like the existing call sites. Non-fatal:
// a missing helper or failed regeneration warns and continues (same contract
// as the VERSION_MANIFEST / skill-graph regeneration blocks above).
const snapshotHelper = join(workspaceRoot, "scripts", "helpers", "write-scripts-snapshot.ts");
if (existsSync(snapshotHelper) && existsSync(scriptsMd)) {
  console.log("--- Post-upgrade: Regenerating scripts-snapshot.json ---");
  if (!dryRun) {
    const snapGen = spawnSync(
      process.execPath,
      [snapshotHelper, projectDir, new Date().toISOString().slice(0, 10), variant, join(commonDir, "scripts")],
      { cwd: workspaceRoot, encoding: "utf8", timeout: 60000, stdio: "pipe" },
    );
    if (snapGen.status === 0) {
      console.log("  ✅ Project scripts-snapshot.json regenerated (L2 baseline now matches delivered scripts)");
    } else {
      console.log(
        `  ⚠️  write-scripts-snapshot.ts exited with status ${snapGen.status} — the snapshot stays as-is; the next upgrade will retry`,
      );
      if (snapGen.stderr) console.log(`  STDERR: ${snapGen.stderr.trim()}`);
    }
  } else {
    console.log(
      "  [DRY RUN] Would run: bun scripts/helpers/write-scripts-snapshot.ts <project-dir> <date> <variant> <l1-source>",
    );
  }
  console.log("");
}

// ── Post-upgrade: normalize script-registry provenance (2026-10-07) ───────────
// Template deliveries change which scripts are variant-delivered vs project-
// local, but inherited project registries never reconciled their provenance
// columns — fossil `L0 | common` stamps from the pre-restructure era survived
// every upgrade (60 rows in co-deck, 33 in co-safety; fleet inspection
// 2026-10-07, spec docs/designs/2026-10-07-registry-provenance-normalization-design.md).
// Run the L0 normalizer against the project registry as a non-fatal post-
// upgrade step (same contract as the VERSION_MANIFEST / scripts-snapshot
// regeneration blocks above): a missing script or failed run warns and
// continues; the project's next upgrade retries.
const provenanceScript = join(workspaceRoot, "scripts", "normalize-registry-provenance.ts");
if (existsSync(scriptsMd) && existsSync(provenanceScript)) {
  console.log("--- Post-upgrade: Normalizing script-registry provenance ---");
  if (!dryRun) {
    const provGen = spawnSync(process.execPath, [provenanceScript, "--root", projectDir], {
      cwd: workspaceRoot,
      encoding: "utf8",
      timeout: 60000,
      stdio: "pipe",
    });
    if (provGen.status === 0) {
      if (provGen.stdout) console.log((provGen.stdout || "").trim());
      console.log("  ✅ Project registry provenance normalized (variant rows → L2|L2-only, project-local → L3|L3)");
    } else {
      console.log(
        `  ⚠️ normalize-registry-provenance.ts exited with status ${provGen.status} — the registry stays as-is; the next upgrade will retry`,
      );
      if (provGen.stderr) console.log(`  STDERR: ${provGen.stderr.trim()}`);
    }
  } else {
    console.log("  [DRY RUN] Would run: bun scripts/normalize-registry-provenance.ts --root <project-dir>");
  }
  console.log("");
}

// ── Summary ────────────────────────────────────────────────────────────────────
console.log("========================================================");
console.log("  Upgrade Complete");
console.log(`  Locked files updated : ${lockedChanged}`);
console.log(`  Merge files processed: ${mergeChanged}`);
console.log(`  Sync files updated   : ${syncChanged}`);
console.log(`  Tree-sync delivered  : ${treeChanged}`);
console.log(`  Preserve files listed: ${preserveListed}`);
console.log(`  W2 harvest candidates: ${w2HarvestLines} variant-only line(s) (informational — see W2 HARVEST above)`);
console.log(`  Country skills pruned: ${countryPrunedSkills}${dryRun ? " (dry-run count)" : ""}`);
console.log(
  `  LOCAL-PATCH markers  : ${localPatchFindings.length}${localPatchFindings.length > 0 ? " (see report above)" : ""}`,
);
if (pruneRemoved) console.log(`  Files pruned         : ${prunedCount}`);
for (const line of findRetiredMcpSettings(projectDir)) console.log(`  ⚠️  MCP SETTING (kept, fix by hand) ${line}`);
console.log(`  Security checks      : ${securityPass ? "PASSED" : "FAILED (see above)"}`);
{
  const info = decisions.filter((d) => d.severity === "INFO").length;
  const warn = decisions.filter((d) => d.severity === "WARN").length;
  const err = errorDecisions().length;
  console.log(
    `  Decision log         : ${decisions.length} entr${decisions.length === 1 ? "y" : "ies"} (INFO ${info} / WARN ${warn} / ERROR ${err})${dryRun ? " (dry-run — not persisted; the manifest is written by apply mode)" : " — recorded in .claude/last-upgrade-delivery.json"}`,
  );
}
if (dryRun) console.log("\n  [DRY RUN] No files were modified.");
if (refresh && refreshInputs() !== refreshInputsBefore) {
  console.log(`\n  ── Refresh generated files (${refresh.trigger} changed) ──`);
  for (const command of refresh.commands) console.log(`  ${command}`);
}
// T-20261024-001: emit the copy-safe /sync landing command so the operator's
// next invocation cannot swap the argument order (the co-design PR #47
// failure — "--body-file" reached the message slot and the delivered files
// sat unstaged). The git-add list comes from the delivery manifest written
// during the run.
if (!dryRun) {
  console.log("\n  ── Landing (copy-safe) ──");
  console.log("  git add -A");
  console.log("  cd <workspace-root> && bun scripts/dev-sync.ts \\");
  console.log("    --body-file <project>/.claude/last-upgrade-pr-body.md \\");
  console.log('    "chore: upgrade template to <version>"');
  console.log("  (--body-file must be a SEPARATE argument from the message — never inside the quoted message.)");
}
// ── D6: --port-candidates terminal report (dry-run-only mode) ─────────────────
// Composed from what the suppressed dry-run already classified: the unified
// decision log + the D9 stub-composed drift set. Report-only — exit 0 always;
// consumers (nightly Step 2, operators) read the sections, nothing gates.
interface PortCandidateItem {
  path: string;
  surface: string;
  trigger: string;
  disposition: string;
}
function portCandidatesDocument(): object {
  const truncate = (s: string, n = 140): string => (s.length > n ? `${s.slice(0, n)}…` : s);
  const conflict: PortCandidateItem[] = decisions
    .filter((d) => d.verdict === "CONFLICT")
    .map((d) => ({
      path: d.path,
      surface: d.pass,
      trigger: truncate(d.detail),
      disposition: d.detail.includes("instruction-region census")
        ? "span skipped — --disposition adopt-template[=glob] delivers it, or port the content template-side (adjudicated-port §6)"
        : "re-delivered only via --disposition adopt-template[=glob]; otherwise port template-side (adjudicated-port §6)",
    }));
  const tombstones: PortCandidateItem[] = decisions
    .filter((d) => d.verdict === "TOMBSTONED")
    .map((d) => ({
      path: d.path,
      surface: d.pass,
      trigger: truncate(d.detail),
      disposition: "confirm with --tombstone <glob> (apply mode) or restore the project copy",
    }));
  const stubPaths = [...stubComposedDriftRels];
  const stubItems: PortCandidateItem[] = stubPaths.map((rel) => {
    const conflictHere = decisions.find((d) => d.path === rel && d.verdict === "CONFLICT");
    return {
      path: rel,
      surface: "SYNC_IF_NEWER: agents/",
      trigger: conflictHere
        ? "D9 stub-composed compare mismatch under CONFLICT disposition"
        : "D9 stub-composed compare mismatch — the next apply re-delivers the composed expectation (one-time heal)",
      disposition: conflictHere
        ? "skipped — --disposition adopt-template[=glob] delivers the composed bytes, or port template-side (adjudicated-port §6)"
        : "no action needed — the composed bytes carry the stub-owned fields (never a silent revert)",
    };
  });
  const adapted: PortCandidateItem[] = decisions
    .filter((d) => d.verdict === "EVOLVED_REGION")
    .map((d) => ({
      path: d.path,
      surface: d.pass,
      trigger: truncate(d.detail),
      disposition:
        "preserved (WARN) — port candidate: land template-side inside a managed zone or skeleton-registry section (adjudicated-port §6)",
    }));
  return {
    schemaVersion: 1,
    project: projectDir,
    generatedAt: new Date().toISOString(),
    // PriorDeliveryState is the narrow reader view (baselines/tombstones);
    // the on-disk v2 manifest carries templateVersion — read it defensively.
    templateVersion: (priorManifest as { templateVersion?: string } | null)?.templateVersion ?? "",
    sections: {
      conflict_bound: conflict,
      tombstone_candidates: tombstones,
      stub_composed_mismatches: stubItems,
      adapted_span_candidates: adapted,
    },
    summary: {
      conflictBound: conflict.length,
      tombstoneCandidates: tombstones.length,
      stubComposedMismatches: stubItems.length,
      adaptedSpanCandidates: adapted.length,
      errorCount: errorDecisions().length,
    },
  };
}
function printPortCandidatesReport(): void {
  const doc = portCandidatesDocument() as {
    project: string;
    generatedAt: string;
    templateVersion: string;
    sections: Record<string, PortCandidateItem[]>;
    summary: Record<string, number>;
  };
  if (reportJson) {
    console.log(JSON.stringify(doc, null, 2));
    return;
  }
  const SECTION_TITLES: Record<string, string> = {
    conflict_bound: "Conflict-bound — the next apply escalates or skips these",
    tombstone_candidates: "Tombstone candidates — first observation of a project-side deletion",
    stub_composed_mismatches: "Stub-composed mismatches — D9 composed-byte re-delivery",
    adapted_span_candidates: "Adapted-span candidates — D2 census port backlog",
  };
  console.log(
    `# port-candidates — would-revert inventory (design 2026-10-28-instruction-ownership-backport-hardening D6)`,
  );
  console.log(
    `project: ${doc.project} · template baseline: ${doc.templateVersion || "(none)"} · generated ${doc.generatedAt}`,
  );
  for (const [key, title] of Object.entries(SECTION_TITLES)) {
    const items = doc.sections[key] ?? [];
    console.log("");
    console.log(`## ${title} (${items.length})`);
    if (items.length === 0) {
      console.log("  none");
      continue;
    }
    console.log("  | path | surface | trigger | disposition |");
    console.log("  |---|---|---|---|");
    for (const it of items) {
      console.log(`  | ${it.path} | ${it.surface} | ${it.trigger.slice(0, 90)} | ${it.disposition.slice(0, 90)} |`);
    }
  }
  console.log("");
  console.log(
    `summary: ${doc.summary.conflictBound} conflict-bound · ${doc.summary.tombstoneCandidates} tombstone · ${doc.summary.stubComposedMismatches} stub-composed · ${doc.summary.adaptedSpanCandidates} adapted-span (report-only — exit 0, nothing gates)`,
  );
}
if (reportPortCandidates) {
  restorePassOutput();
  printPortCandidatesReport();
  process.exit(0);
}

// M1 (2026-09-15 project review): a failed security check must not read as a
// green exit for scripted consumers (fleet runners, CI).
if (import.meta.main && !securityPass) process.exit(1);
// E1 (DEC-20261111-01 D1): list the project-evolved files this run preserved
// (EVOLVED_PRESERVE, WARN) so they are not buried in the pass output.
{
  const preserved = decisions.filter((d) => d.verdict === "EVOLVED_PRESERVE");
  if (import.meta.main && preserved.length > 0) {
    console.log("\n--------------------------------------------------------");
    console.log(
      `  PRESERVED (project-evolved, template unchanged) — ${preserved.length} file(s) kept, template copy NOT delivered (severity WARN)`,
    );
    console.log("--------------------------------------------------------");
    for (const d of preserved) console.log(`  ${d.path}   (pass: ${d.pass})`);
    console.log(
      "  Backport the project change template-side, or take the template copy with --disposition adopt-template[=glob].",
    );
  }
}
// v1.116.0 (U-20261122-011, design §5.2b): the EVICTED LINES block — every path
// this run delivered over differing project content, with the project-authored
// lines it discarded (capped listing, grouped by path). Transparency, not a
// gate: clean and vintage-proven projects produce no rows at all (AC-5 noise
// floor). Restore via --rollback, or port template-side before the next wave.
{
  if (import.meta.main && evictedRows.length > 0) {
    console.log("\n--------------------------------------------------------");
    console.log(
      `  EVICTED LINES — ${evictedRows.length} path(s) delivered over project-authored content (loss-transparency listing, not an ownership claim)`,
    );
    console.log("--------------------------------------------------------");
    for (const row of evictedRows) {
      const total = row.lines.length + row.truncated;
      console.log(`  ${row.rel}   [pass: ${row.pass}]   ${total} project-authored line(s) discarded:`);
      for (const l of row.lines) console.log(`      · ${l.length > 160 ? `${l.slice(0, 157)}…` : l}`);
      if (row.truncated > 0) console.log(`      · (+${row.truncated} more line(s) truncated)`);
    }
    console.log(
      "  These project-authored lines disappeared in this run's delivery: restore with --rollback, or port them template-side (adjudicated-port procedure, docs/designs/2026-10-27-sync-overwrite-policy-design.md §6).",
    );
  }
}
// E4 (PR-B): list the paths awaiting a backport verdict (dry runs print and persist nothing).
{
  const pending = pendingBackportList();
  if (import.meta.main && pending.length > 0) {
    console.log("\n--------------------------------------------------------");
    console.log(
      `  PENDING BACKPORT — ${pending.length} path(s) awaiting a backport verdict (project content not in the template)`,
    );
    console.log("--------------------------------------------------------");
    const today = Date.now();
    for (const e of pending) {
      const ageDays = Math.max(0, Math.floor((today - Date.parse(e.firstSeen)) / 86400000));
      const ver =
        e.projectVersion || e.templateVersion
          ? `  ${e.projectVersion ?? "?"} vs template ${e.templateVersion ?? "?"}`
          : "";
      console.log(
        `  ${e.path}   [${e.kind}]${ver}   first seen ${e.firstSeen} (${Number.isNaN(ageDays) ? "?" : ageDays}d)`,
      );
    }
    console.log("  Port the project content template-side (or record a decision) so a later delivery cannot lose it.");
  }
}
// T-20261125-003: --dry-run tombstone-grant coverage. A grant glob that matches
// nothing is the review failure mode the preview exists to catch — the apply run
// would refuse the very same paths again with no diagnostic naming the glob. Report
// it as a WARN before the summary so the reviewer fixes the glob first.
if (tombstoneGrantPreview) {
  const manifestKeys = [
    ...Object.keys(priorManifest?.tombstones ?? {}),
    ...Object.keys(priorManifest?.baselines ?? {}),
  ];
  if (matchedTombstoneGrants.size > 0) {
    console.log(
      `  🪦 TOMBSTONE GRANT (preview): ${matchedTombstoneGrants.size} path(s) would be recorded by --tombstone ${[...matchedTombstoneGrants].join(", ")}`,
    );
  }
  for (const grant of tombstoneGrants) {
    if (matchedTombstoneGrants.has(grant.source)) continue;
    recordDecision(
      grant.source,
      "TOMBSTONE",
      `--tombstone ${grant.source}`,
      "SKIP",
      `read-only preview — --tombstone ${grant.source} matched no tombstone candidate in this run; the apply run with the same glob would refuse the same path(s) again (check the glob)`,
      undefined,
      "WARN",
    );
    console.log(
      `  ⚠️  TOMBSTONE GRANT (preview): --tombstone ${grant.source} matched NO tombstone candidate — check the glob before the apply run`,
    );
  }
  for (const grant of clearTombstoneGrants) {
    if (manifestKeys.some((rel) => grant.re.test(rel))) {
      console.log(
        `  🪦 TOMBSTONE GRANT (preview): --clear-tombstone ${grant.source} matches a recorded manifest entry — the apply run clears it`,
      );
      continue;
    }
    recordDecision(
      grant.source,
      "TOMBSTONE",
      `--clear-tombstone ${grant.source}`,
      "SKIP",
      `read-only preview — --clear-tombstone ${grant.source} matches no recorded tombstone/baseline in this project (check the glob)`,
      undefined,
      "WARN",
    );
    console.log(
      `  ⚠️  TOMBSTONE GRANT (preview): --clear-tombstone ${grant.source} matches NO recorded tombstone/baseline — check the glob`,
    );
  }
}

// D3.1 (T-20261027-004): a run whose decision log carries ERROR-severity
// entries cannot land silently — non-zero exit with an actionable summary.
// Earlier passes' deliveries stand; the dispositions are resumable via
// --disposition adopt-template or the adjudicated-port procedure.
{
  const errors = errorDecisions();
  if (import.meta.main && errors.length > 0) {
    // U-20261028-001 (§4.3): TOMBSTONED entries get their own resolution menu —
    // --disposition adopt-template does NOT resolve a tombstone (D3b).
    const tombstoneErrors = errors.filter((d) => d.verdict === "TOMBSTONED");
    // C-A: behavior regressions are post-delivery findings — the subject WAS
    // delivered, so they get their own heading and menu (not "PRESERVED").
    const behaviorErrors = errors.filter((d) => d.verdict === "BEHAVIOR_REGRESSION");
    const conflictErrors = errors.filter((d) => d.verdict !== "TOMBSTONED" && d.verdict !== "BEHAVIOR_REGRESSION");
    console.log("\n========================================================");
    if (conflictErrors.length + tombstoneErrors.length > 0) {
      console.log(
        `  DELIVERY CONFLICTS — ${conflictErrors.length + tombstoneErrors.length} file(s) PRESERVED, delivery SKIPPED (severity ERROR)`,
      );
    }
    if (behaviorErrors.length > 0) {
      console.log(
        `  BEHAVIOR REGRESSIONS — ${behaviorErrors.length} new test failure(s) after delivery (severity ERROR)`,
      );
    }
    console.log("========================================================");
    for (const d of behaviorErrors) {
      console.log(`  ${d.path}`);
      console.log(`    ${d.detail}`);
    }
    for (const d of tombstoneErrors) {
      console.log(`  ${d.path}`);
      console.log(
        `    pass: ${d.pass}   baseline: ${d.baseline ? `${d.baseline.hash.slice(0, 12)}… (template ${d.baseline.templateVersion})` : "none"}`,
      );
      console.log(`    ${d.detail}`);
    }
    for (const d of conflictErrors) {
      console.log(`  ${d.path}`);
      console.log(
        `    pass: ${d.pass}   baseline: ${d.baseline ? `${d.baseline.hash.slice(0, 12)}… (template ${d.baseline.templateVersion})` : "none"}`,
      );
      console.log(`    ${d.detail}`);
    }
    if (tombstoneErrors.length > 0) {
      console.log("\n  Tombstoned paths — how to proceed:");
      console.log("   1. Confirm the deletion intent (apply mode): re-run with");
      console.log("      --tombstone <path> to record the tombstone; later waves skip the");
      console.log("      path silently-but-visibly (TOMBSTONED_SKIP, INFO).");
      console.log('      Optionally label the entries: --tombstone-reason "<why>".');
      console.log("   2. Or restore the project copy and re-run — the baseline matches and");
      console.log("      no tombstone entry is written.");
      console.log("      (--clear-tombstone <glob> drops entries so the next run delivers");
      console.log("       the path as NEW again; --disposition adopt-template NEVER");
      console.log("       overrides a tombstone.)");
    }
    if (conflictErrors.length > 0) {
      console.log("\n  How to proceed:");
      console.log("   1. Take the template copy for the listed paths: this run's delivery is uncommitted and");
      console.log("      a second apply run on it is refused, so commit it or discard it first, then re-run");
      console.log("      ONCE with every grant — repeat --disposition adopt-template=<path> per file, or");
      console.log("      adopt-template={<a>,<b>} / <a>,<b> — project-side changes are replaced; the");
      console.log("      committed pre-upgrade copy is the way back (--rollback).");
      console.log("   2. If the project side is canonical, port it into the template side per the");
      console.log("      adjudicated-port procedure (docs/designs/2026-10-27-sync-overwrite-policy-");
      console.log("      design.md §6 — bidirectional superset diff, dry-run no-op proof, protected-");
      console.log("      file hash table, post-wave verification), then re-run this upgrade.");
      console.log("   3. Or merge manually, land the project copy, and re-run the upgrade so the");
      console.log("      fresh delivery re-baselines the merged state.");
    }
    if (behaviorErrors.length > 0) {
      console.log("\n  Behavior regressions — how to proceed:");
      console.log("   1. Adjudicate each failing case: a stale project test (fix/pin the test,");
      console.log("      as T-20261110-012 did) or a real behavior break (port the fix template-side).");
      console.log("   2. Re-run the upgrade (or the listed test files) until no new failures remain;");
      console.log("      --rollback restores the delivered paths if the delivery must be reverted.");
    }
    console.log("\n  To undo this run's delivery: re-run with --rollback");
    console.log("========================================================");
    process.exit(1);
  }
}
