#!/usr/bin/env bun
// @version 1.27.0
// 1.27.0: `report --locale <code>` threads the locale registry code into renderReport
// (localized glossary appendix + registry report-font map, 2026-12-19).
// 1.26.0: adds the read-only `kill:deal-shape-s7-listing [--json]` case (deal-shape-to-S7 ruling R-4, 2026-11-08).
// 1.24.1: lint-gate cleanup only (biome whole-file scan on the changed file blocked the quality
// gate) — `result.catalog` guards replace the `catalog!` non-null assertions in the fetch and
// md:sync cases (md:sync gains an explicit unreachable-branch guard: dart/law are catalog
// adapters, fetchSource always populates the catalog on the ok path), biome format drift; no
// behavior change.
// 1.24.0: `fetch --list` passes the db handle in the adapter ctx, so the krx listing includes the
// table-backed stock_series rows (migration 0187, owner decision 2026-11-02 option 1) alongside the seeds.
// 1.23.0: ADR-0189 phase P5 — the `fetch` and `md:sync` cases delegate to the shared fetchSource library
// (scripts/co-newbiz/jobs/collect/fetch-source.ts, design 2026-10-29-scheduled-jobs-design §3.2); the collect.*
// scheduler handlers call the same function. Output lines are unchanged (formatFetchEventLine).
/**
 * co-newbiz analysis-engine CLI — design v1.0 §4-8.
 *
 * Usage:
 *   bun scripts/co-newbiz/newbiz.ts <command> [options]
 *
 * Commands implemented so far (Stage 5 Waves 5.1-5.5 + CLI batch):
 *   db:migrate      Apply pending db/migrations/*.sql
 *   status          Print migration status
 *   proc:resolve    Merge a shared procedure with region/entity overrides
 *   fin:analyze     KPI report from a canonical financial model
 *   fin:pipeline    Full DART → canonical-model pipeline
 *   fin:driver-tree 5-level ROIC value driver tree
 *   simulate        Monte-Carlo simulation (contingent liabilities)
 *   rag             Six-dimension RAG assessment from a scenario JSON
 *   watch:run       Monitoring cycle — change detection, auto re-assess, notify
 *   model           Create a versioned run — input snapshot + overrides (v1:
 *                   records inputs only; valuation output arrives with the
 *                   model engine, scripts/co-newbiz/model.ts)
 *   diff            Variable-level bridge between two runs (model.ts)
 *   report          Render Markdown to docx/pdf/hwpx with glossary appendix
 *   hwp-extract     Extract text from a legacy binary .hwp file
 *   scorecard:rollup  Portfolio venture-scorecard rollup as JSON (ADR-0059;
 *                   empty DB is a valid zero point, exit 0)
 *   user:create     Create an account (pending) — password via stdin
 *   user:approve    Approve a pending account
 *   user:list       List accounts (identity columns only, never hashes)
 *   user:reset-password  Admin reset — temp password via stdin, forces change
 *   assume          Register an assumption row — same write path as
 *                   POST /api/assumptions (db/lib/assumption.ts, FR-DATA-07)
 *   glossary:lint   Weekly undefined-term report over skills/ + docs/
 *                   (ADR-0022; report-only, exit 0 — glossary-lint.ts)
 *   adr:new         Scaffold docs/adr/NNNN-<slug>.md from next free number
 *                   (workspace ADR format; refuses a duplicate title)
 *   db:export       SQLite → postgres-dialect schema+data dump (ADR-0002's
 *                   portability verification mechanism; db-export.ts)
 *   graph           Multi-element graph projection over skills/agents/
 *                   procedures/rules/decisions (design 2026-08-24 pilot;
 *                   --check drift-gates, --include-consumes enables the
 *                   suppressed exact-token consumes inference)
 *   context         Contextual bundle over the derived graph
 *                   (--skill <name> | --gate <Gate>)
 *
 *   fetch           Source-adapter data collection — k-dart/k-kosis/k-opendata/
 *                   k-law adapters (source-adapters.ts, design 2026-09-09);
 *                   delegates to the shared fetchSource library
 *                   (jobs/collect/fetch-source.ts, ADR-0189 P5) — observation
 *                   series upsert on (series_id, period) with a data_change_log
 *                   row per changed value; catalog sources produce natural-key
 *                   upserts
 *   md:sync         Master-data catalog sync from the adapters
 *                   (md_company/md_statute/md_source; idempotent) — the same
 *                   fetchSource library entry the collect.* handlers call
 *
 *   calibrate       Statistical proxy-hop calibration — python/correlation.py
 *                   (OLS + lead-lag + 95% CI) → proxy_link + single-hop
 *                   proxy_chain (grade B/C per R² eligibility; Wave A2)
 *   convert         Same-dimension unit conversion via md_unit.si_coefficient,
 *                   or proxy-chain conversion with compounded-CI band
 *                   (cross-dimension ad hoc math refused, FR-DATA-03)
 *
 *   policy:sync     Scan the policies/ tree into the policy registry
 *                   (migration 0011) — idempotent by doc_path; an edited
 *                   policy supersedes the old version row (append-mostly)
 *   governance:sync Scan the five governance layers (policies, procedures,
 *                   checklists, guidelines, templates) into the governance_doc
 *                   registry via the committed manifest
 *                   docs/governance/governance-registry.generated.json;
 *                   [--dry-run] plans only, [--check] fails on manifest drift
 *   policy:impact   Reference index for one policy: skills/procedures/
 *                   checklists/docs references + in-flight pinned projects
 *                   (the mechanical core of policy-change-impact-analysis)
 *   kill:legacy-ack-listing
 *                   One-time, read-only, non-blocking listing for the risk-officer of
 *                   legacy Screening kill_unassessed acknowledgements on in-flight
 *                   entities and the later gate that now re-asks each (ADR-0193 R-4);
 *                   [--json] prints the rows as JSON
 *   kill:deal-shape-s7-listing
 *                   One-time, read-only, non-blocking listing for the risk-officer of the deal-shape
 *                   re-scope to S7 (ruling R-4): brownfield opportunities already past target_screening whose
 *                   only #9 record is a pre_fs acknowledgement, and greenfield opportunities with live
 *                   deal-shape rows but zero viable shapes; [--json] prints the rows as JSON
 *   fin:project     One project's financial rollup as JSON — business-case
 *                   year-1 nets per scenario, valuation simulation
 *                   percentiles, charter KPI targets (read-only)
 *   wacc:derivation Rebuild the CAPM/WACC derivation — formulas and
 *                   substituted numbers — from a project's persisted `wacc.*`
 *                   component rows (ADR-0115) as markdown for S5/S8
 *                   deliverables (read-only)
 *
 * All documented commands are implemented. glossary ENTRY validation stays
 * at `bun glossary/_validate.ts` (package.json alias glossary:validate).
 * law:sync is served by `fetch --source law`. Unbuilt commands are not
 * stubbed here to avoid a command that silently does nothing.
 */

