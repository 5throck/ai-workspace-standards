// @version 1.0.0
/**
 * ADR-0238 provenance slice: seed-audit context default-preserving contract,
 * `seeded` provenance flags on key read surfaces, and the "Seeded" badge UI
 * (catalog parity ko/en, shared component, source pins, no style literals).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { applySeedAuditContext, withSeedAuditContext } from "../../db/lib/seed-audit.ts";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";

const ROOT = "app/web-next";

function catOf(catalog: Record<string, unknown>, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (acc, k) => (acc !== null && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined),
      catalog,
    );
}

function source(path: string): string {
  return readFileSync(path, "utf8");
}

function squash(s: string): string {
  return s.replace(/\s+/g, " ");
}

describe("seed audit attribution context", () => {
  const entry = {
    actor: "demo-seed",
    action: "gate_decision.record",
    target: "opp:gate:go",
    now: "2026-01-01T00:00:00Z",
  };

  test("default-preserving: without a context the entry is returned unchanged", () => {
    expect(applySeedAuditContext(entry, undefined)).toEqual(entry);
    expect(applySeedAuditContext(entry)).toEqual(entry);
  });

  test("with a context: audit actor/action/target are attributed to the applying admin and run", () => {
    const ctx = { actor: "train-admin-1", actionPrefix: "training.seed.", targetPrefix: "run-1:" };
    const out = withSeedAuditContext(ctx, () => applySeedAuditContext(entry));
    expect(out).toEqual({
      actor: "train-admin-1",
      action: "training.seed.gate_decision.record",
      target: "run-1:opp:gate:go",
      now: entry.now,
    });
  });

  test("sync and async callbacks both inherit the context", async () => {
    const ctx = { actor: "admin", actionPrefix: "training.seed.", targetPrefix: "r:" };
    const asyncOut = await withSeedAuditContext(ctx, async () => {
      await Promise.resolve();
      return applySeedAuditContext(entry);
    });
    expect(asyncOut.actor).toBe("admin");
    expect(asyncOut.action).toBe("training.seed.gate_decision.record");
    expect(asyncOut.target).toBe("r:opp:gate:go");
  });
});

describe("seeded provenance flags on read surfaces", () => {
  test("gate decision routes flag history and latest rows from the ledger helper", () => {
    for (const rel of [
      `${ROOT}/app/api/projects/[id]/gate-decisions/route.ts`,
      `${ROOT}/app/api/opportunities/[id]/gate-decisions/route.ts`,
    ]) {
      const src = source(rel);
      expect(src).toContain('isSeededRow(db, "gate_decision", canonicalRowRef([');
      expect(src).toContain("isSeededRow");
    }
  });

  test("stored snapshot routes, waivers, DD workspace, committee sessions and process surfaces expose seeded", () => {
    for (const rel of [
      `${ROOT}/app/api/projects/[id]/gate-decisions/[decisionId]/snapshot/route.ts`,
      `${ROOT}/app/api/opportunities/[id]/gate-decisions/[decisionId]/snapshot/route.ts`,
    ]) {
      expect(source(rel)).toContain('isSeededRow(db, "gate_decision", canonicalRowRef([decision.id]))');
    }
    expect(source(`${ROOT}/app/api/projects/[id]/waivers/route.ts`)).toContain(
      'isSeededRow(db, "waiver", canonicalRowRef([w.id]))',
    );
    expect(source(`${ROOT}/lib/dd-checklist-tailor.ts`)).toContain(
      'isSeededRow(db, "project_checklist_item_state", canonicalRowRef([s.id]))',
    );
    expect(source(`${ROOT}/lib/committee-session.ts`)).toContain(
      'isSeededRow(getDb(), "process_run", canonicalRowRef([r.id]))',
    );
    expect(source(`${ROOT}/app/api/projects/[id]/process/route.ts`)).toContain(
      'isSeededRow(getDb(), "md_project", canonicalRowRef([id]))',
    );
    expect(source(`${ROOT}/app/api/opportunities/[id]/process/route.ts`)).toContain(
      'isSeededRow(getDb(), "opportunity", canonicalRowRef([id]))',
    );
  });
});

describe("Seeded badge component and catalog keys", () => {
  test("SeededBadge renders catalog-driven text/icon with accessible hint and no color literals", () => {
    const badge = source(`${ROOT}/components/SeededBadge.tsx`);
    expect(badge).toContain('useTranslations("common")');
    expect(badge).toContain('t("seededBadge")');
    expect(badge).toContain('t("seededBadgeHint")');
    expect(badge).toContain('data-testid="seeded-badge"');
    expect(badge).toContain("sr-only");
    expect(badge).toContain("title={hint}");
    expect(badge).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(badge).not.toMatch(/rgb\(|rgba\(|hsl\(/);
  });

  test("ko/en catalogs define both seeded badge keys with matching non-empty values", () => {
    for (const [loc, catalog] of [
      ["ko", ko as Record<string, unknown>],
      ["en", en as Record<string, unknown>],
    ] as const) {
      for (const key of ["common.seededBadge", "common.seededBadgeHint"]) {
        const value = catOf(catalog, key);
        expect([loc, key, typeof value]).toEqual([loc, key, "string"]);
        expect((value as string).length).toBeGreaterThan(0);
      }
    }
    expect(catOf(ko as Record<string, unknown>, "common.seededBadge")).toBe("시드 데이터");
    expect(catOf(en as Record<string, unknown>, "common.seededBadge")).toBe("Seeded");
  });

  test("gate decision, waiver, committee and DD surfaces render the SeededBadge conditionally", () => {
    const gate = source(`${ROOT}/components/GateDecisionPanel.tsx`);
    expect(gate).toContain('import { SeededBadge } from "./SeededBadge.tsx"');
    expect(gate).toContain("h.seeded && <SeededBadge");
    const waiver = source(`${ROOT}/components/WaiverPanel.tsx`);
    expect(waiver).toContain('import { SeededBadge } from "./SeededBadge.tsx"');
    expect(waiver).toContain("w.seeded && <SeededBadge");
    const committee = source(`${ROOT}/components/CommitteeSessionRow.tsx`);
    expect(committee).toContain('import { SeededBadge } from "./SeededBadge.tsx"');
    expect(committee).toContain("session.seeded && <SeededBadge");
    const dd = source(`${ROOT}/components/stages/DdStage.tsx`);
    expect(squash(dd)).toContain("item.state?.seeded && <SeededBadge");
    expect(squash(dd)).toContain("c.state?.seeded && <SeededBadge");
  });
});
