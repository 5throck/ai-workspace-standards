// @version 1.0.0
/**
 * Unit tests for the report renderer (scripts/co-newbiz/report.ts ->
 * python/report/{mdast,theme,glossary_appendix,render_docx,render_pdf,
 * render_hwpx}.py), design v1.0 sections 3-3 and 4-8. Runs the real Python
 * renderers against the Korean fixture tests/fixtures/report-sample.ko.md.
 *
 * The count figures below were hand-verified against the fixture before
 * being encoded (verify-then-encode): 3 headings + glossary heading = 5,
 * 8 paragraphs incl. appendix intro, 2 tables (financial + glossary),
 * 6 bullets, and 4 matched glossary terms (Covenant via "재무약정", DSCR,
 * Proxy Chain via "프록시 체인", WACC).
 */

import { test, expect, beforeAll, afterAll } from "bun:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { readFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderReport } from "../../scripts/co-newbiz/report.ts";

const FIXTURE = resolve(import.meta.dirname, "..", "fixtures", "report-sample.ko.md");
const ROOT = resolve(import.meta.dirname, "..", "..");
const PYTHON_BIN =
  process.platform !== "win32" && existsSync(resolve(ROOT, ".venv", "bin", "python"))
    ? resolve(ROOT, ".venv", "bin", "python")
    : process.platform === "win32"
      ? "python"
      : "python3";

function runPython(code: string, args: string[] = []): string {
  const res = spawnSync(PYTHON_BIN, ["-c", code, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, PYTHONUTF8: "1" },
  });
  if (res.status !== 0) {
    throw new Error(`python helper failed (${res.status}): ${res.stderr || res.stdout}`);
  }
  return res.stdout;
}

function readZipEntry(zipPath: string, entry: string): string {
  return runPython(
    "import sys, zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n    sys.stdout.write(z.read(sys.argv[2]).decode('utf-8'))\n",
    [zipPath, entry],
  );
}

let outDir: string;

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), "co-newbiz-report-"));
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

test("all three formats render with identical AST counts — the shared-AST promise", async () => {
  const results = await renderReport(FIXTURE, ["docx", "pdf", "hwpx"], { outDir });
  expect(results).toHaveLength(3);
  for (const r of results) {
    expect(r.headings).toBe(5);
    expect(r.paragraphs).toBe(8);
    expect(r.tables).toBe(2);
    expect(r.bullets).toBe(6);
  }
}, 20000);

test("glossary appendix matched the 4 fixture terms in every format", async () => {
  const results = await renderReport(FIXTURE, ["docx", "pdf", "hwpx"], { outDir });
  for (const r of results) {
    expect(r.glossary_terms).toBe(4);
  }
}, 20000);

test("docx output is a real ZIP container with a resolved Korean family", async () => {
  const [docx] = await renderReport(FIXTURE, ["docx"], { outDir });
  expect(docx.format).toBe("docx");
  expect(existsSync(docx.output)).toBe(true);
  expect(readFileSync(docx.output).subarray(0, 2)).toEqual(new Uint8Array([0x50, 0x4b])); // "PK"
  // Font family is environment-dependent (drop-in NanumGothic on macOS/Linux,
  // Malgun Gothic on Windows) — what matters is that theme.py resolved ONE
  // instead of failing or silently defaulting.
  expect(["Malgun Gothic", "NanumGothic", "Pretendard"]).toContain(docx.font);
  expect(docx.font_source).toBeTruthy();
}, 20000);

test("pdf output is a real PDF with the Korean TTF pair embedded", async () => {
  const [pdf] = await renderReport(FIXTURE, ["pdf"], { outDir });
  const raw = readFileSync(pdf.output);
  expect(raw.subarray(0, 5).toString()).toBe("%PDF-");
  // Embedded font programs (regular + bold at minimum) — a Helvetica-only
  // fallback would have none, which is exactly the "tofu PDF" failure mode.
  const fontFileCount = raw.reduce((acc, _b, i) => acc + (raw.subarray(i, i + 8).toString() === "FontFile" ? 1 : 0), 0);
  expect(fontFileCount).toBeGreaterThanOrEqual(2);
}, 20000);

test("hwpx output is a ZIP container and passes OWPML schema validation", async () => {
  const [hwpx] = await renderReport(FIXTURE, ["hwpx"], { outDir });
  expect(readFileSync(hwpx.output).subarray(0, 2)).toEqual(new Uint8Array([0x50, 0x4b]));
  expect(hwpx.validation).toBe("PASS");
}, 20000);

test("--no-glossary renders without the appendix", async () => {
  const [docx] = await renderReport(FIXTURE, ["docx"], { outDir, noGlossary: true });
  expect(docx.glossary_terms).toBe(0);
  expect(docx.tables).toBe(1); // financial table only
}, 20000);

test("a missing Markdown file rejects with a clear error", async () => {
  await expect(renderReport("tests/fixtures/does-not-exist.md", ["docx"], { outDir })).rejects.toThrow(/not found/);
});

test("an unsupported format rejects before spawning Python", async () => {
  await expect(renderReport(FIXTURE, ["pptx" as never], { outDir })).rejects.toThrow(/Unsupported report format/);
});

