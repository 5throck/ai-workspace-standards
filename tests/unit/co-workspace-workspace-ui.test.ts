/**
 * Stage 2 modular workspace shell tests (2026-12-19 UI design):
 *   - rollout routing: `/` follows CO_WORKSPACE_WEB_UI (default legacy), /legacy and /app
 *     always reach both entry points; /ws/* assets served (ws + shared allowlist) and
 *     traversal/unknown rejected; login gate applies to shell + assets;
 *   - the user bundle carries NO Atlas/console entry;
 *   - SSE frame parser: partial frame boundaries, comment classes, JSON payloads, invalid
 *     frames; turn state machine transitions from real signals only;
 *   - Stop contract: the modular chat calls ONLY the run-scoped cancel route with the
 *     x-run-id captured from the dispatch response (no tenant-wide fallback, no guessing);
 *   - safe text download helper (Blob URL, revoke, anchor) with injected doubles.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { handleRequest } from "../../services/co-workspace/src/server";
import { createState } from "../../services/co-workspace/src/state";
import type { GatewayState } from "../../services/co-workspace/src/state";
import { createFrameSplitter, parseSseFrame, turnTransition } from "../../services/co-workspace/web/ws/sse-frames.js";
import { downloadTextFile } from "../../services/co-workspace/web/app/downloads.js";
import { appearanceValues, FONT_STACKS, TEXT_SIZES } from "../../services/co-workspace/web/ws/appearance.js";

const WEB = join(import.meta.dir, "..", "..", "services", "co-workspace", "web");
const ROOTS: string[] = [];
const CLOSEABLE: Array<{ close(): void }> = [];

afterAll(() => {
  for (const h of CLOSEABLE) {
    try {
      h.close();
    } catch {
      /* best effort */
    }
  }
  for (const d of ROOTS) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function makeState(name: string, env: Record<string, string> = {}): GatewayState {
  const root = mkdtempSync(join(tmpdir(), `gw-wsui-${name}-`));
  ROOTS.push(root);
  const state = createState(
    loadConfig({
      CO_WORKSPACE_DATA_DIR: join(root, "data"),
      CO_WORKSPACE_WORKSPACE_DIR: join(root, "ws"),
      CO_WORKSPACE_VARIANTS: "co-architect",
      CO_WORKSPACE_LOGIN_REQUIRED: "false",
      ...env,
    }),
  );
  for (const s of [state.variables, state.registry, state.turns, state.users, state.audit]) CLOSEABLE.push(s);
  return state;
}

function get(state: GatewayState, path: string, token?: string): Promise<Response> {
  const headers: Record<string, string> = {};
  if (token) headers.cookie = `gw_session=${token}`;
  return handleRequest(state, new Request(`http://127.0.0.1${path}`, { headers }));
}

// ── Rollout routing + assets ─────────────────────────────────────────────────

describe("Stage 2 rollout — workspace UI routing + /ws assets", () => {
  test("default flag: / serves the legacy page; /app serves the modular shell; /legacy serves legacy", async () => {
    const state = makeState("route-default");
    const root = await get(state, "/");
    expect(root.status).toBe(200);
    expect(await root.text()).toContain('id="sessions"'); // legacy sidebar markup
    const app = await get(state, "/app");
    expect(app.status).toBe(200);
    expect(app.headers.get("content-type")).toContain("text/html");
    const appHtml = await app.text();
    expect(appHtml).toContain("/ws/shell.js");
    expect(appHtml).toContain("/ws/tokens.css");
    expect(appHtml).toContain("ws-topbar");
    const shell = await get(state, "/ws/shell.js");
    expect(await shell.text()).toContain('from "../team-switcher.js"');
    const legacy = await get(state, "/legacy");
    expect(legacy.status).toBe(200);
    expect(await legacy.text()).toContain('id="sessions"');
  });

  test("CO_WORKSPACE_WEB_UI=modular: / serves the modular shell; /legacy still serves the legacy page (rollback = flag flip)", async () => {
    const state = makeState("route-modular", { CO_WORKSPACE_WEB_UI: "modular" });
    const root = await get(state, "/");
    expect(await root.text()).toContain("/ws/shell.js");
    const legacy = await get(state, "/legacy");
    expect(await legacy.text()).toContain('id="sessions"');
  });

  test("/ws/* serves the ws modules + shared client modules + tokens; unknown/traversal 404", async () => {
    const state = makeState("assets");
    for (const [file, marker, type] of [
      ["shell.js", "mountWorkspace", "text/javascript"],
      ["teams.js", "mountTeams", "text/javascript"],
      ["chat.js", "mountChat", "text/javascript"],
      ["artifacts.js", "mountArtifacts", "text/javascript"],
      ["account.js", "mountAccount", "text/javascript"],
      ["voice.js", "mountVoice", "text/javascript"],
      ["appearance.js", "mountAppearance", "text/javascript"],
      ["sse-frames.js", "createFrameSplitter", "text/javascript"],
      ["dom.js", "showModal", "text/javascript"],
      ["request.js", "gatewayHeaders", "text/javascript"], // shared app module
      ["scope.js", "createViewScope", "text/javascript"], // shared app module
      ["prefs.js", "getPref", "text/javascript"], // shared app module
      ["downloads.js", "downloadTextFile", "text/javascript"], // shared app module
      ["tokens.css", "--accent", "text/css"],
    ] as Array<[string, string, string]>) {
      const res = await get(state, `/ws/${file}`);
      expect(res.status, file).toBe(200);
      expect(res.headers.get("content-type"), file).toContain(type);
      expect(res.headers.get("cache-control"), file).toBe("no-cache");
      expect(await res.text(), file).toContain(marker);
    }
    for (const bad of ["/ws/..%2findex.html", "/ws/missing.js", "/ws/views.js", "/ws/shell.js/extra"]) {
      expect((await get(state, bad)).status, bad).toBe(404);
    }
  });

  test("login-required: signed-out navigations to /app and /ws assets redirect; signed-in loads", async () => {
    const state = makeState("gated", { CO_WORKSPACE_LOGIN_REQUIRED: "true" });
    const app = await get(state, "/app");
    expect(app.status).toBe(302);
    expect(app.headers.get("location")).toBe("/login");
    const asset = await get(state, "/ws/shell.js");
    expect(asset.status).toBe(302); // module requests need a session under login-required
    const user = state.users.createUser({ email: "ws@m.test", name: "WS", password: "password-1", role: "user" })!;
    const token = state.users.createSession(user.id);
    expect((await get(state, "/app", token)).status).toBe(200);
    expect((await get(state, "/ws/shell.js", token)).status).toBe(200);
  });
});

