/** Unit tests for chat history replay order: GET /tenants/:id/history returns turns
 * newest first, and both chat pages must replay the newest ten, oldest to newest. */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { replayTurns } from "../../services/co-workspace/web/app-helpers.js";

const SERVICE = join(import.meta.dir, "..", "..", "services", "co-workspace");

describe("replayTurns", () => {
  // Same shape as /history: 50 turns, newest first (seq 60 down to 11).
  const turns = Array.from({ length: 50 }, (_, i) => ({ seq: 60 - i }));

  test("replays the newest ten, oldest first", () => {
    expect(replayTurns(turns).map((t) => t.seq)).toEqual([51, 52, 53, 54, 55, 56, 57, 58, 59, 60]);
    expect(turns[0]!.seq).toBe(60); // the input order is left alone
  });

  test("short history keeps every turn", () => {
    expect(replayTurns([{ seq: 2 }, { seq: 1 }]).map((t) => t.seq)).toEqual([1, 2]);
  });

  test("missing history is empty", () => {
    expect(replayTurns(undefined)).toEqual([]);
  });

  test("both pages use the helper", () => {
    for (const file of ["web/ws/chat.js", "web/index.html"]) {
      const src = readFileSync(join(SERVICE, file), "utf8");
      expect(src, file).toContain("replayTurns(");
      expect(src, file).not.toContain("slice(-10)");
    }
  });
});
