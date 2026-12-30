/**
 * File-workflow design (docs/designs/2026-12-27-co-workspace-file-workflow-design.md) —
 * server suite for `GET /tenants/:id/download/<path>` against the in-process gateway.
 * Synthetic fixtures only — no live data.
 *
 * Covered: byte-exact binary download; safe response metadata (octet-stream, attachment
 * disposition with the CHECKED basename — ASCII fallback + RFC 5987 UTF-8 for a localized
 * name, nosniff, no-store, no internal paths); the 10 MiB cap at and above the boundary
 * (typed 413 BEFORE a successful response); authorization (no session 401, unrelated
 * account 403, current shared-team member 200, owner 200); excluded entries and
 * directories unavailable; an attached team's file served from its session scratch; the
 * text preview route and response shape untouched.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { request as httpRequest } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { DOWNLOAD_MAX_BYTES } from "../../services/co-workspace/src/tenant-files";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createServer, createState } from "../../services/co-workspace/src/server";
import { ATTACH_KIND } from "../../services/co-workspace/src/attach";
import type { GatewayState } from "../../services/co-workspace/src/state";

// Deterministic synthetic binary fixture (never a real document).
const BINARY = Uint8Array.from({ length: 64 * 1024 }, (_, i) => (i * 31 + 7) % 256);
const TEXT = "보고서 요약: the quarterly (Q4) numbers are in.\n";
const KO_NAME = "보고서.txt";

let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";
let ownerCookie = "";
let memberCookie = "";
let otherCookie = "";
const OWNER_TEAM = "dl-owner-team";
const SHARED_TEAM = "dl-shared-team";
const ATTACHED_TEAM = "dl-attached-team";

beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), "gw-file-download-"));
  const dataDir = join(root, "data");
  const workspaceDir = join(root, "ws");
  mkdirSync(workspaceDir, { recursive: true });
  state = createState(
    loadConfig({
      CO_WORKSPACE_HOST: "127.0.0.1",
      CO_WORKSPACE_PORT: "0",
      CO_WORKSPACE_DATA_DIR: dataDir,
      CO_WORKSPACE_WORKSPACE_DIR: workspaceDir,
      CO_WORKSPACE_VARIANTS: "co-architect",
      CO_WORKSPACE_LOGIN_REQUIRED: "true",
      CO_WORKSPACE_CSRF_REQUIRED: "true",
      CO_WORKSPACE_WEB_UI: "modular",
    }),
  );
  const owner = state.users.createUser({ email: "dl-owner@files.test", name: "DL Owner", password: "dl-password-1", role: "user" })!;
  const member = state.users.createUser({ email: "dl-member@files.test", name: "DL Member", password: "dl-password-2", role: "user" })!;
  const other = state.users.createUser({ email: "dl-other@files.test", name: "DL Other", password: "dl-password-3", role: "user" })!;

  // Shared group: the member is a CURRENT member of the shared team's group.
  state.users.createGroup({ groupId: "dl-group", name: "DL Group" });
  state.users.addMembers("dl-group", [member.principal]);

  const seedTeam = (tenantId: string, principal: string, kind: "personal" | "attached", shared = false) => {
    const tenantFolder = join(dataDir, "storage", principal, tenantId);
    const hermesHome = join(tenantFolder, "hermes-home");
    mkdirSync(join(tenantFolder, "project"), { recursive: true });
    mkdirSync(hermesHome, { recursive: true });
    const rec = {
      tenantId,
      variant: "co-architect",
      status: "ready",
      createdAt: new Date().toISOString(),
      projectDir: join(tenantFolder, "project"),
      hermesHome,
      sessions: 0,
      inputTokens: 0,
      outputTokens: 0,
      ownerPrincipal: principal,
      name: tenantId,
    } as Record<string, unknown>;
    if (kind === "attached") rec.kind = ATTACH_KIND;
    if (shared) {
      rec.teamKind = "shared";
      rec.ownerGroup = "dl-group";
    }
    state.registry.upsert(rec as never);
    return rec;
  };

  const ownerRec = seedTeam(OWNER_TEAM, owner.principal, "personal");
  // Fixture files in the OWNER team's project dir.
  writeFileSync(join(ownerRec.projectDir as string, "binary.bin"), BINARY);
  writeFileSync(join(ownerRec.projectDir as string, KO_NAME), TEXT, "utf8");
  writeFileSync(join(ownerRec.projectDir as string, "notes.txt"), TEXT, "utf8");
  writeFileSync(join(ownerRec.projectDir as string, ".env"), "SECRET=1\n");
  mkdirSync(join(ownerRec.projectDir as string, "subdir"));
  writeFileSync(join(ownerRec.projectDir as string, "exact-cap.bin"), new Uint8Array(DOWNLOAD_MAX_BYTES).fill(7));
  writeFileSync(join(ownerRec.projectDir as string, "over-cap.bin"), new Uint8Array(DOWNLOAD_MAX_BYTES + 1).fill(8));
  // RFC 5987 attr-char exercise: spaces, parentheses, ampersand AND a localized prefix.
  writeFileSync(join(ownerRec.projectDir as string, "보고 summary (Q4) & notes.txt"), TEXT, "utf8");
  // Special-path fixture (ordinary file-object check, not an exploit): a named pipe must
  // be refused without blocking. mkfifo is a standard POSIX tool; skip when unavailable.
  try {
    const fifo = spawnSync("mkfifo", [join(ownerRec.projectDir as string, "pipe.fifo")]);
    if (fifo.status === 0) process.env.DL_FIFO_TESTED = "1";
  } catch {
    /* no mkfifo on this platform — the refusal case is skipped */
  }

  const sharedRec = seedTeam(SHARED_TEAM, owner.principal, "personal", true);
  writeFileSync(join(sharedRec.projectDir as string, "shared.bin"), new Uint8Array([1, 2, 3]));

  // Attached team: the available file lives in the SESSION SCRATCH (attach layout:
  // scratch = hermesHome's sibling "project" dir), not in any hub checkout.
  const attachedRec = seedTeam(ATTACHED_TEAM, owner.principal, "attached");
  const scratch = join(dataDir, "storage", owner.principal, ATTACHED_TEAM, "scratch-project");
  mkdirSync(scratch, { recursive: true });
  // Point the record's projectDir at a HUB-like location that must NOT be served.
  const hubCheckout = join(root, "hub-checkout");
  mkdirSync(hubCheckout, { recursive: true });
  writeFileSync(join(hubCheckout, "hub-secret.txt"), "hub tree must stay unreachable");
  state.registry.upsert({
    ...attachedRec,
    kind: ATTACH_KIND,
    projectDir: hubCheckout,
    hermesHome: join(dataDir, "storage", owner.principal, ATTACHED_TEAM, "hermes-home"),
  } as never);
  // attachScratchDir(rec) = hermesHome's sibling "project" dir — the per-session scratch.
  const attachScratch = join(dataDir, "storage", owner.principal, ATTACHED_TEAM, "project");
  mkdirSync(attachScratch, { recursive: true });
  writeFileSync(join(attachScratch, "from-scratch.bin"), new Uint8Array([9, 8, 7]));

  server = createServer(state);
  baseUrl = `http://127.0.0.1:${server.port}`;
  ownerCookie = await login("dl-owner", "dl-password-1");
  memberCookie = await login("dl-member", "dl-password-2");
  otherCookie = await login("dl-other", "dl-password-3");
});

