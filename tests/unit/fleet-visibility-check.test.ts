/**
 * Unit tests for scripts/fleet-visibility-check.ts v1.0.0 (T-20261207-002,
 * design docs/designs/2026-12-07-fleet-visibility-policy-design.md §4-§5,
 * ADR-0113 clause 8).
 *
 * The comparison and verdict mapping run against an INJECTED probe — no network
 * (AC-7 / design §4.4). The CLI's `--json` contract is covered by a fake `gh`
 * on PATH, the same no-network stub pattern as remote-collision.test.ts.
 *
 * Fixtures are inline policy documents (the parser is the unit under test), so
 * these tests do not read the live policy of record and cannot rot when it
 * changes.
 */

import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  evaluateVisibility,
  formatTable,
  parseVisibilityPolicy,
  type Probe,
  type ProbeResult,
  type Visibility,
} from "../../scripts/fleet-visibility-check.ts";

const REPO_ROOT = join(import.meta.dir, "..", "..");
const CLI = join(REPO_ROOT, "scripts", "fleet-visibility-check.ts");
const OBSERVED_AT = "2026-12-07T03:00:00.000Z";

/** Build a policy document with the two fixed classification tables. */
function policyDoc(publicIds: string[], privateIds: string[]): string {
  const rows = (ids: string[], label: "Public" | "Private") =>
    ids.map((id) => `| \`${id}\` | **${label}** | fixture evidence |`).join("\n");
  return `# Fleet Visibility Policy — fixture

## Policy Table (Baseline: fixture)

### Public Whitelist (${publicIds.length} Repositories)

| Repository | Visibility | Evidence / Basis |
|------------|------------|------------------|
${rows(publicIds, "Public")}

### Private Repositories (${privateIds.length} Repositories)

| Repository | Visibility | Evidence / Basis |
|------------|------------|------------------|
${rows(privateIds, "Private")}

---

## Governance Rules

1. fixture rule.
`;
}

/** Probe from a repo → visibility map; unknown repos report as probe failures. */
function fixtureProbe(map: Record<string, Visibility | "error">): Probe {
  return (repo: string): ProbeResult => {
    const v = map[repo];
    if (v === undefined) return { ok: false, detail: `fixture: no live value for ${repo}` };
    if (v === "error") return { ok: false, detail: `fixture: gh api failed for ${repo}` };
    return { ok: true, visibility: v };
  };
}

function run(
  members: string[],
  publicIds: string[],
  privateIds: string[],
  live: Record<string, Visibility | "error">,
) {
  return evaluateVisibility({
    owner: "5throck",
    members,
    policyText: policyDoc(publicIds, privateIds),
    probe: fixtureProbe(live),
    observedAt: OBSERVED_AT,
  });
}

// ── Policy parser ───────────────────────────────────────────────────────────

