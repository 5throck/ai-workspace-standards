// Single S1 reference resolver (design 2026-12-15-s2-s1-version-linkage-design
// D-1/D-3/D-5, DEC-20261215-05). S2~S8 read the single canonical opportunity
// industry pin (opportunity.sizing_version_id) through this module. "Latest"
// is only ever labeled `derived_latest` and is allowed only when the caller
// explicitly passes allowDerivedLatest=true for in-progress exploration.
//
// Layering: this module imports only bun:sqlite's Database type and the pure
// payload/chain helpers, so the pure comparison boundary (compareS1Versions)
// and the DB resolvers can be unit-tested without a server.
import type { Database } from "bun:sqlite";
import { derivationHash, parseEntryMarketDerivationJson, type EntryMarketStep } from "./entry-market.ts";
import { classifyStoredVersionGrounding } from "./s1-grounding.ts";
import {
  readSizingAnchorTotal,
  readSizingDeclaredScope,
  readSizingEffectiveScope,
  readSizingMarketGeography,
  readSizingRegions,
  readSizingSegmentAxis,
} from "./sizing-payload.ts";

export type S1ReferencePurpose = "industry_market" | "subject_market";

export type S1PinDiscardReason = "version_invalidated" | "ungrounded_source" | "not_completed" | "version_missing";

export type S1Resolution =
  | "artifact_pin"
  | "opportunity_pin"
  | "entry_market_mirror"
  | "derived_latest"
  | "name_fallback"
  | "unset";

export interface S1Reference {
  version_id: string | null;
  analysis_id: string | null;
  version_no: number | null;
  resolution: S1Resolution;
  /** True when resolution is derived_latest / name_fallback — the label is mandatory in displays/audits. */
  derived: boolean;
  /** True when a recorded pin pointed at a non-completed, quarantined/ungrounded or missing version and was discarded. */
  pin_discarded: boolean;
  /** Why a recorded pin was discarded (D-9: version_invalidated / ungrounded_source). */
  pin_discarded_reason?: S1PinDiscardReason | null;
  /** True when purpose=subject_market and the entry_market mirror differs from the canonical pin
   *  (or the mirror/derivation snapshot cannot be trusted). Neither side is silently chosen. */
  inconsistent: boolean;
  industry_id: string | null;
  industry_name?: string | null;
  payload?: string;
  data_confidence_grade?: string | null;
  chain_hops?: number | null;
  confidence_basis?: string | null;
  completed_at?: string | null;
  /** The entry_market.sizing_version_id mirror value when the row exists (subject_market diagnostic). */
  entry_market_mirror_version_id?: string | null;
}

export interface LatestCompletedS1 {
  version_id: string;
  analysis_id: string;
  version_no: number;
  completed_at: string | null;
  payload: string;
  data_confidence_grade: string | null;
  chain_hops: number | null;
  confidence_basis: string | null;
  industry_id: string;
  industry_name: string | null;
}

interface VersionRow {
  version_id: string;
  analysis_id: string;
  version_no: number;
  payload: string;
  data_confidence_grade: string | null;
  chain_hops: number | null;
  confidence_basis: string | null;
  status: string;
  completed_at: string | null;
  industry_id: string | null;
  industry_name: string | null;
  invalidated_at: string | null;
}

interface OpportunityRow {
  id: string;
  industry_id: string | null;
  market_scope: string | null;
  sizing_version_id: string | null;
  sizing_analysis_id: string | null;
}

const VERSION_SELECT = `SELECT v.id AS version_id, v.analysis_id AS analysis_id, v.version_no AS version_no,
  v.payload AS payload, v.data_confidence_grade AS data_confidence_grade, v.chain_hops AS chain_hops,
  v.confidence_basis AS confidence_basis, v.invalidated_at AS invalidated_at, a.status AS status,
  a.completed_at AS completed_at,
  a.industry_id AS industry_id, i.name_ko AS industry_name
  FROM market_sizing_version v
  JOIN market_sizing_analysis a ON a.id = v.analysis_id
  LEFT JOIN md_industry i ON i.id = a.industry_id`;

function fetchVersion(db: Database, versionId: string): VersionRow | null {
  return (db.query(`${VERSION_SELECT} WHERE v.id = ? LIMIT 1`).get(versionId) as VersionRow | null) ?? null;
}

function fetchOpportunity(db: Database, opportunityId: string): OpportunityRow | null {
  return (
    (db
      .query(
        "SELECT id, industry_id, market_scope, sizing_version_id, sizing_analysis_id FROM opportunity WHERE id = ?",
      )
      .get(opportunityId) as OpportunityRow | null) ?? null
  );
}

function fetchEntryMarketMirror(db: Database, opportunityId: string): string | null | undefined {
  try {
    const row = db
      .query("SELECT sizing_version_id AS v FROM entry_market WHERE opportunity_id = ?")
      .get(opportunityId) as { v: string | null } | undefined;
    return row ? row.v : undefined;
  } catch {
    return undefined;
  }
}

