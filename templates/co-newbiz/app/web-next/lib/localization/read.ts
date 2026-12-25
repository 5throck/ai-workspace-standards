// Localized read path (ADR-0230 / design 2026-12-16-llm-output-locale §7.5, §7.6).
//
// resolveLocalized(entityType, entityId, requested) loads the current rows for
// one entity in a single indexed query and resolves each field along:
//   requested locale -> registry fallback chain -> defaultLocale -> source locale.
// It never writes. overlayLocalized(payload, entityType, entityId, locale)
// returns a copy of the payload with manifest narrative fields replaced and
// `_localization` metadata attached; the stored payload is never mutated.
import type { Database } from "bun:sqlite";
import { getDb } from "../../../../db/client.ts";
import { defaultLocale, defaultLocaleConfig, type Locale, type LocaleConfig } from "../../i18n/config.ts";
import { manifestFor, localizedFields } from "./manifest.ts";
import { localizationRequestState, type LocalizationRequestState } from "./status.ts";

export type LocalizedProvenance = "generated" | "machine_translated" | "human_edited";
export type LocalizedStatus = "fresh" | "stale";

export interface LocalizedContentRow {
  id: string;
  entity_type: string;
  entity_id: string;
  field_path: string;
  locale: string;
  content: string;
  is_source: number;
  provenance: LocalizedProvenance;
  status: LocalizedStatus;
  source_hash: string;
  content_hash: string;
  prompt_key: string | null;
  llm_call_id: string | null;
  created_by: string;
  created_at: string;
  superseded_at: string | null;
  superseded_by: string | null;
}

export interface ResolvedLocalizedField {
  path: string;
  text: string;
  locale: Locale;
  provenance: LocalizedProvenance;
  status: LocalizedStatus;
  /** True when the served locale differs from the requested locale. */
  isFallback: boolean;
}

export interface LocalizedResolution extends Map<string, ResolvedLocalizedField> {
  readonly requested: Locale;
  readonly sourceLocale: Locale;
}

export interface LocalizationRequestMetadata {
  entityType: string;
  entityId: string;
  /** Requested (viewer/UI) locale this request targets. */
  locale: Locale;
  /** Paths still needing a current target row: fallbacks + stale paths,
   * excluding fresh rows and human_edited rows (which are never overwritten). */
  fields: string[];
  /** Latest known job state for this entity + target locale. */
  state: LocalizationRequestState;
  jobId: string | null;
  updatedAt: string | null;
  /** Sanitized short error code for failed jobs; never source or prompt text. */
  errorCode: string | null;
}

export interface LocalizationMetadata {
  requested: Locale;
  /** Concrete JSON pointer -> locale whose current row supplied the text. */
  served: Record<string, Locale>;
  /** Paths served from a locale other than the requested one. */
  fallbacks: string[];
  /** Paths whose current row is marked stale. */
  stale: string[];
  /** Additive per-path provenance for the UI badge (machine_translated etc.). */
  provenance: Record<string, LocalizedProvenance>;
  /** Additive (design 2026-12-21-localization-request-workflow): request
   * target + latest job state. Present only when source rows exist and at
   * least one field still needs a translation. */
  request?: LocalizationRequestMetadata;
}

/** Pure pending-field computation shared by read/overlay and enqueue. Skips
 * fresh matching target rows and human_edited target rows (never overwritten). */
export function pendingLocalizationFieldsFromRows(
  rows: readonly LocalizedContentRow[],
  sourceLocale: string,
  targetLocale: string,
  fields?: readonly string[] | null,
): string[] {
  if (targetLocale === sourceLocale) return [];
  const sourceRows = rows.filter((row) => row.is_source === 1 && row.locale === sourceLocale);
  const targetByPath = new Map(
    rows.filter((row) => row.locale === targetLocale).map((row) => [row.field_path, row] as const),
  );
  const selectedSet = fields && fields.length > 0 ? new Set(fields) : null;
  const pending: string[] = [];
  for (const source of sourceRows) {
    if (selectedSet && !selectedSet.has(source.field_path)) continue;
    const existing = targetByPath.get(source.field_path);
    if (existing && existing.provenance === "human_edited") continue;
    if (existing && existing.status === "fresh" && existing.source_hash === source.content_hash) continue;
    pending.push(source.field_path);
  }
  return pending.sort();
}

