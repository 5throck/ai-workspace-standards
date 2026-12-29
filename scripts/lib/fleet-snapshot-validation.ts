// @version 1.0.0
/** Strict validation for newly generated and independently verified fleet snapshots. */
export function validSnapshotDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
const obj = (v: unknown): v is Record<string, any> => v !== null && typeof v === "object" && !Array.isArray(v);
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const records = (v: unknown, f: (x: any) => boolean): boolean => obj(v) && Object.values(v).every(f);

export function validateFleetSnapshot(v: unknown, date: string, requireProject = false): string | null {
  if (!validSnapshotDate(date) || !obj(v) || v.date !== date) return "invalid snapshot date";
  if (!obj(v.projects) || (requireProject && !Object.keys(v.projects).length)) return "invalid projects";
  for (const p of Object.values(v.projects)) {
    if (!obj(p) || !count(p.nodes) || !count(p.edges) || !count(p.skills) || p.skills > p.nodes)
      return "invalid project counts";
    if (p.agentGraph !== undefined) {
      const g = p.agentGraph;
      if (
        !obj(g) ||
        !Array.isArray(g.n) ||
        !g.n.every(
          (n: unknown) =>
            Array.isArray(n) &&
            n.length === 2 &&
            typeof n[0] === "string" &&
            (n[1] === null || typeof n[1] === "string"),
        ) ||
        !strings(g.t) ||
        !Array.isArray(g.e) ||
        !g.e.every(
          (e: unknown) =>
            Array.isArray(e) &&
            e.length === 3 &&
            e.every(count) &&
            e[0] < g.n.length &&
            e[1] < g.n.length &&
            e[2] < g.t.length,
        )
      )
        return "invalid agentGraph";
    }
  }
  if (
    !records(v.fleetPresence, count) ||
    !records(v.missingFromProjects, strings) ||
    !records(v.jaccard, (x) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1)
  )
    return "invalid fleet metrics";
  if (
    v.transient !== undefined &&
    (!Array.isArray(v.transient) ||
      !v.transient.every(
        (x: unknown) =>
          obj(x) &&
          typeof x.id === "string" &&
          typeof x.branch === "string" &&
          (x.head === null || typeof x.head === "string") &&
          typeof x.reason === "string",
      ))
  )
    return "invalid transient";
  if (v.convergence !== undefined) {
    const c = v.convergence;
    if (
      !obj(c) ||
      !count(c.threshold) ||
      !strings(c.converged) ||
      !strings(c.hashUnknown) ||
      !Array.isArray(c.convergenceWithDivergence) ||
      !c.convergenceWithDivergence.every(
        (x: unknown) =>
          obj(x) &&
          typeof x.capability === "string" &&
          records(x.hashes, strings) &&
          (x.intentCovered === undefined || strings(x.intentCovered)),
      ) ||
      !Array.isArray(c.convergedIntent) ||
      !c.convergedIntent.every((x: unknown) => obj(x) && typeof x.capability === "string" && strings(x.covered))
    )
      return "invalid convergence";
  }
  if (
    v.fanIn2 !== undefined &&
    (!obj(v.fanIn2) ||
      !count(v.fanIn2.threshold) ||
      !Array.isArray(v.fanIn2.capabilities) ||
      !v.fanIn2.capabilities.every(
        (x: unknown) => obj(x) && typeof x.capability === "string" && count(x.fanIn) && strings(x.projects),
      ))
  )
    return "invalid fanIn2";
  if (v.rootOrphans !== undefined) {
    const o = v.rootOrphans;
    const rows = (x: unknown) =>
      Array.isArray(x) &&
      x.every(
        (y) =>
          obj(y) &&
          typeof y.id === "string" &&
          typeof y.registry === "boolean" &&
          strings(y.mirrors) &&
          count(y.docRefs),
      );
    if (!obj(o) || !rows(o.isolatedSkills) || !rows(o.isolatedAgents) || !strings(o.carriedByScoped))
      return "invalid rootOrphans";
  }
  return null;
}
