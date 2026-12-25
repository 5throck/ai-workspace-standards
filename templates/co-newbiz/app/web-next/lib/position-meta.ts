// position-meta tail helpers — shared by every writer and reader of
// agent_position.position_md. Pure (no IO): also imported by client code.

const OPEN = "<!--position-meta:";
const CLOSE = "-->";
/** Bound on how many openers the end-anchored scan inspects. */
const MAX_OPENERS = 32;

export interface PositionMetaTail {
  /** Index of the tail's opening delimiter. */
  start: number;
  /** Index just past the tail's closing delimiter. */
  end: number;
  /** The `{...}` payload, not yet parsed. */
  json: string;
}

/** Remove all HTML comment delimiters. Single pass over the input. */
export function stripCommentDelimiters(text: string): string {
  const out: string[] = [];
  for (const ch of text) {
    out.push(ch);
    const n = out.length;
    if (ch === "-" && n >= 4 && out[n - 2] === "-" && out[n - 3] === "!" && out[n - 4] === "<") out.length = n - 4;
    else if (ch === ">" && n >= 3 && out[n - 2] === "-" && out[n - 3] === "-") out.length = n - 3;
  }
  return out.join("");
}

function isJsonObject(body: string): boolean {
  if (!body.startsWith("{") || !body.endsWith("}")) return false;
  try {
    JSON.parse(body);
    return true;
  } catch {
    return false;
  }
}

function openerBefore(text: string, index: number): number {
  return index > 0 ? text.lastIndexOf(OPEN, index - 1) : -1;
}

/** The FINAL position-meta tail of a stored text, or null. */
export function findPositionMeta(text: string): PositionMetaTail | null {
  const last = text.lastIndexOf(OPEN);
  if (last < 0) return null;
  // Normal shape: the tail closes the text. A payload string may itself contain
  // the opener, so walk back until the payload is a complete object.
  const trimmed = text.trimEnd();
  if (trimmed.endsWith(CLOSE)) {
    for (let i = last, n = 0; i >= 0 && n < MAX_OPENERS; i = openerBefore(trimmed, i), n++) {
      const json = trimmed.slice(i + OPEN.length, -CLOSE.length).trim();
      if (isJsonObject(json)) return { start: i, end: trimmed.length, json };
    }
  }
  // Text after the tail: take the last closed, object-shaped one.
  for (let i = last, n = 0; i >= 0 && n < MAX_OPENERS; i = openerBefore(text, i), n++) {
    const close = text.indexOf(CLOSE, i + OPEN.length);
    if (close < 0) continue;
    const json = text.slice(i + OPEN.length, close).trim();
    if (json.startsWith("{") && json.endsWith("}")) return { start: i, end: close + CLOSE.length, json };
  }
  return null;
}

/** The text without its final position-meta tail, trimmed. */
export function removePositionMeta(text: string): string {
  const tail = findPositionMeta(text);
  return (tail ? text.slice(0, tail.start) + text.slice(tail.end) : text).trim();
}
