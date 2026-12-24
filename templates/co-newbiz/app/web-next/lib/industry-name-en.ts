// Pure helpers for the English industry name (md_industry.name_en) — design
// 2026-12-15-industry-name-en-auto. No IO, no DB, no LLM imports: shared by the
// S1 query builder (tag stripping) and the route/suggester layers (validation,
// auto-update rule).

const HANGUL_RE = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3]/;
// Any CJK / kana / Hangul script — an English name must contain none of them.
const NON_LATIN_SCRIPT_RE = /[\u1100-\u11FF\u3040-\u30FF\u3130-\u318F\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7A3]/;
/** C0 control characters (including tab/newline) and DEL. */
function hasControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export const NAME_EN_MAX_LENGTH = 120;

/** Words that mark a parenthesized suffix as a display tag rather than part of a name. */
const DISPLAY_TAG_WORDS = [
  "\uC2DC\uC5F0",
  "\uB370\uBAA8",
  "\uD14C\uC2A4\uD2B8",
  "\uC0D8\uD50C",
  "\uC608\uC2DC",
  "\uC784\uC2DC",
  "\uAC00\uC0C1",
  "demo",
  "test",
  "sample",
  "example",
  "dummy",
  "mock",
  "draft",
  "temp",
];
const DISPLAY_TAG_PAREN_RE = new RegExp(`[(\uFF08]\\s*(?:${DISPLAY_TAG_WORDS.join("|")})\\s*[)\uFF09]`, "giu");
// Square / full-width / lenticular brackets are display-tag syntax in this workspace
// ("[시연]", "[demo]", "【시연】"): their whole content is dropped.
const BRACKET_TAG_RE = /\s*(?:\[[^\]\n]*\]|\u3010[^\u3011\n]*\u3011|\uFF3B[^\uFF3D\n]*\uFF3D)/g;

const collapse = (s: string): string => s.replace(/\s+/g, " ").trim();

export function hasHangul(text: string | null | undefined): boolean {
  return typeof text === "string" && HANGUL_RE.test(text);
}

/**
 * Remove display tags such as "[시연]", "[demo]", "【시연】" and "(시연)" / "(demo)" from an
 * industry name before it is used in a search query or an English-name translation. Parentheses
 * are stripped only when the whole parenthetical is a known display-tag word, so a real
 * qualifier like "에너지저장장치(ESS)" is kept.
 */
export function stripDisplayTags(name: string | null | undefined): string {
  if (typeof name !== "string") return "";
  return collapse(name.replace(BRACKET_TAG_RE, " ").replace(DISPLAY_TAG_PAREN_RE, " "));
}

export type NameEnValidation = { ok: true; value: string } | { ok: false; reason: string };

/**
 * Validate a caller-supplied English name (PATCH body `name_en`). Trimmed, 1–120 chars,
 * no Hangul/CJK, no control characters or newlines. Latin letters, digits and punctuation
 * are allowed as typed — a person's explicit value is not rewritten.
 */
export function validateExplicitNameEn(raw: unknown): NameEnValidation {
  if (typeof raw !== "string") return { ok: false, reason: "name_en must be a string or null." };
  const value = raw.trim();
  if (!value) return { ok: false, reason: "name_en must not be empty (send null to request an automatic suggestion)." };
  if (value.length > NAME_EN_MAX_LENGTH) {
    return { ok: false, reason: `name_en must be at most ${NAME_EN_MAX_LENGTH} characters.` };
  }
  if (hasControlChars(value)) return { ok: false, reason: "name_en must not contain control characters or newlines." };
  if (NON_LATIN_SCRIPT_RE.test(value))
    return { ok: false, reason: "name_en must not contain Hangul or CJK characters." };
  return { ok: true, value };
}

const QUOTE_EDGE_RE = /^["'`\u201C\u201D\u2018\u2019]+|["'`\u201C\u201D\u2018\u2019]+$/g;
const INNER_QUOTE_RE = /["`\u201C\u201D\u2018\u2019]/;
// Letters/digits plus the punctuation a market term legitimately carries.
const SUGGESTION_ALLOWED_RE = /^[A-Za-z0-9\u00C0-\u024F ,.&/()+:\-'\u2019]+$/;

/**
 * Validate a model-suggested English industry name. Stricter than the explicit path because
 * the value is written without a person reading it first: Latin-only, 1–120 chars, no quotes
 * or newlines, display tags stripped, trailing period removed. Returns null when the output
 * is unusable, so the caller keeps the current value (deterministic fallback).
 */
export function sanitizeSuggestedNameEn(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let text = raw.trim();
  if (!text || /[\r\n]/.test(text)) return null;
  text = stripDisplayTags(text).replace(QUOTE_EDGE_RE, "").replace(/\.+$/, "").trim();
  if (!text || text.length > NAME_EN_MAX_LENGTH) return null;
  if (INNER_QUOTE_RE.test(text) || hasControlChars(text)) return null;
  if (hasHangul(text) || NON_LATIN_SCRIPT_RE.test(text)) return null;
  // An apostrophe is kept only between letters (e.g. "Women's apparel").
  if (/(^|[^A-Za-z])['\u2019]|['\u2019]($|[^A-Za-z])/.test(text)) return null;
  if (!SUGGESTION_ALLOWED_RE.test(text)) return null;
  if (!/[A-Za-z]/.test(text)) return null;
  return collapse(text);
}

/**
 * Whether the stored name_en may be replaced automatically when name_ko changes.
 * "Not human-set" means one of (no provenance column; see design §Decision 3):
 *   - empty/null,
 *   - equals the previous Korean name (creation used to copy name_ko into name_en),
 *   - contains Hangul (never a valid English name),
 *   - equals the value the auto-suggester last wrote (`lastAutoValue`, from audit_log).
 */
export function isAutoManagedNameEn(
  currentNameEn: string | null | undefined,
  oldNameKo: string,
  lastAutoValue?: string | null,
): boolean {
  const current = (currentNameEn ?? "").trim();
  if (!current) return true;
  if (hasHangul(current)) return true;
  if (current === oldNameKo.trim() || current === stripDisplayTags(oldNameKo)) return true;
  if (lastAutoValue && current === lastAutoValue.trim()) return true;
  return false;
}
