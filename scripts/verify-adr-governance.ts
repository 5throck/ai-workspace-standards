#!/usr/bin/env bun
/**
 * verify-adr-governance.ts
 * @version 1.8.0
 * @last_updated 2026-12-07
 *
 * Verifies the ADR→governance linkage mechanism (upward reflection gap detection),
 * ADR ID uniqueness, intentional-duplicate marker hash drift detection,
 * amendment-reference resolution (T-20260917-002), and ADR status consistency
 * (T-20261207-006).
 *
 * Phase 0 (ID Uniqueness): Derives the 4-digit ADR number from each docs/adr/*.md
 * filename (^NNNN-) and hard-fails when two files share the same number — a duplicate
 * silently breaks every ADR-NNNN citation pointing at the pair. Fails in BOTH modes.
 *
 * Phase 1 (ADR Linkage): Detects Accepted ADRs that landed without any pointer from the governance docs.
 * Governance corpus: CONSTITUTION.md, docs/constitution/ (recursive), docs/governance/ (recursive)
 * ADR corpus: docs/adr/*.md (top level only — skips retired/ and templates/ subdirectories)
 *
 * Phase 2 (Marker Hash Drift): Detects intentional-duplicate markers whose source files have changed.
 * Scans templates/ for markers and validates sha256 hashes against their constitution sources.
 *
 * Phase 3 (Amendment-Reference Resolution, T-20260917-002): Detects governance-corpus
 * citations of the form "ADR-NNNN Amendment K" that resolve to no amendment recorded
 * in ADR-NNNN's own text (ranges must resolve at every number they span). Lines citing
 * two or more distinct ADR numbers are skipped — the documented fix convention for an
 * amendment recorded outside its own ADR cites the recording ADR on the same line
 * (project-review finding #8 class).
 *
 * Phase 4 (Status Consistency, T-20261207-006): validates the ADR frontmatter/body
 * status against an explicit vocabulary, never lets a missing status/date be silent,
 * requires a Superseded ADR to name a resolvable successor (following supersession
 * chains), allows partial supersession (Accepted + "Partially Superseded" with a
 * named or reverse-referenced successor), and reports a Proposed ADR whose referenced
 * design doc is registered as implemented. WARN by default, strict-blocking under
 * --strict. Legacy pre-cutoff ADRs missing metadata (0001/0036/0041/0042/0066) stay
 * WARN in both modes: their metadata backfill is a content sweep, not a gate fix, and
 * the existing CUTOFF_DATE grandfathering already exempts them from linkage checks.
 *
 * Rules:
 * - Only ADRs ON OR AFTER CUTOFF_DATE (2026-08-23) are checked for linkage
 * - Earlier ADRs are grandfathered silently for linkage (avoids ~50-file backfill noise)
 * - "Linked" means the ADR number or filename appears in any governance doc
 * - Accepted/active ADRs must be referenced from governance docs
 * - Marker hashes must match their section source (section-sliced sha256-8; WARN on drift in default mode, blocking in strict)
 * - Default mode: WARN-only (always exits 0 on findings; exits 1 only on operational failure)
 * - Strict mode (--strict): exits 1 on ADR-linkage, marker-drift, amendment-reference,
 *   or new strict-blocking status findings
 *
 * Usage: bun scripts/verify-adr-governance.ts [--update-marker-hashes] [--strict] [--root <dir>]
 *
 * Flags:
 * - --update-marker-hashes: Rewrite/insert source+hash fields in all markers (seeding mode)
 * - --strict: Exit 1 on linkage, marker-drift, amendment-reference, or status findings
 *   (blocking gate for dev-sync step 3.97; Stage 2b)
 * - --root <dir>: Resolve docs/adr and docs/specs under <dir> (fixture tests; defaults
 *   to the repository containing this script)
 *
 * Exit codes:
 * - 0: Check completed (default: findings are WARN-only; strict: no findings)
 * - 1: Operational failure (e.g., docs/adr missing), duplicate ADR numbers (any mode),
 *      OR strict mode with findings
 */

import { readFileSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import {
  parseSectionNumber,
  parseMarkerFields,
  resolveConstitutionSource,
  computeSectionHash,
  scanIntentionalDuplicateMarkers,
  type IntentionalDuplicateMarker,
} from "./helpers/markers.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** --root <dir> overrides the repository root (fixture tests). */
function resolveRoot(): string {
  const idx = process.argv.indexOf("--root");
  if (idx !== -1 && idx + 1 < process.argv.length) return resolve(process.argv[idx + 1] as string);
  if (process.env.ADR_GOVERNANCE_ROOT) return resolve(process.env.ADR_GOVERNANCE_ROOT);
  return resolve(__dirname, "..");
}

const ROOT = resolve(__dirname, "..");

/** Fixture content root: docs/adr, docs/specs and the governance corpus resolve
 * here (--root / ADR_GOVERNANCE_ROOT). Marker scanning stays anchored at the
 * real repository so --root runs are not drowned in marker-drift noise. */
const CONTENT_ROOT = resolveRoot();

// Constants
const CUTOFF_DATE = "2026-08-23";
const ADR_DIR = join(CONTENT_ROOT, "docs", "adr");
const CONSTITUTION_MD = join(CONTENT_ROOT, "CONSTITUTION.md");
const CONSTITUTION_DIR = join(CONTENT_ROOT, "docs", "constitution");
const GOVERNANCE_DIR = join(CONTENT_ROOT, "docs", "governance");
const TEMPLATES_DIR = join(ROOT, "templates");

// CLI flags
const UPDATE_MARKER_HASHES = process.argv.includes("--update-marker-hashes");
const STRICT = process.argv.includes("--strict");

/**
 * Represents a parsed ADR file
 */
export interface ADR {
  number: string;
  slug: string;
  file: string;
  status: string | null;
  date: string | null;
}

/**
 * Classification of ADR status (Phase 1 linkage eligibility).
 */
enum ADRStatus {
  Accepted = "accepted",
  Proposed = "proposed",
  Superseded = "superseded",
  Draft = "draft",
  Implemented = "implemented",
  Deprecated = "deprecated",
  Rejected = "rejected",
  Unparseable = "unparseable",
}

/** T-20261207-006: the explicit ADR status vocabulary Phase 4 validates against.
 * `active` is the legacy synonym for `accepted` (ADR-0039/0047/0057-era corpus). */
export const ADR_STATUS_VOCABULARY = [
  "accepted",
  "active",
  "proposed",
  "superseded",
  "draft",
  "implemented",
  "deprecated",
  "rejected",
] as const;

/**
 * Check marker hash drift
 */
function checkMarkerDrift(markers: IntentionalDuplicateMarker[]): number {
  console.log("🔍 Checking intentional-duplicate marker drift...\n");

  let okCount = 0;
  let totalMarkers = markers.length;
  let findings = 0;

  for (const marker of markers) {
    // Check if marker has source/hash fields
    if (!marker.source || !marker.hash) {
      console.log(
        `[WARN] marker at ${marker.file}:${marker.line} lacks source/hash fields (seed with: bun scripts/verify-adr-governance.ts --update-marker-hashes)`,
      );
      findings++;
      continue;
    }

    // Resolve source file
    const resolvedSource = marker.source.startsWith("docs/") ? join(ROOT, marker.source) : marker.source;

    if (!existsSync(resolvedSource)) {
      console.log(`[WARN] marker at ${marker.file}:${marker.line} references missing source: ${marker.source}`);
      findings++;
      continue;
    }

    // Compute current hash
    const currentHash = computeSectionHash(resolvedSource);

    if (!currentHash) {
      console.log(
        `[WARN] marker at ${marker.file}:${marker.line} - failed to compute hash for source: ${marker.source}`,
      );
      findings++;
      continue;
    }

    // Check for drift
    if (currentHash !== marker.hash) {
      console.log(
        `[WARN] intentional-duplicate marker at ${marker.file}:${marker.line} is stale: source ${marker.source} changed since hash ${marker.hash} was recorded (expected ${currentHash}) — review the duplicated section and re-seed with --update-marker-hashes after updating it`,
      );
      findings++;
      continue;
    }

    okCount++;
  }

  console.log(`\nintentional-duplicate markers: ${okCount}/${totalMarkers} in sync\n`);

  // Strict-mode note: marker-drift findings block in strict mode (Stage 2b)
  if (STRICT && findings > 0) {
    console.log(`⛔ Strict mode: ${findings} marker-drift finding(s) — blocking (Stage 2b; see docs/adr/0059)`);
  }

  return findings;
}

/**
 * Update marker hashes (seeding mode)
 */
function updateMarkerHashes(markers: IntentionalDuplicateMarker[]): void {
  console.log("🔄 Updating intentional-duplicate marker hashes...\n");

  let touchedCount = 0;

  for (const marker of markers) {
    // Resolve source file from section number
    const resolvedSource = resolveConstitutionSource(marker.section);

    if (!resolvedSource) {
      console.log(`[WARN] marker at ${marker.file}:${marker.line} - cannot resolve source for §${marker.section}`);
      continue;
    }

    // Compute current hash
    const currentHash = computeSectionHash(resolvedSource);

    if (!currentHash) {
      console.log(
        `[WARN] marker at ${marker.file}:${marker.line} - failed to compute hash for source: ${resolvedSource}`,
      );
      continue;
    }

    // Read file content
    let content = readFileSync(marker.file, "utf-8");
    const lines = content.split("\n");
    const lineIndex = marker.line - 1; // Convert to 0-indexed

    // Extract the marker prefix (everything before " -->")
    const line = lines[lineIndex];
    const markerPrefixMatch = line.match(/^(<!--\s*intentional-duplicate:\s*[^;>\n]*;?\s*)/);

    if (!markerPrefixMatch) {
      console.log(`[WARN] marker at ${marker.file}:${marker.line} - unexpected format, cannot update`);
      continue;
    }

    // Build new marker with source and hash
    // Convert absolute path to relative (handle both Unix and Windows paths)
    let relativeSource = resolvedSource.replace(ROOT, "").replace(/^[\/\\]+/, "");
    // Normalize forward slashes
    relativeSource = relativeSource.replace(/\\/g, "/");
    const newMarker = `${markerPrefixMatch[1]}source: ${relativeSource}; hash: ${currentHash} -->`;

    // Update the line
    lines[lineIndex] = newMarker;
    content = lines.join("\n");

    // Write back
    writeFileSync(marker.file, content, "utf-8");
    console.log(`✓ Updated: ${marker.file} (§${marker.section} → ${relativeSource}, hash: ${currentHash})`);
    touchedCount++;
  }

  console.log(`\n✅ Updated ${touchedCount} marker(s)\n`);
}

/**
 * Read governance corpus files
 */
function readGovernanceCorpus(): string[] {
  const files: string[] = [];

  // CONSTITUTION.md (workspace root)
  if (existsSync(CONSTITUTION_MD)) {
    files.push(CONSTITUTION_MD);
  }

  // docs/constitution/**/*.md
  if (existsSync(CONSTITUTION_DIR)) {
    const constitutionFiles = readdirSync(CONSTITUTION_DIR, { recursive: true, withFileTypes: true })
      .filter((dirent) => dirent.isFile() && dirent.name.endsWith(".md"))
      .map((dirent) => join(dirent.parentPath, dirent.name));
    files.push(...constitutionFiles);
  }

  // docs/governance/**/*.md
  if (existsSync(GOVERNANCE_DIR)) {
    const governanceFiles = readdirSync(GOVERNANCE_DIR, { recursive: true, withFileTypes: true })
      .filter((dirent) => dirent.isFile() && dirent.name.endsWith(".md"))
      .map((dirent) => join(dirent.parentPath, dirent.name));
    files.push(...governanceFiles);
  }

  return files;
}

/**
 * Parse ADR number from filename
 * Expects: NNNN-slug.md where NNNN is 4-digit number
 */
function parseADRNumber(filename: string): string | null {
  const match = filename.match(/^(\d{4})-/);
  return match ? match[1] : null;
}

/**
 * Extract status from ADR file
 * Priority: YAML frontmatter > body line "**Status:**:"
 */
export function extractADRStatus(content: string): string | null {
  const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
  if (frontmatterMatch) {
    const frontmatter = frontmatterMatch[1];
    const statusMatch = frontmatter.match(/^status:\s*(.+)$/m);
    if (statusMatch) {
      return statusMatch[1].trim().replace(/^["']|["']$/g, "");
    }
  }

  // Fallback to body line
  const bodyStatusMatch = content.match(/^\*\*Status\*\*:\s*(.+)$/m);
  if (bodyStatusMatch) {
    return bodyStatusMatch[1].trim().replace(/^["']|["']$/g, "");
  }

  return null;
}

/**
 * Extract date from ADR file
 * Priority: YAML frontmatter > body line "**Date**:"
 */
export function extractADRDate(content: string): string | null {
  const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
  if (frontmatterMatch) {
    const frontmatter = frontmatterMatch[1];
    const dateMatch = frontmatter.match(/^date:\s*(\d{4}-\d{2}-\d{2})$/m);
    if (dateMatch) {
      return dateMatch[1];
    }
  }

  // Fallback to body line
  const bodyDateMatch = content.match(/^\*\*Date\*\*:\s*(\d{4}-\d{2}-\d{2})$/m);
  if (bodyDateMatch) {
    return bodyDateMatch[1];
  }

  return null;
}

/**
 * Normalize an ADR status value: strip quotes, split the leading word from any
 * parenthetical qualifier (e.g. "Accepted (Partially Superseded)" →
 * { base: "accepted", qualifier: "(Partially Superseded)" }).
 */
export function normalizeADRStatus(status: string | null): { base: string | null; qualifier: string | null } {
  if (!status) return { base: null, qualifier: null };
  const cleaned = status
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
  if (!cleaned) return { base: null, qualifier: null };
  const parenIdx = cleaned.indexOf("(");
  const head = (parenIdx === -1 ? cleaned : cleaned.slice(0, parenIdx)).trim();
  const qualifier = parenIdx === -1 ? null : cleaned.slice(parenIdx);
  const word = head.match(/^[A-Za-z]+/);
  return { base: word ? (word[0] as string).toLowerCase() : null, qualifier };
}

/**
 * Classify ADR status
 */
function classifyStatus(status: string | null): ADRStatus {
  const { base } = normalizeADRStatus(status);
  if (!base) return ADRStatus.Unparseable;
  if (base === "accepted" || base === "active") return ADRStatus.Accepted;
  if (base === "proposed") return ADRStatus.Proposed;
  if (base === "superseded") return ADRStatus.Superseded;
  if (base === "draft") return ADRStatus.Draft;
  if (base === "implemented") return ADRStatus.Implemented;
  if (base === "deprecated") return ADRStatus.Deprecated;
  if (base === "rejected") return ADRStatus.Rejected;
  return ADRStatus.Unparseable;
}

/**
 * Check if ADR is linked in governance corpus
 * "Linked" = ADR-NNNN pattern OR literal filename
 */
function isADRLinkedInGovernance(adr: ADR, governanceFiles: string[]): boolean {
  // Pattern 1: ADR-0058 or ADR-58
  const numberPattern = new RegExp(`ADR-?0*${adr.number}\\b`, "i");

  // Pattern 2: Literal basename without extension
  const basenamePattern = new RegExp(adr.file.replace(/\.md$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

  for (const file of governanceFiles) {
    const content = readFileSync(file, "utf-8");
    if (numberPattern.test(content) || basenamePattern.test(content)) {
      return true;
    }
  }

  return false;
}

/**
 * Scan ADR directory and parse all ADR files
 */
function scanADRFiles(): ADR[] {
  if (!existsSync(ADR_DIR)) {
    console.error(`[ERROR] ADR directory not found: ${ADR_DIR}`);
    process.exit(1);
  }

  const entries = readdirSync(ADR_DIR);
  const adrs: ADR[] = [];

  for (const entry of entries) {
    // Skip if not a .md file
    if (!entry.endsWith(".md")) {
      continue;
    }

    const number = parseADRNumber(entry);
    if (!number) {
      // Not an ADR file (e.g., README.md)
      continue;
    }

    const filePath = join(ADR_DIR, entry);
    // Skip if not a regular file (e.g., subdirectory)
    if (!existsSync(filePath)) {
      continue;
    }

    const content = readFileSync(filePath, "utf-8");
    const status = extractADRStatus(content);
    const date = extractADRDate(content);

    adrs.push({
      number,
      slug: entry.replace(/^\d{4}-/, "").replace(/\.md$/, ""),
      file: entry,
      status,
      date,
    });
  }

  return adrs;
}

/**
 * Check ADR ID uniqueness (Phase 0)
 * Derives the 4-digit number from each docs/adr/*.md filename (^NNNN-) and reports
 * every number claimed by more than one file. Returns the number of colliding IDs.
 * Collisions are integrity errors: they fail in BOTH default and strict mode.
 */
function checkADRIdUniqueness(adrs: ADR[]): number {
  console.log("🔍 Checking ADR ID uniqueness...\n");

  const byNumber = new Map<string, ADR[]>();
  for (const adr of adrs) {
    const group = byNumber.get(adr.number) ?? [];
    group.push(adr);
    byNumber.set(adr.number, group);
  }

  let findings = 0;
  for (const [number, group] of byNumber) {
    if (group.length < 2) {
      continue;
    }
    findings++;
    console.log(`[ERROR] ADR number collision: ${group.length} files claim ADR-${number}:`);
    for (const adr of group) {
      console.log(`        - docs/adr/${adr.file} (status: ${adr.status ?? "unknown"})`);
    }
  }

  if (findings === 0) {
    console.log(`✅ ADR IDs are unique across ${adrs.length} file(s).\n`);
  } else {
    console.log(
      `\n⛔ ${findings} duplicate ADR number(s) found — renumber the later ADR of each pair and repoint all citations by meaning (blocking in every mode)`,
    );
  }

  return findings;
}

/**
 * Main check function
 */
/**
 * Phase 3 (Amendment-Reference Resolution, T-20260917-002): scans the governance
 * corpus for "ADR-NNNN Amendment K" citations and verifies each resolves against
 * the cited ADR's own text. A reference resolves when the ADR carries an
 * "Amendment K" mention of its own (recorded locally — e.g. ADR-0073's
 * "## Amendment 1 (2026-09-11)" heading or ADR-0060's "(Amendment N)" heading
 * suffixes); a range ("Amendments 1–9", en/em-dash or hyphen) must resolve at
 * every number it spans. Lines citing two or more distinct ADR numbers are
 * skipped — the amendment↔ADR association is ambiguous there, and the
 * documented fix convention for an amendment recorded outside its own ADR is to
 * cite the recording ADR on the same line (CONSTITUTION.md's "ADR-0073
 * Amendment 2 (recorded in [ADR-0074](...), Decision ¶2)" pattern, the fix for
 * project-review finding #8), which this skip honors. ADR-internal
 * cross-citations (docs/adr/*.md citing each other) are outside the scanned
 * corpus. Captured ordinals > 100 are treated as dates, not amendment numbers.
 * Returns the finding count. Default mode: WARN-only; strict mode: blocking.
 */
function checkAmendmentReferences(governanceFiles: string[], adrs: ADR[]): number {
  console.log("🔍 Checking ADR amendment-reference resolution...\n");

  const textByNumber = new Map<string, string>();
  for (const adr of adrs) {
    // ADR.file is the bare entry name (scanADRFiles) — resolve against ADR_DIR.
    textByNumber.set(adr.number, readFileSync(join(ADR_DIR, adr.file), "utf-8").replace(/\r\n/g, "\n"));
  }

  const AMEND_RE = /Amendments?\s+(\d+)(?:\s*[–—-]\s*(\d+))?/g;
  const ADR_NUM_RE = /ADR-(\d{4})/g;

  let findings = 0;
  for (const file of governanceFiles) {
    const lines = readFileSync(file, "utf-8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const amendMatches = [...line.matchAll(AMEND_RE)];
      if (amendMatches.length === 0) continue;
      const adrNumbers = new Set([...line.matchAll(ADR_NUM_RE)].map((m) => m[1]));
      if (adrNumbers.size !== 1) continue; // ambiguous association — skipped by design
      const adrNumber = [...adrNumbers][0] as string;
      const target = textByNumber.get(adrNumber);
      if (target === undefined) {
        console.log(
          `[WARN] ${file}:${i + 1} cites ADR-${adrNumber} which does not exist under docs/adr/ — repoint or remove the citation`,
        );
        findings++;
        continue;
      }
      const missing: string[] = [];
      for (const m of amendMatches) {
        const low = parseInt(m[1] as string, 10);
        const high = m[2] !== undefined ? parseInt(m[2] as string, 10) : low;
        if (low > 100 || high > 100 || high < low || high - low > 30) continue; // date-like, not an ordinal range
        for (let k = low; k <= high; k++) {
          if (!new RegExp(`Amendment\\s+${k}\\b`).test(target)) missing.push(String(k));
        }
      }
      if (missing.length > 0) {
        console.log(
          `[WARN] ${file}:${i + 1} cites "ADR-${adrNumber} Amendment ${missing.join(", ")}" but ADR-${adrNumber} records no such amendment — repoint the citation at the ADR that records the amendment (the CONSTITUTION.md ADR-0073-Amendment-2 → ADR-0074 pattern)`,
        );
        findings++;
      }
    }
  }

  if (findings === 0) {
    console.log("✅ All ADR amendment references in governance docs resolve.\n");
  } else {
    console.log(
      `\n⚠️  ${findings} unresolvable ADR amendment reference(s) in governance docs (WARN-only in default mode, blocking in strict)\n`,
    );
  }
  return findings;
}

/**
 * Phase 4 (Status Consistency, T-20261207-006): pure detector over parsed ADRs
 * plus their raw text and the spec registry. Returns findings; `strictBlocking`
 * marks the ones --strict must fail on. Legacy pre-cutoff ADRs with missing
 * metadata stay WARN in both modes (documented backfill residue).
 */
export interface ADRStatusFinding {
  number: string;
  file: string;
  code: string;
  message: string;
  strictBlocking: boolean;
}

/** Pre-cutoff ADRs whose status/date metadata predates the vocabulary rule.
 * Their backfill is a content sweep (choosing a status is a judgment), so the
 * Phase 4 gate warns without blocking — the same posture as the CUTOFF_DATE
 * linkage grandfathering. */
export const LEGACY_METADATA_ADRS = new Set(["0001", "0036", "0041", "0042", "0066"]);

const DESIGN_REF_RE = /docs\/designs\/[A-Za-z0-9._/-]+\.md/g;
const ADR_NUMBER_IN_TEXT_RE = /ADR-(\d{4})/gi;

/** Extract a successor ADR number from `superseded_by:` frontmatter, a
 * "Superseded by ADR-NNNN" body line, or the status qualifier. */
export function extractSuccessorNumber(text: string, statusQualifier: string | null): string | null {
  const fm = text.match(/^superseded_by:\s*(.+)$/m);
  if (fm) {
    const m = (fm[1] as string).match(/(\d{4})/);
    if (m) return m[1] as string;
  }
  const body = text.match(/superseded(?:\s+in\s+turn)?\s+by\s+ADR-(\d{4})/i);
  if (body) return body[1] as string;
  if (statusQualifier) {
    const q = statusQualifier.match(/supersed\w*\s+(?:in\s+turn\s+)?by\s+ADR-(\d{4})/i);
    if (q) return q[1] as string;
  }
  return null;
}

function adrNumbersIn(value: string | null): string[] {
  if (!value) return [];
  return [...value.matchAll(ADR_NUMBER_IN_TEXT_RE)].map((m) => m[1] as string);
}

export function checkADRStatusConsistency(
  adrs: readonly ADR[],
  texts: ReadonlyMap<string, string>,
  registryEntries: readonly { id: string; file: string; status: string }[],
): ADRStatusFinding[] {
  const findings: ADRStatusFinding[] = [];
  const byNumber = new Map(adrs.map((adr) => [adr.number, adr]));
  const push = (adr: ADR, code: string, message: string, strictBlocking = true): void => {
    findings.push({ number: adr.number, file: adr.file, code, message, strictBlocking });
  };
  const registryByFile = new Map(registryEntries.map((entry) => [entry.file.replace(/\\/g, "/"), entry]));

  for (const adr of adrs) {
    const text = texts.get(adr.file) ?? "";
    const status = normalizeADRStatus(adr.status);
    const legacy = LEGACY_METADATA_ADRS.has(adr.number);

    if (!status.base) {
      push(
        adr,
        "missing-status",
        `ADR-${adr.number} has no parseable status (neither YAML frontmatter 'status:' nor body-line '**Status**:') — add status: Accepted|Proposed|Superseded|Draft|Implemented|Deprecated|Rejected`,
        !legacy,
      );
    } else if (!(ADR_STATUS_VOCABULARY as readonly string[]).includes(status.base)) {
      push(
        adr,
        "unknown-status",
        `ADR-${adr.number} carries out-of-vocabulary status "${status.base}" — accepted values: ${ADR_STATUS_VOCABULARY.join("|")}`,
      );
    }

    if (!adr.date) {
      push(
        adr,
        "missing-date",
        `ADR-${adr.number} has no parseable date (neither YAML frontmatter 'date:' nor body-line '**Date**:') — add date: YYYY-MM-DD`,
        !legacy,
      );
    }

    if (status.base === "superseded") {
      const successor = extractSuccessorNumber(text, status.qualifier);
      if (!successor) {
        push(
          adr,
          "superseded-no-successor",
          `ADR-${adr.number} is Superseded but names no successor — add 'superseded_by: ADR-NNNN' to the frontmatter or "**Superseded by ADR-NNNN**" to the body`,
        );
      } else if (!byNumber.has(successor)) {
        push(
          adr,
          "superseded-successor-missing",
          `ADR-${adr.number} names successor ADR-${successor}, which does not exist under docs/adr/ — repoint superseded_by`,
        );
      } else {
        // Follow the supersession chain; a cycle strands the reference graph.
        const seen = new Set([adr.number]);
        let current = successor;
        let cycle = false;
        while (byNumber.has(current)) {
          if (seen.has(current)) {
            cycle = true;
            break;
          }
          seen.add(current);
          const currentAdr = byNumber.get(current) as ADR;
          if (normalizeADRStatus(currentAdr.status).base !== "superseded") break;
          const next = extractSuccessorNumber(
            texts.get(currentAdr.file) ?? "",
            normalizeADRStatus(currentAdr.status).qualifier,
          );
          if (!next || !byNumber.has(next)) break;
          current = next;
        }
        if (cycle) {
          push(
            adr,
            "superseded-chain-cycle",
            `ADR-${adr.number} supersession chain loops (${[...seen, current].map((n) => `ADR-${n}`).join(" -> ")}) — point the chain at a terminal Accepted ADR`,
          );
        }
      }
    } else if (status.qualifier && /supersed/i.test(status.qualifier)) {
      // Partial supersession is expressible on an Accepted ADR (ADR-0026's
      // "Accepted (Partially Superseded)"): the qualifier names the successor,
      // or another ADR's text carries the reverse "supersedes ADR-NNNN" pointer.
      const named = adrNumbersIn(adr.status ?? "").filter((n) => n !== adr.number);
      const missing = named.filter((n) => !byNumber.has(n));
      const reversed =
        named.length === 0 &&
        [...texts.entries()].some(
          ([file, otherText]) =>
            file !== adr.file &&
            otherText
              .split(/\r?\n/)
              .some((line) => /supersed/i.test(line) && new RegExp(`ADR-?0*${adr.number}\\b`, "i").test(line)),
        );
      if (named.length === 0 && !reversed) {
        push(
          adr,
          "partial-supersession-unnamed",
          `ADR-${adr.number} claims partial supersession but names no successor — write 'Accepted (Partially Superseded by ADR-NNNN)' or record the reverse "supersedes ADR-${adr.number}" pointer in the superseding ADR`,
        );
      } else if (missing.length > 0) {
        push(
          adr,
          "partial-supersession-missing",
          `ADR-${adr.number} claims partial supersession by ADR-${missing.join(", ADR-")}, which does not exist under docs/adr/`,
        );
      }
    }

    if (status.base === "proposed") {
      const refs = [...new Set([...text.matchAll(DESIGN_REF_RE)].map((m) => (m[0] as string).replace(/\\/g, "/")))];
      for (const ref of refs) {
        const entry = registryByFile.get(ref);
        if (entry && (entry.status === "implemented" || entry.status === "archived")) {
          push(
            adr,
            "proposed-but-shipped",
            `ADR-${adr.number} is Proposed but its design ${ref} is registered "${entry.status}" (spec ${entry.id}) — accept the ADR or correct the registry status`,
          );
        }
      }
    }
  }

  return findings;
}

function readRegistryEntries(): { id: string; file: string; status: string }[] {
  const registryPath = join(CONTENT_ROOT, "docs", "specs", "registry.json");
  if (!existsSync(registryPath)) return [];
  try {
    const registry = JSON.parse(readFileSync(registryPath, "utf-8")) as {
      specs?: { id: string; file: string; status: string }[];
    };
    return registry.specs ?? [];
  } catch (err) {
    console.error(`[WARN] could not parse ${registryPath} for the Proposed-vs-implemented check: ${String(err)}`);
    return [];
  }
}

/**
 * Main check function
 */
function main(): void {
  // Combined-mode guard: --strict and --update-marker-hashes are mutually exclusive
  if (UPDATE_MARKER_HASHES && STRICT) {
    console.error("[ERROR] --strict and --update-marker-hashes are mutually exclusive (gating vs seeding).");
    console.error("Usage: bun scripts/verify-adr-governance.ts [--strict | --update-marker-hashes]");
    process.exit(1);
  }

  console.log("🔍 Checking ADR→governance linkage...\n");

  // Load governance corpus
  const governanceFiles = readGovernanceCorpus();
  console.log(`📚 Governance corpus: ${governanceFiles.length} file(s)`);

  // Scan ADR files
  const adrs = scanADRFiles();
  console.log(`📋 ADR files scanned: ${adrs.length}\n`);

  // Phase 0: ID uniqueness — integrity error, hard fail in both modes
  const duplicateFindings = checkADRIdUniqueness(adrs);

  // Filter: post-cutoff + Accepted/active. Missing date/status is Phase 4's
  // concern (it reports every ADR, not just Accepted/Proposed).
  const checked = adrs.filter((adr) => {
    if (!adr.date) return false; // cannot determine post-cutoff; Phase 4 reports it
    if (adr.date < CUTOFF_DATE) return false; // pre-cutoff = grandfathered
    return classifyStatus(adr.status) === ADRStatus.Accepted;
  });

  console.log(`✓ Post-cutoff Accepted ADRs to check: ${checked.length}\n`);

  // Hoist linkage findings counter (used for strict-mode exit code)
  let linkageFindings = 0;

  if (checked.length === 0) {
    console.log("ℹ️  All ADRs predate the cutoff date — no linkage check needed.");
    console.log(`   (Cutoff: ${CUTOFF_DATE})\n`);
  } else {
    // Check linkage
    const findings: ADR[] = [];
    for (const adr of checked) {
      if (!isADRLinkedInGovernance(adr, governanceFiles)) {
        findings.push(adr);
      }
    }

    // Set linkage findings count from array length
    linkageFindings = findings.length;

    // Report findings (WARN-only in default mode, blocking in strict mode)
    if (findings.length > 0) {
      console.log(`⚠️  [WARN] Found ${findings.length} unlinked Accepted ADR(s):\n`);
      for (const adr of findings) {
        console.log(
          `[WARN] ADR-${adr.number} (${adr.slug}) dated ${adr.date} is Accepted but not referenced from any governance doc (CONSTITUTION.md, docs/constitution/, docs/governance/) — add a pointer using the canonical form ADR-${adr.number} so governance readers can discover it`,
        );
      }
      console.log("");
    }

    const linked = checked.length - findings.length;
    console.log(`ADR governance linkage: ${linked}/${checked.length} post-cutoff Accepted ADRs referenced\n`);

    if (findings.length > 0) {
      if (STRICT) {
        console.log(
          `⛔ Strict mode: ${findings.length} unlinked-ADR finding(s) — blocking (dev-sync step 3.97; see docs/adr/0059)`,
        );
      } else {
        console.log("✅ Check completed (findings are WARN-only — exit 0)");
      }
    } else {
      console.log("✅ All post-cutoff Accepted ADRs are referenced from governance docs.");
    }
  }

  // Phase 2: Check intentional-duplicate markers
  const markers = scanIntentionalDuplicateMarkers();

  const markerFindings = UPDATE_MARKER_HASHES ? 0 : checkMarkerDrift(markers);

  // Phase 3: amendment-reference resolution (T-20260917-002)
  const amendmentFindings = UPDATE_MARKER_HASHES ? 0 : checkAmendmentReferences(governanceFiles, adrs);

  // Phase 4: status consistency (T-20261207-006) — vocabulary, unparseable
  // metadata, supersession successor resolution/chains, partial supersession,
  // and Proposed-vs-implemented design mismatch.
  console.log("🔍 Checking ADR status consistency...\n");
  const adrTexts = new Map<string, string>();
  for (const adr of adrs) {
    adrTexts.set(adr.file, readFileSync(join(ADR_DIR, adr.file), "utf-8").replace(/\r\n/g, "\n"));
  }
  const registryEntries = readRegistryEntries();
  const statusFindings = checkADRStatusConsistency(adrs, adrTexts, registryEntries);
  for (const finding of statusFindings) {
    const label = finding.strictBlocking ? "WARN" : "WARN (legacy metadata)";
    console.log(`[${label}] ${finding.message}`);
  }
  const statusBlocking = statusFindings.filter((f) => f.strictBlocking).length;
  const supersededCount = adrs.filter((adr) => normalizeADRStatus(adr.status).base === "superseded").length;
  if (statusFindings.length === 0) {
    console.log(
      `✅ ADR status consistency: ${adrs.length} status value(s) in vocabulary; ${supersededCount} Superseded ADR(s) resolve a successor; Proposed ADRs agree with registered designs.\n`,
    );
  } else {
    console.log(
      `\n⚠️  ADR status consistency: ${statusFindings.length} finding(s) (${statusBlocking} strict-blocking; legacy metadata stays WARN) — fix the status/metadata, the successor pointer, or the design registration\n`,
    );
  }

  if (UPDATE_MARKER_HASHES) {
    updateMarkerHashes(markers);
  } else if (STRICT && (linkageFindings > 0 || markerFindings > 0 || amendmentFindings > 0 || statusBlocking > 0)) {
    console.log(
      `⛔ Strict mode: ${linkageFindings} unlinked-ADR and/or ${markerFindings} marker-drift and/or ${amendmentFindings} amendment-reference and/or ${statusBlocking} status finding(s) — blocking (dev-sync step 3.97; see docs/adr/0059)`,
    );
  } else if (
    STRICT &&
    linkageFindings === 0 &&
    markerFindings === 0 &&
    amendmentFindings === 0 &&
    statusBlocking === 0
  ) {
    console.log("ℹ️  Strict mode: no linkage, marker-drift, amendment-reference, or status findings — exit 0");
  }

  // ID-uniqueness collisions fail in EVERY mode (integrity error, not a linkage WARN).
  // Default mode: otherwise always exit 0 on findings (WARN-only)
  // Strict mode: exit 1 if any strict-blocking finding exists, otherwise 0
  if (duplicateFindings > 0) {
    process.exit(1);
  }
  process.exit(STRICT && linkageFindings + markerFindings + amendmentFindings + statusBlocking > 0 ? 1 : 0);
}

// Run the check (import-safe: tests import the pure Phase 4 helpers).
if (import.meta.main) {
  main();
}
