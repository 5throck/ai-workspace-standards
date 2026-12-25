/** Signed download and upload links, and the pages behind them. A link names a workspace, a
 * conversation and a path, expires, and carries an HMAC with a key of its own. */
import { constantTimeEquals } from "../auth";
import type { Audit } from "./audit";
import type { WorkspaceConfig } from "./config";
import type { ContainerFileBackend } from "./files";
import { CONVERSATION_ID_RE } from "./identity";
import { parseToolPath, privateDir, ToolError, workspaceDirs, type WorkspaceDirs } from "./paths";

export const LINK_TTL_MS = 10 * 60_000;
export const MAX_UPLOAD_FILES = 5;
export const MAX_UPLOAD_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_UPLOAD_TOTAL_BYTES = 50 * 1024 * 1024;
/** An upload body is held in memory until it is stored, so only one is taken at a time, and not
 * for longer than this. */
const UPLOAD_READ_MS = 120_000;
/** Multipart boundaries and part headers on top of the file bytes. */
const UPLOAD_OVERHEAD_BYTES = 64 * 1024;

export interface LinkClaims {
  op: "get" | "put";
  key: string;
  conversationId: string;
  path: string;
  /** Milliseconds since the epoch. */
  exp: number;
}

const mac = (body: string, linkKey: string) => new Bun.CryptoHasher("sha256", linkKey).update(body).digest("base64url");

/** "<base64url claims>.<hmac-sha256>" */
export function signLink(c: LinkClaims, linkKey: string): string {
  const body = Buffer.from(JSON.stringify(c)).toString("base64url");
  return `${body}.${mac(body, linkKey)}`;
}

