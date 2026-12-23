#!/usr/bin/env bun
/**
 * Pinned-binary path resolution for the Office adapter.
 * @version 1.2.0
 *
 * - D1: OfficeCLI is consumed verbatim behind this adapter boundary — the
 *   binary is never modified; upgrades are pin moves; coupling is one-directional.
 * - D2: the pin and its sha256 live in external-deps.json; the version-pin is
 *   inherited from the materialized install, never re-fetched. Every resolve
 *   requires the file to match the recorded sha256; only then is the executable
 *   bit applied.
 * - D3: the pinned binary is a single native binary (mac-arm64: Swift-linked
 *   Mach-O, system frameworks only — no Node/Bun/.NET runtime). It is spawned
 *   as-is; no runtime is forced onto it.
 * - D4: verbs outside the allowlist are never constructed (see
 *   ALLOWED_OFFICECLI_VERBS). A bare `officecli` invocation (no subcommand)
 *   starts a stdio MCP server that blocks on stdin — REFUSED by construction:
 *   every spawn goes through runOffice, which asserts a whitelisted verb at
 *   argv[1].
 *
 * Every path below is resolved to an ABSOLUTE path and existence-checked.
 */

import { createHash } from "node:crypto";
import { chmodSync, existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve as resolvePath } from "node:path";
import { CopyGuardError } from "./errors.ts";

/** Project root (this file lives at <root>/scripts/office/lib/paths.ts). */
export const PROJECT_ROOT = dirname(dirname(dirname(dirname(import.meta.path))));

export const EXTERNAL_DEPS_JSON = join(PROJECT_ROOT, "external-deps.json");
export const OFFICECLI_EXTERNAL_DIR = join(PROJECT_ROOT, "external", "officecli");
export const OFFICECLI_BIN = join(OFFICECLI_EXTERNAL_DIR, "officecli");

/**
 * The pinned release asset's byte size and SHA-256 (D2, the triple-verified
 * values from the compatibility spike). Used by the contract suite's pin
 * integrity checks; do not edit without a manifest pin move.
 */
export const OFFICECLI_PIN_ASSET_BYTES = 33_979_392;
export const OFFICECLI_PIN_SHA256 = "060994f5833462a78753145f2b882b30edb5a96c7536ef68a5a3b5deada7d393";

/**
 * D4 allowlist — the spike report's §9-4 list, verbatim. Any verb NOT on this
 * list is refused by construction: the adapter never constructs such an argv,
 * and runOffice re-asserts it at spawn time (defense in depth against both
 * dispatch bugs and untrusted batch files).
 */
export const ALLOWED_OFFICECLI_VERBS: ReadonlySet<string> = new Set([
  "create",
  "add",
  "set",
  "get",
  "query",
  "remove",
  "move",
  "swap",
  "view",
  "dump",
  "validate",
  "save",
  "close",
  "batch",
  "import",
  "merge",
  "raw",
  "raw-set",
  "add-part",
  "help",
]);

/**
 * D4 refusals surfaced at adapter dispatch: naming one of these as an adapter
 * command raises RefusedCommandError (exit 4) with remediation text — the
 * command is never passed through to the CLI. (Names outside BOTH the adapter
 * command table and this set are ordinary UsageErrors.)
 *
 * Notes:
 *  - `mcp` is refused bare AND with any subcommand (a bare `officecli mcp`
 *    starts a stdio server that blocks on stdin — the spike's §7.5 observation).
 *  - `open` is refused as an adapter command: create auto-starts the resident,
 *    so the adapter has no need to construct `open`; residents are ended with
 *    `close` (D5d). (The verb stays on the D4 allowlist for completeness.)
 *  - `unwatch`/`refresh` are not on the D4 allowlist either; they get the same
 *    refusal treatment at dispatch.
 */
export const REFUSED_COMMANDS: ReadonlySet<string> = new Set([
  "install",
  "mcp",
  "skills",
  "plugins",
  "watch",
  "unwatch",
  "open",
  "refresh",
]);

/** Copy-first guard root (D1 interaction contract; hwp original-overwrite mirror). */
export const DELIVERABLES_PRESENTATIONS_DIR = join(PROJECT_ROOT, "deliverables", "presentations");

export interface ExternalDepEntry {
  id: string;
  pin: string;
  install_dir: string;
  checksum?: string;
  compatibility_test?: string;
}

export interface ExternalDepsManifest {
  schema_version: number;
  dependencies: ExternalDepEntry[];
}

