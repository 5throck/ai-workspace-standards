/**
 * The common disclaimer block (design docs/designs/2026-12-26-project-disclaimer-delivery-design.md):
 * one result per README state, project text left byte for byte, hash fields kept honest.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  applyDisclaimer,
  blockHash,
  deliverDisclaimer,
  findTemplateDrift,
  readBlock,
  type SourceBlock,
  syncTemplates,
} from "../../scripts/sync-disclaimer.ts";
import { computeContentHash } from "../../scripts/verify-readme-sync.ts";

const tmpDirs: string[] = [];
afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

function makeDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "disclaimer-"));
  tmpDirs.push(dir);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}
const read = (dir: string, rel: string) => readFileSync(join(dir, rel), "utf8");

const source = (inner: string): SourceBlock => ({ inner, hash: blockHash(inner) });
const EN = source("### Responsibility and Disclaimer\n\nTool text.\n");
const KO = source("### 책임과 면책 안내\n\n도구 문구.\n");
const block = (s: SourceBlock, inner = s.inner, hash = s.hash) =>
  `<!-- COMMON-DISCLAIMER:START sha256=${hash} -->\n${inner}<!-- COMMON-DISCLAIMER:END -->\n`;
const BODY = "# Project\n\nProject text.\n\n## Roles and responsibility\n\nMore.\n";

describe("applyDisclaimer", () => {
  test("no markers: the block is appended at the end", () => {
    expect(applyDisclaimer(BODY, EN)).toEqual({ result: "inserted", text: `${BODY}\n${block(EN)}` });
    // No final newline, and an existing blank line, both give exactly one blank line.
    expect(applyDisclaimer("a", EN).text).toBe(`a\n\n${block(EN)}`);
    expect(applyDisclaimer("a\n\n", EN).text).toBe(`a\n\n${block(EN)}`);
  });

  test("an unedited older block is updated where it stands", () => {
    const old = source("Old text.\n");
    const text = `top\n\n${block(old)}\nbottom\n`;
    expect(applyDisclaimer(text, EN)).toEqual({ result: "updated", text: `top\n\n${block(EN)}\nbottom\n` });
  });

  test("an equal block is current", () => {
    const text = `${BODY}\n${block(EN)}`;
    expect(applyDisclaimer(text, EN)).toEqual({ result: "current", text });
  });

  test("an edited or emptied block is held", () => {
    for (const inner of ["Our own words.\n", ""]) {
      const text = `${BODY}${block(EN, inner)}`;
      expect(applyDisclaimer(text, EN)).toEqual({ result: "held-edited", text });
    }
  });

  test.each([
    "## Disclaimer",
    "### Limitation of Liability",
    "## 면책 조항",
    "## 책임의 제한",
    "Disclaimer\n----------",
  ])("a heading of its own is held: %s", (heading) => {
    const text = `${BODY}\n${heading}\n\nOwn words.\n`;
    expect(applyDisclaimer(text, EN)).toEqual({ result: "held-own-notice", text });
  });

  test("a heading or marker inside a code fence does not count", () => {
    const text = `# P\n\n\`\`\`md\n## Disclaimer\n<!-- COMMON-DISCLAIMER:END -->\n\`\`\`\n`;
    expect(applyDisclaimer(text, EN).result).toBe("inserted");
  });

  const start = `<!-- COMMON-DISCLAIMER:START sha256=${EN.hash} -->\n`;
  const end = "<!-- COMMON-DISCLAIMER:END -->\n";
  test.each([
    ["two starts", `${start}${start}a\n${end}`],
    ["a start without an end", `${start}a\n`],
    ["an end without a start", `a\n${end}`],
    ["reversed markers", `${end}a\n${start}`],
    ["two blocks", `${block(EN)}${block(EN)}`],
    ["a start without a hash", `<!-- COMMON-DISCLAIMER:START -->\na\n${end}`],
    ["an unclosed code fence", "```\ncode\n"],
  ])("%s is malformed and unchanged", (_name, text) => {
    expect(applyDisclaimer(text, EN)).toEqual({ result: "held-malformed", text });
  });

  test("CRLF files keep CRLF", () => {
    const crlf = (s: string) => s.replace(/\n/g, "\r\n");
    const inserted = applyDisclaimer(crlf(BODY), EN);
    expect(inserted.text).toBe(crlf(`${BODY}\n${block(EN)}`));
    expect(applyDisclaimer(inserted.text, EN).result).toBe("current");
    const older = crlf(`${block(source("Old.\n"))}tail\n`);
    expect(applyDisclaimer(older, EN).text).toBe(crlf(`${block(EN)}tail\n`));
  });
});

/** A common dir with both source blocks and a project with a hash-tracked README pair. */
function fixture(en: string, ko: string, opts: { enHash?: string; koHash?: string } = {}) {
  const common = makeDir({ "README.md": block(EN), "README_ko.md": block(KO) });
  const project = makeDir({ "README.md": en });
  const enBody = `---\ncontent_hash: x\n---\n${en}`;
  writeFileSync(join(project, "README.md"), enBody);
  const hash = computeContentHash(join(project, "README.md"));
  writeFileSync(join(project, "README.md"), enBody.replace("content_hash: x", `content_hash: ${opts.enHash ?? hash}`));
  writeFileSync(join(project, "README_ko.md"), `---\ntranslated_from_hash: ${opts.koHash ?? opts.enHash ?? hash}\n---\n${ko}`);
  return { common, project };
}
const field = (dir: string, file: string) => read(dir, file).match(/_hash: (\S+)/)?.[1];
const run = (f: { common: string; project: string }, write = true) =>
  deliverDisclaimer(f.project, f.common, { write, today: "2030-01-02" });
