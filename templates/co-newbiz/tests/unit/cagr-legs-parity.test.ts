// @version 1.0.0
/**
 * TS ↔ python parity for the CAGR leg rule (design
 * 2026-12-13-cagr-leg-segmentation §7.3 T15). Every case in
 * `tests/fixtures/cagr-legs-cases.json` runs through both implementations, and
 * the two must agree on status, leg count, periods, CAGR (within 1e-12),
 * reason, gap periods and the candidate verdicts. The python mirror is spawned
 * the same way `fin:analyze` / `fin:driver-tree` spawn it (repo `.venv` when
 * present, otherwise `python3`).
 */

import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cagrLegs, type CagrLegSeries } from "../../app/web-next/lib/cagr-legs.ts";

const REPO_ROOT = resolve(import.meta.dirname, "..", "..");
const FIXTURE = resolve(import.meta.dirname, "..", "fixtures", "cagr-legs-cases.json");
const PYTHON_DIR = resolve(REPO_ROOT, "python");
const PYTHON_BIN = existsSync(resolve(REPO_ROOT, ".venv", "bin", "python3"))
  ? resolve(REPO_ROOT, ".venv", "bin", "python3")
  : "python3";

interface FixtureCase {
  id: string;
  points: Array<[string, number | null]>;
  options?: { minLegPoints?: number; minSseReduction?: number; minAmplitudeRatio?: number; maxBreaks?: number };
}

const PY_SCRIPT = `
import json, math, sys

sys.path.insert(0, sys.argv[1])
from cagr_legs import cagr_legs

CASES = json.load(open(sys.argv[2], encoding="utf-8"))["cases"]
OPTIONS = {
    "minLegPoints": "min_leg_points",
    "minSseReduction": "min_sse_reduction",
    "minAmplitudeRatio": "min_amplitude_ratio",
    "maxBreaks": "max_breaks",
}

def finite(value):
    if isinstance(value, float) and not math.isfinite(value):
        return "Infinity" if value > 0 else "-Infinity" if value < 0 else "NaN"
    return value

out = {}
for case in CASES:
    kwargs = {OPTIONS[key]: value for key, value in (case.get("options") or {}).items()}
    result = cagr_legs([(period, value) for period, value in case["points"]], **kwargs)
    out[case["id"]] = {
        "status": result["status"],
        "breakPeriod": result["breakPeriod"],
        "headline": result["headline"],
        "legs": [
            {
                "fromPeriod": leg["fromPeriod"],
                "toPeriod": leg["toPeriod"],
                "direction": leg["direction"],
                "points": leg["points"],
                "periods": leg["periods"],
                "cagr": leg["cagr"],
                "reason": leg["reason"],
                "gapPeriods": leg["gapPeriods"],
            }
            for leg in result["legs"]
        ],
        "candidates": [
            {
                "atPeriod": candidate["atPeriod"],
                "sseReduction": candidate["sseReduction"],
                "amplitudeRatio": finite(candidate["amplitudeRatio"]),
                "oppositeSigns": candidate["oppositeSigns"],
                "legPoints": candidate["legPoints"],
                "accepted": candidate["accepted"],
                "rejectedBy": candidate["rejectedBy"],
            }
            for candidate in result["candidates"]
        ],
        "duplicatePeriods": result["duplicatePeriods"],
    }
print(json.dumps(out, ensure_ascii=False))
`;

const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as { cases: FixtureCase[] };

function readPython(): Record<string, unknown> {
  const proc = spawnSync(PYTHON_BIN, ["-c", PY_SCRIPT, PYTHON_DIR, FIXTURE], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  if (proc.status !== 0) throw new Error(`python mirror failed (${proc.status}): ${proc.stderr}`);
  return JSON.parse(proc.stdout) as Record<string, unknown>;
}

function toTsSeries(series: CagrLegSeries): unknown {
  return {
    status: series.status,
    breakPeriod: series.breakPeriod,
    headline: series.headline,
    legs: series.legs.map((leg) => ({
      fromPeriod: leg.fromPeriod,
      toPeriod: leg.toPeriod,
      direction: leg.direction,
      points: leg.points,
      periods: leg.periods,
      cagr: leg.cagr,
      reason: leg.reason,
      gapPeriods: leg.gapPeriods,
    })),
    candidates: series.candidates.map((candidate) => ({
      atPeriod: candidate.atPeriod,
      sseReduction: candidate.sseReduction,
      amplitudeRatio: Number.isFinite(candidate.amplitudeRatio)
        ? candidate.amplitudeRatio
        : candidate.amplitudeRatio > 0
          ? "Infinity"
          : "NaN",
      oppositeSigns: candidate.oppositeSigns,
      legPoints: candidate.legPoints,
      accepted: candidate.accepted,
      rejectedBy: candidate.rejectedBy,
    })),
    duplicatePeriods: series.duplicatePeriods,
  };
}

test("T15 — the python mirror reproduces every fixture case exactly", () => {
  const python = readPython();
  expect(Object.keys(python).sort()).toEqual(fixture.cases.map((c) => c.id).sort());
  for (const testCase of fixture.cases) {
    const ts = toTsSeries(
      cagrLegs(
        testCase.points.map(([period, value]) => ({ period, value })),
        testCase.options,
      ),
    ) as Record<string, unknown>;
    const py = python[testCase.id] as Record<string, unknown>;
    expect(py.status).toBe(ts.status);
    expect(py.breakPeriod).toBe(ts.breakPeriod);
    expect(py.headline).toEqual(ts.headline);
    expect(py.duplicatePeriods).toEqual(ts.duplicatePeriods);
    const tsLegs = ts.legs as Array<Record<string, unknown>>;
    const pyLegs = py.legs as Array<Record<string, unknown>>;
    expect(pyLegs.length).toBe(tsLegs.length);
    for (const [index, leg] of pyLegs.entries()) {
      const other = tsLegs[index];
      expect(leg.fromPeriod).toBe(other.fromPeriod);
      expect(leg.toPeriod).toBe(other.toPeriod);
      expect(leg.direction).toBe(other.direction);
      expect(leg.points).toBe(other.points);
      expect(leg.periods).toBeCloseTo(other.periods as number, 12);
      expect(leg.reason).toBe(other.reason);
      expect(leg.gapPeriods).toEqual(other.gapPeriods);
      if (other.cagr === null) expect(leg.cagr).toBeNull();
      else expect(leg.cagr as number).toBeCloseTo(other.cagr as number, 12);
    }
    const tsCandidates = ts.candidates as Array<Record<string, unknown>>;
    const pyCandidates = py.candidates as Array<Record<string, unknown>>;
    expect(pyCandidates.length).toBe(tsCandidates.length);
    for (const [index, candidate] of pyCandidates.entries()) {
      const other = tsCandidates[index];
      expect(candidate.atPeriod).toBe(other.atPeriod);
      expect(candidate.accepted).toBe(other.accepted);
      expect(candidate.rejectedBy).toBe(other.rejectedBy);
      expect(candidate.oppositeSigns).toBe(other.oppositeSigns);
      expect(candidate.legPoints).toEqual(other.legPoints);
      expect(candidate.sseReduction as number).toBeCloseTo(other.sseReduction as number, 12);
      if (typeof other.amplitudeRatio === "number") {
        expect(candidate.amplitudeRatio as number).toBeCloseTo(other.amplitudeRatio as number, 12);
      } else {
        expect(candidate.amplitudeRatio).toBe(other.amplitudeRatio);
      }
    }
  }
});
