#!/usr/bin/env bun
// @version 1.0.1
/**
 * prompt-literal-lint — enforcement of P1 "prompts live only in the registry,
 * in English" (ADR-0230 / design 2026-12-16-llm-output-locale §5.5).
 *
 * Scans app/web-next/{lib,app,components}/**\/*.{ts,tsx} with the TypeScript
 * compiler API (generated files and tests excluded, as in i18n-lint.ts):
 *   R1 message content — an object literal with role system|user|assistant
 *      whose content is not a renderPrompt(...) result and contains a literal
 *      with Hangul, >= 4 Latin words, or a line break.
 *   R2 instruction-shaped literal — in a file importing lib/llm.ts,
 *      lib/prompts.ts or lib/llm-json.ts, or in an argument reaching a known
 *      LLM wrapper (askJson, askJsonTracked, ask, buildMessages), a literal
 *      matching an instruction pattern (English imperative openers, JSON: /
 *      JSON Schema, Korean imperative endings and the Korean words for
 *      "return" / "output").
 *   R3 prompt-adjacent identifiers — a const whose name matches
 *      /(instruction|prompt|system|reminder|directive)/i initialized with an
 *      instruction-shaped literal.
 *   R4 wrapper escape — a function parameter typed LlmMessage[] or named
 *      instruction / prompt is passed a literal at any call site.
 *
 * Governance:
 *   - Baseline scripts/co-newbiz/prompt-literal-lint.baseline.json records
 *     per-file counts at introduction. A file above its count, or a file not
 *     listed, fails. --update may only lower counts (it refuses to add a file
 *     or raise a count).
 *   - Allowlist scripts/co-newbiz/prompt-literal-lint.allow.json entries
 *     {file, symbol, reason, owner, expires}; an expired entry is a violation.
 *
 * Usage:
 *   bun scripts/co-newbiz/prompt-literal-lint.ts            # check
 *   bun scripts/co-newbiz/prompt-literal-lint.ts --update   # lower baseline only
 *   bun scripts/co-newbiz/prompt-literal-lint.ts --json     # machine-readable
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
// TypeScript 5.9 compiler API lives under app/web-next/node_modules (the root
// devDependency is TypeScript 7, whose classic compiler API is not exposed);
// same path import as locale-union-lint.ts.
import ts from "../../app/web-next/node_modules/typescript-legacy/lib/typescript.js";

const ROOT = resolve(import.meta.dirname, "..", "..");
const WEB_ROOT = join(ROOT, "app", "web-next");
const SCAN_ROOTS = ["lib", "app", "components"];
const BASELINE_FILE = join(import.meta.dirname, "prompt-literal-lint.baseline.json");
const ALLOW_FILE = join(import.meta.dirname, "prompt-literal-lint.allow.json");

export type PromptLiteralRule = "R1" | "R2" | "R3" | "R4";

export interface PromptLiteralFinding {
  file: string;
  line: number;
  rule: PromptLiteralRule;
  symbol: string;
  text: string;
}

export interface PromptLiteralAllowEntry {
  file: string;
  symbol: string;
  reason: string;
  owner: string;
  expires: string;
}

export interface PromptLiteralLintResult {
  findings: PromptLiteralFinding[];
  counts: Record<string, number>;
  violations: string[];
  shrunk: string[];
  scannedFiles: number;
  expiredAllowlist: string[];
}

const HANGUL_RE = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;
const LATIN_WORD_RE = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g;

/** English imperative openers, JSON: / JSON Schema, Korean imperative endings
 * and the Korean words for "return" / "output" (design §5.5 R2). */
export const INSTRUCTION_PATTERNS: readonly RegExp[] = [
  /\b(?:Respond|Return|Output|Write|Use only|Do not|Never|You are|Answer|Reply|Choose)\b/,
  /\bJSON\s*:/,
  /\bJSON Schema\b/,
  /세요|십시오|하시오|하라|마세요|지\s*마세요|해야\s*합니다|해야\s*한다/,
  /반환|출력/,
];