const KO_BODY = "# 프로젝트\n\n본문.\n";

describe("deliverDisclaimer", () => {
  test("inserts into both files, dates README.md, keeps a valid hash pair valid; then nothing changes", () => {
    const f = fixture(`${BODY}\n*Last Updated: 2020-01-01*\n`, `${KO_BODY}\n*Last Updated: 2020-01-01*\n`);
    expect(run(f).map((r) => [r.file, r.result, r.changed])).toEqual([
      ["README.md", "inserted", true],
      ["README_ko.md", "inserted", true],
    ]);
    const hash = computeContentHash(join(f.project, "README.md"));
    expect(field(f.project, "README.md")).toBe(hash);
    expect(field(f.project, "README_ko.md")).toBe(hash);
    expect(read(f.project, "README.md")).toBe(
      `---\ncontent_hash: ${hash}\n---\n${BODY}\n*Last Updated: 2030-01-02*\n\n${block(EN)}`,
    );
    expect(read(f.project, "README_ko.md")).toContain("Last Updated: 2020-01-01");

    const after = [read(f.project, "README.md"), read(f.project, "README_ko.md")];
    expect(run(f).map((r) => [r.result, r.changed])).toEqual([
      ["current", false],
      ["current", false],
    ]);
    expect([read(f.project, "README.md"), read(f.project, "README_ko.md")]).toEqual(after);
  });

  test("a stale or missing hash stays as it was", () => {
    const stale = fixture(BODY, KO_BODY, { enHash: "stale" });
    run(stale);
    expect(field(stale.project, "README.md")).toBe("stale");
    expect(field(stale.project, "README_ko.md")).toBe("stale");

    const oldTranslation = fixture(BODY, KO_BODY, { koHash: "older" });
    run(oldTranslation);
    expect(field(oldTranslation.project, "README.md")).toBe(computeContentHash(join(oldTranslation.project, "README.md")));
    expect(field(oldTranslation.project, "README_ko.md")).toBe("older");

    const bare = makeDir({ "README.md": BODY });
    deliverDisclaimer(bare, stale.common, { write: true, today: "2030-01-02" });
    expect(read(bare, "README.md")).toBe(`${BODY}\n${block(EN)}`);
  });

  test("one held file keeps the other unwritten", () => {
    const f = fixture(BODY, `${KO_BODY}\n## 면책 조항\n`);
    const before = read(f.project, "README.md");
    expect(run(f).map((r) => [r.result, r.changed])).toEqual([
      ["held-pair", false],
      ["held-own-notice", false],
    ]);
    expect(read(f.project, "README.md")).toBe(before);
  });

  test("a dry run reports and writes nothing", () => {
    const f = fixture(BODY, KO_BODY);
    const before = read(f.project, "README.md");
    expect(run(f, false).map((r) => [r.result, r.changed])).toEqual([
      ["inserted", true],
      ["inserted", true],
    ]);
    expect(read(f.project, "README.md")).toBe(before);
  });

  test("without a source block nothing happens, and no README is created", () => {
    const common = makeDir({ "README.md": "# no block\n" });
    const project = makeDir({ "README.md": BODY });
    expect(deliverDisclaimer(project, common, { write: true, today: "2030-01-02" })).toEqual([]);
    const f = fixture(BODY, KO_BODY);
    expect(deliverDisclaimer(makeDir({}), f.common, { write: true, today: "2030-01-02" })).toEqual([]);
  });
});

describe("template copies", () => {
  const files = () => ({
    "common/README.md": block(EN),
    "common/README_ko.md": block(KO),
    "common/docs/README.template.md": "# t\n",
    "common/docs/README_ko.template.md": "# t\n",
    "co-x/README.md": "---\ncontent_hash: PLACEHOLDER\n---\n# x\n",
    "co-x/README_ko.md": "---\ntranslated_from_hash: PLACEHOLDER\n---\n# x\n",
  });

  test("syncTemplates fills every copy; drift reports a one-word change", () => {
    const dir = makeDir(files());
    expect(findTemplateDrift(dir)).toHaveLength(4);
    expect(syncTemplates(dir).held).toEqual([]);
    expect(findTemplateDrift(dir)).toEqual([]);
    expect(syncTemplates(dir).changed).toEqual([]);

    writeFileSync(join(dir, "co-x/README.md"), read(dir, "co-x/README.md").replace("Tool text.", "Tool words."));
    expect(findTemplateDrift(dir).map((d) => d.rel)).toEqual(["co-x/README.md"]);
    expect(syncTemplates(dir).changed).toContain("co-x/README.md");
    expect(findTemplateDrift(dir)).toEqual([]);
  });

  test("an edit of the source text reaches the copies and restamps the source marker", () => {
    const dir = makeDir(files());
    syncTemplates(dir);
    writeFileSync(join(dir, "common/README.md"), read(dir, "common/README.md").replace("Tool text.", "New text."));
    syncTemplates(dir);
    expect(readBlock(read(dir, "common/README.md"))?.markerHash).toBe(blockHash(EN.inner.replace("Tool text.", "New text.")));
    expect(read(dir, "co-x/README.md")).toContain("New text.");
    expect(findTemplateDrift(dir)).toEqual([]);
  });
});
