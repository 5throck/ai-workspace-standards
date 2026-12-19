#!/usr/bin/env bun
// @version 1.0.0
// v1.0.0 (2026-12-19, work/skill-graph-dashboard-implementation): local CLI for
//          the opt-in weekly aggregate ledger (design §"External project
//          measurement", local-only subset). Consent-gated: status shows the
//          enrollment state; enroll persists a random service-scoped identity;
//          preview builds the allowlisted weekly payload and prints the exact
//          fields before any submit; submit appends to the LOCAL ledger only —
//          there is no upload path in this tool. revoke stops collection and
//          clears queued payloads.
//
// Run: bun scripts/skill-graph-weekly-ledger.ts status|enroll|preview|submit|revoke
//          [--state-dir <dir>]   (default .pipeline-state/skill-graph-dashboard, gitignored)

import { defaultDashboardConfig, buildSnapshot } from "./lib/skill-graph-dashboard-models.ts";
import {
  enroll,
  revoke,
  ledgerStatus,
  buildWeeklyPreview,
  submitWeeklyReport,
  repairLedger,
  LEDGER_SCHEMA,
  SUPPRESSION_THRESHOLD,
} from "./lib/skill-graph-weekly-ledger.ts";
import { join } from "node:path";

const DEFAULT_STATE_DIR = join(".pipeline-state", "skill-graph-dashboard");

function parseArgs(argv: string[]): {
  cmd: string | null;
  stateDir: string;
  cohort?: "fleet" | "external-opt-in";
  templateFamily?: string;
} {
  let cmd: string | null = null;
  let stateDir = DEFAULT_STATE_DIR;
  let cohort: "fleet" | "external-opt-in" | undefined;
  let templateFamily: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--state-dir") stateDir = argv[++i]!;
    else if (a === "--cohort") cohort = argv[++i]! as "fleet" | "external-opt-in";
    else if (a === "--template-family") templateFamily = argv[++i]!;
    else if (!cmd && !a.startsWith("--")) cmd = a;
  }
  return { cmd, stateDir, cohort, templateFamily };
}

function loadMetricRows(): ReturnType<typeof buildSnapshot>["metrics"]["rows"] {
  const cfg = defaultDashboardConfig({});
  return buildSnapshot(cfg, {}).metrics.rows;
}

const { cmd, stateDir, cohort, templateFamily } = parseArgs(process.argv.slice(2));

if (!cmd || !["status", "enroll", "preview", "submit", "revoke", "repair"].includes(cmd)) {
  console.error(`Usage: bun scripts/skill-graph-weekly-ledger.ts status|enroll|preview|submit|revoke|repair [--state-dir <dir>]
Ledger schema: ${LEDGER_SCHEMA} · disclosure threshold: ${SUPPRESSION_THRESHOLD} distinct projects · local-only (no upload path)`);
  process.exit(2);
}

if (cmd === "status") {
  const st = ledgerStatus(stateDir);
  console.log(JSON.stringify(st, null, 2));
  if (!st.enrolled) console.log("Not enrolled. Collection and submission are OFF (default).");
  if (st.corruption.length > 0) {
    // Corruption is reported cleanly and never rewritten (QA round 4 item 5).
    console.error(`LEDGER CORRUPTION (${st.corruption.length}):`);
    for (const c of st.corruption) console.error(`  - ${c}`);
    console.error("History was not modified. Resolve manually before submitting.");
    process.exit(2);
  }
  process.exit(0);
}

if (cmd === "enroll") {
  const c = enroll(stateDir, { cohort, templateFamily });
  console.log(`Enrolled (consent v${c.consentVersion}).`);
  console.log(`  project id:      ${c.projectId}`);
  console.log(`  installation id: ${c.installationId}`);
  console.log(`  weekday/zone:    ${c.weekday} / ${c.timeZone}`);
  console.log(`  cohort:          ${c.cohort} (template family: ${c.templateFamily})`);
  console.log(`State dir: ${stateDir} — keep it out of version control.`);
  console.log("No data leaves this machine: the ledger is a local JSONL file.");
  process.exit(0);
}

const PENDING_PATH = join(stateDir, "pending-preview.json");