const LLM_WRAPPER_NAMES = new Set(["askJson", "askJsonTracked", "ask", "buildMessages"]);
const PROMPT_ADJACENT_NAME_RE = /(instruction|prompt|system|reminder|directive)/i;
const ROLE_LITERALS = new Set(["system", "user", "assistant"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function toPosix(path: string): string {
  return path.split(sep).join("/");
}

export function isExemptPath(file: string): boolean {
  const normalized = toPosix(file).replace(/^\.\//, "");
  if (normalized.split("/").includes("node_modules") || normalized.split("/").includes(".next")) return true;
  if (/\.(?:test|spec)\.(?:ts|tsx)$/.test(normalized)) return true;
  if (normalized.endsWith(".generated.ts") || normalized.endsWith(".generated.tsx")) return true;
  if (normalized.endsWith(".d.ts")) return true;
  return false;
}

export function hasHangul(text: string): boolean {
  return HANGUL_RE.test(text);
}

export function countLatinWords(text: string): number {
  const matches = text.match(LATIN_WORD_RE);
  return matches ? matches.length : 0;
}

export function isInstructionShaped(text: string): boolean {
  return INSTRUCTION_PATTERNS.some((re) => re.test(text));
}

function hasLineBreak(text: string): boolean {
  return /[\r\n]/.test(text);
}

function literalLineInfo(text: string): boolean {
  return hasHangul(text) || countLatinWords(text) >= 4 || hasLineBreak(text);
}

interface LiteralPiece {
  node: ts.Node;
  text: string;
}

/** String and template literal pieces under a node (cooked text). */
function collectLiteralPieces(node: ts.Node, out: LiteralPiece[]): void {
  if (ts.isTypeNode(node)) return;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    out.push({ node, text: node.text });
    return;
  }
  if (ts.isTemplateExpression(node)) {
    out.push({ node: node.head, text: node.head.text });
    for (const span of node.templateSpans) {
      out.push({ node: span.literal, text: span.literal.text });
      collectLiteralPieces(span.expression, out);
    }
    return;
  }
  if (
    node.kind === ts.SyntaxKind.TemplateHead ||
    node.kind === ts.SyntaxKind.TemplateMiddle ||
    node.kind === ts.SyntaxKind.TemplateTail
  ) {
    const literalNode = node as ts.TemplateLiteralLikeNode;
    out.push({ node, text: literalNode.text });
    return;
  }
  ts.forEachChild(node, (child) => collectLiteralPieces(child, out));
}

function calleeName(node: ts.CallExpression): string | null {
  const expr = node.expression;
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  return null;
}

function importsLlmModule(sf: ts.SourceFile): boolean {
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const spec = stmt.moduleSpecifier.text;
      if (/(?:^|\/)(?:llm|prompts|llm-json)(?:\.ts|\.js)?$/.test(spec)) return true;
    }
  }
  return false;
}

function enclosingSymbol(node: ts.Node, fallback = "<module>"): string {
  let cur: ts.Node | undefined = node;
  while (cur) {
    if (ts.isFunctionDeclaration(cur) && cur.name) return cur.name.text;
    if (ts.isMethodDeclaration(cur) && cur.name && ts.isIdentifier(cur.name)) return cur.name.text;
    if (ts.isMethodDeclaration(cur) && cur.name && ts.isStringLiteral(cur.name)) return cur.name.text;
    if (ts.isVariableDeclaration(cur) && ts.isIdentifier(cur.name)) {
      if (cur.initializer && (ts.isArrowFunction(cur.initializer) || ts.isFunctionExpression(cur.initializer))) {
        return cur.name.text;
      }
    }
    if (ts.isPropertyAssignment(cur) && ts.isIdentifier(cur.name)) {
      if (ts.isArrowFunction(cur.initializer) || ts.isFunctionExpression(cur.initializer)) return cur.name.text;
    }
    if (ts.isClassDeclaration(cur) && cur.name) return cur.name.text;
    cur = cur.parent;
  }
  return fallback;
}

interface FunctionDef {
  file: string;
  name: string;
  flaggedParams: Set<number>;
}

