/** Attachment ownership is derived from the authenticated request, never the filename. */
export interface AttachmentOwner {
  principal: string;
  tenantId: string;
  turnId: string;
}

/** Reject missing identity rather than treating anonymous users as the same principal. */
export function sameAttachmentOwner(actual: AttachmentOwner, expected: AttachmentOwner): boolean {
  return Boolean(actual.principal && actual.tenantId && actual.turnId && expected.principal && expected.tenantId && expected.turnId)
    && actual.principal === expected.principal
    && actual.tenantId === expected.tenantId
    && actual.turnId === expected.turnId;
}

/** A client turn id is an opaque, bounded path-safe token (UUIDs work). */
export function validAttachmentTurnId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{7,63}$/.test(value) && !value.includes("..");
}

/** Attachment display name: metadata only, never a filesystem path. Reject traversal,
 * separators and control characters instead of silently rewriting them. */
export function validateAttachmentName(value: unknown): string {
  if (value === undefined || value === null || value === "") return "file";
  if (typeof value !== "string") throw new Error("invalid attachment name");
  const name = value.trim();
  if (!name || name.length > 255 || name === "." || name === "..") throw new Error("invalid attachment name");
  if (/[\/\\\u0000-\u001f\u007f]/.test(name) || name.includes("..")) throw new Error("invalid attachment name");
  return name;
}
