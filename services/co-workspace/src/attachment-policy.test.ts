import { expect, test } from "bun:test";
import { sameAttachmentOwner } from "./attachment-policy";

test("attachments belong only to the authenticated principal, tenant and turn", () => {
  const owner = { principal: "alice", tenantId: "a", turnId: "1" };
  expect(sameAttachmentOwner(owner, { ...owner })).toBe(true);
  expect(sameAttachmentOwner(owner, { ...owner, principal: "bob" })).toBe(false);
  expect(sameAttachmentOwner(owner, { ...owner, tenantId: "b" })).toBe(false);
  expect(sameAttachmentOwner(owner, { ...owner, turnId: "2" })).toBe(false);
  expect(sameAttachmentOwner({ ...owner, principal: "" }, { ...owner, principal: "" })).toBe(false);
});