describe("parseVisibilityPolicy (fail-closed, design §4.4)", () => {
  test("PP-T1 parses both tables and their visibilities", () => {
    const parsed = parseVisibilityPolicy(policyDoc(["co-a", "co-b"], ["co-c"]));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows).toEqual([
      { id: "co-a", expected: "public" },
      { id: "co-b", expected: "public" },
      { id: "co-c", expected: "private" },
    ]);
  });

  test("PP-T2 a missing Private heading is an error, never zero rows", () => {
    const text = "# t\n\n### Public Whitelist (1)\n\n| Repository | Visibility |\n|---|---|\n| `co-a` | **Public** |\n";
    const parsed = parseVisibilityPolicy(text);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.detail).toContain("Private Repositories");
  });

  test("PP-T3 an empty table is an error", () => {
    const text =
      "### Public Whitelist (1)\n\n| Repository | Visibility |\n|---|---|\n\n" +
      "### Private Repositories (1)\n\n| Repository | Visibility |\n|---|---|\n| `co-p` | **Private** |\n";
    const parsed = parseVisibilityPolicy(text);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.detail).toContain("Public Whitelist table has no classification rows");
  });

  test("PP-T4 an unparsed row is an error", () => {
    const text =
      "### Public Whitelist (1)\n\n| Repository | Visibility |\n|---|---|\n| co-a | public |\n\n" +
      "### Private Repositories (1)\n\n| Repository | Visibility |\n|---|---|\n| `co-p` | **Private** |\n";
    const parsed = parseVisibilityPolicy(text);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.detail).toContain("unparsed classification row");
  });

  test("PP-T5 a duplicate id is an error", () => {
    const text =
      "### Public Whitelist (2)\n\n| Repository | Visibility |\n|---|---|\n" +
      "| `co-a` | **Public** |\n| `co-a` | **Public** |\n\n" +
      "### Private Repositories (1)\n\n| Repository | Visibility |\n|---|---|\n| `co-p` | **Private** |\n";
    const parsed = parseVisibilityPolicy(text);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.detail).toContain("duplicate classification row");
  });

  test("PP-T6 a row whose Visibility cell contradicts its section is an error", () => {
    const text =
      "### Public Whitelist (1)\n\n| Repository | Visibility |\n|---|---|\n| `co-a` | **Private** |\n\n" +
      "### Private Repositories (1)\n\n| Repository | Visibility |\n|---|---|\n| `co-p` | **Private** |\n";
    const parsed = parseVisibilityPolicy(text);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.detail).toContain("Visibility cell says 'private'");
  });
});

// ── Verdict mapping ─────────────────────────────────────────────────────────

