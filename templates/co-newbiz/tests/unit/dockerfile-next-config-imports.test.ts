import { describe, expect, test } from "bun:test";
import { hasAdrHistory } from "../helpers/scaffold-conditions.ts";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const WEB = join(ROOT, "app/web-next");
const ENTRY = join(WEB, "next.config.ts");
const IMPORT_RE = /(?:import|export)\s[^"'`;]*?from\s*["'](\.{1,2}\/[^"']+)["']|import\s*["'](\.{1,2}\/[^"']+)["']/g;

function resolveRelative(from: string, spec: string): string {
  const base = resolve(dirname(from), spec);
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, join(base, "index.ts")]) {
    if (existsSync(c) && !c.endsWith("/") && /\.\w+$/.test(c)) return c;
  }
  throw new Error(`Cannot resolve ${spec} from ${from}`);
}

function collect(file: string, seen = new Set<string>()): Set<string> {
  const src = readFileSync(file, "utf8");
  for (const m of src.matchAll(IMPORT_RE)) {
    const target = resolveRelative(file, (m[1] ?? m[2])!);
    if (!seen.has(target)) {
      seen.add(target);
      collect(target, seen);
    }
  }
  return seen;
}

function runtimeCopies(): string[] {
  const df = readFileSync(join(ROOT, "docker/Dockerfile"), "utf8");
  const stage = df.split(/^FROM .* AS runtime$/m)[1] ?? "";
  expect(stage.length).toBeGreaterThan(0);
  const dests: string[] = [];
  for (const line of stage.split("\n")) {
    const m = line.match(/^COPY\s+--from=build\s+(\S+)\s+(\S+)\s*$/);
    if (m) dests.push(resolve("/repo", m[2]!));
  }
  return dests;
}

describe("Dockerfile runtime stage covers next.config.ts local imports", () => {
  test("next.config.ts itself is copied", () => {
    expect(runtimeCopies()).toContain(resolve("/repo", relative(ROOT, ENTRY)));
  });

  test("every relative import (transitive) has a runtime COPY", () => {
    const dests = runtimeCopies();
    const missing: string[] = [];
    for (const file of collect(ENTRY)) {
      const inRepo = resolve("/repo", relative(ROOT, file));
      const covered = dests.some((d) => inRepo === d || inRepo.startsWith(`${d}/`));
      if (!covered) missing.push(relative(ROOT, file));
    }
    expect(missing).toEqual([]);
  });
});

// ── Docker-exec scheduler import surface (ADR-0189) ──────────────────────────
// The prod tick runs INSIDE the container (docker exec scripts/co-newbiz/
// schedule-tick.ts) and spawns run-job.ts / job-worker.ts as its children;
// schedule-tick and run-job statically import the full handler registry
// (scripts/co-newbiz/jobs/index.ts), so every relative import those files
// reach must have a runtime COPY or the tick dies at import.
// 2026-11-29 incident: prod ticks crashed every minute since ~Nov 20 on the
// missing app/web-next/lib/schedule/cron.ts — the ADR-0189 scheduler feature
// added the import edge without extending the runtime COPY list.

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walkTsFiles(p));
    else if (e.name.endsWith(".ts")) out.push(p);
  }
  return out;
}

const JOBS_DIR = join(ROOT, "scripts/co-newbiz/jobs");
const SCHEDULER_ENTRIES = [
  join(ROOT, "scripts/co-newbiz/schedule-tick.ts"),
  join(ROOT, "scripts/co-newbiz/scheduler-core.ts"),
  join(ROOT, "scripts/co-newbiz/run-job.ts"),
  join(ROOT, "scripts/co-newbiz/schedule-seed.ts"),
  join(ROOT, "scripts/co-newbiz/job-worker.ts"),
  ...walkTsFiles(JOBS_DIR),
];