function isCompleted(row: VersionRow | null): row is VersionRow {
  return row !== null && row.status === "completed";
}

/** D-9 read guard: a completed version is usable only when not quarantined and
 *  its stored payload passes classifyStoredVersionGrounding. */
function invalidReasonOf(row: VersionRow | null): S1PinDiscardReason | null {
  if (!row) return "version_missing";
  if (row.status !== "completed") return "not_completed";
  if (row.invalidated_at != null) return "version_invalidated";
  if (!classifyStoredVersionGrounding(row.payload).grounded) return "ungrounded_source";
  return null;
}

function isValidCompleted(row: VersionRow | null): row is VersionRow {
  return isCompleted(row) && invalidReasonOf(row) === null;
}

function refFromRow(
  row: VersionRow,
  resolution: S1Resolution,
  opts: {
    derived?: boolean;
    pinDiscarded?: boolean;
    pinDiscardedReason?: S1PinDiscardReason | null;
    inconsistent?: boolean;
    industryId?: string | null;
    mirrorVersionId?: string | null;
  } = {},
): S1Reference {
  return {
    version_id: row.version_id,
    analysis_id: row.analysis_id,
    version_no: row.version_no,
    resolution,
    derived: opts.derived ?? (resolution === "derived_latest" || resolution === "name_fallback"),
    pin_discarded: opts.pinDiscarded ?? false,
    ...(opts.pinDiscardedReason ? { pin_discarded_reason: opts.pinDiscardedReason } : {}),
    inconsistent: opts.inconsistent ?? false,
    industry_id: row.industry_id ?? opts.industryId ?? null,
    industry_name: row.industry_name ?? null,
    payload: row.payload,
    data_confidence_grade: row.data_confidence_grade,
    chain_hops: row.chain_hops,
    confidence_basis: row.confidence_basis,
    completed_at: row.completed_at,
    entry_market_mirror_version_id: opts.mirrorVersionId,
  };
}

/** The single "latest completed S1" definition (created_at DESC, version_no DESC).
 *  D-9: only active (invalidated_at IS NULL) externally grounded versions. */
export function latestCompletedS1(db: Database, industryId: string): LatestCompletedS1 | null {
  const rows = db
    .query(
      `${VERSION_SELECT}
       WHERE a.industry_id = ? AND a.status = 'completed' AND v.invalidated_at IS NULL
         AND COALESCE(json_extract(v.payload, '$.matrix.primarySource.raw.sourceType'), '') <> 'llm_prior'
       ORDER BY v.created_at DESC, v.version_no DESC
       LIMIT 200`,
    )
    .all(industryId) as VersionRow[];
  const row = rows.find((r) => classifyStoredVersionGrounding(r.payload).grounded);
  if (!row) return null;
  return {
    version_id: row.version_id,
    analysis_id: row.analysis_id,
    version_no: row.version_no,
    completed_at: row.completed_at,
    payload: row.payload,
    data_confidence_grade: row.data_confidence_grade,
    chain_hops: row.chain_hops,
    confidence_basis: row.confidence_basis,
    industry_id: row.industry_id ?? industryId,
    industry_name: row.industry_name,
  };
}

function latestAsRef(
  latest: LatestCompletedS1,
  resolution: S1Resolution,
  opts: {
    pinDiscarded: boolean;
    pinDiscardedReason?: S1PinDiscardReason | null;
    inconsistent?: boolean;
    industryId?: string | null;
    mirrorVersionId?: string | null;
  },
): S1Reference {
  return {
    version_id: latest.version_id,
    analysis_id: latest.analysis_id,
    version_no: latest.version_no,
    resolution,
    derived: true,
    pin_discarded: opts.pinDiscarded,
    ...(opts.pinDiscardedReason ? { pin_discarded_reason: opts.pinDiscardedReason } : {}),
    inconsistent: opts.inconsistent ?? false,
    industry_id: latest.industry_id ?? opts.industryId ?? null,
    industry_name: latest.industry_name,
    payload: latest.payload,
    data_confidence_grade: latest.data_confidence_grade,
    chain_hops: latest.chain_hops,
    confidence_basis: latest.confidence_basis,
    completed_at: latest.completed_at,
    entry_market_mirror_version_id: opts.mirrorVersionId,
  };
}

function unsetReference(
  opp: OpportunityRow | null,
  pinDiscarded: boolean,
  pinDiscardedReason?: S1PinDiscardReason | null,
): S1Reference {
  return {
    version_id: null,
    analysis_id: null,
    version_no: null,
    resolution: "unset",
    derived: false,
    pin_discarded: pinDiscarded,
    ...(pinDiscardedReason ? { pin_discarded_reason: pinDiscardedReason } : {}),
    inconsistent: false,
    industry_id: opp?.industry_id ?? null,
    industry_name: null,
  };
}

