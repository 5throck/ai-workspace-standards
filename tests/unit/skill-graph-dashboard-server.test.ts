import { test, expect, describe, afterAll } from "bun:test";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RefreshRateLimiter, REFRESH_MIN_INTERVAL_MS } from "../../scripts/lib/skill-graph-dashboard-refresh-limit.ts";
import { localDateISO } from "../../scripts/lib/local-date.ts";

// ── Fixture workspace + real server subprocess ───────────────────────────────

const fixtureRoot = mkdtempSync(join(tmpdir(), "sgd-server-root-"));
const projectsDir = mkdtempSync(join(tmpdir(), "sgd-server-proj-"));
const PORT = 18971;
const BASE = `http://127.0.0.1:${PORT}`;
const SNAPSHOT_DATE = localDateISO();

function graphJson(nodes: Array<Record<string, unknown>>, edges: Array<Record<string, unknown>>) {
  return JSON.stringify({ version: 2, graph_profile: "deg/v2", nodes, edges });
}

mkdirSync(join(fixtureRoot, "docs"), { recursive: true });
mkdirSync(join(fixtureRoot, "memory", "skill-graph-metrics"), { recursive: true });
mkdirSync(join(fixtureRoot, "templates", "co-design"), { recursive: true });
mkdirSync(join(projectsDir, "co-design", "docs"), { recursive: true });
writeFileSync(
  join(fixtureRoot, "docs", "skill-graph.json"),
  graphJson(
    [
      { id: "adr:0001", type: "adr", layer: "L0" },
      { id: "skill:root/accessibility-audit", type: "skill", layer: "L0", name: "accessibility-audit", scope: "root", capability: "accessibility-audit", content_hash: "aaaa1111bbbb2222", version: "1.1.2", mirrors: ["skills/accessibility-audit/SKILL.md"] },
      { id: "skill:co-design/design-review", type: "skill", layer: "variant:co-design", name: "design-review", scope: "co-design", capability: "design-review", content_hash: "cccc3333dddd4444", version: "1.0.0" },
      { id: "agent:co-design/design-lead", type: "agent", layer: "variant:co-design", name: "design-lead", scope: "co-design", capability: "design-lead", content_hash: "eeee5555ffff6666", version: "1.1.1" },
    ],
    [
      { type: "references", from: "adr:0001", to: "skill:root/accessibility-audit", source: "prose" },
      { type: "composes_with", from: "skill:root/accessibility-audit", to: "skill:co-design/design-review", source: "prose" },
      { type: "used_by", from: "skill:co-design/design-review", to: "agent:co-design/design-lead", source: "required_skills" },
    ],
  ),
);
writeFileSync(
  join(fixtureRoot, "docs", "workspace-schema.json"),
  JSON.stringify({
    hub_topology: {
      hubs: [{ name: "co-design", domain: "co-design", capabilities: ["documentation"] }],
      entries: [{ asset: "accessibility-audit", domain: "co-design", category: "hub-doctrine", canonical_path: "skills/accessibility-audit/SKILL.md", version: "1.1.0", consumers: [{ variant: "co-design", minimum_version: "1.1.0" }] }],
    },
  }),
);
writeFileSync(
  join(fixtureRoot, "templates", "co-design", "variant.json"),
  JSON.stringify({ name: "co-design", version: "1.1.0", hub: { role: "provider", consumes: [] } }),
);
writeFileSync(
  join(fixtureRoot, "memory", "skill-graph-metrics", `snapshot-${SNAPSHOT_DATE}.json`),
  JSON.stringify({ date: SNAPSHOT_DATE, projects: { "co-design": { nodes: 3, edges: 2, skills: 1 } }, convergence: { converged: ["x"] }, fanIn2: { threshold: 2, capabilities: [] } }),
);
writeFileSync(
  join(projectsDir, "co-design", "docs", "skill-graph.json"),
  graphJson(
    [
      { id: "skill:co-design/accessibility-audit", type: "skill", layer: "variant:co-design", name: "accessibility-audit", scope: "co-design", capability: "accessibility-audit", content_hash: "aaaa1111bbbb2222", version: "1.1.2" },
    ],
    [],
  ),
);

const proc = Bun.spawn({
  cmd: ["bun", join(import.meta.dir, "..", "..", "scripts", "skill-graph-dashboard-server.ts"), "--port", String(PORT), "--root", fixtureRoot, "--projects-dir", projectsDir, "--refresh-min-interval-ms", "0"],
  stdout: "pipe",
  stderr: "pipe",
});

async function waitForReady(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {}
    await Bun.sleep(100);
  }
  throw new Error("server did not become ready");
}
await waitForReady();

// ── Startup exit codes ───────────────────────────────────────────────────────

