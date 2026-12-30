/**
 * Artifacts panel reliability regression (2026-12-27 co-workspace reliability wave):
 * late async file list / history / preview / download completions from an old team, tab,
 * or path must never act on the live panel. The pure controller in web/ws/artifacts.js
 * captures (generation, tenantId, tab, cwd, file) before its first await and drops every
 * stale completion — success or error — covering:
 *   - late completion vs current completion (team switch mid-flight);
 *   - A-B-A re-selection (the fresh A load invalidates the first A load);
 *   - null/empty tenant (deleted / signed-out selection) + the late old-team response;
 *   - stale errors (including 404 notes) never overwriting the live panel;
 *   - immutable file+content preview binding (no mixed name/content paint);
 *   - synchronous panel clear (incl. preview + download) before the new team's fetch;
 *   - history-cache writes only under the ownership recheck, incl. A-B-A;
 *   - controller-driven tab-strip repaints (openFile flips to Preview).
 * Deterministic: fetch promises resolve manually, no timers, no DOM, no live data.
 * The DOM-layer download anchor and tab-strip wiring contracts are verified by static
 * source assertion (same idiom as the chat.js Stop contract in
 * co-workspace-workspace-ui.test.ts) because there is no DOM in the unit harness.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createArtifactsController } from "../../services/co-workspace/web/ws/artifacts.js";

const WEB = join(import.meta.dir, "..", "..", "services", "co-workspace", "web");

interface Pending {
  path: string;
  init?: { method?: string; body?: unknown };
  /** paints.length at the moment this request was issued (0 = nothing painted yet). */
  atPaint: number;
  resolve: (body: unknown) => void;
  reject: (err: { status?: number; message?: string }) => void;
}

function harness(overrides: { onTabChange?: () => void } = {}) {
  const paints: Array<Record<string, unknown>> = [];
  const pending: Pending[] = [];
  let tenant = "";
  const api = (path: string, init: { method?: string; body?: unknown } = {}): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      pending.push({ path, init, atPaint: paints.length, resolve, reject });
    });
  const ctl = createArtifactsController({
    api,
    currentTenantId: () => tenant,
    tr: (key: string) => key,
    handleAuthError: () => false,
    paint: (view: Record<string, unknown>) => paints.push(view),
    ...overrides,
  });
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const last = (): Record<string, unknown> => paints[paints.length - 1]!;
  return { ctl, paints, pending, settle, last, setTenant: (t: string) => (tenant = t) };
}

const files = (entries: Array<Record<string, unknown>>): Record<string, unknown> => ({ kind: "files", cwd: "", entries });
const note = (text: string): Record<string, unknown> => ({ kind: "note", text });
/** Team switches now emit synchronous clear paints; real content assertions ignore them. */
const content = (h: ReturnType<typeof harness>) => h.paints.filter((v) => v.kind !== "clear");

// ── team switches: late vs current completion ────────────────────────────────

describe("artifacts reliability — late vs current completion (file list)", () => {
  test("a team-A file list resolving after switching to team B is dropped; the current team paints", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.teamSelected();
    h.setTenant("B");
    void h.ctl.teamSelected();
    expect(h.pending.map((p) => p.path)).toEqual(["/tenants/A/files/", "/tenants/B/files/"]);

    // Current completion: team B resolves and paints immediately.
    h.pending[1]!.resolve({ entries: [{ type: "file", name: "b.txt", size: 3 }] });
    await h.settle();
    expect(h.last()).toEqual(files([{ type: "file", name: "b.txt", size: 3 }]));

    // Late completion: the stale team-A response resolves afterwards — dropped.
    h.pending[0]!.resolve({ entries: [{ type: "file", name: "a-old.txt", size: 1 }] });
    await h.settle();
    expect(h.last()).toEqual(files([{ type: "file", name: "b.txt", size: 3 }]));
    expect(content(h)).toHaveLength(1); // B's paint only — the stale A completion never painted
  });

  test("A-B-A: reselecting team A invalidates the first A load; only the fresh A load paints", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.teamSelected(); // req 1 (A)
    h.setTenant("B");
    void h.ctl.teamSelected(); // req 2 (B)
    h.setTenant("A");
    void h.ctl.teamSelected(); // req 3 (A again — same tenant as req 1)
    expect(h.pending).toHaveLength(3);
    expect(h.pending[0]!.path).toBe("/tenants/A/files/");
    expect(h.pending[2]!.path).toBe("/tenants/A/files/");

    // The stale first-A response resolves after the re-select: dropped despite matching tenant.
    h.pending[0]!.resolve({ entries: [{ type: "file", name: "stale.txt", size: 0 }] });
    await h.settle();
    expect(content(h)).toHaveLength(0);

    // The fresh A load completes: it paints.
    h.pending[2]!.resolve({ entries: [{ type: "file", name: "fresh.txt", size: 0 }] });
    await h.settle();
    expect(h.last()).toEqual(files([{ type: "file", name: "fresh.txt", size: 0 }]));

    // A late B response arriving even later is dropped too.
    h.pending[1]!.resolve({ entries: [{ type: "file", name: "late-b.txt", size: 0 }] });
    await h.settle();
    expect(h.last()).toEqual(files([{ type: "file", name: "fresh.txt", size: 0 }]));
  });

  test("null team: an empty selection clears the panel, paints the hint, and a late old-team response is dropped", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.teamSelected();
    h.setTenant(""); // tenant deleted / signed out — hook re-fires with no team
    void h.ctl.teamSelected();
    expect(h.last()).toEqual(note("workspace.selectSessionHint"));

    h.pending[0]!.resolve({ entries: [{ type: "file", name: "a.txt", size: 1 }] });
    await h.settle();
    expect(h.last()).toEqual(note("workspace.selectSessionHint"));
    expect(content(h)).toHaveLength(1); // the hint only — the stale A completion never painted
  });
});

