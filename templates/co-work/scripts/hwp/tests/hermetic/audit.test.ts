#!/usr/bin/env bun
/**
 * audit.test.ts — semantics of the adapter-native HWPX audit (lib/audit.ts).
 * @version 1.0.0
 *
 * Hermetic by construction: every fixture is a synthetic OWPML package built
 * in-memory with fflate. No pinned kordoc/rhwp binary, no external document and
 * no client content is involved — the suite must run on a bare checkout.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { strToU8, zipSync } from "fflate";
import { auditHwpx } from "../../lib/audit.ts";
import { GateFailureError, UsageError } from "../../lib/errors.ts";

const WORK = mkdtempSync(join(tmpdir(), "hwp-audit-"));
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

const HEAD_OPEN =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<hh:head xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head"><hh:charProperties>';
const HEAD_CLOSE = "</hh:charProperties></hh:head>";

const SEC_OPEN =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<hp:sec xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">';
const SEC_CLOSE = "</hp:sec>";

function charPr(id: string, height: number, color: string, italic = false): string {
  return `<hh:charPr id="${id}" height="${height}" textColor="${color}">${italic ? "<hh:italic/>" : ""}</hh:charPr>`;
}

function para(charPrId: string, text: string): string {
  return `<hp:p><hp:run charPrIDRef="${charPrId}"><hp:t>${text}</hp:t></hp:run></hp:p>`;
}

/** A 1x1 table whose single cell holds one paragraph and a nested empty table. */
function nestedTable(charPrId: string): string {
  return (
    `<hp:p><hp:run charPrIDRef="${charPrId}"><hp:tbl><hp:tr><hp:tc>` +
    `<hp:subList>${para(charPrId, "셀 내용")}${para(charPrId, "")}</hp:subList>` +
    `<hp:cellSpan colSpan="2" rowSpan="1"/>` +
    `<hp:subList><hp:p><hp:run charPrIDRef="${charPrId}"><hp:tbl><hp:tr><hp:tc>` +
    `<hp:subList>${para(charPrId, "중첩")}</hp:subList>` +
    `</hp:tc></hp:tr></hp:tbl></hp:run></hp:p></hp:subList>` +
    `</hp:tc></hp:tr></hp:tbl></hp:run></hp:p>`
  );
}

function writeHwpx(name: string, header: string, section: string): string {
  const path = join(WORK, name);
  const bytes = zipSync(
    {
      mimetype: strToU8("application/hwp+zip"),
      "Contents/header.xml": strToU8(header),
      "Contents/section0.xml": strToU8(section),
    },
    { level: 0 },
  );
  writeFileSync(path, bytes);
  return path;
}

describe("auditHwpx — style findings", () => {
  const header =
    HEAD_OPEN + charPr("8", 1000, "#000000") + charPr("9", 1200, "#FF0000") + charPr("10", 1000, "#000000", true) + HEAD_CLOSE;
  const section =
    SEC_OPEN +
    para("8", "본문 정상 문장") +
    para("9", "https://example.invalid/sample-link") +
    para("10", "기울임 문장") +
    nestedTable("8") +
    `<hp:p><hp:run charPrIDRef="8"><hp:pic/></hp:run></hp:p>` +
    SEC_CLOSE;
  const file = writeHwpx("mixed.hwpx", header, section);

  test("flags non-black text with the charPr that carries it", () => {
    const result = auditHwpx({ input: file });
    const hit = result.findings.find((f) => f.kind === "non-black-text");
    expect(hit).toBeDefined();
    expect(hit!.charPrId).toBe("9");
    expect(hit!.detail).toContain("#FF0000");
    expect(result.ok).toBe(false);
  });

  test("flags italic runs", () => {
    const result = auditHwpx({ input: file });
    const hit = result.findings.find((f) => f.kind === "italic-text");
    expect(hit).toBeDefined();
    expect(hit!.charPrId).toBe("10");
  });

  test("reports size drift as advisory, not blocking", () => {
    const result = auditHwpx({ input: file });
    const drift = result.findings.filter((f) => f.kind === "size-outlier");
    expect(drift.map((f) => f.charPrId)).toContain("9");
    // 1200 vs body 1000 is the only drift; black+upright 1000 runs never appear here.
    expect(result.sizes.some((s) => s.size === 1200)).toBe(true);
  });

  test("counts tables, nested tables, merged cells and images", () => {
    const { counts } = auditHwpx({ input: file });
    expect(counts.tables).toBe(2);
    expect(counts.nestedTables).toBe(1);
    expect(counts.mergedCells).toBe(1);
    expect(counts.images).toBe(1);
    expect(counts.sections).toBe(1);
    expect(counts.paragraphs).toBeGreaterThan(0);
    expect(counts.characters).toBeGreaterThan(0);
  });

  test("samples are truncated", () => {
    const long = writeHwpx(
      "long.hwpx",
      HEAD_OPEN + charPr("8", 1000, "#000000") + HEAD_CLOSE,
      SEC_OPEN + para("8", "가".repeat(200)) + SEC_CLOSE,
    );
    expect(auditHwpx({ input: long, sampleChars: 10 }).findings).toHaveLength(0);
    // truncation is observable through a deny hit on the same run
    const denied = auditHwpx({ input: long, deny: ["가가"], sampleChars: 10 });
    expect(denied.findings[0]!.samples[0]!.endsWith("…")).toBe(true);
  });
});

