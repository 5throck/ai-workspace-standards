#!/usr/bin/env bun
/**
 * generate-skill-lifecycle-records.ts — Skill lifecycle record generator and SLR evaluator.
 *
 * Design: docs/designs/2026-11-12-skill-lifecycle-record-delivery-design.md (U-20261112-005,
 * PR-1 of 3). Delivered skills must arrive with a lifecycle record
 * (docs/lifecycle/skills/<name>.md) so Check LC stays silent in projects.
 *
 * Two record forms (design 4.2, D1):
 *   - projection: a sanitized, version-free reduction of the L0 record of a common skill
 *     (L0-internal references removed sentence by sentence, Version/Changelog/Notes dropped).
 *   - derivation: a record built from the SKILL.md frontmatter (variant-own skills, and
 *     project-local skills via --project).
 * Every generated file starts with GENERATED_MARKER. The generator never touches a file that
 * lacks the marker (hand-authored records stay hand-owned).
 *
 * Owner resolution (D5): frontmatter `owner:` first, then the explicit table
 * scripts/data/skill-owner-map.json ({ "<variant>/<skill>": agent, "*\/<skill>": agent }), else
 * failure. There is no default owner.
 *
 * Usage:
 *   bun scripts/generate-skill-lifecycle-records.ts                  # dry run: counts per group
 *   bun scripts/generate-skill-lifecycle-records.ts --check          # exit 1 when any generated record is missing/stale/orphaned
 *   bun scripts/generate-skill-lifecycle-records.ts --write          # write records under templates/
 *   bun scripts/generate-skill-lifecycle-records.ts --project <path> [--check|--write]
 *                                                                    # derive records for a project's local skills
 *
 * The core is pure over an injected Tree so unit tests run on in-memory file maps. The CLI is
 * the only place that touches the real filesystem.
 *
 * Variant-notes preservation (U-20261122-008, design
 * docs/designs/2026-11-22-skill-record-variant-notes-design.md): a
 * `<!-- variant-notes:start -->` … `<!-- variant-notes:end -->` block in an existing generated
 * record is re-emitted verbatim after the title on regeneration; malformed blocks are WARNed
 * and dropped.
 *
 * @version 1.5.2
 *
 * v1.5.2 (2026-12-22, T-20261222-005 — spec
 *         docs/designs/2026-12-22-review-findings-remediation-design.md):
 *         deriveRecord() accepts the existing generated record and preserves its
 *         recorded `Created` date (and therefore the Phase History date) instead
 *         of overwriting it from frontmatter `last_reviewed`; template and
 *         project planners pass the existing record content. Existing variant
 *         records keep their original creation date across regenerations.
 *
 * v1.5.0 (2026-12-15, T-20261214-005 — spec
 *         docs/designs/2026-12-15-slr-variant-notes-parity-design.md): evaluateSlr() applies the
 *         same variant-notes preservation as main() through the shared exported
 *         applyVariantNotes() helper, so the validate-templates SLR parity gate agrees with the
 *         generator --check on annotated records (a well-formed block PASSes both gates). A
 *         malformed block surfaces the generator's `variant-notes block <defect>; dropped — fix
 *         the markers and re-run` wording in the parity finding instead of a bare parity diff.
 *
 * v1.4.0 (2026-11-22, T-20261122-003 / U-20261122-008 — design
 *         docs/designs/2026-11-22-skill-record-variant-notes-design.md): marked-block
 *         preservation. extractVariantNotes() pulls the exact marker-to-marker slice out of an
 *         existing generated record; main() applies it at the single --write/--check choke point
 *         (injected after the H1 part, before ## Metadata, AFTER finalizeClean — verbatim means
 *         verbatim: the internal-ref filter and Hangul wrapping never touch the author's lines;
 *         the note author owns the language policy inside their own block). Absent block = zero
 *         diff; malformed block (unclosed start / stray end / extras) = WARN + drop, never a
 *         crash; empty block = treated as absent, no warning.
 *
 * v1.3.1 (2026-11-14, T-20261112-007): the missing-record fix text no longer claims the records are
 *          "published by the templates PR" — the SLR gate now BLOCKS a sync whose records are missing/stale,
 *          so the fix instruction points at the generator --write + include-in-PR flow.
 * v1.3.0 (2026-11-12, U-20261112-005 PR-3): `recordHookVerdict` pure decision for the dev-sync step 4.51
 *         records hook (bun scripts/generate-skill-lifecycle-records.ts --write after the L0->L1 publish).
 * v1.2.0 (2026-11-12, U-20261112-005 PR-1b): Korean text in generated records is wrapped in backticks
 *         (wrapHangulInCode) so validate-md-language.ts accepts the records without a lang: ko
 *         declaration or an allowlist.
 * v1.1.0 (2026-11-12, common-agents CA-1): owner-agent rule is STRICT for common skills: the owner
 *         must exist in templates/common/agents (no variant-union leniency). Severity still follows
 *         scripts/skill-record-enforcement.json (enforce:false WARN, enforce:true error).
 * v1.0.0 (2026-11-12, U-20261112-005 PR-1): initial — projection, derivation, owner
 *         resolution, --check / --write / --project, SLR evaluation (coverage, parity, leak,
 *         owner) consumed by validate-templates.ts check SLR.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { load, JSON_SCHEMA } from "js-yaml";
import { L0_INTERNAL_REF_PATTERN, L0_REF_PATTERN } from "./helpers/l0-ref-policy.ts";

export const GENERATED_MARKER =
  "<!-- generated by scripts/generate-skill-lifecycle-records.ts — hand edits are overwritten at the next publish -->";

const RECORD_DIR = "docs/lifecycle/skills";

// ---------------------------------------------------------------------------
// Tree abstraction (real fs for the CLI, in-memory map for tests)
// ---------------------------------------------------------------------------

export interface TreeEntry {
  name: string;
  isDir: boolean;
}

export interface Tree {
  /** Directory entries, or [] when the directory does not exist. */
  readDir(rel: string): TreeEntry[];
  /** File content, or null when absent. */
  read(rel: string): string | null;
  /** True for an existing file or directory. */
  exists(rel: string): boolean;
}

