/* Skill Graph Dashboard — production front-end.
   Backed exclusively by the local snapshot-pinned APIs. Every graph interaction
   has a 2D or tabular equivalent; unavailable data renders as labeled states,
   never mock values. Deep links carry tab, scope, snapshot, selection and filters. */
"use strict";

const $ = (id) => document.getElementById(id);
const canvas = $("sphere");
const ctx = canvas.getContext("2d");
const tip = $("graph-tip");

const state = {
  tab: "explore",
  overviewMode: "structure",
  graphView: "3d",
  project: null,
  selected: null, // overview selection: "region:<scope>" | "hub:<name>"
  localNode: null, // project drill-down selection: scoped node id
  relation: "all",
  direction: "all",
  evidenceMode: "all",
  camera: { yaw: -0.35, pitch: 0.24, zoom: 1 },
  compare: { type: "", q: "", projects: "", page: 1 },
  changes: { from: "", to: "", level: "aggregate" },
  snapshotId: null,
  pinnedSnapshot: null, // from the URL hash; every API request carries it
  scope: null, // project scope param from the deep link (QA round 5 item 6)
  renderer: "canvas2d", // "webgl" when a WebGL context is available, else Canvas 2D fallback
  lang: "en", // UI language: en | ko (i18n.js dictionary; persisted + deep-linked)
  motionEnabled: !matchMedia("(prefers-reduced-motion: reduce)").matches,
  requireExplicitPlay: false,
  hubSupportRoutes: false,
};

const cache = {
  meta: null, // /api/snapshots
  topology: null, // /api/topology
  bundles: null, // /api/graph/bundles
  projectGraph: null, // /api/project?key=
  neighborhood: null, // /api/neighborhood (selection-driven)
  nodeDetail: null, // /api/node
  compare: null,
  history: null,
  changes: null,
};
const cameraCache = {};
let dots = []; // hit-testable drawn dots
let drag = null;
let pinch = null;
let frame = 0;
let lastTime = null;
let hovered = null;
let onscreen = true;
let applyingHash = false;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
if (reduceMotion.matches) {
  state.motionEnabled = false;
  state.requireExplicitPlay = true;
}

// ── Utilities ────────────────────────────────────────────────────────────────

function kindColor(kind) {
  return kind === "hub"
    ? "#71e8c2"
    : kind === "fleet" || kind === "skill"
      ? "#91b6ff"
      : kind === "external"
        ? "#ffbd86"
        : "#b1bdd4";
}
function esc(s) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}
function withPin(path) {
  const pin = state.pinnedSnapshot ?? state.snapshotId;
  if (!pin) return path;
  return `${path}${path.includes("?") ? "&" : "?"}snapshot=${encodeURIComponent(pin)}`;
}
async function api(path) {
  const res = await fetch(withPin(path), { headers: { accept: "application/json" } });
  if (!res.ok) {
    let code = null;
    let detail = `HTTP ${res.status}`;
    try {
      const j = await res.json();
      if (j.error) {
        code = j.error.code;
        detail = j.error.message;
      }
    } catch {}
    // Typed pin errors (QA round 2 c): the pinned snapshot is stale or unknown —
    // clear the pin, re-pin to the served snapshot, retry once, update the hash.
    if (code === "snapshot_stale" || code === "snapshot_not_found") {
      state.pinnedSnapshot = null;
      const notice = $("snapshot-notice");
      notice.hidden = false;
      notice.className = "notice";
      notice.textContent = T("notice.pinUnavailable", { detail });
      const retry = await fetch(path, { headers: { accept: "application/json" } });
      if (!retry.ok) throw new Error(detail);
      const sid2 = retry.headers.get("x-snapshot-id");
      if (sid2) {
        state.snapshotId = sid2;
        state.pinnedSnapshot = sid2;
        // REPLACE the stale/unknown pin with the current snapshot id in the
        // hash — keep the tab path, scope and every other param (QA round 5
        // item 6). Runs inside applyHash's await chain, so replaceState is used
        // directly instead of the guarded syncHash().
        history.replaceState(null, "", UIUtils.rewriteSnapshotParam(location.hash, sid2));
      }
      return retry.json();
    }
    throw new Error(detail);
  }
  const sid = res.headers.get("x-snapshot-id");
  if (sid) state.snapshotId = sid;
  return res.json();
}
function T(key, params) {
  return I18N.t(state.lang, key, params);
}
function statusText(v) {
  return I18N.statusLabel(state.lang, v);
}
function unavailableHtml(message) {
  return `<p class="unavailable">${esc(T("unavailable.prefix", { message }))}</p>`;
}
function applyStaticI18n() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = T(el.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-attr]").forEach((el) => {
    for (const pair of el.dataset.i18nAttr.split(",")) {
      const idx = pair.indexOf(":");
      if (idx === -1) continue;
      const attr = pair.slice(0, idx).trim();
      const key = pair.slice(idx + 1).trim();
      if (attr && key) el.setAttribute(attr, T(key));
    }
  });
  document.title = T("app.title");
}
function hashLangParam() {
  const qs = location.hash.replace(/^#\/?/, "").split("?")[1] ?? "";
  return new URLSearchParams(qs).get("lang");
}
function initLanguage() {
  let stored = null;
  try {
    stored = localStorage.getItem("sgd-lang");
  } catch {
    stored = null;
  }
  state.lang = I18N.detectLang({
    explicit: hashLangParam() ?? new URLSearchParams(location.search).get("lang"),
    stored,
    navigatorLang: typeof navigator !== "undefined" ? navigator.language : null,
  });
  applyStaticI18n();
  const sel = $("lang-select");
  if (sel) sel.value = state.lang;
}
function setLang(lang) {
  const next = I18N.normalizeLang(lang) ?? "en";
  if (next === state.lang) return;
  state.lang = next;
  try {
    localStorage.setItem("sgd-lang", next);
  } catch {
    // storage unavailable — language still switches for this session
  }
  applyStaticI18n();
  const sel = $("lang-select");
  if (sel) sel.value = next;
  render();
  if (cache.changes) renderChanges();
  syncHash();
}

// Deterministic region placement: stable across snapshots for retained keys
// (design: "Preserve positions for retained keys and allocate new regions
// deterministically"). FNV-1a hash into a fixed Fibonacci-lattice table with
// deterministic linear probing on collision.
const REGION_TABLE = 512;
const lattice = Array.from({ length: REGION_TABLE }, (_, i) => {
  const z = 1 - (2 * (i + 0.5)) / REGION_TABLE;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  const ga = i * 2.39996322972865332;
  return [Math.cos(ga) * r, z, Math.sin(ga) * r];
});
const probeBase = new Map();
function hashKey(key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
function regionVector(key) {
  let idx = hashKey(key) % REGION_TABLE;
  for (let probe = 0; probe < REGION_TABLE; probe++) {
    const slot = (idx + probe) % REGION_TABLE;
    const owner = probeBase.get(slot);
    if (owner === undefined || owner === key) {
      probeBase.set(slot, key);
      return lattice[slot];
    }
  }
  return lattice[hashKey(key) % REGION_TABLE];
}

function vectorFrom(v) {
  return v; // already a unit [x,y,z]
}
const RAD = Math.PI / 180;
function vector(lat, lon) {
  return [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)];
}
function projectPoint(v, w, h, r, cam) {
  const [x, y, z] = v;
  const a = x * Math.cos(cam.yaw) + z * Math.sin(cam.yaw);
  const b = -x * Math.sin(cam.yaw) + z * Math.cos(cam.yaw);
  const c = y * Math.cos(cam.pitch) - b * Math.sin(cam.pitch);
  const d = y * Math.sin(cam.pitch) + b * Math.cos(cam.pitch);
  const persp = 3.5 / (3.5 - d * 0.6);
  const zz = cam.zoom ?? 1;
  return { x: w / 2 + a * r * persp * zz, y: h / 2 - c * r * persp * zz, z: d, size: persp };
}

// ── Data assembly ────────────────────────────────────────────────────────────

function overviewRegions() {
  const meta = cache.meta;
  if (!meta) return [];
  const scopes = meta.graph.scopes.filter((s) => s.startsWith("co-"));
  const regions = [];
  for (const h of cache.topology?.hubs ?? []) {
    regions.push({ id: `hub:${h.name}`, label: `${h.name} (hub)`, kind: "hub", key: h.name, domain: h.domain });
  }
  for (const s of scopes) {
    // A hub domain is also a project scope (design: "A project can also be a
    // spoke in another domain") — both regions exist, keyed independently.
    regions.push({ id: `region:${s}`, label: s, kind: "fleet", key: s });
  }
  regions.push({ id: "region:root", label: "root (L0)", kind: "base", key: "root" });
  regions.push({ id: "region:common", label: "common", kind: "base", key: "common" });
  return regions;
}

function overviewEdges() {
  if (state.overviewMode === "hub") {
    const rels = (cache.topology?.relations ?? []).filter((r) => r.type === "consumes_domain");
    return rels.map((r) => ({
      from: r.from,
      to: r.to,
      type: "consumes_domain",
      declaredScope: r.declaredScope,
      minimumVersion: r.minimumVersion,
      status: r.status,
    }));
  }
  return (cache.bundles?.bundles ?? []).map((b) => ({
    from: `region:${b.fromScope}`,
    to: `region:${b.toScope}`,
    type: "bundle",
    count: b.count,
    types: b.types,
    status: "evidenced",
  }));
}

function projectSurfaceNodes() {
  const pg = cache.projectGraph;
  if (!pg) return [];
  let nodes = pg.nodes.map((n) => ({
    id: n.id,
    label: n.name ?? n.id,
    kind: n.type === "agent" ? "hub" : n.type === "skill" ? "fleet" : "base",
    version: n.version,
    contentHash: n.contentHash,
    capability: n.capability,
    mirrors: n.mirrors,
  }));
  if (state.evidenceMode === "observed") nodes = nodes.filter((n) => n.version != null);
  if (state.evidenceMode === "declared") {
    const assetIds = new Set((cache.topology?.assets ?? []).map((a) => a.asset));
    nodes = nodes.filter((n) => (n.capability && assetIds.has(n.capability)) || (n.mirrors && n.mirrors.length > 0));
  }
  return nodes;
}

function projectSurfaceEdges(nodes) {
  const pg = cache.projectGraph;
  if (!pg) return [];
  const ids = new Set(nodes.map((n) => n.id));
  let edges = pg.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
  if (state.relation !== "all") edges = edges.filter((e) => e.type === state.relation);
  if (state.localNode && state.direction === "out") edges = edges.filter((e) => e.from === state.localNode);
  if (state.localNode && state.direction === "in") edges = edges.filter((e) => e.to === state.localNode);
  if (state.localNode && state.direction === "all")
    edges = edges.filter((e) => e.from === state.localNode || e.to === state.localNode || !state.localNode);
  if (!state.localNode) return edges.slice(0, 200);
  return edges;
}

function nodeVector(key) {
  return regionVector(`node:${key}`);
}

// ── Rendering ────────────────────────────────────────────────────────────────

function syncTabs() {
  document.querySelectorAll("[data-tab]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.tab === state.tab));
  });
  $("view-explore").hidden = state.tab !== "explore";
  $("view-compare").hidden = state.tab !== "compare";
  $("view-history").hidden = state.tab !== "history";
  $("overview-mode-group").hidden = state.tab !== "explore" || !!state.project;
  $("project-filter-bar").hidden = !state.project;
  $("project-banner").hidden = !state.project;
  if (state.project) {
    $("project-crumb").textContent = T("crumb.project", { project: state.project, snapshot: state.snapshotId ?? "?" });
  }
}
function syncViewButtons() {
  document.querySelectorAll("[data-graph-view]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.graphView === state.graphView));
  });
  document.querySelectorAll("[data-overview-mode]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.overviewMode === state.overviewMode));
  });
  $("canvas-stage").hidden = state.graphView !== "3d";
  $("svg-stage").hidden = state.graphView !== "2d";
  $("table-stage").hidden = state.graphView !== "table";
}

