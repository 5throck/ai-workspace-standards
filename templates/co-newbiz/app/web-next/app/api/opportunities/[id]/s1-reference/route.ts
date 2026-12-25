// GET /api/opportunities/[id]/s1-reference — S1 baseline reference read
// model (design 2026-12-15-s2-s1-version-linkage-design D-5).
// Compute-on-read: canonical opportunity pin, entry-market mirror
// consistency, latest completed S1, staleness, impact diff, derivation
// staleness and the affected-artifact list. Read-only (read role).
import type { Database } from "bun:sqlite";
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { notFound, ok } from "../../../../../lib/envelope.ts";
import { route } from "../../../../../lib/route.ts";
import {
  checkEntryMarketDerivationStaleness,
  compareS1Versions,
  currentEntryMarketDerivationStaleness,
  latestCompletedS1,
  resolveS1Reference,
  s1ReferenceSummary,
  s1Staleness,
} from "../../../../../lib/s1-reference.ts";
import { readEntryMarketMirrorConsistency } from "../../../../../../../db/repositories/entry-market.repository.ts";
import {
  readSizingDeclaredScope,
  readSizingEffectiveScope,
  readSizingMarketGeography,
} from "../../../../../lib/sizing-payload.ts";

interface AffectedItem {
  kind: string;
  id: string;
  s1_sizing_version_id: string | null;
  entry_market_derivation_hash?: string | null;
  stale: boolean;
  derivation_stale?: boolean;
  material: boolean;
  legacy: boolean;
  archived: boolean;
}

function versionMetaFromPayload(
  versionId: string | null,
  payload: string | null | undefined,
  extra: {
    analysis_id?: string | null;
    version_no?: number | null;
    data_confidence_grade?: string | null;
    chain_hops?: number | null;
  } = {},
) {
  const text = payload ?? "";
  return {
    version_id: versionId,
    analysis_id: extra.analysis_id ?? null,
    version_no: extra.version_no ?? null,
    data_confidence_grade: extra.data_confidence_grade ?? null,
    chain_hops: extra.chain_hops ?? null,
    market_geography: readSizingMarketGeography(text),
    unit_basis: readSizingEffectiveScope(text)?.unit_basis ?? readSizingDeclaredScope(text)?.unit_basis ?? null,
  };
}

function materialDiff(db: Database, baselineVersionId: string | null, latestVersionId: string | null): boolean {
  if (!baselineVersionId || !latestVersionId || baselineVersionId === latestVersionId) return false;
  try {
    const oldRow = db
      .query(
        "SELECT payload, analysis_id AS analysis_id, version_no AS version_no, data_confidence_grade AS grade, chain_hops AS hops FROM market_sizing_version WHERE id = ?",
      )
      .get(baselineVersionId) as
      | { payload: string; analysis_id: string; version_no: number; grade: string | null; hops: number | null }
      | undefined;
    const newRow = db
      .query(
        "SELECT payload, analysis_id AS analysis_id, version_no AS version_no, data_confidence_grade AS grade, chain_hops AS hops FROM market_sizing_version WHERE id = ?",
      )
      .get(latestVersionId) as
      | { payload: string; analysis_id: string; version_no: number; grade: string | null; hops: number | null }
      | undefined;
    if (!oldRow || !newRow) return false;
    const diff = compareS1Versions(oldRow.payload, newRow.payload, {
      old: versionMetaFromPayload(baselineVersionId, oldRow.payload, {
        analysis_id: oldRow.analysis_id,
        version_no: oldRow.version_no,
        data_confidence_grade: oldRow.grade,
        chain_hops: oldRow.hops,
      }),
      new: versionMetaFromPayload(latestVersionId, newRow.payload, {
        analysis_id: newRow.analysis_id,
        version_no: newRow.version_no,
        data_confidence_grade: newRow.grade,
        chain_hops: newRow.hops,
      }),
    });
    return diff.material;
  } catch {
    return false;
  }
}

