#!/usr/bin/env bun
/**
 * @version 2.1.0
 */
// check-wiki-nav.ts — locale-parameterized wiki navigation chain and sentence-norm
// checker (design 2026-10-23 wiki handbook standard rebuild §3.3 ③; parameterized
// by design 2026-12-19 multilingual coverage §9.2).
//
// Each locale tree under docs/wiki/<locale>/ carries its own `_nav-spec.json`:
// nav tokens (prev/next/first), lane group titles, page-type H2 skeletons, and
// the prose-gate switches. The checker reads that spec instead of hardcoding
// Korean vocabulary.
//
// Checks per tree:
//   (a) Every page ends with a nav row (last non-empty line).
//   (b) Nav chain matches the chain derived from _Sidebar.md group/item order
//       (R1 straight, R2 fork, R3 join, R4 end page `first: Home`) and R5 mutual
//       symmetry holds.
//   (c) Nav link label equals its target slug, and the target page exists.
//   (d) The last page carries the required wrap-up section (covered by the
//       practice page-type H2 spec).
//   (e) Optional prose gates (per spec): em-dash count outside code (ko only
//       by spec), calendar dates outside body exemptions, and the per-page-type
//       required H2 sections in fixed order.
//
// Usage:
//   bun scripts/co-newbiz/check-wiki-nav.ts                       # every registry locale tree
//   bun scripts/co-newbiz/check-wiki-nav.ts --locale ja           # one locale
//   bun scripts/co-newbiz/check-wiki-nav.ts --dir=docs/wiki/en    # explicit folder
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { die } from "../lib/error-handling.ts";
import { parseFrontmatter, parseSidebarGroups } from "./sync-wiki-projection.ts";

const ROOT = resolve(import.meta.dir, "..", "..");
const WIKI_ROOT = join(ROOT, "docs", "wiki");
const REGISTRY_PATH = join(ROOT, "app", "web-next", "i18n", "locales.json");

// ── Spec ──

export type PageType = "how-to" | "narrative" | "practice" | "reference";

export interface H2Spec {
  /** Required sections in fixed top-to-bottom order. */
  required: string[];
  /** Optional section allowed only between `slotBetween[0]` and `slotBetween[1]`. */
  slotted?: string;
  slotBetween?: [string, string];
}

export interface NavTokens {
  prev: string;
  next: string;
  first: string;
}

export interface NavSpec {
  version: number;
  locale?: string;
  home: string;
  navTokens: NavTokens;
  laneGroupTitles: string[];
  forbidProseEmDashes?: boolean;
  forbidCalendarDatesInBody?: boolean;
  dateExemptPrefixes?: string[];
  pageTypes: Record<PageType, H2Spec>;
}

export function validateNavSpec(spec: unknown, label = "_nav-spec.json"): NavSpec {
  const s = spec as Partial<NavSpec> | null;
  const fail = (msg: string): never => {
    throw new Error(`${label}: ${msg}`);
  };
  if (!s || typeof s !== "object") fail("spec must be a JSON object");
  if (s!.version !== 1) fail("version must be 1");
  const home = typeof s!.home === "string" ? s!.home.trim() : "";
  if (!home) fail("home must be a non-empty string");
  const tokens = s!.navTokens;
  if (
    !tokens ||
    typeof tokens.prev !== "string" ||
    typeof tokens.next !== "string" ||
    typeof tokens.first !== "string" ||
    !tokens.prev.trim() ||
    !tokens.next.trim() ||
    !tokens.first.trim()
  )
    fail("navTokens must carry non-empty prev/next/first strings");
  if (new Set([tokens!.prev, tokens!.next, tokens!.first]).size !== 3) fail("navTokens must be distinct");
  if (
    !Array.isArray(s!.laneGroupTitles) ||
    s!.laneGroupTitles.length !== 2 ||
    s!.laneGroupTitles.some((t) => typeof t !== "string" || !t.trim())
  )
    fail("laneGroupTitles must be an array of two non-empty strings");
  const types = s!.pageTypes as Partial<Record<PageType, H2Spec>> | undefined;
  if (!types || typeof types !== "object") fail("pageTypes must be an object");
  for (const key of ["how-to", "narrative", "practice", "reference"] as const) {
    const entry = types![key];
    if (!entry || !Array.isArray(entry.required) || entry.required.some((r) => typeof r !== "string" || !r.trim()))
      fail(`pageTypes.${key}.required must be a string array`);
    if (entry?.slotted !== undefined || entry?.slotBetween !== undefined) {
      if (typeof entry.slotted !== "string" || !entry.slotted.trim())
        fail(`pageTypes.${key}.slotted must be a non-empty string when present`);
      if (
        !Array.isArray(entry.slotBetween) ||
        entry.slotBetween.length !== 2 ||
        entry.slotBetween.some((x) => typeof x !== "string")
      )
        fail(`pageTypes.${key}.slotBetween must be a two-string tuple when present`);
    }
  }
  if (
    s!.dateExemptPrefixes !== undefined &&
    (!Array.isArray(s!.dateExemptPrefixes) || s!.dateExemptPrefixes.some((p) => typeof p !== "string"))
  )
    fail("dateExemptPrefixes must be a string array when present");
  return s as NavSpec;
}

