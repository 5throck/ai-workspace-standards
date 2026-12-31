#!/usr/bin/env bun
// @version 1.2.1
/**
 * migrate-positional-placeholders — deterministic batch-G codemod for the
 * positional `{pN}` placeholder rename (ADR-0230 / design
 * 2026-12-17-locale-g-positional-placeholders-design). Reads a frozen
 * key→semantic-name map per batch (`scripts/co-newbiz/placeholder-renames/*.json`)
 * and rewrites:
 *   1. both locale catalogs (`app/web-next/locales/{ko,en}.json`) — only the
 *      mapped keys, preserving JSON formatting and proving byte-for-byte
 *      reversibility of everything except the placeholder identifiers;
 *   2. production call sites via the TypeScript AST — `useTranslations` /
 *      `getTranslations` bindings are resolved per lexical scope, and every
 *      `{ pN: ... }` parameter property of a mapped key is renamed (including
 *      multi-line objects and `as never` wrappers);
 *   3. test expectations in `tests/**` — source-reading regex/string snippets
 *      that embed `t("leaf", { pN: ... })` (and translator aliases tg/tr/tp/
 *      tc/tk) bindings and literal catalog expectations (exact values or
 *      unique substrings of the old ko/en value).
 *
 * v1.1.0 (2026-12-17, batch G2 pages): resolves full dotted key literals
 * (`t("pages.deals.loadMore", …)`) even from root-scoped `useTranslations()`
 * bindings, resolves embedded full catalog keys, and recognizes translator
 * aliases in embedded test snippets.
 *
 * v1.2.0 (2026-12-17, batch G3 components): honors optional map
 * `ignoreEmbeddedLeaves` (cross-namespace leaf collisions, e.g. unmigrated
 * `stages.s5.stage.deleteP1` vs migrated components leaf) and never resolves a
 * bare `{pN}` placeholder literal as a catalog-value substring.
 *
 * Usage:
 *   bun scripts/co-newbiz/migrate-positional-placeholders.ts --map <map.json>            # dry run
 *   bun scripts/co-newbiz/migrate-positional-placeholders.ts --map <map.json> --write    # apply
 *   bun scripts/co-newbiz/migrate-positional-placeholders.ts --map <map.json> --check    # fail if pending/unresolved
 *
 * Never touches keys outside the map; fails loud on an unresolved call site,
 * a missing placeholder mapping, a catalog key absent from either locale, or
 * a leftover positional placeholder in a mapped namespace.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
// TypeScript 5.9 compiler API lives under app/web-next/node_modules (the root
// devDependency is TypeScript 7, whose classic compiler API is not exposed);
// same path import as locale-union-lint.ts / locale-format-lint.ts.
import ts from "../../app/web-next/node_modules/typescript-legacy/lib/typescript.js";

interface DynamicCallSite {
  file: string;
  namespace: string;
  map: Record<string, string>;
  note?: string;
}

interface RenameMapFile {
  batch: string;
  description?: string;
  namespaces: string[];
  keys: Record<string, Record<string, string>>;
  dynamicCallSites?: DynamicCallSite[];
  /** Leaf names whose embedded test snippet must stay untouched (they collide with an unmigrated namespace). */
  ignoreEmbeddedLeaves?: string[];
}

type Catalog = Record<string, unknown>;

