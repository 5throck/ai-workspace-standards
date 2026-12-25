#!/usr/bin/env bun
/**
 * @version 1.1.0
 */
// wiki-drift-report.ts — translation drift report for the locale wiki trees
// (design 2026-12-19 multilingual coverage §9.1/§9.2/§9.5).
//
// Compares every non-master locale tree under docs/wiki/<locale>/ against the
// master tree (registry masterLocale, default ko):
//   - missing: master page has no translated counterpart
//   - stale:   the translated page captured a different source body hash,
//              source verified date, or source build than the current master page
//   - orphan:  translated page has no matching master counterpart
//   - draft:   translated page is marked review_status: draft (reported, not an error)
//
// Exit 0 when no missing/stale/orphan pages exist; exit 1 otherwise. Draft pages
// are reported as a warning list and do not fail the check.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseFrontmatter, translationDriftReasons } from "./sync-wiki-projection.ts";

const ROOT = resolve(import.meta.dir, "..", "..");
const WIKI_ROOT = join(ROOT, "docs", "wiki");
const REGISTRY_PATH = join(ROOT, "app", "web-next", "i18n", "locales.json");

export interface WikiDriftPage {
  id: string;
  slug: string;
  title?: string;
  counterpart?: string;
  source_verified_on?: string;
  verified_on?: string;
  translated_from_build?: string;
  translated_from_hash?: string;
  review_status?: string;
  bodyHash: string;
  verifiedOn?: string;
  verifiedBuild?: string;
  body: string;
}

export interface WikiDriftLocaleReport {
  locale: string;
  pageCount: number;
  missing: Array<{ id: string; title?: string }>;
  stale: Array<{ id: string; reasons: string[] }>;
  orphan: Array<{ id: string; file: string }>;
  draft: string[];
}

export interface WikiDriftReport {
  masterLocale: string;
  locales: WikiDriftLocaleReport[];
  ok: boolean;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Analyze one wiki tree into page metadata keyed by canonical id. */
export function analyzeDriftTree(dirAbs: string): Map<string, WikiDriftPage> {
  const out = new Map<string, WikiDriftPage>();
  if (!existsSync(dirAbs)) return out;
  const files = readdirSync(dirAbs)
    .filter((f) => f.endsWith(".md") && !f.startsWith("_"))
    .sort();
  for (const file of files) {
    const raw = readFileSync(join(dirAbs, file), "utf-8");
    const { attrs, body } = parseFrontmatter(raw);
    const slug = file.replace(/\.md$/, "");
    const id = str(attrs.id) ?? slug;
    const titleMatch = body.match(/^#\s+(.+?)\s*$/m);
    out.set(id, {
      id,
      slug,
      counterpart: str(attrs.counterpart),
      source_verified_on: str(attrs.source_verified_on),
      verified_on: str(attrs.verified_on),
      translated_from_build: str(attrs.translated_from_build),
      translated_from_hash: str(attrs.translated_from_hash),
      review_status: str(attrs.review_status),
      bodyHash: sha256(body),
      verifiedOn: str(attrs.verified_on),
      verifiedBuild: str(attrs.verified_build),
      body,
      ...(titleMatch ? { title: titleMatch[1] } : {}),
    });
  }
  return out;
}

/** Build the drift report across all locale trees present under wikiRoot. */
export function buildWikiDriftReport(opts: { wikiRoot?: string; masterLocale?: string } = {}): WikiDriftReport {
  const wikiRoot = opts.wikiRoot ?? WIKI_ROOT;
  const masterLocale = opts.masterLocale ?? "ko";
  const master = analyzeDriftTree(join(wikiRoot, masterLocale));
  const locales = readdirSync(wikiRoot)
    .filter((name) => !name.startsWith("_") && name !== masterLocale && existsSync(join(wikiRoot, name, "_Sidebar.md")))
    .sort();
  const reports: WikiDriftLocaleReport[] = [];
  for (const locale of locales) {
    const tree = analyzeDriftTree(join(wikiRoot, locale));
    const report: WikiDriftLocaleReport = {
      locale,
      pageCount: tree.size,
      missing: [],
      stale: [],
      orphan: [],
      draft: [],
    };
    const matchedMaster = new Set<string>();
    for (const [id, masterPage] of master) {
      // Counterpart may name the canonical master id or its legacy filename slug alias.
      const masterKeys = new Set([id, masterPage.slug]);
      const translated = tree.get(id) ?? [...tree.values()].find((p) => p.counterpart && masterKeys.has(p.counterpart));
      if (!translated) {
        report.missing.push({ id, ...(masterPage.title ? { title: masterPage.title } : {}) });
        continue;
      }
      matchedMaster.add(translated.id);
      const reasons = translationDriftReasons(
        {
          translatedFromHash: translated.translated_from_hash,
          sourceVerifiedOn: translated.source_verified_on ?? translated.verifiedOn,
          translatedFromBuild: translated.translated_from_build,
        },
        {
          body: masterPage.body,
          verified_on: masterPage.verifiedOn,
          verified_build: masterPage.verifiedBuild,
        },
      );
      if (reasons.length > 0) report.stale.push({ id, reasons });
      if (translated.review_status === "draft") report.draft.push(id);
    }
    for (const [id, page] of tree) {
      if (!matchedMaster.has(id)) report.orphan.push({ id, file: `${page.slug}.md` });
    }
    reports.push(report);
  }
  const ok = reports.every((r) => r.missing.length === 0 && r.stale.length === 0 && r.orphan.length === 0);
  return { masterLocale, locales: reports, ok };
}

function main(): void {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const report = buildWikiDriftReport();
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `wiki-drift-report master=${report.masterLocale} locales=[${report.locales.map((l) => l.locale).join(",")}]`,
    );
    for (const locale of report.locales) {
      console.log(
        `  ${locale.locale}: pages=${locale.pageCount} missing=${locale.missing.length} stale=${locale.stale.length} orphan=${locale.orphan.length} draft=${locale.draft.length}`,
      );
      for (const m of locale.missing) console.log(`    MISSING ${m.id}`);
      for (const s of locale.stale) console.log(`    STALE ${s.id} (${s.reasons.join("; ")})`);
      for (const o of locale.orphan) console.log(`    ORPHAN ${o.id} (${o.file})`);
    }
  }
  if (!report.ok) process.exit(1);
}

if (import.meta.main) main();
