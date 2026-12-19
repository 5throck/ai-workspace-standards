/**
 * Gateway boot validation unit suite (spec docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md
 * §5.2 / §7.7) — pure decision function only, no server spawn, no network listen, no fs
 * (the existence predicate is injected).
 *
 * Pins:
 *   - empty catalog + CO_WORKSPACE_ALLOW_EMPTY_CATALOG unset → ok:false with reasons
 *     naming the escape var, the workspaceDir searched, and the expected templates/co-* path;
 *   - escape honored ("true"/"1") for the empty catalog AND the missing scaffold engine;
 *   - non-empty catalog + engine present → ok;
 *   - missing scripts/new-project.ts → ok:false under the same escape var;
 *   - truthiness convention: "false"/"0"/""/undefined are NOT truthy.
 *
 * @version 1.0.0
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import {
  ALLOW_EMPTY_CATALOG_ENV,
  validateBootRequirements,
  type BootCheckInput,
} from "../../services/co-workspace/src/boot-check.ts";

const WS = "/abs/fake/workspace"; // fake config values — the function is pure
const EXISTS_ALL = () => true;

function base(overrides: Partial<BootCheckInput> = {}): BootCheckInput {
  return {
    variants: ["co-consult"],
    workspaceDir: WS,
    env: {},
    exists: EXISTS_ALL,
    ...overrides,
  };
}

describe("validateBootRequirements (pure, injected env/exists)", () => {
  test("non-empty catalog + scaffold engine present → ok, no warnings", () => {
    const res = validateBootRequirements(base());
    expect(res).toEqual({ ok: true, warnings: [] });
  });

  test("empty catalog + escape unset → refuse, reasons name env var, workspaceDir and templates/co-*", () => {
    const res = validateBootRequirements(base({ variants: [] }));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reasons.length).toBeGreaterThan(0);
    const joined = res.reasons.join("\n");
    expect(joined).toContain(ALLOW_EMPTY_CATALOG_ENV);
    expect(joined).toContain(WS);
    expect(joined).toContain("templates/co-*");
  });

  test("escape honored: empty catalog + CO_WORKSPACE_ALLOW_EMPTY_CATALOG=true → ok with a warning", () => {
    const res = validateBootRequirements(base({ variants: [], env: { [ALLOW_EMPTY_CATALOG_ENV]: "true" } }));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.warnings.join(" ")).toContain(ALLOW_EMPTY_CATALOG_ENV);
  });

  test('escape honored with "1"; "false"/"0"/"" are NOT truthy', () => {
    expect(validateBootRequirements(base({ variants: [], env: { [ALLOW_EMPTY_CATALOG_ENV]: "1" } })).ok).toBe(true);
    for (const v of ["false", "0", "", "yes", "TRUE"]) {
      // "TRUE" is deliberately rejected — the codebase convention is lowercase-exact.
      expect(validateBootRequirements(base({ variants: [], env: { [ALLOW_EMPTY_CATALOG_ENV]: v } })).ok).toBe(false);
    }
  });

  test("missing scripts/new-project.ts → refuse under the same escape var", () => {
    const res = validateBootRequirements(base({ exists: (p) => !p.includes("new-project.ts") }));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const joined = res.reasons.join("\n");
    expect(joined).toContain(join(WS, "scripts", "new-project.ts"));
    expect(joined).toContain(ALLOW_EMPTY_CATALOG_ENV);
  });

  test("missing scaffold engine + escape set → ok (headless boot allowed)", () => {
    const res = validateBootRequirements(
      base({ exists: () => false, env: { [ALLOW_EMPTY_CATALOG_ENV]: "true" } }),
    );
    expect(res.ok).toBe(true);
  });

  test("both problems present + no escape → both reasons reported", () => {
    const res = validateBootRequirements(base({ variants: [], exists: () => false }));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reasons.length).toBe(2);
    expect(res.reasons.join("\n")).toContain("EMPTY");
    expect(res.reasons.join("\n")).toContain("new-project.ts");
  });

  test("empty-catalog check only fires on a truly empty list, not a single-entry catalog", () => {
    expect(validateBootRequirements(base({ variants: ["co-consult"] })).ok).toBe(true);
    expect(validateBootRequirements(base({ variants: [] })).ok).toBe(false);
  });
});

describe("operator configuration hardening (design 2026-12-19 §6, stage 1)", () => {
  const check = (
    env: Record<string, string | undefined>,
    overrides: Partial<BootCheckInput> = {},
  ): ReturnType<typeof validateBootRequirements> =>
    validateBootRequirements({
      variants: ["co-consult"],
      workspaceDir: WS,
      env,
      exists: EXISTS_ALL,
      stat: () => null,
      uid: 1000,
      ...overrides,
    });
  const reasonsOf = (res: ReturnType<typeof validateBootRequirements>): string => {
    expect(res.ok).toBe(false);
    return res.ok ? "" : res.reasons.join("\n");
  };

  test("invalid CO_WORKSPACE_ISOLATION refuses naming the variable, not the value", () => {
    const msg = reasonsOf(check({ CO_WORKSPACE_ISOLATION: "vm-sentinel-mode" }));
    expect(msg).toContain("CO_WORKSPACE_ISOLATION");
    expect(msg).not.toContain("vm-sentinel-mode");
    expect(check({ CO_WORKSPACE_ISOLATION: "process" }).ok).toBe(true);
    expect(check({ CO_WORKSPACE_ISOLATION: "docker", CO_WORKSPACE_DATA_DIR_HOST: "/srv/data" }).ok).toBe(true);
  });

  test("CO_WORKSPACE_VARIABLES allows off/store/inject in stage 4; invalid values refuse without echoing", () => {
    for (const value of ["on", "OFF", "bogus-var-sentinel"]) {
      const msg = reasonsOf(check({ CO_WORKSPACE_VARIABLES: value }));
      expect(msg).toContain("CO_WORKSPACE_VARIABLES");
      expect(msg).not.toContain(value);
    }
    expect(check({}).ok).toBe(true);
    expect(check({ CO_WORKSPACE_VARIABLES: "off" }).ok).toBe(true);
    // store/inject both need a usable ring; without one they are refused naming the variables.
    for (const mode of ["store", "inject"]) {
      const msg = reasonsOf(check({ CO_WORKSPACE_VARIABLES: mode }));
      expect(msg).toContain("CO_WORKSPACE_VARIABLES");
      expect(msg).toContain("CO_WORKSPACE_VARS_KEYRING_FILE");
    }
  });

  test("docker isolation requires CO_WORKSPACE_DATA_DIR_HOST", () => {
    const msg = reasonsOf(check({ CO_WORKSPACE_ISOLATION: "docker" }));
    expect(msg).toContain("CO_WORKSPACE_DATA_DIR_HOST");
    const blank = reasonsOf(check({ CO_WORKSPACE_ISOLATION: "docker", CO_WORKSPACE_DATA_DIR_HOST: "   " }));
    expect(blank).toContain("CO_WORKSPACE_DATA_DIR_HOST");
  });

  test("volume mode requires docker isolation and CO_WORKSPACE_BROKER_TOKEN", () => {
    const wrongMode = reasonsOf(check({ CO_WORKSPACE_DATA_VOLUME: "vol-sentinel" }));
    expect(wrongMode).toContain("CO_WORKSPACE_DATA_VOLUME");
    expect(wrongMode).toContain("CO_WORKSPACE_ISOLATION");
    expect(wrongMode).toContain("CO_WORKSPACE_BROKER_TOKEN");
    expect(wrongMode).not.toContain("vol-sentinel");

    const noToken = reasonsOf(
      check({ CO_WORKSPACE_ISOLATION: "docker", CO_WORKSPACE_DATA_DIR_HOST: "/srv/data", CO_WORKSPACE_DATA_VOLUME: "vol" }),
    );
    expect(noToken).toContain("CO_WORKSPACE_BROKER_TOKEN");
    expect(noToken).not.toContain("vol-sentinel");

    expect(
      check({
        CO_WORKSPACE_ISOLATION: "docker",
        CO_WORKSPACE_DATA_DIR_HOST: "/srv/data",
        CO_WORKSPACE_DATA_VOLUME: "vol",
        CO_WORKSPACE_BROKER_TOKEN: "broker-token-sentinel",
      }).ok,
    ).toBe(true);
  });

  test("CO_WORKSPACE_LLM_BASE_URL must be a valid https URL; value not echoed", () => {
    for (const bad of ["http://sentinel.example.test", "not a url sentinel", "https://with space sentinel", "ftp://x"]) {
      const msg = reasonsOf(check({ CO_WORKSPACE_LLM_BASE_URL: bad }));
      expect(msg).toContain("CO_WORKSPACE_LLM_BASE_URL");
      expect(msg).not.toContain(bad);
    }
    expect(check({ CO_WORKSPACE_LLM_BASE_URL: "https://api.example.test/v1" }).ok).toBe(true);
  });

  test("CO_WORKSPACE_LLM_PROVIDER accepts any safe provider token; value not echoed on refusal", () => {
    for (const bad of ["bad provider", "bad/provider", "zen$", "-bad", "a".repeat(65)]) {
      const msg = reasonsOf(check({ CO_WORKSPACE_LLM_PROVIDER: bad }));
      expect(msg).toContain("CO_WORKSPACE_LLM_PROVIDER");
      expect(msg).not.toContain(bad);
      expect(msg).toContain("safe provider token");
    }
    expect(reasonsOf(check({ CO_WORKSPACE_LLM_PROVIDER: " " }))).toContain("CO_WORKSPACE_LLM_PROVIDER");
    expect(check({ CO_WORKSPACE_LLM_PROVIDER: "" }).ok).toBe(true);
    for (const good of [
      "openai",
      "anthropic",
      "gemini",
      "zai",
      "custom",
      "none",
      "OPENAI",
      " Anthropic ",
      "openrouter",
      "my-provider_1.2",
    ]) {
      expect(check({ CO_WORKSPACE_LLM_PROVIDER: good }).ok).toBe(true);
    }
  });

  test("provider key and attach pool entries cap at 4096 UTF-8 bytes; values not echoed", () => {
    const big = "k".repeat(4097);
    const keyMsg = reasonsOf(check({ CO_WORKSPACE_LLM_API_KEY: big }));
    expect(keyMsg).toContain("CO_WORKSPACE_LLM_API_KEY");
    expect(keyMsg).not.toContain(big);
    expect(check({ CO_WORKSPACE_LLM_API_KEY: "k".repeat(4096) }).ok).toBe(true);

    const attachMsg = reasonsOf(check({ CO_WORKSPACE_ATTACH_LLM_API_KEYS: `small-key, ${big}` }));
    expect(attachMsg).toContain("CO_WORKSPACE_ATTACH_LLM_API_KEYS");
    expect(attachMsg).not.toContain(big);
    expect(check({ CO_WORKSPACE_ATTACH_LLM_API_KEYS: "small-key, other-key" }).ok).toBe(true);
  });

  test("numeric caps reject non-integers, negatives and out-of-range values naming the variable only", () => {
    const caps: Array<[string, number]> = [
      ["CO_WORKSPACE_RUN_BUDGET_SECONDS", 1],
      ["CO_WORKSPACE_MAX_TURNS", 1],
      ["CO_WORKSPACE_SCAFFOLD_TIMEOUT_MS", 1],
      ["CO_WORKSPACE_TENANT_MAX_TURNS", 0],
      ["CO_WORKSPACE_TENANT_MAX_TOKENS", 0],
      ["CO_WORKSPACE_TENANT_MAX_PER_PRINCIPAL", 0],
      ["CO_WORKSPACE_PRINCIPAL_MAX_TOKENS", 0],
      ["CO_WORKSPACE_SESSION_TTL_HOURS", 1],
      ["CO_WORKSPACE_SESSION_IDLE_HOURS", 1],
      ["CO_WORKSPACE_CONTAINER_PIDS_LIMIT", 0],
      ["CO_WORKSPACE_ATTACH_HUB_MAX_SESSIONS", 0],
    ];
    for (const [name, min] of caps) {
      for (const bad of ["abc", "-1", "1.5", "NaN", "Infinity"]) {
        const msg = reasonsOf(check({ [name]: bad }));
        expect(msg).toContain(name);
        expect(msg).not.toContain(bad);
      }
      expect(check({ [name]: "0" }).ok).toBe(min === 0);
      expect(check({ [name]: "5" }).ok).toBe(true);
    }
  });

  test("file permissions and ownership: group/world bits or wrong uid refuse; missing skipped", () => {
    const keysFile = "/srv/secrets/keys-file-sentinel";
    const modeMsg = reasonsOf(
      check(
        { CO_WORKSPACE_API_KEYS_FILE: keysFile },
        { stat: (p) => (p === keysFile ? { mode: 0o644, uid: 1000 } : null) },
      ),
    );
    expect(modeMsg).toContain(keysFile);
    expect(modeMsg).toContain("CO_WORKSPACE_API_KEYS_FILE");
    expect(modeMsg).not.toContain("SECRET_FILE_CONTENT");

    const uidMsg = reasonsOf(
      check(
        { CO_WORKSPACE_API_KEYS_FILE: keysFile },
        { stat: (p) => (p === keysFile ? { mode: 0o600, uid: 0 } : null) },
      ),
    );
    expect(uidMsg).toContain(keysFile);
    expect(uidMsg).toContain("CO_WORKSPACE_API_KEYS_FILE");

    expect(
      check(
        { CO_WORKSPACE_API_KEYS_FILE: keysFile },
        { stat: (p) => (p === keysFile ? { mode: 0o600, uid: 1000 } : null) },
      ).ok,
    ).toBe(true);
    expect(check({ CO_WORKSPACE_API_KEYS_FILE: keysFile }, { stat: () => null }).ok).toBe(true);

    const ring = "/run/secrets/co_workspace_keyring";
    const ringMsg = reasonsOf(
      check(
        { CO_WORKSPACE_VARS_KEYRING_FILE: ring },
        { dataDir: "/srv/data", stat: (p) => (p === ring ? { mode: 0o640, uid: 1000 } : null) },
      ),
    );
    expect(ringMsg).toContain(ring);
    expect(ringMsg).toContain("CO_WORKSPACE_VARS_KEYRING_FILE");
    expect(
      check(
        { CO_WORKSPACE_VARS_KEYRING_FILE: ring },
        { dataDir: "/srv/data", stat: (p) => (p === ring ? { mode: 0o600, uid: 1000 } : null) },
      ).ok,
    ).toBe(true);

    const dataDir = "/srv/data";
    const turnConfig = join(dataDir, "turn-config.json");
    const tcMsg = reasonsOf(
      check({}, { dataDir, stat: (p) => (p === turnConfig ? { mode: 0o644, uid: 1000 } : null) }),
    );
    expect(tcMsg).toContain(turnConfig);
    expect(tcMsg).toContain("turn-config.json");
    expect(
      check({}, { dataDir, stat: (p) => (p === turnConfig ? { mode: 0o600, uid: 1000 } : null) }).ok,
    ).toBe(true);
    expect(check({}, { dataDir, stat: () => null }).ok).toBe(true);
  });

  test("ring path equal to or under the data dir refuses, naming variable and path", () => {
    const dataDir = "/srv/data";
    for (const ring of [`${dataDir}/keyring`, dataDir, `${dataDir}/nested/keyring`]) {
      const msg = reasonsOf(
        check({ CO_WORKSPACE_VARS_KEYRING_FILE: ring }, { dataDir, stat: () => null }),
      );
      expect(msg).toContain("CO_WORKSPACE_VARS_KEYRING_FILE");
      expect(msg).toContain(ring);
    }
    expect(
      check(
        { CO_WORKSPACE_VARS_KEYRING_FILE: "/run/secrets/co_workspace_keyring" },
        { dataDir, stat: () => null },
      ).ok,
    ).toBe(true);
  });
});
