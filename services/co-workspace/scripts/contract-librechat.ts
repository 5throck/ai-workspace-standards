/**
 * Contract checks of the co-workspace-next stack against the pinned LibreChat. Opt-in: it needs
 * Docker and takes several minutes; it is not part of test:unit.
 *
 *   bun services/co-workspace/scripts/contract-librechat.ts [--only <name>] [--image <ref>] [--keep]
 *     [--upgrade-from <ref of the previous release>]
 *
 * With --upgrade-from, people and a conversation are created on that release, the stack is then
 * started with the pinned image on the same data, and the whole list runs on it. Without it the
 * `upgrade` check reads NOT RUN.
 *
 * It starts its own compose project through docker/librechat/up.sh with a scripted mock model (no
 * provider call), prints one line for each check and removes the project and its volumes.
 *
 * Every client names itself honestly. Agents and skills go through the management API; what exists
 * only in the web application (sharing, approval cards, stop, reconnect) is driven in an
 * installed Chrome with its own User-Agent. Without a browser those checks read NOT RUN.
 * Passwords are generated for this run and are written nowhere.
 *
 * With CONTRACT_ARTIFACTS=<folder>, a failed check leaves a screenshot of each open page there.
 *
 * Exit: 0 no check failed, 1 a check failed, 2 usage or a check could not run.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { clientCredentials, CONVERTER_USER_AGENT, LibreChatClient, LibreChatError } from "../src/converter/librechat";
import { Browser, findBrowser, type Page } from "./contract-browser";
import { main as convert } from "./convert-team";
import { mongoScript, roleDifferences, ROLE_PERMISSIONS, SERVICE_ACCOUNT } from "./librechat-ops";

const SERVICE = resolve(import.meta.dir, "..");
const REPO = resolve(SERVICE, "../..");
const FIXTURES = join(REPO, "tests/fixtures/librechat");
const UA = "co-workspace-contract/0.1.0";
const PROJECT = "co-workspace-contract";

export const CHECKS = [
  "config", "converter", "real-team", "vendor", "share-user", "share-group", "identity", "approval",
  "always-allow", "isolation", "fork", "written-script", "stop", "stop-subagent", "files", "disconnect", "restart", "agent-roles", "upgrade",
] as const;
type Name = (typeof CHECKS)[number];
/** Checks that need the web application. */
const BROWSER_CHECKS: Name[] = ["share-user", "share-group", "identity", "approval", "always-allow", "isolation", "fork", "written-script", "stop", "stop-subagent", "files", "disconnect", "restart", "agent-roles"];

class NotRun extends Error {}

function ensure(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

const freePort = () => {
  const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = server.port;
  server.stop(true);
  return port;
};

async function until<T>(what: string, probe: () => Promise<T | undefined | false>, timeoutMs = 60_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await probe();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await Bun.sleep(500);
  }
}

