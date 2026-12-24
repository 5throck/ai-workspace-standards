/**
 * Local OIDC issuer for the LibreChat management API: the client-credentials grant and a public
 * key set, nothing else. Stage 1 and tests only; production uses an identity provider.
 *
 * The RSA key is generated at start and never leaves this process. A restart changes the key, and
 * LibreChat fetches the new one by its key id.
 *
 * Env: OIDC_CLIENT_ID, OIDC_CLIENT_SECRET (32 bytes or more), OIDC_ISSUER, OIDC_AUDIENCE,
 * OIDC_PORT (9455).
 */
import { timingSafeEqual } from "node:crypto";
import { networkInterfaces } from "node:os";

export const TOKEN_SECONDS = 300;

/** The issuer shares the network namespace of LibreChat. When that container restarts, this
 * process is left in the old namespace, which holds nothing but loopback; it then exits, so that
 * the restart policy joins it to the new one. */
export const orphaned = (interfaces: ReturnType<typeof networkInterfaces>): boolean =>
  Object.values(interfaces).every((addresses) => (addresses ?? []).every((a) => a.internal));

export interface IssuerConfig {
  clientId: string;
  clientSecret: string;
  issuer: string;
  audience: string;
}

const b64 = (data: string | ArrayBuffer) => Buffer.from(data as never).toString("base64url");
const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export async function createIssuer(cfg: IssuerConfig): Promise<(req: Request) => Promise<Response>> {
  if (!cfg.clientId || !cfg.issuer || !cfg.audience) throw new Error("issuer: client id, issuer and audience are required");
  if (Buffer.byteLength(cfg.clientSecret) < 32) throw new Error("issuer: the client secret must hold at least 32 bytes");
  const algorithm = { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" };
  const key = (await crypto.subtle.generateKey(algorithm, false, ["sign", "verify"])) as CryptoKeyPair;
  const kid = crypto.randomUUID();
  const jwk = { ...(await crypto.subtle.exportKey("jwk", key.publicKey)), kid, use: "sig", alg: "RS256" };
  const oauthError = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

  return async (req) => {
    const path = new URL(req.url).pathname;
    if (req.method === "GET" && path === "/jwks") return Response.json({ keys: [jwk] });
    if (req.method === "GET" && path === "/.well-known/openid-configuration") {
      return Response.json({ issuer: cfg.issuer, jwks_uri: `${cfg.issuer}/jwks`, token_endpoint: `${cfg.issuer}/token` });
    }
    if (req.method !== "POST" || path !== "/token") return new Response("not found", { status: 404 });
    const form = new URLSearchParams(await req.text());
    const id = form.get("client_id") ?? "";
    const secret = form.get("client_secret") ?? "";
    // Both are compared, so that the answer does not tell which one was wrong.
    const known = same(id, cfg.clientId);
    if (!same(secret, cfg.clientSecret) || !known) return oauthError(401, "invalid_client");
    if (form.get("grant_type") !== "client_credentials") return oauthError(400, "unsupported_grant_type");
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: cfg.issuer, aud: cfg.audience, sub: cfg.clientId, azp: cfg.clientId, iat: now, exp: now + TOKEN_SECONDS };
    const head = `${b64(JSON.stringify({ alg: "RS256", typ: "JWT", kid }))}.${b64(JSON.stringify(claims))}`;
    const signature = await crypto.subtle.sign(algorithm.name, key.privateKey, new TextEncoder().encode(head));
    return Response.json(
      { access_token: `${head}.${b64(signature)}`, token_type: "Bearer", expires_in: TOKEN_SECONDS },
      { headers: { "cache-control": "no-store" } },
    );
  };
}

if (import.meta.main) {
  const env = process.env;
  const handler = await createIssuer({
    clientId: env.OIDC_CLIENT_ID ?? "",
    clientSecret: env.OIDC_CLIENT_SECRET ?? "",
    issuer: env.OIDC_ISSUER ?? "",
    audience: env.OIDC_AUDIENCE ?? "",
  });
  const server = Bun.serve({ hostname: "0.0.0.0", port: Number(env.OIDC_PORT ?? 9455), maxRequestBodySize: 4096, fetch: handler });
  console.log(`[issuer] listening on ${server.port} as ${env.OIDC_ISSUER}`);
  let alone = 0;
  setInterval(() => {
    alone = orphaned(networkInterfaces()) ? alone + 1 : 0;
    if (alone >= 3) {
      console.log("[issuer] lost the network of LibreChat; restarting");
      process.exit(1);
    }
  }, 2000);
}
