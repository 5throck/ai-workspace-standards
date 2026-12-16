#!/usr/bin/env bun
/**
 * build-fixtures.ts — regenerate the golden HWP fixtures from their source of truth.
 * @version 1.0.0
 *
 * Run on every pin move (design §6: "The suite runs on every pin move; a failure
 * holds the pin"). Regenerates, under the CURRENT pins:
 *   tests/fixtures/hwp/sample-golden.hwpx      (kordoc generate from sample.md)
 *   tests/fixtures/hwp/sample-patched.hwpx     (patch transaction reference output)
 *   tests/fixtures/hwp/render-golden/*.png     (rhwp export-png, structural reference)
 *   tests/fixtures/hwp/render-golden/manifest.json (structural inventory)
 *
 * Structural-only visual contract (design D8): PNG files are stored as structural
 * reference artifacts. NOTHING in the manifest or the contract tests compares
 * image bytes or pixels; equality claims bind at read-back text, page counts,
 * compare stats, and validate/lint gates only.
 *
 * Usage:
 *   bun scripts/hwp/build-fixtures.ts            # regenerate fixtures
 *   bun scripts/hwp/build-fixtures.ts --check    # verify fixtures match a fresh regeneration
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  cmdCompare,
  cmdGenerate,
  cmdLint,
  cmdOcr,
  cmdRead,
  cmdRhwpExport,
  cmdRhwpInfo,
  cmdValidate,
  patchTransaction,
} from "./lib/commands.ts";
import {
  FIXTURE_DATE,
  FIXTURES_DIR,
  GOLDEN_GENERATE_OPTIONS,
  GOLDEN_HWPX,
  MANIFEST_JSON,
  OCR_MARKERS,
  PATCHED_HWPX,
  PATCHED_MD,
  PDF_MARKERS,
  SAMPLE_MD,
} from "./lib/fixtures.ts";
import { manifestPin } from "./lib/paths.ts";

const RENDER_GOLDEN = join(FIXTURES_DIR, "render-golden");

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

async function build(): Promise<void> {
  mkdirSync(RENDER_GOLDEN, { recursive: true });

  // 1. Golden HWPX from the source-of-truth markdown, under the shared lockstep
  //    options (lib/fixtures.ts) — builder and tests cannot drift apart.
  const gen = await cmdGenerate({
    input: SAMPLE_MD,
    output: GOLDEN_HWPX,
    ...GOLDEN_GENERATE_OPTIONS,
  });
  // NOTE: warnings are log-only (D5g) — cmdGenerate already logged them.

  // 2. Patched reference HWPX via the D5a transaction (fixture = its output artifact).
  const patchTxn = await patchTransaction({
    original: GOLDEN_HWPX,
    editedMarkdown: PATCHED_MD,
    output: PATCHED_HWPX,
  });

  // 3. Read-backs (the structural equality anchors for the contract tests).
  const goldenReadback = await cmdRead({ input: GOLDEN_HWPX });
  const patchedReadback = await cmdRead({ input: PATCHED_HWPX });

  // 4. Gates.
  const validation = await cmdValidate(GOLDEN_HWPX);
  const lint = await cmdLint(SAMPLE_MD, true);
  if (!lint.passed) {
    throw new Error(
      `fixture source sample.md fails lint --gate (${lint.summary?.errors ?? "?"} errors) — fix the source before baselining`,
    );
  }

  // 5. rhwp structural inventory.
  const info = await cmdRhwpInfo(GOLDEN_HWPX);
  rmSync(RENDER_GOLDEN, { recursive: true, force: true });
  mkdirSync(RENDER_GOLDEN, { recursive: true });
  const pngExport = await cmdRhwpExport("png", { input: GOLDEN_HWPX, out: RENDER_GOLDEN });

  // 6. OCR proof from the materialized install (render page-1 PNG is the OCR input).
  const firstPng = pngExport.files[0]!;
  const ocr = await cmdOcr(firstPng);

  // 7. Compare data for the manifest (golden vs patched).
  const compare = await cmdCompare({ a: GOLDEN_HWPX, b: PATCHED_HWPX });

  const manifest = {
    _provenance: {
      builder: "scripts/hwp/build-fixtures.ts",
      design: "docs/designs/2026-11-07-kordoc-rhwp-adoption-hwp-domain-design.md",
      kordocPin: manifestPin("kordoc"),
      rhwpPin: manifestPin("rhwp"),
      generatedAt: new Date().toISOString(),
      generatePreset: gen.preset,
      fixtureDate: FIXTURE_DATE,
      visualContract:
        "structural only (D8): PNGs are reference artifacts; no pixel-equality assertions anywhere",
    },
    goldenReadback: goldenReadback.markdown,
    patchedReadback: patchedReadback.markdown,
    compareStats: compare.stats,
    validate: { ok: validation.ok, entryCount: validation.entryCount },
    lintGate: { passed: lint.passed, summary: lint.summary },
    rhwpInfo: { pageCount: info.pageCount, format: info.format, title: info.title },
    pngFiles: pngExport.files.map((f) => ({ file: `render-golden/${f.split("/").pop()}`, sha256: sha256File(f) })),
    ocrMarkers: OCR_MARKERS,
    ocrReadbackBytes: ocr.markdown.length,
    pdfMarkers: PDF_MARKERS,
    patchApplied: patchTxn.patch.applied,
  };

  await Bun.write(MANIFEST_JSON, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`[build-fixtures] fixtures regenerated under pins kordoc=${manifest._provenance.kordocPin} rhwp=${manifest._provenance.rhwpPin}`);
  console.log(`[build-fixtures] golden read-back ${goldenReadback.markdown.length} chars; compare stats ${JSON.stringify(compare.stats)}; pages ${info.pageCount}; OCR ${ocr.markdown.length} chars`);
}

async function check(): Promise<void> {
  if (!existsSync(MANIFEST_JSON)) {
    throw new Error(`manifest missing: ${MANIFEST_JSON} — run without --check first`);
  }
  const current = JSON.parse(readFileSync(MANIFEST_JSON, "utf8"));
  await build();
  const fresh = JSON.parse(readFileSync(MANIFEST_JSON, "utf8"));
  const relevant = ["goldenReadback", "patchedReadback", "compareStats", "validate", "lintGate", "rhwpInfo", "ocrMarkers", "pdfMarkers"] as const;
  const drift = relevant.filter((k) => JSON.stringify(current[k]) !== JSON.stringify(fresh[k]));
  if (drift.length > 0) {
    throw new Error(`fixture drift in: ${drift.join(", ")} — re-baseline with 'bun scripts/hwp/build-fixtures.ts' (pin move likely)`);
  }
  console.log("[build-fixtures] --check PASS: fixtures match a fresh regeneration (structural fields)");
}

// ── main ────────────────────────────────────────────────────────────────────

const mode = process.argv[2] === "--check" ? "check" : "build";
if (!existsSync(SAMPLE_MD)) {
  console.error(`[build-fixtures] source of truth missing: ${SAMPLE_MD}`);
  process.exit(1);
}
if (!existsSync(PATCHED_MD)) {
  console.error(`[build-fixtures] patch source missing: ${PATCHED_MD}`);
  process.exit(1);
}
(mode === "check" ? check() : build()).catch((err: Error) => {
  console.error(`[build-fixtures] FAILED: ${err.message}`);
  if (err.stack && process.env.HWP_ADAPTER_DEBUG === "1") console.error(err.stack);
  process.exit(1);
});
