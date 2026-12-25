// ADR-0181 slice 1 — the entry-market repository. The person-set entry-market
// inputs (target scope, ratio-factor chain, market brief, anchor currency,
// entry-market growth, per-currency FX, scoped competitive rows) live in the
// FK tables of migration 0151; ALL reads and writes go through this module.
// The legacy JSON columns (opportunity.target_scope_json /
// entry_market_derivation_json, frozen by 0151's backfill) remain as
// read-only FALLBACKS for rows that could not migrate (a chain whose link was
// cleared — conditional freeze, ADR-0181 §2).
//
// Layering: this module imports the pure functions of lib/entry-market.ts;
// resolveDerivedEntryMarket lives HERE (it reads the DB) — lib/entry-market.ts
// stays pure. Every write is transactional; callers keep the audit trail.

import type { Database } from "bun:sqlite";
import { ulid } from "../lib/ulid.ts";
import {
  compareReachedScope,
  computeEntryMarketChain,
  derivationHash,
  parseEntryMarketDerivationJson,
  readS1AnchorYear1,
  reachedScopeOf,
  type EntryMarketDerivation,
  type EntryMarketScopeStatus,
  type EntryMarketStep,
} from "../../app/web-next/lib/entry-market.ts";
import {
  readSizingAnchorTotal,
  readSizingMarketGeography,
  readSizingRegions,
} from "../../app/web-next/lib/sizing-payload.ts";
import { parseTargetScopeJsonSafe } from "../../app/web-next/lib/entry-market.ts";
import { classifyStoredVersionGrounding } from "../../app/web-next/lib/s1-grounding.ts";
import { readBackedCountryIsoCodes } from "../../app/web-next/lib/country-market-data.ts";
import {
  currentEntryMarketDerivationSnapshot,
  resolveS1Reference,
  type EntryMarketDerivationSnapshot,
} from "../../app/web-next/lib/s1-reference.ts";
import {
  normalizeTargetScopeInput,
  parseTargetScopeJson,
  resolveTargetScopeForAxis,
  type TargetScope,
  type TargetScopeCountryInfo,
  type TargetScopeValidationContext,
} from "../../app/web-next/lib/target-scope.ts";

export class EntryMarketRepositoryError extends Error {}

type Db = Database;

// ── Target scope ─────────────────────────────────────────────────────────────

export interface LinkedScopeContext {
  payload: string | null;
  versionId: string | null;
  analysisId: string | null;
  industryId: string | null;
  axisCodes: string[];
  marketGeography: "domestic" | "global" | null;
  countryInfo: TargetScopeCountryInfo;
}

/** Read the linked S1 version's scope vocabulary (region axis, geography,
 *  backed countries) for the shared target-scope validator. Tolerant: an
 *  unlinked opportunity yields an empty axis and no country info. */
export function loadLinkedScopeContext(db: Db, opportunityId: string): LinkedScopeContext {
  let row:
    | {
        versionId: string | null;
        analysisId: string | null;
        oppIndustryId: string | null;
        analysisIndustryId: string | null;
        payload: string | null;
        invalidatedAt: string | null;
      }
    | undefined;
  try {
    row = db
      .query(
        `SELECT o.sizing_version_id AS versionId, o.sizing_analysis_id AS analysisId,
                o.industry_id AS oppIndustryId, a.industry_id AS analysisIndustryId,
                mv.payload AS payload, mv.invalidated_at AS invalidatedAt
         FROM opportunity o
         LEFT JOIN market_sizing_version mv ON mv.id = o.sizing_version_id
         LEFT JOIN market_sizing_analysis a ON a.id = COALESCE(mv.analysis_id, o.sizing_analysis_id)
         WHERE o.id = ?`,
      )
      .get(opportunityId) as typeof row;
  } catch {
    row = undefined;
  }
  // D-9 read guard: a quarantined or externally ungrounded pinned version is
  // not a valid scope vocabulary source.
  const valid = !!row?.payload && row.invalidatedAt == null && classifyStoredVersionGrounding(row.payload).grounded;
  const payload = valid ? (row?.payload ?? null) : null;
  const axisCodes = readSizingRegions(payload).map((r) => r.code);
  const marketGeography = readSizingMarketGeography(payload);
  const industryId = row?.analysisIndustryId ?? row?.oppIndustryId ?? null;
  const versionId = valid ? (row?.versionId ?? null) : null;
  const backed =
    versionId && industryId ? readBackedCountryIsoCodes(db, { industryId, sizingVersionId: versionId }) : [];
  return {
    payload,
    versionId,
    analysisId: row?.analysisId ?? null,
    industryId,
    axisCodes,
    marketGeography,
    countryInfo: { backed },
  };
}

