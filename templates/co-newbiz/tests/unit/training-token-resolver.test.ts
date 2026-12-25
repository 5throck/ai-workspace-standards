// @version 1.0.0
// Server-side training token resolver (design 2026-12-19-training-demo-scenarios
// §12.1): resolved links from the active run, unresolved plain label + note,
// practice l01 resolution, and unknown-token failure.
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import {
  resolveTrainingTokens,
  resolveTrainingTokenTarget,
  unknownTrainingTokens,
} from "../../app/web-next/lib/training/tokens.ts";

function dbWithRuns(
  rows: Array<{ scenario_id: string; status: string; run_seq: number; track: string; mode: string }>,
) {
  const db = new Database(":memory:");
  db.run(
    `CREATE TABLE training_scenario_run (
       id TEXT PRIMARY KEY, scenario_id TEXT, status TEXT, run_seq INTEGER, track TEXT, mode TEXT
     )`,
  );
  for (const r of rows) {
    db.run("INSERT INTO training_scenario_run (id, scenario_id, status, run_seq, track, mode) VALUES (?,?,?,?,?,?)", [
      `${r.scenario_id}-${r.run_seq}`,
      r.scenario_id,
      r.status,
      r.run_seq,
      r.track,
      r.mode,
    ]);
  }
  return db;
}

describe("training token resolver", () => {
  test("no active run: labels stay plain text and one note per scenario is appended", () => {
    const db = dbWithRuns([]);
    const body = "Open [Brown Field deal](training-token:{bfOpp}) and [Green Field project](training-token:{gfProj}).";
    const res = resolveTrainingTokens(body, { db, locale: "en" });
    expect(res.resolvedTokens).toEqual([]);
    expect(res.unresolvedScenarios.sort()).toEqual(["bf-s1-s12", "gf-s1-s12"]);
    expect(res.body).toContain("Open Brown Field deal and Green Field project.");
    expect(res.body).not.toContain("training-token:");
    expect(res.body).not.toContain("](");
    expect(res.notes).toHaveLength(2);
    expect(res.notes[0]).toContain("bf-s1-s12");
    expect(res.notes[0]).toContain("/admin/training");
    expect(res.body).toContain("> [!NOTE]");
  });

  test("active showcase run resolves run-scoped entity routes", () => {
    const db = dbWithRuns([
      { scenario_id: "bf-s1-s12", status: "active", run_seq: 3, track: "brownfield", mode: "showcase" },
      { scenario_id: "gf-s1-s12", status: "active", run_seq: 4, track: "greenfield", mode: "showcase" },
    ]);
    const body = [
      "[deal](training-token:{bfOpp})",
      "[project](training-token:{bfProj})",
      "[target](training-token:{bfTarget})",
      "[company](training-token:{bfCompany})",
      "[gf deal](training-token:{gfOpp})",
      "[gf project](training-token:{gfProj})",
    ].join(" ");
    const res = resolveTrainingTokens(body, { db, locale: "ko" });
    expect(res.notes).toEqual([]);
    expect(res.body).toContain("[deal](/opportunities/trn-bf-r3-opportunity)");
    expect(res.body).toContain("[project](/projects/trn-bf-r3-project)");
    expect(res.body).toContain("[target](/brownfield/targets/trn-bf-r3-target-1)");
    expect(res.body).toContain("[company](/companies/trn-bf-r3-company)");
    expect(res.body).toContain("[gf deal](/opportunities/trn-gf-r4-opportunity)");
    expect(res.body).toContain("[gf project](/projects/trn-gf-r4-project)");
    expect(res.body).not.toContain("> [!NOTE]");
    expect(res.resolvedTokens).toHaveLength(6);
  });

  test("practice run resolves the default learner l01 copy for display", () => {
    const db = dbWithRuns([
      { scenario_id: "bf-s1-s12", status: "removed", run_seq: 1, track: "brownfield", mode: "showcase" },
      { scenario_id: "bf-s1-s12", status: "active", run_seq: 5, track: "brownfield", mode: "practice" },
    ]);
    const res = resolveTrainingTokens("[deal](training-token:{bfOpp})", { db, locale: "ja" });
    expect(res.body).toContain("/opportunities/trn-bf-r5-l01-opportunity");
    expect(res.notes).toEqual([]);
  });

  test("unknown tokens fail loudly and are listed by the validator", () => {
    const db = dbWithRuns([]);
    expect(() => resolveTrainingTokens("[x](training-token:{nope})", { db, locale: "ko" })).toThrow(
      /Unknown training token/,
    );
    expect(unknownTrainingTokens("a [x](training-token:{bfOpp}) b [y](training-token:{nope})")).toEqual(["nope"]);
    expect(() => resolveTrainingTokenTarget("nope", { run_seq: 1, track: "brownfield", mode: "showcase" })).toThrow(
      /Unknown training token/,
    );
  });
});
