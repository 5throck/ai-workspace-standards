// Sketch JSON v2 schema — the business-model-canvas + ERRC integrated sketch
// (design confirmed through the docs/designs workflow). Stored in
// opportunity.sketch_json as `{ schema: 2, ... }`; legacy rows (no schema
// field, the v1 six-field shape) are rendered by the caller's text fallback.
//
// v2 shape:
//   canvas: 9 BMC blocks; each item is { text, action?, why? } where action is
//           one of the Blue Ocean ERRC actions — the item's blue-ocean move.
//   marketEntry / scenarios / keyRisks: carried over from v1.

import { catalogText, isProseRef, type ProseValue } from "./localization/prose.ts";

export type ErrcAction = "eliminate" | "reduce" | "raise" | "create";

export interface SketchItem {
  text: ProseValue;
  action?: ErrcAction;
  why?: ProseValue;
}

export type SketchBlockKey =
  | "keyPartners"
  | "keyActivities"
  | "keyResources"
  | "valuePropositions"
  | "customerRelationships"
  | "channels"
  | "customerSegments"
  | "costStructure"
  | "revenueStreams";

export interface SketchV2 {
  schema: 2;
  canvas: Record<SketchBlockKey, SketchItem[]>;
  /** 블록 배치 위치를 특정할 수 없는 ERRC 항목의 보관 영역 (선택). */
  errc?: Partial<Record<ErrcAction, Array<{ item: ProseValue; why?: ProseValue }>>>;
  marketEntry: ProseValue[];
  scenarios: Array<{ name: ProseValue; assumption: ProseValue }>;
  keyRisks: ProseValue[];
}

function blockLabel(key: SketchBlockKey, locale = "ko"): string {
  return catalogText(locale, `payload.sketch_block.${key}`);
}

export const SKETCH_BLOCK_LABELS: Record<SketchBlockKey, string> = {
  keyPartners: blockLabel("keyPartners"),
  keyActivities: blockLabel("keyActivities"),
  keyResources: blockLabel("keyResources"),
  valuePropositions: blockLabel("valuePropositions"),
  customerRelationships: blockLabel("customerRelationships"),
  channels: blockLabel("channels"),
  customerSegments: blockLabel("customerSegments"),
  costStructure: blockLabel("costStructure"),
  revenueStreams: blockLabel("revenueStreams"),
};

export function sketchBlockLabel(key: SketchBlockKey, locale = "ko"): string {
  return blockLabel(key, locale);
}

export const SKETCH_BLOCKS: SketchBlockKey[] = [
  "keyPartners",
  "keyActivities",
  "keyResources",
  "valuePropositions",
  "customerRelationships",
  "channels",
  "customerSegments",
  "costStructure",
  "revenueStreams",
];

const ERRC_ACTIONS: ErrcAction[] = ["eliminate", "reduce", "raise", "create"];

/** Coerce an unknown scalar into a trimmed string — "" when not coercible. */
const _str = (v: unknown): string => {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return "";
};

/** Coerce an unknown scalar into a ProseValue (string or ProseRef) — null when not coercible. */
const proseStr = (v: unknown): ProseValue | null => {
  if (isProseRef(v)) return v;
  if (typeof v === "string") return v.trim() !== "" ? v.trim() : null;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
};

const strArr = (v: unknown, cap = 8): ProseValue[] =>
  Array.isArray(v)
    ? v
        .map(proseStr)
        .filter((x): x is ProseValue => x !== null)
        .slice(0, cap)
    : (() => {
        const one = proseStr(v);
        return one !== null ? [one] : [];
      })();

/** Coerce one LLM item (string or {text,action,why}) into a normalized SketchItem. */
function toItem(v: unknown): SketchItem | null {
  const plain = proseStr(v);
  if (plain !== null) return { text: plain };
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const text = proseStr(o.text ?? o.item ?? o.value);
    if (!text) return null;
    const action = ERRC_ACTIONS.includes(o.action as ErrcAction) ? (o.action as ErrcAction) : undefined;
    const why = proseStr(o.why);
    return action ? { text, action, why: why ?? "" } : { text, ...(why !== null ? { why } : {}) };
  }
  return null;
}

/**
 * Normalize an LLM-produced sketch into SketchV2 — tolerant of missing blocks
 * and of string-vs-object items; drops unknown ERRC actions; caps item counts
 * so a verbose generation cannot blow up the canvas. Deterministic: same input
 * always yields the same output.
 */
export function normalizeSketchV2(raw: unknown): SketchV2 {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rawCanvas = (o.canvas && typeof o.canvas === "object" ? o.canvas : {}) as Record<string, unknown>;
  const canvas = {} as Record<SketchBlockKey, SketchItem[]>;
  for (const key of SKETCH_BLOCKS) {
    const items = Array.isArray(rawCanvas[key]) ? rawCanvas[key] : [];
    canvas[key] = items
      .map(toItem)
      .filter((x): x is SketchItem => x !== null)
      .slice(0, 6);
  }
  const rawErrc = (o.errc && typeof o.errc === "object" ? o.errc : {}) as Record<string, unknown>;
  // v2 allows ERRC as a separate object too — fold its items back into the
  // blocks is not possible without placement hints, so it is preserved as a
  // top-level companion the UI renders under the canvas when present.
  const errc: Partial<Record<ErrcAction, Array<{ item: ProseValue; why?: ProseValue }>>> = {};
  for (const action of ERRC_ACTIONS) {
    const list = rawErrc[action];
    if (Array.isArray(list) && list.length > 0) {
      errc[action] = list
        .map(toItem)
        .filter((x): x is SketchItem => x !== null)
        .slice(0, 4)
        .map((x) => ({ item: x.text, ...(x.why ? { why: x.why } : {}) }));
    }
  }
  const scenarios = (Array.isArray(o.scenarios) ? o.scenarios : [])
    .map((s) => {
      const sc = (s ?? {}) as Record<string, unknown>;
      const name = proseStr(sc.name) ?? "";
      const assumption = proseStr(sc.assumption) ?? "";
      return { name, assumption };
    })
    .filter((s) => s.name !== "" || s.assumption !== "")
    .slice(0, 3);
  return {
    schema: 2,
    canvas,
    ...(Object.keys(errc).length > 0 ? { errc } : {}),
    marketEntry: strArr(o.marketEntry, 6),
    scenarios,
    keyRisks: strArr(o.keyRisks, 8),
  } as SketchV2;
}

/** Detect the stored sketch's schema version — legacy rows render as text. */
export function sketchSchema(sketch: unknown): 2 | 1 {
  return sketch && typeof sketch === "object" && (sketch as Record<string, unknown>).schema === 2 ? 2 : 1;
}