// ── stale errors ─────────────────────────────────────────────────────────────

describe("artifacts reliability — stale errors never overwrite the live panel", () => {
  test("an old team's 500 resolves after the switch: no error note; the current team's error does paint", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.teamSelected();
    h.setTenant("B");
    void h.ctl.teamSelected();

    h.pending[0]!.reject({ status: 500, message: "boom" });
    await h.settle();
    expect(h.paints.filter((v) => v.kind === "note")).toHaveLength(0);

    h.pending[1]!.reject({ status: 500, message: "boom" });
    await h.settle();
    expect(h.last()).toEqual({ kind: "note", text: "⚠ boom", isError: true });
  });

  test("a stale 404 cannot paint the no-files note over a newer team's pending load", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.teamSelected();
    h.setTenant("B");
    void h.ctl.teamSelected();

    h.pending[0]!.reject({ status: 404 });
    await h.settle();
    expect(h.paints.filter((v) => v.kind === "note")).toHaveLength(0);

    h.pending[1]!.reject({ status: 404 });
    await h.settle();
    expect(h.last()).toEqual(note("workspace.noFiles"));
  });

  test("a stale oversized-file (413) note is dropped; the current panel keeps its own view", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.teamSelected();
    void h.ctl.openFile("big.txt"); // req 1 (A preview, superseded)
    h.setTenant("B");
    void h.ctl.teamSelected(); // resets lastFile → the B panel paints its own note (no request)
    await h.settle();
    expect(h.last()).toEqual(note("workspace.clickFile"));
    h.pending[1]!.reject({ status: 413 }); // stale A preview: dropped
    await h.settle();
    expect(h.last()).toEqual(note("workspace.clickFile")); // stale 413 never overwrote it
    expect(content(h)).toHaveLength(1);
  });
});

// ── preview + download binding ───────────────────────────────────────────────

describe("artifacts reliability — immutable file+content preview binding", () => {
  test("the preview paint carries the file fetched together with its content; a stale preview never mixes names", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.teamSelected();
    h.pending[0]!.resolve({ entries: [{ type: "file", name: "x.txt", size: 1 }, { type: "file", name: "y.txt", size: 2 }] });
    await h.settle();

    void h.ctl.openFile("x.txt"); // tab → preview, fetch for x starts
    expect(h.pending.at(-1)!.path).toBe("/tenants/A/file/x.txt");
    void h.ctl.openFile("y.txt"); // the user re-picks before x resolves
    expect(h.pending.at(-1)!.path).toBe("/tenants/A/file/y.txt");

    // Current completion: y's paint binds file y with y's content.
    h.pending.at(-1)!.resolve({ content: "Y content" });
    await h.settle();
    expect(h.last()).toEqual({ kind: "preview", file: "y.txt", content: "Y content" });

    // Late completion: x's stale preview is dropped — it can never paint x's content
    // under y's name (the legacy mixed-binding bug) or overwrite y's preview.
    h.pending[1]!.resolve({ content: "X content" });
    await h.settle();
    expect(h.last()).toEqual({ kind: "preview", file: "y.txt", content: "Y content" });
    expect(h.paints.filter((v) => v.kind === "preview")).toHaveLength(1);
  });
});

