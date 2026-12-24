// Legacy-version prose detection (ADR-0230 / design 2026-12-16-llm-output-locale §8).
//
// Versions written before PR 7 store prose strings only: no `meta.outputLocale`,
// no ProseRef codes and no localized_content rows. Fixed legacy constants are
// recognized by the exact-match recognizer and rendered as codes; every other
// Korean prose field is rendered as stored with a Korean language badge and a
// re-run action. This module only detects (pure, no DB, no writes); the UI
// consumes the verdict from either the GET response or the payload directly.
import { legacyProseFields, localizedFields, manifestFor } from "./manifest.ts";
import { recognizeLegacyProse } from "./prose.ts";

const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;

export interface LegacyProseFinding {
  /** True when at least one legacy Korean prose field remains untranslated. */
  legacy: boolean;
  /** Manifest paths (or synthetic labels) that carry stored legacy Korean prose. */
  fields: string[];
  /** Source language of legacy prose, or null when not a legacy payload. */
  language: "ko" | null;
}

export interface DetectLegacyProseOptions {
  /** Stored TEXT columns outside the payload (changelog, confidence_basis). */
  extraTexts?: Array<string | null | undefined>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** True when the payload was written by the post-PR-7 write path. New versions
 * always carry `meta.outputLocale`; legacy versions never do. */
export function hasNewWriteShape(payload: unknown): boolean {
  if (!isRecord(payload)) return false;
  const meta = payload.meta;
  return isRecord(meta) && typeof meta.outputLocale === "string" && meta.outputLocale.trim() !== "";
}

/** True for a stored string that carries Hangul and is not a recognized fixed
 * legacy constant (recognized constants are rendered as codes). */
export function isUntranslatedLegacyProseText(text: unknown): boolean {
  if (typeof text !== "string" || text === "") return false;
  if (!HANGUL.test(text)) return false;
  return recognizeLegacyProse(text) === null;
}

/** Detect legacy Korean prose fields in a stored market_sizing_version payload. */
export function detectLegacyProse(
  entityType: string,
  payload: unknown,
  opts: DetectLegacyProseOptions = {},
): LegacyProseFinding {
  if (!manifestFor(entityType)) return { legacy: false, fields: [], language: null };
  if (hasNewWriteShape(payload)) return { legacy: false, fields: [], language: null };

  const fields: string[] = [];
  const seen = new Set<string>();
  const push = (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    fields.push(path);
  };

  for (const field of localizedFields(entityType, payload)) {
    if (isUntranslatedLegacyProseText(field.text)) push(field.path);
  }
  for (const field of legacyProseFields(entityType, payload)) {
    if (isUntranslatedLegacyProseText(field.text)) push(field.path);
  }
  const extraLabels = ["$changelog", "$confidence_basis"];
  (opts.extraTexts ?? []).forEach((text, i) => {
    if (isUntranslatedLegacyProseText(text)) push(extraLabels[i] ?? `$extra_${i}`);
  });

  if (fields.length === 0) return { legacy: false, fields: [], language: null };
  return { legacy: true, fields, language: "ko" };
}