describe("evaluateVisibility verdicts (design §4.3/§4.4)", () => {
  test("VC-T1 match → clean, 2 public / 1 private, exit 0", () => {
    const r = run(["co-a", "co-b", "co-c"], ["co-a", "co-b"], ["co-c"], {
      "co-a": "public",
      "co-b": "public",
      "co-c": "private",
    });
    expect(r.verdict).toBe("clean");
    expect(r.exitCode).toBe(0);
    expect(r.counts).toMatchObject({ members: 3, public: 2, private: 1, drift: 0, shortfalls: 0 });
    expect(r.rows.every((row) => row.verdict === "match")).toBe(true);
    expect(r.summary).toContain("CLEAN");
    expect(r.summary).toContain("2 public / 1 private");
    expect(r.summary).toContain("exit 0");
  });

  test("VC-T2 private-classified observed public → SEV1, exit 1, id + observation time", () => {
    const r = run(["co-a", "co-c"], ["co-a"], ["co-c"], { "co-a": "public", "co-c": "public" });
    expect(r.verdict).toBe("drift");
    expect(r.exitCode).toBe(1);
    expect(r.counts.sev1).toBe(1);
    expect(r.counts.policyDrift).toBe(0);
    const sev1 = r.rows.find((row) => row.repo === "co-c");
    expect(sev1?.verdict).toBe("sev1");
    expect(r.summary).toContain("1 SEV1");
    const text = formatTable(r);
    expect(text).toContain("SEV1 — private-classified repository observed public");
    expect(text).toContain("co-c");
    expect(text).toContain(OBSERVED_AT);
    // Read-only: no containment action is taken or claimed.
    expect(text).toContain("containment (flip to private) is an owner decision");
  });

  test("VC-T3 public-classified observed private → policy drift, exit 1, no flip", () => {
    const r = run(["co-a", "co-c"], ["co-a"], ["co-c"], { "co-a": "private", "co-c": "private" });
    expect(r.verdict).toBe("drift");
    expect(r.exitCode).toBe(1);
    expect(r.counts.sev1).toBe(0);
    expect(r.counts.policyDrift).toBe(1);
    expect(r.rows.find((row) => row.repo === "co-a")?.verdict).toBe("policy-drift");
    const text = formatTable(r);
    expect(text).toContain("public-classified repository observed private");
    expect(text).toContain("never flipped to public");
  });

  test("VC-T4 an unprobeable member → unknown, exit 2, never clean (AC-4)", () => {
    const r = run(["co-a", "co-c"], ["co-a"], ["co-c"], { "co-a": "public", "co-c": "error" });
    expect(r.verdict).toBe("enumeration-shortfall");
    expect(r.exitCode).toBe(2);
    expect(r.rows.find((row) => row.repo === "co-c")?.live).toBe("unknown");
    expect(r.rows.find((row) => row.repo === "co-c")?.verdict).toBe("unknown");
    expect(r.shortfalls.map((s) => s.kind)).toContain("probe-failed");
    expect(r.summary).toContain("ENUMERATION-SHORTFALL");
    expect(r.summary).not.toContain("CLEAN");
  });

  test("VC-T5 a member with no classification row → enumeration shortfall, exit 2 (AC-5)", () => {
    const r = run(["co-a", "co-c", "co-new"], ["co-a"], ["co-c"], {
      "co-a": "public",
      "co-c": "private",
      "co-new": "private",
    });
    expect(r.verdict).toBe("enumeration-shortfall");
    expect(r.exitCode).toBe(2);
    const s = r.shortfalls.find((x) => x.kind === "member-without-row");
    expect(s?.repo).toBe("co-new");
    expect(s?.detail).toContain("no row in docs/governance/fleet-visibility-policy.md");
    expect(r.rows.find((row) => row.repo === "co-new")?.verdict).toBe("unclassified");
  });

  test("VC-T6 a classification row for a non-member → enumeration shortfall, exit 2, distinct message (AC-5/AC-6)", () => {
    const r = run(["co-a"], ["co-a", "co-absent"], ["co-c"], { "co-a": "public", "co-c": "private" });
    expect(r.verdict).toBe("enumeration-shortfall");
    expect(r.exitCode).toBe(2);
    const s = r.shortfalls.find((x) => x.kind === "row-without-member");
    expect(s?.repo).toBe("co-absent");
    expect(s?.detail).toContain("not a derived fleet member");
    expect(s?.detail).toContain("enumeration shortfall");
  });

  test("VC-T7 drift and shortfall together → exit 3, both classes reported", () => {
    const r = run(["co-a", "co-c", "co-new"], ["co-a"], ["co-c"], {
      "co-a": "private",
      "co-c": "public",
      "co-new": "private",
    });
    expect(r.verdict).toBe("drift+enumeration-shortfall");
    expect(r.exitCode).toBe(3);
    expect(r.counts.sev1).toBe(1);
    expect(r.counts.policyDrift).toBe(1);
    expect(r.counts.shortfalls).toBeGreaterThan(0);
    expect(r.summary).toContain("DRIFT+ENUMERATION-SHORTFALL");
  });

  test("VC-T8 an unreadable policy document is a shortfall, not a clean run", () => {
    const r = evaluateVisibility({
      owner: "5throck",
      members: ["co-a"],
      policyText: null,
      probe: fixtureProbe({ "co-a": "public" }),
      observedAt: OBSERVED_AT,
    });
    expect(r.verdict).toBe("enumeration-shortfall");
    expect(r.exitCode).toBe(2);
    expect(r.shortfalls[0]?.kind).toBe("policy-unreadable");
    // A parse failure must not degrade to "no rows, no mismatches".
    expect(r.summary).not.toContain("CLEAN");
  });

  test("VC-T9 an unparseable policy document is a shortfall, not 16 phantom rows", () => {
    const r = evaluateVisibility({
      owner: "5throck",
      members: ["co-a", "co-b"],
      policyText: "# no tables here\n",
      probe: fixtureProbe({ "co-a": "public", "co-b": "private" }),
      observedAt: OBSERVED_AT,
    });
    expect(r.verdict).toBe("enumeration-shortfall");
    expect(r.exitCode).toBe(2);
    expect(r.shortfalls).toHaveLength(1);
    expect(r.shortfalls[0]?.kind).toBe("policy-unparsed");
  });

  test("VC-T10 duplicate member names are deduped through one member set", () => {
    const r = run(["co-a", "co-a", "co-c"], ["co-a"], ["co-c"], { "co-a": "public", "co-c": "private" });
    expect(r.counts.members).toBe(2);
    expect(r.verdict).toBe("clean");
  });
});