const ROOT = join(import.meta.dirname, "..", "..");
const LOCALES = ["ko", "en"] as const;
const SCAN_ROOTS = [
  "app/web-next/components",
  "app/web-next/app",
  "app/web-next/lib",
  "tests",
  "scripts/co-newbiz",
  "mcp",
];
const POSITIONAL_CATALOG_RE = /\{\s*p([1-8])\s*[,}]/;
const POSITIONAL_TOKEN_RE = /(\{\s*)p([1-8])(\s*[,}])/g;
const POSITIONAL_BINDING_RE = /((?:\{|,)\s*)p([1-8])(\s*:)/g;

interface Replacement {
  start: number;
  end: number;
  text: string;
  reason: string;
}

interface FileReport {
  file: string;
  replacements: Replacement[];
}

function parseArgs(argv: string[]): { mapPath: string; write: boolean; check: boolean } {
  const mapIdx = argv.indexOf("--map");
  if (mapIdx < 0 || !argv[mapIdx + 1]) {
    console.error("usage: migrate-positional-placeholders.ts --map <map.json> [--write|--check]");
    process.exit(2);
  }
  return {
    mapPath: argv[mapIdx + 1],
    write: argv.includes("--write"),
    check: argv.includes("--check"),
  };
}

function loadMap(mapPath: string): RenameMapFile {
  const raw = JSON.parse(readFileSync(mapPath, "utf8")) as RenameMapFile;
  if (!raw.batch || !Array.isArray(raw.namespaces) || !raw.keys) {
    throw new Error(`invalid map file: ${mapPath}`);
  }
  for (const [key, mapping] of Object.entries(raw.keys)) {
    if (!raw.namespaces.some((ns) => key.startsWith(`${ns}.`))) {
      throw new Error(`key ${key} is outside the map namespaces`);
    }
    for (const p of Object.keys(mapping)) {
      if (!/^p[1-8]$/.test(p)) throw new Error(`invalid placeholder ${p} in ${key}`);
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(mapping[p])) {
        throw new Error(`invalid semantic name ${mapping[p]} in ${key}`);
      }
    }
  }
  for (const leaf of raw.ignoreEmbeddedLeaves ?? []) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(leaf)) throw new Error(`invalid ignoreEmbeddedLeaves entry ${leaf}`);
  }
  return raw;
}

function readCatalog(locale: string): Catalog {
  return JSON.parse(readFileSync(join(ROOT, "app/web-next/locales", `${locale}.json`), "utf8")) as Catalog;
}

function valueAt(catalog: Catalog, key: string): string {
  const value = key.split(".").reduce<unknown>((acc, part) => (acc as Catalog | undefined)?.[part], catalog);
  if (typeof value !== "string") throw new Error(`catalog key not found: ${key}`);
  return value;
}

function setValueAt(catalog: Catalog, key: string, value: string): void {
  const parts = key.split(".");
  let node = catalog;
  for (const part of parts.slice(0, -1)) {
    const next = node[part];
    if (!next || typeof next !== "object") throw new Error(`catalog parent missing for ${key}`);
    node = next as Catalog;
  }
  node[parts[parts.length - 1]] = value;
}

function renameCatalogPlaceholders(value: string, mapping: Record<string, string>): string {
  return value.replace(POSITIONAL_TOKEN_RE, (whole, prefix: string, num: string, suffix: string) => {
    const name = mapping[`p${num}`];
    if (!name) throw new Error(`unmapped placeholder p${num} in: ${value}`);
    return `${prefix}${name}${suffix}`;
  });
}

function restoreCatalogPlaceholders(value: string, mapping: Record<string, string>): string {
  let out = value;
  for (const [p, name] of Object.entries(mapping)) {
    out = out.replace(new RegExp(`(\\{\\s*)${name}(\\s*[,}])`, "g"), `$1${p}$2`);
  }
  return out;
}

function rewriteCatalogs(map: RenameMapFile): {
  updated: Record<string, Catalog>;
  oldValues: Record<string, Record<string, string>>;
  newValues: Record<string, Record<string, string>>;
} {
  const oldValues: Record<string, Record<string, string>> = {};
  const newValues: Record<string, Record<string, string>> = {};
  const updated: Record<string, Catalog> = {};
  for (const locale of LOCALES) {
    const original = readCatalog(locale);
    const catalog = structuredClone(original);
    for (const [key, mapping] of Object.entries(map.keys)) {
      const before = valueAt(original, key);
      const placeholders = [...before.matchAll(POSITIONAL_TOKEN_RE)].map((m) => `p${m[2]}`);
      const needed = [...new Set(placeholders)].sort();
      const mapped = Object.keys(mapping).sort();
      if (needed.join(",") !== mapped.join(",")) {
        throw new Error(`${locale} ${key}: placeholders ${needed.join(",")} != map ${mapped.join(",")}`);
      }
      const after = renameCatalogPlaceholders(before, mapping);
      if (restoreCatalogPlaceholders(after, mapping) !== before) {
        throw new Error(`${locale} ${key}: rename is not structurally reversible`);
      }
      if (POSITIONAL_CATALOG_RE.test(after)) throw new Error(`${locale} ${key}: positional placeholder remains`);
      oldValues[key] ??= {};
      oldValues[key][locale] = before;
      newValues[key] ??= {};
      newValues[key][locale] = after;
      setValueAt(catalog, key, after);
    }
    updated[locale] = catalog;
  }
  return { updated, oldValues, newValues };
}

