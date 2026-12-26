/** Reads a team from `templates/`: agents (with `extends:` resolved), their skills and the
 * script bundle. Repository governance does not apply in a web chat and is removed by a fixed
 * list of section headings, never by a model. */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { manifestOfFiles, type Manifest } from "../workspace/manifest";

export interface TeamAgent {
  source: string;
  name: string;
  description: string;
  instructions: string;
  skills: string[];
  lead: boolean;
}
export interface TeamFile {
  path: string;
  content: Uint8Array;
}
export interface TeamSkill {
  source: string;
  name: string;
  description: string;
  body: string;
  files: TeamFile[];
}
export interface Team {
  variant: string;
  agents: TeamAgent[];
  skills: TeamSkill[];
  bundle: Manifest;
  bundleFiles: TeamFile[];
  warnings: string[];
}

export const MAX_DESCRIPTION = 1024;
export const WARN_DESCRIPTION = 250;
const MAX_SKILL_BODY = 100_000;
const MAX_SKILL_FILE_BYTES = 10 * 1024 * 1024;
/** `endpoints.agents.maxSubagents` of docker/librechat/librechat.yaml. */
export const MAX_SUBAGENTS = 30;
/** The one agent of a team that no template names: the lead gives it a role at run time. */
const WORKER = "worker";
const WORKER_DESCRIPTION = "General worker for a task that no specialist fits. Give it the role, the goal, the limits and the expected output.";

/** Level-2 sections that only make sense inside the repository. Reviewed list. */
export const REMOVED_SECTIONS = [
  "pm-only invocation",
  "dispatch protocol",
  "meeting participation",
  "output destination",
  "required tools",
  "your tools",
  "allowed tools",
];
const GOVERNANCE_RE = /\/sync\b|PM Gateway|memlog/;

const PREAMBLES = join(import.meta.dir, "preambles");
const preamble = (name: string) => readFileSync(join(PREAMBLES, name), "utf8").trim();

function parse(path: string): { meta: Record<string, unknown>; body: string } {
  const text = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  const m = text.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)([\s\S]*)$/);
  if (!m) throw new Error(`${path}: no frontmatter`);
  const meta = Bun.YAML.parse(m[1]);
  if (typeof meta !== "object" || meta === null || Array.isArray(meta)) throw new Error(`${path}: the frontmatter is not a mapping`);
  return { meta: meta as Record<string, unknown>, body: m[2].trim() };
}