export function loadNavSpec(dirAbs: string): NavSpec {
  const path = join(dirAbs, "_nav-spec.json");
  if (!existsSync(path)) throw new Error(`missing nav spec ${path}`);
  return validateNavSpec(JSON.parse(readFileSync(path, "utf-8")), `${dirAbs}/_nav-spec.json`);
}

// ── Page type (design §2.1 — numeric prefix table, no hardcoded page list) ──

export function pageType(slug: string): PageType | null {
  if (slug === "Home") return "narrative";
  const m = slug.match(/^(\d+)/);
  if (!m) return null;
  const n = Number.parseInt(m[1], 10);
  if (
    (n >= 20 && n <= 23) ||
    (n >= 30 && n <= 34) ||
    (n >= 40 && n <= 45) ||
    (n >= 50 && n <= 56) ||
    (n >= 95 && n <= 99)
  )
    return "how-to";
  if (n === 10 || n === 11) return "narrative";
  if (n === 1 || n === 90 || n === 91) return "practice";
  if (n === 2 || n === 3 || n === 4 || n === 12 || n === 60 || n === 70 || n === 80 || n === 81 || n === 82)
    return "reference";
  return null;
}

// ── Chain derivation (R1–R5) ──

export interface NavExpectation {
  /** Expected prev targets (sidebar order). */
  prev: string[];
  /** Expected next targets (sidebar order). */
  next: string[];
  /** R4 end page only: expected `first:` target (home). */
  first: string | null;
}

export interface DerivedChain {
  /** Reading order (home first, then _Sidebar.md groups/items in order). */
  order: string[];
  expect: Map<string, NavExpectation>;
  errors: string[];
}

const stripGroupNumber = (title: string): string => title.replace(/^\d+\.\s*/, "").trim();

/**
 * Derive the reading chain from _Sidebar.md (R1 home + groups in order; R2 fork
 * from the last item before the two lane groups to both entrance pages; R3 join
 * from both lane exits to the first item of the group after the lanes; R4 the
 * last page has no next and carries `first: Home`). Lane group titles come from
 * the locale's `_nav-spec.json`.
 */