// ── WebGL renderer baseline (design Phase 4) ─────────────────────────────────
// Raw WebGL (no three.js dependency): points for depth-cued dots, lines for
// the sphere rim/grid and edge arcs, with the 2D canvas kept as the fallback
// and as the label overlay target. Scene math (projection, region placement,
// edge bundles, caps) is identical to the Canvas 2D path.
let glRenderer = null;

function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

function initWebGLRenderer() {
  const glCanvas = $("sphere-gl");
  if (!glCanvas) return null;
  let gl = null;
  try {
    gl =
      glCanvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false }) ||
      glCanvas.getContext("experimental-webgl");
  } catch {
    gl = null;
  }
  if (!gl) return null;
  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error("shader: " + gl.getShaderInfoLog(sh));
    return sh;
  };
  const link = (vs, fs) => {
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("link: " + gl.getProgramInfoLog(prog));
    return prog;
  };
  const lineProg = link(
    "attribute vec2 a_pos; attribute vec4 a_color; varying vec4 v_color; void main(){ gl_Position = vec4(a_pos, 0.0, 1.0); v_color = a_color; }",
    "precision mediump float; varying vec4 v_color; void main(){ gl_FragColor = v_color; }",
  );
  const pointProg = link(
    "attribute vec2 a_pos; attribute float a_size; attribute vec4 a_color; varying vec4 v_color; void main(){ gl_Position = vec4(a_pos, 0.0, 1.0); gl_PointSize = a_size; v_color = a_color; }",
    "precision mediump float; varying vec4 v_color; void main(){ vec2 d = gl_PointCoord - vec2(0.5); if (dot(d, d) > 0.25) discard; gl_FragColor = v_color; }",
  );
  return {
    gl,
    canvas: glCanvas,
    labelsCanvas: $("sphere-labels"),
    labelsCtx: $("sphere-labels").getContext("2d"),
    lineProg,
    pointProg,
    lineBuf: gl.createBuffer(),
    pointBuf: gl.createBuffer(),
    lineLoc: { pos: gl.getAttribLocation(lineProg, "a_pos"), color: gl.getAttribLocation(lineProg, "a_color") },
    pointLoc: {
      pos: gl.getAttribLocation(pointProg, "a_pos"),
      size: gl.getAttribLocation(pointProg, "a_size"),
      color: gl.getAttribLocation(pointProg, "a_color"),
    },
  };
}

function drawLabelsOverlay(w, h, ratio, sceneDots, focusId, edgeLabels) {
  const lc = glRenderer.labelsCanvas,
    lctx = glRenderer.labelsCtx;
  const pw = Math.round(w * ratio),
    ph = Math.round(h * ratio);
  if (lc.width !== pw || lc.height !== ph) {
    lc.width = pw;
    lc.height = ph;
  }
  lctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  lctx.clearRect(0, 0, w, h);
  lctx.font = "600 12px system-ui";
  let labeled = 0;
  const labelBudget = 16;
  for (const n of sceneDots) {
    const active = n.id === focusId;
    const far = n.z < -0.25;
    const shouldLabel = active || n.id === hovered || (!far && labeled < labelBudget && (n.kind === "hub" || focusId));
    if (!shouldLabel) continue;
    labeled++;
    const width = lctx.measureText(n.label).width;
    const left = Math.max(6, Math.min(n.x + 10, w - width - 14));
    lctx.fillStyle = "#111924ec";
    lctx.fillRect(left - 5, n.y - 20, width + 10, 18);
    lctx.fillStyle = "#f1f6ff";
    lctx.fillText(n.label, left, n.y - 7);
  }
  if (edgeLabels.length) {
    lctx.font = "600 11px system-ui";
    lctx.fillStyle = "#cfe3ff";
    for (const el of edgeLabels) lctx.fillText(el.text, el.x, el.y);
  }
}

