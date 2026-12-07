#!/usr/bin/env bun
// @version 1.0.0
// v1.0.0 (2026-12-07, T-20261207-002 — spec
//          docs/designs/2026-12-07-fleet-visibility-policy-design.md §4-§5,
//          ADR-0113 clause 8): the fleet repository visibility drift check the
//          policy of record describes. READ-ONLY: it never changes a
//          repository's visibility — containment of a private-classified
//          repository observed public is an owner decision with an incident
//          record (ADR-0113 clause 3).
//
// Three inputs, each with a single owner (design §4.1):
//   - member set  → listFleetProjects() in scripts/lib/fleet.ts (SOLE derivation
//                   path; this script never re-derives membership, never globs
//                   Projects/co-*). docs/fleet-membership.json stays exclusion-only.
//   - expected    → the classification tables in
//                   docs/governance/fleet-visibility-policy.md (parsed, never
//                   duplicated in code — a second copy would drift from the
//                   document it claims to enforce, design §4.5).
//   - observed    → `gh api repos/<owner>/<repo> --jq .visibility` per member.
//
// Verdicts (design §4.3) — two DISTINCT non-zero classes, never conflated:
//   DRIFT                    expected != observed. A Private-classified repo
//                            observed public is labelled SEV1 and names the
//                            repository id + observation time; a Public-classified
//                            repo observed private is a policy-drift finding.
//                            exit 1.
//   ENUMERATION SHORTFALL    the comparison could not be completed for some
//                            member: policy document unreadable/unparseable, a
//                            classification row that is missing/unparsed/duplicated,
//                            a row naming a non-member, a member with no row, or a
//                            probe that failed / returned a value outside
//                            public|private. "Unknown" reported as "clean" is the
//                            exact failure the policy's false enforcement claim
//                            produced (design §4.4). exit 2.
//   both present             exit 3. Both classes are printed with their own block.
//   clean                    exit 0.
//
// Usage:
//   bun scripts/fleet-visibility-check.ts                     # table + summary
//   bun scripts/fleet-visibility-check.ts --json              # machine-readable (runner)
//   bun scripts/fleet-visibility-check.ts --owner 5throck     # default owner
//   bun scripts/fleet-visibility-check.ts --root <path>       # workspace root override
//   bun scripts/fleet-visibility-check.ts --help
//
// Exit codes: 0 clean · 1 drift · 2 enumeration shortfall · 3 both · 4 usage error.
//
// Nightly wiring: STEP 0b of the unified 03:00 batch runner (ADR-0105), before
// the merge sweeps — the runner aborts the run on a non-zero exit and hands a
// SEV1 to the owner. On demand from the workspace root. L0-only: a variant
// project has no fleet to classify and docs/fleet-membership.json is never
// propagated (design §4.2/§4.5).

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { listFleetProjects } from "./lib/fleet.ts";

/** Default GitHub owner of the 16-member template fleet (policy of record). */
export const DEFAULT_OWNER = "5throck";

/** Policy document path, relative to the workspace root. */
export const POLICY_REL_PATH = "docs/governance/fleet-visibility-policy.md";

const PUBLIC_HEADING_RE = /^###\s+Public Whitelist\b/i;
const PRIVATE_HEADING_RE = /^###\s+Private Repositories\b/i;
const ANY_HEADING_RE = /^#{1,3}\s+/;
const TABLE_SEPARATOR_RE = /^\|[\s:|-]+\|?\s*$/;
const ROW_RE = /^\|\s*`([a-z0-9][a-z0-9-]*)`\s*\|\s*\**\s*(public|private)\s*\**\s*\|/i;

export type Visibility = "public" | "private";

export interface PolicyRow {
  id: string;
  expected: Visibility;
}

export type PolicyParse = { ok: true; rows: PolicyRow[] } | { ok: false; detail: string };

export type ProbeResult = { ok: true; visibility: Visibility } | { ok: false; detail: string };

export type Probe = (repo: string) => ProbeResult;

export type RowVerdict = "match" | "sev1" | "policy-drift" | "unknown" | "unclassified";

export interface MemberRow {
  repo: string;
  expected: Visibility | null;
  live: Visibility | "unknown";
  verdict: RowVerdict;
}

export type ShortfallKind =
  | "fleet-registry-invalid"
  | "policy-unreadable"
  | "policy-unparsed"
  | "duplicate-classification"
  | "member-without-row"
  | "row-without-member"
  | "probe-failed";

export interface Shortfall {
  kind: ShortfallKind;
  repo?: string;
  detail: string;
}

export type VerdictClass = "clean" | "drift" | "enumeration-shortfall" | "drift+enumeration-shortfall";