export function deriveChainFromSidebar(
  sidebarRaw: string,
  existingSlugs: ReadonlySet<string>,
  spec: Pick<NavSpec, "home" | "laneGroupTitles">,
): DerivedChain {
  const errors: string[] = [];
  const sidebar = parseSidebarGroups(sidebarRaw, existingSlugs);
  errors.push(...sidebar.errors);

  const home = spec.home;
  const flat = sidebar.groups.flatMap((g) => g.items.map((i) => i.slug));
  const order = [home, ...flat];

  // R1 straight chain edges.
  const edges = new Set<string>();
  const addEdge = (a: string, b: string) => edges.add(`${a}→${b}`);
  const dropEdge = (a: string, b: string) => edges.delete(`${a}→${b}`);
  for (let i = 0; i < order.length - 1; i++) addEdge(order[i], order[i + 1]);

  const laneTitles = spec.laneGroupTitles;
  const laneIdx = laneTitles.map((t) => sidebar.groups.findIndex((g) => stripGroupNumber(g.group) === t));
  laneIdx.forEach((idx, i) => {
    if (idx < 0) {
      errors.push(
        `_Sidebar.md — lane anchor group not found: "${laneTitles[i]}" (R${i + 2} derivation impossible — if the group title changed, update _nav-spec.json laneGroupTitles)`,
      );
    }
  });
  if (laneIdx[0] >= 0 && laneIdx[1] >= 0 && laneIdx[1] !== laneIdx[0] + 1) {
    errors.push(
      `_Sidebar.md — the two lane groups (${laneTitles.join(", ")}) are not adjacent (R2/R3 require the parallel structure)`,
    );
  }

  if (laneIdx[0] >= 0 && laneIdx[1] === laneIdx[0] + 1) {
    const laneGroups = [sidebar.groups[laneIdx[0]], sidebar.groups[laneIdx[1]]];
    const entrances = laneGroups.map((g) => g.items[0]?.slug);
    const exit1 = laneGroups[0].items.at(-1)?.slug;
    const exit2 = laneGroups[1].items.at(-1)?.slug;
    const fork = laneIdx[0] > 0 ? sidebar.groups[laneIdx[0] - 1].items.at(-1)?.slug : undefined;
    const join = sidebar.groups[laneIdx[1] + 1]?.items[0]?.slug;
    if (!fork || !join || entrances.some((e) => !e) || !exit1 || !exit2) {
      errors.push("_Sidebar.md — lane groups are empty; cannot derive fork/join structure (R2/R3)");
    } else if (new Set([fork, ...entrances, exit1, exit2, join]).size !== 6) {
      errors.push(
        `_Sidebar.md — fork/join anchor pages overlap (R2/R3): fork=${fork} entrances=${entrances.join("/")} exits=${exit1}/${exit2} join=${join}`,
      );
    } else {
      // R2: replace "lane1 exit → lane2 entrance" with "fork → lane2 entrance".
      dropEdge(exit1, entrances[1]);
      addEdge(fork, entrances[1]);
      // R3: lane1 exit → join.
      addEdge(exit1, join);
    }
  }

  const idxOf = new Map(order.map((s, i) => [s, i] as const));
  const nextMap = new Map<string, string[]>();
  const prevMap = new Map<string, string[]>();
  const push = (map: Map<string, string[]>, key: string, value: string) => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };
  for (const edge of edges) {
    const [from, to] = edge.split("→");
    if (!idxOf.has(from) || !idxOf.has(to)) continue;
    push(nextMap, from, to);
    push(prevMap, to, from);
  }
  const byOrder = (a: string, b: string) => idxOf.get(a)! - idxOf.get(b)!;
  for (const list of nextMap.values()) list.sort(byOrder);
  for (const list of prevMap.values()) list.sort(byOrder);

  const expect = new Map<string, NavExpectation>();
  for (const slug of order) {
    expect.set(slug, { prev: prevMap.get(slug) ?? [], next: nextMap.get(slug) ?? [], first: null });
  }
  const last = order.at(-1);
  if (last) expect.get(last)!.first = home;

  return { order, expect, errors };
}

// ── Nav row parsing ──

export interface NavLink {
  label: string;
  target: string;
}
export type NavSegmentKind = "prev" | "next" | "first";
export interface NavSegment {
  kind: NavSegmentKind;
  links: NavLink[];
}
export interface NavRow {
  segments: NavSegment[];
}

const NAV_LINK_RE = /^\[([^\]]+)\]\(([^)]+\.md)\)$/;
const KIND_RANK: Record<NavSegmentKind, number> = { prev: 0, next: 1, first: 2 };

