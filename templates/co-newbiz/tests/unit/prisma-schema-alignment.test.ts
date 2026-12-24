// @version 1.0.0
/** Static guard (design 2026-12-09-link-write-path-protection D2): a future `prisma db pull` must not drop these declarations. */
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const schema = readFileSync(join(import.meta.dirname, "../../app/web-next/prisma/schema.prisma"), "utf-8");
const block = (name: string): string => schema.match(new RegExp(`^model ${name} \\{[\\s\\S]*?^\\}`, "m"))?.[0] ?? "";

test("value_chain_link declares the partial live unique edge key under its migration name (0206, replaces 0204)", () => {
  const b = block("value_chain_link");
  expect(b).toContain('@@unique([project_id, from_industry_id, to_industry_id], map: "ux_value_chain_link_edge_live", where: raw("superseded_by IS NULL"))');
  expect(b).not.toContain('map: "ux_value_chain_link_edge")');
  for (const col of ["superseded_by", "superseded_at", "superseded_actor", "supersede_reason", "assessed_by"]) {
    expect(b).toMatch(new RegExp(`^\\s+${col}\\s+String\\?$`, "m"));
  }
});

test("request_idempotency is modeled with its composite key and expiry index (0203)", () => {
  const b = block("request_idempotency");
  expect(b).toContain("@@id([actor_user_id, operation, idem_key])");
  expect(b).toContain('@@index([expires_at], map: "idx_request_idempotency_expires")');
  for (const col of ["actor_user_id", "operation", "idem_key", "project_id", "request_hash", "resource_id", "created_at", "expires_at"]) {
    expect(b).toMatch(new RegExp(`^\\s+${col}\\s+String$`, "m"));
  }
});
