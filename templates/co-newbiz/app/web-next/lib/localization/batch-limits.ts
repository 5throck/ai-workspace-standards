// Client-safe batch request limits and chunking helper (design
// 2026-12-21-localization-request-workflow §5). Kept separate from
// request-batch.ts so client components can import the constants without
// pulling the server database module into the browser bundle.
export const MAX_BATCH_ITEMS = 50;
export const MAX_BATCH_FIELDS = 200;
export const MAX_BATCH_FIELD_CHARS = 300;

export function chunkBatchItems<T>(items: readonly T[], size: number = MAX_BATCH_ITEMS): T[][] {
  const chunkSize = Number.isInteger(size) && size > 0 ? size : MAX_BATCH_ITEMS;
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) out.push(items.slice(i, i + chunkSize));
  return out;
}
