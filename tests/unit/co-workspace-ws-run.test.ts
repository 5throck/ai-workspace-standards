import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadWorkspaceConfig, type WorkspaceConfig } from "../../services/co-workspace/src/workspace/config";
import { buildManifest } from "../../services/co-workspace/src/workspace/manifest";
import { ensureWorkspace, workspaceKey } from "../../services/co-workspace/src/workspace/paths";
import { createTools } from "../../services/co-workspace/src/workspace/tools";
import { buildRedactionSet } from "../../services/co-workspace/src/redaction";
import { fakeDocker } from "./co-workspace-ws-fake-docker";

const posix = process.platform !== "win32";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "cows-run-")));
let fake: ReturnType<typeof fakeDocker>;
let cfg: WorkspaceConfig;
let teamDir: string;
const SCRIPT = "scripts/co-consult/md-to-report.ts";
const caller = { userId: "0123456789abcdef01234567", conversationId: "11111111-2222-4333-8444-555555555555", variant: "co-consult" };

beforeAll(async () => {
  if (!posix) return;
  fake = fakeDocker();
  cfg = {
    ...loadWorkspaceConfig({
      WORKSPACE_SERVICE_TOKEN: "t".repeat(32), WORKSPACE_LINK_KEY: "k".repeat(32),
      WORKSPACE_DATA_DIR: join(dir, "data"), WORKSPACE_DATA_DIR_HOST: "/host/cowdata", WORKSPACE_VARIANTS: "co-consult",
      WORKSPACE_TOOL_IMAGE: "co-workspace-tools:dev", WORKSPACE_INSTANCE_ID: "inst-a",
    }),
    dockerBin: fake.bin,
  };
  const staging = join(dir, "staging");
  mkdirSync(join(staging, "scripts/co-consult"), { recursive: true });
  writeFileSync(join(staging, SCRIPT), "console.log(1)\n");
  const m = await buildManifest(staging, "co-consult");
  teamDir = join(cfg.dataDir, "teams/co-consult", m.bundleHash);
  mkdirSync(join(teamDir, "scripts/co-consult"), { recursive: true });
  writeFileSync(join(teamDir, SCRIPT), "console.log(1)\n");
  writeFileSync(join(teamDir, "manifest.json"), JSON.stringify(m));
  writeFileSync(join(cfg.dataDir, "teams/co-consult/current"), m.bundleHash);
});
beforeEach(() => posix && fake.behave({ stdout: "ran\n" }));
afterAll(() => {
  fake?.stop();
  rmSync(dir, { recursive: true, force: true });
});

const call = async (name: string, args: unknown, signal = new AbortController().signal, c = cfg) =>
  createTools(c).find((t) => t.name === name)!.run(args, { caller, signal });
const executions = () => fake.runs("script", "code").length;
const killed = () => fake.calls().filter((c) => c.argv[0] === "kill").map((c) => c.argv[1]);