function drawWebGL() {
  if (!glRenderer) return draw2D();
  if (state.tab !== "explore" || state.graphView !== "3d") return;
  const gl = glRenderer.gl,
    glCanvas = glRenderer.canvas;
  const rect = glCanvas.getBoundingClientRect();
  const w = rect.width,
    h = rect.height;
  if (!w || !h) return;
  const ratio = Math.min(2, devicePixelRatio || 1);
  const pw = Math.round(w * ratio),
    ph = Math.round(h * ratio);
  if (glCanvas.width !== pw || glCanvas.height !== ph) {
    glCanvas.width = pw;
    glCanvas.height = ph;
  }
  gl.viewport(0, 0, pw, ph);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  const isProject = !!state.project;
  const cam = state.camera;
  const r = Math.min(w * 0.34, h * 0.39);
  const P = (v) => projectPoint(v, w, h, r, cam);
  const clip = (p) => [(p.x / w) * 2 - 1, 1 - (p.y / h) * 2];

  const lineVerts = [];
  const addPolyline = (pts, rgb, alpha) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      for (const p of [pts[i], pts[i + 1]]) {
        const [cx, cy] = clip(p);
        lineVerts.push(cx, cy, rgb[0], rgb[1], rgb[2], alpha);
      }
    }
  };
  // rim + grid (same geometry as the Canvas 2D path)
  const rimPts = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    rimPts.push({ x: w / 2 + Math.cos(a) * r, y: h / 2 + Math.sin(a) * r });
  }
  addPolyline(rimPts, [0.573, 0.722, 0.894], 0.16);
  for (const lat of [-30, 0, 30]) {
    const pts = [];
    for (let i = 0; i <= 48; i++) pts.push(P(vector(lat, i * 7.5 - 180)));
    addPolyline(pts, [0.471, 0.6, 0.737], 0.09);
  }

  const regions = isProject
    ? projectSurfaceNodes().map((n) => ({ ...n, vec: nodeVector(n.id) }))
    : overviewRegions().map((rg) => ({ ...rg, vec: regionVector(rg.id) }));
  const byId = new Map(regions.map((n) => [n.id, n]));
  const edges = isProject ? projectSurfaceEdges(regions) : overviewEdges();
  const focusId = isProject ? state.localNode : state.selected;
  let visibleEdges = edges.filter((e) => !focusId || e.from === focusId || e.to === focusId);
  if (!focusId && !isProject && visibleEdges.length > 24) {
    visibleEdges = [...visibleEdges].sort((a, b) => (b.count ?? 0) - (a.count ?? 0)).slice(0, 24);
  }
  const edgeLabels = [];
  for (const e of visibleEdges) {
    const a = byId.get(e.from),
      b = byId.get(e.to);
    if (!a || !b) continue;
    const arc = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const p = a.vec.map((x, j) => x * (1 - t) + b.vec[j] * t);
      const norm = Math.hypot(p[0], p[1], p[2]) || 1;
      const lift = 1 + 0.12 * Math.sin(Math.PI * t);
      arc.push(p.map((x) => (x * lift) / norm));
    }
    const pts = arc.map(P);
    const isDelegation = e.type === "delegation_route";
    const col = isDelegation ? [1, 0.741, 0.525] : e.type === "bundle" ? [0.537, 0.808, 0.741] : [0.616, 0.922, 0.851];
    addPolyline(pts, col, isDelegation ? 0.38 : e.type === "bundle" ? 0.61 : 0.66);
    if (focusId) {
      const m = pts[12],
        n2 = pts[13] ?? pts[11];
      const dx = n2.x - m.x,
        dy = n2.y - m.y,
        len = Math.hypot(dx, dy) || 1;
      const ux = dx / len,
        uy = dy / len;
      const fromSel = e.from === focusId;
      const dirX = fromSel ? ux : -ux,
        dirY = fromSel ? uy : -uy;
      const tri = [
        { x: m.x + dirX * 7, y: m.y + dirY * 7 },
        { x: m.x - dirX * 5 - dirY * 4, y: m.y - dirY * 5 + dirX * 4 },
        { x: m.x - dirX * 5 + dirY * 4, y: m.y - dirY * 5 - dirX * 4 },
      ];
      addPolyline([...tri, tri[0]], col, 0.9);
      if (e.type && e.count) edgeLabels.push({ x: m.x + 8, y: m.y - 6, text: `${e.count}` });
    }
  }
  if (lineVerts.length) {
    gl.useProgram(glRenderer.lineProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, glRenderer.lineBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lineVerts), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(glRenderer.lineLoc.pos);
    gl.vertexAttribPointer(glRenderer.lineLoc.pos, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(glRenderer.lineLoc.color);
    gl.vertexAttribPointer(glRenderer.lineLoc.color, 4, gl.FLOAT, false, 24, 8);
    gl.drawArrays(gl.LINES, 0, lineVerts.length / 6);
    gl.disableVertexAttribArray(glRenderer.lineLoc.color);
  }

  // Depth-sorted dots (same ordering/size/alpha rules as Canvas 2D).
  dots = regions
    .map((n) => ({ ...n, ...P(n.vec) }))
    .filter((n) => Number.isFinite(n.x) && Number.isFinite(n.y))
    .sort((a, b) => a.z - b.z);
  const pointVerts = [];
  for (const n of dots) {
    const active = n.id === focusId;
    const radius = (active ? 4.2 : n.kind === "hub" ? 3.1 : 2.4) * (0.75 + 0.5 * ((n.z + 1) / 2));
    const alpha = active ? 1 : 0.5 + 0.42 * ((n.z + 1) / 2);
    const col = hexToRgb(kindColor(n.kind));
    const [cx, cy] = clip(n);
    if (active) pointVerts.push(cx, cy, (radius + 4) * 2 * ratio, col[0], col[1], col[2], 0.55);
    pointVerts.push(cx, cy, radius * 2 * ratio, col[0], col[1], col[2], alpha);
    n.r = radius;
  }
  if (pointVerts.length) {
    gl.useProgram(glRenderer.pointProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, glRenderer.pointBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pointVerts), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(glRenderer.pointLoc.pos);
    gl.vertexAttribPointer(glRenderer.pointLoc.pos, 2, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(glRenderer.pointLoc.size);
    gl.vertexAttribPointer(glRenderer.pointLoc.size, 1, gl.FLOAT, false, 28, 8);
    gl.enableVertexAttribArray(glRenderer.pointLoc.color);
    gl.vertexAttribPointer(glRenderer.pointLoc.color, 4, gl.FLOAT, false, 28, 12);
    gl.drawArrays(gl.POINTS, 0, pointVerts.length / 7);
    gl.disableVertexAttribArray(glRenderer.pointLoc.size);
    gl.disableVertexAttribArray(glRenderer.pointLoc.color);
  }
  drawLabelsOverlay(w, h, ratio, dots, focusId, edgeLabels);
}

function draw() {
  if (state.renderer === "webgl" && glRenderer) return drawWebGL();
  return draw2D();
}

(function initRendererMode() {
  const override = new URLSearchParams(location.search).get("renderer");
  if (override !== "2d") {
    try {
      glRenderer = initWebGLRenderer();
    } catch (err) {
      console.warn("WebGL renderer unavailable — falling back to Canvas 2D:", err);
      glRenderer = null;
    }
  }
  state.renderer = glRenderer ? "webgl" : "canvas2d";
  if (glRenderer) {
    $("sphere-gl").hidden = false;
    $("sphere-labels").hidden = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
})();

function draw2D() {
  if (state.tab !== "explore" || state.graphView !== "3d") return;
  const rect = canvas.getBoundingClientRect();
  const w = rect.width,
    h = rect.height;
  if (!w || !h) return;
  const ratio = Math.min(2, devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const isProject = !!state.project;
  const cam = state.camera;
  const r = Math.min(w * 0.34, h * 0.39);
  const P = (v) => projectPoint(v, w, h, r, cam);

  // Faint sphere rim + grid.
  const rim = ctx.createRadialGradient(w / 2, h / 2, r * 0.76, w / 2, h / 2, r * 1.02);
  rim.addColorStop(0, "#8aabc000");
  rim.addColorStop(0.92, "#8aabc011");
  rim.addColorStop(1, "#8aabc000");
  ctx.fillStyle = rim;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, r * 1.02, 0, 2 * Math.PI);
  ctx.fill();
  ctx.strokeStyle = "#92b8e429";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, r, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.strokeStyle = "#7899bc18";
  for (const lat of [-30, 0, 30]) {
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const p = P(vector(lat, i * 7.5 - 180));
      i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
    }
    ctx.stroke();
  }

  const regions = isProject
    ? projectSurfaceNodes().map((n) => ({ ...n, vec: nodeVector(n.id) }))
    : overviewRegions().map((rg) => ({ ...rg, vec: regionVector(rg.id) }));
  const byId = new Map(regions.map((n) => [n.id, n]));
  const edges = isProject ? projectSurfaceEdges(regions) : overviewEdges();

  // Focus rules: when something is selected, only its edges stay prominent.
  // Unfocused Structure view caps visible bundle arcs (design: cap visible links).
  const focusId = isProject ? state.localNode : state.selected;
  let visibleEdges = edges.filter((e) => !focusId || e.from === focusId || e.to === focusId);
  if (!focusId && !isProject && visibleEdges.length > 24) {
    visibleEdges = [...visibleEdges].sort((a, b) => (b.count ?? 0) - (a.count ?? 0)).slice(0, 24);
  }

  ctx.lineWidth = 1;
  for (const e of visibleEdges) {
    const a = byId.get(e.from),
      b = byId.get(e.to);
    if (!a || !b) continue;
    const A = P(a.vec),
      B = P(b.vec);
    const arc = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const p = a.vec.map((x, j) => x * (1 - t) + b.vec[j] * t);
      const norm = Math.hypot(p[0], p[1], p[2]) || 1;
      const lift = 1 + 0.12 * Math.sin(Math.PI * t);
      arc.push(p.map((x) => (x * lift) / norm));
    }
    const pts = arc.map(P);
    const isDelegation = e.type === "delegation_route";
    ctx.strokeStyle = isDelegation ? "#ffbd8660" : e.type === "bundle" ? "#89cebd9c" : "#9debd9aa";
    ctx.setLineDash(isDelegation || e.type === "requires" ? [5, 4] : []);
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    // Direction marker at the midpoint of the focused edge.
    if (focusId) {
      const m = pts[12];
      const n = pts[13] ?? pts[11];
      const dx = n.x - m.x,
        dy = n.y - m.y,
        len = Math.hypot(dx, dy) || 1;
      const ux = dx / len,
        uy = dy / len;
      const fromSel = e.from === focusId;
      const dirX = fromSel ? ux : -ux,
        dirY = fromSel ? uy : -uy;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.moveTo(m.x + dirX * 7, m.y + dirY * 7);
      ctx.lineTo(m.x - dirX * 5 - dirY * 4, m.y - dirY * 5 + dirX * 4);
      ctx.lineTo(m.x - dirX * 5 + dirY * 4, m.y - dirY * 5 - dirX * 4);
      ctx.closePath();
      ctx.fill();
      if (e.type && e.count) {
        ctx.font = "600 11px system-ui";
        ctx.fillStyle = "#cfe3ff";
        ctx.fillText(`${e.count}`, m.x + 8, m.y - 6);
      }
    }
  }

  // Depth-sorted dots with depth-cued size/opacity.
  dots = regions
    .map((n) => ({ ...n, ...P(n.vec) }))
    .filter((n) => Number.isFinite(n.x) && Number.isFinite(n.y))
    .sort((a, b) => a.z - b.z);
  const labelBudget = 16;
  let labeled = 0;
  for (const n of dots) {
    const active =
      n.id === focusId || (!isProject && state.selected === n.id) || (isProject && state.localNode === n.id);
    const radius = (active ? 4.2 : n.kind === "hub" ? 3.1 : 2.4) * (0.75 + 0.5 * ((n.z + 1) / 2));
    const alpha = active ? 1 : 0.5 + 0.42 * ((n.z + 1) / 2);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = kindColor(n.kind);
    ctx.shadowBlur = active ? 11 : 5;
    ctx.shadowColor = ctx.fillStyle;
    ctx.beginPath();
    ctx.arc(n.x, n.y, radius, 0, 2 * Math.PI);
    ctx.fill();
    ctx.shadowBlur = 0;
    if (active) {
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(n.x, n.y, radius + 4, 0, 2 * Math.PI);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    n.r = radius;
    const far = n.z < -0.25;
    const shouldLabel = active || n.id === hovered || (!far && labeled < labelBudget && (n.kind === "hub" || focusId));
    if (shouldLabel) {
      labeled++;
      const width = ctx.measureText(n.label).width;
      const left = Math.max(6, Math.min(n.x + 10, w - width - 14));
      ctx.fillStyle = "#111924ec";
      ctx.fillRect(left - 5, n.y - 20, width + 10, 18);
      ctx.fillStyle = "#f1f6ff";
      ctx.fillText(n.label, left, n.y - 7);
    }
  }
}

function render2d() {
  const stage = $("svg-stage");
  if (state.tab !== "explore" || state.graphView !== "2d") {
    stage.hidden = true;
    return;
  }
  const isProject = !!state.project;
  const focusId = isProject ? state.localNode : state.selected;
  let rows = [];
  let caption = "";
  if (isProject) {
    const nodes = projectSurfaceNodes();
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const edges = projectSurfaceEdges(nodes);
    const focusIds = focusId
      ? new Set([
          focusId,
          ...edges.filter((e) => e.from === focusId || e.to === focusId).flatMap((e) => [e.from, e.to]),
        ])
      : new Set(nodes.slice(0, 40).map((n) => n.id));
    const shown = nodes.filter((n) => focusIds.has(n.id));
    rows = { nodes: shown, edges: edges.filter((e) => focusIds.has(e.from) && focusIds.has(e.to)) };
    caption = focusId ? T("caption.2d.project", { focus: focusId }) : T("caption.2d.project.default");
  } else {
    const regions = overviewRegions();
    const edges = overviewEdges();
    const focusIds = focusId
      ? new Set([
          focusId,
          ...edges.filter((e) => e.from === focusId || e.to === focusId).flatMap((e) => [e.from, e.to]),
        ])
      : new Set(regions.map((r) => r.id));
    rows = {
      nodes: regions.filter((r) => focusIds.has(r.id)),
      edges: edges.filter((e) => focusIds.has(e.from) && focusIds.has(e.to)),
    };
    caption = focusId ? T("caption.2d.overview", { focus: focusId }) : T("caption.2d.overview.all");
  }
  const nodes = rows.nodes;
  const R = 200,
    CX = 340,
    CY = 230;
  const pos = new Map(
    nodes.map((n, i) => {
      const ang = (2 * Math.PI * i) / Math.max(1, nodes.length) - Math.PI / 2;
      return [n.id, { x: CX + R * Math.cos(ang), y: CY + R * Math.sin(ang) }];
    }),
  );
  const edgeMarkup = rows.edges
    .map((e) => {
      const a = pos.get(e.from),
        b = pos.get(e.to);
      if (!a || !b) return "";
      const dx = b.x - a.x,
        dy = b.y - a.y,
        len = Math.hypot(dx, dy) || 1;
      const ux = dx / len,
        uy = dy / len;
      const ex = b.x - ux * 26,
        ey = b.y - uy * 26;
      const label = e.count ? `${e.type} ×${e.count}` : e.type;
      return `<line x1="${a.x}" y1="${a.y}" x2="${ex}" y2="${ey}" stroke="#9debd9aa" stroke-width="1.4" marker-end="url(#arrow)"></line>
      <text x="${(a.x + ex) / 2 + ux * 10}" y="${(a.y + ey) / 2 + uy * 10}" font-size="10.5" fill="#cfe3ff">${esc(label)}</text>`;
    })
    .join("");
  const nodeMarkup = nodes
    .map((n) => {
      const p = pos.get(n.id);
      const active = n.id === focusId;
      return `<g data-node="${esc(n.id)}" role="button" tabindex="0" aria-pressed="${active}" aria-label="${esc(n.label || n.id)}">
      <circle cx="${p.x}" cy="${p.y}" r="${active ? 9 : 6}" fill="${kindColor(n.kind)}" stroke="${active ? "#fff" : "#313a4d"}" stroke-width="${active ? 2.5 : 1}"></circle>
      <text x="${p.x + 12}" y="${p.y + 4}" font-size="12" fill="#f1f6ff">${esc(n.label || n.id)}</text>
      ${n.version ? `<text x="${p.x + 12}" y="${p.y + 18}" font-size="10" fill="#b1bdd4">v${esc(n.version)}</text>` : ""}
    </g>`;
    })
    .join("");
  stage.innerHTML = `<p class="muted stage-caption">${esc(caption)}</p>
    <svg viewBox="0 0 680 460" role="img" aria-label="${esc(T("svg.2d.aria"))}">
      <defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#9debd9"></path></marker></defs>
      ${edgeMarkup}${nodeMarkup}
    </svg>`;
  stage.querySelectorAll("[data-node]").forEach((g) => {
    const id = g.getAttribute("data-node");
    const activate = () => {
      selectItem(id);
    };
    g.addEventListener("click", activate);
    g.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        activate();
      }
    });
  });
}

