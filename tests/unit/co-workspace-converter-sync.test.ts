import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { main } from "../../services/co-workspace/scripts/convert-team";
import { clientCredentials, CONVERTER_USER_AGENT, secureUrl } from "../../services/co-workspace/src/converter/librechat";
import { loadWorkspaceConfig } from "../../services/co-workspace/src/workspace/config";
import { loadTeam, verifyBundle } from "../../services/co-workspace/src/workspace/manifest";
import { FAKE_CLIENT, fakeLibreChat } from "./co-workspace-converter-fake-librechat";

const dirs: string[] = [];
let lc: ReturnType<typeof fakeLibreChat>;
let root: string;
let data: string;
const put = (path: string, content: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
};
const SKILL = (text: string) => `---\nname: draft\ndescription: Drafting.\n---\n${text}\n`;

beforeEach(() => {
  lc?.stop();
  lc = fakeLibreChat();
  const tmp = mkdtempSync(join(tmpdir(), "cows-sync-"));
  dirs.push(tmp);
  root = join(tmp, "templates");
  data = join(tmp, "data");
  put("co-x/agents/pm.md", "---\nname: pm\ndescription: Leads.\n---\n");
  put("co-x/agents/writer.md", "---\nname: writer\ndescription: Writes.\nrequired_skills: [draft]\n---\n## Role\n\nUse `draft` to write.\n");
  put("co-x/agents/reader.md", "---\nname: reader\ndescription: Reads.\n---\n## Role\n\nRead.\n");
  put("co-x/skills/draft/SKILL.md", SKILL("Draft well."));
  put("co-x/skills/draft/references/a.md", "A");
  put("co-x/scripts/co-x/run.ts", "console.log(1)\n");
});
afterAll(() => {
  lc?.stop();
  dirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
});

const env = () => ({
  LIBRECHAT_URL: lc.url,
  LIBRECHAT_TOKEN_URL: `${lc.url}/token`,
  LIBRECHAT_CLIENT_ID: FAKE_CLIENT.id,
  LIBRECHAT_CLIENT_SECRET: FAKE_CLIENT.secret,
  LIBRECHAT_AGENT_PROVIDER: "mock",
  LIBRECHAT_AGENT_MODEL: "mock-model",
  TEMPLATES_DIR: root,
  WORKSPACE_DATA_DIR: data,
});
async function convert(...flags: string[]) {
  const lines: string[] = [];
  const code = await main(["co-x", ...flags], env(), (l) => lines.push(l));
  return { code, out: lines.join("\n") };
}
const agentNamed = (name: string) => [...lc.agents.values()].find((a) => a.name === name)!;
const skillNamed = (name: string) => [...lc.skills.values()].find((s) => s.name === name)!;
const GROUP = "consultants";

