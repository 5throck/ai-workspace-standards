#!/usr/bin/env bun
/**
 * build-fixtures.ts — regenerate the golden Office fixtures from their source of truth.
 * @version 1.1.0
 *
 * Run on every pin move (design §6: "The suite runs on every pin move; a failure
 * holds the pin"). Regenerates, under the CURRENT pin (v1.0.161 lineage):
 *   tests/fixtures/office/golden-report.docx       (docx-create from report-ops.json)
 *   tests/fixtures/office/merge-template.docx      (docx-create from merge-template-ops.json)
 *   tests/fixtures/office/golden-merged.docx       (merge: template <- merge-values.json, 5/5 keys)
 *   tests/fixtures/office/golden-inventory.xlsx    (xlsx-create from inventory-ops.json, formulas)
 *   tests/fixtures/office/golden-departments.xlsx  (xlsx-create + csv import --header)
 *   tests/fixtures/office/golden-pivot.xlsx        (xlsx-create from pivot-data-ops.json; PIVOT-FREE
 *                                                   — the pivot capability is probed on a scratch
 *                                                   copy and recorded as manifest anchors,
 *                                                   2026-11-15 pivottable-surface design §5)
 *   tests/fixtures/office/utility-deck.pptx        (pptx-create --rationale, D1 rule 2 fallback)
 *   tests/fixtures/office/fixture-manifest.json    (structural inventory)
 *
 * The pptx fixture is the ONE permitted pptx-create use (D1 rule 2 fallback,
 * DEC-20261111-02): a non-deliverable internal utility artifact whose rationale
 * is recorded here, in tests/fixtures/office/README.md, and echoed in the
 * manifest provenance. Deck deliverables are ppt-master-exclusive.
 *
 * Structural contract (design D8): DOCX/XLSX/PPTX binaries embed volatile
 * metadata (creation timestamps), so NOTHING compares container bytes; equality
 * claims bind at read-back text, outline counts, formula proofs, and the
 * validate/issues gates only. SHA-256 values in the manifest are drift-
 * DETECTION hints (re-baseline prompts), never equality assertions.
 *
 * Usage:
 *   bun scripts/office/build-fixtures.ts            # regenerate fixtures
 *   bun scripts/office/build-fixtures.ts --check    # verify fixtures match a fresh regeneration
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { run } from "./lib/exec.ts";
import {
  createDocument,
  getNode,
  importCsv,
  mergeTemplate,
  pivotAdd,
  pptxCreate,
  textFromViewEnvelope,
  validateDocument,
  viewDocument,
  viewOutlineQuick,
} from "./lib/commands.ts";
import {
  DECK_OPS,
  DEPARTMENTS_CSV,
  FIXTURES_DIR,
  FIXTURE_LOCALE,
  GOLDEN_DEPARTMENTS_XLSX,
  GOLDEN_INVENTORY_XLSX,
  GOLDEN_MERGED_DOCX,
  GOLDEN_PIVOT_XLSX,
  GOLDEN_REPORT_DOCX,
  IMPORT_MARKERS,
  INVENTORY_EXPECTED,
  INVENTORY_OPS,
  MANIFEST_JSON,
  MERGE_MARKERS,
  MERGE_TEMPLATE_DOCX,
  MERGE_TEMPLATE_OPS,
  MERGE_VALUES,
  PIVOT_DATA_OPS,
  PIVOT_EXPECTED,
  PIVOT_STANDARD_ADD,
  REPORT_CELL_PROOFS,
  REPORT_MARKERS,
  REPORT_OPS,
  UTILITY_DECK_PPTX,
  UTILITY_DECK_RATIONALE,
} from "./lib/fixtures.ts";
import { OFFICECLI_BIN, manifestPin } from "./lib/paths.ts";

/** Clean-slate idiom (officecli help batch): close -> rm -> create -> batch -> close. */
async function cleanSlate(file: string): Promise<void> {
  await run([OFFICECLI_BIN, "close", file]); // release any resident pinning the path
  rmSync(file, { force: true });
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

async function assertMarkers(name: string, text: string, markers: readonly string[]): Promise<void> {
  const missing = markers.filter((m) => !text.includes(m));
  if (missing.length > 0) {
    throw new Error(`fixture ${name} read-back is missing markers: ${missing.join(" | ")}`);
  }
}

async function build(): Promise<void> {
  mkdirSync(FIXTURES_DIR, { recursive: true });

  // 1. Golden report DOCX (Korean heading + body + 4-col table + bullets).
  await cleanSlate(GOLDEN_REPORT_DOCX);
  const report = await createDocument("docx", { output: GOLDEN_REPORT_DOCX, batchPath: REPORT_OPS, locale: FIXTURE_LOCALE });
  const reportRead = await viewDocument(GOLDEN_REPORT_DOCX, "text");
  await assertMarkers("golden-report.docx", reportRead.text, REPORT_MARKERS);
  // Table cells are folded out of view text — assert them via get proofs.
  const reportCellProofs: Array<{ path: string; text: string }> = [];
  for (const cell of REPORT_CELL_PROOFS) {
    const node = (await getNode(GOLDEN_REPORT_DOCX, cell.path)) as { text?: string };
    const cellText = node.text ?? "";
    if (!cellText.includes(cell.text)) {
      throw new Error(`fixture golden-report.docx cell ${cell.path} = "${cellText}", expected "${cell.text}"`);
    }
    reportCellProofs.push({ path: cell.path, text: cellText });
  }
  await validateDocument(GOLDEN_REPORT_DOCX);
  void report;

  // 2. Merge template DOCX + the standard form-filling merge (D5f, 5/5 keys).
  await cleanSlate(MERGE_TEMPLATE_DOCX);
  await cleanSlate(GOLDEN_MERGED_DOCX);
  await createDocument("docx", { output: MERGE_TEMPLATE_DOCX, batchPath: MERGE_TEMPLATE_OPS, locale: FIXTURE_LOCALE });
  const merged = await mergeTemplate({ template: MERGE_TEMPLATE_DOCX, data: MERGE_VALUES, output: GOLDEN_MERGED_DOCX, force: true });
  if (merged.replacedKeys !== 5) {
    throw new Error(`merge replaced ${merged.replacedKeys} keys, expected 5/5 (D5f)`);
  }
  await assertMarkers("golden-merged.docx", merged.readBackText, MERGE_MARKERS);
  await validateDocument(GOLDEN_MERGED_DOCX);

  // 3. Golden inventory XLSX — formulas are verified-on-write inside
  //    createDocument (issues:0 + evaluated:true gates, D5g).
  await cleanSlate(GOLDEN_INVENTORY_XLSX);
  const inventory = await createDocument("xlsx", { output: GOLDEN_INVENTORY_XLSX, batchPath: INVENTORY_OPS, locale: FIXTURE_LOCALE });
  for (const [ref, expected] of Object.entries(INVENTORY_EXPECTED)) {
    const proof = inventory.formulaCells.find((c) => c.path.endsWith(`/${ref}`));
    if (!proof) throw new Error(`formula gate proof missing for ${ref}`);
    if (proof.computedValue !== expected) {
      throw new Error(`formula ${ref} computed ${proof.computedValue}, expected ${expected}`);
    }
  }

  // 4. Golden departments XLSX — the CSV import path (--header AutoFilter/freeze).
  const tmpDepartments = join(FIXTURES_DIR, ".tmp-departments.xlsx");
  await cleanSlate(GOLDEN_DEPARTMENTS_XLSX);
  await cleanSlate(tmpDepartments);
  await createDocument("xlsx", { output: tmpDepartments, locale: FIXTURE_LOCALE });
  await importCsv({
    input: tmpDepartments,
    sheet: "/Sheet1",
    csv: DEPARTMENTS_CSV,
    header: true,
  });
  renameSync(tmpDepartments, GOLDEN_DEPARTMENTS_XLSX);
  const deptRead = await viewDocument(GOLDEN_DEPARTMENTS_XLSX, "text");
  await assertMarkers("golden-departments.xlsx", deptRead.text, IMPORT_MARKERS);

  // 5. Golden pivot XLSX — Korean sales source data (지역/제품/분기/금액). The
  //    golden workbook stays PIVOT-FREE (the contract tests add their own
  //    pivots on copies); the pivot CAPABILITY is proven on a scratch copy
  //    and recorded as manifest anchors (2026-11-15 pivottable-surface
  //    design §5: Korean-field add through the D2(iii) post-write gate).
  await cleanSlate(GOLDEN_PIVOT_XLSX);
  await createDocument("xlsx", { output: GOLDEN_PIVOT_XLSX, batchPath: PIVOT_DATA_OPS, locale: FIXTURE_LOCALE });
  const pivotDataRead = await viewDocument(GOLDEN_PIVOT_XLSX, "text");
  await assertMarkers("golden-pivot.xlsx", pivotDataRead.text, ["지역", "금액", "1200"]);

  const pivotScratch = join(FIXTURES_DIR, ".tmp-pivot-probe.xlsx");
  await cleanSlate(pivotScratch);
  await createDocument("xlsx", { output: pivotScratch, batchPath: PIVOT_DATA_OPS, locale: FIXTURE_LOCALE });
  const pivotProbe = await pivotAdd({
    input: pivotScratch,
    sheet: PIVOT_STANDARD_ADD.sheet,
    source: PIVOT_STANDARD_ADD.source,
    rows: PIVOT_STANDARD_ADD.rows,
    values: PIVOT_STANDARD_ADD.values,
    position: PIVOT_STANDARD_ADD.position,
  });
  const probeRows = pivotProbe.materialized.text;
  for (const [region, total] of Object.entries(PIVOT_EXPECTED.rows)) {
    if (!probeRows.includes(region) || !probeRows.includes(total)) {
      throw new Error(`pivot probe readback missing ${region}=${total} — fixture data or pivot surface drifted`);
    }
  }
  if (pivotProbe.materialized.grandTotalRow?.value !== PIVOT_EXPECTED.grandTotal) {
    throw new Error(
      `pivot probe grand total ${pivotProbe.materialized.grandTotalRow?.value}, expected ${PIVOT_EXPECTED.grandTotal}`,
    );
  }
  if (pivotProbe.issues !== 0) {
    throw new Error(`pivot probe issues gate ${pivotProbe.issues}, expected 0`);
  }
  rmSync(pivotScratch, { force: true });

  // 6. Utility deck PPTX via the pptx-create FALLBACK path (D1 rule 2) — the
  //    rationale is echoed by the adapter for task-log capture and recorded
  //    in the manifest provenance.
  await cleanSlate(UTILITY_DECK_PPTX);
  const deck = await pptxCreate({
    output: UTILITY_DECK_PPTX,
    rationale: UTILITY_DECK_RATIONALE,
    batchPath: DECK_OPS,
    locale: FIXTURE_LOCALE,
  });
  if (deck.slides !== 2) throw new Error(`utility deck has ${deck.slides} slides, expected 2`);
  await validateDocument(UTILITY_DECK_PPTX);
  const deckText = await viewDocument(UTILITY_DECK_PPTX, "text");
  const deckOutline = await viewOutlineQuick(UTILITY_DECK_PPTX);

  // 7. Structural inventory (the equality anchors for the contract tests).
  const reportIssues = await viewDocument(GOLDEN_REPORT_DOCX, "issues");
  const inventoryIssues = await viewDocument(GOLDEN_INVENTORY_XLSX, "issues");
  const deptIssues = await viewDocument(GOLDEN_DEPARTMENTS_XLSX, "issues");
  const pivotIssues = await viewDocument(GOLDEN_PIVOT_XLSX, "issues");
  const deckIssues = await viewDocument(UTILITY_DECK_PPTX, "issues");

  const manifest = {
    _provenance: {
      builder: "scripts/office/build-fixtures.ts",
      design: "docs/designs/2026-11-11-officecli-adoption-design.md",
      pivotSurfaceDesign: "docs/designs/2026-11-15-office-pivottable-surface-design.md",
      officecliPin: manifestPin("officecli"),
      locale: FIXTURE_LOCALE,
      generatedAt: new Date().toISOString(),
      utilityDeckRationale: deck.rationale,
      utilityDeckRouting: deck.routing,
      structuralContract:
        "structural only (D8): container binaries embed volatile metadata — equality binds at read-back text, outline counts, formula proofs, and validate/issues gates; sha256 values are drift-detection hints only",
    },
    reportReadBack: reportRead.text,
    reportCellProofs,
    mergedReadBack: merged.readBackText,
    mergedReplacedKeys: merged.replacedKeys,
    inventoryIssues: inventoryIssues.issues,
    inventoryFormulaProofs: inventory.formulaCells,
    departmentsReadBack: deptRead.text,
    pivotDataReadBack: pivotDataRead.text,
    pivotProbe: {
      source: PIVOT_STANDARD_ADD.source,
      sheet: PIVOT_STANDARD_ADD.sheet,
      position: PIVOT_STANDARD_ADD.position,
      location: pivotProbe.definition && typeof pivotProbe.definition === "object"
        ? (pivotProbe.definition as { format?: { location?: string } }).format?.location ?? null
        : null,
      rows: PIVOT_EXPECTED.rows,
      grandTotal: pivotProbe.materialized.grandTotalRow?.value ?? null,
      issues: pivotProbe.issues,
      validateMessage: pivotProbe.validateMessage,
      pivotPath: pivotProbe.pivotPath,
    },
    deckSlides: deck.slides,
    deckReadBack: deckText.text,
    deckOutline: deckOutline.data,
    issues: {
      report: reportIssues.issues,
      inventory: inventoryIssues.issues,
      departments: deptIssues.issues,
      pivot: pivotIssues.issues,
      deck: deckIssues.issues,
    },
    sha256: {
      "golden-report.docx": sha256File(GOLDEN_REPORT_DOCX),
      "merge-template.docx": sha256File(MERGE_TEMPLATE_DOCX),
      "golden-merged.docx": sha256File(GOLDEN_MERGED_DOCX),
      "golden-inventory.xlsx": sha256File(GOLDEN_INVENTORY_XLSX),
      "golden-departments.xlsx": sha256File(GOLDEN_DEPARTMENTS_XLSX),
      "golden-pivot.xlsx": sha256File(GOLDEN_PIVOT_XLSX),
      "utility-deck.pptx": sha256File(UTILITY_DECK_PPTX),
    },
  };

  await Bun.write(MANIFEST_JSON, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`[build-fixtures] fixtures regenerated under pin officecli=${manifest._provenance.officecliPin}`);
  console.log(
    `[build-fixtures] report ${reportRead.text.length} chars; merge ${merged.replacedKeys}/5 keys; ` +
      `formulas ${inventory.formulaCells.length} evaluated; pivot grand total ${manifest.pivotProbe.grandTotal}; ` +
      `deck ${deck.slides} slides; issues ${JSON.stringify(manifest.issues)}`,
  );
}

async function check(): Promise<void> {
  if (!existsSync(MANIFEST_JSON)) {
    throw new Error(`manifest missing: ${MANIFEST_JSON} — run without --check first`);
  }
  const current = JSON.parse(readFileSync(MANIFEST_JSON, "utf8"));
  await build();
  const fresh = JSON.parse(readFileSync(MANIFEST_JSON, "utf8"));
  // Structural fields only (D8) — container bytes embed volatile metadata.
  const relevant = [
    "reportReadBack",
    "mergedReadBack",
    "mergedReplacedKeys",
    "inventoryIssues",
    "inventoryFormulaProofs",
    "departmentsReadBack",
    "pivotDataReadBack",
    "pivotProbe",
    "deckSlides",
    "deckReadBack",
    "issues",
  ] as const;
  const drift = relevant.filter((k) => JSON.stringify(current[k]) !== JSON.stringify(fresh[k]));
  if (drift.length > 0) {
    throw new Error(
      `fixture drift in: ${drift.join(", ")} — re-baseline with 'bun scripts/office/build-fixtures.ts' (pin move likely)`,
    );
  }
  console.log("[build-fixtures] --check PASS: fixtures match a fresh regeneration (structural fields)");
}

// ── main ─────────────────────────────────────────────────────────────────────

const mode = process.argv[2] === "--check" ? "check" : "build";
for (const f of [REPORT_OPS, INVENTORY_OPS, MERGE_TEMPLATE_OPS, MERGE_VALUES, DEPARTMENTS_CSV, DECK_OPS, PIVOT_DATA_OPS]) {
  if (!existsSync(f)) {
    console.error(`[build-fixtures] source of truth missing: ${f}`);
    process.exit(1);
  }
}
(mode === "check" ? check() : build()).catch((err: Error) => {
  console.error(`[build-fixtures] FAILED: ${err.message}`);
  if (err.stack && process.env.OFFICE_ADAPTER_DEBUG === "1") console.error(err.stack);
  process.exit(1);
});
