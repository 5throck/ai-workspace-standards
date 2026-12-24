// @version 1.0.0
import { parseArgs } from "node:util";
import { openReadOnlyDb, resetDb } from "../../db/client.ts";
import { loadInvestmentVectorsInput } from "../../app/web-next/lib/investment-simulation-input.ts";
import { auditStaffingPlan } from "../../app/web-next/lib/staffing-plan.ts";

const { values } = parseArgs({
  options: {
    project: { type: "string" },
    opportunity: { type: "string" },
    "db-path": { type: "string" },
  },
});

if (!values.project && !values.opportunity) {
  throw new Error(
    "Usage: bun scripts/co-newbiz/s5-staffing-check.ts (--project ID | --opportunity ID) [--db-path PATH]",
  );
}

const db = openReadOnlyDb(values["db-path"]);
try {
  let opportunityId = values.opportunity ?? null;
  if (!opportunityId) {
    const row = db.query("SELECT source_opportunity_id FROM md_project WHERE id = ?").get(values.project) as {
      source_opportunity_id: string | null;
    } | null;
    if (!row) throw new Error(`Project not found: ${values.project}`);
    if (!row.source_opportunity_id) throw new Error(`Project has no source opportunity: ${values.project}`);
    opportunityId = row.source_opportunity_id;
  }
  const input = loadInvestmentVectorsInput(db, opportunityId);
  if (!input?.staffing) {
    console.log(
      JSON.stringify(
        {
          project_id: values.project ?? null,
          opportunity_id: opportunityId,
          status: "no_staffing_plan",
          horizon: input?.horizon ?? null,
          findings: [],
          errorCount: 0,
          warningCount: 0,
          ok: true,
        },
        null,
        2,
      ),
    );
  } else {
    const report = auditStaffingPlan(input.staffing, input.horizon, input.manual as never[]);
    console.log(
      JSON.stringify(
        {
          project_id: values.project ?? null,
          opportunity_id: opportunityId,
          status: report.ok ? "ok" : "errors_found",
          ...report,
        },
        null,
        2,
      ),
    );
    if (!report.ok) process.exitCode = 1;
  }
} finally {
  resetDb();
}
