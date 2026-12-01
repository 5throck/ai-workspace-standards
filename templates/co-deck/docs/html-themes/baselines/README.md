# Visual Regression Baselines

Reference screenshots for theme×style combinations, used by the visual regression test suite to detect unintended visual changes.

## Structure

```
baselines/
├── outline/         academic, classic, minimal, premium-dark, visual-heavy, white-bubble
├── outlook/         academic, classic, minimal, premium-dark, visual-heavy, white-bubble
├── pitch/           classic, minimal, premium-dark, white-bubble
├── pitch-enhanced/  academic, classic, minimal, premium-dark, white-bubble
├── vertical/        academic, classic, minimal, premium-dark, visual-heavy, white-bubble
└── zen/             academic, classic, minimal, premium-dark, white-bubble
```

32 captured theme×style pairs (64 PNGs). Each `theme/style/` directory contains:
- `slide-1.png` — cover slide screenshot
- `slide-2.png` — standard content slide screenshot

Pairs are derived automatically from each theme's `theme.json` (`compatible_styles` excludes partial and incompatible pairs; `test:visual` compares the 27 declared compatible pairs while capture mode writes all 32 non-partial/non-incompatible pairs). Only `slide-*.png` files belong here.

## Running Tests

```bash
# Compare screenshots against baselines
bun run test:visual

# Update/overwrite all baselines with fresh captures
bun run test:visual:update

# Or equivalently (environment variable approach):
UPDATE_BASELINES=1 bun test scripts/co-deck/tests/theme-visual-regression.test.ts
```

## Configuration

### Viewport
1280×720 pixels (canonical presentation resolution).

### Animations
Disabled via injected CSS (`animation-duration: 0s`, `transition-duration: 0s`) to ensure deterministic captures.

### TTS Voice Determinism
`theme-visual-regression.browser.mjs` (v0.3.1+) injects a deterministic `speechSynthesis.getVoices()` stub via `context.addInitScript()` (`Yuna (Premium)` `ko-KR`, `Samantha` `en-US`, `Kyoko` `ja-JP`) so host OS TTS voice enumeration order cannot leak into footer screenshots across Chromium builds or OS versions.

### Fonts
System default fonts plus project-local Pretendard font assets (when present) are used. Baselines stay reproducible across runs on the same OS family and Chromium build.

### Threshold
Default: **0.5%** per-pair pixel diff (`theme-visual-regression.browser.mjs` v0.3.0 / `theme-visual-regression.pixel-diff.mjs`, U-20261128-002). Exact-byte matches and same-size buffers fast-path; byte-length mismatches (such as DEFLATE re-encode jitter) fall through to 8-bit PNG pixel comparison at per-channel tolerance 8 (dimension mismatches and undecodable PNGs fail closed at `diffRatio = 1`). Configurable via environment variable:

```bash
VISUAL_THRESHOLD=0.01 bun run test:visual
```

If a comparison exceeds the threshold, the pair is re-captured once (load-jitter retry, v0.2.0). A fresh screenshot that still exceeds the threshold is written under the transient `deliverables/_smoke_test/vr_fresh/<theme>/<style>/` directory (cleaned up at end of run). Diff copies are never stored in `baselines/`.

### Screenshot Timing
After navigating to a slide, the test waits for `requestAnimationFrame` + 500ms before capturing, ensuring CSS transitions and layout have settled.

## Environment Notes

- Baselines are **environment-specific** — they depend on system fonts, rendering engine version (Chromium), and OS.
- Baselines were regenerated on **2026-12-01** on **macOS arm64** with Playwright **1.65.1** (`chromium-1255`) using the v0.3.1 deterministic TTS voice stub (`T-20261201-029`).
- Both `Projects/co-deck` and `templates/co-deck` keep byte-identical `slide-*.png` baselines (64/64) under the single-vintage recapture policy.
- If baselines are regenerated on a different OS or with a different Chromium version, they will differ from the originals.
- For CI environments, generate baselines on the same platform used in CI to avoid false positives.

## Adding New Baselines

1. Declare the pairing in the theme's `theme.json` (`compatible_styles`); pairs are derived from it automatically.
2. Run `bun run test:visual:update` to capture baselines for the new pair.
3. Run `bun run test:visual` **twice consecutively**; both runs must report zero failures.
4. Commit the new `slide-*.png` files (and sync byte-identically to `templates/co-deck/docs/html-themes/baselines/` per the adjudicated-port rule).

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| All tests fail | Chromium version changed | Run `bun run test:visual:update` to regenerate, then verify two consecutive `bun run test:visual` passes |
| Single pair fails | Intentional visual change or font/browser shift | Review diff, then update: `bun run test:visual:update` |
| "Playwright not installed" / skipped | Missing optional dep or stale Chromium build | `bun install && bunx playwright install chromium` |
| Baselines auto-created on first run | No existing baseline | Normal behavior — review and commit the generated files |
