/** Chat attachments — upload API, ownership, limits, runtime delivery and cleanup
 * (design 2026-12-20-co-workspace-attachments-design). */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { handleRequest, createState } from "../../services/co-workspace/src/server";
import type { GatewayState } from "../../services/co-workspace/src/state";
import { AttachmentStore } from "../../services/co-workspace/src/attachment-store";
import { AttachmentStaging } from "../../services/co-workspace/src/attachment-staging";
import { hermesSpawnArgv, turnSpawnArgv } from "../../services/co-workspace/src/hermes";
import { validateMounts } from "../../services/co-workspace/src/docker-broker-policy";

const root = mkdtempSync(join(tmpdir(), "gw-attachments-"));
const dataDir = join(root, "data");
const workspaceDir = join(root, "ws");
const seedHome = join(root, "seed");
const binDir = join(root, "bin");
mkdirSync(workspaceDir, { recursive: true });
mkdirSync(seedHome, { recursive: true });
mkdirSync(binDir, { recursive: true });

const fakeHermes = join(binDir, "fake-hermes.ts");
writeFileSync(
  fakeHermes,
  `import { readFileSync } from "node:fs";
const input = await Bun.stdin.text();
if (input.includes("HOLD")) await Bun.sleep(4000);
let out = "no-attachment";
const m = input.match(/Attached files[^\\n]*\\n([^\\n]+)/);
if (m) {
  const p = m[1].match(/->\\s+(\\S+)/);
  if (p) out = "ATTACHMENT:" + readFileSync(p[1], "utf8");
}
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-att", timestamp: 1 }));
console.log(JSON.stringify({ type: "text", text: out, timestamp: 2 }));
console.log(JSON.stringify({ type: "result", session_id: "sess-att", exit_code: 0, text: out, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
`,
);
chmodSync(fakeHermes, 0o755);

const cfg = loadConfig({
  CO_WORKSPACE_HOST: "127.0.0.1",
  CO_WORKSPACE_PORT: "0",
  CO_WORKSPACE_DATA_DIR: dataDir,
  CO_WORKSPACE_WORKSPACE_DIR: workspaceDir,
  CO_WORKSPACE_VARIANTS: "co-architect",
  CO_WORKSPACE_LOGIN_REQUIRED: "true",
  CO_WORKSPACE_CSRF_REQUIRED: "true",
  CO_WORKSPACE_ALLOW_ANON_PROVISIONING: "false",
  CO_WORKSPACE_TENANT_MAX_TURNS: "100",
  CO_WORKSPACE_TENANT_MAX_TOKENS: "100000",
  CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "200000",
  HERMES_BIN: fakeHermes,
  HERMES_BIN_PREFIX: "bun",
  CO_WORKSPACE_HERMES_SEED_HOME: seedHome,
});

const state: GatewayState = createState(cfg);
const alice = state.users.createUser({ email: "alice@att.test", name: "Alice", password: "password-1", role: "user" })!;
const bob = state.users.createUser({ email: "bob@att.test", name: "Bob", password: "password-1", role: "user" })!;
const aliceCookie = `gw_session=${state.users.createSession(alice.id)}`;
const bobCookie = `gw_session=${state.users.createSession(bob.id)}`;

function addTenant(id: string, owner: string): void {
  const projectDir = join(root, `p-${id}`);
  const hermesHome = join(root, `h-${id}`);
  mkdirSync(projectDir, { recursive: true });
  mkdirSync(hermesHome, { recursive: true });
  state.registry.upsert({
    tenantId: id,
    variant: "co-architect",
    status: "ready",
    createdAt: new Date().toISOString(),
    projectDir,
    hermesHome,
    sessions: 0,
    inputTokens: 0,
    outputTokens: 0,
    ownerPrincipal: owner,
    name: `team-${id}`,
  });
}
addTenant("att-a", alice.principal);
addTenant("att-b", bob.principal);

function req(path: string, init: RequestInit, cookie?: string): Promise<Response> {
  const headers: Record<string, string> = {
    "x-requested-with": "co-workspace",
    ...(cookie ? { cookie } : {}),
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  };
  return handleRequest(state, new Request(`http://127.0.0.1${path}`, { ...init, headers }));
}

