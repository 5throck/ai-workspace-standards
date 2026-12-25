/** A local fake of the LibreChat v0.8.9 management API and of a client-credentials token
 * endpoint (not a test file). Shapes follow the answers of the pinned image. */
type Json = Record<string, any>;

export const FAKE_CLIENT = { id: "co-workspace-converter", secret: "fake-client-secret-0123456789abcdef" };

export function fakeLibreChat() {
  const skills = new Map<string, Json>();
  const agents = new Map<string, Json>();
  /** "METHOD /path" of every call that changes something (the token excluded). */
  const writes: string[] = [];
  /** Every request: path and User-Agent. */
  const calls: Array<{ path: string; agent: string }> = [];
  let seq = 0;
  const oid = () => (++seq).toString(16).padStart(24, "0");
  const control = {
    /** Fail the first write whose "METHOD /path" matches, once. */
    failOnce: undefined as RegExp | undefined,
    /** Answer the next skill PATCH with 409. */
    conflict: false,
    skillReads: 0,
    /** Drop MCP tools on write, as LibreChat does for an unknown server. */
    dropMcpTools: false,
  };
  const json = (body: unknown, status = 200) => Response.json(body as Json, { status });
  const error = (code: string, status: number) => json({ error: { code, message: code } }, status);
  const view = ({ files, ...s }: Json) => ({ ...s, fileCount: files.size });

  async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    calls.push({ path, agent: req.headers.get("user-agent") ?? "" });
    if (path === "/token" && req.method === "POST") {
      const form = new URLSearchParams(await req.text());
      return form.get("client_id") === FAKE_CLIENT.id && form.get("client_secret") === FAKE_CLIENT.secret
        ? json({ access_token: "fake-jwt", expires_in: 300 })
        : json({ error: "invalid_client" }, 401);
    }
    if (req.headers.get("authorization") !== "Bearer fake-jwt") return json({ error: "Unauthorized" }, 401);
    const route = path.replace(/^\/api\/agents\/v1/, "");
    if (route === path) return json({ error: `fake has no route ${path}` }, 404);
    if (req.method !== "GET") {
      const call = `${req.method} ${route}`;
      if (control.failOnce?.test(call)) {
        control.failOnce = undefined;
        return error("internal_error", 500);
      }
      writes.push(call);
    }
    let m: RegExpMatchArray | null;
    if (route === "/skills" && req.method === "GET") {
      return json({ data: [...skills.values()].map((s) => ({ ...view(s), body: undefined })), has_more: false, after: null });
    }
    if (route === "/skills" && req.method === "POST") {
      const b = (await req.json()) as Json;
      if ([...skills.values()].some((s) => s.name === b.name)) return error("conflict", 409);
      const skill = { id: oid(), name: b.name, description: b.description, body: b.body, version: 1, files: new Map() };
      skills.set(skill.id, skill);
      return json(view(skill), 201);
    }
    if ((m = route.match(/^\/skills\/([0-9a-f]{24})$/))) {
      const s = skills.get(m[1]);
      if (!s) return error("not_found", 404);
      if (req.method === "GET") return control.skillReads++, json(view(s));
      if (req.method === "DELETE") return skills.delete(m[1]), json({ id: m[1], deleted: true, cleanupComplete: true });
      const b = (await req.json()) as Json;
      if (control.conflict || b.expectedVersion !== s.version) {
        control.conflict = false;
        return error("conflict", 409);
      }
      Object.assign(s, { name: b.name ?? s.name, description: b.description ?? s.description, body: b.body ?? s.body, version: s.version + 1 });
      return json(view(s));
    }
    if ((m = route.match(/^\/skills\/([0-9a-f]{24})\/files(?:\/(.+))?$/))) {
      const s = skills.get(m[1])!;
      const files = s.files as Map<string, string>;
      const rel = m[2] && m[2].split("/").map(decodeURIComponent).join("/");
      if (!rel) return json({ object: "list", data: [...files.keys()].map((relativePath) => ({ relativePath })) });
      if (req.method === "GET") return json({ relativePath: rel, content: files.get(rel), isBinary: false });
      if (req.method === "PUT") {
        const b = (await req.json()) as Json;
        if (!/^[a-zA-Z0-9._\-/]+$/.test(rel) || rel.toUpperCase() === "SKILL.MD" || typeof b.content !== "string") return error("invalid_request", 400);
        files.set(rel, b.content);
        s.version++;
        return json({ relativePath: rel, bytes: b.content.length });
      }
      files.delete(rel);
      s.version++;
      return json({ skillId: m[1], relativePath: rel, deleted: true });
    }
    const clean = (b: Json) => (control.dropMcpTools && b.tools ? { ...b, tools: [] } : b);
    if (route === "/agents" && req.method === "GET") return json({ data: [...agents.values()], has_more: false, after: null });
    if (route === "/agents" && req.method === "POST") {
      const b = (await req.json()) as Json;
      if (typeof b.provider !== "string" || typeof b.model !== "string") return error("invalid_request", 400);
      const agent = { ...clean(b), id: `agent_${++seq}`, version: 1 };
      agents.set(agent.id, agent);
      return json(agent, 201);
    }
    if ((m = route.match(/^\/agents\/(agent_\w+)$/))) {
      const a = agents.get(m[1]);
      if (!a) return error("not_found", 404);
      if (req.method === "GET") return json(a);
      if (req.method === "DELETE") return agents.delete(m[1]), json({ id: m[1], deleted: true });
      Object.assign(a, clean((await req.json()) as Json), { version: a.version + 1 });
      return json(a);
    }
    return json({ error: `fake has no route ${req.method} ${path}` }, 404);
  }

  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: handle });
  return {
    url: `http://127.0.0.1:${server.port}`,
    skills,
    agents,
    writes,
    calls,
    control,
    stop: () => server.stop(true),
  };
}
