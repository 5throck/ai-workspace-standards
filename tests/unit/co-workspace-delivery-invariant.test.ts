/**
 * Delivery invariant tests (design 2026-12-19 co-workspace environment variables §3 item 4-5,
 * §10 stage 1):
 *  - no argv carries a credential value for any runtime or isolation mode (process, docker,
 *    attach docker, volume docker);
 *  - every process-mode runtime child env is built through allowlistedEnv (per runtime);
 *  - docker CLI env and attach docker env never inherit ambient gateway/provider secrets;
 *  - every runtime's spawn call uses its exported env/argv builder.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  hermesEnv,
  hermesSpawnArgv,
  allowlistedEnv,
  dockerCliEnv,
  type HermesSpawnOptions,
} from "../../services/co-workspace/src/hermes";
import {
  claudeArgs,
  claudeContainerArgv,
  claudeProcessEnv,
  type ClaudeSpawnOptions,
} from "../../services/co-workspace/src/claude";
import {
  codexArgs,
  codexContainerArgv,
  codexProcessEnv,
  type CodexSpawnOptions,
} from "../../services/co-workspace/src/codex";
import { agyArgs, agyProcessEnv, type AntigravitySpawnOptions } from "../../services/co-workspace/src/antigravity";
import { attachDockerEnv } from "../../services/co-workspace/src/attach";

const CRED = "sk-credential-sentinel-0123456789";
const GATEWAY_CRED = "sk-gateway-sentinel-9876543210";
const SRC = join(import.meta.dir, "../../services/co-workspace/src");

const baseEnv: Record<string, string | undefined> = {
  PATH: "/usr/local/bin:/usr/bin",
  HOME: "/home/gw",
  CO_WORKSPACE_LLM_API_KEY: GATEWAY_CRED,
  CO_WORKSPACE_LLM_BASE_URL: "https://api.example.test/v1",
  CO_WORKSPACE_API_KEYS: GATEWAY_CRED,
  CO_WORKSPACE_BROKER_TOKEN: GATEWAY_CRED,
  CO_WORKSPACE_DATA_DIR_HOST: "/srv/data",
  CO_WORKSPACE_VARIABLES: "off",
  GOOGLE_CLIENT_ID: "google-client-id",
  GOOGLE_CLIENT_SECRET: GATEWAY_CRED,
  GOOGLE_REDIRECT_URI: "https://example.test/callback",
  OPENAI_API_KEY: "openai-allowlisted-value",
  ANTHROPIC_API_KEY: "anthropic-allowlisted-value",
  GOOGLE_API_KEY: "google-allowlisted-value",
  HERMES_HOME: "/ambient/hermes",
  DOCKER_HOST: "tcp://docker-broker:2375",
};

const containerBase = {
  image: "co-workspace-runtime:latest",
  name: "co-workspace-turn-gw-abc-12345678",
  tenantId: "gw-abc",
  instance: "default",
  hostProjectDir: "/srv/data/storage/p/n/project",
  hostRuntimeHome: "/srv/data/storage/p/n/claude-home",
  hostHermesHome: "/srv/data/storage/p/n/hermes-home",
};

function hermesBase(extra: Partial<HermesSpawnOptions> = {}): HermesSpawnOptions {
  return {
    hermesBin: "hermes",
    projectDir: "/srv/data/storage/p/n/project",
    hermesHome: "/srv/data/storage/p/n/hermes-home",
    message: "hello",
    sessionName: "gw-abc",
    runBudgetSeconds: 300,
    maxTurns: 100,
    providerKeyEnv: { name: "OPENAI_API_KEY", value: CRED },
    ...extra,
  };
}

function claudeBase(extra: Partial<ClaudeSpawnOptions> = {}): ClaudeSpawnOptions {
  return {
    claudeBin: "claude",
    projectDir: "/srv/data/storage/p/n/project",
    message: "hello",
    providerKeyEnv: { name: "ANTHROPIC_API_KEY", value: CRED },
    ...extra,
  };
}

function codexBase(extra: Partial<CodexSpawnOptions> = {}): CodexSpawnOptions {
  return {
    codexBin: "codex",
    projectDir: "/srv/data/storage/p/n/project",
    message: "hello",
    providerKeyEnv: { name: "OPENAI_API_KEY", value: CRED },
    ...extra,
  };
}

function agyBase(extra: Partial<AntigravitySpawnOptions> = {}): AntigravitySpawnOptions {
  return {
    agyBin: "agy",
    projectDir: "/srv/data/storage/p/n/project",
    message: "hello",
    printTimeoutSeconds: 300,
    ...extra,
  };
}

function assertNoCredential(argv: string[]): void {
  expect(argv.join("\u0000")).not.toContain(CRED);
  for (const arg of argv) expect(arg).not.toContain(CRED);
}

function assertNoGatewaySecrets(env: Record<string, string | undefined>): void {
  for (const key of [
    "CO_WORKSPACE_LLM_API_KEY",
    "CO_WORKSPACE_LLM_BASE_URL",
    "CO_WORKSPACE_API_KEYS",
    "CO_WORKSPACE_BROKER_TOKEN",
    "CO_WORKSPACE_DATA_DIR_HOST",
    "CO_WORKSPACE_VARIABLES",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_REDIRECT_URI",
  ]) {
    expect(env[key]).toBeUndefined();
  }
  expect(JSON.stringify(env)).not.toContain(GATEWAY_CRED);
}

describe("process-mode child env built by allowlistedEnv (per runtime)", () => {
  test("hermesEnv / allowlistedEnv", () => {
    const o = hermesBase({ providerKeyEnv: { name: "ZAI_API_KEY", value: CRED } });
    const env = hermesEnv(o, baseEnv);
    assertNoGatewaySecrets(env);
    expect(env.PATH).toBe("/usr/local/bin:/usr/bin");
    expect(env.HOME).toBe("/home/gw");
    expect(env.HERMES_HOME).toBe(o.hermesHome);
    expect(env.OPENAI_API_KEY).toBe("openai-allowlisted-value");
    expect(env.ANTHROPIC_API_KEY).toBe("anthropic-allowlisted-value");
    expect(env.GOOGLE_API_KEY).toBe("google-allowlisted-value");
    expect(env.ZAI_API_KEY).toBe(CRED);
    expect(env.DOCKER_HOST).toBeUndefined();
    // Direct allowlist behaviour pin.
    expect(allowlistedEnv(baseEnv).CO_WORKSPACE_API_KEYS).toBeUndefined();
  });

  test("claudeProcessEnv filters the ambient base and an explicit o.env", () => {
    const o = claudeBase();
    const env = claudeProcessEnv(o, baseEnv);
    assertNoGatewaySecrets(env);
    expect(env.PATH).toBe("/usr/local/bin:/usr/bin");
    expect(env.HOME).toBe("/home/gw");
    expect(env.ANTHROPIC_API_KEY).toBe("anthropic-allowlisted-value");
    expect(env.OPENAI_API_KEY).toBe("openai-allowlisted-value");
    expect(env.GOOGLE_API_KEY).toBe("google-allowlisted-value");
    // Explicit o.env (chat.ts cliEnv merge) still passes through allowlistedEnv.
    const cliEnv = { ...baseEnv, ANTHROPIC_API_KEY: CRED };
    const filtered = claudeProcessEnv(claudeBase({ env: cliEnv }), { PATH: "/other" });
    assertNoGatewaySecrets(filtered);
    expect(filtered.ANTHROPIC_API_KEY).toBe(CRED);
    expect(filtered.PATH).toBe("/usr/local/bin:/usr/bin");
  });

  test("codexProcessEnv filters base and o.env", () => {
    const env = codexProcessEnv(codexBase(), baseEnv);
    assertNoGatewaySecrets(env);
    expect(env.PATH).toBe("/usr/local/bin:/usr/bin");
    expect(env.HOME).toBe("/home/gw");
    expect(env.OPENAI_API_KEY).toBe("openai-allowlisted-value");
    expect(env.ANTHROPIC_API_KEY).toBe("anthropic-allowlisted-value");
    const explicit = codexProcessEnv(codexBase({ env: baseEnv }), { PATH: "/other" });
    assertNoGatewaySecrets(explicit);
    expect(explicit.OPENAI_API_KEY).toBe("openai-allowlisted-value");
  });

  test("agyProcessEnv filters base and o.env", () => {
    const env = agyProcessEnv(agyBase(), baseEnv);
    assertNoGatewaySecrets(env);
    expect(env.PATH).toBe("/usr/local/bin:/usr/bin");
    expect(env.HOME).toBe("/home/gw");
    expect(env.GOOGLE_API_KEY).toBe("google-allowlisted-value");
    expect(env.OPENAI_API_KEY).toBe("openai-allowlisted-value");
    expect(env.DOCKER_HOST).toBeUndefined();
    const explicit = agyProcessEnv(agyBase({ env: baseEnv }), { PATH: "/other" });
    assertNoGatewaySecrets(explicit);
    expect(explicit.GOOGLE_API_KEY).toBe("google-allowlisted-value");
  });

  test("dockerCliEnv keeps allowlist + DOCKER_* + explicit provider key only", () => {
    const env = dockerCliEnv({ name: "OPENAI_API_KEY", value: CRED }, baseEnv);
    assertNoGatewaySecrets(env);
    expect(env.PATH).toBe("/usr/local/bin:/usr/bin");
    expect(env.HOME).toBe("/home/gw");
    expect(env.DOCKER_HOST).toBe("tcp://docker-broker:2375");
    expect(env.OPENAI_API_KEY).toBe(CRED);
  });

  test("storeEnv merges after ambient/provider for every runtime env builder and appears only as bare -e in argv", () => {
    const storeEnv = { APP_SETTING: "store-value-1", API_ENDPOINT: "https://store.example.test" };
    const h = hermesEnv(hermesBase({ storeEnv }), baseEnv);
    expect(h.APP_SETTING).toBe("store-value-1");
    expect(h.PATH).toBe("/usr/local/bin:/usr/bin");
    const c = claudeProcessEnv(claudeBase({ storeEnv }), baseEnv);
    expect(c.APP_SETTING).toBe("store-value-1");
    const x = codexProcessEnv(codexBase({ storeEnv }), baseEnv);
    expect(x.APP_SETTING).toBe("store-value-1");
    const a = agyProcessEnv(agyBase({ storeEnv }), baseEnv);
    expect(a.APP_SETTING).toBe("store-value-1");
    const d = dockerCliEnv({ name: "OPENAI_API_KEY", value: CRED }, baseEnv, storeEnv);
    expect(d.APP_SETTING).toBe("store-value-1");
    expect(d.DOCKER_HOST).toBe("tcp://docker-broker:2375");
    expect(d.OPENAI_API_KEY).toBe(CRED);
    const att = attachDockerEnv({ name: "OPENAI_API_KEY", value: CRED }, baseEnv, storeEnv);
    expect(att.APP_SETTING).toBe("store-value-1");
    expect(att.ANTHROPIC_API_KEY).toBeUndefined();
    expect(Object.keys(att).sort()).toEqual(["API_ENDPOINT", "APP_SETTING", "DOCKER_HOST", "HOME", "OPENAI_API_KEY", "PATH"]);

    const hat = hermesSpawnArgv(hermesBase({ container: { ...containerBase }, storeEnv }));
    expect(hat.some((v, i) => v === "-e" && hat[i + 1] === "APP_SETTING")).toBe(true);
    expect(hat.join("\u0000")).not.toContain("store-value-1");
    expect(hat.join("\u0000")).not.toContain("API_ENDPOINT=https");
    const cat = claudeContainerArgv(claudeBase({ container: { ...containerBase }, storeEnv }));
    expect(cat.some((v, i) => v === "-e" && cat[i + 1] === "APP_SETTING")).toBe(true);
    expect(cat.join("\u0000")).not.toContain("store-value-1");
    const xat = codexContainerArgv(codexBase({ container: { ...containerBase }, storeEnv }));
    expect(xat.some((v, i) => v === "-e" && xat[i + 1] === "APP_SETTING")).toBe(true);
    expect(xat.join("\u0000")).not.toContain("store-value-1");
  });

  test("attachDockerEnv has zero ambient inheritance (ATTACH_ENV_EXACT + DOCKER_* + provider key)", () => {
    const ambient = { ...baseEnv, ANTHROPIC_API_KEY: "ambient-key-should-not-pass" };
    const env = attachDockerEnv({ name: "OPENAI_API_KEY", value: CRED }, ambient);
    expect(Object.keys(env).sort()).toEqual(["DOCKER_HOST", "HOME", "OPENAI_API_KEY", "PATH"]);
    expect(env.PATH).toBe("/usr/local/bin:/usr/bin");
    expect(env.HOME).toBe("/home/gw");
    expect(env.DOCKER_HOST).toBe("tcp://docker-broker:2375");
    expect(env.OPENAI_API_KEY).toBe(CRED);
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    assertNoGatewaySecrets(env);
  });
});

describe("no argv carries a credential value (every runtime and isolation mode)", () => {
  test("hermes process argv", () => {
    const argv = hermesSpawnArgv(hermesBase({ env: baseEnv }));
    assertNoCredential(argv);
    expect(argv[0]).toBe("hermes");
  });

  test("hermes docker argv (bind, ordinary) passes provider key as bare -e NAME and disables core dumps", () => {
    const argv = hermesSpawnArgv(hermesBase({ env: baseEnv, container: { ...containerBase } }));
    assertNoCredential(argv);
    expect(argv.some((a, i) => a === "-e" && argv[i + 1] === "OPENAI_API_KEY")).toBe(true);
    expect(argv).not.toContain(`OPENAI_API_KEY=${CRED}`);
    expect(argv.some((a, i) => a === "--ulimit" && argv[i + 1] === "core=0")).toBe(true);
  });

  test("hermes docker argv (volume mode) has no credential value", () => {
    const argv = hermesSpawnArgv(
      hermesBase({
        env: baseEnv,
        container: { ...containerBase, dataVolume: "cow-data", subpathBase: "storage/p/n" },
      }),
    );
    assertNoCredential(argv);
    expect(argv.some((a, i) => a === "-e" && argv[i + 1] === "OPENAI_API_KEY")).toBe(true);
    expect(argv).not.toContain(`OPENAI_API_KEY=${CRED}`);
  });

  test("hermes docker argv (attach mode) has no credential value", () => {
    const argv = hermesSpawnArgv(
      hermesBase({
        env: baseEnv,
        container: {
          ...containerBase,
          extraBinds: ["/ws/Projects/co-design/tickets:/work/ticket-queue:rw"],
        },
      }),
    );
    assertNoCredential(argv);
    expect(argv.some((a, i) => a === "-e" && argv[i + 1] === "OPENAI_API_KEY")).toBe(true);
    expect(argv).not.toContain(`OPENAI_API_KEY=${CRED}`);
  });

  test("claude process argv and docker container argv", () => {
    const processArgv = claudeArgs(claudeBase({ extraArgs: ["--model", "claude-sonnet-4"] }));
    assertNoCredential(processArgv);
    // Process-mode argv does not receive env/provider value.
    expect(processArgv).not.toContain("ANTHROPIC_API_KEY");

    const containerArgv = claudeContainerArgv(
      claudeBase({
        container: { ...containerBase },
        extraEnvPairs: ["ANTHROPIC_BASE_URL=https://proxy.example.test"],
      }),
    );
    assertNoCredential(containerArgv);
    expect(containerArgv.some((a, i) => a === "-e" && containerArgv[i + 1] === "ANTHROPIC_API_KEY")).toBe(true);
    expect(containerArgv).toContain("ANTHROPIC_BASE_URL=https://proxy.example.test");
    expect(containerArgv.join(" ")).not.toContain(`ANTHROPIC_API_KEY=${CRED}`);
  });

  test("codex process argv and docker container argv", () => {
    const processArgv = codexArgs(codexBase());
    assertNoCredential(processArgv);
    expect(processArgv).not.toContain("OPENAI_API_KEY");

    const containerArgv = codexContainerArgv(codexBase({ container: { ...containerBase } }));
    assertNoCredential(containerArgv);
    expect(containerArgv.some((a, i) => a === "-e" && containerArgv[i + 1] === "OPENAI_API_KEY")).toBe(true);
    expect(containerArgv.join(" ")).not.toContain(`OPENAI_API_KEY=${CRED}`);
  });

  test("antigravity process argv (no docker route)", () => {
    const argv = agyArgs(agyBase({ env: baseEnv }));
    assertNoCredential(argv);
    expect(argv[0]).toBe("agy");
  });
});

describe("runtime spawn call sites use the exported env/argv builders", () => {
  test("claude.ts", () => {
    const src = readFileSync(join(SRC, "claude.ts"), "utf8");
    expect(src).toContain("allowlistedEnv(o.env ?? base)");
    expect(src).toContain("claudeProcessEnv(o)");
    expect(src).toContain("claudeContainerArgv(o)");
    expect(src).toMatch(/Bun\.spawn\(argv,\s*\{/);
  });

  test("codex.ts", () => {
    const src = readFileSync(join(SRC, "codex.ts"), "utf8");
    expect(src).toContain("allowlistedEnv(o.env ?? base)");
    expect(src).toContain("codexProcessEnv(o)");
    expect(src).toContain("codexContainerArgv(o)");
    expect(src).toMatch(/Bun\.spawn\(argv,\s*\{/);
  });

  test("antigravity.ts", () => {
    const src = readFileSync(join(SRC, "antigravity.ts"), "utf8");
    expect(src).toContain("allowlistedEnv(o.env ?? base)");
    expect(src).toContain("agyProcessEnv(o)");
  });

  test("hermes.ts uses hermesEnv/dockerCliEnv and turnSpawnArgv", () => {
    const src = readFileSync(join(SRC, "hermes.ts"), "utf8");
    expect(src).toContain("hermesEnv(o, o.env ?? process.env)");
    expect(src).toContain("dockerCliEnv(o.providerKeyEnv, o.env ?? process.env, o.storeEnv)");
    expect(src).toContain('"--ulimit"');
    expect(src).toContain('"core=0"');
  });
});