describe("workspace appearance preferences", () => {
  test("uses only the declared font and text-size choices", () => {
    for (const font of Object.keys(FONT_STACKS)) {
      for (const size of TEXT_SIZES) expect(appearanceValues(font, size)).toEqual({ font, size });
    }
    expect(appearanceValues("__proto__", "999")).toEqual({ font: "default", size: "100" });
  });
});

// ── User-bundle isolation: NO Atlas/console entry ────────────────────────────

describe("Stage 2 — the modular user bundle carries no Atlas or console entry", () => {
  test("workspace.html + every ws module + shared modules mention no Atlas/admin/console route", () => {
    const files = [
      join(WEB, "ws", "workspace.html"),
      ...readdirSync(join(WEB, "ws")).filter((f) => f.endsWith(".js")).map((f) => join(WEB, "ws", f)),
      join(WEB, "app", "request.js"),
      join(WEB, "app", "scope.js"),
      join(WEB, "app", "prefs.js"),
      join(WEB, "app", "downloads.js"),
    ];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      // Only allowlist shims re-export app modules; no module references the admin/Atlas
      // routes or bundle.
      expect(src, f).not.toContain("/admin/atlas");
      expect(src, f).not.toContain('href="/admin"');
      expect(src, f).not.toContain("adminMenu");
      expect(src, f).not.toContain("mountShell"); // the Atlas shell entry
    }
  });
});

// ── SSE frame parser + turn states ──────────────────────────────────────────

