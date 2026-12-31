/**
 * Compose model precedence (design
 * 2026-12-30-co-workspace-file-status-and-model-precedence-design): absent, empty, and
 * whitespace-only values are unset at the gateway configuration boundary; the first
 * nonblank trimmed value of CO_WORKSPACE_MODEL then CO_WORKSPACE_HERMES_MODEL wins;
 * persisted runtime overrides still take higher precedence. Synthetic model identifiers
 * only — no provider calls, no credentials.
 */

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadConfig, loadTurnOverrides, persistTurnOverrides, resolveGatewayModel } from "../../services/co-workspace/src/config";

const CANONICAL = "synthetic/canonical-model";
const ALIAS = "synthetic/alias-model";
const OVERRIDE = "synthetic/persisted-override-model";

describe("gateway model precedence — configuration boundary", () => {
  test("canonical-only resolves the trimmed canonical value", () => {
    const cfg = loadConfig({ CO_WORKSPACE_MODEL: `  ${CANONICAL}  ` });
    expect(cfg.hermesModel).toBe(CANONICAL);
  });

  test("alias-only resolves the trimmed alias value", () => {
    const cfg = loadConfig({ CO_WORKSPACE_HERMES_MODEL: ` ${ALIAS} ` });
    expect(cfg.hermesModel).toBe(ALIAS);
  });

  test("Compose-shaped empty canonical falls through to the alias", () => {
    const cfg = loadConfig({ CO_WORKSPACE_MODEL: "", CO_WORKSPACE_HERMES_MODEL: ALIAS });
    expect(cfg.hermesModel).toBe(ALIAS);
  });

  test("whitespace-only canonical falls through to the alias", () => {
    expect(resolveGatewayModel({ CO_WORKSPACE_MODEL: " \t\n ", CO_WORKSPACE_HERMES_MODEL: ` ${ALIAS} ` })).toBe(ALIAS);
    expect(loadConfig({ CO_WORKSPACE_MODEL: "   ", CO_WORKSPACE_HERMES_MODEL: ALIAS }).hermesModel).toBe(ALIAS);
  });

  test("both set: canonical wins after trimming", () => {
    const cfg = loadConfig({ CO_WORKSPACE_MODEL: ` ${CANONICAL} `, CO_WORKSPACE_HERMES_MODEL: ` ${ALIAS} ` });
    expect(cfg.hermesModel).toBe(CANONICAL);
  });

  test("both missing or blank leaves the gateway model unset", () => {
    expect(loadConfig({}).hermesModel).toBeUndefined();
    expect(loadConfig({ CO_WORKSPACE_MODEL: "", CO_WORKSPACE_HERMES_MODEL: "" }).hermesModel).toBeUndefined();
    expect(loadConfig({ CO_WORKSPACE_MODEL: "   ", CO_WORKSPACE_HERMES_MODEL: " \t " }).hermesModel).toBeUndefined();
  });

  test("persisted runtime override takes precedence over both env values", () => {
    const dir = mkdtempSync(join(tmpdir(), "model-precedence-"));
    try {
      persistTurnOverrides(dir, { model: ` ${OVERRIDE} ` });
      const cfg = loadConfig({ CO_WORKSPACE_MODEL: CANONICAL, CO_WORKSPACE_HERMES_MODEL: ALIAS });
      expect(cfg.hermesModel).toBe(CANONICAL);
      const result = loadTurnOverrides(cfg, dir);
      expect(result?.applied).toContain("model");
      expect(cfg.hermesModel).toBe(OVERRIDE);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("gateway model precedence — rendered Compose environment", () => {
  const composeVersion = spawnSync("docker", ["compose", "version"], { encoding: "utf8" });
  const hasCompose = composeVersion.status === 0;
  test.skipIf(!hasCompose)("Compose-shaped rendered env (empty canonical + alias) resolves the alias", () => {
    const dockerDir = resolve(import.meta.dir, "..", "..", "services", "co-workspace", "docker");
    const proc = spawnSync(
      "docker",
      ["compose", "-f", "docker-compose.yml", "config", "--format", "json"],
      {
        cwd: dockerDir,
        encoding: "utf8",
        env: {
          ...process.env,
          HERMES_TAG: "v-synthetic-gate",
          CO_WORKSPACE_DATA_DIR_HOST: "/tmp/co-workspace-synthetic-data",
          CO_WORKSPACE_MODEL: "",
          CO_WORKSPACE_HERMES_MODEL: ` ${ALIAS} `,
        },
      },
    );
    expect(proc.status, proc.stderr).toBe(0);
    const rendered = JSON.parse(proc.stdout) as { services: Record<string, { environment?: Record<string, string | null> }> };
    const env = rendered.services["co-workspace"]?.environment ?? {};
    expect(env.CO_WORKSPACE_MODEL).toBe("");
    expect(env.CO_WORKSPACE_HERMES_MODEL?.trim()).toBe(ALIAS);
    expect(loadConfig({ CO_WORKSPACE_MODEL: env.CO_WORKSPACE_MODEL ?? undefined, CO_WORKSPACE_HERMES_MODEL: env.CO_WORKSPACE_HERMES_MODEL ?? undefined }).hermesModel).toBe(ALIAS);
  });
});
