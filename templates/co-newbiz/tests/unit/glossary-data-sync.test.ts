// @version 1.1.0
/**
 * app/web-next/lib/glossary-data.generated.ts is the projection the UI tooltip,
 * /api/glossary, MCP lookup_term and the admin glossary page read. It is
 * generated from glossary/*.yaml by scripts/co-newbiz/generate-glossary-data.ts
 * (ADR-0022, FR-SYS-04). This guard fails when the YAML and the projection diverge.
 *
 * Multilingual locale maps (design 2026-12-19-multilingual-coverage §10): the
 * projection passes `definition` / `why_it_matters` maps through and derives
 * compatibility fields `definition_ko` / `why_it_matters_ko` from `ko`.
 */
import { test, expect, describe } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as yaml from "js-yaml";
import { GLOSSARY_TERMS } from "../../app/web-next/lib/glossary-data.generated.ts";
import { normalizeGlossaryTerm } from "../../app/web-next/lib/glossary-generate.ts";

const REPO = resolve(import.meta.dirname, "../..");

describe("glossary-data.generated.ts matches glossary/*.yaml", () => {
  test("generator --check exits 0 (byte-identical projection)", () => {
    const proc = Bun.spawnSync(["bun", "scripts/co-newbiz/generate-glossary-data.ts", "--check"], {
      cwd: REPO,
      stdout: "pipe",
      stderr: "pipe",
    });
    const out = new TextDecoder().decode(proc.stdout) + new TextDecoder().decode(proc.stderr);
    expect(proc.exitCode, out).toBe(0);
  });

  test("every YAML term is projected with identical fields (plus derived compat fields), and nothing extra", () => {
    const expected: Array<Record<string, unknown>> = [];
    const localizedPath = join(REPO, "glossary", "aliases-localized.json");
    const localized = existsSync(localizedPath)
      ? (JSON.parse(readFileSync(localizedPath, "utf8")) as Record<string, Record<string, string[]>>)
      : {};
    for (const f of readdirSync(join(REPO, "glossary"))
      .filter((n) => n.endsWith(".yaml") && !n.startsWith("_"))
      .sort()) {
      const doc = yaml.load(readFileSync(join(REPO, "glossary", f), "utf8"), { schema: yaml.JSON_SCHEMA }) as {
        terms: Record<string, Record<string, unknown>>;
      };
      for (const [key, entry] of Object.entries(doc.terms)) {
        const extra = localized[key] ? { aliases_localized: localized[key] } : {};
        expected.push(normalizeGlossaryTerm({ key, ...entry, ...extra }));
      }
    }
    expect(GLOSSARY_TERMS.length).toBe(expected.length);
    expect(JSON.parse(JSON.stringify(GLOSSARY_TERMS))).toEqual(expected);
  });

  test("maps preserve every required locale and derived compatibility fields match ko", () => {
    for (const term of GLOSSARY_TERMS) {
      expect(term.definition.ko.length, term.key).toBeGreaterThan(0);
      expect(term.definition.en.length, term.key).toBeGreaterThan(0);
      expect(term.definition.ja.length, term.key).toBeGreaterThan(0);
      expect(term.why_it_matters.ko.length, term.key).toBeGreaterThan(0);
      expect(term.why_it_matters.en.length, term.key).toBeGreaterThan(0);
      expect(term.why_it_matters.ja.length, term.key).toBeGreaterThan(0);
      expect(term.definition_ko, term.key).toBe(term.definition.ko);
      expect(term.why_it_matters_ko, term.key).toBe(term.why_it_matters.ko);
    }
  });
});
