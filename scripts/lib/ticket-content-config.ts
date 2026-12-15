/**
 * Runtime configuration for the ADR-0110 ticket content guard. @version 1.1.0
 * v1.1.0 (2026-12-15, T-20261214-007 — spec
 *          docs/designs/2026-12-15-ticket-content-provisioning-design.md):
 *          missing-file warning names the provisioning guide
 *          (docs/guides/ticket-content-provisioning.md). Missing-file behavior is
 *          an explicit decision: one visible WARN per process/run, denylist family
 *          skipped, patterns/keywords unaffected, never silent and never refuse
 *          (ADR-0110 OQ3: CI stays pattern-only); a path inside a git working tree
 *          remains a fail-closed config error.
 */
// @l2-propagate: false
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { homedir } from "node:os";
import { spawnSync } from "node:child_process";
import type { ContentFamily, ContentMode, SensitiveTerm } from "./ticket-content-guard.ts";

export type ContentConfig = Record<ContentFamily, ContentMode>;
const modes: ContentMode[] = ["off", "shadow", "enforce"];
const families: ContentFamily[] = ["patterns", "denylist", "keywords"];

/** Environment can only increase the tracked level, never lower it. */
export function readContentConfig(root: string, env = process.env, stagedConfig?: string): ContentConfig {
  const raw = JSON.parse(
    stagedConfig ?? readFileSync(join(root, "docs/governance/ticket-content-gate.json"), "utf8"),
  ) as Record<string, unknown>;
  const config = {} as ContentConfig;
  for (const family of families) {
    const base = raw[family];
    if (typeof base !== "string" || !modes.includes(base as ContentMode))
      throw new Error(`Invalid ticket content mode for ${family}`);
    const raise = env[`AIWS_TICKET_CONTENT_${family.toUpperCase()}_MODE`];
    if (raise !== undefined && !modes.includes(raise as ContentMode))
      throw new Error(`Invalid ticket content mode override for ${family}`);
    config[family] =
      modes[Math.max(modes.indexOf(base as ContentMode), raise ? modes.indexOf(raise as ContentMode) : 0)];
  }
  return config;
}

/** Resolve symlinks before checking that the private denylist is outside git. */
export function readSensitiveTerms(env = process.env): { terms: SensitiveTerm[]; warning?: string } {
  const fallback = join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "ai-workspace", "sensitive-terms.txt");
  const configured = env.AIWS_SENSITIVE_TERMS_FILE || fallback;
  if (!isAbsolute(configured)) throw new Error("Sensitive terms path must be absolute");
  let ancestor = resolve(configured);
  while (!existsSync(ancestor)) {
    const next = dirname(ancestor);
    if (next === ancestor) throw new Error("Cannot resolve sensitive terms path");
    ancestor = next;
  }
  const actualAncestor = realpathSync(ancestor);
  const probeDir = ancestor === resolve(configured) ? dirname(actualAncestor) : actualAncestor;
  // Inherited GIT_DIR/GIT_WORK_TREE (hooks, dev-sync) would make every path look like part of the repo.
  const probeEnv = Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith("GIT_")));
  const probe = spawnSync("git", ["-C", probeDir, "rev-parse", "--is-inside-work-tree"], {
    encoding: "utf8",
    env: probeEnv,
  });
  if (probe.error || probe.status === null)
    throw new Error("Cannot verify sensitive terms path against git working trees");
  if (probe.status === 0 && probe.stdout.trim() === "true")
    throw new Error("Sensitive terms path must be outside every git working tree");
  if (!existsSync(configured))
    return {
      terms: [],
      warning: "Sensitive terms file missing; denylist checks skipped (see docs/guides/ticket-content-provisioning.md)",
    };
  const terms = readFileSync(configured, "utf8")
    .split(/\r?\n/)
    .flatMap((term, index) => {
      const trimmed = term.trim();
      return trimmed && !trimmed.startsWith("#") ? [{ term: trimmed, line: index + 1 }] : [];
    });
  return { terms };
}
