/** Plan and apply: template team -> LibreChat objects plus the script bundle. An object is
 * written only when its source changed; a manual edit in LibreChat is reported and kept. */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildManifest } from "../workspace/manifest";
import { LibreChatError, MAX_SKILL_TEXT_BYTES, type AgentDetail, type AgentPayload, type LibreChatClient, type SkillDetail } from "./librechat";
import type { Team, TeamAgent, TeamSkill } from "./template";

export type ObjectKind = "agent" | "skill" | "bundle";
export interface RemoteObject {
  kind: ObjectKind;
  id: string;
  name: string;
  version: number;
  contentHash: string;
  skill?: SkillDetail;
}
export interface StateEntry {
  id: string;
  version: number;
  sourceHash: string;
  /** "" while an object is only partly written: the next run finishes it. */
  contentHash: string;
  /** Skill files that were uploaded: path -> sha256. */
  files?: Record<string, string>;
}
export interface SyncState {
  variant: string;
  objects: Record<string, StateEntry>; // key: source path
}
export interface Change {
  /** "unadopted": an object of that name exists that this state file does not record. */
  op: "create" | "update" | "remove" | "edited" | "same" | "unadopted";
  kind: ObjectKind;
  source: string;
  name: string;
  remote?: RemoteObject;
}
export interface AgentSettings {
  provider: string;
  model: string;
  mcpServer: string;
  maxContextTokens: number;
}
export interface ApplyOptions {
  remove: boolean;
  forceEdited: boolean;
  settings: AgentSettings;
  /** Workspace data dir, for the script bundle. */
  dataDir: string;
  /** Called after each object, so an interrupted run can continue. */
  save?: (state: SyncState) => void;
}

const RECURSION_LIMIT = 100;
const sha256 = (data: string | Uint8Array) => new Bun.CryptoHasher("sha256").update(data).digest("hex");
const hashOf = (value: unknown) => sha256(JSON.stringify(value));

export const bundleSource = (variant: string) => `${variant}/bundle`;
export const remoteName = (team: Team, name: string) => `${team.variant}-${name}`;

/** Backticked names of team skills and agents get the prefix that LibreChat objects carry. */
function rename(team: Team, text: string): string {
  const known = new Set([...team.skills.map((s) => s.name), ...team.agents.map((a) => a.name)]);
  return text.replace(/`([a-z0-9-]+)`/g, (m, name) => (known.has(name) ? `\`${remoteName(team, name)}\`` : m));
}

const skillSource = (team: Team, s: TeamSkill) => ({ name: remoteName(team, s.name), description: s.description, body: s.body });
const skillSourceHash = (team: Team, s: TeamSkill) =>
  hashOf([skillSource(team, s), s.files.map((f) => [f.path, sha256(f.content)])]);

/** Lead last: it refers to the specialists. */
const agentOrder = (team: Team) => [...team.agents].sort((a, b) => Number(a.lead) - Number(b.lead));

function agentPayload(team: Team, a: TeamAgent, settings: AgentSettings, idOf: (source: string) => string | undefined): AgentPayload {
  const skills = a.skills.map((name) => {
    const source = team.skills.find((s) => s.name === name)!.source;
    return idOf(source) ?? `missing:${source}`;
  });
  const members = a.lead ? team.agents.filter((x) => !x.lead).map((x) => idOf(x.source) ?? `missing:${x.source}`) : [];
  return {
    name: remoteName(team, a.name),
    description: a.description,
    instructions: rename(team, a.instructions),
    provider: settings.provider,
    model: settings.model,
    model_parameters: { maxContextTokens: settings.maxContextTokens },
    tools: [`sys__all__sys_mcp_${settings.mcpServer}`],
    skills,
    // Enabled with an empty list would mean every skill.
    skills_enabled: skills.length > 0,
    subagents: members.length ? { enabled: true, allowSelf: false, agent_ids: members } : { enabled: false },
    recursion_limit: RECURSION_LIMIT,
  };
}

export function skillContentHash(s: SkillDetail): string {
  return hashOf([s.name, s.description, s.body, s.files.map((f) => [f.path, f.sha256]).sort()]);
}