describe("startup exit codes", () => {
  test("non-loopback bind without --allow-non-local exits 2", async () => {
    const p = Bun.spawn({
      cmd: ["bun", join(import.meta.dir, "..", "..", "scripts", "skill-graph-dashboard-server.ts"), "--host", "0.0.0.0", "--root", fixtureRoot],
      stdout: "pipe",
      stderr: "pipe",
    });
    const stderr = await new Response(p.stderr).text();
    expect(await p.exited).toBe(2);
    expect(stderr).toContain("refusing to bind non-loopback host");
  });
});

afterAll(async () => {
  proc.kill();
  try { await proc.exited; } catch {}
  rmSync(fixtureRoot, { recursive: true, force: true });
  rmSync(projectsDir, { recursive: true, force: true });
});

// ── Security contract ────────────────────────────────────────────────────────

describe("HTTP security contract", () => {
  test("path traversal in /api/source never reads outside the configured root", async () => {
    for (const p of ["../../etc/passwd", "/etc/passwd", "docs/../../etc/passwd", "..%2f..%2fetc/passwd", "docs/skill-graph.json%00x"]) {
      const r = await fetch(`${BASE}/api/source?path=${encodeURIComponent(p)}`);
      expect(r.status).toBe(404);
      const body = await r.json();
      expect(body.error.code).toBeDefined();
      expect(body.error.message).toBeDefined();
    }
    const ok = await fetch(`${BASE}/api/source?path=${encodeURIComponent("docs/skill-graph.json")}`);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain("accessibility-audit");
  });

  test.skipIf(process.platform === "win32")("source endpoint refuses a symlink whose allowed name targets a disallowed extension", async () => {
    writeFileSync(join(fixtureRoot, "docs", "private-target.ts"), "export const value = 'not-source-evidence';\n");
    const link = join(fixtureRoot, "docs", "leak.md");
    symlinkSync("private-target.ts", link);
    try {
      const r = await fetch(`${BASE}/api/source?path=${encodeURIComponent("docs/leak.md")}`);
      expect(r.status).toBe(404);
      const body = await r.json();
      expect(body.error.code).toBe("not_found");
    } finally {
      unlinkSync(link);
    }
  });

  test("unbounded limits return 400 with the uniform error shape", async () => {
    for (const url of [
      "/api/search?perPage=500",
      "/api/search?perPage=0",
      "/api/search?page=-3",
      `/api/search?q=${"x".repeat(201)}`,
      "/api/neighborhood?id=adr:0001&depth=9",
      "/api/neighborhood?id=adr:0001&maxEdges=9999",
      "/api/neighborhood?id=adr:0001&direction=sideways",
      "/api/compare?perPage=1000",
      "/api/compare?type=virus",
      `/api/changes?from=nope&to=${SNAPSHOT_DATE}`,
      `/api/changes?level=dots&from=${SNAPSHOT_DATE}&to=${SNAPSHOT_DATE}`,
      "/api/analytics/centrality?damping=42",
      "/api/analytics/centrality?direction=up",
      "/api/project?key=" + "x".repeat(201),
    ]) {
      const r = await fetch(`${BASE}${url}`);
      expect(r.status).toBe(400);
      const body = await r.json();
      expect(body.error.code).toBe("bad_request");
    }
  });

  test("unavailable resources use the uniform 404 shape (no information leak)", async () => {
    for (const url of ["/api/node?id=skill:root/ghost", "/api/neighborhood?id=ghost", "/api/project?key=ghost", "/api/xyz", "/api/changes?from=2020-01-01&to=2020-01-02"]) {
      const r = await fetch(`${BASE}${url}`);
      expect(r.status).toBe(404);
      const body = await r.json();
      expect(body.error.code).toBe("not_found");
    }
  });

  test("no CORS headers are emitted and APIs are no-store", async () => {
    const r = await fetch(`${BASE}/api/snapshots`);
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-snapshot-id")).toMatch(/^sg-/);
    expect(r.headers.get("content-type")).toContain("application/json");
  });

  test("security headers are present on HTML, JS, JSON, and error responses", async () => {
    const check = (r: Response, kind: string) => {
      expect(r.headers.get("x-content-type-options"), kind).toBe("nosniff");
      expect(r.headers.get("x-frame-options"), kind).toBe("DENY");
      const csp = r.headers.get("content-security-policy") ?? "";
      expect(csp, kind).toContain("default-src 'self'");
      expect(csp, kind).not.toContain("unsafe-inline");
      expect(csp, kind).not.toContain("unsafe-eval");
    };
    const html = await fetch(`${BASE}/`);
    expect(html.status).toBe(200);
    check(html, "html");
    expect(await html.text()).not.toMatch(/\sstyle=/);
    const js = await fetch(`${BASE}/app.js`);
    expect(js.status).toBe(200);
    check(js, "js");
    const css = await fetch(`${BASE}/app.css`);
    expect(css.status).toBe(200);
    check(css, "css");
    const json = await fetch(`${BASE}/api/snapshots`);
    expect(json.status).toBe(200);
    check(json, "json");
    const err404 = await fetch(`${BASE}/api/xyz`);
    expect(err404.status).toBe(404);
    check(err404, "json-404");
    const err400 = await fetch(`${BASE}/api/search?perPage=500`);
    expect(err400.status).toBe(400);
    check(err400, "json-400");
    const source = await fetch(`${BASE}/api/source?path=${encodeURIComponent("docs/skill-graph.json")}`);
    expect(source.status).toBe(200);
    check(source, "source");
  });

  test("unknown POST route is 404 (no write surface)", async () => {
    const r = await fetch(`${BASE}/api/search`, { method: "POST" });
    expect(r.status).toBe(404);
  });
});

