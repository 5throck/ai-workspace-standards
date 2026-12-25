// @version 1.0.0
// translate-library-ja.ts — generates the missing Japanese counterpart for every
// governance library document family (policies, procedures, checklists,
// references, templates, design docs, DD docs and guidelines) and registers it
// in app/web-next/lib/library.generated.ts.
//
// Source preference: the English counterpart when a family has one, else the
// Korean source. Markdown is translated with the shared i18n.localize_fields
// prompt through translate-wiki's protected markdown plan (code, links, URLs
// and marker tokens survive verbatim). YAML checklists/procedures are written
// under i18n/ja/ (so the source-directory validators never see them) and only
// prose fields are translated; ids, enums, keys and codes stay identical.
//
// Usage:
//   bun scripts/co-newbiz/translate-library-ja.ts [--dry-run] [--only <family-id>]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import * as yaml from "js-yaml";
import { translateStringMap, type TranslateCall } from "./lib/llm-translate.ts";
import { parseFrontmatter } from "./sync-wiki-projection.ts";
import { translateWikiBody } from "./translate-wiki.ts";
import type { ChecklistItemDef, LibraryDocContent, LibraryDocSummary } from "../../app/web-next/lib/library.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const GEN_PATH = join(ROOT, "app", "web-next", "lib", "library.generated.ts");
const DRY = process.argv.includes("--dry-run");
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.slice("--only=".length);

const COUPLINE = /^counterpart:\s*(\S+)\s*$/m;

function normalize(s: string): string {
  return s.replace(/\r\n/g, "\n");
}

function normalizeWidths(s: string): string {
  return s.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}

interface Family {
  key: string;
  docs: LibraryDocContent[];
}

function buildFamilies(docs: LibraryDocContent[]): Family[] {
  const idByFile = new Map<string, string>();
  for (const doc of docs) idByFile.set(doc.file, doc.id);
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let p = parent.get(id) ?? id;
    if (p !== id) {
      p = find(p);
      parent.set(id, p);
    }
    return p;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const doc of docs) parent.set(doc.id, doc.id);
  for (const doc of docs) {
    const counterpart = doc.content.match(COUPLINE)?.[1];
    if (!counterpart) continue;
    const slash = doc.file.lastIndexOf("/");
    const targetFile = (slash >= 0 ? doc.file.slice(0, slash + 1) : "") + counterpart;
    const targetId = idByFile.get(targetFile);
    if (targetId) union(doc.id, targetId);
  }
  // Also group by filename stem (strip locale suffix) for docs without counterpart frontmatter.
  const byStem = new Map<string, string>();
  for (const doc of docs) {
    const stem = doc.file.replace(/_(?:ko|en|ja)(?=\.)/, "").replace(/\.(md|yaml)$/, "");
    const existing = byStem.get(stem);
    if (existing) union(existing, doc.id);
    else byStem.set(stem, doc.id);
  }
  const groups = new Map<string, LibraryDocContent[]>();
  for (const doc of docs) {
    const rootId = find(doc.id);
    const group = groups.get(rootId) ?? [];
    group.push(doc);
    groups.set(rootId, group);
  }
  return [...groups.entries()].map(([key, group]) => ({
    key,
    docs: group.sort((a, b) => (a.lang === "en" ? -1 : b.lang === "en" ? 1 : 0)),
  }));
}

function targetFileFor(source: LibraryDocContent): string {
  if (source.file.endsWith(".yaml")) return `i18n/ja/${source.file}`;
  const base = source.file.replace(/_(?:ko|en)\.md$/, ".md");
  return base.replace(/\.md$/, "_ja.md");
}

function targetIdFor(source: LibraryDocContent): string {
  return `${source.id}-ja`;
}