/** Read-only access to the project-local external-deps.json (never written by the adapter). */
export function readExternalDepsManifest(): ExternalDepsManifest {
  if (!existsSync(EXTERNAL_DEPS_JSON)) {
    throw new Error(`external-deps.json not found at ${EXTERNAL_DEPS_JSON}`);
  }
  return JSON.parse(readFileSync(EXTERNAL_DEPS_JSON, "utf8")) as ExternalDepsManifest;
}

export function manifestPin(id: "officecli"): string {
  const manifest = readExternalDepsManifest();
  const entry = manifest.dependencies.find((d) => d.id === id);
  if (!entry) throw new Error(`external-deps.json has no "${id}" entry`);
  return entry.pin;
}

/** True when `target` resolves inside deliverables/presentations/ (copy-first guard scope). */
export function isUnderDeliverablePresentations(target: string): boolean {
  const resolved = resolvePath(target);
  return resolved === DELIVERABLES_PRESENTATIONS_DIR || resolved.startsWith(DELIVERABLES_PRESENTATIONS_DIR + "/");
}

/**
 * Copy-first guard (mirror of the hwp adapter's original-overwrite guard):
 * refuse in-place writes to files under deliverables/presentations/ — the
 * caller must make an EXPLICIT COPY first and edit the copy instead (the D1
 * interaction contract with ppt-master deliverables; the spike proved the
 * procedure: copy → edit → original hash-invariant, §6/§8).
 */
export function assertCopyGuard(target: string): void {
  if (isUnderDeliverablePresentations(target)) {
    throw new CopyGuardError(
      `copy-first guard: refusing in-place edit of ${target} (under deliverables/presentations/)`,
      "Make an explicit copy first (e.g. `cp <file> /tmp/work/` or a tests/probes working dir), edit the COPY, and keep the original hash-invariant. " +
        "See the OfficeCLI adoption design D1 interaction contract and the spike's copy-first procedure.",
    );
  }
}

/**
 * D4 defense-in-depth: refuse to spawn any argv whose verb is not on the
 * allowlist. This is the enforcement point that makes a bare `officecli`
 * invocation (stdio MCP server, blocks on stdin) structurally impossible for
 * the adapter.
 */
export function assertAllowedVerb(argv: string[]): void {
  const verb = argv[1];
  if (!verb || !ALLOWED_OFFICECLI_VERBS.has(verb)) {
    throw new Error(
      `officecli verb whitelist violation (design D4): refusing to spawn argv[1]=${JSON.stringify(verb ?? "<bare — would start the stdio MCP server>")}. ` +
        `Allowed verbs: ${[...ALLOWED_OFFICECLI_VERBS].join(", ")}.`,
    );
  }
}

export interface ResolvedBin {
  bin: string;
  manifestPin: string;
}

/** Hashes already computed in this process, keyed by path, size and mtime. */
const verifiedHashes = new Map<string, string>();

function sha256Of(path: string): string {
  const st = statSync(path);
  const key = `${path}:${st.size}:${st.mtimeMs}`;
  let hash = verifiedHashes.get(key);
  if (!hash) {
    hash = createHash("sha256").update(readFileSync(path)).digest("hex");
    verifiedHashes.set(key, hash);
  }
  return hash;
}

/**
 * Resolve the pinned binary by absolute path, verify it exists and matches the
 * recorded sha256, and apply the executable bit (the manifest install template
 * is curl-only; chmod +x is the adapter's obligation per D2).
 */
export function resolvePinnedBin(): ResolvedBin {
  const pin = manifestPin("officecli");
  if (!existsSync(OFFICECLI_BIN)) {
    throw new Error(
      "Pinned external dependency is not materialized. " +
        `Missing: officecli bin: ${OFFICECLI_BIN}. ` +
        "Remediation: run the install declared in external-deps.json " +
        "(it downloads the pinned release asset to external/officecli/officecli). Never substitute a " +
        "bare `officecli` from PATH — the adapter consumes the materialized install only.",
    );
  }
  const expected = readExternalDepsManifest().dependencies.find((d) => d.id === "officecli")?.checksum;
  const actual = sha256Of(OFFICECLI_BIN);
  if (actual !== expected) {
    throw new Error(
      `Refusing to run ${OFFICECLI_BIN}: its sha256 ${actual} does not match the checksum recorded in external-deps.json (${expected ?? "none"}). ` +
        "Delete the file and re-run the install declared in external-deps.json.",
    );
  }
  if (!(statSync(OFFICECLI_BIN).mode & 0o111)) chmodSync(OFFICECLI_BIN, 0o755);
  return { bin: OFFICECLI_BIN, manifestPin: pin };
}
