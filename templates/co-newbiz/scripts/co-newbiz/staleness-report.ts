// @version 1.0.0
import { parseArgs } from "node:util";
import { openReadOnlyDb, resetDb } from "../../db/client.ts";
import { readChain, readEntryMarketMirrorConsistency } from "../../db/repositories/entry-market.repository.ts";
import { s5PinStatusForProject } from "../../app/web-next/lib/s5-plan-pin-s8.ts";
import { derivationHash } from "../../app/web-next/lib/entry-market.ts";
import { caseInputsForProject } from "../../app/web-next/lib/business-case-generator.ts";
import { reconcileS8ScenarioResults, type PersistedS8Scenario } from "../../app/web-next/lib/s8-automation.ts";
import { buildStalenessReport, type StalenessItem } from "../../app/web-next/lib/staleness-report.ts";

const { values } = parseArgs({
  options: {
    project: { type: "string" },
    "db-path": { type: "string" },
  },
});
if (!values.project) {
  throw new Error("Usage: bun scripts/co-newbiz/staleness-report.ts --project ID [--db-path PATH]");
}
const db = openReadOnlyDb(values["db-path"]);
try {
  const projectId = values.project;
  const project = db.query("SELECT id, source_opportunity_id FROM md_project WHERE id = ?").get(projectId) as {
    id: string;
    source_opportunity_id: string | null;
  } | null;
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const items: StalenessItem[] = [];

  // S2 entry-market derivation chain vs latest S8 model snapshot hash
  if (!project.source_opportunity_id) {
    items.push({ area: "s2_entry_market", status: "not_applicable", detail: "Project has no source opportunity." });
  } else {
    try {
      const chain = readChain(db, project.source_opportunity_id);
      if (!chain) {
        items.push({
          area: "s2_entry_market",
          status: "missing",
          detail: "No entry-market derivation chain recorded.",
        });
      } else {
        const currentHash = derivationHash(chain.steps);
        const latest = db
          .query(
            `SELECT id, entry_market_derivation_hash, entry_market_derivation_json
             FROM business_case_model WHERE project_id = ? AND archived_at IS NULL
             ORDER BY created_at DESC, id DESC LIMIT 1`,
          )
          .get(projectId) as {
          id: string;
          entry_market_derivation_hash: string | null;
          entry_market_derivation_json: string | null;
        } | null;
        const reasons: string[] = [];
        const storedHash = latest?.entry_market_derivation_hash ?? null;
        if (storedHash && storedHash !== currentHash) reasons.push("s8_snapshot_chain_hash_differs");
        const mirror = readEntryMarketMirrorConsistency(db, project.source_opportunity_id);
        if (mirror.exists && !mirror.consistent) reasons.push("entry_market_mirror_inconsistent");
        items.push({
          area: "s2_entry_market",
          status: reasons.length > 0 ? "stale" : "ok",
          detail:
            reasons.length > 0
              ? `Entry-market chain differs from downstream snapshot/mirror (${reasons.join(", ")}).`
              : `Entry-market chain has ${chain.steps.length} step(s) and matches downstream where present.`,
          reasons,
          data: {
            steps: chain.steps.length,
            current_hash: currentHash,
            latest_model_id: latest?.id ?? null,
            stored_hash: storedHash,
            mirror_consistent: mirror.exists ? mirror.consistent : null,
          },
        });
      }
    } catch (error) {
      items.push({
        area: "s2_entry_market",
        status: "missing",
        detail: `Entry-market chain could not be read: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  // S5 plan pin staleness
  try {
    const status = s5PinStatusForProject(db, projectId);
    items.push({
      area: "s5_pin",
      status: status.state === "stale" ? "stale" : status.state === "in_effect" ? "ok" : "not_applicable",
      detail:
        status.state === "stale"
          ? `S5 pin is stale: ${status.reasons.join(", ")}.`
          : status.state === "in_effect"
            ? "S5 pin is current."
            : "No S5 plan pin (copy path or non-greenfield project).",
      reasons: status.reasons,
      data: {
        state: status.state,
        path: status.path,
        pin_id: status.pin?.id ?? null,
        case_generated_on_pin: status.caseGeneratedOnPin,
      },
    });
  } catch (error) {
    items.push({
      area: "s5_pin",
      status: "not_applicable",
      detail: `S5 pin status unavailable: ${error instanceof Error ? error.message : String(error)}`,
    });
  }

  // S8 persisted scenario rows vs current inputs recomputation
  const rawRows = db
    .query(
      `SELECT m.id AS model_id, m.created_at AS model_created_at, v.scenario, v.percentile, v.npv_krw_m,
              v.irr, v.bep_year, v.note
       FROM business_case_model m JOIN valuation_simulation v ON v.model_id = m.id
       WHERE m.project_id = ? AND m.kind = 'valuation' AND m.target_id IS NULL AND m.archived_at IS NULL
         AND COALESCE(m.variant, 'market_forward') = 'market_forward'
       ORDER BY m.created_at DESC, m.id DESC, v.percentile ASC`,
    )
    .all(projectId) as Array<{
    model_id: string;
    model_created_at: string;
    scenario: "base" | "downside" | "upside";
    percentile: string;
    npv_krw_m: number;
    irr: number | null;
    bep_year: number | null;
    note: string | null;
  }>;
  const latestByScenario = new Map<string, { model_id: string; rows: typeof rawRows }>();
  for (const row of rawRows) {
    const existing = latestByScenario.get(row.scenario);
    if (!existing) latestByScenario.set(row.scenario, { model_id: row.model_id, rows: [row] });
    else if (existing.model_id === row.model_id) existing.rows.push(row);
  }
  if (latestByScenario.size === 0) {
    items.push({ area: "s8_scenarios", status: "missing", detail: "No persisted S8 scenario results." });
  } else {
    const persisted: PersistedS8Scenario[] = [...latestByScenario.values()].map((entry) => {
      const p50 = entry.rows.find((r) => r.percentile === "p50");
      return {
        scenario: entry.rows[0].scenario,
        model_id: entry.model_id,
        p05: entry.rows.find((r) => r.percentile === "p05")?.npv_krw_m ?? null,
        p50: p50?.npv_krw_m ?? null,
        p95: entry.rows.find((r) => r.percentile === "p95")?.npv_krw_m ?? null,
        irr: p50?.irr ?? null,
        bep_year: p50?.bep_year ?? null,
        note: p50?.note ?? null,
      };
    });
    const reconciliation = reconcileS8ScenarioResults(caseInputsForProject(projectId), persisted);
    const mismatches = reconciliation.filter((r) => !r.matches).map((r) => r.scenario);
    items.push({
      area: "s8_scenarios",
      status: mismatches.length > 0 ? "stale" : "ok",
      detail:
        mismatches.length > 0
          ? `Persisted S8 results differ from current-input recomputation: ${mismatches.join(", ")}.`
          : "Latest persisted S8 scenario results match current-input recomputation.",
      reasons: mismatches.length > 0 ? ["recomputation_differs"] : [],
      data: {
        scenarios: reconciliation.map((r) => ({
          scenario: r.scenario,
          model_id: r.model_id,
          matches: r.matches,
          deltas: r.deltas,
        })),
      },
    });
  }

  console.log(
    JSON.stringify({ project_id: projectId, ...buildStalenessReport(items, new Date().toISOString()) }, null, 2),
  );
} finally {
  resetDb();
}
