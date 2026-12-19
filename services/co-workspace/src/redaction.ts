/**
 * Per-turn credential redaction (design 2026-12-19 co-workspace environment variables §3,
 * item 10). Pure, self-contained helpers: no imports from the rest of the service, no global
 * mutable state. A per-turn RedactionSet is built from the secret values that a turn injects;
 * values shorter than MIN_REDACT_BYTES cannot be masked reliably.
 *
 * Limits: redaction is a backstop. Transformed values — for example a base64-encoded secret,
 * a value split and rejoined, or a value under 8 UTF-8 bytes — are NOT redacted and are an
 * accepted, documented leak (the stage-4 transcript scrub is the second line of defence).
 */

export const MIN_REDACT_BYTES = 8;

export interface RedactionEntry {
  name: string;
  value: string;
}

export interface RedactionForm {
  literal: string;
  replacement: string;
  name: string;
}

export interface RedactionSet {
  forms: RedactionForm[];
  longestFormBytes: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function utf8Length(value: string): number {
  return encoder.encode(value).length;
}

/** JSON string inner escaping (without the surrounding quotes): `\"`, `\\`, `\n`, `\r`,
 * `\t`, and `\u00XX` control escapes — the form a value takes inside JSON-encoded events. */
function jsonEscapeInner(value: string): string {
  return JSON.stringify(value).slice(1, -1);
}

/** Full `\uXXXX` escape of every UTF-16 code unit, so a JSON encoder that escapes everything
 * (including non-ASCII and plain letters) is also matched. Lowercase and uppercase hex forms
 * are both emitted. */
function unicodeEscape(value: string, uppercase: boolean): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const hex = value.charCodeAt(i).toString(16).padStart(4, "0");
    out += `\\u${uppercase ? hex.toUpperCase() : hex}`;
  }
  return out;
}

function unicodeEscapeChar(code: number, uppercase: boolean): string {
  const hex = code.toString(16).padStart(4, "0");
  return `\\u${uppercase ? hex.toUpperCase() : hex}`;
}

/** Python `json.dumps(..., ensure_ascii=True)`-style form: standard JSON inner escaping, then
 * every non-ASCII UTF-16 code unit escaped as `\uXXXX` (ASCII stays raw; special characters
 * keep JSON's short escapes). */
function ensureAsciiJson(value: string, uppercase: boolean): string {
  const escaped = jsonEscapeInner(value);
  let out = "";
  for (let i = 0; i < escaped.length; i++) {
    const code = escaped.charCodeAt(i);
    out += code >= 0x80 ? unicodeEscapeChar(code, uppercase) : escaped[i]!;
  }
  return out;
}

/** Go `encoding/json` HTML-safe form: standard JSON inner escaping plus `\uXXXX` for
 * `<`, `>`, `&`, U+2028 and U+2029. */
function htmlSafeJson(value: string, uppercase: boolean): string {
  const escaped = jsonEscapeInner(value);
  let out = "";
  for (let i = 0; i < escaped.length; i++) {
    const ch = escaped[i]!;
    const code = escaped.charCodeAt(i);
    if (ch === "<" || ch === ">" || ch === "&" || code === 0x2028 || code === 0x2029) {
      out += unicodeEscapeChar(code, uppercase);
    } else {
      out += ch;
    }
  }
  return out;
}

/** Unicode-escaped-special-only form: printable ASCII and non-ASCII stay raw, while `"`, `\`
 * and control characters (including newline/CR/tab) are emitted as `\uXXXX` — matches
 * serializers that escape only specials with unicode escapes (e.g. `\u0022`, `\u000a`). */
function specialUnicodeEscaped(value: string, uppercase: boolean): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    const ch = value[i]!;
    if (code < 0x20 || ch === '"' || ch === "\\") {
      out += unicodeEscapeChar(code, uppercase);
    } else {
      out += ch;
    }
  }
  return out;
}

function replacementFor(name: string): string {
  return `[redacted:${name}]`;
}

