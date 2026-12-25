#!/usr/bin/env bun
/**
 * @version 1.0.0
 */
// locale-pack-check.ts — language-pack checklist validator (design 2026-12-19
// multilingual coverage §4.4/§4.5, ADR-0236). For every locale in the registry
// it checks the language-pack items and classifies missing data:
//   - active locale: missing required item = error
//   - preview locale: missing item = warning; present item must be valid
//
// Usage: bun scripts/co-newbiz/locale-pack-check.ts [--json]
// Exit 0 when no errors (warnings allowed); exit 1 otherwise.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as yaml from "js-yaml";
import { parseFrontmatter } from "./sync-wiki-projection.ts";

const ROOT = resolve(import.meta.dir, "..", "..");

export interface LocaleRegistryEntry {
  code: string;
  status?: string;
  intlTag?: string;
  direction?: string;
  endonym?: string;
  englishName?: string;
  llmLanguageName?: string;
  fallback?: string[];
  eagerLocalization?: boolean;
  typography?: Record<string, unknown>;
}

export interface LocaleRegistry {
  defaultLocale?: string;
  masterLocale?: string;
  locales: LocaleRegistryEntry[];
}

export interface LocalePackResult {
  code: string;
  status: "active" | "preview" | "retired" | "unknown";
  errors: string[];
  warnings: string[];
  checks: Record<string, "pass" | "missing" | "warning" | "skipped">;
}

export interface LocalePackReport {
  ok: boolean;
  locales: LocalePackResult[];
}

type Json = Record<string, unknown>;

function flattenLeaves(obj: unknown, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  if (obj !== null && typeof obj === "object" && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj as Json)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v !== null && typeof v === "object") flattenLeaves(v, key, out);
      else out[key] = String(v);
    }
  } else if (prefix !== "") out[prefix] = String(obj);
  return out;
}

function icuPlaceholders(value: string): string[] {
  const names = new Set<string>();
  let depth = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === "{") {
      if (depth === 0) {
        const m = value.slice(i + 1).match(/^\s*([A-Za-z_][A-Za-z0-9_]*)/);
        if (m) names.add(m[1]);
      }
      depth += 1;
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
    }
  }
  return [...names].sort();
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf-8"));
}

function manualBases(rootDir: string = ROOT): string[] {
  const manualsDir = join(rootDir, "docs", "manuals");
  if (!existsSync(manualsDir)) return [];
  return readdirSync(manualsDir)
    .filter((f) => f.endsWith(".md"))
    .filter((f) => !/_(ko|en|ja)\.md$/.test(f))
    .map((f) => f.replace(/\.md$/, ""))
    .sort();
}

function glossaryTerms(rootDir: string = ROOT): Array<{ file: string; id: string; term: Json }> {
  const out: Array<{ file: string; id: string; term: Json }> = [];
  const glossaryDir = join(rootDir, "glossary");
  if (!existsSync(glossaryDir)) return out;
  for (const file of readdirSync(glossaryDir)
    .filter((f) => f.endsWith(".yaml") && !f.endsWith("_schema.yaml"))
    .sort()) {
    const doc = yaml.load(readFileSync(join(glossaryDir, file), "utf-8")) as { terms?: Record<string, Json> };
    for (const [id, term] of Object.entries(doc?.terms ?? {})) out.push({ file, id, term });
  }
  return out;
}

function wikiPageIds(dirAbs: string): { ids: Set<string>; counterparts: Set<string>; missingReviewStatus: string[] } {
  const ids = new Set<string>();
  const counterparts = new Set<string>();
  const missingReviewStatus: string[] = [];
  if (!existsSync(dirAbs)) return { ids, counterparts, missingReviewStatus };
  for (const file of readdirSync(dirAbs).filter((f) => f.endsWith(".md") && !f.startsWith("_"))) {
    const { attrs } = parseFrontmatter(readFileSync(join(dirAbs, file), "utf-8"));
    const id = typeof attrs.id === "string" && attrs.id.trim() ? attrs.id.trim() : file.replace(/\.md$/, "");
    ids.add(id);
    if (typeof attrs.counterpart === "string" && attrs.counterpart.trim()) counterparts.add(attrs.counterpart.trim());
    const reviewStatus = typeof attrs.review_status === "string" ? attrs.review_status.trim() : "";
    if (reviewStatus !== "draft" && reviewStatus !== "reviewed") missingReviewStatus.push(file);
  }
  return { ids, counterparts, missingReviewStatus };
}

