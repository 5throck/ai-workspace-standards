/**
 * Variable-store keyring parser and source loader (design 2026-12-19 co-workspace environment
 * variables §2 Keyring, §6). Strict format:
 *   install=<base64 16 bytes>
 *   <version>:<base64 32 bytes>
 *   active=<version>
 * Line order is irrelevant; blank lines are ignored; CRLF is accepted. Errors name the line
 * and rule only — never key bytes, base64 text or decoded key material.
 */

import { existsSync, readFileSync } from "node:fs";

export const DEFAULT_KEYRING_FILE = "/run/secrets/co_workspace_keyring";

export class VariableKeyringError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VariableKeyringError";
  }
}

export interface ParsedKeyring {
  installId: Buffer;
  keys: Map<number, Buffer>;
  activeVersion: number;
}

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const VERSION_RE = /^[1-9][0-9]{0,8}$/;

function decodeCanonicalBase64(text: string): Buffer | null {
  if (!text || !BASE64_RE.test(text) || text.length % 4 !== 0) return null;
  let decoded: Buffer;
  try {
    decoded = Buffer.from(text, "base64");
  } catch {
    return null;
  }
  if (decoded.toString("base64") !== text) return null;
  return decoded;
}

function parseVersion(raw: string): number | null {
  const value = raw.trim();
  if (!VERSION_RE.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function parseKeyring(text: string): ParsedKeyring {
  if (typeof text !== "string") throw new VariableKeyringError("keyring must be text");
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  let installId: Buffer | null = null;
  let installLine = 0;
  let activeVersion: number | null = null;
  let activeLine = 0;
  const keys = new Map<number, Buffer>();
  const keyLines = new Map<number, number>();

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const line = lines[i]!.trim();
    if (line === "") continue;

    if (line.startsWith("install=")) {
      if (installId !== null) {
        throw new VariableKeyringError(`keyring line ${lineNo}: duplicate install line (first at line ${installLine})`);
      }
      const encoded = line.slice("install=".length);
      const decoded = decodeCanonicalBase64(encoded);
      if (!decoded) {
        throw new VariableKeyringError(`keyring line ${lineNo}: install value must be canonical base64`);
      }
      if (decoded.length !== 16) {
        throw new VariableKeyringError(`keyring line ${lineNo}: install value must decode to exactly 16 bytes`);
      }
      installId = decoded;
      installLine = lineNo;
      continue;
    }

    if (line.startsWith("active=")) {
      if (activeVersion !== null) {
        throw new VariableKeyringError(`keyring line ${lineNo}: duplicate active line (first at line ${activeLine})`);
      }
      const version = parseVersion(line.slice("active=".length));
      if (version === null) {
        throw new VariableKeyringError(`keyring line ${lineNo}: active value must be a positive integer version`);
      }
      activeVersion = version;
      activeLine = lineNo;
      continue;
    }

    const colon = line.indexOf(":");
    if (colon > 0 && /^[0-9]+$/.test(line.slice(0, colon))) {
      const version = parseVersion(line.slice(0, colon));
      if (version === null) {
        throw new VariableKeyringError(`keyring line ${lineNo}: key version must be a positive integer`);
      }
      if (keys.has(version)) {
        throw new VariableKeyringError(
          `keyring line ${lineNo}: duplicate key version ${version} (first at line ${keyLines.get(version)})`,
        );
      }
      const encoded = line.slice(colon + 1);
      const decoded = decodeCanonicalBase64(encoded);
      if (!decoded) {
        throw new VariableKeyringError(`keyring line ${lineNo}: key value must be canonical base64`);
      }
      if (decoded.length !== 32) {
        throw new VariableKeyringError(`keyring line ${lineNo}: key value must decode to exactly 32 bytes`);
      }
      keys.set(version, decoded);
      keyLines.set(version, lineNo);
      continue;
    }

    throw new VariableKeyringError(`keyring line ${lineNo}: unrecognized line format`);
  }

  if (installId === null) throw new VariableKeyringError("keyring: missing install line");
  if (activeVersion === null) throw new VariableKeyringError("keyring: missing active line");
  if (!keys.has(activeVersion)) {
    throw new VariableKeyringError(`keyring: active version ${activeVersion} is not present in the keyring`);
  }
  return { installId, keys, activeVersion };
}

export type KeyringTextResult =
  | {
      ok: true;
      text: string;
      source: "file" | "env";
      path: string;
      usedEnvFallback: boolean;
      warning?: string;
    }
  | {
      ok: false;
      reason: "missing" | "unreadable";
      path: string;
    };

export interface KeyringResolveOptions {
  /** Effective ring file path (defaults to DEFAULT_KEYRING_FILE). */
  filePath?: string;
  /** CO_WORKSPACE_VARS_KEYRING env fallback content. */
  envValue?: string;
  /** Injected reader for pure boot checks/tests; null = missing/unreadable. */
  readFile?: (path: string) => string | null;
}

export function defaultReadRingFile(path: string): string | null {
  try {
    if (!existsSync(path)) return null;
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** Resolve the ring source: file preferred, else non-empty env fallback (flagged). */
export function resolveKeyringText(opts: KeyringResolveOptions): KeyringTextResult {
  const path = opts.filePath && opts.filePath.trim() !== "" ? opts.filePath : DEFAULT_KEYRING_FILE;
  const read = opts.readFile ?? defaultReadRingFile;
  let fromFile: string | null = null;
  try {
    fromFile = read(path);
  } catch {
    fromFile = null;
  }
  if (fromFile !== null && fromFile !== undefined) {
    return { ok: true, text: fromFile, source: "file", path, usedEnvFallback: false };
  }
  const envText = typeof opts.envValue === "string" ? opts.envValue.trim() : "";
  if (envText.length > 0) {
    return {
      ok: true,
      text: envText,
      source: "env",
      path,
      usedEnvFallback: true,
      warning:
        `[co-workspace] CO_WORKSPACE_VARS_KEYRING env fallback is in use (ring file ${path} was not readable) — ` +
        `environment variables are visible to process/container inspection; prefer CO_WORKSPACE_VARS_KEYRING_FILE.`,
    };
  }
  return { ok: false, reason: "missing", path };
}