/** Build the deterministic literal set for one turn. Values under 8 UTF-8 bytes are ignored;
 * identical literals are deduplicated (lowest name wins), ordered longest literal first with
 * stable name/literal tie-breaks. */
export function buildRedactionSet(entries: RedactionEntry[]): RedactionSet {
  const byLiteral = new Map<string, RedactionForm>();
  for (const entry of entries) {
    const value = entry.value;
    if (typeof value !== "string" || utf8Length(value) < MIN_REDACT_BYTES) continue;
    const replacement = replacementFor(entry.name);
    const literals = [
      value,
      jsonEscapeInner(value),
      unicodeEscape(value, false),
      unicodeEscape(value, true),
      ensureAsciiJson(value, false),
      ensureAsciiJson(value, true),
      htmlSafeJson(value, false),
      htmlSafeJson(value, true),
      specialUnicodeEscaped(value, false),
      specialUnicodeEscaped(value, true),
    ];
    for (const literal of literals) {
      if (!literal) continue;
      const existing = byLiteral.get(literal);
      if (!existing || entry.name < existing.name) {
        byLiteral.set(literal, { literal, replacement, name: entry.name });
      }
    }
  }
  const sized = [...byLiteral.values()].map((form) => ({ form, bytes: utf8Length(form.literal) }));
  sized.sort((a, b) => {
    if (b.bytes !== a.bytes) return b.bytes - a.bytes;
    if (a.form.name !== b.form.name) return a.form.name < b.form.name ? -1 : 1;
    if (a.form.literal === b.form.literal) return 0;
    return a.form.literal < b.form.literal ? -1 : 1;
  });
  const forms = sized.map((entry) => entry.form);
  let longestFormBytes = 0;
  for (const entry of sized) longestFormBytes = Math.max(longestFormBytes, entry.bytes);
  return { forms, longestFormBytes };
}

/** Merge redaction sets (existing per-turn set + store-secret literals), deduplicating by
 * literal. Same deterministic longest-first ordering as buildRedactionSet. Returns undefined
 * when no forms remain. */
export function mergeRedactionSets(...sets: Array<RedactionSet | undefined>): RedactionSet | undefined {
  const seen = new Map<string, RedactionForm>();
  for (const set of sets) {
    if (!set) continue;
    for (const form of set.forms) {
      if (!seen.has(form.literal)) seen.set(form.literal, form);
    }
  }
  if (seen.size === 0) return undefined;
  const sized = [...seen.values()].map((form) => ({ form, bytes: utf8Length(form.literal) }));
  sized.sort((a, b) => {
    if (b.bytes !== a.bytes) return b.bytes - a.bytes;
    if (a.form.name !== b.form.name) return a.form.name < b.form.name ? -1 : 1;
    if (a.form.literal === b.form.literal) return 0;
    return a.form.literal < b.form.literal ? -1 : 1;
  });
  const forms = sized.map((entry) => entry.form);
  let longestFormBytes = 0;
  for (const entry of sized) longestFormBytes = Math.max(longestFormBytes, entry.bytes);
  return { forms, longestFormBytes };
}

/** Replace every literal in `text`. Scans left-to-right: at the earliest match position the
 * longest literal wins (overlapping forms cannot leave a tail of the literal behind). */
export function redactText(text: string, set?: RedactionSet): string {
  const forms = set?.forms ?? [];
  if (forms.length === 0 || text.length === 0) return text;
  let out = "";
  let pos = 0;
  while (pos < text.length) {
    let bestIdx = -1;
    let best: RedactionForm | undefined;
    for (const form of forms) {
      const idx = text.indexOf(form.literal, pos);
      if (idx === -1) continue;
      if (best === undefined || idx < bestIdx || (idx === bestIdx && form.literal.length > best.literal.length)) {
        best = form;
        bestIdx = idx;
      }
    }
    if (!best) {
      out += text.slice(pos);
      break;
    }
    out += text.slice(pos, bestIdx) + best.replacement;
    pos = bestIdx + best.literal.length;
  }
  return out;
}