/** Context for the shared validator. Exported so the PUT route and the
 *  repository write/read paths validate against the same vocabulary. */
export function targetScopeContextFromLinked(
  linked: LinkedScopeContext,
  extra: Partial<TargetScopeValidationContext> = {},
): TargetScopeValidationContext {
  return {
    axisCodes: linked.axisCodes,
    marketGeography: linked.marketGeography,
    countryInfo: linked.countryInfo,
    ...extra,
  };
}

/** The person-set target scope: the 0151 tables + target_scope_country first,
 *  the frozen target_scope_json column as fallback. Null = unset. Validated
 *  through the shared validator (read mode preserves stored unknown codes). */
export function readTargetScope(db: Db, opportunityId: string): TargetScope | null {
  try {
    const row = db
      .query("SELECT id, unit_basis, set_by, set_at FROM opportunity_target_scope WHERE opportunity_id = ?")
      .get(opportunityId) as { id: string; unit_basis: string | null; set_by: string; set_at: string } | undefined;
    if (row) {
      const regions = db
        .query("SELECT code FROM target_scope_region WHERE scope_id = ? ORDER BY position")
        .all(row.id) as Array<{ code: string }>;
      const segments = db
        .query("SELECT code FROM target_scope_segment WHERE scope_id = ? ORDER BY position")
        .all(row.id) as Array<{ code: string }>;
      let countries: string[] = [];
      try {
        const cRows = db
          .query("SELECT code FROM target_scope_country WHERE scope_id = ? ORDER BY position")
          .all(row.id) as Array<{ code: string }>;
        countries = cRows.map((c) => c.code);
      } catch {
        countries = [];
      }
      if (countries.length === 0) {
        // Legacy country read fallback: frozen JSON countries when the FK table
        // has no rows (migration 0211 data migration normally copied them).
        try {
          const col = db.query("SELECT target_scope_json AS j FROM opportunity WHERE id = ?").get(opportunityId) as
            | { j: string | null }
            | undefined;
          if (col?.j) {
            const parsed = JSON.parse(col.j) as Record<string, unknown>;
            if (Array.isArray(parsed.countries)) {
              countries = [
                ...new Set(parsed.countries.filter((c): c is string => typeof c === "string" && /^[A-Z]{2}$/.test(c))),
              ];
            }
          }
        } catch {
          // ignore malformed frozen column; countries stays []
        }
      }
      if (regions.length === 0 && countries.length === 0) return null; // corrupt row degrades to the fallback
      const normalized = normalizeTargetScopeInput(
        {
          regions: regions.map((r) => r.code),
          countries,
          segments: segments.map((s) => s.code),
          unit_basis: row.unit_basis ?? "krw_m_year",
        },
        { readMode: true, preserveRegions: true },
      );
      return {
        regions: normalized.regions,
        countries: normalized.countries,
        segments: normalized.segments,
        unit_basis: normalized.unit_basis,
        set_by: row.set_by,
        set_at: row.set_at,
      };
    }
  } catch {
    // table read failure degrades to the frozen column, never a throw
  }
  try {
    const col = db.query("SELECT target_scope_json AS j FROM opportunity WHERE id = ?").get(opportunityId) as
      | { j: string | null }
      | undefined;
    if (!col?.j) return null;
    const ctx = loadLinkedScopeContext(db, opportunityId);
    return parseTargetScopeJson(col.j, {
      axisCodes: ctx.axisCodes,
      marketGeography: ctx.marketGeography,
      countryInfo: ctx.countryInfo,
    });
  } catch {
    return null;
  }
}

