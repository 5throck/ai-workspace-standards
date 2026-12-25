import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadWorkspaceConfig, type WorkspaceConfig } from "../../services/co-workspace/src/workspace/config";
import { ContainerFileBackend } from "../../services/co-workspace/src/workspace/files";
import { createLinkHandler, signLink, verifyLink, type LinkClaims } from "../../services/co-workspace/src/workspace/links";
import { ensureWorkspace, workspaceKey, type WorkspaceDirs } from "../../services/co-workspace/src/workspace/paths";
import { createTools } from "../../services/co-workspace/src/workspace/tools";
import { fakeDocker } from "./co-workspace-ws-fake-docker";

const posix = process.platform !== "win32";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "cows-links-")));
const caller = { userId: "0123456789abcdef01234567", conversationId: "11111111-2222-4333-8444-555555555555", variant: "co-consult" };
const KOREAN = `output/시장 분석 "초안" 1.bin`;
let fake: ReturnType<typeof fakeDocker>;
let cfg: WorkspaceConfig;
let dirs: WorkspaceDirs;
let handle: (req: Request) => Promise<Response>;

beforeAll(async () => {
  if (!posix) return;
  fake = fakeDocker();
  cfg = {
    ...loadWorkspaceConfig({
      WORKSPACE_SERVICE_TOKEN: "t".repeat(32), WORKSPACE_LINK_KEY: "k".repeat(32),
      WORKSPACE_DATA_DIR: join(dir, "data"), WORKSPACE_VARIANTS: "co-consult", WORKSPACE_PUBLIC_URL: "http://127.0.0.1:9041/",
    }),
    dockerBin: fake.bin,
  };
  dirs = await ensureWorkspace(cfg, caller);
  handle = createLinkHandler(cfg, new ContainerFileBackend(cfg));
});
afterAll(() => {
  fake?.stop();
  rmSync(dir, { recursive: true, force: true });
});

const claims = (over: Partial<LinkClaims> = {}): LinkClaims => ({ op: "get", key: workspaceKey(caller), conversationId: caller.conversationId, path: KOREAN, exp: Date.now() + 60_000, ...over });
const sign = (over: Partial<LinkClaims> = {}) => signLink(claims(over), cfg.linkKey);
const get = (path: string) => handle(new Request(`http://127.0.0.1${path}`));

describe.skipIf(!posix)("links", () => {
  test("a changed claim, signature, expiry or key is refused", () => {
    const token = sign();
    expect(verifyLink(token, cfg.linkKey)?.path).toBe(KOREAN);
    const [body, sig] = token.split(".");
    const changed = Buffer.from(JSON.stringify({ ...claims(), path: "output/other" })).toString("base64url");
    expect(verifyLink(`${changed}.${sig}`, cfg.linkKey)).toBeNull();
    expect(verifyLink(`${body}.${sig.slice(0, -2)}AA`, cfg.linkKey)).toBeNull();
    expect(verifyLink(sign({ exp: Date.now() - 1 }), cfg.linkKey)).toBeNull();
    expect(verifyLink(token, cfg.serviceToken)).toBeNull();
    for (const bad of ["", "a", "a.b.c", `${body}.`, sign({ key: "../x" })]) expect(verifyLink(bad, cfg.linkKey)).toBeNull();
  });

  test("a download keeps bytes and a Korean name, and is never rendered", async () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256);
    writeFileSync(join(dirs.conversation, KOREAN), bytes);
    const r = await get(`/files/${sign()}`);
    expect(r.status).toBe(200);
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(bytes);
    const disposition = r.headers.get("content-disposition")!;
    expect(disposition.startsWith("attachment;")).toBe(true);
    expect(decodeURIComponent(disposition.split("filename*=UTF-8''")[1])).toBe(KOREAN.slice("output/".length));
    expect(r.headers.get("content-type")).toBe("application/octet-stream");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toBe("private, no-store");
  });

  test("an invalid link, a put link on download and a symlink give 404 with a readable page", async () => {
    mkdirSync(join(dirs.conversation, "output"), { recursive: true });
    writeFileSync(join(dir, "secret"), "OTHER-WORKSPACE-SECRET");
    symlinkSync(join(dir, "secret"), join(dirs.conversation, "output/link"));
    for (const path of ["/files/nonsense", `/files/${sign()}x`, `/files/${sign({ op: "put", path: "inputs" })}`, `/upload/${sign()}`,
      `/files/${sign({ path: "output/link" })}`, `/files/${sign({ path: "output/missing" })}`, `/files/${sign({ path: "../../secret" })}`]) {
      const r = await get(path);
      expect(r.status).toBe(404);
      const page = await r.text();
      expect(page).toContain("<h1>");
      expect(page).toContain('lang="en"');
      expect(page).not.toContain("OTHER-WORKSPACE-SECRET");
    }
    const put = await handle(new Request(`http://127.0.0.1/upload/${sign()}`, { method: "POST", body: new FormData() }));
    expect(put.status).toBe(404);
  });

  test("share_file returns a link that downloads the file; missing and team files are refused", async () => {
    writeFileSync(join(dirs.conversation, "output/a.txt"), "shared body");
    const tool = createTools(cfg).find((t) => t.name === "share_file")!;
    const ctx = { caller, signal: new AbortController().signal };
    const r = await tool.run({ path: "output/a.txt" }, ctx);
    const url = r.text.match(/http:\/\/127\.0\.0\.1:9041\/files\/\S+/)![0];
    expect(await (await handle(new Request(url))).text()).toBe("shared body");
    const c = verifyLink(url.split("/files/")[1], cfg.linkKey)!;
    expect(c.exp - Date.now()).toBeLessThanOrEqual(10 * 60_000);
    for (const path of ["output/none", "output", "team/scripts/x.ts", "../x"]) expect((await tool.run({ path }, ctx)).isError).toBe(true);
  });
});

