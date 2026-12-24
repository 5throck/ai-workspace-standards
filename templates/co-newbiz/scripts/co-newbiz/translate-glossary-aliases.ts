// @version 1.0.0
// Translates glossary aliases into the active non-master locales and writes
// glossary/aliases-localized.json (display aliases; the YAML `aliases` array
// stays the search list). Uses the registered i18n.localize_fields prompt.
//
// Usage: bun scripts/co-newbiz/translate-glossary-aliases.ts [--dry-run]
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as yaml from "js-yaml";
import { translateStringMap } from "./lib/llm-translate.ts";
import { defaultLocaleConfig } from "../../app/web-next/i18n/config.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const GLOSSARY_DIR = join(ROOT, "glossary");
const OUT = join(GLOSSARY_DIR, "aliases-localized.json");
const DRY = process.argv.includes("--dry-run");

const files = readdirSync(GLOSSARY_DIR)
  .filter((f) => f.endsWith(".yaml") && !f.startsWith("_"))
  .sort();
const termAliases = new Map<string, string[]>();
for (const file of files) {
  const doc = yaml.load(readFileSync(join(GLOSSARY_DIR, file), "utf8"), { schema: yaml.JSON_SCHEMA }) as {
    terms?: Record<string, { aliases?: string[] }>;
  };
  for (const [key, entry] of Object.entries(doc.terms ?? {})) {
    const aliases = (entry.aliases ?? []).filter((a) => typeof a === "string" && a.trim() !== "");
    if (aliases.length > 0) termAliases.set(key, aliases);
  }
}

const existing = existsSync(OUT)
  ? (JSON.parse(readFileSync(OUT, "utf8")) as Record<string, Record<string, string[]>>)
  : {};
const targets = defaultLocaleConfig.locales.filter(
  (code) => code !== defaultLocaleConfig.masterLocale && code !== "ko",
);
const out: Record<string, Record<string, string[]>> = JSON.parse(JSON.stringify(existing));

for (const target of targets) {
  const sourceMap: Record<string, string> = {};
  const index: Array<{ term: string; idx: number }> = [];
  for (const [term, aliases] of termAliases) {
    if (out[term]?.[target]?.length) continue;
    aliases.forEach((alias, idx) => {
      const field = `${term}::${idx}`;
      sourceMap[field] = alias;
      index.push({ term, idx });
    });
  }
  if (Object.keys(sourceMap).length === 0) continue;
  if (DRY) {
    console.log(`[dry-run] ${target}: ${Object.keys(sourceMap).length} aliases`);
    continue;
  }
  const translated = await translateStringMap(sourceMap, target);
  for (const [term, aliases] of termAliases) {
    out[term] ??= {};
    const next = aliases.map((_, idx) => translated[`${term}::${idx}`] ?? aliases[idx]);
    if (out[term][target]?.length) continue;
    out[term][target] = next;
  }
  console.log(`${target}: translated ${Object.keys(sourceMap).length} aliases`);
}

if (!DRY) {
  writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
  console.log(`wrote ${OUT}`);
}
