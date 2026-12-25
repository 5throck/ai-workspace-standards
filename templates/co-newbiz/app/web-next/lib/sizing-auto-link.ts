// ADR-0179 amendment slice B (auto-link addition) + S2~S8 S1 reference
// linkage (design 2026-12-15-s2-s1-version-linkage-design D-3):
// the opportunity -> S1 sizing link is set AUTOMATICALLY when the
// opportunity's industry has a completed S1 market-sizing analysis, and kept
// current on a newer completion — UNLESS:
//   - a person has manually written the link at least once (pin OR clear):
//     manual override wins FOREVER (provenance "manual"), or
//   - a structural downstream artifact exists (entry-market step/record,
//     route decision, brownfield target, gate decision, source project,
//     linked business case model, sketch version): the link is structurally
//     frozen (provenance "frozen_structural", audit
//     `opportunity_sizing_link.freeze` target `<id>#sizing-link@structural:<reason>`
//     once).
// "Latest completed" is the shared latestCompletedS1 definition
// (created_at DESC, version_no DESC). No schema change: audit_log is the
// lineage of the link.
import type { Database } from "bun:sqlite";
import { appendAudit } from "../../../db/lib/access-control.ts";
import { latestCompletedS1 } from "./s1-reference.ts";

/** Whether ANY manual link write exists for this opportunity (pin or clear)
 *  — a manual act freezes auto-link forever. The audit target format is the
 *  manual route's `<id>#sizing-link@<via>`. */
function hasManualLinkWrite(db: Database, opportunityId: string): boolean {
  const row = db
    .query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'opportunity_sizing_link.write' AND target LIKE ?")
    .get(`${opportunityId}#sizing-link@%`) as { n: number };
  return row.n > 0;
}

/** Display provenance: the LAST link audit decides — auto vs manual vs
 *  frozen_structural vs none. Tolerant: no audits = "none". */
export function sizingLinkProvenance(
  db: Database,
  opportunityId: string,
): "auto" | "manual" | "frozen_structural" | "none" {
  const row = db
    .query(
      "SELECT action FROM audit_log WHERE action IN ('opportunity_sizing_link.write', 'opportunity_sizing_link.auto', 'opportunity_sizing_link.freeze') AND target LIKE ?" +
        " ORDER BY id DESC LIMIT 1",
    )
    .get(`${opportunityId}#sizing-link@%`) as { action: string } | undefined;
  if (!row) return "none";
  if (row.action === "opportunity_sizing_link.auto") return "auto";
  if (row.action === "opportunity_sizing_link.freeze") return "frozen_structural";
  return "manual";
}

export type StructuralFreezeReason =
  | "entry_market"
  | "route_decision"
  | "brownfield_target"
  | "gate_decision"
  | "project"
  | "business_case_model"
  | "sketch_version";

/** D-3 structural freeze triggers (7): the first existing artifact in a
 *  deterministic order names the freeze reason; null when none exists. */
export function structuralFreezeReason(db: Database, opportunityId: string): StructuralFreezeReason | null {
  const has = (sql: string, ...params: Array<string | number | null>): boolean => {
    const row = db.query(sql).get(...params);
    return row !== undefined && row !== null;
  };
  // 1. entry_market_step row or entry_market record (derivation chain / entry-market inputs)
  if (
    has("SELECT 1 FROM entry_market WHERE opportunity_id = ? LIMIT 1", opportunityId) ||
    has(
      "SELECT 1 FROM entry_market_step s JOIN entry_market e ON e.id = s.entry_market_id WHERE e.opportunity_id = ? LIMIT 1",
      opportunityId,
    )
  )
    return "entry_market";
  // 2. route_decision row
  if (has("SELECT 1 FROM route_decision WHERE opportunity_id = ? LIMIT 1", opportunityId)) return "route_decision";
  // 3. brownfield_target row
  if (has("SELECT 1 FROM brownfield_target WHERE opportunity_id = ? LIMIT 1", opportunityId))
    return "brownfield_target";
  // 4. gate_decision row (opportunity or a project promoted from this opportunity)
  if (
    has("SELECT 1 FROM gate_decision WHERE entity_type = 'opportunity' AND entity_id = ? LIMIT 1", opportunityId) ||
    has(
      "SELECT 1 FROM gate_decision g JOIN md_project p ON p.id = g.entity_id WHERE g.entity_type = 'project' AND p.source_opportunity_id = ? LIMIT 1",
      opportunityId,
    )
  )
    return "gate_decision";
  // 5. source project exists
  if (has("SELECT 1 FROM md_project WHERE source_opportunity_id = ? LIMIT 1", opportunityId)) return "project";
  // 6. business_case_model linked through the project
  if (
    has(
      "SELECT 1 FROM business_case_model m JOIN md_project p ON p.id = m.project_id WHERE p.source_opportunity_id = ? LIMIT 1",
      opportunityId,
    )
  )
    return "business_case_model";
  // 7. opportunity_sketch_version row
  if (has("SELECT 1 FROM opportunity_sketch_version WHERE opportunity_id = ? LIMIT 1", opportunityId))
    return "sketch_version";
  return null;
}

