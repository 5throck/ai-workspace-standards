#!/usr/bin/env bun
// @version 1.0.0
/**
 * ui-spec-drift — drift report between the as-built UI spec and the app that
 * exists.
 *
 * The defect this closes: `docs/architecture/ui-spec.md` was reconciled to 81
 * routes in PR #1179, and its only staleness marker is a hand-edited sentence
 * in the header. Nothing compared the document to `app/web-next`, so the next
 * 489 commits would have drifted it exactly as the previous 489 did. The DB
 * side already has a hard guard (`tests/unit/db-schema-doc-drift.test.ts`,
 * PR #1183); this is the UI half, and it is deliberately **WARN-only**: a route
 * inventory legitimately lags a fast-moving screen, and the spec's own proposal
 * (§14 of the document, which this script implements) asks for a warning that
 * runs weekly, not a red build.
 *
 * Three comparisons, all file-system reads — no network, no database, no
 * third-party dependency:
 *
 *   1. Route inventory. Every `app/**\/page.tsx` is a route (route groups `(…)`
 *      stripped, dynamic segments kept). A route the document never names is a
 *      finding; a route the document claims that no `page.tsx` backs is a
 *      finding.
 *   2. Navigation SSOT. `lib/navigation.ts` (`NAV_SECTIONS`, `ADMIN_NAV`) is
 *      compared with the spec's information-architecture section, resolving the
 *      catalog keys through `locales/ko.json` so a mismatch is reported by NAME.
 *   3. Admin console count. The spec's §5 route table vs the admin routes that
 *      exist vs `ADMIN_NAV`, reported by route, never as a bare number.
 *
 * False-positive controls (each one is a real case the document contains):
 *   - **Mentions are documentation; claims are not.** A route is "documented"
 *     if the document names it anywhere (a superseded IA tree still tells a
 *     reader the route exists). A route is a "claim" — the thing that must have
 *     a `page.tsx` behind it — only when the closing as-built inventory names
 *     it, and never when the name sits in that inventory's "what this review did
 *     not fix" register (§13), which names defects, not screens. Same rule as
 *     the DB drift guard: a mention in prose does not describe anything.
 *   - **Dynamic routes cover concrete ones.** `/deals/[id]/[stage]` is the
 *     `page.tsx` behind the document's `/deals/[id]/s1 … s12`; a one-segment
 *     match either direction counts, so the doc's `/process/[stage]` and
 *     `/projects/:id` notations also resolve.
 *   - **Bare segments are the project sub-screens.** The document names the 26
 *     project sub-routes by segment in §6's "주요 하위 화면" line and by full path
 *     elsewhere; both count, so the segment list is expanded under `/projects/[id]`.
 *   - **Abbreviated project paths resolve.** The document writes `/ic-review` for
 *     `/projects/[id]/ic-review` in one redirect row; a single-segment path whose
 *     segment is also claimed under `/projects/[id]` is read as that sub-screen.
 *   - **Redirect stubs are routes.** `/`, `/pipeline`, `/settings`,
 *     `/process/[stage]` and `/admin/business-targets` render no screen but are
 *     real `page.tsx` files; they are detected from source and named in the
 *     output instead of being dropped or reported as missing.
 *   - **Templates are not routes.** A doc token carrying `{…}`, `<…>`, `…` or a
 *     placeholder glued into a segment (`s{n}`) is read as a notation, not as a
 *     path claim.
 *   - **Unknown label is a finding, not a silent skip.** A nav catalog key that
 *     `locales/ko.json` does not resolve is reported by key.
 *
 * Exit codes:
 *   0  always, when findings are printed as WARN (§14's posture, the default)
 *   1  with `--strict`, when at least one finding was reported
 *
 * Usage:
 *   bun scripts/co-newbiz/ui-spec-drift.ts            # WARN — exit 0
 *   bun scripts/co-newbiz/ui-spec-drift.ts --strict    # exit 1 on findings
 *   bun scripts/co-newbiz/ui-spec-drift.ts --json      # machine-readable
 *
 * Wiring (deliberately NOT done in this change — PM's word is required before
 * this becomes blocking): the variant audit hook `scripts/co-newbiz/audit-variant.ts`
 * would call it as a subprocess next to its other `runDriftGate`-family checks —
 * `Bun.spawnSync(["bun", "scripts/co-newbiz/ui-spec-drift.ts"])`, logging the
 * output as an advisory line and NOT folding its exit code into `failed`, so
 * `bun scripts/audit.ts` stays green while the drift stays visible.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..", "..");
const SPEC_FILE = join(ROOT, "docs", "architecture", "ui-spec.md");
const APP_DIR = join(ROOT, "app", "web-next", "app");
const NAV_FILE = join(ROOT, "app", "web-next", "lib", "navigation.ts");
const KO_FILE = join(ROOT, "app", "web-next", "locales", "ko.json");

/** The dynamic-segment test after normalization: `[id]`, `[...slug]` and `[]`. */
const DYNAMIC_SEGMENT = /^\[[^\]]*\]$/;
/** A doc token that is a notation rather than a path (`{id}`, `<seg>`, `s{n}`, `…`). */
const NOTATION = /[{<>…*]/;
/** The closing as-built inventory's heading — the document's claim of the screen set. */
const INVENTORY_HEADING = /^## .*화면 인벤토리/m;
/** The inventory's "what this review did not fix" register — names defects, not screens. */
const REGISTER_HEADING = /^### 13\./m;
/** A page that answers with a redirect and renders nothing. */
const REDIRECT_STUB_SOURCE = /redirect\(/;

export interface NavItem {
  href: string;
  label: string;
}

export interface NavSection {
  label: string;
  items: NavItem[];
}

export interface NavSsot {
  sections: NavSection[];
  admin: NavItem[];
  nonMenu: string[];
}

export interface Finding {
  kind: "route-undocumented" | "route-missing" | "nav" | "admin";
  name: string;
  detail: string;
}

export interface DriftReport {
  appRoutes: string[];
  redirectStubs: string[];
  documented: string[];
  undocumented: string[];
  claims: string[];
  claimedAppRoutes: number;
  missingRoutes: string[];
  navSections: number;
  navSectionLabels: string[];
  navSectionsNamed: number;
  navItems: number;
  adminRoutes: number;
  adminSectionCount: number;
  findings: Finding[];
}

/**
 * Path comparison form: `/projects/:id/` and `/projects/[id]?tab=x` both become
 * `/projects/[]`, so the document, the nav SSOT and the file tree can be
 * compared without agreeing on a notation.
 */
export function normalizeRoute(path: string): string {
  const bare = path.split("?")[0].split("#")[0].trim();
  const segments = bare.split("/").filter((s) => s.length > 0);
  const normalized = segments.map((seg) => {
    if (seg.startsWith("[") && seg.endsWith("]")) return "[]";
    if (seg.startsWith(":") && seg.length > 1) return "[]";
    if (/^\{[A-Za-z][A-Za-z0-9_]*\}$/.test(seg)) return "[]";
    return seg;
  });
  return `/${normalized.join("/")}`;
}

/** A dynamic route matches a concrete path (and vice versa) segment-by-segment. */
export function routeMatches(maybeDynamic: string, concrete: string): boolean {
  const a = maybeDynamic.split("/");
  const b = concrete.split("/");
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] === b[i]) continue;
    if (DYNAMIC_SEGMENT.test(a[i]) || DYNAMIC_SEGMENT.test(b[i])) continue;
    return false;
  }
  return true;
}

