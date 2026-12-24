// Governance library index — generated static projection for Next/Turbopack.
// Source documents still live under policies/, procedures/, checklists/, docs/,
// and templates/. The generated module keeps server routes from performing broad
// filesystem traversal during `next build` NFT tracing.
import { localeEntries, type Locale } from "../i18n/config.ts";
import {
  LIBRARY_BROWNFIELD_WORKSPACE_OVERLAY,
  LIBRARY_CHECKLIST_ITEMS,
  LIBRARY_CONTENT,
  LIBRARY_DOCS,
  LIBRARY_WORKSPACE_OVERLAY,
} from "./library.generated.ts";

export type LibraryCategory =
  | "checklist"
  | "manual"
  | "policy"
  | "procedure"
  | "reference"
  | "template"
  | "design"
  | "dd"
  | "runbook"
  | "guideline";

export interface LibraryDocSummary {
  id: string;
  category: LibraryCategory;
  title: string;
  file: string;
  gate?: string;
  enforceability?: string;
  version?: string;
  owner_agent?: string;
  item_count?: number;
  // 문서 내용의 언어(제목 언어가 아니다) — Locale is an open registry-validated
  // string, not a closed ko/en union (ADR-0230 decision 1); the library's
  // language filter derives its options from the registry.
  lang: Locale;
}

export interface LibraryDocContent extends LibraryDocSummary {
  content: string;
}

export interface LibraryCounterpart {
  id: string;
  lang: Locale;
  title: string;
}

const CATEGORIES: LibraryCategory[] = [
  "checklist",
  "manual",
  "policy",
  "procedure",
  "reference",
  "template",
  "design",
  "dd",
  "runbook",
  "guideline",
];

export function listLibrary(): LibraryDocSummary[] {
  return [...LIBRARY_DOCS];
}

export function getLibraryDoc(id: string): LibraryDocContent | null {
  return LIBRARY_CONTENT[id] ?? null;
}