export interface CheckResult {
  verdict: VerdictClass;
  exitCode: 0 | 1 | 2 | 3;
  owner: string;
  observedAt: string;
  counts: {
    members: number;
    public: number;
    private: number;
    unknown: number;
    drift: number;
    sev1: number;
    policyDrift: number;
    shortfalls: number;
  };
  rows: MemberRow[];
  shortfalls: Shortfall[];
  summary: string;
}

// ── Policy parsing (design §4.5 decision 1: parse, never duplicate) ─────────

/**
 * Parse the two fixed classification tables out of the policy document.
 * Fail-closed: absent headings, an empty table, or a table row that does not
 * match the `| \`<id>\` | **Public|Private** |…` shape is an error — never
 * "no rows, no mismatches" (design §4.4).
 */
export function parseVisibilityPolicy(text: string): PolicyParse {
  const lines = text.split(/\r?\n/);
  const rows: PolicyRow[] = [];
  const seen = new Map<string, Visibility>();
  let section: Visibility | null = null;
  let sectionName = "";
  let publicRows = 0;
  let privateRows = 0;
  let sawPublicHeading = false;
  let sawPrivateHeading = false;

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (PUBLIC_HEADING_RE.test(line)) {
      section = "public";
      sectionName = "Public Whitelist";
      sawPublicHeading = true;
      continue;
    }
    if (PRIVATE_HEADING_RE.test(line)) {
      section = "private";
      sectionName = "Private Repositories";
      sawPrivateHeading = true;
      continue;
    }
    if (ANY_HEADING_RE.test(line)) {
      section = null;
      continue;
    }
    if (section === null) continue;
    const t = line.trim();
    if (!t.startsWith("|")) continue;
    if (TABLE_SEPARATOR_RE.test(t)) continue;
    const firstCell = t.slice(1).split("|")[0]?.trim().replaceAll("`", "").toLowerCase() ?? "";
    if (firstCell === "repository") continue; // table header row

    const m = ROW_RE.exec(t);
    if (!m) {
      return { ok: false, detail: `unparsed classification row under '${sectionName}': ${t}` };
    }
    const id = m[1].toLowerCase();
    const cellVisibility = m[2].toLowerCase() as Visibility;
    if (cellVisibility !== section) {
      return {
        ok: false,
        detail: `row '${id}' sits under '${sectionName}' but its Visibility cell says '${cellVisibility}'`,
      };
    }
    const prior = seen.get(id);
    if (prior !== undefined) {
      return {
        ok: false,
        detail: `duplicate classification row for '${id}' (${prior} and ${cellVisibility}) — an unreadable duplicate could hide a member`,
      };
    }
    seen.set(id, cellVisibility);
    rows.push({ id, expected: cellVisibility });
    if (section === "public") publicRows++;
    else privateRows++;
  }

  if (!sawPublicHeading) {
    return { ok: false, detail: "no '### Public Whitelist' heading — the public classification table is missing" };
  }
  if (!sawPrivateHeading) {
    return { ok: false, detail: "no '### Private Repositories' heading — the private classification table is missing" };
  }
  if (publicRows === 0) return { ok: false, detail: "the Public Whitelist table has no classification rows" };
  if (privateRows === 0) return { ok: false, detail: "the Private Repositories table has no classification rows" };

  rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { ok: true, rows };
}

// ── Evaluation (pure; the unit suite injects the probe — no network) ────────

export interface EvaluateInput {
  owner: string;
  /** Repo names derived through listFleetProjects() — never re-derived. */
  members: string[];
  /** Policy document text, or null when it could not be read. */
  policyText: string | null;
  probe: Probe;
  /** Injected for deterministic tests. */
  observedAt?: string;
}

/**
 * Join member set × expected classification × observed visibility and map the
 * result to one of the four verdict classes (design §4.3/§4.4).
 */