function tokenKindMap(tokens: NavTokens): Map<string, NavSegmentKind> {
  return new Map([
    [tokens.prev, "prev"],
    [tokens.next, "next"],
    [tokens.first, "first"],
  ]);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Parse one nav row line in the locale's token vocabulary; null when malformed. */
export function parseNavRow(line: string, tokens: NavTokens): NavRow | null {
  const kinds = tokenKindMap(tokens);
  const tokenRe = new RegExp(`^(${[...kinds.keys()].map(escapeRegExp).join("|")}):\\s*(.+)$`);
  const segments: NavSegment[] = [];
  for (const piece0 of line.split("|")) {
    const m = piece0.trim().match(tokenRe);
    if (!m) return null;
    const links: NavLink[] = [];
    for (const link0 of m[2].split("·")) {
      const lm = link0.trim().match(NAV_LINK_RE);
      if (!lm) return null;
      links.push({ label: lm[1], target: lm[2] });
    }
    segments.push({ kind: kinds.get(m[1])!, links });
  }
  return segments.length > 0 ? { segments } : null;
}

/** Whether a line looks like a nav row in the given token vocabulary. */
export function looksLikeNavRow(line: string, tokens: NavTokens): boolean {
  const t = line.trim();
  const prefixRe = new RegExp(`^(?:${[tokens.prev, tokens.next, tokens.first].map(escapeRegExp).join("|")}):`);
  return prefixRe.test(t) && /\]\([^)\s]+\.md\)/.test(t);
}

const segmentTargets = (row: NavRow, kind: NavSegmentKind): string[] =>
  row.segments.filter((s) => s.kind === kind).flatMap((s) => s.links.map((l) => l.target.replace(/\.md$/, "")));

// ── Body scanning (fence-aware) and prose gates ──

export interface BodyLine {
  line: string;
  lineNo: number;
  inFence: boolean;
}

/** Scan body lines marking fence membership (same CommonMark fence rule as extractHeadings). */
export function bodyLines(body: string): BodyLine[] {
  const out: BodyLine[] = [];
  let fence: { char: string; len: number } | null = null;
  for (const [i, line] of body.replace(/\r\n/g, "\n").split("\n").entries()) {
    const mark = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (mark) {
      const char = mark[1][0];
      if (fence === null) fence = { char, len: mark[1].length };
      else if (fence.char === char && mark[1].length >= fence.len) fence = null;
      out.push({ line, lineNo: i + 1, inFence: true });
      continue;
    }
    out.push({ line, lineNo: i + 1, inFence: fence !== null });
  }
  return out;
}

export interface H2Section {
  text: string;
  lineNo: number;
}

/** Collect H2 (`##`) sections in document order, excluding fenced code. */
export function h2Sections(body: string): H2Section[] {
  const out: H2Section[] = [];
  for (const { line, lineNo, inFence } of bodyLines(body)) {
    if (inFence) continue;
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m) out.push({ text: m[1], lineNo });
  }
  return out;
}