function renderTable() {
  const stage = $("table-stage");
  if (state.tab !== "explore" || state.graphView !== "table") {
    stage.hidden = true;
    return;
  }
  const isProject = !!state.project;
  let rows = [];
  let head = "";
  if (isProject) {
    const nodes = projectSurfaceNodes();
    const edges = projectSurfaceEdges(nodes);
    head = `<tr><th>${esc(T("table.col.from"))}</th><th>${esc(T("table.col.relationship"))}</th><th>${esc(T("table.col.to"))}</th><th>${esc(T("table.col.source"))}</th></tr>`;
    rows = edges.map((e) => ({ from: e.from, type: e.type, to: e.to, source: e.source ?? T("table.source.graph") }));
  } else if (state.overviewMode === "hub") {
    head = `<tr><th>${esc(T("table.col.from"))}</th><th>${esc(T("table.col.relationship"))}</th><th>${esc(T("table.col.to"))}</th><th>${esc(T("table.col.declaredScope"))}</th><th>${esc(T("table.col.minimum"))}</th><th>${esc(T("table.col.status"))}</th></tr>`;
    rows = overviewEdges().map((e) => ({
      from: e.from,
      type: e.type,
      to: e.to,
      extra: `${statusText(e.declaredScope)} ≥${e.minimumVersion ?? T("value.unknown")}`,
      source: statusText(e.status),
    }));
  } else {
    head = `<tr><th>${esc(T("table.col.fromScope"))}</th><th>${esc(T("table.col.toScope"))}</th><th>${esc(T("table.col.edges"))}</th><th>${esc(T("table.col.types"))}</th><th>${esc(T("table.col.sample"))}</th></tr>`;
    rows = (cache.bundles?.bundles ?? []).map((b) => ({
      from: b.fromScope,
      type: T("table.bundle", { count: b.count }),
      to: b.toScope,
      extra: Object.entries(b.types)
        .map(([t, c]) => `${t}:${c}`)
        .join(", "),
      source: b.sampleEdges[0]?.type ?? "",
    }));
  }
  stage.innerHTML = `<div class="tablewrap"><table><thead>${head}</thead><tbody>${
    rows.length
      ? rows
          .map(
            (r) =>
              `<tr><td><button data-node="${esc(r.from)}" aria-pressed="${r.from === (state.project ? state.localNode : state.selected)}">${esc(r.from)}</button></td><td>${esc(r.type)}</td><td><button data-node="${esc(r.to)}" aria-pressed="${r.to === (state.project ? state.localNode : state.selected)}">${esc(r.to)}</button></td><td class="wrap">${esc(r.extra ?? r.source ?? "")}</td>${isProject ? `<td class="wrap">${esc(r.source)}</td>` : ""}</tr>`,
          )
          .join("")
      : `<tr><td colspan="5">${esc(T("table.empty.relationships"))}</td></tr>`
  }</tbody></table></div>`;
  stage.querySelectorAll("[data-node]").forEach((b) => {
    b.addEventListener("click", () => selectItem(b.getAttribute("data-node")));
  });
}

function renderLegend() {
  const legend = $("graph-legend");
  const rendererName = state.renderer === "webgl" ? "WebGL" : "Canvas 2D";
  const motionLabel = state.motionEnabled ? T("motion.pause") : T("motion.play");
  const orbitButtons = `<button data-motion type="button">${esc(motionLabel)}</button>
      <button data-orbit="left" aria-label="${esc(T("orbit.left"))}">←</button><button data-orbit="right" aria-label="${esc(T("orbit.right"))}">→</button>
      <button data-orbit="up" aria-label="${esc(T("orbit.up"))}">↑</button><button data-orbit="down" aria-label="${esc(T("orbit.down"))}">↓</button>
      <button data-orbit="in" aria-label="${esc(T("orbit.in"))}">+</button><button data-orbit="out" aria-label="${esc(T("orbit.out"))}">−</button>
      <button data-orbit="reset" type="button">${esc(T("orbit.reset"))}</button>`;
  const rendererSpan = `<span class="muted" data-renderer>${esc(T("legend.renderer", { renderer: rendererName }))}</span>`;
  if (state.project) {
    legend.innerHTML = `<span class="dot-hub">● ${esc(T("legend.agent"))}</span><span class="dot-fleet">● ${esc(T("legend.skill"))}</span><span class="dot-base">● ${esc(T("legend.other"))}</span>
      <span>${esc(T("legend.selectedLinks"))}</span>${rendererSpan}
      ${orbitButtons}`;
  } else {
    const modeNote =
      state.overviewMode === "hub"
        ? `<span>${esc(T("legend.solidLinks"))}</span><span class='unavailable'>${esc(T("legend.delegationUnavailable"))}</span>`
        : `<span>${esc(T("legend.arcs"))}</span>`;
    legend.innerHTML = `<span class="dot-hub">● ${esc(T("legend.hub"))}</span><span class="dot-fleet">● ${esc(T("legend.fleetProject"))}</span><span class="dot-base">● ${esc(T("legend.rootCommon"))}</span>${rendererSpan}
      ${modeNote}
      ${orbitButtons}`;
  }
}

function renderList() {
  const list = $("node-list");
  const title = $("list-title");
  const caption = $("list-caption");
  const isProject = !!state.project;
  const focusId = isProject ? state.localNode : state.selected;
  let items = [];
  if (isProject) {
    let nodes = projectSurfaceNodes();
    if (state.localNode) {
      const ids = new Set(projectSurfaceEdges(nodes).flatMap((e) => [e.from, e.to]));
      nodes = nodes.filter((n) => ids.has(n.id));
    }
    items = nodes.slice(0, 150).map((n) => ({ id: n.id, label: UIUtils.nodeListEntryLabel(n), kind: n.kind }));
    title.textContent = T("list.nodes", {
      shown: items.length,
      totalPart: nodes.length > 150 ? T("list.nodes.of", { total: nodes.length }) : "",
    });
    caption.textContent = T("list.caption.project");
  } else {
    items = overviewRegions().map((r) => ({ id: r.id, label: r.label, kind: r.kind }));
    title.textContent = T("list.title.regions");
    caption.textContent = T("list.caption.regions");
  }
  list.innerHTML =
    items
      .map(
        (n) =>
          `<button data-node="${esc(n.id)}" aria-pressed="${n.id === focusId}"><span class="${n.kind === "hub" ? "dot-hub" : n.kind === "fleet" ? "dot-fleet" : "dot-base"}">●</span> ${esc(n.label)}</button>`,
      )
      .join("") || `<p class="muted">${esc(T("list.empty"))}</p>`;
  list.querySelectorAll("[data-node]").forEach((b) => {
    b.addEventListener("click", () => selectItem(b.getAttribute("data-node"), { fromList: true }));
  });
}

// Relation lists render as native collapsible groups (details/summary —
// keyboard-operable, no JS) so long evidence does not stretch the panel:
// each group shows its type and count collapsed; expanding reveals compact
// one-line rows (capped per group with an explicit "more" note).
function relationGroups(rows, keyFn, lineFn, perGroupCap = 5) {
  const groups = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return [...groups.entries()]
    .map(([k, list]) => {
      const lines = list.slice(0, perGroupCap).map(lineFn).join("");
      const more =
        list.length > perGroupCap
          ? `<div class="rel-more">${esc(T("rel.more", { n: list.length - perGroupCap }))}</div>`
          : "";
      return `<details class="rel-group"><summary><span class="rel-type">${esc(k)}</span><span class="rel-count">${list.length}</span></summary>${lines}${more}</details>`;
    })
    .join("");
}
const regionRelLine = (r) =>
  `<div class="rel-line">${esc(r.to)}${r.minimumVersion ? esc(T("rel.minScope", { v: r.minimumVersion, scope: statusText(r.declaredScope) })) : ""} · <span class="${r.status === "evidenced" ? "pill ok" : "pill warn"}">${esc(statusText(r.status))}</span>${r.evidence?.reason ? `<br><small>${esc(r.evidence.reason)}</small>` : ""}</div>`;
const nodeRelLine = (r) =>
  `<div class="rel-line">${esc(r.other)}${r.source ? esc(T("rel.source", { s: r.source })) : ""}</div>`;
const hubRelLine = (r) =>
  `<div class="rel-line">${esc(r.to)}${esc(T("rel.minScope", { v: r.minimumVersion ?? T("value.unknown"), scope: statusText(r.declaredScope) }))} · <span class="pill ${r.status === "evidenced" ? "ok" : "warn"}">${esc(statusText(r.status))}</span></div>`;