describe("Stage 2 — native SSE frame parsing (partial boundaries)", () => {
  test("frames split across arbitrary chunk boundaries reassemble exactly", () => {
    const stream = ': thinking…\n\ndata: {"type":"text","text":"Hel"}\n\ndata: {"type":"done"}\n\n';
    const splitter = createFrameSplitter();
    const out: string[] = [];
    // Feed one character at a time — the worst-case partial frame boundary.
    for (const ch of stream) out.push(...splitter.push(ch));
    expect(out).toEqual([': thinking…', 'data: {"type":"text","text":"Hel"}', 'data: {"type":"done"}']);
    expect(splitter.rest()).toBe("");
  });

  test("parseSseFrame classifies comments, tool/provisioning progress, JSON data and junk", () => {
    expect(parseSseFrame(": provisioning: [scaffold] working")).toEqual({ kind: "provisioning", note: "[scaffold] working" });
    expect(parseSseFrame(": tool: read_file…")).toEqual({ kind: "tool", name: "read_file…" });
    expect(parseSseFrame(": ping")).toEqual({ kind: "comment", text: "ping" });
    expect(parseSseFrame('data: {"type":"text","text":"hi"}')).toEqual({ kind: "data", payload: { type: "text", text: "hi" } });
    expect(parseSseFrame("data: not-json")).toEqual({ kind: "invalid", raw: "not-json" });
    expect(parseSseFrame("event: x")).toEqual({ kind: "other", raw: "event: x" });
  });

  test("turnTransition maps ONLY real signals; unknown events keep the state", () => {
    expect(turnTransition("idle", "dispatchStarted")).toBe("queued");
    expect(turnTransition("queued", "dispatchAcknowledged")).toBe("streaming");
    expect(turnTransition("queued", "textDelta")).toBe("streaming");
    expect(turnTransition("streaming", "done")).toBe("complete");
    expect(turnTransition("streaming", "cancelled")).toBe("stopped");
    expect(turnTransition("queued", "cancelled")).toBe("stopped");
    expect(turnTransition("streaming", "disconnected")).toBe("disconnected");
    expect(turnTransition("streaming", "streamError")).toBe("error");
    expect(turnTransition("complete", "disconnected")).toBe("complete"); // terminal protective
    expect(turnTransition("stopped", "done")).toBe("stopped");
    expect(turnTransition("queued", "bogus")).toBe("queued");
  });

  test("a non-zero exitCode terminal frame is a real signal: failedExit maps to error, never complete", () => {
    // Usability design delivery order 2: reflect unsuccessful exits. failedExit is the
    // same class of real signal as streamError (a terminal frame the server sent), and
    // like it, it must never land a live turn on "complete".
    expect(turnTransition("streaming", "failedExit")).toBe("error");
    expect(turnTransition("queued", "failedExit")).toBe("error");
    // A turn the user already cancelled stays stopped (the cancel decision wins)...
    expect(turnTransition("stopped", "failedExit")).toBe("stopped");
    // ...and terminal states are protective.
    expect(turnTransition("complete", "failedExit")).toBe("complete");
    expect(turnTransition("error", "failedExit")).toBe("error");
    // The unknown-exit path reuses "disconnected" (outcome unknown): a turn the user
    // already stopped stays stopped there too.
    expect(turnTransition("stopped", "disconnected")).toBe("stopped");
    expect(turnTransition("stopped", "failedExit")).toBe("stopped");
  });
});

// ── Stop contract (static source guard) ─────────────────────────────────────

describe("Stage 2 — modular Stop uses ONLY the run-scoped cancel contract", () => {
  test("chat.js captures x-run-id and calls /runs/:runId/cancel; never the tenant-wide /cancel", () => {
    const chat = readFileSync(join(WEB, "ws", "chat.js"), "utf8");
    expect(chat).toContain('res.headers.get("x-run-id")');
    expect(chat).toContain("/runs/${encodeURIComponent(turn.runId)}/cancel");
    // The legacy tenant-wide cancel route is absent from the modular bundle.
    expect(chat).not.toMatch(/\/tenants\/\$\{[^}]+\}\/cancel/);
    expect(chat).toContain("no run id = no targeted stop (never fall back)");
    // Stop hidden until a run id exists.
    expect(chat).toContain("stopBtn.classList.toggle(\"ws-hidden\", !turn.runId)");
  });

  test("chat.js never claims completion on an unterminated stream (interrupted → disconnected state)", () => {
    const chat = readFileSync(join(WEB, "ws", "chat.js"), "utf8");
    expect(chat).toContain("Stream ended without a terminal frame");
    expect(chat).toContain('transition("disconnected")');
    expect(chat).toContain("workspace.stateInterrupted");
  });
});

// ── Stage 2 remainder: voice conversation + email change in the modular shell ──

describe("Stage 2 remainder — voice conversation loop lives in the modular shell", () => {
  test("voice.js reuses the shared pure state machine/helpers (no duplicated reducer)", () => {
    const voice = readFileSync(join(WEB, "ws", "voice.js"), "utf8");
    for (const helper of ["voiceTransition", "shouldAutoSend", "spokenSummary", "detectVoiceLang", "VOICE_LANGUAGES"]) {
      expect(voice, helper).toContain(helper);
    }
    expect(voice).toContain('storage.getItem("gw-voice-enabled")');
    expect(voice).toContain('storage.setItem("gw-voice-lang"');
    // One-button session loop: the mic is only armed by the orb click / re-arm timers.
    expect(voice).toContain('orbBtn.addEventListener("click", () => setVoiceMode(!voiceMode))');
    // Voice-first: the answer reveal is deferred until the spoken summary ends, and a
    // mid-speech toggle-off reveals it immediately (cancel() may not fire onend).
    expect(voice).toContain("pendingReveal");
    expect(voice).toContain("finishSpeech");
  });

  test("chat.js mounts voice into the composer tools and drives hooks from real turn outcomes", () => {
    const chat = readFileSync(join(WEB, "ws", "chat.js"), "utf8");
    expect(chat).toContain('import { mountVoice } from "./voice.js"');
    expect(chat).toContain("app.voice = mountVoice(app, voiceSlot");
    expect(chat).toContain('turn.state === "complete"');
    expect(chat).toContain("app.voice?.onTurnDone?.(fullText, () => paintBody(bubble, fullText))");
    expect(chat).toContain("app.voice?.onTurnInterrupted?.()");
    expect(chat).toContain("if (!voiceFirst) paintBody(bubble, fullText)");
  });

  test("account.js carries the voice preference and email change flow (verification key)", () => {
    const account = readFileSync(join(WEB, "ws", "account.js"), "utf8");
    expect(account).toContain("/auth/email/change");
    expect(account).toContain("/auth/email/verify");
    expect(account).toContain('id: "ws-ac-voice-toggle"');
    expect(account).toContain("app.voice?.setEnabled(!app.voice.enabled())");
  });

  test("shell.js stops the voice loop on sign-out / session expiry", () => {
    const shell = readFileSync(join(WEB, "ws", "shell.js"), "utf8");
    expect(shell).toContain("app.voice?.stop?.()");
  });

  test("modular shell carries the stale-tab reload guard (legacy parity)", () => {
    const shell = readFileSync(join(WEB, "ws", "shell.js"), "utf8");
    expect(shell).toContain("bootWebBuild");
    expect(shell).toContain('app.api("/health")');
    expect(shell).toContain("workspace.updateAvailable");
    expect(shell).toContain("ws-update-chip");
    const html = readFileSync(join(WEB, "ws", "workspace.html"), "utf8");
    expect(html).toContain(".ws-update-chip");
  });
});