export interface ReadLocalizationOptions {
  db?: Database;
  config?: LocaleConfig;
  /** Optional source-locale hint (payload.meta.outputLocale) used when the
   * entity has no source rows yet (legacy payloads before PR 10 backfill). */
  sourceLocaleHint?: string | null;
}

const ROW_COLUMNS =
  "id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status, source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by";

/** Load every current (non-superseded) localized_content row for an entity in
 * one query on the ix_localized_entity partial index. */
export function loadCurrentLocalizedRows(db: Database, entityType: string, entityId: string): LocalizedContentRow[] {
  return db
    .query(
      `SELECT ${ROW_COLUMNS} FROM localized_content
       WHERE entity_type = ? AND entity_id = ? AND superseded_at IS NULL`,
    )
    .all(entityType, entityId) as LocalizedContentRow[];
}

/** Fallback chain: requested -> registry fallback list -> defaultLocale -> source locale. */
export function localeFallbackChain(
  requested: Locale,
  sourceLocale: Locale,
  config: LocaleConfig = defaultLocaleConfig,
): Locale[] {
  const out: Locale[] = [];
  const add = (code: string | null | undefined): void => {
    if (typeof code !== "string" || !config.isLocale(code) || out.includes(code)) return;
    out.push(code);
  };
  add(requested);
  const entry = config.getLocaleEntry(requested);
  for (const code of entry?.fallback ?? []) {
    // A preview locale is never a fallback target (design §4.1.1).
    const fbEntry = config.getLocaleEntry(code);
    if (fbEntry?.status === "active") add(code);
  }
  add(config.defaultLocale);
  add(sourceLocale);
  return out;
}

/** Resolve the entity's source locale from its source rows (is_source=1),
 * falling back to a payload hint or the registry default. */
export function resolveEntitySourceLocale(
  rows: readonly LocalizedContentRow[],
  config: LocaleConfig = defaultLocaleConfig,
  hint?: string | null,
): Locale {
  const sourceRow = rows.find((row) => row.is_source === 1);
  if (sourceRow && config.isLocale(sourceRow.locale)) return sourceRow.locale;
  if (typeof hint === "string" && config.isLocale(hint)) return hint;
  return config.defaultLocale;
}

function createResolution(
  requested: Locale,
  sourceLocale: Locale,
  fields: Map<string, ResolvedLocalizedField>,
): LocalizedResolution {
  const map = fields as LocalizedResolution;
  Object.defineProperty(map, "requested", { value: requested, enumerable: false });
  Object.defineProperty(map, "sourceLocale", { value: sourceLocale, enumerable: false });
  return map;
}

/** Resolve every current field row for one entity into the requested locale.
 * Returns a Map keyed by concrete JSON Pointer path; each value carries
 * `{ text, locale, provenance, status, isFallback }` (plus its path). */
export function resolveLocalized(
  entityType: string,
  entityId: string,
  requested: Locale,
  opts: ReadLocalizationOptions = {},
): LocalizedResolution {
  const config = opts.config ?? defaultLocaleConfig;
  if (!config.isLocale(requested)) {
    throw new Error(
      `invalid locale '${String(requested)}' — expected an active or preview locale code from the locale registry`,
    );
  }
  const db = opts.db ?? getDb();
  const rows = loadCurrentLocalizedRows(db, entityType, entityId);
  const sourceLocale = resolveEntitySourceLocale(rows, config, opts.sourceLocaleHint);
  const chain = localeFallbackChain(requested, sourceLocale, config);

  const byField = new Map<string, Map<string, LocalizedContentRow>>();
  for (const row of rows) {
    if (!config.isLocale(row.locale)) continue;
    let locales = byField.get(row.field_path);
    if (!locales) {
      locales = new Map();
      byField.set(row.field_path, locales);
    }
    locales.set(row.locale, row);
  }

  const fields = new Map<string, ResolvedLocalizedField>();
  for (const [path, locales] of byField) {
    let chosen: LocalizedContentRow | null = null;
    for (const locale of chain) {
      const hit = locales.get(locale);
      if (hit) {
        chosen = hit;
        break;
      }
    }
    if (!chosen) continue;
    const served = chosen.locale as Locale;
    fields.set(path, {
      path,
      text: chosen.content,
      locale: served,
      provenance: chosen.provenance,
      status: chosen.status,
      isFallback: served !== requested,
    });
  }
  // Deterministic iteration for callers/tests regardless of SQL row order.
  const sorted = new Map([...fields.entries()].sort(([a], [b]) => a.localeCompare(b)));
  return createResolution(requested, sourceLocale, sorted);
}

