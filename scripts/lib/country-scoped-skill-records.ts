/**
 * country-scoped-skill-records.ts
 *
 * Pure planning helpers for gating the per-skill LIFECYCLE RECORD of a
 * country-scoped skill (docs/lifecycle/skills/<name>.md).
 *
 * The skill directories of a country-scoped skill are already pruned for a
 * non-matching project country (registry: docs/workspace-schema.json
 * `country_scoped_assets.skills`; consumer passes: the upgrade
 * COUNTRY-SCOPED SKILL PRUNE and the scaffold-time
 * scripts/helpers/prune-country-scoped-assets.ts). The lifecycle record is a
 * separate delivered artifact owned by a DIFFERENT channel — the upgrade's
 * TEMPLATE TREE SYNC `WORKSPACE` claim (add-if-missing seed) and the scaffold's
 * common-overlay copy — so it was never gated alongside its skill. A
 * region-neutral project therefore kept receiving six KR records, and a project
 * that deliberately deleted them got six TOMBSTONED (ERROR) rows on every
 * upgrade (observed live: co-work, 2026-12-07).
 *
 * This module owns the one decision both consumers share:
 *   keep    — the registry country matches the project country; OR
 *   keep    — the project's own variant.json `skill_manifest.variant_specific`
 *             declares the skill (the KEEP safety rule that protects a
 *             deliberately adopted country-scoped skill);
 *   withhold — otherwise (never seed it, never report a tombstone for it, and
 *             do not deliver it at scaffold time).
 *
 * The filesystem work stays in the consumer passes; these helpers are pure.
 *
 * @version 1.0.0
 * v1.0.0 (2026-12-07, T-20261207 country-scoped skill record gating): initial —
 *         loadCountryScopedSkills / skillLifecycleRecordRel /
 *         skillNameFromLifecycleRecordRel / countryScopedSkillRecordWithholding.
 *         Consumers: upgrade-project v1.136.0 (WORKSPACE claim gate),
 *         prune-country-scoped-assets v0.7.0 (scaffold pass),
 *         l3-to-variant-pipeline (variant-fork exclusion).
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isPrunedForCountry } from "./country-scoped-agents.ts";

const DEFAULT_SCHEMA_PATH = resolve(import.meta.dir, "../../docs/workspace-schema.json");

/** The delivered record directory (one `<skill>.md` per skill). */
export const SKILL_LIFECYCLE_RECORD_PREFIX = "docs/lifecycle/skills/";

/**
 * Read the country-scoped SKILL registry from the workspace schema pair.
 * Throws on malformed JSON (fail-closed, same posture as the other schema
 * readers); callers decide whether that is a WARN or a hard stop.
 */
export function loadCountryScopedSkills(schemaPath: string = DEFAULT_SCHEMA_PATH): Record<string, string> {
  const schema = JSON.parse(readFileSync(schemaPath, "utf8")) as {
    country_scoped_assets?: { skills?: Record<string, string> };
  };
  return schema.country_scoped_assets?.skills ?? {};
}

/** Repo-relative path of a skill's delivered lifecycle record. */
export function skillLifecycleRecordRel(skillName: string): string {
  return `${SKILL_LIFECYCLE_RECORD_PREFIX}${skillName}.md`;
}

/**
 * Inverse of skillLifecycleRecordRel: the skill name a record path belongs to,
 * or null when the path is not a per-skill record (sub-paths, other dirs,
 * non-.md files).
 */
export function skillNameFromLifecycleRecordRel(rel: string): string | null {
  const normalized = rel.replace(/\\/g, "/");
  if (!normalized.startsWith(SKILL_LIFECYCLE_RECORD_PREFIX) || !normalized.endsWith(".md")) return null;
  const name = normalized.slice(SKILL_LIFECYCLE_RECORD_PREFIX.length, -".md".length);
  if (!name || name.includes("/")) return null;
  return name;
}

/**
 * Registry skills whose lifecycle record must NOT be delivered for
 * `targetCountry` ("none"/"" = region-neutral → every scoped record withheld).
 *
 * `manifestSkills` carries the project's variant.json
 * `skill_manifest.variant_specific` names — a declared skill is an adopted
 * asset, so its record is kept (the same KEEP rule the skill-directory prune
 * applies).
 */
export function countryScopedSkillRecordWithholding(
  registrySkills: Record<string, string>,
  targetCountry: string,
  manifestSkills: ReadonlySet<string> = new Set(),
): Array<{ skill: string; scopedCountry: string; rel: string }> {
  const withheld: Array<{ skill: string; scopedCountry: string; rel: string }> = [];
  for (const [skill, scopedCountry] of Object.entries(registrySkills)) {
    if (!isPrunedForCountry(targetCountry, scopedCountry)) continue; // country matches — keep
    if (manifestSkills.has(skill)) continue; // adopted by the project — keep
    withheld.push({ skill, scopedCountry, rel: skillLifecycleRecordRel(skill) });
  }
  return withheld;
}
