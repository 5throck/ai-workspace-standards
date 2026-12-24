// Prompt template engine (ADR-0230 / design 2026-12-16-llm-output-locale §5.2-§5.3).
// Deliberately tiny template language:
//   {{name}}            data interpolation (long/multi-line values fenced as <data name="...">)
//   {{> fragment.key}}  include a registry fragment
//   {{#flag}}...{{/flag}}  boolean conditional section
// No loops, expressions or helpers. Shared by the generator (validation) and
// the runtime renderer (renderPrompt / renderFragment).

export type ParamType = "string" | "number" | "boolean";
export type ParamSource = "caller" | "locale";

export interface PromptParamDecl {
  name: string;
  type: ParamType;
  /** "locale" is resolved from the locale registry (only languageName today). */
  source?: ParamSource;
  /** Default true. Optional missing values fall back to false / 0 / "". */
  required?: boolean;
  description?: string;
}

export interface TemplateFragmentLike {
  key: string;
  text: string;
  params?: PromptParamDecl[];
}

export type TemplateParamValue = string | number | boolean;

export type TemplateNode =
  | { kind: "text"; value: string }
  | { kind: "param"; name: string }
  | { kind: "include"; key: string }
  | { kind: "if"; name: string; children: TemplateNode[] };

const PARAM_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const FRAGMENT_KEY_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

/** Values at least this long (or containing a line break) are fenced as data. */
export const DATA_FENCE_THRESHOLD = 120;

function findTagEnd(source: string, from: number): number {
  return source.indexOf("}}", from);
}

/**
 * Parse a template source into an AST. Throws on malformed tags, unsupported
 * expressions, mismatched/unclosed conditionals.
 */
export function parseTemplate(source: string): TemplateNode[] {
  let index = 0;
  const parseNodes = (stopFlag: string | null): TemplateNode[] => {
    const nodes: TemplateNode[] = [];
    let text = "";
    const flushText = (): void => {
      if (text.length > 0) {
        nodes.push({ kind: "text", value: text });
        text = "";
      }
    };
    while (index < source.length) {
      const open = source.indexOf("{{", index);
      if (open < 0) {
        text += source.slice(index);
        index = source.length;
        break;
      }
      text += source.slice(index, open);
      const close = findTagEnd(source, open + 2);
      if (close < 0) {
        throw new Error(`unclosed template tag at offset ${open}`);
      }
      const inner = source.slice(open + 2, close).trim();
      index = close + 2;

      if (inner.startsWith("/")) {
        const name = inner.slice(1).trim();
        if (!PARAM_NAME_RE.test(name)) throw new Error(`malformed closing tag "{{/${inner}}}"`);
        if (stopFlag === null) throw new Error(`unexpected closing tag "{{/${name}}}"`);
        if (name !== stopFlag)
          throw new Error(`mismatched conditional close "{{/${name}}}" (expected "{{/${stopFlag}}}")`);
        flushText();
        return nodes;
      }
      if (stopFlag !== null && inner.length === 0) {
        throw new Error(`unclosed conditional "{{#${stopFlag}}}"`);
      }
      if (inner.startsWith("#")) {
        const name = inner.slice(1).trim();
        if (!PARAM_NAME_RE.test(name)) throw new Error(`malformed conditional tag "{{${inner}}}"`);
        flushText();
        nodes.push({ kind: "if", name, children: parseNodes(name) });
        continue;
      }
      if (inner.startsWith(">")) {
        const key = inner.slice(1).trim();
        if (!FRAGMENT_KEY_RE.test(key)) throw new Error(`malformed include tag "{{${inner}}}"`);
        flushText();
        nodes.push({ kind: "include", key });
        continue;
      }
      if (!PARAM_NAME_RE.test(inner)) {
        throw new Error(`unsupported template expression "{{${inner}}}"`);
      }
      flushText();
      nodes.push({ kind: "param", name: inner });
    }
    flushText();
    if (stopFlag !== null) throw new Error(`unclosed conditional "{{#${stopFlag}}}"`);
    return nodes;
  };
  return parseNodes(null);
}

/** Expand fragment includes recursively, detecting unknown fragments and cycles. */
export function expandTemplate(
  nodes: TemplateNode[],
  fragments: Record<string, TemplateFragmentLike>,
  label: string,
): { nodes: TemplateNode[]; included: string[] } {
  const included: string[] = [];
  const expand = (list: TemplateNode[], stack: string[]): TemplateNode[] => {
    const out: TemplateNode[] = [];
    for (const node of list) {
      if (node.kind === "text" || node.kind === "param") {
        out.push(node);
      } else if (node.kind === "if") {
        out.push({ kind: "if", name: node.name, children: expand(node.children, stack) });
      } else {
        if (stack.includes(node.key)) {
          throw new Error(`${label}: fragment include cycle: ${[...stack, node.key].join(" -> ")}`);
        }
        const fragment = fragments[node.key];
        if (!fragment) {
          throw new Error(`${label}: unknown fragment '${node.key}'`);
        }
        if (!included.includes(node.key)) included.push(node.key);
        const fragmentNodes = parseTemplate(fragment.text);
        out.push(...expand(fragmentNodes, [...stack, node.key]));
      }
    }
    return out;
  };
  return { nodes: expand(nodes, []), included };
}

