import { afterEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareTicketStores } from "../../scripts/ticket-reconcile-report.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "ticket-reconcile-")); dirs.push(dir);
  for (const args of [["init", "-q"], ["config", "user.name", "Fixture"], ["config", "user.email", "fixture@example.invalid"]]) execFileSync("git", ["-C", dir, ...args]);
  mkdirSync(join(dir, "tickets/governance"), { recursive: true });
  return dir;
}
function put(dir: string, id: string, status: string, history: string[], extra = ""): void {
  const entries = history.map((item, index) => index === 0
    ? { at: "2026-12-01T00:00:00Z", from: null, to: "backlog" }
    : { at: "2026-12-01T00:00:00Z", action: "fixture", actor: "fixture", from: "before", to: item });
  writeFileSync(join(dir, "tickets/governance", `${id}.yaml`), `id: ${id}\nstatus: ${status}\nhistory: ${JSON.stringify(entries)}\n${extra}`);
}
function commit(dir: string): string {
  execFileSync("git", ["-C", dir, "add", "--", "tickets/governance"]);
  execFileSync("git", ["-C", dir, "commit", "-qm", "fixture"]);
  return execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
}
describe("ticket reconciliation report", () => {
  test("distinguishes independent histories without changing any ticket", () => {
    const dir = repo();
    put(dir, "T-20261201-001", "done", ["created", "done"]);
    put(dir, "T-20261201-002", "backlog", ["created"]);
    put(dir, "T-20261201-003", "done", ["created", "remote"], "description: redacted\n");
    put(dir, "T-20261201-004", "done", ["created", "remote"]);
    put(dir, "T-20261201-005", "done", ["created"]);
    put(dir, "T-20261201-006", "done", ["created"], "description: private-marker-never-print\n");
    const head = commit(dir);
    put(dir, "T-20261201-002", "running", ["created", "running"], "result: unique-evidence-never-print\n");
    put(dir, "T-20261201-003", "backlog", ["created"], "description: private-local-only\n");
    put(dir, "T-20261201-004", "done", ["created", "local"]);
    rmSync(join(dir, "tickets/governance/T-20261201-005.yaml"));
    put(dir, "U-20261201-007", "waiting", ["created"]);
    const before = readFileSync(join(dir, "tickets/governance/T-20261201-004.yaml"));
    const report = compareTicketStores(dir, head);
    const verdict = Object.fromEntries(report.rows.map((row) => [row.id, row.verdict]));
    expect(verdict).toEqual({ "T-20261201-001": "identical", "T-20261201-002": "local-history-extends", "T-20261201-003": "remote-history-extends", "T-20261201-004": "divergent", "T-20261201-005": "remote-only", "T-20261201-006": "identical", "U-20261201-007": "local-only" });
    expect(report.rows.find((row) => row.id === "T-20261201-003")?.metadataDiffers).toBe(true);
    expect(report.rows.find((row) => row.id === "T-20261201-002")?.metadataDiffers).toBe(true);
    expect(report.rows.find((row) => row.id === "T-20261201-002")?.stableMetadataDiffers).toBe(false);
    expect(report.rows.find((row) => row.id === "T-20261201-003")?.stableMetadataDiffers).toBe(true);
    expect(JSON.stringify(report)).not.toContain("private-marker-never-print");
    expect(JSON.stringify(report)).not.toContain("private-local-only");
    expect(JSON.stringify(report)).not.toContain("unique-evidence-never-print");
    expect(readFileSync(join(dir, "tickets/governance/T-20261201-004.yaml"))).toEqual(before);
  });
  test("rejects malformed, symlinked and absent-reference tickets instead of claiming agreement", () => {
    const dir = repo(); put(dir, "T-20261201-001", "done", ["created"]); const head = commit(dir);
    writeFileSync(join(dir, "tickets/governance/T-20261201-001.yaml"), "id: wrong\nstatus: done\nhistory: []\n");
    expect(() => compareTicketStores(dir, head)).toThrow("identity");
    writeFileSync(join(dir, "tickets/governance/T-20261201-001.yaml"), "id: T-20261201-001\nstatus: done\nhistory: []\npriority: .nan\n");
    expect(() => compareTicketStores(dir, head)).toThrow("unsupported");
    if (process.platform !== "win32") {
      // Windows requires a host privilege for symlink creation; keep the
      // malformed/ref checks portable and exercise the symlink gate on Unix.
      rmSync(join(dir, "tickets/governance/T-20261201-001.yaml"));
      symlinkSync(join(dir, "missing"), join(dir, "tickets/governance/T-20261201-001.yaml"));
      expect(() => compareTicketStores(dir, head)).toThrow("symlink");
    }
    expect(() => compareTicketStores(dir, "no-such-ref")).toThrow();
  });
  test("rejects malformed histories and oversized local and committed tickets", () => {
    const dir = repo();
    const id = "T-20261201-001";
    put(dir, id, "done", ["created"]);
    const head = commit(dir);
    writeFileSync(join(dir, "tickets/governance", `${id}.yaml`), `id: ${id}\nstatus: done\nhistory: [invalid]\n`);
    expect(() => compareTicketStores(dir, head)).toThrow("invalid history entry");
    for (const at of ["9999-99-99T99:99:99Z", "2026-02-30T00:00:00Z", "2026-12-01T00:00:00"]) {
      writeFileSync(join(dir, "tickets/governance", `${id}.yaml`), `id: ${id}\nstatus: done\nhistory: [{at: '${at}', from: null, to: backlog}]\n`);
      expect(() => compareTicketStores(dir, head)).toThrow("invalid history entry");
    }
    put(dir, id, "done", ["created"], `description: ${"x".repeat(65536)}\n`);
    expect(() => compareTicketStores(dir, head)).toThrow("oversized ticket");
    const oversized = commit(dir);
    put(dir, id, "done", ["created"]);
    expect(() => compareTicketStores(dir, oversized)).toThrow("oversized reference ticket");
  });
  test("rejects a symlink in either store ancestor", () => {
    if (process.platform === "win32") return;
    for (const parent of ["tickets", "tickets/governance"]) {
      const dir = repo(); put(dir, "T-20261201-001", "done", ["created"]); const head = commit(dir);
      const target = join(dir, parent); const moved = `${target}-original`;
      renameSync(target, moved);
      symlinkSync(moved, target);
      expect(() => compareTicketStores(dir, head)).toThrow("symlinked store path");
    }
  });
  test("ignores inherited git repository redirects", () => {
    const dir = repo(); const foreign = repo();
    put(dir, "T-20261201-001", "done", ["created"]); const head = commit(dir);
    put(foreign, "T-20261201-002", "done", ["created"]); commit(foreign);
    const previousDir = process.env.GIT_DIR; const previousTree = process.env.GIT_WORK_TREE;
    try {
      process.env.GIT_DIR = join(foreign, ".git"); process.env.GIT_WORK_TREE = foreign;
      const report = compareTicketStores(dir, head);
      expect(report.commit).toBe(head);
      expect(report.rows.map((row) => row.id)).toEqual(["T-20261201-001"]);
    } finally {
      if (previousDir === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = previousDir;
      if (previousTree === undefined) delete process.env.GIT_WORK_TREE; else process.env.GIT_WORK_TREE = previousTree;
    }
  });
  test("text CLI displays reconciliation limitations without disclosing ticket values", () => {
    const dir = repo(); const id = "T-20261201-001";
    put(dir, id, "done", ["created"], "result: unique-secret-marker\n");
    const head = commit(dir);
    put(dir, id, "done", ["created", "later"], "result: other-secret-marker\n");
    const script = join(import.meta.dir, "../../scripts/ticket-reconcile-report.ts");
    const output = execFileSync(process.execPath, [script, "--workspace", dir, "--ref", head], { encoding: "utf8" });
    expect(output).toContain("trusted, quiescent workspace");
    expect(output).toContain("Service tickets are excluded");
    expect(output).toContain("Stable metadata excludes workflow fields including result");
    expect(output).toContain("History prefixes never authorize overwrites");
    expect(output).not.toContain("unique-secret-marker");
    expect(output).not.toContain("other-secret-marker");
  });
});