export function agentContentHash(a: AgentDetail): string {
  return hashOf([
    a.name,
    a.description,
    a.instructions,
    a.provider,
    a.model,
    a.skills ?? [],
    a.subagents?.enabled ? (a.subagents.agent_ids ?? []) : [],
    a.tools ?? [],
    a.model_parameters?.maxContextTokens ?? null,
  ]);
}

/** Skill files that the management API cannot take. Checked before anything is written. */
export function unsendableFiles(team: Team): string[] {
  return team.skills.flatMap((s) =>
    s.files.filter((f) => textOf(f.content) === null).map((f) => `${s.source}/${f.path}`),
  );
}

function textOf(content: Uint8Array): string | null {
  if (content.length > MAX_SKILL_TEXT_BYTES || content.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(content);
  } catch {
    return null;
  }
}

/** The LibreChat objects of this account that belong to the team, and the installed bundle. */
export async function loadRemote(client: LibreChatClient, team: Team, state: SyncState, dataDir: string): Promise<RemoteObject[]> {
  const prefix = `${team.variant}-`;
  // The management answers name no author: an object belongs to the team by its recorded id or
  // its prefixed name, among those that the service account may see.
  const known = new Set(Object.values(state.objects).map((o) => o.id));
  const mine = (o: { id: string; name: string }) => known.has(o.id) || o.name.startsWith(prefix);
  const remote: RemoteObject[] = [];
  for (const s of (await client.listSkills()).filter(mine)) {
    const skill = await client.getSkill(s.id);
    if (skill) remote.push({ kind: "skill", id: skill.id, name: skill.name, version: skill.version, contentHash: skillContentHash(skill), skill });
  }
  for (const a of (await client.listAgents()).filter(mine)) {
    const agent = await client.getAgent(a.id);
    if (!agent) continue;
    remote.push({ kind: "agent", id: agent.id, name: agent.name, version: agent.version ?? 1, contentHash: agentContentHash(agent) });
  }
  const pointer = join(dataDir, "teams", team.variant, "current");
  if (existsSync(pointer)) {
    const hash = readFileSync(pointer, "utf8").trim();
    remote.push({ kind: "bundle", id: hash, name: team.variant, version: 1, contentHash: hash });
  }
  return remote;
}

/** An object is the team's when its id is recorded. A matching name alone proves nothing, so
 * such an object is taken over only with `adopt`. */
export function planSync(team: Team, state: SyncState, remote: RemoteObject[], settings: AgentSettings, adopt = false): Change[] {
  const named = (kind: ObjectKind, name: string) => remote.find((r) => r.kind === kind && r.name === name);
  const find = (kind: ObjectKind, source: string, name: string) =>
    remote.find((r) => r.kind === kind && r.id === state.objects[source]?.id) ?? (adopt ? named(kind, name) : undefined);
  const ids = new Map<string, string>();
  for (const s of team.skills) {
    const r = find("skill", s.source, remoteName(team, s.name));
    if (r) ids.set(s.source, r.id);
  }
  for (const a of team.agents) {
    const r = find("agent", a.source, remoteName(team, a.name));
    if (r) ids.set(a.source, r.id);
  }
  const wasEdited = (entry: StateEntry | undefined, r: RemoteObject) =>
    !!entry && entry.id === r.id && entry.contentHash !== "" && entry.contentHash !== r.contentHash;

  const compare = (kind: ObjectKind, source: string, name: string, sourceHash: string): Change => {
    const entry = state.objects[source];
    const r = find(kind, source, name);
    const change = (op: Change["op"]): Change => ({ op, kind, source, name, remote: r });
    if (!r) return named(kind, name) ? { op: "unadopted", kind, source, name, remote: named(kind, name) } : change("create");
    if (wasEdited(entry, r)) return change("edited");
    return change(entry?.id === r.id && entry.sourceHash === sourceHash ? "same" : "update");
  };

  const installed = remote.find((r) => r.kind === "bundle");
  const plan: Change[] = [
    {
      op: !installed ? "create" : installed.id === team.bundle.bundleHash ? "same" : "update",
      kind: "bundle",
      source: bundleSource(team.variant),
      name: team.variant,
      remote: installed,
    },
    ...team.skills.map((s) => compare("skill", s.source, remoteName(team, s.name), skillSourceHash(team, s))),
    ...agentOrder(team).map((a) =>
      compare("agent", a.source, remoteName(team, a.name), hashOf(agentPayload(team, a, settings, (src) => ids.get(src)))),
    ),
  ];

  const sources = new Set([bundleSource(team.variant), ...team.skills.map((s) => s.source), ...team.agents.map((a) => a.source)]);
  const gone = Object.entries(state.objects)
    .filter(([source]) => !sources.has(source))
    .flatMap(([source, entry]): Change[] => {
      const r = remote.find((x) => x.kind !== "bundle" && x.id === entry.id);
      return r ? [{ op: wasEdited(entry, r) ? "edited" : "remove", kind: r.kind, source, name: r.name, remote: r }] : [];
    });
  // Agents go before the skills they use.
  return [...plan, ...gone.sort((a, b) => a.kind.localeCompare(b.kind))];
}

