// @version 1.1.0
// v1.1.0 (2026-12-09, U-20261209-007 C — design
//          docs/designs/2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage-design.md
//          §D): equivalentComposedAgent() — the former i18n-only predicate
//          generalised to EVERY composed extends-stub agent (the composed body
//          is canonical for stub paths). The i18n wrapper stays for existing
//          call sites/tests (it adds the name pin).
// v1.0.0: Conservative, read-only equivalence for composed i18n agents. A
// positive result only permits preserving the existing project file; it never
// delivers.

type ObjectMap = Record<string, unknown>;

function record(value: unknown): value is ObjectMap {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Reject YAML constructs whose presentation may carry information the parsed
// representation loses. In particular, Bun.YAML accepts duplicate mapping keys.
// The supported subset is deliberately narrower than YAML: unknown syntax
// returns false and leaves the existing CONFLICT path unchanged.
function uniquePlainMappings(text: string): boolean {
  const frames = new Map<number, Set<string>>();
  let blockIndent: number | null = null;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    if (line.includes("\t")) return false;
    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();
    if (blockIndent !== null && indent > blockIndent) continue;
    blockIndent = null;
    if (trimmed.startsWith("#")) return false;
    if (trimmed === "-") {
      for (const key of frames.keys()) if (key >= indent + 2) frames.delete(key);
      continue;
    }
    const list = /^-\s+/.test(trimmed);
    const token = list ? trimmed.replace(/^-\s+/, "") : trimmed;
    const effective = indent + (list ? 2 : 0);
    if (list) for (const key of frames.keys()) if (key >= effective) frames.delete(key);
    const match = token.match(/^([A-Za-z_][A-Za-z0-9_-]*):(?:\s+(.*))?$/);
    if (!match) {
      // Scalar list entries are allowed; mapping-like and structured YAML is not.
      if (!list || /[:{}#&*!]/.test(token)) return false;
      continue;
    }
    for (const key of frames.keys()) if (key > effective) frames.delete(key);
    const keys = frames.get(effective) ?? new Set<string>();
    if (keys.has(match[1]) || match[1] === "__proto__" || match[1] === "constructor") return false;
    keys.add(match[1]);
    frames.set(effective, keys);
    const value = match[2]?.trim() ?? "";
    // Flow mappings can hide duplicate keys and aliases/tags can change the
    // parse without a local declaration. Reject both, even inside quotations:
    // a false negative only retains the ordinary conflict.
    if (/[{}]/.test(value) || /(?:^|[\s,\[])[&*!]/.test(value) || /\s#/.test(value)) return false;
    if (/^[>|][-+]?\d*$/.test(value)) blockIndent = effective;
  }
  return true;
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (record(value)) {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) throw new Error("unsupported YAML mapping");
    const out: ObjectMap = Object.create(null);
    for (const key of Object.keys(value).sort()) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") throw new Error("unsafe key");
      out[key] = stable(value[key]);
    }
    return out;
  }
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error("non-finite YAML number");
  if (value === null || ["string", "number", "boolean"].includes(typeof value)) return value;
  throw new Error("unsupported YAML value");
}

function parse(content: string): { metadata: ObjectMap; body: string } | null {
  const normalized = content.replace(/\r\n/g, "\n");
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match || !uniquePlainMappings(match[1])) return null;
  try {
    const metadata = Bun.YAML.parse(match[1]);
    if (!record(metadata)) return null;
    // Leading indentation and trailing spaces can change Markdown semantics
    // (for example, an indented heading is a code block). Ignore final blank
    // lines only; do not trim body text or line-leading whitespace.
    return { metadata, body: normalized.slice(match[0].length).replace(/\n+$/, "") };
  } catch {
    return null;
  }
}

/** True only when both exact agent bodies and semantic metadata match, except
 *  for the two project-maintained ISO dates. No file is ever written.
 *  U-007(C): generalised to every composed extends-stub agent — the metadata
 *  must be semantically identical (agent name included), so the comparison
 *  still cannot conflate two different agents. */
export function equivalentComposedAgent(template: string, project: string): boolean {
  const t = parse(template);
  const p = parse(project);
  if (!t || !p || t.body !== p.body) return false;
  if (typeof t.metadata.version !== "string" || t.metadata.version !== p.metadata.version) return false;
  const date = (value: unknown): boolean => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  if (!date(t.metadata.last_updated) || !date(p.metadata.last_updated)) return false;
  if (!record(t.metadata.lifecycle) || !record(p.metadata.lifecycle)) return false;
  if (!date(t.metadata.lifecycle.last_updated) || !date(p.metadata.lifecycle.last_updated)) return false;
  const stripDates = (value: ObjectMap): ObjectMap => ({
    ...value,
    last_updated: "<project-date>",
    lifecycle: { ...(value.lifecycle as ObjectMap), last_updated: "<project-date>" },
  });
  try {
    return JSON.stringify(stable(stripDates(t.metadata))) === JSON.stringify(stable(stripDates(p.metadata)));
  } catch {
    return false;
  }
}

/** True only when both exact i18n agent bodies and semantic metadata match,
 *  except for the two project-maintained ISO dates. No file is ever written.
 *  Retained as the name-pinned wrapper over equivalentComposedAgent(). */
export function equivalentComposedI18nAgent(template: string, project: string): boolean {
  const t = parse(template);
  const p = parse(project);
  if (!t || !p) return false;
  if (t.metadata.name !== "i18n-specialist" || p.metadata.name !== "i18n-specialist") return false;
  return equivalentComposedAgent(template, project);
}