// ── JSON Pointer helpers (RFC 6901) ─────────────────────────────────────────

function pointerTokens(pointer: string): string[] {
  if (pointer === "") return [];
  if (!pointer.startsWith("/")) throw new Error(`invalid JSON Pointer: ${pointer}`);
  return pointer
    .slice(1)
    .split("/")
    .map((token) => token.replace(/~1/g, "/").replace(/~0/g, "~"));
}

function readPointer(root: unknown, pointer: string): unknown {
  let current: unknown = root;
  for (const token of pointerTokens(pointer)) {
    if (Array.isArray(current)) {
      const index = /^\d+$/.test(token) ? Number(token) : -1;
      if (index < 0 || index >= current.length) return undefined;
      current = current[index];
    } else if (typeof current === "object" && current !== null) {
      const record = current as Record<string, unknown>;
      if (!Object.hasOwn(record, token)) return undefined;
      current = record[token];
    } else {
      return undefined;
    }
  }
  return current;
}

function writePointer(root: unknown, pointer: string, value: string): boolean {
  const tokens = pointerTokens(pointer);
  if (tokens.length === 0) return false;
  let current: unknown = root;
  for (let i = 0; i < tokens.length - 1; i++) {
    const token = tokens[i];
    if (Array.isArray(current)) {
      const index = /^\d+$/.test(token) ? Number(token) : -1;
      if (index < 0 || index >= current.length) return false;
      current = current[index];
    } else if (typeof current === "object" && current !== null) {
      const record = current as Record<string, unknown>;
      if (!Object.hasOwn(record, token)) return false;
      current = record[token];
    } else {
      return false;
    }
  }
  const leaf = tokens[tokens.length - 1];
  if (Array.isArray(current)) {
    const index = /^\d+$/.test(leaf) ? Number(leaf) : -1;
    if (index < 0 || index >= current.length || typeof current[index] !== "string") return false;
    current[index] = value;
    return true;
  }
  if (typeof current === "object" && current !== null) {
    const record = current as Record<string, unknown>;
    if (!Object.hasOwn(record, leaf) || typeof record[leaf] !== "string") return false;
    record[leaf] = value;
    return true;
  }
  return false;
}

function clonePayload<T>(payload: T): T {
  if (payload === null || typeof payload !== "object") return payload;
  return structuredClone(payload);
}

export type OverlaidPayload<T> = T & { _localization?: LocalizationMetadata };

/** Return a copy of `payload` with manifest narrative fields replaced by the
 * resolved text for `locale` and `_localization` metadata attached. The stored
 * payload is never mutated. Fields without any stored row keep their original
 * text and are recorded as a fallback to the source locale. */
