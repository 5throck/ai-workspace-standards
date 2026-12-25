#!/usr/bin/env bun
/**
 * propagate-to-templates.ts — Unified L0→L1 sync tool
 *
 * Replaces publish-to-template.ts (deprecated v1.8.0). Single authoritative script
 * for all L0→L1 propagation. Config-driven via propagation-map.json (SSOT for exclusions).
 *
 * @version 2.24.1
 *
 * v2.24.1 (2026-12-25, spec
 *          docs/designs/2026-12-25-variant-hermes-single-source-design.md):
 *          replaceCommonSection() passes the zone text to String.replace through
 *          a replacer function, so a `$&` in common text is written literally
 *          instead of inserting the old zone.
 * v2.24.0 (2026-12-07, T-20261206-006 — spec
 *          docs/designs/2026-12-07-propagate-encoding-fence-aware-design.md):
 *          the doc-only `??` CP949 heuristic is now FENCE-aware. v2.22.0
 *          stripped inline code spans per line only, so a FENCED TS snippet
 *          using the nullish-coalescing operator still tripped the corruption
 *          detector and FATAL-blocked L0→L1 propagation (observed 2026-12-06:
 *          the merge-gate v1.0.3 PR had to write the operator as inline spans).
 *          checkFileEncoding now pre-computes one document-level code-stripped
 *          copy via the new stripCodeForEncodingCheck(): fenced regions (three
 *          or more backticks OR tildes, up to three leading spaces, optional
 *          info string) are blanked line-for-line, then the v2.22.0 inline
 *          strip runs on what remains. An UNTERMINATED fence is treated as
 *          prose so the rest of the file stays scanned (fail-closed: a missing
 *          fence may cost a false positive, never a false negative). Scope is
 *          unchanged: `??` stays docOnly, and the U+FFFD pattern still scans
 *          the RAW line. 5 new unit cases pin the fence, tilde, inline,
 *          prose-corruption and unterminated-fence behaviours.
 *
 * v2.23.1 (2026-12-02, U-20261201-002 — spec
 *          docs/designs/2026-12-02-root-dependency-free-audit-chain-design.md):
 *          replaced js-yaml with the shared dependency-free loadYamlSubset
 *          engine (scripts/helpers/pm-md-parser.ts) so audit.ts's spawned
 *          test-platform-parity -> propagate-to-templates import chain runs
 *          with js-yaml unresolvable.
 *
 * v2.23.0 (2026-11-06, T-20261106-004 class A — spec
 *          docs/designs/2026-11-06-validator-nightly-remediation-design.md):
 *          applyGovernanceTransforms AGENTS.md branch gains B-A16 — the §6
 *          common-skills table's three L0-only rows (create-variant /
 *          promote-variant / simulate-pipeline) are stripped from the L1
 *          rendition. The delivery contract does not ship those skills, so
 *          the delivered rows dangle in scaffolded AGENTS.md and the audit §29
 *          pointer-integrity gate blocked every nightly scaffold's initial
 *          commit (run 41993138298, Test 4 no-HEAD). The L0 source keeps the
 *          rows (root ships the skills); L1 is now clean by construction and
 *          the transform-aware platform-parity checker recomputes the same
 *          transform, so no parity drift. Same PR strips the stale rows from
 *          the one variant snapshot that still carried them
 *          (templates/co-architect/AGENTS.md — CI evidence: only its leg
 *          failed).
 *
 * v2.22.0 (2026-11-05, T-20261105-002 follow-through): the doc-only `??`
 *          CP949-corruption heuristic no longer fires on INLINE CODE SPANS —
 *          backtick-delimited spans are stripped from each line before the
 *          `??` match (the stripInlineCodeForEncodingCheck convention of
 *          validate-docs-links v1.4.0 / validate-md-language v1.14.0). Live
 *          trigger: upstream ticket U-20261105-001's symptom legitimately
 *          quotes `s.type ?? 'standard'` (nullish coalescing) inside
 *          backticks; the yaml is store content (never hand-edited) and its
 *          staged landing FATAL-blocked propagate's encoding gate. Raw `??`
 *          outside code spans still fails; the U+FFFD raw-byte pattern is
 *          unchanged (mojibake can hide inside code).
 *
 * v2.21.0 (2026-10-29, upstream adjudication mechanical batch — spec
 *          docs/designs/2026-10-29-upstream-adjudication-mechanical-batch-design.md,
 *          U-20261028-008 + T-20261028-015 a/d/f): applyGovernanceTransforms
 *          AGENTS.md branch gains B-A14/B-A15 — (1) the §6 common-skills
 *          delivery sentence is qualified as workspace-root delivery machinery
 *          (docs/templates/common-contract.json does not exist in delivered
 *          projects) and the §3.7.5 governance-backlog design link is stripped
 *          to a plain workspace-root mention; (2) the COMMON-AGENTS ADR-0078
 *          backtick path mention (docs/adr/0078-agent-mediated-llm-work-routing.md)
 *          is retargeted to the in-file LLM Work Routing Policy anchor in L1
 *          renditions — the L0 source keeps it. Literal replace pairs per the
 *          B-PGW house style; the L0 source edits land in the same root PR so
 *          L0 and L1 converge.
 * v2.20.0 (2026-10-28, L0-only governance doc cleanup — spec
 *          docs/designs/2026-10-28-l0-only-governance-doc-cleanup-design.md
 *          §5.2, DEC-20261028-05): NEW Phase B-PGW in applyGovernanceTransforms
 *          — six explicit literal replace pairs (T1-T6) retarget every
 *          pm-gateway-workflow.md pointer in the five GOVERNANCE_L1_FILES
 *          renditions to delivered targets (agents/pm.md anchors, AGENTS.md §3
 *          anchor idiom, the delivered pm-dispatch-gate hook source), because
 *          the L1 delivery of docs/governance/agents/pm-gateway-workflow.md is
 *          retired in the same root PR. A mandatory post-transform guard dies()
 *          when any pm-gateway-workflow.md file link survives (anchor-style
 *          AGENTS.md#… references stay valid) — the B-7 silent-regex-rot class
 *          made loud for this retirement. CODEX.md carries zero references
 *          (design E8) and needs no transform, but the guard covers it anyway.
 * v2.19.0 (2026-09-27, ADR-0093 — user directive 2026-09-27; spec
 *          docs/designs/2026-09-27-hermes-md-instruction-file-design.md):
 *          HERMES.md joins GOVERNANCE_L1_FILES as the fourth platform
 *          instruction doc (the Hermes member of the CLAUDE/GEMINI/CODEX
 *          family — a Hermes-specific behavioral file, NOT an AGENTS.md
 *          copy). Its B-7 boundary branch shares the CODEX replacement body
 *          (the section sits inside the single COMMON-HERMES zone — same
 *          CODEX shape), and the B-8 fatal guard now covers it.
 * v2.18.0 (2026-09-25, propagation-engine batch — spec
 *          docs/designs/2026-09-25-propagation-engine-batch-design.md,
 *          T-20260924-006): runMarkerRewrite gains opt-in append-on-missing.
 *          Domains may declare `append_on_missing` (+ optional
 *          `insert_after_marker` anchor): when existing zones < source
 *          sections, the unmatched source tail appends as one contiguous
 *          block after the LAST anchor zone (or at end-of-file when no anchor
 *          is declared); an unresolvable anchor derives no placement and the
 *          target is skipped — never an EOF fallback. Existing zones keep
 *          their k-th ↔ k-th pairing (rewrites run before the append so
 *          recorded line numbers stay valid). The false "zones present (will
 *          be injected on --apply)" skip message is replaced with truthful
 *          per-state wording, and the dry-run summary gains a `Would append: N`
 *          counter (parsed by dev-sync Step 4.55). Pilot enablement:
 *          constitution-context-pr only (zero live diff — its zone already
 *          exists in every target).
 * v2.17.0 (2026-09-24, platform-parity P1 bug 5 — spec
 *          docs/designs/2026-09-24-platform-parity-p1-bugfixes-design.md D5):
 *          Phase B-7 boundary transforms repaired and completed. The GEMINI
 *          regex matched the pre-restructure orphan-END shape and silently
 *          stopped matching after the L0 GEMINI.md gained a proper
 *          COMMON-GEMINI marker pair — templates/common/GEMINI.md shipped the
 *          workspace-only "Workspace & Template Boundary Policy" in every
 *          scaffold. It now matches the marker pair and captures the heading
 *          number. A NEW CODEX.md branch replaces the section in place
 *          (heading-to-next-heading inside the single COMMON-CODEX zone);
 *          Windows/Git-Bash sections stay (they exist in L1 CLAUDE/GEMINI too).
 *          A B-8 fatal guard dies() when the workspace heading survives any of
 *          the three outputs — the silent no-op was the bug.
 * v2.16.0 (2026-09-16-template-tree-infra-consistency-design.md):
 *          T-20260916-008. Removed the claude-skills/gemini-skills/
 *          agents-skills scope-skip in collectDiffs — it filtered
 *          workspace-scoped platform skills out of three of the four L1
 *          platform mirrors while codex-skills had no such arm, leaving
 *          templates/common/.{claude,gemini,agents}/skills/upgrade-project
 *          stale at 1.4.1 (new-project delivers the mirrors to every fresh
 *          project) while the codex mirror tracked 1.5.0. All four platform
 *          domains now propagate uniformly (domain `exclude` lists remain);
 *          validate-templates' new `platform-mirror-freshness` check keeps
 *          the mirrors unregressable.
 * v2.15.1: the bare-zone fallback in replaceCommonSection() is gated on the
 *          source declaring exactly ONE section for the marker — with multiple
 *          sections, replacing the first bare zone could clobber a different
 *          section's content (guard added before the COMMON-CONTEXT domain
 *          grows a second section).
 * v2.15.0: publishDocs (--docs) now honors a marker-inject domain's
 *          `target_file` template with {variant} substitution — without it the
 *          variant-context domain (docs/{variant}.context.md) probed
 *          templates/<variant>/context.md and was silently inert, so the 11
 *          seeded COMMON-CONTEXT zones could never be refreshed from L1.
 *          replaceCommonSection() gains a bare-zone fallback: headingless
 *          source sections (synthetic `section-N` heading — the COMMON-CONTEXT
 *          coding-guidelines block) previously matched nothing, so every run
 *          appended a DUPLICATE zone; the fallback replaces the file's existing
 *          zone of that marker and appends only when none exists (idempotent).
 * v2.14.0: --check-drift gemini-settings tolerance is now SEMANTIC, not
 *          whole-domain (T-20260912-028): each drifted L1/L2 pair runs through
 *          the new pure classifySettingsDrift() against the platform_settings
 *          contract in docs/templates/common-contract.json — a byte difference
 *          is a tolerated intentional overlay only when every shared key
 *          (hooks.SessionStart) is present and deep-equal on both sides and no
 *          claude_only key leaked into either .gemini file. Parse failures, an
 *          empty/missing shared-key contract, and any non-gemini-settings
 *          domain drift are unexpected (fail-closed); the whole-domain
 *          isToleratedDriftDomain() is deleted. Exit semantics are UNIFIED
 *          across output modes — 0 = clean, 1 = tolerated-only, 2 = unexpected
 *          in both human and --json (human mode previously conflated every
 *          drift as exit 1). JSON shape is backward-compatible: drifted
 *          entries gain additive classification/detail fields; in-sync entries
 *          and the summary key set are unchanged.
 * v2.13.0: scrubConstitutionRefs() moved to the shared scripts/lib/constitution-scrub.ts
 *          module (T-20260912-005/T-20260912-010) so checkers normalize with the exact
 *          transform the propagator applies and the two can never disagree again; the
 *          scrub now (a) never touches .json files (functional field values such as
 *          propagation-map.json's constitution-context "source_file" were being
 *          rewritten to "context.md", corrupting the L1 mirror) and (b) leaves policy
 *          self-description HTML comments (those mentioning "Non-Propagation" or
 *          "must NOT reference CONSTITUTION.md") untouched instead of rewriting them
 *          into self-referentially false statements. Also adds `--check-drift --json`
 *          machine-readable mode (T-20260912-016): prints {domain, file, status}[]
 *          plus summary; stable exit codes 0 = clean, 1 = only tolerated drift
 *          (gemini-settings domain), 2 = unexpected drift. Human output unchanged.
 * v2.12.0: scrubConstitutionRefs() gains rule A-8 (T-20260912-006) — bare
 *          `docs/constitution/` directory mentions (no part-file name, invisible to
 *          A-7) are dropped from path lists or projected to `docs/`; found leaking
 *          through the constitution-context marker zone into
 *          templates/common/docs/context.md, masked by the L0-leakage check's old
 *          whole-file intentional-duplicate exemption.
 *
 * Usage:
 *   bun scripts/propagate-to-templates.ts [--dry-run|--apply] [--domain <name>] [flags]
 *
 * Flags:
 *   --dry-run              Default: show diffs, exit 1 if out-of-sync (no writes)
 *   --apply                Write changed files to L1
 *   --force                With --apply: skip hash check, always overwrite
 *   --domain <name>        Filter to one domain from propagation-map.json
 *   --governance-l1        Deploy CLAUDE.md, GEMINI.md, AGENTS.md, CODEX.md, HERMES.md L0→L1 with ref transforms
 *   --docs                 Inject COMMON markers from L1 governance into templates/co-* variants
 *   --check-drift          L1 vs L2 drift report (read-only, uses propagation-map.json)
 *   --json                 With --check-drift: machine-readable JSON output
 *                          ({domain, file, status}[] + summary; drifted entries
 *                          gain additive classification/detail fields) with
 *                          stable exit codes IDENTICAL in both output modes
 *                          (T-20260912-028): 0 = clean, 1 = only tolerated
 *                          (intentional-overlay) drift, 2 = unexpected
 *                          (semantic) drift. gemini-settings drift is classified
 *                          against the shared-key contract in
 *                          docs/templates/common-contract.json — tolerated only
 *                          when the contract's shared keys are present and
 *                          deep-equal on both sides and no claude-only key
 *                          leaked into a .gemini file. Without --check-drift
 *                          this flag is ignored.
 *   --prune                Remove L0-only orphan scripts from templates/common/scripts/ tree
 *   --skip-encoding-check  Skip CP949 corruption pre-check (not recommended)
 *   --include-disabled     Include domains marked `disabled: true` in the DRY-RUN
 *                          report only (e.g. bun scripts/propagate-to-templates.ts
 *                          --domain docs --include-disabled --dry-run). Rejects
 *                          --apply outright (exit 1) rather than silently writing
 *                          files for a domain someone disabled on purpose. Does
 *                          not flip the map's own `disabled` flag — to actually
 *                          activate a domain, remove that flag in
 *                          propagation-map.json once its policy question is
 *                          resolved.
 */