function regionEvidenceHtml(regionId) {
  const isHub = regionId.startsWith("hub:");
  const key = regionId.split(":").slice(1).join(":");
  const proj = cache.meta?.fleet ?? {};
  const relations = (cache.topology?.relations ?? []).filter((r) => r.from === regionId || r.to === regionId);
  const manifest = cache.topology?.manifests?.find?.((m) => m.variant === key);
  const projectionStatus = cache.meta?.sourceCoverage?.find((s) => s.key === "project-projections");
  const parts = [];
  parts.push(
    `<small class="${isHub ? "dot-hub" : "dot-fleet"}">${isHub ? esc(T("evidence.type.hub")) : key.startsWith("co-") ? esc(T("evidence.type.fleetProject")) : esc(T("evidence.type.baseRegion"))}</small><h2>${esc(key)}</h2>`,
  );
  if (isHub) {
    const hub = (cache.topology?.hubs ?? []).find((h) => `hub:${h.name}` === regionId);
    if (hub) {
      parts.push(`<p class="muted">${esc(T("evidence.hub.forDomain", { domain: hub.domain }))}</p>`);
      parts.push(`<div>${hub.capabilities.map((c) => `<span class="pill">${esc(c)}</span>`).join("")}</div>`);
    }
  } else if (key === "root" || key === "common") {
    parts.push(`<p class="muted">${esc(T("evidence.baseLayer"))}</p>`);
  }
  if (manifest) {
    parts.push(`<div class="section"><h3>${esc(T("evidence.manifest.title"))}</h3><dl class="kv">
      <dt>variant.json</dt><dd>${esc(manifest.relativePath)} (${esc(statusText(manifest.status))})</dd>
      <dt>${esc(T("evidence.manifest.declaredConsumption"))}</dt><dd>${manifest.hubConsumes?.length ? manifest.hubConsumes.map((c) => esc(T("evidence.manifest.domainScoped", { domain: c.domain, version: c.minimumVersion }))).join("; ") : esc(T("evidence.manifest.noneDeclared"))}</dd>
    </dl></div>`);
  }
  if (relations.length) {
    parts.push(
      `<div class="section"><h3>${esc(T("evidence.typedRelations", { count: relations.length }))}</h3>${relationGroups(relations, (r) => r.type, regionRelLine)}</div>`,
    );
  } else {
    parts.push(
      `<div class="section"><h3>${esc(T("evidence.typedRelations.plain"))}</h3>${unavailableHtml(T("evidence.noRelations"))}</div>`,
    );
  }
  parts.push(
    `<div class="section"><h3>${esc(T("evidence.observedProjection"))}</h3>${
      projectionStatus
        ? `<p class="muted">${esc(projectionStatus.note ?? "")} ${esc(T("evidence.sourceStatus", { status: statusText(projectionStatus.status) }))}</p>`
        : unavailableHtml(T("evidence.noProjectionSource"))
    }</div>`,
  );
  parts.push(
    `<div class="section"><h3>${esc(T("evidence.fleetMembership"))}</h3><p class="muted">${esc(proj.note ?? T("evidence.unavailable"))}</p></div>`,
  );
  return parts.join("");
}

function renderEvidence() {
  const panel = $("evidence");
  const focusId = state.project ? state.localNode : state.selected;
  if (state.project && !state.localNode) {
    const pg = cache.projectGraph;
    panel.innerHTML = `<small class="dot-fleet">${esc(T("evidence.fleetProject", { project: state.project }))}</small><h2>${esc(T("evidence.projectGraph"))}</h2>
      <p class="muted">${esc(T("evidence.projectGraph.desc"))}</p>
      <div class="section"><h3>${esc(T("evidence.scopeFacts"))}</h3><dl class="kv">
        <dt>${esc(T("evidence.nodes"))}</dt><dd>${pg ? pg.nodeCount : esc(T("evidence.unavailable"))}</dd>
        <dt>${esc(T("evidence.edges"))}</dt><dd>${pg ? pg.edgeCount : esc(T("evidence.unavailable"))}</dd>
        <dt>${esc(T("evidence.projection"))}</dt><dd><span class="pill ${pg?.status === "loaded" ? "ok" : "warn"}">${esc(statusText(pg?.status ?? "unknown"))}</span></dd>
      </dl></div>
      ${pg?.unavailable?.length ? `<div class="section"><h3>${esc(T("evidence.unavailable"))}</h3>${pg.unavailable.map((u) => `<p class="unavailable">⚠︎ ${esc(u)}</p>`).join("")}</div>` : ""}
      <div class="section"><h3>${esc(T("evidence.declaredHubRelations"))}</h3>${
        pg?.hubRelations?.length
          ? relationGroups(pg.hubRelations, (r) => r.type, hubRelLine)
          : unavailableHtml(T("evidence.noHubRelations"))
      }</div>`;
    return;
  }
  if (!focusId) {
    panel.innerHTML = `<h2>${esc(T("evidence.panel"))}</h2><p class="muted">${esc(T("evidence.panel.desc"))}</p>
      ${unavailableHtml(T("evidence.nothingSelected"))}`;
    return;
  }
  if (!state.project) {
    panel.innerHTML = regionEvidenceHtml(focusId);
    return;
  }
  const d = cache.nodeDetail;
  if (!d || d.id !== focusId) {
    panel.innerHTML = `<h2>${esc(focusId)}</h2><p class="muted">${esc(T("evidence.loadingDetail"))}</p>`;
    return;
  }
  const parts = [];
  parts.push(
    `<small class="${d.type === "agent" ? "dot-hub" : "dot-fleet"}">${esc(T("node.scope", { type: d.type, scope: d.scope ?? T("value.unknown") }))}</small><h2>${esc(d.name ?? d.id)}</h2>`,
  );
  parts.push(`<dl class="kv">
    <dt>${esc(T("kv.scopedId"))}</dt><dd>${esc(d.id)}</dd>
    <dt>${esc(T("kv.version"))}</dt><dd>${d.version ? esc(d.version) : `<span class="unavailable">${esc(T("value.unknown"))}</span>`}</dd>
    <dt>${esc(T("kv.contentHash"))}</dt><dd>${d.contentHash ? esc(d.contentHash) : `<span class="unavailable">${esc(T("value.unknownComparison"))}</span>`}</dd>
    <dt>${esc(T("kv.layer"))}</dt><dd>${esc(d.layer)}</dd>
    <dt>${esc(T("kv.capability"))}</dt><dd>${d.capability ? esc(d.capability) : "n/a"}</dd>
    <dt>${esc(T("kv.degree"))}</dt><dd>${esc(T("value.inOut", { in: d.inDegree, out: d.outDegree }))}</dd>
  </dl>`);
  if (d.declared) {
    parts.push(
      `<div class="section"><h3>${esc(T("evidence.registryDeclarations"))}</h3>${d.declared
        .map(
          (x) =>
            `<div class="kv"><dt>${esc(x.asset)}</dt><dd>${esc(T("evidence.domain", { domain: x.domain }))}${x.minimumVersion ? esc(T("rel.min", { v: x.minimumVersion })) : ""} · ${esc(statusText(x.status))}</dd></div>`,
        )
        .join("")}</div>`,
    );
  }
  parts.push(
    `<div class="section"><h3>${esc(T("evidence.observedStatus"))}</h3><p><span class="pill ${d.observedStatus === "present" ? "ok" : "warn"}">${esc(statusText(d.observedStatus))}</span></p></div>`,
  );
  if (d.unavailable.length) {
    parts.push(
      `<div class="section"><h3>${esc(T("evidence.unavailable"))}</h3>${d.unavailable.map((u) => `<p class="unavailable">⚠︎ ${esc(u)}</p>`).join("")}</div>`,
    );
  }
  parts.push(
    `<div class="section"><h3>${esc(T("evidence.typedRelationships"))}</h3>${
      d.relations.length
        ? relationGroups(
            d.relations,
            (r) => `${r.direction === "in" ? T("rel.in") : T("rel.out")} ${r.type}`,
            nodeRelLine,
          )
        : unavailableHtml(T("evidence.noRelationships"))
    }</div>`,
  );
  const mirrors = d.mirrors.length ? d.mirrors : [];
  parts.push(`<div class="section"><h3>${esc(T("evidence.sourceEvidence"))}</h3>
    ${d.evidence.map((e) => `<div class="kv"><dt>${esc(e.source)}</dt><dd>${e.relativePath ? `<a href="/api/source?path=${encodeURIComponent(e.relativePath)}" target="_blank" rel="noopener">${esc(e.relativePath)}</a>` : esc(T("evidence.none"))}<br><small>${esc(e.detail)}</small></dd></div>`).join("")}
    ${mirrors.length ? `<h3>${esc(T("evidence.mirrorPaths"))}</h3>${mirrors.map((m) => `<div><a href="/api/source?path=${encodeURIComponent(m)}" target="_blank" rel="noopener">${esc(m)}</a></div>`).join("")}` : ""}
  </div>`);
  panel.innerHTML = parts.join("");
}

