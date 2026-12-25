#!/usr/bin/env bun
// @version 1.1.0
/**
 * Glossary Term Validator — co-newbiz
 *
 * Validates all glossary/*.yaml against the contract in glossary/_schema.yaml.
 *
 * Design of record: docs/designs/2026-08-19-co-newbiz-design_ko.md section 7;
 * multilingual locale maps: docs/designs/2026-12-19-multilingual-coverage-design.md
 * §4.5, §10 (ADR-0236).
 *
 * Rules that matter most:
 *   - a definition without a project-specific rationale still leaves a newcomer
 *     asking "so what?" — why_it_matters is mandatory for every required locale;
 *   - required locales = registry masterLocale + every `status: "active"` locale
 *     (missing/empty = error);
 *   - a `status: "preview"` locale may be missing (warning), but any value that
 *     IS present must be a non-empty string;
 *   - every key in a locale map must be a locale code from
 *     app/web-next/i18n/locales.json (retired codes are rejected).
 *
 * Usage:
 *   bun glossary/_validate.ts
 *   bun glossary/_validate.ts --verbose
 */

import * as yaml from "js-yaml";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const GLOSSARY_DIR = resolve(import.meta.dirname);
const LOCALES_FILE = resolve(import.meta.dirname, "../app/web-next/i18n/locales.json");
const VERBOSE = process.argv.includes("--verbose");

const REQUIRED_FIELDS = ["ko", "en", "category", "owner"] as const;
const LOCALE_MAP_FIELDS = ["definition", "why_it_matters"] as const;
const VALID_CATEGORIES = new Set(["business", "financial", "legal", "technical", "unit", "industry"]);

interface TermIssue {
  file: string;
  term: string;
  field: string;
  message: string;
  severity: "error" | "warn";
}

interface LocaleRegistryShape {
  masterLocale?: string;
  locales?: Array<{ code?: string; status?: string }>;
}

export interface LocaleRequirements {
  known: Set<string>;
  required: Set<string>;
  preview: Set<string>;
}

/** Reads the locale registry SSOT and derives required/preview/known code sets. */
export function localeRequirements(registry: LocaleRegistryShape): LocaleRequirements {
  const known = new Set<string>();
  const required = new Set<string>();
  const preview = new Set<string>();
  const master = typeof registry.masterLocale === "string" ? registry.masterLocale : "ko";
  if (master) required.add(master);
  for (const entry of registry.locales ?? []) {
    if (typeof entry?.code !== "string" || entry.code.trim() === "") continue;
    const code = entry.code;
    known.add(code);
    if (entry.status === "active") required.add(code);
    else if (entry.status === "preview") preview.add(code);
  }
  for (const code of required) known.add(code);
  return { known, required, preview };
}

export function validateTerm(
  file: string,
  key: string,
  entry: unknown,
  req: LocaleRequirements,
): TermIssue[] {
  const issues: TermIssue[] = [];

  if (typeof entry !== "object" || entry === null) {
    issues.push({ file, term: key, field: "root", message: "Term entry is not a mapping", severity: "error" });
    return issues;
  }
  const term = entry as Record<string, unknown>;

  for (const field of REQUIRED_FIELDS) {
    const value = term[field];
    if (typeof value !== "string" || value.trim().length === 0) {
      issues.push({
        file,
        term: key,
        field,
        message: `Missing or empty required field '${field}'`,
        severity: "error",
      });
    }
  }

  for (const field of LOCALE_MAP_FIELDS) {
    const value = term[field];
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      issues.push({
        file,
        term: key,
        field,
        message: `Field '${field}' must be a locale map (e.g. {ko, en, ja})`,
        severity: "error",
      });
      continue;
    }
    const map = value as Record<string, unknown>;
    for (const [code, raw] of Object.entries(map)) {
      if (!req.known.has(code)) {
        issues.push({
          file,
          term: key,
          field: `${field}.${code}`,
          message: `Unknown locale code '${code}' — expected a code from app/web-next/i18n/locales.json`,
          severity: "error",
        });
        continue;
      }
      if (typeof raw !== "string" || raw.trim().length === 0) {
        issues.push({
          file,
          term: key,
          field: `${field}.${code}`,
          message: `Locale value '${code}' is present but empty`,
          severity: "error",
        });
      }
    }
    for (const code of req.required) {
      const raw = map[code];
      if (typeof raw !== "string" || raw.trim().length === 0) {
        issues.push({
          file,
          term: key,
          field: `${field}.${code}`,
          message: `Missing required locale '${code}' (master/active locale)`,
          severity: "error",
        });
      }
    }
    for (const code of req.preview) {
      if (req.required.has(code)) continue;
      const raw = map[code];
      if (raw === undefined || (typeof raw === "string" && raw.trim().length === 0)) {
        issues.push({
          file,
          term: key,
          field: `${field}.${code}`,
          message: `Preview locale '${code}' is missing (warning only until activation)`,
          severity: "warn",
        });
      }
    }
  }

  const legacyFields = ["definition_ko", "why_it_matters_ko"].filter((f) => term[f] !== undefined);
  for (const field of legacyFields) {
    issues.push({
      file,
      term: key,
      field,
      message: `Legacy field '${field}' — convert to the locale-map form (${field.replace(/_ko$/, "")}: {ko, ...})`,
      severity: "error",
    });
  }

  const category = term.category;
  if (typeof category === "string" && !VALID_CATEGORIES.has(category)) {
    issues.push({
      file,
      term: key,
      field: "category",
      message: `Invalid category '${category}' — expected one of: ${[...VALID_CATEGORIES].join(", ")}`,
      severity: "error",
    });
  }

  for (const arrField of ["aliases", "related", "used_in", "exclude_phrases", "exclude_paths"]) {
    const value = term[arrField];
    if (value !== undefined && !Array.isArray(value)) {
      issues.push({
        file,
        term: key,
        field: arrField,
        message: `Field '${arrField}' must be an array when present`,
        severity: "warn",
      });
    }
  }

  return issues;
}

