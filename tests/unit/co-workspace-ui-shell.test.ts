/**
 * Atlas shell pure modules (2026-12-19 co-workspace UI design Stage 1): the shared request
 * client, view scopes (the "delayed response from Team A cannot paint Team B" exit check),
 * the single-poller manager, preferences namespacing + private-state clearing, the safe
 * download helper, and the compact 2D topology layout. All modules are DOM-free by design;
 * fetch/timers/storage are injected.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gatewayHeaders, apiFetch, parseJsonSafe, RequestError } from "../../services/co-workspace/web/app/request.js";
import { createViewScope, createPollManager, createAbortRegistry } from "../../services/co-workspace/web/app/scope.js";
import { getPref, setPref, clearPrivate, initialTheme, applyTheme } from "../../services/co-workspace/web/app/prefs.js";
import { downloadAsFile } from "../../services/co-workspace/web/app/downloads.js";
import { layoutTopology, edgePath } from "../../services/co-workspace/web/app/topology-layout.js";
import {
  chipModel,
  teamChipModel,
  lifecycleChipModel,
  teamsModel,
  exploreAlerts,
  assetEvidenceRows,
  assetChipModel,
  EXPLORE_TOGGLE_LABELS,
  EVIDENCE_DOWNLOAD_LABEL,
  ASSET_DIRECTION_SUFFIX,
} from "../../services/co-workspace/web/app/views.js";

// ── request client ───────────────────────────────────────────────────────────

describe("request.js — shared request client", () => {
  test("gatewayHeaders carries the CSRF marker and merges extras", () => {
    expect(gatewayHeaders()["x-requested-with"]).toBe("co-workspace");
    expect(gatewayHeaders({ "content-type": "application/json" })).toEqual({
      "x-requested-with": "co-workspace",
      "content-type": "application/json",
    });
    // An explicit extra cannot silently drop the CSRF marker.
    expect(gatewayHeaders({ "x-requested-with": "spoofed" })["x-requested-with"]).toBe("spoofed");
  });

  test("parseJsonSafe never throws on non-JSON bodies (a 302 HTML page, empty body)", () => {
    expect(parseJsonSafe("<html>login</html>")).toEqual({});
    expect(parseJsonSafe("")).toEqual({});
    expect(parseJsonSafe('{"ok":true}')).toEqual({ ok: true });
    expect(parseJsonSafe(null as unknown as string)).toEqual({});
  });

  test("apiFetch parses ok responses and stringifies object bodies", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const data = await apiFetch("/x", {
      method: "POST",
      body: { a: 1 },
      fetchImpl: async (url: string, init: RequestInit) => {
        seen = { url, init };
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });
    expect(data).toEqual({ ok: true });
    expect(seen!.init.method).toBe("POST"); // explicit only — the gateway's route table is explicit, no implicit POST
    expect((seen!.init.headers as Record<string, string>)["x-requested-with"]).toBe("co-workspace");
    expect(seen!.init.body).toBe(JSON.stringify({ a: 1 }));
  });

  test("apiFetch maps 401 to an auth-expired RequestError the shell can act on once", async () => {
    const err = await apiFetch("/x", {
      fetchImpl: async () => new Response(JSON.stringify({ error: "sign-in required" }), { status: 401 }),
    }).catch((e) => e);
    expect(err).toBeInstanceOf(RequestError);
    expect(err.status).toBe(401);
    expect(err.authExpired).toBe(true);
  });

  test("apiFetch carries status, machine code, and the server message for other failures", async () => {
    const err = await apiFetch("/x", {
      fetchImpl: async () => new Response(JSON.stringify({ error: "tenant is archived", code: "tenant_archived" }), { status: 409 }),
    }).catch((e) => e);
    expect(err.status).toBe(409);
    expect(err.code).toBe("tenant_archived");
    expect(err.authExpired).toBe(false);
    expect(err.message).toBe("tenant is archived");
  });

  test("apiFetch converts a network failure to RequestError(0) but lets AbortError through", async () => {
    const abort = new DOMException("aborted", "AbortError");
    const net = await apiFetch("/x", { fetchImpl: async () => { throw new Error("boom"); } }).catch((e) => e);
    expect(net).toBeInstanceOf(RequestError);
    expect(net.status).toBe(0);
    const aborted = await apiFetch("/x", { fetchImpl: async () => { throw abort; } }).catch((e) => e);
    expect(aborted).toBe(abort); // not wrapped — the caller distinguishes user cancellation
  });
});

// ── view scopes ──────────────────────────────────────────────────────────────

describe("scope.js — view generations (Team A cannot paint Team B)", () => {
  test("a newer begin() makes an older generation stale for its own key", () => {
    const scope = createViewScope();
    const genA1 = scope.begin("explore:teamA");
    expect(scope.isCurrent("explore:teamA", genA1)).toBe(true);
    // A refetch of the SAME view invalidates the first generation.
    const genA2 = scope.begin("explore:teamA");
    expect(scope.isCurrent("explore:teamA", genA1)).toBe(false);
    expect(scope.isCurrent("explore:teamA", genA2)).toBe(true);
  });

  test("a different team's generation never invalidates another team's render", () => {
    const scope = createViewScope();
    const genA = scope.begin("explore:teamA");
    const genB = scope.begin("explore:teamB");
    expect(scope.isCurrent("explore:teamA", genA)).toBe(true);
    expect(scope.isCurrent("explore:teamB", genB)).toBe(true);
    // Team B's slow response may complete first; A's render must still be current.
    const genB2 = scope.begin("explore:teamB");
    expect(scope.isCurrent("explore:teamA", genA)).toBe(true);
    expect(scope.isCurrent("explore:teamB", genB)).toBe(false);
    expect(scope.isCurrent("explore:teamB", genB2)).toBe(true);
  });

  test("invalidateAll clears every scope (sign-out, entitlement loss)", () => {
    const scope = createViewScope();
    const gen = scope.begin("teams");
    scope.invalidateAll();
    expect(scope.isCurrent("teams", gen)).toBe(false);
  });
});

describe("scope.js — poll manager (one timer per tenant)", () => {
  function fakeTimers() {
    const created: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
    const setIntervalImpl = (fn: () => void, ms: number) => {
      const t = { fn, ms, cleared: false };
      created.push(t);
      return t as unknown as ReturnType<typeof setInterval>;
    };
    const clearIntervalImpl = (t: unknown) => {
      (t as { cleared: boolean }).cleared = true;
    };
    return { created, setIntervalImpl, clearIntervalImpl };
  }

  test("start under the same key replaces the previous timer — never two polls", () => {
    const { created, setIntervalImpl, clearIntervalImpl } = fakeTimers();
    const polls = createPollManager({ setIntervalImpl, clearIntervalImpl });
    polls.start("tenant-1", () => {}, 1000);
    polls.start("tenant-1", () => {}, 1000);
    expect(created).toHaveLength(2);
    expect(created[0]!.cleared).toBe(true); // the first poll was stopped, not left running
    expect(created[1]!.cleared).toBe(false);
    expect(polls.activeKeys()).toEqual(["tenant-1"]);
  });

  test("different tenants poll independently; stopAll clears everything", () => {
    const { created, setIntervalImpl, clearIntervalImpl } = fakeTimers();
    const polls = createPollManager({ setIntervalImpl, clearIntervalImpl });
    polls.start("a", () => {}, 1000);
    polls.start("b", () => {}, 1000);
    expect(polls.activeKeys().sort()).toEqual(["a", "b"]);
    polls.stopAll();
    expect(created.every((t) => t.cleared)).toBe(true);
    expect(polls.activeKeys()).toEqual([]);
  });
});

describe("scope.js — abort registry", () => {
  test("acquiring a new controller aborts the previous read for the same view", () => {
    const reg = createAbortRegistry();
    const a = reg.acquire("files");
    const b = reg.acquire("files");
    expect(a.signal.aborted).toBe(true);
    expect(b.signal.aborted).toBe(false);
    reg.abortAll();
    expect(b.signal.aborted).toBe(true);
  });
});

// ── preferences ──────────────────────────────────────────────────────────────

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  } as Storage;
}

describe("prefs.js — namespaced UI preferences and private-state clearing", () => {
  test("preferences live under the gwa. namespace and round-trip", () => {
    const s = memoryStorage();
    setPref(s, "theme", "light");
    expect(s.getItem("gwa.theme")).toBe("light"); // never collides with legacy gw-* keys
    expect(getPref(s, "theme")).toBe("light");
    expect(getPref(s, "missing", "fallback")).toBe("fallback");
  });

  test("storage failures degrade to defaults (private mode)", () => {
    const throwing = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } } as unknown as Storage;
    expect(getPref(throwing, "theme", "dark")).toBe("dark");
    expect(() => setPref(throwing, "theme", "light")).not.toThrow();
  });

  test("clearPrivate removes ONLY session-scoped shell keys; UI preferences survive", () => {
    const s = memoryStorage();
    s.setItem("gwa.theme", "dark");
    s.setItem("gwa.grouping", "variant");
    s.setItem("gwa.sess.draft-team-1", "private draft text");
    s.setItem("gwa.sess.cache-teams", "[...]");
    s.setItem("gw-theme", "legacy-key-untouched");
    const removed = clearPrivate(s);
    expect(removed.sort()).toEqual(["gwa.sess.cache-teams", "gwa.sess.draft-team-1"]);
    expect(getPref(s, "theme")).toBe("dark"); // UI preference survives sign-out
    expect(getPref(s, "grouping")).toBe("variant");
    expect(s.getItem("gw-theme")).toBe("legacy-key-untouched");
  });

  test("initialTheme: stored wins, then the OS preference, then dark", () => {
    const s = memoryStorage();
    expect(initialTheme(s)).toBe("dark");
    expect(initialTheme(s, true)).toBe("light");
    setPref(s, "theme", "light");
    expect(initialTheme(s, false)).toBe("light");
  });

  test("applyTheme sets the data-theme hook the token sheet keys off", () => {
    const fakeRoot = { dataset: {} } as unknown as HTMLElement;
    applyTheme(fakeRoot, "light");
    expect(fakeRoot.dataset.theme).toBe("light");
  });
});

// ── downloads ────────────────────────────────────────────────────────────────

describe("downloads.js — safe download helper", () => {
  test("a successful fetch hands a blob URL to the anchor factory with the file name", async () => {
    const calls: Array<{ href: string; name: string }> = [];
    const result = await downloadAsFile({
      url: "/tenants/t1/support",
      name: "support.json",
      fetchImpl: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      anchorFactory: (href, name) => calls.push({ href, name }),
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.name).toBe("support.json");
    expect(result.size).toBe(JSON.stringify({ ok: true }).length);
    expect(result.objectUrl).toMatch(/^blob:/);
  });

  test("an auth-expired download raises the structured error, not a zero-byte file", async () => {
    const err = await downloadAsFile({
      url: "/x",
      fetchImpl: async () => new Response("no", { status: 401 }),
      anchorFactory: () => {
        throw new Error("must not be called");
      },
    }).catch((e) => e);
    expect(err).toBeInstanceOf(RequestError);
    expect(err.authExpired).toBe(true);
  });

  test("a server error surfaces its message through the same structured path", async () => {
    const err = await downloadAsFile({
      url: "/x",
      fetchImpl: async () => new Response(JSON.stringify({ error: "file not allowed" }), { status: 403 }),
      anchorFactory: () => undefined,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(RequestError);
    expect(err.status).toBe(403);
    expect(err.message).toBe("file not allowed");
  });
});

// ── topology layout ──────────────────────────────────────────────────────────

const HUBS = [
  { domain: "co-work", hub: "co-work", lifecycle: { operationalState: "AVAILABLE" } },
  { domain: "co-design", hub: "co-design", lifecycle: { operationalState: null } },
];
const ASSETS = [
  { asset: "accessibility-audit", domain: "co-design", status: "observed", declared: { registryMinimum: "1.1.0", manifestMinimum: "1.0.0" } },
  { asset: "documentation", domain: "co-work", status: "declared", declared: { registryMinimum: null, manifestMinimum: "1.1.1" } },
  { asset: "phantom", domain: "co-nonexistent", status: "declared", declared: { registryMinimum: null, manifestMinimum: null } },
];

describe("topology-layout.js — compact 2D layout (2D/list parity)", () => {
  test("hub nodes ring alphabetically with deterministic positions", () => {
    const a = layoutTopology(HUBS, ASSETS, { width: 460, height: 260 });
    const b = layoutTopology([...HUBS].reverse(), ASSETS, { width: 460, height: 260 });
    expect(a.hubs.map((h) => h.domain)).toEqual(["co-design", "co-work"]); // stable order
    expect(a.hubs.map((h) => [h.x, h.y])).toEqual(b.hubs.map((h) => [h.x, h.y])); // deterministic
    expect(a.spoke.x).toBe(230);
    expect(a.spoke.y).toBe(130);
  });

  test("one edge per asset row whose hub exists — the graph never invents rows", () => {
    const layout = layoutTopology(HUBS, ASSETS);
    expect(layout.edges.map((e) => e.asset).sort()).toEqual(["accessibility-audit", "documentation"]);
    // phantom has no hub node in the hub list → no edge (parity with the list, which also
    // cannot render a row without its hub) — malformed input is skipped defensively.
    expect(layout.edges.find((e) => e.asset === "phantom")).toBeUndefined();
  });

  test("observed status draws solid, declared-only draws dashed", () => {
    const layout = layoutTopology(HUBS, ASSETS);
    expect(layout.edges.find((e) => e.asset === "accessibility-audit")!.kind).toBe("observed");
    expect(layout.edges.find((e) => e.asset === "documentation")!.kind).toBe("declared");
  });

  test("parallel edges to one hub fan out with distinct offsets", () => {
    const hubs = [{ domain: "co-design", hub: "co-design", lifecycle: { operationalState: null } }];
    const assets = [
      { asset: "a1", domain: "co-design", status: "observed", declared: { registryMinimum: null, manifestMinimum: null } },
      { asset: "a2", domain: "co-design", status: "observed", declared: { registryMinimum: null, manifestMinimum: null } },
      { asset: "a3", domain: "co-design", status: "observed", declared: { registryMinimum: null, manifestMinimum: null } },
    ];
    const layout = layoutTopology(hubs, assets);
    const offsets = layout.edges.map((e) => e.offset);
    expect(new Set(offsets).size).toBe(offsets.length);
    expect(offsets).toContain(0);
    for (const e of layout.edges) {
      expect(edgePath(layout.spoke, layout.hubs[0]!, e.offset)).toMatch(/^M \d+ \d+ Q /);
    }
  });
});

// ── view builders (DOM present in Bun) ───────────────────────────────────────

const NOW_MS = Date.UTC(2026, 11, 19, 9, 0, 0);

const SUPPORT = {
  tenantId: "t1",
  variant: "co-architect",
  teamKind: "personal",
  teamStatus: "ready",
  generatedAt: "2026-12-19T09:00:00.000Z",
  spoke: {
    variant: "co-architect",
    variantVersion: "0.1.0",
    hubRole: "consumer",
    manifestConsumes: [{ domain: "co-design", minimum_version: "1.0.0" }],
    manifestStatus: "ok",
    manifestSource: "templates/co-architect/variant.json",
  },
  topology: {
    source: { path: "docs/workspace-schema.json", revisionMs: NOW_MS, fetchedAtMs: NOW_MS },
    status: "ok",
    error: null,
  },
  hubs: [{ domain: "co-design", hub: "co-design", registered: true, lifecycle: { operationalState: "AVAILABLE", declaredOperationalState: "AVAILABLE", bootstrapState: "READY", leaseDeclaredAt: null, leaseExpiresAt: "2026-12-19T17:00:00Z", leaseValid: true, source: "present", readAtMs: NOW_MS } }],
  assets: [{
    asset: "accessibility-audit",
    domain: "co-design",
    category: "hub-doctrine",
    hubVariant: "co-design",
    declared: { registryMinimum: "1.1.0", manifestMinimum: "1.0.0", disagree: true },
    observed: { canonical: "present", version: "1.1.0", consumerCopy: "not-present" },
    status: "observed",
    evidence: { registry: { path: "docs/workspace-schema.json", revisionMs: NOW_MS, fetchedAtMs: NOW_MS }, manifestSource: "templates/co-architect/variant.json" },
  }],
};

describe("views.js — pure models (DOM-free; the DOM builders consume these)", () => {
  test("status chips always carry text — color never stands alone", () => {
    expect(chipModel("observed").label).toBe("observed");
    expect(chipModel("unavailable", "state unavailable").label).toBe("state unavailable");
    expect(lifecycleChipModel({ source: "absent", operationalState: null }).label).toBe("not attested");
    expect(lifecycleChipModel({ source: "unavailable", operationalState: null }).label).toBe("state unavailable");
    expect(lifecycleChipModel({ source: "present", operationalState: "UNAVAILABLE" }).label).toBe("unavailable");
    expect(lifecycleChipModel({ source: "present", operationalState: "RECOVERY" }).label).toBe("recovery");
    expect(teamChipModel({ status: "provisioning" }).label).toBe("provisioning");
    expect(teamChipModel({ status: "ready" }).label).toBe("ready");
    // Every chip carries a non-empty text label by construction.
    for (const chip of [
      chipModel("x"),
      teamChipModel({ status: "failed" }),
      lifecycleChipModel({ source: "present", operationalState: "AVAILABLE" }),
      lifecycleChipModel({ source: "present", operationalState: "DEGRADED" }),
      assetChipModel({ status: "declared" }),
      assetChipModel({ status: "unavailable" }),
    ]) {
      expect(chip.label.length).toBeGreaterThan(0);
    }
  });

  test("teamsModel distinguishes an empty account from a filter with no matches", () => {
    const empty = teamsModel({ teams: [] });
    expect(empty.emptyState?.text).toContain("No teams yet");
    const noMatch = teamsModel({ teams: [team()], filter: "zzz" });
    expect(noMatch.emptyState?.text).toContain("No teams match");
    const ok = teamsModel({ teams: [team()], filter: "arch" });
    expect(ok.emptyState).toBeNull();
    expect(ok.groups[0]!.variant).toBe("co-architect");
    // Shared marker visible on the row.
    expect(ok.groups[0]!.rows[0]!.shared).toBe(true);
    // Name and variant both filter; recency meta carries the turn count.
    expect(teamsModel({ teams: [team()] }).groups[0]!.rows[0]!.meta).toContain("3 turns");
  });

  test("asset evidence rows carry the declared/observed split with provenance", () => {
    const asset = SUPPORT.assets[0]!;
    const rows = assetEvidenceRows(asset, SUPPORT.topology.source);
    const flat = rows.flat().join(" | ");
    expect(flat).toContain("1.1.0"); // registry minimum
    expect(flat).toContain("1.0.0"); // manifest minimum
    expect(flat).toContain("never merged"); // conflict shown, not resolved
    expect(flat).toContain("canonical-only consumer"); // spoke copy absence is legitimate
    expect(flat).toContain("docs/workspace-schema.json"); // source provenance
    expect(flat).toContain("provides →"); // direction marker (row meta uses ASSET_DIRECTION_SUFFIX)
    expect(ASSET_DIRECTION_SUFFIX).toContain("provides →");
    expect(assetChipModel(asset).label).toBe("observed");
  });

  test("exploreAlerts render the topology-unavailable banner instead of silent emptiness", () => {
    const broken = {
      ...SUPPORT,
      topology: { source: null, status: "unavailable", error: "topology registry unreadable: boom" },
      hubs: [],
      assets: [],
    };
    const brokenAlerts = exploreAlerts(broken);
    expect(brokenAlerts.some((a) => a.text.includes("Support topology unavailable"))).toBe(true);
    expect(brokenAlerts.some((a) => a.text.includes("unreadable"))).toBe(true);
    // A healthy topology with genuinely no providers says so distinctly (absent ≠ unavailable).
    const absentAlerts = exploreAlerts({ ...SUPPORT, hubs: [], assets: [] });
    expect(absentAlerts.some((a) => a.text.includes("No registered support providers"))).toBe(true);
    // Hubs exist but no asset rows name the variant — its own distinct state.
    const hubsOnly = exploreAlerts({ ...SUPPORT, assets: [] });
    expect(hubsOnly.some((a) => a.text.includes("no asset rows name this variant"))).toBe(true);
  });

  test("explore controls and download labels are stable (shell renders from them)", () => {
    expect(EXPLORE_TOGGLE_LABELS).toEqual(["List view", "2D view"]);
    expect(EVIDENCE_DOWNLOAD_LABEL).toBe("Save evidence (JSON)");
  });
});

function team() {
  return {
    tenantId: "t1",
    variant: "co-architect",
    name: "Architecture team",
    status: "ready",
    sessions: 3,
    createdAt: new Date(NOW_MS - 3_600_000).toISOString(),
    teamKind: "shared",
  };
}

// ── Fix round 1 (item 10): team-switcher pure pieces ─────────────────────────

import {
  pinKeyFor,
  loadPins,
  savePins,
  visibleWindow,
  WINDOW_SIZE,
  sortSwitcherTeams as sortTeams2,
  initialsOf as initials2,
  switcherDisplayName as display2,
  switcherEmptyText as empty2,
} from "../../services/co-workspace/web/team-switcher.js";

describe("team-switcher — per-principal pins, ordering, windowing (fix round 1 item 10)", () => {
  test("pin keys carry an opaque principal id (the workspace passes loginId, never an email)", () => {
    expect(pinKeyFor("alice")).toBe("gw-pinned-teams:alice");
    expect(pinKeyFor("u-1234")).toBe("gw-pinned-teams:u-1234");
    expect(pinKeyFor(undefined)).toBe("gw-pinned-teams:anonymous");
  });

  test("pins are isolated per principal — bob's pins never leak into alice's", () => {
    const s = memoryStorage();
    savePins(s, "alice", ["t1", "t2"]);
    savePins(s, "bob", ["t3"]);
    expect(loadPins(s, "alice")).toEqual(["t1", "t2"]);
    expect(loadPins(s, "bob")).toEqual(["t3"]);
    expect(loadPins(s, "carol")).toEqual([]);
  });

  test("ordering: pinned-first (default) puts pinned teams first, then recency; 'recent' ignores pins", () => {
    const t = (id, at) => ({ tenantId: id, createdAt: at });
    const teams = [t("old", "2026-01-01T00:00:00Z"), t("new", "2026-12-19T00:00:00Z"), t("mid", "2026-06-01T00:00:00Z")];
    expect(sortTeams2(teams, ["mid"]).map((x) => x.tenantId)).toEqual(["mid", "new", "old"]);
    expect(sortTeams2(teams, ["mid"], "recent").map((x) => x.tenantId)).toEqual(["new", "mid", "old"]);
    // Stable when recency ties:
    const tied = [t("b", "2026-06-01T00:00:00Z"), t("a", "2026-06-01T00:00:00Z")];
    expect(sortTeams2(tied, [], "recent").map((x) => x.tenantId)).toEqual(["a", "b"]);
  });

  test("windowing caps the rendered rows and the count is exported", () => {
    expect(WINDOW_SIZE).toBeGreaterThan(0);
    const many = Array.from({ length: 250 }, (_, i) => ({ tenantId: `t${i}` }));
    expect(visibleWindow(many)).toHaveLength(WINDOW_SIZE); // page 0
    expect(visibleWindow(many, WINDOW_SIZE).map((r) => r.tenantId)).toEqual(many.slice(WINDOW_SIZE, 2 * WINDOW_SIZE).map((r) => r.tenantId)); // page 1
    expect(visibleWindow([], 0)).toEqual([]);
    expect(visibleWindow(many, 200)).toHaveLength(50); // final short page
  });

  test("display helpers unchanged: initials, untitled rule, empty-state split", () => {
    expect(initials2("Root Admin")).toBe("RA");
    expect(initials2("alice")).toBe("AL");
    expect(display2({ name: "X" })).toBe("X");
    expect(display2({ status: "failed" })).toBe("Failed team");
    expect(display2({})).toBe("New team");
    expect(empty2(0, "")).toContain("No teams yet");
    expect(empty2(3, "zz")).toContain("No teams match");
  });
});

// ── Round-3 review regressions ──────────────────────────────────────────────

const WEB = join(import.meta.dir, "..", "..", "services", "co-workspace", "web");

describe("round-3 review — no debug global and numeric project-line interpolation", () => {
  test("the Atlas shell source attaches no window.__atlas debug export", () => {
    const shell = readFileSync(join(WEB, "app", "shell.js"), "utf8");
    expect(shell).not.toContain("__atlas");
  });

  test("workspace projectLine passes numeric turns and usage token values (tr does not escape)", () => {
    const indexHtml = readFileSync(join(WEB, "index.html"), "utf8");
    expect(indexHtml).toContain("turns: Number(t.sessions)");
    expect(indexHtml).toContain("num(t.usage.inputTokens)");
    expect(indexHtml).toContain("num(t.usage.outputTokens)");
    expect(indexHtml).not.toContain("t.usage.inputTokens ?? 0");
    expect(indexHtml).not.toContain("t.usage.outputTokens ?? 0");
  });
});
