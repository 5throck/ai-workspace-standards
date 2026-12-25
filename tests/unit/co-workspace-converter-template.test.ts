import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { MAX_SUBAGENTS, readTeam, stripGovernance } from "../../services/co-workspace/src/converter/template";

const TEMPLATES = join(import.meta.dir, "../../templates");
const team = await readTeam(TEMPLATES, "co-consult");
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("co-consult", () => {
  test("counts", () => {
    // 12 template agents and the general worker.
    expect(team.agents.length).toBe(13);
    expect(team.agents.filter((a) => a.lead).length).toBe(1);
  });

  test("i18n-specialist inherits its instructions and skills", () => {
    const a = team.agents.find((x) => x.name === "i18n-specialist")!;
    expect(a.instructions).toContain("## Role");
    expect(a.skills).toEqual(["i18n-locale-config", "i18n-formatting", "i18n-layout", "i18n-audit"]);
    for (const s of a.skills) expect(team.skills.map((k) => k.name)).toContain(s);
  });

  test("no agent carries repository governance", () => {
    for (const a of team.agents) {
      expect(a.instructions).not.toMatch(/\/sync\b|PM Gateway|memlog/);
      expect(a.instructions).not.toContain("PM-ONLY INVOCATION");
      expect(a.instructions).not.toContain("## Dispatch Protocol");
    }
  });

  test("the lead names its specialists; all agents learn that attachments need an upload", () => {
    const lead = team.agents.find((a) => a.lead)!;
    for (const a of team.agents.filter((x) => !x.lead)) expect(lead.instructions).toContain(a.name);
    for (const a of team.agents) expect(a.instructions).toContain("import_upload");
  });

  test("skills, bundled files and the script bundle", () => {
    const gtm = team.skills.find((s) => s.name === "gtm-strategy")!;
    expect(gtm.files.map((f) => f.path)).toContain("references/report-outline.md");
    expect(gtm.body).not.toMatch(/^---/);
    expect(Object.keys(team.bundle.files)).toContain("scripts/co-consult/md-to-report.ts");
    expect(Object.keys(team.bundle.files).some((p) => p.startsWith("python/"))).toBe(true);
    expect(Object.keys(team.bundle.files).some((p) => /(^|\/)(tests|__pycache__|node_modules)\//.test(p))).toBe(false);
    expect(team.warnings.some((w) => w.includes("gtm-strategy") && w.includes("250"))).toBe(true);
  });

  test("co-work and co-design can be read", async () => {
    for (const v of ["co-work", "co-design"]) expect((await readTeam(TEMPLATES, v)).agents.filter((a) => a.lead).length).toBe(1);
  });
});

/** A small templates tree; `files` override or add to a valid team. */
function fixture(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "cows-tpl-"));
  dirs.push(root);
  const base: Record<string, string> = {
    "templates/co-x/agents/pm.md": "---\nname: pm\ndescription: Leads.\n---\n",
    "templates/co-x/agents/writer.md": "---\nname: writer\ndescription: Writes.\nrequired_skills: [draft]\n---\n## Role\n\nWrite.\n",
    "templates/co-x/skills/draft/SKILL.md": "---\nname: draft\ndescription: Drafting.\n---\nDraft well.\n",
    ...files,
  };
  for (const [path, content] of Object.entries(base)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return join(root, "templates");
}
const agent = (body: string, extra = "") => ({ "templates/co-x/agents/writer.md": `---\nname: writer\ndescription: Writes.\n${extra}---\n${body}` });
const skill = (description: string) => ({ "templates/co-x/skills/draft/SKILL.md": `---\nname: draft\ndescription: ${description}\n---\nx\n` });

describe("fixtures", () => {
  test("the valid fixture reads", async () => {
    expect((await readTeam(fixture({}), "co-x")).agents.map((a) => a.name)).toEqual(["pm", "writer", "worker"]);
  });

  test("an empty instruction body fails, also after governance sections are removed", async () => {
    await expect(readTeam(fixture(agent("")), "co-x")).rejects.toThrow("empty instruction");
    await expect(readTeam(fixture(agent("## Dispatch Protocol\n\nx\n")), "co-x")).rejects.toThrow("empty instruction");
  });

  test("governance text left in a kept section fails", async () => {
    await expect(readTeam(fixture(agent("## Role\n\nThen run /sync.\n")), "co-x")).rejects.toThrow("governance");
  });

  test("an extends target outside templates/ fails; two levels fail", async () => {
    const outside = fixture({ ...agent("", "extends: ../../../outside.md\n"), "outside.md": "---\nname: o\n---\n## Role\n\nx\n" });
    await expect(readTeam(outside, "co-x")).rejects.toThrow("outside templates");
    const deep = fixture({ ...agent("", "extends: ../../common/agents/a.md\n"), "templates/common/agents/a.md": "---\nextends: b.md\n---\n## Role\n\nx\n" });
    await expect(readTeam(deep, "co-x")).rejects.toThrow("one level");
  });

  test("a long description fails above 1,024 and warns above 250", async () => {
    await expect(readTeam(fixture(skill("x".repeat(1025))), "co-x")).rejects.toThrow("1024");
    expect((await readTeam(fixture(skill("x".repeat(251))), "co-x")).warnings.join()).toContain("250");
  });

  test("a missing required skill fails; a common skill is found", async () => {
    await expect(readTeam(fixture(agent("## Role\n\nx\n", "required_skills: [gone]\n")), "co-x")).rejects.toThrow("gone");
    const common = fixture({ ...agent("## Role\n\nx\n", "required_skills: [shared]\n"), "templates/common/skills/shared/SKILL.md": "---\nname: shared\ndescription: S.\n---\ny\n" });
    expect((await readTeam(common, "co-x")).skills.map((s) => s.name).sort()).toEqual(["draft", "shared"]);
  });
});

describe("general worker", () => {
  test("is made by the converter, with the specialist preamble, no skills, and a place in the PM's team list", async () => {
    const read = await readTeam(fixture({}), "co-x");
    const worker = read.agents.find((a) => a.name === "worker")!;
    expect(worker).toMatchObject({ source: "co-x/worker", lead: false, skills: [] });
    expect(worker.instructions).toContain("You are a specialist on a team");
    expect(worker.instructions).toContain("general worker");
    const lead = read.agents.find((a) => a.lead)!;
    expect(lead.instructions).toContain("- `worker`:");
    expect(lead.instructions).toMatch(/no specialist fits/);
    for (const part of ["role", "goal", "limits", "output"]) expect(lead.instructions).toContain(part);
  });

  test("a template agent named worker stops the conversion", async () => {
    await expect(readTeam(fixture({ "templates/co-x/agents/w.md": "---\nname: worker\ndescription: W.\n---\n## Role\n\nx\n" }), "co-x")).rejects.toThrow(/named "worker"/);
  });

  test("a team that is above maxSubagents with its worker stops the conversion", async () => {
    const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`templates/co-x/agents/a${i}.md`, `---\nname: a${i}\ndescription: A.\n---\n## Role\n\nx\n`]));
    // "writer" of the fixture is one specialist, the worker another.
    expect((await readTeam(fixture(many(MAX_SUBAGENTS - 2)), "co-x")).agents).toHaveLength(MAX_SUBAGENTS + 1);
    await expect(readTeam(fixture(many(MAX_SUBAGENTS - 1)), "co-x")).rejects.toThrow("maxSubagents");
  });
});

test("a comment that appears only after another is removed is removed too", () => {
  expect(stripGovernance("keep\n<!<!-- a -->-- hidden -->\nend")).not.toContain("hidden");
});