function upload(tenantId: string, turnId: string, name: string, body: BodyInit, cookie?: string): Promise<Response> {
  return req(
    `/tenants/${tenantId}/attachments?turnId=${encodeURIComponent(turnId)}&name=${encodeURIComponent(name)}`,
    { method: "POST", body },
    cookie,
  );
}

function sseText(body: string): string {
  let out = "";
  for (const frame of body.split("\n\n")) {
    if (!frame.startsWith("data: ")) continue;
    const payload = JSON.parse(frame.slice(6));
    if (payload.type === "text") out += payload.text;
  }
  return out;
}

async function chat(tenantId: string, payload: Record<string, unknown>, cookie: string): Promise<Response> {
  return req(
    `/tenants/${tenantId}/chat`,
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) },
    cookie,
  );
}

function stagingDirs(): string[] {
  const dir = join(dataDir, "attachments");
  return existsSync(dir) ? readdirSync(dir).filter((n) => n.startsWith("turn-")) : [];
}

afterAll(() => {
  // Close SQLite stores before deleting temp dirs — Windows CI holds file locks
  // until the handles are released (EBUSY on rm of the fixture root).
  for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
    try {
      (store as { close?: () => void }).close?.();
    } catch {
      /* best effort */
    }
  }
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe("attachments upload API and ownership", () => {
  test("unauthenticated upload is rejected before any body is consumed", async () => {
    const res = await upload("att-a", "turn-aaaaaaaa", "a.txt", "secret");
    expect(res.status).toBe(401);
  });

  test("cross-tenant access is denied; invalid names and turn ids are rejected", async () => {
    const turnId = "turn-20261221-0001";
    expect((await upload("att-a", turnId, "a.txt", "x", bobCookie)).status).toBe(403);
    expect((await upload("att-a", turnId, "../evil.txt", "x", aliceCookie)).status).toBe(400);
    expect((await upload("att-a", turnId, "nested/evil.txt", "x", aliceCookie)).status).toBe(400);
    expect((await upload("att-a", "short", "a.txt", "x", aliceCookie)).status).toBe(400);
    expect((await upload("att-a", turnId, "a.txt", "x", aliceCookie)).status).toBe(201);
  });

  test("streaming byte limit and file count limit return typed errors", async () => {
    const over = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < 11; i++) c.enqueue(new Uint8Array(1024 * 1024));
        c.close();
      },
    });
    const res = await req(
      "/tenants/att-a/attachments?turnId=turn-limit-bytes&name=big.bin",
      { method: "POST", body: over, duplex: "half" } as RequestInit,
      aliceCookie,
    );
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ code: "attachment_too_large" });

    const turnId = "turn-limit-count";
    for (let i = 0; i < 5; i++) {
      expect((await upload("att-a", turnId, `f${i}.txt`, `v${i}`, aliceCookie)).status).toBe(201);
    }
    const sixth = await upload("att-a", turnId, "f6.txt", "v6", aliceCookie);
    expect(sixth.status).toBe(409);
    expect(await sixth.json()).toMatchObject({ code: "attachment_limit_exceeded" });
  });

  test("attachments are bound to principal, tenant and turn; replay and cross-request use fail", async () => {
    const turnId = "turn-bind-0001";
    const up = await upload("att-a", turnId, "note.txt", "hello", aliceCookie);
    expect(up.status).toBe(201);
    const { id } = await up.json();

    // Wrong turn id cannot use the attachment.
    const wrongTurn = await chat("att-a", { message: "hi", turnId: "turn-bind-0002", attachmentIds: [id] }, aliceCookie);
    expect(wrongTurn.status).toBe(409);
    expect(await wrongTurn.json()).toMatchObject({ code: "attachment_turn_used" });

    // Another principal cannot use it in their own tenant either (denied without leak).
    const bobUse = await chat("att-b", { message: "hi", turnId, attachmentIds: [id] }, bobCookie);
    expect(bobUse.status).toBe(409);

    // The owner can send it once; delivery, cleanup and replay refusal follow.
    const before = new Set(stagingDirs());
    const ok = await chat("att-a", { message: "read attached", turnId, attachmentIds: [id] }, aliceCookie);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("x-run-id")).toBeTruthy();
    const text = sseText(await ok.text());
    expect(text).toContain("ATTACHMENT:hello");
    expect(stagingDirs().filter((d) => !before.has(d))).toEqual([]);

    const replay = await chat("att-a", { message: "read again", turnId, attachmentIds: [id] }, aliceCookie);
    expect(replay.status).toBe(409);
  });

  test("delete removes an upload before dispatch", async () => {
    const turnId = "turn-delete-01";
    const up = await upload("att-a", turnId, "drop.txt", "bye", aliceCookie);
    const { id } = await up.json();
    const del = await req(`/tenants/att-a/attachments/${id}?turnId=${turnId}`, { method: "DELETE" }, aliceCookie);
    expect(del.status).toBe(200);
    const use = await chat("att-a", { message: "hi", turnId, attachmentIds: [id] }, aliceCookie);
    expect(use.status).toBe(409);
  });

  test("cancellation still releases the staged files", async () => {
    const turnId = "turn-cancel-01";
    const up = await upload("att-a", turnId, "slow.txt", "slow", aliceCookie);
    const { id } = await up.json();
    const before = new Set(stagingDirs());
    const res = await chat("att-a", { message: "HOLD", turnId, attachmentIds: [id] }, aliceCookie);
    expect(res.status).toBe(200);
    const runId = res.headers.get("x-run-id")!;
    await Bun.sleep(200);
    const cancel = await req(`/tenants/att-a/runs/${runId}/cancel`, { method: "POST" }, aliceCookie);
    expect(cancel.status).toBe(200);
    await res.text();
    expect(stagingDirs().filter((d) => !before.has(d))).toEqual([]);
  });

  test("failed dispatch before the stream releases staged uploads", async () => {
    addTenant("att-quota", alice.principal);
    const rec = state.registry.get("att-quota")!;
    state.registry.upsert({ ...rec, sessions: 100 });
    const turnId = "turn-quota-01";
    const before = new Set(stagingDirs());
    const up = await upload("att-quota", turnId, "quota.txt", "q", aliceCookie);
    expect(up.status).toBe(201);
    const { id } = await up.json();
    expect(stagingDirs().filter((d) => !before.has(d))).toHaveLength(1);
    const res = await chat("att-quota", { message: "hi", turnId, attachmentIds: [id] }, aliceCookie);
    expect(res.status).toBe(429);
    expect(stagingDirs().filter((d) => !before.has(d))).toEqual([]);
  });
});

