import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { SERVICE_ROOT } from "../config";
import { googleConfigured } from "../google-sso";
import { HttpError, jsonResponse, htmlHeaders, adminResponseHeaders } from "../http";
import { adminPage, demoPage } from "../pages";
import type { GatewayState } from "../state";
import type { Ctx } from "./ctx";

/** Shared modules the modular workspace shell imports from /ws/ (served from web/app/ —
 * one source file, two mount points; the user bundle still contains no Atlas shell/views). */
const WS_SHARED_MODULES = new Set(["request", "scope", "prefs", "downloads", "topology-layout"]);

function workspaceShellPage(): Response {
  const shellPath = resolve(SERVICE_ROOT, "web", "ws", "workspace.html");
  if (!existsSync(shellPath)) throw new HttpError(404, "workspace shell not found");
  return new Response(readFileSync(shellPath, "utf8"), { headers: htmlHeaders() });
}

export async function handlePublic(state: GatewayState, req: Request, ctx: Ctx): Promise<Response | null> {
  const { path } = ctx;
  // Stage 2 rollout (2026-12-19 UI design): operator-selected workspace UI on `/`; the
  // other entry point stays reachable (/legacy and /app) so a rollback is a flag flip.
  if (req.method === "GET" && path === "/") {
    return state.cfg.webUi === "modular" ? workspaceShellPage() : demoPage();
  }
  if (req.method === "GET" && path === "/legacy") return demoPage();
  if (req.method === "GET" && path === "/app") return workspaceShellPage();

  // Modular workspace assets: web/ws/*.js + tokens.css; shared client modules come from
  // web/app/ under /ws/<name>.js. Single-segment allowlist — traversal impossible.
  if (state.cfg.webUi !== undefined && req.method === "GET") {
    const wsCss = path === "/ws/tokens.css";
    const wsJs = path.match(/^\/ws\/([A-Za-z0-9][A-Za-z0-9._-]*)\.js$/);
    if (wsCss) {
      const tokensPath = resolve(SERVICE_ROOT, "web", "app", "tokens.css");
      if (existsSync(tokensPath)) {
        return new Response(readFileSync(tokensPath, "utf8"), {
          headers: { "content-type": "text/css; charset=utf-8", "cache-control": "no-cache" },
        });
      }
      throw new HttpError(404, "tokens not found");
    }
    if (wsJs && !wsJs[1]!.includes("..")) {
      const name = wsJs[1]!;
      const own = resolve(SERVICE_ROOT, "web", "ws", `${name}.js`);
      // Shared allowlist wins (serves the REAL app module, not the ws re-export shim — the
      // shim's ../app/ relative import would leave the /ws/ mount in a browser).
      const shared = WS_SHARED_MODULES.has(name) ? resolve(SERVICE_ROOT, "web", "app", `${name}.js`) : null;
      const assetPath = shared && existsSync(shared) ? shared : existsSync(own) ? own : null;
      if (!assetPath) throw new HttpError(404, "workspace asset not found");
      return new Response(readFileSync(assetPath, "utf8"), {
        headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" },
      });
    }
  }
  if (req.method === "GET" && path === "/admin") return adminPage(state, req);

  // Admin console script (design §9.2): admin-surface asset → no-store + Vary: Cookie
  // (2026-12-19 UI design §Admin-only access), on top of the no-cache posture.
  if (req.method === "GET" && path === "/admin.js") {
    const adminJsPath = resolve(SERVICE_ROOT, "web", "admin.js");
    if (existsSync(adminJsPath)) {
      return new Response(readFileSync(adminJsPath, "utf8"), {
        headers: adminResponseHeaders({ "content-type": "text/javascript; charset=utf-8" }),
      });
    }
    throw new HttpError(404, "admin script not found");
  }

  if (req.method === "GET" && path === "/login") {
    const loginPath = resolve(SERVICE_ROOT, "web", "login.html");
    if (existsSync(loginPath)) {
      return new Response(readFileSync(loginPath, "utf8"), {
        headers: htmlHeaders(),
      });
    }
    throw new HttpError(404, "login page not found");
  }

  // T-20260928-012: the demo app's pure helpers module (imported by the
  // index.html module script). Same no-cache posture as the HTML pages.
  if (req.method === "GET" && path === "/app-helpers.js") {
    const helpersPath = resolve(SERVICE_ROOT, "web", "app-helpers.js");
    if (existsSync(helpersPath)) {
      return new Response(readFileSync(helpersPath, "utf8"), {
        headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" },
      });
    }
    throw new HttpError(404, "app helpers not found");
  }

  // Shared web UI i18n module (다국어 지원): catalogs + t()/applyStaticI18n used by the
  // login, workspace, console and switcher pages. Same no-cache posture as the pages.
  if (req.method === "GET" && path === "/i18n.js") {
    const i18nPath = resolve(SERVICE_ROOT, "web", "i18n.js");
    if (existsSync(i18nPath)) {
      return new Response(readFileSync(i18nPath, "utf8"), {
        headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" },
      });
    }
    throw new HttpError(404, "i18n module not found");
  }

  // Team switcher module (2026-12-19 UI design, §User experience "Team switcher"): the
  // ordinary-user palette for the workspace entry point. It carries NO Atlas or console
  // routes — the user bundle must contain no Atlas entry (design §"Browser architecture").
  if (req.method === "GET" && path === "/team-switcher.js") {
    const switcherPath = resolve(SERVICE_ROOT, "web", "team-switcher.js");
    if (existsSync(switcherPath)) {
      return new Response(readFileSync(switcherPath, "utf8"), {
        headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" },
      });
    }
    throw new HttpError(404, "team switcher not found");
  }

/** Max mtime across the web app's static files — the page polls /health with this
 * (stale-tab guard, voice-conversation design revision 6): a redeployed gateway
 * bumps webBuild, the open tab notices and offers a reload instead of running
 * days-old JS. */
function webBuildStamp(): number {
  const dir = join(SERVICE_ROOT, "web");
  let max = 0;
  for (const name of ["index.html", "login.html", "app-helpers.js"]) {
    try {
      max = Math.max(max, statSync(join(dir, name)).mtimeMs);
    } catch {
      /* missing file — skip */
    }
  }
  // Atlas shell modules (2026-12-19 UI design) + the team switcher participate in the
  // same stale-tab guard.
  for (const rel of ["team-switcher.js", "i18n.js", "app/app.html", "ws/workspace.html"]) {
    try {
      max = Math.max(max, statSync(join(dir, rel)).mtimeMs);
    } catch {
      /* missing file — skip */
    }
  }
  for (const sub of ["app", "ws"]) {
  const appDir = join(dir, sub);
  try {
    for (const name of readdirSync(appDir)) {
      try {
        max = Math.max(max, statSync(join(appDir, name)).mtimeMs);
      } catch {
        /* missing file — skip */
      }
    }
  } catch {
    /* no dir — the shell is not deployed */
  }
  }
  return Math.round(max);
}

  if (req.method === "GET" && path === "/health") {
    // Unauthenticated status only (design §7): no counts and no tenant ids. Sealed rows
    // take precedence; a scrub-sealed team reports degraded.
    const vstatus = state.variables.getVariableStatus();
    const sealedRows =
      Object.values(vstatus.sealed.missing_version).reduce((n, v) => n + Number(v), 0) +
      Object.values(vstatus.sealed.auth_failed).reduce((n, v) => n + Number(v), 0);
    const variablesHealth: "ok" | "degraded" | "sealed" =
      sealedRows > 0 || vstatus.installMismatch
        ? "sealed"
        : vstatus.scrubSealedTeams.length > 0
          ? "degraded"
          : "ok";
    return jsonResponse({
      ok: true,
      service: "co-workspace",
      authEnabled: state.cfg.apiKeys.length > 0,
      googleSso: googleConfigured(),
      loginRequired: state.cfg.loginRequired,
      atlasEnabled: state.cfg.atlasEnabled,
      isolation: state.cfg.isolation,
      runtime: state.cfg.runtime,
      variants: state.cfg.variants,
      templateVersion: state.cfg.templateVersion ?? "head",
      webBuild: webBuildStamp(),
      tenants: state.registry.list().length,
      variables: variablesHealth,
    });
  }

  return null;
}