export function writeTargetScope(
  db: Db,
  opportunityId: string,
  scope: { regions: readonly string[]; countries?: readonly string[]; segments: readonly string[]; unit_basis: string },
  actor: string,
  now: string,
): void {
  // Save-time validation through the single shared validator (R-4/F-6).
  const linked = loadLinkedScopeContext(db, opportunityId);
  const normalized = normalizeTargetScopeInput(
    {
      regions: [...scope.regions],
      countries: [...(scope.countries ?? [])],
      segments: [...scope.segments],
      unit_basis: scope.unit_basis,
    },
    targetScopeContextFromLinked(linked),
  );
  db.transaction(() => {
    const existing = db.query("SELECT id FROM opportunity_target_scope WHERE opportunity_id = ?").get(opportunityId) as
      | { id: string }
      | undefined;
    const id = existing?.id ?? ulid();
    if (existing) {
      db.run("DELETE FROM target_scope_region WHERE scope_id = ?", [id]);
      db.run("DELETE FROM target_scope_segment WHERE scope_id = ?", [id]);
      try {
        db.run("DELETE FROM target_scope_country WHERE scope_id = ?", [id]);
      } catch {
        // older DBs without 0211: countries cannot be persisted; degrade
      }
      db.run("UPDATE opportunity_target_scope SET unit_basis = ?, set_by = ?, set_at = ? WHERE id = ?", [
        normalized.unit_basis,
        actor,
        now,
        id,
      ]);
    } else {
      db.run(
        "INSERT INTO opportunity_target_scope (id, opportunity_id, unit_basis, set_by, set_at) VALUES (?,?,?,?,?)",
        [id, opportunityId, normalized.unit_basis, actor, now],
      );
    }
    for (const [i, code] of normalized.regions.entries()) {
      db.run("INSERT INTO target_scope_region (id, scope_id, code, position) VALUES (?,?,?,?)", [ulid(), id, code, i]);
    }
    for (const [i, code] of normalized.segments.entries()) {
      db.run("INSERT INTO target_scope_segment (id, scope_id, code, position) VALUES (?,?,?,?)", [ulid(), id, code, i]);
    }
    for (const [i, code] of normalized.countries.entries()) {
      try {
        db.run("INSERT INTO target_scope_country (id, scope_id, code, position) VALUES (?,?,?,?)", [
          ulid(),
          id,
          code,
          i,
        ]);
      } catch {
        // table absent (pre-0211 test DB) — ignore
      }
    }
  })();
}

export function clearTargetScope(db: Db, opportunityId: string): void {
  db.run("DELETE FROM opportunity_target_scope WHERE opportunity_id = ?", [opportunityId]);
}

// ── Derivation chain ─────────────────────────────────────────────────────────

function stepsFromTable(db: Db, entryMarketId: string): EntryMarketStep[] {
  const rows = db
    .query(
      "SELECT seq, base, factor, source, as_of, note, origin, region_tags_json, segment_tags_json, country_tags_json, market_geography FROM entry_market_step WHERE entry_market_id = ? ORDER BY seq",
    )
    .all(entryMarketId) as Array<{
    seq: number;
    base: string;
    factor: number;
    source: string;
    as_of: string;
    note: string | null;
    origin: string | null;
    region_tags_json: string | null;
    segment_tags_json: string | null;
    country_tags_json: string | null;
    market_geography: string | null;
  }>;
  return rows.map((r) => {
    const step: EntryMarketStep = {
      base: r.base as EntryMarketStep["base"],
      factor: r.factor,
      source: r.source,
      as_of: r.as_of,
    };
    if (r.note != null) step.note = r.note;
    if (r.origin === "ai_suggested") step.origin = "ai_suggested";
    const parseTags = (j: string | null): string[] | undefined => {
      if (j == null) return undefined;
      try {
        const arr = JSON.parse(j) as unknown;
        return Array.isArray(arr) && arr.every((t) => typeof t === "string") ? (arr as string[]) : undefined;
      } catch {
        return undefined;
      }
    };
    const rt = parseTags(r.region_tags_json);
    if (rt) step.region_tags = rt;
    const st = parseTags(r.segment_tags_json);
    if (st) step.segment_tags = st;
    const ct = parseTags(r.country_tags_json);
    if (ct) step.country_tags = ct;
    if (r.market_geography === "domestic" || r.market_geography === "global")
      step.market_geography = r.market_geography;
    return step;
  });
}