function renderCompare() {
  if (state.tab !== "compare") return;
  const data = cache.compare;
  const table = $("compare-table");
  const thead = table.querySelector("thead");
  const tbody = table.querySelector("tbody");
  if (!data) {
    thead.innerHTML = "";
    tbody.innerHTML = `<tr><td colspan="3">${esc(T("compare.loading"))}</td></tr>`;
    return;
  }
  const projects = data.projects;
  thead.innerHTML = `<tr><th class="wrap">${esc(T("compare.col.capability"))}</th><th>${esc(T("compare.col.type"))}</th>${projects
    .map(
      (p) =>
        `<th class="wrap">${esc(p)} <span class="pill ${data.projectProjections[p] === "loaded" ? "ok" : "warn"}">${esc(statusText(data.projectProjections[p]))}</span></th>`,
    )
    .join("")}</tr>`;
  tbody.innerHTML =
    data.rows.items
      .map((row) => {
        const cells = row.cells
          .map((c) => {
            const cls = c.status === "present" ? "ok" : c.status === "absent" ? "" : "warn";
            const detail =
              c.status === "present"
                ? `v${c.version ? esc(c.version) : esc(T("value.unknown"))}${c.contentHash ? ` · ${esc(c.contentHash)}` : ` · <span class="unavailable">${esc(T("compare.hashUnknown"))}</span>`}${c.declaredMinimumVersion ? `<br><small>${esc(c.comparisonDetail)}</small>` : ""}`
                : `<small>${esc(c.comparisonDetail)}</small>`;
            return `<td><span class="pill ${cls}">${esc(statusText(c.status))}</span><br>${detail}<br><button data-cap="${esc(row.capability)}" data-node="${c.nodeId ? esc(c.nodeId) : ""}" aria-label="${esc(T("compare.showEvidence", { capability: row.capability, project: c.project }))}">${esc(T("compare.evidenceBtn"))}</button></td>`;
          })
          .join("");
        const canon = row.canonical.nodeId
          ? `<button data-node="${esc(row.canonical.nodeId)}">${esc(row.canonical.nodeId)}${row.canonical.version ? ` v${esc(row.canonical.version)}` : ""}</button>`
          : `<span class="unavailable">${esc(T("compare.noCanonical"))}</span>`;
        return `<tr><th scope="row" class="wrap">${esc(row.capability)}</th><td>${esc(row.type)}</td>${cells}<td>${canon}</td></tr>`;
      })
      .join("") || `<tr><td colspan="${projects.length + 3}">${esc(T("compare.noMatches"))}</td></tr>`;
  $("compare-paging").textContent = T("compare.paging", {
    page: data.rows.page,
    total: data.rows.total,
    perPage: data.rows.perPage,
  });
  tbody.querySelectorAll("button[data-node]").forEach((b) => {
    b.addEventListener("click", () => {
      const id = b.getAttribute("data-node");
      if (id) {
        state.tab = "explore";
        state.project = null;
        state.selected = null;
        state.localNode = id;
        state.graphView = "3d";
        openProjectForNode(id);
      }
    });
  });
}
async function openProjectForNode(id) {
  const scope = id.includes("/") ? id.split("/")[0].split(":")[1] : null;
  syncTabs();
  syncViewButtons();
  renderLegend();
  renderList();
  await loadProject(scope, { focusNode: id, keepCamera: false });
}

function renderHistory() {
  if (state.tab !== "history") return;
  const data = cache.history;
  const un = $("history-unavailable");
  if (!data) {
    un.hidden = false;
    un.textContent = T("history.loading");
    return;
  }
  un.hidden = data.unavailable.length === 0;
  un.className = "notice info";
  un.textContent = data.unavailable.join(" · ");
  const series = data.series.filter((r) => !r.parseError);
  const totals = series.map((r) => ({
    date: r.date,
    total: r.projects ? Object.values(r.projects).reduce((a, p) => a + p.nodes, 0) : null,
  }));
  const max = Math.max(...totals.map((t) => t.total ?? 0), 1);
  const trend = $("trend");
  trend.innerHTML =
    totals
      .map(
        (t) =>
          `<div class="column"><div class="measure">${t.total ?? "—"}</div><small>${t.date.slice(5)}</small></div>`,
      )
      .join("") || `<p class='unavailable'>${esc(T("history.noTrend"))}</p>`;
  // Bar heights are set through CSSOM (not inline style attributes) so the
  // server's `default-src 'self'` CSP applies without 'unsafe-inline'.
  trend.querySelectorAll(".measure").forEach((el, i) => {
    const t = totals[i];
    el.style.height = `${t && t.total ? Math.max(4, (100 * t.total) / max) : 2}%`;
  });
  $("trend-table").querySelector("thead").innerHTML =
    `<tr><th>${esc(T("history.trend.col.date"))}</th><th>${esc(T("history.trend.col.total"))}</th><th>${esc(T("history.trend.col.converged"))}</th><th>${esc(T("history.trend.col.divergent"))}</th><th>${esc(T("history.trend.col.newSkills"))}</th><th>${esc(T("history.trend.col.vanished"))}</th></tr>`;
  $("trend-table").querySelector("tbody").innerHTML = series
    .map(
      (r) =>
        `<tr><td>${r.date}</td><td>${r.projects ? Object.values(r.projects).reduce((a, p) => a + p.nodes, 0) : esc(T("value.unknown"))}</td><td>${r.convergedCount ?? esc(T("value.unknown"))}</td><td>${r.divergentCount ?? esc(T("value.unknown"))}</td><td class="wrap">${r.newSkills ? r.newSkills.length : esc(T("value.unknown"))}</td><td>${r.vanishedSkills ? r.vanishedSkills.length : esc(T("value.unknown"))}</td></tr>`,
    )
    .join("");
  $("gap-list").innerHTML = data.gaps.length
    ? data.gaps.map((g) => `<li>${esc(T("history.gap", { from: g.from, to: g.to, days: g.days }))}</li>`).join("")
    : `<li>${esc(T("history.noGaps"))}</li>`;
  $("ticket-table").querySelector("tbody").innerHTML =
    data.ticketStatus === "loaded" && data.tickets.length
      ? data.tickets
          .slice(0, 50)
          .map(
            (t) =>
              `<tr><td class="wrap">${esc(t.id)}</td><td>${esc(t.status)}</td><td>${esc(t.priority)}</td><td>${esc(t.source)}</td></tr>`,
          )
          .join("")
      : `<tr><td colspan="4" class="unavailable">⚠︎ ${esc(data.unavailable.find((u) => u.includes("ticket")) ?? T("history.noTickets"))}</td></tr>`;
  const badges = [["freshness-badge", data.freshness.status, data.freshness.detail]];
  for (const [id, status, detail] of badges) {
    const el = $(id);
    el.dataset.status = status;
    el.title = detail;
    el.textContent =
      id === "freshness-badge" ? T("badge.freshness.value", { status: statusText(status) }) : statusText(status);
  }
}

function renderChanges() {
  const box = $("changes-result");
  const data = cache.changes;
  if (!data) {
    box.innerHTML = `<p class="muted">${esc(T("changes.pickRange"))}</p>`;
    return;
  }
  if (!data.detailAvailable && !data.nodes) {
    box.innerHTML = unavailableHtml(data.unavailableReason ?? T("changes.requestedUnavailable"));
    return;
  }
  const parts = [
    `<p class="muted">${esc(T("changes.meta", { level: statusText(data.level), from: data.from, to: data.to, source: statusText(data.staleness.source) }))}</p>`,
  ];
  if (data.unavailableReason) parts.push(`<p class="unavailable">⚠︎ ${esc(data.unavailableReason)}</p>`);
  if (data.aggregate) {
    const deltas = Object.entries(data.aggregate.projectsDelta);
    parts.push(
      `<div class="changes-block tablewrap"><table><thead><tr><th>${esc(T("changes.col.project"))}</th><th>${esc(T("changes.col.nodes"))}</th><th>${esc(T("changes.col.edges"))}</th><th>${esc(T("changes.col.skills"))}</th></tr></thead><tbody>${deltas
        .map(
          ([k, v]) =>
            `<tr><td>${esc(k)}</td><td>${v.nodes ?? `<span class="unavailable">${esc(T("value.unknown"))}</span>`}</td><td>${v.edges ?? "—"}</td><td>${v.skills ?? "—"}</td></tr>`,
        )
        .join("")}</tbody></table></div>`,
    );
    parts.push(
      `<p class="muted">${esc(T("changes.convergence", { before: data.aggregate.convergenceDelta.convergedBefore ?? "?", after: data.aggregate.convergenceDelta.convergedAfter ?? "?", fanBefore: data.aggregate.fanIn2Before ?? "?", fanAfter: data.aggregate.fanIn2After ?? "?", newSkills: data.aggregate.newSkills ? T("changes.newSkills", { n: data.aggregate.newSkills.length }) : "" }))}</p>`,
    );
  }
  if (data.nodes) {
    parts.push(`<div class="section"><h3>${esc(T("changes.nodeDiff"))}</h3>
      <p class="muted">${esc(T("changes.hashCoverage", { coverage: statusText(data.nodes.hashCoverage), provenance: data.nodes.provenance ?? T("evidence.unavailable") }))}</p>
      <p>${esc(T("changes.agentsAdded"))} ${
        data.nodes.addedAgents.length
          ? data.nodes.addedAgents
              .slice(0, 20)
              .map((a) => `<span class="pill ok">${esc(a)}</span>`)
              .join("") + (data.nodes.addedAgents.length > 20 ? ` …+${data.nodes.addedAgents.length - 20}` : "")
          : esc(T("changes.none"))
      }</p>
      <p>${esc(T("changes.agentsRemoved"))} ${
        data.nodes.removedAgents.length
          ? data.nodes.removedAgents
              .slice(0, 20)
              .map((a) => `<span class="pill warn">${esc(a)}</span>`)
              .join("") + (data.nodes.removedAgents.length > 20 ? ` …+${data.nodes.removedAgents.length - 20}` : "")
          : esc(T("changes.none"))
      }</p>
      <p>${esc(T("changes.agentEdges", { added: data.nodes.addedEdges.length, removed: data.nodes.removedEdges.length }))}</p>
    </div>`);
  }
  box.innerHTML = parts.join("");
}

function render() {
  syncTabs();
  syncViewButtons();
  renderLegend();
  renderList();
  renderEvidence();
  if (state.tab === "explore") {
    if (state.graphView === "3d") draw();
    else if (state.graphView === "2d") render2d();
    else renderTable();
  } else if (state.tab === "compare") {
    renderCompare();
  } else {
    renderHistory();
  }
}

// ── Data loading ─────────────────────────────────────────────────────────────

async function loadBoot() {
  cache.meta = await api("/api/snapshots");
  state.snapshotId = cache.meta.snapshot.id;
  const fb = $("snapshot-badge");
  fb.textContent = T("badge.snapshot.value", { id: state.snapshotId });
  const freshness = cache.meta.metrics?.freshness;
  const fr = $("freshness-badge");
  fr.dataset.status = freshness?.status ?? "missing";
  fr.textContent =
    T("badge.freshness.value", { status: statusText(freshness ? freshness.status : "unknown") }) +
    (freshness?.ageDays != null ? T("badge.freshness.age", { days: freshness.ageDays }) : "");
  fr.title = freshness?.detail ?? "";
  const pc = cache.meta.sourceCoverage?.find((s) => s.key === "project-projections");
  const pb = $("projection-badge");
  pb.dataset.status = pc?.status ?? "missing";
  pb.textContent = T("badge.projection.value", { status: statusText(pc?.status ?? "unknown") });
  pb.title = pc?.note ?? "";
  cache.topology = await api("/api/topology");
  cache.bundles = await api("/api/graph/bundles?max=100");
  render();
}