describe("convert-team", () => {
  test("without --apply it prints the plan and writes nothing", async () => {
    const r = await convert();
    expect(r.code).toBe(0);
    expect(r.out).toContain("create");
    expect(lc.writes).toEqual([]);
    expect(existsSync(data)).toBe(false);
  });

  test("apply creates prefixed skills and agents, the lead last, and installs the bundle", async () => {
    const r = await convert("--apply");
    expect(r.code).toBe(0);
    const skill = skillNamed("co-x-draft");
    expect([...skill.files.keys()]).toEqual(["references/a.md"]);
    const writer = agentNamed("co-x-writer");
    expect(writer.skills).toEqual([skill.id]);
    expect(writer.skills_enabled).toBe(true);
    expect(writer.instructions).toContain("`co-x-draft`");
    expect(writer.tools).toEqual(["sys__all__sys_mcp_workspace-co-x"]);
    expect(writer.model_parameters).toEqual({ maxContextTokens: 128000 });
    expect(agentNamed("co-x-reader").skills_enabled).toBe(false);
    const lead = agentNamed("co-x-pm");
    const worker = agentNamed("co-x-worker");
    expect(worker.subagents).toEqual({ enabled: false });
    expect(worker.skills).toEqual([]);
    expect(worker.tools).toEqual(writer.tools);
    expect(worker.model).toBe(writer.model);
    expect(lead.subagents).toEqual({ enabled: true, allowSelf: false, agent_ids: [agentNamed("co-x-reader").id, writer.id, worker.id] });
    const state = JSON.parse(readFileSync(join(data, "teams/co-x/sync-state.json"), "utf8"));
    expect(state.objects["co-x/worker"].id).toBe(worker.id);
    const creates = lc.writes.filter((w) => w === "POST /skills" || w === "POST /agents");
    expect(creates).toEqual(["POST /skills", "POST /agents", "POST /agents", "POST /agents", "POST /agents"]);
    // The server refuses a data path with ':', so this check cannot run on a Windows drive path.
    if (process.platform !== "win32") {
      const team = loadTeam({ ...loadWorkspaceConfig({ WORKSPACE_SERVICE_TOKEN: "t".repeat(32), WORKSPACE_LINK_KEY: "k".repeat(32), WORKSPACE_DATA_DIR: data, WORKSPACE_VARIANTS: "co-x" }) }, "co-x")!;
      await verifyBundle(team.dir, team.manifest, "scripts/co-x/run.ts");
    }
  });

  test("a second run without a source change makes zero writes", async () => {
    await convert("--apply");
    lc.writes.length = 0;
    const r = await convert("--apply");
    expect(r.code).toBe(0);
    expect(lc.writes).toEqual([]);
  });

  test("a changed skill updates in place and keeps its id; a changed script gets a new folder", async () => {
    await convert("--apply");
    const id = skillNamed("co-x-draft").id;
    const writer = agentNamed("co-x-writer").id;
    const old = readFileSync(join(data, "teams/co-x/current"), "utf8");
    put("co-x/skills/draft/SKILL.md", SKILL("Draft better."));
    rmSync(join(root, "co-x/skills/draft/references/a.md"));
    put("co-x/skills/draft/references/b.md", "B");
    put("co-x/scripts/co-x/run.ts", "console.log(2)\n");
    expect((await convert("--apply")).code).toBe(0);
    expect(skillNamed("co-x-draft").id).toBe(id);
    expect(skillNamed("co-x-draft").body).toContain("Draft better.");
    expect([...skillNamed("co-x-draft").files.keys()]).toEqual(["references/b.md"]);
    expect(agentNamed("co-x-writer").id).toBe(writer);
    const now = readFileSync(join(data, "teams/co-x/current"), "utf8");
    expect(now).not.toBe(old);
    expect(readFileSync(join(data, "teams/co-x", old, "scripts/co-x/run.ts"), "utf8")).toBe("console.log(1)\n");
  });

  test("a manual edit is reported as edited and overwritten only with --force-edited", async () => {
    await convert("--apply");
    agentNamed("co-x-writer").instructions = "changed by hand";
    skillNamed("co-x-draft").body = "changed by hand";
    lc.writes.length = 0;
    const r = await convert("--apply");
    expect(r.out).toMatch(/edited\s+agent\s+co-x-writer/);
    expect(r.out).toMatch(/edited\s+skill\s+co-x-draft/);
    expect(lc.writes).toEqual([]);
    expect(agentNamed("co-x-writer").instructions).toBe("changed by hand");
    await convert("--apply", "--force-edited");
    expect(agentNamed("co-x-writer").instructions).toContain("`co-x-draft`");
    expect(skillNamed("co-x-draft").body).toContain("Draft well.");
  });

  test("a source that disappeared is reported, and deleted only with --remove", async () => {
    await convert("--apply");
    rmSync(join(root, "co-x/agents/reader.md"));
    const r = await convert("--apply");
    expect(r.out).toMatch(/remove\s+agent\s+co-x-reader/);
    expect(agentNamed("co-x-reader")).toBeDefined();
    expect(agentNamed("co-x-pm").subagents.agent_ids).toEqual([agentNamed("co-x-writer").id, agentNamed("co-x-worker").id]);
    expect((await convert("--apply", "--remove")).code).toBe(0);
    expect(agentNamed("co-x-reader")).toBeUndefined();
    expect((await convert()).out).not.toContain("reader");
  });

  for (const [what, pattern] of [
    ["a file upload", /PUT \/skills\/\w+\/files/],
    ["an agent create", /POST \/agents$/],
  ] as const) {
    test(`after a failure at ${what} the next run finishes without duplicates`, async () => {
      lc.control.failOnce = pattern;
      expect((await convert("--apply")).code).toBe(1);
      const r = await convert("--apply");
      expect(r.code).toBe(0);
      expect(r.out).not.toContain("edited");
      expect(lc.skills.size).toBe(1);
      expect([...lc.agents.values()].map((a) => a.name).sort()).toEqual(["co-x-pm", "co-x-reader", "co-x-worker", "co-x-writer"]);
      expect([...skillNamed("co-x-draft").files.keys()]).toEqual(["references/a.md"]);
    });
  }

  test("a lost state file does not create duplicates: names are adopted only with --adopt", async () => {
    await convert("--apply");
    rmSync(join(data, "teams/co-x/sync-state.json"));
    lc.writes.length = 0;
    const refused = await convert("--apply");
    expect(refused.code).toBe(1);
    expect(refused.out).toContain("--adopt");
    expect(refused.out).toContain("co-x-writer");
    expect(lc.writes).toEqual([]);
    expect((await convert("--apply", "--adopt")).code).toBe(0);
    expect(lc.agents.size).toBe(4);
    expect(lc.skills.size).toBe(1);
  });

  test("an object with a team's name that the converter did not make is never overwritten without --adopt", async () => {
    await convert("--apply");
    const writer = agentNamed("co-x-writer");
    const state = JSON.parse(readFileSync(join(data, "teams/co-x/sync-state.json"), "utf8"));
    delete state.objects["co-x/agents/writer.md"];
    writeFileSync(join(data, "teams/co-x/sync-state.json"), JSON.stringify(state));
    writer.instructions = "somebody else's";
    lc.writes.length = 0;
    const r = await convert("--apply", "--force-edited", "--remove");
    expect(r.code).toBe(1);
    expect(lc.writes).toEqual([]);
    expect(agentNamed("co-x-writer").instructions).toBe("somebody else's");
  });

  test("a 409 causes one fresh read, then an error", async () => {
    await convert("--apply");
    put("co-x/skills/draft/SKILL.md", SKILL("Draft better."));
    lc.control.conflict = true;
    lc.writes.length = 0;
    lc.control.skillReads = 0;
    await convert();
    const planning = lc.control.skillReads;
    lc.control.skillReads = 0;
    const r = await convert("--apply");
    expect(r.code).toBe(1);
    expect(r.out).toContain("409");
    expect(lc.control.skillReads).toBe(planning + 1);
    expect(lc.writes.filter((w) => w.startsWith("PATCH /skills"))).toHaveLength(1);
  });

  test("--group shares nothing: it prints the manual steps and says what was not verified", async () => {
    const r = await convert("--apply", "--group", GROUP);
    expect(r.code).toBe(0);
    expect(r.out).toContain("[MANUAL]");
    expect(r.out).toContain("[NOT VERIFIED]");
    expect(r.out).toContain("checked: 4 agents and 1 skills exist");
    expect(r.out).toContain("Specialist agents (3)");
    for (const name of ["co-x-draft", "co-x-pm", "co-x-reader", "co-x-worker", "co-x-writer"]) expect(r.out).toContain(name);
    expect(lc.calls.some((c) => c.path.includes("permissions") || c.path.startsWith("/api/auth"))).toBe(false);
  });

  test("every request carries the converter's own User-Agent, never a browser's", async () => {
    await convert("--apply", "--group", GROUP);
    await convert("--apply");
    expect(lc.calls.length).toBeGreaterThan(10);
    for (const c of lc.calls) expect(c.agent).toBe(CONVERTER_USER_AGENT);
    const pkg = JSON.parse(readFileSync(join(import.meta.dir, "../../services/co-workspace/package.json"), "utf8"));
    expect(CONVERTER_USER_AGENT).toBe(`co-workspace-converter/${pkg.version}`);
    expect(CONVERTER_USER_AGENT).not.toMatch(/mozilla|chrome|safari|gecko/i);
  });

  test("a skill file that is not text stops the run before anything is written", async () => {
    writeFileSync(join(root, "co-x/skills/draft/references/logo.png"), new Uint8Array([137, 80, 0, 255]));
    const r = await convert("--apply");
    expect(r.code).toBe(1);
    expect(r.out).toContain("co-x/skills/draft/references/logo.png");
    expect(lc.writes).toEqual([]);
    expect(existsSync(data)).toBe(false);
  });

  test("tools that LibreChat drops fail the run instead of leaving a team without its workspace", async () => {
    lc.control.dropMcpTools = true;
    const r = await convert("--apply");
    expect(r.code).toBe(1);
    expect(r.out).toContain("workspace-co-x");
  });

  test("missing settings are named before anything is sent; errors never show the secret", async () => {
    const lines: string[] = [];
    const { LIBRECHAT_CLIENT_SECRET, ...noSecret } = env();
    expect(await main(["co-x", "--apply"], noSecret, (l) => lines.push(l))).toBe(2);
    expect(lines.join()).toContain("LIBRECHAT_CLIENT_SECRET");
    expect(lc.calls).toEqual([]);
    expect(await main(["co-x"], { ...env(), LIBRECHAT_CLIENT_SECRET: "wrong-secret-value" }, (l) => lines.push(l))).toBe(1);
    expect(lines.join()).toContain("invalid_client");
    expect(lines.join()).not.toContain("wrong-secret-value");
    expect(await main(["co-x"], { ...env(), LIBRECHAT_TOKEN_URL: "http://idp.example.test/token" }, () => {})).toBe(2);
    expect(await main(["../x"], env(), () => {})).toBe(2);
    expect(await main(["co-x", "--delete"], env(), () => {})).toBe(2);
  });

  test("the token is reused until it is about to expire", async () => {
    const token = clientCredentials({ tokenUrl: `${lc.url}/token`, clientId: FAKE_CLIENT.id, clientSecret: FAKE_CLIENT.secret });
    expect(await token()).toBe(await token());
    expect(lc.calls.filter((c) => c.path === "/token")).toHaveLength(1);
    expect(secureUrl("https://chat.example.test")).toBe(true);
    expect(secureUrl("http://127.0.0.1:9045")).toBe(true);
    expect(secureUrl("http://chat.example.test")).toBe(false);
    expect(secureUrl("https://user:pw@chat.example.test")).toBe(false);
  });
});