/** The stored derivation chain: the 0151 tables first, the frozen
 *  entry_market_derivation_json column as fallback (covers NULL-link chains —
 *  conditional freeze). Null when unset on both. */
export function readChain(db: Db, opportunityId: string): EntryMarketDerivation | null {
  try {
    const row = db.query("SELECT id, set_by, set_at FROM entry_market WHERE opportunity_id = ?").get(opportunityId) as
      | { id: string; set_by: string; set_at: string }
      | undefined;
    if (row) {
      const steps = stepsFromTable(db, row.id);
      if (steps.length === 0) return null; // row present but chain cleared
      return { steps, set_by: row.set_by, set_at: row.set_at };
    }
  } catch {
    // degrade to the frozen column
  }
  try {
    const col = db.query("SELECT entry_market_derivation_json AS j FROM opportunity WHERE id = ?").get(opportunityId) as
      | { j: string | null }
      | undefined;
    return col?.j ? parseEntryMarketDerivationJson(col.j) : null;
  } catch {
    return null;
  }
}

/** Replace the whole chain atomically. Requires a pinned S1 version — the
 *  write path guards this before calling (409 not_linked upstream). */
export function writeChain(
  db: Db,
  opportunityId: string,
  steps: readonly EntryMarketStep[],
  actor: string,
  now: string,
): void {
  const link = db.query("SELECT sizing_version_id AS v FROM opportunity WHERE id = ?").get(opportunityId) as
    | { v: string | null }
    | undefined;
  if (!link?.v)
    throw new EntryMarketRepositoryError("entry_market은 S1 시장규모 버전 연결이 필요합니다 (sizing_version_id NULL).");
  db.transaction(() => {
    const existing = db.query("SELECT id FROM entry_market WHERE opportunity_id = ?").get(opportunityId) as
      | { id: string }
      | undefined;
    const id = existing?.id ?? ulid();
    if (!existing) {
      db.run("INSERT INTO entry_market (id, opportunity_id, sizing_version_id, set_by, set_at) VALUES (?,?,?,?,?)", [
        id,
        opportunityId,
        link.v,
        actor,
        now,
      ]);
    } else {
      // D-3: entry_market.sizing_version_id is a synchronized mirror of the
      // canonical opportunity pin on every existing-row write.
      db.run("UPDATE entry_market SET sizing_version_id = ? WHERE id = ?", [link.v, id]);
      db.run("DELETE FROM entry_market_step WHERE entry_market_id = ?", [id]);
    }
    let marketGeography: "domestic" | "global" | null = null;
    try {
      const p = db
        .query(
          "SELECT mv.payload AS payload FROM opportunity o LEFT JOIN market_sizing_version mv ON mv.id = o.sizing_version_id WHERE o.id = ?",
        )
        .get(opportunityId) as { payload: string | null } | undefined;
      marketGeography = readSizingMarketGeography(p?.payload ?? null);
    } catch {
      marketGeography = null;
    }
    for (const [i, s] of steps.entries()) {
      db.run(
        "INSERT INTO entry_market_step (id, entry_market_id, seq, base, factor, source, as_of, note, origin, region_tags_json, segment_tags_json, country_tags_json, market_geography) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [
          ulid(),
          id,
          i,
          s.base,
          s.factor,
          s.source,
          s.as_of,
          s.note ?? null,
          s.origin ?? null,
          s.region_tags ? JSON.stringify(s.region_tags) : null,
          s.segment_tags ? JSON.stringify(s.segment_tags) : null,
          s.country_tags ? JSON.stringify(s.country_tags) : null,
          s.market_geography ?? marketGeography,
        ],
      );
    }
  })();
}