// ── API smoke ────────────────────────────────────────────────────────────────

describe("API smoke on the fixture workspace", () => {
  test("health + snapshots carry source coverage and freshness", async () => {
    const h = await (await fetch(`${BASE}/api/health`)).json();
    expect(h.ok).toBe(true);
    expect(h.binding.loopback).toBe(true);
    expect(h.projectsDirConfigured).toBe(true);
    const s = await (await fetch(`${BASE}/api/snapshots`)).json();
    expect(s.graph.nodeCount).toBe(4);
    expect(s.graph.edgeCount).toBe(3);
    expect(s.detailLevels.length).toBeGreaterThan(5);
    const pp = s.sourceCoverage.find((x: { key: string }) => x.key === "project-projections");
    expect(pp.status).toBe("fresh");
    expect(s.metrics.freshness.status).toBe("ok");
  });

  test("search / neighborhood / node / project endpoints", async () => {
    const search = await (await fetch(`${BASE}/api/search?q=design&perPage=2`)).json();
    expect(search.total).toBeGreaterThanOrEqual(2);
    expect(search.items[0].scope).toBeDefined();
    const nb = await (await fetch(`${BASE}/api/neighborhood?id=skill:root/accessibility-audit&depth=2`)).json();
    expect(nb.edgeCount).toBe(3); // references + composes_with + used_by at depth 2
    expect(nb.truncated).toBe(false);
    const d = await (await fetch(`${BASE}/api/node?id=skill:root/accessibility-audit`)).json();
    expect(d.capability).toBe("accessibility-audit");
    expect(d.evidence.length).toBeGreaterThan(0);
    const pg = await (await fetch(`${BASE}/api/project?key=co-design`)).json();
    expect(pg.nodeCount).toBe(2); // design-review + design-lead in the core graph's co-design layer
    expect(pg.status).toBe("loaded");
  });

  test("compare exposes declared/observed evidence and projection status", async () => {
    const c = await (await fetch(`${BASE}/api/compare?projects=co-design&capability=accessibility-audit`)).json();
    expect(c.projects).toEqual(["co-design"]);
    const cell = c.rows.items[0].cells[0];
    expect(cell.status).toBe("present");
    expect(cell.declaredMinimumVersion).toBe("1.1.0");
    expect(cell.comparison).toBe("satisfies");
  });

  test("topology carries the fixture relations with evidence", async () => {
    const t = await (await fetch(`${BASE}/api/topology`)).json();
    const dc = t.relations.find((r: { type: string }) => r.type === "declared_consumer");
    expect(dc.from).toBe("project:co-design");
    expect(dc.minimumVersion).toBe("1.1.0");
    const oi = t.relations.find((r: { type: string }) => r.type === "observed_installation");
    expect(oi.to).toBe("skill:co-design/accessibility-audit");
    const dr = t.relations.filter((r: { type: string }) => r.type === "delegation_route");
    expect(dr.length).toBe(1);
    expect(dr[0].status).toBe("unavailable");
  });

  test("changes: missing rows 404 uniformly; valid aggregate works", async () => {
    const bad = await fetch(`${BASE}/api/changes?from=2026-11-01&to=2026-11-02`);
    expect(bad.status).toBe(404);
    const good = await (await fetch(`${BASE}/api/changes?from=${SNAPSHOT_DATE}&to=${SNAPSHOT_DATE}`)).json();
    expect(good.detailAvailable).toBe(true);
    expect(Object.keys(good.aggregate.projectsDelta)).toEqual(["co-design"]);
    // no backfill rows in fixture → uniform 404 with an explicit reason (design contract)
    const nodesRes = await fetch(`${BASE}/api/changes?from=${SNAPSHOT_DATE}&to=${SNAPSHOT_DATE}&level=nodes`);
    expect(nodesRes.status).toBe(404);
    const nodes = await nodesRes.json();
    expect(nodes.error.code).toBe("not_found");
    expect(nodes.error.message).toContain("root-backfill");
  });

  test("refresh keeps the last good snapshot when the core graph breaks", async () => {
    const before = await (await fetch(`${BASE}/api/health`)).json();
    // corrupt the fixture graph
    writeFileSync(join(fixtureRoot, "docs", "skill-graph.json"), "{broken");
    const r = await fetch(`${BASE}/api/refresh`, { method: "POST" });
    const body = await r.json();
    expect(body.keptPrevious).toBe(true);
    expect(body.failure.source).toBe("root-graph");
    const after = await (await fetch(`${BASE}/api/health`)).json();
    expect(after.snapshot.id).toBe(before.snapshot.id);
    expect(after.lastFailure.source).toBe("root-graph");
    // data endpoints still serve the retained snapshot
    const s = await (await fetch(`${BASE}/api/snapshots`)).json();
    expect(s.snapshot.id).toBe(before.snapshot.id);
    // restore and rebuild
    writeFileSync(
      join(fixtureRoot, "docs", "skill-graph.json"),
      graphJson(
        [
          { id: "adr:0001", type: "adr", layer: "L0" },
          { id: "skill:root/accessibility-audit", type: "skill", layer: "L0", name: "accessibility-audit", scope: "root", capability: "accessibility-audit", content_hash: "aaaa1111bbbb2222", version: "1.1.2", mirrors: ["skills/accessibility-audit/SKILL.md"] },
          { id: "skill:co-design/design-review", type: "skill", layer: "variant:co-design", name: "design-review", scope: "co-design", capability: "design-review", content_hash: "cccc3333dddd4444", version: "1.0.0" },
          { id: "agent:co-design/design-lead", type: "agent", layer: "variant:co-design", name: "design-lead", scope: "co-design", capability: "design-lead", content_hash: "eeee5555ffff6666", version: "1.1.1" },
        ],
        [
          { type: "references", from: "adr:0001", to: "skill:root/accessibility-audit", source: "prose" },
          { type: "composes_with", from: "skill:root/accessibility-audit", to: "skill:co-design/design-review", source: "prose" },
          { type: "used_by", from: "skill:co-design/design-review", to: "agent:co-design/design-lead", source: "required_skills" },
        ],
      ),
    );
    const r2 = await (await fetch(`${BASE}/api/refresh`, { method: "POST" })).json();
    expect(r2.keptPrevious).toBe(false);
    expect(r2.failure).toBeNull();
  });

  test("static UI is served from the server's UI directory", async () => {
    const html = await (await fetch(`${BASE}/`)).text();
    expect(html).toContain("Skill Graph Dashboard");
    const js = await (await fetch(`${BASE}/app.js`)).text();
    expect(js).toContain("snapshot-pinned");
    const css = await (await fetch(`${BASE}/app.css`)).text();
    expect(css).toContain("prefers-reduced-motion");
  });
});

