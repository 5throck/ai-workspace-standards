// Presentation-only consolidation for the S1 region allocation table's
// "주요 조정" column (design 2026-12-15-s1-region-adjustment-notes-display).
//
// Stored region notes (composeRegionNote in lib/region-prior.ts) repeat the same
// boilerplate clauses across every region row — e.g. the anchor sentence and the
// "검증 전" tail — and differ only in the weight / row-specific model sentence.
// The table therefore moves fragments repeated across rows (>= 2 rows) into a
// single shared note under the table and leaves only row-specific fragments in
// each row's cell. This helper works purely on the stored strings, so it applies
// to older payloads without any pipeline or schema change.

export interface RegionAdjustmentInput {
  code?: string;
  adjustment?: string | null;
}

export interface RegionAdjustmentDisplayRow {
  code?: string;
  /** Fragments unique to this row; empty when every fragment is shared. */
  specific: string;
}

export interface ConsolidatedRegionAdjustments {
  rows: RegionAdjustmentDisplayRow[];
  /** One consolidated note, de-duplicated in order of first appearance; empty when nothing repeats. */
  sharedNotes: string;
}

interface Fragment {
  text: string;
  sepBefore: string | null;
}

// Clause separators produced by composeRegionNote. Row-specific model sentences
// may themselves contain " — " — because each fragment keeps its own separator
// when rejoined, a wholly row-specific sentence comes back byte-for-byte intact.
const SEPARATORS = [" — ", " · "] as const;

function parseFragments(raw: string): Fragment[] {
  const fragments: Fragment[] = [];
  let cursor = 0;
  let sepBefore: string | null = null;
  while (cursor <= raw.length) {
    let nextIndex = -1;
    let nextSep: string | null = null;
    for (const sep of SEPARATORS) {
      const idx = raw.indexOf(sep, cursor);
      if (idx !== -1 && (nextIndex === -1 || idx < nextIndex)) {
        nextIndex = idx;
        nextSep = sep;
      }
    }
    const end = nextIndex === -1 ? raw.length : nextIndex;
    const text = raw.slice(cursor, end).trim();
    if (text !== "") fragments.push({ text, sepBefore });
    if (nextIndex === -1) break;
    sepBefore = nextSep;
    cursor = nextIndex + (nextSep as string).length;
  }
  return fragments;
}

function joinFragments(fragments: readonly Fragment[]): string {
  let out = "";
  fragments.forEach((fragment, i) => {
    if (i === 0) out = fragment.text;
    else out += `${fragment.sepBefore ?? " · "}${fragment.text}`;
  });
  return out;
}

export function consolidateRegionAdjustments(
  regions: ReadonlyArray<RegionAdjustmentInput>,
): ConsolidatedRegionAdjustments {
  const parsed = regions.map((region) => parseFragments(region.adjustment ?? ""));

  // Count how many distinct rows each fragment appears in.
  const rowFrequency = new Map<string, number>();
  for (const fragments of parsed) {
    const seen = new Set<string>();
    for (const fragment of fragments) {
      if (seen.has(fragment.text)) continue;
      seen.add(fragment.text);
      rowFrequency.set(fragment.text, (rowFrequency.get(fragment.text) ?? 0) + 1);
    }
  }
  // A fragment is "common" only when it is concentrated across the table: at
  // least two rows AND at least half of the rows. A bare >= 2 rule would hoist
  // a row-specific value that merely coincides between two regions (the real
  // 6-region payload has two regions at "가중치 19.00%"), which must stay in
  // each row's 주요 조정 cell.
  const shared = new Set<string>();
  for (const [text, count] of rowFrequency) {
    if (count >= 2 && count * 2 >= regions.length) shared.add(text);
  }

  // Nothing repeats: leave every row exactly as stored and render no notes row.
  if (shared.size === 0) {
    return {
      rows: regions.map((region) => {
        const raw = region.adjustment ?? "";
        return {
          ...(region.code !== undefined ? { code: region.code } : {}),
          specific: raw.trim() === "" ? "" : raw,
        };
      }),
      sharedNotes: "",
    };
  }

  const rows: RegionAdjustmentDisplayRow[] = regions.map((region, index) => {
    const specificFragments = parsed[index].filter((fragment) => !shared.has(fragment.text));
    return {
      ...(region.code !== undefined ? { code: region.code } : {}),
      specific: joinFragments(specificFragments),
    };
  });

  // Stable first-appearance order across rows/fragments, de-duplicated by text.
  const sharedOrder: string[] = [];
  const sharedSepBefore = new Map<string, string | null>();
  for (const fragments of parsed) {
    for (const fragment of fragments) {
      if (!shared.has(fragment.text) || sharedSepBefore.has(fragment.text)) continue;
      sharedSepBefore.set(fragment.text, fragment.sepBefore);
      sharedOrder.push(fragment.text);
    }
  }
  const sharedFragments: Fragment[] = sharedOrder.map((text) => ({
    text,
    sepBefore: sharedSepBefore.get(text) ?? null,
  }));

  return { rows, sharedNotes: joinFragments(sharedFragments) };
}