describe("auditHwpx — deny list and gate", () => {
  test("--deny matches text regardless of styling", () => {
    const file = writeHwpx(
      "deny.hwpx",
      HEAD_OPEN + charPr("8", 1000, "#000000") + HEAD_CLOSE,
      SEC_OPEN + para("8", "치환되지 않은 안내문 https://example.invalid/x") + SEC_CLOSE,
    );
    const result = auditHwpx({ input: file, deny: ["example.invalid"] });
    const hit = result.findings.find((f) => f.kind === "denied-text");
    expect(hit).toBeDefined();
    expect(hit!.runs).toBe(1);
    expect(result.ok).toBe(false);
  });

  test("gate throws on blocking findings", () => {
    const file = writeHwpx(
      "red.hwpx",
      HEAD_OPEN + charPr("8", 1000, "#000000") + charPr("9", 1000, "#C00000") + HEAD_CLOSE,
      SEC_OPEN + para("8", "정상") + para("9", "잔재") + SEC_CLOSE,
    );
    expect(() => auditHwpx({ input: file, gate: true })).toThrow(GateFailureError);
  });

  test("size drift alone never trips the gate", () => {
    const file = writeHwpx(
      "sizes.hwpx",
      HEAD_OPEN + charPr("8", 1000, "#000000") + charPr("11", 900, "#000000") + HEAD_CLOSE,
      SEC_OPEN + para("8", "본문") + para("11", "표 안 작은 글씨") + SEC_CLOSE,
    );
    const result = auditHwpx({ input: file, gate: true });
    expect(result.ok).toBe(true);
    expect(result.findings.every((f) => f.kind === "size-outlier")).toBe(true);
  });

  test("clean document is ok", () => {
    const file = writeHwpx(
      "clean.hwpx",
      HEAD_OPEN + charPr("8", 1000, "#000000") + HEAD_CLOSE,
      SEC_OPEN + para("8", "본문만 있음") + SEC_CLOSE,
    );
    const result = auditHwpx({ input: file, gate: true });
    expect(result.ok).toBe(true);
    expect(result.findings).toHaveLength(0);
    expect(result.sizes).toEqual([{ size: 1000, runs: 1 }]);
  });
});

describe("auditHwpx — input validation", () => {
  test("missing file is a usage error", () => {
    expect(() => auditHwpx({ input: join(WORK, "absent.hwpx") })).toThrow(UsageError);
  });

  test("an invalid body size is a usage error", () => {
    const file = writeHwpx(
      "body-size.hwpx",
      HEAD_OPEN + charPr("8", 1000, "#000000") + HEAD_CLOSE,
      SEC_OPEN + para("8", "본문") + SEC_CLOSE,
    );
    expect(() => auditHwpx({ input: file, bodySize: Number.NaN })).toThrow(UsageError);
  });

  test("a non-HWPX zip is a usage error", () => {
    const path = join(WORK, "not-hwpx.zip");
    writeFileSync(path, zipSync({ "readme.txt": strToU8("no package here") }));
    expect(() => auditHwpx({ input: path })).toThrow(UsageError);
  });
});
