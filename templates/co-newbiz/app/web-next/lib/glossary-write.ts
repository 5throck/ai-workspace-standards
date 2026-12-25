// Glossary registration write path — backs POST /api/glossary (admin 콘솔
// 용어집 관리 섹션의 등록 워크플로). Terms live in glossary/*.yaml (the
// curated SSOT loaded by glossary.ts), so registration appends the new term
// to the file matching its category and drops the read cache.
//
// Schema contract: glossary/_schema.yaml — ko/en/definition/why_it_matters/
// category/owner are the required fields, where definition and why_it_matters
// are locale maps ({ko, en, ja}). Legacy singular `definition_ko` /
// `why_it_matters_ko` inputs are accepted for one release as a ko-only map so
// the existing admin UI keeps working until the locale-map form ships.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as yaml from "js-yaml";
import { defaultLocaleConfig } from "../i18n/config.ts";
import { findGlossaryDir } from "./glossary-fs.ts";
import { normalizeGlossaryTerm } from "./glossary-generate.ts";
import { addGlossaryTermToCache, loadGlossary, type GlossaryTerm } from "./glossary.ts";

export class GlossaryWriteError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

// Category enum per glossary/_schema.yaml; `unit` has no dedicated file yet,
// so unit terms land in technical.yaml (system/technical vocabulary file).
const CATEGORY_FILE: Record<string, string> = {
  business: "business.yaml",
  financial: "financial.yaml",
  legal: "legal.yaml",
  technical: "technical.yaml",
  industry: "industry.yaml",
  unit: "technical.yaml",
};

export type GlossaryLocaleMapInput = Record<string, string | undefined>;

export interface RegisterTermInput {
  key: string;
  ko: string;
  en: string;
  /** Locale map ({ko, en, ja}); preferred. */
  definition?: GlossaryLocaleMapInput;
  /** Locale map ({ko, en, ja}); preferred. */
  why_it_matters?: GlossaryLocaleMapInput;
  /** Legacy compatibility fields (ko-only map when locale maps are absent). */
  definition_ko?: string;
  why_it_matters_ko?: string;
  category: string;
  owner: string;
  aliases?: string[];
}

const MAX_FIELD_LENGTH = 2000;

function normalizeLocaleMapInput(
  map: GlossaryLocaleMapInput | undefined,
  legacy: string | undefined,
  field: "definition" | "why_it_matters",
): Record<string, string> {
  const out: Record<string, string> = {};
  if (map !== undefined && map !== null) {
    if (typeof map !== "object" || Array.isArray(map)) {
      throw new GlossaryWriteError("invalid_request", `${field} must be a locale map (e.g. {ko, en}).`);
    }
    for (const [code, raw] of Object.entries(map)) {
      if (!defaultLocaleConfig.isLocale(code)) {
        throw new GlossaryWriteError(
          "invalid_locale",
          `${field}.${code} is not a supported locale in app/web-next/i18n/locales.json.`,
        );
      }
      if (raw === undefined || raw === null) continue;
      if (typeof raw !== "string") {
        throw new GlossaryWriteError("invalid_request", `${field}.${code} must be a string.`);
      }
      const trimmed = raw.trim();
      if (trimmed.length > MAX_FIELD_LENGTH) {
        throw new GlossaryWriteError(
          "invalid_request",
          `${field}.${code} must be at most ${MAX_FIELD_LENGTH} characters.`,
        );
      }
      if (trimmed) out[code] = trimmed;
    }
    // Locale maps must cover every active locale (master + active).
    for (const code of defaultLocaleConfig.activeLocales) {
      if (!out[code]) {
        throw new GlossaryWriteError(
          field === "why_it_matters" ? "why_it_matters_required" : "invalid_request",
          `${field}.${code} is required (active locale).`,
        );
      }
    }
  } else {
    // Legacy compatibility: old admin UI posts `<field>_ko` only.
    const legacyTrimmed = typeof legacy === "string" ? legacy.trim() : "";
    if (legacyTrimmed.length > MAX_FIELD_LENGTH) {
      throw new GlossaryWriteError("invalid_request", `${field}_ko must be at most ${MAX_FIELD_LENGTH} characters.`);
    }
    if (legacyTrimmed) out.ko = legacyTrimmed;
  }
  if (!out.ko) {
    throw new GlossaryWriteError(
      field === "why_it_matters" ? "why_it_matters_required" : "invalid_request",
      `${field}.ko is required (a definition alone does not say why the term matters here).`,
    );
  }
  return out;
}