import { resolve } from "node:path";
import { runMigrations } from "../../db/migrate.ts";
import { getDb } from "../../db/client.ts";
import { resolveProcedure } from "./proc-resolve.ts";
import { computeKpis } from "./fin-analyze.ts";
import { runSimulation } from "./simulate.ts";
import { runFullPipeline } from "./fin-pipeline.ts";
import { computeDriverTree } from "./driver-tree.ts";
import { renderReport, type ReportFormat } from "./report.ts";
import { runHwpExtractCommand } from "./hwp-extract.ts";
import { runScorecardRollup } from "./scorecard-rollup.ts";
import { runRagAssessment } from "./rag.ts";
import { runWatchCycle, loadRescenariosDir } from "./watch-run.ts";
import { runModelCreate, runModelDiff } from "./model.ts";
import { runAssume } from "./assume.ts";
import { ASSUMPTION_KINDS } from "../../db/lib/assumption.ts";
import { lintGlossaryUsage, printGlossaryLintReport } from "./glossary-lint.ts";
import { scaffoldAdr } from "./adr-new.ts";
import { runExportCommand } from "./db-export.ts";
import { runGraphCommand, runContextCommand } from "./graph.ts";
import { formatFetchEventLine, type FetchSourceEvent } from "./jobs/collect/fetch-source.ts";
import { createUser, approveUser, listUsers, resetPassword } from "../../db/lib/accounts.ts";

const [command, ...args] = process.argv.slice(2);

/**
 * Stream fetchSource events to the console exactly as the pre-P5 fetch/md:sync
 * cases printed them (ADR-0189 P5: the CLI and the collect.* handlers share the
 * library; the printed lines stay byte-identical via formatFetchEventLine).
 */
function emitFetchEvent(e: FetchSourceEvent): void {
  const line = formatFetchEventLine(e);
  if (e.type === "failure") console.error(line);
  else if (e.type === "warn_unverified") console.warn(line);
  else console.log(line);
}

function printUsage(): void {
  console.log("Usage: bun scripts/co-newbiz/newbiz.ts <command>");
  console.log(
    'Commands: db:migrate, status, db:export [--dialect postgres] [--out <file>] [--db-path <path>], proc:resolve --procedure <name> [--entity <code>] [--region <code>] [--json], graph [--check] [--no-consumes], context --skill <name> | --gate <Gate>, fetch --source <dart|ecos|krx|kosis|law|opendata> [--series <id>] [--list] [--from YYYY-MM] [--to YYYY-MM] [--all], md:sync --source <dart|law> [--all], calibrate --from-industry <id> --to-industry <id> --from-series <id> --to-series <id> --from YYYY-MM --to YYYY-MM, convert --value <n> (--from-unit <code> --to-unit <code> | --chain <id>), policy:sync, governance:sync [--dry-run|--check], policy:impact --policy <id-or-doc-path>, kill:legacy-ack-listing [--json], kill:deal-shape-s7-listing [--json], fin:project --project <id>, fin:analyze <canonical-model-json-path>, fin:pipeline <dart-json-path>, fin:driver-tree <canonical-model-json-path>, simulate <scenario-json-path>, rag <scenario-json-path> [--db-path <path>], watch:run [--rescenarios-dir <dir>] [--db-path <path>], model --project <id> --label <label> [--from-run <id>] [--set key=value ...] [--db-path <path>], diff <runA> <runB> [--db-path <path>], report <markdown-path> [--format docx,pdf,hwpx] [--out-dir <dir>] [--no-glossary] [--locale <code>], scorecard:rollup [--review-cycle <YYYY-Qn>] [--db-path <path>], user:create <user-id> --role <admin|analyst|viewer> [--display-name <name>] [--db-path <path>], user:approve <user-id> [--db-path <path>], user:list [--db-path <path>], user:reset-password <user-id> [--db-path <path>], assume --run <id> --key <key> --kind <live|user|derived|assumed> --value <n> [--rationale "..."] [--anchor-ref <ref>] [--ttl-days <N>] [--as-of YYYY-MM-DD] [--db-path <path>], wacc:derivation --project <id> [--db-path <path>], glossary:lint [--root <dir>]... [--quiet-known], adr:new --title "..." [--status <status>] [--date YYYY-MM-DD] [--dir <dir>]',
  );
}