function leafOf(key: string): string {
  return key.slice(key.lastIndexOf(".") + 1);
}

function unwrapExpr(node: ts.Expression): ts.Expression {
  let current = node;
  while (
    ts.isAwaitExpression(current) ||
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function stringLikeText(node: ts.Expression): string | null {
  const expr = unwrapExpr(node);
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
  return null;
}

function walkFiles(dir: string, out: string[]): void {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name === ".git") continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkFiles(full, out);
    else if ([".ts", ".tsx", ".mts", ".cts"].includes(extname(full))) out.push(full);
  }
}

function scriptKind(file: string): ts.ScriptKind {
  return file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
}

interface LiteralContext {
  map: RenameMapFile;
  oldValues: Record<string, Record<string, string>>;
  newValues: Record<string, Record<string, string>>;
  leafMaps: Map<string, LeafResolution>;
}

interface LeafResolution {
  status: "none" | "ok" | "ambiguous";
  mapping?: Record<string, string>;
}

function resolveLeafMap(token: string, ctx: LiteralContext): LeafResolution {
  // Embedded full catalog keys (e.g. `t("pages.deals.loadMore", …)`) resolve
  // directly; short leaf names resolve only when unambiguous across the map.
  const fullKey = ctx.map.keys[token];
  if (fullKey) return { status: "ok", mapping: fullKey };
  const cached = ctx.leafMaps.get(token);
  if (cached !== undefined) return cached;
  const leaf = token.slice(token.lastIndexOf(".") + 1);
  const candidates = Object.entries(ctx.map.keys).filter(([key]) => leafOf(key) === leaf);
  if (candidates.length === 0) {
    const result: LeafResolution = { status: "none" };
    ctx.leafMaps.set(token, result);
    return result;
  }
  if (candidates.length === 1) {
    const result: LeafResolution = { status: "ok", mapping: candidates[0][1] };
    ctx.leafMaps.set(token, result);
    return result;
  }
  const serialized = new Set(candidates.map(([, m]) => JSON.stringify(m)));
  if (serialized.size === 1) {
    const result: LeafResolution = { status: "ok", mapping: candidates[0][1] };
    ctx.leafMaps.set(token, result);
    return result;
  }
  const result: LeafResolution = { status: "ambiguous" };
  ctx.leafMaps.set(token, result);
  return result;
}

function rewriteEmbeddedBindings(text: string, ctx: LiteralContext, unresolved: string[]): string {
  const matches = [...text.matchAll(/(?<![A-Za-z0-9_$])(?:tg|tr|tp|tc|tk|t)\\?\("([A-Za-z0-9_.]+)"/g)];
  if (matches.length === 0) return text;
  const ignoredLeaves = new Set(ctx.map.ignoreEmbeddedLeaves ?? []);
  let out = "";
  let cursor = 0;
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const leaf = m[1];
    if (!leaf.includes(".") && ignoredLeaves.has(leaf)) continue;
    const segmentStart = (m.index ?? 0) + m[0].length;
    const segmentEnd = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
    const before = text.slice(cursor, segmentStart);
    let segment = text.slice(segmentStart, segmentEnd);
    const resolution = resolveLeafMap(leaf, ctx);
    if (resolution.status === "ok" && resolution.mapping) {
      const mapping = resolution.mapping;
      segment = segment.replace(POSITIONAL_BINDING_RE, (whole, prefix: string, num: string, suffix: string) => {
        const name = mapping[`p${num}`];
        return name ? `${prefix}${name}${suffix}` : whole;
      });
    } else if (resolution.status === "ambiguous" && POSITIONAL_BINDING_RE.test(segment)) {
      unresolved.push(`embedded t("${leaf}") binding has no unambiguous batch map`);
    }
    out += before + segment;
    cursor = segmentEnd;
  }
  out += text.slice(cursor);
  return out;
}

