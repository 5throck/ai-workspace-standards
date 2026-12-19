/** Stage 4C: rebuild.sh preflight, build/gate ordering and gate-failure safety. */

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REBUILD_SRC = join(import.meta.dir, "../../services/co-workspace/docker/rebuild.sh");
const posixOnly = process.platform === "win32";

interface Fixture {
  dir: string;
  bin: string;
  log: string;
  envPath: string;
  scriptPath: string;
  run(args: string[], extraEnv?: Record<string, string>): {
    status: number | null;
    stdout: string;
    stderr: string;
    lines: string[];
  };
}

function cleanEnv(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (k === "HERMES_TAG" || k === "CO_WORKSPACE_GATEWAY_IMAGE" || k === "CO_WORKSPACE_RUNTIME_IMAGE") continue;
    env[k] = v;
  }
  return { ...env, ...extra };
}

function makeFixture(envContent: string | null, mode = 0o600): Fixture {
  const dir = mkdtempSync(join(tmpdir(), "rebuild-gate-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const log = join(dir, "docker.log");
  const envPath = join(dir, ".env");
  const scriptPath = join(dir, "rebuild.sh");

  writeFileSync(scriptPath, readFileSync(REBUILD_SRC, "utf8"));
  chmodSync(scriptPath, 0o755);

  // Stub runtime-image build script: records the call and optionally fails.
  const runtimeStub = join(dir, "build-runtime-image.sh");
  writeFileSync(
    runtimeStub,
    `#!/bin/sh
if [ "\${FAKE_RUNTIME_BUILD_FAIL:-0}" = "1" ]; then
  printf 'runtime-build-fail %s\\n' "\${CO_WORKSPACE_RUNTIME_IMAGE:-}" >> "$FAKE_DOCKER_LOG"
  exit 1
fi
printf 'runtime-build %s\\n' "\${CO_WORKSPACE_RUNTIME_IMAGE:-}" >> "$FAKE_DOCKER_LOG"
`,
  );
  chmodSync(runtimeStub, 0o755);

  // Fake docker: records each invocation; optionally fails when args contain a pattern.
  const fakeDocker = join(bin, "docker");
  writeFileSync(
    fakeDocker,
    `#!/bin/sh
printf '%s\\n' "$*" >> "$FAKE_DOCKER_LOG"
if [ -n "\${FAKE_DOCKER_FAIL_MATCH:-}" ]; then
  case "$*" in
    *"$FAKE_DOCKER_FAIL_MATCH"*)
      printf 'fake docker: forced failure for %s\\n' "$FAKE_DOCKER_FAIL_MATCH" >&2
      exit 1
      ;;
  esac
fi
exit 0
`,
  );
  chmodSync(fakeDocker, 0o755);

  if (envContent !== null) {
    writeFileSync(envPath, envContent);
    chmodSync(envPath, mode);
  }

  const run = (args: string[], extraEnv: Record<string, string> = {}) => {
    if (existsSync(log)) unlinkSync(log);
    const res = spawnSync("sh", [scriptPath, ...args], {
      cwd: dir,
      encoding: "utf8",
      env: cleanEnv({
        PATH: `${bin}:${process.env.PATH ?? ""}`,
        FAKE_DOCKER_LOG: log,
        ...extraEnv,
      }),
    });
    const lines = existsSync(log)
      ? readFileSync(log, "utf8")
          .split("\n")
          .map((l) => l.trim())
          .filter((l) => l.length > 0)
      : [];
    return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "", lines };
  };

  return { dir, bin, log, envPath, scriptPath, run };
}

const BASE_ENV = [
  "CO_WORKSPACE_DATA_DIR_HOST=/tmp/co-workspace-test-data",
  "HERMES_TAG=v0.21.0",
  "CO_WORKSPACE_RUNTIME_IMAGE=co-workspace-runtime:latest",
  "",
].join("\n");

const fixtures: Fixture[] = [];
function fixture(envContent: string | null, mode = 0o600): Fixture {
  const f = makeFixture(envContent, mode);
  fixtures.push(f);
  return f;
}

afterEach(() => {
  for (const f of fixtures.splice(0)) rmSync(f.dir, { recursive: true, force: true });
});

describe("rebuild.sh ordering", () => {
  test.skipIf(posixOnly)("without --runtime: build -> gateway gate -> up -d last", () => {
    const f = fixture(BASE_ENV);
    const res = f.run([]);
    expect(res.status).toBe(0);
    const buildIdx = res.lines.findIndex((l) => l === "compose build");
    const gateIdxs = res.lines.map((l, i) => (l.includes("sqlite-version-gate.ts") ? i : -1)).filter((i) => i >= 0);
    const upIdx = res.lines.findIndex((l) => l === "compose up -d --remove-orphans");
    expect(buildIdx).toBe(0);
    expect(gateIdxs).toHaveLength(1);
    expect(upIdx).toBe(res.lines.length - 1);
    expect(buildIdx).toBeLessThan(gateIdxs[0]!);
    expect(gateIdxs[0]!).toBeLessThan(upIdx);
    const gate = res.lines[gateIdxs[0]!]!;
    expect(gate).toContain("--rm");
    expect(gate).toContain("--entrypoint bun");
    expect(gate).toContain("HERMES_TAG=v0.21.0");
    expect(gate).toContain("co-workspace-gateway:latest");
    expect(gate).toContain("src/sqlite-version-gate.ts v0.21.0");
    expect(res.lines.some((l) => l.startsWith("runtime-build"))).toBe(false);
  });

  test.skipIf(posixOnly)("with --runtime: build -> candidate runtime build -> gateway gate -> candidate gate -> retag -> up -d last", () => {
    const f = fixture(
      [
        "CO_WORKSPACE_DATA_DIR_HOST=/tmp/co-workspace-test-data",
        "HERMES_TAG=v0.22.0@sha256:" + "c".repeat(64),
        "CO_WORKSPACE_GATEWAY_IMAGE=my-gateway:1",
        "CO_WORKSPACE_RUNTIME_IMAGE=my-runtime:2",
        "",
      ].join("\n"),
    );
    const res = f.run(["--runtime"]);
    expect(res.status).toBe(0);
    const buildIdx = res.lines.findIndex((l) => l === "compose build");
    const runtimeIdx = res.lines.findIndex((l) => l.startsWith("runtime-build"));
    const gateIdxs = res.lines.map((l, i) => (l.includes("sqlite-version-gate.ts") ? i : -1)).filter((i) => i >= 0);
    const tagIdx = res.lines.findIndex((l) => l.startsWith("tag "));
    const upIdx = res.lines.findIndex((l) => l === "compose up -d --remove-orphans");
    expect(buildIdx).toBe(0);
    expect(runtimeIdx).toBeGreaterThan(buildIdx);
    expect(gateIdxs).toHaveLength(2);
    expect(gateIdxs[0]!).toBeGreaterThan(runtimeIdx);
    expect(gateIdxs[1]!).toBeGreaterThan(gateIdxs[0]!);
    expect(tagIdx).toBeGreaterThan(gateIdxs[1]!);
    expect(upIdx).toBe(res.lines.length - 1);
    expect(tagIdx).toBeLessThan(upIdx);

    // Runtime image is built and gated under a local candidate tag, never the published tag.
    const candidateMatch = res.lines[runtimeIdx]!.match(/gate-candidate-\d+/);
    expect(candidateMatch).not.toBeNull();
    const candidate = `my-runtime:${candidateMatch![0]}`;
    expect(res.lines[runtimeIdx]!).toContain(candidate);
    expect(res.lines[runtimeIdx]!).not.toContain("my-runtime:2");
    const tag = "v0.22.0@sha256:" + "c".repeat(64);
    expect(res.lines[gateIdxs[0]!]!).toContain("my-gateway:1");
    expect(res.lines[gateIdxs[0]!]!).toContain(`HERMES_TAG=${tag}`);
    expect(res.lines[gateIdxs[0]!]!).toContain(`src/sqlite-version-gate.ts ${tag}`);
    expect(res.lines[gateIdxs[1]!]!).toContain(candidate);
    expect(res.lines[gateIdxs[1]!]!).not.toContain("my-runtime:2");
    expect(res.lines[gateIdxs[1]!]!).toContain(`src/sqlite-version-gate.ts ${tag}`);
    // Only after both gates pass is the published runtime tag moved to the candidate.
    expect(res.lines[tagIdx]).toBe(`tag ${candidate} my-runtime:2`);
  });

  test.skipIf(posixOnly)("candidate tag derivation: no tag and registry:port/name keep the repository name", () => {
    const f = fixture(
      [
        "CO_WORKSPACE_DATA_DIR_HOST=/tmp/co-workspace-test-data",
        "HERMES_TAG=v0.21.0",
        "CO_WORKSPACE_RUNTIME_IMAGE=localhost:5000/team/runtime",
        "",
      ].join("\n"),
    );
    const res = f.run(["--runtime"]);
    expect(res.status).toBe(0);
    const runtimeLine = res.lines.find((l) => l.startsWith("runtime-build"))!;
    expect(runtimeLine).toMatch(/localhost:5000\/team\/runtime:gate-candidate-\d+$/);
    const tagLine = res.lines.find((l) => l.startsWith("tag "))!;
    expect(tagLine).toMatch(/^tag localhost:5000\/team\/runtime:gate-candidate-\d+ localhost:5000\/team\/runtime$/);
  });

  test.skipIf(posixOnly)("environment CO_WORKSPACE_GATEWAY_IMAGE overrides .env and the default for the gateway gate", () => {
    const f = fixture(
      [
        "CO_WORKSPACE_DATA_DIR_HOST=/tmp/co-workspace-test-data",
        "HERMES_TAG=v0.21.0",
        "CO_WORKSPACE_GATEWAY_IMAGE=dotenv-gateway:1",
        "",
      ].join("\n"),
    );
    const fromEnvFile = f.run([]);
    expect(fromEnvFile.status).toBe(0);
    expect(fromEnvFile.lines.find((l) => l.includes("sqlite-version-gate.ts"))).toContain("dotenv-gateway:1");

    const overridden = f.run([], { CO_WORKSPACE_GATEWAY_IMAGE: "env-gateway:9" });
    expect(overridden.status).toBe(0);
    expect(overridden.lines.find((l) => l.includes("sqlite-version-gate.ts"))).toContain("env-gateway:9");
  });

  test.skipIf(posixOnly)("environment HERMES_TAG overrides .env and last .env assignment wins", () => {
    const f = fixture(
      [
        "CO_WORKSPACE_DATA_DIR_HOST=/tmp/co-workspace-test-data",
        "HERMES_TAG=v0.20.0",
        "HERMES_TAG=v0.21.0",
        "",
      ].join("\n"),
    );
    const fromEnvFile = f.run([]);
    expect(fromEnvFile.status).toBe(0);
    expect(fromEnvFile.lines.find((l) => l.includes("sqlite-version-gate.ts"))).toContain(
      "src/sqlite-version-gate.ts v0.21.0",
    );

    const overridden = f.run([], { HERMES_TAG: "v0.23.0" });
    expect(overridden.status).toBe(0);
    expect(overridden.lines.find((l) => l.includes("sqlite-version-gate.ts"))).toContain(
      "src/sqlite-version-gate.ts v0.23.0",
    );
  });
});

describe("rebuild.sh failures never recreate containers", () => {
  test.skipIf(posixOnly)("gateway gate failure without --runtime exits nonzero and never runs up -d", () => {
    const f = fixture(BASE_ENV);
    const res = f.run([], { FAKE_DOCKER_FAIL_MATCH: "sqlite-version-gate.ts" });
    expect(res.status).not.toBe(0);
    expect(res.lines.some((l) => l.includes("compose up"))).toBe(false);
    expect(res.lines.some((l) => l === "compose build")).toBe(true);
    expect(res.lines.some((l) => l.includes("sqlite-version-gate.ts"))).toBe(true);
  });

  test.skipIf(posixOnly)("gateway gate failure with --runtime exits nonzero and never runs up -d or retags runtime", () => {
    const f = fixture(BASE_ENV);
    const res = f.run(["--runtime"], { FAKE_DOCKER_FAIL_MATCH: "sqlite-version-gate.ts" });
    expect(res.status).not.toBe(0);
    expect(res.lines.some((l) => l.includes("compose up"))).toBe(false);
    expect(res.lines.some((l) => l.startsWith("runtime-build"))).toBe(true);
    expect(res.lines.some((l) => l.startsWith("tag "))).toBe(false);
    const gates = res.lines.filter((l) => l.includes("sqlite-version-gate.ts"));
    expect(gates).toHaveLength(1); // gateway gate failed before the runtime gate
  });

  test.skipIf(posixOnly)("runtime gate failure with --runtime exits nonzero, leaves the published runtime tag untouched and never runs up -d", () => {
    const f = fixture(BASE_ENV);
    const res = f.run(["--runtime"], { FAKE_DOCKER_FAIL_MATCH: "gate-candidate-" });
    expect(res.status).not.toBe(0);
    expect(res.lines.some((l) => l.includes("compose up"))).toBe(false);
    expect(res.lines.some((l) => l.startsWith("tag "))).toBe(false);
    const gates = res.lines.filter((l) => l.includes("sqlite-version-gate.ts"));
    expect(gates).toHaveLength(2);
    expect(gates[1]!).toContain("co-workspace-runtime:gate-candidate-");
    expect(gates[1]!).not.toContain("co-workspace-runtime:latest");
    expect(res.stderr).toContain("co-workspace-runtime:latest is unchanged");
  });

  test.skipIf(posixOnly)("runtime image build failure exits nonzero before any gate or up -d", () => {
    const f = fixture(BASE_ENV);
    const res = f.run(["--runtime"], { FAKE_RUNTIME_BUILD_FAIL: "1" });
    expect(res.status).not.toBe(0);
    expect(res.lines.some((l) => l.startsWith("runtime-build-fail"))).toBe(true);
    expect(res.lines.some((l) => l.includes("sqlite-version-gate.ts"))).toBe(false);
    expect(res.lines.some((l) => l.includes("compose up"))).toBe(false);
  });

  test.skipIf(posixOnly)("compose build failure exits nonzero before any gate or up -d", () => {
    const f = fixture(BASE_ENV);
    const res = f.run([], { FAKE_DOCKER_FAIL_MATCH: "compose build" });
    expect(res.status).not.toBe(0);
    expect(res.lines.some((l) => l.includes("sqlite-version-gate.ts"))).toBe(false);
    expect(res.lines.some((l) => l.includes("compose up"))).toBe(false);
  });
});

describe("rebuild.sh host preflight", () => {
  test.skipIf(posixOnly)(".env with group/world bits (0644) fails before any Docker call", () => {
    const f = fixture(BASE_ENV, 0o644);
    const res = f.run([]);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain("group/world accessible");
    expect(res.stderr).toContain("chmod 600");
    expect(res.lines).toEqual([]);
  });

  test.skipIf(posixOnly)(".env with 0660 fails before any Docker call", () => {
    const f = fixture(BASE_ENV, 0o660);
    const res = f.run([]);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain("chmod 600");
    expect(res.lines).toEqual([]);
  });

  test.skipIf(posixOnly)("missing .env fails before any Docker call", () => {
    const f = fixture(null);
    const res = f.run([]);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain("not found");
    expect(res.lines).toEqual([]);
  });

  test.skipIf(posixOnly)("missing or latest HERMES_TAG fails before any Docker call", () => {
    const missing = fixture("CO_WORKSPACE_DATA_DIR_HOST=/tmp/data\n");
    const resMissing = missing.run([]);
    expect(resMissing.status).not.toBe(0);
    expect(resMissing.stderr).toContain("HERMES_TAG is required");
    expect(resMissing.lines).toEqual([]);

    const latest = fixture("CO_WORKSPACE_DATA_DIR_HOST=/tmp/data\nHERMES_TAG=latest\n");
    const resLatest = latest.run([]);
    expect(resLatest.status).not.toBe(0);
    expect(resLatest.stderr).toContain("not 'latest'");
    expect(resLatest.lines).toEqual([]);
  });
});

describe("rebuild.sh static ordering", () => {
  const script = readFileSync(REBUILD_SRC, "utf8");
  test("runs the SQLite gate in both images before retagging the runtime candidate and docker compose up -d", () => {
    expect(script).not.toContain("HERMES_TAG:-latest");
    const up = script.indexOf("docker compose up -d");
    const gatewayGate = script.indexOf('"$IMAGE_GATEWAY" src/sqlite-version-gate.ts "$TAG"');
    const runtimeGate = script.indexOf('"$IMAGE_RUNTIME_CANDIDATE" src/sqlite-version-gate.ts "$TAG"');
    const runtimeBuild = script.indexOf('"$SCRIPT_DIR/build-runtime-image.sh"');
    const retag = script.indexOf('docker tag "$IMAGE_RUNTIME_CANDIDATE" "$IMAGE_RUNTIME"');
    const build = script.indexOf("docker compose build");
    expect(build).toBeGreaterThan(-1);
    expect(runtimeBuild).toBeGreaterThan(build);
    expect(gatewayGate).toBeGreaterThan(runtimeBuild);
    expect(runtimeGate).toBeGreaterThan(gatewayGate);
    expect(retag).toBeGreaterThan(runtimeGate);
    expect(up).toBeGreaterThan(retag);
    expect(script).toContain("runtime_candidate_tag");
    expect(script).toContain("chmod 600");
  });
});