export function fsTree(root: string): Tree {
  return {
    readDir(rel) {
      const abs = join(root, rel);
      if (!existsSync(abs)) return [];
      try {
        return readdirSync(abs, { withFileTypes: true }).map((e) => ({ name: e.name, isDir: e.isDirectory() }));
      } catch {
        return [];
      }
    },
    read(rel) {
      const abs = join(root, rel);
      return existsSync(abs) ? readFileSync(abs, "utf-8").replace(/\r\n/g, "\n") : null;
    },
    exists: (rel) => existsSync(join(root, rel)),
  };
}

/** In-memory tree over a { "rel/path": content } map; directories are derived from the keys. */
export function mapTree(files: Record<string, string>): Tree {
  const keys = Object.keys(files);
  return {
    readDir(rel) {
      const prefix = rel === "" ? "" : rel.replace(/\/+$/, "") + "/";
      const seen = new Map<string, boolean>();
      for (const k of keys) {
        if (!k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        const slash = rest.indexOf("/");
        if (slash === -1) seen.set(rest, false);
        else seen.set(rest.slice(0, slash), true);
      }
      return [...seen.entries()].map(([name, isDir]) => ({ name, isDir }));
    },
    read: (rel) => (rel in files ? files[rel] : null),
    exists(rel) {
      const r = rel.replace(/\/+$/, "");
      return r in files || keys.some((k) => k.startsWith(r + "/"));
    },
  };
}

function walkFiles(tree: Tree, rel: string): string[] {
  const out: string[] = [];
  for (const e of tree.readDir(rel).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const child = rel === "" ? e.name : `${rel}/${e.name}`;
    if (e.isDir) out.push(...walkFiles(tree, child));
    else out.push(child);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Frontmatter and owner resolution
// ---------------------------------------------------------------------------

export type Frontmatter = Record<string, unknown>;

export function parseSkillFrontmatter(text: string | null): Frontmatter | null {
  if (text === null) return null;
  const m = text.replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!m) return null;
  try {
    const v = load(m[1], { schema: JSON_SCHEMA });
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Frontmatter) : null;
  } catch {
    return null;
  }
}

export type OwnerMap = Record<string, string>;

export function parseOwnerMap(raw: string | null): OwnerMap {
  if (raw === null || raw.trim() === "") return {};
  const v = JSON.parse(raw) as unknown;
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("skill-owner-map.json must be a JSON object");
  const out: OwnerMap = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (k.startsWith("_")) continue; // comment keys
    if (typeof val !== "string" || val.trim() === "")
      throw new Error(`skill-owner-map.json: value for "${k}" must be a non-empty string`);
    out[k] = val.trim();
  }
  return out;
}

export type OwnerResolution =
  { ok: true; owner: string; source: "frontmatter" | "map" } | { ok: false; reason: string };

/** D5: frontmatter owner, then explicit map ("<variant>/<skill>" then "*\/<skill>"), else failure. */
export function resolveOwner(opts: {
  variant: string;
  skill: string;
  frontmatter: Frontmatter | null;
  ownerMap: OwnerMap;
}): OwnerResolution {
  const fmOwner = opts.frontmatter?.owner;
  if (typeof fmOwner === "string" && fmOwner.trim() !== "")
    return { ok: true, owner: fmOwner.trim(), source: "frontmatter" };
  const mapped = opts.ownerMap[`${opts.variant}/${opts.skill}`] ?? opts.ownerMap[`*/${opts.skill}`];
  if (mapped) return { ok: true, owner: mapped, source: "map" };
  return {
    ok: false,
    reason: `no owner for ${opts.variant}/${opts.skill}: SKILL.md frontmatter has no owner and scripts/data/skill-owner-map.json has no entry`,
  };
}

// ---------------------------------------------------------------------------
// Sanitization
// ---------------------------------------------------------------------------

export function isInternalRef(text: string): boolean {
  return L0_INTERNAL_REF_PATTERN.test(text) || L0_REF_PATTERN.test(text);
}

function filterSentences(text: string): string {
  return text
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !isInternalRef(s))
    .join(" ")
    .trim();
}

const LIST_PREFIX = /^(\s*(?:[-*]|\d+\.)(?:\s+\[[ xX]\])?\s+)(.*)$/;

/**
 * Drop every sentence that carries an L0-internal reference. A paragraph that carries one is
 * rejoined into a single line (so no half-sentence is left behind); clean paragraphs keep their
 * original line breaks. List items are filtered on their own; a heading or table row that carries a
 * reference is dropped. Lines left empty are removed.
 */
export function sanitizeText(text: string): string {
  const out: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length === 0) return;
    const joined = para.map((l) => l.trim()).join(" ");
    if (!isInternalRef(joined)) out.push(para.join("\n"));
    else {
      const kept = filterSentences(joined);
      if (kept !== "") out.push(kept);
    }
    para = [];
  };
  for (const line of text.split("\n")) {
    const list = line.match(LIST_PREFIX);
    if (line.trim() === "") {
      flush();
      out.push("");
    } else if (list) {
      flush();
      if (!isInternalRef(line)) out.push(line);
      else {
        const kept = filterSentences(list[2]);
        if (kept !== "") out.push(list[1] + kept);
      }
    } else if (/^\s*(#|\|)/.test(line)) {
      flush();
      if (!isInternalRef(line)) out.push(line);
    } else {
      para.push(line);
    }
  }
  flush();
  return out.join("\n").replace(/\n{3,}/g, "\n\n");
}

