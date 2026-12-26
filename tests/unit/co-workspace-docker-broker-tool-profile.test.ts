/** Broker tool profile: the one-shot, no-network containers of the workspace server.
 * The create body is a real docker CLI capture (create-request-tool.json). No real daemon. */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadBrokerConfig, startBroker, type BrokerHandle } from "../../services/co-workspace/src/docker-broker";
import {
  checkRoute, filterContainerList, loadToolPolicyConfig, TOOL_NAME_RE, validateBindsOnDisk, validateCreate, validateToolCreate,
} from "../../services/co-workspace/src/docker-broker-policy";
import { reapOrphanedTools, reapOrphanedTurns } from "../../services/co-workspace/src/reaper";
import { startFakeDockerDaemon } from "../helpers/fake-docker-daemon";

const posix = process.platform !== "win32";
const FIXTURES = join(import.meta.dir, "../fixtures/docker-cli");
const TOOL = JSON.parse(readFileSync(join(FIXTURES, "create-request-tool.json"), "utf8"));
const TURN = JSON.parse(readFileSync(join(FIXTURES, "create-request.json"), "utf8"));
const NAME = new URLSearchParams(TOOL.query).get("name") as string;
const WORKSPACE_ID = Array.from({ length: 16 }, (_, i) => i.toString(16)).join("");
const OTHER_WORKSPACE_ID = Array.from({ length: 16 }, (_, i) => (15 - i).toString(16)).join("");
const DATA = "/srv/cowdata";
const cfg = loadToolPolicyConfig({ CO_WORKSPACE_DATA_DIR_HOST: DATA, CO_WORKSPACE_TOOL_IMAGE: "co-workspace-tools:dev" });
const body = () => JSON.parse((TOOL.body as string).split("<DATA>").join(DATA));
const check = (b: unknown, c = cfg, name = NAME) => validateToolCreate(JSON.stringify(b), c, name);

