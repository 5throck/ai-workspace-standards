#!/usr/bin/env bun
/**
 * Shared fixture constants for the HWP contract suites.
 * @version 1.0.0
 *
 * Single source of lockstep between scripts/hwp/build-fixtures.ts (the
 * re-baselining tool) and the contract tests: generate options, fixture paths,
 * and OCR/PDF marker sets live here so a regeneration and its assertions can
 * never drift apart.
 */

import { join } from "node:path";
import { PROJECT_ROOT } from "./paths.ts";

/** Fixed cover date — keeps fixture regeneration reproducible across runs. */
export const FIXTURE_DATE = "2026. 11. 7.";

/** kordoc generate options used for the golden fixture (builder AND tests).
 *  Cover suppressed: a cover-bearing document makes the D5(a) patch transaction
 *  fall back to kordoc's rewrite path for whole-cover edits — the golden fixture
 *  exercises the clean in-place path instead (the rewrite path is exercised by
 *  the transaction's own reporting, not by the fixture). */
export const GOLDEN_GENERATE_OPTIONS = {
  preset: "보고서",
  summary: "스마트도구 시범사업의 추진 체계와 일정을 확정하고자 함.",
  date: FIXTURE_DATE,
  cover: false,
} as const;

export const FIXTURES_DIR = join(PROJECT_ROOT, "tests", "fixtures", "hwp");
export const SAMPLE_MD = join(FIXTURES_DIR, "sample.md");
export const GOLDEN_HWPX = join(FIXTURES_DIR, "sample-golden.hwpx");
export const PATCHED_MD = join(FIXTURES_DIR, "sample-patched.md");
export const PATCHED_HWPX = join(FIXTURES_DIR, "sample-patched.hwpx");
export const RENDER_GOLDEN_DIR = join(FIXTURES_DIR, "render-golden");
export const MANIFEST_JSON = join(RENDER_GOLDEN_DIR, "manifest.json");

/**
 * The golden render PNGs, sorted. The file NAMES carry page suffixes emitted by
 * rhwp export-png (e.g. `sample-golden_001.png`), so consumers must glob instead
 * of hard-coding a name. Structural reference only — never pixel-compared (D8).
 */
export function goldenPngPaths(): string[] {
  return [...new Bun.Glob("*.png").scanSync({ cwd: RENDER_GOLDEN_DIR })]
    .sort()
    .map((f) => join(RENDER_GOLDEN_DIR, f));
}

/**
 * Normalize characters that vary by container format but carry no structural
 * meaning: HWP5 round-trips use U+00A0 between numbers and units, and renderers
 * may vary line-break placement. Contract assertions apply this before compare.
 */
export function normalizeStructuralText(s: string): string {
  return s.replace(/\u00A0/g, " ");
}

/** Substrings contract tests may assert after OCR of the golden PNG. */
export const OCR_MARKERS = ["스마트도구", "시범사업", "사업기간"];
/** Substrings contract tests may assert after the PDF fallback read. */
export const PDF_MARKERS = ["사업기간", "추진 배경"];