function paramFlagged(param: ts.ParameterDeclaration): boolean {
  const name = ts.isIdentifier(param.name) ? param.name.text : "";
  if (name === "instruction" || name === "prompt") return true;
  if (param.type) {
    const typeText = param.type.getText();
    if (/\bLlmMessage\s*\[\s*\]/.test(typeText) || /\bArray\s*<\s*LlmMessage\s*>/.test(typeText)) return true;
  }
  return false;
}

function collectFunctionDefs(sf: ts.SourceFile, file: string): FunctionDef[] {
  const defs: FunctionDef[] = [];
  const record = (name: string, params: ts.NodeArray<ts.ParameterDeclaration>): void => {
    const flagged = new Set<number>();
    params.forEach((p, i) => {
      if (paramFlagged(p)) flagged.add(i);
    });
    if (flagged.size > 0) defs.push({ file, name, flaggedParams: flagged });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name) record(node.name.text, node.parameters);
    else if (ts.isMethodDeclaration(node)) {
      if (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) record(node.name.text, node.parameters);
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      if (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) {
        record(node.name.text, node.initializer.parameters);
      }
    } else if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) {
      if (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) {
        record(node.name.text, node.initializer.parameters);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return defs;
}

function unwrapExpression(expr: ts.Expression): ts.Expression {
  let cur: ts.Expression = expr;
  while (
    ts.isParenthesizedExpression(cur) ||
    ts.isAsExpression(cur) ||
    ts.isNonNullExpression(cur) ||
    ts.isSatisfiesExpression(cur) ||
    ts.isTypeAssertionExpression(cur)
  ) {
    cur = cur.expression;
  }
  return cur;
}

function isLiteralArgument(expr: ts.Expression): boolean {
  const e = unwrapExpression(expr);
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) || ts.isTemplateExpression(e)) return true;
  if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return isLiteralArgument(e.left) || isLiteralArgument(e.right);
  }
  if (ts.isConditionalExpression(e)) return isLiteralArgument(e.whenTrue) || isLiteralArgument(e.whenFalse);
  if (ts.isArrayLiteralExpression(e)) {
    return e.elements.some((el) => {
      if (ts.isSpreadElement(el)) return isLiteralArgument(el.expression);
      if (ts.isObjectLiteralExpression(el)) return el.properties.length > 0;
      return isLiteralArgument(el);
    });
  }
  if (ts.isObjectLiteralExpression(e)) return e.properties.length > 0;
  return false;
}

