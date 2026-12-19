/** Core variable layer (design 2026-12-19 co-workspace environment variables, stage 3):
 * shared name rules/parity, classification, crypto, keyring, .env parser/export, boot checks. */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ENV_NAME_FORMAT_RE,
  RESERVED_ENV_EXACT,
  RESERVED_ENV_PREFIXES,
  isAllowedEnvName,
  isReservedEnvName,
  validateEnvName,
} from "../../services/co-workspace/src/env-names";
import { classifyVariable } from "../../services/co-workspace/src/variable-classify";
import {
  DEK_AD_LABEL,
  HISTORY_AD_LABEL,
  KCV_INFO,
  VALUE_AD_LABEL,
  WRAP_INFO,
  VariableCryptoError,
  computeKcv,
  decryptHistoryValue,
  decryptValue,
  deriveSubkeys,
  encryptHistoryValue,
  encryptValue,
  encodeAssociatedData,
  historyAssociatedData,
  kcvMatches,
  valueAssociatedData,
  valueSizeBucket,
} from "../../services/co-workspace/src/variable-crypto";
import {
  DEFAULT_KEYRING_FILE,
  parseKeyring,
  resolveKeyringText,
} from "../../services/co-workspace/src/variable-ring";
import { formatEnvExport, parseEnvFile } from "../../services/co-workspace/src/variable-import";
import { validateBootRequirements } from "../../services/co-workspace/src/boot-check";
import { loadConfig } from "../../services/co-workspace/src/config";
import {
  isAllowedBrokerStoreEnvName,
  validateBrokerVariableEnvName,
} from "../../services/co-workspace/src/docker-broker-policy";

const KEY1 = Buffer.alloc(32, 0x11);
const KEY2 = Buffer.alloc(32, 0x22);
const INSTALL = Buffer.alloc(16, 0x33);
const INSTALL2 = Buffer.alloc(16, 0x44);

function ringText(opts: {
  install?: Buffer;
  keys?: Array<[number, Buffer]>;
  active?: number;
  order?: Array<"install" | "active" | number>;
} = {}): string {
  const install = opts.install ?? INSTALL;
  const keys = opts.keys ?? [[1, KEY1]];
  const active = opts.active ?? keys[0]![0];
  const order = opts.order ?? [...(keys.map(([v]) => v) as Array<number>), "install", "active"];
  const line = (item: "install" | "active" | number): string =>
    item === "install"
      ? `install=${install.toString("base64")}`
      : item === "active"
        ? `active=${active}`
        : `${item}:${keys.find(([v]) => v === item)![1].toString("base64")}`;
  return order.map(line).join("\n") + "\n";
}

const baseValueCtx = {
  kek: KEY1,
  installId: INSTALL,
  id: "row-1",
  scope: "team",
  scopeId: "gw-team",
  name: "FOO",
  kind: "plain" as const,
  version: 1,
  kekVersion: 1,
};

