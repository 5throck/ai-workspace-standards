// @version 1.1.0
/**
 * Import base_rate rows (ADR-0187 D2, migration 0181) from a JSON file.
 *
 * Every row must carry source, verified_on (YYYY-MM-DD), maintainer and
 * evidence_kind (internal_post_mortem | public_study | regulatory_statistic |
 * industry_dataset); an unsourced row rejects the WHOLE file, nothing is
 * written. Format: docs/architecture/base-rate-import-format.md.
 *
 * Usage: bun scripts/co-newbiz/import-base-rates.ts [--file <rows.json>] --actor <app_user id> [--dry-run] [--db-path <path>]
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getDb } from "../../db/client.ts";
import { importBaseRates } from "../../db/lib/base-rate.ts";

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

export function resolveReferenceFile(explicit: string | undefined, imageAvailable: boolean): string {
  if (explicit) return explicit;
  return imageAvailable
    ? "/opt/co-newbiz/reference/base-rates/2026-10-28-initial-public.json"
    : resolve(import.meta.dir, "../../db/data/base-rates/2026-10-28-initial-public.json");
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const imageReference = "/opt/co-newbiz/reference/base-rates/2026-10-28-initial-public.json";
  const file = resolveReferenceFile(flag(args, "--file"), existsSync(imageReference));
  const actor = flag(args, "--actor")?.trim();
  if (!actor) {
    console.error("usage: [--file <rows.json>] --actor <app_user id> [--dry-run] [--db-path <path>]");
    process.exit(1);
  }
  let rows: unknown;
  try {
    rows = JSON.parse(readFileSync(file, "utf-8"));
  } catch (err) {
    if (!existsSync(file) && /(^|\/)data\/base-rates\//.test(file) && !file.includes("db/data/base-rates/")) {
      console.error("Base-rate inputs moved to db/data/base-rates/; update the --file path.");
    }
    console.error(`cannot read ${file}: ${(err as Error).message}`);
    process.exit(1);
  }
  if (!Array.isArray(rows)) {
    console.error("the file must hold a JSON array of rows");
    process.exit(1);
  }
  const dbPath = flag(args, "--db-path");
  const db = dbPath ? getDb(dbPath) : getDb();
  // Person-attributed (boundary 1): the actor must be a real user account.
  if (!db.query("SELECT user_id FROM app_user WHERE user_id = ?").get(actor)) {
    console.error(`--actor ${actor} is not an app_user id`);
    process.exit(1);
  }
  const report = importBaseRates(db, rows, { actor, dryRun: args.includes("--dry-run") });
  console.log(JSON.stringify({ table: "base_rate", ...report }, null, 2));
  if (report.rejected.length) process.exit(2);
}