/** Deep-walk plain objects and arrays, redacting string values only (keys and structure stay
 * intact). Used on parsed runtime events before the gateway re-encodes or persists them. */
export function redactUnknown<T>(value: T, set?: RedactionSet): T {
  const forms = set?.forms ?? [];
  if (forms.length === 0) return value;
  const seen = new WeakMap<object, unknown>();
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return redactText(v, set);
    if (v === null || typeof v !== "object") return v;
    if (seen.has(v)) return seen.get(v);
    if (Array.isArray(v)) {
      const arr: unknown[] = [];
      seen.set(v, arr);
      for (const item of v) arr.push(walk(item));
      return arr;
    }
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) return v;
    const out: Record<string, unknown> = {};
    seen.set(v, out);
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = walk(val);
    return out;
  };
  return walk(value) as T;
}

/** Redact one log line (gateway stdout/stderr lines, e.g. `[co-workspace] ... <value>`). The
 * per-turn literal set is supplied by the caller (stage 4); there is no global hook. */
export function redactLogLine(line: string, set?: RedactionSet): string {
  return redactText(line, set);
}

/** Redact a complete byte buffer (convenience for non-streaming sinks). Invalid UTF-8 bytes
 * are decoded with replacement characters (U+FFFD), so callers with binary payloads should
 * not use this; no caller uses it today. */
export function redactBytes(bytes: Uint8Array, set?: RedactionSet): Uint8Array {
  if (!set || set.forms.length === 0) return bytes;
  return encoder.encode(redactText(decoder.decode(bytes), set));
}

