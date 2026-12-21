// @version 1.0.1
import { describe, expect, test } from "bun:test";
import {
  parseBingHtml,
  parseDotEnv,
  parseDuckDuckGoHtml,
  parseGoogleNewsRss,
  resolveSearchLocale,
} from "../co-consult/web-search.ts";

describe("web-search fallback parsers", () => {
  test("parseDotEnv reads keys, quotes and export without values leaking into other keys", () => {
    const env = parseDotEnv(
      "# comment\nTAVILY_API_KEY=tvly-test-value\nexport BRAVE_SEARCH_API_KEY=brave-test-value # inline\nWEB_SEARCH_DDG_ENABLED=0\n",
    );
    expect(env.TAVILY_API_KEY).toBe("tvly-test-value");
    expect(env.BRAVE_SEARCH_API_KEY).toBe("brave-test-value");
    expect(env.WEB_SEARCH_DDG_ENABLED).toBe("0");
  });

  test("resolveSearchLocale detects Korean from Hangul and honors an explicit locale", () => {
    expect(resolveSearchLocale("OT 보안 시장 규모").code).toBe("ko");
    expect(resolveSearchLocale("OT security market").code).toBe("en");
    expect(resolveSearchLocale("OT security market", "ko")).toMatchObject({ code: "ko", gl: "kr", hl: "ko" });
  });

  test("parseGoogleNewsRss extracts items and strips HTML from descriptions", () => {
    const xml = `<rss><channel><item>
      <title>OT Security Market &amp; Forecast</title>
      <link>https://news.google.com/rss/articles/abc?oc=5</link>
      <description>&lt;a href="https://example.com"&gt;OT Security Market&lt;/a&gt; grows to $58.94 billion</description>
    </item><item>
      <title>Second item</title><link>https://news.google.com/rss/articles/def</link><description>summary</description>
    </item></channel></rss>`;
    const sources = parseGoogleNewsRss(xml, 1);
    expect(sources).toHaveLength(1);
    expect(sources[0].title).toBe("OT Security Market & Forecast");
    expect(sources[0].url).toContain("news.google.com/rss/articles/abc");
    expect(sources[0].snippet).not.toContain("<a");
    expect(sources[0].snippet).toContain("OT Security Market grows to $58.94 billion");
  });

  test("parseBingHtml decodes Bing redirect URLs and extracts title/snippet", () => {
    const target = "https://example.com/ot-market";
    const encoded = Buffer.from(target, "utf-8").toString("base64url");
    const html = `<ol><li class="b_algo"><h2><a href="https://www.bing.com/ck/a?u=a1${encoded}&amp;ntb=1">OT <strong>Security</strong> Market</a></h2><p class="b_lineclamp2">Market size &amp; growth</p></li></ol>`;
    const sources = parseBingHtml(html, 5);
    expect(sources).toHaveLength(1);
    expect(sources[0].url).toBe(target);
    expect(sources[0].title).toBe("OT Security Market");
    expect(sources[0].snippet).toBe("Market size & growth");
  });

  test("parseDuckDuckGoHtml decodes uddg redirect links", () => {
    const html = `<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fot">OT Market</a><a class="result__snippet">Snippet text</a>`;
    const sources = parseDuckDuckGoHtml(html, 5);
    expect(sources).toHaveLength(1);
    expect(sources[0].url).toBe("https://example.com/ot");
    expect(sources[0].snippet).toBe("Snippet text");
  });

  test("parseDuckDuckGoHtml decodes entities once without double-unescaping", () => {
    const html = `<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fot">A &amp;lt;tag&amp;gt; &amp;amp; B</a><a class="result__snippet">x</a>`;
    const sources = parseDuckDuckGoHtml(html, 5);
    expect(sources[0].title).toBe("A &lt;tag&gt; &amp; B");
  });
});