/** Writes `<D>/teams/<variant>/<hash>/` once and points `current` at it. An existing folder is
 * checked, never changed. */
async function installBundle(dataDir: string, team: Team): Promise<void> {
  const root = join(dataDir, "teams", team.variant);
  const dir = join(root, team.bundle.bundleHash);
  const makeDir = (path: string) => {
    mkdirSync(path, { recursive: true });
    // The tool user reads the mounted bundle, whatever the umask of the operator is.
    chmodSync(path, 0o755);
  };
  const write = (path: string, content: string | Uint8Array) => {
    writeFileSync(path, content);
    chmodSync(path, 0o644);
  };
  makeDir(root);
  if (existsSync(dir)) {
    if ((await buildManifest(dir, team.variant)).bundleHash !== team.bundle.bundleHash) {
      throw new Error(`the installed bundle ${dir} was changed; remove it by hand and run again`);
    }
  } else {
    const staging = join(root, `.tmp-${crypto.randomUUID()}`);
    try {
      makeDir(staging);
      for (const f of team.bundleFiles) {
        const parts = dirname(f.path).split("/");
        parts.forEach((_, i) => makeDir(join(staging, ...parts.slice(0, i + 1))));
        write(join(staging, f.path), f.content);
      }
      write(join(staging, "manifest.json"), JSON.stringify(team.bundle, null, 2));
      renameSync(staging, dir);
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }
  const pointer = join(root, `.current-${crypto.randomUUID()}`);
  write(pointer, team.bundle.bundleHash);
  renameSync(pointer, join(root, "current"));
}

async function applySkill(c: Change, team: Team, state: SyncState, client: LibreChatClient, save: () => void): Promise<void> {
  const skill = team.skills.find((s) => s.source === c.source)!;
  const want = skillSource(team, skill);
  const previous = state.objects[c.source];
  // A forced overwrite of a manual edit cannot know which files were touched: upload all.
  const uploaded = c.op === "edited" || c.op === "create" || previous?.id !== c.remote?.id ? {} : { ...previous?.files };
  let have = c.remote?.skill;
  let id: string;
  const pending = (version: number) => {
    state.objects[c.source] = { id, version, sourceHash: "", contentHash: "", files: uploaded };
    save();
  };
  if (!have) {
    const made = await client.createSkill(want);
    id = made.id;
    pending(made.version);
  } else {
    id = have.id;
    if (have.name !== want.name || have.description !== want.description || have.body !== want.body) {
      try {
        await client.updateSkill(id, have.version, want);
      } catch (e) {
        if (!(e instanceof LibreChatError && e.status === 409)) throw e;
        const fresh = await client.getSkill(id);
        throw new Error(`409 conflict on skill ${want.name}: it changed during this run (now version ${fresh?.version}). Run again.`);
      }
    }
    pending(have.version);
  }
  for (const f of have?.files ?? []) {
    if (!skill.files.some((x) => x.path === f.path)) await client.deleteSkillFile(id, f.path);
  }
  for (const f of skill.files) {
    const hash = sha256(f.content);
    if (uploaded[f.path] === hash && have?.files.some((x) => x.path === f.path)) continue;
    await client.putSkillFile(id, f.path, textOf(f.content)!);
    uploaded[f.path] = hash;
    save();
  }
  have = (await client.getSkill(id))!;
  state.objects[c.source] = {
    id,
    version: have.version,
    sourceHash: skillSourceHash(team, skill),
    contentHash: skillContentHash(have),
    files: Object.fromEntries(skill.files.map((f) => [f.path, sha256(f.content)])),
  };
  save();
}

async function applyAgent(c: Change, payload: AgentPayload, state: SyncState, client: LibreChatClient, save: () => void): Promise<void> {
  let id = c.remote?.id;
  if (id) await client.updateAgent(id, payload);
  else id = (await client.createAgent(payload)).id;
  state.objects[c.source] = { id, version: 1, sourceHash: "", contentHash: "" };
  save();
  const now = (await client.getAgent(id))!;
  // LibreChat drops a tool of a server it does not know, and skills the account cannot see.
  const lost = payload.tools.filter((t) => !now.tools?.includes(t));
  if (lost.length) throw new Error(`LibreChat did not keep ${lost.join(", ")} on ${payload.name}: check that this MCP server is configured`);
  if ((now.skills ?? []).length !== payload.skills.length) throw new Error(`LibreChat did not keep the skills of ${payload.name}`);
  state.objects[c.source] = { id, version: now.version ?? 1, sourceHash: hashOf(payload), contentHash: agentContentHash(now) };
  save();
}

/** What the management API lets the converter check after a run: every object of the team
 * exists, and the lead names every specialist. Group access is not part of it. */
export async function verifyTeam(team: Team, state: SyncState, client: LibreChatClient): Promise<string[]> {
  const problems: string[] = [];
  for (const s of team.skills) {
    const id = state.objects[s.source]?.id;
    if (!id || !(await client.getSkill(id))) problems.push(`skill ${remoteName(team, s.name)} is missing`);
  }
  const ids = new Map<string, AgentDetail>();
  for (const a of agentOrder(team)) {
    const id = state.objects[a.source]?.id;
    const agent = id ? await client.getAgent(id) : null;
    if (agent) ids.set(a.source, agent);
    else problems.push(`agent ${remoteName(team, a.name)} is missing`);
  }
  const lead = ids.get(team.agents.find((a) => a.lead)!.source);
  for (const a of team.agents.filter((x) => !x.lead)) {
    const id = state.objects[a.source]?.id;
    if (lead && id && !lead.subagents?.agent_ids?.includes(id)) problems.push(`the lead does not name ${remoteName(team, a.name)}`);
  }
  return problems;
}

export async function applySync(plan: Change[], team: Team, state: SyncState, client: LibreChatClient, opts: ApplyOptions): Promise<SyncState> {
  if (plan.some((c) => c.op === "unadopted")) throw new Error("the plan holds objects that are not adopted; nothing was written");
  const next: SyncState = { variant: state.variant, objects: structuredClone(state.objects) };
  const save = () => opts.save?.(next);
  const writes = (c: Change) => c.op === "create" || c.op === "update" || (c.op === "edited" && opts.forceEdited);
  const sources = new Set([bundleSource(team.variant), ...team.skills.map((s) => s.source), ...team.agents.map((a) => a.source)]);
  // Entries whose source and remote object are both gone.
  for (const source of Object.keys(next.objects)) {
    if (!sources.has(source) && !plan.some((c) => c.source === source)) delete next.objects[source];
  }

  for (const c of plan) {
    if (!sources.has(c.source)) continue;
    if (c.kind === "bundle") {
      if (c.op !== "same") await installBundle(opts.dataDir, team);
      const hash = team.bundle.bundleHash;
      next.objects[c.source] = { id: hash, version: 1, sourceHash: hash, contentHash: hash };
      save();
    } else if (c.kind === "skill") {
      if (writes(c)) await applySkill(c, team, next, client, save);
    } else {
      const agent = team.agents.find((a) => a.source === c.source)!;
      const payload = agentPayload(team, agent, opts.settings, (source) => next.objects[source]?.id);
      // "same" at plan time, but an object it refers to was created again since.
      const stale = c.op === "same" && next.objects[c.source]?.sourceHash !== hashOf(payload);
      if (writes(c) || stale) await applyAgent(c, payload, next, client, save);
    }
  }

  for (const c of plan) {
    if (sources.has(c.source) || !opts.remove || (c.op === "edited" && !opts.forceEdited)) continue;
    if (c.kind === "agent") await client.deleteAgent(c.remote!.id);
    else await client.deleteSkill(c.remote!.id);
    delete next.objects[c.source];
    save();
  }

  return next;
}