afterAll(() => {
  server?.stop(true);
  if (state) {
    for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
      try {
        (store as { close?: () => void }).close?.();
      } catch {
        /* best effort */
      }
    }
  }
});

const cookieCache = new Map<string, string>();
async function login(loginId: string, password: string): Promise<string> {
  const cached = cookieCache.get(loginId);
  if (cached) return cached;
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId, password }),
    redirect: "manual",
  });
  expect(res.status).toBe(200);
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  cookieCache.set(loginId, cookie);
  return cookie;
}

const download = (team: string, rel: string, cookie: string): Promise<Response> =>
  fetch(`${baseUrl}/tenants/${team}/download/${rel}`, { headers: { cookie } });

/** Jar-free GET: Bun's fetch keeps a process-global implicit cookie jar (it overrides
 * even explicit Cookie headers), so the unauthenticated probe bypasses fetch with
 * node:http. Tagged as an API caller (x-requested-with) — a browser navigation would be
 * 302-redirected to /login by the session middleware (the GET page-navigation gate). */
function rawGet(path: string): Promise<{ status: number; body: string; headers: Record<string, string> }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: "127.0.0.1", port: server!.port, path, method: "GET" }, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("download route — bytes and safe response metadata", () => {
  test("an ordinary binary fixture downloads byte for byte with safe metadata", async () => {
    const res = await download(OWNER_TEAM, "binary.bin", ownerCookie);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toContain("attachment;");
    expect(res.headers.get("content-disposition")).toContain('filename="binary.bin"');
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes.length).toBe(BINARY.length);
    expect(bytes.every((b, i) => b === BINARY[i]!)).toBe(true);
    // No internal path anywhere in the metadata.
    const headers = JSON.stringify([...res.headers.entries()]);
    expect(headers).not.toContain("storage");
    expect(headers).not.toContain("project");
  });

  test("a localized (Korean) filename uses RFC 5987 encoding with an ASCII fallback", async () => {
    const res = await download(OWNER_TEAM, encodeURIComponent(KO_NAME), ownerCookie);
    expect(res.status).toBe(200);
    const disposition = res.headers.get("content-disposition") ?? "";
    expect(disposition).toContain("attachment;");
    expect(disposition).toContain("filename*=UTF-8''");
    expect(disposition).toContain(encodeURIComponent(KO_NAME));
    expect(new TextDecoder().decode(await res.arrayBuffer())).toBe(TEXT);
  });

  test("a text fixture still downloads byte-exact AND still previews through the unchanged file route", async () => {
    const dl = await download(OWNER_TEAM, "notes.txt", ownerCookie);
    expect(new TextDecoder().decode(await dl.arrayBuffer())).toBe(TEXT);
    const preview = await fetch(`${baseUrl}/tenants/${OWNER_TEAM}/file/notes.txt`, { headers: { cookie: ownerCookie } });
    expect(preview.status).toBe(200);
    const body = (await preview.json()) as { path: string; content: string };
    expect(body.path).toBe("notes.txt");
    expect(body.content).toBe(TEXT); // preview response shape unchanged
  });

  test("the download cap is enforced at and above the boundary, typed 413", async () => {
    const at = await download(OWNER_TEAM, "exact-cap.bin", ownerCookie);
    expect(at.status).toBe(200);
    expect((await at.arrayBuffer()).byteLength).toBe(DOWNLOAD_MAX_BYTES);
    const over = await download(OWNER_TEAM, "over-cap.bin", ownerCookie);
    expect(over.status).toBe(413);
    expect(((await over.json()) as { error: string }).error).toContain("10 MiB");
  });
});

