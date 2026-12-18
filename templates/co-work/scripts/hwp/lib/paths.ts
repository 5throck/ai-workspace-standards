#!/usr/bin/env bun
/**
 * Pinned-binary path resolution for the HWP adapter.
 * @version 1.0.1
 *
 * Design: docs/designs/2026-11-07-kordoc-rhwp-adoption-hwp-domain-design.md
 * - D2: pins come from the materialized installs (external/kordoc, external/rhwp);
 *   the version-pin is inherited from the materialized install, never re-fetched.
 * - D3: kordoc executes under Node via its own shebang (never `bunx --bun`);
 *   the adapter spawns the pinned bins as subprocesses, which preserves that.
 * - D4: `kordoc setup` and rhwp `mcp-serve` are never invoked (the adapter never
 *   constructs such argv; see REFUSED_COMMANDS).
 *
 * Every path below is resolved to an ABSOLUTE path and existence-checked.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Project root (this file lives at <root>/scripts/hwp/lib/paths.ts). */
export const PROJECT_ROOT = dirname(dirname(dirname(dirname(import.meta.path))));

export const EXTERNAL_DEPS_JSON = join(PROJECT_ROOT, "external-deps.json");
export const KORDOC_BIN = join(PROJECT_ROOT, "external", "kordoc", "node_modules", ".bin", "kordoc");
export const RHWP_BIN = join(
  PROJECT_ROOT,
  "external",
  "rhwp",
  process.platform === "win32" ? "rhwp.exe" : "rhwp",
);

/**
 * Commands this adapter must NEVER invoke (design D4).
 * Exposed so the CLI dispatcher can refuse them by name with an explicit error.
 */
export const REFUSED_COMMANDS = new Set(["setup", "mcp", "mcp-serve"]);

export interface ExternalDepEntry {
  id: string;
  pin: string;
  install_dir: string;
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

export function manifestPin(id: "kordoc" | "rhwp"): string {
  const manifest = readExternalDepsManifest();
  const entry = manifest.dependencies.find((d) => d.id === id);
  if (!entry) throw new Error(`external-deps.json has no "${id}" entry`);
  return entry.pin;
}

export interface ResolvedBins {
  kordocBin: string;
  rhwpBin: string;
  kordocPin: string;
  rhwpPin: string;
}

/**
 * Resolve both pinned binaries by absolute path and verify they exist.
 * Throws a descriptive error naming the remediation (re-run the manifest install).
 */
export function resolvePinnedBins(): ResolvedBins {
  const kordocPin = manifestPin("kordoc");
  const rhwpPin = manifestPin("rhwp");
  const missing: string[] = [];
  if (!existsSync(KORDOC_BIN)) missing.push(`kordoc bin: ${KORDOC_BIN}`);
  if (!existsSync(RHWP_BIN)) missing.push(`rhwp bin: ${RHWP_BIN}`);
  if (missing.length > 0) {
    throw new Error(
      "Pinned external dependencies are not materialized. " +
        `Missing: ${missing.join("; ")}. ` +
        "Remediation: re-run the installs declared in external-deps.json " +
        "(kordoc: `bun add --cwd external/kordoc kordoc@<pin>`; rhwp: download the pinned release asset). " +
        "Never substitute `bunx kordoc` — the adapter consumes the materialized install only.",
    );
  }
  return { kordocBin: KORDOC_BIN, rhwpBin: RHWP_BIN, kordocPin, rhwpPin };
}
