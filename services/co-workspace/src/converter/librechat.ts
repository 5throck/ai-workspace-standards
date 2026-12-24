/** Agent and skill calls of the LibreChat management API (touch point B3), as in v0.8.9:
 * `/api/agents/v1/{agents,skills}`, the machine path with an OIDC client-credentials token. The
 * client always sends its own User-Agent. The management API has no permission route; see
 * access.ts. Errors name the call and the status; request bodies and secrets are never repeated. */

export const CONVERTER_USER_AGENT = "co-workspace-converter/0.1.0";
export const MAX_SKILL_TEXT_BYTES = 1024 * 1024;

export class LibreChatError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface SkillDetail {
  id: string;
  name: string;
  description: string;
  body: string;
  version: number;
  files: Array<{ path: string; sha256: string }>;
}
export interface AgentPayload {
  name: string;
  description: string;
  instructions: string;
  provider: string;
  model: string;
  model_parameters: { maxContextTokens: number };
  tools: string[];
  skills: string[];
  skills_enabled: boolean;
  subagents: { enabled: boolean; allowSelf?: boolean; agent_ids?: string[] };
  recursion_limit: number;
}
export type AgentDetail = Partial<AgentPayload> & { id: string; name: string; version?: number };

export interface TokenConfig {
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  scope?: string;
  audience?: string;
}

const TIMEOUT_MS = 30_000;
const API = "/api/agents/v1";

/** A secret or a token goes over this URL: HTTPS, or plain HTTP to this machine only. */
export function secureUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.username || url.password) return false;
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

/** OAuth 2.0 client-credentials grant. The token is kept until shortly before it expires. */
export function clientCredentials(cfg: TokenConfig): () => Promise<string> {
  let cached: { token: string; until: number } | undefined;
  return async () => {
    if (cached && Date.now() < cached.until) return cached.token;
    const form = new URLSearchParams({ grant_type: "client_credentials", client_id: cfg.clientId, client_secret: cfg.clientSecret });
    if (cfg.scope) form.set("scope", cfg.scope);
    if (cfg.audience) form.set("audience", cfg.audience);
    const res = await fetch(cfg.tokenUrl, {
      method: "POST",
      headers: { "user-agent": CONVERTER_USER_AGENT, accept: "application/json" },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "error",
    });
    const data = (await res.json().catch(() => undefined)) as { access_token?: unknown; expires_in?: unknown; error?: unknown } | undefined;
    if (!res.ok || typeof data?.access_token !== "string") {
      const why = typeof data?.error === "string" ? data.error.slice(0, 100) : "no access token in the answer";
      throw new LibreChatError(`token request: ${res.status} ${why}`, res.status);
    }
    const seconds = typeof data.expires_in === "number" ? data.expires_in : 60;
    cached = { token: data.access_token, until: Date.now() + Math.max(seconds - 30, 0) * 1000 };
    return cached.token;
  };
}

export class LibreChatClient {
  private base: string;

  constructor(url: string, private readonly token: () => Promise<string>) {
    this.base = url.replace(/\/+$/, "") + API;
  }

  private async request(method: string, path: string, json?: unknown): Promise<any> {
    const headers: Record<string, string> = {
      "user-agent": CONVERTER_USER_AGENT,
      accept: "application/json",
      authorization: `Bearer ${await this.token()}`,
    };
    if (json !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(this.base + path, {
      method,
      headers,
      body: json === undefined ? undefined : JSON.stringify(json),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "error",
    });
    const text = await res.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      data = undefined;
    }
    const call = `${method} ${API}${path.split("?")[0]}`;
    if (!res.ok) {
      const why = String(data?.error?.message ?? data?.error ?? data?.message ?? "").slice(0, 200);
      const hint =
        res.status === 429 ? " (rate limit: wait and run again; finished objects are kept)"
        : res.status === 401 ? " (check endpoints.agents.managementApi: issuer, audience, client binding, and the tenantId of the bound user)"
        : "";
      throw new LibreChatError(`${call}: ${res.status} ${why}${hint}`, res.status);
    }
    if (data === undefined) throw new LibreChatError(`${call}: the answer is not JSON; does this LibreChat have the management API?`, res.status);
    return data;
  }

  private async pages(path: string): Promise<any[]> {
    const all: any[] = [];
    let cursor: string | undefined;
    do {
      const r = await this.request("GET", `${path}?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      all.push(...r.data);
      cursor = r.has_more ? r.after : undefined;
    } while (cursor);
    return all;
  }

  private async optional<T>(call: Promise<T>): Promise<T | null> {
    try {
      return await call;
    } catch (e) {
      if (e instanceof LibreChatError && (e.status === 404 || e.status === 403)) return null;
      throw e;
    }
  }

  /** Skills that the bound service account may see. */
  async listSkills(): Promise<Array<{ id: string; name: string }>> {
    return (await this.pages("/skills")).map((s) => ({ id: s.id, name: s.name }));
  }

  async getSkill(id: string): Promise<SkillDetail | null> {
    const s = await this.optional(this.request("GET", `/skills/${id}`));
    if (!s) return null;
    const { data } = await this.request("GET", `/skills/${id}/files`);
    const files: SkillDetail["files"] = [];
    for (const f of data as Array<{ relativePath: string }>) {
      const file = await this.request("GET", `/skills/${id}/files/${encodePath(f.relativePath)}`);
      const sha256 = typeof file.content === "string" ? new Bun.CryptoHasher("sha256").update(file.content).digest("hex") : "binary";
      files.push({ path: f.relativePath, sha256 });
    }
    return { id: s.id, name: s.name, description: s.description, body: s.body, version: s.version, files };
  }

  async createSkill(skill: { name: string; description: string; body: string }): Promise<{ id: string; version: number }> {
    const s = await this.request("POST", "/skills", skill);
    return { id: s.id, version: s.version };
  }

  /** 409 when `expectedVersion` is stale. */
  async updateSkill(id: string, expectedVersion: number, skill: { name: string; description: string; body: string }): Promise<void> {
    await this.request("PATCH", `/skills/${id}`, { expectedVersion, ...skill });
  }

  /** UTF-8 text only: the management API takes no binary file. */
  async putSkillFile(id: string, path: string, content: string): Promise<void> {
    await this.request("PUT", `/skills/${id}/files/${encodePath(path)}`, { content });
  }

  async deleteSkillFile(id: string, path: string): Promise<void> {
    await this.request("DELETE", `/skills/${id}/files/${encodePath(path)}`);
  }

  async deleteSkill(id: string): Promise<void> {
    await this.request("DELETE", `/skills/${id}`);
  }

  async listAgents(): Promise<Array<{ id: string; name: string }>> {
    return (await this.pages("/agents")).map((a) => ({ id: a.id, name: a.name }));
  }

  async getAgent(id: string): Promise<AgentDetail | null> {
    return this.optional(this.request("GET", `/agents/${id}`));
  }

  async createAgent(agent: AgentPayload): Promise<{ id: string }> {
    const a = await this.request("POST", "/agents", agent);
    return { id: a.id };
  }

  async updateAgent(id: string, agent: AgentPayload): Promise<void> {
    await this.request("PATCH", `/agents/${id}`, agent);
  }

  async deleteAgent(id: string): Promise<void> {
    await this.request("DELETE", `/agents/${id}`);
  }
}

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");