describe("tool create profile", () => {
  test("the captured CLI request passes and is rebuilt canonically", () => {
    const r = check(body());
    expect(r.ok ? "" : r.reason).toBe("");
    if (!r.ok) return;
    expect((r.canonical.HostConfig as any).NetworkMode).toBe("none");
    expect((r.canonical.HostConfig as any).Binds).toHaveLength(3);
    expect(r.canonical.Env).toEqual([]);
    expect(r.facts.bindSources).toHaveLength(3);
  });

  const refused: Array<[string, (b: any) => void]> = [
    ["bridge network", (b) => { b.HostConfig.NetworkMode = "bridge"; }],
    ["default network", (b) => { b.HostConfig.NetworkMode = "default"; }],
    ["missing network mode", (b) => { delete b.HostConfig.NetworkMode; }],
    ["writable root", (b) => { b.HostConfig.ReadonlyRootfs = false; }],
    ["writable team mount", (b) => { b.HostConfig.Binds[0] = b.HostConfig.Binds[0].replace(/:ro$/, ":rw"); }],
    ["team mount without :ro", (b) => { b.HostConfig.Binds[0] = b.HostConfig.Binds[0].replace(/:ro$/, ""); }],
    ["mounts of two workspaces", (b) => { b.HostConfig.Binds[1] = b.HostConfig.Binds[1].replace(WORKSPACE_ID, OTHER_WORKSPACE_ID); }],
    ["both mounts of another workspace", (b) => { b.HostConfig.Binds = b.HostConfig.Binds.map((s: string) => s.replace(WORKSPACE_ID, OTHER_WORKSPACE_ID)); }],
    ["fourth mount", (b) => { b.HostConfig.Binds.push(`${DATA}/storage:/work/x:ro`); }],
    ["duplicate target", (b) => { b.HostConfig.Binds.push(b.HostConfig.Binds[1]); }],
    ["no conversation mount", (b) => { b.HostConfig.Binds.pop(); }],
    ["traversal in a source", (b) => { b.HostConfig.Binds[2] = b.HostConfig.Binds[2].replace("conversations/", "conversations/../"); }],
    ["data dir itself", (b) => { b.HostConfig.Binds[1] = `${DATA}:/work/shared`; }],
    ["docker socket", (b) => { b.HostConfig.Binds[1] = "/var/run/docker.sock:/work/shared"; }],
    ["any environment entry", (b) => { b.Env = ["OPENAI_API_KEY=x"]; }],
    ["other entry point", (b) => { b.Entrypoint = ["sh"]; }],
    ["other command", (b) => { b.Cmd = ["sh", "-c", "id"]; }],
    ["root user", (b) => { b.User = "0:0"; }],
    ["memory above 512 MB", (b) => { b.HostConfig.Memory = 536870913; }],
    ["extra swap", (b) => { b.HostConfig.MemorySwap = 1073741824; }],
    ["more than one CPU", (b) => { b.HostConfig.NanoCpus = 2e9; }],
    ["more than 256 processes", (b) => { b.HostConfig.PidsLimit = 257; }],
    ["no capability drop", (b) => { b.HostConfig.CapDrop = []; }],
    ["added capability", (b) => { b.HostConfig.CapAdd = ["SYS_ADMIN"]; }],
    ["privileged", (b) => { b.HostConfig.Privileged = true; }],
    ["no-new-privileges removed", (b) => { b.HostConfig.SecurityOpt = []; }],
    ["host pid namespace", (b) => { b.HostConfig.PidMode = "host"; }],
    ["larger tmpfs", (b) => { b.HostConfig.Tmpfs = { "/tmp": "rw,size=1g" }; }],
    ["exec tmpfs elsewhere", (b) => { b.HostConfig.Tmpfs["/run"] = "rw"; }],
    ["kept after exit", (b) => { b.HostConfig.AutoRemove = false; }],
    ["mounts key", (b) => { b.HostConfig.Mounts = [{ Type: "bind", Source: "/", Target: "/h" }]; }],
    ["network endpoint", (b) => { b.NetworkingConfig = { EndpointsConfig: { bridge: {} } }; }],
    ["turn image", (b) => { b.Image = "co-workspace-runtime:latest"; }],
    ["other instance", (b) => { b.Labels["co-workspace.instance"] = "other"; }],
    ["label for another workspace", (b) => { b.Labels["co-workspace.workspace"] = OTHER_WORKSPACE_ID; }],
    ["extra label", (b) => { b.Labels["co-workspace.turn"] = "1"; }],
  ];
  for (const [label, mutate] of refused) {
    test(`refused: ${label}`, () => {
      const b = body();
      mutate(b);
      expect(check(b).ok).toBe(false);
    });
  }

  test("refused when no tool image is configured, in volume mode, or for a foreign name", () => {
    expect(check(body(), loadToolPolicyConfig({ CO_WORKSPACE_DATA_DIR_HOST: DATA })).ok).toBe(false);
    expect(check(body(), loadToolPolicyConfig({ CO_WORKSPACE_DATA_VOLUME: "v", CO_WORKSPACE_TOOL_IMAGE: "co-workspace-tools:dev" })).ok).toBe(false);
    expect(check(body(), cfg, "co-workspace-turn-x-0614fe3b").ok).toBe(false);
    expect(TOOL_NAME_RE.test(NAME)).toBe(true);
  });

  test("a turn request still may not use network none", () => {
    const turnCfg = loadToolPolicyConfig({ CO_WORKSPACE_DATA_DIR_HOST: DATA });
    const b = JSON.parse((TURN.body as string).split("<DATA>").join(DATA));
    b.HostConfig.NetworkMode = "none";
    b.NetworkingConfig = { EndpointsConfig: {} };
    const r = validateCreate(JSON.stringify(b), turnCfg, new URLSearchParams(TURN.query).get("name") as string);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("NetworkMode");
  });

  test("kill and delete accept a tool name; list keeps both kinds of this instance", () => {
    for (const [method, path] of [["POST", `/containers/${NAME}/kill`], ["DELETE", `/containers/${NAME}`]]) {
      expect(checkRoute(method, path, cfg).allowed).toBe(true);
    }
    const mine = { Names: [`/${NAME}`], Labels: { "co-workspace.instance": "default" } };
    const other = { Names: [`/${NAME}`], Labels: { "co-workspace.instance": "other" } };
    const foreign = { Names: ["/co-workspace-co-workspace-1"], Labels: { "co-workspace.instance": "default" } };
    expect(filterContainerList([mine, other, foreign], cfg)).toEqual([mine]);
  });
});

let cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const f of cleanups.reverse()) await f();
  cleanups = [];
});

function disk() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "cows-tool-")));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const data = `${root}/data`;
  mkdirSync(`${data}/teams/co-consult/${"a".repeat(64)}`, { recursive: true });
  mkdirSync(`${data}/workspaces/${WORKSPACE_ID}/shared`, { recursive: true });
  mkdirSync(`${data}/workspaces/${WORKSPACE_ID}/conversations/11111111-2222-4333-8444-555555555555`, { recursive: true });
  return { root, data };
}

describe.skipIf(!posix)("broker with tool containers", () => {
  async function start(data: string) {
    const fake = startFakeDockerDaemon({ createId: "d".repeat(64) });
    const broker: BrokerHandle = startBroker({
      ...loadBrokerConfig({ CO_WORKSPACE_DATA_DIR_HOST: data, CO_WORKSPACE_BROKER_SOCKET: fake.socketPath, CO_WORKSPACE_TOOL_IMAGE: "co-workspace-tools:dev" }),
      port: 0,
      hostname: "127.0.0.1",
      log: () => {},
    });
    cleanups.push(async () => {
      await broker.stop();
      await fake.stop();
    });
    const call = (method: string, path: string, payload?: string) =>
      fetch(`http://127.0.0.1:${broker.port}/v1.56${path}`, {
        method, body: payload, headers: { connection: "close", ...(payload ? { "content-type": "application/json" } : {}) }, keepalive: false,
      });
    return { fake, call };
  }

  test("create, kill by name and delete reach the daemon", async () => {
    const { data } = disk();
    const { fake, call } = await start(data);
    const created = await call("POST", `/containers/create?name=${NAME}`, (TOOL.body as string).split("<DATA>").join(data));
    expect(created.status).toBe(201);
    expect((await call("POST", `/containers/${NAME}/kill`)).status).toBe(204);
    expect((await call("DELETE", `/containers/${NAME}?force=1`)).status).toBe(204);
    expect(fake.requests.some((r) => r.path.endsWith(`/containers/${"d".repeat(64)}/kill`))).toBe(true);
  });

  test("a symlink in a bind source is refused by the on-disk check", async () => {
    const { root, data } = disk();
    mkdirSync(`${root}/outside`);
    rmSync(`${data}/workspaces/${WORKSPACE_ID}/shared`, { recursive: true });
    symlinkSync(`${root}/outside`, `${data}/workspaces/${WORKSPACE_ID}/shared`);
    expect(validateBindsOnDisk([`${data}/workspaces/${WORKSPACE_ID}/shared:/work/shared`], data).ok).toBe(false);
    const { fake, call } = await start(data);
    const res = await call("POST", `/containers/create?name=${NAME}`, (TOOL.body as string).split("<DATA>").join(data));
    expect(res.status).toBe(403);
    expect(fake.requests.filter((r) => r.path.endsWith("/containers/create"))).toHaveLength(0);
  });
});

describe.skipIf(!posix)("reaper", () => {
  test("tool reaper removes only tool containers of its instance; turn reaper only turns", () => {
    const { root } = disk();
    const log = join(root, "log");
    const bin = join(root, "docker");
    writeFileSync(bin, `#!/bin/sh
echo "$@" >> "${log}"
if [ "$1" = ps ]; then
  case "$*" in
    *label=co-workspace.tool=1*label=co-workspace.instance=inst-a*) echo aaaaaaaaaaaa ;;
    *label=co-workspace.turn=1*) echo bbbbbbbbbbbb ;;
  esac
fi
`);
    chmodSync(bin, 0o755);
    expect(reapOrphanedTools({ dockerBin: bin, instanceId: "inst-a" })).toEqual({ found: 1, killed: 1 });
    expect(readFileSync(log, "utf8")).toContain("rm -f aaaaaaaaaaaa");
    expect(readFileSync(log, "utf8")).not.toContain("bbbbbbbbbbbb");
    expect(reapOrphanedTurns({ dockerBin: bin, instanceId: "inst-a" })).toEqual({ found: 1, killed: 1 });
  });
});
