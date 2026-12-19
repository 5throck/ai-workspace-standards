/** Stage 4C: pinned Hermes base image/tag and in-image SQLite version gate. */

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_PYTHON_BIN,
  GATE_FTS_NEEDLE,
  GATE_SENTINEL,
  HERMES_PYTHON_CANDIDATES,
  SqliteGateError,
  resolveGateTag,
  resolvePythonBin,
  runSqliteGateCli,
  runSqliteVersionGate,
  validatePinnedTag,
} from "../../services/co-workspace/src/sqlite-version-gate";

const SVC = join(import.meta.dir, "../../services/co-workspace");
const DOCKER = join(SVC, "docker");

function pythonAvailable(): boolean {
  const res = spawnSync("python3", ["-c", "import sqlite3; print(sqlite3.sqlite_version)"], {
    encoding: "utf8",
  });
  return res.status === 0 && res.stdout.trim().length > 0;
}

const PYTHON = pythonAvailable();

describe("pinned HERMES_TAG static build surface", () => {
  const dockerfile = readFileSync(join(DOCKER, "Dockerfile"), "utf8");
  const baseCompose = readFileSync(join(DOCKER, "docker-compose.yml"), "utf8");
  const isolationCompose = readFileSync(join(DOCKER, "docker-compose.isolation.yml"), "utf8");
  const envSample = readFileSync(join(DOCKER, ".env.sample"), "utf8");

  test("Dockerfile has no HERMES_TAG default and keeps FROM on the pinned base", () => {
    expect(dockerfile).not.toMatch(/ARG\s+HERMES_TAG\s*=/);
    expect(dockerfile).not.toMatch(/HERMES_TAG\s*=\s*latest/);
    expect(dockerfile).toContain("FROM nousresearch/hermes-agent:${HERMES_TAG}");
    // Build-stage gate rejects empty and `latest`.
    expect(dockerfile).toMatch(/ARG\s+HERMES_TAG\s*\n/);
    expect(dockerfile).toContain('""|latest)');
    expect(dockerfile).toContain("exit 1");
  });

  test("Dockerfile copies src (including the gate script) and runtime builds FROM gateway", () => {
    expect(dockerfile).toContain("COPY services/co-workspace/src ./src");
    const gate = readFileSync(join(SVC, "src/sqlite-version-gate.ts"), "utf8");
    expect(gate).toContain("sqlite_version()");
    expect(gate).toContain("scrubHermesTranscripts");
    expect(gate).toContain("GATE_SENTINEL");
    const runtime = readFileSync(join(DOCKER, "Dockerfile.runtime"), "utf8");
    expect(runtime).toContain("FROM co-workspace-gateway:latest");
  });

  test("compose gateway and broker builds require HERMES_TAG (no latest default)", () => {
    for (const [name, yml] of [
      ["docker-compose.yml", baseCompose],
      ["docker-compose.isolation.yml", isolationCompose],
    ] as const) {
      expect(yml).not.toContain("HERMES_TAG:-latest");
      expect(yml).toContain("HERMES_TAG: ${HERMES_TAG:?set HERMES_TAG in docker/.env to a pinned tag or digest}");
      expect(yml, name).toContain("HERMES_TAG");
    }
    const requiredCount = (baseCompose + isolationCompose).match(/\$\{HERMES_TAG:\?/g)?.length ?? 0;
    expect(requiredCount).toBe(2); // gateway + broker
  });

  test("gateway image variable is honored by both base and isolation compose", () => {
    expect(baseCompose).toContain("image: ${CO_WORKSPACE_GATEWAY_IMAGE:-co-workspace-gateway:latest}");
    expect(isolationCompose).toContain("image: ${CO_WORKSPACE_GATEWAY_IMAGE:-co-workspace-gateway:latest}");
  });

  test(".env.sample has an active required pinned HERMES_TAG placeholder (not latest)", () => {
    expect(envSample).toMatch(/^HERMES_TAG=<pinned-tag-or-tag@sha256:digest>/m);
    expect(envSample).not.toMatch(/^#\s*HERMES_TAG=/m);
    expect(envSample).not.toMatch(/HERMES_TAG=latest/);
    expect(envSample).toContain("[Rebuild]");
    expect(envSample).toContain("fails when it is unset");
  });
});

describe("validatePinnedTag / resolveGateTag", () => {
  test("accepts a specific tag or tag@sha256:digest suffix", () => {
    expect(validatePinnedTag("v0.21.0")).toBe("v0.21.0");
    expect(validatePinnedTag("v0.21.0@sha256:" + "a".repeat(64))).toBe("v0.21.0@sha256:" + "a".repeat(64));
  });

  test("rejects unset, empty, whitespace and exactly latest", () => {
    for (const raw of [undefined, "", "   ", "latest"]) {
      expect(() => validatePinnedTag(raw)).toThrow(SqliteGateError);
    }
    expect(() => validatePinnedTag("v0.21.0 bad")).toThrow(/whitespace/);
  });

  test("explicit tag wins, then env.HERMES_TAG, else fails", () => {
    expect(resolveGateTag({ tag: "v0.22.0", env: { HERMES_TAG: "v0.21.0" } })).toBe("v0.22.0");
    expect(resolveGateTag({ env: { HERMES_TAG: "v0.21.0" } })).toBe("v0.21.0");
    expect(() => resolveGateTag({ env: {} })).toThrow(/HERMES_TAG is required/);
    expect(() => resolveGateTag({ env: { HERMES_TAG: "latest" } })).toThrow(/not 'latest'/);
  });

  test("CLI exits nonzero with a clear message for missing/latest tags", () => {
    const out: string[] = [];
    const err: string[] = [];
    expect(runSqliteGateCli(["bun", "script"], {}, (l) => out.push(l), (l) => err.push(l))).toBe(1);
    expect(err.join("\n")).toContain("HERMES_TAG is required");
    err.length = 0;
    expect(runSqliteGateCli(["bun", "script", "latest"], {}, (l) => out.push(l), (l) => err.push(l))).toBe(1);
    expect(err.join("\n")).toContain("not 'latest'");
    expect(out).toEqual([]);
  });
});

describe("resolvePythonBin", () => {
  test("explicit pythonBin wins over candidates", () => {
    expect(
      resolvePythonBin({
        pythonBin: "/custom/python",
        pythonExists: () => true,
      }),
    ).toBe("/custom/python");
  });

  test("prefers existing Hermes venv candidates in order, else falls back to python3", () => {
    const [first, second] = HERMES_PYTHON_CANDIDATES;
    expect(resolvePythonBin({ pythonExists: () => false })).toBe(DEFAULT_PYTHON_BIN);
    expect(resolvePythonBin({ pythonExists: (p) => p === second })).toBe(second);
    expect(resolvePythonBin({ pythonExists: (p) => p === first || p === second })).toBe(first);
  });
});

describe("runSqliteVersionGate", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  test("records both SQLite versions and passes the Hermes scrub self-test locally", () => {
    const root = mkdtempSync(join(tmpdir(), "sqlite-gate-test-"));
    dirs.push(root);
    const lines: string[] = [];
    if (!PYTHON) {
      // Graceful failure path when python3 is absent: clear error, temp cleaned.
      expect(() =>
        runSqliteVersionGate({ tag: "v0.21.0", workRoot: root, log: (l) => lines.push(l) }),
      ).toThrow(/Hermes Python runtime unavailable/);
      expect(readdirSync(root)).toEqual([]);
      return;
    }
    const result = runSqliteVersionGate({
      tag: "v0.21.0@sha256:" + "b".repeat(64),
      workRoot: root,
      log: (l) => lines.push(l),
    });
    expect(result.tag).toBe("v0.21.0@sha256:" + "b".repeat(64));
    expect(result.bunSqlite).toMatch(/^\d+\.\d+/);
    expect(result.pythonSqlite).toMatch(/^\d+\.\d+/);
    expect(typeof result.python).toBe("string");
    expect(result.python.length).toBeGreaterThan(0);
    expect(result.scrub).toBe("ok");
    expect(lines.join("\n")).toContain("scrub=ok");
    expect(lines.join("\n")).toContain(`python=${result.python}`);
    expect(readdirSync(root)).toEqual([]); // temporary home cleaned
  });

  test("CLI prints a final structured JSON line and exits 0", () => {
    if (!PYTHON) return;
    const out: string[] = [];
    const err: string[] = [];
    const code = runSqliteGateCli(
      ["bun", "src/sqlite-version-gate.ts", "v0.21.0"],
      { HERMES_TAG: "ignored-because-arg-wins" },
      (l) => out.push(l),
      (l) => err.push(l),
    );
    expect(code).toBe(0);
    expect(err).toEqual([]);
    const last = JSON.parse(out[out.length - 1]!) as Record<string, unknown>;
    expect(last.tag).toBe("v0.21.0");
    expect(typeof last.bunSqlite).toBe("string");
    expect(typeof last.pythonSqlite).toBe("string");
    expect(typeof last.python).toBe("string");
    expect(last.scrub).toBe("ok");
  });

  test("fails cleanly when the Hermes Python runtime is unavailable", () => {
    const root = mkdtempSync(join(tmpdir(), "sqlite-gate-test-"));
    dirs.push(root);
    expect(() =>
      runSqliteVersionGate({
        tag: "v0.21.0",
        pythonBin: "co-workspace-no-such-python-binary",
        workRoot: root,
      }),
    ).toThrow(/Hermes Python runtime unavailable/);
    expect(readdirSync(root)).toEqual([]);
    // Also covers an injected failing Python process (nonzero status).
    let calls = 0;
    expect(() =>
      runSqliteVersionGate({
        tag: "v0.21.0",
        workRoot: root,
        pythonExec: () => {
          calls += 1;
          return { status: 1, stdout: "", stderr: "boom" };
        },
      }),
    ).toThrow(/failed to report sqlite3\.sqlite_version/);
    expect(calls).toBe(1);
    expect(readdirSync(root)).toEqual([]);
  });

  test("the gate sentinel fixture exercises raw and JSON-escaped forms and FTS token", () => {
    expect(GATE_SENTINEL.length).toBeGreaterThanOrEqual(8);
    expect(JSON.stringify(GATE_SENTINEL).slice(1, -1)).not.toBe(GATE_SENTINEL);
    expect(GATE_SENTINEL).toContain(GATE_FTS_NEEDLE);
  });
});