/** Same three-stage code stripping as validate-md-language.ts while preserving line breaks and columns. */
export function stripCodePreservingLines(content: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, " ");
  return content
    .replace(/```[\s\S]*?```/g, blank)
    .replace(/``[\s\S]*?``/g, blank)
    .replace(/`[^`]+`/g, blank);
}

export interface TextViolation {
  lineNo: number;
  snippet: string;
  rule: string;
}

const EM_DASH_RE = /[—―]/;

/** E1–E3: em dashes in prose outside backticks/fences. */
export function findEmDashViolations(body: string): TextViolation[] {
  const out: TextViolation[] = [];
  for (const [i, line] of stripCodePreservingLines(body).split("\n").entries()) {
    const col = line.search(EM_DASH_RE);
    if (col >= 0) out.push({ lineNo: i + 1, snippet: line.slice(Math.max(0, col - 12), col + 13).trim(), rule: "E1" });
  }
  return out;
}

/** D1 calendar date patterns: YYYY-MM-DD / YYYY-MM / Korean YYYY년. */
const DATE_RES = [/\b\d{4}-\d{2}-\d{2}\b/g, /\b\d{4}-\d{2}\b/g, /\d{4}년/g];

/** D1: calendar dates in body (frontmatter excluded, code spans exempt). */
export function findDateViolations(body: string): TextViolation[] {
  const out: TextViolation[] = [];
  for (const [i, line] of stripCodePreservingLines(body).split("\n").entries()) {
    const hits = new Set<string>();
    for (const re of DATE_RES) {
      re.lastIndex = 0;
      for (const m of line.matchAll(re)) hits.add(m[0]);
    }
    if (hits.size > 0) out.push({ lineNo: i + 1, snippet: [...hits].join(", "), rule: "D1" });
  }
  return out;
}

/** Per-page-type required H2 existence, fixed order and optional slot. */
export function checkH2Vocabulary(
  slug: string,
  type: PageType,
  sections: H2Section[],
  at: (bodyLine: number) => string,
  spec: Pick<NavSpec, "pageTypes"> = {
    pageTypes: {
      "how-to": { required: [] },
      narrative: { required: [] },
      practice: { required: [] },
      reference: { required: [] },
    },
  },
): string[] {
  const findings: string[] = [];
  const h2 = spec.pageTypes[type];

  const lineOf = (text: string): number | null => {
    const hits = sections.filter((s) => s.text === text);
    if (hits.length > 1) {
      findings.push(`${at(hits[1].lineNo)} — H2 "${text}" appears more than once (one per page, no variants)`);
    }
    return hits.length > 0 ? hits[0].lineNo : null;
  };

  const anchors = new Map<string, number>();
  let lastFound: number | null = null;
  for (const text of h2.required) {
    const ln = lineOf(text);
    if (ln === null) {
      findings.push(`${slug}.md — ${type} page is missing required H2 section "${text}"`);
      continue;
    }
    anchors.set(text, ln);
    if (lastFound !== null && ln <= lastFound) {
      findings.push(`${at(ln)} — H2 "${text}" is out of order (required order: ${h2.required.join(" → ")})`);
    }
    lastFound = ln;
  }

  if (h2.slotted && h2.slotBetween) {
    const [lo, hi] = h2.slotBetween;
    const slotHits = sections.filter((s) => s.text === h2.slotted);
    if (slotHits.length > 1) {
      findings.push(`${at(slotHits[1].lineNo)} — H2 "${h2.slotted}" appears more than once`);
    }
    if (slotHits.length >= 1) {
      const loLine = anchors.get(lo);
      const hiLine = anchors.get(hi);
      if (loLine !== undefined && hiLine !== undefined) {
        const ln = slotHits[0].lineNo;
        if (!(ln > loLine && ln < hiLine)) {
          findings.push(`${at(ln)} — H2 "${h2.slotted}" must appear between "${lo}" and "${hi}"`);
        }
      }
    }
  }
  return findings;
}

// ── Full check ──

/** Check one wiki tree and return findings (empty = pass). */
export function runChecks(dirAbs: string, displayDir: string, specOverride?: NavSpec): string[] {
  const findings: string[] = [];
  const spec = specOverride ?? loadNavSpec(dirAbs);
  const tokens = spec.navTokens;
  const files = readdirSync(dirAbs)
    .filter((f) => f.endsWith(".md") && f !== "_Sidebar.md" && f !== "_Footer.md")
    .sort();
  const slugs = new Set(files.map((f) => f.replace(/\.md$/, "")));

  const sidebarRaw = readFileSync(resolve(dirAbs, "_Sidebar.md"), "utf-8");
  const chain = deriveChainFromSidebar(sidebarRaw, slugs, spec);
  findings.push(...chain.errors);

  for (const slug of slugs) {
    if (!chain.expect.has(slug)) {
      findings.push(
        `${displayDir}/${slug}.md — page is not in _Sidebar.md (cannot derive reading-chain position — R1)`,
      );
    }
  }

  const actualNext = new Map<string, Set<string>>();
  const actualPrev = new Map<string, Set<string>>();

  for (const file of files) {
    const slug = file.replace(/\.md$/, "");
    const raw = readFileSync(resolve(dirAbs, file), "utf-8");
    const offset = frontmatterLineOffset(raw);
    const atLine = (bodyLine: number) => `${displayDir}/${file}:${bodyLine + offset}`;
    const { body } = parseFrontmatter(raw);

    // (a) nav row exists and is the final non-empty line.
    const lines = bodyLines(body);
    const navLineNos = lines.filter((l) => !l.inFence && looksLikeNavRow(l.line, tokens)).map((l) => l.lineNo);
    if (navLineNos.length === 0) {
      findings.push(`${displayDir}/${file} — missing nav row (${tokens.prev}/${tokens.next}/${tokens.first})`);
      continue;
    }
    if (navLineNos.length > 1) {
      findings.push(`${atLine(navLineNos[1])} — more than one nav row in the page (one per page)`);
    }
    const navLineNo = navLineNos[0];
    const lastNonEmpty = (() => {
      const ls = lines.filter((l) => l.line.trim() !== "");
      return ls.at(-1)?.lineNo ?? 0;
    })();
    if (navLineNo !== lastNonEmpty) {
      findings.push(`${atLine(navLineNo)} — nav row must be the page's last non-empty line`);
    }

    const navText = lines.find((l) => l.lineNo === navLineNo)!.line.trim();
    const row = parseNavRow(navText, tokens);
    if (!row) {
      findings.push(
        `${atLine(navLineNo)} — nav row syntax is invalid (expected: ${tokens.prev}: [slug](slug.md) | ${tokens.next}: [slug](slug.md), multiple targets separated by ·)`,
      );
      continue;
    }

    // Segment order: prev → next → first (no duplicates).
    let lastRank = -1;
    for (const seg of row.segments) {
      const rank = KIND_RANK[seg.kind];
      if (rank <= lastRank) {
        findings.push(
          `${atLine(navLineNo)} — nav row segment order must be ${tokens.prev} → ${tokens.next} → ${tokens.first}`,
        );
      }
      lastRank = rank;
    }

    // (c) label = target slug + target exists.
    for (const seg of row.segments) {
      for (const link of seg.links) {
        const targetSlug = link.target.replace(/\.md$/, "");
        if (link.label !== targetSlug) {
          findings.push(
            `${atLine(navLineNo)} — nav link label must equal its target slug: "${link.label}" ≠ ${link.target}`,
          );
        }
        if (!slugs.has(targetSlug)) {
          findings.push(`${atLine(navLineNo)} — nav link target is not a page in this wiki: ${link.target}`);
        }
      }
    }

    const prevTargets = segmentTargets(row, "prev");
    const nextTargets = segmentTargets(row, "next");
    if (!actualNext.has(slug)) actualNext.set(slug, new Set());
    if (!actualPrev.has(slug)) actualPrev.set(slug, new Set());
    for (const t of nextTargets) actualNext.get(slug)!.add(t);
    for (const t of prevTargets) actualPrev.get(slug)!.add(t);

    // (b) chain match.
    const exp = chain.expect.get(slug);
    if (exp) {
      if (JSON.stringify(prevTargets) !== JSON.stringify(exp.prev)) {
        findings.push(
          `${atLine(navLineNo)} — prev chain differs from sidebar derivation: expected [${exp.prev.join(", ")}] actual [${prevTargets.join(", ")}] (R1–R3)`,
        );
      }
      if (JSON.stringify(nextTargets) !== JSON.stringify(exp.next)) {
        findings.push(
          `${atLine(navLineNo)} — next chain differs from sidebar derivation: expected [${exp.next.join(", ")}] actual [${nextTargets.join(", ")}] (R1–R3)`,
        );
      }
      const firstTargets = segmentTargets(row, "first");
      if (exp.first) {
        if (!(firstTargets.length === 1 && firstTargets[0] === exp.first)) {
          findings.push(
            `${atLine(navLineNo)} — end page must carry ${tokens.first}: [${exp.first}](${exp.first}.md) instead of a next target (R4)`,
          );
        }
      } else if (firstTargets.length > 0) {
        findings.push(`${atLine(navLineNo)} — "${tokens.first}:" segment is allowed only on the last page (R4)`);
      }
    }

    // (e) page-type required H2 sections.
    const type = pageType(slug);
    if (!type) {
      findings.push(
        `${displayDir}/${file} — page type cannot be derived from its numeric prefix (how-to/narrative/practice/reference)`,
      );
    } else {
      findings.push(...checkH2Vocabulary(slug, type, h2Sections(body), atLine, { pageTypes: spec.pageTypes }));
    }

    // (e) prose gates per spec.
    if (spec.forbidProseEmDashes !== false) {
      for (const v of findEmDashViolations(body)) {
        findings.push(
          `${atLine(v.lineNo)} — em dash remains in prose outside backticks: …${v.snippet}… (E1–E3: replace with sentence break or colon; backticked screen values are preserved)`,
        );
      }
    }
    const dateExempt = (spec.dateExemptPrefixes ?? []).some((prefix) => slug.startsWith(prefix));
    if (spec.forbidCalendarDatesInBody !== false && !dateExempt) {
      for (const v of findDateViolations(body)) {
        findings.push(
          `${atLine(v.lineNo)} — calendar date in body prose: ${v.snippet} (D1: no calendar dates in body, except backticked screen values / change-history / footer)`,
        );
      }
    }
  }

  // (b) R5 mutual symmetry between actual nav rows.
  for (const [a, nexts] of actualNext) {
    for (const b of nexts) {
      if (!actualPrev.get(b)?.has(a)) {
        findings.push(`${displayDir}/${a}.md — R5 symmetry violation: next includes ${b} but ${b} prev lacks ${a}`);
      }
    }
  }
  for (const [b, prevs] of actualPrev) {
    for (const a of prevs) {
      if (!actualNext.get(a)?.has(b)) {
        findings.push(`${displayDir}/${b}.md — R5 symmetry violation: prev includes ${a} but ${a} next lacks ${b}`);
      }
    }
  }

  return findings;
}