import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  copyFileSync,
  rmSync,
  cpSync,
  type Stats,
} from "node:fs";
import { join, dirname, basename, extname, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { parseScriptLayers, includeSkillInL1, includeScriptInL1 } from "./helpers/layer-filter.ts";
import { scrubConstitutionRefs } from "./lib/constitution-scrub.ts";
import { isSelfManagedPath } from "./lib/self-managed-tools.ts";
import { die } from "./lib/error-handling.ts";
import { loadYamlSubset } from "./helpers/pm-md-parser.ts";
import {
  findMarkerZones,
  extractMarkerZones,
  scanIntentionalDuplicateMarkers,
  computeSectionHash,
  extractSectionContent,
  resolveConstitutionSource,
  applyIntentionalDuplicateRewrites,
  appendMissingZones,
  type MarkerZone,
  type IntentionalDuplicateMarker,
} from "./helpers/markers.ts";

// ── ANSI colors ────────────────────────────────────────────────────────────────
// Only emit escapes on a TTY: CI captures stdout into strings, where raw ESC
// bytes break downstream grep-based drift filters (BSD sed cannot strip \x1b).
const TTY = process.stdout.isTTY === true;
const C = {
  green: TTY ? "\x1b[32m" : "",
  yellow: TTY ? "\x1b[33m" : "",
  red: TTY ? "\x1b[31m" : "",
  cyan: TTY ? "\x1b[36m" : "",
  dim: TTY ? "\x1b[2m" : "",
  reset: TTY ? "\x1b[0m" : "",
};

// ── CLI flags ──────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const DRY_RUN = args.includes("--dry-run") || !APPLY;
const FORCE = args.includes("--force");
const SKIP_ENCODING = args.includes("--skip-encoding-check");
const GOVERNANCE_L1 = args.includes("--governance-l1");
const DOCS = args.includes("--docs");
const CHECK_DRIFT = args.includes("--check-drift");
const JSON_OUTPUT = args.includes("--json");
const PRUNE = args.includes("--prune");
const MARKER_REWRITE = args.includes("--marker-rewrite");
const domainIdx = args.indexOf("--domain");
const DOMAIN_FILTER: string | null = domainIdx !== -1 ? (args[domainIdx + 1] ?? null) : null;
const INCLUDE_DISABLED = args.includes("--include-disabled");
const workspaceRoot = resolve(import.meta.dir, "..");

// --include-disabled is inspection/report-only. collectDiffs() feeds both the
// dry-run report AND the real --apply write step from the same array, so
// allowing this combo would silently write files for a domain someone marked
// `disabled: true` specifically to prevent that — refuse instead of guessing
// which behavior the caller meant.
if (INCLUDE_DISABLED && APPLY) {
  console.error(`${C.red}❌ --include-disabled cannot be combined with --apply.${C.reset}`);
  console.error(
    `${C.yellow}   Disabled domains are dry-run/report inspection only. To actually activate one,${C.reset}`,
  );
  console.error(`${C.yellow}   remove its "disabled": true entry in propagation-map.json first.${C.reset}`);
  process.exit(1);
}

// --check-drift is an independent read-only command. It cannot be combined with
// write-mode flags (--apply, --governance-l1, --docs, --prune).
if (CHECK_DRIFT && (APPLY || GOVERNANCE_L1 || DOCS || PRUNE)) {
  console.error(
    `${C.red}❌ --check-drift cannot be combined with --apply, --governance-l1, --docs, or --prune.${C.reset}`,
  );
  console.error(`${C.yellow}   --check-drift is an independent read-only command.${C.reset}`);
  process.exit(1);
}

// ── Types ──────────────────────────────────────────────────────────────────────
interface Domain {
  description: string;
  source: string;
  target: string;
  include_pattern: string;
  recursive: boolean;
  exclude: string[];
  note?: string;
  mode?: string;
  source_file?: string;
  marker?: string;
  target_variants?: string[];
  exclude_prefixes?: string[];
  disabled?: boolean;
  disabled_since?: string;
  history?: string;
  /** Controls whether this domain participates in L1→L2 drift detection (--check-drift).
   *  Set false for domains managed through Fork Model scaffolding (ADR-0031). */
  l2_drift_eligible?: boolean;
  /** Marker-rewrite only: apply scrubConstitutionRefs to source zone content before
   *  propagating, so L0→L1 marker zones never leak docs/constitution/ links. */
  scrub_constitution_refs?: boolean;
  /** Marker-rewrite only: opt-in append of missing marker zones (T-20260924-006).
   *  Default false — domains without the flag keep the fail-safe warn-and-skip. */
  append_on_missing?: boolean;
  /** Marker-rewrite only: anchor marker name. When the append path fires, the new
   *  block inserts after the LAST zone of this marker; when the anchor has no zone
   *  in the target, the target is skipped (no end-of-file fallback). Absent field
   *  = end-of-file placement. */
  insert_after_marker?: string;
}

interface PropagationMap {
  _comment: string;
  version: string;
  domains: Record<string, Domain>;
}

interface FileDiff {
  domain: string;
  relativePath: string;
  sourcePath: string;
  targetPath: string;
  status: "in-sync" | "differs" | "missing";
}

// ── Encoding validation ────────────────────────────────────────────────────
// Detects CP949/Windows code-page corruption in text files before publishing.
// The most common artifact is '??' replacing em-dash (U+2014, UTF-8: E2 80 94)
// when a file passes through a non-UTF-8 Windows terminal pipeline.
const TEXT_EXTENSIONS = new Set([".md", ".ts", ".sh", ".ps1", ".json", ".yaml", ".yml", ".toml", ".txt", ".sample"]);

// Known patterns that indicate CP949 encoding corruption.
// NOTE: '??' is the TypeScript nullish-coalescing operator — only flag it in
// documentation files (.md, .txt, .yaml, .toml) where it cannot be valid syntax.
const DOC_ONLY_EXTENSIONS = new Set([".md", ".txt", ".yaml", ".yml", ".toml", ".sample"]);

// U+FFFD constructed at runtime so the source file itself doesn't contain the literal byte.
const REPLACEMENT_CHAR_RE = new RegExp(String.fromCodePoint(0xfffd), "g");

const ENCODING_CORRUPTION_PATTERNS: Array<{ pattern: RegExp; description: string; docOnly?: boolean }> = [
  { pattern: /\?\?/g, description: "corrupted em-dash (—) or other multibyte UTF-8 char → ??", docOnly: true },
  { pattern: REPLACEMENT_CHAR_RE, description: "Unicode replacement character (U+FFFD) — raw non-UTF-8 byte survived" },
];

interface EncodingViolation {
  file: string;
  pattern: string;
  lineNumbers: number[];
  count: number;
}

export function checkFileEncoding(filePath: string): EncodingViolation[] {
  const ext = extname(filePath).toLowerCase();
  if (!TEXT_EXTENSIONS.has(ext)) return [];
  const isDocFile = DOC_ONLY_EXTENSIONS.has(ext);
  let content: string;
  try {
    content = readFileSync(filePath, "utf-8");
  } catch {
    return []; // binary or unreadable — skip
  }
  const violations: EncodingViolation[] = [];
  const lines = content.split("\n");
  // v2.24.0: the doc-only ?? heuristic scans a document-level code-stripped copy
  // (fenced blocks + inline spans) — quoted source in fenced snippets is
  // legitimate documentation content, not CP949 debris. The U+FFFD pattern still
  // scans the RAW line (mojibake can hide inside code).
  const docScanLines = isDocFile ? stripCodeForEncodingCheck(content) : null;
  for (const { pattern, description, docOnly } of ENCODING_CORRUPTION_PATTERNS) {
    if (docOnly && !isDocFile) continue; // skip ?? check in .ts/.sh/.ps1 (nullish coalescing)
    const lineNumbers: number[] = [];
    let count = 0;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes("encoding-check-ignore")) continue;
      const scanLine = docOnly && docScanLines ? docScanLines[i] : lines[i];
      const matches = scanLine.match(pattern);
      if (matches) {
        lineNumbers.push(i + 1);
        count += matches.length;
      }
    }
    if (count > 0) {
      violations.push({ file: filePath, pattern: description, lineNumbers, count });
    }
  }
  return violations;
}

/** Inline-code-span-stripped copy of one line for the doc-only ?? heuristic
 *  (v2.22.0): every backtick-delimited span is replaced with a placeholder of
 *  equal length so line/column intuition survives while quoted operators
 *  (`a ?? b`) stop tripping the corruption detector. Non-greedy pairing
 *  mirrors stripCodeForLanguageScan (validate-md-language v1.14.0). */
export function stripInlineCodeForEncodingCheck(line: string): string {
  return line.replace(/`[^`]*`/g, (span) => "\u0000".repeat(span.length));
}

/** Fence-aware code-stripped copy of a whole document for the doc-only ??
 *  heuristic (v2.24.0, T-20261206-006). Returns one placeholder line per source
 *  line, each padded to the original length, so violation line numbers and
 *  column intuition survive.
 *
 *  A fenced region opens on up to three leading spaces then three or more
 *  backticks or tildes plus an optional info string (```ts), and closes on the
 *  same fence character with at least the same length and nothing but
 *  whitespace after it (CommonMark — a `~~~` never closes a backtick fence).
 *  An UNTERMINATED fence is NOT a fence: the opener stays prose and its content
 *  keeps being scanned. That asymmetry is deliberate — a missing fence can cost
 *  a false positive (a human fixes the document) but never a false negative
 *  (real mojibake slipping into the templates). Everything outside fences is
 *  then inline-stripped, preserving the v2.22.0 behaviour. */
export function stripCodeForEncodingCheck(content: string): string[] {
  const lines = content.split("\n");
  const out = lines.slice();
  const blanked: boolean[] = new Array(lines.length).fill(false);
  let i = 0;
  while (i < lines.length) {
    const opener = lines[i].match(/^ {0,3}(`{3,}|~{3,})/);
    if (!opener) {
      i++;
      continue;
    }
    const fence = opener[1];
    const fenceChar = fence[0];
    let closer = -1;
    for (let j = i + 1; j < lines.length; j++) {
      const candidate = lines[j].match(/^ {0,3}(`{3,}|~{3,})\s*$/);
      if (candidate && candidate[1][0] === fenceChar && candidate[1].length >= fence.length) {
        closer = j;
        break;
      }
    }
    if (closer === -1) {
      i++; // unterminated: treat the opener as prose so the region stays scanned
      continue;
    }
    for (let k = i; k <= closer; k++) {
      out[k] = "\u0000".repeat(lines[k].length);
      blanked[k] = true;
    }
    i = closer + 1;
  }
  for (let k = 0; k < out.length; k++) {
    if (blanked[k]) continue;
    out[k] = stripInlineCodeForEncodingCheck(out[k]);
  }
  return out;
}

const ENCODING_SKIP_DIRS = new Set(["node_modules", ".git", "Projects", ".antigravitycli"]);

function walkFilesForEncoding(dir: string): string[] {
  const results: string[] = [];
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    if (ENCODING_SKIP_DIRS.has(item.name)) continue;
    const full = join(dir, item.name);
    if (item.isDirectory()) {
      results.push(...walkFilesForEncoding(full));
    } else if (item.isFile()) {
      results.push(full);
    }
  }
  return results;
}

// ── L0→L1 Helper Functions ─────────────────────────────────────────────────────
function setExecutableBit(filePath: string) {
  if (filePath.endsWith(".ts") || filePath.endsWith(".sh") || filePath.endsWith(".ps1")) {
    try {
      execFileSync("git", ["update-index", "--chmod=+x", filePath.replace(/\\/g, "/")]);
    } catch (e) {
      // Ignore if not tracked yet, dev-sync will handle it
    }
  }
}

// Helper to safely copy a file
function safeCopyFile(src: string, dst: string) {
  if (existsSync(dst)) {
    rmSync(dst, { force: true });
  }
  copyFileSync(src, dst);
  setExecutableBit(dst);
}

// Helper to safely copy a directory
function safeCopyDir(srcDir: string, dstDir: string) {
  if (existsSync(dstDir)) {
    rmSync(dstDir, { recursive: true, force: true });
  }
  cpSync(srcDir, dstDir, { recursive: true });

  const walk = (dir: string) => {
    for (const item of readdirSync(dir)) {
      const itemPath = join(dir, item);
      if (statSync(itemPath).isDirectory()) {
        walk(itemPath);
      } else {
        setExecutableBit(itemPath);
      }
    }
  };
  walk(dstDir);
}

// ── Core Helpers ─────────────────────────────────────────────────────────────────
function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

/**
 * Reads the `scope` field from a SKILL.md frontmatter block, returned
 * lowercased and trimmed (e.g. 'workspace'). Returns undefined if there is
 * no frontmatter, the YAML fails to parse, or `scope` is absent — callers
 * treat undefined the same as "no scope restriction" (never throws).
 *
 * Replaces a prior inline regex (`/^---\n([\s\S]*?)\n---/`) that required
 * LF-only line endings and silently failed to match CRLF-normalized files
 * (a common Windows checkout artifact) — M4.
 */
export function extractSkillFrontmatterScope(content: string): string | undefined {
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!fmMatch) return undefined;

  try {
    const doc = loadYamlSubset(fmMatch[1]);
    if (!doc || typeof doc !== "object") return undefined;
    const scope = (doc as Record<string, unknown>).scope;
    return scope !== undefined ? String(scope).trim().toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}

function padEnd(s: string, n: number): string {
  return s.length >= n ? s : s + " ".repeat(n - s.length);
}

/**
 * Convert a glob pattern to a RegExp, matched against a forward-slash relative
 * path from the domain's `source` dir. Supports:
 *   star-dot-ext   — single segment, any chars up to the literal suffix
 *   single star    — any chars within one path segment (never crosses a slash)
 *   double star    — any chars across any number of path segments (crosses a slash)
 *   double-star-slash — as above, but also matches zero directories (e.g. a top-level file)
 * Everything else is escaped as a literal.
 *
 * This replaces an earlier implementation that only handled two hand-rolled
 * shapes (a star-dot-ext suffix via String.endsWith, and a single-star-slash-name
 * prefix via basename+equality) and silently matched ZERO files for any pattern
 * with a wildcard in the filename component itself (e.g. double-star-slash-star-dot-md).
 * basename() of such a pattern reduces to the literal string "star-dot-md", and an
 * exact-equality check against that can never match a real filename. The `docs`
 * domain in propagation-map.json used exactly that shape of pattern and had
 * therefore never propagated a single file since it was declared.
 */
function globToRegExp(pattern: string): RegExp {
  const SPECIAL = /[.+^${}()|[\]\\]/;
  let out = "";
  let i = 0;
  while (i < pattern.length) {
    if (pattern.startsWith("**/", i)) {
      out += "(?:.*/)?";
      i += 3;
    } else if (pattern.startsWith("**", i)) {
      out += ".*";
      i += 2;
    } else if (pattern[i] === "*") {
      out += "[^/]*";
      i += 1;
    } else {
      out += SPECIAL.test(pattern[i]) ? `\\${pattern[i]}` : pattern[i];
      i += 1;
    }
  }
  return new RegExp(`^${out}$`);
}

/**
 * Glob files in a directory matching a pattern (see globToRegExp for supported
 * syntax). `recursive` controls whether subdirectories are descended into at
 * all; a pattern containing a "/" (e.g. star-slash-SKILL.md, or
 * double-star-slash-star-dot-md) forces recursion regardless, since it can
 * only match below the top level.
 */
function globFiles(dir: string, pattern: string, recursive: boolean): string[] {
  if (!existsSync(dir)) return [];

  const results: string[] = [];
  const patternNeedsRecursion = pattern.includes("/");
  const regex = globToRegExp(pattern);

  function walk(currentDir: string, relBase: string): void {
    let entries: string[];
    try {
      entries = readdirSync(currentDir);
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = join(currentDir, entry);
      const relPath = relBase ? `${relBase}/${entry}` : entry;
      let stat: Stats;
      try {
        stat = statSync(fullPath);
      } catch {
        continue;
      }

      if (stat.isDirectory()) {
        if (recursive || patternNeedsRecursion) {
          walk(fullPath, relPath);
        }
      } else if (stat.isFile()) {
        if (regex.test(relPath)) {
          results.push(relPath);
        }
      }
    }
  }

  walk(dir, "");
  return results;
}

