// Guards the "double namespace" bug class: a translator bound to namespace X
// (useTranslations("X") / getTranslations("X")) called with a key that
// already starts with "X." resolves to X.X.* and throws MISSING_MESSAGE.
// Covers both string-literal keys and string constants passed as keys (e.g.
// t(IRR_GUARD_DIAGNOSTIC_KEY)). Also checks every statically-bound call
// resolves in ko.json and en.json.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { activeLocaleEntries, locales as registryLocales } from "../../app/web-next/i18n/config.ts";

const ROOT = join(import.meta.dirname, "../../app/web-next");
/** Active registry catalogs (ADR-0230 §3.2; preview locales may be partial, so
 * statically-bound key resolution is enforced for active locales). */
const catalogs = activeLocaleEntries.map(
  (entry) => [entry.code, JSON.parse(readFileSync(join(ROOT, `locales/${entry.code}.json`), "utf8"))] as const,
);

const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "node_modules") walk(p, out);
    } else if (/\.tsx?$/.test(name) && !/\.(test|generated)\.tsx?$/.test(name)) out.push(p);
  }
  return out;
};

const resolves = (cat: unknown, path: string): boolean => {
  let cur: unknown = cat;
  for (const seg of path.split(".")) {
    if (cur === null || typeof cur !== "object" || !(seg in (cur as object))) return false;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return typeof cur === "string";
};

const BIND = /(?:const|let)\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*(?:"([^"]*)")?\s*\)/g;
const CONST_DECL = /(export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=]+)?=\s*"([^"]*)"/g;
const IDENT_CALL = (v: string) => new RegExp(`(?<![\\w.])${v}\\(\\s*([A-Za-z_$][\\w$]*)\\s*[,)]`, "g");

export function scanNamespaceKeys(): { doubled: string[]; unresolved: string[] } {
  const doubled: string[] = [];
  const unresolved: string[] = [];
  const files = ["app", "components", "lib"].flatMap((d) => walk(join(ROOT, d)));
  const sources = new Map(files.map((file) => [file, readFileSync(file, "utf8")] as const));
  // String constants used as translator keys — e.g. `t(IRR_GUARD_DIAGNOSTIC_KEY)`.
  // Literal-only scanning missed the same double-namespace bug through a constant.
  const localConsts = new Map<string, Map<string, string>>();
  const exportedConsts = new Map<string, Set<string>>();
  for (const [file, src] of sources) {
    const local = new Map<string, string>();
    for (const m of src.matchAll(CONST_DECL)) {
      local.set(m[2], m[3]);
      if (m[1]) exportedConsts.set(m[2], new Set([...(exportedConsts.get(m[2]) ?? []), m[3]]));
    }
    localConsts.set(file, local);
  }
  const constValue = (file: string, ident: string): string | undefined => {
    const local = localConsts.get(file)?.get(ident);
    if (local !== undefined) return local;
    const exported = exportedConsts.get(ident);
    return exported?.size === 1 ? [...exported][0] : undefined;
  };

  for (const [file, src] of sources) {
    const rel = file.slice(ROOT.length + 1);
    const binds = new Map<string, string[]>();
    for (const m of src.matchAll(BIND)) binds.set(m[1], [...(binds.get(m[1]) ?? []), m[2] ?? ""]);
    const check = (v: string, nss: string[], key: string, display: string, index: number) => {
      const line = src.slice(0, index).split("\n").length;
      const ok = nss.some((ns) => catalogs.every(([, catalog]) => resolves(catalog, ns ? `${ns}.${key}` : key)));
      if (ok) return;
      if (nss.some((ns) => ns && key.startsWith(`${ns}.`))) doubled.push(`${rel}:${line} ${v}(${display})`);
      else unresolved.push(`${rel}:${line} ${v}(${display}) in ns ${JSON.stringify(nss)}`);
    };
    for (const [v, nss] of binds) {
      const call = new RegExp(`(?<![\\w.])${v}\\(\\s*"([A-Za-z][\\w.]*)"`, "g");
      for (const m of src.matchAll(call)) check(v, nss, m[1], `"${m[1]}"`, m.index);
      for (const m of src.matchAll(IDENT_CALL(v))) {
        const ident = m[1];
        const key = constValue(file, ident);
        if (key === undefined || !/^[A-Za-z][\w.]*$/.test(key)) continue;
        check(v, nss, key, ident, m.index);
      }
    }
    // translators passed as parameters are scoped to "common" by every caller
    for (const m of src.matchAll(/(?<![\w.])(tc|tCommon)\(\s*"common\.([\w.]+)"/g)) {
      if (binds.get(m[1])?.includes("common"))
        doubled.push(`${rel}:${src.slice(0, m.index).split("\n").length} ${m[1]}("common.${m[2]}")`);
    }
  }
  return { doubled, unresolved };
}

describe("i18n namespace-scoped keys", () => {
  const r = scanNamespaceKeys();
  test("registry locales include all active entries (data-driven list)", () => {
    expect(registryLocales).toContain("ja");
    expect(catalogs.map(([locale]) => locale)).toEqual(["ko", "en", "ja"]);
  });
  test("no translator is called with its own namespace prefix", () => {
    expect(r.doubled).toEqual([]);
  });
  test("every statically bound key resolves in every registry catalog", () => {
    expect(r.unresolved).toEqual([]);
  });
});