// ── QA release blocker 1 (server surface): allowed roots only ────────────────

describe("source read roots (QA blocker 1)", () => {
  test("symlink escaping the root is rejected", async () => {
    const { symlinkSync } = await import("node:fs");
    symlinkSync("/etc/passwd", join(fixtureRoot, "escape-link"));
    const r = await fetch(`${BASE}/api/source?path=${encodeURIComponent("escape-link")}`);
    expect(r.status).toBe(404);
    expect((await r.json()).error.code).toBe("not_found");
  });
  test("internal symlink stays readable", async () => {
    const { symlinkSync } = await import("node:fs");
    symlinkSync(join(fixtureRoot, "docs", "skill-graph.json"), join(fixtureRoot, "internal-link"));
    const r = await fetch(`${BASE}/api/source?path=${encodeURIComponent("internal-link")}`);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("accessibility-audit");
  });
  test("paths under the configured projects dir are readable; outside is not", async () => {
    const ok = await fetch(`${BASE}/api/source?path=${encodeURIComponent("co-design/docs/skill-graph.json")}`);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain("accessibility-audit");
    const outside = await fetch(`${BASE}/api/source?path=${encodeURIComponent(join(projectsDir, "..", "secret.txt"))}`);
    expect(outside.status).toBe(404);
  });
});

// ── QA release blocker 2: snapshot pinning ───────────────────────────────────