function resolveCatalogLiteral(
  text: string,
  ctx: LiteralContext,
  allowedKeys: Set<string>,
): { key: string; mapping: Record<string, string> } | null {
  const exact: string[] = [];
  const substring: string[] = [];
  for (const key of allowedKeys) {
    const byLocale = ctx.oldValues[key];
    if (!byLocale) continue;
    for (const locale of LOCALES) {
      const oldValue = byLocale[locale];
      if (text === oldValue) exact.push(key);
      else if (text.length > 0 && oldValue.includes(text)) substring.push(key);
    }
  }
  for (const candidates of [exact, substring]) {
    const unique = [...new Set(candidates)];
    if (unique.length === 0) continue;
    const serialized = new Set(unique.map((key) => JSON.stringify(ctx.map.keys[key])));
    if (serialized.size === 1) return { key: unique[0], mapping: ctx.map.keys[unique[0]] };
    return null;
  }
  return null;
}

function rewriteLiteralText(
  text: string,
  ctx: LiteralContext,
  unresolved: string[],
  allowedKeys: Set<string>,
): { next: string; changed: boolean } {
  let next = rewriteEmbeddedBindings(text, ctx, unresolved);
  // A bare placeholder literal (`"{p1}"`) is not a catalog message: never
  // resolve it as a catalog-value substring (it would rewrite unrelated
  // unmigrated-namespace expectations, e.g. s1Reference/baseLabel).
  if (/\{\s*p[1-8]\s*[,}]/.test(next) && !/^\{\s*p[1-8]\s*\}$/.test(next)) {
    const resolved = resolveCatalogLiteral(next, ctx, allowedKeys);
    if (resolved) next = renameCatalogPlaceholders(next, resolved.mapping);
  }
  return { next, changed: next !== text };
}

