/** The measurement of the tool start time (scripts/measure-tool-start.ts), with a fake Docker. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { judge, main, percentile, row, type RunRecord } from "../../services/co-workspace/scripts/measure-tool-start";
import { fakeDocker } from "./co-workspace-ws-fake-docker";

const posix = process.platform !== "win32";

const samples = (...ms: number[]) => ms.map((value) => ({ ms: value }));
const record = (rows: RunRecord["rows"]): RunRecord => ({
  run: 1, startedAt: "", cpus: 4, docker: "x", image: "y", loadBefore: [0, 0, 0], loadAfter: [0, 0, 0], rows,
});

describe("percentiles and verdicts", () => {
  test("nearest rank", () => {
    const sorted = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(sorted, 95)).toBe(95);
    expect(percentile(sorted, 50)).toBe(50);
    expect(percentile(sorted, 100)).toBe(100);
    expect(percentile([7], 50)).toBe(7);
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([1, 2, 3], 95)).toBe(3);
  });

  test("a row holds median, p95 and max of unsorted samples", () => {
    expect(row("fs list", 1, samples(30, 10, 20))).toMatchObject({ calls: 3, failed: 0, median: 20, p95: 30, max: 30 });
  });

  test("one slow row in one run fails the whole measurement: nothing is averaged", () => {
    const good = row("fs list", 1, samples(100, 100));
    const slow = row("code python", 4, samples(100, 1001));
    expect(judge([record([good]), record([good]), record([good])])).toBe(0);
    expect(judge([record([good]), record([good, slow]), record([good])])).toBe(1);
    expect(judge([record([row("x", 1, samples(1000))])])).toBe(0);
    // A smoke run with a slow row is not clean either.
    expect(judge([record([slow])])).toBe(1);
  });

  test("a failed call fails its row, however fast it was", () => {
    const r = row("code bun", 1, [{ ms: 5 }, { ms: 5, failure: "exit code 1" }]);
    expect(r).toMatchObject({ failed: 1, firstFailure: "exit code 1" });
    expect(judge([record([r])])).toBe(1);
  });
});

describe.skipIf(!posix)("a measurement against a fake Docker", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cows-measure-")));
  let fake: ReturnType<typeof fakeDocker>;
  let env: Record<string, string>;
  beforeAll(() => {
    fake = fakeDocker();
    env = {
      WORKSPACE_SERVICE_TOKEN: "t".repeat(32), WORKSPACE_LINK_KEY: "k".repeat(32), WORKSPACE_DATA_DIR: join(dir, "data"),
      WORKSPACE_VARIANTS: "co-consult", WORKSPACE_DOCKER_BIN: fake.bin, WORKSPACE_USER_CONTAINERS: "4",
    };
  });
  beforeEach(() => fake?.behave({}));
  afterAll(() => {
    fake?.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  const measure = async (args: string[]) => {
    const lines: string[] = [];
    const code = await main(args, env, (line) => lines.push(line));
    return { code, out: lines.join("\n") };
  };

  test("a smoke run prints every row of every run and removes its folders", async () => {
    const r = await measure(["--runs", "2", "--calls", "2", "--parallel", "1,2"]);
    expect(r.out).toContain("smoke run, not a ruling measurement");
    expect(r.out).not.toMatch(/\b(PASS|FAIL)\b/);
    for (const name of ["fs list", "code bun", "code python"]) expect(r.out.split("\n").filter((l) => l.startsWith(name))).toHaveLength(4);
    expect(r.out).toContain("Docker 0.0.0-fake");
    expect(r.out).toContain("image co-workspace-tools:dev");
    expect(readdirSync(join(dir, "data/workspaces"))).toEqual([]);
    // No team mount.
    expect(fake.calls().some((c) => c.argv.some((a) => a.includes(":/work/team")))).toBe(false);
  }, 60_000);

  test("json output holds the runs", async () => {
    const r = await measure(["--runs", "1", "--calls", "1", "--parallel", "1", "--json"]);
    const out = JSON.parse(r.out);
    expect(out.ruling).toBe(false);
    expect(out.runs[0].rows).toHaveLength(3);
    expect(out.runs[0].cpus).toBeGreaterThan(0);
  }, 60_000);

  test("a failed call is shown and fails", async () => {
    fake.behave({ exitCode: 3 });
    const r = await measure(["--runs", "1", "--calls", "2", "--parallel", "1"]);
    expect(r.code).toBe(1);
    expect(r.out).toContain("exit code 3");
    expect(readdirSync(join(dir, "data/workspaces"))).toEqual([]);
  }, 60_000);

  test("six lanes with a cap of four use two users", async () => {
    const before = fake.runs("code").length;
    await measure(["--runs", "1", "--calls", "12", "--parallel", "6"]);
    const keys = new Set(fake.runs("code").slice(before).map((c) => c.argv.find((a) => a.startsWith("co-workspace.workspace="))));
    expect(keys.size).toBe(2);
  }, 60_000);

  test.each([
    [["--parallel", "0"]], [["--parallel", "33"]], [["--parallel", "1,x"]], [["--runs", "0"]], [["--calls", "1.5"]], [["--nope"]], [["--runs"]],
  ])("bad arguments %p end with 2", async (args) => {
    expect((await measure(args)).code).toBe(2);
  });

  test("without a Docker server it cannot run", async () => {
    const lines: string[] = [];
    expect(await main([], { ...env, WORKSPACE_DOCKER_BIN: join(dir, "missing") }, (l) => lines.push(l))).toBe(2);
    expect(await main([], {}, (l) => lines.push(l))).toBe(2);
  });
});