const PATH_TOKEN = /(?:^|[\s`(])((?:scripts|docs|skills|agents|tests|\.claude|\.gemini|\.agents)\/[\w./-]*[\w])/g;

/** Paths named in a dependency line, trailing dots trimmed. */
export function pathsInLine(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(PATH_TOKEN)) out.push(m[1].replace(/\.+$/, ""));
  return out;
}

// ---------------------------------------------------------------------------
// L0 record parsing
// ---------------------------------------------------------------------------

interface ParsedRecord {
  sections: Map<string, string[]>;
  kv: Map<string, string>;
}

function parseRecord(text: string): ParsedRecord {
  const sections = new Map<string, string[]>();
  const kv = new Map<string, string>();
  let current: string | null = null;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const h = line.match(/^##\s+(.+?)\s*$/);
    if (h) {
      current = h[1].toLowerCase();
      if (!sections.has(current)) sections.set(current, []);
      continue;
    }
    if (current !== null) sections.get(current)!.push(line);
    const k = line.match(/^\s*-\s+\*\*([^*]+)\*\*:\s*(.*)$/);
    if (k && !kv.has(k[1].trim().toLowerCase())) kv.set(k[1].trim().toLowerCase(), k[2].trim());
  }
  return { sections, kv };
}

function trimBlock(lines: string[]): string {
  return lines.join("\n").replace(/^\n+|\n+$/g, "");
}

const DATE_RE = /\d{4}-\d{2}-\d{2}/;

function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").replace(/\|/g, "/").trim();
}

function fmDate(fm: Frontmatter | null): string | null {
  if (!fm) return null;
  const meta = fm.metadata && typeof fm.metadata === "object" ? (fm.metadata as Record<string, unknown>) : {};
  for (const src of [fm, meta]) {
    for (const k of ["created", "last_reviewed", "last_updated"]) {
      const v = src[k];
      if (typeof v === "string" && DATE_RE.test(v)) return v.match(DATE_RE)![0];
    }
  }
  return null;
}

function foldDescription(fm: Frontmatter | null): string {
  const d = fm?.description;
  return typeof d === "string" ? d.replace(/\s+/g, " ").trim() : "";
}

function statusOf(fm: Frontmatter | null, fallback: string): string {
  const s = fm?.status;
  return typeof s === "string" && s.trim() !== "" ? s.trim() : fallback;
}

function phaseName(status: string): string {
  return status === "active" ? "production" : status;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

interface RenderInput {
  skill: string;
  status: string;
  owner: string;
  created: string;
  description: string;
  dependencies: string[];
  phaseReason: string;
  phaseApprover: string;
  acceptance: string;
}

function renderRecord(r: RenderInput): string {
  const parts: string[] = [
    GENERATED_MARKER,
    `# ${r.skill} Skill Lifecycle`,
    "## Metadata\n\n" +
      `- **Skill**: ${r.skill}\n- **Status**: ${r.status}\n- **Owner**: ${r.owner}\n- **Created**: ${r.created}`,
    `## Description\n\n${r.description}`,
  ];
  if (r.dependencies.length > 0) parts.push(`## Dependencies\n\n${r.dependencies.join("\n")}`);
  parts.push(
    "## Phase History\n\n| Date | From | To | Reason | Approver |\n|------|------|----|--------|----------|\n" +
      `| ${r.created} | - | ${phaseName(r.status)} | ${r.phaseReason} | ${r.phaseApprover} |`,
  );
  parts.push(`## Acceptance Criteria\n\n${r.acceptance}`);
  return parts.join("\n\n") + "\n";
}

function standardAcceptance(skill: string, owner: string): string {
  return [
    "### Production Phase",
    "",
    `- [x] Skill SKILL.md exists at \`skills/${skill}/SKILL.md\``,
    "- [x] Frontmatter valid: name, description, status, scope, version, owner populated",
    `- [x] Owner assigned: ${owner}`,
  ].join("\n");
}

const UNRECORDED = "unrecorded";

export type RecordResult = { ok: true; content: string } | { ok: false; reason: string };