async function loadProject(key, opts = {}) {
  if (!key) return;
  try {
    cache.projectGraph = await api(`/api/project?key=${encodeURIComponent(key)}&maxNodes=400`);
  } catch (err) {
    cache.projectGraph = null;
    $("evidence").innerHTML = unavailableHtml(T("error.projectGraph", { key, message: err.message }));
  }
  cache.nodeDetail = null;
  if (opts.focusNode) {
    state.localNode = opts.focusNode;
    await loadNodeDetail(opts.focusNode);
  }
  if (!opts.keepCamera) {
    state.camera = { yaw: -0.35, pitch: 0.24, zoom: 1 };
  }
  render();
  if (opts.focusBack) $("project-back").focus();
}

async function loadNodeDetail(id) {
  try {
    cache.nodeDetail = await api(`/api/node?id=${encodeURIComponent(id)}`);
    cache.neighborhood = await api(
      `/api/neighborhood?id=${encodeURIComponent(id)}&depth=2&maxEdges=150&direction=both`,
    );
  } catch (err) {
    cache.nodeDetail = null;
  }
  renderEvidence();
}

async function loadCompare() {
  const c = state.compare;
  const params = new URLSearchParams();
  if (c.type) params.set("type", c.type);
  if (c.q) params.set("q", c.q);
  if (c.projects) params.set("projects", c.projects);
  params.set("page", String(c.page));
  params.set("perPage", "50");
  try {
    cache.compare = await api(`/api/compare?${params}`);
  } catch (err) {
    cache.compare = {
      rows: { items: [], total: 0, page: 1, perPage: 50 },
      projects: [],
      projectProjections: {},
      error: err.message,
    };
    $("compare-table").querySelector("tbody").innerHTML =
      `<tr><td class="unavailable" colspan="3">${esc(T("unavailable.prefix", { message: err.message }))}</td></tr>`;
    return;
  }
  renderCompare();
}

async function loadHistory() {
  try {
    cache.history = await api("/api/history");
  } catch (err) {
    cache.history = {
      freshness: { status: "fail", detail: err.message },
      series: [],
      gaps: [],
      tickets: [],
      ticketStatus: "missing",
      unavailable: [err.message],
    };
  }
  renderHistory();
}

async function loadChanges() {
  const c = state.changes;
  if (!c.from || !c.to) {
    cache.changes = null;
    renderChanges();
    return;
  }
  try {
    cache.changes = await api(
      `/api/changes?from=${encodeURIComponent(c.from)}&to=${encodeURIComponent(c.to)}&level=${c.level}`,
    );
  } catch (err) {
    cache.changes = {
      level: c.level,
      from: c.from,
      to: c.to,
      detailAvailable: false,
      unavailableReason: err.message,
      staleness: { from: c.from, to: c.to, source: c.level === "nodes" ? "root-backfill" : "metrics-snapshots" },
    };
  }
  renderChanges();
}

// ── Selection ────────────────────────────────────────────────────────────────

async function selectItem(id, opts = {}) {
  if (state.project) {
    state.localNode = id;
    await loadNodeDetail(id);
  } else {
    if (id.startsWith("region:co-") || (id.startsWith("region:") && id !== "region:root" && id !== "region:common")) {
      const key = id.slice("region:".length);
      state.selected = id;
      render();
      await enterProject(key);
      return;
    }
    state.selected = id;
    state.localNode = null;
  }
  render();
  if (opts.fromList) {
    const b = $("node-list").querySelector(`[data-node="${CSS.escape(id)}"]`);
    if (b) b.focus();
  }
}

async function enterProject(key) {
  cameraCache["overview"] = { ...state.camera };
  state.project = key;
  state.localNode = null;
  await loadProject(key, { keepCamera: false, focusBack: true });
  syncHash();
}

function exitProject() {
  state.project = null;
  state.localNode = null;
  cache.projectGraph = null;
  cache.nodeDetail = null;
  if (cameraCache["overview"]) state.camera = { ...cameraCache["overview"] };
  render();
  const b = document.querySelector(`#node-list [data-node="${state.selected ? CSS.escape(state.selected) : ""}"]`);
  (b ?? $("node-list")).focus?.();
  syncHash();
}

// ── Orbit loop ───────────────────────────────────────────────────────────────

function activeSurface() {
  if (state.tab !== "explore" || document.hidden || !state.motionEnabled) return null;
  if (drag || pinch) return null;
  if (!onscreen) return null;
  return state.graphView === "3d" ? canvas : null;
}
function scheduleOrbit() {
  const surface = activeSurface();
  if (surface) {
    if (!frame) frame = requestAnimationFrame(tick);
  } else if (frame) {
    cancelAnimationFrame(frame);
    frame = 0;
    lastTime = null; // no catch-up jump on resume
  }
}
function tick(time) {
  frame = 0;
  const surface = activeSurface();
  if (!surface) {
    lastTime = null;
    return;
  }
  const advance = lastTime === null ? 0 : Math.min(45, time - lastTime) * 0.00017; // ~37s per revolution
  lastTime = time;
  state.camera.yaw = (state.camera.yaw + advance) % (2 * Math.PI);
  draw();
  scheduleOrbit();
}
const visibilityObserver = new IntersectionObserver((entries) => {
  for (const e of entries) onscreen = e.isIntersecting;
  scheduleOrbit();
});
visibilityObserver.observe(canvas);
document.addEventListener("visibilitychange", scheduleOrbit);
reduceMotion.addEventListener("change", (ev) => {
  if (ev.matches) {
    state.motionEnabled = false;
    state.requireExplicitPlay = true;
    renderLegend();
    scheduleOrbit();
  }
});

// ── Pointer / keyboard interaction ───────────────────────────────────────────

function canvasHit(px, py) {
  return [...dots].reverse().find((n) => Math.hypot(n.x - px, n.y - py) < (n.r ?? 4) + 9);
}
canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  const rect = canvas.getBoundingClientRect();
  drag = { x: e.clientX, y: e.clientY, dist: 0, moved: false };
  pinch = null;
  tip.hidden = true;
  scheduleOrbit();
  void rect;
});
canvas.addEventListener("pointermove", (e) => {
  const rect = canvas.getBoundingClientRect();
  const px = e.clientX - rect.left,
    py = e.clientY - rect.top;
  if (!drag && !pinch) {
    const hit = canvasHit(px, py);
    hovered = hit?.id ?? null;
    tip.textContent = hit ? hit.label || hit.id : "";
    tip.hidden = !hit;
    if (!frame) draw();
    return;
  }
  if (drag) {
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    state.camera.yaw += dx * 0.01;
    state.camera.pitch = Math.max(-1.5, Math.min(1.5, state.camera.pitch + dy * 0.009));
    drag.dist += Math.hypot(dx, dy);
    drag.x = e.clientX;
    drag.y = e.clientY;
    draw();
  }
});
canvas.addEventListener("pointerup", (e) => {
  if (drag && drag.dist < 6) {
    const rect = canvas.getBoundingClientRect();
    const hit = canvasHit(e.clientX - rect.left, e.clientY - rect.top);
    if (hit) selectItem(hit.id);
  }
  drag = null;
  scheduleOrbit();
});
canvas.addEventListener("pointercancel", () => {
  drag = null;
  pinch = null;
  scheduleOrbit();
});
canvas.addEventListener("pointerleave", () => {
  hovered = null;
  tip.hidden = true;
});
canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    state.camera.zoom = Math.max(0.55, Math.min(2.4, (state.camera.zoom ?? 1) * (e.deltaY < 0 ? 1.08 : 0.93)));
    draw();
  },
  { passive: false },
);
canvas.addEventListener("keydown", (e) => {
  const step = 0.24;
  if (e.key === "ArrowLeft") {
    state.camera.yaw -= step;
    e.preventDefault();
  } else if (e.key === "ArrowRight") {
    state.camera.yaw += step;
    e.preventDefault();
  } else if (e.key === "ArrowUp") {
    state.camera.pitch = Math.max(-1.5, Math.min(1.5, state.camera.pitch - step));
    e.preventDefault();
  } else if (e.key === "ArrowDown") {
    state.camera.pitch = Math.max(-1.5, Math.min(1.5, state.camera.pitch + step));
    e.preventDefault();
  } else if (e.key === "+" || e.key === "=") {
    state.camera.zoom = Math.min(2.4, (state.camera.zoom ?? 1) * 1.15);
    e.preventDefault();
  } else if (e.key === "-") {
    state.camera.zoom = Math.max(0.55, (state.camera.zoom ?? 1) / 1.15);
    e.preventDefault();
  } else if (e.key === "0") {
    state.camera = { yaw: -0.35, pitch: 0.24, zoom: 1 };
    e.preventDefault();
  } else if (e.key === " " || e.code === "Space") {
    state.motionEnabled = !state.motionEnabled;
    state.requireExplicitPlay = false;
    renderLegend();
    e.preventDefault();
    scheduleOrbit();
    return;
  } else if (e.key === "Escape") {
    if (state.project && state.localNode) {
      state.localNode = null;
      cache.nodeDetail = null;
      render();
    } else if (!state.project && state.selected) {
      state.selected = null;
      render();
    }
    e.preventDefault();
    return;
  } else return;
  draw();
  syncHash();
});

// ── Global controls ──────────────────────────────────────────────────────────