/** True when `route` is backed by `appRoutes`, exactly or through a dynamic segment. */
export function isBacked(route: string, appRoutes: string[]): boolean {
  return appRoutes.some((app) => routeMatches(app, route));
}

/**
 * Route path of a `page.tsx` file's directory, relative to the app root.
 * Route groups (`(app)`, `(marketing)`) are not URL segments and are dropped.
 */
export function routeOfPageDir(dir: string): string {
  const segments = dir.split("/").filter((s) => s.length > 0 && !(s.startsWith("(") && s.endsWith(")")) && s !== "app");
  return `/${segments.join("/")}`;
}

/** Every `page.tsx` under the app directory, as route paths, sorted. */
export function enumerateAppRoutes(appDir: string): { routes: string[]; stubs: string[] } {
  const routes: string[] = [];
  const stubs: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (entry.name !== "page.tsx") continue;
      const route = routeOfPageDir(full.slice(appDir.length, full.length - "/page.tsx".length));
      routes.push(route);
      if (isRedirectStubSource(readFileSync(full, "utf8"))) stubs.push(route);
    }
  };
  walk(appDir);
  return { routes: routes.sort(), stubs: stubs.sort() };
}

/** A page renders nothing when it only redirects: `redirect(` and no JSX tag. */
export function isRedirectStubSource(source: string): boolean {
  return REDIRECT_STUB_SOURCE.test(source) && !source.includes("<");
}