/** Clear the chain (steps) but KEEP the aggregate row — market_brief / FX /
 *  growth are independent person inputs that survive a chain clear. */
export function clearChain(db: Db, opportunityId: string): void {
  db.run(
    "DELETE FROM entry_market_step WHERE entry_market_id = (SELECT id FROM entry_market WHERE opportunity_id = ?)",
    [opportunityId],
  );
}

// ── Aggregate record (brief / currency / growth) ────────────────────────────

export interface EntryMarketRecord {
  market_brief: string | null;
  currency: string | null;
  growth_rate: number | null;
  set_by: string;
  set_at: string;
}

export function readEntryMarketRecord(db: Db, opportunityId: string): EntryMarketRecord | null {
  const row = db
    .query("SELECT market_brief, currency, growth_rate, set_by, set_at FROM entry_market WHERE opportunity_id = ?")
    .get(opportunityId) as EntryMarketRecord | undefined;
  return row ?? null;
}

export function writeEntryMarketMeta(
  db: Db,
  opportunityId: string,
  patch: { market_brief?: string | null; currency?: string | null; growth_rate?: number | null },
  actor: string,
  now: string,
): void {
  const link = db.query("SELECT sizing_version_id AS v FROM opportunity WHERE id = ?").get(opportunityId) as
    | { v: string | null }
    | undefined;
  if (!link?.v)
    throw new EntryMarketRepositoryError("entry_market은 S1 시장규모 버전 연결이 필요합니다 (sizing_version_id NULL).");
  const existing = db.query("SELECT id FROM entry_market WHERE opportunity_id = ?").get(opportunityId) as
    | { id: string }
    | undefined;
  if (existing) {
    db.run(
      "UPDATE entry_market SET sizing_version_id = ?, " +
        (patch.market_brief !== undefined ? "market_brief = ?, " : "") +
        (patch.currency !== undefined ? "currency = ?, " : "") +
        (patch.growth_rate !== undefined ? "growth_rate = ?, " : "") +
        "set_by = ?, set_at = ? WHERE id = ?",
      [
        link.v,
        ...(patch.market_brief !== undefined ? [patch.market_brief] : []),
        ...(patch.currency !== undefined ? [patch.currency] : []),
        ...(patch.growth_rate !== undefined ? [patch.growth_rate] : []),
        actor,
        now,
        existing.id,
      ],
    );
  } else {
    db.run(
      "INSERT INTO entry_market (id, opportunity_id, sizing_version_id, market_brief, currency, growth_rate, set_by, set_at) VALUES (?,?,?,?,?,?,?,?)",
      [
        ulid(),
        opportunityId,
        link.v,
        patch.market_brief ?? null,
        patch.currency ?? null,
        patch.growth_rate ?? null,
        actor,
        now,
      ],
    );
  }
}

// ── FX (per-currency reference rates, ADR-0181 slice 3) ─────────────────────

export interface EntryMarketFxRow {
  currency: string;
  rate: number;
  volatility: number | null;
  set_by: string;
  set_at: string;
}

export function readFx(db: Db, opportunityId: string): EntryMarketFxRow[] {
  try {
    return db
      .query(
        "SELECT currency, rate, volatility, set_by, set_at FROM entry_market_fx WHERE entry_market_id = (SELECT id FROM entry_market WHERE opportunity_id = ?) ORDER BY currency",
      )
      .all(opportunityId) as EntryMarketFxRow[];
  } catch {
    return [];
  }
}

