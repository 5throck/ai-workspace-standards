// Pure helper for the inline S1 industry editor (design 2026-12-15-industry-name-en-auto).
// Kept import-free so it can be unit-tested without pulling the React hooks into the program.

export interface IndustryEditDraft {
  name: string;
  code: string;
  nameEn: string;
  nameEnOriginal: string;
}

/**
 * PATCH body for the inline industry editor. name_en is sent only when the person changed it: an
 * untouched value lets the server follow a Korean rename automatically; a cleared field (null) asks
 * for a fresh suggestion; a typed value wins.
 */
export function buildIndustryEditPatch(editing: IndustryEditDraft): Record<string, unknown> {
  const nameEn = editing.nameEn.trim();
  const nameEnChanged = nameEn !== editing.nameEnOriginal.trim();
  return {
    name_ko: editing.name.trim(),
    ksic_code: editing.code.trim() || null,
    ...(nameEnChanged ? { name_en: nameEn || null } : {}),
  };
}