// ── CLI --json contract (fake gh on PATH — no network) ─────────────────────

describe("fleet-visibility-check CLI --json (runner contract)", () => {
  const skip = process.platform === "win32";

  test.skipIf(skip)("CLI-T1 --json emits the verdict/rows/shortfalls contract and exits 0 when clean", () => {
    const root = mkdtempSync(join(tmpdir(), "fleet-visibility-"));
    const bin = join(root, "bin");
    const head = join(root, "head");
    // v1.4.0: a fleet member is an independent git checkout (.git DIRECTORY)
    mkdirSync(join(root, "Projects", "co-a", ".git"), { recursive: true });
    mkdirSync(join(root, "Projects", "co-p", ".git"), { recursive: true });
    mkdirSync(join(root, "docs", "governance"), { recursive: true });
    mkdirSync(bin);
    mkdirSync(head);
    writeFileSync(join(root, "docs", "governance", "fleet-visibility-policy.md"), policyDoc(["co-a"], ["co-p"]));
    const fakeGh = join(bin, "gh");
    writeFileSync(
      fakeGh,
      `#!/bin/sh\ncase "$2" in\n  repos/5throck/co-a) echo public ;;\n  repos/5throck/co-p) echo private ;;\n  *) echo "unexpected path" >&2; exit 1 ;;\nesac\n`,
    );
    chmodSync(fakeGh, 0o755);
    try {
      const r = spawnSync("bun", [CLI, "--root", root, "--json"], {
        encoding: "utf-8",
        env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}`, HOME: head },
      });
      expect(r.status).toBe(0);
      const payload = JSON.parse(r.stdout);
      expect(payload.verdict).toBe("clean");
      expect(payload.exitCode).toBe(0);
      expect(payload.owner).toBe("5throck");
      expect(payload.counts).toMatchObject({ members: 2, public: 1, private: 1 });
      expect(payload.rows).toHaveLength(2);
      expect(payload.shortfalls).toEqual([]);
      expect(typeof payload.summary).toBe("string");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test.skipIf(skip)("CLI-T2 --json surfaces an API error as an enumeration shortfall, exit 2", () => {
    const root = mkdtempSync(join(tmpdir(), "fleet-visibility-"));
    const bin = join(root, "bin");
    const head = join(root, "head");
    // v1.4.0: a fleet member is an independent git checkout (.git DIRECTORY)
    mkdirSync(join(root, "Projects", "co-a", ".git"), { recursive: true });
    mkdirSync(join(root, "Projects", "co-p", ".git"), { recursive: true });
    mkdirSync(join(root, "docs", "governance"), { recursive: true });
    mkdirSync(bin);
    mkdirSync(head);
    writeFileSync(join(root, "docs", "governance", "fleet-visibility-policy.md"), policyDoc(["co-a"], ["co-p"]));
    const fakeGh = join(bin, "gh");
    writeFileSync(
      fakeGh,
      `#!/bin/sh\ncase "$2" in\n  repos/5throck/co-a) echo public ;;\n  *) echo "gh: Not Found (HTTP 404)" >&2; exit 1 ;;\nesac\n`,
    );
    chmodSync(fakeGh, 0o755);
    try {
      const r = spawnSync("bun", [CLI, "--root", root, "--json"], {
        encoding: "utf-8",
        env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}`, HOME: head },
      });
      expect(r.status).toBe(2);
      const payload = JSON.parse(r.stdout);
      expect(payload.verdict).toBe("enumeration-shortfall");
      expect(payload.shortfalls[0]?.kind).toBe("probe-failed");
      expect(payload.rows.find((row: { repo: string }) => row.repo === "co-p")?.live).toBe("unknown");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