// ── Safe text download helper ───────────────────────────────────────────────

describe("Stage 2 — safe text download (artifact preview download)", () => {
  test("builds a Blob URL, clicks the anchor with the file name, and revokes the URL", async () => {
    const calls: Array<{ href: string; name: string }> = [];
    const revoked: string[] = [];
    const urlImpl = {
      createObjectURL: () => "blob:test-1",
      revokeObjectURL: (href: string) => revoked.push(href),
    };
    const res = downloadTextFile({
      name: "notes.md",
      text: "hello",
      urlImpl: urlImpl as unknown as typeof URL,
      anchorFactory: (href: string, name: string) => calls.push({ href, name }),
    });
    expect(res.size).toBe(5);
    expect(calls).toEqual([{ href: "blob:test-1", name: "notes.md" }]);
    await Bun.sleep(10);
    expect(revoked).toEqual(["blob:test-1"]);
  });
});

// ── Stage 5 a11y baseline (automated subset; manual screen-reader + real-device
//    zoom + ten-account pilot stay human-gated) ─────────────────────────────

describe("Stage 5 a11y baseline — contrast, reduced motion, announcement surfaces", () => {
  const tokens = readFileSync(join(WEB, "app", "tokens.css"), "utf8");
  const hex = (name: string, block: string): string => {
    const m = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(block);
    if (!m) throw new Error(`missing token ${name}`);
    return m[1]!;
  };
  const lum = (c: string): number => {
    const rgb = [1, 3, 5]
      .map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!;
  };
  const ratio = (a: string, b: string): number => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
  };

  test("text tokens meet WCAG AA 4.5:1 on every surface token in both themes", () => {
    const dark = tokens.slice(tokens.indexOf(":root"), tokens.indexOf('[data-theme="light"]'));
    const light = tokens.slice(tokens.indexOf('[data-theme="light"]'));
    for (const [theme, block] of [["dark", dark], ["light", light]] as const) {
      for (const fg of ["--fg", "--muted", "--faint"]) {
        for (const bg of ["--bg", "--bg2", "--panel"]) {
          const r = ratio(hex(fg, block), hex(bg, block));
          expect(r, `${theme} ${fg} on ${bg} = ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  test("reduced-motion guards exist where the UI animates", () => {
    expect(tokens).toContain("reduced-motion handled by the absence of animations");
    for (const f of ["ws/workspace.html", "index.html"]) {
      expect(readFileSync(join(WEB, f), "utf8"), f).toContain("@media (prefers-reduced-motion: reduce)");
    }
  });

  test("live regions + dialog/status roles back the announcement surfaces", () => {
    const chat = readFileSync(join(WEB, "ws", "chat.js"), "utf8");
    expect(chat).toContain('role: "log", "aria-live": "polite"');
    const voice = readFileSync(join(WEB, "ws", "voice.js"), "utf8");
    expect(voice).toContain('"aria-live": "polite"');
    const idx = readFileSync(join(WEB, "index.html"), "utf8");
    expect(idx).toContain('id="voiceStatus" aria-live="polite"');
    const adminHtml = readFileSync(join(WEB, "admin.html"), "utf8");
    expect(adminHtml).toContain('role="dialog"');
    const shell = readFileSync(join(WEB, "ws", "shell.js"), "utf8");
    expect(shell).toMatch(/role: "status"|aria-live/);
  });
});
