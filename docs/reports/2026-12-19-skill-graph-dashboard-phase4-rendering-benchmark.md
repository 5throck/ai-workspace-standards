# Skill Graph Dashboard — Phase 4 Rendering Benchmark & Go/No-Go Record

- **Date:** 2026-12-19
- **Scope:** design `docs/designs/2026-12-19-skill-graph-dashboard-design.md` §"3D rendering and computation" / §"WebAssembly verification and adoption gate" (Phase 4 preview record).
- **Fixture:** real workspace data — root graph 1,423 nodes / 3,642 edges; overview surface = 22 regions (4 hubs, 13 project regions, root, common, …); project drill-down = co-design (55 nodes / 71 edges, capped by degree).
- **Device:** local macOS arm64 workstation; browser = ZCode in-app browser (Chromium), viewport 1280×900.
- **Method:** `window.__bench({frames:150})` in `scripts/skill-graph-dashboard-ui/app.js`, exposed only when the page is opened with the `bench=1` opt-in query/hash flag (`/?bench=1`, `#/...?bench=1`) — 3 warm-up frames then 150 orbit frames (`camera.yaw += 0.02` each), timing `draw()` (scene setup + submission) with `performance.now()`. `window.__benchSelect(id)` — warmed selection path (fetch `/api/node` + render + one macrotask tick), 6 runs. This is JS-observed render cost; GPU timer queries are not exposed (GPU time unavailable).
- **Renderer selection:** raw WebGL (`getContext("webgl")`) when available, Canvas 2D fallback (`?renderer=2d` forces the fallback). No three.js dependency was added.

## Results (150 frames, median / p95 per frame)

| Renderer | Surface | Dots | median ms | p95 ms | est. fps (median) | selection p95 (ms) |
|---|---|---|---|---|---|---|
| WebGL | overview | 22 | 0.20 | 0.80 | 5,000 | 9.5 |
| WebGL | project:co-design | 55 | 0.10 | 0.70 | 10,000 | 9.5 |
| Canvas 2D | overview | 22 | 0.10 | 0.30 | 10,000 | 46.4 |
| Canvas 2D | project:co-design | 55 | 0.10 | 0.40 | 10,000 | 46.4 |

Notes:
- Phase 4 release targets: 30 fps median during orbit (≈33.3 ms/frame) and warmed selection-to-visible-feedback p95 < 200 ms. Both renderers meet both targets by a wide margin at the real-data scene sizes (≤ 55 dots; 24 capped bundle arcs).
- Canvas 2D selection p95 includes one cold outlier (first fetch); median 7.4 ms. WebGL selection median 8.5 ms, p95 9.5 ms.
- WebGL renders the same scene rules as Canvas 2D: same projection (`projectPoint`), depth-cued dot size/alpha formulas, focus-edge arrowheads, edge-count labels on the 2D label overlay.

## WebAssembly / worker go/no-go decision

**No-go for WebAssembly; no worker added.** Traces (per-frame timings above) show no worker CPU layout/bundling bottleneck at the real-data scene sizes: sub-millisecond per-frame JS cost and selection well under budget on the TypeScript/JS baseline. Per the design gate ("Keep TypeScript when the baseline meets the Phase 4 targets"), the WebAssembly trial is not triggered.

## Accessibility / fallback checks

- Canvas has `aria-label` + `tabindex=0`; keyboard orbit/zoom/pause/escape verified (ArrowLeft/Right/Up/Down, +/-, 0, Space, Escape); reduced-motion auto-pause verified in tests.
- 2D graph + sortable table remain the accessible equivalents; `?renderer=2d` forces Canvas 2D; WebGL context failure falls back to Canvas 2D (try/catch → `state.renderer = "canvas2d"`).
- Automated WCAG checks: `tests/unit/skill-graph-dashboard-a11y.test.ts` (9 tests: landmarks, labels, focus-visible, reduced motion, contrast ≥ 4.5:1, table semantics, reflow). Manual screen-reader walkthrough remains a checklist item.