// ── synchronous clear on team change / access loss ───────────────────────────

describe("artifacts reliability — synchronous clear before the new team's fetch", () => {
  test("switching teams kills a live preview + download anchor synchronously", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.teamSelected();
    h.pending[0]!.resolve({ entries: [{ type: "file", name: "a.txt", size: 1 }] });
    await h.settle();
    void h.ctl.openFile("a.txt");
    h.pending[1]!.resolve({ content: "A content" }); // A's preview + download now painted
    await h.settle();
    expect(h.last()).toEqual({ kind: "preview", file: "a.txt", content: "A content" });

    // Switch to B while A's preview is live: the panel is replaced synchronously by the
    // new state's own note — nothing of A (preview text or download anchor) lingers.
    h.setTenant("B");
    void h.ctl.teamSelected();
    expect(h.last()).toEqual(note("workspace.clickFile"));
    expect(h.pending).toHaveLength(2); // no preview refetch: lastFile was reset
  });

  test("on a listing tab the switch paints clear immediately before the fetch: no old listing survives the flight", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.teamSelected();
    h.pending[0]!.resolve({ entries: [{ type: "file", name: "a.txt", size: 1 }] });
    await h.settle();

    h.setTenant("B");
    void h.ctl.teamSelected();
    const reqB = h.pending.at(-1)!;
    expect(reqB.path).toBe("/tenants/B/files/");
    expect(reqB.atPaint).toBeGreaterThan(0);
    expect(h.paints[reqB.atPaint - 1]).toEqual({ kind: "clear" }); // clear precedes the fetch

    // While B is in flight nothing repaints — A's listing was wiped, B's hasn't arrived.
    await h.settle();
    expect(content(h)).toHaveLength(1); // only A's pre-switch listing paint, never repainted
  });

  test("access loss (null tenant) clears the panel and paints the hint synchronously, with no request", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.teamSelected();
    h.pending[0]!.resolve({ entries: [{ type: "file", name: "a.txt", size: 1 }] });
    await h.settle();
    void h.ctl.openFile("a.txt");

    h.setTenant("");
    void h.ctl.teamSelected();
    // No follow-up request at all, and the panel already shows the hint — the old
    // preview + download anchor never lingers through an access loss.
    expect(h.pending).toHaveLength(2); // only A's files + preview fetches
    expect(h.last()).toEqual(note("workspace.selectSessionHint"));
  });
});

// ── tab-strip repaint routed through the controller ──────────────────────────

describe("artifacts reliability — controller-driven tab repaint", () => {
  test("openFile flips the tab to preview and notifies the tab strip; setTab notifies too; teamSelected does not", async () => {
    let repaints = 0;
    const h = harness({ onTabChange: () => { repaints++; } });
    h.setTenant("A");
    void h.ctl.teamSelected(); // the team switch changes no tab → no repaint notification
    expect(repaints).toBe(0);
    expect(h.ctl.tab()).toBe("files");

    void h.ctl.openFile("a.txt"); // internal flip to Preview must repaint the strip
    expect(h.ctl.tab()).toBe("preview");
    expect(repaints).toBe(1);

    void h.ctl.setTab("history"); // user-driven tab change notifies as well
    expect(h.ctl.tab()).toBe("history");
    expect(repaints).toBe(2);
  });
});

// ── history excerpts: bounded paging + same-team search (slice 1) ────────────

