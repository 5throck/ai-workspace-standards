/**
 * Stage 5 admin console Variables panel pins (design 2026-12-19 co-workspace environment
 * variables §5): the admin console gains a read-only #/variables panel that reads
 * GET /admin/variables and GET /admin/variables/status, renders metadata across teams
 * (names, kinds, scopes, secret size buckets, modifiers, last injected) and never values.
 * Static assertions over web/admin.html and web/admin.js plus a plain-JS parse check.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const webDir = join(import.meta.dir, "..", "..", "services", "co-workspace", "web");
const adminJs = readFileSync(join(webDir, "admin.js"), "utf8");
const adminHtml = readFileSync(join(webDir, "admin.html"), "utf8");

/** The Variables panel section source, from its marker to the System section marker. */
function variablesSection(): string {
  const start = adminJs.indexOf("// ── Variables (stage 5 admin console metadata view");
  expect(start, "variables section marker").toBeGreaterThan(-1);
  const end = adminJs.indexOf("// ── System: turn-config and mail outbox ──", start);
  expect(end, "system section marker").toBeGreaterThan(start);
  return adminJs.slice(start, end);
}

describe("admin console Variables route and navigation", () => {
  test("nav link, TITLES and PAGES carry the variables route", () => {
    expect(adminHtml).toContain('<a href="#/variables" data-route="variables">Variables</a>');
    expect(adminJs).toMatch(/const TITLES = \{[\s\S]*?\bvariables: "Variables",[\s\S]*?\};/);
    expect(adminJs).toMatch(/const PAGES = \{[\s\S]*?\bvariables: renderVariables,[\s\S]*?\};/);
    expect(adminJs).toContain("async function renderVariables(");
    // Existing hash router toggles active state from data-route and paints TITLES[name].
    expect(adminJs).toContain('a.dataset.route === name');
    expect(adminJs).toContain("pageTitle.textContent = tr(TITLES[name])");
  });

  test("admin.js parses as plain JS and admin.html loads it as a module", () => {
    expect(() => new Bun.Transpiler({ loader: "js" }).transformSync(adminJs)).not.toThrow();
    expect(adminHtml).toContain('<script type="module" src="/admin.js"></script>');
  });
});

