#!/usr/bin/env bun
// @version 1.1.0
// v1.1.0 (2026-12-24, co-newbiz template): checkHookLoads() bundles a template hook against the variant
//           layered over templates/common; also runnable as `bun <this> <variantDir> <commonDir> <entry>`.
/**
 * audit-hook-sweep.ts — templates audit-variant hook sweep core (audit.ts §28).
 *
 * Extracted from scripts/audit.ts (U-20261104-001) so the sweep's manifest
 * parsing and hook resolution are unit-testable without executing the full
 * audit pipeline. Behavior is a verbatim lift of the former inline §28 loop:
 * for every templates/co-* directory whose variant.json declares an
 * `audit-variant` entry under script_manifest.local, the declared hook path
 * (resolved relative to the template directory) is surfaced for an
 * exists-and-executes regression check.
 *
 * Contract:
 *  - Non-co-* entries and directories without variant.json are ignored.
 *  - A malformed variant.json is skipped silently (the schema checks elsewhere
 *    in audit.ts report it) — surfaced here only via `malformed` for tests.
 *  - script_manifest.local entries that are not `audit-variant` (or lack a
 *    string path) are ignored.
 */

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export interface TemplateAuditHook {
  /** Template directory name (e.g. 'co-design'). */
  variant: string;
  /** Hook path exactly as declared in variant.json script_manifest.local. */
  declaredPath: string;
  /** Declared path resolved relative to the templates root. */
  resolvedPath: string;
}

export interface TemplateAuditHookSweep {
  hooks: TemplateAuditHook[];
  /** templates/co-X/variant.json files that could not be parsed. */
  malformed: string[];
}

export function collectTemplateAuditHooks(templatesDir: string): TemplateAuditHookSweep {
  const hooks: TemplateAuditHook[] = [];
  const malformed: string[] = [];
  for (const entry of readdirSync(templatesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith("co-")) continue;
    const variantJsonPath = join(templatesDir, entry.name, "variant.json");
    if (!existsSync(variantJsonPath)) continue;
    let manifest: any;
    try {
      manifest = JSON.parse(readFileSync(variantJsonPath, "utf-8"));
    } catch {
      malformed.push(variantJsonPath);
      continue; // malformed variant.json is reported by the schema checks
    }
    const local = manifest?.script_manifest?.local;
    if (!Array.isArray(local)) continue;
    for (const hook of local) {
      if (hook?.name !== "audit-variant" || typeof hook.path !== "string" || !hook.path) continue;
      hooks.push({
        variant: entry.name,
        declaredPath: hook.path,
        resolvedPath: join(templatesDir, entry.name, hook.path),
      });
    }
  }
  return { hooks, malformed };
}

/** Extensions tried for a relative specifier that names no file exactly. */
const IMPORT_SUFFIXES = ["", ".ts", ".tsx", ".js", ".mjs", ".json", "/index.ts", "/index.js"];

function isFile(p: string): boolean {
  return existsSync(p) && statSync(p).isFile();
}

/**
 * Resolve a relative import as a scaffolded project would see it: the layers
 * are searched in order (variant first), wherever the importing file came from.
 * Returns undefined when no layer has the target, or the import leaves them.
 */
export function resolveOverlayImport(layers: string[], importer: string, specifier: string): string | undefined {
  // Real paths on both sides: the bundler reports importers with symlinks resolved.
  const real = (p: string) => (existsSync(p) ? realpathSync(p) : resolve(p));
  const roots = layers.map(real);
  const target = resolve(real(dirname(importer)), specifier);
  const inside = (root: string) => {
    const rel = relative(root, target);
    return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  };
  const home = roots.find(inside);
  if (!home) return undefined;
  const rel = relative(home, target);
  for (const root of roots) {
    for (const suffix of IMPORT_SUFFIXES) {
      const candidate = `${join(root, rel)}${suffix}`;
      if (isFile(candidate)) return candidate;
    }
  }
  return undefined;
}

/**
 * Bundle a template hook without running it. Packages stay external (a template
 * installs none). Returns the build messages; an empty list means it loads.
 */
export async function checkHookLoads(variantDir: string, commonDir: string, entry: string): Promise<string[]> {
  const layers = [variantDir, commonDir];
  try {
    const result = await Bun.build({
      entrypoints: [resolve(entry)],
      target: "bun",
      packages: "external",
      plugins: [
        {
          name: "scaffold-overlay",
          setup(build) {
            build.onResolve({ filter: /^\.\.?\// }, (args) => {
              const found = resolveOverlayImport(layers, args.importer, args.path);
              return found ? { path: found } : undefined;
            });
          },
        },
      ],
    });
    return result.success ? [] : result.logs.map(String);
  } catch (e: any) {
    const errors = Array.isArray(e?.errors) ? e.errors : [e];
    return errors.map(String);
  }
}

if (import.meta.main) {
  const [variantDir, commonDir, entry] = process.argv.slice(2);
  if (!variantDir || !commonDir || !entry) {
    console.error("usage: audit-hook-sweep.ts <variantDir> <commonDir> <entry>");
    process.exit(2);
  }
  const messages = await checkHookLoads(variantDir, commonDir, entry);
  if (messages.length > 0) {
    console.error(messages.join("\n"));
    process.exit(1);
  }
}
