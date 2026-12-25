import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix as posixPath, resolve } from "node:path";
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
/** The files a listed script is made of: itself, what it imports, and the scripts it starts.
 * Imports are followed from the source; a Python file that a script starts is found by its name
 * in the source. */
function closure(files: Map<string, string>, entry: string): string[] {
  const seen = new Set<string>();
  const visit = (path: string) => {
    if (seen.has(path)) return;
    const text = files.get(path);
    if (text === undefined) throw new Error(`not in the bundle: ${path}`);
    seen.add(path);
    const next: string[] = [];
    if (path.endsWith(".py")) {
      for (const m of text.matchAll(/^\s*(?:from|import)\s+([A-Za-z_]\w*)/gm)) next.push(posixPath.join(posixPath.dirname(path), `${m[1]}.py`));
    } else {
      for (const m of text.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|^\s*import\s+)["'](\.{1,2}\/[^"']+)["']/gm)) next.push(posixPath.join(posixPath.dirname(path), m[1]));
      for (const m of text.matchAll(/["'`](?:python\/)?([a-z0-9_]+\.py)\b/g)) next.push(`python/${m[1]}`);
    }
    for (const n of next) if (files.has(n)) visit(n);
  };
  visit(entry);
  return [...seen];
}

/** sha256 of every file that run_script can execute without a further question. A difference
 * means the template changed: read the file and what it starts again, against the rules in
 * script-policy.ts, and only then update the value here. */
const REVIEWED: Record<string, Record<string, string>> = {
  "co-consult": {
    "python/driver_tree.py": "2c3e3d1920885481ae9ef1204cd6126772c72e4ab9f5f58a6f10522c7d3ec8d2",
    "python/kpi.py": "7069e35758580aeea96d993ef267add84efe414549f98e835ad91c30bfac090a",
    "python/normalize.py": "f7d75a89a93c231deb4f612c8ec622aaa352c651431bff8eb54e298695c56122",
    "python/validate.py": "be17b7bec7594799fc8f9240826bfc243e9438807f7c5f5897437b4b90b4fa4c",
    "scripts/co-consult/financial-driver-tree.ts": "b1ddf9458f9ba22727289d25729bc0de6d71e30035cb42af3861e712c7cf835c",
    "scripts/co-consult/financial-kpi.ts": "8cacff6cc72ebb9f0270ed0f5855158a45346f058fb91a92d8376b313a4a78ff",
    "scripts/co-consult/financial-normalize.ts": "82d66f316fd90563d0644e7953f731a0390342da659c00de9c5d6a437bc9e610",
    "scripts/co-consult/financial-pipeline.ts": "dad074da5d451767ef888dd089cf0405826ef5f49cf310069a7770a336864519",
    "scripts/co-consult/financial-report.ts": "20106bcde9695ea859a4f5c30d84a645288b114677fa533f96b91359ed408dfd",
    "scripts/co-consult/financial-validate.ts": "062b6f7b73e6a2b8ee29f5c5af9515064eed938d7560f26b14d809139d4768fe",
    "scripts/co-consult/md-to-report.ts": "1bed140e741e47d3c047803e88504d533368d77403798fef36d218e66679e40b",
  },
  "co-work": {
    "scripts/deck/check_openability.py": "b34288a7a1556a8ef71fbc3fe38fb65c8174bcc17eee71bdcd61fb55fffb2795",
    "scripts/deck/render_previews.py": "378fcac6941d6620c7290e4b0649873bfb2ca841c205a0296510a0d984c22bb4",
    "scripts/deck/svg_check.py": "e879ce6f558e67bd5665a64474fced3e0d45adff4d785ba290cc1778213a4dca",
    "scripts/hwp/hwp-adapter.ts": "fbfad1d6a571443d6b2ec5bc4b96c8ee1db1d8e9344f1b1cfb346c6f9dc56461",
    "scripts/hwp/lib/audit.ts": "f97361127edbaf626c3973ea9644a848731746b514eea70b3dd757f7f2acb007",
    "scripts/hwp/lib/commands.ts": "5b5374a031be1e846978240c2a13b5f4c9de89e8907ca81f98d54fbd8d5794e5",
    "scripts/hwp/lib/errors.ts": "66cbe8286e710e664197cb3982b50d9e9459845a4778ace2b5b544d380b8ae74",
    "scripts/hwp/lib/exec.ts": "c71c733c092606ac486d75aa070d73bbd8a73e1286ef1c8e2dea5e7a304b13fb",
    "scripts/hwp/lib/paths.ts": "e1a4f106c4e81f940acb6aa7dec34615ddeda0c4eff13e3992c0626d1d051954",
    "scripts/hwp/lib/singu.ts": "d715ce1017193f32e9ea8e1d8286069732eabf55c31bfc36ade8f41980add2ec",
  },
};

/** Bun as a program in an argument list of TypeScript or Python source. */
const BUN = String.raw`(?:["'\x60]bun(?:\.exe)?["'\x60]|\bbun_?[Bb]in\b|\bbun\b(?=\s*[,\]])|process\.execPath|which\(\s*["']bun["']\s*\))`;
const Q = String.raw`["'\x60]`;
/** Arguments that make Bun take its program from the command line or from stdin. */
const INLINE_ARG = String.raw`${Q}(?:-e|--eval|-p|--print|-)(?:=[^"'\x60]*)?${Q}`;
const BEFORE = String.raw`(?:${Q}(?:run|--[\w-]+(?:=[^"'\x60]*)?)${Q}\s*,\s*)*`;
const STARTS_BUN_INLINE = [
  // ["bun", "-e", code] and spawn(process.execPath, ["--eval", code])
  String.raw`${BUN}\s*,\s*(?:\[\s*)?${BEFORE}${INLINE_ARG}`,
  // Bun with no script reads the program from stdin.
  String.raw`\[\s*${BUN}(?:\s*,\s*["']run["'])?\s*\]`,
  // The same in a command line.
  String.raw`\bbun(?:\s+(?:run|--[\w-]+(?:=\S+)?))*\s+(?:-e|--eval|-p|--print|-)(?=[\s="'\x60]|$)`,
  String.raw`\|\s*bun\s*(?=["'\x60]|$)`,
].map((source) => new RegExp(source, "m"));
const startsBunInline = (source: string) => STARTS_BUN_INLINE.some((re) => re.test(source));

describe("run_script policy: reviewed content", () => {
  test.each([
    'Bun.spawn(["bun", "-e", code])',
    'spawn(process.execPath, ["--eval", code])',
    'spawnSync("bun", ["--no-install", "-p", code])',
    'subprocess.run([bun_bin, "--print", code])',
    'subprocess.run([shutil.which("bun"), "-e", code])',
    'Bun.spawn([process.execPath, "run", "-"], { stdin })',
    'subprocess.run([bun_bin], input=code)',
    'execSync(`bun -e "${code}"`)',
    'execSync("echo 1 | bun")',
  ])("the check finds %s", (source) => {
    expect(startsBunInline(source)).toBe(true);
  });

  test.each([
    'subprocess.run([bun_bin, script_path, svg_path, str(width)])',
    'spawn(process.execPath, [scriptPath, "-p", port])',
    ' *   bun scripts/co-consult/financial-kpi.ts <path> [--output <output-path>]',
    'spawn(pythonBin, ["-c", code])',
  ])("the check passes %s", (source) => {
    expect(startsBunInline(source)).toBe(false);
  });

  test.each(Object.keys(SCRIPT_POLICY))("no %s script starts Bun with a program from the command line or stdin", async (variant) => {
    const team = await readTeam(TEMPLATES, variant);
    const files = new Map(team.bundleFiles.map((f) => [f.path, new TextDecoder().decode(f.content)]));
    for (const path of Object.keys(REVIEWED[variant])) expect(startsBunInline(files.get(path)!), path).toBe(false);
  });

  test.each(Object.keys(SCRIPT_POLICY))("%s scripts are the reviewed ones", async (variant) => {
    const team = await readTeam(TEMPLATES, variant);
    // A Windows checkout may hold CRLF line endings; the reviewed content is the LF form.
    const files = new Map(team.bundleFiles.map((f) => [f.path, new TextDecoder().decode(f.content).replaceAll("\r\n", "\n")]));
    const found = Object.keys(SCRIPT_POLICY[variant]).flatMap((script) => closure(files, script));
    const hashes = Object.fromEntries(
      [...new Set(found)].sort().map((path) => [path, new Bun.CryptoHasher("sha256").update(files.get(path)!).digest("hex")]),
    );
    expect(hashes).toEqual(REVIEWED[variant]);
  });
});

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
