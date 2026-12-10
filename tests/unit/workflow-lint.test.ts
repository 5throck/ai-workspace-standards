/**
 * Unit tests for scripts/workflow-lint.ts (design docs/designs/2026-12-10-actionlint-workflow-lint-design.md).
 *
 * No real actionlint binary and no network: every run injects a fake runner that replays the recorded
 * `-shellcheck= -pyflakes=` output of the 2026-12-10 experiment (tests/fixtures/workflow-lint/recorded.json).
 * The optional integration case runs only when a verified cached binary already exists.
 *
 * @version 1.0.0
 */
import { afterEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  buildArgs,
  cacheBinaryPath,
  checkBinary,
  classify,
  collectWorkflowFiles,
  fingerprintOf,
  type LintDeps,
  type LintOptions,
  PINS,
  parseActionlintJson,
  parseChecksums,
  parseCli,
  platformKeyFor,
  type RunResult,
  type Runner,
  runInstall,
  runLint,
  updateBaseline,
} from "../../scripts/workflow-lint.ts";

const REPO = path.resolve(import.meta.dir, "..", "..");
const FIX = "tests/fixtures/workflow-lint";
const recorded = JSON.parse(fs.readFileSync(path.join(REPO, FIX, "recorded.json"), "utf-8")) as Record<
  string,
  Array<Record<string, unknown>>
>;
const KEY = "darwin-arm64" as const;
const PIN_HASH = PINS[KEY].binarySha256 as string;

const DEFECTS: Array<[string, string]> = [
  ["a-yaml-syntax.yml", "syntax-check"],
  ["b-unknown-top-key.yml", "syntax-check"],
  ["c-unknown-job-key.yml", "syntax-check"],
  ["d-missing-runs-on.yml", "syntax-check"],
  ["i-wrong-type-timeout.yml", "syntax-check"],
  ["e-needs-nonexistent.yml", "job-needs"],
  ["f-needs-cycle.yml", "job-needs"],
  ["g-malformed-expression.yml", "expression"],
  ["h-undefined-step-id.yml", "expression"],
  ["p-undefined-matrix-key.yml", "expression"],
  ["j-invalid-on-event.yml", "events"],
  ["q-invalid-cron.yml", "events"],
  ["k-bogus-with-tag.yml", "action"],
  ["n-set-output.yml", "deprecated-commands"],
  ["o-invalid-permissions.yml", "permissions"],
  ["r-always-true-if.yml", "if-cond"],
  ["s-duplicate-step-ids.yml", "id"],
  ["t-invalid-runs-on-label.yml", "runner-label"],
];