function lookupIndustryIdByName(db: Database, marketScope: string): string | null {
  const row = db.query("SELECT id FROM md_industry WHERE name_ko = ? LIMIT 1").get(marketScope) as
    | { id: string }
    | undefined;
  return row?.id ?? null;
}

/** Resolve the canonical S1 reference for one opportunity (design D-1). */
export function resolveS1Reference(
  db: Database,
  opportunityId: string,
  opts: {
    purpose: S1ReferencePurpose;
    artifactPinVersionId?: string | null;
    allowDerivedLatest?: boolean;
  },
): S1Reference {
  const opp = fetchOpportunity(db, opportunityId);
  let pinDiscarded = false;
  let pinDiscardedReason: S1PinDiscardReason | null = null;

  // 1. Artifact baseline pin (must belong to a completed analysis; otherwise
  //    discarded and the canonical resolution continues with the flag set).
  if (opts.artifactPinVersionId) {
    const artifactRow = fetchVersion(db, opts.artifactPinVersionId);
    if (isValidCompleted(artifactRow)) {
      const mirror = opts.purpose === "subject_market" ? fetchEntryMarketMirror(db, opportunityId) : undefined;
      const mirrorVersionId = mirror === undefined ? null : mirror;
      const inconsistent =
        opts.purpose === "subject_market" && mirror !== undefined && mirror !== artifactRow.version_id;
      return refFromRow(artifactRow, "artifact_pin", {
        pinDiscarded: false,
        inconsistent,
        industryId: opp?.industry_id ?? null,
        mirrorVersionId,
      });
    }
    pinDiscarded = true;
    pinDiscardedReason = invalidReasonOf(artifactRow);
  }

  if (!opp) return unsetReference(null, pinDiscarded, pinDiscardedReason);

  // 2. Canonical pin: opportunity.sizing_version_id (completed, active,
  //    externally grounded version only — D-9; never silently repinned).
  if (opp.sizing_version_id) {
    const pinnedRow = fetchVersion(db, opp.sizing_version_id);
    if (isValidCompleted(pinnedRow)) {
      if (opts.purpose === "subject_market") {
        const mirror = fetchEntryMarketMirror(db, opportunityId);
        const hasMirror = mirror !== undefined;
        const mirrorVersionId = hasMirror ? mirror : null;
        if (hasMirror) {
          return refFromRow(pinnedRow, "entry_market_mirror", {
            pinDiscarded,
            pinDiscardedReason,
            inconsistent: mirrorVersionId !== pinnedRow.version_id,
            industryId: opp.industry_id ?? null,
            mirrorVersionId,
          });
        }
        return refFromRow(pinnedRow, "opportunity_pin", {
          pinDiscarded,
          pinDiscardedReason,
          inconsistent: false,
          industryId: opp.industry_id ?? null,
          mirrorVersionId: null,
        });
      }
      return refFromRow(pinnedRow, "opportunity_pin", {
        pinDiscarded,
        pinDiscardedReason,
        inconsistent: false,
        industryId: opp.industry_id ?? null,
      });
    }
    // Pin is set but its version/analysis is missing, not completed,
    // quarantined, or externally ungrounded.
    pinDiscarded = true;
    if (!pinDiscardedReason) pinDiscardedReason = invalidReasonOf(pinnedRow);
  }

  // 3. No canonical pin: allow derived_latest ONLY for explicit exploration.
  if (opts.allowDerivedLatest) {
    if (opp.industry_id) {
      const latest = latestCompletedS1(db, opp.industry_id);
      if (latest) {
        return latestAsRef(latest, "derived_latest", {
          pinDiscarded,
          pinDiscardedReason,
          industryId: opp.industry_id,
        });
      }
    }
  }

  // 4. Legacy name fallback — only when industry_id is NULL (FK self-exclusion).
  if (!opp.industry_id && opp.market_scope) {
    const industryId = lookupIndustryIdByName(db, opp.market_scope);
    if (industryId) {
      const latest = latestCompletedS1(db, industryId);
      if (latest) {
        return latestAsRef(latest, "name_fallback", {
          pinDiscarded,
          pinDiscardedReason,
          industryId,
        });
      }
    }
  }

  // 5. Honest unset.
  return unsetReference(opp, pinDiscarded, pinDiscardedReason);
}

// ── Pure payload diff boundary (D-5) ─────────────────────────────────────────

export interface S1VersionMeta {
  version_id?: string | null;
  analysis_id?: string | null;
  version_no?: number | null;
  data_confidence_grade?: string | null;
  chain_hops?: number | null;
  market_geography?: "domestic" | "global" | null;
  unit_basis?: string | null;
}

export interface S1CompareMeta {
  old?: S1VersionMeta;
  new?: S1VersionMeta;
  [key: string]: unknown;
}