/** Build the language-pack report from the repository files. */
export function buildLocalePackReport(rootDir: string = ROOT): LocalePackReport {
  const registryPath = join(rootDir, "app", "web-next", "i18n", "locales.json");
  const registry = readJson(registryPath) as LocaleRegistry;
  const master = registry.masterLocale ?? registry.defaultLocale ?? "ko";
  const masterCatalogPath = join(rootDir, "app", "web-next", "locales", `${master}.json`);
  const masterLeaves = existsSync(masterCatalogPath) ? flattenLeaves(readJson(masterCatalogPath)) : {};
  const terms = glossaryTerms(rootDir);
  const bases = manualBases(rootDir);
  const masterWiki = wikiPageIds(join(rootDir, "docs", "wiki", master));

  const results: LocalePackResult[] = [];
  for (const entry of registry.locales ?? []) {
    const code = entry.code;
    const status = (entry.status ?? "unknown") as LocalePackResult["status"];
    const isActive = status === "active";
    const res: LocalePackResult = { code, status, errors: [], warnings: [], checks: {} };
    const missing = (item: string, message: string) => {
      res.checks[item] = "missing";
      if (isActive) res.errors.push(message);
      else res.warnings.push(message);
    };
    const pass = (item: string) => {
      res.checks[item] = "pass";
    };

    // 1. Registry entry.
    const registryOk =
      typeof entry.intlTag === "string" &&
      entry.intlTag.length > 0 &&
      typeof entry.endonym === "string" &&
      entry.endonym.length > 0 &&
      typeof entry.englishName === "string" &&
      entry.englishName.length > 0 &&
      typeof entry.llmLanguageName === "string" &&
      entry.llmLanguageName.length > 0 &&
      typeof entry.direction === "string" &&
      Array.isArray(entry.fallback);
    if (registryOk) pass("registry");
    else
      missing(
        "registry",
        `${code}: registry entry is missing intlTag/endonym/englishName/llmLanguageName/direction/fallback`,
      );

    // 2. UI catalog (+ notifications.* keys).
    const catalogPath = join(rootDir, "app", "web-next", "locales", `${code}.json`);
    const catalogOk = existsSync(catalogPath);
    if (!catalogOk) {
      missing("catalog", `${code}: UI catalog app/web-next/locales/${code}.json is missing`);
    } else {
      try {
        const leaves = flattenLeaves(readJson(catalogPath));
        const masterKeys = Object.keys(masterLeaves);
        const missingKeys = masterKeys.filter((k) => !(k in leaves));
        const extraKeys = Object.keys(leaves).filter((k) => !(k in masterLeaves));
        const placeholderMismatch = masterKeys.filter(
          (k) => k in leaves && icuPlaceholders(masterLeaves[k]).join(",") !== icuPlaceholders(leaves[k]).join(","),
        );
        if (isActive) {
          if (missingKeys.length > 0)
            missing(
              "catalog",
              `${code}: catalog has ${missingKeys.length} missing key(s) (e.g. ${missingKeys.slice(0, 3).join(", ")})`,
            );
          else if (extraKeys.length > 0)
            missing("catalog", `${code}: catalog has ${extraKeys.length} extra key(s) not in ${master}`);
          else if (placeholderMismatch.length > 0)
            missing(
              "catalog",
              `${code}: catalog ICU placeholder mismatch (e.g. ${placeholderMismatch.slice(0, 3).join(", ")})`,
            );
          else pass("catalog");
        } else {
          const foreign = [...missingKeys, ...extraKeys, ...placeholderMismatch];
          if (foreign.length > 0)
            missing(
              "catalog",
              `${code}: preview catalog keys/placeholders diverge from ${master} (${foreign.slice(0, 3).join(", ")})`,
            );
          else pass("catalog");
        }
        // Notification keys.
        const notif = (readJson(catalogPath) as { notifications?: Json }).notifications;
        const notifOk = !!notif && ["severity", "email", "digest"].every((k) => k in notif);
        if (notifOk) pass("notifications");
        else missing("notifications", `${code}: notifications.severity/email/digest catalog keys are missing`);
      } catch (e) {
        missing("catalog", `${code}: UI catalog is invalid JSON (${e instanceof Error ? e.message : String(e)})`);
      }
    }

    // 3. Glossary locale maps.
    if (terms.length === 0) {
      missing("glossary", `${code}: no glossary terms found`);
    } else {
      const missingTerms: string[] = [];
      for (const { id, term } of terms) {
        const def = (term.definition as Json | undefined)?.[code];
        const why = (term.why_it_matters as Json | undefined)?.[code];
        if (typeof def !== "string" || !def.trim() || typeof why !== "string" || !why.trim()) missingTerms.push(id);
      }
      if (missingTerms.length === 0) pass("glossary");
      else
        missing(
          "glossary",
          `${code}: glossary definition/why_it_matters missing for ${missingTerms.length}/${terms.length} term(s) (e.g. ${missingTerms.slice(0, 3).join(", ")})`,
        );
    }

    // 4. Wiki tree + _nav-spec.json.
    const wikiDir = join(rootDir, "docs", "wiki", code);
    const navSpecPath = join(wikiDir, "_nav-spec.json");
    const wikiPresent = existsSync(wikiDir);
    if (!wikiPresent) {
      missing("wiki", `${code}: wiki tree docs/wiki/${code}/ is missing`);
    } else {
      const requiredFiles = ["_nav-spec.json", "_Sidebar.md", "_Footer.md"];
      const missingFiles = requiredFiles.filter((f) => !existsSync(join(wikiDir, f)));
      const tree = wikiPageIds(wikiDir);
      const missingPages = [...masterWiki.ids].filter((id) => !tree.ids.has(id) && !tree.counterparts.has(id));
      if (missingFiles.length > 0) missing("wiki", `${code}: wiki tree missing ${missingFiles.join(", ")}`);
      else if (missingPages.length > 0)
        missing(
          "wiki",
          `${code}: wiki tree missing ${missingPages.length} counterpart page(s) (e.g. ${missingPages.slice(0, 3).join(", ")})`,
        );
      else if (code !== master && tree.missingReviewStatus.length > 0)
        missing(
          "wiki",
          `${code}: wiki page(s) without review_status (draft|reviewed): ${tree.missingReviewStatus.slice(0, 3).join(", ")}`,
        );
      else if (!existsSync(navSpecPath)) missing("wiki", `${code}: docs/wiki/${code}/_nav-spec.json is missing`);
      else {
        pass("wiki");
        const draftCount = tree.missingReviewStatus.length;
        if (code !== master && draftCount > 0)
          res.warnings.push(`${code}: ${draftCount} wiki page(s) without review_status`);
      }
    }

    // 5. Manual counterparts.
    if (bases.length === 0) {
      missing("manuals", `${code}: no base manuals found under docs/manuals/`);
    } else {
      const missingManuals: string[] = [];
      for (const base of bases) {
        const candidates =
          code === "en"
            ? [`${base}.md`, `${base}_en.md`]
            : [`${base}_${code}.md`, ...(code === master ? [`${base}.md`] : [])];
        if (!candidates.some((f) => existsSync(join(rootDir, "docs", "manuals", f)))) missingManuals.push(base);
      }
      if (missingManuals.length === 0) pass("manuals");
      else missing("manuals", `${code}: manual counterparts missing for ${missingManuals.join(", ")}`);
    }

    // 6. Report font declaration + files (legacy locales without a declaration are
    //    grandfathered: ko and en keep the existing font resolution chain).
    const reportFont = entry.typography?.reportFont as Json | undefined;
    if (!reportFont) {
      if (isActive && code !== "ko" && code !== "en") {
        missing("reportFont", `${code}: active locale must declare typography.reportFont`);
      } else if (code !== "ko" && code !== "en") {
        res.checks.reportFont = "warning";
        res.warnings.push(`${code}: typography.reportFont is not declared yet`);
      } else {
        res.checks.reportFont = "skipped";
      }
    } else {
      const regular = typeof reportFont.regular === "string" ? reportFont.regular : "";
      const bold = typeof reportFont.bold === "string" ? reportFont.bold : "";
      const family = typeof reportFont.family === "string" ? reportFont.family : "";
      const fontDir = join(rootDir, "python", "report", "fonts");
      const filesMissing = [regular, bold].filter((f) => !f || !existsSync(join(fontDir, f)));
      const license = typeof reportFont.license === "string" ? reportFont.license : "";
      const licenseCandidate = join(fontDir, `${family.replace(/\s+/g, "")}-${license || "OFL"}.txt`);
      const licenseOk =
        existsSync(join(fontDir, "OFL.txt")) ||
        existsSync(licenseCandidate) ||
        existsSync(join(fontDir, `${family.replace(/\s+/g, "")}-OFL.txt`));
      if (!family || filesMissing.length > 0)
        missing(
          "reportFont",
          `${code}: reportFont files missing in python/report/fonts/ (${filesMissing.join(", ") || "family"})`,
        );
      else if (!licenseOk)
        missing(
          "reportFont",
          `${code}: reportFont license text (${license || "OFL"}) is missing in python/report/fonts/`,
        );
      else pass("reportFont");
    }

    // 7. Report/appendix headings from catalog keys.
    const appendixKeys = Object.keys(masterLeaves).filter(
      (k) => k.startsWith("payload.report.") || k.startsWith("glossary.appendix."),
    );
    if (appendixKeys.length > 0) pass("reportHeadings");
    else
      missing(
        "reportHeadings",
        `${code}: report/appendix heading catalog keys (payload.report.* / glossary.appendix.*) are missing`,
      );

    // 8. Style guide.
    const guideCandidates = [`${code}-style-guide.md`];
    if (!guideCandidates.some((f) => existsSync(join(rootDir, "docs", "guides", f)))) {
      if (isActive && code !== "ko" && code !== "en")
        missing("styleGuide", `${code}: docs/guides/${code}-style-guide.md is missing`);
      else if (code !== "ko" && code !== "en") {
        res.checks.styleGuide = "warning";
        res.warnings.push(`${code}: docs/guides/${code}-style-guide.md is missing`);
      } else {
        res.checks.styleGuide = "skipped";
      }
    } else pass("styleGuide");

    // 9. md_locale row is automatic via sync-locales.ts after migrations.
    res.checks.mdLocale = "skipped";

    results.push(res);
  }
  return { ok: results.every((r) => r.errors.length === 0), locales: results };
}

function main(): void {
  const args = process.argv.slice(2);
  const report = buildLocalePackReport();
  if (args.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const r of report.locales) {
      const badge = r.errors.length > 0 ? "FAIL" : r.warnings.length > 0 ? "WARN" : "PASS";
      console.log(`locale-pack-check ${badge} ${r.code} (${r.status})`);
      for (const w of r.warnings) console.log(`  warning: ${w}`);
      for (const e of r.errors) console.log(`  error: ${e}`);
    }
    console.log(`locale-pack-check ${report.ok ? "PASS" : "FAIL"}`);
  }
  if (!report.ok) process.exit(1);
}

if (import.meta.main) main();
