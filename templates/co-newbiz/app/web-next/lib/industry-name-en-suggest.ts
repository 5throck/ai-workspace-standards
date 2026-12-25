// English industry-name suggestion (design 2026-12-15-industry-name-en-auto).
// Asks the existing LLM entry point (completeOrFallback, prompt key
// s1.industry_name_translate, logged to llm_call_log) for a concise standard English
// market term. Any failure — no LLM configured, provider error, timeout, unusable output —
// resolves to null so callers keep the current name_en (no crash, no invented value).
import type { Database } from "bun:sqlite";
import { completeOrFallback } from "./llm.ts";
import { renderPrompt } from "./prompts.ts";
import { defaultLocale } from "../i18n/config.ts";
import { hasHangul, sanitizeSuggestedNameEn, stripDisplayTags } from "./industry-name-en.ts";

/** Translates a (tag-stripped) Korean industry name; returns a validated name or null. */
export type IndustryNameEnTranslator = (nameKo: string) => Promise<string | null>;

export type IndustryNameEnSuggestion =
  | { nameEn: string; source: "llm" | "latin_passthrough" }
  | { nameEn: null; source: "unavailable" };

export const NAME_EN_LLM_FILL_ACTION = "md_industry.name_en_llm_fill";
export const NAME_EN_SET_ACTION = "md_industry.name_en_set";

const SUGGEST_TIMEOUT_MS = 8_000;
const MAX_INPUT_LENGTH = 200;

function parseNameEn(text: string): string | null {
  const cleaned = text.replace(/```json|```/g, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    return sanitizeSuggestedNameEn(parsed.name_en);
  } catch {
    return null;
  }
}

/** Default translator: one LLM call through the run ledger. Never throws on provider trouble. */
export const llmIndustryNameEnTranslator: IndustryNameEnTranslator = async (nameKo) => {
  const rendered = renderPrompt("s1.industry_name_translate", {
    params: { nameKo },
    outputLocale: defaultLocale,
  });
  const call = completeOrFallback(rendered.messages, () => "", {
    temperature: 0.1,
    maxTokens: 120,
    agent: rendered.agent,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), SUGGEST_TIMEOUT_MS);
  });
  try {
    const res = await Promise.race([call, timeout]);
    if (res?.source !== "llm") return null;
    return parseNameEn(res.text);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
};

let activeTranslator: IndustryNameEnTranslator = llmIndustryNameEnTranslator;

/** Test seam: swap the translator (null restores the LLM-backed default). */
export function setIndustryNameEnTranslator(translator: IndustryNameEnTranslator | null): void {
  activeTranslator = translator ?? llmIndustryNameEnTranslator;
}

/**
 * Suggest an English name for a Korean industry name. Display tags are stripped first. A name
 * that is already Latin-only is passed through without an LLM call. Otherwise the injected
 * (or default LLM-backed) translator is asked; its output is re-validated here so a bad
 * translator can never write an invalid value.
 */
export async function suggestIndustryNameEn(
  nameKo: string,
  translator: IndustryNameEnTranslator = activeTranslator,
): Promise<IndustryNameEnSuggestion> {
  const cleaned = stripDisplayTags(nameKo).slice(0, MAX_INPUT_LENGTH);
  if (!cleaned) return { nameEn: null, source: "unavailable" };
  if (!hasHangul(cleaned)) {
    const passthrough = sanitizeSuggestedNameEn(cleaned);
    return passthrough ? { nameEn: passthrough, source: "latin_passthrough" } : { nameEn: null, source: "unavailable" };
  }
  try {
    const suggested = sanitizeSuggestedNameEn(await translator(cleaned));
    return suggested ? { nameEn: suggested, source: "llm" } : { nameEn: null, source: "unavailable" };
  } catch {
    return { nameEn: null, source: "unavailable" };
  }
}

/** Audit target for a name_en write: `industry:<id> name_en=<value>`. */
export function nameEnAuditTarget(industryId: string, value: string): string {
  return `industry:${industryId} name_en=${value}`;
}

/**
 * The value the auto-suggester last wrote for this industry (from audit_log — no provenance
 * column), or null. A later explicit human write supersedes it, so the most recent of the
 * two actions decides.
 */
export function lastAutoNameEn(db: Database, industryId: string): string | null {
  const prefix = `industry:${industryId} name_en=`;
  const row = db
    .query(
      `SELECT action, target FROM audit_log
        WHERE action IN (?, ?) AND target LIKE ? ESCAPE '\\'
        ORDER BY created_at DESC, id DESC LIMIT 1`,
    )
    .get(NAME_EN_LLM_FILL_ACTION, NAME_EN_SET_ACTION, `${prefix.replace(/[%_\\]/g, "\\$&")}%`) as {
    action: string;
    target: string;
  } | null;
  if (!row || row.action !== NAME_EN_LLM_FILL_ACTION) return null;
  return row.target.slice(prefix.length);
}