export interface S1ImpactDiff {
  version_id: { old: string | null; new: string | null; changed: boolean };
  analysis_id: { old: string | null; new: string | null; changed: boolean };
  version_no: { old: number | null; new: number | null; changed: boolean };
  anchor_total_usd_b: {
    old: number | null;
    new: number | null;
    delta: number | null;
    delta_pct: number | null;
    changed: boolean;
  };
  cagr_pct: {
    old: number | null;
    new: number | null;
    old_basis: string | null;
    new_basis: string | null;
    changed: boolean;
  };
  market_geography: { old: string | null; new: string | null; changed: boolean };
  confidence_grade: { old: string | null; new: string | null; changed: boolean };
  chain_hops: { old: number | null; new: number | null; changed: boolean };
  unit_basis: { old: string | null; new: string | null; changed: boolean };
  segment_axis: {
    old_regions: string[];
    new_regions: string[];
    old_segments: string[];
    new_segments: string[];
    changed: boolean;
  };
  material: boolean;
  changed_fields: string[];
}

interface PayloadSnapshot {
  anchor: number | null;
  cagr: number | null;
  cagr_basis: string | null;
  geography: "domestic" | "global" | null;
  unit_basis: string | null;
  regions: string[];
  segments: string[];
}

function parseObject(payload: string | null | undefined): Record<string, unknown> | null {
  if (!payload) return null;
  try {
    const data = JSON.parse(payload) as unknown;
    if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
    return data as Record<string, unknown>;
  } catch {
    return null;
  }
}

function payloadSnapshot(payload: string): PayloadSnapshot {
  const root = parseObject(payload);
  const matrix =
    root && typeof root.matrix === "object" && root.matrix !== null && !Array.isArray(root.matrix)
      ? (root.matrix as Record<string, unknown>)
      : null;
  let consistency: Record<string, unknown> | null = null;
  for (const holder of [root, matrix]) {
    if (!holder) continue;
    const c = holder.consistency;
    if (typeof c === "object" && c !== null && !Array.isArray(c)) {
      consistency = c as Record<string, unknown>;
      break;
    }
  }
  const cagrRaw = consistency?.bottomUpCagr;
  const cagr = typeof cagrRaw === "number" && Number.isFinite(cagrRaw) ? cagrRaw : null;
  const cagrBasis = typeof consistency?.bottomUpCagrBasis === "string" ? consistency.bottomUpCagrBasis : null;
  const eff = readSizingEffectiveScope(payload) ?? readSizingDeclaredScope(payload);
  const axis = readSizingSegmentAxis(payload);
  return {
    anchor: readSizingAnchorTotal(payload),
    cagr,
    cagr_basis: cagrBasis,
    geography: readSizingMarketGeography(payload),
    unit_basis: eff?.unit_basis ?? null,
    regions: readSizingRegions(payload)
      .map((r) => r.code)
      .sort(),
    segments: axis.codes.slice().sort(),
  };
}

const sameNullable = <T>(a: T | null, b: T | null): boolean => a === b;

/** Pure version comparison (design D-5). `meta` carries table-level columns that
 *  are not inside the payload (grade, hops, geography, unit basis, identity). */