export function writeFx(
  db: Db,
  opportunityId: string,
  rows: ReadonlyArray<{ currency: string; rate: number; volatility: number | null }>,
  actor: string,
  now: string,
): void {
  db.transaction(() => {
    // Upsert the aggregate row: an FX save alone (link + rates, chain unset)
    // is the LINKED_SCOPED-adjacent state the design explicitly supports.
    let em = db.query("SELECT id FROM entry_market WHERE opportunity_id = ?").get(opportunityId) as
      | { id: string }
      | undefined;
    const link = db.query("SELECT sizing_version_id AS v FROM opportunity WHERE id = ?").get(opportunityId) as
      | { v: string | null }
      | undefined;
    if (!link?.v)
      throw new EntryMarketRepositoryError(
        "entry_market은 S1 시장규모 버전 연결이 필요합니다 (sizing_version_id NULL).",
      );
    if (!em) {
      const id = ulid();
      db.run("INSERT INTO entry_market (id, opportunity_id, sizing_version_id, set_by, set_at) VALUES (?,?,?,?,?)", [
        id,
        opportunityId,
        link.v,
        actor,
        now,
      ]);
      em = { id };
    } else {
      // D-3: keep the mirror aligned on existing-row FX writes too.
      db.run("UPDATE entry_market SET sizing_version_id = ? WHERE id = ?", [link.v, em.id]);
    }
    db.run("DELETE FROM entry_market_fx WHERE entry_market_id = ?", [em.id]);
    for (const r of rows) {
      db.run(
        "INSERT INTO entry_market_fx (id, entry_market_id, currency, rate, volatility, set_by, set_at) VALUES (?,?,?,?,?,?,?)",
        [ulid(), em.id, r.currency, r.rate, r.volatility, actor, now],
      );
    }
  })();
}

// ── Competitive (scoped re-analysis rows, ADR-0181 slice 2) ─────────────────

export interface EntryMarketCompetitiveRow {
  player: string;
  tier: string | null;
  region: string | null;
  source: string | null;
  set_by: string;
  set_at: string;
}

export function readCompetitive(db: Db, opportunityId: string): EntryMarketCompetitiveRow[] {
  try {
    return db
      .query(
        "SELECT player, tier, region, source, set_by, set_at FROM entry_market_competitive WHERE entry_market_id = (SELECT id FROM entry_market WHERE opportunity_id = ?) ORDER BY rowid",
      )
      .all(opportunityId) as EntryMarketCompetitiveRow[];
  } catch {
    return [];
  }
}

export function writeCompetitive(
  db: Db,
  opportunityId: string,
  rows: ReadonlyArray<{ player: string; tier: string | null; region: string | null; source: string | null }>,
  actor: string,
  now: string,
): void {
  db.transaction(() => {
    const em = db.query("SELECT id FROM entry_market WHERE opportunity_id = ?").get(opportunityId) as
      | { id: string }
      | undefined;
    if (!em)
      throw new EntryMarketRepositoryError(
        "경쟁 재분석 결과는 진입시장 레코드가 있을 때만 저장됩니다 (S1 연결 후 시도).",
      );
    db.run("DELETE FROM entry_market_competitive WHERE entry_market_id = ?", [em.id]);
    for (const r of rows) {
      db.run(
        "INSERT INTO entry_market_competitive (id, entry_market_id, player, tier, region, source, set_by, set_at) VALUES (?,?,?,?,?,?,?,?)",
        [ulid(), em.id, r.player, r.tier, r.region, r.source, actor, now],
      );
    }
  })();
}

// ── Consumption read-model (moved from lib/entry-market.ts, ADR-0181) ───────

/** When the opportunity has BOTH a pinned S1 link AND a derivation chain,
 *  returns the DERIVED entry-market value for the pinned version's year-1
 *  baseline plus provenance and the scope verdict. Tolerant: null on any
 *  missing piece → the caller keeps the legacy bare anchor (bit-identical). */