describe("env-names shared rules and parity", () => {
  test("format regex pins length/charset boundaries", () => {
    expect(ENV_NAME_FORMAT_RE.source).toBe("^[A-Z_][A-Z0-9_]{0,63}$");
    for (const good of ["A", "_", "A_B", "API_URL", "A" + "B".repeat(63), "_9"]) {
      expect(validateEnvName(good)).toEqual({ ok: true });
    }
    for (const bad of ["", "a", "lower", "1ABC", "A-B", "A B", "Ä", "A" + "B".repeat(64)]) {
      expect(validateEnvName(bad)).toEqual({ ok: false, reason: "format" });
    }
  });

  test("reserved managed prefixes, ambient exacts, loader/shell/network names refuse", () => {
    const reserved = [
      "CO_WORKSPACE_X",
      "GOOGLE_CLIENT_SECRET",
      "DOCKER_HOST",
      "HERMES_HOME",
      "ANTHROPIC_API_KEY",
      "OPENAI_API_KEY",
      "GEMINI_API_KEY",
      "ZAI_API_KEY",
      "CLAUDE_CONFIG_DIR",
      "CODEX_HOME",
      "XDG_CONFIG_HOME",
      "PATH",
      "HOME",
      "USER",
      "SHELL",
      "TERM",
      "LANG",
      "TZ",
      "TMPDIR",
      "HTTPS_PROXY",
      "HTTP_PROXY",
      "NO_PROXY",
      "ALL_PROXY",
      "LC_ALL",
      "LC_CTYPE",
      "TMP",
      "TEMP",
      "LD_PRELOAD",
      "DYLD_INSERT_LIBRARIES",
      "GCONV_PATH",
      "LOCPATH",
      "NLSPATH",
      "MALLOC_CHECK_",
      "NODE_OPTIONS",
      "NODE_PATH",
      "NODE_EXTRA_CA_CERTS",
      "NODE_TLS_REJECT_UNAUTHORIZED",
      "BUN_INSTALL",
      "NPM_CONFIG_REGISTRY",
      "YARN_RC_FILENAME",
      "PNPM_HOME",
      "PYTHONPATH",
      "PYTHONHOME",
      "PYTHONSTARTUP",
      "PYTHONUSERBASE",
      "PYTHONINSPECT",
      "PYTHONWARNINGS",
      "PIP_INDEX_URL",
      "UV_CACHE_DIR",
      "PERL5LIB",
      "PERL5OPT",
      "RUBYOPT",
      "RUBYLIB",
      "JAVA_TOOL_OPTIONS",
      "_JAVA_OPTIONS",
      "JDK_JAVA_OPTIONS",
      "CLASSPATH",
      "GOPROXY",
      "GOFLAGS",
      "CARGO_HOME",
      "BASH_ENV",
      "ENV",
      "SHELLOPTS",
      "BASHOPTS",
      "PS4",
      "PROMPT_COMMAND",
      "IFS",
      "ZDOTDIR",
      "INPUTRC",
      "TERMINFO",
      "EDITOR",
      "VISUAL",
      "PAGER",
      "LESSOPEN",
      "GIT_SSH_COMMAND",
      "CURL_HOME",
      "WGETRC",
      "SSH_AUTH_SOCK",
      "GNUPGHOME",
      "HOSTALIASES",
      "RES_OPTIONS",
      "LOCALDOMAIN",
      "SSL_CERT_FILE",
      "SSL_CERT_DIR",
      "REQUESTS_CA_BUNDLE",
      "CURL_CA_BUNDLE",
    ];
    for (const name of reserved) {
      expect(validateEnvName(name)).toEqual({ ok: false, reason: "reserved" });
      expect(isReservedEnvName(name)).toBe(true);
    }
    for (const good of ["API_BASE_URL", "FEATURE_FLAG", "SMTP_FROM", "CUSTOM_VAR"]) {
      expect(validateEnvName(good)).toEqual({ ok: true });
      expect(isReservedEnvName(good)).toBe(false);
    }
    expect(RESERVED_ENV_EXACT.size).toBeGreaterThan(50);
    expect(RESERVED_ENV_PREFIXES).toContain("XDG_");
  });

  test("write path, injection predicate and broker predicate agree on every sample", () => {
    const samples = [
      "FOO",
      "bad-name",
      "lower",
      "PATH",
      "LD_PRELOAD",
      "CO_WORKSPACE_X",
      "OPENAI_API_KEY",
      "DOCKER_HOST",
      "MY_KEY",
      "",
      "A" + "B".repeat(64),
    ];
    for (const name of samples) {
      const write = validateEnvName(name);
      const inject = isAllowedEnvName(name);
      const broker = validateBrokerVariableEnvName(name);
      expect(broker).toEqual(write);
      expect(isAllowedBrokerStoreEnvName(name)).toBe(write.ok);
      expect(inject).toBe(write.ok);
    }
  });
});

describe("variable classification", () => {
  test("name secret tokens (case-insensitive) with matched rule", () => {
    const cases: Array<[string, string]> = [
      ["API_KEY", "KEY"],
      ["MY_SECRET", "SECRET"],
      ["GITHUB_TOKEN", "TOKEN"],
      ["DB_PASSWORD", "PASSWORD"],
      ["DB_PASSWD", "PASSWD"],
      ["CREDENTIAL_X", "CREDENTIAL"],
      ["PRIVATE_ID", "PRIVATE"],
      ["AUTH_URL", "AUTH"],
      ["TLS_CERT", "CERT"],
      ["DB_DSN", "DSN"],
      ["SESSION_ID", "SESSION"],
      ["COOKIE_JAR", "COOKIE"],
    ];
    for (const [name, token] of cases) {
      const res = classifyVariable(name, "plain-value");
      expect(res.kind).toBe("secret");
      expect(res.rule).toBe(`name contains ${token}`);
    }
    expect(classifyVariable("api_key", "x").kind).toBe("secret");
  });

  test("value shapes: PEM block and URL with userinfo; ordinary values plain", () => {
    const pem = "-----BEGIN RSA PRIVATE KEY-----\nMIIE...\n-----END RSA PRIVATE KEY-----\n";
    expect(classifyVariable("FOO", pem)).toEqual({ kind: "secret", rule: "value is a PEM block" });
    expect(classifyVariable("FOO", "https://user:pass@example.test/path")).toEqual({
      kind: "secret",
      rule: "value is a URL with userinfo",
    });
    expect(classifyVariable("FOO", "postgres://alice:pw@db.local:5432/app").kind).toBe("secret");
    for (const plain of ["hello", "https://example.test/path", "user:pass@example.test", "KEYLESS_VALUE", ""]) {
      expect(classifyVariable("FOO", plain)).toEqual({ kind: "plain" });
    }
  });
});

