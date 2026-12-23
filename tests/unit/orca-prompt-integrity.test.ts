import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { readOrcaLivePrompt, runVerification, sha256Text } from "../../scripts/verify-prompt-integrity.ts";

const root = mkdtempSync(join(tmpdir(), "orca-integrity-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const id = "599d872c-0205-44c3-b43c-a85bfb71853a";
const prompt = "한글 — multibyte 🛡️\nbun scripts/unauthorized.ts";

function fakeCli(name: string, result: unknown): string {
  if (process.platform === "win32") {
    const path = join(root, "fake-orca.exe");
    const data = join(root, "response.json");
    writeFileSync(data, JSON.stringify(result));
    if (!require("node:fs").existsSync(path)) {
      const source = join(root, "fake-orca.ts");
      writeFileSync(source, `process.stdout.write(require("node:fs").readFileSync(${JSON.stringify(data)}, "utf8"));`);
      const built = spawnSync(process.execPath, ["build", "--compile", source, "--outfile", path], { encoding: "utf8" });
      if (built.status !== 0) throw new Error(`fake orca compilation failed: ${built.stderr}`);
    }
    return path;
  }
  const path = join(root, name);
  writeFileSync(path, `#!/usr/bin/env bun\nprocess.stdout.write(${JSON.stringify(JSON.stringify(result))});\n`);
  chmodSync(path, 0o755);
  return path;
}

describe("Orca live prompt verification", () => {
  test("round-trips Unicode and rejects failed, malformed or wrong-identity responses", () => {
    const good = fakeCli("good", {
      ok: true,
      result: { automation: { id, prompt, workspaceMode: "new_per_run" } },
    });
    expect(readOrcaLivePrompt(id, good)).toEqual({
      ok: true,
      text: prompt,
      orcaTopology: { workspaceMode: "new_per_run" },
    });
    const existing = fakeCli("existing-ws", {
      ok: true,
      result: { automation: { id, prompt, workspaceMode: "existing" } },
    });
    expect(readOrcaLivePrompt(id, existing)).toEqual({
      ok: true,
      text: prompt,
      orcaTopology: { workspaceMode: "existing" },
    });
    for (const [name, result] of [
      ["error", { ok: false }],
      ["wrong", { ok: true, result: { automation: { id: "different", prompt, workspaceMode: "new_per_run" } } }],
      ["missing", { ok: true, result: { automation: { id, workspaceMode: "new_per_run" } } }],
    ] as const) {
      expect(readOrcaLivePrompt(id, fakeCli(name, result)).ok).toBe(false);
    }
    expect(readOrcaLivePrompt("--help", good).ok).toBe(false);
    expect(readOrcaLivePrompt(id, join(root, "absent")).ok).toBe(false);
  }, 30000);

  test("manifest source selects Orca and execution closure inspects its prompt", () => {
    const dir = mkdtempSync(join(root, "workspace-"));
    const docs = join(dir, "docs");
    mkdirSync(docs);
    writeFileSync(join(docs, "protected-paths.json"), JSON.stringify({ protectedPaths: [] }));
    const manifest = join(dir, "manifest.json");
    writeFileSync(manifest, JSON.stringify({ entries: [{ id, source: "orca", sha256: sha256Text(prompt) }] }));
    const cli = fakeCli("verify", {
      ok: true,
      result: { automation: { id, prompt, workspaceMode: "new_per_run" } },
    });
    const opts = { workspaceRoot: dir, manifestPath: manifest, stateDir: join(dir, "state"), memoryDir: join(dir, "memory"), orcaExecutable: cli, noTicket: true };
    expect(runVerification(opts).exitCode).toBe(0);
    const checked = runVerification({ ...opts, execClosure: true });
    expect(checked.exitCode).toBe(1);
    expect(checked.execClosure?.violations.map((v) => v.ref)).toContain("scripts/unauthorized.ts");
    writeFileSync(manifest, JSON.stringify({ entries: [{ id, source: "orcca", sha256: sha256Text(prompt) }] }));
    expect(runVerification(opts).exitCode).toBe(1);
  });

  test("v15 prompt wires template auto-release between STEP H and STEP I", () => {
    // Root cause of the 2026-12-18 → 2026-12-23 stale template release: the
    // auto-release step (2026-09-27-auto-template-release R16) was never carried
    // into any unified-runner snapshot. v15 wires it and this pin keeps it there.
    const repoRoot = join(import.meta.dir, "../..");
    const manifest = JSON.parse(readFileSync(join(repoRoot, "prompts.manifest.json"), "utf8")) as {
      entries: Array<{ id: string; sha256: string; snapshot?: string }>;
    };
    const entry = manifest.entries.find((e) => e.id === id);
    expect(entry?.snapshot).toBe("docs/governance/automation-prompts/orca-runner-v15.snapshot.txt");
    const snapshot = readFileSync(join(repoRoot, entry!.snapshot!), "utf8");
    // Normalize CRLF: Windows checkouts materialize the LF-committed snapshot with CRLF.
    expect(sha256Text(snapshot.replace(/\r\n/g, "\n"))).toBe(entry!.sha256);
    expect(snapshot).toContain("bun scripts/auto-release-template.ts --release");
    expect(snapshot).toContain("bun scripts/tag-template.ts --fail-on-push-error");
    const order = [
      snapshot.indexOf("- STEP H — BACKPORT PR + MERGE CLEAN."),
      snapshot.indexOf("- TEMPLATE AUTO-RELEASE — between STEP H and STEP I"),
      snapshot.indexOf("- STEP I — UPGRADE WAVES"),
    ];
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
    const allowlist = JSON.parse(readFileSync(join(repoRoot, "docs/runner-exec-allowlist.json"), "utf8")) as {
      allowedScripts: Array<{ path: string }>;
    };
    const allowed = allowlist.allowedScripts.map((s) => s.path);
    expect(allowed).toContain("scripts/auto-release-template.ts");
    expect(allowed).toContain("scripts/tag-template.ts");
  });

  test("Orca workspaceMode drift alerts even when the prompt bytes match the manifest", () => {
    for (const [label, automation] of [
      ["existing", { id, prompt, workspaceMode: "existing" }],
      ["missing-mode", { id, prompt }],
    ] as const) {
      const dir = mkdtempSync(join(root, `topology-${label}-`));
      mkdirSync(join(dir, "docs"));
      writeFileSync(join(dir, "docs", "protected-paths.json"), JSON.stringify({ protectedPaths: [] }));
      const manifest = join(dir, "manifest.json");
      writeFileSync(manifest, JSON.stringify({ entries: [{ id, source: "orca", sha256: sha256Text(prompt) }] }));
      const cli = fakeCli(`topology-${label}`, { ok: true, result: { automation } });
      const report = runVerification({
        workspaceRoot: dir,
        manifestPath: manifest,
        stateDir: join(dir, "state"),
        memoryDir: join(dir, "memory"),
        orcaExecutable: cli,
        noTicket: true,
      });
      expect(report.exitCode).toBe(1);
      expect(report.clean).toBe(false);
      expect(report.matchCount).toBe(0);
      expect(report.entries[0]?.verdict).toBe("orca-topology-drift");
      expect(report.entries[0]?.isAlert).toBe(true);
      expect(report.entries[0]?.detail).toContain("new_per_run");
      expect(report.entries[0]?.detail).toContain(label === "existing" ? "'existing'" : "'(missing)'");
    }
  });
});