describe("snapshot pinning (QA blocker 2)", () => {
  async function currentId(): Promise<string> {
    return (await (await fetch(`${BASE}/api/health`)).json()).snapshot.id as string;
  }
  test("pinned to an unknown snapshot id → typed 404", async () => {
    const r = await fetch(`${BASE}/api/search?q=design&snapshot=sg-doesnotexist0000`);
    expect(r.status).toBe(404);
    const body = await r.json();
    expect(body.error.code).toBe("snapshot_not_found");
    expect(body.error.message).toContain("sg-doesnotexist0000");
  });
  test("pinned to a superseded snapshot id → typed 410 stale; unpinned serves current", async () => {
    const idA = await currentId();
    // advance the snapshot: change a source revision
    const schemaPath = join(fixtureRoot, "docs", "workspace-schema.json");
    const original = readFileSync(schemaPath, "utf-8");
    writeFileSync(schemaPath, original.replace('"documentation"', '"documentation","probe-x"'));
    await (await fetch(`${BASE}/api/refresh`, { method: "POST" })).json();
    const idB = await currentId();
    expect(idB).not.toBe(idA);
    // pinned to the superseded id: typed error, no data from the stale snapshot
    const stale = await fetch(`${BASE}/api/search?q=design&snapshot=${idA}`);
    expect(stale.status).toBe(410);
    const staleBody = await stale.json();
    expect(staleBody.error.code).toBe("snapshot_stale");
    expect(staleBody.error.message).toContain(idB);
    // pinned to the current id: served
    const pinned = await fetch(`${BASE}/api/snapshots?snapshot=${idB}`);
    expect(pinned.status).toBe(200);
    expect(pinned.headers.get("x-snapshot-id")).toBe(idB);
    // unpinned: current
    expect((await pinned.json()).snapshot.id).toBe(idB);
    // discovery lists both ids with the current one marked
    const disco = await (await fetch(`${BASE}/api/snapshots`)).json();
    const ids = disco.availableSnapshots.map((s: { id: string }) => s.id);
    expect(ids).toContain(idA);
    expect(ids).toContain(idB);
    expect(disco.currentSnapshotId).toBe(idB);
    // restore content → content-derived id returns to A and the pin serves again
    writeFileSync(schemaPath, original);
    const r2 = await (await fetch(`${BASE}/api/refresh`, { method: "POST" })).json();
    expect(r2.snapshotId).toBe(idA);
    expect((await fetch(`${BASE}/api/search?q=design&snapshot=${idA}`)).status).toBe(200);
  });
});

// ── QA round 2 (e): /api/source deny list + extension allowlist ──────────────

describe("source read filtering (QA round 2 e)", () => {
  test("dotfiles, git internals and non-allowlisted extensions are refused", async () => {
    const { writeFileSync: w } = await import("node:fs");
    mkdirSync(join(fixtureRoot, ".git"), { recursive: true });
    mkdirSync(join(fixtureRoot, ".trail"), { recursive: true });
    writeFileSync(join(fixtureRoot, ".env"), "SECRET=1");
    writeFileSync(join(fixtureRoot, ".git", "config"), "[core]");
    writeFileSync(join(fixtureRoot, ".trail", "hook.cjs"), "x");
    writeFileSync(join(fixtureRoot, "private.txt"), "t"); // allowlisted ext but fine to read? private.txt is allowed by design (txt evidence)
    for (const p of [".env", ".git/config", ".trail/hook.cjs", "scripts/skill-graph-dashboard-server.ts", ".env.json"]) {
      const r = await fetch(`${BASE}/api/source?path=${encodeURIComponent(p)}`);
      expect(r.status).toBe(404);
    }
  });
  test("evidence-relevant extensions stay readable", async () => {
    for (const [p, needle] of [
      ["docs/skill-graph.json", "accessibility-audit"],
      ["templates/co-design/variant.json", "co-design"],
    ] as Array<[string, string]>) {
      const r = await fetch(`${BASE}/api/source?path=${encodeURIComponent(p)}`);
      expect(r.status).toBe(200);
      expect(await r.text()).toContain(needle);
    }
  });
});

// ── QA round 2 (f): Host / Origin validation ─────────────────────────────────

describe("host and origin validation (QA round 2 f)", () => {
  function rawRequest(path: string, headers: Record<string, string>, method = "GET"): Promise<{ status: number; body: string }> {
    const http = require("node:http") as typeof import("node:http");
    return new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port: PORT, path, method, headers, timeout: 3000 }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      });
      req.on("error", reject);
      req.end();
    });
  }
  test("DNS-rebinding Host header is rejected; loopback spellings are accepted", async () => {
    const evil = await rawRequest("/api/health", { host: "evil.example.com" });
    expect(evil.status).toBe(403);
    expect(JSON.parse(evil.body).error.code).toBe("bad_host");
    const intranet = await rawRequest("/api/health", { host: "internal.corp:18971" });
    expect(intranet.status).toBe(403);
    const ok = await rawRequest("/api/health", { host: `127.0.0.1:${PORT}` });
    expect(ok.status).toBe(200);
    const localhost = await rawRequest("/api/health", { host: `localhost:${PORT}` });
    expect(localhost.status).toBe(200);
  });
  test("cross-origin POST /api/refresh is rejected; same-origin and non-browser POST are allowed", async () => {
    const cross = await rawRequest("/api/refresh", { host: `127.0.0.1:${PORT}`, origin: "https://evil.example.com", "content-length": "0" }, "POST");
    expect(cross.status).toBe(403);
    expect(JSON.parse(cross.body).error.code).toBe("cross_origin_denied");
    const same = await rawRequest("/api/refresh", { host: `127.0.0.1:${PORT}`, origin: `http://127.0.0.1:${PORT}`, "content-length": "0" }, "POST");
    expect(same.status).toBe(200);
    const noOrigin = await rawRequest("/api/refresh", { host: `127.0.0.1:${PORT}`, "content-length": "0" }, "POST");
    expect(noOrigin.status).toBe(200);
  });
});