describe("attachments storage boundaries", () => {
  test("boot cleanup removes crash residue; expiry purges unused uploads", async () => {
    const storeRoot = join(root, "store-test");
    mkdirSync(join(storeRoot, "turn-stale-crash"), { recursive: true });
    writeFileSync(join(storeRoot, "turn-stale-crash", "junk"), "x");
    const store = new AttachmentStore(storeRoot);
    expect(readdirSync(storeRoot)).toEqual([]);

    let now = 1_000_000;
    const timed = new AttachmentStore(join(root, "store-ttl"), { ttlMs: 1000, now: () => now });
    const owner = { principal: "alice", tenantId: "t1", turnId: "turn-ttl-01" };
    const up = await timed.add(owner, new Blob(["data"]).stream(), "a.txt");
    expect(readdirSync(join(root, "store-ttl")).length).toBe(1);
    now += 2000;
    expect(await timed.purgeExpired()).toBe(1);
    expect(readdirSync(join(root, "store-ttl"))).toEqual([]);
    await expect(timed.validateTurn(owner, [up.id])).rejects.toThrow();
    await timed.shutdown();
    await store.shutdown();
  });

  test("validateTurn/claimTurn purge expired uploads; remove drops an emptied turn dir", async () => {
    let now = 2_000_000;
    const dir = join(root, "store-ttl-dispatch");
    const store = new AttachmentStore(dir, { ttlMs: 1000, now: () => now });
    const owner = { principal: "alice", tenantId: "t1", turnId: "turn-ttl-02" };
    const up = await store.add(owner, new Blob(["data"]).stream(), "a.txt");
    expect(readdirSync(dir).length).toBe(1);
    now += 2000;
    await expect(store.validateTurn(owner, [up.id])).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);

    const owner2 = { principal: "alice", tenantId: "t1", turnId: "turn-ttl-03" };
    const up2 = await store.add(owner2, new Blob(["data"]).stream(), "b.txt");
    await expect(store.claimTurn(owner2, [up2.id])).resolves.toMatchObject({ files: [{ name: "b.txt" }] });
    await store.releaseTurn(owner2);
    expect(readdirSync(dir)).toEqual([]);

    const owner3 = { principal: "alice", tenantId: "t1", turnId: "turn-ttl-04" };
    const up3 = await store.add(owner3, new Blob(["data"]).stream(), "c.txt");
    now += 2000;
    await expect(store.claimTurn(owner3, [up3.id])).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);

    const owner4 = { principal: "alice", tenantId: "t1", turnId: "turn-ttl-05" };
    const up4 = await store.add(owner4, new Blob(["data"]).stream(), "d.txt");
    expect(readdirSync(dir).length).toBe(1);
    expect(await store.remove(owner4, up4.id)).toBe(true);
    expect(readdirSync(dir)).toEqual([]);
    await store.shutdown();
  });

  test("symlinked attachment roots are rejected", async () => {
    const real = join(root, "real-root");
    mkdirSync(real, { recursive: true });
    const link = join(root, "link-root");
    // Symlink creation may be unavailable on some Windows CI accounts; tolerate failure there.
    try {
      const { symlinkSync } = await import("node:fs");
      symlinkSync(real, link);
    } catch {
      return;
    }
    const owner = { principal: "alice", tenantId: "t1", turnId: "turn-symlink-01" };
    await expect(AttachmentStaging.create(link, owner)).rejects.toThrow("unsafe attachment root");
    expect(() => new AttachmentStore(link)).toThrow("unsafe attachment root");
  });

  test("per-turn total byte cap is enforced across files", async () => {
    const dir = join(root, "staging-total");
    mkdirSync(dir, { recursive: true });
    const owner = { principal: "alice", tenantId: "t1", turnId: "turn-total-01" };
    const stage = await AttachmentStaging.create(dir, owner, { maxTotalBytes: 4 });
    await stage.add(owner, new Blob(["ab"]).stream(), "a.txt");
    await expect(stage.add(owner, new Blob(["cde"]).stream(), "b.txt")).rejects.toThrow("attachment total too large");
    await stage.dispose();
  });
});

