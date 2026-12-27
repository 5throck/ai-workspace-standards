// @version 1.0.0
// v1.0.0 (2026-12-27, T-20261227-016 — design docs/designs/2026-12-27-gateguard-platform-coverage-design.md):
// Pure text editors for the GateGuard `pre_tool_call` shell hook in the user's
// `~/.hermes/config.yaml`. Hermes keeps comments and a large config in one YAML
// file, so the installer edits only the `hooks.pre_tool_call` subtree as text,
// then proves with a YAML parse that nothing else changed.
// Used by scripts/install-hermes-hooks.ts (L0 only; not propagated to templates).

import { isDeepStrictEqual } from "node:util";
import { load, JSON_SCHEMA } from "js-yaml";

export const HERMES_GATEGUARD_MATCHER = "write_file|patch";
export const HERMES_GATEGUARD_TIMEOUT_SECONDS = 30;

export interface HermesGateguardHookSpec {
  /** Full command Hermes runs via shlex.split (shell=false). */
  command: string;
  matcher?: string;
  timeout?: number;
}

type Doc = Record<string, any>;

function stripBom(text: string): { text: string; bom: string } {
  return text.startsWith("\uFEFF") ? { text: text.slice(1), bom: "\uFEFF" } : { text, bom: "" };
}

function parseDoc(text: string): Doc {
  const stripped = stripBom(text).text;
  if (stripped.trim() === "") return {};
  const doc = load(stripped, { schema: JSON_SCHEMA });
  if (doc === null || doc === undefined) return {};
  if (typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("config.yaml is not a YAML mapping");
  }
  return doc as Doc;
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function isBlankOrComment(line: string): boolean {
  const t = line.trim();
  return t === "" || t.startsWith("#");
}

function eolOf(text: string): string {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

interface Lines {
  lines: string[];
  eols: string[];
}

function splitLines(text: string): Lines {
  const lines: string[] = [];
  const eols: string[] = [];
  let rest = stripBom(text).text;
  for (;;) {
    const nl = rest.indexOf("\n");
    if (nl === -1) {
      lines.push(rest);
      eols.push("");
      break;
    }
    const crlf = nl > 0 && rest[nl - 1] === "\r";
    lines.push(rest.slice(0, crlf ? nl - 1 : nl));
    eols.push(crlf ? "\r\n" : "\n");
    rest = rest.slice(nl + 1);
    if (rest === "") break;
  }
  return { lines, eols };
}

function joinLines(doc: Lines, bom: string): string {
  let out = bom;
  for (let i = 0; i < doc.lines.length; i++) out += doc.lines[i] + doc.eols[i];
  return out;
}

const HOOKS_KEY = /^hooks\s*:\s*(#.*)?$|^["']hooks["']\s*:\s*(#.*)?$/;
const HOOKS_INLINE_EMPTY = /^hooks\s*:\s*\{\s*\}\s*(#.*)?$|^["']hooks["']\s*:\s*\{\s*\}\s*(#.*)?$/;
const ANY_HOOKS_KEY = /^hooks\s*:|^["']hooks["']\s*:/;
const ANY_PRE_TOOL_KEY = /^pre_tool_call\s*:|^["']pre_tool_call["']\s*:/;

function blockEnd(lines: string[], idx: number): number {
  let end = idx + 1;
  for (let i = idx + 1; i < lines.length; i++) {
    if (!isBlankOrComment(lines[i]) && indentOf(lines[i]) === 0) break;
    end = i + 1;
  }
  return end;
}

function childIndent(lines: string[], idx: number, end: number): number {
  for (let i = idx + 1; i < end; i++) {
    if (!isBlankOrComment(lines[i])) return indentOf(lines[i]);
  }
  return 2;
}

function findKey(lines: string[], keyRe: RegExp, from: number, to: number, indent: number): number {
  for (let i = from; i < to; i++) {
    if (isBlankOrComment(lines[i])) continue;
    if (indentOf(lines[i]) === indent && keyRe.test(lines[i].trim())) return i;
  }
  return -1;
}

function preToolBlockEnd(lines: string[], idx: number): number {
  let end = idx + 1;
  for (let i = idx + 1; i < lines.length; i++) {
    if (!isBlankOrComment(lines[i]) && indentOf(lines[i]) <= indentOf(lines[idx])) break;
    end = i + 1;
  }
  return end;
}

function itemIndent(lines: string[], keyIdx: number, end: number): number {
  const keyIndent = indentOf(lines[keyIdx]);
  for (let i = keyIdx + 1; i < end; i++) {
    if (!isBlankOrComment(lines[i]) && lines[i].trimStart().startsWith("-")) return indentOf(lines[i]);
  }
  return keyIndent + 2;
}

function yamlString(value: string): string {
  return JSON.stringify(value);
}

function hookEntryLines(spec: HermesGateguardHookSpec, indent: number): string[] {
  const pad = " ".repeat(indent);
  return [
    `${pad}- matcher: ${yamlString(spec.matcher ?? HERMES_GATEGUARD_MATCHER)}`,
    `${pad}  command: ${yamlString(spec.command)}`,
    `${pad}  timeout: ${spec.timeout ?? HERMES_GATEGUARD_TIMEOUT_SECONDS}`,
    `${pad}  fail_closed: false`,
  ];
}

function isGateguardEntry(entry: unknown): entry is Doc {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
  const command = (entry as Doc).command;
  return (
    typeof command === "string" && command.includes("gateguard-fact-force.ts") && command.includes("--platform hermes")
  );
}

export function hasHermesGateguardHook(text: string): boolean {
  const doc = parseDoc(text);
  const entries = doc.hooks?.pre_tool_call;
  return Array.isArray(entries) && entries.some(isGateguardEntry);
}

function findHooksTop(lines: string[]): number {
  return lines.findIndex(
    (l, i) => (i === 0 ? l.replace(/^\uFEFF/, "") : l).match(ANY_HOOKS_KEY) !== null && indentOf(l) === 0,
  );
}

function insertAt(doc: Lines, at: number, newLines: string[], eol: string): void {
  if (at > 0 && doc.eols[at - 1] === "") doc.eols[at - 1] = eol;
  doc.lines.splice(at, 0, ...newLines);
  doc.eols.splice(at, 0, ...newLines.map(() => eol));
}

function removeAt(doc: Lines, start: number, stop: number): void {
  doc.lines.splice(start, stop - start);
  doc.eols.splice(start, stop - start);
}

function removeGateguardItems(doc: Lines, keyIdx: number, end: number, indent: number): boolean {
  const starts: number[] = [];
  for (let i = keyIdx + 1; i < end; i++) {
    if (
      !isBlankOrComment(doc.lines[i]) &&
      indentOf(doc.lines[i]) === indent &&
      doc.lines[i].trimStart().startsWith("-")
    ) {
      starts.push(i);
    }
  }
  const ranges: Array<[number, number]> = [];
  for (let s = 0; s < starts.length; s++) {
    const start = starts[s];
    const stop = s + 1 < starts.length ? starts[s + 1] : end;
    const chunk = doc.lines.slice(start, stop).join("\n");
    if (chunk.includes("gateguard-fact-force.ts") && chunk.includes("--platform hermes")) {
      let cleanStop = stop;
      while (cleanStop > start + 1 && doc.lines[cleanStop - 1].trim() === "") cleanStop--;
      ranges.push([start, cleanStop]);
    }
  }
  for (let r = ranges.length - 1; r >= 0; r--) removeAt(doc, ranges[r][0], ranges[r][1]);
  return ranges.length > 0;
}

function trailingBlankStart(lines: string[], from: number, end: number): number {
  let at = end;
  while (at > from && lines[at - 1].trim() === "") at--;
  return at;
}

function verify(before: string, after: string, spec: HermesGateguardHookSpec | null): void {
  const a = parseDoc(before);
  const b = parseDoc(after);
  const expected: Doc = { ...a };
  const hooks: Doc = a.hooks ? { ...a.hooks } : {};
  const list: unknown[] = Array.isArray(hooks.pre_tool_call) ? [...hooks.pre_tool_call] : [];
  if (spec) {
    const entry = {
      matcher: spec.matcher ?? HERMES_GATEGUARD_MATCHER,
      command: spec.command,
      timeout: spec.timeout ?? HERMES_GATEGUARD_TIMEOUT_SECONDS,
      fail_closed: false,
    };
    // The installer owns the single GateGuard entry: replace any prior one.
    const kept = list.filter((e) => !isGateguardEntry(e));
    list.length = 0;
    list.push(...kept, entry);
  } else {
    const kept = list.filter((e) => !isGateguardEntry(e));
    list.length = 0;
    list.push(...kept);
  }
  if (list.length > 0) hooks.pre_tool_call = list;
  else delete hooks.pre_tool_call;
  if (Object.keys(hooks).length > 0) expected.hooks = hooks;
  else delete expected.hooks;
  if (!isDeepStrictEqual(b, expected)) {
    throw new Error(
      "verification failed: the edit would change more than the GateGuard pre_tool_call hook; nothing was written",
    );
  }
}

/** Add or update the GateGuard pre_tool_call hook in `~/.hermes/config.yaml` text. */
export function setHermesGateguardHook(text: string, spec: HermesGateguardHookSpec): string {
  const { bom } = stripBom(text);
  const doc = splitLines(text);
  const eol = eolOf(text);
  const { lines } = doc;

  // Idempotent when the exact entry is already there.
  const beforeDoc = parseDoc(text);
  const existing = beforeDoc.hooks?.pre_tool_call;
  const wanted = {
    matcher: spec.matcher ?? HERMES_GATEGUARD_MATCHER,
    command: spec.command,
    timeout: spec.timeout ?? HERMES_GATEGUARD_TIMEOUT_SECONDS,
    fail_closed: false,
  };
  if (Array.isArray(existing)) {
    const hit = existing.find(
      (e) =>
        isGateguardEntry(e) &&
        (e as Doc).command === wanted.command &&
        (e as Doc).matcher === wanted.matcher &&
        (e as Doc).timeout === wanted.timeout &&
        (e as Doc).fail_closed === false,
    );
    if (hit) return text;
  }

  const hooksIdx = findHooksTop(lines);
  if (hooksIdx < 0) {
    const at = trailingBlankStart(lines, 0, lines.length);
    removeAt(doc, at, lines.length);
    const block = ["hooks:", "  pre_tool_call:", ...hookEntryLines(spec, 4)];
    insertAt(doc, at, block, eol);
  } else if (HOOKS_INLINE_EMPTY.test(lines[hooksIdx].replace(/^\uFEFF/, ""))) {
    const block = ["hooks:", "  pre_tool_call:", ...hookEntryLines(spec, 4)];
    removeAt(doc, hooksIdx, hooksIdx + 1);
    insertAt(doc, hooksIdx, block, eol);
  } else if (!HOOKS_KEY.test(lines[hooksIdx].replace(/^\uFEFF/, ""))) {
    throw new Error("hooks uses an inline/layout this installer does not edit; edit config.yaml by hand");
  } else {
    const hEnd = blockEnd(lines, hooksIdx);
    const ci = childIndent(lines, hooksIdx, hEnd);
    const preIdx = findKey(lines, ANY_PRE_TOOL_KEY, hooksIdx + 1, hEnd, ci);
    if (preIdx < 0) {
      const at = trailingBlankStart(lines, hooksIdx + 1, hEnd);
      const block = [`${" ".repeat(ci)}pre_tool_call:`, ...hookEntryLines(spec, ci + 2)];
      insertAt(doc, at, block, eol);
    } else if (/pre_tool_call\s*:\s*\[\s*\]/.test(lines[preIdx])) {
      const pi = indentOf(lines[preIdx]);
      const block = [`${" ".repeat(pi)}pre_tool_call:`, ...hookEntryLines(spec, pi + 2)];
      removeAt(doc, preIdx, preIdx + 1);
      insertAt(doc, preIdx, block, eol);
    } else if (/pre_tool_call\s*:\s*\[/.test(lines[preIdx])) {
      throw new Error("pre_tool_call uses an inline list this installer does not edit; edit config.yaml by hand");
    } else {
      const preEnd = preToolBlockEnd(lines, preIdx);
      const ii = itemIndent(lines, preIdx, preEnd);
      removeGateguardItems(doc, preIdx, preEnd, ii);
      const preEnd2 = preToolBlockEnd(doc.lines, preIdx);
      const at = trailingBlankStart(doc.lines, preIdx + 1, preEnd2);
      insertAt(doc, at, hookEntryLines(spec, ii), eol);
    }
  }

  const after = joinLines(doc, bom);
  verify(text, after, spec);
  return after;
}

/** Remove the GateGuard pre_tool_call hook from `~/.hermes/config.yaml` text. */
export function removeHermesGateguardHook(text: string): string {
  const { bom } = stripBom(text);
  const doc = splitLines(text);
  const eol = eolOf(text);
  const hooksIdx = findHooksTop(doc.lines);
  if (hooksIdx < 0) return text;
  const hEnd = blockEnd(doc.lines, hooksIdx);
  const ci = childIndent(doc.lines, hooksIdx, hEnd);
  const preIdx = findKey(doc.lines, ANY_PRE_TOOL_KEY, hooksIdx + 1, hEnd, ci);
  if (preIdx < 0) return text;
  const preEnd = preToolBlockEnd(doc.lines, preIdx);
  const ii = itemIndent(doc.lines, preIdx, preEnd);
  if (!removeGateguardItems(doc, preIdx, preEnd, ii)) return text;

  // Prune an emptied pre_tool_call key, then an emptied hooks key.
  const preEnd2 = preToolBlockEnd(doc.lines, preIdx);
  const hasContent = doc.lines.slice(preIdx + 1, preEnd2).some((l) => !isBlankOrComment(l));
  if (!hasContent) {
    let stop = preEnd2;
    while (stop > preIdx + 1 && doc.lines[stop - 1].trim() === "") stop--;
    removeAt(doc, preIdx, stop);
    const hIdx = findHooksTop(doc.lines);
    if (hIdx >= 0) {
      const hEnd2 = blockEnd(doc.lines, hIdx);
      const hooksContent = doc.lines.slice(hIdx + 1, hEnd2).some((l) => !isBlankOrComment(l));
      if (!hooksContent) {
        let hStop = hEnd2;
        while (hStop > hIdx + 1 && doc.lines[hStop - 1].trim() === "") hStop--;
        removeAt(doc, hIdx, hStop);
      }
    }
  }

  const after = joinLines(doc, bom);
  verify(text, after, null);
  return after;
}