/** Removes the listed sections and HTML comments. Headings inside code fences do not count. */
export function stripGovernance(body: string): string {
  const out: string[] = [];
  let fenced = false;
  let skipping = false;
  // Repeat until stable: removing one comment can join the text around it into another.
  let text = body;
  let previous: string;
  do {
    previous = text;
    text = text.replace(/<!--[\s\S]*?-->/g, "");
  } while (text !== previous);
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = !fenced && line.match(/^(#{1,2})\s+(.*)$/);
    if (heading) {
      const title = heading[2].replace(/^[^\p{L}\p{N}]+/u, "").replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase();
      skipping = heading[1] === "##" && REMOVED_SECTIONS.includes(title);
    }
    if (!skipping) out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function description(meta: Record<string, unknown>, what: string, warnings: string[]): string {
  const value = typeof meta.description === "string" ? meta.description.replace(/\s+/g, " ").trim() : "";
  if (!value) throw new Error(`${what}: no description`);
  if (value.length > MAX_DESCRIPTION) throw new Error(`${what}: the description has ${value.length} characters; the limit is ${MAX_DESCRIPTION}`);
  if (value.length > WARN_DESCRIPTION) {
    warnings.push(`${what}: the description has ${value.length} characters; the model sees the first ${WARN_DESCRIPTION}`);
  }
  return value;
}

/** Every regular file below `dir`, sorted. Links are refused. */
function filesBelow(dir: string, skip: (name: string, isDir: boolean) => boolean, prefix = ""): TeamFile[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((d) => {
      const path = prefix ? `${prefix}/${d.name}` : d.name;
      if (d.name.startsWith(".") || d.name === "__pycache__" || d.name === "node_modules" || skip(d.name, d.isDirectory())) return [];
      if (d.isSymbolicLink()) throw new Error(`${join(dir, path)}: symbolic links are not allowed`);
      if (d.isDirectory()) return filesBelow(dir, skip, path);
      return d.isFile() ? [{ path, content: new Uint8Array(readFileSync(join(dir, path))) }] : [];
    });
}

function readSkill(templates: string, variant: string, name: string, warnings: string[]): TeamSkill | null {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error(`skill name not allowed: ${name}`);
  for (const owner of [variant, "common"]) {
    const dir = join(templates, owner, "skills", name);
    if (!existsSync(join(dir, "SKILL.md"))) continue;
    const source = `${owner}/skills/${name}`;
    const { meta, body } = parse(join(dir, "SKILL.md"));
    if (!body) throw new Error(`${source}: empty skill body`);
    if (body.length > MAX_SKILL_BODY) throw new Error(`${source}: the body is above ${MAX_SKILL_BODY} characters`);
    const files = filesBelow(dir, () => false).filter((f) => f.path !== "SKILL.md");
    for (const f of files) {
      if (!/^[a-zA-Z0-9._\-/]+$/.test(f.path)) throw new Error(`${source}: LibreChat does not accept the file name ${f.path}`);
      if (f.content.length > MAX_SKILL_FILE_BYTES) throw new Error(`${source}: ${f.path} is above 10 MiB`);
    }
    return { source, name, description: description(meta, source, warnings), body, files };
  }
  return null;
}

/** An agent file with its `extends:` target: the variant frontmatter wins, the inherited body is
 * used when the variant body is empty. One level only. */
function readAgentFile(templates: string, path: string, lead: boolean): { meta: Record<string, unknown>; body: string } {
  const own = parse(path);
  if (own.meta.extends === undefined) return own;
  const target = resolve(dirname(path), String(own.meta.extends));
  const inside = (p: string, root: string) => p.startsWith(root + sep);
  if (!inside(target, templates) || !existsSync(target) || !inside(realpathSync(target), realpathSync(templates))) {
    throw new Error(`${path}: extends a file outside templates/ or one that does not exist`);
  }
  const base = parse(target);
  // The inherited PM body is repository governance; the lead preamble replaces it.
  if (lead) return { meta: { ...base.meta, ...own.meta }, body: own.body };
  if (!own.body && base.meta.extends !== undefined) throw new Error(`${path}: extends is resolved one level only`);
  return { meta: { ...base.meta, ...own.meta }, body: own.body || base.body };
}

export async function readTeam(templatesDir: string, variant: string): Promise<Team> {
  const templates = resolve(templatesDir);
  if (!/^co-[a-z0-9-]{1,40}$/.test(variant)) throw new Error(`not a team name: ${variant}`);
  const agentDir = join(templates, variant, "agents");
  if (!existsSync(join(agentDir, "pm.md"))) throw new Error(`${variant}: no agents/pm.md`);
  const warnings: string[] = [];

  const agents: TeamAgent[] = readdirSync(agentDir)
    .filter((f) => f.endsWith(".md") && !/^README/i.test(f))
    .sort()
    .map((file) => {
      const source = `${variant}/agents/${file}`;
      const lead = file === "pm.md";
      const { meta, body } = readAgentFile(templates, join(agentDir, file), lead);
      const name = typeof meta.name === "string" ? meta.name : file.slice(0, -3);
      if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error(`${source}: agent name not allowed: ${name}`);
      const stripped = stripGovernance(body);
      if (!lead && !stripped) throw new Error(`${source}: empty instruction body`);
      const hit = stripped.split("\n").find((l) => GOVERNANCE_RE.test(l));
      if (hit) throw new Error(`${source}: repository governance text left in the instructions: ${hit.trim().slice(0, 120)}`);
      const required = meta.required_skills ?? [];
      if (!Array.isArray(required) || !required.every((s) => typeof s === "string")) throw new Error(`${source}: required_skills must be a list`);
      return {
        source,
        name,
        description: description(meta, source, warnings),
        instructions: [preamble(lead ? "lead.md" : "specialist.md"), stripped].filter(Boolean).join("\n\n"),
        skills: required as string[],
        lead,
      };
    });

  if (agents.some((a) => a.name === WORKER)) {
    throw new Error(`${variant}: a template agent is named "${WORKER}", which the converter needs for the general worker; rename that agent`);
  }
  agents.push({
    source: `${variant}/${WORKER}`,
    name: WORKER,
    description: WORKER_DESCRIPTION,
    instructions: [preamble("specialist.md"), preamble("worker.md")].join("\n\n"),
    skills: [],
    lead: false,
  });
  if (agents.length - 1 > MAX_SUBAGENTS) {
    throw new Error(`${variant}: ${agents.length - 1} subagents with the general worker, above maxSubagents (${MAX_SUBAGENTS}); raise it in librechat.yaml and in this converter`);
  }

  const lead = agents.find((a) => a.lead)!;
  const roster = agents.filter((a) => !a.lead).map((a) => `- \`${a.name}\`: ${a.description}`);
  if (roster.length) lead.instructions += `\n\n## Team\n\n${roster.join("\n")}`;

  const skillDir = join(templates, variant, "skills");
  const own = existsSync(skillDir)
    ? readdirSync(skillDir, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(skillDir, d.name, "SKILL.md"))).map((d) => d.name)
    : [];
  const names = [...new Set([...own.sort(), ...agents.flatMap((a) => a.skills)])];
  const skills = names.map((name) => {
    const skill = readSkill(templates, variant, name, warnings);
    if (!skill) throw new Error(`${agents.find((a) => a.skills.includes(name))!.source}: required skill not found: ${name}`);
    return skill;
  });

  const bundleFiles = ["scripts", "python"].flatMap((top) => {
    const dir = join(templates, variant, top);
    if (!existsSync(dir)) return [];
    const isTest = (name: string, isDir: boolean) => (isDir ? name === "tests" : /\.test\.[cm]?[jt]s$/.test(name));
    return filesBelow(dir, isTest).map((f) => ({ path: relative(join(templates, variant), join(dir, f.path)).split(sep).join("/"), content: f.content }));
  });

  return { variant, agents, skills, bundle: manifestOfFiles(variant, bundleFiles), bundleFiles, warnings };
}