describe("runtime and broker delivery shape", () => {
  test("bind-mode docker argv carries one read-only /work/attachments mount", () => {
    const argv = turnSpawnArgv({
      entrypointBin: "hermes",
      innerArgs: ["hermes", "chat"],
      container: {
        image: "co-workspace-runtime:latest",
        hostProjectDir: "/host/data/storage/alice/demo/project",
        hostHermesHome: "/host/data/storage/alice/demo/hermes-home",
        attachmentsHostDir: "/host/data/attachments/turn-1234",
      },
      projectSource: "/host/data/storage/alice/demo/project",
      homeLeaf: "hermes-home",
      homeSource: "/host/data/storage/alice/demo/hermes-home",
      envPairs: ["HERMES_HOME=/work/hermes-home", "HERMES_ACCEPT_HOOKS=1"],
    });
    const i = argv.indexOf("/host/data/attachments/turn-1234:/work/attachments:ro");
    expect(i).toBeGreaterThan(0);
    expect(argv[i - 1]).toBe("-v");
  });

  test("volume-mode docker argv carries a read-only named-volume subpath mount", () => {
    const argv = hermesSpawnArgv({
      hermesBin: "hermes",
      projectDir: "/data/storage/p/n/project",
      hermesHome: "/data/storage/p/n/hermes-home",
      message: "hi",
      sessionName: "gw-n",
      runBudgetSeconds: 60,
      maxTurns: 3,
      container: {
        image: "co-workspace-runtime:latest",
        dataVolume: "coworkspace-data",
        subpathBase: "storage/p/n",
        attachmentsVolume: "coworkspace-attachments",
        attachmentsSubpath: "turn-1234",
      },
    });
    expect(argv).toContain("--mount");
    expect(argv).toContain("type=volume,src=coworkspace-attachments,dst=/work/attachments,volume-subpath=turn-1234,readonly");
  });

  test("broker mount validation accepts only the read-only attachments subpath shape", () => {
    const cfg = { dataVolume: "coworkspace-data", attachmentsVolume: "coworkspace-attachments" };
    const base = [
      { Type: "volume", Source: "coworkspace-data", Target: "/work/project", VolumeOptions: { Subpath: "storage/p/n/project" } },
      { Type: "volume", Source: "coworkspace-data", Target: "/work/hermes-home", VolumeOptions: { Subpath: "storage/p/n/hermes-home" } },
    ];
    const ok = validateMounts(
      [...base, { Type: "volume", Source: "coworkspace-attachments", Target: "/work/attachments", ReadOnly: true, VolumeOptions: { Subpath: "turn-1234" } }],
      cfg,
      "hermes-home",
    );
    expect(ok.mounts).toHaveLength(3);
    expect(ok.mounts.at(-1)).toMatchObject({ Target: "/work/attachments", ReadOnly: true, VolumeOptions: { Subpath: "turn-1234" } });

    const reject = (extra: Record<string, unknown>) => {
      expect(() => validateMounts([...base, extra], cfg, "hermes-home")).toThrow();
    };
    reject({ Type: "volume", Source: "other", Target: "/work/attachments", ReadOnly: true, VolumeOptions: { Subpath: "turn-1234" } });
    reject({ Type: "volume", Source: "coworkspace-attachments", Target: "/work/attachments", ReadOnly: false, VolumeOptions: { Subpath: "turn-1234" } });
    reject({ Type: "volume", Source: "coworkspace-attachments", Target: "/work/project", ReadOnly: true, VolumeOptions: { Subpath: "turn-1234" } });
    reject({ Type: "volume", Source: "coworkspace-attachments", Target: "/work/attachments", ReadOnly: true, VolumeOptions: { Subpath: "../../etc" } });
    // Without a configured attachments volume the third mount is rejected as before.
    expect(() => validateMounts([...base, { Type: "volume", Source: "coworkspace-attachments", Target: "/work/attachments", ReadOnly: true, VolumeOptions: { Subpath: "turn-1234" } }], { dataVolume: "coworkspace-data" }, "hermes-home")).toThrow();
  });
});