async function main() {
  let registry: LocaleRegistryShape;
  try {
    registry = JSON.parse(await readFile(LOCALES_FILE, "utf-8")) as LocaleRegistryShape;
  } catch (e) {
    console.error(`Could not read locale registry ${LOCALES_FILE}: ${(e as Error).message}`);
    process.exit(1);
  }
  const req = localeRequirements(registry);

  const files = (await readdir(GLOSSARY_DIR)).filter((f) => f.endsWith(".yaml") && !f.startsWith("_")).sort();

  if (files.length === 0) {
    console.error("No glossary/*.yaml files found (excluding _schema.yaml).");
    process.exit(1);
  }

  const allIssues: TermIssue[] = [];
  const seenTerms = new Map<string, string>(); // term key -> file it was first seen in
  let totalTerms = 0;

  for (const file of files) {
    const raw = await readFile(join(GLOSSARY_DIR, file), "utf-8");
    let doc: unknown;
    try {
      doc = yaml.load(raw, { schema: yaml.JSON_SCHEMA });
    } catch (e) {
      allIssues.push({ file, term: "(parse)", field: "root", message: `YAML parse error: ${(e as Error).message}`, severity: "error" });
      continue;
    }

    if (typeof doc !== "object" || doc === null || !("terms" in doc)) {
      allIssues.push({ file, term: "(root)", field: "terms", message: "Missing top-level 'terms' mapping", severity: "error" });
      continue;
    }

    const terms = (doc as Record<string, unknown>).terms;
    if (typeof terms !== "object" || terms === null) {
      allIssues.push({ file, term: "(root)", field: "terms", message: "'terms' must be a mapping", severity: "error" });
      continue;
    }

    for (const [key, entry] of Object.entries(terms as Record<string, unknown>)) {
      totalTerms++;
      allIssues.push(...validateTerm(file, key, entry, req));

      const dupSource = seenTerms.get(key);
      if (dupSource && dupSource !== file) {
        allIssues.push({
          file,
          term: key,
          field: "(key)",
          message: `Duplicate term key also defined in ${dupSource}`,
          severity: "error",
        });
      } else {
        seenTerms.set(key, file);
      }
    }
  }

  const errors = allIssues.filter((i) => i.severity === "error");
  const warnings = allIssues.filter((i) => i.severity === "warn");

  if (VERBOSE || errors.length > 0) {
    for (const i of allIssues) {
      const tag = i.severity === "error" ? "ERROR" : "WARN";
      console.log(`[${tag}] ${i.file} :: ${i.term} :: ${i.field} — ${i.message}`);
    }
  }

  console.log(`\nGlossary validation: ${files.length} file(s), ${totalTerms} term(s), ${errors.length} error(s), ${warnings.length} warning(s).`);

  if (errors.length > 0) {
    console.error("❌ Glossary validation failed.");
    process.exit(1);
  }
  console.log("✅ Glossary validation passed.");
}

if (import.meta.main) {
  main();
}