test("an unregistered locale rejects before spawning Python", async () => {
  await expect(renderReport(FIXTURE, ["docx"], { outDir, locale: "xx" })).rejects.toThrow(/Unsupported report locale/);
});

test("glossary appendix ko output stays byte-compatible with the legacy appendix", () => {
  const data = JSON.parse(
    runPython(String.raw`
import json, sys
sys.path.insert(0, "python/report")
from glossary_appendix import build_appendix_markdown, find_terms_in_document, load_glossary
md = open("tests/fixtures/report-sample.ko.md", encoding="utf-8").read()
matched = find_terms_in_document(md, load_glossary("glossary"))

def cell(text):
    return text.replace("|", "\\|").replace("\n", " ").strip()

def legacy(matched):
    lines = [
        "## 용어집 (Glossary)",
        "",
        f"본 문서에서 참조된 용어 {len(matched)}개의 정의입니다. 전체 용어집은 시스템 용어집 조회를 참고하십시오.",
        "",
        "| 용어 | 영문명 | 정의 | 왜 중요한가 |",
        "|---|---|---|---|",
    ]
    for term in matched:
        name = term["key"] + (f" ({term['ko']})" if term["ko"] else "")
        lines.append(
            "| " + cell(name) + " | " + cell(term["en"]) + " | "
            + cell(term["definition_ko"]) + " | " + cell(term["why_it_matters_ko"]) + " |"
        )
    lines.append("")
    return "\n".join(lines)

print(json.dumps({
    "count": len(matched),
    "default": build_appendix_markdown(matched),
    "explicit": build_appendix_markdown(matched, "ko"),
    "legacy": legacy(matched),
}, ensure_ascii=False))
`),
  ) as { count: number; default: string; explicit: string; legacy: string };
  expect(data.count).toBe(4);
  expect(data.default).toBe(data.legacy);
  expect(data.explicit).toBe(data.legacy);
  expect(data.default).toContain("| 용어 | 영문명 | 정의 | 왜 중요한가 |");
});

test("glossary appendix localizes en/ja headings and definitions with no fallback note when translations exist", () => {
  const data = JSON.parse(
    runPython(`
import json, sys
sys.path.insert(0, "python/report")
from glossary_appendix import build_appendix_markdown, find_terms_in_document, load_glossary
md = open("tests/fixtures/report-sample.ko.md", encoding="utf-8").read()
matched = find_terms_in_document(md, load_glossary("glossary"))
print(json.dumps({
    "en": build_appendix_markdown(matched, "en"),
    "ja": build_appendix_markdown(matched, "ja"),
}, ensure_ascii=False))
`),
  ) as { en: string; ja: string };

  expect(data.en).toContain("## Glossary");
  expect(data.en).toContain(
    "Definitions for the 4 glossary term(s) referenced in this document. For the full glossary, see the system glossary lookup.",
  );
  expect(data.en).not.toContain("shown in Korean");
  expect(data.en).toContain("| Term | English name | Definition | Why it matters |");
  for (const key of ["Covenant", "DSCR", "Proxy Chain", "WACC"]) {
    expect(data.en).toContain(`| ${key}`);
  }
  expect(data.en).toContain("Weighted Average Cost of Capital");
  expect(data.en).toContain("The discount rate formed by the weighted average of debt and equity funding costs.");
  expect(data.en.split("\n| ")[0]).not.toMatch(/[\uac00-\ud7af]/);

  expect(data.ja).toContain("## 用語集 (Glossary)");
  expect(data.ja).toContain("本文書で参照された用語 4件の定義です。全用語集はシステムの用語集参照をご覧ください。");
  expect(data.ja).not.toContain("注記:");
  expect(data.ja).toContain("| 用語 | 英語名 | 定義 | 重要な理由 |");
  for (const key of ["Covenant", "DSCR", "Proxy Chain", "WACC"]) {
    expect(data.ja).toContain(`| ${key}`);
  }
  expect(data.ja).toContain("負債と資本の調達コストを加重平均した割引率です。");
  expect(data.ja.split("\n| ")[0]).not.toMatch(/[\uac00-\ud7af]/);
  expect(data.ja.split("\n| ")[0]).toMatch(/[\u3040-\u30ff]/);
});

