// @version 1.0.0
// skill-relates-scrub.ts — removes a SKILL.md's relates_to entries that name a pruned skill.
// Used by scripts/helpers/prune-country-scoped-assets.ts. Text only; the body is left alone.

/** Returns `content` without the frontmatter relates_to entries naming one of `skills`. */
export function scrubRelatesTo(content: string, skills: readonly string[]): string {
  const frontmatter = content.match(/^---\r?\n[\s\S]*?\r?\n---/)?.[0];
  if (!frontmatter) return content;
  let scrubbed = frontmatter;
  for (const skill of skills) {
    const name = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    scrubbed = scrubbed.replace(
      new RegExp(`^([ \\t]*)- skill:[ \\t]*${name}[ \\t]*\\r?\\n\\1 [ \\t]*type:[^\\r\\n]*\\r?\\n`, "gm"),
      "",
    );
  }
  if (scrubbed === frontmatter) return content;
  // A list left empty would read as null.
  scrubbed = scrubbed.replace(/^([ \t]*)relates_to:[ \t]*\r?\n(?!\1[ \t]+-)/gm, "");
  return scrubbed + content.slice(frontmatter.length);
}