describe("artifacts reliability — history query flow (conversation-resume slice 1)", () => {
  test("the History tab loads a bounded page via the query endpoint; the query travels in the BODY", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.setTab("history"); // req 0: first page
    const req = h.pending[0]!;
    expect(req.path).toBe("/tenants/A/history/query");
    expect(req.init?.method).toBe("POST");
    expect(req.init?.body).toEqual({ query: "", beforeSeq: null, pageSize: 20 });
    req.resolve({ results: [{ seq: 2, at: "t2", finalText: "two" }, { seq: 1, at: "t1", finalText: "one" }], nextBeforeSeq: null });
    await h.settle();
    expect(h.last()).toEqual({
      kind: "history",
      status: "ready",
      rows: [{ seq: 2, at: "t2", finalText: "two" }, { seq: 1, at: "t1", finalText: "one" }],
      query: "",
      exhausted: true,
      append: false,
    });
  });

  test("A-B-A: a stale history-query response never mutates the accumulated rows; the fresh load paints", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.setTab("history"); // gen 1 (req 0)
    h.setTenant("B");
    void h.ctl.teamSelected(); // gen 2 (req 1)
    h.setTenant("A");
    void h.ctl.teamSelected(); // gen 3 (req 2) — same tenant as gen 1
    expect(h.pending.map((p) => p.path)).toEqual([
      "/tenants/A/history/query",
      "/tenants/B/history/query",
      "/tenants/A/history/query",
    ]);

    // The stale gen-1 response resolves after the re-select: dropped before it can
    // mutate the shared rows or paint (the old cache-poisoning bug class).
    h.pending[0]!.resolve({ results: [{ seq: 99, at: "stale", finalText: "stale turn" }], nextBeforeSeq: null });
    await h.settle();
    expect(JSON.stringify(h.paints)).not.toContain("stale turn");

    h.pending[2]!.resolve({ results: [{ seq: 1, at: "fresh", finalText: "fresh turn" }], nextBeforeSeq: null });
    await h.settle();
    expect(h.last()).toMatchObject({ kind: "history", status: "ready", rows: [{ seq: 1, at: "fresh", finalText: "fresh turn" }] });
  });

  test("search resets the cursor; Load older appends under the ownership recheck; a stale append is dropped", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.setTab("history"); // req 0: first browse page
    h.pending[0]!.resolve({
      results: Array.from({ length: 20 }, (_, i) => ({ seq: 20 - i, at: `t${20 - i}`, finalText: `a${20 - i}` })),
      nextBeforeSeq: 1,
    });
    await h.settle();
    expect(h.last()).toMatchObject({ status: "ready", exhausted: false });

    void h.ctl.searchHistory("needle"); // req 1: cursor reset, fresh page
    expect(h.pending[1]!.init?.body).toEqual({ query: "needle", beforeSeq: null, pageSize: 20 });
    h.pending[1]!.resolve({ results: [{ seq: 3, at: "t3", finalText: "the needle" }], nextBeforeSeq: null });
    await h.settle();
    expect(h.last()).toMatchObject({ status: "ready", rows: [{ seq: 3, at: "t3", finalText: "the needle" }], exhausted: true });

    // Exhausted view: loadOlder issues nothing (cursor is null) — no request appended.
    const count = h.pending.length;
    void h.ctl.loadOlderHistory();
    expect(h.pending).toHaveLength(count);
  });

  test("a stale Load-older completion is dropped before appending rows (team switch mid-flight)", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.setTab("history"); // req 0
    h.pending[0]!.resolve({ results: [{ seq: 5, at: "t5", finalText: "five" }], nextBeforeSeq: 4 });
    await h.settle();

    void h.ctl.loadOlderHistory(); // req 1: append page (beforeSeq 4)
    expect(h.pending[1]!.init?.body).toEqual({ query: "", beforeSeq: 4, pageSize: 20 });
    h.setTenant("B");
    void h.ctl.teamSelected(); // gen supersedes; rows reset
    h.setTenant("A");
    void h.ctl.teamSelected(); // fresh A load in flight (req 2)
    h.pending[1]!.resolve({ results: [{ seq: 4, at: "t4", finalText: "STALE APPEND" }], nextBeforeSeq: null });
    await h.settle();
    expect(JSON.stringify(h.paints)).not.toContain("STALE APPEND");

    h.pending.at(-1)!.resolve({ results: [{ seq: 9, at: "t9", finalText: "nine" }], nextBeforeSeq: null });
    await h.settle();
    expect(h.last()).toMatchObject({ rows: [{ seq: 9, at: "t9", finalText: "nine" }], exhausted: true });
  });

  test("error states: sealed (409) and unavailable are distinguished; stale errors are dropped", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.setTab("history"); // req 0
    h.pending[0]!.reject({ status: 409, message: "sealed" });
    await h.settle();
    expect(h.last()).toMatchObject({ kind: "history", status: "sealed" });

    void h.ctl.refresh(); // req 1
    h.pending[1]!.reject({ status: 500, message: "boom" });
    await h.settle();
    expect(h.last()).toMatchObject({ kind: "history", status: "unavailable" });

    // A stale error after a switch paints nothing new on the current view.
    void h.ctl.refresh(); // req 2
    h.setTenant("B");
    void h.ctl.teamSelected(); // req 3
    const switchIdx = h.pending[3]!.atPaint;
    h.pending[2]!.reject({ status: 500, message: "stale" });
    await h.settle();
    expect(h.paints.slice(switchIdx)).toEqual([]); // nothing painted after the switch
    h.pending[3]!.resolve({ results: [], nextBeforeSeq: null });
    await h.settle();
    expect(h.last()).toMatchObject({ kind: "history", status: "empty", rows: [] });
  });

  test("team switch clears the mounted search state synchronously (query + rows + cursor)", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.setTab("history");
    h.pending[0]!.resolve({ results: [{ seq: 2, at: "t2", finalText: "x" }], nextBeforeSeq: 1 });
    await h.settle();

    h.setTenant("B");
    void h.ctl.teamSelected(); // req 1 — carries a BLANK query (state was reset)
    expect(h.pending[1]!.init?.body).toEqual({ query: "", beforeSeq: null, pageSize: 20 });
    expect(h.paints[h.pending[1]!.atPaint - 1]).toEqual({ kind: "clear" });
  });
});