describe("Dockerfile runtime stage covers the docker-exec scheduler import surface", () => {
  test("every relative import (transitive) from the scheduler entrypoints has a runtime COPY", () => {
    const dests = runtimeCopies();
    const seen = new Set<string>();
    for (const entry of SCHEDULER_ENTRIES) collect(entry, seen);
    const missing: string[] = [];
    for (const file of seen) {
      const inRepo = resolve("/repo", relative(ROOT, file));
      const covered = dests.some((d) => inRepo === d || inRepo.startsWith(`${d}/`));
      if (!covered) missing.push(relative(ROOT, file));
    }
    expect(missing).toEqual([]);
  });
});

// ── .dockerignore family pattern coverage (T-20261201-028) ───────────────────
// Docker/BuildKit evaluates .dockerignore top-to-bottom; the last matching rule
// wins (`!` negates). Pinning pattern evaluation ensures SQLite/WAL/SHM/backup
// variants and non-runtime docs never leak into the build context while keeping
// legitimate db/ sources and the minimal runtime docs subset included.

function dockerignoreGlobToRegex(pattern: string): RegExp {
  const clean = pattern.replace(/^\//, "").replace(/\/+$/, "");
  let re = "^";
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charAt(i);
    if (ch === "*" && clean[i + 1] === "*") {
      if (clean[i + 2] === "/") {
        re += "(?:.*/)?";
        i += 2;
      } else {
        re += ".*";
        i += 1;
      }
    } else if (ch === "*") {
      re += "[^/]*";
    } else if (ch === "?") {
      re += "[^/]";
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      re += `\\${ch}`;
    } else {
      re += ch;
    }
  }
  re += "(?:/.*)?$";
  return new RegExp(re);
}

function isIncludedByDockerignore(relPath: string, lines: string[]): boolean {
  let ignored = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const negated = line.startsWith("!");
    const pat = negated ? line.slice(1).trim() : line;
    if (!pat) continue;
    if (dockerignoreGlobToRegex(pat).test(relPath)) {
      ignored = !negated;
    }
  }
  return !ignored;
}

function dockerignoreLines(): string[] {
  return readFileSync(join(ROOT, ".dockerignore"), "utf8").split(/\r?\n/);
}

describe(".dockerignore database and docs family patterns", () => {
  test("declares required db family deny patterns after !db/**", () => {
    const rules = dockerignoreLines()
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith("#"));
    const dbIncludeIdx = rules.indexOf("!db/**");
    expect(dbIncludeIdx).toBeGreaterThan(0);
    for (const required of ["db/*.db*", "db/*.sqlite*", "db/data/**", "db/backups/**", "db/dev.db"]) {
      const idx = rules.indexOf(required);
      expect(idx).toBeGreaterThan(dbIncludeIdx);
    }
  });

  test("denies all SQLite, WAL, SHM, backup, and db/data variants", () => {
    const lines = dockerignoreLines();
    const denied = [
      "db/data/co-newbiz.sqlite.bak-0088",
      "db/data/co-newbiz.sqlite",
      "db/data/co-newbiz.sqlite-wal",
      "db/data/co-newbiz.sqlite-shm",
      "db/dev.db",
      "db/dev.db-wal",
      "db/dev.db-shm",
      "db/dev.db.bak",
      "db/scratch.sqlite",
      "db/scratch.sqlite-wal",
      "db/scratch.sqlite-shm",
      "db/scratch.sqlite.bak-0088",
      "db/backups/co-newbiz.sqlite.2026-11-20T11-54-04-684Z.bak",
      "db/archive/2026-11.db",
      "db/data/base-rates/private.json",
    ];
    for (const p of denied) {
      expect(isIncludedByDockerignore(p, lines)).toBe(false);
    }
  });

  test("keeps legitimate db sources, migrations, prisma schema, and runtime docs included", () => {
    const lines = dockerignoreLines();
    const included = [
      "db/client.ts",
      "db/data/base-rates/2026-10-28-initial-public.json",
      "db/migrate.ts",
      "db/migrations/0001_master_data.sql",
      "db/lib/repo-root.ts",
      "db/repositories/certification.repository.ts",
      "app/web-next/prisma/schema.prisma",
      "docs/governance/governance-registry.generated.json",
      "docs/wiki/ko/images/admin-adr.png",
      "docs/wiki/en/images/admin-adr.png",
      "docs/wiki/ja/images/admin-adr.png",
    ];
    // A scaffolded project carries no ADR history; the rule must still include the path.
    const adr = "docs/adr/0001-adopt-sqlite-as-the-database-engine.md";
    expect(isIncludedByDockerignore(adr, lines)).toBe(true);
    if (hasAdrHistory()) expect(existsSync(join(ROOT, adr))).toBe(true);
    for (const p of included) {
      expect(existsSync(join(ROOT, p))).toBe(true);
      expect(isIncludedByDockerignore(p, lines)).toBe(true);
    }
  });

  test("denies non-runtime docs trees in build context", () => {
    const lines = dockerignoreLines();
    const deniedDocs = [
      "docs/reports/2026-10-28-prj-dse4pw-wacc-draft.md",
      "docs/runbooks/deployment.md",
      "docs/evidence/ledger.md",
      "docs/media/capture.png",
      "docs/designs/2026-09-21-docker-prod-cicd-design.md",
    ];
    for (const p of deniedDocs) {
      expect(isIncludedByDockerignore(p, lines)).toBe(false);
    }
  });
});

