// @version 1.0.0
// translate-wiki.ts — automatic translation of stale/missing wiki locale pages.
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseFrontmatter } from "../../scripts/co-newbiz/sync-wiki-projection.ts";
import { translateWiki, translateWikiBody } from "../../scripts/co-newbiz/translate-wiki.ts";

const KO_TO_EN: Record<string, string> = {
  제목: "Title",
  본문: "Body",
  시작: "Start",
  설명: "Explanation",
  홈: "Home",
  다음: "Next",
  "제목:": "Title:",
  "이것은 설명입니다.": "This is an explanation.",
  "본문을 읽으세요.": "Read the body.",
  이전: "Previous",
};

function fakeEnCall(): (messages: Array<{ role: string; content: string }>) => Promise<{ text: string }> {
  return async (messages) => {
    const user = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
    const start = user.indexOf("{");
    const end = user.lastIndexOf("}");
    const map = JSON.parse(user.slice(start, end + 1)) as Record<string, string>;
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(map)) {
      let next = value;
      for (const [ko, en] of Object.entries(KO_TO_EN).sort((a, b) => b[0].length - a[0].length)) {
        next = next.split(ko).join(en);
      }
      out[key] = next;
    }
    return { text: JSON.stringify(out) };
  };
}

function masterHome(): string {
  return [
    "---",
    "id: Home",
    "lang: ko",
    "doc_type: explanation",
    "verified_on: 2026-11-19",
    "---",
    "# 제목",
    "",
    "본문 [시작](01-시작.md)",
    "",
    "`code_token`",
    "",
    "```sh",
    "echo 제목",
    "```",
    "",
    '<svg viewBox="0 0 10 10"><title>제목</title><text x="1">설명</text></svg>',
    "",
  ].join("\n");
}

function makeFixture(): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "wiki-translate-fixture-"));
  mkdirSync(join(root, "ko"), { recursive: true });
  mkdirSync(join(root, "en"), { recursive: true });
  writeFileSync(join(root, "ko", "Home.md"), masterHome());
  writeFileSync(
    join(root, "ko", "01-시작.md"),
    "---\nid: 01-start\nlang: ko\ndoc_type: tutorial\nverified_on: 2026-11-19\n---\n# 제목\n\n본문\n",
  );
  writeFileSync(join(root, "ko", "_Sidebar.md"), "**[홈](Home.md)**\n- [시작](01-시작.md)\n");
  writeFileSync(join(root, "en", "_Sidebar.md"), "**[Home](Home.md)**\n");
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

describe("translateWikiBody", () => {
  test("ja translation normalizes full-width ASCII punctuation to half-width for the docs homoglyph audit", async () => {
    const body = await translateWikiBody("# 제목", "ja", {
      callLlm: async (messages) => {
        const user = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
        const map = JSON.parse(user.slice(user.indexOf("{"), user.lastIndexOf("}") + 1)) as Record<string, string>;
        return { text: JSON.stringify({ ...map, seg_0: "タイトル\uFF08仮\uFF09" }) };
      },
    });
    expect(body).toBe("# タイトル(仮)");
  });

  test("translates prose and SVG text while protecting code, links and placeholders", async () => {
    const body = await translateWikiBody(masterHome(), "en", {
      callLlm: fakeEnCall(),
      masterSlugToId: new Map([
        ["Home", "Home"],
        ["01-시작", "01-start"],
        ["01-start", "01-start"],
      ]),
    });
    expect(body).toContain("# Title");
    expect(body).toContain("Body [Start](01-start.md)");
    expect(body).toContain("`code_token`");
    expect(body).toContain("```sh\necho 제목\n```");
    expect(body).toContain("<title>Title</title>");
    expect(body).toContain('<text x="1">Explanation</text>');
    expect(body).not.toContain("# 제목");
    expect(body).not.toContain("<title>제목</title>");
  });
});

describe("translateWiki", () => {
  test("creates missing pages with drift metadata and updates the projection inputs", async () => {
    const { root, cleanup } = makeFixture();
    try {
      const result = await translateWiki({
        wikiRoot: root,
        masterLocale: "ko",
        locales: ["en"],
        callLlm: fakeEnCall(),
        today: "2026-12-22",
        translatorLabel: "test-model",
      });
      expect(result.translated).toBe(2);
      const raw = readFileSync(join(root, "en", "Home.md"), "utf-8");
      const { attrs, body } = parseFrontmatter(raw);
      expect(attrs.id).toBe("Home");
      expect(attrs.lang).toBe("en");
      expect(attrs.counterpart).toBe("Home");
      expect(attrs.source_verified_on).toBe("2026-11-19");
      expect(attrs.translator).toBe("test-model (AI draft)");
      expect(attrs.review_status).toBe("draft");
      expect(attrs.translated_from_hash).toBe(
        createHash("sha256").update(parseFrontmatter(masterHome()).body).digest("hex"),
      );
      expect(body).toContain("Body [Start](01-start.md)");
      const startRaw = readFileSync(join(root, "en", "01-start.md"), "utf-8");
      expect(parseFrontmatter(startRaw).attrs.counterpart).toBe("01-start");
    } finally {
      cleanup();
    }
  });

  test("re-translates a stale page and preserves existing target file name", async () => {
    const { root, cleanup } = makeFixture();
    try {
      await translateWiki({
        wikiRoot: root,
        masterLocale: "ko",
        locales: ["en"],
        callLlm: fakeEnCall(),
        today: "2026-12-22",
      });
      writeFileSync(
        join(root, "en", "Home.md"),
        readFileSync(join(root, "en", "Home.md"), "utf-8").replace(
          "translated_from_hash: ",
          "translated_from_hash: deadbeef",
        ),
      );
      writeFileSync(join(root, "ko", "Home.md"), masterHome().replace("이것은 설명입니다.", "이것은 설명입니다."));
      const result = await translateWiki({
        wikiRoot: root,
        masterLocale: "ko",
        locales: ["en"],
        callLlm: fakeEnCall(),
        today: "2026-12-23",
        translatorLabel: "test-model",
      });
      expect(result.pages.find((p) => p.id === "Home")?.action).toBe("updated");
      expect(readFileSync(join(root, "en", "Home.md"), "utf-8")).toContain("verified_on: '2026-12-23'");
    } finally {
      cleanup();
    }
  });

  test("dry-run reports work without writing files", async () => {
    const { root, cleanup } = makeFixture();
    try {
      const result = await translateWiki({
        wikiRoot: root,
        masterLocale: "ko",
        locales: ["en"],
        dryRun: true,
        callLlm: fakeEnCall(),
      });
      expect(result.pages).toHaveLength(2);
      expect(result.translated).toBe(0);
      expect(() => readFileSync(join(root, "en", "Home.md"), "utf-8")).toThrow();
    } finally {
      cleanup();
    }
  });
});