const COUNTERPART_LINE = /^(?:#\s*)?counterpart:\s*(\S+)\s*$/m;
let counterpartGraphCache: Map<string, Set<string>> | null = null;

function normalizeRelativePath(path: string): string {
  const parts: string[] = [];
  for (const seg of path.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === ".." && parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

function resolveCounterpartFile(file: string, counterpart: string): string {
  const slash = file.lastIndexOf("/");
  return normalizeRelativePath((slash >= 0 ? file.slice(0, slash + 1) : "") + counterpart);
}

/** Undirected counterpart graph built from each doc's frontmatter
 * `counterpart:` filename. A 3-locale pair family (en↔ko, ja→en) becomes one
 * connected component, so every counterpart is reachable without hardcoded
 * per-locale branches. */
function counterpartGraph(): Map<string, Set<string>> {
  if (counterpartGraphCache) return counterpartGraphCache;
  const idByFile = new Map<string, string>();
  for (const [id, doc] of Object.entries(LIBRARY_CONTENT)) idByFile.set(doc.file, id);
  const graph = new Map<string, Set<string>>();
  const connect = (a: string, b: string): void => {
    if (a === b) return;
    if (!graph.has(a)) graph.set(a, new Set());
    if (!graph.has(b)) graph.set(b, new Set());
    graph.get(a)?.add(b);
    graph.get(b)?.add(a);
  };
  for (const [id, doc] of Object.entries(LIBRARY_CONTENT)) {
    const counterpart = doc.content.match(COUNTERPART_LINE)?.[1];
    if (!counterpart) continue;
    const targetId = idByFile.get(resolveCounterpartFile(doc.file, counterpart));
    if (targetId) connect(id, targetId);
  }
  counterpartGraphCache = graph;
  return graph;
}

/** All other locale versions in the same counterpart family, in registry order. */
export function getLibraryCounterparts(docId: string): LibraryCounterpart[] {
  if (!Object.hasOwn(LIBRARY_CONTENT, docId)) return [];
  const graph = counterpartGraph();
  const seen = new Set<string>([docId]);
  const queue = [docId];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) break;
    for (const next of graph.get(current) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  const localeOrder = new Map(localeEntries.map((entry, index) => [entry.code, index]));
  return [...seen]
    .filter((id) => id !== docId)
    .map((id) => LIBRARY_CONTENT[id])
    .filter((doc): doc is LibraryDocContent => doc !== undefined)
    .map((doc) => ({ id: doc.id, lang: doc.lang, title: doc.title }))
    .sort(
      (a, b) =>
        (localeOrder.get(a.lang) ?? localeEntries.length) - (localeOrder.get(b.lang) ?? localeEntries.length) ||
        a.title.localeCompare(b.title),
    );
}

export function isLibraryCategory(value: string): value is LibraryCategory {
  return (CATEGORIES as string[]).includes(value);
}

export interface ChecklistItemDef {
  id: string;
  text: string;
  mandatory: boolean;
  waiver_eligible: boolean;
  /** Optional Green Field establishment modes the item applies to (ADR-0167); missing = all modes. */
  modes?: Array<"new_entity" | "business_unit">;
  /** Optional origins the item is limited to (ADR-0167; ef-13..ef-18 are joint-only). */
  origins?: Array<"internal" | "joint">;
  /** Optional review status (missing = draft-AI); informational, never gate-blocking. */
  review_status?: "draft-AI" | "counsel-reviewed" | "confirmed";
  reviewer?: string;
  verified_on?: string;
}

export function getChecklistItems(checklistDocId: string): ChecklistItemDef[] | null {
  return LIBRARY_CHECKLIST_ITEMS[checklistDocId] ?? null;
}

/**
 * ADR-0160 addendum (b): the S9 workspace scope overlay as projected from
 * checklists/_overlays/greenfield-workspace-scope.yaml (drift-checked by
 * sync-library-projection.ts --check). Shape is validated by checklists/_validate.ts;
 * lib/greenfield-subtrack.ts reads it defensively (fail-closed to "apply as-is").
 */
export function getWorkspaceOverlay(): unknown {
  return LIBRARY_WORKSPACE_OVERLAY;
}

/**
 * ADR-0162: the brownfield S9 workspace scope overlay as projected from
 * checklists/_overlays/brownfield-workspace-scope.yaml (same drift check).
 * lib/brownfield-subtrack.ts reads it defensively (fail-closed to "apply as-is").
 */
export function getBrownfieldWorkspaceOverlay(): unknown {
  return LIBRARY_BROWNFIELD_WORKSPACE_OVERLAY;
}

/** DD workspace kinds → their gate-checklist doc ids. */
export const DD_WORKSPACE_CHECKLISTS: Record<string, string> = {
  commercial: "chk-commercial-dd-checklist",
  technical: "chk-technical-dd-checklist",
  legal: "chk-legal-dd-checklist",
  financial: "chk-financial-dd-checklist",
  hr: "chk-hr-dd-checklist",
  market: "chk-market-dd-checklist",
  financing: "chk-financing-plan-checklist",
};

/**
 * Wave F-8 (audit B1) — extra S9 checklists applicable by Brownfield
 * route_decision.sub_track, on top of the seven shared DD domains.
 * M&A: the six binding validators (bf-01) + special topics. JV / partnership /
 * minority: partnership + pre-signing deal-shape. R&BD: technology checklist.
 * Strategic investment and CVC have no sub-track-specific checklist.
 */
const PARTNER_SHAPE_CHECKLISTS = ["chk-partnership-checklist", "chk-deal-shape-presigning-checklist"];
export const SUB_TRACK_DD_CHECKLISTS: Record<string, string[]> = {
  m_and_a: ["chk-brownfield-feasibility-checklist", "chk-ma-special-topics-checklist"],
  jv: PARTNER_SHAPE_CHECKLISTS,
  partnership: PARTNER_SHAPE_CHECKLISTS,
  minority_investment: PARTNER_SHAPE_CHECKLISTS,
  rbd: ["chk-rbd-technology-checklist"],
  existing_business_rbd: ["chk-rbd-technology-checklist"],
};

/**
 * ADR-0162 addendum (DEC-20261013-03): extra checklists attached ONLY on the
 * scoped brownfield path (opt-in or past BF_WORKSPACE_SCOPE_DATE), so the
 * overlay can scope them down to the merger-control / foreign-investment items
 * (ma-01..03, min-05). Legacy unscoped projects keep SUB_TRACK_DD_CHECKLISTS
 * unchanged (no retroactive attachment of unscoped M&A items).
 */
export const BF_SCOPED_EXTRA_ADDITIONS: Record<string, string[]> = {
  jv: ["chk-ma-special-topics-checklist"], // ADR-0185: ma-13 region labor review only (ma-01..12 are N)
  strategic_investment: ["chk-ma-special-topics-checklist", "chk-deal-shape-presigning-checklist"],
  minority_investment: ["chk-ma-special-topics-checklist"],
  corporate_venture: ["chk-ma-special-topics-checklist", "chk-deal-shape-presigning-checklist"],
};

/** Extras attached to a brownfield sub-track on the scoped (overlay) path. */
export function scopedSubTrackDdChecklists(subTrack: string): string[] {
  return [...(SUB_TRACK_DD_CHECKLISTS[subTrack] ?? []), ...(BF_SCOPED_EXTRA_ADDITIONS[subTrack] ?? [])];
}
