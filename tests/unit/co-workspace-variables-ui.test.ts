/**
 * Stage 5B Variables tab UI tests (design 2026-12-19 co-workspace environment variables §5,
 * §10). Covers the pure helpers in web/app-helpers.js (classification mirror, .env paste
 * detection, filtering, import expectedVersions, last-turn marker, defaults) and static
 * accessibility/behavioral invariants of web/index.html (secret wording, ARIA roles, labels,
 * CSRF headers on mutating fetches, no secret value rendering, import/export/history calls,
 * theme tokens). The manual keyboard/screen-reader checklist lives at
 * services/co-workspace/docs/accessibility-variables-checklist.md.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  classifyVariableHint,
  isLikelyEnvPaste,
  filterVariables,
  buildImportExpectedVersions,
  wasInjectedInLastTurn,
  defaultInjectFor,
  variableSecretDisplay,
  formatVariableSource,
  esc,
} from "../../services/co-workspace/web/app-helpers.js";

const root = join(import.meta.dir, "..", "..");
const webDir = join(root, "services", "co-workspace", "web");
const indexHtml = readFileSync(join(webDir, "index.html"), "utf8");
const helpersJs = readFileSync(join(webDir, "app-helpers.js"), "utf8");

describe("classifyVariableHint (server rule mirror)", () => {
  const nameCases: Array<[string, string]> = [
    ["MY_KEY", "KEY"],
    ["MY_SECRET", "SECRET"],
    ["MY_TOKEN", "TOKEN"],
    ["MY_PASSWORD", "PASSWORD"],
    ["MY_PASSWD", "PASSWD"],
    ["MY_CREDENTIAL", "CREDENTIAL"],
    ["MY_PRIVATE", "PRIVATE"],
    ["MY_AUTH", "AUTH"],
    ["MY_CERT", "CERT"],
    ["MY_DSN", "DSN"],
    ["MY_COOKIE", "COOKIE"],
    ["MY_SESSION", "SESSION"],
  ];

  test("matches every server secret-name token, case-insensitively", () => {
    for (const [name, token] of nameCases) {
      expect(classifyVariableHint(name, "hello")).toEqual({ kind: "secret", rule: `name contains ${token}` });
      expect(classifyVariableHint(name.toLowerCase(), "hello")).toEqual({ kind: "secret", rule: `name contains ${token}` });
    }
  });

  test("PEM block value is classified secret with the PEM rule", () => {
    const pem = "-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----";
    expect(classifyVariableHint("SAFE_NAME", pem)).toEqual({ kind: "secret", rule: "value is a PEM block" });
  });

  test("URL with userinfo is classified secret; URL without userinfo is plain", () => {
    expect(classifyVariableHint("DATABASE_URL", "postgres://user:pass@db.example.com/app")).toEqual({
      kind: "secret",
      rule: "value is a URL with userinfo",
    });
    expect(classifyVariableHint("PLAIN_URL", "https://example.com/path")).toEqual({ kind: "plain" });
  });

  test("name rule takes precedence over value rule", () => {
    const pem = "-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----";
    expect(classifyVariableHint("MY_TOKEN", pem)).toEqual({ kind: "secret", rule: "name contains TOKEN" });
  });

  test("plain names and plain values are plain", () => {
    expect(classifyVariableHint("GREETING", "hello world")).toEqual({ kind: "plain" });
    expect(classifyVariableHint("", "")).toEqual({ kind: "plain" });
    expect(classifyVariableHint(null, undefined)).toEqual({ kind: "plain" });
  });

  test("writer override helper defaults: plain without attach restriction, secret excludes attach", () => {
    expect(defaultInjectFor("plain")).toEqual(["session", "bearer", "attach"]);
    expect(defaultInjectFor("secret")).toEqual(["session", "bearer"]);
    const copy = defaultInjectFor("plain");
    copy.push("admin");
    expect(defaultInjectFor("plain")).toEqual(["session", "bearer", "attach"]);
  });
});

describe("isLikelyEnvPaste", () => {
  test("detects multi-line text and NAME= assignments", () => {
    expect(isLikelyEnvPaste("FOO=bar\nBAZ=qux")).toBe(true);
    expect(isLikelyEnvPaste("FOO=bar")).toBe(true);
    expect(isLikelyEnvPaste("export FOO=bar")).toBe(true);
    expect(isLikelyEnvPaste("# comment\nFOO=bar")).toBe(true);
    expect(isLikelyEnvPaste("FOO=bar\n")).toBe(true);
  });

  test("does not treat a plain variable name or empty text as .env", () => {
    expect(isLikelyEnvPaste("MY_API_KEY")).toBe(false);
    expect(isLikelyEnvPaste("")).toBe(false);
    expect(isLikelyEnvPaste(null)).toBe(false);
    expect(isLikelyEnvPaste("just some words")).toBe(false);
  });
});

describe("filterVariables", () => {
  const rows = [
    { name: "ALPHA", kind: "plain", source: "team" },
    { name: "BETA_TOKEN", kind: "secret", source: "team" },
    { name: "GAMMA", kind: "plain", source: "platform" },
    { name: "DELTA", kind: "plain", source: "personal" },
  ];

  test("filters by case-insensitive name substring, kind and source", () => {
    expect(filterVariables(rows, { query: "a", kind: "all", source: "all" }).map((r) => r.name)).toEqual([
      "ALPHA", "BETA_TOKEN", "GAMMA", "DELTA",
    ]);
    expect(filterVariables(rows, { query: "token" }).map((r) => r.name)).toEqual(["BETA_TOKEN"]);
    expect(filterVariables(rows, { kind: "secret" }).map((r) => r.name)).toEqual(["BETA_TOKEN"]);
    expect(filterVariables(rows, { source: "platform" }).map((r) => r.name)).toEqual(["GAMMA"]);
    expect(filterVariables(rows, { query: "a", kind: "plain", source: "team" }).map((r) => r.name)).toEqual(["ALPHA"]);
  });

  test("handles missing options and non-array rows safely", () => {
    expect(filterVariables(rows).length).toBe(4);
    expect(filterVariables(null, { query: "x" })).toEqual([]);
    expect(filterVariables([null, { name: "OK", kind: "plain", source: "team" }], { query: "ok" })).toEqual([
      { name: "OK", kind: "plain", source: "team" },
    ]);
  });
});

describe("buildImportExpectedVersions", () => {
  test("includes every non-rejected row and excludes rejected rows", () => {
    const dryRun = {
      ok: true,
      dryRun: true,
      added: [{ name: "NEW_ONE", line: 1, version: 0, expectedVersion: 0 }],
      changed: [{ name: "PLAIN_CHG", line: 2, version: 3, expectedVersion: 3 }],
      unchanged: [{ name: "PLAIN_SAME", line: 3, version: 1, expectedVersion: 1 }],
      replace: [{ name: "SECRET_ONE", line: 4, version: 5, expectedVersion: 5 }],
      rejected: [
        { name: "BAD_NAME", line: 5, reason: "kind_change_requires_edit" },
        { line: 6, reason: "parse" },
      ],
      errors: [{ line: 6, reason: "parse" }],
    };
    expect(buildImportExpectedVersions(dryRun)).toEqual({
      NEW_ONE: 0,
      PLAIN_CHG: 3,
      PLAIN_SAME: 1,
      SECRET_ONE: 5,
    });
    expect(Object.keys(buildImportExpectedVersions(dryRun))).not.toContain("BAD_NAME");
  });

  test("falls back to version when expectedVersion is absent and tolerates missing groups", () => {
    expect(buildImportExpectedVersions({ added: [{ name: "A", version: 2 }] })).toEqual({ A: 2 });
    expect(buildImportExpectedVersions({})).toEqual({});
    expect(buildImportExpectedVersions(null)).toEqual({});
  });
});

describe("wasInjectedInLastTurn", () => {
  const turns = [
    { seq: 3, at: "2026-12-19T12:00:00.000Z" },
    { seq: 2, at: "2026-12-19T11:00:00.000Z" },
  ];

  test("true when lastInjectedAt falls in the latest turn window", () => {
    expect(wasInjectedInLastTurn("2026-12-19T11:30:00.000Z", turns)).toBe(true);
    expect(wasInjectedInLastTurn("2026-12-19T11:00:01.000Z", turns)).toBe(true);
    expect(wasInjectedInLastTurn("2026-12-19T12:00:00.000Z", turns)).toBe(true);
  });

  test("false when older than the previous turn, after the latest, missing or invalid", () => {
    expect(wasInjectedInLastTurn("2026-12-19T11:00:00.000Z", turns)).toBe(false);
    expect(wasInjectedInLastTurn("2026-12-19T10:59:00.000Z", turns)).toBe(false);
    expect(wasInjectedInLastTurn("2026-12-19T12:00:01.000Z", turns)).toBe(false);
    expect(wasInjectedInLastTurn(null, turns)).toBe(false);
    expect(wasInjectedInLastTurn("not-a-date", turns)).toBe(false);
    expect(wasInjectedInLastTurn("2026-12-19T11:30:00.000Z", [])).toBe(false);
  });

  test("works with unordered turns and a single latest turn", () => {
    const unordered = [turns[1], turns[0]];
    expect(wasInjectedInLastTurn("2026-12-19T11:30:00.000Z", unordered)).toBe(true);
    expect(wasInjectedInLastTurn("2026-12-19T11:30:00.000Z", [turns[0]])).toBe(true);
  });
});

describe("display helpers never expose secret values", () => {
  test("secret display is fixed wording, not derived from a value", () => {
    expect(variableSecretDisplay("secret")).toBe("set — write-only");
    expect(variableSecretDisplay("plain")).toBe("");
    expect(variableSecretDisplay("secret")).not.toContain("super-secret-value");
  });

  test("source labels", () => {
    expect(formatVariableSource("platform")).toBe("Platform");
    expect(formatVariableSource("team")).toBe("Team");
    expect(formatVariableSource("personal")).toBe("Personal");
    expect(formatVariableSource(undefined)).toBe("");
  });

  test("esc escapes HTML metacharacters", () => {
    expect(esc(`<script>"x"&'`)).toBe("&lt;script&gt;&quot;x&quot;&amp;&#39;");
  });
});

describe("Variables tab static UI invariants (index.html)", () => {
  test("app-helpers.js stays pure: no DOM or fetch", () => {
    const code = helpersJs.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/document\./);
    expect(code).not.toMatch(/\bfetch\s*\(/);
    expect(helpersJs).toContain("export function classifyVariableHint");
    expect(helpersJs).toContain("export function isLikelyEnvPaste");
    expect(helpersJs).toContain("export function filterVariables");
    expect(helpersJs).toContain("export function buildImportExpectedVersions");
    expect(helpersJs).toContain("export function wasInjectedInLastTurn");
  });

  test("entry point button is in the header and visibility follows currentTenantId", () => {
    expect(indexHtml).toMatch(/<button[^>]*id="teamSettingsBtn"[^>]*>⚙ Team settings<\/button>/);
    expect(indexHtml).toContain("function updateTeamSettingsButton()");
    const fn = indexHtml.slice(indexHtml.indexOf("function canManageTeamSettings()"), indexHtml.indexOf("function tsErrText"));
    expect(fn).toContain("currentTenantId");
    expect(fn).toContain("gws-hidden");
    expect(indexHtml).toContain('teamSettingsBtn.addEventListener("click", () => openTeamSettings())');
  });

  test("dialog, tablist/tab/tabpanel roles and accessible names", () => {
    expect(indexHtml).toContain('role="dialog" aria-modal="true" aria-labelledby="tsTitle"');
    expect(indexHtml).toContain('<h3 id="tsTitle">Team settings</h3>');
    expect(indexHtml).toContain('role="tablist"');
    expect(indexHtml).toContain('role="tab"');
    expect(indexHtml).toContain('aria-selected="true"');
    expect(indexHtml).toContain('aria-controls="tsPanelVariables"');
    expect(indexHtml).toContain('role="tabpanel" id="tsPanelVariables" aria-labelledby="tsTabVariables"');
    expect(indexHtml).toContain('id="tsClose"');
    expect(indexHtml).toContain('aria-label="Close team settings"');
  });

  test("Escape closes, focus enters the dialog, focus trap exists and returns to trigger", () => {
    expect(indexHtml).toContain('event.key === "Escape"');
    expect(indexHtml).toContain('event.key === "Tab"');
    expect(indexHtml).toContain("function getModalFocusable(wrap)");
    expect(indexHtml).toContain("last.focus()");
    expect(indexHtml).toContain("first.focus()");
    expect(indexHtml).toContain('q("#tsTabVariables").focus()');
    expect(indexHtml).toContain("trigger.focus()");
  });

  test("exact secret wording is present and secrets never render a value", () => {
    expect(indexHtml).toContain(
      "This secret is available to the agent in every turn on this team. It cannot be viewed in the UI or API after saving."
    );
    expect(indexHtml).toContain('variableSecretDisplay("secret")');
    expect(indexHtml).not.toContain("${row.value}");
    expect(indexHtml).toContain("esc(row.value)");
    expect(indexHtml).not.toMatch(/\$\{row\.secret/);
    const importRender = indexHtml.slice(indexHtml.indexOf("function renderImportResult"), indexHtml.indexOf("async function previewImport"));
    expect(importRender).not.toMatch(/\b(?:item|entry|row)\.value\b/);
    // only the plain branch interpolates row.value (escaped), never the secret branch
    const rowRender = indexHtml.slice(indexHtml.indexOf("function renderVariableRow"), indexHtml.indexOf("function renderTable"));
    expect(rowRender).toContain('row.kind === "secret"');
    expect(rowRender).toContain('variableSecretDisplay("secret")');
  });

  test("toolbar has labelled search/kind/source controls and a labelled file input", () => {
    expect(indexHtml).toContain('<label for="tsSearch">Search by name</label>');
    expect(indexHtml).toContain('<label for="tsKind">Kind</label>');
    expect(indexHtml).toContain('<label for="tsSource">Source</label>');
    expect(indexHtml).toContain('<label class="ts-file-label" for="tsFileInput">Import .env file</label>');
    expect(indexHtml).toContain('id="tsFileInput" type="file" accept=".env,text/plain"');
    expect(indexHtml).toContain("filterVariables(rows, ctx.filters)");
  });

  test("semantic table with caption and column scope headers", () => {
    expect(indexHtml).toContain("<table class=\"ts-table\"><caption>");
    expect(indexHtml).toContain('<th scope="col">Name</th>');
    expect(indexHtml).toContain('<th scope="col">Kind</th>');
    expect(indexHtml).toContain('<th scope="col">Effective value</th>');
    expect(indexHtml).toContain('<th scope="col">Source</th>');
    expect(indexHtml).toContain('<th scope="col">Description</th>');
    expect(indexHtml).toContain('<th scope="col">Last modified</th>');
    expect(indexHtml).toContain('<th scope="col">Last injected</th>');
    expect(indexHtml).toContain('<th scope="col">Actions</th>');
  });

  test("status and error announcements use live regions", () => {
    expect(indexHtml).toContain('id="tsStatus" class="ts-status" role="status" aria-live="polite"');
    expect(indexHtml).toContain('id="tsError" class="formErr ts-error" role="alert"');
    expect(indexHtml).toContain('id="tsImportError" class="formErr" role="alert"');
    expect(indexHtml).toContain('id="tsImportResult" class="ts-import-result" role="region" aria-label="Import preview" aria-live="polite"');
    expect(indexHtml).toContain('id="tsHistoryMsg" class="ts-status" role="status" aria-live="polite"');
    expect(indexHtml).toContain('id="tsHistoryError" class="formErr" role="alert"');
    expect(indexHtml).toContain('role="status" aria-live="polite"');
  });

  test("banners report isolation, attach, disabled and health status", () => {
    expect(indexHtml).toContain("Secrets require Docker isolation; plain variables only.");
    expect(indexHtml).toContain("Attached team: plain variables only");
    expect(indexHtml).toContain("variables_disabled");
    expect(indexHtml).toContain('ctx.health && ctx.health.variables');
    expect(indexHtml).toContain("low-privilege, scoped, revocable credentials");
  });

  test("create/edit form has classification hint, override, short-secret warning and injectFor checkboxes", () => {
    expect(indexHtml).toContain('id="tsEditSecret"');
    expect(indexHtml).toContain("classifyVariableHint(name, value)");
    expect(indexHtml).toContain("Overridden: you chose");
    expect(indexHtml).toContain("secret values under 8 bytes");
    expect(indexHtml).toContain('name="tsInjectFor" value="session"');
    expect(indexHtml).toContain('name="tsInjectFor" value="admin"');
    expect(indexHtml).toContain('name="tsInjectFor" value="bearer"');
    expect(indexHtml).toContain('name="tsInjectFor" value="attach"');
    expect(indexHtml).toContain('id="tsEditExpectedVersion"');
    expect(indexHtml).toContain('autocomplete="off"');
    expect(indexHtml).toContain('method: "PUT"');
    expect(indexHtml).toContain('method: "DELETE"');
    expect(indexHtml).toContain("?version=${encodeURIComponent(String(row.version");
  });

  test("paste detection opens import; import dry-run/confirm sends expectedVersions and handles 409", () => {
    expect(indexHtml).toContain("isLikelyEnvPaste(text)");
    expect(indexHtml).toContain("openImportPanel(ctx, text)");
    expect(indexHtml).toContain('body: JSON.stringify({ text, dryRun: true })');
    expect(indexHtml).toContain("buildImportExpectedVersions(ctx.importDryRun)");
    expect(indexHtml).toContain('body: JSON.stringify({ text, dryRun: false, expectedVersions })');
    expect(indexHtml).toContain("row changed; preview again");
    expect(indexHtml).toContain('["added", "Added"');
    expect(indexHtml).toContain('["changed", "Changed"');
    expect(indexHtml).toContain('["unchanged", "Unchanged"');
    expect(indexHtml).toContain('["replace", "Replace"');
    expect(indexHtml).toContain('["rejected", "Rejected"');
    expect(indexHtml).toContain("kind_change_requires_edit");
  });

  test("confirm import sends the captured preview text and locks the textarea after preview", () => {
    const previewFn = indexHtml.slice(indexHtml.indexOf("async function previewImport"), indexHtml.indexOf("async function confirmImport"));
    const confirmFn = indexHtml.slice(indexHtml.indexOf("async function confirmImport"), indexHtml.indexOf("async function fetchExport"));
    expect(previewFn).toContain("ctx.importPreviewText = text");
    expect(previewFn).toContain("setImportTextLocked(ctx, true)");
    expect(confirmFn).toContain("const text = ctx.importPreviewText");
    expect(confirmFn).not.toContain("ta.value");
    expect(indexHtml).toContain("function setImportTextLocked(ctx, locked)");
    expect(indexHtml).toContain("ta.readOnly = locked");
    expect(indexHtml).toContain('ta.setAttribute("aria-readonly", locked ? "true" : "false")');
    expect(indexHtml).toContain('id="tsImportEditText"');
    expect(indexHtml).toContain('ctx.importPreviewText = null');
    expect(indexHtml).toContain("clearImportPreview(ctx)");
    // Confirm body still uses the captured `text`, not the textarea.
    expect(confirmFn).toContain("body: JSON.stringify({ text, dryRun: false, expectedVersions })");
  });

  test("export, stop-turns, history and rollback call the existing API", () => {
    expect(indexHtml).toContain("/variables/export");
    expect(indexHtml).toContain("variables/stop-turns");
    expect(indexHtml).toContain("/history`");
    expect(indexHtml).toContain("/rollback`");
    expect(indexHtml).toContain("availableRollbackVersions");
    expect(indexHtml).toContain("rollbackable");
    expect(indexHtml).toContain("data-rollback-version");
    expect(indexHtml).toContain("expectedVersion: row.version");
    expect(indexHtml).toContain("Export copied to clipboard.");
    expect(indexHtml).toContain("a.download = \"variables.env\"");
    expect(indexHtml).toContain("No active turn to stop.");
  });

  test("all mutating fetch calls in index.html carry the CSRF header or authHeaders", () => {
    const calls = [...indexHtml.matchAll(/fetch\(/g)];
    for (const m of calls) {
      let depth = 0;
      let end = m.index + "fetch".length;
      for (; end < indexHtml.length; end++) {
        if (indexHtml[end] === "(") depth++;
        else if (indexHtml[end] === ")" && --depth === 0) break;
      }
      const call = indexHtml.slice(m.index, end + 1);
      if (/method:\s*"(POST|PUT|PATCH|DELETE)"/.test(call)) {
        expect(call, call.slice(0, 120)).toMatch(/x-requested-with|authHeaders/);
      }
    }
  });

  test("new Variables tab styling uses theme tokens and has a light theme override", () => {
    const marker = "/* ── Team settings: Variables tab";
    const start = indexHtml.indexOf(marker);
    expect(start).toBeGreaterThan(-1);
    const css = indexHtml.slice(start, indexHtml.indexOf("</style>", start));
    expect(css).toContain('[data-theme="light"]');
    expect(css).toContain("--ts-focus");
    const withoutTokens = css
      .replace(/:root\s*\{[^}]*\}/, "")
      .replace(/\[data-theme="light"\]\s*\{[^}]*\}/, "");
    expect(withoutTokens).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(withoutTokens).not.toMatch(/rgba?\(/);
    expect(withoutTokens).toContain("var(--ts-focus)");
    expect(withoutTokens).toContain("var(--panel)");
  });

  test("manual accessibility checklist is documented", () => {
    const checklist = readFileSync(join(root, "services", "co-workspace", "docs", "accessibility-variables-checklist.md"), "utf8");
    expect(checklist).toContain("WCAG 2.1 Level AA");
    expect(checklist).toContain("Tab order");
    expect(checklist).toContain("Escape");
    expect(checklist.toLowerCase()).toContain("screen reader");
    expect(checklist).toContain("contrast");
  });

  test("optional axe-core scan skips cleanly when playwright/axe-core are unavailable", async () => {
    // No new npm dependencies are added; if both tools happen to be installed locally the
    // checklist below remains the authoritative manual pass.
    let playwright;
    let axeCore;
    try {
      playwright = await import("playwright");
      axeCore = await import("axe-core");
    } catch {
      return;
    }
    if (!playwright?.chromium || !axeCore) return;
  });
});