function containsRenderPromptCall(expr: ts.Expression): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(node)) {
      const name = calleeName(node);
      if (name === "renderPrompt" || name === "renderFragment") {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(expr);
  return found;
}

/** AST scan of one source text. Exported for fixture tests. */
export function findPromptLiteralsInSource(
  sourceText: string,
  file: string,
  externalDefs: FunctionDef[] = [],
): PromptLiteralFinding[] {
  if (isExemptPath(file)) return [];
  const sf = ts.createSourceFile(
    file,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const findings: PromptLiteralFinding[] = [];
  const seen = new Set<string>();
  const lineOf = (node: ts.Node): number => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const add = (node: ts.Node, rule: PromptLiteralRule, symbol: string, text: string, key: string): void => {
    const k = `${rule}:${key}`;
    if (seen.has(k)) return;
    seen.add(k);
    findings.push({
      file,
      line: lineOf(node),
      rule,
      symbol,
      text: text.replace(/\s+/g, " ").slice(0, 120),
    });
  };

  const fileImportsLlm = importsLlmModule(sf);
  const defs = [...externalDefs, ...collectFunctionDefs(sf, file)];
  const flaggedParamsByName = new Map<string, Set<number>>();
  for (const def of defs) {
    const set = flaggedParamsByName.get(def.name) ?? new Set<number>();
    for (const idx of def.flaggedParams) set.add(idx);
    flaggedParamsByName.set(def.name, set);
  }

  const visit = (node: ts.Node): void => {
    // R1 — message content objects.
    if (ts.isObjectLiteralExpression(node)) {
      let roleValue: string | null = null;
      let contentProp: ts.PropertyAssignment | null = null;
      for (const prop of node.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        const propName = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null;
        const init = unwrapExpression(prop.initializer);
        if (propName === "role" && ts.isStringLiteral(init)) {
          roleValue = init.text;
        } else if (propName === "content") {
          contentProp = prop;
        }
      }
      if (roleValue !== null && ROLE_LITERALS.has(roleValue) && contentProp) {
        if (!containsRenderPromptCall(contentProp.initializer)) {
          const pieces: LiteralPiece[] = [];
          collectLiteralPieces(contentProp.initializer, pieces);
          for (const piece of pieces) {
            if (literalLineInfo(piece.text)) {
              add(
                piece.node,
                "R1",
                enclosingSymbol(node),
                piece.text,
                `${piece.node.getStart(sf)}:${piece.node.getEnd()}`,
              );
            }
          }
        }
      }
    }

    // R2 — instruction-shaped literals in LLM-importing files or wrapper args.
    if (fileImportsLlm) {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        if (isInstructionShaped(node.text)) {
          add(node, "R2", enclosingSymbol(node), node.text, `${node.getStart(sf)}:${node.getEnd()}`);
        }
      } else if (ts.isTemplateExpression(node)) {
        const pieces: Array<{ node: ts.Node; text: string }> = [
          { node: node.head, text: node.head.text },
          ...node.templateSpans.map((s) => ({ node: s.literal, text: s.literal.text })),
        ];
        for (const piece of pieces) {
          if (isInstructionShaped(piece.text)) {
            add(
              piece.node,
              "R2",
              enclosingSymbol(node),
              piece.text,
              `${piece.node.getStart(sf)}:${piece.node.getEnd()}`,
            );
          }
        }
      } else if (
        node.kind === ts.SyntaxKind.TemplateHead ||
        node.kind === ts.SyntaxKind.TemplateMiddle ||
        node.kind === ts.SyntaxKind.TemplateTail
      ) {
        const text = (node as ts.TemplateLiteralLikeNode).text;
        if (isInstructionShaped(text)) {
          add(node, "R2", enclosingSymbol(node), text, `${node.getStart(sf)}:${node.getEnd()}`);
        }
      }
    }
    if (ts.isCallExpression(node)) {
      const name = calleeName(node);
      if (name && LLM_WRAPPER_NAMES.has(name)) {
        for (const arg of node.arguments) {
          const pieces: LiteralPiece[] = [];
          collectLiteralPieces(arg, pieces);
          for (const piece of pieces) {
            if (isInstructionShaped(piece.text)) {
              add(
                piece.node,
                "R2",
                enclosingSymbol(node),
                piece.text,
                `${piece.node.getStart(sf)}:${piece.node.getEnd()}`,
              );
            }
          }
        }
      }
      // R4 — literal passed to a flagged parameter of a known function.
      if (name && flaggedParamsByName.has(name)) {
        const flagged = flaggedParamsByName.get(name) as Set<number>;
        for (const idx of flagged) {
          const arg = node.arguments[idx];
          if (arg && isLiteralArgument(arg)) {
            add(
              arg,
              "R4",
              enclosingSymbol(node),
              arg.getText(sf),
              `${name}:${idx}:${arg.getStart(sf)}:${arg.getEnd()}`,
            );
          }
        }
      }
    }

    // R3 — prompt-adjacent const initialized with an instruction-shaped literal.
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      PROMPT_ADJACENT_NAME_RE.test(node.name.text) &&
      node.initializer
    ) {
      const list = node.parent;
      const isConst = ts.isVariableDeclarationList(list) && (list.flags & ts.NodeFlags.Const) !== 0;
      if (isConst) {
        const pieces: LiteralPiece[] = [];
        collectLiteralPieces(node.initializer, pieces);
        for (const piece of pieces) {
          if (isInstructionShaped(piece.text)) {
            add(
              piece.node,
              "R3",
              node.name.text,
              piece.text,
              `${node.name.text}:${piece.node.getStart(sf)}:${piece.node.getEnd()}`,
            );
          }
        }
      }
    }

    ts.forEachChild(node, visit);
  };
  visit(sf);
  return findings.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
}