/** Persist the exact previewed payload so `submit` re-records precisely what
 * was shown (design: "Present the exact report and its allowed fields before
 * the pilot upload" and "Keep retries local"). A plain retry therefore hits
 * the digest-identical duplicate path — no double counting. */
function persistPending(payload: ReturnType<typeof buildWeeklyPreview>): void {
  const { mkdirSync, writeFileSync } = require("node:fs") as typeof import("node:fs");
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(PENDING_PATH, JSON.stringify(payload, null, 2));
}
function clearPending(): void {
  const { existsSync, unlinkSync } = require("node:fs") as typeof import("node:fs");
  try {
    if (existsSync(PENDING_PATH)) unlinkSync(PENDING_PATH);
  } catch {
    // best-effort: a leftover pending file is harmless but must not fail the revoke
  }
}

function loadPending(): ReturnType<typeof buildWeeklyPreview> | null {
  const { existsSync, readFileSync } = require("node:fs") as typeof import("node:fs");
  if (!existsSync(PENDING_PATH)) return null;
  try {
    const parsed = JSON.parse(readFileSync(PENDING_PATH, "utf-8")) as ReturnType<typeof buildWeeklyPreview>;
    if (parsed.schema !== 1 || parsed.ledgerSchema !== LEDGER_SCHEMA) return null;
    return parsed;
  } catch {
    return null;
  }
}

if (cmd === "preview") {
  let payload: ReturnType<typeof buildWeeklyPreview>;
  try {
    payload = buildWeeklyPreview(stateDir, loadMetricRows());
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    if (msg.includes("consent revoked")) {
      console.error(
        "Preview unavailable: consent revoked — collection is stopped. Run `status` for details or re-enroll with `enroll`.",
      );
    } else if (msg.includes("not enrolled")) {
      console.error("Preview unavailable: not enrolled. Opt in explicitly with `enroll`.");
    } else {
      console.error(`Preview unavailable: ${msg}`);
    }
    process.exit(1);
  }
  persistPending(payload);
  console.log("Exact payload that submit would record (allowlisted fields only):");
  console.log(JSON.stringify(payload, null, 2));
  const suppressed = Object.values(payload.capabilities).filter((c) => c.state === "suppressed").length;
  console.log(`\nCells suppressed below the ${SUPPRESSION_THRESHOLD}-project threshold: ${suppressed}`);
  if (payload.unavailable.length) console.log(`Unavailable: ${payload.unavailable.join(" · ")}`);
  process.exit(0);
}

if (cmd === "submit") {
  // Submit re-records exactly the previously previewed payload (QA round 2 d):
  // a stale or missing pending preview is an error — `preview` must be run
  // again explicitly. On success the pending file is cleared, so the next
  // submit always goes through a fresh preview.
  const payload = loadPending();
  if (!payload) {
    console.error("No pending preview — run `preview` first. submit never silently builds and submits.");
    process.exit(2);
  }
  const r = submitWeeklyReport(stateDir, payload);
  if (r.outcome === "accepted" || r.outcome === "duplicate-accepted") {
    clearPending();
  }
  console.log(`${r.outcome}: ${r.detail}`);
  process.exit(r.outcome === "accepted" || r.outcome === "duplicate-accepted" ? 0 : 1);
}

if (cmd === "repair") {
  // Explicit, audited repair (QA round 5 item 4): backup first, quarantine
  // offending lines, rewrite only the longest valid chain prefix; refuses
  // while a lock is held; never runs automatically.
  const report = repairLedger(stateDir);
  console.log(`${report.action}: ${report.message}`);
  if (report.backupPath) console.log(`  backup:     ${report.backupPath}`);
  if (report.quarantinePath) console.log(`  quarantine: ${report.quarantinePath}`);
  if (report.action === "refused-lock") process.exit(2);
  process.exit(0);
}

if (cmd === "revoke") {
  const r = revoke(stateDir);
  if (!r.revoked) {
    console.log("No active enrollment found — nothing to revoke.");
    process.exit(0);
  }
  clearPending();
  console.log(
    `Consent revoked. Collection stopped; ${r.clearedQueue} queued payload(s) cleared; pending preview discarded.`,
  );
  process.exit(0);
}