describe("download route — authorization and confinement", () => {
  test("no session → 302 to sign-in (GET page-navigation gate); an unrelated account → 403; the owner → 200", async () => {
    // Platform contract (server preamble): a GET without a session on any non-admin
    // path passes through sign-in first (302 → /login); unauthenticated POSTs 401.
    const noSession = await rawGet(`/tenants/${OWNER_TEAM}/download/binary.bin`);
    expect(noSession.status).toBe(302);
    expect(noSession.headers.location).toBe("/login");
    expect((await download(OWNER_TEAM, "binary.bin", otherCookie)).status).toBe(403);
    expect((await download(OWNER_TEAM, "binary.bin", ownerCookie)).status).toBe(200);
  });

  test("a current shared-team member downloads; an unrelated account does not", async () => {
    expect((await download(SHARED_TEAM, "shared.bin", memberCookie)).status).toBe(200);
    expect(new Uint8Array(await (await download(SHARED_TEAM, "shared.bin", memberCookie)).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect((await download(SHARED_TEAM, "shared.bin", otherCookie)).status).toBe(403);
  });

  test("conventional excluded entries, directories and traversal are unavailable", async () => {
    expect((await download(OWNER_TEAM, ".env", ownerCookie)).status).toBe(404);
    expect((await download(OWNER_TEAM, "auth.json", ownerCookie)).status).toBe(404);
    expect((await download(OWNER_TEAM, "subdir", ownerCookie)).status).toBe(404);
    expect((await download(OWNER_TEAM, "..%2F..%2F.env", ownerCookie)).status).toBe(404);
    expect((await download(OWNER_TEAM, "missing.bin", ownerCookie)).status).toBe(404);
    const err = (await (await download(OWNER_TEAM, ".env", ownerCookie)).json()) as { error: string };
    expect(typeof err.error).toBe("string"); // existing file-route error shape
  });

  test("a named pipe (FIFO) is refused without blocking the route", async () => {
    if (!process.env.DL_FIFO_TESTED) return; // mkfifo unavailable — refusal covered by statSync pre-check
    const started = Date.now();
    const res = await download(OWNER_TEAM, "pipe.fifo", ownerCookie);
    expect(res.status).toBe(404); // refused at the pre-open regular-file screen
    expect(Date.now() - started).toBeLessThan(5_000); // the route never blocked on open
  });

  test("RFC 5987 filename* uses attr-char-safe pct-encoding; the fallback replaces non-ASCII", async () => {
    const name = "보고 summary (Q4) & notes.txt";
    const res = await download(OWNER_TEAM, encodeURIComponent(name), ownerCookie);
    expect(res.status).toBe(200);
    const disposition = res.headers.get("content-disposition") ?? "";
    expect(disposition).toContain('filename="__ summary (Q4) & notes.txt"');
    expect(disposition).toContain(`filename*=UTF-8''${encodeURIComponent(name)}`);
    // attr-char safety: the ONLY non-attr-char sequences are pct-escapes.
    const star = disposition.split("filename*=UTF-8''")[1] ?? "";
    expect(star).toBe(encodeURIComponent(name));
    expect(new TextDecoder().decode(await res.arrayBuffer())).toBe(TEXT);
  });
});

// Defensive-download source pins (tenant-files.ts): the opened handle must remain the
// validated in-root regular file, special paths must never be opened, and short reads
// must be refused rather than delivered as truncated success.
describe("download defensive source contracts", () => {
  const tf = () => readFileSync(join(__dirname, "..", "..", "services", "co-workspace", "src", "tenant-files.ts"), "utf8");

  test("the byte reader re-verifies the opened handle against the in-root validated file", () => {
    const src = tf();
    // Pre-open regular-file screen: specials are never opened (no blocking).
    expect(src).toContain("if (!statSync(target).isFile()) return null;");
    // Post-open re-verification: in-root realpath re-check + dev/ino identity match.
    expect(src).toContain("const real = realpathSync(target);");
    expect(src).toContain("if (!real.startsWith(root + sep) && real !== root) return null;");
    expect(src).toContain("if (realSt.dev !== opened.dev || realSt.ino !== opened.ino) return null;");
    // Cap decided on the OPENED handle's declared size.
    expect(src).toContain("if (opened.size > maxBytes) return { tooLarge: true };");
    // Short/inconsistent reads are refused, never returned as truncated success.
    expect(src).toContain("if (read !== opened.size) return null;");
    expect(src).not.toContain("deliver what the handle actually yielded");
  });

  test("an attached team's available file comes from the session scratch, not the hub checkout", async () => {
    const res = await download(ATTACHED_TEAM, "from-scratch.bin", ownerCookie);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([9, 8, 7]));
    const hub = await download(ATTACHED_TEAM, "hub-secret.txt", ownerCookie);
    expect(hub.status).toBe(404); // the hub checkout stays unreachable
  });
});