function protectValue(value: string): { text: string; restores: Map<string, string> } {
  const restores = new Map<string, string>();
  let seq = 0;
  const protect = (match: string): string => {
    const token = `[[p${seq++}]]`;
    restores.set(token, match);
    return token;
  };
  let text = value;
  text = text.replace(/`[^`\n]+`/g, protect);
  text = text.replace(/<\/?[A-Za-z][^>\n]*>/g, protect);
  text = text.replace(/training-token:\{[^}\n]+\}/g, protect);
  text = text.replace(/\bhttps?:\/\/[^\s<>"')\]]+/g, protect);
  return { text, restores };
}

function restoreValue(text: string, restores: Map<string, string>): string {
  let out = text;
  for (const [token, original] of restores) out = out.split(token).join(original);
  return out;
}

const YAML_PROSE_KEYS = new Set([
  "title",
  "text",
  "description",
  "completion_criteria",
  "notes",
  "note",
  "purpose",
  "summary",
  "label",
  "question",
  "rationale",
  "guidance",
  "criteria",
  "detail",
  "message",
  "prompt",
]);

function collectYamlProse(node: unknown, path: string[], out: Array<{ path: string[]; value: string }>): void {
  if (Array.isArray(node)) {
    for (const [index, item] of node.entries()) collectYamlProse(item, [...path, String(index)], out);
    return;
  }
  if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      collectYamlProse(value, [...path, key], out);
    }
    return;
  }
  if (typeof node !== "string" || path.length === 0) return;
  const key = path[path.length - 1];
  if (!YAML_PROSE_KEYS.has(key)) return;
  if (!/\s/.test(node.trim())) return;
  if (/^[a-z0-9_.:/#-]+$/.test(node.trim())) return;
  out.push({ path, value: node });
}

function setAtPath(root: unknown, path: string[], value: string): void {
  let cursor = root as Record<string, unknown> | unknown[];
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    cursor = (cursor as Record<string, unknown>)[key] as Record<string, unknown> | unknown[];
  }
  (cursor as Record<string, unknown>)[path[path.length - 1]] = value;
}

async function translateYamlChunk(
  chunk: Record<string, string>,
  callLlm?: TranslateCall,
): Promise<Record<string, string>> {
  try {
    return await translateStringMap(chunk, "ja", { callLlm });
  } catch {
    const keys = Object.keys(chunk);
    if (keys.length <= 1) {
      const key = keys[0];
      console.warn(`  yaml value ${key} failed validation after retry; keeping source value`);
      return { ...chunk };
    }
    const mid = Math.floor(keys.length / 2);
    const left: Record<string, string> = {};
    const right: Record<string, string> = {};
    keys.forEach((key, index) => {
      if (index < mid) left[key] = chunk[key];
      else right[key] = chunk[key];
    });
    return { ...(await translateYamlChunk(left, callLlm)), ...(await translateYamlChunk(right, callLlm)) };
  }
}

async function translateYaml(
  content: string,
  sourceFile: string,
  targetFile: string,
  callLlm?: TranslateCall,
): Promise<{ content: string; title?: string }> {
  const doc = yaml.load(content, { schema: yaml.JSON_SCHEMA }) as Record<string, unknown>;
  const entries: Array<{ path: string[]; value: string }> = [];
  collectYamlProse(doc, [], entries);
  const source: Record<string, string> = {};
  const restores: Record<string, Map<string, string>> = {};
  entries.forEach((entry, index) => {
    const key = `v${index}`;
    const protectedValue = protectValue(entry.value);
    source[key] = protectedValue.text;
    restores[key] = protectedValue.restores;
  });
  const translated: Record<string, string> = {};
  const keys = Object.keys(source);
  for (let i = 0; i < keys.length; i += 80) {
    const chunk: Record<string, string> = {};
    for (const key of keys.slice(i, i + 80)) chunk[key] = source[key];
    Object.assign(translated, await translateYamlChunk(chunk, callLlm));
  }
  entries.forEach((entry, index) => {
    const key = `v${index}`;
    const value = translated[key] ?? entry.value;
    setAtPath(doc, entry.path, restoreValue(value, restores[key]));
  });
  const dumped = yaml.dump(doc, { schema: yaml.JSON_SCHEMA, lineWidth: -1, noRefs: true, sortKeys: false });
  const relCounterpart = relative(dirname(targetFile), sourceFile).split("\\").join("/");
  return {
    content: normalizeWidths(`# counterpart: ${relCounterpart}\n${normalize(dumped)}`),
    title: typeof doc.title === "string" ? normalizeWidths(doc.title) : undefined,
  };
}

