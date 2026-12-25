// @version 1.0.0
/**
 * Conditions under which a scaffolded project differs from this repository (co-newbiz variant template).
 * A scaffold carries no decision history (docs/adr, docs/designs), and a project created without a target
 * country has none of the Korea-scoped common skills (workspace registry: country_scoped_assets).
 */
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const KOREA_SCOPED_SKILLS = new Set(["k-dart", "k-ecos", "k-kosis", "k-krx", "k-law", "k-opendata"]);

/** True when this checkout holds numbered ADRs; a scaffolded project has at most the folder README. */
export function hasAdrHistory(): boolean {
  const dir = join(ROOT, "docs", "adr");
  return existsSync(dir) && readdirSync(dir).some((name) => /^\d{4}-/.test(name));
}

/** True when `skill` is absent because the project was created without a target country. */
export function isAbsentByCountry(skill: string): boolean {
  return (
    KOREA_SCOPED_SKILLS.has(skill) &&
    !existsSync(join(ROOT, "docs", "countries", "ACTIVE.md")) &&
    !existsSync(join(ROOT, "skills", skill))
  );
}