export function compareS1Versions(oldPayload: string, newPayload: string, meta: S1CompareMeta = {}): S1ImpactDiff {
  const oldMeta = meta.old ?? {};
  const newMeta = meta.new ?? {};
  const oldSnap = payloadSnapshot(oldPayload);
  const newSnap = payloadSnapshot(newPayload);

  const oldVersionId = oldMeta.version_id ?? null;
  const newVersionId = newMeta.version_id ?? null;
  const oldAnalysisId = oldMeta.analysis_id ?? null;
  const newAnalysisId = newMeta.analysis_id ?? null;
  const oldVersionNo = oldMeta.version_no ?? null;
  const newVersionNo = newMeta.version_no ?? null;

  const anchorChanged = !sameNullable(oldSnap.anchor, newSnap.anchor);
  const anchorDelta = oldSnap.anchor != null && newSnap.anchor != null ? newSnap.anchor - oldSnap.anchor : null;
  const anchorDeltaPct =
    oldSnap.anchor != null && newSnap.anchor != null && oldSnap.anchor !== 0
      ? ((newSnap.anchor - oldSnap.anchor) / oldSnap.anchor) * 100
      : null;

  const oldGeo = oldMeta.market_geography ?? oldSnap.geography;
  const newGeo = newMeta.market_geography ?? newSnap.geography;
  const oldUnit = oldMeta.unit_basis ?? oldSnap.unit_basis;
  const newUnit = newMeta.unit_basis ?? newSnap.unit_basis;
  const oldGrade = oldMeta.data_confidence_grade ?? null;
  const newGrade = newMeta.data_confidence_grade ?? null;
  const oldHops = oldMeta.chain_hops ?? null;
  const newHops = newMeta.chain_hops ?? null;

  const cagrChanged =
    !sameNullable(oldSnap.cagr, newSnap.cagr) || !sameNullable(oldSnap.cagr_basis, newSnap.cagr_basis);
  const geographyChanged = !sameNullable(oldGeo, newGeo);
  const confidenceChanged = !sameNullable(oldGrade, newGrade) || !sameNullable(oldHops, newHops);
  const unitChanged = !sameNullable(oldUnit, newUnit);
  const segmentChanged =
    oldSnap.regions.join("|") !== newSnap.regions.join("|") ||
    oldSnap.segments.join("|") !== newSnap.segments.join("|");

  const changedFields: string[] = [];
  if (oldVersionId !== newVersionId) changedFields.push("version_id");
  if (oldAnalysisId !== newAnalysisId) changedFields.push("analysis_id");
  if (oldVersionNo !== newVersionNo) changedFields.push("version_no");
  if (anchorChanged) changedFields.push("anchor_total_usd_b");
  if (cagrChanged) changedFields.push("cagr_pct");
  if (geographyChanged) changedFields.push("market_geography");
  if (confidenceChanged) changedFields.push("confidence_grade");
  if (unitChanged) changedFields.push("unit_basis");
  if (segmentChanged) changedFields.push("segment_axis");

  const material =
    anchorChanged || cagrChanged || geographyChanged || confidenceChanged || unitChanged || segmentChanged;

  return {
    version_id: { old: oldVersionId, new: newVersionId, changed: oldVersionId !== newVersionId },
    analysis_id: { old: oldAnalysisId, new: newAnalysisId, changed: oldAnalysisId !== newAnalysisId },
    version_no: { old: oldVersionNo, new: newVersionNo, changed: oldVersionNo !== newVersionNo },
    anchor_total_usd_b: {
      old: oldSnap.anchor,
      new: newSnap.anchor,
      delta: anchorDelta,
      delta_pct: anchorDeltaPct,
      changed: anchorChanged,
    },
    cagr_pct: {
      old: oldSnap.cagr,
      new: newSnap.cagr,
      old_basis: oldSnap.cagr_basis,
      new_basis: newSnap.cagr_basis,
      changed: cagrChanged,
    },
    market_geography: { old: oldGeo, new: newGeo, changed: geographyChanged },
    confidence_grade: { old: oldGrade, new: newGrade, changed: confidenceChanged },
    chain_hops: { old: oldHops, new: newHops, changed: oldHops !== newHops },
    unit_basis: { old: oldUnit, new: newUnit, changed: unitChanged },
    segment_axis: {
      old_regions: oldSnap.regions,
      new_regions: newSnap.regions,
      old_segments: oldSnap.segments,
      new_segments: newSnap.segments,
      changed: segmentChanged,
    },
    material,
    changed_fields: changedFields,
  };
}

// ── Entry-market derivation snapshot / staleness (D-5, D-6) ─────────────────

export const ENTRY_MARKET_DERIVATION_VERSION = "1";

export interface EntryMarketDerivationSnapshot {
  derivation_version: string;
  s1_sizing_version_id: string | null;
  scope: {
    market_geography: "domestic" | "global" | null;
    segment_axis: string[];
    target_scope: {
      regions: string[];
      segments: string[];
      countries: string[];
      unit_basis: string | null;
    } | null;
  };
  steps_count: number;
  steps_hash: string;
  derived_at: string | null;
  resolution: S1Resolution;
}

export interface StoredDerivationSnapshotRef {
  hash?: string | null;
  steps_hash?: string | null;
  s1VersionId?: string | null;
  s1_sizing_version_id?: string | null;
  scope?: unknown;
  derivation_version?: string | null;
  derivationVersion?: string | null;
}

