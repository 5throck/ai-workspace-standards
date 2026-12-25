// wiki-heading-slug — anchor slug rules for wiki body headings (single implementation).
// The renderer (lib/wiki.ts) and generator (scripts/co-newbiz/sync-wiki-projection.ts)
// must use the same function — the generator validates source anchors against
// the renderer's slugs (2026-10-23 wiki in-app viewer design §5c). Changing one
// side only is caught by the drift test.
//
// github-slugger-compatible rules: lowercase, strip punctuation, spaces to hyphens, preserve Hangul.
// One difference from the original measurement: `&` becomes a hyphen rather than
// being removed — page 53's measured anchor only reproduces with this rule
// (design §5c names it as the first measured case). Stock github-slugger would
// produce `ma-...` and miss the source anchor.

/** Strip inline markdown decorations (links, emphasis, code) from heading text — slugs follow rendered text. */
export function stripInlineMarkdown(text: string): string {
  return (
    text
      // Links/images: [text](target) -> text
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      // Remove emphasis/code markers
      .replace(/[*_`~]/g, "")
  );
}

/** Heading text (including markdown inline) -> anchor slug. See the rules above. */
export function wikiHeadingSlug(text: string): string {
  return (
    stripInlineMarkdown(text)
      .trim()
      .toLowerCase()
      // `&` -> hyphen (see comment above). Other punctuation is removed.
      .replace(/&/g, "-")
      // Keep only letters, numbers, spaces, hyphens and underscores (Unicode letters such as Hangul are preserved by \p{L}).
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replace(/\s/g, "-")
  );
}

/**
 * Slug list for all document headings. Like github-slugger, duplicate slugs get
 * `-1`, `-2` suffixes. The generator's anchor validation and the renderer's id
 * assignment share the same counter rule.
 */
export function wikiHeadingSlugs(headings: string[]): string[] {
  const seen = new Map<string, number>();
  return headings.map((h) => {
    const base = wikiHeadingSlug(h);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}-${n}`;
  });
}