/** Write the freeze audit once per opportunity (first freeze only). */
function recordFreezeOnce(
  db: Database,
  opportunityId: string,
  reason: StructuralFreezeReason,
  actor: string,
  now: string,
): void {
  try {
    const exists = db
      .query("SELECT 1 FROM audit_log WHERE action = 'opportunity_sizing_link.freeze' AND target LIKE ? LIMIT 1")
      .get(`${opportunityId}#sizing-link@structural:%`);
    if (exists) return;
    appendAudit(db, {
      actor,
      action: "opportunity_sizing_link.freeze",
      target: `${opportunityId}#sizing-link@structural:${reason}`,
      now,
    });
  } catch {
    // Audit best effort must not corrupt the link state.
  }
}

/** D-3: synchronize entry_market.sizing_version_id mirror with the canonical
 *  opportunity pin (same transaction as the pin write by the caller). */
export function syncEntryMarketMirror(db: Database, opportunityId: string, versionId: string | null): void {
  if (!versionId) return; // entry_market.sizing_version_id is NOT NULL; a cleared pin leaves the mirror untouched
  try {
    db.run("UPDATE entry_market SET sizing_version_id = ? WHERE opportunity_id = ?", [versionId, opportunityId]);
  } catch {
    // older DBs without entry_market: no-op
  }
}

/** Set the auto link (columns + mirror + audit). Returns the version id when a
 *  link landed. */
function pinAutoLink(db: Database, opportunityId: string, versionId: string, actor: string, now: string): string {
  db.transaction(() => {
    db.run(
      "UPDATE opportunity SET sizing_analysis_id = (SELECT analysis_id FROM market_sizing_version WHERE id = ?), sizing_version_id = ? WHERE id = ?",
      [versionId, versionId, opportunityId],
    );
    syncEntryMarketMirror(db, opportunityId, versionId);
    appendAudit(db, {
      actor,
      action: "opportunity_sizing_link.auto",
      target: `${opportunityId}#sizing-link@auto`,
      now,
    });
  })();
  return versionId;
}

/** Auto-link one opportunity if unlinked, not frozen, and a completed
 *  industry analysis exists. Returns the linked version id or null (with
 *  the reason) — never throws, never fabricates. */
export function autoLinkSizing(
  db: Database,
  opportunityId: string,
  actor: string,
  now: string,
): { version_id: string | null; reason: string } {
  const opp = db.query("SELECT industry_id, sizing_version_id FROM opportunity WHERE id = ?").get(opportunityId) as
    | { industry_id: string | null; sizing_version_id: string | null }
    | undefined;
  if (!opp) return { version_id: null, reason: "not_found" };
  if (hasManualLinkWrite(db, opportunityId)) return { version_id: null, reason: "frozen_manual" };
  if (opp.sizing_version_id) return { version_id: null, reason: "already_linked" };
  if (!opp.industry_id) return { version_id: null, reason: "no_industry" };
  const versionId = latestCompletedS1(db, opp.industry_id)?.version_id ?? null;
  if (!versionId) return { version_id: null, reason: "no_completed_analysis" };
  const structural = structuralFreezeReason(db, opportunityId);
  if (structural) {
    recordFreezeOnce(db, opportunityId, structural, actor, now);
    return { version_id: null, reason: "frozen_structural" };
  }
  return { version_id: pinAutoLink(db, opportunityId, versionId, actor, now), reason: "linked" };
}

/** Lazy auto-link on the READ path (pre-existing opportunities). Failure
 *  degrades to returning the unlinked state: never throws, never blocks GET. */
export function lazyAutoLinkOnRead(db: Database, opportunityId: string, now: string): string | null {
  try {
    const r = autoLinkSizing(db, opportunityId, "system:lazy-read", now);
    return r.version_id;
  } catch {
    return null; // corrupted state / unexpected failure -> degrade to unlinked
  }
}

/** Auto-follow on a NEW completed version: refresh every opportunity of the
 *  industry whose link is not frozen — unlinked ones get linked, and links
 *  that are still auto-provenanced move to the newer version. Manual
 *  overrides and structurally frozen opportunities stay put (the UI hint
 *  `newer_version_available` flags staleness instead). Called from the
 *  market-sizing pipeline after a version completes. Returns the number of
 *  links written. */
export function refreshAutoSizingLinks(db: Database, industryId: string, actor: string, now: string): number {
  const opps = db
    .query("SELECT id, sizing_version_id FROM opportunity WHERE industry_id = ?")
    .all(industryId) as Array<{ id: string; sizing_version_id: string | null }>;
  const latest = latestCompletedS1(db, industryId)?.version_id ?? null;
  if (!latest) return 0;
  let written = 0;
  for (const o of opps) {
    if (hasManualLinkWrite(db, o.id)) continue; // manual override wins forever
    if (o.sizing_version_id === latest) continue;
    if (o.sizing_version_id && sizingLinkProvenance(db, o.id) === "manual") continue; // frozen
    const structural = structuralFreezeReason(db, o.id);
    if (structural) {
      recordFreezeOnce(db, o.id, structural, actor, now);
      continue;
    }
    pinAutoLink(db, o.id, latest, actor, now);
    written++;
  }
  return written;
}