/** Projection of an L0 record for a common skill (design 4.2, mechanism 1). */
export function projectRecord(opts: {
  skill: string;
  l0Record: string;
  frontmatter: Frontmatter | null;
  ownerMap: OwnerMap;
  /** Existence check relative to templates/common/ (Dependencies keep only paths that resolve there). */
  commonPathExists: (rel: string) => boolean;
}): RecordResult {
  const owner = resolveOwner({
    variant: "common",
    skill: opts.skill,
    frontmatter: opts.frontmatter,
    ownerMap: opts.ownerMap,
  });
  if (!owner.ok) return { ok: false, reason: owner.reason };
  const rec = parseRecord(opts.l0Record);

  const created =
    rec.kv.get("created")?.match(DATE_RE)?.[0] ??
    trimBlock(rec.sections.get("created") ?? []).match(DATE_RE)?.[0] ??
    trimBlock(rec.sections.get("phase history") ?? []).match(DATE_RE)?.[0] ??
    fmDate(opts.frontmatter) ??
    UNRECORDED;

  const description =
    sanitizeText(trimBlock(rec.sections.get("description") ?? [])).trim() ||
    sanitizeText(foldDescription(opts.frontmatter)).trim() ||
    "No description recorded.";

  const dependencies = (rec.sections.get("dependencies") ?? [])
    .filter((l) => l.trim() !== "")
    .filter((l) => !isInternalRef(l))
    .filter((l) => pathsInLine(l).every((p) => opts.commonPathExists(p)))
    .map((l) => l.trimEnd());

  // First Phase History entry: table data row or the first bullet; sanitized and flattened.
  let reason = "";
  let approver = owner.owner;
  const phaseLines = (rec.sections.get("phase history") ?? []).filter((l) => l.trim() !== "");
  const dataRow = phaseLines.find(
    (l) => l.trim().startsWith("|") && !/^\|[\s|:-]+\|?$/.test(l.trim()) && !/^\|\s*Date\s*\|/i.test(l.trim()),
  );
  if (dataRow) {
    const cells = dataRow
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((c) => c.trim());
    reason = cells.length >= 4 ? cells[3] : "";
    if (cells.length >= 5 && cells[4] !== "") approver = oneLine(cells[4]);
  } else if (phaseLines.length > 0) {
    reason = phaseLines[0].replace(/^[-*]\s+/, "");
  }
  reason = oneLine(sanitizeText(reason)) || "Initial production record";

  const acceptanceSrc = sanitizeText(trimBlock(rec.sections.get("acceptance criteria") ?? []));
  const hasCriteria = acceptanceSrc.split("\n").some((l) => /^\s*(?:[-*]|\d+\.)\s+\S/.test(l));
  const status = statusOf(opts.frontmatter, rec.kv.get("status") ?? "active");

  return {
    ok: true,
    content: finalizeClean(
      renderRecord({
        skill: opts.skill,
        status,
        owner: owner.owner,
        created,
        description,
        dependencies,
        phaseReason: reason,
        phaseApprover: approver,
        acceptance: hasCriteria ? acceptanceSrc : standardAcceptance(opts.skill, owner.owner),
      }),
    ),
  };
}

const HANGUL_RUN = /[\u3131-\u318E\uAC00-\uD7A3]+(?:[ ]+[\u3131-\u318E\uAC00-\uD7A3]+)*/g;

/**
 * Language Policy (scripts/validate-md-language.ts): Korean outside inline code in an official
 * document needs a `lang: ko` declaration. Generated records stay English; Korean trigger phrases
 * and proper nouns quoted from a SKILL.md description are wrapped in backticks, the repo's
 * existing convention for such terms. Text already inside a code span is left alone, so the
 * transform is idempotent.
 */
export function wrapHangulInCode(line: string): string {
  return line
    .split(/(`[^`]*`)/)
    .map((seg, i) => (i % 2 === 1 ? seg : seg.replace(HANGUL_RUN, (m) => `\`${m}\``)))
    .join("");
}

/** Last-line guard: no output line may still carry an internal reference; Korean is code-quoted. */
function finalizeClean(content: string): string {
  return content
    .split("\n")
    .filter((l) => l === GENERATED_MARKER || !isInternalRef(l))
    .map(wrapHangulInCode)
    .join("\n");
}

/** Derivation from SKILL.md frontmatter (variant-own and project-local skills).

 *  When an existing generated record is supplied, its recorded Created date is
 *  preserved (v1.5.2, T-20261222-005) so regeneration never resets a record's
 *  Created/Phase History date to the frontmatter's last_reviewed date. */
export function deriveRecord(opts: {
  skill: string;
  variant: string;
  frontmatter: Frontmatter | null;
  ownerMap: OwnerMap;
  existingContent?: string | null;
}): RecordResult {
  const owner = resolveOwner({
    variant: opts.variant,
    skill: opts.skill,
    frontmatter: opts.frontmatter,
    ownerMap: opts.ownerMap,
  });
  if (!owner.ok) return { ok: false, reason: owner.reason };
  const status = statusOf(opts.frontmatter, "active");
  const previous =
    opts.existingContent && isGeneratedRecord(opts.existingContent) ? parseRecord(opts.existingContent) : null;
  const previousCreated =
    previous?.kv.get("created")?.match(DATE_RE)?.[0] ??
    trimBlock(previous?.sections.get("created") ?? []).match(DATE_RE)?.[0] ??
    trimBlock(previous?.sections.get("phase history") ?? []).match(DATE_RE)?.[0] ??
    null;
  const created = previousCreated ?? fmDate(opts.frontmatter) ?? UNRECORDED;
  const description = sanitizeText(foldDescription(opts.frontmatter)).trim() || "No description recorded.";
  return {
    ok: true,
    content: finalizeClean(
      renderRecord({
        skill: opts.skill,
        status,
        owner: owner.owner,
        created,
        description,
        dependencies: [],
        phaseReason: "Initial record derived from SKILL.md frontmatter",
        phaseApprover: owner.owner,
        acceptance: standardAcceptance(opts.skill, owner.owner),
      }),
    ),
  };
}

export function isGeneratedRecord(content: string): boolean {
  return content.split("\n", 1)[0] === GENERATED_MARKER;
}

// ---------------------------------------------------------------------------
// Variant-notes preservation (U-20261122-008, design D1/D2)
// ---------------------------------------------------------------------------

export const VARIANT_NOTES_START = "<!-- variant-notes:start -->";
export const VARIANT_NOTES_END = "<!-- variant-notes:end -->";

/** Pure (no fs): pull the sanctioned human region out of an existing generated
 * record. Well-formed single block -> the exact marker-to-marker slice (marker
 * lines inclusive). No block -> null, no warnings. Malformed (start without end,
 * end without start, extra/stray markers) -> null PLUS one warning per defect —
 * never throws, never crashes a publish. An empty block (start immediately
 * followed by end) is treated as absent without a warning: there is nothing to
 * preserve. When several start markers exist, the FIRST well-formed pair wins
 * and the extras are warned about. */