describe("Variables panel endpoints and read-only behavior", () => {
  test("calls GET /admin/variables and GET /admin/variables/status", () => {
    const section = variablesSection();
    expect(section).toContain('api("/admin/variables")');
    expect(section).toContain('api("/admin/variables/status")');
  });

  test("the panel is read-only: no mutating request methods or write endpoints", () => {
    const section = variablesSection();
    expect(section).not.toMatch(/method:\s*["'`](POST|PUT|PATCH|DELETE)/);
    expect(section).not.toContain("/admin/variables/platform/");
    expect(section).not.toContain("/admin/variables/transcript-purge");
    expect(section).not.toContain("/admin/variables/purge-sealed");
    // Refresh only re-runs the route (GETs above).
    expect(section).toContain('refreshBtn.addEventListener("click", () => refresh())');
  });

  test("the shared api() transport still attaches CSRF to non-GET requests", () => {
    expect(adminJs).toContain('if (method !== "GET") headers["x-requested-with"] = "co-workspace"');
    expect(adminJs).toContain('headers["x-admin-password"] = password');
  });
});

describe("Variables metadata table (never values)", () => {
  test("renders the required metadata columns with scope=col headers", () => {
    const section = variablesSection();
    for (const col of [
      "Name",
      "Kind",
      "Scope",
      "Scope/team",
      "Size bucket",
      "Description",
      "Last modifier/time",
      "Last injected",
    ]) {
      expect(section, col).toContain(`<th scope="col">${col}</th>`);
    }
    expect(section).toContain('<table aria-label="Variables metadata">');
  });

  test("renders metadata fields and secrets-only size buckets", () => {
    const section = variablesSection();
    for (const field of [
      "r.name",
      "r.kind",
      "r.scope",
      "r.scopeId",
      "r.sizeBucket",
      "r.description",
      "r.updatedBy",
      "r.updatedAt",
      "r.lastInjectedAt",
    ]) {
      expect(section, field).toContain(field);
    }
    expect(section).toContain("const secret = r.kind === \"secret\";");
    expect(section).toContain("secret ? esc(r.sizeBucket ?? \"—\")");
    expect(section).toContain("esc(r.scopeId ?? \"\")");
  });

  test("never renders a variable value, ciphertext, or exact size bytes", () => {
    const section = variablesSection();
    for (const forbidden of [
      "value_bytes",
      "valueBytes",
      "ciphertext",
      "wrapped_dek",
      "wrap_nonce",
      "nonce",
      "r.value",
      "row.value",
      "item.value",
      "variables[].value",
      "<th scope=\"col\">Value</th>",
    ]) {
      expect(section, forbidden).not.toContain(forbidden);
    }
    // Only form-control reads (`el.value`) appear in the section.
    for (const m of section.matchAll(/\.value\b/g)) {
      const before = section.slice(Math.max(0, m.index - 4), m.index);
      expect(before, section.slice(m.index - 20, m.index + 10)).toContain("el");
    }
  });

  test("search/filter controls cover name, kind, scope and tenant with labels", () => {
    const section = variablesSection();
    for (const id of ["vQ", "vKind", "vScope", "vTenant"]) {
      expect(section, id).toContain(`id="${id}"`);
      expect(section, id).toContain(`<label class="hint" for="${id}">`);
    }
    expect(section).toContain('bindFilter("vQ", "q")');
    expect(section).toContain('bindFilter("vKind", "kind", "change")');
    expect(section).toContain('bindFilter("vScope", "scope", "change")');
    expect(section).toContain('bindFilter("vTenant", "tenant")');
    expect(section).toContain("filteredVariableRows(allRows)");
    expect(section).toContain("No variables match these filters");
  });
});

describe("Variables status summary (metadata only, accessible)", () => {
  test("renders sealed counts by KEK version, scrub-sealed teams, exposed versions and install mismatch", () => {
    const section = variablesSection();
    for (const marker of [
      "sealed.missing_version",
      "sealed.auth_failed",
      "missing_version",
      "auth_failed",
      "scrubSealedTeams",
      "processExposedVersions",
      "installMismatch",
      "t.tenantId",
      "t.tenant_id",
      "t.runtime",
      "t.sealedAt",
      "t.sealed_at",
      "Sealed rows by KEK version",
      "Scrub-sealed teams",
      "Process-exposed KEK versions",
    ]) {
      expect(section, marker).toContain(marker);
    }
    expect(section).toContain('aria-label="Sealed rows by KEK version"');
    expect(section).toContain('aria-label="Scrub-sealed teams"');
    for (const col of ["KEK version", "missing_version", "auth_failed", "Tenant", "Runtime", "Sealed at"]) {
      const html = col === "KEK version" ? `>${col}</th>` : col === "missing_version" || col === "auth_failed"
        ? `class="num">${col}</th>`
        : `>${col}</th>`;
      expect(section, col).toContain(html);
    }
    expect(section).toContain('<th scope="col">');
  });

  test("has accessible headings, live status regions and error handling", () => {
    const section = variablesSection();
    expect(section).toContain('<h2 id="varsTitle"');
    expect(section).toContain("<h3");
    expect(section).toContain('id="vLive" class="hint" role="status" aria-live="polite"');
    expect(section).toContain('id="vStatusLive" role="status" aria-live="polite"');
    expect(section).toContain('role="alert"');
    expect(section).toContain("errorText(listRes.res, listRes.data)");
    expect(section).toContain("errorText(res, status)");
    expect(section).toContain("No sealed rows");
    expect(section).toContain("No scrub-sealed teams");
  });
});