// ── QA round 2 (g1): eviction past the registry cap is snapshot_stale ────────

describe("registry eviction (QA round 2 g1)", () => {
  test("pinned request for an evicted id returns snapshot_stale, unknown id returns snapshot_not_found", async () => {
    const schemaPath = join(fixtureRoot, "docs", "workspace-schema.json");
    const original = readFileSync(schemaPath, "utf-8");
    const ids: string[] = [];
    let content = original;
    for (let i = 0; i < 6; i++) {
      content = content.replace(/"documentation"(,\s*"probe-[a-z0-9-]*")?/, `"documentation","probe-${i}"`);
      writeFileSync(schemaPath, content);
      const r = await (await fetch(`${BASE}/api/refresh`, { method: "POST" })).json();
      if (r.snapshotId) ids.push(r.snapshotId);
    }
    expect(ids.length).toBe(6);
    expect(new Set(ids).size).toBe(6);
    const first = ids[0]!;
    const stale = await fetch(`${BASE}/api/search?q=design&snapshot=${first}`);
    expect(stale.status).toBe(410);
    expect((await stale.json()).error.code).toBe("snapshot_stale");
    // the latest id still serves
    const last = ids[ids.length - 1]!;
    expect((await fetch(`${BASE}/api/search?snapshot=${last}`)).status).toBe(200);
    // restore
    writeFileSync(schemaPath, original);
    await fetch(`${BASE}/api/refresh`, { method: "POST" });
  });
});

// ── QA round 3 (1): platform mirror evidence paths must be readable ──────────

describe("platform mirror evidence paths (QA round 3 item 1)", () => {
  test("SKILL.md under platform mirror dot dirs is readable", async () => {
    const { writeFileSync: w, mkdirSync: md } = await import("node:fs");
    md(join(fixtureRoot, ".claude", "skills", "accessibility-audit"), { recursive: true });
    w(join(fixtureRoot, ".claude", "skills", "accessibility-audit", "SKILL.md"), "# accessibility-audit\n");
    const r = await fetch(`${BASE}/api/source?path=${encodeURIComponent(".claude/skills/accessibility-audit/SKILL.md")}`);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("accessibility-audit");
  });
  test("agent .md under platform mirror dot dirs is readable", async () => {
    const { writeFileSync: w, mkdirSync: md } = await import("node:fs");
    md(join(fixtureRoot, ".gemini", "agents"), { recursive: true });
    w(join(fixtureRoot, ".gemini", "agents", "design-lead.md"), "# design-lead\n");
    const r = await fetch(`${BASE}/api/source?path=${encodeURIComponent(".gemini/agents/design-lead.md")}`);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("design-lead");
  });
  test("non-evidence content inside mirror dirs is still denied", async () => {
    const { writeFileSync: w, mkdirSync: md } = await import("node:fs");
    md(join(fixtureRoot, ".codex", "skills", "x"), { recursive: true });
    w(join(fixtureRoot, ".codex", "skills", "x", "notes.txt"), "not evidence");
    const r = await fetch(`${BASE}/api/source?path=${encodeURIComponent(".codex/skills/x/notes.txt")}`);
    expect(r.status).toBe(404);
  });
  test("non-mirror dot dirs stay denied (.env, .git, .trail)", async () => {
    for (const p of [".env", ".git/config", ".trail/hook.cjs", ".claude/settings.json"]) {
      expect((await fetch(`${BASE}/api/source?path=${encodeURIComponent(p)}`)).status).toBe(404);
    }
  });
  test("traversal through an allowed dot dir is denied", async () => {
    expect((await fetch(`${BASE}/api/source?path=${encodeURIComponent(".claude/skills/x/../../.env")}`)).status).toBe(404);
    expect((await fetch(`${BASE}/api/source?path=${encodeURIComponent(".claude/skills/x/../../../etc/passwd")}`)).status).toBe(404);
  });
});

// ── QA round 3 (3): credential-named files denied regardless of extension ────