export function extractVariantNotes(existingContent: string): { block: string | null; warnings: string[] } {
  const lines = existingContent.split("\n");
  const starts: number[] = [];
  const ends: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === VARIANT_NOTES_START) starts.push(i);
    else if (line === VARIANT_NOTES_END) ends.push(i);
  }
  if (starts.length === 0 && ends.length === 0) return { block: null, warnings: [] };
  if (starts.length === 0) {
    return { block: null, warnings: [`${ends.length} end marker(s) without a start marker`] };
  }
  const firstEnd = ends.find((e) => e > starts[0]);
  if (firstEnd === undefined) {
    return { block: null, warnings: ["start marker without an end marker (unclosed at EOF)"] };
  }
  const warnings: string[] = [];
  const strayEnds = ends.filter((e) => e < starts[0] || e > firstEnd).length;
  if (starts.length > 1) warnings.push(`${starts.length - 1} extra start marker(s) beyond the first block`);
  if (strayEnds > 0) warnings.push(`${strayEnds} stray end marker(s) outside the first block`);
  if (firstEnd === starts[0] + 1) return { block: null, warnings };
  return { block: lines.slice(starts[0], firstEnd + 1).join("\n"), warnings };
}

/** Re-insert the preserved block as a part between the H1 part and the
 * ## Metadata part (renderRecord joins parts with "\n\n", and the existing
 * hand notes already live at that seam). The first line-anchored H1 wins —
 * in a generated record that is always the title part, whose first line is
 * GENERATED_MARKER. Unexpected shape -> unchanged content rather than a
 * corrupted record. */
export function injectVariantNotes(content: string, block: string): string {
  const h1 = /^#[^\n]*\n/m.exec(content);
  if (h1 === null) return content;
  const at = h1.index + h1[0].length;
  return content.slice(0, at) + "\n" + block + "\n" + content.slice(at);
}

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------

export type RecordKind = "projected" | "derived";

export interface PlannedRecord {
  /** Group the record belongs to: "common", a co-* variant name, or "project". */
  group: string;
  skill: string;
  /** Repo-relative output path (relative to the tree root, or the project root in --project mode). */
  path: string;
  kind: RecordKind;
  content: string;
}

export interface PlanProblem {
  group: string;
  skill: string;
  message: string;
}

export interface Plan {
  records: PlannedRecord[];
  /** Skills whose record is hand-authored (existing unmarked file) and left untouched. */
  handAuthored: Array<{ group: string; skill: string; path: string }>;
  problems: PlanProblem[];
}

export interface SkillDir {
  name: string;
  skillMd: string;
}