export function normalizeTermInput(input: RegisterTermInput): {
  maps: { definition: Record<string, string>; why_it_matters: Record<string, string> };
  entry: Omit<GlossaryTerm, "key" | "definition_ko" | "why_it_matters_ko"> & {
    definition_ko: string;
    why_it_matters_ko: string;
  };
} {
  if (!input.ko.trim() || !input.en.trim()) {
    throw new GlossaryWriteError("invalid_request", "ko and en are required.");
  }
  const definition = normalizeLocaleMapInput(input.definition, input.definition_ko, "definition");
  const why_it_matters = normalizeLocaleMapInput(input.why_it_matters, input.why_it_matters_ko, "why_it_matters");
  const entry = {
    ko: input.ko.trim(),
    en: input.en.trim(),
    definition,
    why_it_matters,
    definition_ko: definition.ko ?? "",
    why_it_matters_ko: why_it_matters.ko ?? "",
    category: input.category.trim(),
    owner: input.owner.trim() || "glossary-curator",
    ...(input.aliases?.length ? { aliases: input.aliases.map((a) => a.trim()).filter(Boolean) } : {}),
  };
  return { maps: { definition, why_it_matters }, entry };
}

export function registerTerm(input: RegisterTermInput): { key: string; file: string } {
  const key = input.key.trim();
  if (!key) throw new GlossaryWriteError("invalid_request", "key is required.");
  const { entry } = normalizeTermInput(input);
  const file = CATEGORY_FILE[input.category.trim()];
  if (!file) {
    throw new GlossaryWriteError(
      "invalid_category",
      `category must be one of ${Object.keys(CATEGORY_FILE).join(", ")}.`,
    );
  }
  if (loadGlossary().some((t) => t.key.toLowerCase() === key.toLowerCase())) {
    throw new GlossaryWriteError(
      "duplicate_term",
      `A term with key '${key}' already exists (merge duplicates instead of re-registering).`,
    );
  }

  const yamlEntry: Record<string, unknown> = {
    ko: entry.ko,
    en: entry.en,
    definition: entry.definition,
    why_it_matters: entry.why_it_matters,
    category: entry.category,
    owner: entry.owner,
    ...(entry.aliases?.length ? { aliases: entry.aliases } : {}),
  };

  const path = join(findGlossaryDir(), file);
  if (existsSync(path)) {
    const doc = yaml.load(readFileSync(path, "utf8"), { schema: yaml.JSON_SCHEMA }) as {
      version?: string;
      last_updated?: string;
      terms?: Record<string, unknown>;
    } | null;
    const terms = doc?.terms ?? {};
    terms[key] = yamlEntry;
    writeFileSync(
      path,
      yaml.dump(
        { ...(doc ?? {}), last_updated: new Date().toISOString().slice(0, 10), terms },
        { lineWidth: 120, schema: yaml.JSON_SCHEMA },
      ),
      "utf8",
    );
  } else {
    // First term in a new category file — create it with the standard header.
    const header = {
      version: "1.0.0",
      last_updated: new Date().toISOString().slice(0, 10),
      terms: { [key]: yamlEntry },
    };
    appendFileSync(path, yaml.dump(header, { lineWidth: 120, schema: yaml.JSON_SCHEMA }), "utf8");
  }
  const projected = normalizeGlossaryTerm({ key, ...entry }) as unknown as GlossaryTerm;
  addGlossaryTermToCache(projected);
  return { key, file };
}