async function sh(cmd: string[], env: Record<string, string>, stdin = ""): Promise<{ code: number; out: string }> {
  const proc = Bun.spawn(cmd, { env, stdin: new TextEncoder().encode(stdin), stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { code, out: out + err };
}

/** The team that the run converts: small, with one skill and two scripts. */
function writeFixtureTeam(templates: string): void {
  const put = (path: string, content: string) => {
    mkdirSync(join(templates, path, ".."), { recursive: true });
    writeFileSync(join(templates, path), content);
  };
  put("co-consult/agents/pm.md", "---\nname: pm\ndescription: Leads the contract team.\n---\n");
  put("co-consult/agents/analyst.md", "---\nname: analyst\ndescription: Analyses.\nrequired_skills: [brief]\n---\n## Role\n\nUse `brief`.\n");
  put("co-consult/skills/brief/SKILL.md", "---\nname: brief\ndescription: Writing a brief.\n---\nWrite briefly.\n");
  put("co-consult/skills/brief/references/a.md", "A\n");
  put("co-consult/scripts/co-consult/financial-report.ts", 'await Bun.write("/work/conversation/output/report.txt", "ok");\nconsole.log("report-ran");\n');
  put("co-consult/scripts/co-consult/financial-pipeline.ts", 'await Bun.sleep(150_000);\nconsole.log("slow-done");\n');
}

interface Entry {
  conversation: string | null;
  agent: string | null;
  tools: string[];
  step: string;
}

async function main(argv: string[]): Promise<number> {
  const opts = { only: "" as Name | "", image: "", upgradeFrom: "", keep: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--only" && CHECKS.includes(argv[i + 1] as Name)) opts.only = argv[++i] as Name;
    else if (argv[i] === "--image" && /^[a-z0-9._:/@-]+$/i.test(argv[i + 1] ?? "")) opts.image = argv[++i];
    else if (argv[i] === "--upgrade-from" && /^[a-z0-9._:/@-]+$/i.test(argv[i + 1] ?? "")) opts.upgradeFrom = argv[++i];
    else if (argv[i] === "--keep") opts.keep = true;
    else {
      console.log(`usage: contract-librechat.ts [--only ${CHECKS.join("|")}] [--image <ref>] [--upgrade-from <ref>] [--keep]`);
      return 2;
    }
  }

  // The broker refuses a bind source behind a symbolic link, so the real path is used.
  const state = realpathSync(mkdtempSync(join(tmpdir(), "cow-contract-")));
  const data = join(state, "data");
  const ports = { librechat: freePort(), link: freePort(), issuer: freePort() };
  const base = `http://127.0.0.1:${ports.librechat}`;
  const config = readFileSync(join(SERVICE, "docker/librechat/librechat.yaml"), "utf8")
    .replace("endpoints:\n  agents:\n", "endpoints:\n  allowedAddresses: ['mock:8080']\n  agents:\n");
  writeFileSync(join(state, "librechat.yaml"), config, { mode: 0o644 });
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    CO_WORKSPACE_NEXT_STATE: state,
    CO_WORKSPACE_NEXT_PROJECT: PROJECT,
    CO_WORKSPACE_NEXT_OVERRIDE: join(FIXTURES, "docker-compose.mock.yml"),
    MOCK_PLAN_FILE: join(FIXTURES, "mock-plan.ts"),
    LIBRECHAT_CONFIG_FILE: join(state, "librechat.yaml"),
    LLM_BASE_URL: "http://mock:8080/v1",
    LLM_API_KEY: "mock-model-key",
    LIBRECHAT_PORT: String(ports.librechat),
    LINK_PORT: String(ports.link),
    ISSUER_PORT: String(ports.issuer),
    ...(opts.image ? { LIBRECHAT_IMAGE: opts.image } : {}),
  };
  const up = join(SERVICE, "docker/librechat/up.sh");
  const stackEnv = () => Object.fromEntries(
    readFileSync(join(state, "stack.env"), "utf8").split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
  );
  const compose = async (args: string[], stdin = "") => {
    const r = await sh(
      ["docker", "compose", "-p", PROJECT, "--env-file", join(state, "stack.env"),
        "-f", join(SERVICE, "docker/librechat/docker-compose.yml"),
        "-f", join(SERVICE, "docker/librechat/docker-compose.local-issuer.yml"),
        "-f", env.CO_WORKSPACE_NEXT_OVERRIDE, ...args],
      env, stdin,
    );
    ensure(r.code === 0, `docker compose ${args[0]} failed: ${r.out.slice(-600)}`);
    return r.out;
  };
  const ops = async (args: string[], stdin = "") => {
    const r = await sh(["bun", join(SERVICE, "scripts/librechat-ops.ts"), ...args], env, stdin);
    ensure(r.code === 0, `librechat-ops ${args[0]} failed: ${r.out.slice(-600)}`);
  };
  /** The vendor scripts ask one question at a time and drop input that arrives early. */
  const opsAnswering = async (args: string[], replies: string[]) => {
    const proc = Bun.spawn(["bun", join(SERVICE, "scripts/librechat-ops.ts"), ...args], { env, stdin: "pipe", stdout: "pipe", stderr: "ignore" });
    const timer = setTimeout(() => proc.kill(), 90_000);
    let out = "";
    let sent = 0;
    for await (const chunk of proc.stdout) {
      out += new TextDecoder().decode(chunk);
      const asked = out.split("\n> ").length - 1;
      while (sent < Math.min(asked, replies.length)) {
        proc.stdin.write(`${replies[sent++]}\n`);
        proc.stdin.flush();
      }
      if (sent === replies.length) proc.stdin.end();
    }
    const code = await proc.exited;
    clearTimeout(timer);
    ensure(code === 0, `librechat-ops ${args[0]} failed after ${sent} answers: ${out.slice(-300)}`);
  };
  const mongo = async (script: string) => (await compose(mongoScript(script))).trim();
  const audit = async (): Promise<Array<Record<string, any>>> =>
    JSON.parse(await compose(["exec", "-T", "workspace", "bun", "-e",
      'const {Database}=require("bun:sqlite");console.log(JSON.stringify(new Database(process.env.WORKSPACE_DATA_DIR+"/workspace-server.db").query("select * from audit order by id").all()))']));
  const toolContainers = async () =>
    (await sh(["docker", "ps", "--filter", `label=co-workspace.instance=${PROJECT}`, "--filter", "label=co-workspace.tool=1", "-q"], env)).out.trim();
  const mockLog = async (): Promise<Entry[]> =>
    (await compose(["logs", "--no-log-prefix", "--no-color", "mock"])).split("\n").filter((l) => l.startsWith('{"mock"')).map((l) => JSON.parse(l));
  /** Final answers of the lead (only it has `subagent`) in one conversation. */
  const answers = async (conversation: string) =>
    (await mockLog()).filter((e) => e.conversation === conversation && e.step.startsWith("DONE") && e.tools.includes("subagent")).map((e) => e.step);
  const answer = (conversation: string, nth = 1, timeoutMs = 90_000) =>
    until(`answer ${nth} of ${conversation}`, async () => (await answers(conversation))[nth - 1], timeoutMs);

  const convertEnv = () => ({
    LIBRECHAT_URL: base,
    LIBRECHAT_TOKEN_URL: `http://127.0.0.1:${ports.issuer}/token`,
    LIBRECHAT_CLIENT_ID: "co-workspace-converter",
    LIBRECHAT_CLIENT_SECRET: stackEnv().OIDC_CLIENT_SECRET,
    LIBRECHAT_AGENT_PROVIDER: "co-workspace",
    LIBRECHAT_AGENT_MODEL: "mock-model",
    WORKSPACE_DATA_DIR: data,
    TEMPLATES_DIR: join(state, "templates"),
  });
  const run = async (args: string[], extra: Record<string, string> = {}) => {
    const lines: string[] = [];
    const code = await convert(args, { ...convertEnv(), ...extra }, (l) => lines.push(l));
    return { code, out: lines.join("\n") };
  };
  const client = () =>
    new LibreChatClient(base, clientCredentials({ tokenUrl: convertEnv().LIBRECHAT_TOKEN_URL, clientId: "co-workspace-converter", clientSecret: convertEnv().LIBRECHAT_CLIENT_SECRET }));
  const sync = () => JSON.parse(readFileSync(join(data, "teams/co-consult/sync-state.json"), "utf8"));
  const agentId = (file: string): string => sync().objects[`co-consult/agents/${file}.md`].id;

  const password = Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString("base64url");
  const users = ["admin", "member", "second", "outsider", "grouped"];
  const email = (who: string) => `${who}@contract.invalid`;
  const userId = (who: string) => mongo(`print(db.users.findOne({ email: "${email(who)}" })._id.toString())`);
  /** The role record of the tenant of the stack. LibreChat also keeps one without a tenant,
   * which no account of this stack uses. */
  const tenantRole = async (name: string) =>
    JSON.parse(await mongo(`print(JSON.stringify(db.roles.findOne({ name: "${name}", tenantId: "${SERVICE_ACCOUNT.tenantId}" })?.permissions ?? null))`));
  const setRoles = () => ops(["roles", email("admin")], `${password}\n`);

  let browser: Browser | undefined;
  const pages = new Map<string, Page>();
  const page = async (who: string): Promise<Page> => {
    const known = pages.get(who);
    if (known) return known;
    const p = await browser!.newPage();
    await p.goto(`${base}/login`);
    await p.type('input[name="email"]', email(who));
    await p.type('input[name="password"]', password);
    await p.enter();
    await p.waitFor(`location.pathname.startsWith("/c/")`, 30_000, `the sign-in of ${who}`);
    pages.set(who, p);
    return p;
  };

  // ── web application steps ──────────────────────────────────────────────────────────────
  const openChat = async (who: string, agent = "pm"): Promise<Page> => {
    const p = await page(who);
    await p.send("Page.bringToFront");
    await p.goto(`${base}/c/new?agent_id=${agentId(agent)}`);
    await p.waitFor(`document.body.innerText.includes("co-consult-${agent}") && !!document.querySelector("#prompt-textarea")`, 30_000, `the agent for ${who}`);
    await Bun.sleep(500);
    return p;
  };
  const send = async (p: Page, text: string): Promise<string> => {
    await p.type("#prompt-textarea", text);
    // A page that is still loading its agent ignores Enter, so press it until the box empties.
    await until("the message to be sent", async () => {
      await p.enter();
      await Bun.sleep(1000);
      return p.eval(`document.querySelector("#prompt-textarea")?.value === ""`);
    }, 30_000);
    const id = await p.waitFor(`location.pathname.match(/^\\/c\\/([0-9a-f-]{36})$/)?.[1]`, 30_000, "a conversation id");
    return id as string;
  };
  const CARD = `[...document.querySelectorAll("button")].some((e) => e.offsetParent && e.innerText.trim() === "Approve")`;
  const approvalCard = (p: Page) => p.waitFor(CARD, 60_000, "an approval card");
  /** Choose and confirm.
   *
   * LibreChat v0.8.9 can ignore the confirm button without any message: its submit does nothing
   * while the chat state of the page has no saved conversation id (it still reads "new" after the
   * first turn of a new chat pauses), although the address already shows the id and the button is
   * enabled. No request leaves the page, and a reload, which loads the saved conversation, ends it.
   * Only that case is reloaded here, counted and reported; a confirmation that sent a request and
   * left the card on screen fails the check. */
  let reloads = 0;
  const decide = async (p: Page, decision: "Approve" | "Reject" | "Always allow") => {
    for (let attempt = 1; ; attempt++) {
      await p.send("Page.bringToFront");
      await approvalCard(p);
      await Bun.sleep(1000);
      await p.click(`^${decision}$`);
      await Bun.sleep(750); // the card stores the decision before its confirm button may be used
      await p.send("Network.enable");
      let sent = false;
      const off = browser!.on("Network.requestWillBeSent", (m) => {
        if (m.request.method === "POST" && new URL(m.request.url).pathname.startsWith("/api/agents/")) sent = true;
      });
      // "Continue" on the panel above the message box, "Submit" on the card inside the answer.
      await p.press("^(Continue|Submit)$");
      const gone = await p.waitFor(`!(${CARD})`, 10_000).catch(() => false);
      off();
      if (gone) return;
      ensure(!sent, "the decision was sent and the approval card stayed");
      ensure(attempt < 3, "the approval card did not accept the decision, also after two reloads");
      reloads++;
      await p.reload();
    }
  };
  /** Search and pick in the share dialog.
   *
   * LibreChat v0.8.9 can drop the search: its picker makes a new 500 ms debounce on every render
   * (SearchPicker memoizes it on an inline callback) and cancels the pending one, so a render just
   * after typing leaves "No results found" without a request. Only when no search request left
   * the page is the last character typed again, as a person would; this is counted and reported. */
  let retypes = 0;
  const search = async (p: Page, field: string, text: string) => {
    await p.send("Network.enable");
    let sent = false;
    const off = browser!.on("Network.requestWillBeSent", (m) => {
      const url = new URL(m.request.url);
      if (url.pathname.endsWith("/search-principals") && url.searchParams.get("q") === text) sent = true;
    });
    for (let attempt = 1; !sent; attempt++) {
      ensure(attempt <= 3, `the share dialog sent no search for ${text}`);
      if (attempt > 1) retypes++;
      await p.eval(`(() => { const e = ${field}; e.focus(); e.select(); return true; })()`);
      await p.send("Input.insertText", { text: text.slice(0, -1) });
      await p.send("Input.insertText", { text: text.slice(-1) });
      await until("the search", async () => sent, 3000).catch(() => false);
    }
    off();
  };
  const shareDialog = async (p: Page, emails: string[]) => {
    const dialog = `[...document.querySelectorAll('[role=dialog]')].pop()`;
    const field = `[...(${dialog}?.querySelectorAll('input') ?? [])].find((e) => e.offsetParent)`;
    await p.waitFor(`!!(${field})`, 30_000, "the share dialog");
    for (const address of emails) {
      await search(p, field, address);
      await p.click(address.replaceAll(".", "\\."), 30_000);
      await Bun.sleep(500);
    }
    await p.click("^Save( changes)?$");
    await Bun.sleep(1500);
  };
  const shareTeam = async (emails: string[]) => {
    const p = await page("admin");
    await p.goto(`${base}/skills/${sync().objects["co-consult/skills/brief"].id}`);
    await p.click("^Share$");
    await shareDialog(p, emails);
    for (const agent of ["analyst", "pm"]) {
      await p.goto(`${base}/c/new?agent_id=${agentId(agent)}`);
      await p.waitFor(`document.body.innerText.includes("co-consult-${agent}")`, 30_000);
      await Bun.sleep(1000);
      const loaded = `document.querySelector('input#name')?.value === "co-consult-${agent}"`;
      if (!(await p.eval(loaded))) await p.click("^Agent Builder$");
      await p.waitFor(loaded, 30_000, `${agent} in the builder`);
      await p.click(`^Share co-consult-${agent}$`);
      await shareDialog(p, emails);
    }
  };

  /** A conversation on the previous release. It has no team: that release has no skill API for
   * the converter. */
  const MARKER = "made-before-the-upgrade";
  let oldChat = "";
  const toolCall = (tool: string, args: unknown) => `CALL ${tool} ${JSON.stringify(args)}`;

  // ── checks ─────────────────────────────────────────────────────────────────────────────
  const checks: Record<Name, () => Promise<string>> = {
    async config() {
      const log = await compose(["logs", "--no-color", "api"]);
      const bad = log.split("\n").filter((l) =>
        /invalid (custom )?config|invalid librechat|config(uration)? (file )?(is )?invalid|unrecognized key|ignored key|Ignoring interface\.theme|names tokens this version ignores/i.test(l));
      ensure(!bad.length, `configuration complaints: ${bad.join(" | ").slice(0, 300)}`);
      const startup = (await (await fetch(`${base}/api/config`, { headers: { "user-agent": UA } })).json()) as any;
      ensure(startup.appTitle === "co-workspace", `app title is ${startup.appTitle}`);
      ensure(startup.registrationEnabled === false, "registration is on");
      const theme = (Bun.YAML.parse(config) as any).interface.theme;
      ensure(Bun.deepEquals(startup.interface?.theme, theme), `the startup configuration returns the theme ${JSON.stringify(startup.interface?.theme)?.slice(0, 200)}`);
      const login = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "user-agent": UA, "content-type": "application/json" },
        body: JSON.stringify({ email: email("member"), password }),
      });
      ensure(login.ok, `sign-in answered ${login.status}`);
      const { token } = (await login.json()) as any;
      const listed = await fetch(`${base}/api/mcp/servers`, { headers: { "user-agent": UA, authorization: `Bearer ${token}` } });
      ensure(listed.ok, `the server list answered ${listed.status}`);
      const teams = Object.entries((await listed.json()) as Record<string, any>).filter(([name]) => name.startsWith("workspace-"));
      ensure(teams.length === 3, `a person sees ${teams.length} team servers`);
      ensure(teams.every(([, server]) => server.chatMenu === false), "a team server is offered in the chat menu");
      const mcpCreate = (await tenantRole("USER"))?.MCP_SERVERS?.CREATE;
      ensure(mcpCreate === false, `users may create MCP servers: ${mcpCreate}`);
      return "no configuration complaint, title and theme set, registration off, users cannot create MCP servers, the chat menu lists no team server; theme set; logo not configurable in this release";
    },

    async converter() {
      const second = await run(["co-consult", "--apply", "--group", "contract"]);
      ensure(second.code === 0 && second.out.includes("0 change(s)"), `second run: ${second.out.slice(-400)}`);
      ensure(second.out.includes("[NOT VERIFIED]"), "no manual sharing note");
      const api = client();
      const skillId = sync().objects["co-consult/skills/brief"].id;
      const skill = (await api.getSkill(skillId))!;
      ensure(skill.files.length === 1 && skill.files[0].path === "references/a.md", "skill file not listed");
      const text = { name: skill.name, description: skill.description, body: skill.body };
      await api.updateSkill(skillId, skill.version, { ...text, body: `${skill.body} More.` });
      const stale = await api.updateSkill(skillId, skill.version, text).then(() => 0, (e) => (e as LibreChatError).status);
      ensure(stale === 409, `a stale version answered ${stale}`);
      const repaired = await run(["co-consult", "--apply", "--force-edited"]);
      ensure(repaired.code === 0, repaired.out.slice(-300));
      await api.putSkillFile(skillId, "references/b.md", "B");
      await api.deleteSkillFile(skillId, "references/b.md");
      ensure((await api.listAgents()).length >= 2 && (await api.listSkills()).length >= 1, "list is empty");
      const spare = await api.createSkill({ name: "contract-spare", description: "Removed again.", body: "x" });
      await api.deleteSkill(spare.id);
      const anonymous = await fetch(`${base}/api/agents/v1/agents`, { headers: { "user-agent": CONVERTER_USER_AGENT } });
      ensure(anonymous.status === 401, `without a token the management API answered ${anonymous.status}`);
      const wrong = await run(["co-consult"], { LIBRECHAT_CLIENT_SECRET: "x".repeat(40) });
      ensure(wrong.code === 1 && wrong.out.includes("invalid_client"), "a wrong client secret was not refused");
      return "create, update, 409 on a stale version, files, list, delete; unchanged second run; 401 without a token";
    },

    async "real-team"() {
      const real = { TEMPLATES_DIR: join(REPO, "templates") };
      const first = await run(["co-work", "--apply"], real);
      ensure(first.code === 0, first.out.slice(-400));
      const second = await run(["co-work", "--apply"], real);
      ensure(second.code === 0 && second.out.includes("0 change(s)"), second.out.slice(-400));
      return first.out.split("\n").find((l) => l.startsWith("[OK]")) ?? "applied";
    },

    async vendor() {
      await ops(["create-user", email("gone"), "Gone", "gone"], `${password}\n`);
      ensure((await mongo(`print(db.users.findOne({ email: "${email("gone")}" })?.tenantId)`)) === "co-workspace", "the user has no tenant");
      ensure((await mongo(`print(db.users.findOne({ email: "${email("admin")}" }).role)`)) === "ADMIN", "the first administrator is not ADMIN");
      await opsAnswering(["delete-user", email("gone")], ["y", "y"]);
      ensure((await mongo(`print(db.users.countDocuments({ email: "${email("gone")}" }))`)) === "0", "the user was not removed");
      return "administrator created, test user created and removed with the vendor scripts";
    },

    async "share-user"() {
      // The people of the other browser checks get their access here.
      await shareTeam([email("member"), email("second")]);
      const p = await openChat("member");
      const conversation = await send(p, `SUB ${agentId("analyst")} ${toolCall("write_file", { path: "output/shared-check.txt", content: "x" })}`);
      ensure((await answer(conversation)).includes("wrote 1 bytes"), "the specialist did not run for the member");
      const outsider = await page("outsider");
      await outsider.send("Network.enable");
      const statuses: number[] = [];
      const off = browser!.on("Network.responseReceived", (m) => {
        if (new URL(m.response.url).pathname.startsWith(`/api/agents/${agentId("pm")}`)) statuses.push(m.response.status);
      });
      await outsider.goto(`${base}/c/new?agent_id=${agentId("pm")}`);
      await until("the refusal", async () => statuses.length > 0, 30_000);
      off();
      ensure(statuses.every((s) => s === 403), `the outsider got ${statuses.join(",")}`);
      return "a person it is shared with runs the lead and reaches the specialist; another person gets 403";
    },

    async "share-group"() {
      // The stack has no admin panel, but the server has its group routes. The administrator
      // calls them with their own session and the honest User-Agent of this run.
      const api = async (path: string, body: unknown, token?: string): Promise<any> => {
        const r = await fetch(`${base}${path}`, {
          method: "POST",
          headers: { "user-agent": UA, "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify(body),
        });
        const text = await r.text();
        ensure(r.ok, `${path} answered ${r.status}: ${text.slice(0, 200)}`);
        return JSON.parse(text);
      };
      const { token } = await api("/api/auth/login", { email: email("admin"), password });
      const name = "contract-group";
      const made = await api("/api/admin/groups", { name }, token);
      const groupId = made.group?._id ?? made._id ?? made.id;
      ensure(groupId, `no group id in ${JSON.stringify(made).slice(0, 200)}`);
      await api(`/api/admin/groups/${groupId}/members`, { userId: await userId("grouped") }, token);
      await shareTeam([name]);
      const p = await openChat("grouped");
      const conversation = await send(p, `SUB ${agentId("analyst")} ${toolCall("write_file", { path: "output/group-check.txt", content: "g" })}`);
      ensure((await answer(conversation)).includes("wrote 1 bytes"), "the specialist did not run for a member of the group");
      return "a member of a local group that the team is shared with runs the lead and reaches the specialist";
    },

    async identity() {
      const p = await openChat("member");
      const conversation = await send(p, toolCall("list_files", { path: "output" }));
      await answer(conversation);
      await send(p, `SUB ${agentId("analyst")} ${toolCall("write_file", { path: "output/sub.txt", content: "s" })}`);
      await answer(conversation, 2);
      const rows = (await audit()).filter((r) => r.conversation === conversation);
      const id = await userId("member");
      ensure(rows.map((r) => r.tool).join(",") === "list_files,write_file", `audit: ${rows.map((r) => r.tool).join(",")}`);
      ensure(rows.every((r) => r.user === id && r.team === "co-consult"), "user or team header is wrong");
      return "user and conversation headers are right for a direct call and inside a subagent";
    },

    async approval() {
      const p = await openChat("member");
      const marker = `END-${"y".repeat(20)}`;
      const code = `// ${"x".repeat(600)}\nconsole.log("${marker}")`;
      const before = (await audit()).length;
      const rejected = await send(p, toolCall("run_code", { language: "bun", code }));
      await approvalCard(p);
      ensure(await p.has(marker), "the approval card does not show the whole code");
      ensure(!(await p.has("Always allow")), "run_code offers Always allow");
      await decide(p, "Reject");
      await answer(rejected);
      ensure((await audit()).length === before, "a rejected call reached the workspace");

      const script = await openChat("member");
      const approved = await send(script, toolCall("run_script", { script: "scripts/co-consult/financial-report.ts" }));
      await approvalCard(script);
      ensure((await audit()).length === before, "run_script ran before the approval");
      await decide(script, "Approve");
      ensure((await answer(approved)).includes("report-ran"), "the approved script did not run");

      const sub = await openChat("member");
      const inside = await send(sub, `SUB ${agentId("analyst")} ${toolCall("run_code", { language: "bun", code: 'console.log("in-subagent")' })}`);
      await approvalCard(sub);
      ensure(await sub.has("in-subagent"), "the card inside a subagent does not show the code");
      await decide(sub, "Approve");
      ensure((await answer(inside)).includes("in-subagent"), "the approved code inside a subagent did not run");
      return "run_script and run_code pause, also inside a subagent; the card shows the whole code; Reject starts nothing";
    },

    async "always-allow"() {
      const report = toolCall("run_script", { script: "scripts/co-consult/financial-report.ts" });
      const p = await openChat("member");
      const conversation = await send(p, `${report} ;; ${report}`);
      await decide(p, "Always allow");
      const both = await answer(conversation);
      ensure(both.split("report-ran").length === 3, "the second run_script did not run without a new question");
      await send(p, toolCall("run_code", { language: "bun", code: "console.log(1)" }));
      await approvalCard(p);
      ensure(!(await p.has("This tool will run without asking")), "run_code offers Always allow");
      await decide(p, "Reject");
      const other = await openChat("member");
      await send(other, report);
      await approvalCard(other);
      await decide(other, "Reject");
      return "covers a second run_script in the same conversation, not a new one, never run_code";
    },

    async isolation() {
      const p = await openChat("member");
      const first = await send(p, `${toolCall("write_file", { path: "output/private.txt", content: "secret-7" })} ;; ${toolCall("write_file", { path: "shared/mine.txt", content: "mine" })}`);
      await answer(first);
      const other = await openChat("member");
      const second = await send(other, `${toolCall("read_file", { path: "output/private.txt" })} ;; ${toolCall("list_files", { path: "shared" })}`);
      const seen = await answer(second);
      ensure(!seen.includes("secret-7"), "a second conversation read the first");
      ensure(seen.includes("shared/mine.txt"), "the shared folder of the same person is missing");
      const stranger = await openChat("second");
      const third = await send(stranger, `${toolCall("read_file", { path: "output/private.txt" })} ;; ${toolCall("list_files", { path: "shared" })}`);
      const got = await answer(third);
      ensure(!got.includes("secret-7") && !got.includes("mine.txt"), "a second person saw files of the first");
      return "a second conversation reads no conversation file; a second person reads nothing";
    },

    async fork() {
      const p = await openChat("member");
      const original = await send(p, toolCall("write_file", { path: "output/before-fork.txt", content: "f" }));
      await answer(original);
      await send(p, `${toolCall("write_file", { path: "shared/kept-over-fork.txt", content: "k" })} ;; ${toolCall("list_files", { path: "output" })}`);
      ensure((await answer(original, 2)).includes("output/before-fork.txt"), "the second turn does not see the file of the first");
      // A regenerated answer is a branch of the same conversation: the same folder.
      await Bun.sleep(1000);
      await p.click("^Regenerate$");
      ensure((await answer(original, 3)).includes("output/before-fork.txt"), "a branch does not see the files of its conversation");
      await Bun.sleep(1000);
      await p.press("^Open Fork Menu$");
      await p.click("^Fork$");
      const id = `location.pathname.match(/^\\/c\\/([0-9a-f-]{36})$/)?.[1]`;
      const forked = (await p.waitFor(`${id} !== "${original}" && ${id}`, 30_000, "the forked conversation")) as string;
      await p.waitFor(`!!document.querySelector("#prompt-textarea")`);
      await Bun.sleep(1500);
      const next = await send(p, `${toolCall("list_files", { path: "output" })} ;; ${toolCall("list_files", { path: "shared" })}`);
      ensure(next === forked, "the message did not go to the fork");
      const seen = await answer(forked);
      ensure(!seen.includes("before-fork.txt"), "the fork sees a file of the conversation folder");
      ensure(seen.includes("shared/kept-over-fork.txt"), "the fork does not see the shared folder");
      return "a regenerated answer keeps the folder; a fork starts with an empty one and still sees shared/";
    },

    async "written-script"() {
      const p = await openChat("member");
      const conversation = await send(p, `${toolCall("write_file", { path: "output/x.ts", content: 'console.log("own")' })} ;; ${toolCall("run_script", { script: "output/x.ts" })}`);
      await decide(p, "Approve");
      const got = await answer(conversation);
      ensure(got.includes("not a team script") && !got.includes("\nown"), `unexpected: ${got.slice(0, 200)}`);
      return "a file that the model wrote does not run through run_script";
    },

    async stop() {
      const p = await openChat("member");
      await send(p, toolCall("run_code", { language: "bun", code: "await Bun.sleep(120000)" }));
      await decide(p, "Approve");
      await until("the tool container", toolContainers, 30_000);
      const started = Date.now();
      await p.click("^Stop generating$");
      await until("the container to stop", async () => !(await toolContainers()), 15_000);
      return `Stop ended the tool container within ${Date.now() - started} ms`;
    },

    async "stop-subagent"() {
      const p = await openChat("member");
      await send(p, `SUB ${agentId("analyst")} ${toolCall("run_code", { language: "bun", code: "await Bun.sleep(120000)" })}`);
      await decide(p, "Approve");
      await until("the tool container", toolContainers, 30_000);
      const started = Date.now();
      await p.click("^Stop generating$");
      await until("the container to stop", async () => !(await toolContainers()), 15_000);
      return `Stop ended the tool container of a subagent within ${Date.now() - started} ms`;
    },

    async files() {
      const name = '보고서 "최종" v1.txt';
      const content = "첫 줄\nsecond line\n";
      const p = await openChat("member");
      const conversation = await send(p, `${toolCall("write_file", { path: `output/${name}`, content })} ;; ${toolCall("share_file", { path: `output/${name}` })}`);
      const link = (await answer(conversation)).match(/http:\/\/127\.0\.0\.1:\d+\/files\/[A-Za-z0-9._-]+/)?.[0];
      ensure(link, "no download link");
      const download = await fetch(link, { headers: { "user-agent": UA } });
      ensure((await download.text()) === content, "the download differs");
      const disposition = download.headers.get("content-disposition") ?? "";
      ensure(disposition.includes(encodeURIComponent("보고서")), `file name lost: ${disposition}`);
      await send(p, toolCall("import_upload", {}));
      const page = (await answer(conversation, 2)).match(/http:\/\/127\.0\.0\.1:\d+\/upload\/[A-Za-z0-9._-]+/)?.[0];
      ensure(page, "no upload link");
      const form = new FormData();
      const upload = '자료 "가" 2.csv';
      form.append("files", new Blob(["a,b\n1,2\n"]), upload);
      const posted = await fetch(page, { method: "POST", headers: { "user-agent": UA }, body: form });
      ensure(posted.ok, `upload answered ${posted.status}`);
      await send(p, toolCall("read_file", { path: `inputs/${upload}` }));
      ensure((await answer(conversation, 3)).includes("1,2"), "the uploaded file is not in inputs/");
      return "download and upload keep the bytes and a Korean file name with spaces and quotes";
    },

    async disconnect() {
      const p = await openChat("member");
      const conversation = await send(p, "SLOW 12");
      await Bun.sleep(3000);
      await p.reload();
      await p.waitFor(`document.body.innerText.includes("............DONE")`, 60_000, "the whole answer after the reconnect");
      await answer(conversation);
      return "the answer is complete after the page reconnects";
    },

    async restart() {
      const jobPage = await openChat("member");
      const jobChat = await send(jobPage, toolCall("start_script_job", { script: "scripts/co-consult/financial-pipeline.ts" }));
      await decide(jobPage, "Approve");
      const jobId = (await answer(jobChat)).match(/job ([0-9a-f-]{36}) started/)?.[1];
      ensure(jobId, "no job id");
      await until("the job container", toolContainers, 30_000);
      const p = await openChat("second");
      const waiting = await send(p, toolCall("run_code", { language: "bun", code: 'console.log("after-restart")' }));
      await approvalCard(p);
      await compose(["restart", "cache", "workspace", "api"]);
      await compose(["up", "-d", "--wait"]);
      let tries = 0;
      // LibreChat may answer 503 SERVER_NOT_READY for a short time after /health is OK.
      for (;;) {
        tries++;
        await p.reload();
        await decide(p, "Approve");
        const done = await answer(waiting, 1, 20_000).catch(() => undefined);
        if (done) {
          ensure(done.includes("after-restart"), "the approved call did not run after the restart");
          break;
        }
        ensure(tries < 3, "the approval did not resume after the restart");
      }
      await jobPage.reload();
      await send(jobPage, toolCall("get_job", { jobId }));
      ensure((await answer(jobChat, 2)).includes("state: interrupted"), "the job does not read interrupted");
      await until("the job container to be gone", async () => !(await toolContainers()), 15_000);
      const after = await run(["co-consult"]);
      ensure(after.code === 0, `the converter cannot sign in after the restart: ${after.out.slice(-300)}`);
      return `the approval survived the restart (attempt ${tries}); the running job reads interrupted`;
    },

    async "agent-roles"() {
      const lead = agentId("pm");
      /** The calls of the web application, made by the signed-in page itself. */
      const asPerson = (p: Page, calls: Array<[method: string, path: string, body?: unknown]>): Promise<Array<{ status: number; body: any }>> =>
        p.eval(`(async () => {
          const { token } = await (await fetch("/api/auth/refresh", { method: "POST" })).json();
          const out = [];
          for (const [method, path, body] of ${JSON.stringify(calls)}) {
            const r = await fetch(path, { method, headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: body && JSON.stringify(body) });
            out.push({ status: r.status, body: await r.json().catch(() => null) });
          }
          return out;
        })()`);
      const BUILDER = `[...document.querySelectorAll('button, [role="button"], a')].some((e) => /^Agent Builder$/i.test((e.getAttribute("aria-label") || e.innerText || "").trim()))`;
      const agentDoc = (id: string) => mongo(`print(db.agents.findOne({ id: "${id}" })._id.toString())`);
      const own = { name: "contract-own", provider: "co-workspace", model: "mock-model" };

      const verify = async () => {
        for (const [name, permissions] of Object.entries(ROLE_PERMISSIONS)) {
          const wrong = roleDifferences(name, permissions, await tenantRole(name));
          ensure(!wrong.length, wrong.join("; "));
        }

        // An ordinary user: no create, copy, change, delete or share, and no builder.
        const member = await openChat("member");
        const share = { updated: [{ type: "user", id: await userId("outsider"), accessRoleId: "agent_viewer" }], removed: [], public: false };
        const tried = await asPerson(member, [
          ["POST", "/api/agents", own],
          ["POST", `/api/agents/${lead}/duplicate`],
          ["PATCH", `/api/agents/${lead}`, { name: "renamed" }],
          ["DELETE", `/api/agents/${lead}`],
          ["PUT", `/api/permissions/agent/${await agentDoc(lead)}`, share],
        ]);
        ensure(tried.every((r) => r.status === 403), `an ordinary user got ${tried.map((r) => r.status).join(",")} for create, copy, change, delete, share`);
        ensure(!(await member.eval(BUILDER)), "an ordinary user sees the agent builder");
        const chat = await send(member, `SUB ${agentId("analyst")} ${toolCall("write_file", { path: "output/roles-check.txt", content: "r" })}`);
        ensure((await answer(chat)).includes("wrote 1 bytes"), "an ordinary user cannot use the shared team");

        // An administrator keeps the builder, and may create and share.
        const admin = await openChat("admin");
        await admin.waitFor(BUILDER, 30_000, "the agent builder of the administrator");
        const [made] = await asPerson(admin, [["POST", "/api/agents", own]]);
        ensure(made.status === 201, `an administrator got ${made.status} for create`);
        const mine = await asPerson(admin, [
          ["PUT", `/api/permissions/agent/${await agentDoc(made.body.id)}`, share],
          ["DELETE", `/api/agents/${made.body.id}`],
        ]);
        ensure(mine.every((r) => r.status === 200), `an administrator got ${mine.map((r) => r.status).join(",")} for share, delete`);

        // The converter, with its own role.
        const api = client();
        const agent = {
          name: "contract-converter-agent", description: "Removed again.", instructions: "x", provider: "co-workspace", model: "mock-model",
          model_parameters: { maxContextTokens: 8000 }, tools: [], skills: [], skills_enabled: false, subagents: { enabled: false }, recursion_limit: 10,
        };
        const { id } = await api.createAgent(agent);
        await api.updateAgent(id, { ...agent, instructions: "y" });
        ensure((await api.getAgent(id))?.instructions === "y", "the converter's change was not stored");
        await api.deleteAgent(id);
        const skill = await api.createSkill({ name: "contract-role-skill", description: "Removed again.", body: "x" });
        await api.updateSkill(skill.id, skill.version, { name: "contract-role-skill", description: "Removed again.", body: "y" });
        await api.deleteSkill(skill.id);
      };

      // A service account that an earlier version made has the role of ordinary users.
      const account = `{ _id: ObjectId("${SERVICE_ACCOUNT.id}") }`;
      await mongo(`db.users.updateOne(${account}, { $set: { role: "USER" } })`);
      await ops(["service-account"]);
      ensure((await mongo(`print(db.users.findOne(${account}).role)`)) === SERVICE_ACCOUNT.role, "an existing service account keeps its old role");
      await setRoles();
      await verify();

      await compose(["restart", "api"]);
      await compose(["up", "-d", "--wait"]);
      // LibreChat may answer 503 SERVER_NOT_READY for a short time after /health is OK.
      await until("the server", async () => (await fetch(`${base}/api/config`, { headers: { "user-agent": UA } })).ok, 60_000);
      await Bun.sleep(3000);
      await verify();
      return "an ordinary user is refused create, copy, change, delete and share, sees no builder and uses the shared team; an administrator creates and shares; the converter creates, changes and deletes; the same after a restart";
    },

    async upgrade() {
      if (!opts.upgradeFrom) throw new NotRun("pass --upgrade-from <image of the previous release>");
      if (!oldChat) throw new NotRun("no installed Chrome or Chromium");
      const p = await page("admin");
      await p.goto(`${base}/c/${oldChat}`);
      await p.waitFor(`document.body.innerText.includes("${MARKER}") && /\\bDONE\\b/.test(document.body.innerText)`, 30_000, "the conversation of the previous release");
      return `the list ran on data created by ${opts.upgradeFrom.split("@")[0]}: its accounts sign in and its conversation opens`;
    },
  };

  let failed = 0;
  let skipped = 0;
  try {
    writeFixtureTeam(join(state, "templates"));
    console.log(`starting ${PROJECT} on ${base} (state ${state})`);
    const start = async (image: string) => {
      const started = await sh([up], image ? { ...env, LIBRECHAT_IMAGE: image } : env);
      ensure(started.code === 0, `up.sh failed: ${started.out.slice(-1500)}`);
    };
    const noBrowser = findBrowser() ? "" : "no installed Chrome or Chromium";
    if (!noBrowser) browser = await Browser.launch();

    await start(opts.upgradeFrom);
    for (const who of users) {
      await ops([who === "admin" ? "create-admin" : "create-user", email(who), `Contract ${who}`, `contract-${who}`], `${password}\n`);
      // The documented order: the roles right after the first administrator. The previous
      // release of an upgrade run gets them after the upgrade, as an operator would.
      if (who === "admin" && !opts.upgradeFrom) {
        const early = await run(["co-consult", "--apply"]);
        ensure(early.code !== 0, "the converter worked before the role step");
        await setRoles();
      }
    }
    if (opts.upgradeFrom) {
      if (browser) {
        const p = await page("admin");
        await p.waitFor(`!!document.querySelector("#prompt-textarea")`);
        // The previous release has no team yet, so the model endpoint is named: without it, it
        // may preselect the agents endpoint with no agent.
        await p.goto(`${base}/c/new?endpoint=co-workspace&model=mock-model`);
        await p.waitFor(`!!document.querySelector("#prompt-textarea")`);
        await Bun.sleep(1500);
        // Not `send`: the previous release puts the id in the address only with the answer.
        await p.type("#prompt-textarea", MARKER);
        await until("the message to be sent", async () => {
          await p.enter();
          await Bun.sleep(1000);
          return p.eval(`document.querySelector("#prompt-textarea")?.value === ""`);
        }, 30_000);
        // The previous release sometimes stores an answer and does not draw it until a reload.
        if (!(await p.waitFor(`/\\bDONE\\b/.test(document.body.innerText)`, 30_000).catch(() => false))) {
          await p.reload();
          await p.waitFor(`/\\bDONE\\b/.test(document.body.innerText)`, 60_000, "an answer on the previous release");
        }
        oldChat = (await p.waitFor(`location.pathname.match(/^\\/c\\/([0-9a-f-]{36})$/)?.[1]`, 30_000, "the id of the old conversation")) as string;
      }
      const down = await sh([up, "down"], env);
      ensure(down.code === 0, `down failed: ${down.out.slice(-600)}`);
      pages.clear();
      await start("");
    }
    if (opts.upgradeFrom) await setRoles();
    const applied = await run(["co-consult", "--apply"]);
    ensure(applied.code === 0, applied.out.slice(-600));

    for (const name of CHECKS) {
      // Later browser checks need the sharing that share-user sets up.
      const needed = !opts.only || name === opts.only || (name === "share-user" && BROWSER_CHECKS.includes(opts.only));
      if (!needed) continue;
      try {
        if (noBrowser && BROWSER_CHECKS.includes(name)) throw new NotRun(noBrowser);
        const before = reloads;
        const typed = retypes;
        const detail = await checks[name]();
        const note = reloads > before ? ` [needed ${reloads - before} page reload(s): LibreChat sent no request for a confirm button]` : "";
        const again = retypes > typed ? ` [needed ${retypes - typed} retype(s): LibreChat sent no people search]` : "";
        console.log(`PASS    ${name}: ${detail}${note}${again}`);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (e instanceof NotRun) {
          skipped++;
          console.log(`NOT RUN ${name}: ${message}`);
        } else {
          failed++;
          console.log(`FAIL    ${name}: ${message.slice(0, 700)}`);
          for (const [who, p] of process.env.CONTRACT_ARTIFACTS ? pages : []) {
            const shot = await p.send("Page.captureScreenshot", {}).catch(() => undefined);
            if (shot) writeFileSync(join(process.env.CONTRACT_ARTIFACTS!, `${name}-${who}.png`), Buffer.from(shot.data, "base64"));
          }
        }
      }
    }
  } catch (e) {
    failed++;
    console.log(`FAIL    setup: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    browser?.close();
    if (opts.keep) console.log(`kept: project ${PROJECT}, state ${state}`);
    else {
      const down = await sh([up, "down", "-v", "--remove-orphans"], env);
      if (down.code === 0) rmSync(state, { recursive: true, force: true });
      else console.log(`[WARN] the project could not be removed: ${down.out.slice(-300)}`);
    }
  }
  console.log(`${failed} failed, ${skipped} not run`);
  return failed ? 1 : 0;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