/** Number of frontmatter lines stripped by parseFrontmatter, for file:line reporting. */
export function frontmatterLineOffset(raw: string): number {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) return 0;
  const end = normalized.indexOf("\n---", 4);
  if (end < 0) return 0;
  const afterFence = normalized.indexOf("\n", end + 1) + 1;
  const tail = normalized.slice(afterFence);
  const stripped = tail.replace(/^\n+/, "");
  return afterFence + (tail.length - stripped.length);
}

// ── CLI ──

function registryLocales(): string[] {
  try {
    const raw = JSON.parse(readFileSync(REGISTRY_PATH, "utf-8")) as { locales?: Array<{ code?: string }> };
    return (raw.locales ?? []).map((e) => e.code).filter((c): c is string => typeof c === "string" && c.length > 0);
  } catch {
    return [];
  }
}

function dirsForCheck(argv: string[]): Array<{ dirAbs: string; displayDir: string; label: string }> {
  const eqDir = argv.find((a) => a.startsWith("--dir="));
  const iDir = argv.indexOf("--dir");
  const dirArg = eqDir ? eqDir.slice("--dir=".length) : iDir >= 0 ? argv[iDir + 1] : undefined;
  if (dirArg) {
    const displayDir = dirArg.replace(/\/$/, "");
    return [{ dirAbs: resolve(ROOT, dirArg), displayDir, label: displayDir }];
  }
  const eqLocale = argv.find((a) => a.startsWith("--locale="));
  const iLocale = argv.indexOf("--locale");
  const localeArg = eqLocale ? eqLocale.slice("--locale=".length) : iLocale >= 0 ? argv[iLocale + 1] : undefined;
  const codes = localeArg ? [localeArg] : registryLocales().filter((code) => existsSync(join(WIKI_ROOT, code)));
  if (codes.length === 0) die("no wiki locale directories found under docs/wiki/");
  return codes.map((code) => ({
    dirAbs: join(WIKI_ROOT, code),
    displayDir: `docs/wiki/${code}`,
    label: code,
  }));
}

async function main() {
  const targets = dirsForCheck(process.argv.slice(2));
  let total = 0;
  for (const target of targets) {
    let findings: string[];
    try {
      findings = runChecks(target.dirAbs, target.displayDir);
    } catch (e) {
      die(`cannot check wiki folder ${target.dirAbs}: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (findings.length > 0) {
      total += findings.length;
      console.error(
        `[check-wiki-nav] ${target.label}: failed ${findings.length} finding(s) — fix the source (${target.displayDir}/) and re-run:`,
      );
      for (const f of findings) console.error(`  - ${f}`);
    } else {
      console.log(`[check-wiki-nav] ${target.label}: passed — nav chain (R1–R5), label=slug, H2 skeleton, prose gates`);
    }
  }
  if (total > 0) {
    die(`validation failed: ${total} finding(s) — fix the file:line findings above (do not relax the checker)`);
  }
}

if (import.meta.main) {
  await main();
}