// ── Core logic ─────────────────────────────────────────────────────────────────
function collectDiffs(mapPath: string): FileDiff[] {
  const raw = readFileSync(mapPath, "utf-8");
  const map: PropagationMap = JSON.parse(raw);

  const scriptLayers = parseScriptLayers(join(workspaceRoot, "scripts", "SCRIPTS.md"));

  const diffs: FileDiff[] = [];
  const allDomains = DOMAIN_FILTER
    ? Object.fromEntries(Object.entries(map.domains).filter(([k]) => k === DOMAIN_FILTER))
    : map.domains;

  // Exclude marker-inject domains — handled by publishDocs()
  // Exclude domains explicitly marked `disabled: true` — e.g. "docs" is declared
  // in propagation-map.json but intentionally inactive pending a policy decision
  // on what L0→L1 doc mirroring should actually include (see its `note` field).
  // --include-disabled is an explicit escape hatch for inspecting a disabled
  // domain's diff; it does not flip the map's own disabled flag.
  const disabledSkipped = Object.entries(allDomains).filter(
    ([_, d]) => d.mode !== "marker-inject" && d.disabled === true,
  );
  if (disabledSkipped.length > 0 && !INCLUDE_DISABLED) {
    for (const [name, d] of disabledSkipped) {
      console.log(
        `${C.dim}domain "${name}" is disabled — skipping (${d.note ?? "see propagation-map.json"})${C.reset}`,
      );
    }
  }
  const domains = Object.fromEntries(
    Object.entries(allDomains).filter(([_, d]) => d.mode !== "marker-inject" && (!d.disabled || INCLUDE_DISABLED)),
  );

  if (DOMAIN_FILTER && Object.keys(domains).length === 0) {
    console.error(`${C.red}Error: domain "${DOMAIN_FILTER}" not found in propagation-map.json${C.reset}`);
    process.exit(1);
  }

  for (const [domainName, domain] of Object.entries(domains)) {
    const files = globFiles(domain.source, domain.include_pattern, domain.recursive);

    for (const relPath of files) {
      const fileBasename = basename(relPath);

      // Check exclude list (matches on basename for flat patterns, full relPath for nested,
      // and first directory segment for recursive skills patterns like "local/my-skill/SKILL.md")
      const skillDirSegment = relPath.split("/")[0].split("\\")[0];
      if (
        (domain.exclude ?? []).includes(fileBasename) ||
        (domain.exclude ?? []).includes(relPath) ||
        (domain.exclude ?? []).includes(skillDirSegment)
      ) {
        continue;
      }

      // Apply exclude_prefixes — skip files whose relative path starts with any excluded prefix
      const excludePrefixes = domain.exclude_prefixes ?? [];
      if (excludePrefixes.some((prefix: string) => relPath.startsWith(prefix))) {
        continue;
      }

      // For skills domain: skip workspace-scoped skills (scope: workspace in frontmatter)
      if (domainName === "skills") {
        const skillName = relPath.split("/")[0].split("\\")[0];
        if (!includeSkillInL1(skillName)) continue;
      }

      // Skip L0-only scripts — they must not propagate to L1
      if (
        domainName === "scripts" ||
        domainName === "scripts-helpers" ||
        domainName === "scripts-hooks" ||
        domainName === "scripts-lib"
      ) {
        const domainSourceSegment = domain.source.replace(/^scripts\/?/, "");
        const scriptKey = domainSourceSegment ? `${domainSourceSegment}/${relPath}` : relPath;
        if (!includeScriptInL1(scriptKey, scriptLayers)) continue;
      }

      // T-20260916-008: the former claude-skills/gemini-skills/agents-skills
      // scope-skip is REMOVED. It filtered workspace-scoped platform skills out
      // of three of the four platform mirrors while codex-skills had no such
      // arm — the asymmetry left templates/common/.{claude,gemini,agents}/
      // skills/upgrade-project stale at 1.4.1 (delivered to every fresh
      // project by new-project) while the codex mirror tracked 1.5.0. All
      // four platform domains now propagate uniformly; each domain's
      // `exclude` list remains the only carve-out. Mirror freshness is
      // enforced by validate-templates' `platform-mirror-freshness` check.

      const sourcePath = join(domain.source, relPath);
      const targetPath = join(domain.target, relPath);

      let status: FileDiff["status"];
      if (!existsSync(targetPath)) {
        status = "missing";
      } else {
        let srcContent = readFileSync(sourcePath, "utf-8");
        const isTemplateTarget =
          targetPath.includes("templates/") ||
          targetPath.includes("templates\\") ||
          targetPath.includes("templates" + sep);
        if (isTemplateTarget && srcContent.includes("CONSTITUTION.md")) {
          srcContent = scrubConstitutionRefs(srcContent, sourcePath, targetPath);
        }
        const tgtContent = readFileSync(targetPath, "utf-8");
        status = sha256(srcContent) === sha256(tgtContent) ? "in-sync" : "differs";
      }

      // T-20261002-001: self-managed tool surfaces are excluded at GENERATION
      // time — filtered here (not only in applyDiffs) so they are neither applied
      // nor reported as missing, keeping the governance-l1 post-check honest.
      if (isSelfManagedPath(sourcePath) || isSelfManagedPath(targetPath)) continue;

      diffs.push({ domain: domainName, relativePath: relPath, sourcePath, targetPath, status });
    }
  }

  return diffs;
}

// ── L1→L2 drift eligibility ───────────────────────────────────────────────────
/** Returns true if a domain should participate in L1→L2 drift detection. */
export function isL2DriftEligible(domain: Domain): boolean {
  if (domain.mode === "marker-inject") return false;
  if (domain.disabled && !INCLUDE_DISABLED) return false;
  if (domain.l2_drift_eligible === false) return false;
  return true;
}

// ── L1→L2 drift report (--check-drift) ──────────────────────────────────────────
export function collectDiffsL1L2(mapPath: string): FileDiff[] {
  const raw = readFileSync(mapPath, "utf-8");
  const map: PropagationMap = JSON.parse(raw);

  const diffs: FileDiff[] = [];
  // Exclude marker-inject domains (governance-*) — those are handled by publishDocs()
  const allDomains = DOMAIN_FILTER
    ? Object.fromEntries(Object.entries(map.domains).filter(([k]) => k === DOMAIN_FILTER))
    : map.domains;
  // Filter domains: marker-inject, disabled, and l2_drift_eligible=false excluded.
  const domains = Object.fromEntries(
    Object.entries(allDomains).filter(([_, d]: [string, Domain]) => isL2DriftEligible(d)),
  );

  if (DOMAIN_FILTER && Object.keys(domains).length === 0) {
    console.error(`${C.red}Error: domain "${DOMAIN_FILTER}" not found in propagation-map.json${C.reset}`);
    process.exit(1);
  }

  const templateVariants = readdirSync(join(workspaceRoot, "templates")).filter(
    (d) => d.startsWith("co-") && statSync(join(workspaceRoot, "templates", d)).isDirectory(),
  );

  const scriptLayers = parseScriptLayers(join(workspaceRoot, "scripts", "SCRIPTS.md"));

  for (const [domainName, domain] of Object.entries(domains)) {
    // For L1 -> L2, the source is L1 (domain.target)
    const l1SourceDir = resolve(workspaceRoot, domain.target);

    if (!existsSync(l1SourceDir)) continue;

    // Derive the SCRIPTS.md key prefix from domain source (strip leading "scripts/" segment)
    const domainSourceSegment = domain.source.replace(/^scripts\/?/, "");

    const files = globFiles(l1SourceDir, domain.include_pattern, domain.recursive);

    for (const relPath of files) {
      const fileBasename = basename(relPath);

      if ((domain.exclude ?? []).includes(fileBasename) || (domain.exclude ?? []).includes(relPath)) {
        continue;
      }

      const excludePrefixes = domain.exclude_prefixes ?? [];
      // relPath is relative to L1 source dir — "templates/" correctly excludes docs/templates/ subdir
      if (excludePrefixes.some((prefix: string) => relPath.startsWith(prefix))) {
        continue;
      }

      // Skip L0-only files: use layer-filter helper
      const scriptKey = domainSourceSegment ? `${domainSourceSegment}/${relPath}` : relPath;
      if (!includeScriptInL1(scriptKey, scriptLayers)) {
        continue;
      }

      const l1SourcePath = join(l1SourceDir, relPath);
      const srcContent = readFileSync(l1SourcePath, "utf-8");

      for (const variant of templateVariants) {
        // The L2 target replaces 'templates/common' with 'templates/{variant}'
        const variantTarget = domain.target.replace("templates/common", `templates/${variant}`);
        const l2TargetDir = resolve(workspaceRoot, variantTarget);
        const l2TargetPath = join(l2TargetDir, relPath);

        let status: FileDiff["status"];
        if (!existsSync(l2TargetPath)) {
          status = "missing";
        } else {
          const tgtContent = readFileSync(l2TargetPath, "utf-8");
          status = sha256(srcContent) === sha256(tgtContent) ? "in-sync" : "differs";
        }

        diffs.push({
          domain: `${domainName} (${variant})`,
          relativePath: relPath,
          sourcePath: l1SourcePath,
          targetPath: l2TargetPath,
          status,
        });
      }
    }
  }

  return diffs;
}

// ── gemini-settings semantic drift classification (T-20260912-028) ─────────────
/**
 * Slice of docs/templates/common-contract.json consumed by classifySettingsDrift().
 * The contract is parsed and passed in by the caller (runCheckDrift reads it from
 * docs/templates/common-contract.json — the same SSOT validate-templates.ts VA-04
 * checkPlatformSettingsParity reads), keeping the classifier pure and unit-testable.
 */