export interface TemplateUsage {
  params: Set<string>;
  conditionals: Set<string>;
}

/** Collect every param reference and conditional flag name used in an expanded AST. */
export function collectTemplateUsage(nodes: TemplateNode[]): TemplateUsage {
  const params = new Set<string>();
  const conditionals = new Set<string>();
  const walk = (list: TemplateNode[]): void => {
    for (const node of list) {
      if (node.kind === "param") params.add(node.name);
      else if (node.kind === "if") {
        conditionals.add(node.name);
        params.add(node.name);
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return { params, conditionals };
}

function validateParamDecl(decl: PromptParamDecl, label: string): void {
  if (!decl || typeof decl.name !== "string" || !PARAM_NAME_RE.test(decl.name)) {
    throw new Error(`${label}: malformed param declaration name ${JSON.stringify(decl?.name)}`);
  }
  if (decl.type !== "string" && decl.type !== "number" && decl.type !== "boolean") {
    throw new Error(`${label}: param '${decl.name}' has invalid type ${JSON.stringify(decl.type)}`);
  }
  if (decl.source !== undefined && decl.source !== "caller" && decl.source !== "locale") {
    throw new Error(`${label}: param '${decl.name}' has invalid source ${JSON.stringify(decl.source)}`);
  }
  if (decl.source === "locale" && decl.name !== "languageName") {
    throw new Error(`${label}: locale-sourced param '${decl.name}' is not supported (only languageName)`);
  }
  if (decl.required !== undefined && typeof decl.required !== "boolean") {
    throw new Error(`${label}: param '${decl.name}' required must be boolean`);
  }
  if (decl.description !== undefined && typeof decl.description !== "string") {
    throw new Error(`${label}: param '${decl.name}' description must be string`);
  }
}

function mergeDecl(map: Map<string, PromptParamDecl>, decl: PromptParamDecl, ownerLabel: string, label: string): void {
  validateParamDecl(decl, ownerLabel);
  const prior = map.get(decl.name);
  if (!prior) {
    map.set(decl.name, decl);
    return;
  }
  const priorSource = prior.source ?? "caller";
  const nextSource = decl.source ?? "caller";
  if (prior.type !== decl.type || priorSource !== nextSource) {
    throw new Error(
      `${label}: conflicting declarations for param '${decl.name}' (${prior.type}/${priorSource} vs ${decl.type}/${nextSource})`,
    );
  }
}

export interface TemplateValidationResult {
  includedFragments: string[];
  declarations: Map<string, PromptParamDecl>;
}

/**
 * Validate templates of one entry/fragment: syntax, includes/cycles, param
 * declarations (used <=> declared), and boolean-only conditionals.
 */
export function validateTemplateEntry(args: {
  label: string;
  templates: string[];
  params?: PromptParamDecl[];
  fragments: Record<string, TemplateFragmentLike>;
}): TemplateValidationResult {
  const { label, templates, fragments } = args;
  const entryParams = args.params ?? [];
  if (!Array.isArray(entryParams)) throw new Error(`${label}: params must be an array`);

  const expandedNodes: TemplateNode[][] = [];
  const includedFragments: string[] = [];
  for (const template of templates) {
    if (typeof template !== "string") throw new Error(`${label}: template text must be a string`);
    let parsed: TemplateNode[];
    try {
      parsed = parseTemplate(template);
    } catch (e) {
      throw new Error(`${label}: ${e instanceof Error ? e.message : String(e)}`);
    }
    let expanded: { nodes: TemplateNode[]; included: string[] };
    try {
      expanded = expandTemplate(parsed, fragments, label);
    } catch (e) {
      throw new Error(`${label}: ${e instanceof Error ? e.message : String(e)}`);
    }
    expandedNodes.push(expanded.nodes);
    for (const key of expanded.included) {
      if (!includedFragments.includes(key)) includedFragments.push(key);
    }
  }

  const declarations = new Map<string, PromptParamDecl>();
  const entryParamNames = new Set<string>();
  for (const decl of entryParams) {
    mergeDecl(declarations, decl, label, label);
    if (entryParamNames.has(decl.name)) {
      throw new Error(`${label}: duplicate param declaration '${decl.name}'`);
    }
    entryParamNames.add(decl.name);
  }
  for (const key of includedFragments) {
    const fragment = fragments[key];
    for (const decl of fragment.params ?? []) {
      mergeDecl(declarations, decl, `${label} (fragment ${key})`, label);
    }
  }

  const usage: TemplateUsage = { params: new Set(), conditionals: new Set() };
  for (const nodes of expandedNodes) {
    const u = collectTemplateUsage(nodes);
    for (const p of u.params) usage.params.add(p);
    for (const c of u.conditionals) usage.conditionals.add(c);
  }

  for (const name of usage.params) {
    if (!declarations.has(name)) {
      throw new Error(`${label}: undeclared param '${name}'`);
    }
  }
  for (const name of usage.conditionals) {
    const decl = declarations.get(name);
    if (decl?.type !== "boolean") {
      throw new Error(`${label}: conditional '{{#${name}}}' requires a boolean param`);
    }
  }
  for (const name of entryParamNames) {
    if (!usage.params.has(name)) {
      throw new Error(`${label}: unused param '${name}'`);
    }
  }

  return { includedFragments, declarations };
}

/** Neutralize closing data-fence tags inside interpolated data (prompt-injection guard). */
export function escapeDataFenceContent(value: string): string {
  return value.replace(/<\s*\/\s*data\b/gi, (match) => match.replace("<", "&lt;"));
}

/** Render an expanded template AST with already-validated values. */
export function renderTemplateNodes(
  nodes: TemplateNode[],
  values: Map<string, TemplateParamValue>,
  label: string,
): string {
  const out: string[] = [];
  const renderList = (list: TemplateNode[]): void => {
    for (const node of list) {
      if (node.kind === "text") {
        out.push(node.value);
      } else if (node.kind === "param") {
        const value = values.get(node.name);
        if (value === undefined) {
          throw new Error(`${label}: no value for param '${node.name}'`);
        }
        if (typeof value === "string") {
          const safe = escapeDataFenceContent(value);
          if (value.includes("\n") || value.includes("\r") || value.length > DATA_FENCE_THRESHOLD) {
            out.push(`<data name="${node.name}">\n${safe}\n</data>`);
          } else {
            out.push(safe);
          }
        } else {
          out.push(String(value));
        }
      } else if (node.kind === "if") {
        const value = values.get(node.name);
        if (typeof value !== "boolean") {
          throw new Error(`${label}: conditional '{{#${node.name}}}' requires a boolean value`);
        }
        if (value) renderList(node.children);
      } else {
        throw new Error(`${label}: unexpanded include '${node.key}'`);
      }
    }
  };
  renderList(nodes);
  return out.join("");
}

/**
 * Resolve caller + locale values against merged declarations and validate
 * types/requiredness/extras. Throws on any mismatch.
 */
export function buildParamValues(args: {
  label: string;
  declarations: Map<string, PromptParamDecl>;
  callerParams?: Record<string, unknown>;
  builtins?: Record<string, string>;
}): Map<string, TemplateParamValue> {
  const { label, declarations } = args;
  const caller = args.callerParams ?? {};
  const builtins = args.builtins ?? {};

  for (const key of Object.keys(caller)) {
    const decl = declarations.get(key);
    if (!decl || (decl.source ?? "caller") !== "caller") {
      throw new Error(`${label}: undeclared param '${key}'`);
    }
  }

  const values = new Map<string, TemplateParamValue>();
  for (const [name, decl] of declarations) {
    const source = decl.source ?? "caller";
    const required = decl.required ?? true;
    let raw: unknown;
    if (source === "locale") {
      raw = builtins[name];
      if (raw === undefined) {
        if (required) throw new Error(`${label}: missing locale value for param '${name}'`);
        continue;
      }
      if (typeof raw !== "string") {
        throw new Error(`${label}: locale param '${name}' must be a string`);
      }
    } else if (Object.hasOwn(caller, name) && caller[name] !== undefined) {
      raw = caller[name];
    } else if (required) {
      throw new Error(`${label}: missing required param '${name}'`);
    } else {
      if (decl.type === "boolean") raw = false;
      else if (decl.type === "number") raw = 0;
      else raw = "";
    }
    if (decl.type === "string") {
      if (typeof raw !== "string") throw new Error(`${label}: param '${name}' must be a string`);
    } else if (decl.type === "number") {
      if (typeof raw !== "number" || !Number.isFinite(raw)) {
        throw new Error(`${label}: param '${name}' must be a finite number`);
      }
    } else if (typeof raw !== "boolean") {
      throw new Error(`${label}: param '${name}' must be a boolean`);
    }
    values.set(name, raw as TemplateParamValue);
  }
  return values;
}

/**
 * Collect the raw source of every fragment included by a template (in include
 * order, recursively), for the locale-stable templateHash.
 */
export function collectFragmentSources(source: string, fragments: Record<string, TemplateFragmentLike>): string[] {
  const out: string[] = [];
  const walk = (nodes: TemplateNode[], stack: string[]): void => {
    for (const node of nodes) {
      if (node.kind === "if") walk(node.children, stack);
      else if (node.kind === "include") {
        if (stack.includes(node.key)) return;
        const fragment = fragments[node.key];
        if (!fragment) return;
        out.push(fragment.text);
        walk(parseTemplate(fragment.text), [...stack, node.key]);
      }
    }
  };
  walk(parseTemplate(source), []);
  return out;
}