describe.skipIf(!posix)("links: one transfer at a time", () => {
  const SIZE = 8 * 1024 * 1024;
  const content = new Uint8Array(SIZE).fill(7);
  let signals: AbortSignal[] = [];
  const backend = (download: () => Promise<Uint8Array> = async () => content) =>
    ({
      download: (_d: unknown, _p: string, signal?: AbortSignal) => (signal && signals.push(signal), download()),
    }) as unknown as ContainerFileBackend;
  const request = (signal?: AbortSignal) => new Request(`http://127.0.0.1/files/${sign()}`, { signal });
  const upload = () => new Request(`http://127.0.0.1/upload/${sign({ op: "put", path: "inputs" })}`, { method: "POST", body: new FormData() });
  /** The status of a new download, and the slot is given back. */
  async function probe(h: (req: Request) => Promise<Response>): Promise<number> {
    const r = await h(request());
    await r.arrayBuffer();
    return r.status;
  }

  test("a second download is refused until the first one has been sent", async () => {
    const h = createLinkHandler(cfg, backend());
    const first = await h(request());
    const second = await h(request());
    expect(second.status).toBe(503);
    expect(second.headers.get("retry-after")).toBeTruthy();
    expect(await second.text()).toContain("<h1>");
    expect((await first.arrayBuffer()).byteLength).toBe(SIZE);
    expect(await probe(h)).toBe(200);
  });

  test("the slot is taken before the file is read, and uploads share it", async () => {
    let finish!: (b: Uint8Array) => void;
    const h = createLinkHandler(cfg, backend(() => new Promise((resolve) => (finish = resolve))));
    const first = h(request());
    expect((await h(request())).status).toBe(503);
    expect((await h(upload())).status).toBe(503);
    finish(content);
    const sending = await first;
    expect((await h(upload())).status).toBe(503);
    await sending.arrayBuffer();
    expect((await h(upload())).status).toBe(400); // accepted: the empty form is read and answered
  });

  test("a download is refused while an upload is received", async () => {
    const h = createLinkHandler(cfg, backend());
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const slow = new Request(upload().url, {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=x" },
      body: new ReadableStream<Uint8Array>({ start: (c) => void (body = c) }),
    });
    const first = h(slow);
    await Bun.sleep(20);
    expect((await h(request())).status).toBe(503);
    body.close();
    await first;
    expect(await probe(h)).toBe(200);
  });

  test("the slot is given back after an error, a cancelled body and an aborted request", async () => {
    let fail = true;
    const h = createLinkHandler(cfg, backend(async () => {
      if (fail) throw new Error("container failed");
      return content;
    }));
    expect((await h(request())).status).toBe(500);
    fail = false;
    expect(await probe(h)).toBe(200);

    await (await h(request())).body!.cancel();
    expect(await probe(h)).toBe(200);

    const client = new AbortController();
    signals = [];
    expect((await h(request(client.signal))).status).toBe(200);
    client.abort();
    expect(signals[0].aborted).toBe(true); // the tool container is stopped by the same signal
    expect(await probe(h)).toBe(200);
  });

  test("a download whose answer cannot be built gives the slot back once only", async () => {
    let hold = false;
    let finish!: (b: Uint8Array) => void;
    const h = createLinkHandler(cfg, backend(() => (hold ? new Promise((resolve) => (finish = resolve)) : Promise.resolve(content))), undefined, 50);
    // A lone surrogate cannot be encoded into the file name header.
    expect((await h(new Request(`http://127.0.0.1/files/${sign({ path: "output/\ud800" })}`))).status).toBe(500);
    hold = true;
    const second = h(request());
    await Bun.sleep(120); // past the time limit of the failed download
    expect((await h(upload())).status).toBe(503);
    finish(content);
    await (await second).arrayBuffer();
  });

  test("a body that is not fetched in time is dropped and the slot is given back", async () => {
    const h = createLinkHandler(cfg, backend(), undefined, 50);
    const stalled = await h(request());
    await Bun.sleep(120);
    expect(await probe(h)).toBe(200);
    expect(stalled.arrayBuffer()).rejects.toThrow();
  });

  test("over a socket, a client that disconnects or stops reading does not keep the slot", async () => {
    const h = createLinkHandler(cfg, backend(), undefined, 500);
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: h });
    const stall = async () => {
      const socket = connect(server.port!, "127.0.0.1");
      socket.on("error", () => {});
      await new Promise<void>((resolve) => socket.once("connect", () => resolve()));
      socket.write(`GET /files/${sign()} HTTP/1.1\r\nHost: x\r\n\r\n`);
      await new Promise<void>((resolve) => socket.once("data", () => resolve()));
      socket.pause();
      return socket;
    };
    const status = async () => {
      const r = await fetch(`http://127.0.0.1:${server.port}/files/${sign()}`);
      await r.arrayBuffer();
      return r.status;
    };
    try {
      const gone = await stall();
      expect(await status()).toBe(503); // the server holds the rest of the file
      gone.destroy();
      await Bun.sleep(100); // well before the 500 ms limit
      expect(await status()).toBe(200);

      const idle = await stall();
      await Bun.sleep(800);
      expect(await status()).toBe(200);
      idle.destroy();
    } finally {
      server.stop(true);
    }
  });
});
