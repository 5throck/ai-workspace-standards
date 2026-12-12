import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

const source = readFileSync(resolve(import.meta.dir, "../../templates/common/skills/handbook/assets/js/lang-switcher.js"), "utf8");

function switcher(href: string, stored: string | null = null) {
  const current = new URL(href);
  const navigations: string[] = [];
  const requests: string[] = [];
  let onChange = () => {};
  const select = {
    value: "",
    options: ["", "en", "ja", "es"].map((value) => ({ value, disabled: false })),
    addEventListener(_event: string, handler: () => void) { onChange = handler; },
  };
  const location = {
    pathname: current.pathname,
    protocol: current.protocol,
    get href() { return href; },
    set href(value: string) { navigations.push(value); },
    replace(value: string) { navigations.push(value); },
  };
  const saved: string[] = [];
  runInNewContext(source, {
    URL,
    window: { location },
    document: { getElementById: (id: string) => id === "lang-switcher" ? {} : select },
    localStorage: { getItem: () => stored, setItem: (_key: string, value: string) => saved.push(value) },
    sessionStorage: { getItem: () => null, setItem: () => {} },
    fetch: (url: string) => { requests.push(url); return Promise.resolve({ ok: true }); },
  });
  return { select, onChange: () => onChange(), navigations, requests, saved };
}

describe("handbook language navigation", () => {
  test("navigates to a supported sibling and clears query and fragment", () => {
    const app = switcher("https://example.test/guide/page_ja.html?q=1#section");
    app.select.value = "en";
    app.onChange();
    expect(app.navigations).toEqual(["https://example.test/guide/page_en.html"]);
    expect(app.saved).toEqual(["en"]);
  });

  test("rejects an attacker-controlled option without storing or navigating", () => {
    const app = switcher("https://example.test/guide/page.html");
    app.select.value = "</option><script>alert(1)</script>";
    app.onChange();
    expect(app.navigations).toEqual([]);
    expect(app.saved).toEqual([]);
  });

  test("keeps double-slash paths on the current origin for probes and navigation", () => {
    const app = switcher("https://example.test//evil.test/page.html");
    app.select.value = "ja";
    app.onChange();
    expect(app.navigations).toEqual(["https://example.test//evil.test/page_ja.html"]);
    expect(app.requests.every((url) => new URL(url).origin === "https://example.test")).toBe(true);
  });

  test("supports directory indexes and local file pages", () => {
    const index = switcher("https://example.test/guide/");
    index.select.value = "es";
    index.onChange();
    expect(index.navigations).toEqual(["https://example.test/guide/index_es.html"]);

    const file = switcher("file:///tmp/guide/page_en.html");
    file.select.value = "";
    file.onChange();
    expect(file.navigations).toEqual(["file:///tmp/guide/page.html"]);
    expect(file.requests).toEqual([]);
  });

  test("ignores a malicious stored preference", () => {
    const app = switcher("https://example.test/guide/page.html", "javascript:alert(1)");
    expect(app.navigations).toEqual([]);
  });

  test("redirects a stored supported preference after the availability probe", async () => {
    const app = switcher("https://example.test/guide/page.html", "en");
    await Promise.resolve();
    expect(app.navigations).toEqual(["https://example.test/guide/page_en.html"]);
  });

  test("resolves the Korean canonical page after the availability probe", async () => {
    const app = switcher("https://example.test/guide/page_en.html");
    app.select.value = "";
    app.onChange();
    await Promise.resolve();
    expect(app.navigations).toEqual(["https://example.test/guide/page.html"]);
  });
});