describe("credential name deny (QA round 3 item 3)", () => {
  test("credential/token/secret/password/private-key style names are refused", async () => {
    const { writeFileSync: w } = await import("node:fs");
    w(join(fixtureRoot, "docs", "cred.json"), "{}");
    w(join(fixtureRoot, "docs", "API_KEY.json"), "{}");
    w(join(fixtureRoot, "docs", "secret-token.txt"), "t");
    w(join(fixtureRoot, "docs", "deploy-password.md"), "t");
    w(join(fixtureRoot, "docs", "private-key.pem"), "t");
    for (const p of ["docs/cred.json", "docs/API_KEY.json", "docs/secret-token.txt", "docs/deploy-password.md", "docs/private-key.pem"]) {
      const r = await fetch(`${BASE}/api/source?path=${encodeURIComponent(p)}`);
      expect(r.status).toBe(404);
    }
  });
  test("benign evidence files are unaffected", async () => {
    expect((await fetch(`${BASE}/api/source?path=${encodeURIComponent("docs/skill-graph.json")}`)).status).toBe(200);
    expect((await fetch(`${BASE}/api/source?path=${encodeURIComponent("templates/co-design/variant.json")}`)).status).toBe(200);
  });
});

// ── QA round 3 (5c): benign ./ normalization allowed; traversal stays denied ─

describe("dot-segment normalization (QA round 3 item 5)", () => {
  test("docs/./skill-graph.json is served", async () => {
    const r = await fetch(`${BASE}/api/source?path=${encodeURIComponent("docs/./skill-graph.json")}`);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("accessibility-audit");
  });
  test(".. segments in the raw path stay denied", async () => {
    expect((await fetch(`${BASE}/api/source?path=${encodeURIComponent("docs/../docs/skill-graph.json")}`)).status).toBe(404);
  });
});

// ── QA round 4 (4): credential deny must not block documentation names ───────

describe("credential deny false positives (QA round 4 item 4)", () => {
  test("design-token / token-usage / tokens.json documentation names are readable", async () => {
    const { writeFileSync: w, mkdirSync: md } = await import("node:fs");
    md(join(fixtureRoot, "templates", "co-design"), { recursive: true });
    w(join(fixtureRoot, "templates", "co-design", "tokens.json"), "{}");
    md(join(fixtureRoot, "docs"), { recursive: true });
    w(join(fixtureRoot, "docs", "design-token-adoption.md"), "# design token adoption");
    w(join(fixtureRoot, "docs", "token-usage-lint.md"), "# token usage lint");
    md(join(fixtureRoot, "templates", "common", "docs"), { recursive: true });
    w(join(fixtureRoot, "templates", "common", "docs", "design-tokens.template.css"), ":root{}");
    for (const p of ["templates/co-design/tokens.json", "docs/design-token-adoption.md", "docs/token-usage-lint.md", "templates/common/docs/design-tokens.template.css"]) {
      const r = await fetch(`${BASE}/api/source?path=${encodeURIComponent(p)}`);
      expect(r.status).toBe(200);
    }
  });
  test("true credential names stay denied (bare token stem, compounds, extensions)", async () => {
    const { writeFileSync: w } = await import("node:fs");
    w(join(fixtureRoot, "docs", "token.txt"), "t");
    w(join(fixtureRoot, "docs", "access-token.txt"), "t");
    w(join(fixtureRoot, "docs", "auth_token.json"), "{}");
    w(join(fixtureRoot, "docs", "session-token.md"), "t");
    for (const p of ["docs/cred.json", "docs/API_KEY.json", "docs/secret-token.txt", "docs/deploy-password.md", "docs/private-key.pem", "docs/token.txt", "docs/access-token.txt", "docs/auth_token.json", "docs/session-token.md", ".env", ".git/config", ".trail/hook.cjs", ".claude/settings.json", ".codex/skills/x/notes.txt"]) {
      expect((await fetch(`${BASE}/api/source?path=${encodeURIComponent(p)}`)).status).toBe(404);
    }
  });
});

// ── QA round 5 (5): id_* whole names + credential-like directory components ──