/**
 * Route path tokens the document contains, normalized. The document's
 * convention is a backticked path literal; a route written in bare prose is not
 * a token (the conservative direction: it surfaces as a finding the human
 * closes by backticking it or ignoring the warning).
 */
export function routeTokens(markdown: string): string[] {
  const out = new Set<string>();
  for (const match of markdown.matchAll(/`([^`\n]+)`/g)) {
    const raw = match[1].trim();
    if (!raw.startsWith("/")) continue;
    if (NOTATION.test(raw)) continue;
    out.add(normalizeRoute(raw));
  }
  return [...out].sort();
}

/**
 * The document's claims: route tokens inside the closing as-built inventory,
 * minus its "not fixed in this review" register, plus §5's admin route table and
 * the project sub-screens the inventory lists by bare segment under
 * `/projects/[id]` (§6's "주요 하위 화면" line — the parent path is documented
 * there, the 26 children are named by segment).
 */
export function documentedClaims(markdown: string): string[] {
  const inventoryStart = markdown.search(INVENTORY_HEADING);
  const body = inventoryStart >= 0 ? markdown.slice(inventoryStart) : markdown;
  const registerStart = body.search(REGISTER_HEADING);
  const claimsText = registerStart >= 0 ? body.slice(0, registerStart) : body;

  const claims = new Set(withProjectSubscreens(routeTokens(claimsText), claimsText));
  for (const row of adminRows(markdown)) claims.add(row.route);

  // Abbreviated project path: `/ic-review` for `/projects/[id]/ic-review`.
  for (const claim of [...claims]) {
    const segments = claim.split("/").filter((s) => s.length > 0);
    if (segments.length !== 1) continue;
    if (claims.has(`/projects/[]/${segments[0]}`)) claims.delete(claim);
  }
  return [...claims].sort();
}

/** Add `/projects/[id]/<seg>` for every bare segment §6 lists as a sub-screen. */
export function withProjectSubscreens(tokens: string[], text: string): string[] {
  const out = new Set(tokens);
  const subscreenLine = text.split("\n").find((line) => line.includes("주요 하위 화면"));
  if (!subscreenLine) return [...out].sort();
  for (const match of subscreenLine.matchAll(/`([a-z][a-z0-9-]*)`/g)) {
    out.add(normalizeRoute(`/projects/[id]/${match[1]}`));
  }
  return [...out].sort();
}

/** The one-line register the spec keeps of routes it knows are redirect-only. */
function sliceBlock(source: string, marker: string): string {
  const start = source.indexOf(marker);
  if (start < 0) return "";
  const end = source.indexOf("\n];", start);
  return end < 0 ? source.slice(start) : source.slice(start, end + 3);
}

/** `lib/navigation.ts` parsed as data: the nav SSOT the shell renders from. */
export function parseNavSsot(source: string): NavSsot {
  const navBlock = sliceBlock(source, "export const NAV_SECTIONS");
  const sectionLabels: Array<{ label: string; at: number }> = [];
  for (const match of navBlock.matchAll(/^\s*label:\s*"([^"]+)",?\s*$/gm)) {
    sectionLabels.push({ label: match[1], at: match.index ?? 0 });
  }
  const items: Array<{ href: string; label: string; at: number }> = [];
  for (const match of navBlock.matchAll(/\{\s*href:\s*"([^"]+)",\s*label:\s*"([^"]+)"\s*\}/g)) {
    items.push({ href: match[1], label: match[2], at: match.index ?? 0 });
  }
  const sections: NavSection[] = sectionLabels.map((section, index) => {
    const nextAt = sectionLabels[index + 1]?.at ?? Number.MAX_SAFE_INTEGER;
    return {
      label: section.label,
      items: items
        .filter((item) => item.at > section.at && item.at < nextAt)
        .map(({ href, label }) => ({ href, label })),
    };
  });

  const adminBlock = sliceBlock(source, "export const ADMIN_NAV");
  const admin: NavItem[] = [...adminBlock.matchAll(/\{\s*href:\s*"([^"]+)",\s*label:\s*"([^"]+)"\s*\}/g)].map(
    (match) => ({ href: match[1], label: match[2] }),
  );

  const nonMenuBlock = sliceBlock(source, "export const NON_MENU_ROUTES")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
  const nonMenu = [...nonMenuBlock.matchAll(/"(\/[^"]*)"/g)].map((match) => match[1]);

  return { sections, admin, nonMenu };
}

/** Resolve a next-intl catalog key (`nav.inbox`) against the parsed ko catalog. */
export function resolveCatalogKey(catalog: unknown, key: string): string | null {
  let cursor: unknown = catalog;
  for (const part of key.split(".")) {
    if (cursor === null || typeof cursor !== "object") return null;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return typeof cursor === "string" ? cursor : null;
}

/** The inventory's §1 shell paragraph — the spec's own statement of the nav. */
export function informationArchitectureText(markdown: string): string {
  const start = markdown.search(INVENTORY_HEADING);
  if (start < 0) return "";
  const body = markdown.slice(start);
  const registerStart = body.search(REGISTER_HEADING);
  return registerStart >= 0 ? body.slice(0, registerStart) : body;
}

/** One row of §5's admin route table. */
export interface AdminRow {
  route: string;
  notes: string;
}

/** Table cells, ignoring a `|` that sits inside an inline code span (`production|development`). */
export function tableCells(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inCode = false;
  for (const char of line) {
    if (char === "`") inCode = !inCode;
    if (char === "|" && !inCode) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

/** §5's admin table: the document's own admin route/section set. */
export function adminRows(markdown: string): AdminRow[] {
  const section = markdown.indexOf("## 5. Admin Console");
  if (section < 0) return [];
  const body = markdown.slice(section);
  const end = body.indexOf("\n## ", 1);
  const rows: AdminRow[] = [];
  for (const line of (end >= 0 ? body.slice(0, end) : body).split("\n")) {
    const cells = tableCells(line);
    if (cells.length < 5) continue;
    if (!cells[1].startsWith("`/admin")) continue;
    rows.push({ route: normalizeRoute(cells[1].replaceAll("`", "")), notes: cells[3] });
  }
  return rows;
}

/**
 * The comparisons. Pure over already-read inputs so the unit test can pin every
 * rule without touching the real tree.
 */
export function analyze(input: {
  appRoutes: string[];
  redirectStubs: string[];
  markdown: string;
  nav: NavSsot;
  catalog: unknown;
  adminTable: AdminRow[];
}): DriftReport {
  const findings: Finding[] = [];
  const { appRoutes, redirectStubs, markdown, nav, catalog, adminTable } = input;

  // ---- 1. Route inventory -------------------------------------------------
  const mentions = withProjectSubscreens(routeTokens(markdown), markdown);
  const documented = appRoutes.filter((route) =>
    mentions.some((token) => token === route || routeMatches(route, token) || routeMatches(token, route)),
  );
  const undocumented = appRoutes.filter((route) => !documented.includes(route));
  for (const route of undocumented) {
    const stub = redirectStubs.includes(route) ? " (redirect stub)" : "";
    findings.push({
      kind: "route-undocumented",
      name: route,
      detail: `${route}${stub} renders but docs/architecture/ui-spec.md never names it — add it to the closing inventory`,
    });
  }

  const claims = documentedClaims(markdown);
  const claimedAppRoutes = appRoutes.filter((route) => claims.some((claim) => routeMatches(claim, route)));
  const missingRoutes = claims.filter((claim) => !isBacked(claim, appRoutes));
  for (const route of missingRoutes) {
    findings.push({
      kind: "route-missing",
      name: route,
      detail: `${route} is claimed by the spec (inventory or §5 table) but no page.tsx backs it — remove it or build it`,
    });
  }

  // ---- 2. Navigation SSOT -------------------------------------------------
  const ia = informationArchitectureText(markdown);
  const navSectionLabels = nav.sections.map((section) => resolveCatalogKey(catalog, section.label) ?? section.label);
  if (ia.length === 0) {
    findings.push({
      kind: "nav",
      name: "inventory section",
      detail: "the closing inventory section was not found — the nav comparison has nothing to read",
    });
  }
  for (const section of nav.sections) {
    const sectionLabel = resolveCatalogKey(catalog, section.label);
    if (sectionLabel === null) {
      findings.push({
        kind: "nav",
        name: section.label,
        detail: `NAV_SECTIONS section key "${section.label}" does not resolve in locales/ko.json`,
      });
      continue;
    }
    if (!ia.includes(sectionLabel)) {
      findings.push({
        kind: "nav",
        name: sectionLabel,
        detail: `NAV_SECTIONS section "${sectionLabel}" (${section.label}) is not in the spec's information architecture`,
      });
    }
    for (const item of section.items) {
      const itemLabel = resolveCatalogKey(catalog, item.label);
      if (itemLabel === null) {
        findings.push({
          kind: "nav",
          name: item.label,
          detail: `NAV_SECTIONS item "${item.label}" (${item.href}) does not resolve in locales/ko.json`,
        });
        continue;
      }
      if (!ia.includes(itemLabel)) {
        findings.push({
          kind: "nav",
          name: itemLabel,
          detail: `NAV_SECTIONS "${sectionLabel}" does not list "${itemLabel}" (${item.href}) in the spec`,
        });
      }
      if (!documented.includes(normalizeRoute(item.href)) && !claims.includes(normalizeRoute(item.href))) {
        findings.push({
          kind: "nav",
          name: itemLabel,
          detail: `menu entry ${item.href} ("${itemLabel}") is in NAV_SECTIONS but not in the spec`,
        });
      }
    }
  }

  // ---- 3. Admin console ---------------------------------------------------
  const adminRoutes = appRoutes.filter((route) => route === "/admin" || route.startsWith("/admin/"));
  for (const entry of nav.admin) {
    if (isBacked(normalizeRoute(entry.href), appRoutes)) continue;
    findings.push({
      kind: "admin",
      name: entry.href,
      detail: `ADMIN_NAV names ${entry.href} but no page.tsx renders it`,
    });
  }
  const navAdminHrefs = new Set(nav.admin.map((entry) => normalizeRoute(entry.href)));
  for (const route of adminRoutes) {
    if (navAdminHrefs.has(route)) continue;
    if (redirectStubs.includes(route)) continue; // named in the output, not a finding
    findings.push({
      kind: "admin",
      name: route,
      detail: `${route} renders but ADMIN_NAV does not name it — an admin screen nobody can reach from the console`,
    });
  }
  const docSeparate = adminTable.filter((row) => /separate page/i.test(row.notes)).map((row) => row.route);
  const docSections = adminTable.filter(
    (row) => row.route !== "/admin" && !/separate page/i.test(row.notes) && !/redirect/i.test(row.notes),
  );
  for (const section of docSections) {
    if (!navAdminHrefs.has(section.route)) {
      findings.push({
        kind: "admin",
        name: section.route,
        detail: `§5 documents ${section.route} as an AdminConsole section but ADMIN_NAV has no entry for it`,
      });
    }
  }
  const navSectionEntries = nav.admin.filter(
    (entry) =>
      normalizeRoute(entry.href) !== "/admin" &&
      !docSeparate.includes(normalizeRoute(entry.href)) &&
      normalizeRoute(entry.href).startsWith("/admin/"),
  );

  return {
    appRoutes,
    redirectStubs,
    documented,
    undocumented,
    claims,
    claimedAppRoutes: claimedAppRoutes.length,
    missingRoutes,
    navSections: nav.sections.length,
    navSectionLabels,
    navSectionsNamed: navSectionLabels.filter((label) => ia.includes(label)).length,
    navItems: nav.sections.reduce((total, section) => total + section.items.length, 0),
    adminRoutes: adminRoutes.length,
    adminSectionCount: navSectionEntries.length === docSections.length ? docSections.length : -docSections.length,
    findings,
  };
}

function section(title: string): void {
  console.log(`\n${title}`);
}

function main(): never {
  const argv = process.argv.slice(2);
  if (argv.includes("--help")) {
    console.log(
      "usage: bun scripts/co-newbiz/ui-spec-drift.ts [--strict] [--json]\n  --strict  exit 1 when findings are reported (default: WARN, exit 0)",
    );
    process.exit(0);
  }
  const strict = argv.includes("--strict");
  const json = argv.includes("--json");

  const { routes, stubs } = enumerateAppRoutes(APP_DIR);
  const markdown = readFileSync(SPEC_FILE, "utf8");
  const nav = parseNavSsot(readFileSync(NAV_FILE, "utf8"));
  const catalog: unknown = JSON.parse(readFileSync(KO_FILE, "utf8"));
  const report = analyze({
    appRoutes: routes,
    redirectStubs: stubs,
    markdown,
    nav,
    catalog,
    adminTable: adminRows(markdown),
  });

  if (json) {
    console.log(JSON.stringify(report, null, 2));
    process.exit(strict && report.findings.length > 0 ? 1 : 0);
  }

  console.log(`ui-spec drift — docs/architecture/ui-spec.md vs app/web-next (${strict ? "STRICT" : "WARN-only"}):`);
  section("1. Route inventory");
  console.log(
    `  ${report.appRoutes.length} page.tsx routes; ${stubs.length} redirect stubs named (${stubs.join(", ")})`,
  );
  console.log(
    `  ${report.claimedAppRoutes}/${report.appRoutes.length} routes claimed by the closing inventory or §5's admin table`,
  );
  console.log(
    report.undocumented.length === 0
      ? `  ✓ every app route is named by the spec (${report.documented.length}/${report.appRoutes.length})`
      : `  ⚠ ${report.undocumented.length}/${report.appRoutes.length} app routes are never named by the spec`,
  );

  section("2. Navigation SSOT");
  console.log(
    `  NAV_SECTIONS: ${report.navSections} sections (${report.navSectionLabels.join(" / ")}), ${report.navSectionsNamed}/${report.navSections} named in the spec IA; ${report.navItems} menu entries`,
  );
  console.log(
    `  ADMIN_NAV: ${nav.admin.length} entries (${
      nav.admin.filter((entry) => entry.href.startsWith("/admin")).length
    } admin, ${nav.admin.filter((entry) => !entry.href.startsWith("/admin")).length} account link)`,
  );

  section("3. Admin console");
  console.log(
    `  app: ${report.adminRoutes} admin routes; ADMIN_NAV: ${nav.admin.filter((e) => e.href.startsWith("/admin")).length} admin entries; §5 table: ${adminRows(markdown).length} rows`,
  );
  console.log(
    report.adminSectionCount >= 0
      ? `  ✓ admin sections agree: ${report.adminSectionCount} AdminConsole sections`
      : `  ⚠ admin section count disagrees: ${Math.abs(report.adminSectionCount)} in §5 vs the ADMIN_NAV section entries`,
  );

  const byKind = (kind: Finding["kind"]) => report.findings.filter((finding) => finding.kind === kind);
  for (const [title, kind] of [
    ["route inventory", "route-undocumented"],
    ["route inventory", "route-missing"],
    ["navigation", "nav"],
    ["admin console", "admin"],
  ] as const) {
    const list = byKind(kind);
    if (list.length === 0) continue;
    console.log(`\n  [WARN ${title}] ${list.length} finding(s):`);
    for (const finding of list) console.log(`    - ${finding.detail}`);
  }

  console.log(
    `\n${report.appRoutes.length} routes, ${report.documented.length} documented, ${report.findings.length} findings`,
  );
  if (report.findings.length === 0) {
    console.log("ui-spec drift: PASS — the inventory matches the app (WARN-only check; nothing to fix).");
    process.exit(0);
  }
  console.log(
    strict
      ? "ui-spec drift: FAIL --strict — fix the inventory above before this gate is enabled."
      : "ui-spec drift: WARN — exit 0 (run with --strict to fail). The inventory is allowed to lag a screen; fix it in the next docs pass.",
  );
  process.exit(strict ? 1 : 0);
}

if (import.meta.main) main();
