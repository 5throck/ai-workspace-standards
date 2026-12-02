/**
 * Report or gate ADR-0110 ticket content without displaying matched values.
 * @version 1.0.0
 */
// @l2-propagate: false
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { load, JSON_SCHEMA } from "js-yaml";
import { readContentConfig, readSensitiveTerms } from "./lib/ticket-content-config.ts";
import { evaluateTicketContent, recordShadowFindings } from "./lib/ticket-content-evaluate.ts";

const root = resolve(import.meta.dir, "..");
const filePattern = /^tickets\/governance\/(?:archive\/)?[TU]-\d{8}-\d{3,4}\.yaml$/;

function runGit(args: string[]): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error("Could not read the staged ticket index");
  return result.stdout;
}

function allTicketPaths(): string[] {
  const result: string[] = [];
  for (const sub of ["tickets/governance", "tickets/governance/archive"]) {
    let entries: string[];
    try {
      entries = readdirSync(join(root, sub));
    } catch {
      continue;
    }
    for (const entry of entries) {
      const path = `${sub}/${String(entry)}`;
      if (filePattern.test(path)) result.push(path);
    }
  }
  return result.sort();
}

export function validateTicketContents(args: string[]): number {
  if (!args.includes("--staged") && !args.includes("--all")) {
    console.error("Usage: bun scripts/validate-ticket-content.ts --staged | --all --report");
    return 2;
  }
  const staged = args.includes("--staged");
  const report = args.includes("--report");
  try {
    const config = readContentConfig(
      root,
      process.env,
      staged ? runGit(["show", ":docs/governance/ticket-content-gate.json"]) : undefined,
    );
    const loaded = readSensitiveTerms();
    if (loaded.warning) console.warn(`[ticket-content] WARN: ${loaded.warning}`);
    const paths = staged
      ? runGit(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z", "--", "tickets/governance"])
          .split("\0")
          .filter((path) => filePattern.test(path))
      : allTicketPaths();
    const counts = new Map<string, number>();
    let blockers = 0;
    for (const path of paths) {
      const raw = staged ? runGit(["show", `:${path}`]) : readFileSync(join(root, path), "utf8");
      let parsed: unknown;
      try {
        parsed = load(raw, { schema: JSON_SCHEMA });
      } catch {
        throw new Error(`Cannot parse ticket YAML: ${path}`);
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw new Error(`Invalid ticket YAML: ${path}`);
      const ticket = parsed as Record<string, unknown>;
      const decisionReader = staged
        ? (id: string) => {
            const result = spawnSync("git", ["show", `:docs/decisions/${id}.md`], { cwd: root, encoding: "utf8" });
            return result.status === 0 ? result.stdout : null;
          }
        : undefined;
      const result = evaluateTicketContent(root, ticket, config, loaded.terms, decisionReader);
      for (const finding of result.findings) {
        const key = `${path.includes("/archive/") ? "archive" : "governance"} ${finding.ruleKey}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      if (!report) {
        recordShadowFindings(root, ticket.id, result.shadow);
        for (const f of result.shadow)
          console.warn(`[ticket-content] would_block:${f.ruleKey} ${path} ${f.fieldPath}#${f.occurrence}`);
        for (const f of result.blocked)
          console.error(`[ticket-content] BLOCK ${f.ruleKey} ${path} ${f.fieldPath}#${f.occurrence}`);
      }
      blockers += report ? result.blocked.filter((f) => f.verdict === "HARD").length : result.blocked.length;
    }
    if (report)
      for (const [key, count] of [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)))
        console.log(`${key}: ${count}`);
    if (blockers) console.error(`[ticket-content] ${blockers} unresolved enforced finding(s)`);
    return blockers ? 1 : 0;
  } catch (err) {
    console.error(
      `[ticket-content] configuration or read failure: ${err instanceof Error ? err.message : "unknown error"}`,
    );
    return 1;
  }
}

if (import.meta.main) process.exit(validateTicketContents(process.argv.slice(2)));