function formatFrontmatter(attrs: Record<string, unknown>): string {
  const dumped = yaml
    .dump(attrs, { schema: yaml.JSON_SCHEMA, lineWidth: -1, noRefs: true, sortKeys: false })
    .replace(/^((?:source_verified_on|verified_on): )(\d{4}-\d{2}-\d{2})$/gm, "$1'$2'");
  return `---\n${dumped}---\n`;
}

async function translateMarkdown(
  raw: string,
  sourceFile: string,
  callLlm?: TranslateCall,
): Promise<{ content: string; title?: string }> {
  const { attrs, body } = parseFrontmatter(raw);
  const nextAttrs: Record<string, unknown> = { ...attrs };
  delete nextAttrs.lang_reason;
  nextAttrs.lang = "ja";
  nextAttrs.counterpart = sourceFile.split("/").pop() ?? sourceFile;
  let title: string | undefined;
  if (typeof nextAttrs.title === "string" && nextAttrs.title.trim()) {
    try {
      const translated = await translateStringMap({ title: nextAttrs.title }, "ja", { callLlm });
      title = translated.title;
      nextAttrs.title = title;
    } catch {
      title = String(nextAttrs.title);
    }
  }
  const translatedBody = await translateWikiBody(body, "ja", { callLlm, fallbackOnFailure: true });
  if (!title) {
    const h1 = translatedBody.match(/^#\s+(.+?)\s*$/m)?.[1];
    if (h1) title = h1;
  }
  return {
    content: normalizeWidths(`${formatFrontmatter(nextAttrs)}${translatedBody}`),
    title: title ? normalizeWidths(title) : undefined,
  };
}

async function main() {
  const mod = await import(GEN_PATH);
  const DOCS: LibraryDocSummary[] = mod.LIBRARY_DOCS;
  const CONTENT: Record<string, LibraryDocContent> = mod.LIBRARY_CONTENT;
  const ITEMS: Record<string, ChecklistItemDef[]> = mod.LIBRARY_CHECKLIST_ITEMS;
  const OVERLAY = mod.LIBRARY_WORKSPACE_OVERLAY;
  const BF_OVERLAY = mod.LIBRARY_BROWNFIELD_WORKSPACE_OVERLAY;

  const allDocs = Object.values(CONTENT);
  const families = buildFamilies(allDocs);
  const newDocs: LibraryDocSummary[] = [];
  const newContent: Record<string, LibraryDocContent> = {};
  const pending: Array<{ family: Family; source: LibraryDocContent; file: string; id: string }> = [];

  for (const family of families) {
    if (family.docs.some((d) => d.lang === "ja")) continue;
    if (ONLY && !family.docs.some((d) => d.id === ONLY)) continue;
    const source = family.docs.find((d) => d.lang === "en") ?? family.docs[0];
    if (!source) continue;
    const file = targetFileFor(source);
    const id = targetIdFor(source);
    if (CONTENT[id] && existsSync(join(ROOT, file))) continue;
    pending.push({ family, source, file, id });
  }

  console.log(`library ja translation: ${pending.length} missing family(ies)`);
  if (DRY) {
    for (const p of pending) console.log(`  would create ${p.id} -> ${p.file} (from ${p.source.id})`);
    return;
  }

  const register = (p: (typeof pending)[number], content: string, title?: string) => {
    const summary: LibraryDocSummary = {
      ...p.source,
      id: p.id,
      title: title ?? p.source.title,
      file: p.file,
      lang: "ja",
    };
    delete (summary as Partial<LibraryDocContent>).content;
    newDocs.push(summary);
    newContent[p.id] = { ...summary, content };
  };

  const toTranslate: typeof pending = [];
  for (const p of pending) {
    const targetAbs = join(ROOT, p.file);
    if (existsSync(targetAbs)) {
      const content = readFileSync(targetAbs, "utf-8");
      let title: string | undefined;
      if (p.file.endsWith(".yaml")) {
        try {
          const doc = yaml.load(content, { schema: yaml.JSON_SCHEMA }) as { title?: unknown };
          title = typeof doc?.title === "string" ? doc.title : undefined;
        } catch {
          title = undefined;
        }
      } else {
        const parsed = parseFrontmatter(content);
        title = typeof parsed.attrs.title === "string" ? parsed.attrs.title : parsed.body.match(/^#\s+(.+?)\s*$/m)?.[1];
      }
      register(p, content, title);
      console.log(`reused existing ${p.id} -> ${p.file}`);
      continue;
    }
    toTranslate.push(p);
  }

  const concurrency = Math.max(1, Number(process.env.LIB_JA_CONCURRENCY ?? 4));
  const failures: Array<{ id: string; error: string }> = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < toTranslate.length) {
      const p = toTranslate[cursor++];
      try {
        const sourceRaw = readFileSync(join(ROOT, p.source.file), "utf-8");
        let result: { content: string; title?: string };
        if (p.file.endsWith(".yaml")) result = await translateYaml(sourceRaw, p.source.file, p.file);
        else result = await translateMarkdown(sourceRaw, p.source.file);
        const targetAbs = join(ROOT, p.file);
        mkdirSync(dirname(targetAbs), { recursive: true });
        writeFileSync(targetAbs, result.content);
        register(p, result.content, result.title);
        console.log(`created ${p.id} -> ${p.file} (from ${p.source.id}, ${result.content.length} chars)`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push({ id: p.id, error: message });
        console.error(`FAILED ${p.id}: ${message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, toTranslate.length) }, () => worker()));
  if (failures.length > 0) {
    console.error(`library ja translation: ${failures.length} failure(s): ${failures.map((f) => f.id).join(", ")}`);
    process.exitCode = 1;
  }

  if (newDocs.length === 0) return;
  const nextDocs = [...DOCS, ...newDocs];
  const nextContent = { ...CONTENT, ...newContent };
  const src = readFileSync(GEN_PATH, "utf-8");
  const head = src.slice(0, src.indexOf("export const LIBRARY_DOCS"));
  const next =
    head +
    `export const LIBRARY_DOCS: LibraryDocSummary[] = ${JSON.stringify(nextDocs, null, 2)};\n\n` +
    `export const LIBRARY_CONTENT: Record<string, LibraryDocContent> = ${JSON.stringify(nextContent, null, 2)};\n\n` +
    `export const LIBRARY_CHECKLIST_ITEMS: Record<string, ChecklistItemDef[]> = ${JSON.stringify(ITEMS, null, 2)};\n\n` +
    `// Source: checklists/_overlays/greenfield-workspace-scope.yaml (read by lib/greenfield-subtrack.ts; null = no overlay, fail-closed to A).\n` +
    `export const LIBRARY_WORKSPACE_OVERLAY: unknown = ${JSON.stringify(OVERLAY, null, 2)};\n\n` +
    `// Source: checklists/_overlays/brownfield-workspace-scope.yaml (read by lib/brownfield-subtrack.ts; null = no overlay, fail-closed to A).\n` +
    `export const LIBRARY_BROWNFIELD_WORKSPACE_OVERLAY: unknown = ${JSON.stringify(BF_OVERLAY, null, 2)};\n`;
  writeFileSync(GEN_PATH, next);
  console.log(`library.generated.ts updated (+${newDocs.length} ja docs)`);
}

if (import.meta.main) {
  await main();
}