describe.skipIf(!posix)("run_script and run_code", () => {
  test("the exact docker argument list", async () => {
    const r = await call("run_script", { script: SCRIPT, args: ["output/a.md", "--x y"] });
    expect(r.isError).toBeFalsy();
    expect(r.text).toContain("exit code: 0");
    expect(r.text).toContain("ran");
    expect(r.audit?.hash).toMatch(/^[0-9a-f]{64}$/);
    const { argv, envKeys } = fake.runs("script").at(-1)!;
    const key = workspaceKey(caller);
    const name = argv[argv.indexOf("--name") + 1];
    expect(name).toMatch(new RegExp(`^co-workspace-tool-${key}-[0-9a-f]{8}$`));
    const host = (p: string) => p.replace(cfg.dataDir, "/host/cowdata");
    const ws = `/host/cowdata/workspaces/${key}`;
    expect(argv).toEqual([
      "run", "--rm", "-i", "--init", "--name", name,
      "--label", "co-workspace.tool=1", "--label", "co-workspace.instance=inst-a", "--label", `co-workspace.workspace=${key}`,
      "--network", "none", "--read-only", "--user", "10000:10000", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
      "--memory", "512m", "--memory-swap", "512m", "--cpus", "1", "--pids-limit", "256",
      "--tmpfs", "/tmp:rw,nosuid,nodev,size=67108864",
      "-v", `${host(teamDir)}:/work/team:ro`, "-v", `${ws}/shared:/work/shared`, "-v", `${ws}/conversations/${caller.conversationId}:/work/conversation`,
      "-w", "/work/conversation", "--entrypoint", "/usr/local/bin/cow-tool", "co-workspace-tools:dev",
      "script", SCRIPT, "output/a.md", "--x y",
    ]);
    expect(envKeys.some((k) => k.startsWith("WORKSPACE_"))).toBe(false);
  });

  test("code goes through standard input, never through arguments, and its hash is audited", async () => {
    const code = "console.log('UNIQUE-CODE-MARKER')";
    const r = await call("run_code", { language: "bun", code });
    expect(r.audit?.hash).toBe(new Bun.CryptoHasher("sha256").update(code).digest("hex"));
    const c = fake.runs("code").at(-1)!;
    expect(c.stdin).toBe(code);
    expect(c.argv.join(" ")).not.toContain("UNIQUE-CODE-MARKER");
    expect(c.argv.slice(-2)).toEqual(["code", "bun"]);
  });

  test("a script that the model wrote does not run through run_script", async () => {
    await call("write_file", { path: "output/market-sizing.ts", content: "console.log(1)" });
    const before = executions();
    for (const script of ["output/market-sizing.ts", "../conversation/output/market-sizing.ts", "scripts/co-consult/new.ts"]) {
      expect((await call("run_script", { script })).isError).toBe(true);
    }
    expect(executions()).toBe(before);
  });

  test("run_code refuses a file reference and oversize or malformed input", async () => {
    const before = executions();
    for (const args of [
      { language: "bun", file: "output/a.ts" },
      { language: "bun", code: "1", file: "output/a.ts" },
      { language: "ruby", code: "1" },
      { language: "bun", code: "" },
      { language: "bun", code: "가".repeat(22_000) },
      { language: "bun", code: "1", args: [1] },
      { language: "bun", code: "1", args: ["a\0b"] },
      { language: "bun", code: "1", args: Array(9).fill("x".repeat(4000)) },
    ]) {
      expect((await call("run_code", args)).isError).toBe(true);
    }
    expect((await call("run_script", { script: SCRIPT, cwd: "/" })).isError).toBe(true);
    expect(executions()).toBe(before);
  });

  test("10 MB of output is cut to the end of the stream", async () => {
    fake.behave({ stdout: "0123456789".repeat(1000), stdoutRepeat: 1000, stderr: "tail-err" });
    const r = await call("run_code", { language: "bun", code: "1" });
    expect(r.text).toContain("truncated");
    expect(r.text).toContain("tail-err");
    expect(Buffer.byteLength(r.text)).toBeLessThan(2 * 64 * 1024 + 512);
  });

  test("invalid UTF-8 and binary output give valid text", async () => {
    fake.behave({ stdoutHex: "fffe00c328e282" + "41" });
    const r = await call("run_code", { language: "python", code: "1" });
    expect(r.text).toContain("\uFFFD");
    expect(r.text).toContain("A");
    expect(Buffer.from(r.text, "utf8").toString("utf8")).toBe(r.text);
  });

  test("output passes through the redactor", async () => {
    fake.behave({ stdout: "value=SECRET-VALUE-123\n" });
    const r = await call("run_code", { language: "bun", code: "1" }, undefined, {
      ...cfg, redaction: buildRedactionSet([{ name: "K", value: "SECRET-VALUE-123" }]),
    });
    expect(r.text).not.toContain("SECRET-VALUE-123");
    expect(r.text).toContain("[redacted:K]");
  });

  test("a non-zero exit is an error", async () => {
    fake.behave({ stderr: "bad", exitCode: 3 });
    const r = await call("run_code", { language: "bun", code: "1" });
    expect(r.isError).toBe(true);
    expect(r.audit?.exitCode).toBe(3);
  });

  test("a refused container leaks no host path to the caller", async () => {
    fake.behave({ stderr: "docker: Error response from daemon: docker broker: bind not allowed: /host/cowdata/x", exitCode: 125 });
    const errors = console.error;
    const logged: string[] = [];
    console.error = (m: string) => void logged.push(m);
    try {
      const r = await call("run_code", { language: "bun", code: "1" });
      expect(r.isError).toBe(true);
      expect(r.text).not.toContain("/host/cowdata");
      expect(r.text).toContain("could not start");
      expect(logged.join()).toContain("bind not allowed");
    } finally {
      console.error = errors;
    }
  });

  test("a timeout kills the container by name", async () => {
    fake.behave({ sleepMs: 60_000 });
    const r = await call("run_code", { language: "bun", code: "1" }, undefined, { ...cfg, toolTimeoutMs: 500 });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("start_code_job");
    const c = fake.runs("code").at(-1)!;
    expect(killed()).toContain(c.argv[c.argv.indexOf("--name") + 1]);
  });

  test("an abort kills the container by name", async () => {
    fake.behave({ sleepMs: 60_000 });
    const ctl = new AbortController();
    const before = executions();
    const pending = call("run_script", { script: SCRIPT }, ctl.signal);
    while (executions() === before) await Bun.sleep(20);
    ctl.abort();
    const r = await pending;
    expect(r.isError).toBe(true);
    expect(r.text).toContain("cancelled");
    const c = fake.runs("script").at(-1)!;
    expect(killed()).toContain(c.argv[c.argv.indexOf("--name") + 1]);
  });

  test("a call cancelled before it starts runs nothing", async () => {
    const ctl = new AbortController();
    ctl.abort();
    const before = executions();
    expect((await call("run_code", { language: "bun", code: "1" }, ctl.signal)).isError).toBe(true);
    expect(executions()).toBe(before);
  });

  test("a changed bundle blocks run_script before any container starts", async () => {
    await ensureWorkspace(cfg, caller);
    appendFileSync(join(teamDir, SCRIPT), "// changed");
    const before = executions();
    const r = await call("run_script", { script: SCRIPT });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("hash mismatch");
    expect(r.text).not.toContain(dir);
    expect(executions()).toBe(before);
  });
});