describe("composer UI wiring (legacy + modular)", () => {
  test("both composers expose upload, remove and chat-send attachment flow", async () => {
    const { readFileSync } = await import("node:fs");
    const base = join(import.meta.dir, "..", "..", "services", "co-workspace", "web");
    const modular = readFileSync(join(base, "ws/chat.js"), "utf8");
    for (const marker of ["ws-attach", "/attachments?turnId=", "attachmentIds", "gatewayHeaders({ \"content-type\": \"application/octet-stream\" })", "turnId: attachmentTurnId"]) {
      expect(modular, `ws/chat.js marker ${marker}`).toContain(marker);
    }
    const legacy = readFileSync(join(base, "index.html"), "utf8");
    for (const marker of ['id="attachBtn"', 'id="attachInput"', 'id="composerAttachments"', "/attachments?turnId=", "attachmentIds", "chatPayload"]) {
      expect(legacy, `index.html marker ${marker}`).toContain(marker);
    }
    const html = readFileSync(join(base, "ws/workspace.html"), "utf8");
    expect(html).toContain(".ws-attachments");
    const { CATALOGS } = await import("../../services/co-workspace/web/i18n.js");
    for (const code of Object.keys(CATALOGS)) {
      for (const key of ["workspace.attach", "workspace.attachHint", "workspace.attachmentRemove", "workspace.attachmentUploadFailed", "workspace.attachmentTooMany", "workspace.attachmentTooLarge"]) {
        expect(CATALOGS[code][key], `${code}:${key}`).toBeTruthy();
      }
    }
  });
});