export function resolveDerivedEntryMarket(
  db: Db,
  opportunityId: string,
): {
  entry_market_krw_m: number;
  steps: number;
  hash: string;
  factor_product: number;
  scope_status: EntryMarketScopeStatus;
} | null {
  try {
    // D-1/D-2: the canonical opportunity pin (subject_market purpose) is the
    // single baseline; the entry_market mirror is validated by the resolver and
    // never silently chosen over the canonical pin.
    const ref = resolveS1Reference(db, opportunityId, { purpose: "subject_market" });
    if (!ref.version_id) return null;
    const derivation = readChain(db, opportunityId);
    if (!derivation) return null;
    const payloadText = ref.payload ?? null;
    const anchor = readSizingAnchorTotal(payloadText);
    if (anchor == null || !Number.isFinite(anchor) || anchor <= 0) return null;
    const computed = computeEntryMarketChain(anchor, derivation.steps);
    const targetScope = readTargetScope(db, opportunityId);
    const axisCodes = readSizingRegions(payloadText).map((r) => r.code);
    const marketGeography = readSizingMarketGeography(payloadText);
    const reachedRaw = reachedScopeOf(derivation.steps);
    const reachedResolved = reachedRaw
      ? resolveTargetScopeForAxis(
          { regions: reachedRaw.regions, countries: reachedRaw.countries },
          axisCodes,
          undefined,
          { marketGeography },
        )
      : null;
    const reached = reachedResolved
      ? {
          regions: reachedResolved.effectiveRegions.length > 0 ? reachedResolved.effectiveRegions : reachedRaw!.regions,
          countries: reachedRaw!.countries,
        }
      : null;
    const targetResolved = targetScope
      ? resolveTargetScopeForAxis(targetScope, axisCodes, undefined, { marketGeography })
      : null;
    const targetForCompare = targetScope
      ? {
          ...targetScope,
          regions:
            targetResolved && targetResolved.effectiveRegions.length > 0
              ? targetResolved.effectiveRegions
              : targetScope.regions.filter((r) => !(targetResolved?.unresolvedRegions ?? []).includes(r)),
        }
      : null;
    return {
      entry_market_krw_m: computed.entry_market_krw_m,
      steps: derivation.steps.length,
      hash: derivationHash(derivation.steps),
      factor_product: computed.factor_product,
      scope_status: compareReachedScope(reached, targetForCompare).status,
    };
  } catch {
    return null; // any read failure degrades to the legacy anchor, never blocks
  }
}

/** D-3 mirror consistency read model: entry_market.sizing_version_id is the
 *  synchronized mirror of the canonical opportunity pin, never a second pin.
 *  A row with a different mirror version is reported inconsistent — neither
 *  side is silently chosen. */
export function readEntryMarketMirrorConsistency(
  db: Db,
  opportunityId: string,
): {
  exists: boolean;
  mirror_version_id: string | null;
  canonical_pin_version_id: string | null;
  consistent: boolean;
} {
  const opp = db.query("SELECT sizing_version_id AS v FROM opportunity WHERE id = ?").get(opportunityId) as
    | { v: string | null }
    | undefined;
  const canonicalPin = opp?.v ?? null;
  let em: { v: string | null } | undefined;
  try {
    em = db.query("SELECT sizing_version_id AS v FROM entry_market WHERE opportunity_id = ?").get(opportunityId) as
      | { v: string | null }
      | undefined;
  } catch {
    em = undefined;
  }
  if (!em) return { exists: false, mirror_version_id: null, canonical_pin_version_id: canonicalPin, consistent: true };
  return {
    exists: true,
    mirror_version_id: em.v ?? null,
    canonical_pin_version_id: canonicalPin,
    consistent: canonicalPin !== null && em.v === canonicalPin,
  };
}

/** D-4/D-5 derivation provenance snapshot lookup helper: the current
 *  entry-market derivation snapshot under the canonical pin (null when the
 *  opportunity has no pin or no chain). */
export function readEntryMarketDerivationSnapshot(db: Db, opportunityId: string): EntryMarketDerivationSnapshot | null {
  return currentEntryMarketDerivationSnapshot(db, opportunityId);
}