function* walk(dir: string): Generator<string> {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      yield* walk(p);
    } else if (/\.(ts|tsx)$/.test(name) && !isExemptPath(toPosix(relative(ROOT, p)))) {
      yield p;
    }
  }
}

export interface PromptLiteralScan {
  findings: PromptLiteralFinding[];
  counts: Record<string, number>;
  scannedFiles: number;
}

export function scanPromptLiterals(): PromptLiteralScan {
  const files: Array<{ abs: string; rel: string; src: string }> = [];
  for (const root of SCAN_ROOTS) {
    for (const abs of walk(join(WEB_ROOT, root))) {
      const rel = toPosix(relative(ROOT, abs));
      if (isExemptPath(rel)) continue;
      files.push({ abs, rel, src: readFileSync(abs, "utf8") });
    }
  }
  files.sort((a, b) => a.rel.localeCompare(b.rel));

  // First pass: collect function definitions across the tree for R4.
  const allDefs: FunctionDef[] = [];
  for (const f of files) {
    const sf = ts.createSourceFile(
      f.rel,
      f.src,
      ts.ScriptTarget.Latest,
      true,
      f.rel.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    allDefs.push(...collectFunctionDefs(sf, f.rel));
  }

  const findings: PromptLiteralFinding[] = [];
  for (const f of files) {
    findings.push(...findPromptLiteralsInSource(f.src, f.rel, allDefs));
  }
  const counts: Record<string, number> = {};
  for (const finding of findings) counts[finding.file] = (counts[finding.file] ?? 0) + 1;
  return { findings, counts, scannedFiles: files.length };
}

export function loadBaseline(file: string = BASELINE_FILE): Record<string, number> {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>) : {};
}

export function loadAllowlist(file: string = ALLOW_FILE): PromptLiteralAllowEntry[] {
  if (!existsSync(file)) return [];
  const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
  if (Array.isArray(raw)) return raw as PromptLiteralAllowEntry[];
  if (raw && typeof raw === "object" && Array.isArray((raw as { entries?: unknown }).entries)) {
    return (raw as { entries: PromptLiteralAllowEntry[] }).entries;
  }
  return [];
}

function validateAllowlistEntries(
  entries: PromptLiteralAllowEntry[],
  now: Date,
): { active: Set<string>; errors: string[]; expired: string[] } {
  const active = new Set<string>();
  const errors: string[] = [];
  const expired: string[] = [];
  entries.forEach((entry, i) => {
    const label = `allowlist[${i}]`;
    if (!entry || typeof entry !== "object") {
      errors.push(`${label}: entry must be an object`);
      return;
    }
    if (!entry.file || !entry.symbol) errors.push(`${label}: file and symbol are required`);
    if (typeof entry.reason !== "string" || entry.reason.trim().length < 10) {
      errors.push(`${label}: a reason (>= 10 chars) is required for ${entry.file ?? "?"}:${entry.symbol ?? "?"}`);
    }
    if (!entry.owner || entry.owner.trim().length === 0) {
      errors.push(`${label}: an owner is required for ${entry.file ?? "?"}:${entry.symbol ?? "?"}`);
    }
    if (typeof entry.expires !== "string" || !DATE_RE.test(entry.expires)) {
      errors.push(`${label}: expires must be YYYY-MM-DD (${entry.file ?? "?"}:${entry.symbol ?? "?"})`);
      return;
    }
    const expiry = Date.parse(`${entry.expires}T23:59:59.999Z`);
    if (Number.isNaN(expiry)) {
      errors.push(`${label}: invalid expires date ${entry.expires}`);
      return;
    }
    if (now.getTime() > expiry) {
      const msg = `${entry.file}:${entry.symbol} expired on ${entry.expires}`;
      expired.push(msg);
      errors.push(`prompt-literal-lint allowlist expired: ${msg}`);
      return;
    }
    active.add(`${entry.file}\u0000${entry.symbol}`);
  });
  return { active, errors, expired };
}