export function verifyLink(token: string, linkKey: string, now = Date.now()): LinkClaims | null {
  const [body, signature, ...rest] = token.split(".");
  if (!body || !signature || rest.length || !constantTimeEquals(signature, mac(body, linkKey))) return null;
  let c: LinkClaims;
  try {
    c = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const ok =
    (c.op === "get" || c.op === "put") &&
    typeof c.key === "string" && /^[0-9a-f]{16}$/.test(c.key) &&
    typeof c.conversationId === "string" && CONVERSATION_ID_RE.test(c.conversationId) &&
    typeof c.path === "string" &&
    typeof c.exp === "number" && c.exp > now;
  return ok ? c : null;
}

export function linkUrl(cfg: WorkspaceConfig, claims: Omit<LinkClaims, "exp">): string {
  const route = claims.op === "get" ? "files" : "upload";
  return `${cfg.publicUrl}/${route}/${signLink({ ...claims, exp: Date.now() + LINK_TTL_MS }, cfg.linkKey)}`;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const COMMON_HEADERS = { "x-content-type-options": "nosniff", "cache-control": "private, no-store", "referrer-policy": "no-referrer" };
const STYLE =
  "body{font:1rem/1.5 system-ui,sans-serif;margin:0;padding:1rem;color:#1a1a1a;background:#fff}" +
  "main{max-width:36rem;margin:2rem auto;overflow-wrap:anywhere}h1{font-size:1.5rem}" +
  "input,button{font:inherit;max-width:100%}label{display:block;font-weight:600;margin-bottom:.5rem}" +
  "button{margin-top:1rem;padding:.6rem 1.2rem;border:0;border-radius:.3rem;background:#0b57d0;color:#fff;cursor:pointer}" +
  ":focus-visible{outline:3px solid #0b57d0;outline-offset:2px}";

function page(status: number, title: string, content: string): Response {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<title>${escape(title)}</title><style>${STYLE}</style></head><body><main><h1>${escape(title)}</h1>${content}</main></body></html>`,
    {
      status,
      headers: {
        ...COMMON_HEADERS,
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      },
    },
  );
}

const invalid = () =>
  page(404, "This link does not work", "<p>It may have expired (links last 10 minutes) or been changed. Go back to the chat and ask for a new link.</p>");

const uploadForm = (status = 200, problem = "") =>
  page(
    status,
    "Upload files to the workspace",
    (problem ? `<p role="alert"><strong>${escape(problem)}</strong></p>` : "") +
      `<p id="limits">Up to ${MAX_UPLOAD_FILES} files, 10 MiB each. A file with the same name is replaced.</p>` +
      `<form method="post" enctype="multipart/form-data"><label for="files">Files</label>` +
      `<input id="files" name="files" type="file" multiple required aria-describedby="limits"><br><button type="submit">Upload</button></form>`,
  );

/** null = above the cap. Counts while reading; the declared length is not trusted. Throws when
 * the body does not arrive in time. */
async function readCapped(req: Request, cap: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const timer = setTimeout(() => void reader.cancel().catch(() => {}), UPLOAD_READ_MS);
  const deadline = Date.now() + UPLOAD_READ_MS;
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (Date.now() >= deadline) throw new Error("upload timed out");
      if (done) return Buffer.concat(parts);
      total += value.length;
      if (total > cap) {
        await reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
  } finally {
    clearTimeout(timer);
  }
}

/** The base name of an upload. Browsers send a quote in a file name as %22. */
function uploadName(raw: string): string | null {
  const name = raw.split(/[/\\]/).pop()!.replaceAll("%22", '"');
  try {
    parseToolPath(`inputs/${name}`, "read");
    return name;
  } catch {
    return null;
  }
}

function disposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export function createLinkHandler(cfg: WorkspaceConfig, backend: ContainerFileBackend, audit?: Audit): (req: Request) => Promise<Response> {
  const record = (tool: string, c: LinkClaims, started: number, bytes: number) =>
    audit?.record({ user: "", team: "", conversation: c.conversationId, tool, durationMs: Date.now() - started, outputBytes: bytes });

  async function download(c: LinkClaims, dirs: WorkspaceDirs): Promise<Response> {
    const started = Date.now();
    const { root } = parseToolPath(c.path, "read");
    if (root === "team") return invalid();
    const bytes = await backend.download(dirs, c.path);
    record("link_download", c, started, bytes.length);
    return new Response(bytes as BodyInit, {
      headers: { ...COMMON_HEADERS, "content-type": "application/octet-stream", "content-disposition": disposition(c.path.split("/").pop()!) },
    });
  }

  let receiving = false;
  async function uploadAlone(req: Request, c: LinkClaims, dirs: WorkspaceDirs): Promise<Response> {
    if (receiving) return uploadForm(503, "Another upload is in progress. Nothing was saved. Try again in a moment.");
    receiving = true;
    try {
      return await upload(req, c, dirs);
    } finally {
      receiving = false;
    }
  }

  async function upload(req: Request, c: LinkClaims, dirs: WorkspaceDirs): Promise<Response> {
    const started = Date.now();
    const tooLarge = () => uploadForm(413, "The files are too large. Nothing was saved.");
    let body: Uint8Array | null;
    try {
      body = await readCapped(req, MAX_UPLOAD_TOTAL_BYTES + UPLOAD_OVERHEAD_BYTES);
    } catch {
      return uploadForm(408, "The upload did not arrive in time. Nothing was saved.");
    }
    if (body === null) return tooLarge();
    let form: FormData;
    try {
      form = await new Response(body as BodyInit, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
    } catch {
      return uploadForm(400, "The upload could not be read. Nothing was saved.");
    }
    const files = form.getAll("files").filter((f): f is File => typeof f !== "string" && f.name !== "");
    if (files.length === 0) return uploadForm(400, "Choose at least one file.");
    if (files.length > MAX_UPLOAD_FILES) return uploadForm(400, `Choose at most ${MAX_UPLOAD_FILES} files. Nothing was saved.`);
    if (files.some((f) => f.size > MAX_UPLOAD_FILE_BYTES)) return tooLarge();
    if (files.reduce((n, f) => n + f.size, 0) > MAX_UPLOAD_TOTAL_BYTES) return tooLarge();
    const named = files.map((file) => ({ file, name: uploadName(file.name) }));
    const bad = named.find((f) => f.name === null);
    if (bad) return uploadForm(400, `The file name "${bad.file.name.slice(0, 80)}" is not allowed. Nothing was saved.`);

    // A script may have replaced inputs/ with a link; this removes the link without following it.
    privateDir(`${dirs.conversation}/inputs`);
    const saved: string[] = [];
    let bytes = 0;
    for (const f of named) {
      try {
        bytes += (await backend.writeUpload(dirs, f.name!, new Uint8Array(await f.file.arrayBuffer()))).bytes;
      } catch (e) {
        if (!(e instanceof ToolError)) throw e;
        record("link_upload", c, started, bytes);
        return uploadForm(400, `${f.name} was not saved: ${e.message}${saved.length ? `. Saved before it: ${saved.join(", ")}` : ""}`);
      }
      saved.push(f.name!);
    }
    record("link_upload", c, started, bytes);
    const items = saved.map((n) => `<li>inputs/${escape(n)}</li>`).join("");
    return page(200, "Files uploaded", `<ul>${items}</ul><p>Go back to the chat and say that the files are there.</p>`);
  }

  return async (req) => {
    const match = new URL(req.url).pathname.match(/^\/(files|upload)\/([A-Za-z0-9._-]+)$/);
    const claims = match && verifyLink(match[2], cfg.linkKey);
    if (!claims || claims.op !== (match![1] === "files" ? "get" : "put")) return invalid();
    try {
      const dirs = workspaceDirs(cfg, claims.key, claims.conversationId);
      if (claims.op === "get") return req.method === "GET" ? await download(claims, dirs) : invalid();
      if (req.method === "GET") return uploadForm();
      return req.method === "POST" ? await uploadAlone(req, claims, dirs) : invalid();
    } catch (e) {
      if (e instanceof ToolError) return invalid();
      console.error(`[workspace] link ${claims.op} failed: ${e instanceof Error ? e.message : String(e)}`);
      return page(500, "Something went wrong", "<p>The error was logged. Try the link again.</p>");
    }
  };
}
