/**
 * The training-profile preflight lives in db/lib/guarded-fetch.ts, so application code that imported the
 * network functions of scripts/lib/ssrf.ts directly would bypass it.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Glob } from "bun";

const ROOT = resolve(import.meta.dir, "../..");
const TREES = [
  "app/web-next/{app,components,lib}/**/*",
  "app/web-next/*",
  "db/**/*",
  "mcp/**/*",
  "packages/**/*",
  "scripts/co-newbiz/**/*",
];
/** Any module specifier that names scripts/lib/ssrf, with or without an extension. */
const SPECIFIER = /"[^"\s]*\blib\/ssrf(?:\.[cm]?[jt]s)?"/;
/** The one permitted form: a static named import or re-export. */
const NAMED = /\b(?:import|export)\s*\{([^}]*)\}\s*from\s*("[^"\s]*\blib\/ssrf(?:\.[cm]?[jt]s)?")/g;

/**
 * True when `source` can reach safeFetch/fetchPinned of lib/ssrf. It fails closed: after transpiling (which drops
 * comments and type-only imports and normalizes quotes), any reference that is not a static named import or
 * re-export without those two names is a bypass: namespace import, star re-export, dynamic import, require.
 */
function bypasses(source: string, loader: "ts" | "tsx" = "ts"): boolean {
  const code = new Bun.Transpiler({ loader }).transformSync(source);
  const rest = code.replace(NAMED, (statement, names: string) =>
    /\b(?:safeFetch|fetchPinned|default)\b/.test(names) ? statement : "",
  );
  return SPECIFIER.test(rest);
}

describe("outbound fetch goes through the training-profile guard", () => {
  const from = '"../../../scripts/lib/ssrf.ts"';
  test.each([
    `import { safeFetch } from ${from}; safeFetch("u");`,
    `import { fetchPinned as f } from ${from}; f();`,
    `import * as ssrf from ${from}; ssrf.safeFetch("u");`,
    `export * from ${from};`,
    `export * as ssrf from ${from};`,
    `export { safeFetch } from ${from};`,
    `const { safeFetch } = await import(${from}); safeFetch("u");`,
    `const m = await import(${from}); m.safeFetch("u");`,
    `import(${from}).then((m) => m.safeFetch("u"));`,
    `const m = require(${from}); m.safeFetch("u");`,
    `import * as ssrf from "../scripts/lib/ssrf"; ssrf.safeFetch("u");`,
  ])("detects a bypass: %s", (source) => {
    expect(bypasses(source)).toBe(true);
  });

  test.each([
    `import type { SafeFetchInit } from ${from};`,
    `import { validateUrl, type SSRFValidationResult } from ${from}; validateUrl("u");`,
    `export { validateUrl } from ${from};`,
    `// import * as ssrf from ${from};`,
    `import { safeFetch } from "../../../db/lib/guarded-fetch.ts"; safeFetch("u");`,
  ])("allows: %s", (source) => {
    expect(bypasses(source)).toBe(false);
  });

  test("the scan covers files directly under app/web-next", () => {
    const direct = [...new Glob("app/web-next/*.ts").scanSync({ cwd: ROOT })].map((f) => f.replaceAll("\\", "/"));
    expect(TREES).toContain("app/web-next/*");
    expect(direct).toContain("app/web-next/proxy.ts");
  });

  test("no application file takes safeFetch or fetchPinned from scripts/lib/ssrf.ts", () => {
    const offenders: string[] = [];
    let scanned = 0;
    for (const tree of TREES) {
      for (const file of new Glob(`${tree}.{ts,tsx,mts,cts,js,mjs,cjs}`).scanSync({ cwd: ROOT })) {
        const path = file.replaceAll("\\", "/");
        if (/(^|\/)(node_modules|\.next)\//.test(path) || path === "db/lib/guarded-fetch.ts") continue;
        scanned++;
        const src = readFileSync(resolve(ROOT, path), "utf8");
        if (bypasses(src, path.endsWith("x") ? "tsx" : "ts")) offenders.push(path);
      }
    }
    expect(scanned).toBeGreaterThan(100);
    expect(offenders).toEqual([]);
  });
});
