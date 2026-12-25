// @version 1.0.0
/**
 * Exact framework version scrub (design 2026-12-19-web-assessment-final-residuals
 * §2, FIND-0018). Covers the pure loader transform and the next.config.ts
 * Turbopack rule wiring: exact Next/React version literals become 0.0.0
 * consistently (including symbol keys), non-version content is preserved, and
 * the transform is idempotent.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dirname, "..", "..");
const APP_ROOT = join(REPO_ROOT, "app", "web-next");
const request = createRequire(import.meta.url);

const loader = request(join(APP_ROOT, "lib", "next-version-scrub-loader.cjs")) as {
  (this: { getOptions?: () => Record<string, unknown>; query?: Record<string, unknown> }, source: string): string;
  PLACEHOLDER: string;
  normalizeVersions: (input: unknown) => string[];
  scrubVersions: (text: string, versions: string[] | string, placeholder?: string) => string;
};

function readVersion(pkgPath: string): string {
  const pkg = JSON.parse(readFileSync(join(APP_ROOT, "node_modules", pkgPath), "utf8")) as { version?: unknown };
  if (typeof pkg.version !== "string") throw new Error(`no version in ${pkgPath}`);
  return pkg.version;
}

const actualNextVersion = readVersion(join("next", "package.json"));
const actualReactVersion = readVersion(join("react", "package.json"));
const actualReactDomVersion = readVersion(join("react-dom", "package.json"));

describe("scrubVersions (pure)", () => {
  test("installed package versions are read as concrete semver values", () => {
    expect(actualNextVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(actualReactVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(actualReactDomVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(loader.PLACEHOLDER).toBe("0.0.0");
  });

  test("replaces window.next version, symbol-key version and bare package@version", () => {
    const source = [
      `window.next={version:"${actualNextVersion}",appDir:!0}`,
      `const key = Symbol.for(\`@next/\${name}@\${"${actualNextVersion}"}\`);`,
      `"@next/router@${actualNextVersion}"`,
      `React.version = "${actualReactVersion}";`,
      `"react-dom@${actualReactDomVersion}"`,
    ].join("\n");
    const out = loader.scrubVersions(source, [actualNextVersion, actualReactVersion, actualReactDomVersion]);
    expect(out).toContain('window.next={version:"0.0.0",appDir:!0}');
    expect(out).toContain(`Symbol.for(\`@next/\${name}@\${"0.0.0"}\`)`);
    expect(out).toContain('"@next/router@0.0.0"');
    expect(out).toContain('React.version = "0.0.0";');
    expect(out).toContain('"react-dom@0.0.0"');
    expect(out).not.toContain(actualNextVersion);
    expect(out).not.toContain(actualReactVersion);
    expect(out).not.toContain(actualReactDomVersion);
  });

  test("replaces a standalone canary React version inside a message string", () => {
    const canary = "19.3.0-canary-89d7b2b4-20261123";
    const source = `"  - react-dom:  ${canary}\\nLearn more";`;
    const out = loader.scrubVersions(source, [canary]);
    expect(out).toBe('"  - react-dom:  0.0.0\\nLearn more";');
  });

  test("replacement is consistent across chunks (uniform symbol keys)", () => {
    const a = loader.scrubVersions(`const k = Symbol.for(\`@next/\${n}@\${"${actualNextVersion}"}\`);`, [
      actualNextVersion,
    ]);
    const b = loader.scrubVersions(`const k = Symbol.for(\`@next/\${n}@\${"${actualNextVersion}"}\`);`, [
      actualNextVersion,
    ]);
    expect(a).toBe(b);
    expect(a).toContain(`@\${"0.0.0"}`);
  });

  test("idempotent: scrubbing the output again changes nothing", () => {
    const source = `window.next={version:"${actualNextVersion}"}; "@next/router@${actualNextVersion}"; v="${actualReactVersion}"`;
    const once = loader.scrubVersions(source, [actualNextVersion, actualReactVersion]);
    const twice = loader.scrubVersions(once, [actualNextVersion, actualReactVersion]);
    expect(twice).toBe(once);
  });

  test("preserves non-version content, including numbers that merely contain the version", () => {
    const source = [
      `const head = "Next.js"; // not a version`,
      `const alpha = "${actualNextVersion}.10";`,
      `const beta = "1${actualNextVersion}";`,
      `const gamma = "v${actualNextVersion}";`,
      `const delta = "${actualNextVersion}-beta";`,
      `const epsilon = "0.0.0";`,
      `const numbers = [16, 5, 1, 2.5];`,
      `const plain = "hello world";`,
    ].join("\n");
    const out = loader.scrubVersions(source, [actualNextVersion]);
    expect(out).toBe(source);
  });

  test("normalizeVersions drops empty values and the placeholder itself", () => {
    expect(loader.normalizeVersions([" 16.5.1 ", "", "0.0.0", "16.5.1", "19.3.1"])).toEqual(["16.5.1", "19.3.1"]);
  });
});

describe("loader entry point", () => {
  test("reads versions from getOptions()", () => {
    const source = `window.next={version:"${actualNextVersion}"}`;
    const out = loader.call({ getOptions: () => ({ versions: [actualNextVersion] }) }, source);
    expect(out).toBe('window.next={version:"0.0.0"}');
  });

  test("falls back to this.query when getOptions is unavailable", () => {
    const source = `const version = "${actualNextVersion}";`;
    const out = loader.call({ query: { versions: [actualNextVersion] } }, source);
    expect(out).toBe('const version = "0.0.0";');
  });
});

describe("next.config.ts Turbopack rule wiring", () => {
  const configSource = readFileSync(join(APP_ROOT, "next.config.ts"), "utf8");

  test("registers the scrub loader under turbopack.rules for client Next/React modules", () => {
    expect(configSource).toMatch(/turbopack:\s*\{/);
    expect(configSource).toMatch(/rules:\s*\{/);
    expect(configSource).toContain("next-version-scrub-loader.cjs");
    expect(configSource).toContain('"browser"');
    expect(configSource).toContain("node_modules");
    expect(configSource).toContain("(?:next|react|react-dom)");
    // Existing hardening remains in place.
    expect(configSource).toMatch(/poweredByHeader:\s*false/);
  });
});
