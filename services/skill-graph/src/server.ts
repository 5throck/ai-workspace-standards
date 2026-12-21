import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { healthResponse, HEALTH_PATH } from "./health.ts";
import { logEvent } from "./logging.ts";

export async function authorize(token: string, key: JWTVerifyGetKey, issuer: string, audience: string, email: string): Promise<boolean> {
  try {
    const { payload } = await jwtVerify(token, key, { issuer, audience, algorithms: ["RS256"], requiredClaims: ["exp", "iat", "email"] });
    return typeof payload.email === "string" && payload.email.toLowerCase() === email;
  } catch {
    return false;
  }
}

if (import.meta.main) {

const issuer = process.env.CF_ACCESS_ISSUER;
const audience = process.env.CF_ACCESS_AUDIENCE;
const operatorEmail = process.env.CF_ACCESS_OPERATOR_EMAIL?.trim().toLowerCase();
const publicOrigin = process.env.GRAPH_PUBLIC_ORIGIN;
if (!issuer || !audience || !operatorEmail || !publicOrigin) {
  throw new Error("CF_ACCESS_ISSUER, CF_ACCESS_AUDIENCE, CF_ACCESS_OPERATOR_EMAIL and GRAPH_PUBLIC_ORIGIN are required");
}
const issuerUrl = new URL(issuer);
if (issuerUrl.protocol !== "https:" || issuerUrl.pathname !== "/" || issuerUrl.search || issuerUrl.hash ||
    !issuerUrl.hostname.endsWith(".cloudflareaccess.com")) {
  throw new Error("CF_ACCESS_ISSUER must be a Cloudflare Access HTTPS origin");
}
const publicUrl = new URL(publicOrigin);
if (publicUrl.protocol !== "https:" || publicUrl.pathname !== "/" || publicUrl.search || publicUrl.hash) {
  throw new Error("GRAPH_PUBLIC_ORIGIN must be an HTTPS origin");
}
const socketPath = process.env.GRAPH_BACKEND_SOCKET;
const keys = createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuerUrl));

logEvent("gateway_started", { port: 9040, publicOrigin: publicUrl.origin, socket: Boolean(socketPath) });

Bun.serve({
  hostname: "0.0.0.0",
  port: 9040,
  async fetch(request) {
    const url = new URL(request.url);
    // Static liveness endpoint (no data read, no backend call). The public
    // origin remains gated by Cloudflare Access in front of the gateway.
    if (request.method === "GET" && url.pathname === HEALTH_PATH) return healthResponse();
    const token = request.headers.get("Cf-Access-Jwt-Assertion");
    if (!token) return new Response("Unauthorized", { status: 401 });
    if (!(await authorize(token, keys, issuerUrl.origin, audience, operatorEmail))) {
      return new Response("Unauthorized", { status: 401 });
    }
    if (request.headers.get("Host") !== publicUrl.host) return new Response("Forbidden", { status: 403 });
    if (request.method !== "GET" && !(request.method === "POST" && url.pathname === "/api/refresh")) {
      return new Response("Method not allowed", { status: 405 });
    }
    const origin = request.headers.get("Origin");
    if (origin && origin !== publicUrl.origin) return new Response("Forbidden", { status: 403 });
    const headers = new Headers(request.headers);
    headers.delete("Cf-Access-Jwt-Assertion");
    headers.delete("Cookie");
    headers.set("Host", "127.0.0.1:9041");
    if (origin) headers.set("Origin", "http://127.0.0.1:9041");
    try {
      return await fetch(`http://127.0.0.1:9041${url.pathname}${url.search}`, {
        method: request.method,
        ...(socketPath ? { unix: socketPath } : {}),
        headers,
        body: request.method === "POST" ? request.body : undefined,
        redirect: "manual",
      });
    } catch (err) {
      logEvent("backend_unavailable", {
        path: url.pathname,
        error: err instanceof Error ? err.message : "unknown",
      });
      return new Response("Dashboard unavailable", { status: 503 });
    }
  },
});

}