export const GET = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "read");
    if (denied) return denied;
  }
  const { id } = await params;
  const db = getDb();
  const opp = db.query("SELECT id, industry_id FROM opportunity WHERE id = ?").get(id) as
    | { id: string; industry_id: string | null }
    | undefined;
  if (!opp) return notFound();

  const ref = resolveS1Reference(db, id, { purpose: "industry_market" });
  const mirror = readEntryMarketMirrorConsistency(db, id);
  const latest = ref.industry_id ? latestCompletedS1(db, ref.industry_id) : null;
  const staleState = s1Staleness(db, id, ref.version_id, null);
  const derivationNow = currentEntryMarketDerivationStaleness(db, id);

  const latestSummary = latest
    ? {
        version_id: latest.version_id,
        analysis_id: latest.analysis_id,
        version_no: latest.version_no,
        completed_at: latest.completed_at,
        industry_id: latest.industry_id,
        data_confidence_grade: latest.data_confidence_grade,
      }
    : null;

  const affected: AffectedItem[] = [];
  const addIf = (
    kind: string,
    rowId: string,
    baseline: string | null,
    extra: { entry_market_derivation_hash?: string | null; archived?: boolean; derivationStale?: boolean } = {},
  ) => {
    const legacy = baseline === null;
    const stale = !legacy && latest !== null && baseline !== latest.version_id;
    affected.push({
      kind,
      id: rowId,
      s1_sizing_version_id: baseline,
      ...(extra.entry_market_derivation_hash !== undefined
        ? { entry_market_derivation_hash: extra.entry_market_derivation_hash }
        : {}),
      stale,
      ...(extra.derivationStale !== undefined ? { derivation_stale: extra.derivationStale } : {}),
      material: stale ? materialDiff(db, baseline, latest?.version_id ?? null) : false,
      legacy,
      archived: extra.archived ?? false,
    });
  };

  // Canonical opportunity pin itself.
  addIf("opportunity", id, ref.version_id);
  // entry_market mirror/derivation.
  if (mirror.exists) {
    addIf("entry_market", id, mirror.mirror_version_id, { derivationStale: derivationNow.stale });
  }
  // route_decision artifacts.
  try {
    const routeRows = db
      .query(
        "SELECT id, s1_sizing_version_id FROM route_decision WHERE opportunity_id = ? ORDER BY decided_at DESC, id DESC",
      )
      .all(id) as Array<{ id: string; s1_sizing_version_id: string | null }>;
    for (const r of routeRows) addIf("route_decision", r.id, r.s1_sizing_version_id);
  } catch {
    /* pre-0219 */
  }
  // brownfield_target artifacts.
  try {
    const targetRows = db
      .query(
        "SELECT id, s1_sizing_version_id, status FROM brownfield_target WHERE opportunity_id = ? ORDER BY created_at DESC, id DESC",
      )
      .all(id) as Array<{ id: string; s1_sizing_version_id: string | null; status: string }>;
    for (const t of targetRows)
      addIf("brownfield_target", t.id, t.s1_sizing_version_id, { archived: t.status === "excluded" });
  } catch {
    /* pre-0219 */
  }
  // opportunity_sketch_version artifacts.
  try {
    const sketchRows = db
      .query(
        "SELECT id, s1_sizing_version_id FROM opportunity_sketch_version WHERE opportunity_id = ? ORDER BY version_no DESC",
      )
      .all(id) as Array<{ id: string; s1_sizing_version_id: string | null }>;
    for (const s of sketchRows) addIf("opportunity_sketch_version", s.id, s.s1_sizing_version_id);
  } catch {
    /* pre-0219 */
  }
  // Projects promoted from this opportunity: business_case_model + gate decisions.
  const projects = db.query("SELECT id FROM md_project WHERE source_opportunity_id = ?").all(id) as Array<{
    id: string;
  }>;
  for (const p of projects) {
    try {
      const bcRows = db
        .query(
          "SELECT id, s1_sizing_version_id, entry_market_derivation_hash, entry_market_derivation_json, archived_at FROM business_case_model WHERE project_id = ? ORDER BY created_at DESC, id DESC",
        )
        .all(p.id) as Array<{
        id: string;
        s1_sizing_version_id: string | null;
        entry_market_derivation_hash: string | null;
        entry_market_derivation_json: string | null;
        archived_at: string | null;
      }>;
      for (const bc of bcRows) {
        let derivationStale = false;
        if (bc.entry_market_derivation_hash || bc.entry_market_derivation_json) {
          let parsed: Record<string, unknown> | null = null;
          if (bc.entry_market_derivation_json) {
            try {
              parsed = JSON.parse(bc.entry_market_derivation_json) as Record<string, unknown>;
            } catch {
              parsed = null;
            }
          }
          const reasons = parsed
            ? checkEntryMarketDerivationStaleness(db, id, {
                hash: bc.entry_market_derivation_hash,
                ...parsed,
              })
            : ["derivation_missing"];
          derivationStale = reasons.length > 0;
        }
        addIf("business_case_model", bc.id, bc.s1_sizing_version_id, {
          entry_market_derivation_hash: bc.entry_market_derivation_hash,
          archived: bc.archived_at != null,
          derivationStale,
        });
      }
    } catch {
      /* pre-0219 */
    }
    try {
      const refRows = db
        .query(
          `SELECT r.decision_id AS id, r.s1_sizing_version_id AS s1_sizing_version_id
           FROM gate_decision_s1_reference r JOIN gate_decision g ON g.id = r.decision_id
           WHERE g.entity_type = 'project' AND g.entity_id = ?
           ORDER BY g.decided_at DESC`,
        )
        .all(p.id) as Array<{ id: string; s1_sizing_version_id: string | null }>;
      for (const r of refRows) addIf("gate_decision", r.id, r.s1_sizing_version_id);
    } catch {
      /* pre-0219 */
    }
  }
  try {
    const refRows = db
      .query(
        `SELECT r.decision_id AS id, r.s1_sizing_version_id AS s1_sizing_version_id
         FROM gate_decision_s1_reference r JOIN gate_decision g ON g.id = r.decision_id
         WHERE g.entity_type = 'opportunity' AND g.entity_id = ?
         ORDER BY g.decided_at DESC`,
      )
      .all(id) as Array<{ id: string; s1_sizing_version_id: string | null }>;
    for (const r of refRows) addIf("gate_decision", r.id, r.s1_sizing_version_id);
  } catch {
    /* pre-0219 */
  }

  return ok(
    {
      opportunity_pin: s1ReferenceSummary(ref),
      entry_market_mirror: {
        exists: mirror.exists,
        version_id: mirror.mirror_version_id,
        sizing_version_id: mirror.mirror_version_id,
        consistent: mirror.consistent,
      },
      consistent: mirror.consistent,
      latest: latestSummary,
      stale: staleState.stale,
      derivation_stale: derivationNow.stale,
      derivation_stale_reasons: derivationNow.reasons,
      impact_diff: staleState.impact_diff,
      affected,
      legacy: staleState.legacy && !ref.version_id,
    },
    200,
  );
});