function rewriteFile(file: string, map: RenameMapFile, ctx: LiteralContext, unresolved: string[]): Replacement[] {
  const source = readFileSync(file, "utf8");
  if (!/\bp[1-8]\b/.test(source)) return [];
  const rel = relative(ROOT, file).split("\\").join("/");
  const sf = ts.createSourceFile(rel, source, ts.ScriptTarget.Latest, true, scriptKind(file));
  const replacements: Replacement[] = [];
  const scopes: Array<Map<string, string>> = [];
  const isTest = rel.startsWith("tests/");
  const dynamicSites = (map.dynamicCallSites ?? []).filter((site) => site.file === rel);
  // Catalog-value expectations are only resolved against mapped keys this test
  // file actually references (prevents rewriting unrelated synthetic fixtures
  // that happen to share a template, e.g. i18n-parity's `{p1} / {p2}`).
  const allowedKeys = new Set(Object.keys(map.keys).filter((key) => source.includes(key)));

  const lookupNamespace = (name: string): string | null => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      const ns = scopes[i].get(name);
      if (ns) return ns;
    }
    return null;
  };

  const addPropertyRenames = (arg: ts.Expression | undefined, mapping: Record<string, string>, key: string): void => {
    if (!arg) return;
    const expr = unwrapExpr(arg);
    if (!ts.isObjectLiteralExpression(expr)) {
      unresolved.push(`${rel}: ${key} second argument is not an object literal`);
      return;
    }
    for (const prop of expr.properties) {
      if (ts.isPropertyAssignment(prop)) {
        let propName: string | null = null;
        if (ts.isIdentifier(prop.name)) propName = prop.name.text;
        else if (ts.isStringLiteral(prop.name)) propName = prop.name.text;
        if (propName && /^p[1-8]$/.test(propName)) {
          const newName = mapping[propName];
          if (!newName) {
            unresolved.push(`${rel}: ${key} has no mapping for ${propName}`);
            continue;
          }
          replacements.push({
            start: prop.name.getStart(sf),
            end: prop.name.getEnd(),
            text: newName,
            reason: `${key}: ${propName} -> ${newName}`,
          });
        }
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        const propName = prop.name.text;
        if (/^p[1-8]$/.test(propName)) {
          const newName = mapping[propName];
          if (!newName) {
            unresolved.push(`${rel}: ${key} has no mapping for ${propName}`);
            continue;
          }
          replacements.push({
            start: prop.name.getStart(sf),
            end: prop.name.getEnd(),
            text: `${newName}: ${propName}`,
            reason: `${key}: shorthand ${propName} -> ${newName}: ${propName}`,
          });
        }
      } else if (ts.isSpreadAssignment(prop)) {
        unresolved.push(`${rel}: ${key} uses a spread parameter object`);
      }
    }
  };

  const visit = (node: ts.Node): void => {
    let pushed = false;
    if (ts.isSourceFile(node) || ts.isFunctionLike(node)) {
      scopes.push(new Map());
      pushed = true;
    }

    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const init = unwrapExpr(node.initializer);
      if (ts.isCallExpression(init) && ts.isIdentifier(init.expression)) {
        const callee = init.expression.text;
        if (callee === "useTranslations" || callee === "getTranslations") {
          const ns = init.arguments[0] ? stringLikeText(init.arguments[0]) : null;
          if (ns) scopes[scopes.length - 1].set(node.name.text, ns);
        }
      }
    }

    if (ts.isCallExpression(node)) {
      const first = node.arguments[0];
      const literal = first ? stringLikeText(first) : null;
      // Full dotted catalog key literal (`t("pages.deals.loadMore", …)` from a
      // root-scoped `useTranslations()` translator) resolves directly, without
      // needing a namespace binding.
      if (literal && map.keys[literal]) {
        addPropertyRenames(node.arguments[1], map.keys[literal], literal);
      } else if (ts.isIdentifier(node.expression)) {
        const ns = lookupNamespace(node.expression.text);
        if (ns && map.namespaces.includes(ns)) {
          if (literal) {
            const full = `${ns}.${literal}`;
            const mapping = map.keys[full];
            if (mapping) addPropertyRenames(node.arguments[1], mapping, full);
          } else if (node.arguments[1]) {
            const second = unwrapExpr(node.arguments[1]);
            const hasPositional =
              ts.isObjectLiteralExpression(second) &&
              second.properties.some((prop) => {
                const name =
                  ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop)
                    ? ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)
                      ? prop.name.text
                      : null
                    : null;
                return name !== null && /^p[1-8]$/.test(name);
              });
            if (hasPositional) {
              const dynamic = dynamicSites.find((site) => site.namespace === ns);
              if (dynamic) addPropertyRenames(node.arguments[1], dynamic.map, `${ns}.<dynamic>`);
              else unresolved.push(`${rel}: dynamic key call under ${ns} with positional bindings`);
            }
          }
        }
      }
    }

    if (isTest && ts.isRegularExpressionLiteral(node)) {
      const raw = node.getText(sf);
      const lastSlash = raw.lastIndexOf("/");
      const body = raw.slice(1, lastSlash);
      const flags = raw.slice(lastSlash + 1);
      const rewritten = rewriteEmbeddedBindings(body, ctx, unresolved);
      if (rewritten !== body) {
        replacements.push({
          start: node.getStart(sf),
          end: node.getEnd(),
          text: `/${rewritten}/${flags}`,
          reason: "regex expectation binding",
        });
      }
    } else if (isTest && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) {
      const parent = node.parent;
      const isImport = parent && (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent));
      if (!isImport) {
        const value = node.text;
        if (/\bp[1-8]\b/.test(value) || /\{\s*p[1-8]/.test(value)) {
          const { next, changed } = rewriteLiteralText(value, ctx, unresolved, allowedKeys);
          if (changed) {
            replacements.push({
              start: node.getStart(sf),
              end: node.getEnd(),
              text: JSON.stringify(next),
              reason: "test literal expectation",
            });
          }
        }
      }
    }

    ts.forEachChild(node, visit);
    if (pushed) scopes.pop();
  };

  visit(sf);
  return replacements;
}

function applyReplacements(source: string, replacements: Replacement[]): string {
  const sorted = [...replacements].sort((a, b) => b.start - a.start);
  let out = source;
  let lastStart = Number.POSITIVE_INFINITY;
  for (const r of sorted) {
    if (r.end > lastStart) throw new Error(`overlapping replacement at ${r.start}-${r.end} (${r.reason})`);
    out = out.slice(0, r.start) + r.text + out.slice(r.end);
    lastStart = r.start;
  }
  return out;
}

function verifyCatalog(map: RenameMapFile, catalogs: Record<string, Catalog>): void {
  for (const locale of LOCALES) {
    for (const ns of map.namespaces) {
      const walk = (node: unknown, path: string): void => {
        if (node && typeof node === "object") {
          for (const [k, v] of Object.entries(node as Catalog)) walk(v, path ? `${path}.${k}` : k);
        } else if (typeof node === "string" && path.startsWith(`${ns}.`)) {
          if (POSITIONAL_CATALOG_RE.test(node)) {
            throw new Error(`${locale} ${path}: positional placeholder remains in migrated namespace`);
          }
        }
      };
      walk(catalogs[locale], "");
    }
  }
}