// ── directory navigation ────────────────────────────────────────────────────

describe("artifacts reliability — navigation completions", () => {
  test("a superseded directory listing cannot repaint over the directory the user backed out to", async () => {
    const h = harness();
    h.setTenant("A");
    void h.ctl.teamSelected(); // root
    h.pending[0]!.resolve({ entries: [{ type: "dir", name: "sub" }] });
    await h.settle();
    expect(h.last()).toEqual({ kind: "files", cwd: "", entries: [{ type: "dir", name: "sub" }] });

    void h.ctl.openDir("sub"); // sub listing starts
    void h.ctl.goUp(); // the user backs out before sub resolves
    expect(h.pending.at(-1)!.path).toBe("/tenants/A/files/");

    // The current (root) listing resolves and paints.
    h.pending.at(-1)!.resolve({ entries: [{ type: "dir", name: "other" }] });
    await h.settle();
    expect(h.last()).toEqual({ kind: "files", cwd: "", entries: [{ type: "dir", name: "other" }] });

    // The stale sub listing resolves afterwards — dropped.
    h.pending[1]!.resolve({ entries: [{ type: "file", name: "in-sub.txt", size: 1 }] });
    await h.settle();
    expect(h.last()).toEqual({ kind: "files", cwd: "", entries: [{ type: "dir", name: "other" }] });
  });
});

// ── DOM-layer contracts (static source assertions, repo idiom) ──────────────

describe("artifacts reliability — DOM-layer contracts (static)", () => {
  test("the download anchor binds the captured file name and content, never module state", () => {
    const src = readFileSync(join(WEB, "ws", "artifacts.js"), "utf8");
    expect(src).toContain("const file = view.file;");
    expect(src).toContain("const content = view.content;");
    expect(src).toContain('downloadTextFile({ name: file.split("/").pop() || "download.txt", text: content })');
  });

  test("every async completion is guarded by the generation + tenant snapshot", () => {
    const src = readFileSync(join(WEB, "ws", "artifacts.js"), "utf8");
    expect(src).toContain("const gen = ++seq;");
    expect(src).toContain("const snapshot = { tenantId: currentTenantId(), tab, cwd, file: lastFile };");
    // Guard fires on success AND error paths of files / preview / history, including the
    // post-parse recheck before the accumulated excerpt rows are mutated.
    expect(src.match(/if \(!isCurrent\(gen, snapshot\)\) return;/g)!.length).toBeGreaterThanOrEqual(5);
    expect(src.match(/isCurrent\(gen, snapshot\)/g)!.length).toBeGreaterThanOrEqual(9);
    expect(src).toContain("if (handleAuthError(err)) return; // 401 acts on the shell regardless of staleness");
  });

  test("the shell event is the current hook chain, the team switch clears synchronously, and tab repaints route through the controller", () => {
    const src = readFileSync(join(WEB, "ws", "artifacts.js"), "utf8");
    expect(src).toContain("app.hooks.teamSelected = ((prev) => (team) => {");
    expect(src).toContain("prev?.(team);");
    expect(src).toContain("void ctl.teamSelected();");
    // DOM glue the unit harness cannot drive: the synchronous clear, the clear-view
    // handling, and the controller → paintTabs wiring (no DOM in the unit run).
    expect(src).toContain("paint({ kind: \"clear\" });");
    expect(src).toContain("onTabChange: () => paintTabs(),");
    expect(src).not.toContain("void ctl.setTab(id); paintTabs();");
  });
});
