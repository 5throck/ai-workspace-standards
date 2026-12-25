import { describe, expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";
const requireWeb = createRequire(`${import.meta.dir}/../../app/web-next/package.json`);
const { createElement } = requireWeb("react");
const { renderToStaticMarkup } = requireWeb("react-dom/server");
const { ThemeBootstrap } = requireWeb("./components/ThemeBootstrap.tsx");

function runBootstrap(value: string | Error | null) {
  const markup = renderToStaticMarkup(createElement(ThemeBootstrap));
  const script = markup.match(/<script>([\s\S]*?)<\/script[^>]*>/i)?.[1];
  if (!script) throw new Error("Server did not render the theme bootstrap");
  const document = { documentElement: { dataset: {} as Record<string, string> } };
  const localStorage = {
    getItem() {
      if (value instanceof Error) throw value;
      return value;
    },
  };
  runInNewContext(script, { document, localStorage });
  return document.documentElement.dataset.theme;
}

describe("theme bootstrap", () => {
  test("restores stored light and dark preferences", () => {
    expect(runBootstrap("dark")).toBe("dark");
    expect(runBootstrap("light")).toBe("light");
  });
  test("keeps the default when storage is unavailable or the value is invalid", () => {
    expect(runBootstrap(new Error("blocked"))).toBeUndefined();
    expect(runBootstrap("invalid")).toBeUndefined();
    expect(runBootstrap(null)).toBeUndefined();
  });
});