export interface PlatformSettingsContract {
  platform_settings?: {
    shared?: { keys?: Record<string, unknown> };
    claude_only?: { keys?: Record<string, unknown> };
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface SettingsDriftDetail {
  /** Shared keys missing on either side or not deep-equal */
  mismatchedSharedKeys: string[];
  /** claude_only keys present in either .gemini file */
  leakedClaudeOnlyKeys: string[];
  /** Which side failed JSON.parse */
  parseError: "L1" | "L2" | null;
  /** Informational: top-level keys present on one side only */
  variantOwnedKeys: string[];
  /** One human-readable finding per problem */
  reasons: string[];
}

export interface SettingsDriftClassification extends SettingsDriftDetail {
  classification: "tolerated" | "unexpected";
}

/** One FileDiff annotated with its semantic classification (in-sync diffs carry
 *  neither field). One classification pass produces these; the human and JSON
 *  renderers are two views over the same array (unified exit semantics). */
export type ClassifiedDiff = FileDiff & {
  classification?: "tolerated" | "unexpected";
  detail?: SettingsDriftDetail;
};

/**
 * Dotted-path getter — same semantics as validate-templates.ts VA-04's local
 * helper. Replicated locally, NOT imported across: a checker importing from
 * another heavyweight checker entry module would invert the dependency direction.
 */
function getNestedKey(obj: Record<string, unknown>, dotKey: string): unknown {
  const parts = dotKey.split(".");
  let current: unknown = obj;
  for (const part of parts) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/**
 * Canonical-JSON deep equality: recursively key-sorted serialization of both
 * values. Arrays are ORDER-SENSITIVE — hook array order is execution order, so
 * [A, B] vs [B, A] is a mismatch.
 */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const record = value as Record<string, unknown>;
  const entries = Object.keys(record)
    .sort()
    .map((k) => JSON.stringify(k) + ":" + canonicalJson(record[k]));
  return "{" + entries.join(",") + "}";
}

/**
 * Classify one drifted L1→L2 .gemini/settings.json pair (T-20260912-028).
 *
 * Tolerated = intentional overlay: both sides parse, every contract shared key
 * is present and deep-equal on both sides, and no claude_only key appears in
 * either .gemini file. Everything else is unexpected — fail-closed:
 *   - JSON.parse failure on either side → unexpected (parseError names the side)
 *   - contract null / platform_settings absent / shared.keys empty → unexpected
 *     (an empty contract cannot prove a byte difference is an intentional overlay)
 *   - shared key missing on either side, or not deep-equal → unexpected
 *   - claude_only key present in either file → unexpected
 *
 * Pure: reads nothing, writes nothing — raw file text and the contract come in
 * from the caller.
 */
export function classifySettingsDrift(
  l1Raw: string,
  l2Raw: string,
  contract: PlatformSettingsContract | null,
): SettingsDriftClassification {
  const detail: SettingsDriftDetail = {
    mismatchedSharedKeys: [],
    leakedClaudeOnlyKeys: [],
    parseError: null,
    variantOwnedKeys: [],
    reasons: [],
  };

  // 1. Parse both sides — fail-closed on parse errors.
  let l1: Record<string, unknown>;
  let l2: Record<string, unknown>;
  try {
    l1 = JSON.parse(l1Raw) as Record<string, unknown>;
  } catch {
    detail.parseError = "L1";
    detail.reasons.push("L1 settings file is not valid JSON");
    return { ...detail, classification: "unexpected" };
  }
  try {
    l2 = JSON.parse(l2Raw) as Record<string, unknown>;
  } catch {
    detail.parseError = "L2";
    detail.reasons.push("L2 settings file is not valid JSON");
    return { ...detail, classification: "unexpected" };
  }

  // 2. Shared-key contract — fail-closed when absent or empty.
  const sharedKeys = Object.keys(contract?.platform_settings?.shared?.keys ?? {});
  if (sharedKeys.length === 0) {
    detail.reasons.push(
      "No shared keys declared in platform_settings.shared.keys — an empty contract cannot prove a byte difference is an intentional overlay (fail-closed)",
    );
    return { ...detail, classification: "unexpected" };
  }
  const claudeOnlyKeys = Object.keys(contract?.platform_settings?.claude_only?.keys ?? {});

  // 3. Shared keys: present and deep-equal on both sides.
  for (const key of sharedKeys) {
    const v1 = getNestedKey(l1, key);
    const v2 = getNestedKey(l2, key);
    if (v1 === undefined || v2 === undefined) {
      detail.mismatchedSharedKeys.push(key);
      const side = v1 === undefined ? "L1" : "L2";
      detail.reasons.push(`Shared key '${key}' is missing from ${side} settings`);
    } else if (canonicalJson(v1) !== canonicalJson(v2)) {
      detail.mismatchedSharedKeys.push(key);
      detail.reasons.push(`Shared key '${key}' differs between L1 and L2`);
    }
  }

  // 4. claude_only keys must not appear in a .gemini settings file.
  for (const key of claudeOnlyKeys) {
    const inL1 = getNestedKey(l1, key);
    const inL2 = getNestedKey(l2, key);
    if (inL1 !== undefined || inL2 !== undefined) {
      detail.leakedClaudeOnlyKeys.push(key);
      const sides = [inL1 !== undefined ? "L1" : null, inL2 !== undefined ? "L2" : null].filter(Boolean).join(" and ");
      detail.reasons.push(`claude-only key '${key}' must not appear in a .gemini settings file (present in ${sides})`);
    }
  }

  // 5. Informational: top-level key names present on one side only
  //    (best-effort — empty for nested-only drift such as mcpServers.* additions).
  const l1Keys = new Set(Object.keys(l1));
  const l2Keys = new Set(Object.keys(l2));
  detail.variantOwnedKeys = Object.keys({ ...l1, ...l2 })
    .filter((k) => !l1Keys.has(k) || !l2Keys.has(k))
    .sort();

  if (detail.mismatchedSharedKeys.length > 0 || detail.leakedClaudeOnlyKeys.length > 0) {
    return { ...detail, classification: "unexpected" };
  }
  return { ...detail, classification: "tolerated" };
}

function printTable(diffs: FileDiff[]): void {
  const COL1 = 20;
  const COL2 = 45;
  const COL3 = 12;

  const header = `${padEnd("Domain", COL1)}  ${padEnd("File", COL2)}  ${padEnd("Status", COL3)}`;
  const sep = "-".repeat(COL1 + COL2 + COL3 + 4);

  console.log(`\n${C.cyan}${header}${C.reset}`);
  console.log(`${C.dim}${sep}${C.reset}`);

  for (const d of diffs) {
    let statusStr: string;
    let color: string;
    if (d.status === "in-sync") {
      statusStr = "✅ in sync";
      color = C.green;
    } else if (d.status === "differs") {
      statusStr = "⚠️  differs";
      color = C.yellow;
    } else {
      statusStr = "❌ missing";
      color = C.red;
    }

    const domainCol = padEnd(d.domain, COL1);
    const fileCol = padEnd(d.relativePath, COL2);
    console.log(`${color}${domainCol}  ${fileCol}  ${statusStr}${C.reset}`);
  }

  console.log(`${C.dim}${sep}${C.reset}\n`);
}

/**
 * Scrub CONSTITUTION.md references for L1+ targets (no longer L0 context).
 *
 * Implementation lives in scripts/lib/constitution-scrub.ts and is shared with
 * validate-templates.ts (L0/L1 parity normalization) and lifecycle-sync-audit.ts
 * (Check C skill-mirror normalization) so the propagator and the checkers can
 * never disagree about which substitutions are intentional (T-20260912-005 /
 * T-20260912-010). Re-exported here for backward compatibility with existing
 * importers (tests, validate-templates).
 */
export { scrubConstitutionRefs };

function applyDiffs(diffs: FileDiff[]): number {
  let copied = 0;
  let failed = 0;
  for (const d of diffs) {
    // T-20261002-001: self-managed tool surfaces (docs/self-managed-surfaces.json)
    // are tool-owned — the propagator never delivers them into templates.
    if (isSelfManagedPath(d.sourcePath) || isSelfManagedPath(d.targetPath)) continue;
    try {
      const targetDir = dirname(d.targetPath);
      if (!existsSync(targetDir)) {
        mkdirSync(targetDir, { recursive: true });
      }

      let content = readFileSync(d.sourcePath, "utf-8");
      // Scrub CONSTITUTION.md references when copying to templates/ (L1+).
      const needsScrub = d.targetPath.includes("templates" + sep) && content.includes("CONSTITUTION.md");
      if (needsScrub) {
        content = scrubConstitutionRefs(content, d.sourcePath, d.targetPath);
      }

      // For in-sync files: still write if scrub changed the content.
      if (d.status === "in-sync" && !FORCE && !needsScrub) continue;

      writeFileSync(d.targetPath, content, "utf-8");
      const label = d.status === "in-sync" && needsScrub ? "scrubbed" : "copied";
      console.log(`${C.green}  ${label}${C.reset}  ${d.sourcePath} → ${d.targetPath}`);
      copied++;
    } catch (err) {
      // T-20260921-013 (review M-15): one throwing file used to abort the run
      // mid-loop, leaving L1 half-synced with no summary. Isolate per file, keep
      // applying, report at the end, and fail the run via exit code. Targets are
      // git-tracked, so the partial state stays visible and re-running converges.
      failed++;
      console.error(
        `${C.red}  FAILED  ${d.sourcePath} → ${d.targetPath}: ${err instanceof Error ? err.message : String(err)}${C.reset}`,
      );
    }
  }
  if (failed > 0) {
    console.error(`${C.red}  ${failed} file(s) FAILED to apply (${copied} applied) — see FAILED lines above${C.reset}`);
    process.exitCode = 1;
  }
  return copied;
}

// ── --docs: L1→L2 governance doc sync ────────────────────────────────────────────
function extractCommonSections(content: string, marker: string): Array<{ heading: string; fullBlock: string }> {
  const sections: Array<{ heading: string; fullBlock: string }> = [];
  const startTag = `<!-- ${marker}:START -->`;
  const endTag = `<!-- ${marker}:END -->`;

  let pos = 0;
  while (true) {
    const startIdx = content.indexOf(startTag, pos);
    if (startIdx === -1) break;
    const endIdx = content.indexOf(endTag, startIdx);
    if (endIdx === -1) break;

    const block = content.slice(startIdx, endIdx + endTag.length);
    // Use first heading found inside the block as the section identifier
    const headingMatch = block.match(/^#{1,4}\s+.+$/m);
    const heading = headingMatch ? headingMatch[0] : `section-${sections.length}`;
    sections.push({ heading, fullBlock: block });
    pos = endIdx + endTag.length;
  }
  return sections;
}

export function replaceCommonSection(
  variantContent: string,
  marker: string,
  section: { heading: string; fullBlock: string },
  allowBareFallback = true,
): { content: string; changed: boolean; handled: boolean } {
  // Escape the heading for use in a regex
  const headingEscaped = section.heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`<!-- ${marker}:START -->\\s*${headingEscaped}[\\s\\S]*?<!-- ${marker}:END -->`, "m");

  if (pattern.test(variantContent)) {
    const newContent = variantContent.replace(pattern, () => section.fullBlock);
    return { content: newContent, changed: newContent !== variantContent, handled: true };
  }

  // Section heading exists but has no markers yet — skip to avoid unintended overwrites
  if (variantContent.includes(section.heading)) {
    return { content: variantContent, changed: false, handled: true };
  }

  // v2.15.0: headingless section (no `#` line inside the source block → synthetic
  // `section-N` heading). The heading-anchored pattern can never match those, so
  // fall back to replacing the file's existing bare zone of this marker — the
  // previous behavior appended a duplicate zone on every run. The fallback is
  // only SAFE when the source declares exactly one section for the marker: with
  // multiple sections, replacing the first bare zone could clobber a different
  // section's content (v2.15.1 guard).
  if (allowBareFallback) {
    const barePattern = new RegExp(`<!--\\s*${marker}:START\\s*-->[\\s\\S]*?<!--\\s*${marker}:END\\s*-->`);
    if (barePattern.test(variantContent)) {
      const newContent = variantContent.replace(barePattern, () => section.fullBlock);
      return { content: newContent, changed: newContent !== variantContent, handled: true };
    }
  }

  // v2.15.1: verbatim-present check — with multiple source sections the bare
  // fallback above is disabled, so a headingless section that ALREADY exists
  // verbatim in the variant (e.g. the seeded COMMON-CONTEXT coding-guidelines
  // zone) must count as in-sync instead of being appended a second time.
  const normalize = (s: string) => s.replace(/\r\n/g, "\n").trim();
  const allZones = variantContent.match(
    new RegExp(`<!--\\s*${marker}:START\\s*-->[\\s\\S]*?<!--\\s*${marker}:END\\s*-->`, "g"),
  );
  if (allZones && allZones.some((z) => normalize(z) === normalize(section.fullBlock))) {
    return { content: variantContent, changed: false, handled: true };
  }

  // No zone in the variant at all — caller decides whether to append
  return { content: variantContent, changed: false, handled: false };
}

function publishDocs(isDryRun: boolean, mapPath: string): void {
  console.log(
    `\n${C.cyan}=== L1 → L2 publish: governance docs (CLAUDE.md, GEMINI.md, AGENTS.md) → templates/co-*/ ===${C.reset}`,
  );
  if (isDryRun) console.log(`${C.dim}(dry-run mode)${C.reset}`);

  // Read governance-* domains from propagation-map.json
  const mapRaw = readFileSync(mapPath, "utf-8");
  const map = JSON.parse(mapRaw) as PropagationMap;

  const govDomains = Object.entries(map.domains)
    .filter(([_, d]: [string, Domain]) => d.mode === "marker-inject")
    .map(([_, d]: [string, Domain]) => ({
      sourceFile: d.source_file as string, // relative to workspaceRoot (L1 path)
      marker: d.marker as string,
      variants: d.target_variants as string[],
      // target_file template (e.g. "docs/{variant}.context.md") overrides the
      // basename-of-source default — v2.15.0: without this the variant-context
      // domain probed templates/<variant>/context.md and was silently inert.
      targetFile: (d as any).target_file as string | undefined,
      // v2.15.0: honor the per-domain scrub flag (same contract as --check-drift):
      // constitution-context injects CONSTITUTION.md slices into the L1
      // docs/context.md and MUST apply the CONSTITUTION→context transform before
      // writing, or L0 references leak into templates/ (audit.ts FAILs).
      scrub: (d as any).scrub_constitution_refs === true,
    }));

  let totalUpdated = 0;
  let totalSkipped = 0;

  for (const { sourceFile, marker, variants, targetFile, scrub } of govDomains) {
    const sourcePath = join(workspaceRoot, sourceFile);
    if (!existsSync(sourcePath)) {
      console.log(`  ${C.yellow}⚠️  ${sourceFile} not found, skipping${C.reset}`);
      continue;
    }

    const sourceContent = readFileSync(sourcePath, "utf-8");
    const sections = extractCommonSections(sourceContent, marker);

    if (sections.length === 0) {
      console.log(`  ${C.yellow}⚠️  No <!-- ${marker}:START/END --> markers found in ${sourceFile}, skipping${C.reset}`);
      continue;
    }

    // Per-variant target filename: target_file template with {variant} substitution
    // when declared (e.g. "docs/{variant}.context.md"), otherwise basename of source_file
    console.log(`\n  ${C.cyan}${sourceFile}${C.reset} — ${sections.length} common section(s) found`);
    for (const variant of variants) {
      const targetFilename = targetFile ? targetFile.replace("{variant}", variant) : basename(sourceFile);
      const variantPath = join(workspaceRoot, "templates", variant, targetFilename);
      if (!existsSync(variantPath)) {
        console.log(`    ${C.yellow}⚠️  templates/${variant}/${targetFilename} not found, skipping${C.reset}`);
        continue;
      }

      let variantContent = readFileSync(variantPath, "utf-8");
      let fileUpdated = false;

      for (const section of sections) {
        // Per-domain scrub (drift-checker contract): transform the section BEFORE
        // injection so CONSTITUTION-derived slices land scrubbed (see v2.15.0 note).
        const effectiveSection = scrub
          ? { ...section, fullBlock: scrubConstitutionRefs(section.fullBlock, sourcePath, variantPath) }
          : section;
        // v2.15.1: the bare-zone fallback is only safe for single-section domains.
        const result = replaceCommonSection(variantContent, marker, effectiveSection, sections.length === 1);
        if (result.changed) {
          variantContent = result.content;
          fileUpdated = true;
        } else if (!result.handled) {
          // Section not present in variant yet — insert on first propagation.
          // v2.15.1: insert BEFORE a trailing version footer (variant context
          // files keep their `*<variant>.context.md version:*` footer last)
          // instead of blindly appending after it.
          const footerMatch = variantContent.match(/\n---\n\n\*[^*\n]+version:[^*\n]+\*\s*$/);
          if (footerMatch && footerMatch.index !== undefined) {
            variantContent =
              variantContent.slice(0, footerMatch.index) +
              "\n" +
              effectiveSection.fullBlock +
              "\n" +
              variantContent.slice(footerMatch.index);
          } else {
            const separator = variantContent.endsWith("\n") ? "\n" : "\n\n";
            variantContent = variantContent.trimEnd() + separator + effectiveSection.fullBlock + "\n";
          }
          fileUpdated = true;
        }
      }

      if (fileUpdated) {
        if (!isDryRun) {
          writeFileSync(variantPath, variantContent, "utf-8");
        }
        console.log(
          `    ${C.green}✅ templates/${variant}/${targetFilename}${isDryRun ? " [dry-run]" : " updated"}${C.reset}`,
        );
        totalUpdated++;
      } else {
        console.log(`    ${C.dim}—  templates/${variant}/${targetFilename} already in sync${C.reset}`);
        totalSkipped++;
      }
    }
  }

  console.log("");
  console.log(`${C.green}Docs sync complete.${C.reset} Updated: ${totalUpdated}, Already in sync: ${totalSkipped}`);
}

// ── --governance-l1: L0→L1 governance file deployment ────────────────────────────
const GOVERNANCE_L1_FILES = [
  { src: "CLAUDE.md", dst: "templates/common/CLAUDE.md" },
  { src: "GEMINI.md", dst: "templates/common/GEMINI.md" },
  { src: "AGENTS.md", dst: "templates/common/AGENTS.md" },
  { src: "CODEX.md", dst: "templates/common/CODEX.md" },
  { src: "HERMES.md", dst: "templates/common/HERMES.md" },
];

// Reference transformation rules: CONSTITUTION.md → docs/context.md
// Exported for tests/unit/governance-boundary-l1.test.ts (P1 bug 5 regression,
// spec 2026-09-24-platform-parity-p1-bugfixes-design.md D5/D8); the script is a
// top-level executable, so import.meta.main keeps the run path out of imports.
export function applyGovernanceTransforms(content: string, filename: string, targetPath?: string): string {
  // ── Phase A: CONSTITUTION.md reference replacement ───────────────────────
  content = scrubConstitutionRefs(content, undefined, targetPath);

  // ── Phase B: workspace root-specific content removal / replacement ────────
  if (filename === "CLAUDE.md" || filename === "GEMINI.md") {
    // B-1. Boilerplate table: "lifecycle-manager (workspace) / pm (variant)" → "pm"
    content = content.replace(/lifecycle-manager \(workspace\) \/ pm \(variant\)/g, "pm");

    // B-2. Boilerplate table: "auditor (workspace) / pm (variant)" → "pm"
    content = content.replace(/auditor \(workspace\) \/ pm \(variant\)/g, "pm");

    // B-3. Rule line: "At **workspace root**, dispatch `lifecycle-manager` for N-1 and `auditor` for N"
    content = content.replace(/^- At \*\*workspace root\*\*,.*\n/m, "");

    // B-4. Rule line: "In **variant projects**, PM handles both directly"
    content = content.replace(/^- In \*\*variant projects\*\*, PM handles both directly\n/m, "");

    // B-5. Rule line: dual-context declaration → L1-only variant declaration
    content = content.replace(
      /^- Always declare context above the execution plan table:.*\n/m,
      '- Always declare context above the execution plan table: "**Context**: variant project — pm direct"\n',
    );

    // B-6. Platform Note line containing "L0-only task classification"
    content = content.replace(/^\*\*Platform Note\*\*:.*L0-only task classification.*\n/m, "");
  }

  // B-7. Workspace & Template Boundary Policy section.
  //      All three platform docs carry the L0-only section; each branch
  //      replaces it with the project-applicable "Project Boundary Policy"
  //      (same two bullets + lifecycle pointer as the CLAUDE reference).
  //      CLAUDE.md: section is wrapped in COMMON-CLAUDE:START/END markers (§9).
  //      GEMINI.md: v2.17.0 (platform-parity P1 bug 5 — spec
  //                 docs/designs/2026-09-24-platform-parity-p1-bugfixes-design.md
  //                 D5) — the former regex matched the pre-restructure
  //                 orphan-END shape and silently stopped matching after the
  //                 L0 GEMINI.md gained a proper marker pair (:228-235). Now
  //                 matches the pair and captures the heading number so a
  //                 future renumber cannot un-match the replacement.
  //      CODEX.md:  NEW in v2.17.0 — the section sits inside the single
  //                 COMMON-CODEX zone (not its own marker pair), matched
  //                 heading-to-next-heading. The Windows/Git-Bash and
  //                 Codex-hook sections STAY: they exist identically in the
  //                 L1 CLAUDE.md/GEMINI.md and are project-applicable.
  //      (Gate: own `if` — CODEX.md is included here but NOT in B-1..B-6 above.)
  if (filename === "CLAUDE.md") {
    const boundaryStart = `<!-- COMMON-CLAUDE:START -->`;
    const boundaryEnd = `<!-- COMMON-CLAUDE:END -->`;
    const boundaryPattern = new RegExp(
      `${boundaryStart}\\s*###\\s*9\\.\\s*Workspace & Template Boundary Policy[\\s\\S]*?${boundaryEnd}`,
      "g",
    );
    const l1BoundaryReplacement =
      `${boundaryStart}\n` +
      `### 9. Project Boundary Policy\n\n` +
      `- **Strict Scope**: Work only within the current project directory.\n` +
      `- **No Cross-Project Modification**: Modifying files outside the project root during a session is forbidden.\n\n` +
      `> For lifecycle management rules, see [docs/context.md — Lifecycle Management](docs/context.md#lifecycle-management).\n` +
      `${boundaryEnd}`;
    content = content.replace(boundaryPattern, l1BoundaryReplacement);
  } else if (filename === "GEMINI.md") {
    const geminiBoundaryPattern =
      /<!-- COMMON-GEMINI:START -->\s*### (\d+)\. Workspace & Template Boundary Policy[\s\S]*?<!-- COMMON-GEMINI:END -->/;
    const geminiBoundaryReplacement = (n: string) =>
      `<!-- COMMON-GEMINI:START -->\n` +
      `### ${n}. Project Boundary Policy\n\n` +
      `- **Strict Scope**: Work only within the current project directory.\n` +
      `- **No Cross-Project Modification**: Modifying files outside the project root during a session is forbidden.\n\n` +
      `> For lifecycle management rules, see [docs/context.md — Lifecycle Management](docs/context.md#lifecycle-management).\n` +
      `<!-- COMMON-GEMINI:END -->`;
    content = content.replace(geminiBoundaryPattern, (_, n) => geminiBoundaryReplacement(n));
  } else if (filename === "CODEX.md" || filename === "HERMES.md") {
    // Matched heading-to-next-heading; the captured number keeps the section
    // numbering stable. The trailing \n keeps the blank line before the next
    // heading (the match consumes the section's own line terminator).
    // HERMES.md joins in v2.19.0 (ADR-0093): its boundary section sits inside
    // the single COMMON-HERMES zone — the same CODEX shape, so the branch
    // (and its replacement body) is shared verbatim.
    const codexBoundaryPattern = /### (\d+)\. Workspace & Template Boundary Policy[\s\S]*?(?=\n### \d+\. )/;
    const codexReplacement = (n: string) =>
      `### ${n}. Project Boundary Policy\n\n` +
      `- **Strict Scope**: Work only within the current project directory.\n` +
      `- **No Cross-Project Modification**: Modifying files outside the project root during a session is forbidden.\n\n` +
      `> For lifecycle management rules, see [docs/context.md — Lifecycle Management](docs/context.md#lifecycle-management)\n`;
    content = content.replace(codexBoundaryPattern, (_, n) => codexReplacement(n));
  }

  // ── Phase B-8 (v2.17.0, D5): fatal guard — the boundary removal is a
  //    governance invariant. Bug 5's failure mode was a SILENT no-op (stale
  //    regex); if the workspace-only heading survives any of the three outputs,
  //    fail loudly instead of shipping workspace policy into every scaffold.
  //    Scope: the platform docs only — AGENTS.md has no boundary section.
  //    HERMES.md joins in v2.19.0 (ADR-0093) as the fourth protected platform doc.
  if (filename === "CLAUDE.md" || filename === "GEMINI.md" || filename === "CODEX.md" || filename === "HERMES.md") {
    if (content.includes("Workspace & Template Boundary Policy")) {
      die(
        `governance-l1: "${filename}" still carries the workspace-only "Workspace & Template Boundary Policy" ` +
          `after the B-7 transform — the branch regex no longer matches the L0 structure. ` +
          `Repair the pattern; never silently ship the workspace boundary policy to scaffolds ` +
          `(spec docs/designs/2026-09-24-platform-parity-p1-bugfixes-design.md D5).`,
      );
    }
  }

  // ── Phase B-PGW (v2.20.0, spec
  //    docs/designs/2026-10-28-l0-only-governance-doc-cleanup-design.md §5.2,
  //    DEC-20261028-05): pm-gateway-workflow.md retires from L1 delivery — the
  //    L1 instruction renditions must stop pointing at it IN THE SAME root PR,
  //    or the next --governance-l1 run regenerates dangling links. House style:
  //    explicit literal content.replace() pairs, one per known pointer sentence
  //    (the B-1..B-7 precedent) — these sentences cite L0-only specifics that
  //    need per-sentence rewrites, not a blind regex sweep.
  //    T1-T3 → AGENTS.md (:68/:89/:112); T4 → CLAUDE.md + GEMINI.md (:11,
  //    identical line text, one ungated replace); T5 → CLAUDE.md + GEMINI.md
  //    (shared `…` §3.1.3 detail-pointer substring, global regex); T6 →
  //    HERMES.md (:43). CODEX.md carries ZERO pm-gateway-workflow.md
  //    references at both levels (design E8) — no transform, but the guard
  //    below still covers it.

  // T1 (AGENTS.md) — the "Read it before" mandate becomes an L0-only statement
  // retargeted to the delivered agents/pm.md.
  content = content.replace(
    "The detailed phase protocol, permission-denial procedure, and ADR-0078/0079/0080 policy summaries live in [`docs/governance/agents/pm-gateway-workflow.md`](docs/governance/agents/pm-gateway-workflow.md) — **Read it before dispatching specialists or adjudicating governance backlog items.**",
    "The detailed phase protocol, permission-denial procedure, and ADR-0078/0079/0080 policy summaries are workspace-root-only (L0) and are not delivered to projects; the core MUST policy in §3.1–§3.7 above plus [`agents/pm.md`](agents/pm.md) carry the project-applicable rules — **read them before dispatching specialists.**",
  );

  // T2 (AGENTS.md) — Permission Denial Protocol anchor retarget. Anchor verified
  // against templates/common/agents/pm.md ("## Permission Denial Protocol").
  content = content.replace(
    "[Permission Denial Protocol](docs/governance/agents/pm-gateway-workflow.md#38-permission-denial-protocol)",
    "[Permission Denial Protocol](agents/pm.md#permission-denial-protocol)",
  );

  // T3 (AGENTS.md) — roster-detail pointer retarget.
  content = content.replace(
    "*Role boundaries, dispatch-communication templates, and specialist-roster detail: [`docs/governance/agents/pm-gateway-workflow.md`](docs/governance/agents/pm-gateway-workflow.md).*",
    "*Role boundaries: [`agents/pm.md`](agents/pm.md); dispatch-communication templates and specialist-roster detail are workspace-root-only (L0).*",
  );

  // T4 (CLAUDE.md + GEMINI.md) — pointer-table line retarget to the AGENTS.md §3
  // anchor idiom (same shape agents/pm.md already uses: AGENTS.md#3-pm-gateway-workflow).
  content = content.replace(
    "> > PM Gateway phase protocol & ADR policy summaries → [`docs/governance/agents/pm-gateway-workflow.md`](docs/governance/agents/pm-gateway-workflow.md) ·",
    "> > PM Gateway phase protocol & ADR policy summaries → [`AGENTS.md` §3](AGENTS.md#3-pm-gateway-workflow) ·",
  );

  // T5 (CLAUDE.md + GEMINI.md) — §3.1.3 detail pointer retargets to the DELIVERED
  // hook source (scripts/hooks/pm-dispatch-gate.ts ships in templates/common/scripts/hooks/).
  content = content.replace(
    /`docs\/governance\/agents\/pm-gateway-workflow\.md` §3\.1\.3/g,
    "`scripts/hooks/pm-dispatch-gate.ts`",
  );

  // T6 (HERMES.md) — bootstrap-block protocol pointer retarget.
  content = content.replace(
    "Full phase protocol: [`docs/governance/agents/pm-gateway-workflow.md`](docs/governance/agents/pm-gateway-workflow.md); mandatory criteria and plan format: `AGENTS.md` §5.",
    "Full phase protocol and mandatory criteria: `AGENTS.md` §3 and §5.",
  );

  // Phase B-PGW fatal guard (design §5.2, mandatory): the transform suite's own
  // history records a silent-match failure class (the B-7 comment above — the
  // GEMINI regex that silently stopped matching after a restructure). If any
  // pm-gateway-workflow.md FILE link survives the transforms, fail loudly
  // instead of regenerating a dangling pointer into every scaffold. Anchor-style
  // references (AGENTS.md#3-pm-gateway-workflow, CONSTITUTION-derived
  // context anchors) carry no ".md" after the literal and stay valid by design.
  if (content.includes("pm-gateway-workflow.md")) {
    die(
      `governance-l1: "${filename}" still references docs/governance/agents/pm-gateway-workflow.md after ` +
        `the B-PGW transforms — a pointer sentence no longer matches the L0 source (regex rot, the B-7 failure class). ` +
        `Add/repair the matching literal replace in Phase B-PGW; never silently ship a dangling link ` +
        `(spec docs/designs/2026-10-28-l0-only-governance-doc-cleanup-design.md §5.2).`,
    );
  }

  // ── Phase B-AGENTS: AGENTS.md workspace roster replacement ──────────────
  if (filename === "AGENTS.md") {
    // B-A1. Replace §1 workspace agent roster (L0-specific agents: auditor, lifecycle-manager,
    //       architect, automation-engineer, etc.) with PM-only row + variant placeholder zone.
    const s1Pattern = /## §1: Agent Ecosystem Overview[\s\S]*?(?=\n---\n\n## §2:)/;
    const s1Replacement =
      `## §1: Agent Ecosystem Overview\n\n` +
      `### 🎯 Agent Roster (Roles Overview)\n\n` +
      `| Agent | File | Tier | Role |\n` +
      `|-------|------|------|------|\n` +
      `| **Project Manager (PM) Agent** | [\`agents/pm.md\`](agents/pm.md) | High | Orchestrates team assembly, approval gates, and lifecycle finalization (phase numbers are variant-specific; see \`docs/phase-definitions.md\`). **PM does NOT execute code or documentation directly — all specialist work dispatched through PM.** |\n\n` +
      `<!-- VARIANT-AGENTS-START -->\n` +
      `<!-- Define project-specific specialist agents here.\n` +
      `     Each row: | Agent Name | [\`agents/name.md\`](agents/name.md) | Tier | Role description |\n` +
      `     See docs/context.md for agent frontmatter specification. -->\n` +
      `<!-- VARIANT-AGENTS-END -->`;
    content = content.replace(s1Pattern, s1Replacement);

    // B-A2. Replace §2 Individual Agent Definitions (workspace-specific detail tables)
    //       with PM reference + variant placeholder zone.
    const s2Pattern = /## §2: Individual Agent Definitions[\s\S]*?(?=\n---\n\n## §3:)/;
    const s2Replacement =
      `## §2: Individual Agent Definitions\n\n` +
      `See [\`agents/pm.md\`](agents/pm.md) for the PM Agent full definition.\n\n` +
      `<!-- VARIANT-AGENT-DETAILS-START -->\n` +
      `<!-- Add project-specific agent detail definitions here.\n` +
      `     One subsection per agent: ### Agent Name, then a description table or prose. -->\n` +
      `<!-- VARIANT-AGENT-DETAILS-END -->`;
    content = content.replace(s2Pattern, s2Replacement);

    // B-AGENTS die-guard (ADR-0090 W0): if the §1/§2 structural anchors ever fail to
    // match (post-restructure heading drift), the placeholder zones above silently
    // vanish and regenerate-agents-md breaks downstream. Fail loud instead.
    for (const marker of ["VARIANT-AGENTS-START", "VARIANT-AGENT-DETAILS-START"]) {
      if (!content.includes(marker)) {
        die(
          `Phase B-AGENTS: structural anchor failed — '${marker}' not inserted into AGENTS.md. ` +
            `The §1/§2 heading pattern no longer matches the workspace source; update the B-A1/B-A2 patterns.`,
        );
      }
    }

    // B-A3. Remove workspace-only agent rows from §3 3-tier dispatch table
    //       (lifecycle-manager, auditor are L0-only; variants route these phases through PM).
    content = content.replace(/^\| \*\*lifecycle-manager\*\*[^\n]*\n/gm, "");
    content = content.replace(/^\| \*\*auditor\*\*[^\n]*\n/gm, "");

    // B-A4-sub. Remove L0-only agent rows from §4 Subagent Roster.
    content = content.replace(/^\| Lifecycle Manager[^\n]*\n/gm, "");
    content = content.replace(/^\| Consistency Auditor[^\n]*\n/gm, "");

    // B-A5. Execution plan tables §5: lifecycle-manager/auditor → pm throughout.
    //       Variant projects route N-1 and N through PM directly (per CLAUDE.md B-1/B-2).
    content = content.replace(/(\|[^|]+\|) lifecycle-manager (\|)/g, "$1 pm $2");
    content = content.replace(/(\|[^|]+\|) auditor (\|)/g, "$1 pm $2");

    // B-A5b. Prose owner lines: lifecycle-manager → pm.
    content = content.replace(/\*\*Owner\*\*: lifecycle-manager/g, "**Owner**: pm");

    // B-A6. L0→L1→L2 architecture description in PM row → simplified L1 description.
    content = content.replace(
      /\[`agents\/pm\.md`\]\(agents\/pm\.md\) \(L0\) → \[`templates\/common\/agents\/pm\.md`\]\(templates\/common\/agents\/pm\.md\) \(L1\) → \[`templates\/<variant>\/agents\/pm\.md`\]\(templates\/co-design\/agents\/pm\.md\) \(L2\)/g,
      "[`agents/pm.md`](agents/pm.md)",
    );
    content = content.replace(
      /Three-level inheritance architecture: L0 \(workspace root base\) → L1 \(common template pure-extends\) → L2 \(variant YAML overrides\)\. Orchestrates/g,
      "Orchestrates",
    );
    content = content.replace(/See \[L0→L1→L2 PM Agent Architecture\][^\n]*/g, "");

    // B-A12. §5.3 Example Execution Plans: replace workspace agent names with generic roles.
    //        These are illustrative examples — variant projects should substitute their own agents.
    content = content.replace(
      /\| 1 \| Update agents\/pm\.md \| docs-writer \|/g,
      "| 1 | Update agents/pm.md | `[docs specialist]` |",
    );
    content = content.replace(
      /\| 2 \| Update scripts\/audit\.ts \| automation-engineer \|/g,
      "| 2 | Update scripts/audit.ts | `[implementation specialist]` |",
    );
    content = content.replace(
      /\| 3 \| Update CLAUDE\.md §5 \| docs-writer \|/g,
      "| 3 | Update CLAUDE.md §5 | `[docs specialist]` |",
    );
    content = content.replace(
      /\| 4 \| Update GEMINI\.md §5 \| docs-writer \|/g,
      "| 4 | Update GEMINI.md §5 | `[docs specialist]` |",
    );
    content = content.replace(
      /\| 1 \| Update project README introduction \| docs-writer \|/g,
      "| 1 | Update project README introduction | `[docs specialist]` |",
    );

    // B-A7. §3.1 PM Direct Execution Scope prose: hardcoded workspace agent names → generic.
    content = content.replace(
      /dispatched to specialists \(docs-writer, architect, automation-engineer, auditor\)/g,
      "dispatched to project specialists",
    );
    content = content.replace(
      /Must delegate to specialist \(docs-writer, architect, automation-engineer, auditor\)/g,
      "Must delegate to project specialist",
    );
    content = content.replace(
      /- Perform documentation updates \(delegate to docs-writer\)/g,
      "- Perform documentation updates (delegate to `[docs specialist]`)",
    );
    content = content.replace(
      /- Perform design work \(delegate to architect\)/g,
      "- Perform design work (delegate to `[design specialist]`)",
    );
    content = content.replace(
      /dispatches specialists \(executor: docs-writer\/architect\/automation-engineer\)/g,
      "dispatches project specialists (executor: `[specialist agent]`)",
    );

    // B-A8. §3.1.5 Specialist Agent Roster: replace workspace-specific agent dispatch table
    //       with variant placeholder. Variant projects define their own dispatch triggers in §1.
    const specialistRosterPattern =
      /#### §3\.1\.5 Specialist Agent Roster \(PM-ONLY INVOCATION\)[\s\S]*?(?=\n\*\*⚠️ IMPORTANT\*\*: Do NOT invoke)/;
    const specialistRosterReplacement =
      `#### §3.1.5 Specialist Agent Roster (PM-ONLY INVOCATION)\n\n` +
      `All specialist agents below are dispatched ONLY through PM:\n\n` +
      `<!-- VARIANT-DISPATCH-TRIGGERS-START -->\n` +
      `<!-- Define project-specific agent dispatch triggers here. Format:\n` +
      `     | Agent | Phase | Dispatch Trigger |\n` +
      `     |-------|-------|------------------|\n` +
      `     | \`[agent-name]\` | [phase] | "trigger keyword 1", "trigger keyword 2" |\n` +
      `     See §1 for available agents. -->\n` +
      `<!-- VARIANT-DISPATCH-TRIGGERS-END -->`;
    content = content.replace(specialistRosterPattern, specialistRosterReplacement);

    // B-A9. Dispatch Rules #3: "Auditor owns Phase 6 QA gate" → PM-owned in variant context.
    content = content.replace(
      /3\. \*\*Independent QA Gate\*\* - Auditor owns Phase 6 QA gate autonomously[^\n]*/,
      "3. **QA Gate** - PM executes qa scripts at Phase 6 (bun scripts/qa-gate.ts)",
    );

    // B-A8. Subagent Roster: replace workspace-specific agent rows with variant placeholder.
    const rosterPattern = /### Subagent Roster\n\n\| Agent \| File \|[\s\S]*?(?=\n\n> \*\*Agent frontmatter)/;
    const rosterReplacement =
      `### Subagent Roster\n\n` +
      `| Agent | File | Tier | Parallelizable | Write Allowed? |\n` +
      `|-------|------|------|:--------------:|:--------------:|\n` +
      `| PM Orchestrator | \`agents/pm.md\` | High | - | orchestrates only |\n\n` +
      `<!-- VARIANT-SUBAGENT-ROSTER-START -->\n` +
      `<!-- Add project-specific specialist agents here. Format:\n` +
      `     | Agent Name | \`agents/name.md\` | High/Medium/Low | parallel conditions | write scope |\n` +
      `     See §1 for the agent roster and docs/context.md for frontmatter specification. -->\n` +
      `<!-- VARIANT-SUBAGENT-ROSTER-END -->`;
    content = content.replace(rosterPattern, rosterReplacement);

    // B-A9. §4.2 Harness Engineering Workflow: replace workspace agent names in phase descriptions.
    content = content.replace(
      /Phase 6 - Quality Assurance & Finalization \(specialist-autonomous in workspace, PM in variants\)\n  Auditor \(workspace\) executes bun scripts\/qa-gate\.ts autonomously\n  PM \(variants\) executes qa scripts/,
      "Phase 6 - Quality Assurance & Finalization (PM-owned)\n  PM executes bun scripts/qa-gate.ts",
    );
    content = content.replace(
      /  Automation Engineer implements per approved plan\n  Documentation Writer updates docs as needed/,
      "  `[implementation specialist]` implements per approved plan\n  `[docs specialist]` updates docs as needed",
    );

    // B-A10. §4.3 Role Boundary Matrix: replace workspace-specific agent rows with
    //        generic placeholder; keep only the PM orchestration row (universally applicable).
    const rbmPattern = /### 4\.3 Role Boundary Matrix\n\nUse this[\s\S]*?(?=\n---\n\n## §5:)/;
    const rbmReplacement =
      `### 4.3 Role Boundary Matrix\n\n` +
      `Use this to resolve ambiguity when multiple agents could handle a request.\n\n` +
      `| Scenario | Use | Do NOT use |\n` +
      `|----------|-----|------------|\n` +
      `| Orchestrate multi-step task across agents | \`pm\` | any execution agent |\n\n` +
      `<!-- VARIANT-ROLE-BOUNDARY-START -->\n` +
      `<!-- Add project-specific role boundary rules here. Example:\n` +
      `     | Design implementation approach | \`[design specialist]\` | \`[implementation specialist]\` |\n` +
      `     | Write or modify documentation | \`[docs specialist]\` | \`[design specialist]\` | -->\n` +
      `<!-- VARIANT-ROLE-BOUNDARY-END -->\n`;
    content = content.replace(rbmPattern, rbmReplacement);

    // B-A11. §3.5 Phase Determination table: replace workspace-specific agent names
    //       with generic role placeholders. Variant projects define actual agents in §1.
    //       The table structure (deliverable types + phases) is generic and kept as-is.
    const s35Pattern = /### §3\.5 Phase Determination \(Deliverable-Type Gate\)[\s\S]*?(?=\n###\s)/;
    const s35Replacement =
      `### §3.5 Phase Determination (Deliverable-Type Gate)\n\n` +
      `Before assigning an agent to any task, PM MUST classify the deliverable type:\n\n` +
      `| Deliverable Type | Phase | Required Agent | Tier | Notes |\n` +
      `|------------------|-------|----------------|------|-------|\n` +
      `| New file design, schema definition, ADR | Phase 1-2 | \`[design specialist]\` | High | Must precede implementation |\n` +
      `| New directory structure, template layout | Phase 1-2 | \`[design specialist]\` | High | Must precede implementation |\n` +
      `| Cross-platform convention, naming standard | Phase 1-2 | \`[design specialist]\` | High | Must precede implementation |\n` +
      `| Script/tool implementation (approved plan exists) | Phase 4 | \`[implementation specialist]\` | Low–Medium | Plan from design specialist required |\n` +
      `| Documentation update | Phase 4 | \`[docs specialist]\` | Medium | |\n` +
      `| Documentation writing | Phase 4 | \`[docs specialist]\` | Medium | |\n` +
      `| Security configuration | Phase 6 | \`[security specialist]\` | Medium | |\n` +
      `| Project setup | Phase 0 | pm | Low | PM handles initial setup directly |\n\n` +
      `<!-- VARIANT-PHASE-GATE-START -->\n` +
      `<!-- Map deliverable types to your project-specific agents from §1.\n` +
      `     Example: | Feature implementation | Phase 4 | \`engineer\` | Low | | -->\n` +
      `<!-- VARIANT-PHASE-GATE-END -->\n\n` +
      `**Tier Ceiling Rule**: An agent's tier may NOT be elevated beyond its defined tier.\n\n` +
      `> **Execution Plan Boilerplate Policy**: For mandatory and discretionary boilerplate cases, see [§3 (PM Gateway Workflow)](AGENTS.md#§3-pm-gateway-workflow) above.\n\n`;
    content = content.replace(s35Pattern, s35Replacement);

    // B-A13 (v2.19.1, ADR-0090 follow-through): the thin-dispatcher restructure
    // removed §3.1.5/§3.5/§4.2/§4.3 from the root AGENTS.md, so the B-A8/B-A11
    // replacement transforms above no longer have source sections to rewrite —
    // and the four VARIANT placeholder zones vanished from the L1 baseline.
    // create-l3-scaffold still emits those marker pairs into scaffolded
    // AGENTS.md, so SCAFFOLD_MARKER_SOURCES requires them in
    // templates/common/AGENTS.md. Inject the zones at the anchors that exist in
    // the current root structure (end of §3 dispatch scope, before §5) —
    // guarded, so the injection is idempotent.
    if (!content.includes("VARIANT-DISPATCH-TRIGGERS-START")) {
      content = content.replace(
        "### §3.6 3-Tier Strategy",
        `<!-- VARIANT-DISPATCH-TRIGGERS-START -->\n` +
          `<!-- Define project-specific agent dispatch triggers here. Format:\n` +
          `     | Agent | Phase | Dispatch Trigger |\n` +
          `     |-------|-------|------------------|\n` +
          `     | \`[agent-name]\` | [phase] | "trigger keyword 1", "trigger keyword 2" |\n` +
          `     See §1 for available agents. -->\n` +
          `<!-- VARIANT-DISPATCH-TRIGGERS-END -->\n\n` +
          `<!-- VARIANT-PHASE-GATE-START -->\n` +
          `<!-- Map deliverable types to your project-specific agents from §1.\n` +
          `     Example: | Feature implementation | Phase 4 | \`engineer\` | Low | | -->\n` +
          `<!-- VARIANT-PHASE-GATE-END -->\n\n` +
          `### §3.6 3-Tier Strategy`,
      );
    }
    if (!content.includes("VARIANT-SUBAGENT-ROSTER-START")) {
      content = content.replace(
        "## §5: Execution Plan Templates",
        `<!-- VARIANT-SUBAGENT-ROSTER-START -->\n` +
          `<!-- Add project-specific specialist agents here. Format:\n` +
          `     | Agent Name | \`agents/name.md\` | High/Medium/Low | parallel conditions | write scope |\n` +
          `     See §1 for the agent roster and docs/context.md for frontmatter specification. -->\n` +
          `<!-- VARIANT-SUBAGENT-ROSTER-END -->\n\n` +
          `<!-- VARIANT-ROLE-BOUNDARY-START -->\n` +
          `<!-- VARIANT-ROLE-BOUNDARY-END -->\n\n` +
          `## §5: Execution Plan Templates`,
      );
    }
    // B-A14 (v2.21.0, U-20261028-008 + T-20261028-015 d/f): workspace-root-scoped
    //        prose delivered verbatim into projects. (1) The §6 common-skills
    //        delivery note cites docs/templates/common-contract.json — the
    //        workspace-root delivery contract, which does not exist in a
    //        delivered project; qualify the sentence as workspace-root
    //        machinery. The L0 source carries the qualified form (this batch);
    //        the literal replace keeps the L1 rendition qualified even if the
    //        L0 source regresses to the unqualified phrasing. Covers the
    //        common-contract.json mention for T-015(d). (2) The §3.7.5
    //        governance-backlog design link targets an L0-only design doc;
    //        strip the relative link, keep the text as a plain workspace-root
    //        mention (the §3.7.5 section itself is L0-scoped prose and stays).
    //        Covers T-015(f) for the co-abap delivery.
    content = content.replace(
      "delivered to scaffolded projects via `docs/templates/common-contract.json`",
      "delivered to scaffolded projects via the workspace delivery contract (workspace-root `docs/templates/common-contract.json`)",
    );
    content = content.replace(
      "[docs/designs/2026-08-16-governance-backlog-design.md](docs/designs/2026-08-16-governance-backlog-design.md)",
      "`docs/designs/2026-08-16-governance-backlog-design.md` (workspace-root-only design doc)",
    );

    // B-A15 (v2.21.0, T-20261028-015 a): the COMMON-AGENTS LLM Work Routing
    //        section cites the L0-only ADR file as a backtick path mention —
    //        a form the constitution-scrub A-9 link rule never matches, so it
    //        survives into every L1/L2/delivered rendition where docs/adr/ does
    //        not exist. L0 keeps the mention (L0 has the file); the L1 rendition
    //        points at the in-file policy anchor — the LLM Work Routing Policy
    //        section itself, the same anchor L1 agents/pm.md already cites.
    content = content.replace(
      "see ADR-0078 (workspace root, `docs/adr/0078-agent-mediated-llm-work-routing.md`) for the full decision.",
      "see ADR-0078; the LLM Work Routing Policy section above is the project-applicable policy summary.",
    );

    // B-A16 (v2.23.0, T-20261106-004 class A — spec
    //        docs/designs/2026-11-06-validator-nightly-remediation-design.md):
    //        the §6 common-skills table carries three L0-only rows
    //        (create-variant / promote-variant / simulate-pipeline) for
    //        workspace-root-only tooling the delivery contract deliberately
    //        does not ship. Delivered verbatim they dangle in every L1-derived
    //        AGENTS.md and the audit §29 pointer-integrity gate blocks the
    //        initial scaffold commit (nightly run 41993138298, Test 4 no-HEAD).
    //        Strip the three literal rows from the L1 rendition — the L0
    //        source keeps them (root legitimately ships the skills and its own
    //        audit resolves there), and variant AGENTS.md snapshots regenerate
    //        from this cleaned L1 base. Same-Night evidence: only the
    //        co-architect snapshot still carried the stale rows; its strip
    //        lands in the same PR so L0→L1→L2 converge.
    content = content.replace(
      /^\| `create-variant` \| `skills\/create-variant\/` \| New variant scaffolding — workspace-root \(L0\) only, not shipped in scaffolds \|\n/m,
      "",
    );
    content = content.replace(
      /^\| `promote-variant` \| `skills\/promote-variant\/` \| Variant promotion to official — workspace-root \(L0\) only, not shipped in scaffolds \|\n/m,
      "",
    );
    content = content.replace(
      /^\| `simulate-pipeline` \| `skills\/simulate-pipeline\/` \| E2E smoke test for project creation and the L3 scaffold → variant promotion pipeline \(merged skill\) — workspace-root \(L0\) only, not shipped in scaffolds \|\n/m,
      "",
    );

    // B-A13 die-guard: the two injection anchors are structural — if either
    // drifts, the placeholder zones silently vanish again (the exact failure
    // mode the scaffold-marker-source check caught on 2026-09-27). Fail loud.
    for (const marker of [
      "VARIANT-DISPATCH-TRIGGERS-START",
      "VARIANT-PHASE-GATE-START",
      "VARIANT-SUBAGENT-ROSTER-START",
      "VARIANT-ROLE-BOUNDARY-START",
    ]) {
      if (!content.includes(marker)) {
        die(
          `Phase B-A13: VARIANT placeholder zone '${marker}' missing after injection — ` +
            `the '### §3.6 3-Tier Strategy' / '## §5: Execution Plan Templates' anchor no longer matches the root AGENTS.md. ` +
            `Update the B-A13 anchor strings.`,
        );
      }
    }
  }

  // ── Phase C: CLAUDE.md-only transforms ───────────────────────────────────
  if (filename === "CLAUDE.md") {
    // C-1. Remove the /new-project slash command row from the commands table.
    content = content.replace(/^\| `\/new-project[^|]*\|[^|]*\|[^\n]*\n/m, "");

    // C-2. Update command count: "All 5 commands above" → "All 4 commands above"
    content = content.replace(/All 5 commands above/g, "All 4 commands above");
  }

  return content;
}

function publishGovernanceL1(isDryRun: boolean): void {
  console.log(`\n${C.cyan}=== L0 → L1 governance file deployment (--governance-l1) ===${C.reset}`);
  if (isDryRun) console.log(`${C.dim}(dry-run mode — no files will be written)${C.reset}`);

  let updated = 0;
  let skipped = 0;

  for (const { src, dst } of GOVERNANCE_L1_FILES) {
    const srcPath = join(workspaceRoot, src);
    const dstPath = join(workspaceRoot, dst);

    if (!existsSync(srcPath)) {
      console.log(`  ${C.yellow}⚠️  ${src} not found at workspace root, skipping${C.reset}`);
      continue;
    }

    const original = readFileSync(srcPath, "utf-8");
    const transformed = applyGovernanceTransforms(original, src, dstPath);

    if (isDryRun) {
      const l0Refs = (original.match(/CONSTITUTION\.md/g) ?? []).length;
      if (l0Refs > 0) {
        console.log(
          `  ${C.cyan}~  ${src} → ${dst}${C.reset} ${C.dim}(${l0Refs} CONSTITUTION.md refs → docs/context.md)${C.reset}`,
        );
      } else {
        console.log(`  ${C.dim}—  ${src} already has no CONSTITUTION.md references${C.reset}`);
      }
      updated++;
      continue;
    }

    const existingDst = existsSync(dstPath) ? readFileSync(dstPath, "utf-8") : "";
    if (existingDst === transformed) {
      console.log(`  ${C.dim}—  ${dst} already in sync${C.reset}`);
      skipped++;
      continue;
    }

    writeFileSync(dstPath, transformed, "utf-8");
    const refCount = (original.match(/CONSTITUTION\.md/g) ?? []).length;
    console.log(`  ${C.green}✅ ${dst} updated${C.reset} ${C.dim}(${refCount} refs transformed)${C.reset}`);
    updated++;
  }

  console.log("");
  if (isDryRun) {
    console.log(`${C.cyan}Dry-run complete.${C.reset} Would update: ${updated} file(s)`);
  } else {
    console.log(`${C.green}Governance L1 sync complete.${C.reset} Updated: ${updated}, Already in sync: ${skipped}`);
    console.log(
      `${C.dim}Note: templates/common/agents/pm.md skipped — L1 version uses extends: frontmatter and must not be overwritten.${C.reset}`,
    );
  }
}

// ── --prune: remove L0-only orphans from L1 script directories ────────────────
/**
 * Walk a directory recursively and return all file paths (absolute).
 */
function walkAllFiles(dir: string): string[] {
  const results: string[] = [];
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkAllFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Prune L0-only scripts from L1 (templates/common/scripts/**).
 *
 * A file in the L1 scripts tree is removed when:
 *   1. Its basename/relative key maps to an L0-only layer in SCRIPTS.md, AND
 *   2. includeScriptInL1() returns false for that key.
 *
 * Operates on the four script domains: scripts, scripts-helpers, scripts-hooks, scripts-lib.
 */
function pruneL1Scripts(mapPath: string, isDryRun: boolean): void {
  console.log(`\n${C.cyan}=== --prune: removing L0-only orphans from L1 script directories ===${C.reset}`);
  if (isDryRun) console.log(`${C.dim}(dry-run mode — no files will be deleted)${C.reset}`);

  const raw = readFileSync(mapPath, "utf-8");
  const map: PropagationMap = JSON.parse(raw);
  const scriptLayers = parseScriptLayers(join(workspaceRoot, "scripts", "SCRIPTS.md"));

  const scriptDomains = ["scripts", "scripts-helpers", "scripts-hooks", "scripts-lib"];

  let pruned = 0;
  let kept = 0;

  for (const domainName of scriptDomains) {
    const domain = map.domains[domainName];
    if (!domain) continue;

    const targetDir = resolve(workspaceRoot, domain.target);
    if (!existsSync(targetDir)) continue;

    const allFiles = walkAllFiles(targetDir);

    for (const absPath of allFiles) {
      // Compute relative path from the target dir
      const relFromTarget = absPath
        .slice(targetDir.length)
        .replace(/^[\\/]/, "")
        .replace(/\\/g, "/");

      // Build the script key as used in SCRIPTS.md (same logic as collectDiffs)
      const domainSourceSegment = domain.source.replace(/^scripts\/?/, "");
      const scriptKey = domainSourceSegment ? `${domainSourceSegment}/${relFromTarget}` : relFromTarget;

      if (!includeScriptInL1(scriptKey, scriptLayers)) {
        if (isDryRun) {
          console.log(`  ${C.yellow}would remove${C.reset}  ${absPath}`);
        } else {
          rmSync(absPath, { force: true });
          console.log(`  ${C.red}removed${C.reset}  ${absPath}`);
        }
        pruned++;
      } else {
        kept++;
      }
    }
  }

  console.log("");
  if (isDryRun) {
    console.log(`${C.cyan}Prune dry-run complete.${C.reset} Would remove: ${pruned}, Would keep: ${kept}`);
  } else {
    console.log(`${C.green}Prune complete.${C.reset} Removed: ${pruned}, Kept: ${kept}`);
  }
}

// ── --marker-rewrite: Marker-based doc propagation engine ─────────────────────
/**
 * Detect line ending style of a file (CRLF vs LF)
 * Returns 'crlf' if file contains CRLF, 'lf' otherwise
 */
function detectLineEnding(filePath: string): "crlf" | "lf" {
  const content = readFileSync(filePath, "utf-8");
  // Check first 100 lines for CRLF
  const lines = content.split("\n").slice(0, 100);
  const crlfCount = lines.filter((line) => line.endsWith("\r")).length;
  return crlfCount > 0 ? "crlf" : "lf";
}

/**
 * Rewrite marker zones and intentional-duplicate markers with current source content
 * For every existing marker zone: replace zone content with current source slice
 * For every intentional-duplicate marker: replace section content AND refresh hash
 */
function runMarkerRewrite(mapPath: string, isDryRun: boolean): void {
  console.log(`\n${C.cyan}=== --marker-rewrite: Marker-based doc propagation ===${C.reset}`);
  if (isDryRun) console.log(`${C.dim}(dry-run mode — no files will be written)${C.reset}`);

  const map: PropagationMap = JSON.parse(readFileSync(mapPath, "utf-8"));

  // --domain validation: restrict the marker-inject loop to one domain, or fail
  // loudly on an unknown name (silently falling through to "all domains" hid typos).
  if (DOMAIN_FILTER !== null && !(DOMAIN_FILTER in map.domains)) {
    console.error(`${C.red}❌ Domain '${DOMAIN_FILTER}' not found in propagation-map.json.${C.reset}`);
    console.error(`${C.yellow}   Available domains: ${Object.keys(map.domains).join(", ")}${C.reset}`);
    process.exit(1);
  }

  let totalOverwritten = 0;
  let totalAppended = 0;
  let totalInSync = 0;
  let totalSkipped = 0;

  // Process marker-inject domains (COMMON-<DOMAIN>:START/END zones)
  const markerInjectDomains = Object.entries(map.domains)
    .filter(
      ([name, d]: [string, Domain]) =>
        d.mode === "marker-inject" && d.source_file && d.marker && (DOMAIN_FILTER === null || name === DOMAIN_FILTER),
    )
    .map(([_, d]: [string, Domain]) => ({
      sourceFile: d.source_file as string,
      targetFile: (d as any).target_file as string | undefined,
      marker: d.marker as string,
      variants: d.target_variants as string[],
      scrub: d.scrub_constitution_refs === true,
      appendOnMissing: d.append_on_missing === true,
      anchorMarker: (d as any).insert_after_marker as string | undefined,
    }));

  for (const {
    sourceFile,
    targetFile,
    marker,
    variants,
    scrub,
    appendOnMissing,
    anchorMarker,
  } of markerInjectDomains) {
    const sourcePath = join(workspaceRoot, sourceFile);
    if (!existsSync(sourcePath)) {
      console.log(`  ${C.yellow}⚠️  ${sourceFile} not found, skipping${C.reset}`);
      continue;
    }

    const sourceContent = readFileSync(sourcePath, "utf-8");
    const sourceSections = extractMarkerZones(sourceContent, marker);

    if (sourceSections.length === 0) {
      console.log(`  ${C.yellow}⚠️  No <!-- ${marker}:START/END --> markers found in ${sourceFile}, skipping${C.reset}`);
      continue;
    }

    console.log(`\n  ${C.cyan}${sourceFile}${C.reset} — ${sourceSections.length} marker zone(s)`);

    for (const variant of variants) {
      // Use target_file if specified, otherwise basename of source_file
      const targetFilename = targetFile ? targetFile.replace("{variant}", variant) : basename(sourceFile);
      const variantPath = join(workspaceRoot, "templates", variant, targetFilename);
      if (!existsSync(variantPath)) {
        console.log(`    ${C.yellow}⚠️  templates/${variant}/${basename(sourceFile)} not found, skipping${C.reset}`);
        totalSkipped++;
        continue;
      }

      // Domain opt-in scrub: propagated zones must not leak docs/constitution/
      // links into L1 — same transform the non-marker copy path applies
      // (L0-leakage is audited by audit.ts). Applied per-variant (not once per
      // domain) so target-aware scrub rules see each variant's own target path;
      // the transform is idempotent, so per-variant application is safe.
      const variantSections = scrub
        ? sourceSections.map((s) => ({ ...s, fullBlock: scrubConstitutionRefs(s.fullBlock, sourceFile, variantPath) }))
        : sourceSections;

      const lineEnding = detectLineEnding(variantPath);
      const variantLabel = `templates/${variant}/${targetFilename}`;
      let variantContent = readFileSync(variantPath, "utf-8");
      let fileOverwritten = false;

      // Only zones carrying THIS domain's marker belong to this pass — a target
      // file can host zones from several domains (templates/common/docs/context.md
      // carries both COMMON-CONSTITUTION and COMMON-CONTEXT), and cross-domain
      // zones would always report "no matching source section".
      const existingZones = findMarkerZones(variantPath).filter((z) => z.marker === marker);

      if (existingZones.length === 0 && !appendOnMissing) {
        // Truthful skip (v2.18.0, D4): the old message promised injection on
        // --apply, which never happened. Flag-off domains skip with remediation.
        console.log(
          `    ${C.dim}—  ${variantLabel}: no ${marker} zones present — append-on-missing not enabled for this domain; add the zone manually or set append_on_missing in propagation-map.json${C.reset}`,
        );
        totalSkipped++;
        continue;
      }

      if (existingZones.length > sourceSections.length) {
        console.log(
          `    ${C.yellow}⚠️  ${variantLabel}: ${existingZones.length} ${marker} zone(s) but only ${sourceSections.length} in source — extra zone(s) skipped${C.reset}`,
        );
      }

      // Rewrite each existing zone, bottom-up so a splice cannot shift the
      // recorded line numbers of zones still to be processed.
      for (let zi = existingZones.length - 1; zi >= 0; zi--) {
        const zone = existingZones[zi];
        // Pair by document order: k-th zone of this marker ↔ k-th source zone
        const matchingSection = variantSections[zi] ?? null;

        if (!matchingSection) {
          totalSkipped++;
          continue;
        }

        // Compare CRLF-normalized blocks — source and target may use different
        // line-ending styles without that counting as drift.
        const norm = (s: string) => s.replace(/\r\n/g, "\n");
        if (sha256(norm(matchingSection.fullBlock)) === sha256(norm(zone.fullBlock))) {
          console.log(
            `    ${C.dim}✓  ${variantLabel} zone "${marker}" (${zone.startLine}-${zone.endLine}): in sync${C.reset}`,
          );
          totalInSync++;
          continue;
        }

        // Zone has drifted - replace it
        const lines = variantContent.split("\n");
        const zoneLineCount = zone.endLine - zone.startLine + 1;

        // Replace the zone lines
        const newZoneLines = norm(matchingSection.fullBlock).split("\n");
        lines.splice(zone.startLine - 1, zoneLineCount, ...newZoneLines);

        variantContent = lines.join("\n");
        console.log(
          `    ${C.green}✓  Overwrote ${variantLabel} zone "${marker}" (${zone.startLine}-${zone.endLine}): ${newZoneLines.length - zoneLineCount > 0 ? "+" : ""}${newZoneLines.length - zoneLineCount} lines${C.reset}`,
        );
        fileOverwritten = true;
        totalOverwritten++;
      }

      // Append-on-missing (v2.18.0, T-20260924-006): fires only for domains
      // that opted in via `append_on_missing` and only when existing zones <
      // source sections (0 existing = bootstrap; k existing = unmatched tail).
      // Runs AFTER the rewrite loop so the zones' recorded line numbers stay
      // valid — the append shifts only lines BELOW the insertion point.
      if (appendOnMissing && existingZones.length < sourceSections.length) {
        const result = appendMissingZones(variantContent, existingZones, variantSections, marker, { anchorMarker });
        if (result.placement === "none" || result.appended === 0) {
          // Anchor declared but unresolvable → fail-safe skip (R5). No
          // end-of-file fallback — a wrong anchor name degrades to a skip.
          if (existingZones.length === 0) {
            console.log(
              `    ${C.yellow}⚠️  ${variantLabel}: no ${marker} zones present and anchor ${anchorMarker} not found — skipped (no placement derived)${C.reset}`,
            );
          } else {
            console.log(
              `    ${C.yellow}⚠️  ${variantLabel}: ${existingZones.length} existing ${marker} zone(s) but anchor ${anchorMarker} not found — skipped (no placement derived)${C.reset}`,
            );
          }
          totalSkipped++;
        } else if (result.appended > 0) {
          variantContent = result.content;
          fileOverwritten = true;
          totalAppended += result.appended;
          const where = result.placement === "after-anchor" ? `(after ${anchorMarker} zone)` : "(at end-of-file)";
          if (isDryRun) {
            console.log(
              `    ${C.cyan}[dry-run] would append ${result.appended} zone(s) to ${variantLabel} ${where}${C.reset}`,
            );
          } else {
            console.log(`    ${C.green}✅ appended ${result.appended} zone(s) to ${variantLabel} ${where}${C.reset}`);
          }
        }
      }

      // Write file if changed — normalize to LF first, then re-apply the
      // detected ending so CRLF files never end up with \r\r\n.
      if (fileOverwritten && !isDryRun) {
        const normalizedContent = variantContent
          .replace(/\r\n/g, "\n")
          .replace(/\n/g, lineEnding === "crlf" ? "\r\n" : "\n");

        writeFileSync(variantPath, normalizedContent, "utf-8");
        console.log(`    ${C.green}✅ ${variantLabel} updated${C.reset}`);
      } else if (fileOverwritten && isDryRun) {
        console.log(`    ${C.cyan}[dry-run] ${variantLabel} would be updated${C.reset}`);
      }
    }
  }

  // Process intentional-duplicate markers
  const markers = scanIntentionalDuplicateMarkers();
  console.log(`\n  ${C.cyan}Scanning ${markers.length} intentional-duplicate marker(s)...${C.reset}`);

  // Group markers by file: all stale-marker rewrites for one file are applied
  // in a single bottom-up splice pass (applyIntentionalDuplicateRewrites), so
  // a rewrite that changes line counts can never shift a later marker's
  // scan-time index. The previous per-marker flow re-read the file but spliced
  // at the scan-time index, corrupting later markers in the same file.
  const markersByFile = new Map<string, IntentionalDuplicateMarker[]>();
  for (const marker of markers) {
    const group = markersByFile.get(marker.file);
    if (group) {
      group.push(marker);
    } else {
      markersByFile.set(marker.file, [marker]);
    }
  }

  for (const [markerFile, fileMarkers] of markersByFile) {
    // Pass 1 — per-marker source resolution, hash check, and accounting,
    // identical to the previous flow. Stale markers accumulate as pre-computed
    // rewrites; in-sync and skipped markers never produce one. Dry-run logs
    // per marker and writes nothing.
    const rewrites: Array<{
      marker: IntentionalDuplicateMarker;
      lineIndex: number;
      newSectionLines: string[];
      newHash: string;
    }> = [];

    for (const marker of fileMarkers) {
      if (!marker.source || !marker.hash) {
        console.log(`    ${C.yellow}⚠️  Marker at ${marker.file}:${marker.line} lacks source/hash, skipping${C.reset}`);
        totalSkipped++;
        continue;
      }

      // Resolve source file
      const resolvedSource = marker.source.startsWith("docs/") ? join(workspaceRoot, marker.source) : marker.source;

      if (!existsSync(resolvedSource)) {
        console.log(
          `    ${C.yellow}⚠️  Marker at ${marker.file}:${marker.line}: source missing: ${marker.source}${C.reset}`,
        );
        totalSkipped++;
        continue;
      }

      // Compute current hash
      const currentHash = computeSectionHash(resolvedSource);
      if (!currentHash) {
        console.log(
          `    ${C.yellow}⚠️  Marker at ${marker.file}:${marker.line}: failed to compute hash for ${marker.source}${C.reset}`,
        );
        totalSkipped++;
        continue;
      }

      // Check if marker is stale
      if (currentHash === marker.hash) {
        console.log(`    ${C.dim}✓  Marker at ${marker.file}:${marker.line} (§${marker.section}): in sync${C.reset}`);
        totalInSync++;
        continue;
      }

      // Extract current section content
      const sectionContent = extractSectionContent(resolvedSource);
      if (!sectionContent) {
        console.log(
          `    ${C.yellow}⚠️  Marker at ${marker.file}:${marker.line}: failed to extract section from ${marker.source}${C.reset}`,
        );
        totalSkipped++;
        continue;
      }

      if (isDryRun) {
        console.log(
          `    ${C.cyan}[dry-run] Would overwrite marker at ${marker.file}:${marker.line} (§${marker.section}): hash ${marker.hash} → ${currentHash}${C.reset}`,
        );
        totalOverwritten++;
        continue;
      }

      rewrites.push({
        marker,
        lineIndex: marker.line - 1, // 0-indexed
        newSectionLines: sectionContent.split("\n"),
        newHash: currentHash,
      });
    }

    // Pass 2 — apply this file's rewrites in one bottom-up splice, write once.
    if (rewrites.length > 0) {
      let content = readFileSync(markerFile, "utf-8");
      const originalLines = content.split("\n");
      const newLines = applyIntentionalDuplicateRewrites(originalLines, rewrites);

      // Write back — normalize to LF first, then re-apply the detected ending
      // so CRLF files never end up with \r\r\n
      content = newLines.join("\n");
      const lineEnding = detectLineEnding(markerFile);
      const normalizedContent =
        lineEnding === "crlf" ? content.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n") : content.replace(/\r\n/g, "\n");

      writeFileSync(markerFile, normalizedContent, "utf-8");

      for (const r of rewrites) {
        // Log against the ORIGINAL region extent (next marker line - 1 or EOF,
        // in scan-time coordinates) so the ±N line delta matches the previous
        // per-marker log exactly.
        const sectionStart = r.lineIndex + 1;
        let sectionEnd = sectionStart;
        for (let i = sectionStart; i < originalLines.length; i++) {
          if (originalLines[i].match(/<!--\s*intentional-duplicate:/)) break;
          sectionEnd = i;
        }
        const delta = r.newSectionLines.length - (sectionEnd - sectionStart + 1);
        console.log(
          `    ${C.green}✓  Overwrote marker at ${r.marker.file}:${r.marker.line} (§${r.marker.section}): ${delta > 0 ? "+" : ""}${delta} lines, hash ${r.marker.hash} → ${r.newHash}${C.reset}`,
        );
        totalOverwritten++;
      }
    }
  }

  console.log(
    `\n${C.green}Marker rewrite complete.${C.reset} ${isDryRun ? "Would overwrite" : "Overwritten"}: ${totalOverwritten}, ${isDryRun ? "Would append" : "Appended"}: ${totalAppended}, In sync: ${totalInSync}, Skipped: ${totalSkipped}`,
  );
}

// ── Main dispatch ──────────────────────────────────────────────────────────────
if (import.meta.main) {
  const MAP_PATH = join("scripts", "propagation-map.json");

  if (!existsSync(MAP_PATH)) {
    console.error(`${C.red}Error: propagation-map.json not found at ${MAP_PATH}${C.reset}`);
    process.exit(1);
  }

  // Encoding gate — on every --apply mode except dry-run and --check-drift. Governance
  // and docs modes were exempt until the 2026-09-21 review (M-14) flagged the gap: those
  // modes write the Korean-heavy governance docs, exactly the CP949-corruption risk class.
  // Only scan git-tracked files — skip untracked local directories
  if (APPLY && !SKIP_ENCODING && !CHECK_DRIFT) {
    const gitLsResult = execFileSync("git", ["ls-files", "--cached"], { encoding: "utf-8" });
    const trackedFiles = new Set(gitLsResult.trim().split("\n").filter(Boolean));
    const scanDirs = [".", join("templates")];
    const allViolations: EncodingViolation[] = [];
    for (const scanDir of scanDirs) {
      if (existsSync(scanDir)) {
        for (const file of walkFilesForEncoding(scanDir)) {
          if (!trackedFiles.has(file.replace(/\\/g, "/"))) continue; // skip untracked
          allViolations.push(...checkFileEncoding(file));
        }
      }
    }
    if (allViolations.length > 0) {
      console.error(
        `${C.red}❌ Encoding corruption — ${allViolations.length} violation(s). Fix before publishing.${C.reset}`,
      );
      for (const v of allViolations) {
        console.log(`   ${v.file}  [${v.count}×] ${v.pattern}`);
      }
      process.exit(1);
    }
  }

  if (CHECK_DRIFT) {
    runCheckDrift(MAP_PATH);
  } else if (MARKER_REWRITE) {
    runMarkerRewrite(MAP_PATH, DRY_RUN);
  } else {
    runL0L1Sync(MAP_PATH);
    // Side-commands: can combine with --apply or --dry-run
    if (GOVERNANCE_L1) publishGovernanceL1(DRY_RUN);
    if (DOCS) publishDocs(DRY_RUN, MAP_PATH);
    if (PRUNE) pruneL1Scripts(MAP_PATH, DRY_RUN);
  }

  // ── runCheckDrift: independent L1→L2 drift report ─────────────────────────────
  /**
   * T-20260912-028: drift classification is semantic, not whole-domain.
   * gemini-settings pairs run through classifySettingsDrift() against the
   * platform-settings contract (docs/templates/common-contract.json): a byte
   * difference is a tolerated intentional overlay only when the contract's
   * shared keys are present and deep-equal on both sides and no claude-only key
   * leaked into a .gemini file. Parse failures, a missing/empty shared-key
   * contract, and any non-gemini-settings domain drift are unexpected
   * (fail-closed). One classification pass feeds BOTH the human and JSON
   * renderers; exit codes are identical in both modes:
   * 0 = clean, 1 = tolerated-only, 2 = unexpected.
   */
  function runCheckDrift(mapPath: string): void {
    // Ineligible-domain early UX: if the user filtered to a non-drift-eligible
    // domain, explain instead of returning silently with 0 results (human mode)
    // or an empty result set (JSON mode).
    if (DOMAIN_FILTER) {
      const map: PropagationMap = JSON.parse(readFileSync(mapPath, "utf-8"));
      const filteredDomain = map.domains[DOMAIN_FILTER];
      if (filteredDomain && !isL2DriftEligible(filteredDomain)) {
        if (JSON_OUTPUT) {
          console.log(
            JSON.stringify(
              {
                results: [],
                summary: { total: 0, inSync: 0, toleratedDrift: 0, unexpectedDrift: 0 },
                note: `Domain "${DOMAIN_FILTER}" is not eligible for L2 drift checking (Fork Model — ADR-0031); L2 variants receive this content through scaffolding/promotion, not ongoing sync.`,
              },
              null,
              2,
            ),
          );
          process.exit(0);
        }
        console.log(`${C.cyan}=== --check-drift: L1 vs L2 drift report (read-only) ===${C.reset}`);
        console.log(`${C.dim}Domain filter: ${DOMAIN_FILTER}${C.reset}`);
        console.log(
          `${C.dim}ℹ️  Domain "${DOMAIN_FILTER}" is not eligible for L2 drift checking (Fork Model — ADR-0031).${C.reset}`,
        );
        console.log(
          `${C.dim}    L2 variants receive this content through scaffolding/promotion, not ongoing sync.${C.reset}`,
        );
        console.log(`\nTotal checked: 0, Out of sync: 0`);
        return; // exit 0 — not an error, just not applicable
      }
    }

    const drifts = collectDiffsL1L2(mapPath);
    const outOfSync = drifts.filter((d) => d.status !== "in-sync");

    // One classification pass (T-20260912-028): human and JSON are two views over
    // this array. The contract SSOT is read by the caller, not the classifier.
    let contract: PlatformSettingsContract | null = null;
    const contractPath = join(workspaceRoot, "docs", "templates", "common-contract.json");
    if (existsSync(contractPath)) {
      try {
        contract = JSON.parse(readFileSync(contractPath, "utf-8")) as PlatformSettingsContract;
      } catch {
        contract = null; // fail-closed: the classifier treats null as unexpected
      }
    }
    const readRaw = (p: string): string => {
      try {
        return readFileSync(p, "utf-8");
      } catch {
        return ""; // unreadable/missing side → JSON.parse fails → parseError (fail-closed)
      }
    };

    const classified: ClassifiedDiff[] = drifts.map((d): ClassifiedDiff => {
      if (d.status === "in-sync") return d;
      if (d.domain.split(" ")[0] !== "gemini-settings") {
        // No classifier for this domain — identical to the old non-gemini
        // fallback: fail-closed unexpected.
        return {
          ...d,
          classification: "unexpected",
          detail: {
            mismatchedSharedKeys: [],
            leakedClaudeOnlyKeys: [],
            parseError: null,
            variantOwnedKeys: [],
            reasons: [`Drift in domain '${d.domain.split(" ")[0]}' has no semantic classifier (fail-closed)`],
          },
        };
      }
      const result = classifySettingsDrift(readRaw(d.sourcePath), readRaw(d.targetPath), contract);
      return { ...d, classification: result.classification, detail: result };
    });

    const toleratedCount = classified.filter((c) => c.classification === "tolerated").length;
    const unexpectedCount = classified.filter((c) => c.classification === "unexpected").length;

    if (JSON_OUTPUT) {
      // Machine-readable mode (T-20260912-016, extended additively by
      // T-20260912-028): stable contract for CI. exit 0 = clean,
      // 1 = only tolerated drift, 2 = unexpected drift. Drifted entries gain
      // classification/detail; in-sync entries and the summary keys are unchanged.
      console.log(
        JSON.stringify(
          {
            results: classified.map((d) => {
              if (d.status === "in-sync" || !d.classification || !d.detail) {
                return { domain: d.domain, file: d.relativePath, status: d.status };
              }
              return {
                domain: d.domain,
                file: d.relativePath,
                status: d.status,
                classification: d.classification,
                detail: {
                  mismatchedSharedKeys: d.detail.mismatchedSharedKeys,
                  leakedClaudeOnlyKeys: d.detail.leakedClaudeOnlyKeys,
                  parseError: d.detail.parseError,
                  variantOwnedKeys: d.detail.variantOwnedKeys,
                  reasons: d.detail.reasons,
                },
              };
            }),
            summary: {
              total: drifts.length,
              inSync: drifts.length - outOfSync.length,
              toleratedDrift: toleratedCount,
              unexpectedDrift: unexpectedCount,
            },
          },
          null,
          2,
        ),
      );
      process.exit(unexpectedCount > 0 ? 2 : toleratedCount > 0 ? 1 : 0);
    }

    console.log(`${C.cyan}=== --check-drift: L1 vs L2 drift report (read-only) ===${C.reset}`);
    if (DOMAIN_FILTER) console.log(`${C.dim}Domain filter: ${DOMAIN_FILTER}${C.reset}`);
    printTable(drifts);

    // Per drifted pair: distinguish intentional overlays from semantic drift
    // (parity with the JSON mode's classification field).
    for (const d of classified) {
      if (d.status === "in-sync" || !d.classification || !d.detail) continue;
      if (d.classification === "tolerated") {
        const owned =
          d.detail.variantOwnedKeys.length > 0
            ? `variant-owned keys differ: ${d.detail.variantOwnedKeys.join(", ")}`
            : "variant-owned/nested keys differ";
        console.log(`${C.yellow}⚠️  ${d.domain}: intentional overlay — shared keys verified; ${owned}${C.reset}`);
      } else {
        const problems = d.detail.reasons.length > 0 ? d.detail.reasons.join("; ") : "semantic drift detected";
        console.log(`${C.red}✖  ${d.domain}: semantic drift — ${problems}${C.reset}`);
      }
    }

    console.log(
      `\nTotal checked: ${drifts.length}, In sync: ${drifts.length - outOfSync.length}, Tolerated overlay: ${toleratedCount}, Unexpected: ${unexpectedCount}`,
    );
    if (unexpectedCount > 0) {
      console.log(
        `\nℹ️  Unexpected drift: a shared key or the platform-settings contract is violated. Align L1/L2 before synchronizing.`,
      );
      process.exitCode = 2;
    } else if (toleratedCount > 0) {
      console.log(
        `\nℹ️  Tolerated drift only: every drifted pair verified as an intentional overlay (shared keys intact). Review whether this change is intentional before synchronizing.`,
      );
      process.exitCode = 1;
    }
  }

  // ── runL0L1Sync: L0→L1 dry-run or apply ──────────────────────────────────────
  function runL0L1Sync(mapPath: string): void {
    console.log(`${C.cyan}=== propagate-to-templates.ts — L0→L1 sync ===${C.reset}`);
    if (DOMAIN_FILTER) console.log(`${C.dim}Domain filter: ${DOMAIN_FILTER}${C.reset}`);
    console.log(`${C.dim}Mode: ${APPLY ? "apply" : "dry-run"}${FORCE ? " (--force)" : ""}${C.reset}`);

    const diffs = collectDiffs(mapPath);
    printTable(diffs);

    const outOfSync = diffs.filter((d) => d.status !== "in-sync");
    const inSync = diffs.filter((d) => d.status === "in-sync");

    console.log(`Total files checked : ${diffs.length}`);
    console.log(`${C.green}In sync             : ${inSync.length}${C.reset}`);
    console.log(`${outOfSync.length > 0 ? C.yellow : C.green}Out of sync         : ${outOfSync.length}${C.reset}`);

    if (APPLY) {
      // Check if any in-sync files need CONSTITUTION scrubbing.
      const needsScrubInSync = inSync.filter((d) => {
        if (!d.targetPath.includes("templates" + sep)) return false;
        try {
          return readFileSync(d.sourcePath, "utf-8").includes("CONSTITUTION.md");
        } catch {
          return false;
        }
      });
      if (outOfSync.length === 0 && needsScrubInSync.length === 0 && !FORCE) {
        console.log(`\n${C.green}Nothing to apply — all files in sync.${C.reset}`);
      } else {
        const toApply = FORCE ? diffs : outOfSync;
        const total = toApply.length + needsScrubInSync.length;
        console.log(`\n${C.cyan}Applying ${total} file(s)...${C.reset}`);
        const copied = applyDiffs(diffs);
        console.log(`\n${C.green}Done. ${copied} file(s) copied.${C.reset}`);
      }
    } else {
      // dry-run mode
      if (outOfSync.length > 0) {
        console.log(`\n${C.yellow}Run with --apply to sync these files.${C.reset}`);
        process.exitCode = 1;
      } else {
        console.log(`\n${C.green}All files in sync.${C.reset}`);
      }
    }
  }
} // end import.meta.main
