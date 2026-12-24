import type { Database } from "bun:sqlite";
import { listScenarioDefs, scenarioPublic } from "./catalog.ts";
import { deploymentProfile } from "./profile.ts";
import { getActiveRun, getLatestRun, listRunAccounts, listRuns, localeStatus } from "./runs.ts";

export function listTrainingScenarios(db: Database) {
  const profile = deploymentProfile();
  const scenarios = listScenarioDefs().map((def) => {
    const activeRun = getActiveRun(db, def.id);
    const latestRun = getLatestRun(db, def.id);
    return {
      ...scenarioPublic(def),
      active_run: activeRun,
      latest_run: latestRun,
      catalog_outdated:
        !!activeRun && (activeRun.scenario_version !== def.version || activeRun.manifest_hash !== def.manifest_hash),
      accounts: activeRun ? listRunAccounts(db, activeRun.id) : [],
      locales: {
        ko: localeStatus(db, "ko"),
        en: localeStatus(db, "en"),
        ja: localeStatus(db, "ja"),
      },
    };
  });
  const locales = (
    db.query("SELECT code, status, synced_at FROM md_locale ORDER BY code").all() as Array<{
      code: string;
      status: string;
      synced_at: string;
    }>
  ).map((r) => ({ ...r, registered: r.status !== "retired" }));
  const recentRuns = listRuns(db, 20);
  const accountsSummary = db
    .query(
      `SELECT a.run_id, a.scenario_id, a.account_kind, a.role, u.status, COUNT(*) AS count
         FROM training_scenario_account a
         JOIN training_scenario_run r ON r.id = a.run_id
         LEFT JOIN app_user u ON u.user_id = a.user_id
        WHERE r.status = 'active'
        GROUP BY a.run_id, a.scenario_id, a.account_kind, a.role, u.status
        ORDER BY a.scenario_id, a.account_kind, a.role`,
    )
    .all() as Array<{
    run_id: string;
    scenario_id: string;
    account_kind: string;
    role: string;
    status: string | null;
    count: number;
  }>;
  return {
    profile,
    is_training_profile: profile === "training",
    locales,
    scenarios,
    recent_runs: recentRuns.map((run) => ({ ...run })),
    accounts_summary: accountsSummary,
  };
}