/** Skill directories (flat layout) that contain a direct SKILL.md. */
export function listSkillDirs(tree: Tree, skillsRel: string): SkillDir[] {
  return tree
    .readDir(skillsRel)
    .filter(
      (e) => e.isDir && !e.name.startsWith("_") && e.name !== "local" && e.name !== "external" && e.name !== "_archive",
    )
    .filter((e) => tree.read(`${skillsRel}/${e.name}/SKILL.md`) !== null)
    .map((e) => ({ name: e.name, skillMd: `${skillsRel}/${e.name}/SKILL.md` }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

function templateVariants(tree: Tree): string[] {
  return tree
    .readDir("templates")
    .filter((e) => e.isDir && e.name.startsWith("co-"))
    .map((e) => e.name)
    .sort();
}

/** Plan the template-side records: common projections and variant-own derivations. */
export function planTemplateRecords(tree: Tree, ownerMap: OwnerMap): Plan {
  const plan: Plan = { records: [], handAuthored: [], problems: [] };
  const commonSkills = listSkillDirs(tree, "templates/common/skills");
  const commonNames = new Set(commonSkills.map((s) => s.name));
  const commonRecordDir = `templates/common/${RECORD_DIR}`;

  for (const s of commonSkills) {
    const path = `${commonRecordDir}/${s.name}.md`;
    const existing = tree.read(path);
    if (existing !== null && !isGeneratedRecord(existing)) {
      plan.handAuthored.push({ group: "common", skill: s.name, path });
      continue;
    }
    const l0 = tree.read(`${RECORD_DIR}/${s.name}.md`);
    const fm = parseSkillFrontmatter(tree.read(s.skillMd));
    const res =
      l0 !== null
        ? projectRecord({
            skill: s.name,
            l0Record: l0,
            frontmatter: fm,
            ownerMap,
            commonPathExists: (rel) => tree.exists(`templates/common/${rel}`),
          })
        : deriveRecord({ skill: s.name, variant: "common", frontmatter: fm, ownerMap, existingContent: existing });
    if (!res.ok) plan.problems.push({ group: "common", skill: s.name, message: res.reason });
    else
      plan.records.push({
        group: "common",
        skill: s.name,
        path,
        kind: l0 !== null ? "projected" : "derived",
        content: res.content,
      });
  }

  for (const variant of templateVariants(tree)) {
    const recordDir = `templates/${variant}/${RECORD_DIR}`;
    for (const s of listSkillDirs(tree, `templates/${variant}/skills`)) {
      if (commonNames.has(s.name)) continue; // covered by the common record
      const path = `${recordDir}/${s.name}.md`;
      const existing = tree.read(path);
      if (existing !== null && !isGeneratedRecord(existing)) {
        plan.handAuthored.push({ group: variant, skill: s.name, path });
        continue;
      }
      const fm = parseSkillFrontmatter(tree.read(s.skillMd));
      const res = deriveRecord({ skill: s.name, variant, frontmatter: fm, ownerMap, existingContent: existing });
      if (!res.ok) plan.problems.push({ group: variant, skill: s.name, message: res.reason });
      else plan.records.push({ group: variant, skill: s.name, path, kind: "derived", content: res.content });
    }
  }
  return plan;
}

/**
 * Plan records for a project's local skills (--project): every active or experimental skill that is
 * neither in the common set nor already recorded. Output paths are relative to the project root.
 */
export function planProjectRecords(opts: {
  projectTree: Tree;
  commonSkillNames: Set<string>;
  ownerMap: OwnerMap;
  variant?: string;
}): Plan {
  const plan: Plan = { records: [], handAuthored: [], problems: [] };
  const variant = opts.variant ?? "project";
  for (const s of listSkillDirs(opts.projectTree, "skills")) {
    if (opts.commonSkillNames.has(s.name)) continue;
    const fm = parseSkillFrontmatter(opts.projectTree.read(s.skillMd));
    const status = statusOf(fm, "active");
    if (status !== "active" && status !== "experimental") continue;
    const path = `${RECORD_DIR}/${s.name}.md`;
    const existing = opts.projectTree.read(path);
    if (existing !== null && !isGeneratedRecord(existing)) {
      plan.handAuthored.push({ group: "project", skill: s.name, path });
      continue;
    }
    const res = deriveRecord({
      skill: s.name,
      variant,
      frontmatter: fm,
      ownerMap: opts.ownerMap,
      existingContent: existing,
    });
    if (!res.ok) plan.problems.push({ group: "project", skill: s.name, message: res.reason });
    else plan.records.push({ group: "project", skill: s.name, path, kind: "derived", content: res.content });
  }
  return plan;
}

// ---------------------------------------------------------------------------
// Check (parity) and orphan detection
// ---------------------------------------------------------------------------

export interface CheckFinding {
  kind: "missing" | "stale" | "orphan";
  path: string;
  group: string;
  skill: string;
}

/** Compare the plan against the tree byte for byte; orphan = generated-marker file with no planned record. */
export function checkPlan(tree: Tree, plan: Plan, scanDirs: string[]): CheckFinding[] {
  const out: CheckFinding[] = [];
  const planned = new Set(plan.records.map((r) => r.path));
  for (const r of plan.records) {
    const existing = tree.read(r.path);
    if (existing === null) out.push({ kind: "missing", path: r.path, group: r.group, skill: r.skill });
    else if (existing !== r.content) out.push({ kind: "stale", path: r.path, group: r.group, skill: r.skill });
  }
  for (const dir of scanDirs) {
    for (const e of tree.readDir(dir)) {
      if (e.isDir || !e.name.endsWith(".md")) continue;
      const path = `${dir}/${e.name}`;
      if (planned.has(path)) continue;
      const content = tree.read(path);
      if (content !== null && isGeneratedRecord(content))
        out.push({ kind: "orphan", path, group: dir, skill: e.name.replace(/\.md$/, "") });
    }
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}

export function templateRecordDirs(tree: Tree): string[] {
  return ["common", ...templateVariants(tree)].map((v) => `templates/${v}/${RECORD_DIR}`);
}

export interface VariantNotesWarning {
  path: string;
  warning: string;
}

/**
 * Apply variant-notes preservation across a plan's generated records: lift the sanctioned
 * `<!-- variant-notes:start -->` … `<!-- variant-notes:end -->` block out of each existing
 * generated target and inject it into the planned content before comparison/write. Shared by
 * main() (--check/--write) and evaluateSlr() so both gates agree on annotated records. Returns
 * one entry per malformed-block warning (the block is dropped, never preserved).
 */
export function applyVariantNotes(tree: Tree, plan: Plan): VariantNotesWarning[] {
  const warnings: VariantNotesWarning[] = [];
  for (const r of plan.records) {
    const existing = tree.read(r.path);
    if (existing === null || !isGeneratedRecord(existing)) continue;
    const extracted = extractVariantNotes(existing);
    for (const warning of extracted.warnings) warnings.push({ path: r.path, warning });
    if (extracted.block !== null) r.content = injectVariantNotes(r.content, extracted.block);
  }
  return warnings;
}

// ---------------------------------------------------------------------------
// SLR evaluation (validate-templates check SLR)
// ---------------------------------------------------------------------------

export type SlrRule = "coverage" | "parity" | "leak" | "owner" | "owner-agent";

export interface SlrFinding {
  rule: SlrRule;
  /** "common" or a co-* variant. */
  variant: string;
  path: string;
  /** Skill (or record) name used in grouped report lines. */
  name: string;
  message: string;
}

function agentNames(tree: Tree, rel: string): string[] {
  return walkFiles(tree, rel)
    .filter((f) => f.endsWith(".md"))
    .map((f) => f.slice(f.lastIndexOf("/") + 1).replace(/\.md$/, ""));
}

export interface SlrResult {
  findings: SlrFinding[];
  checkedSkills: number;
  plan: Plan;
}

/**
 * Evaluate the four SLR rules over a template tree (design 4.6):
 *  coverage: every active skill has a record in its own or the common record directory;
 *  parity: every generated record reproduces byte for byte (and no orphan generated record exists);
 *  leak: no record file carries an L0-internal reference;
 *  owner: every skill resolves an owner (D5) and the owner exists as an agent.
 */
export function evaluateSlr(tree: Tree, ownerMap: OwnerMap): SlrResult {
  const findings: SlrFinding[] = [];
  const plan = planTemplateRecords(tree, ownerMap);
  // Same preservation choke point as main() (v1.5.0, T-20261214-005): both gates must agree.
  const notesWarnings = applyVariantNotes(tree, plan);
  const warningsByPath = new Map<string, string[]>();
  for (const w of notesWarnings) {
    const list = warningsByPath.get(w.path) ?? [];
    list.push(w.warning);
    warningsByPath.set(w.path, list);
  }
  const variants = templateVariants(tree);
  const commonDir = `templates/common/${RECORD_DIR}`;
  const rosterBase = new Set<string>([...agentNames(tree, "agents"), ...agentNames(tree, "templates/common/agents")]);
  // A common skill is delivered to every project, so its owner must exist in the common roster
  // (templates/common/agents: pm and the common skill-owner agents). Variant-only and L0 root
  // agents do not count (common-agents design 2026-11-12, CA-1, D4). Variant-own skills use the
  // variant + common + workspace roster.
  const commonRoster = new Set<string>(agentNames(tree, "templates/common/agents"));
  let checkedSkills = 0;

  const groups: Array<{ variant: string; skills: SkillDir[] }> = [
    { variant: "common", skills: listSkillDirs(tree, "templates/common/skills") },
    ...variants.map((v) => ({ variant: v, skills: listSkillDirs(tree, `templates/${v}/skills`) })),
  ];

  for (const g of groups) {
    const ownDir = `templates/${g.variant}/${RECORD_DIR}`;
    const roster = new Set<string>(g.variant === "common" ? commonRoster : rosterBase);
    if (g.variant !== "common") for (const n of agentNames(tree, `templates/${g.variant}/agents`)) roster.add(n);
    for (const s of g.skills) {
      checkedSkills++;
      const fm = parseSkillFrontmatter(tree.read(s.skillMd));
      const status = statusOf(fm, "");
      const hasRecord = tree.exists(`${ownDir}/${s.name}.md`) || tree.exists(`${commonDir}/${s.name}.md`);
      if (status === "active" && !hasRecord) {
        findings.push({
          rule: "coverage",
          variant: g.variant,
          path: `${ownDir}/${s.name}.md`,
          name: s.name,
          message: `${g.variant}: no lifecycle record for active skill ${s.name}`,
        });
      }
      const owner = resolveOwner({ variant: g.variant, skill: s.name, frontmatter: fm, ownerMap });
      if (!owner.ok) {
        findings.push({ rule: "owner", variant: g.variant, path: s.skillMd, name: s.name, message: owner.reason });
      } else if (!roster.has(owner.owner)) {
        findings.push({
          rule: "owner-agent",
          variant: g.variant,
          path: s.skillMd,
          name: s.name,
          message:
            g.variant === "common"
              ? `common/${s.name}: owner "${owner.owner}" is not in the common roster (templates/common/agents)`
              : `${g.variant}/${s.name}: owner "${owner.owner}" is not an agent in the variant, common, or workspace roster`,
        });
      }
    }
  }

  for (const f of checkPlan(tree, plan, templateRecordDirs(tree))) {
    if (f.kind === "missing") continue; // reported by coverage when the skill is active
    const noteWarnings = warningsByPath.get(f.path);
    findings.push({
      rule: "parity",
      variant: f.group.startsWith("templates/") ? f.group.split("/")[1] : f.group,
      path: f.path,
      name: f.skill,
      message:
        noteWarnings !== undefined
          ? `${f.path}: variant-notes block ${noteWarnings.join("; ")}; dropped — fix the markers and re-run`
          : f.kind === "stale"
            ? `${f.path} differs from the regenerated record — run bun scripts/generate-skill-lifecycle-records.ts --write (never hand-edit a generated record)`
            : `${f.path} carries the generated marker but no skill produces it`,
    });
  }
  for (const p of plan.problems) {
    // Owner problems are already reported by the owner rule; keep any other generation problem visible.
    if (!/^no owner for /.test(p.message))
      findings.push({ rule: "parity", variant: p.group, path: p.skill, name: p.skill, message: p.message });
  }

  for (const dir of templateRecordDirs(tree)) {
    for (const e of tree.readDir(dir)) {
      if (e.isDir || !e.name.endsWith(".md")) continue;
      const path = `${dir}/${e.name}`;
      const content = tree.read(path) ?? "";
      const bad = content.split("\n").find((l) => isInternalRef(l));
      if (bad !== undefined) {
        findings.push({
          rule: "leak",
          variant: dir.split("/")[1],
          path,
          name: e.name.replace(/\.md$/, ""),
          message: `${path} references an L0-internal artifact that does not resolve in a project: "${bad.trim().slice(0, 80)}"`,
        });
      }
    }
  }
  return { findings, checkedSkills, plan };
}

export interface SlrFlag {
  enforce: boolean;
}

export function parseEnforcementFlag(raw: string | null): SlrFlag {
  if (raw === null || raw.trim() === "") return { enforce: false };
  const v = JSON.parse(raw) as { enforce?: unknown };
  return { enforce: v.enforce === true };
}

export interface SlrGroupedFinding {
  rule: SlrRule;
  variant: string;
  count: number;
  message: string;
}

/** One line per (rule, variant) so a 188-record gap stays readable. */
export function groupSlrFindings(findings: SlrFinding[], listMax = 6): SlrGroupedFinding[] {
  const groups = new Map<string, SlrFinding[]>();
  for (const f of findings) {
    const k = `${f.rule}\u0000${f.variant}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(f);
  }
  const out: SlrGroupedFinding[] = [];
  for (const [k, list] of [...groups.entries()].sort()) {
    const [rule, variant] = k.split("\u0000") as [SlrRule, string];
    const names = list
      .slice(0, listMax)
      .map((f) => f.name)
      .join(", ");
    const more = list.length > listMax ? `, +${list.length - listMax} more` : "";
    out.push({
      rule,
      variant,
      count: list.length,
      message:
        list.length === 1 ? list[0].message : `SLR ${rule}: ${list.length} finding(s) in ${variant} (${names}${more})`,
    });
  }
  return out;
}

export const SLR_FIX: Record<SlrRule, string> = {
  coverage:
    "Run bun scripts/generate-skill-lifecycle-records.ts --write and include the regenerated records in the /sync PR (the SLR gate blocks a sync whose records are missing or stale — never hand-write them)",
  parity:
    "Run bun scripts/generate-skill-lifecycle-records.ts --write to regenerate; drop the generated marker to make a record hand-owned",
  leak: "Remove the L0-internal reference (ADR/DEC/ticket ids, docs/designs|decisions|adr|reports, tickets/) from the record",
  owner: "Add owner: to the SKILL.md frontmatter, or an entry to scripts/data/skill-owner-map.json",
  "owner-agent": "Fix the owner so it names an existing agent (variant, common, or workspace roster)",
};

export interface SlrIssue {
  level: "error" | "warning";
  variant: string;
  check: string;
  message: string;
  fix: string;
}

/**
 * Map SLR findings to validator issues (D11): `enforce` false reports warnings (exit 0), true
 * reports errors (blocking). The flag is an argument so tests never touch the config file.
 */
export function slrIssues(findings: SlrFinding[], enforce: boolean): SlrIssue[] {
  return groupSlrFindings(findings).map((g) => ({
    level: enforce ? "error" : "warning",
    variant: g.variant,
    check: `skill-record-${g.rule}`,
    message: g.message,
    fix: SLR_FIX[g.rule],
  }));
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function loadOwnerMap(root: string): OwnerMap {
  const p = join(root, "scripts", "data", "skill-owner-map.json");
  return parseOwnerMap(existsSync(p) ? readFileSync(p, "utf-8") : null);
}

function summarize(plan: Plan): string {
  const byGroup = new Map<string, { projected: number; derived: number }>();
  for (const r of plan.records) {
    const g = byGroup.get(r.group) ?? { projected: 0, derived: 0 };
    g[r.kind]++;
    byGroup.set(r.group, g);
  }
  const lines = [...byGroup.entries()].sort().map(([g, c]) => `  ${g}: ${c.projected} projected, ${c.derived} derived`);
  const projected = plan.records.filter((r) => r.kind === "projected").length;
  lines.push(
    `  total: ${plan.records.length} record(s) (${projected} projected, ${plan.records.length - projected} derived); ${plan.handAuthored.length} hand-authored left alone; ${plan.problems.length} problem(s)`,
  );
  return lines.join("\n");
}

export type RecordHookVerdict = "skip" | "ok" | "fatal" | "warn";

/**
 * dev-sync step 4.51 hook decision: the generator only runs at the workspace root; a failure (an unmapped
 * owner, a leaking record) is fatal in L0 context so a template change that adds a skill without a
 * record never reaches a commit, and a warning elsewhere.
 */
export function recordHookVerdict(opts: {
  isWorkspaceRoot: boolean;
  generatorPresent: boolean;
  exitCode: number | null;
  isL0Context: boolean;
}): RecordHookVerdict {
  if (!opts.isWorkspaceRoot || !opts.generatorPresent) return "skip";
  if (opts.exitCode === 0) return "ok";
  return opts.isL0Context ? "fatal" : "warn";
}

export function main(argv: string[], root: string = ROOT): number {
  const check = argv.includes("--check");
  const write = argv.includes("--write");
  const pi = argv.indexOf("--project");
  const projectArg = pi >= 0 ? argv[pi + 1] : undefined;
  if (pi >= 0 && (!projectArg || projectArg.startsWith("--"))) {
    console.error("--project requires a path");
    return 2;
  }
  if (check && write) {
    console.error("--check and --write are mutually exclusive");
    return 2;
  }
  const ownerMap = loadOwnerMap(root);
  const rootTree = fsTree(root);

  let plan: Plan;
  let baseDir: string;
  let scanDirs: string[];
  let tree: Tree;
  if (projectArg) {
    baseDir = resolve(projectArg);
    tree = fsTree(baseDir);
    const common = new Set(listSkillDirs(rootTree, "templates/common/skills").map((s) => s.name));
    plan = planProjectRecords({ projectTree: tree, commonSkillNames: common, ownerMap });
    scanDirs = [RECORD_DIR];
  } else {
    baseDir = root;
    tree = rootTree;
    plan = planTemplateRecords(tree, ownerMap);
    scanDirs = templateRecordDirs(tree);
  }

  for (const p of plan.problems) console.error(`[PROBLEM] ${p.group}/${p.skill}: ${p.message}`);
  if (plan.problems.length > 0) return 1;

  // Variant-notes preservation (U-20261122-008, design D2): single choke point for
  // --check and --write. For each planned record whose target exists and is a
  // generated record, lift the sanctioned human region out of the on-disk content
  // and inject it into the regenerated content before comparison/write. Keeps
  // --check parity exact for annotated records and leaves renderRecord untouched
  // for the pure projection/derivation tests.
  for (const { path, warning } of applyVariantNotes(tree, plan)) {
    console.error(`[WARN] ${path}: variant-notes block ${warning}; dropped — fix the markers and re-run`);
  }

  if (check) {
    const findings = checkPlan(tree, plan, scanDirs);
    for (const f of findings.slice(0, 40)) console.log(`[${f.kind.toUpperCase()}] ${f.path}`);
    if (findings.length > 40) console.log(`... +${findings.length - 40} more`);
    console.log(summarize(plan));
    console.log(
      findings.length === 0
        ? "generate --check: all generated records reproduce byte for byte"
        : `generate --check: ${findings.length} finding(s)`,
    );
    return findings.length === 0 ? 0 : 1;
  }
  if (write) {
    let written = 0;
    for (const r of plan.records) {
      const abs = join(baseDir, r.path);
      if (existsSync(abs) && readFileSync(abs, "utf-8").replace(/\r\n/g, "\n") === r.content) continue;
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, r.content);
      written++;
    }
    console.log(summarize(plan));
    console.log(`generate --write: wrote ${written} file(s)`);
    return 0;
  }
  console.log("generate (dry run, nothing written):");
  console.log(summarize(plan));
  return 0;
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