test("glossary appendix reads locale-map YAML with locale -> en -> ko fallback and no fabricated text", () => {
  const data = JSON.parse(
    runPython(String.raw`
import json, sys, tempfile
from pathlib import Path
sys.path.insert(0, "python/report")
from glossary_appendix import append_glossary
d = tempfile.mkdtemp()
Path(d, "terms.yaml").write_text("""terms:
  WACC:
    name: {ko: 가중평균자본비용, en: Weighted Average Cost of Capital, ja: 加重平均資本コスト}
    definition:
      ko: 한국어 정의
      en: English definition
      ja: 日本語の定義
    why_it_matters:
      ko: 한국어 이유
      en: English rationale
      ja: 日本語の理由
  DSCR:
    ko: 원리금 상환 능력
    en: Debt Service Coverage Ratio
    definition: {ko: 한국어만, en: English only}
    why_it_matters: {ko: 한국어 이유}
""", encoding="utf-8")
md = "WACC and DSCR are discussed.\n"
out = {}
for loc in ("ko", "en", "ja"):
    text, n = append_glossary(md, d, locale=loc)
    out[loc] = {"n": n, "text": text}
print(json.dumps(out, ensure_ascii=False))
`),
  ) as { ko: { n: number; text: string }; en: { n: number; text: string }; ja: { n: number; text: string } };

  expect(data.ko.n).toBe(2);
  expect(data.ko.text).toContain("| WACC (가중평균자본비용) |");
  expect(data.ko.text).toContain("한국어 정의");
  expect(data.ko.text).toContain("한국어만");
  expect(data.ko.text).not.toContain("참고:");

  expect(data.en.n).toBe(2);
  expect(data.en.text).toContain("English definition");
  expect(data.en.text).toContain("English rationale");
  expect(data.en.text).toContain("English only");
  expect(data.en.text).toContain("한국어 이유");
  expect(data.en.text).toContain("shown in Korean");

  expect(data.ja.n).toBe(2);
  expect(data.ja.text).toContain("WACC (加重平均資本コスト)");
  expect(data.ja.text).toContain("日本語の定義");
  expect(data.ja.text).toContain("日本語の理由");
  expect(data.ja.text).toContain("English only");
  expect(data.ja.text).toContain("한국어 이유");
  expect(data.ja.text).toContain("英語、韓国語");
  expect(data.ja.text).toContain("日本語の翻訳がまだないため");
});

test("ja report renders use the registry Noto Sans JP pair in PDF, docx and hwpx", async () => {
  const results = await renderReport(FIXTURE, ["docx", "pdf", "hwpx"], { outDir, locale: "ja" });
  for (const r of results) {
    expect(r.locale).toBe("ja");
    expect(r.font).toBe("Noto Sans JP");
    expect(r.font_source).toContain("registry:ja");
    expect(r.glossary_terms).toBe(4);
  }
  const docx = results.find((r) => r.format === "docx");
  const pdf = results.find((r) => r.format === "pdf");
  const hwpx = results.find((r) => r.format === "hwpx");
  if (!docx || !pdf || !hwpx) throw new Error("missing expected report format result");

  const documentXml = readZipEntry(docx.output, "word/document.xml");
  expect(documentXml).toContain("用語集 (Glossary)");
  expect(documentXml).not.toContain("注記:");
  expect(documentXml).toContain("負債と資本の調達コストを加重平均した割引率です。");
  expect(readZipEntry(docx.output, "word/styles.xml")).toContain('w:eastAsia="Noto Sans JP"');
  expect(readZipEntry(hwpx.output, "Contents/header.xml")).toContain('face="Noto Sans JP"');
  expect(hwpx.validation).toBe("PASS");

  const rawPdf = readFileSync(pdf.output);
  expect(rawPdf.includes(Buffer.from("NotoSansJP-Regular"))).toBe(true);
  expect(rawPdf.includes(Buffer.from("NotoSansJP-Bold"))).toBe(true);
}, 30000);

test("en report renders localized glossary headings without Korean heading chrome", async () => {
  const [docx] = await renderReport(FIXTURE, ["docx"], { outDir, locale: "en" });
  expect(docx.locale).toBe("en");
  expect(docx.glossary_terms).toBe(4);
  const documentXml = readZipEntry(docx.output, "word/document.xml");
  expect(documentXml).toContain("Glossary");
  expect(documentXml).toContain("Definitions for the 4 glossary term(s) referenced in this document.");
  expect(documentXml).not.toContain("shown in Korean because the English translation is not available yet.");
  expect(documentXml).toContain("Why it matters");
  expect(documentXml).toContain("The discount rate formed by the weighted average of debt and equity funding costs.");
}, 30000);

test("missing Japanese font fails loudly naming every tried path (no silent Korean fallback)", () => {
  const data = JSON.parse(
    runPython(`
import json, sys, tempfile
sys.path.insert(0, "python/report")
import theme
with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
    json.dump({"locales": [{
        "code": "ja", "status": "active",
        "typography": {"reportFont": {
            "family": "Noto Sans JP",
            "regular": "Missing-Regular.ttf",
            "bold": "Missing-Bold.ttf",
            "license": "OFL",
        }},
    }]}, f)
    path = f.name
try:
    theme.resolve_report_font("ja", registry_path=path)
    out = {"ok": True}
except RuntimeError as exc:
    out = {"ok": False, "message": str(exc)}
print(json.dumps(out, ensure_ascii=False))
`),
  ) as { ok: boolean; message?: string };
  expect(data.ok).toBe(false);
  expect(data.message).toContain("No report font found for locale 'ja'");
  expect(data.message).toContain("Noto Sans JP");
  expect(data.message).toContain("Missing-Regular.ttf");
  expect(data.message).toContain("Missing-Bold.ttf");
  expect(data.message).toContain("Tried:");
  expect(data.message).toContain("never fall back to the Korean font");
});
