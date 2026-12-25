// @version 1.0.0
import { parseArgs } from "node:util";
import { getDb, resetDb } from "../../db/client.ts";
import { previewGateSnapshot, type SnapshotEntity } from "../../app/web-next/lib/gate-snapshot.ts";
import { summarizeGatePrecheck, type GatePrecheckSnapshotView } from "../../app/web-next/lib/gate-precheck.ts";

const { values } = parseArgs({
  options: {
    project: { type: "string" },
    opportunity: { type: "string" },
    gate: { type: "string" },
    actor: { type: "string" },
    "db-path": { type: "string" },
  },
});

const gate = values.gate;
if ((!values.project && !values.opportunity) || !gate) {
  throw new Error(
    "Usage: bun scripts/co-newbiz/gate-precheck.ts (--project ID | --opportunity ID) --gate screening|pre_fs|target_screening|fs|dd|entity_ic|group_ic [--actor ID] [--db-path PATH]",
  );
}
const entityType: SnapshotEntity = values.project ? "project" : "opportunity";
const entityId = (values.project ?? values.opportunity) as string;
const db = getDb(values["db-path"]);
try {
  let actor = values.actor ?? null;
  if (!actor) {
    const projectId =
      values.project ??
      (
        db.query("SELECT project_id FROM opportunity WHERE id = ?").get(entityId) as {
          project_id: string | null;
        } | null
      )?.project_id ??
      null;
    const member = projectId
      ? (db
          .query(
            `SELECT user_id FROM project_member WHERE project_id = ? AND revoked_at IS NULL
             ORDER BY CASE project_role WHEN 'lead' THEN 0 WHEN 'contributor' THEN 1 WHEN 'reviewer' THEN 2 ELSE 3 END
             LIMIT 1`,
          )
          .get(projectId) as { user_id: string } | null)
      : null;
    actor = member?.user_id ?? null;
  }
  if (!actor) {
    throw new Error("gate-precheck: no active project member found; pass --actor <active project user id>.");
  }
  const built = previewGateSnapshot(
    {
      entityType,
      entityId,
      gate,
      actor,
      db,
      now: new Date().toISOString(),
    },
    { fresh: true },
  );
  const report = summarizeGatePrecheck(built.snapshot as unknown as GatePrecheckSnapshotView);
  console.log(JSON.stringify(report, null, 2));
  if (report.status === "blocked_by_enforced_hard_block") process.exitCode = 2;
} finally {
  resetDb();
}