switch (command) {
  case "db:migrate": {
    const dbPathIdx = args.indexOf("--db-path");
    const dbPath = dbPathIdx >= 0 ? args[dbPathIdx + 1] : undefined;
    const { applied, skipped } = runMigrations(dbPath);
    console.log(`✅ Applied ${applied.length} migration(s): ${applied.join(", ") || "(none)"}`);
    console.log(`   Skipped ${skipped.length} already-applied migration(s).`);
    break;
  }
  case "status": {
    const db = getDb();
    const rows = db.query("SELECT filename, applied_at FROM schema_migrations ORDER BY filename").all();
    console.log(`Applied migrations (${rows.length}):`);
    for (const r of rows as { filename: string; applied_at: string }[]) {
      console.log(`  ${r.filename} — ${r.applied_at}`);
    }
    break;
  }
  case "proc:resolve": {
    const procedureIdx = args.indexOf("--procedure");
    const entityIdx = args.indexOf("--entity");
    const regionIdx = args.indexOf("--region");
    const jsonMode = args.includes("--json");

    const procedureName = procedureIdx >= 0 ? args[procedureIdx + 1] : undefined;
    if (!procedureName) {
      console.error("proc:resolve requires --procedure <name>");
      process.exit(1);
    }
    const result = resolveProcedure(procedureName, {
      entity: entityIdx >= 0 ? args[entityIdx + 1] : undefined,
      region: regionIdx >= 0 ? args[regionIdx + 1] : undefined,
    });
    if (jsonMode) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Procedure: ${result.procedureKey}`);
      console.log(`Layers applied: ${result.layersApplied.join(" -> ")}`);
      console.log(`\nSteps:`);
      for (const s of result.steps) {
        console.log(`  [${s._source}] ${s.id}. (${s.gate}) ${s.agent_key} / ${s.skill_key} -> ${s.output_type}`);
      }
      if (Object.keys(result.thresholds).length > 0) {
        console.log(`\nThresholds:`);
        for (const [k, v] of Object.entries(result.thresholds)) {
          console.log(`  ${k}: ${v}`);
        }
      }
    }
    break;
  }
  case "fin:analyze": {
    const [modelPath] = args;
    if (!modelPath) {
      console.error("fin:analyze requires a canonical-model JSON path");
      process.exit(1);
    }
    try {
      const report = await computeKpis(modelPath);
      console.log(JSON.stringify(report, null, 2));
    } catch (err) {
      console.error(`fin:analyze failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "simulate": {
    const [scenarioPath] = args;
    if (!scenarioPath) {
      console.error("simulate requires a scenario JSON path");
      process.exit(1);
    }
    try {
      const result = await runSimulation(scenarioPath);
      console.log(JSON.stringify(result, null, 2));
    } catch (err) {
      console.error(`simulate failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "rag": {
    const [scenarioPath] = args;
    if (!scenarioPath) {
      console.error("rag requires a scenario JSON path");
      process.exit(1);
    }
    const dbPathIdx = args.indexOf("--db-path");
    const dbPath = dbPathIdx >= 0 ? args[dbPathIdx + 1] : undefined;
    try {
      const result = runRagAssessment(scenarioPath, dbPath);
      console.log(JSON.stringify(result, null, 2));
    } catch (err) {
      console.error(`rag failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "watch:run": {
    const dirIdx = args.indexOf("--rescenarios-dir");
    const dbPathIdx = args.indexOf("--db-path");
    const dbPath = dbPathIdx >= 0 ? args[dbPathIdx + 1] : undefined;
    const db = getDb(dbPath);
    try {
      const rescenarios = dirIdx >= 0 ? loadRescenariosDir(args[dirIdx + 1]) : undefined;
      const result = runWatchCycle(db, { now: new Date().toISOString(), rescenarios });
      console.log(JSON.stringify(result, null, 2));
    } catch (err) {
      console.error(`watch:run failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "fin:pipeline": {
    const [dartPath] = args;
    if (!dartPath) {
      console.error("fin:pipeline requires a DART JSON path");
      process.exit(1);
    }
    try {
      const result = await runFullPipeline(dartPath);
      console.log(JSON.stringify(result, null, 2));
    } catch (err) {
      console.error(`fin:pipeline failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "fin:driver-tree": {
    const [modelPath] = args;
    if (!modelPath) {
      console.error("fin:driver-tree requires a canonical-model JSON path");
      process.exit(1);
    }
    try {
      const tree = await computeDriverTree(modelPath);
      console.log(JSON.stringify(tree, null, 2));
    } catch (err) {
      console.error(`fin:driver-tree failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "report": {
    const [markdownPath, ...rest] = args;
    if (!markdownPath) {
      console.error("report requires a Markdown path");
      process.exit(1);
    }
    const fmtIdx = rest.indexOf("--format");
    const outDirIdx = rest.indexOf("--out-dir");
    const localeIdx = rest.indexOf("--locale");
    const formats = (fmtIdx >= 0 ? rest[fmtIdx + 1] : "docx,pdf,hwpx")
      .split(",")
      .map((s) => s.trim()) as ReportFormat[];
    try {
      const results = await renderReport(markdownPath, formats, {
        outDir: outDirIdx >= 0 ? rest[outDirIdx + 1] : undefined,
        noGlossary: rest.includes("--no-glossary"),
        locale: localeIdx >= 0 ? rest[localeIdx + 1] : undefined,
      });
      console.log(JSON.stringify(results, null, 2));
    } catch (err) {
      console.error(`report failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "scorecard:rollup": {
    // Group-operator aggregate view (ADR-0059 E.4) — no actor guard by
    // design; see scorecard-rollup.ts for the posture rationale.
    const cycleIdx = args.indexOf("--review-cycle");
    const dbPathIdx = args.indexOf("--db-path");
    const reviewCycle = cycleIdx >= 0 ? args[cycleIdx + 1] : undefined;
    const dbPath = dbPathIdx >= 0 ? args[dbPathIdx + 1] : undefined;
    try {
      console.log(runScorecardRollup({ reviewCycle, dbPath }));
    } catch (err) {
      console.error(`scorecard:rollup failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "user:create": {
    const [userId] = args;
    const roleIdx = args.indexOf("--role");
    const dnIdx = args.indexOf("--display-name");
    const dbPathIdx = args.indexOf("--db-path");
    const dbPath = dbPathIdx >= 0 ? args[dbPathIdx + 1] : undefined;
    const role = roleIdx >= 0 ? args[roleIdx + 1] : undefined;
    if (!userId || !role) {
      console.error("user:create requires <user-id> and --role <admin|analyst|viewer>");
      process.exit(1);
    }
    // Password comes from stdin, never from argv — a shell history or a
    // process listing must not be able to capture it (FR-SEC-09).
    const password = (await Bun.stdin.text()).trim();
    if (!password) {
      console.error("user:create: password expected on stdin (piped or typed)");
      process.exit(1);
    }
    try {
      await createUser(getDb(dbPath), {
        userId,
        role: role as "admin" | "analyst" | "viewer",
        password,
        displayName: dnIdx >= 0 ? args[dnIdx + 1] : undefined,
        createdBy: "cli",
        now: new Date().toISOString(),
      });
      console.log(`✅ Account '${userId}' created (pending approval).`);
    } catch (err) {
      console.error(`user:create failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "user:approve": {
    const [userId] = args;
    const dbPathIdx = args.indexOf("--db-path");
    const dbPath = dbPathIdx >= 0 ? args[dbPathIdx + 1] : undefined;
    if (!userId) {
      console.error("user:approve requires <user-id>");
      process.exit(1);
    }
    try {
      approveUser(getDb(dbPath), { userId, approvedBy: "cli", now: new Date().toISOString() });
      console.log(`✅ Account '${userId}' approved.`);
    } catch (err) {
      console.error(`user:approve failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "user:list": {
    const dbPathIdx = args.indexOf("--db-path");
    const dbPath = dbPathIdx >= 0 ? args[dbPathIdx + 1] : undefined;
    const users = listUsers(getDb(dbPath));
    console.log(JSON.stringify(users, null, 2));
    break;
  }
  case "user:reset-password": {
    const [userId] = args;
    const dbPathIdx = args.indexOf("--db-path");
    const dbPath = dbPathIdx >= 0 ? args[dbPathIdx + 1] : undefined;
    if (!userId) {
      console.error("user:reset-password requires <user-id>");
      process.exit(1);
    }
    const tempPassword = (await Bun.stdin.text()).trim();
    if (!tempPassword) {
      console.error("user:reset-password: temporary password expected on stdin");
      process.exit(1);
    }
    try {
      await resetPassword(getDb(dbPath), { userId, tempPassword, resetBy: "cli", now: new Date().toISOString() });
      console.log(`✅ Password reset for '${userId}' — must_change_password=1, all sessions revoked.`);
    } catch (err) {
      console.error(`user:reset-password failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "model": {
    const projectIdx = args.indexOf("--project");
    const labelIdx = args.indexOf("--label");
    const fromRunIdx = args.indexOf("--from-run");
    const dbPathIdx = args.indexOf("--db-path");
    const dbPath = dbPathIdx >= 0 ? args[dbPathIdx + 1] : undefined;
    // Repeated flag: every "--set key=value" contributes one pair, so
    // collect values positionally rather than via indexOf (first-match only).
    const setPairs = args.filter((_, i) => i > 0 && args[i - 1] === "--set");
    const projectId = projectIdx >= 0 ? args[projectIdx + 1] : undefined;
    const label = labelIdx >= 0 ? args[labelIdx + 1] : undefined;
    if (!projectId || !label) {
      console.error('model requires --project <id> and --label "v1 Pre-FS"');
      console.error("(v1 records the versioned input snapshot; valuation output arrives with the model engine)");
      process.exit(1);
    }
    try {
      const result = runModelCreate(
        {
          projectId,
          label,
          fromRunId: fromRunIdx >= 0 ? args[fromRunIdx + 1] : undefined,
          setPairs,
        },
        dbPath,
      );
      console.log(JSON.stringify(result, null, 2));
    } catch (err) {
      console.error(`model failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "diff": {
    const [runA, runB] = args;
    const dbPathIdx = args.indexOf("--db-path");
    const dbPath = dbPathIdx >= 0 ? args[dbPathIdx + 1] : undefined;
    if (!runA || !runB) {
      console.error("diff requires <runA> <runB>");
      process.exit(1);
    }
    try {
      const bridge = runModelDiff(runA, runB, dbPath);
      console.log(JSON.stringify(bridge, null, 2));
    } catch (err) {
      console.error(`diff failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "assume": {
    const runIdx = args.indexOf("--run");
    const keyIdx = args.indexOf("--key");
    const kindIdx = args.indexOf("--kind");
    const valueIdx = args.indexOf("--value");
    const asOfIdx = args.indexOf("--as-of");
    const rationaleIdx = args.indexOf("--rationale");
    const anchorIdx = args.indexOf("--anchor-ref");
    const ttlIdx = args.indexOf("--ttl-days");
    const dbPathIdx = args.indexOf("--db-path");
    const dbPath = dbPathIdx >= 0 ? args[dbPathIdx + 1] : undefined;
    const runId = runIdx >= 0 ? args[runIdx + 1] : undefined;
    const key = keyIdx >= 0 ? args[keyIdx + 1] : undefined;
    const kind = kindIdx >= 0 ? args[kindIdx + 1] : undefined;
    const rawValue = valueIdx >= 0 ? args[valueIdx + 1] : undefined;
    if (!runId || !key || !kind || rawValue === undefined) {
      console.error("assume requires --run <id> --key <key> --kind <live|user|derived|assumed> --value <n>");
      console.error("(--as-of defaults to today; kind='assumed' requires --rationale, FR-DATA-07)");
      process.exit(1);
    }
    try {
      const row = runAssume(
        {
          runId,
          assumptionKey: key,
          kind,
          value: Number(rawValue),
          asOf: asOfIdx >= 0 ? args[asOfIdx + 1] : undefined,
          rationale: rationaleIdx >= 0 ? args[rationaleIdx + 1] : undefined,
          anchorRef: anchorIdx >= 0 ? args[anchorIdx + 1] : undefined,
          ttlDays: ttlIdx >= 0 ? Number(args[ttlIdx + 1]) : undefined,
        },
        dbPath,
      );
      console.log(JSON.stringify(row, null, 2));
    } catch (err) {
      console.error(`assume failed: ${(err as Error).message}`);
      console.error(`kinds: ${[...ASSUMPTION_KINDS].join("|")}`);
      process.exit(1);
    }
    break;
  }
  case "wacc:derivation": {
    // ADR-0115 — rebuild the CAPM/WACC build-up from persisted `wacc.*`
    // component rows as markdown, for pasting into S5/S8 deliverables.
    // Read-only: a missing component layer prints guidance, never a scalar.
    const projIdx = args.indexOf("--project");
    const projectId = projIdx >= 0 ? args[projIdx + 1] : undefined;
    const dbPathIdx = args.indexOf("--db-path");
    const dbPath = dbPathIdx >= 0 ? args[dbPathIdx + 1] : undefined;
    if (!projectId) {
      console.error("wacc:derivation: --project <id> is required.");
      process.exit(2);
    }
    const { loadProjectComponents, resolveProjectWacc, resolveProjectHurdleIrr } = await import("../../db/lib/wacc.ts");
    const { assembleDerivation, formatPct } = await import("../../db/lib/wacc-components.ts");
    const db = getDb(dbPath);
    const wacc = resolveProjectWacc(db, projectId);
    const hurdle = resolveProjectHurdleIrr(db, projectId);
    const { components } = loadProjectComponents(db, projectId);
    if (components.length === 0) {
      console.error(`wacc:derivation: no wacc.* components recorded for project '${projectId}'.`);
      console.error("Run the CAPM 분해 session first (POST /api/projects/{id}/wacc with mode='capm').");
      process.exit(1);
    }
    const derivation = assembleDerivation(components);
    const lines: string[] = [];
    lines.push("## WACC 산식 분해");
    lines.push("");
    lines.push(
      `확정 WACC: **${formatPct(wacc.value)}** (${wacc.source}${wacc.run_id ? `, run ${wacc.run_id}` : ""}) · Hurdle IRR: ${hurdle ? formatPct(hurdle.value) : "—"}`,
    );
    lines.push("");
    lines.push(`베타 경로: ${derivation.betaPath ?? "—"}`);
    lines.push("");
    lines.push("| 항목 | 산식 | 대입 | 결과 |");
    lines.push("|---|---|---|---|");
    for (const s of derivation.steps) {
      lines.push(`| ${s.item} | \`${s.formula}\` | ${s.substitution} | **${s.resultLabel ?? formatPct(s.result)}** |`);
    }
    lines.push("");
    lines.push("| 가정 키 | 값 | kind | 출처 / 근거 | 기준일 |");
    lines.push("|---|---|---|---|---|");
    const RAW_KEYS = new Set([
      "wacc.beta_levered",
      "wacc.beta_unlevered",
      "wacc.observed_de",
      "wacc.target_de",
      "wacc.beta_r2",
    ]);
    for (const c of components) {
      const raw = derivation.components[c.key];
      const shown = RAW_KEYS.has(c.key) ? String(raw) : formatPct(raw);
      lines.push(
        `| \`${c.key}\` | ${shown} | ${c.kind} | ${c.rationale ?? "—"}${c.anchor_ref ? ` (${c.anchor_ref})` : ""} | ${c.as_of} |`,
      );
    }
    console.log(lines.join("\n"));
    break;
  }
  case "db:export": {
    // ADR-0002's portability verification mechanism — the export the ADR
    // promises but that never existed. Dialect is postgres (only target
    // named by the ADR); warnings print to stderr, dump to stdout/--out.
    const dialectIdx = args.indexOf("--dialect");
    const dialect = dialectIdx >= 0 ? args[dialectIdx + 1] : "postgres";
    if (dialect !== "postgres") {
      console.error(`db:export: unsupported dialect '${dialect}' — only 'postgres' (ADR-0002) is implemented.`);
      process.exit(1);
    }
    runExportCommand(args);
    break;
  }
  case "hwp-extract": {
    await runHwpExtractCommand(args);
    break;
  }
  case "glossary:lint": {
    // Report-only (exit 0 regardless of findings) — the glossary-curator
    // triages weekly; this is not a pipeline gate. See glossary-lint.ts.
    const roots: string[] = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "--root" && args[i + 1]) roots.push(resolve(args[i + 1]));
    }
    printGlossaryLintReport(lintGlossaryUsage(roots.length > 0 ? { roots } : {}), {
      quietKnown: args.includes("--quiet-known"),
    });
    break;
  }
  case "fetch": {
    const sourceIdx = args.indexOf("--source");
    const source = sourceIdx >= 0 ? args[sourceIdx + 1] : undefined;
    if (!source || !["dart", "ecos", "krx", "kosis", "law", "opendata"].includes(source)) {
      console.error("fetch: --source is required (dart | ecos | kosis | law | opendata).");
      process.exit(2);
    }
    const { SOURCE_ADAPTERS } = await import("./source-adapters.ts");
    const { fetchSource, resolveMonthlyPeriods } = await import("./jobs/collect/fetch-source.ts");
    const adapter = SOURCE_ADAPTERS[source];
    const db = getDb();
    const seriesIdIdx = args.indexOf("--series");
    const seriesArg = seriesIdIdx >= 0 ? args[seriesIdIdx + 1] : undefined;
    const fromIdx = args.indexOf("--from");
    const toIdx = args.indexOf("--to");
    const fromArg = fromIdx >= 0 ? args[fromIdx + 1] : undefined;
    const toArg = toIdx >= 0 ? args[toIdx + 1] : undefined;
    const all = args.includes("--all");

    // CLI-side guards keep their exact pre-P5 messages and exit codes; the
    // heavy lifting (md_source/unit registration, upserts, change detection)
    // lives in the shared fetchSource library (ADR-0189 P5, design §3.2).
    if (adapter.kind === "observations") {
      if (args.includes("--list")) {
        // The db handle rides in ctx so krx --list shows the table-backed
        // stock_series rows (migration 0187) the nightly job will actually
        // collect — not just the static seeds.
        const catalog = await adapter.listSeries({ db });
        for (const s of catalog) {
          console.log(
            `${s.seriesId}\t${s.tblId ?? "-"}\t${s.periodType}\t${s.unitCode}\tverified=${s._verified === true}\t${s.title}`,
          );
        }
        break;
      }
      if (!adapter.isEnabled()) {
        console.error(
          `fetch: ${adapter.credentialEnv} is not set — the ${source} adapter (${adapter.kSkill}) is disabled.`,
        );
        process.exit(2);
      }
      // Same validation (messages + exit 2) the pre-P5 resolver performed inline.
      try {
        resolveMonthlyPeriods(fromArg, toArg);
      } catch (err) {
        console.error(`fetch: ${(err as Error).message}`);
        process.exit(2);
      }
    } else if (source === "dart" && !all) {
      // catalog adapters: md:sync semantics. dart's corpCode dump is a full-market
      // dump (~100k rows) — require explicit opt-in so a typo'd fetch never
      // pulls it uninvited (law's whitelist default keeps it small).
      console.error("fetch: dart catalog is the full-market corpCode dump — pass --all explicitly.");
      process.exit(2);
    }

    const result = await fetchSource(db, source, { seriesArg, fromArg, toArg, all, emit: emitFetchEvent });
    if (!result.ok) {
      if (result.reason === "credential_missing") {
        console.error(
          `fetch: ${result.credentialEnv} is not set — the ${source} adapter (${result.kSkill}) is disabled.`,
        );
        process.exit(2);
      }
      console.error(`fetch: no series matched '${result.seriesArg}' — fetch --list shows the seeded catalog.`);
      process.exit(1);
    }
    if (result.kind === "catalog" && result.catalog) {
      console.log(`${source}: ${result.catalog.inserted} inserted, ${result.catalog.existing} already present.`);
    }
    if (result.failures.length > 0) {
      console.error(`fetch: ${result.failures.length} isolated failure(s).`);
      process.exit(1);
    }
    break;
  }
  case "calibrate": {
    const opt = (name: string): string | undefined => {
      const i = args.indexOf(name);
      return i >= 0 ? args[i + 1] : undefined;
    };
    const fromIndustryId = opt("--from-industry");
    const toIndustryId = opt("--to-industry");
    const fromSeriesId = opt("--from-series");
    const toSeriesId = opt("--to-series");
    const periodFrom = opt("--from");
    const periodTo = opt("--to");
    if (!fromIndustryId || !toIndustryId || !fromSeriesId || !toSeriesId || !periodFrom || !periodTo) {
      console.error("calibrate: --from-industry --to-industry --from-series --to-series --from --to are all required.");
      process.exit(2);
    }
    const { runCalibrate } = await import("./calibrate.ts");
    const r = await runCalibrate({
      fromIndustryId,
      toIndustryId,
      fromSeriesId,
      toSeriesId,
      periodFrom,
      periodTo,
      maxLagMonths: opt("--max-lag") ? Number(opt("--max-lag")) : undefined,
      evidenceRef: opt("--evidence-ref"),
    });
    console.log(JSON.stringify(r, null, 2));
    break;
  }
  case "convert": {
    const { convertUnits, convertViaProxyChain } = await import("./convert.ts");
    const valueIdx = args.indexOf("--value");
    const value = valueIdx >= 0 ? Number(args[valueIdx + 1]) : NaN;
    if (!Number.isFinite(value)) {
      console.error("convert: --value <number> is required.");
      process.exit(2);
    }
    const chainIdx = args.indexOf("--chain");
    if (chainIdx >= 0) {
      console.log(JSON.stringify(convertViaProxyChain(value, args[chainIdx + 1]), null, 2));
      break;
    }
    const opt = (name: string): string | undefined => {
      const i = args.indexOf(name);
      return i >= 0 ? args[i + 1] : undefined;
    };
    const fromUnit = opt("--from-unit");
    const toUnit = opt("--to-unit");
    if (!fromUnit || !toUnit) {
      console.error("convert: --from-unit and --to-unit are required (or --chain <proxy_chain_id>).");
      process.exit(2);
    }
    console.log(JSON.stringify(convertUnits(value, fromUnit, toUnit), null, 2));
    break;
  }
  case "policy:sync": {
    const { syncPolicies } = await import("./policy-sync.ts");
    const r = await syncPolicies();
    console.log(`policy:sync — ${r.inserted} inserted, ${r.superseded} superseded, ${r.unchanged} unchanged.`);
    for (const d of r.docs) console.log(`  [${d.action}] ${d.path} (${d.policyId})`);
    break;
  }
  case "governance:sync": {
    const { runGovernanceSync } = await import("./governance-sync.ts");
    process.exitCode = await runGovernanceSync(args);
    break;
  }
  case "policy:impact": {
    const idx = args.indexOf("--policy");
    const ref = idx >= 0 ? args[idx + 1] : undefined;
    if (!ref) {
      console.error("policy:impact: --policy <id-or-doc-path> is required.");
      process.exit(2);
    }
    const { policyImpact } = await import("./policy-sync.ts");
    const report = policyImpact(ref);
    console.log(JSON.stringify(report, null, 2));
    break;
  }
  case "kill:legacy-ack-listing": {
    const { listLegacyScreeningKillAcks } = await import("../../app/web-next/lib/gate-kill-legacy.ts");
    const rows = listLegacyScreeningKillAcks(getDb());
    if (args.includes("--json")) {
      console.log(JSON.stringify(rows, null, 2));
    } else {
      console.log(
        `kill:legacy-ack-listing - ${rows.length} legacy Screening kill_unassessed acknowledgement(s) on in-flight entities (read-only, non-blocking; ADR-0193 R-4).`,
      );
      for (const r of rows) {
        console.log(
          `  ${r.entity_type}:${r.entity_id}${r.entity_name ? ` (${r.entity_name})` : ""} decided by ${r.decided_by} at ${r.decided_at}: ${r.key} -> ${r.implicit_carry ? `implicit carry, re-asked at ${r.reevaluate_at}` : "reached at Screening"}`,
        );
      }
    }
    break;
  }
  case "kill:deal-shape-s7-listing": {
    const { listDealShapeRescope } = await import("../../app/web-next/lib/gate-kill-deal-shape.ts");
    const listing = listDealShapeRescope(getDb());
    if (args.includes("--json")) {
      console.log(JSON.stringify(listing, null, 2));
    } else {
      console.log(
        `kill:deal-shape-s7-listing - ${listing.past_target_screening.length} brownfield opportunity(ies) past target_screening whose only #9 record is a pre_fs acknowledgement (read-only, non-blocking; deal-shape-to-S7 R-4).`,
      );
      for (const r of listing.past_target_screening) {
        console.log(
          `  ${r.opportunity_id}${r.opportunity_name ? ` (${r.opportunity_name})` : ""}: pre_fs ack by ${r.pre_fs_decided_by} at ${r.pre_fs_decided_at} ("${r.acknowledgement_reason}"); target_screening GO ${r.target_screening_decision_id} at ${r.target_screening_decided_at}; live deal-shape rows now: ${r.live_recorded === null ? "none" : `${r.live_viable}/${r.live_recorded} viable`}`,
        );
      }
      console.log(
        `kill:deal-shape-s7-listing - ${listing.greenfield_zero_viable.length} greenfield opportunity(ies) with live deal-shape rows and zero viable shapes (stay visible as a trigger; action mark_conditional / RECYCLE).`,
      );
      for (const r of listing.greenfield_zero_viable) {
        console.log(
          `  ${r.opportunity_id}${r.opportunity_name ? ` (${r.opportunity_name})` : ""}: ${r.live_recorded} live row(s), latest ${r.latest_at}`,
        );
      }
    }
    break;
  }
  case "fin:project": {
    const idx = args.indexOf("--project");
    const projectId = idx >= 0 ? args[idx + 1] : undefined;
    if (!projectId) {
      console.error("fin:project: --project <id> is required.");
      process.exit(2);
    }
    const { projectFinancialRollup } = await import("./fin-project.ts");
    console.log(JSON.stringify(projectFinancialRollup(projectId), null, 2));
    break;
  }
  case "md:sync": {
    const sourceIdx = args.indexOf("--source");
    const source = sourceIdx >= 0 ? args[sourceIdx + 1] : undefined;
    if (!source || !["dart", "law"].includes(source)) {
      console.error("md:sync: --source is required (dart | law).");
      process.exit(2);
    }
    // ADR-0189 P5: md:sync and the collect.dart/collect.law handlers share the
    // same fetchSource catalog branch (registration + listCatalog + natural-key
    // upsert); only the message prefixes stay CLI-specific here.
    const { fetchSource } = await import("./jobs/collect/fetch-source.ts");
    const db = getDb();
    const result = await fetchSource(db, source, { all: args.includes("--all"), emit: emitFetchEvent });
    if (!result.ok) {
      if (result.reason === "no_series_matched") {
        // Unreachable: dart/law are catalog adapters (no series catalog).
        console.error(`md:sync: no series matched '${result.seriesArg}'.`);
        process.exit(1);
      }
      console.error(
        `md:sync: ${result.credentialEnv} is not set — the ${source} adapter (${result.kSkill}) is disabled.`,
      );
      process.exit(2);
    }
    if (!result.catalog) {
      // Unreachable: dart/law are catalog adapters — fetchSource always populates
      // the catalog result on the ok path (same contract as the fetch case above).
      console.error(`md:sync: '${source}' returned no catalog result.`);
      process.exit(2);
    }
    console.log(`md:sync ${source}: ${result.catalog.inserted} inserted, ${result.catalog.existing} already present.`);
    break;
  }

  case "adr:new": {
    const titleIdx = args.indexOf("--title");
    const statusIdx = args.indexOf("--status");
    const dateIdx = args.indexOf("--date");
    const dirIdx = args.indexOf("--dir");
    const title = titleIdx >= 0 ? args[titleIdx + 1] : undefined;
    if (!title) {
      console.error('adr:new requires --title "..."  (--status and --date default to Proposed / today)');
      process.exit(1);
    }
    try {
      const result = scaffoldAdr({
        title,
        status: statusIdx >= 0 ? args[statusIdx + 1] : undefined,
        date: dateIdx >= 0 ? args[dateIdx + 1] : undefined,
        dir: dirIdx >= 0 ? args[dirIdx + 1] : undefined,
      });
      console.log(`Created ${result.file} (ADR-${String(result.number).padStart(4, "0")})`);
      console.log("Reminder: add the entry to docs/adr/README.md once the ADR content is written.");
    } catch (err) {
      console.error(`adr:new failed: ${(err as Error).message}`);
      process.exit(1);
    }
    break;
  }
  case "graph": {
    // Multi-element graph projection (design 2026-08-24) — emit or drift-check.
    runGraphCommand(args);
    break;
  }
  case "context": {
    // Contextual bundle over the derived graph — skill- or gate-scoped.
    runContextCommand(args);
    break;
  }
  default:
    printUsage();
    if (command) process.exit(1);
}