export function evaluateVisibility(input: EvaluateInput): CheckResult {
  const observedAt = input.observedAt ?? new Date().toISOString();
  const members = [...new Set(input.members)].sort();
  const shortfalls: Shortfall[] = [];
  const rows: MemberRow[] = [];

  if (input.policyText === null) {
    shortfalls.push({ kind: "policy-unreadable", detail: `${POLICY_REL_PATH} could not be read` });
    for (const repo of members) rows.push({ repo, expected: null, live: "unknown", verdict: "unclassified" });
    return finish(input.owner, observedAt, members, rows, shortfalls);
  }

  const parsed = parseVisibilityPolicy(input.policyText);
  if (!parsed.ok) {
    shortfalls.push({ kind: "policy-unparsed", detail: parsed.detail });
    for (const repo of members) rows.push({ repo, expected: null, live: "unknown", verdict: "unclassified" });
    return finish(input.owner, observedAt, members, rows, shortfalls);
  }

  // A parse failure already fails closed; the row-level checks below add the
  // coverage direction (member ⇄ policy) that a "two-way" compare would miss.
  const expected = new Map<string, Visibility>(parsed.rows.map((r) => [r.id, r.expected]));
  if (expected.size !== parsed.rows.length) {
    shortfalls.push({
      kind: "duplicate-classification",
      detail: "the parsed classification table contains a duplicate id",
    });
  }
  const memberSet = new Set(members);
  for (const repo of members) {
    if (!expected.has(repo)) {
      shortfalls.push({
        kind: "member-without-row",
        repo,
        detail: `'${repo}' is a derived fleet member with no row in ${POLICY_REL_PATH}`,
      });
    }
  }
  for (const row of parsed.rows) {
    if (!memberSet.has(row.id)) {
      shortfalls.push({
        kind: "row-without-member",
        repo: row.id,
        detail: `'${row.id}' is classified in ${POLICY_REL_PATH} but is not a derived fleet member (enumeration shortfall — is it cloned under Projects/?)`,
      });
    }
  }

  for (const repo of members) {
    const want = expected.get(repo) ?? null;
    const probed = input.probe(repo);
    if (!probed.ok) {
      shortfalls.push({ kind: "probe-failed", repo, detail: probed.detail });
      rows.push({ repo, expected: want, live: "unknown", verdict: "unknown" });
      continue;
    }
    const live = probed.visibility;
    if (want === null) {
      rows.push({ repo, expected: null, live, verdict: "unclassified" });
      continue;
    }
    if (want === live) {
      rows.push({ repo, expected: want, live, verdict: "match" });
      continue;
    }
    // want === "private" && live === "public" → SEV1 (never conflated with a
    // public→private access-loss finding, design §4.3 / ADR-0113 clauses 3-4).
    rows.push({ repo, expected: want, live, verdict: want === "private" ? "sev1" : "policy-drift" });
  }

  return finish(input.owner, observedAt, members, rows, shortfalls);
}

function finish(
  owner: string,
  observedAt: string,
  members: string[],
  rows: MemberRow[],
  shortfalls: Shortfall[],
): CheckResult {
  const sev1 = rows.filter((r) => r.verdict === "sev1").length;
  const policyDrift = rows.filter((r) => r.verdict === "policy-drift").length;
  const drift = sev1 + policyDrift;
  const unknown = rows.filter((r) => r.verdict === "unknown").length;
  const hasShortfall = shortfalls.length > 0;
  const verdict: VerdictClass =
    drift > 0 && hasShortfall
      ? "drift+enumeration-shortfall"
      : drift > 0
        ? "drift"
        : hasShortfall
          ? "enumeration-shortfall"
          : "clean";
  const exitCode = verdict === "clean" ? 0 : verdict === "drift" ? 1 : verdict === "enumeration-shortfall" ? 2 : 3;
  const counts = {
    members: members.length,
    public: rows.filter((r) => r.expected === "public").length,
    private: rows.filter((r) => r.expected === "private").length,
    unknown,
    drift,
    sev1,
    policyDrift,
    shortfalls: shortfalls.length,
  };
  const label =
    verdict === "clean"
      ? "CLEAN"
      : verdict === "drift"
        ? "DRIFT"
        : verdict === "enumeration-shortfall"
          ? "ENUMERATION-SHORTFALL"
          : "DRIFT+ENUMERATION-SHORTFALL";
  const summary =
    `fleet-visibility: ${label} — ${counts.members} members, ` +
    `${counts.public} public / ${counts.private} private, ` +
    `${counts.drift} drift (${counts.sev1} SEV1), ${counts.shortfalls} enumeration shortfall (exit ${exitCode})`;
  return { verdict, exitCode, owner, observedAt, counts, rows, shortfalls, summary };
}

// ── Live probe (`gh api` — the ticket's named read path) ────────────────────

/** Real probe: `gh api repos/<owner>/<repo> --jq .visibility`, read-only. */
export function ghProbe(owner: string): Probe {
  return (repo: string) => {
    const path = `repos/${owner}/${repo}`;
    const r = spawnSync("gh", ["api", path, "--jq", ".visibility"], { encoding: "utf-8" });
    if (r.error) {
      return { ok: false, detail: `gh api ${path} could not run: ${r.error.message}` };
    }
    if (r.status !== 0) {
      const stderr = (r.stderr ?? "").trim().split(/\r?\n/).slice(0, 3).join(" | ");
      return { ok: false, detail: `gh api ${path} exited ${r.status}${stderr ? `: ${stderr}` : ""}` };
    }
    const value = (r.stdout ?? "").trim().toLowerCase();
    if (value !== "public" && value !== "private") {
      return { ok: false, detail: `gh api ${path} returned '${value || "(empty)"}' — outside public|private` };
    }
    return { ok: true, visibility: value };
  };
}

// ── Formatting ──────────────────────────────────────────────────────────────