export function lintPromptLiterals(
  opts: {
    baseline?: Record<string, number>;
    allowlist?: PromptLiteralAllowEntry[];
    now?: Date;
    scan?: PromptLiteralScan;
  } = {},
): PromptLiteralLintResult {
  const baseline = opts.baseline ?? loadBaseline();
  const allowlist = opts.allowlist ?? loadAllowlist();
  const now = opts.now ?? new Date();
  const scan = opts.scan ?? scanPromptLiterals();
  const allow = validateAllowlistEntries(allowlist, now);
  const violations: string[] = [...allow.errors];
  const counts: Record<string, number> = {};

  for (const finding of scan.findings) {
    if (allow.active.has(`${finding.file}\u0000${finding.symbol}`)) continue;
    counts[finding.file] = (counts[finding.file] ?? 0) + 1;
  }

  const shrunk: string[] = [];
  for (const [file, count] of Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))) {
    const allowed = baseline[file];
    if (allowed === undefined) {
      violations.push(`${file}: ${count} prompt-literal finding(s), file not in baseline`);
    } else if (count > allowed) {
      violations.push(`${file}: ${count} finding(s) exceeds baseline ${allowed}`);
    } else if (count < allowed) {
      shrunk.push(`${file}: ${count} below baseline ${allowed} (run --update to tighten)`);
    }
  }
  for (const file of Object.keys(baseline).sort()) {
    if (counts[file] === undefined) {
      shrunk.push(`${file}: baseline entry no longer has findings (run --update to remove)`);
    }
  }
  return {
    findings: scan.findings,
    counts,
    violations,
    shrunk,
    scannedFiles: scan.scannedFiles,
    expiredAllowlist: allow.expired,
  };
}

/** --update may only lower the baseline: refuses to add a file or raise a count. */
export function baselineUpdateRefusals(current: Record<string, number>, next: Record<string, number>): string[] {
  const refused: string[] = [];
  for (const [file, count] of Object.entries(next).sort(([a], [b]) => a.localeCompare(b))) {
    const old = current[file];
    if (old === undefined) refused.push(`${file}: refusing to add a new baseline entry (${count})`);
    else if (count > old) refused.push(`${file}: refusing to raise baseline ${old} → ${count}`);
  }
  return refused;
}

function writeBaseline(next: Record<string, number>): void {
  const sorted = Object.fromEntries(
    Object.entries(next)
      .filter(([, count]) => count > 0)
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  writeFileSync(BASELINE_FILE, `${JSON.stringify(sorted, null, 2)}\n`, "utf8");
}

if (import.meta.main) {
  const result = lintPromptLiterals();
  if (process.argv.includes("--update")) {
    const current = loadBaseline();
    const refused = baselineUpdateRefusals(current, result.counts);
    if (refused.length > 0) {
      for (const r of refused) console.log(`prompt-literal-lint  ${r}`);
      console.log("\nprompt-literal-lint: FAIL — the baseline may only shrink.");
      process.exit(1);
    }
    writeBaseline(result.counts);
    const total = Object.values(result.counts).reduce((a, b) => a + b, 0);
    console.log(
      `prompt-literal-lint: baseline updated — ${Object.keys(result.counts).length} file(s), ${total} finding(s).`,
    );
    process.exit(0);
  }
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    for (const v of result.violations) console.log(`prompt-literal-lint  ${v}`);
    for (const f of result.findings.filter((x) => !(x.file in loadBaseline()))) {
      console.log(`prompt-literal-lint  ${f.file}:${f.line}  [${f.rule}] ${f.text}`);
    }
    for (const s of result.shrunk) console.log(`prompt-literal-lint (shrink) ${s}`);
    console.log(
      `\nprompt-literal-lint: ${result.violations.length === 0 ? "PASS" : "FAIL"} — ${result.scannedFiles} file(s) scanned, ` +
        `${result.findings.length} finding(s) in ${Object.keys(result.counts).length} baselined file(s), ` +
        `${result.expiredAllowlist.length} expired allowlist entry(ies).`,
    );
  }
  process.exit(result.violations.length === 0 ? 0 : 1);
}