// ── Selective docs/ COPY pinning (T-20261201-028) ────────────────────────────
// The app reads only three docs/ paths at build/runtime:
//   - docs/adr (GET /api/admin/adr)
//   - docs/governance/governance-registry.generated.json (POST /api/admin/governance/sync)
//   - docs/wiki/<locale>/images (GET /api/wiki/images/[file], ko/en/ja)
// Copying docs/ wholesale shipped ~62MB of designs, evidence, media, runbooks,
// and client drafts into the production image.

function buildCopies(): string[] {
  const df = readFileSync(join(ROOT, "docker/Dockerfile"), "utf8");
  const buildStage = (df.split(/^FROM .* AS build$/m)[1] ?? "").split(/^FROM /m)[0] ?? "";
  expect(buildStage.length).toBeGreaterThan(0);
  const dests: string[] = [];
  for (const line of buildStage.split("\n")) {
    const m = line.match(/^COPY\s+(?!--from=)(\S+)\s+(\S+)\s*$/);
    if (m?.[2]) dests.push(resolve("/repo", m[2]));
  }
  return dests;
}

const REQUIRED_DOCS_PATHS = [
  "/repo/docs/adr",
  "/repo/docs/governance/governance-registry.generated.json",
  "/repo/docs/wiki/ko/images",
  "/repo/docs/wiki/en/images",
  "/repo/docs/wiki/ja/images",
];

describe("Dockerfile copies only the selective runtime/build docs subset", () => {
  test("wholesale docs COPY is absent from both build and runtime stages", () => {
    expect(buildCopies()).not.toContain("/repo/docs");
    expect(runtimeCopies()).not.toContain("/repo/docs");
  });

  test("every runtime/build-needed docs path is explicitly copied in both stages", () => {
    const build = buildCopies();
    const runtime = runtimeCopies();
    for (const p of REQUIRED_DOCS_PATHS) {
      expect(build).toContain(p);
      expect(runtime).toContain(p);
    }
  });

  test("sensitive and non-runtime docs subtrees are not covered by any runtime COPY", () => {
    const runtime = runtimeCopies();
    for (const forbidden of [
      "/repo/docs/reports/2026-10-28-prj-dse4pw-wacc-draft.md",
      "/repo/docs/runbooks/deployment.md",
      "/repo/docs/evidence/ledger.md",
      "/repo/docs/media/sample.png",
      "/repo/docs/designs/2026-09-21-docker-prod-cicd-design.md",
    ]) {
      const covered = runtime.some((d) => forbidden === d || forbidden.startsWith(`${d}/`));
      expect(covered).toBe(false);
    }
  });
});