export function formatTable(result: CheckResult): string {
  const out: string[] = [];
  out.push(`Fleet visibility drift check — owner ${result.owner} — observed ${result.observedAt}`);
  out.push(`POLICY ${POLICY_REL_PATH} · MEMBERS derived via scripts/lib/fleet.ts`);
  out.push("");
  const repoW = Math.max("REPOSITORY".length, ...result.rows.map((r) => r.repo.length));
  const expW = Math.max("EXPECTED".length, ...result.rows.map((r) => (r.expected ?? "—").length));
  const liveW = Math.max("LIVE".length, ...result.rows.map((r) => r.live.length));
  const pad = (s: string, w: number) => s.padEnd(w);
  out.push(`${pad("REPOSITORY", repoW)}  ${pad("EXPECTED", expW)}  ${pad("LIVE", liveW)}  VERDICT`);
  for (const r of result.rows) {
    out.push(`${pad(r.repo, repoW)}  ${pad(r.expected ?? "—", expW)}  ${pad(r.live, liveW)}  ${r.verdict}`);
  }
  const sev1 = result.rows.filter((r) => r.verdict === "sev1");
  if (sev1.length > 0) {
    out.push("");
    out.push("SEV1 — private-classified repository observed public:");
    for (const r of sev1) {
      out.push(
        `  ${r.repo} observed '${r.live}' at ${result.observedAt}. ` +
          "Read-only check: containment (flip to private) is an owner decision with an incident record (ADR-0113 clause 3).",
      );
    }
  }
  const drift = result.rows.filter((r) => r.verdict === "policy-drift");
  if (drift.length > 0) {
    out.push("");
    out.push("Policy drift — public-classified repository observed private (report only; never flipped to public):");
    for (const r of drift) out.push(`  ${r.repo} observed '${r.live}' at ${result.observedAt}`);
  }
  if (result.shortfalls.length > 0) {
    out.push("");
    out.push(`ENUMERATION SHORTFALLS (${result.shortfalls.length}) — the comparison is incomplete:`);
    for (const s of result.shortfalls) {
      out.push(`  [${s.kind}]${s.repo ? ` ${s.repo}` : ""} — ${s.detail}`);
    }
  }
  out.push("");
  out.push(result.summary);
  return out.join("\n");
}

// ── CLI ─────────────────────────────────────────────────────────────────────

interface CliArgs {
  owner: string;
  root: string;
  json: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const out: CliArgs = {
    owner: DEFAULT_OWNER,
    root: resolve(import.meta.dir, ".."),
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") out.json = true;
    else if (arg === "--help" || arg === "-h") out.help = true;
    else if (arg === "--owner") out.owner = argv[++i] ?? "";
    else if (arg.startsWith("--owner=")) out.owner = arg.slice("--owner=".length);
    else if (arg === "--root") out.root = resolve(argv[++i] ?? ".");
    else if (arg.startsWith("--root=")) out.root = resolve(arg.slice("--root=".length));
    else {
      console.error(
        `fleet-visibility-check.ts: unknown argument '${arg}' (accepted: --json, --owner <org>, --root <path>, --help)`,
      );
      process.exit(4);
    }
  }
  if (out.owner.trim().length === 0) {
    console.error("fleet-visibility-check.ts: --owner requires a value");
    process.exit(4);
  }
  return out;
}

function readPolicy(root: string): string | null {
  const path = join(root, POLICY_REL_PATH);
  if (!existsSync(path)) return null;
  try {
    return readFileSync(path, "utf-8");
  } catch {
    return null;
  }
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`fleet-visibility-check.ts — read-only fleet repository visibility drift check

Usage: bun scripts/fleet-visibility-check.ts [--json] [--owner <org>] [--root <path>]

Compares the derived fleet member set (scripts/lib/fleet.ts), the classification
tables in ${POLICY_REL_PATH}, and each member's live visibility
(gh api repos/<owner>/<repo> --jq .visibility). Never changes visibility.

Exit codes: 0 clean · 1 drift · 2 enumeration shortfall · 3 both · 4 usage error.`);
    return;
  }

  const members: string[] = [];
  let registryFailure: Shortfall | null = null;
  try {
    for (const p of listFleetProjects(args.root)) members.push(basename(p));
  } catch (err) {
    registryFailure = {
      kind: "fleet-registry-invalid",
      detail: `fleet membership could not be derived (${err instanceof Error ? err.message : String(err)})`,
    };
  }

  const result = registryFailure
    ? finish(args.owner, new Date().toISOString(), [], [], [registryFailure])
    : evaluateVisibility({
        owner: args.owner,
        members,
        policyText: readPolicy(args.root),
        probe: ghProbe(args.owner),
      });

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatTable(result));
  }
  process.exit(result.exitCode);
}

if (import.meta.main) main();