const scratch: string[] = [];
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "wf-lint-test-"));
  scratch.push(d);
  return d;
}
afterEach(() => {
  for (const d of scratch.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/** Fake runner replaying recorded JSON for the single fixture named in the argument list. */
function replay(calls: string[][] = []): Runner {
  return (_bin, args) => {
    calls.push(args);
    const out: Array<Record<string, unknown>> = [];
    for (const a of args) {
      const name = path.posix.basename(a.replace(/\\/g, "/"));
      if (recorded[name]) out.push(...recorded[name]);
    }
    return { status: out.length > 0 ? 1 : 0, stdout: out.length > 0 ? JSON.stringify(out) : "", stderr: "" };
  };
}
const fixed = (r: RunResult): Runner => () => r;

function okDeps(runner: Runner): LintDeps {
  return { runner, platformKey: KEY, binaryPath: "/fake/actionlint", readBinaryHash: () => PIN_HASH };
}
function missingDeps(runner: Runner = replay()): LintDeps {
  return { runner, platformKey: KEY, binaryPath: "/fake/actionlint", readBinaryHash: () => null };
}
function opts(over: Partial<LintOptions> = {}): LintOptions {
  const baselinePath = path.join(tmp(), "baseline.json");
  return { project: REPO, mode: "enforce", baselinePath, ...over };
}
function summary(lines: string[]): string {
  const s = lines.filter((l) => l.startsWith("WORKFLOW-LINT-SUMMARY"));
  expect(s.length).toBe(1);
  return s[0];
}

describe("fixture set", () => {
  test("21 fixtures: control + 20 single-defect files", () => {
    const ymls = fs.readdirSync(path.join(REPO, FIX)).filter((f) => f.endsWith(".yml"));
    expect(ymls.length).toBe(21);
    expect(Object.keys(recorded).sort()).toEqual([...ymls].sort());
  });
});

describe("case a: control", () => {
  test("clean control exits 0 with findings=0 and a single summary line", () => {
    const r = runLint(opts({ paths: [`${FIX}/00-control.yml`] }), okDeps(replay()));
    expect(r.exitCode).toBe(0);
    const s = summary(r.lines);
    expect(s).toContain("findings=0");
    expect(s).toContain("shellcheck=off pyflakes=off skipped=none");
  });
});

describe("case b: defect fixtures", () => {
  for (const [name, kind] of DEFECTS) {
    test(`${name} -> exit 1, new=1, [${kind}]`, () => {
      const r = runLint(opts({ paths: [`${FIX}/${name}`] }), okDeps(replay()));
      expect(r.exitCode).toBe(1);
      expect(summary(r.lines)).toContain("new=1");
      const line = r.lines.find((l) => l.startsWith(`${FIX}/${name}:`));
      expect(line).toBeDefined();
      expect(line).toMatch(new RegExp(`^${FIX}/${name}:\\d+:\\d+ \\[${kind}\\] `));
    });
  }
  test("shadow mode reports the finding but exits 0", () => {
    const r = runLint(opts({ mode: "shadow", paths: [`${FIX}/${DEFECTS[0][0]}`] }), okDeps(replay()));
    expect(r.exitCode).toBe(0);
    expect(summary(r.lines)).toContain("new=1");
  });
});

describe("case c: known misses pin the documented limits", () => {
  for (const name of ["l-bogus-with-sha.yml", "m-unquoted-var.yml"]) {
    test(`${name} -> exit 0, findings=0`, () => {
      const r = runLint(opts({ paths: [`${FIX}/${name}`] }), okDeps(replay()));
      expect(r.exitCode).toBe(0);
      expect(summary(r.lines)).toContain("findings=0");
    });
  }
});

describe("cases d-f: baseline", () => {
  const file = `${FIX}/e-needs-nonexistent.yml`;
  function baselineFor(): { path: string; entries: unknown } {
    const f = parseActionlintJson(JSON.stringify(recorded["e-needs-nonexistent.yml"]), REPO)[0];
    const p = path.join(tmp(), "baseline.json");
    const entries = [{ file: f.file, kind: f.kind, message: f.message, fingerprint: fingerprintOf(f) }];
    fs.writeFileSync(p, JSON.stringify({ version: 1, entries }));
    return { path: p, entries };
  }

  test("d: a baselined finding passes and survives a 5-line move", () => {
    const b = baselineFor();
    const first = runLint(opts({ baselinePath: b.path, paths: [file] }), okDeps(replay()));
    expect(first.exitCode).toBe(0);
    expect(summary(first.lines)).toContain("baselined=1");
    const moved: Runner = () => {
      const rec = JSON.parse(JSON.stringify(recorded["e-needs-nonexistent.yml"]));
      rec[0].line += 5;
      return { status: 1, stdout: JSON.stringify(rec), stderr: "" };
    };
    const second = runLint(opts({ baselinePath: b.path, paths: [file] }), okDeps(moved));
    expect(second.exitCode).toBe(0);
    expect(summary(second.lines)).toContain("baselined=1");
    expect(fingerprintOf(second.findings[0])).toBe(fingerprintOf(first.findings[0]));
  });

  test("d: baseline is a multiset (a second identical finding is new)", () => {
    const f = parseActionlintJson(JSON.stringify(recorded["e-needs-nonexistent.yml"]), REPO)[0];
    const c = classify([f, f], {
      version: 1,
      entries: [{ file: f.file, kind: f.kind, message: f.message, fingerprint: fingerprintOf(f) }],
    });
    expect(c.baselined.length).toBe(1);
    expect(c.newFindings.length).toBe(1);
  });

  test("e: a baseline entry no longer produced is stale (WARN); --prune removes only it", () => {
    const b = baselineFor();
    const r = runLint(opts({ baselinePath: b.path, paths: [`${FIX}/00-control.yml`] }), okDeps(replay()));
    expect(r.exitCode).toBe(0);
    expect(summary(r.lines)).toContain("stale=1");
    expect(r.lines.some((l) => l.startsWith("WARN workflow-lint: stale baseline entry"))).toBe(true);

    const kept = { file: "keep.yml", kind: "id", message: "x", fingerprint: fingerprintOf({ file: "keep.yml", kind: "id", message: "x" }) };
    const stale = (JSON.parse(fs.readFileSync(b.path, "utf-8")) as { entries: unknown[] }).entries[0];
    fs.writeFileSync(b.path, JSON.stringify({ version: 1, entries: [stale, kept] }));
    const keepRunner: Runner = () => ({
      status: 1,
      stdout: JSON.stringify([{ message: "x", filepath: "keep.yml", line: 1, column: 1, kind: "id" }]),
      stderr: "",
    });
    const u = updateBaseline(
      { ...opts({ baselinePath: b.path, paths: ["keep.yml"] }), acceptNew: false, prune: true },
      okDeps(keepRunner),
    );
    expect(u.exitCode).toBe(0);
    const after = JSON.parse(fs.readFileSync(b.path, "utf-8")) as { entries: Array<{ file: string }> };
    expect(after.entries.map((e) => e.file)).toEqual(["keep.yml"]);
  });

  test("f: --update-baseline with a new finding and no --accept-new is refused; file unchanged", () => {
    const p = path.join(tmp(), "baseline.json");
    const before = '{\n  "version": 1,\n  "entries": []\n}\n';
    fs.writeFileSync(p, before);
    const u = updateBaseline(
      { ...opts({ baselinePath: p, paths: [file] }), acceptNew: false, prune: false },
      okDeps(replay()),
    );
    expect(u.exitCode).toBe(1);
    expect(u.written).toBe(false);
    expect(fs.readFileSync(p, "utf-8")).toBe(before);
    const accepted = updateBaseline(
      { ...opts({ baselinePath: p, paths: [file] }), acceptNew: true, prune: false },
      okDeps(replay()),
    );
    expect(accepted.written).toBe(true);
    expect((JSON.parse(fs.readFileSync(p, "utf-8")) as { entries: unknown[] }).entries.length).toBe(1);
  });

  test("the committed baseline starts empty", () => {
    const b = JSON.parse(fs.readFileSync(path.join(REPO, "docs", "workflow-lint-baseline.json"), "utf-8"));
    expect(b).toEqual({ version: 1, entries: [] });
  });
});

describe("case g: fixed argument vector (R2)", () => {
  test("every invocation carries -shellcheck= and -pyflakes= and never a shellcheck path", () => {
    const calls: string[][] = [];
    runLint(opts({ paths: [`${FIX}/00-control.yml`] }), okDeps(replay(calls)));
    updateBaseline({ ...opts({ paths: [`${FIX}/00-control.yml`] }), acceptNew: false, prune: false }, okDeps(replay(calls)));
    expect(calls.length).toBe(2);
    for (const args of calls) {
      expect(args).toContain("-shellcheck=");
      expect(args).toContain("-pyflakes=");
      expect(args.some((a) => /shellcheck(?!=$)/.test(a) && !a.startsWith("-shellcheck="))).toBe(false);
      expect(args.slice(0, 5)).toEqual(["-format", "{{json .}}", "-no-color", "-shellcheck=", "-pyflakes="]);
    }
    expect(buildArgs(["x.yml"])).toEqual(["-format", "{{json .}}", "-no-color", "-shellcheck=", "-pyflakes=", "x.yml"]);
  });

  test("output is independent of a PATH actionlint or shellcheck", () => {
    const base = runLint(opts({ paths: [`${FIX}/00-control.yml`] }), okDeps(replay()));
    const withPath = runLint(opts({ paths: [`${FIX}/00-control.yml`] }), {
      ...okDeps(replay()),
      pathActionlint: "/usr/local/bin/actionlint",
    });
    expect(withPath.lines).toEqual(base.lines);
  });
});

describe("case h: invariant guard", () => {
  const sc: Runner = fixed({
    status: 1,
    stdout: JSON.stringify([
      { message: "Double quote to prevent globbing", filepath: ".github/workflows/x.yml", line: 3, column: 9, kind: "shellcheck" },
    ]),
    stderr: "",
  });
  test("enforce: a shellcheck-kind finding exits 3, never counted as a finding", () => {
    const r = runLint(opts({ paths: [".github/workflows/x.yml"] }), okDeps(sc));
    expect(r.exitCode).toBe(3);
    expect(summary(r.lines)).toContain("new=0");
    expect(r.lines.some((l) => l.includes("invariant guard"))).toBe(true);
  });
  test("shadow: WARN naming the guard, exit 0, skipped=invariant-guard", () => {
    const r = runLint(opts({ mode: "shadow", paths: [".github/workflows/x.yml"] }), okDeps(sc));
    expect(r.exitCode).toBe(0);
    expect(r.lines.some((l) => l.startsWith("WARN") && l.includes("invariant guard"))).toBe(true);
    expect(summary(r.lines)).toContain("skipped=invariant-guard");
  });
});

describe("cases i-j: binary availability", () => {
  test("i: no cached binary, shadow -> [SKIP] + exit 0; enforce -> exit 3", () => {
    const sh = runLint(opts({ mode: "shadow" }), missingDeps());
    expect(sh.exitCode).toBe(0);
    expect(sh.lines.some((l) => l.startsWith("[SKIP] workflow-lint: binary-missing"))).toBe(true);
    expect(summary(sh.lines)).toContain("skipped=binary-missing");
    const en = runLint(opts({ mode: "enforce" }), missingDeps());
    expect(en.exitCode).toBe(3);
  });
  test("i: the skip never executes the runner", () => {
    const calls: string[][] = [];
    runLint(opts({ mode: "shadow" }), missingDeps(replay(calls)));
    expect(calls.length).toBe(0);
  });
  test("i: an actionlint on PATH is reported and ignored", () => {
    const r = runLint(opts({ mode: "shadow" }), { ...missingDeps(), pathActionlint: "/opt/bin/actionlint" });
    expect(r.lines.some((l) => l.includes("on PATH") && l.includes("ignored"))).toBe(true);
  });
  test("j: hash mismatch -> enforce exit 3; shadow [SKIP] with the reason", () => {
    const bad: LintDeps = { ...okDeps(replay()), readBinaryHash: () => "0".repeat(64) };
    expect(runLint(opts({ mode: "enforce" }), bad).exitCode).toBe(3);
    const sh = runLint(opts({ mode: "shadow" }), bad);
    expect(sh.exitCode).toBe(0);
    expect(sh.lines.some((l) => l.startsWith("[SKIP] workflow-lint: binary-hash-mismatch"))).toBe(true);
  });
  test("a platform without a derived binary digest is unavailable, not trusted", () => {
    const r = checkBinary({ platformKey: "linux-amd64", binaryPath: "/x", readBinaryHash: () => "ab" });
    expect(r).toEqual({ ok: false, reason: "binary-digest-not-pinned" });
    expect(checkBinary({ platformKey: null, binaryPath: "/x" })).toEqual({ ok: false, reason: "unsupported-platform" });
  });
  test("mode off never runs and reports mode-off", () => {
    const r = runLint(opts({ mode: "off" }), missingDeps());
    expect(r.exitCode).toBe(0);
    expect(summary(r.lines)).toContain("skipped=mode-off");
  });
});

describe("case k: actionlint tool errors", () => {
  for (const status of [2, 3]) {
    test(`runner exit ${status} -> enforce exit 3, shadow exit 0 with a WARN`, () => {
      const run = fixed({ status, stdout: "", stderr: "bad option" });
      const en = runLint(opts({ paths: [`${FIX}/00-control.yml`] }), okDeps(run));
      expect(en.exitCode).toBe(3);
      const sh = runLint(opts({ mode: "shadow", paths: [`${FIX}/00-control.yml`] }), okDeps(run));
      expect(sh.exitCode).toBe(0);
      expect(summary(sh.lines)).toContain("skipped=tool-error");
    });
  }
  test("unparseable output is a tool error, never a pass", () => {
    const r = runLint(opts({ paths: [`${FIX}/00-control.yml`] }), okDeps(fixed({ status: 1, stdout: "not json", stderr: "" })));
    expect(r.exitCode).toBe(3);
  });
});

describe("case l: install verifier (stubbed network and attestation)", () => {
  const archive = new TextEncoder().encode("fake-archive-bytes");
  const binBytes = new TextEncoder().encode("#!/bin/sh\necho fake\n");
  const sha = (b: Uint8Array | string) => new Bun.CryptoHasher("sha256").update(b).digest("hex");
  const pin = { archive: "fake.tar.gz", archiveSha256: sha(archive), binarySha256: sha(binBytes) };
  function setup(over: { archiveBytes?: Uint8Array; checksums?: string; attest?: boolean; binary?: Uint8Array } = {}) {
    const dir = tmp();
    const binaryPath = path.join(dir, "cache", "1.7.12", "actionlint");
    const checksums = over.checksums ?? `${pin.archiveSha256}  fake.tar.gz\n`;
    return {
      binaryPath,
      deps: {
        platformKey: KEY,
        binaryPath,
        pin,
        stagingParent: dir,
        download: async (url: string) =>
          url.endsWith("checksums.txt") ? new TextEncoder().encode(checksums) : (over.archiveBytes ?? archive),
        verifyAttestation: () => (over.attest === false ? { ok: false, reason: "no attestation" } : { ok: true }),
        extract: (_a: string, out: string) => fs.writeFileSync(path.join(out, "actionlint"), over.binary ?? binBytes),
      },
    };
  }

  test("success path installs the verified binary", async () => {
    const s = setup();
    const r = await runInstall(s.deps);
    expect(r.ok).toBe(true);
    expect(fs.existsSync(s.binaryPath)).toBe(true);
  });
  test("wrong archive digest refuses; cache untouched", async () => {
    const s = setup({ archiveBytes: new TextEncoder().encode("tampered") });
    const r = await runInstall(s.deps);
    expect(r.ok).toBe(false);
    expect(r.message).toContain("archive sha256");
    expect(fs.existsSync(s.binaryPath)).toBe(false);
  });
  test("missing checksums.txt line refuses", async () => {
    const s = setup({ checksums: `${pin.archiveSha256}  other.tar.gz\n` });
    const r = await runInstall(s.deps);
    expect(r.ok).toBe(false);
    expect(r.message).toContain("no line");
    expect(fs.existsSync(s.binaryPath)).toBe(false);
  });
  test("checksums.txt digest that disagrees with the pin refuses", async () => {
    const s = setup({ checksums: `${"1".repeat(64)}  fake.tar.gz\n` });
    const r = await runInstall(s.deps);
    expect(r.ok).toBe(false);
    expect(fs.existsSync(s.binaryPath)).toBe(false);
  });
  test("failed attestation refuses; there is no skip path", async () => {
    const s = setup({ attest: false });
    const r = await runInstall(s.deps);
    expect(r.ok).toBe(false);
    expect(r.message).toContain("attestation");
    expect(fs.existsSync(s.binaryPath)).toBe(false);
  });
  test("extracted binary digest mismatch refuses", async () => {
    const s = setup({ binary: new TextEncoder().encode("evil") });
    const r = await runInstall(s.deps);
    expect(r.ok).toBe(false);
    expect(r.message).toContain("binary sha256");
    expect(fs.existsSync(s.binaryPath)).toBe(false);
  });
  test("a platform with no pinned binary digest refuses before any download", async () => {
    let downloads = 0;
    const r = await runInstall({
      platformKey: "linux-amd64",
      binaryPath: path.join(tmp(), "a"),
      download: async () => {
        downloads++;
        return new Uint8Array();
      },
      verifyAttestation: () => ({ ok: true }),
      extract: () => {},
    });
    expect(r.ok).toBe(false);
    expect(downloads).toBe(0);
  });
  test("parseChecksums reads sha256sum-format lines", () => {
    expect(parseChecksums(`${"a".repeat(64)}  x.zip\n${"b".repeat(64)} *y.zip\n`, "y.zip")).toBe("b".repeat(64));
    expect(parseChecksums("", "x.zip")).toBeNull();
  });
});

describe("case m: path set, platforms, normalization", () => {
  function makeTree(root: string, files: string[]) {
    for (const f of files) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.writeFileSync(path.join(root, f), "name: x\non: push\njobs: {}\n");
    }
  }
  test("L0 root includes templates/*/.github/workflows; a fleet checkout does not", () => {
    const l0 = tmp();
    makeTree(l0, [
      ".github/workflows/test.yml",
      "templates/common/.github/workflows/ci.yml",
      "templates/co-abap/.github/workflows/ci.yml",
      "templates/common/.github/workflows/notes.txt",
    ]);
    expect(collectWorkflowFiles(l0)).toEqual([
      ".github/workflows/test.yml",
      "templates/co-abap/.github/workflows/ci.yml",
      "templates/common/.github/workflows/ci.yml",
    ]);
    const fleet = tmp();
    makeTree(fleet, [".github/workflows/ci.yml", ".github/workflows/b.yaml"]);
    expect(collectWorkflowFiles(fleet)).toEqual([".github/workflows/b.yaml", ".github/workflows/ci.yml"]);
  });
  test("Windows-style input paths normalize to forward slashes", () => {
    expect(collectWorkflowFiles(REPO, ["tests\\fixtures\\workflow-lint\\00-control.yml"])).toEqual([
      "tests/fixtures/workflow-lint/00-control.yml",
    ]);
    const f = parseActionlintJson(
      JSON.stringify([{ message: "m", filepath: ".github\\workflows\\ci.yml", line: 1, column: 2, kind: "id" }]),
      REPO,
    );
    expect(f[0].file).toBe(".github/workflows/ci.yml");
  });
  test("cache path per OS family", () => {
    expect(cacheBinaryPath("linux", { XDG_CACHE_HOME: "/xdg" }, "/home/u").replace(/\\/g, "/")).toBe(
      "/xdg/ai-workspace/tools/actionlint/1.7.12/actionlint",
    );
    expect(cacheBinaryPath("darwin", {}, "/Users/u").replace(/\\/g, "/")).toBe(
      "/Users/u/.cache/ai-workspace/tools/actionlint/1.7.12/actionlint",
    );
    expect(cacheBinaryPath("win32", { LOCALAPPDATA: "C:\\L" }, "C:\\u").replace(/\\/g, "/")).toMatch(
      /ai-workspace\/tools\/actionlint\/1\.7\.12\/actionlint\.exe$/,
    );
  });
  test("platform keys", () => {
    expect(platformKeyFor("darwin", "arm64")).toBe("darwin-arm64");
    expect(platformKeyFor("linux", "x64")).toBe("linux-amd64");
    expect(platformKeyFor("win32", "arm64")).toBe("windows-arm64");
    expect(platformKeyFor("freebsd", "x64")).toBeNull();
  });
  test("pins: 6 archive digests, only darwin-arm64 binary digest derived in PR-1", () => {
    expect(Object.keys(PINS).length).toBe(6);
    for (const p of Object.values(PINS)) expect(p.archiveSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(PINS["darwin-arm64"].binarySha256).toBe("8db11704dc296f096216db4db65d86cd7f0ebfdf4c38453a1da276b137b88388");
  });
});

describe("case n: shell: python", () => {
  test("a python shell step is named in a WARN (pyflakes is off)", () => {
    const proj = tmp();
    fs.mkdirSync(path.join(proj, ".github", "workflows"), { recursive: true });
    fs.writeFileSync(
      path.join(proj, ".github", "workflows", "p.yml"),
      "name: p\non: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: print(1)\n        shell: python\n",
    );
    const r = runLint(opts({ project: proj }), okDeps(fixed({ status: 0, stdout: "", stderr: "" })));
    expect(r.exitCode).toBe(0);
    expect(r.lines.some((l) => l.includes(".github/workflows/p.yml:8") && l.includes("shell: python"))).toBe(true);
  });
});

describe("CLI parsing and output contract", () => {
  test("usage errors are returned as strings (exit 2)", () => {
    expect(typeof parseCli(["--mode", "loud"])).toBe("string");
    expect(typeof parseCli(["--bogus"])).toBe("string");
    expect(typeof parseCli(["--prune"])).toBe("string");
    expect(typeof parseCli(["--update-baseline", "--prune"])).toBe("object");
  });
  test("--json emits one object carrying the single summary line", () => {
    const r = runLint(opts({ json: true, paths: [`${FIX}/s-duplicate-step-ids.yml`] }), okDeps(replay()));
    expect(r.lines.length).toBe(1);
    const o = JSON.parse(r.lines[0]) as { findings: Array<{ status: string }>; summary: string };
    expect(o.summary).toContain("WORKFLOW-LINT-SUMMARY");
    expect(o.findings[0].status).toBe("new");
  });
  test("findings are ordered deterministically", () => {
    const raw = [
      { message: "b", filepath: "z.yml", line: 1, column: 1, kind: "id" },
      { message: "a", filepath: "a.yml", line: 9, column: 1, kind: "id" },
      { message: "a", filepath: "a.yml", line: 2, column: 1, kind: "id" },
    ];
    const f = parseActionlintJson(JSON.stringify(raw), REPO);
    expect(f.map((x) => `${x.file}:${x.line}`)).toEqual(["a.yml:2", "a.yml:9", "z.yml:1"]);
  });
});

// Optional integration: runs the real pinned binary only when a verified cache already exists.
// Without it the case is reported as skipped by the runner, never as a silent pass.
const realDeps: LintDeps = {
  runner: (bin, args, cwd) => {
    const p = Bun.spawnSync([bin, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
    return { status: p.exitCode ?? 3, stdout: p.stdout.toString(), stderr: p.stderr.toString() };
  },
  platformKey: platformKeyFor(process.platform, process.arch),
  binaryPath: cacheBinaryPath(process.platform),
};
const haveVerifiedCache = checkBinary(realDeps).ok;
describe("integration (verified cached binary only)", () => {
  test.skipIf(!haveVerifiedCache)("live L0 + template workflows report 0 findings", () => {
    const r = runLint({ project: REPO, mode: "enforce" }, realDeps);
    expect(r.exitCode).toBe(0);
    expect(summary(r.lines)).toContain("findings=0");
  });
});