function verifyMigratedCatalog(map: RenameMapFile, catalogs: Record<string, Catalog>): void {
  verifyCatalog(map, catalogs);
  for (const locale of LOCALES) {
    for (const [key, mapping] of Object.entries(map.keys)) {
      const value = valueAt(catalogs[locale], key);
      const names = [...new Set([...value.matchAll(/\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*[,}]/g)].map((m) => m[1]))].sort();
      const expected = [...new Set(Object.values(mapping))].sort();
      if (names.join(",") !== expected.join(",")) {
        throw new Error(`${locale} ${key}: placeholders [${names.join(",")}] != mapped [${expected.join(",")}]`);
      }
    }
  }
}

function main(): void {
  const { mapPath, write, check } = parseArgs(process.argv.slice(2));
  const map = loadMap(mapPath);

  let updated: Record<string, Catalog>;
  let oldValues: Record<string, Record<string, string>>;
  let newValues: Record<string, Record<string, string>>;

  if (check) {
    const current: Record<string, Catalog> = {};
    oldValues = {};
    newValues = {};
    for (const locale of LOCALES) {
      current[locale] = readCatalog(locale);
      for (const [key, mapping] of Object.entries(map.keys)) {
        const value = valueAt(current[locale], key);
        newValues[key] ??= {};
        newValues[key][locale] = value;
        oldValues[key] ??= {};
        oldValues[key][locale] = restoreCatalogPlaceholders(value, mapping);
      }
    }
    try {
      verifyMigratedCatalog(map, current);
    } catch (error) {
      console.error(`check failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
    updated = current;
  } else {
    ({ updated, oldValues, newValues } = rewriteCatalogs(map));
  }

  const ctx: LiteralContext = {
    map,
    oldValues,
    newValues,
    leafMaps: new Map(),
  };

  const files: string[] = [];
  for (const root of SCAN_ROOTS) walkFiles(join(ROOT, root), files);
  const unresolved: string[] = [];
  const reports: FileReport[] = [];
  for (const file of files) {
    const replacements = rewriteFile(file, map, ctx, unresolved);
    if (replacements.length > 0) reports.push({ file, replacements });
  }

  // Deduplicate unresolved messages (same call may be visited once; embedded helpers may repeat).
  const uniqueUnresolved = [...new Set(unresolved)];

  console.log(`map: ${map.batch} — ${Object.keys(map.keys).length} keys, ${map.namespaces.length} namespaces`);
  console.log(`catalog keys to rewrite: ${Object.keys(map.keys).length} × ${LOCALES.length} locales`);
  console.log(`source/test files to rewrite: ${reports.length}`);
  for (const r of reports) {
    console.log(`  ${relative(ROOT, r.file)} (${r.replacements.length} replacements)`);
    for (const rep of r.replacements) console.log(`    - ${rep.reason}`);
  }
  if (uniqueUnresolved.length > 0) {
    console.log(`unresolved (${uniqueUnresolved.length}):`);
    for (const u of uniqueUnresolved) console.log(`  ! ${u}`);
  }

  if (check) {
    if (reports.length > 0 || uniqueUnresolved.length > 0) {
      console.error("check failed: pending rewrites or unresolved call sites");
      process.exit(1);
    }
    console.log("check passed: catalogs and call sites are fully migrated");
    return;
  }

  if (!write) {
    if (uniqueUnresolved.length > 0) process.exit(1);
    console.log("dry run — pass --write to apply");
    return;
  }

  if (uniqueUnresolved.length > 0) {
    console.error("refusing to write with unresolved call sites");
    process.exit(1);
  }

  for (const locale of LOCALES) {
    writeFileSync(
      join(ROOT, "app/web-next/locales", `${locale}.json`),
      `${JSON.stringify(updated[locale], null, 2)}\n`,
      "utf8",
    );
  }
  for (const r of reports) {
    const source = readFileSync(r.file, "utf8");
    writeFileSync(r.file, applyReplacements(source, r.replacements), "utf8");
  }
  verifyCatalog(map, updated);
  console.log(`wrote ${LOCALES.length} catalogs and ${reports.length} source/test files`);
}

if (import.meta.main) main();
