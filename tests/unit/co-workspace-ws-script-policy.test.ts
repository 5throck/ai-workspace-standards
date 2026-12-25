import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { readTeam } from "../../services/co-workspace/src/converter/template";
import { loadWorkspaceConfig, type WorkspaceConfig } from "../../services/co-workspace/src/workspace/config";
import { buildManifest } from "../../services/co-workspace/src/workspace/manifest";
import { checkScriptPolicy, SCRIPT_POLICY } from "../../services/co-workspace/src/workspace/script-policy";
import { createTools } from "../../services/co-workspace/src/workspace/tools";
import { fakeDocker } from "./co-workspace-ws-fake-docker";

const TEMPLATES = resolve(import.meta.dir, "../../templates");
const allows = (variant: string, script: string, args: string[] = []) => () => checkScriptPolicy(variant, script, args);
const RENDER = "scripts/deck/render_previews.py";
const HWP = "scripts/hwp/hwp-adapter.ts";

describe("run_script policy", () => {
  // Each of these takes a path, command or project folder, or looks in the working folder,
  // and then runs what it finds there.
  const EXCLUDED: Array<[string, string, string[]]> = [
    ["co-work", "scripts/deck/ppt-master-adapter.ts", ["--deck", "output/d", "--ppt-master", "output/p", "--out", "output/o", "--run"]],
    ["co-work", "scripts/humanize/humanize-adapter.ts", ["serve", "--project", "output/p"]],
    ["co-work", "scripts/humanize/humanize-adapter.ts", ["lint", "output/a.md", "--project", "output/p"]],
    ["co-work", "scripts/humanize/humanize-adapter.ts", ["selftest"]],
    ["co-work", "scripts/office/office-adapter.ts", ["paths"]],
    ["co-work", "scripts/office/build-fixtures.ts", []],
    ["co-work", "scripts/hwp/build-fixtures.ts", []],
    ["co-deck", "scripts/co-deck/humanize-adapter.ts", ["serve", "--project", "output/p"]],
    ["co-deck", "scripts/co-deck/gen-visual-images.ts", ["--project", "output/p"]],
    ["co-deck", "scripts/co-deck/estimate-layout.ts", ["--project", "output/p"]],
    ["co-safety", "scripts/co-safety/start-mcp.ts", ["output/x.ts"]],
    ["co-safety", "scripts/co-safety/audit-variant.ts", []],
  ];
  test.each(EXCLUDED)("refuses %s %s %p", (variant, script, args) => {
    expect(allows(variant, script, args)).toThrow("run_code");
  });

  test("is closed by default: unknown team, unknown script, library file, inherited property names", () => {
    expect(allows("co-new", "scripts/co-consult/md-to-report.ts")).toThrow("run_code");
    expect(allows("co-consult", "scripts/co-consult/new.ts")).toThrow("run_code");
    expect(allows("co-work", "scripts/hwp/lib/commands.ts")).toThrow("run_code");
    for (const name of ["constructor", "__proto__", "toString"]) {
      expect(allows("co-consult", name)).toThrow("run_code");
      expect(allows(name, "scripts/co-consult/md-to-report.ts")).toThrow("run_code");
    }
  });

  test("a script of one team is not allowed for another", () => {
    expect(allows("co-consult", "scripts/co-consult/md-to-report.ts", ["output/a.md"])).not.toThrow();
    expect(allows("co-work", "scripts/co-consult/md-to-report.ts", ["output/a.md"])).toThrow("run_code");
  });

  test("the preview renderer runs only with the built-in engine", () => {
    const ok = ["--deck", "output/d", "--engine", "resvg-py", "--width", "800", "--out", "output/p", "--json"];
    expect(allows("co-work", RENDER, ok)).not.toThrow();
    for (const args of [
      ["--deck", "output/d"],
      ["--deck", "output/d", "--engine", "auto"],
      ["--deck", "output/d", "--engine", "bun-resvg"],
      ["--deck", "output/d", "--engine", "resvg-py", "--engine", "bun-resvg"],
      ["--deck", "output/d", "--engine=resvg-py"],
      ["--deck", "output/d", "--engine", "resvg-py", "--engine=bun-resvg"],
      ["--deck", "output/d", "--engine", "resvg-py", "--eng", "bun-resvg"],
      ["--deck", "--engine", "resvg-py"],
      ["--deck", "output/d", "--engine"],
    ]) {
      expect(allows("co-work", RENDER, args)).toThrow("run_code");
    }
  });

  test("the HWP adapter runs only the commands that need no other program", () => {
    expect(allows("co-work", HWP, ["audit", "--in", "output/a.hwpx"])).not.toThrow();
    expect(allows("co-work", HWP, ["singu", "--compare", "output/c.json"])).not.toThrow();
    for (const args of [[], ["paths"], ["generate", "--in", "a", "--out", "b"], ["--json", "audit"], ["setup"]]) {
      expect(allows("co-work", HWP, args)).toThrow("run_code");
    }
  });

  test("every listed script is part of the team's bundle", async () => {
    for (const [variant, scripts] of Object.entries(SCRIPT_POLICY)) {
      const { bundle } = await readTeam(TEMPLATES, variant);
      for (const script of Object.keys(scripts)) expect(Object.hasOwn(bundle.files, script), `${variant} ${script}`).toBe(true);
    }
  });
});

const posix = process.platform !== "win32";
describe.skipIf(!posix)("run_script and start_script_job apply the policy", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cows-policy-")));
  const ADAPTER = "scripts/deck/ppt-master-adapter.ts";
  const caller = { userId: "0123456789abcdef01234567", conversationId: "11111111-2222-4333-8444-555555555555", variant: "co-work" };
  let fake: ReturnType<typeof fakeDocker>;
  let cfg: WorkspaceConfig;

  beforeAll(async () => {
    fake = fakeDocker();
    cfg = {
      ...loadWorkspaceConfig({
        WORKSPACE_SERVICE_TOKEN: "t".repeat(32), WORKSPACE_LINK_KEY: "k".repeat(32),
        WORKSPACE_DATA_DIR: join(dir, "data"), WORKSPACE_DATA_DIR_HOST: "/host/cowdata", WORKSPACE_VARIANTS: "co-work",
      }),
      dockerBin: fake.bin,
    };
    const put = (root: string) => {
      for (const s of [ADAPTER, RENDER]) {
        mkdirSync(dirname(join(root, s)), { recursive: true });
        writeFileSync(join(root, s), "// team\n");
      }
    };
    const staging = join(dir, "staging");
    put(staging);
    const m = await buildManifest(staging, "co-work");
    const teamDir = join(cfg.dataDir, "teams/co-work", m.bundleHash);
    put(teamDir);
    writeFileSync(join(teamDir, "manifest.json"), JSON.stringify(m));
    writeFileSync(join(cfg.dataDir, "teams/co-work/current"), m.bundleHash);
  });
  afterAll(() => {
    fake?.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  test.each(["run_script", "start_script_job"])("%s starts no container for a refused script", async (name) => {
    fake.behave({ stdout: "ran\n" });
    const tool = createTools(cfg).find((t) => t.name === name)!;
    const ctx = { caller, signal: new AbortController().signal };
    for (const args of [
      { script: ADAPTER, args: ["--python", "output/py"] },
      { script: RENDER, args: ["--deck", "output/d", "--engine", "bun-resvg"] },
    ]) {
      const r = await tool.run(args, ctx);
      expect(r.isError).toBe(true);
      expect(r.text).toContain("run_code");
    }
    expect(fake.runs("script")).toHaveLength(0);
  });
});