describe("credential rule: id_* names and directory components (QA round 5 item 5)", () => {
  test("id_rsa/id_dsa/id_ecdsa/id_ed25519 are denied for any extension except .pub", async () => {
    const { writeFileSync: w } = await import("node:fs");
    w(join(fixtureRoot, "docs", "id_rsa"), "KEY");
    w(join(fixtureRoot, "docs", "id_rsa.txt"), "KEY");
    w(join(fixtureRoot, "docs", "id_rsa.json"), "{}");
    w(join(fixtureRoot, "docs", "id_ed25519.md"), "KEY");
    w(join(fixtureRoot, "docs", "id_ecdsa.txt"), "KEY");
    w(join(fixtureRoot, "docs", "id_rsa.pub"), "ssh-rsa AAAA public");
    for (const p of ["docs/id_rsa", "docs/id_rsa.txt", "docs/id_rsa.json", "docs/id_ed25519.md", "docs/id_ecdsa.txt"]) {
      expect((await fetch(`${BASE}/api/source?path=${encodeURIComponent(p)}`)).status).toBe(404);
    }
    // .pub is public — the credential rule excludes it; .pub is an allowed extension
    const pub = await fetch(`${BASE}/api/source?path=${encodeURIComponent("docs/id_rsa.pub")}`);
    expect(pub.status).toBe(200);
  });
  test("credential-like directory components are denied", async () => {
    const { writeFileSync: w, mkdirSync: md } = await import("node:fs");
    md(join(fixtureRoot, "secrets"), { recursive: true });
    w(join(fixtureRoot, "secrets", "notes.md"), "x");
    md(join(fixtureRoot, "credentials"), { recursive: true });
    w(join(fixtureRoot, "credentials", "data.json"), "{}");
    md(join(fixtureRoot, "private", "keys"), { recursive: true });
    w(join(fixtureRoot, "private", "keys", "a.md"), "x");
    md(join(fixtureRoot, ".ssh"), { recursive: true });
    w(join(fixtureRoot, ".ssh", "config"), "x");
    for (const p of ["secrets/notes.md", "credentials/data.json", "private/keys/a.md", ".ssh/config"]) {
      expect((await fetch(`${BASE}/api/source?path=${encodeURIComponent(p)}`)).status).toBe(404);
    }
    // benign look-alike directory names stay readable
    md(join(fixtureRoot, "secrets-notes"), { recursive: true });
    w(join(fixtureRoot, "secrets-notes", "guide.md"), "# guide");
    expect((await fetch(`${BASE}/api/source?path=${encodeURIComponent("secrets-notes/guide.md")}`)).status).toBe(200);
  });
  test("the four allowed documentation names remain readable", async () => {
    for (const p of ["templates/co-design/tokens.json", "docs/design-token-adoption.md", "docs/token-usage-lint.md", "templates/common/docs/design-tokens.template.css"]) {
      expect((await fetch(`${BASE}/api/source?path=${encodeURIComponent(p)}`)).status).toBe(200);
    }
  });
});

// ── POST /api/refresh rate limit (server-side minimum interval) ──────────────

describe("refresh rate limit", () => {
  test("RefreshRateLimiter: injected clock enforces the interval and recovers", () => {
    expect(REFRESH_MIN_INTERVAL_MS).toBe(10_000);
    const limiter = new RefreshRateLimiter(10_000);
    expect(limiter.attempt(1_000)).toEqual({ allowed: true });
    expect(limiter.attempt(1_500)).toEqual({ allowed: false, retryAfterMs: 9_500 });
    expect(limiter.attempt(10_999)).toEqual({ allowed: false, retryAfterMs: 1 });
    expect(limiter.attempt(11_000)).toEqual({ allowed: true });
    expect(limiter.attempt(11_001)).toEqual({ allowed: false, retryAfterMs: 9_999 });
    // clock going backwards stays conservative (never allows early)
    expect(limiter.attempt(0)).toEqual({ allowed: false, retryAfterMs: 10_000 });
    // zero interval disables limiting (used by repeated-refresh fixtures)
    const disabled = new RefreshRateLimiter(0);
    expect(disabled.attempt(1)).toEqual({ allowed: true });
    expect(disabled.attempt(1)).toEqual({ allowed: true });
  });

  test("POST /api/refresh: first call succeeds, immediate second call returns typed 429, then recovers", async () => {
    const port = PORT + 1;
    const base = `http://127.0.0.1:${port}`;
    const intervalMs = 250;
    const limited = Bun.spawn({
      cmd: ["bun", join(import.meta.dir, "..", "..", "scripts", "skill-graph-dashboard-server.ts"), "--port", String(port), "--root", fixtureRoot, "--projects-dir", projectsDir, "--refresh-min-interval-ms", String(intervalMs)],
      stdout: "pipe",
      stderr: "pipe",
    });
    try {
      for (let i = 0; i < 60; i++) {
        try {
          const ready = await fetch(`${base}/api/health`);
          if (ready.ok) break;
        } catch {}
        await Bun.sleep(100);
      }
      const first = await fetch(`${base}/api/refresh`, { method: "POST" });
      expect(first.status).toBe(200);
      expect(first.headers.get("x-content-type-options")).toBe("nosniff");
      const firstBody = await first.json();
      expect(firstBody.snapshotId).toMatch(/^sg-/);
      expect(firstBody.note).toBeDefined();

      const second = await fetch(`${base}/api/refresh`, { method: "POST" });
      expect(second.status).toBe(429);
      expect(second.headers.get("content-type")).toContain("application/json");
      expect(second.headers.get("retry-after")).toMatch(/^\d+$/);
      expect(second.headers.get("x-content-type-options")).toBe("nosniff");
      const secondBody = await second.json();
      expect(secondBody.error.code).toBe("refresh_rate_limited");
      expect(secondBody.error.message).toContain("too soon");

      await Bun.sleep(intervalMs + 60);
      const third = await fetch(`${base}/api/refresh`, { method: "POST" });
      expect(third.status).toBe(200);
    } finally {
      limited.kill();
      try { await limited.exited; } catch {}
    }
  });
});