export function overlayLocalized<T>(
  payload: T,
  entityType: string,
  entityId: string,
  locale: Locale,
  opts: ReadLocalizationOptions = {},
): OverlaidPayload<T> {
  const config = opts.config ?? defaultLocaleConfig;
  if (!config.isLocale(locale)) {
    throw new Error(
      `invalid locale '${String(locale)}' — expected an active or preview locale code from the locale registry`,
    );
  }
  const copy = clonePayload(payload);
  if (copy === null || typeof copy !== "object" || Array.isArray(copy)) return copy as OverlaidPayload<T>;

  const metaLocale =
    typeof (payload as { meta?: { outputLocale?: unknown } }).meta?.outputLocale === "string"
      ? (payload as { meta?: { outputLocale?: string } }).meta?.outputLocale
      : undefined;
  const resolution = resolveLocalized(entityType, entityId, locale, {
    ...opts,
    sourceLocaleHint: opts.sourceLocaleHint ?? metaLocale,
  });
  const sourceLocale = resolution.sourceLocale;

  const metadata: LocalizationMetadata = {
    requested: locale,
    served: {},
    fallbacks: [],
    stale: [],
    provenance: {},
  };
  const handled = new Set<string>();

  const apply = (path: string): void => {
    const resolved = resolution.get(path);
    if (!resolved) return;
    if (!writePointer(copy, path, resolved.text)) return;
    handled.add(path);
    metadata.served[path] = resolved.locale;
    metadata.provenance[path] = resolved.provenance;
    if (resolved.isFallback) metadata.fallbacks.push(path);
    if (resolved.status === "stale") metadata.stale.push(path);
  };

  for (const field of localizedFields(entityType, payload)) {
    const resolved = resolution.get(field.path);
    if (resolved) {
      apply(field.path);
    } else {
      // No localized_content row exists for this manifest field (legacy
      // version before source-row backfill): the payload text is the source.
      metadata.served[field.path] = sourceLocale;
      metadata.provenance[field.path] = "generated";
      if (sourceLocale !== locale) metadata.fallbacks.push(field.path);
    }
  }
  // Rows outside the narrative pattern list (for example legacyProseFields
  // translated after PR 10's backfill) overlay too when the payload leaf is a string.
  for (const path of resolution.keys()) {
    if (handled.has(path)) continue;
    const current = readPointer(copy, path);
    if (typeof current === "string") apply(path);
  }

  if (metadata.fallbacks.length > 0 || metadata.stale.length > 0) {
    const db = opts.db ?? getDb();
    const rows = loadCurrentLocalizedRows(db, entityType, entityId);
    const requestFields = pendingLocalizationFieldsFromRows(rows, sourceLocale, locale);
    if (requestFields.length > 0) {
      const status = localizationRequestState(db, entityType, entityId, locale);
      metadata.request = {
        entityType,
        entityId,
        locale,
        fields: requestFields,
        ...status,
      };
    }
  }

  (copy as OverlaidPayload<T>)._localization = metadata;
  return copy as OverlaidPayload<T>;
}

/** Load the owning table row for a `table_row` manifest entity (design
 * 2026-12-19-multilingual-coverage §7.2). Manifest table/idField identifiers
 * are compile-time constants, validated here before interpolation. */
export function loadManifestEntityRow(
  db: Database,
  entityType: string,
  entityId: string,
): Record<string, unknown> | null {
  const manifest = manifestFor(entityType);
  if (!manifest?.table) return null;
  if (manifest.storage !== undefined && manifest.storage !== "table_row") return null;
  const table = manifest.table;
  const idField = manifest.idField ?? "id";
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(table) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(idField)) return null;
  const row = db.query(`SELECT * FROM ${table} WHERE ${idField} = ?`).get(entityId) as
    | Record<string, unknown>
    | undefined;
  return row ?? null;
}

/** Overlay one `table_row` manifest entity loaded directly from its owning
 * table. Returns null when the row does not exist. */
export function overlayLocalizedRow(
  db: Database,
  entityType: string,
  entityId: string,
  locale: Locale,
  opts: Omit<ReadLocalizationOptions, "db"> = {},
): OverlaidPayload<Record<string, unknown>> | null {
  const row = loadManifestEntityRow(db, entityType, entityId);
  if (!row) return null;
  return overlayLocalized(row, entityType, entityId, locale, { ...opts, db });
}

/** Resolve a single path for one explicit row map (used by tests/UI helpers). */
export function hasFreshLocalizedRow(
  rows: readonly LocalizedContentRow[],
  locale: string,
  fieldPath: string,
  sourceHash: string,
): boolean {
  return rows.some(
    (row) =>
      row.locale === locale &&
      row.field_path === fieldPath &&
      row.superseded_at === null &&
      row.status === "fresh" &&
      row.source_hash === sourceHash,
  );
}

/** Convenience: default locale of a registry config (used by callers that
 * want the source fallback without importing i18n/config). */
export function registryDefaultLocale(config: LocaleConfig = defaultLocaleConfig): Locale {
  return config.defaultLocale ?? defaultLocale;
}
