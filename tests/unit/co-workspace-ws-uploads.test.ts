import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadWorkspaceConfig, type WorkspaceConfig } from "../../services/co-workspace/src/workspace/config";
import { ContainerFileBackend } from "../../services/co-workspace/src/workspace/files";
import { createLinkHandler, verifyLink } from "../../services/co-workspace/src/workspace/links";
import { ensureWorkspace, type WorkspaceDirs } from "../../services/co-workspace/src/workspace/paths";
import { createTools } from "../../services/co-workspace/src/workspace/tools";
import { fakeDocker } from "./co-workspace-ws-fake-docker";

const posix = process.platform !== "win32";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "cows-up-")));
const caller = { userId: "0123456789abcdef01234567", conversationId: "11111111-2222-4333-8444-555555555555", variant: "co-consult" };
const MiB = 1024 * 1024;
let fake: ReturnType<typeof fakeDocker>;
let cfg: WorkspaceConfig;
let dirs: WorkspaceDirs;
let handle: (req: Request) => Promise<Response>;
let url: string;

beforeAll(async () => {
  if (!posix) return;
  fake = fakeDocker();
  cfg = {
    ...loadWorkspaceConfig({
      WORKSPACE_SERVICE_TOKEN: "t".repeat(32), WORKSPACE_LINK_KEY: "k".repeat(32),
      WORKSPACE_DATA_DIR: join(dir, "data"), WORKSPACE_VARIANTS: "co-consult",
    }),
    dockerBin: fake.bin,
  };
  handle = createLinkHandler(cfg, new ContainerFileBackend(cfg));
  const r = await createTools(cfg).find((t) => t.name === "import_upload")!.run({}, { caller, signal: new AbortController().signal });
  url = r.text.match(/http:\/\/\S+\/upload\/\S+/)![0];
});
beforeEach(async () => {
  if (!posix) return;
  dirs = await ensureWorkspace(cfg, caller);
  rmSync(join(dirs.conversation, "inputs"), { recursive: true, force: true });
  dirs = await ensureWorkspace(cfg, caller);
});
afterAll(() => {
  fake?.stop();
  rmSync(dir, { recursive: true, force: true });
});

const send = (files: Array<[string, string | Uint8Array]>) => {
  const form = new FormData();
  for (const [name, body] of files) form.append("files", new Blob([body as BlobPart]), name);
  return handle(new Request(url, { method: "POST", body: form }));
};
const inputs = () => readdirSync(join(dirs.conversation, "inputs"));

describe.skipIf(!posix)("uploads", () => {
  test("import_upload returns a signed put link to a page with a labelled file field", async () => {
    const c = verifyLink(url.split("/upload/")[1], cfg.linkKey)!;
    expect(c.op).toBe("put");
    expect(c.exp - Date.now()).toBeLessThanOrEqual(10 * 60_000);
    const r = await handle(new Request(url));
    expect(r.status).toBe(200);
    const page = await r.text();
    expect(page).toContain('enctype="multipart/form-data"');
    expect(page).toContain('<label for="files"');
    expect(page).toContain('name="viewport"');
    // A long name without a space must wrap, or the page scrolls sideways at 375 px.
    expect(page).toMatch(/main\{[^}]*overflow-wrap:anywhere/);
  });

  test("files land in inputs/ unchanged, without an execute bit, with Korean names", async () => {
    const binary = Uint8Array.from({ length: 1000 }, (_, i) => 255 - (i % 256));
    const r = await send([["시장 자료 (초안).csv", "a,b\n"], [`say "hi".bin`, binary]]);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("inputs/");
    expect(inputs().sort()).toEqual([`say "hi".bin`, "시장 자료 (초안).csv"].sort());
    expect(new Uint8Array(readFileSync(join(dirs.conversation, `inputs/say "hi".bin`)))).toEqual(binary);
    for (const f of inputs()) expect(lstatSync(join(dirs.conversation, "inputs", f)).mode & 0o111).toBe(0);
  });

  test("symlinks that a script left in inputs/ are never followed", async () => {
    const outside = join(dir, "outside");
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, "victim"), "original");
    symlinkSync(join(outside, "victim"), join(dirs.conversation, "inputs/a.txt"));
    const r = await send([["a.txt", "attack"]]);
    expect(r.status).toBe(400);
    expect(readFileSync(join(outside, "victim"), "utf8")).toBe("original");
    // inputs/ itself replaced by a link: the link is removed, nothing is written outside.
    rmSync(join(dirs.conversation, "inputs"), { recursive: true });
    symlinkSync(outside, join(dirs.conversation, "inputs"));
    expect((await send([["b.txt", "new"]])).status).toBe(200);
    expect(existsSync(join(outside, "b.txt"))).toBe(false);
    expect(lstatSync(join(dirs.conversation, "inputs")).isDirectory()).toBe(true);
  });

  test("more than 5 files, a file above 10 MiB and bad names are refused, and nothing is written", async () => {
    for (const files of [
      Array.from({ length: 6 }, (_, i) => [`f${i}`, "x"] as [string, string]),
      [["ok.txt", "x"], ["big.bin", new Uint8Array(10 * MiB + 1)]] as Array<[string, Uint8Array | string]>,
      [["ok.txt", "x"], [".env", "A=1"]] as Array<[string, string]>,
      [] as Array<[string, string]>,
    ]) {
      expect((await send(files)).status).toBeGreaterThanOrEqual(400);
      expect(inputs()).toEqual([]);
    }
  });

  test("a path in a file name is reduced to its base name", async () => {
    expect((await send([["../../x/evil.txt", "x"]])).status).toBe(200);
    expect(inputs()).toEqual(["evil.txt"]);
  });

  test("one upload body at a time: a second one is refused until the first has ended", async () => {
    let finish!: () => void;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode("--b\r\n"));
        finish = () => c.close();
      },
    });
    const first = handle(new Request(url, { method: "POST", body, headers: { "content-type": "multipart/form-data; boundary=b" } }));
    await Bun.sleep(20);
    const second = await send([["second.txt", "2"]]);
    expect(second.status).toBe(503);
    expect(await second.text()).toContain("Another file is being transferred");
    finish();
    await first;
    expect((await send([["third.txt", "3"]])).status).toBe(200);
  });

  test("the size limit counts while it streams, whatever length is declared", async () => {
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent > 80 * MiB) return c.close();
        sent += MiB;
        c.enqueue(new Uint8Array(MiB));
      },
    });
    const r = await handle(new Request(url, { method: "POST", body, headers: { "content-type": "multipart/form-data; boundary=x", "content-length": "10" } }));
    expect(r.status).toBe(413);
    expect(sent).toBeLessThan(60 * MiB);
    expect(inputs()).toEqual([]);
  });
});