describe("variable envelope crypto", () => {
  test("subkey info strings and AD encoding are length-prefixed", () => {
    expect(WRAP_INFO).toBe("co-workspace/variables/wrap/v1");
    expect(KCV_INFO).toBe("co-workspace/variables/kcv/v1");
    expect(VALUE_AD_LABEL).toBe("co-workspace/variables/value/v1");
    expect(DEK_AD_LABEL).toBe("co-workspace/variables/dek/v1");
    expect(HISTORY_AD_LABEL).toBe("co-workspace/variables/history/v1");
    const sub = deriveSubkeys(KEY1, INSTALL);
    expect(sub.wrapKey.length).toBe(32);
    expect(sub.kcvKey.length).toBe(32);
    expect(sub.wrapKey.equals(sub.kcvKey)).toBe(false);
    const ad = encodeAssociatedData("label", ["ab", "c"]);
    expect(ad.subarray(0, 5).toString()).toBe("label");
    expect(ad.readUInt32BE(5)).toBe(2);
    expect(ad.subarray(9, 11).toString()).toBe("ab");
    expect(ad.readUInt32BE(11)).toBe(1);
    expect(ad.subarray(15).toString()).toBe("c");
    // Field boundaries cannot shift between different splits.
    expect(valueAssociatedData({ ...baseValueCtx, name: "A", scopeId: "BC" }).equals(
      valueAssociatedData({ ...baseValueCtx, name: "AB", scopeId: "C" }),
    )).toBe(false);
  });

  test("round-trip value/history; fresh nonces/DEKs per write", () => {
    const enc = encryptValue(baseValueCtx, "hello world");
    expect(enc.ciphertext.length).toBe(Buffer.byteLength("hello world") + 16);
    expect(enc.wrappedDek.length).toBe(32 + 16);
    expect(enc.nonce.length).toBe(12);
    expect(enc.wrapNonce.length).toBe(12);
    expect(decryptValue({ ...baseValueCtx, ...enc })).toBe("hello world");
    const enc2 = encryptValue(baseValueCtx, "hello world");
    expect(enc2.nonce.equals(enc.nonce)).toBe(false);
    expect(enc2.ciphertext.equals(enc.ciphertext)).toBe(false);
    expect(enc2.wrappedDek.equals(enc.wrappedDek)).toBe(false);

    const histCtx = { kek: KEY1, installId: INSTALL, id: "row-1", version: 1, kekVersion: 1 };
    const hist = encryptHistoryValue(histCtx, "old plain");
    expect(decryptHistoryValue({ ...histCtx, ...hist })).toBe("old plain");
    expect(hist.ciphertext.equals(enc.ciphertext)).toBe(false);
    expect(
      historyAssociatedData({ installId: INSTALL, id: "row-1", version: 1 }).equals(
        historyAssociatedData({ installId: INSTALL, id: "row-1", version: 2 }),
      ),
    ).toBe(false);
  });

  test("tampering any bound field fails authentication", () => {
    const enc = encryptValue(baseValueCtx, "sensitive-value");
    const mutations: Array<Partial<typeof baseValueCtx>> = [
      { installId: INSTALL2 },
      { id: "row-2" },
      { scope: "platform" },
      { scopeId: "gw-other" },
      { name: "BAR" },
      { kind: "secret" },
      { version: 2 },
      { kekVersion: 2, kek: KEY1 },
      { kek: KEY2 },
    ];
    for (const mutate of mutations) {
      let err: unknown;
      try {
        decryptValue({ ...baseValueCtx, ...enc, ...mutate });
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(VariableCryptoError);
      expect((err as VariableCryptoError).reason).toBe("auth_failed");
    }
    // Ciphertext / nonce / wrapped DEK / wrap nonce bit flips.
    for (const field of ["ciphertext", "nonce", "wrappedDek", "wrapNonce"] as const) {
      const copy = Buffer.from(enc[field]);
      copy[0] = copy[0]! ^ 0x01;
      let err: unknown;
      try {
        decryptValue({ ...baseValueCtx, ...enc, [field]: copy });
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(VariableCryptoError);
    }
  });

  test("swapping wrapped_dek/wrap_nonce between rows fails; cross data dir copy fails", () => {
    const rowA = { ...baseValueCtx, id: "row-a", name: "A", version: 1 };
    const rowB = { ...baseValueCtx, id: "row-b", name: "B", version: 1 };
    const a = encryptValue(rowA, "value-a");
    const b = encryptValue(rowB, "value-b");
    expect(() =>
      decryptValue({ ...rowA, ...a, wrappedDek: b.wrappedDek, wrapNonce: b.wrapNonce }),
    ).toThrow(VariableCryptoError);
    expect(() => decryptValue({ ...rowA, ...a, wrappedDek: b.wrappedDek })).toThrow(VariableCryptoError);
    // Different installation with same row fields and same KEK binding fails.
    const otherInstall = { ...rowA, installId: INSTALL2 };
    const aOther = encryptValue(otherInstall, "value-a");
    expect(() => decryptValue({ ...rowA, ...aOther })).toThrow(VariableCryptoError);
  });

  test("history ciphertext cannot be used as a live value, live as history, or moved slots", () => {
    const value = encryptValue(baseValueCtx, "live");
    const histCtx = { kek: KEY1, installId: INSTALL, id: baseValueCtx.id, version: 1, kekVersion: 1 };
    const hist = encryptHistoryValue(histCtx, "live");
    expect(() => decryptValue({ ...baseValueCtx, ...hist })).toThrow(VariableCryptoError);
    expect(() => decryptHistoryValue({ ...histCtx, ...value })).toThrow(VariableCryptoError);
    const histV2 = encryptHistoryValue({ ...histCtx, version: 2 }, "other");
    expect(() => decryptHistoryValue({ ...histCtx, ...histV2 })).toThrow(VariableCryptoError);
    expect(() => decryptHistoryValue({ ...histCtx, ...hist, id: "other-id" })).toThrow(VariableCryptoError);
  });

  test("KCV mismatch and constant-time compare helper", () => {
    const kcv1 = computeKcv(deriveSubkeys(KEY1, INSTALL).kcvKey, INSTALL);
    const kcv1Again = computeKcv(deriveSubkeys(KEY1, INSTALL).kcvKey, INSTALL);
    const kcv2 = computeKcv(deriveSubkeys(KEY2, INSTALL).kcvKey, INSTALL);
    const kcvOtherInstall = computeKcv(deriveSubkeys(KEY1, INSTALL2).kcvKey, INSTALL2);
    expect(kcvMatches(kcv1, kcv1Again)).toBe(true);
    expect(kcvMatches(kcv1, kcv2)).toBe(false);
    expect(kcvMatches(kcv1, kcvOtherInstall)).toBe(false);
    expect(kcvMatches(kcv1, Buffer.alloc(31))).toBe(false);
    expect(kcvMatches(kcv1, null)).toBe(false);
  });

  test("value size buckets", () => {
    expect(valueSizeBucket(0)).toBe("< 256 B");
    expect(valueSizeBucket(255)).toBe("< 256 B");
    expect(valueSizeBucket(256)).toBe("< 1 KB");
    expect(valueSizeBucket(1023)).toBe("< 1 KB");
    expect(valueSizeBucket(1024)).toBe("≤ 4 KB");
    expect(valueSizeBucket(4096)).toBe("≤ 4 KB");
  });
});

describe("keyring parser", () => {
  test("valid ring: arbitrary line order, CRLF and blank lines", () => {
    const text = ringText({
      keys: [[1, KEY1], [2, KEY2]],
      active: 2,
      order: ["active", 2, "install", 1],
    }).replace(/\n/g, "\r\n") + "\r\n";
    const parsed = parseKeyring(text);
    expect(parsed.activeVersion).toBe(2);
    expect(parsed.installId.equals(INSTALL)).toBe(true);
    expect([...parsed.keys.keys()].sort()).toEqual([1, 2]);
    expect(parsed.keys.get(1)!.equals(KEY1)).toBe(true);
    expect(parsed.keys.get(2)!.equals(KEY2)).toBe(true);
  });

  test("rejects missing/duplicate install and active, unknown active, duplicate version", () => {
    expect(() => parseKeyring(`1:${KEY1.toString("base64")}\nactive=1\n`)).toThrow(/install/);
    const good = ringText();
    expect(() => parseKeyring(`${good}\ninstall=${INSTALL.toString("base64")}`)).toThrow(/duplicate install/);
    expect(() => parseKeyring(`install=${INSTALL.toString("base64")}\n1:${KEY1.toString("base64")}\n`)).toThrow(/active/);
    expect(() => parseKeyring(`${good}active=1\n`)).toThrow(/duplicate active/);
    expect(() => parseKeyring(ringText({ keys: [[1, KEY1]], active: 9 }))).toThrow(/active version 9/);
    expect(() => parseKeyring(ringText({ keys: [[1, KEY1], [1, KEY2]], active: 1 }))).toThrow(/duplicate key version 1/);
  });

  test("rejects bad base64, wrong lengths, non-canonical base64 and unknown lines without leaking bytes", () => {
    const secretB64 = KEY1.toString("base64");
    const cases: string[] = [
      `install=nope\n1:${secretB64}\nactive=1\n`,
      `install=${Buffer.alloc(15, 1).toString("base64")}\n1:${secretB64}\nactive=1\n`,
      `install=${INSTALL.toString("base64")}\n1:${Buffer.alloc(31, 1).toString("base64")}\nactive=1\n`,
      `install=${INSTALL.toString("base64")}\n1:${Buffer.alloc(33, 1).toString("base64")}\nactive=1\n`,
      // non-canonical: non-zero unused trailing bits decode to same bytes, re-encode differs
      `install=${INSTALL.toString("base64")}\n1:${secretB64.slice(0, -2)}B=\nactive=1\n`,
      `${ringText()}junk-line\n`,
      `${ringText()}comment: ignored\n`,
    ];
    for (const text of cases) {
      let err: unknown;
      try {
        parseKeyring(text);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(Error);
      const message = (err as Error).message;
      expect(message).not.toContain(secretB64);
      expect(message).not.toContain("11111111");
    }
  });

  test("source resolution prefers file, else env fallback with warning", () => {
    const path = "/run/secrets/co_workspace_keyring";
    const fromFile = resolveKeyringText({
      filePath: path,
      envValue: ringText({ install: INSTALL2 }),
      readFile: () => ringText(),
    });
    expect(fromFile.ok).toBe(true);
    if (fromFile.ok) {
      expect(fromFile.source).toBe("file");
      expect(fromFile.usedEnvFallback).toBe(false);
    }
    const fromEnv = resolveKeyringText({
      filePath: path,
      envValue: ringText(),
      readFile: () => null,
    });
    expect(fromEnv.ok).toBe(true);
    if (fromEnv.ok) {
      expect(fromEnv.source).toBe("env");
      expect(fromEnv.usedEnvFallback).toBe(true);
      expect(fromEnv.warning).toContain("CO_WORKSPACE_VARS_KEYRING");
    }
    const missing = resolveKeyringText({ filePath: path, envValue: "", readFile: () => null });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.reason).toBe("missing");
    expect(DEFAULT_KEYRING_FILE).toBe("/run/secrets/co_workspace_keyring");
  });
});

describe(".env parser and export", () => {
  test("handles comments, blank lines, export prefix, quotes, escapes and multiline PEM", () => {
    const text = [
      "\uFEFF# full comment",
      "",
      "PLAIN=value",
      "  export EXPORTED=hello world  ",
      "SINGLE='a $VAR ${OTHER} \\n literal'",
      'DOUBLE="line1\\nline2 \\"quoted\\" \\\\ ${VAR} $VAR"',
      "UNQUOTED=  trimmed value   # inline comment",
      "HASH_NO_SPACE=abc#def",
      'PEM="-----BEGIN KEY-----\\nline-one\\nline-two\\n-----END KEY-----"',
      'MULTILINE="first',
      "second",
      'third"',
      "EMPTY=",
      "EXPORT = spaced name?",
    ];
    // remove the malformed spaced-name line before parsing this happy-path fixture
    const clean = text.filter((l) => !l.startsWith("EXPORT =")).join("\r\n");
    const parsed = parseEnvFile(clean);
    expect(parsed.errors).toEqual([]);
    expect(parsed.ok).toBe(true);
    const map = Object.fromEntries(parsed.entries.map((e) => [e.name, e.value]));
    expect(map.PLAIN).toBe("value");
    expect(map.EXPORTED).toBe("hello world");
    expect(map.SINGLE).toBe("a $VAR ${OTHER} \\n literal");
    expect(map.DOUBLE).toBe('line1\nline2 "quoted" \\ ${VAR} $VAR');
    expect(map.UNQUOTED).toBe("trimmed value");
    expect(map.HASH_NO_SPACE).toBe("abc#def");
    expect(map.PEM).toBe("-----BEGIN KEY-----\nline-one\nline-two\n-----END KEY-----");
    expect(map.MULTILINE).toBe("first\nsecond\nthird");
    expect(map.EMPTY).toBe("");
    // Line numbers survive multiline values.
    const firstAfterMulti = parsed.entries.find((e) => e.name === "EMPTY");
    expect(firstAfterMulti?.line).toBe(13);
  });

  test("duplicate names reject and name both line numbers; missing = rejected with line", () => {
    const parsed = parseEnvFile("A=1\nB=2\nA=3\nno-equals-line\n");
    expect(parsed.ok).toBe(false);
    expect(parsed.entries.map((e) => e.name)).toEqual(["A", "B"]);
    const dup = parsed.errors.find((e) => e.reason === "duplicate_name");
    expect(dup?.name).toBe("A");
    expect(dup?.line).toBe(3);
    expect(dup?.firstLine).toBe(1);
    expect(dup?.lines).toEqual([1, 3]);
    const missing = parsed.errors.find((e) => e.reason === "missing_equals");
    expect(missing?.line).toBe(4);
    // Errors never include values.
    expect(JSON.stringify(parsed.errors)).not.toContain("=3");
  });

  test("export emits plain values quoted safely and secret placeholder only", () => {
    const text = formatEnvExport([
      { name: "PLAIN", kind: "plain", value: "simple" },
      { name: "SPACED", kind: "plain", value: "a b # c" },
      { name: "MULTI", kind: "plain", value: "line1\nline2\"\\" },
      { name: "API_TOKEN", kind: "secret", value: "SHOULD-NOT-LEAK" },
    ]);
    expect(text).not.toContain("SHOULD-NOT-LEAK");
    expect(text).toContain("PLAIN=simple");
    expect(text).toContain('SPACED="a b # c"');
    expect(text).toContain("# API_TOKEN=<secret, not exported>");
    const round = parseEnvFile(text);
    expect(round.ok).toBe(true);
    const map = Object.fromEntries(round.entries.map((e) => [e.name, e.value]));
    expect(map.PLAIN).toBe("simple");
    expect(map.SPACED).toBe("a b # c");
    expect(map.MULTI).toBe('line1\nline2"\\');
  });
});

describe("boot checks for variables (stage 3)", () => {
  const WS = "/abs/fake/workspace";
  const check = (
    env: Record<string, string | undefined>,
    overrides: Partial<Parameters<typeof validateBootRequirements>[0]> = {},
  ) =>
    validateBootRequirements({
      variants: ["co-consult"],
      workspaceDir: WS,
      env,
      exists: () => true,
      stat: () => null,
      uid: 1000,
      dataDir: "/srv/data",
      ...overrides,
    });

  test("config parses flag, ring file default, env fallback and process ack", () => {
    const base = loadConfig({});
    expect(base.variablesMode).toBe("off");
    expect(base.variablesKeyringFile).toBe("/run/secrets/co_workspace_keyring");
    expect(base.variablesKeyring).toBeUndefined();
    expect(base.variablesProcessAck).toBe(false);
    const store = loadConfig({
      CO_WORKSPACE_VARIABLES: "store",
      CO_WORKSPACE_VARS_KEYRING_FILE: "/tmp/ring",
      CO_WORKSPACE_VARS_KEYRING: "env",
      CO_WORKSPACE_VARS_PROCESS_ACK: "1",
    });
    expect(store.variablesMode).toBe("store");
    expect(store.variablesKeyringFile).toBe("/tmp/ring");
    expect(store.variablesKeyring).toBe("env");
    expect(store.variablesProcessAck).toBe(true);
    expect(loadConfig({ CO_WORKSPACE_VARIABLES: "inject" }).variablesMode).toBe("inject");
    expect(loadConfig({ CO_WORKSPACE_VARIABLES: "bogus" }).variablesMode).toBe("off");
  });

  test("store requires a usable ring; valid file/env ring accepted; env fallback warns", () => {
    const ring = ringText();
    const missing = check({ CO_WORKSPACE_VARIABLES: "store" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.reasons.join("\n")).toContain("CO_WORKSPACE_VARIABLES");
      expect(missing.reasons.join("\n")).toContain("CO_WORKSPACE_VARS_KEYRING_FILE");
    }
    const viaFile = check(
      { CO_WORKSPACE_VARIABLES: "store", CO_WORKSPACE_ISOLATION: "docker", CO_WORKSPACE_DATA_DIR_HOST: "/srv/data" },
      { readFile: () => ring },
    );
    expect(viaFile.ok).toBe(true);
    const viaEnv = check({
      CO_WORKSPACE_VARIABLES: "store",
      CO_WORKSPACE_VARS_KEYRING: ring,
      CO_WORKSPACE_ISOLATION: "docker",
      CO_WORKSPACE_DATA_DIR_HOST: "/srv/data",
    });
    expect(viaEnv.ok).toBe(true);
    if (viaEnv.ok) expect(viaEnv.warnings.join("\n")).toContain("CO_WORKSPACE_VARS_KEYRING");
  });

  test("invalid ring content fails boot; active KCV mismatch fails; non-active mismatch only warns", () => {
    const bad = check(
      { CO_WORKSPACE_VARIABLES: "store", CO_WORKSPACE_VARS_KEYRING: "install=bad\n1:bad\nactive=1\n" },
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.reasons.join("\n")).toContain("keyring");
      expect(bad.reasons.join("\n")).not.toContain("bad");
    }
    const ring = ringText({ keys: [[1, KEY1], [2, KEY2]], active: 2 });
    const goodKcv1 = computeKcv(deriveSubkeys(KEY1, INSTALL).kcvKey, INSTALL);
    const goodKcv2 = computeKcv(deriveSubkeys(KEY2, INSTALL).kcvKey, INSTALL);
    const good = check(
      { CO_WORKSPACE_VARIABLES: "store", CO_WORKSPACE_VARS_KEYRING: ring, CO_WORKSPACE_ISOLATION: "docker", CO_WORKSPACE_DATA_DIR_HOST: "/d" },
      { variableChecks: { getStoredKcv: (v) => (v === 1 ? goodKcv1 : v === 2 ? goodKcv2 : null) } },
    );
    expect(good.ok).toBe(true);

    const activeMismatch = check(
      { CO_WORKSPACE_VARIABLES: "store", CO_WORKSPACE_VARS_KEYRING: ring, CO_WORKSPACE_ISOLATION: "docker", CO_WORKSPACE_DATA_DIR_HOST: "/d" },
      { variableChecks: { getStoredKcv: (v) => (v === 1 ? goodKcv1 : Buffer.alloc(32, 9)) } },
    );
    expect(activeMismatch.ok).toBe(false);
    if (!activeMismatch.ok) expect(activeMismatch.reasons.join("\n")).toContain("active version 2 failed its key-check");

    const nonActiveMismatch = check(
      { CO_WORKSPACE_VARIABLES: "store", CO_WORKSPACE_VARS_KEYRING: ring, CO_WORKSPACE_ISOLATION: "docker", CO_WORKSPACE_DATA_DIR_HOST: "/d" },
      { variableChecks: { getStoredKcv: (v) => (v === 1 ? Buffer.alloc(32, 9) : goodKcv2) } },
    );
    expect(nonActiveMismatch.ok).toBe(true);
    if (nonActiveMismatch.ok) expect(nonActiveMismatch.warnings.join("\n")).toContain("version 1 failed its key-check");

    // Install-id mismatch skips KCV refusal/warnings (rows are all sealed) and boots with a warning.
    const installMismatch = check(
      { CO_WORKSPACE_VARIABLES: "store", CO_WORKSPACE_VARS_KEYRING: ring, CO_WORKSPACE_ISOLATION: "docker", CO_WORKSPACE_DATA_DIR_HOST: "/d" },
      {
        variableChecks: {
          installMismatch: true,
          getStoredKcv: (v) => (v === 1 ? goodKcv1 : Buffer.alloc(32, 9)),
        },
      },
    );
    expect(installMismatch.ok).toBe(true);
    if (installMismatch.ok) {
      expect(installMismatch.warnings.join("\n")).toContain("install id differs");
      expect(installMismatch.warnings.join("\n")).not.toContain("failed its key-check");
    }
  });

  test("inject is accepted with a usable ring (stage 4); without one it refuses", () => {
    const ring = ringText();
    const missing = check({ CO_WORKSPACE_VARIABLES: "inject" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.reasons.join("\n")).toContain("CO_WORKSPACE_VARIABLES=inject requires a usable variable keyring");
    const ok = check({
      CO_WORKSPACE_VARIABLES: "inject",
      CO_WORKSPACE_VARS_KEYRING: ring,
      CO_WORKSPACE_ISOLATION: "docker",
      CO_WORKSPACE_DATA_DIR_HOST: "/d",
    });
    expect(ok.ok).toBe(true);
    // Process-mode inject still obeys the ring ACK / secret-row boot rules.
    const processNoAck = check({
      CO_WORKSPACE_VARIABLES: "inject",
      CO_WORKSPACE_VARS_KEYRING: ring,
      CO_WORKSPACE_ISOLATION: "process",
    });
    expect(processNoAck.ok).toBe(false);
    if (!processNoAck.ok) expect(processNoAck.reasons.join("\n")).toContain("CO_WORKSPACE_VARS_PROCESS_ACK=1");
    const processAck = check({
      CO_WORKSPACE_VARIABLES: "inject",
      CO_WORKSPACE_VARS_KEYRING: ring,
      CO_WORKSPACE_ISOLATION: "process",
      CO_WORKSPACE_VARS_PROCESS_ACK: "1",
    });
    expect(processAck.ok).toBe(true);
  });

  test("process mode with ring requires ACK; with ACK refuses secret rows (sealed included)", () => {
    const ring = ringText();
    const noAck = check({
      CO_WORKSPACE_VARIABLES: "store",
      CO_WORKSPACE_VARS_KEYRING: ring,
      CO_WORKSPACE_ISOLATION: "process",
    });
    expect(noAck.ok).toBe(false);
    if (!noAck.ok) expect(noAck.reasons.join("\n")).toContain("CO_WORKSPACE_VARS_PROCESS_ACK=1");

    const withAck = check({
      CO_WORKSPACE_VARIABLES: "store",
      CO_WORKSPACE_VARS_KEYRING: ring,
      CO_WORKSPACE_ISOLATION: "process",
      CO_WORKSPACE_VARS_PROCESS_ACK: "1",
    });
    expect(withAck.ok).toBe(true);
    if (withAck.ok) expect(withAck.warnings.join("\n")).toContain("CO_WORKSPACE_VARS_PROCESS_ACK");

    const secrets = check(
      {
        CO_WORKSPACE_VARIABLES: "store",
        CO_WORKSPACE_VARS_KEYRING: ring,
        CO_WORKSPACE_ISOLATION: "process",
        CO_WORKSPACE_VARS_PROCESS_ACK: "1",
      },
      { variableChecks: { secretRowCount: 2 } },
    );
    expect(secrets.ok).toBe(false);
    if (!secrets.ok) expect(secrets.reasons.join("\n")).toContain("secret variable rows");
  });

  test("docker isolation with ring loads; missing scaffold overrides still keep data dir permissions", () => {
    const ring = ringText();
    const res = check(
      { CO_WORKSPACE_VARIABLES: "store", CO_WORKSPACE_ISOLATION: "docker", CO_WORKSPACE_DATA_DIR_HOST: "/srv/data" },
      { readFile: () => ring },
    );
    expect(res.ok).toBe(true);
    // Existing permission check still refuses group/world-readable ring.
    const perms = check(
      { CO_WORKSPACE_VARIABLES: "store", CO_WORKSPACE_ISOLATION: "docker", CO_WORKSPACE_DATA_DIR_HOST: "/srv/data" },
      {
        readFile: () => ring,
        stat: (p) => (p.endsWith("co_workspace_keyring") ? { mode: 0o644, uid: 1000 } : null),
      },
    );
    expect(perms.ok).toBe(false);
  });
});

// Keep fs helpers exercised with a temp dir so ring/source tests remain portable.
describe("temp dir cleanup sanity", () => {
  test("temp root can be created and removed", () => {
    const dir = mkdtempSync(join(tmpdir(), "co-workspace-core-"));
    rmSync(dir, { recursive: true, force: true });
    expect(typeof dir).toBe("string");
  });
});