function readCurrentChainSteps(db: Database, opportunityId: string): EntryMarketStep[] | null {
  try {
    const em = db.query("SELECT id FROM entry_market WHERE opportunity_id = ?").get(opportunityId) as
      | { id: string }
      | undefined;
    if (em) {
      const rows = db
        .query(
          "SELECT base, factor, source, as_of, note, origin, region_tags_json, segment_tags_json, country_tags_json, market_geography FROM entry_market_step WHERE entry_market_id = ? ORDER BY seq",
        )
        .all(em.id) as Array<{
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
      if (rows.length === 0) return [];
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
  } catch {
    // degrade to the frozen JSON fallback
  }
  try {
    const col = db.query("SELECT entry_market_derivation_json AS j FROM opportunity WHERE id = ?").get(opportunityId) as
      | { j: string | null }
      | undefined;
    if (!col?.j) return null;
    const parsed = parseEntryMarketDerivationJson(col.j);
    return parsed?.steps ?? null;
  } catch {
    return null;
  }
}

function readCurrentTargetScopeSnapshot(
  db: Database,
  opportunityId: string,
): {
  regions: string[];
  segments: string[];
  countries: string[];
  unit_basis: string | null;
} | null {
  try {
    const scope = db
      .query("SELECT id, unit_basis FROM opportunity_target_scope WHERE opportunity_id = ?")
      .get(opportunityId) as { id: string; unit_basis: string | null } | undefined;
    if (!scope) return null;
    const regions = (
      db.query("SELECT code FROM target_scope_region WHERE scope_id = ? ORDER BY position").all(scope.id) as Array<{
        code: string;
      }>
    ).map((r) => r.code);
    const segments = (
      db.query("SELECT code FROM target_scope_segment WHERE scope_id = ? ORDER BY position").all(scope.id) as Array<{
        code: string;
      }>
    ).map((r) => r.code);
    let countries: string[] = [];
    try {
      countries = (
        db.query("SELECT code FROM target_scope_country WHERE scope_id = ? ORDER BY position").all(scope.id) as Array<{
          code: string;
        }>
      ).map((r) => r.code);
    } catch {
      countries = [];
    }
    return { regions, segments, countries, unit_basis: scope.unit_basis ?? null };
  } catch {
    return null;
  }
}

/** Compute the CURRENT entry-market derivation snapshot from the canonical pin. */
export function currentEntryMarketDerivationSnapshot(
  db: Database,
  opportunityId: string,
): EntryMarketDerivationSnapshot | null {
  const ref = resolveS1Reference(db, opportunityId, { purpose: "subject_market" });
  if (!ref.version_id) return null;
  const steps = readCurrentChainSteps(db, opportunityId);
  if (!steps || steps.length === 0) return null;
  const em = db.query("SELECT set_at FROM entry_market WHERE opportunity_id = ?").get(opportunityId) as
    | { set_at: string }
    | undefined;
  return {
    derivation_version: ENTRY_MARKET_DERIVATION_VERSION,
    s1_sizing_version_id: ref.version_id,
    scope: {
      market_geography: readSizingMarketGeography(ref.payload ?? null),
      segment_axis: readSizingSegmentAxis(ref.payload ?? null)
        .codes.slice()
        .sort(),
      target_scope: readCurrentTargetScopeSnapshot(db, opportunityId),
    },
    steps_count: steps.length,
    steps_hash: derivationHash(steps),
    derived_at: em?.set_at ?? null,
    resolution: ref.resolution,
  };
}

function parseScopeObject(scope: unknown): Record<string, unknown> | null {
  if (typeof scope === "string") {
    try {
      const parsed = JSON.parse(scope) as unknown;
      return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  if (typeof scope === "object" && scope !== null && !Array.isArray(scope)) {
    return scope as Record<string, unknown>;
  }
  return null;
}

function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (typeof v === "object" && v !== null) {
    const obj = v as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** Compare a stored derivation snapshot reference against the current canonical
 *  pin + current chain/scope (design D-5 S8 derivation staleness axis). */
export function checkEntryMarketDerivationStaleness(
  db: Database,
  opportunityId: string,
  stored: StoredDerivationSnapshotRef | null | undefined,
): string[] {
  if (!stored) return [];
  const reasons: string[] = [];
  const opp = fetchOpportunity(db, opportunityId);
  const currentPin = opp?.sizing_version_id ?? null;
  const storedPin = stored.s1_sizing_version_id ?? stored.s1VersionId ?? null;
  if (storedPin !== currentPin) reasons.push("pin_changed");

  const steps = readCurrentChainSteps(db, opportunityId);
  if (!steps || steps.length === 0) {
    reasons.push("derivation_missing");
  } else {
    const storedHash = stored.hash ?? stored.steps_hash ?? null;
    const currentHash = derivationHash(steps);
    if (storedHash && storedHash !== currentHash) reasons.push("steps_changed");
  }

  const storedVersion = stored.derivation_version ?? stored.derivationVersion ?? null;
  if (storedVersion && storedVersion !== ENTRY_MARKET_DERIVATION_VERSION) reasons.push("derivation_version_changed");

  const storedScope = parseScopeObject(stored.scope);
  if (storedScope) {
    const current = currentEntryMarketDerivationSnapshot(db, opportunityId);
    if (!current) {
      reasons.push("derivation_missing");
    } else {
      if ("market_geography" in storedScope && storedScope.market_geography !== current.scope.market_geography) {
        reasons.push("market_geography_changed");
      }
      if ("segment_axis" in storedScope) {
        const a = Array.isArray(storedScope.segment_axis)
          ? [...(storedScope.segment_axis as unknown[])].map(String).sort()
          : [];
        const b = current.scope.segment_axis;
        if (a.join("|") !== b.join("|")) reasons.push("segment_axis_changed");
      }
      if ("target_scope" in storedScope) {
        if (stableJson(storedScope.target_scope) !== stableJson(current.scope.target_scope)) {
          reasons.push("target_scope_changed");
        }
      }
      if (
        !("market_geography" in storedScope) &&
        !("segment_axis" in storedScope) &&
        !("target_scope" in storedScope) &&
        stableJson(storedScope) !== stableJson(current.scope)
      ) {
        reasons.push("scope_changed");
      }
    }
  }
  return [...new Set(reasons)];
}

/** Derivation staleness for the OPPORTUNITY's current entry-market chain itself
 *  (no stored business_case snapshot): mirror mismatch, a rebase after the last
 *  derivation write, or a scope change the chain has not been re-declared for. */
export function currentEntryMarketDerivationStaleness(
  db: Database,
  opportunityId: string,
): { stale: boolean; reasons: string[] } {
  const opp = fetchOpportunity(db, opportunityId);
  if (!opp) return { stale: false, reasons: [] };
  let em: { id: string; sizing_version_id: string; set_at: string } | undefined;
  try {
    em = db
      .query("SELECT id, sizing_version_id, set_at FROM entry_market WHERE opportunity_id = ?")
      .get(opportunityId) as { id: string; sizing_version_id: string; set_at: string } | undefined;
  } catch {
    em = undefined;
  }
  if (!em) return { stale: false, reasons: [] };
  const steps = readCurrentChainSteps(db, opportunityId);
  if (!steps || steps.length === 0) return { stale: false, reasons: [] };
  const reasons: string[] = [];
  if (opp.sizing_version_id && em.sizing_version_id !== opp.sizing_version_id) reasons.push("mirror_mismatch");
  if (!opp.sizing_version_id) reasons.push("pin_missing");
  // A human rebase after the last derivation write means the derivation was not
  // explicitly re-confirmed for the new pin.
  const rebaseRow = db
    .query(
      "SELECT created_at FROM audit_log WHERE action = 'opportunity_sizing_link.rebase' AND target LIKE ? ORDER BY created_at DESC, id DESC LIMIT 1",
    )
    .get(`${opportunityId}#sizing-link@rebase`) as { created_at: string } | undefined;
  if (rebaseRow && rebaseRow.created_at > em.set_at) reasons.push("pin_changed");
  const pinRow = opp.sizing_version_id ? fetchVersion(db, opp.sizing_version_id) : null;
  if (isValidCompleted(pinRow)) {
    const currentGeo = readSizingMarketGeography(pinRow.payload);
    const stepGeo = steps.find((s) => s.market_geography != null)?.market_geography ?? null;
    if (currentGeo && stepGeo && currentGeo !== stepGeo) reasons.push("market_geography_changed");
    const axis = new Set(readSizingSegmentAxis(pinRow.payload).codes);
    if (axis.size > 0) {
      const offAxis = new Set<string>();
      for (const s of steps) for (const tag of s.segment_tags ?? []) if (!axis.has(tag)) offAxis.add(tag);
      if (offAxis.size > 0) reasons.push("segment_axis_changed");
    }
  }
  const unique = [...new Set(reasons)];
  return { stale: unique.length > 0, reasons: unique };
}

// ── Staleness (D-5) ──────────────────────────────────────────────────────────

export interface S1StaleState {
  legacy: boolean;
  stale: boolean;
  pinned_version_id: string | null;
  latest_version_id: string | null;
  latest_analysis_id: string | null;
  latest_version_no: number | null;
  impact_diff: S1ImpactDiff | null;
  material: boolean;
  derivation_stale: boolean;
  derivation_stale_reasons: string[];
}

/** Compare an artifact baseline pin to the latest completed S1 in the same
 *  industry (compute-on-read). A missing baseline is legacy — no determination. */
export function s1Staleness(
  db: Database,
  opportunityId: string,
  artifactPinVersionId: string | null,
  entryMarketDerivation?: StoredDerivationSnapshotRef | null,
): S1StaleState {
  const opp = fetchOpportunity(db, opportunityId);
  const pinned = artifactPinVersionId ? fetchVersion(db, artifactPinVersionId) : null;
  const industryId = (isValidCompleted(pinned) ? pinned.industry_id : null) ?? opp?.industry_id ?? null;
  const latest = industryId ? latestCompletedS1(db, industryId) : null;

  const derivationReasons =
    entryMarketDerivation && opp ? checkEntryMarketDerivationStaleness(db, opportunityId, entryMarketDerivation) : [];
  const derivationStale = derivationReasons.length > 0;

  if (!artifactPinVersionId) {
    return {
      legacy: true,
      stale: false,
      pinned_version_id: null,
      latest_version_id: latest?.version_id ?? null,
      latest_analysis_id: latest?.analysis_id ?? null,
      latest_version_no: latest?.version_no ?? null,
      impact_diff: null,
      material: false,
      derivation_stale: derivationStale,
      derivation_stale_reasons: derivationReasons,
    };
  }

  const latestMeta = {
    version_id: latest?.version_id ?? null,
    analysis_id: latest?.analysis_id ?? null,
    version_no: latest?.version_no ?? null,
    data_confidence_grade: latest?.data_confidence_grade ?? null,
    chain_hops: latest?.chain_hops ?? null,
    market_geography: latest ? readSizingMarketGeography(latest.payload) : null,
    unit_basis: latest
      ? (readSizingEffectiveScope(latest.payload)?.unit_basis ??
        readSizingDeclaredScope(latest.payload)?.unit_basis ??
        null)
      : null,
  };

  if (!isValidCompleted(pinned)) {
    return {
      legacy: false,
      stale: true,
      pinned_version_id: artifactPinVersionId,
      latest_version_id: latest?.version_id ?? null,
      latest_analysis_id: latest?.analysis_id ?? null,
      latest_version_no: latest?.version_no ?? null,
      impact_diff: null,
      material: false,
      derivation_stale: derivationStale,
      derivation_stale_reasons: derivationReasons,
    };
  }

  if (!latest || latest.version_id === pinned.version_id) {
    return {
      legacy: false,
      stale: false,
      pinned_version_id: pinned.version_id,
      latest_version_id: latest?.version_id ?? null,
      latest_analysis_id: latest?.analysis_id ?? null,
      latest_version_no: latest?.version_no ?? null,
      impact_diff: null,
      material: false,
      derivation_stale: derivationStale,
      derivation_stale_reasons: derivationReasons,
    };
  }

  const oldMeta = {
    version_id: pinned.version_id,
    analysis_id: pinned.analysis_id,
    version_no: pinned.version_no,
    data_confidence_grade: pinned.data_confidence_grade,
    chain_hops: pinned.chain_hops,
    market_geography: readSizingMarketGeography(pinned.payload),
    unit_basis:
      readSizingEffectiveScope(pinned.payload)?.unit_basis ??
      readSizingDeclaredScope(pinned.payload)?.unit_basis ??
      null,
  };
  const diff = compareS1Versions(pinned.payload, latest.payload, { old: oldMeta, new: latestMeta });
  return {
    legacy: false,
    stale: true,
    pinned_version_id: pinned.version_id,
    latest_version_id: latest.version_id,
    latest_analysis_id: latest.analysis_id,
    latest_version_no: latest.version_no,
    impact_diff: diff,
    material: diff.material,
    derivation_stale: derivationStale,
    derivation_stale_reasons: derivationReasons,
  };
}

/** Compact reference summary carried in responses/records (never the payload). */
export function s1ReferenceSummary(ref: S1Reference): Omit<S1Reference, "payload"> {
  const { payload: _payload, ...rest } = ref;
  return rest;
}

/** Resolve a project's S1 reference through md_project.source_opportunity_id,
 *  also returning the adopted business case baseline snapshot when present. */
export function resolveProjectS1Reference(
  db: Database,
  projectId: string,
  opts: { purpose?: S1ReferencePurpose } = {},
): {
  reference: S1Reference;
  source_opportunity_id: string | null;
  adopted_business_case: {
    model_id: string;
    s1_sizing_version_id: string | null;
    entry_market_derivation_hash: string | null;
    entry_market_derivation_json: string | null;
  } | null;
} {
  const project = db.query("SELECT source_opportunity_id FROM md_project WHERE id = ?").get(projectId) as
    | { source_opportunity_id: string | null }
    | undefined;
  const sourceOppId = project?.source_opportunity_id ?? null;
  const reference = sourceOppId
    ? resolveS1Reference(db, sourceOppId, { purpose: opts.purpose ?? "industry_market" })
    : {
        version_id: null,
        analysis_id: null,
        version_no: null,
        resolution: "unset" as S1Resolution,
        derived: false,
        pin_discarded: false,
        inconsistent: false,
        industry_id: null,
      };
  let adopted: {
    model_id: string;
    s1_sizing_version_id: string | null;
    entry_market_derivation_hash: string | null;
    entry_market_derivation_json: string | null;
  } | null = null;
  try {
    const row = db
      .query(
        `SELECT meta_json FROM process_run
         WHERE entity_type = 'project' AND entity_id = ? AND stage = 's8_case_adopt' AND status = 'done'
         ORDER BY started_at DESC, id DESC LIMIT 1`,
      )
      .get(projectId) as { meta_json: string | null } | undefined;
    if (row?.meta_json) {
      const meta = JSON.parse(row.meta_json) as { model_id?: string };
      if (meta.model_id) {
        const m = db
          .query(
            `SELECT id AS model_id, s1_sizing_version_id, entry_market_derivation_hash, entry_market_derivation_json
             FROM business_case_model WHERE id = ?`,
          )
          .get(meta.model_id) as
          | {
              model_id: string;
              s1_sizing_version_id: string | null;
              entry_market_derivation_hash: string | null;
              entry_market_derivation_json: string | null;
            }
          | undefined;
        adopted = m ?? null;
      }
    }
  } catch {
    adopted = null;
  }
  return { reference, source_opportunity_id: sourceOppId, adopted_business_case: adopted };
}
