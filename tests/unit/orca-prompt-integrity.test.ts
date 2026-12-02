import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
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
    const good = fakeCli("good", { ok: true, result: { automation: { id, prompt } } });
    expect(readOrcaLivePrompt(id, good)).toEqual({ ok: true, text: prompt });
    for (const [name, result] of [
      ["error", { ok: false }],
      ["wrong", { ok: true, result: { automation: { id: "different", prompt } } }],
      ["missing", { ok: true, result: { automation: { id } } }],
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
    const cli = fakeCli("verify", { ok: true, result: { automation: { id, prompt } } });
    const opts = { workspaceRoot: dir, manifestPath: manifest, stateDir: join(dir, "state"), memoryDir: join(dir, "memory"), orcaExecutable: cli, noTicket: true };
    expect(runVerification(opts).exitCode).toBe(0);
    const checked = runVerification({ ...opts, execClosure: true });
    expect(checked.exitCode).toBe(1);
    expect(checked.execClosure?.violations.map((v) => v.ref)).toContain("scripts/unauthorized.ts");
    writeFileSync(manifest, JSON.stringify({ entries: [{ id, source: "orcca", sha256: sha256Text(prompt) }] }));
    expect(runVerification(opts).exitCode).toBe(1);
  });
});
