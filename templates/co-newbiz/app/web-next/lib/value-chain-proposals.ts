// Value-chain proposal sanitizer (design 2026-09-13, methodology panel P0).
// The 1st-pass LLM proposal may return relation labels outside the stored
// taxonomy (전방|전전방|후방|후후방 — proxy_link CHECK, migration 0093). The
// panel ruled: never silently DROP a real relationship. Substitutes and
// complements (e.g. 전기식 브레이커 vs 유압식) are real 6-axis linkage
// findings, so they are separated out for the UI to surface as "대체 위협
// (검토 필요)" — not stored as chain candidates, never vanished.

export interface RelatedIndustryProposal {
  relation: string;
  name: string;
  note?: string;
}

export interface SanitizedProposals {
  /** Chain candidates — relation within the stored taxonomy. */
  accepted: RelatedIndustryProposal[];
  /** Substitute/complement findings — 6축 대체 위협 검토 대상 (not chain candidates). */
  substitutes: RelatedIndustryProposal[];
  /** Count of entries dropped for unusable relations or empty/self names. */
  dropped: number;
}

const CHAIN_RELATIONS = new Set(["전방", "전전방", "후방", "후후방"]);
const MAX_PROPOSALS = 6;

function norm(name: string): string {
  return name.replace(/\s+/g, "").toLowerCase();
}

// LLM 응답이 산업명 안에 출처 인용 표기([2], [11] 등)를 그대로 남기는 경우가
// 있다 — 산업명은 저장·표시용 식별자이므로 인용 표기가 섞이면 안 된다
// (사용자 리포트, 2026-09-16 — "산업명에 [X]와 같은 표기가 나타나지 않는게
// 바람직할 듯"). 이름 어디에 붙어 있든 제거한다.
export function stripCitationMarkers(name: string): string {
  // Split on the markers, then drop the whitespace before each one.
  const parts = name.split(/\[\d+\]/);
  return parts
    .map((part, i) => (i < parts.length - 1 ? part.trimEnd() : part))
    .join("")
    .trim();
}

/** Upper bound for a submitted industry name. */
export const INDUSTRY_NAME_MAX_LENGTH = 200;

export function sanitizeRelatedProposals(
  items: Array<{ relation?: string; name?: string; note?: string }>,
  targetName: string,
): SanitizedProposals {
  const accepted: RelatedIndustryProposal[] = [];
  const substitutes: RelatedIndustryProposal[] = [];
  let dropped = 0;
  const targetNorm = norm(targetName);
  for (const item of items) {
    const name = stripCitationMarkers(item.name?.trim() ?? "");
    const relation = item.relation?.trim() ?? "";
    if (!name || norm(name) === targetNorm) {
      dropped += 1;
      continue;
    }
    if (CHAIN_RELATIONS.has(relation)) {
      if (accepted.length >= MAX_PROPOSALS) {
        dropped += 1;
        continue;
      }
      accepted.push({ relation, name, note: item.note?.trim() || undefined });
      continue;
    }
    if (/대체|보완/.test(relation)) {
      substitutes.push({ relation, name, note: item.note?.trim() || undefined });
      continue;
    }
    dropped += 1;
  }
  return { accepted, substitutes, dropped };
}

/** Match the displayed candidates without ever guessing an ambiguous master. */
export function matchChainCandidates(
  related: Array<{ name?: string; relation?: string; note?: string }>,
  masters: Array<{ id: string; name_ko: string }>,
  industryId: string,
  linkedRelations: Map<string, string | null>,
) {
  const normalize = (s: string) =>
    s
      .normalize("NFKC")
      .replace(/（[^）]*）|\([^)]*\)/g, "")
      .replace(/\s+/g, "")
      .replace(/\uC0B0\uC5C5$/, "")
      .toLowerCase();
  const eligible = masters.filter((m) => m.id !== industryId);
  const rows = related.map((r, index) => {
    const name = typeof r.name === "string" ? r.name.trim() : "";
    const relation = typeof r.relation === "string" ? r.relation.trim() : "";
    const n = normalize(name);
    const exact = n ? eligible.filter((m) => normalize(m.name_ko) === n) : [];
    const partial =
      n.length >= 3
        ? eligible.filter((m) => {
            const k = normalize(m.name_ko);
            return k.length >= 3 && (k.includes(n) || n.includes(k));
          })
        : [];
    const matches = exact.length ? exact : partial;
    const match = matches.length === 1 ? matches[0] : undefined;
    return {
      key: index,
      name,
      relation,
      note: typeof r.note === "string" ? r.note : null,
      match,
      ambiguous: matches.length > 1,
    };
  });
  const frequency = new Map<string, number>();
  for (const r of rows) if (r.match) frequency.set(r.match.id, (frequency.get(r.match.id) ?? 0) + 1);
  const proposals: Array<{
    key: number;
    name: string;
    industry_id: string;
    name_ko: string;
    relation: string;
    note: string | null;
  }> = [];
  const unmatchedProposals: Array<{
    key: number;
    name: string;
    relation: string;
    note: string | null;
    reason: "unmatched" | "ambiguous" | "duplicate" | "invalid" | "conflict";
  }> = [];
  for (const r of rows) {
    const reason =
      !CHAIN_RELATIONS.has(r.relation) || !r.name
        ? "invalid"
        : r.ambiguous
          ? "ambiguous"
          : !r.match
            ? "unmatched"
            : (frequency.get(r.match.id) ?? 0) > 1
              ? "duplicate"
              : linkedRelations.has(r.match.id) && linkedRelations.get(r.match.id) !== r.relation
                ? "conflict"
                : null;
    if (reason) {
      unmatchedProposals.push({ key: r.key, name: r.name, relation: r.relation, note: r.note, reason });
    } else if (r.match && !linkedRelations.has(r.match.id)) {
      proposals.push({
        key: r.key,
        name: r.name,
        industry_id: r.match.id,
        name_ko: r.match.name_ko,
        relation: r.relation,
        note: r.note,
      });
    }
  }
  return { proposals, unmatchedProposals };
}

/** Interpret the stored relation from the current endpoint's point of view. */
export function relationForIndustry(
  relation: string | null,
  fromId: string,
  toId: string,
  industryId: string,
): string | null {
  if (!relation) return null;
  const inverse: Record<string, string> = {
    "\uC804\uBC29": "\uD6C4\uBC29",
    "\uC804\uC804\uBC29": "\uD6C4\uD6C4\uBC29",
    "\uD6C4\uBC29": "\uC804\uBC29",
    "\uD6C4\uD6C4\uBC29": "\uC804\uC804\uBC29",
  };
  const upstream = relation === "\uD6C4\uBC29" || relation === "\uD6C4\uD6C4\uBC29";
  const anchor = upstream ? toId : fromId;
  return anchor === industryId ? relation : (inverse[relation] ?? null);
}