document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.tab) {
    state.tab = b.dataset.tab;
    render();
    if (state.tab === "compare") loadCompare();
    if (state.tab === "history") loadHistory();
    syncHash();
    return;
  }
  if (b.hasAttribute("data-motion")) {
    state.motionEnabled = !state.motionEnabled;
    state.requireExplicitPlay = false;
    renderLegend();
    scheduleOrbit();
    return;
  }
  if (b.dataset.overviewMode) {
    state.overviewMode = b.dataset.overviewMode;
    render();
    syncHash();
    return;
  }
  if (b.dataset.graphView) {
    const prev = state.graphView;
    state.graphView = b.dataset.graphView;
    if (prev === "3d" || state.graphView === "3d") render();
    render();
    syncHash();
    document.querySelector(`[data-graph-view="${state.graphView}"]`)?.focus();
    return;
  }
  if (b.dataset.orbit) {
    const a = b.dataset.orbit;
    if (a === "reset") state.camera = { yaw: -0.35, pitch: 0.24, zoom: 1 };
    else if (a === "left" || a === "right") state.camera.yaw += a === "left" ? -0.24 : 0.24;
    else if (a === "in") state.camera.zoom = Math.min(2.4, (state.camera.zoom ?? 1) * 1.15);
    else if (a === "out") state.camera.zoom = Math.max(0.55, (state.camera.zoom ?? 1) / 1.15);
    else state.camera.pitch = Math.max(-1.5, Math.min(1.5, state.camera.pitch + (a === "up" ? -0.24 : 0.24)));
    draw();
    syncHash();
    return;
  }
  if (b.id === "project-back") {
    exitProject();
    return;
  }
  if (b.id === "refresh-btn") {
    b.disabled = true;
    b.textContent = T("refresh.refreshing");
    try {
      const r = await fetch("/api/refresh", { method: "POST" }).then((r) => r.json());
      if (r.keptPrevious) {
        $("snapshot-notice").hidden = false;
        $("snapshot-notice").textContent = T("refresh.failed", {
          source: r.failure?.source,
          detail: r.failure?.detail,
        });
      } else await loadBoot();
    } finally {
      b.disabled = false;
      b.textContent = T("btn.refresh");
    }
    return;
  }
  if (b.id === "compare-apply") {
    state.compare = {
      type: $("compare-type").value,
      q: $("compare-q").value.trim(),
      projects: $("compare-projects").value.trim(),
      page: 1,
    };
    await loadCompare();
    syncHash();
    return;
  }
  if (b.id === "compare-prev" || b.id === "compare-next") {
    state.compare.page = Math.max(1, state.compare.page + (b.id === "compare-next" ? 1 : -1));
    await loadCompare();
    syncHash();
    return;
  }
  if (b.id === "changes-apply") {
    state.changes = { from: $("changes-from").value, to: $("changes-to").value, level: $("changes-level").value };
    await loadChanges();
    syncHash();
    return;
  }
});
$("lang-select").addEventListener("change", (e) => setLang(e.target.value));
$("relation-filter").addEventListener("change", (e) => {
  state.relation = e.target.value;
  render();
  syncHash();
});
$("direction-filter").addEventListener("change", (e) => {
  state.direction = e.target.value;
  render();
  syncHash();
});
$("evidence-filter").addEventListener("change", (e) => {
  state.evidenceMode = e.target.value;
  render();
  syncHash();
});
new ResizeObserver(() => {
  if (state.tab === "explore" && state.graphView === "3d") draw();
}).observe(canvas);

// ── Deep links ───────────────────────────────────────────────────────────────

function buildHash() {
  const p = new URLSearchParams();
  const sid = state.pinnedSnapshot ?? state.snapshotId;
  if (sid) p.set("snapshot", sid);
  if (state.project) p.set("project", state.project);
  if (state.selected) p.set("sel", state.selected);
  if (state.localNode) p.set("node", state.localNode);
  if (state.overviewMode !== "structure") p.set("om", state.overviewMode);
  if (state.graphView !== "3d") p.set("gv", state.graphView);
  if (state.relation !== "all") p.set("rel", state.relation);
  if (state.direction !== "all") p.set("dir", state.direction);
  if (state.evidenceMode !== "all") p.set("ev", state.evidenceMode);
  if (state.tab !== "explore") p.set("tab", state.tab);
  if (state.scope) p.set("scope", state.scope);
  if (state.lang !== "en") p.set("lang", state.lang);
  if (state.tab === "compare") {
    if (state.compare.type) p.set("ct", state.compare.type);
    if (state.compare.q) p.set("cq", state.compare.q);
    if (state.compare.projects) p.set("cp", state.compare.projects);
    if (state.compare.page > 1) p.set("page", String(state.compare.page));
  }
  if (state.tab === "history") {
    if (state.changes.from) p.set("cf", state.changes.from);
    if (state.changes.to) p.set("cto", state.changes.to);
    if (state.changes.level !== "aggregate") p.set("cl", state.changes.level);
  }
  return `#/${state.tab}?${p.toString()}`;
}
function syncHash() {
  if (applyingHash) return;
  const hash = buildHash();
  if (location.hash !== hash) location.hash = hash;
}
async function applyHash() {
  applyingHash = true;
  try {
    const hash = location.hash.replace(/^#\/?/, "");
    const [tab, qs] = hash.split("?");
    const p = new URLSearchParams(qs ?? "");
    // Pin is read back from the URL hash on every navigation (QA round 2 c).
    state.pinnedSnapshot = p.get("snapshot");
    state.tab = ["explore", "compare", "history"].includes(tab) ? tab : "explore";
    state.overviewMode = p.get("om") === "hub" ? "hub" : "structure";
    state.graphView = ["3d", "2d", "table"].includes(p.get("gv")) ? p.get("gv") : "3d";
    state.relation = p.get("rel") ?? "all";
    state.direction = ["all", "in", "out"].includes(p.get("dir")) ? p.get("dir") : "all";
    state.evidenceMode = ["all", "declared", "observed"].includes(p.get("ev")) ? p.get("ev") : "all";
    state.compare = {
      type: p.get("ct") ?? "",
      q: p.get("cq") ?? "",
      projects: p.get("cp") ?? "",
      page: Number(p.get("page") ?? 1) || 1,
    };
    state.changes = {
      from: p.get("cf") ?? "",
      to: p.get("cto") ?? "",
      level: p.get("cl") === "nodes" ? "nodes" : "aggregate",
    };
    state.scope = p.get("scope"); // QA round 5 item 6: read + apply + write
    const hashLang = I18N.normalizeLang(p.get("lang"));
    if (hashLang && hashLang !== state.lang) {
      state.lang = hashLang;
      try {
        localStorage.setItem("sgd-lang", hashLang);
      } catch {}
      applyStaticI18n();
      const sel = $("lang-select");
      if (sel) sel.value = hashLang;
    }
    $("relation-filter").value = state.relation;
    $("direction-filter").value = state.direction;
    $("evidence-filter").value = state.evidenceMode;
    $("compare-type").value = state.compare.type;
    $("compare-q").value = state.compare.q;
    $("compare-projects").value = state.compare.projects;
    $("changes-from").value = state.changes.from;
    $("changes-to").value = state.changes.to;
    $("changes-level").value = state.changes.level;
    const node = p.get("node");
    const sel = p.get("sel");
    const project = p.get("project");
    // Apply scope where the tab uses it: Compare pre-fills the Projects filter;
    // Explore selects the scoped project region. History keeps the param in the
    // hash without filtering its data.
    if (state.scope) {
      if (state.tab === "compare" && !state.compare.projects) {
        state.compare.projects = state.scope;
        $("compare-projects").value = state.scope;
      }
    }
    if (state.tab === "compare") await loadCompare();
    else if (state.tab === "history") {
      await loadHistory();
      if (state.changes.from && state.changes.to) await loadChanges();
    } else if (project) {
      state.project = project;
      state.localNode = node;
      state.selected = sel;
      await loadProject(project, { focusNode: node, keepCamera: false });
    } else {
      const scopeKnown = state.scope && (cache.meta?.graph?.scopes ?? []).includes(state.scope);
      state.selected = sel ?? (scopeKnown ? `region:${state.scope}` : null);
      state.localNode = null;
      state.project = null;
      if (node) await loadNodeDetail(node);
    }
    render();
  } finally {
    applyingHash = false;
  }
}
window.addEventListener("hashchange", applyHash);

// ── Rendering benchmark hooks (design Phase 4) ───────────────────────────────
// Opt-in only: bench hooks are installed when the URL carries `bench=1` in the
// query string or in the hash query (`#/...?bench=1`), so normal pages expose
// no debug globals.
// window.__bench(frames) measures per-frame render cost (median/p95) for the
// active renderer on the current surface; window.__benchSelect(id) drives the
// real warmed selection path (fetch + render + one animation frame).
function benchEnabled() {
  if (new URLSearchParams(location.search).get("bench") === "1") return true;
  const hashQuery = location.hash.replace(/^#\/?/, "").split("?")[1] ?? "";
  return new URLSearchParams(hashQuery).get("bench") === "1";
}
if (benchEnabled()) {
  window.__bench = function (opts = {}) {
    const frames = Math.max(5, Math.min(600, Number(opts.frames ?? 90)));
    for (let i = 0; i < 3; i++) {
      state.camera.yaw += 0.02;
      draw();
    }
    const times = [];
    for (let i = 0; i < frames; i++) {
      const t0 = performance.now();
      state.camera.yaw += 0.02;
      draw();
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)];
    const p95 = times[Math.min(times.length - 1, Math.floor(times.length * 0.95))];
    return {
      renderer: state.renderer,
      surface: state.project ? `project:${state.project}` : "overview",
      dots: dots.length,
      frames,
      medianMs: +median.toFixed(3),
      p95Ms: +p95.toFixed(3),
      estimatedFps: +(1000 / Math.max(median, 0.001)).toFixed(1),
    };
  };
  window.__benchSelect = async function (nodeId) {
    // Visible feedback completes when selectItem resolves (render() -> draw()
    // runs synchronously for the 3D path). One macrotask tick lets the browser
    // commit; a hidden/background tab does not suspend setTimeout (unlike rAF).
    await selectItem(nodeId);
    await new Promise((r) => setTimeout(r, 0));
    return { renderer: state.renderer, selected: state.localNode ?? state.selected };
  };
}

// ── Boot ─────────────────────────────────────────────────────────────────────

function hashPinBeforeBoot() {
  const qs = location.hash.replace(/^#\/?/, "").split("?")[1] ?? "";
  return new URLSearchParams(qs).get("snapshot");
}
(async function boot() {
  // QA round 3 item 2: the deep-link pin is applied BEFORE the boot fetches —
  // a bogus or stale pin surfaces the typed notice immediately (the pinned
  // /api/snapshots call fails) instead of silently serving current data while
  // keeping the bogus pin.
  initLanguage();
  state.pinnedSnapshot = hashPinBeforeBoot();
  try {
    await loadBoot();
  } catch (err) {
    $("snapshot-notice").hidden = false;
    $("snapshot-notice").textContent = T("boot.serverUnavailable", { message: err.message });
    $("evidence").innerHTML = unavailableHtml(T("boot.backendUnreachable"));
    return;
  }
  await applyHash();
  if (!location.hash) syncHash();
  scheduleOrbit();
})();