interface ByteForm {
  literal: Uint8Array;
  replacement: Uint8Array;
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b.slice();
  if (b.length === 0) return a.slice();
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function joinBytes(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 0) return new Uint8Array(0);
  if (chunks.length === 1) return chunks[0]!;
  let length = 0;
  for (const chunk of chunks) length += chunk.length;
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array, from: number): number {
  if (needle.length === 0) return from;
  const limit = haystack.length - needle.length;
  outer: for (let i = Math.max(0, from); i <= limit; i++) {
    if (haystack[i] !== needle[0]) continue;
    for (let j = 1; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/**
 * Streaming redactor wrapping one output byte stream (for example one SSE response).
 *
 * On each push it holds back at least `longestFormBytes - 1` bytes so a literal split across
 * chunks is still caught, replaces matches as they become complete, and moves the emission
 * boundary back to a UTF-8 character boundary so no emitted chunk carries a partial multi-byte
 * character. `flush()` processes any remaining match and emits every held byte. With no forms
 * it passes chunks through unchanged.
 */
export class StreamingRedactor {
  private readonly forms: ByteForm[];
  private readonly holdBack: number;
  private pending: Uint8Array = new Uint8Array(0);

  constructor(set?: RedactionSet) {
    this.forms = (set?.forms ?? []).map((form) => ({
      literal: encoder.encode(form.literal),
      replacement: encoder.encode(form.replacement),
    }));
    let longest = 0;
    for (const form of this.forms) longest = Math.max(longest, form.literal.length);
    this.holdBack = longest > 0 ? longest - 1 : 0;
  }

  push(chunk: Uint8Array): Uint8Array {
    if (this.forms.length === 0) return chunk;
    if (chunk.length === 0) return new Uint8Array(0);
    const buffer = concatBytes(this.pending, chunk);
    if (buffer.length <= this.holdBack) {
      this.pending = buffer;
      return new Uint8Array(0);
    }
    let emitEnd = buffer.length - this.holdBack;
    // Move the cut back to a UTF-8 character boundary (buffer[emitEnd] must not be a
    // continuation byte; bytes [0, emitEnd) then hold only complete characters).
    while (emitEnd > 0 && emitEnd < buffer.length && (buffer[emitEnd]! & 0xc0) === 0x80) emitEnd--;
    if (emitEnd <= 0) {
      this.pending = buffer;
      return new Uint8Array(0);
    }
    const out: Uint8Array[] = [];
    let pos = 0;
    while (pos < emitEnd) {
      let bestIdx = -1;
      let best: ByteForm | undefined;
      for (const form of this.forms) {
        const idx = indexOfBytes(buffer, form.literal, pos);
        if (idx === -1 || idx >= emitEnd) continue;
        if (best === undefined || idx < bestIdx || (idx === bestIdx && form.literal.length > best.literal.length)) {
          best = form;
          bestIdx = idx;
        }
      }
      if (best === undefined) {
        out.push(buffer.slice(pos, emitEnd));
        pos = emitEnd;
        break;
      }
      if (bestIdx > pos) out.push(buffer.slice(pos, bestIdx));
      out.push(best.replacement);
      pos = bestIdx + best.literal.length;
    }
    this.pending = buffer.slice(pos);
    return joinBytes(out);
  }

  flush(): Uint8Array {
    const buffer = this.pending;
    this.pending = new Uint8Array(0);
    if (this.forms.length === 0 || buffer.length === 0) {
      return this.forms.length === 0 ? new Uint8Array(0) : buffer;
    }
    const out: Uint8Array[] = [];
    let pos = 0;
    while (pos < buffer.length) {
      let bestIdx = -1;
      let best: ByteForm | undefined;
      for (const form of this.forms) {
        const idx = indexOfBytes(buffer, form.literal, pos);
        if (idx === -1) continue;
        if (best === undefined || idx < bestIdx || (idx === bestIdx && form.literal.length > best.literal.length)) {
          best = form;
          bestIdx = idx;
        }
      }
      if (!best) {
        out.push(buffer.slice(pos));
        break;
      }
      if (bestIdx > pos) out.push(buffer.slice(pos, bestIdx));
      out.push(best.replacement);
      pos = bestIdx + best.literal.length;
    }
    return joinBytes(out);
  }
}

/**
 * Text-delta redactor wrapping StreamingRedactor over UTF-8 chunks. Runtime adapters push
 * each streamed text delta here so a secret split across two JSONL text events (separated by
 * JSON framing in the byte stream) is still caught. Output is only complete UTF-8 text; held
 * bytes are returned by flush(). With no forms push() returns its input and flush() returns "".
 */
export class StreamingTextRedactor {
  private readonly redactor: StreamingRedactor;
  private readonly hasForms: boolean;
  private readonly decoder = new TextDecoder();
  /** A high surrogate at the end of a text delta is held until its low surrogate arrives,
   * so a surrogate pair split across deltas is encoded as one character, not U+FFFD twice. */
  private pendingHighSurrogate = "";

  constructor(set?: RedactionSet) {
    this.hasForms = (set?.forms?.length ?? 0) > 0;
    this.redactor = new StreamingRedactor(set);
  }

  push(text: string): string {
    if (!this.hasForms) return text;
    let input = this.pendingHighSurrogate + text;
    this.pendingHighSurrogate = "";
    if (input.length > 0) {
      const last = input.charCodeAt(input.length - 1);
      if (last >= 0xd800 && last <= 0xdbff) {
        this.pendingHighSurrogate = input.slice(-1);
        input = input.slice(0, -1);
      }
    }
    if (input.length === 0) return "";
    const out = this.redactor.push(encoder.encode(input));
    return out.length === 0 ? "" : this.decoder.decode(out);
  }

  flush(): string {
    if (!this.hasForms) return "";
    let result = "";
    if (this.pendingHighSurrogate.length > 0) {
      const out = this.redactor.push(encoder.encode(this.pendingHighSurrogate));
      this.pendingHighSurrogate = "";
      if (out.length > 0) result += this.decoder.decode(out);
    }
    const out = this.redactor.flush();
    if (out.length > 0) result += this.decoder.decode(out);
    return result;
  }
}
