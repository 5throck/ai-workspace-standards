#!/usr/bin/env bun
// @version 1.3.1
// v1.3.1 (2026-12-26): install names the pin for a downloaded file or package instead of "<unknown>".
// v1.3.0 (2026-12-24): check-updates reports newer stable image tags; install --id <id> --accept-digest;
//          new subcommand test --id <id>.
// v1.2.0 (2026-12-06, image type — spec docs/designs/2026-12-06-external-deps-image-type-design.md, DEC-20261206-02): list/install/verify/check-updates handle type:"image" entries (image + pin + optional digest; no clone fields).
// v1.1.0 (2026-11-29, T-20261129-001 — design
//          docs/designs/2026-11-28-external-llm-config-design.md D6): verify
//          surfaces check V11 (external-config presence gate) via the lib's
//          verifyProjectExternalDeps — required-mode config must exist, parse
//          as KEY=VALUE (loadEnv semantics) and declare every `requires` name
//          with a non-empty value; values are NEVER read, compared, logged,
//          or emitted (value-blind by construction). V11 is offline and
//          file-based, so it runs in BOTH verify legs (--manifest-only
//          included). optional-degrade → INFO-class rows only. No subcommand,
//          flag or exit-code change — rows flow through the existing
//          findings printer.
/**
 * external-deps.ts — project-side CLI for the external-dependency standard
 * (design docs/designs/2026-11-07-external-deps-standard-design.md §5.3;
 * decision DEC-20261107-02). A thin wrapper over scripts/lib/external-deps.ts
 * — no git logic of its own. Byte-identical at L0 and templates/common, so
 * every delivered project can list, install, and verify its own clones
 * without the workspace root.
 *
 * Usage:
 *   bun scripts/external-deps.ts list          [--json] [--project <dir>]
 *   bun scripts/external-deps.ts install       [--id <id>] [--accept-digest] [--project <dir>]
 *   bun scripts/external-deps.ts verify        [--manifest-only] [--json] [--project <dir>]
 *   bun scripts/external-deps.ts check-updates [--json] [--project <dir>]
 *   bun scripts/external-deps.ts test          --id <id> [--project <dir>]
 *
 * Subcommands:
 *   list           print id, pin, commit, license, usage, adapter, install state. Offline.
 *   install        clone (or fetch + checkout) each entry at its pin, write the
 *                  resolved commit back, ensure .gitignore coverage (install_dirs
 *                  AND declared external-config paths). Idempotent.
 *                  NEVER moves a pin (only the upgrade pass does, after the
 *                  compatibility test). An image with a recorded digest is pulled by that
 *                  digest and stops when the tag moved; `--accept-digest` (needs --id)
 *                  records the tag's current digest. The pre-install gate (license policy +
 *                  external/<id> convention, R3) refuses a gated entry. Network.
 *   verify         checks V1-V11 (standard §5.3; V10 market_scope and V11
 *                  external-config presence, T-20261121-001 / T-20261129-001);
 *                  `--manifest-only` runs the offline checks only (V1-V5 + V3a
 *                  + V10 + V11 — the commit-time and CI legs). Exit 1 on any
 *                  FAIL.
 *   check-updates  git ls-remote per git entry, registry tag list per image entry;
 *                  REPORTS newer release tags, never writes the manifest. Network.
 *                  Exit 0 (1 only when the manifest itself is invalid).
 *   test           runs the entry's declared compatibility_test from the project
 *                  folder and returns its exit code; 1 when none is declared.
 *
 * Exit codes: 0 ok · 1 failure (see subcommand) · 2 usage error.
 *
 * Test hook: EXTERNAL_DEPS_ALLOW_LOCAL_REPOS=1 accepts file:// and local-path
 * repos (unit tests use tiny local fixture repos — design machinery §4). It
 * only widens WHERE a clone may come from; the license gate and every other
 * check still apply.
 *
 * Windows: the library shells out to git (argv arrays, no shell) — git must be
 * on PATH.
 */

import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import {
  parseExternalDepsManifest,
  fetchProjectExternalDeps,
  verifyProjectExternalDeps,
  checkUpstreamTags,
  checkImageUpdates,
  isImageDep,
  runCompatibilityTest,
  type ExternalDepsManifest,
  formatInstalledRef,
} from "./lib/external-deps.ts";

const SUBCOMMANDS = ["list", "install", "verify", "check-updates", "test"] as const;
type Subcommand = (typeof SUBCOMMANDS)[number];

interface CliOptions {
  sub: Subcommand;
  json: boolean;
  manifestOnly: boolean;
  id: string | null;
  acceptDigest: boolean;
  projectDir: string;
}

function usage(msg?: string): never {
  if (msg) console.error(`external-deps: ${msg}`);
  console.error(
    "Usage: bun scripts/external-deps.ts <list|install|verify|check-updates|test> [--json] [--manifest-only] [--id <id>] [--accept-digest] [--project <dir>]",
  );
  process.exit(2);
}

export function parseArgs(argv: string[]): CliOptions {
  const sub = argv[0];
  if (!sub || !(SUBCOMMANDS as readonly string[]).includes(sub))
    usage(sub ? `unknown subcommand '${sub}'` : "missing subcommand");
  const opts: CliOptions = {
    sub: sub as Subcommand,
    json: false,
    manifestOnly: false,
    id: null,
    acceptDigest: false,
    projectDir: process.cwd(),
  };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--manifest-only") opts.manifestOnly = true;
    else if (a === "--accept-digest") opts.acceptDigest = true;
    else if (a === "--id") {
      opts.id = argv[++i] ?? usage("--id needs a value");
    } else if (a === "--project") {
      opts.projectDir = resolve(argv[++i] ?? usage("--project needs a value"));
    } else usage(`unknown flag '${a}'`);
  }
  if (opts.manifestOnly && opts.sub !== "verify") usage("--manifest-only applies to verify only");
  if (opts.id && opts.sub !== "install" && opts.sub !== "test") usage("--id applies to install and test only");
  if (opts.sub === "test" && !opts.id) usage("test needs --id <id>");
  if (opts.acceptDigest && (opts.sub !== "install" || !opts.id)) usage("--accept-digest needs install --id <id>");
  return opts;
}

const allowLocalRepos = process.env.EXTERNAL_DEPS_ALLOW_LOCAL_REPOS === "1";

function loadManifest(projectDir: string): { manifest: ExternalDepsManifest | null; present: boolean; error?: string } {
  const p = join(projectDir, "external-deps.json");
  if (!existsSync(p)) return { manifest: null, present: false };
  try {
    return {
      manifest: parseExternalDepsManifest(readFileSync(p, "utf8"), "external-deps.json", { allowLocalRepos }),
      present: true,
    };
  } catch (err) {
    return { manifest: null, present: true, error: (err as Error).message };
  }
}

/** Local-only image presence probe (no network): `docker image inspect`. */
function imagePresent(ref: string): boolean {
  const r = spawnSync("docker", ["image", "inspect", ref], { stdio: "ignore" });
  return r.status === 0 && !r.error;
}

function cmdList(o: CliOptions): number {
  const { manifest, present, error } = loadManifest(o.projectDir);
  if (error) {
    console.error(`❌ ${error}`);
    return 1;
  }
  const rows = (manifest?.dependencies ?? []).map((d) => {
    const image = d.type === "image";
    return {
      id: d.id,
      type: image ? "image" : "git",
      pin: d.pin,
      image: image ? d.image : null,
      digest: image ? (d.digest ?? null) : null,
      commit: image ? null : (d.commit ?? null),
      license: d.license ?? null,
      usage: d.usage ?? null,
      adapter: d.adapter ?? null,
      install_dir: image ? null : d.install_dir,
      installed: image
        ? imagePresent(d.digest ? `${d.image}@${d.digest}` : `${d.image}:${d.pin}`)
        : existsSync(join(o.projectDir, d.install_dir!, ".git")),
    };
  });
  if (o.json) {
    console.log(
      JSON.stringify(
        { manifestPresent: present, schemaVersion: manifest?.schema_version ?? null, dependencies: rows },
        null,
        2,
      ),
    );
    return 0;
  }
  if (!present) {
    console.log("No external-deps.json — no external dependencies declared.");
    return 0;
  }
  if (rows.length === 0) {
    console.log(`external-deps.json (schema v${manifest!.schema_version}): no dependencies declared.`);
    return 0;
  }
  for (const r of rows) {
    console.log(
      `${r.id}  type=${r.type}  ${r.type === "image" ? `image=${r.image}  digest=${r.digest?.slice(0, 19) ?? "-"}` : `commit=${r.commit?.slice(0, 12) ?? "-"}`}  pin=${r.pin}  license=${r.license ?? "UNDECLARED"}  usage=${r.usage ?? "-"}  adapter=${r.adapter ?? "-"}  ${r.installed ? "installed" : "NOT installed"} (${r.install_dir ?? r.image})`,
    );
  }
  return 0;
}

function cmdInstall(o: CliOptions): number {
  const { manifest, present, error } = loadManifest(o.projectDir);
  if (error) {
    console.error(`❌ ${error}`);
    return 1;
  }
  if (!present) {
    console.log("No external-deps.json — nothing to install.");
    return 0;
  }
  if (o.id && !manifest!.dependencies.some((d) => d.id === o.id)) {
    console.error(`❌ no dependency with id '${o.id}' in external-deps.json`);
    return 1;
  }
  const r = fetchProjectExternalDeps(o.projectDir, {
    allowLocalRepos,
    onlyIds: o.id ? [o.id] : undefined,
    acceptDigest: o.acceptDigest,
  });
  let failed = 0;
  for (const dep of r.results) {
    if (dep.ok)
      console.log(`✅ ${dep.id}: ${dep.status} at ${dep.digest ? dep.digest.slice(0, 19) : formatInstalledRef(dep)}`);
    else {
      failed++;
      console.error(`❌ ${dep.id}: ${dep.status} — ${dep.error}`);
    }
  }
  for (const d of r.gitignoreAppended) console.log(`   .gitignore: appended ${d}/`);
  if (r.results.length === 0) console.log("No dependencies declared — nothing to install.");
  return failed > 0 ? 1 : 0;
}

function cmdVerify(o: CliOptions): number {
  const { findings, manifestPresent } = verifyProjectExternalDeps(o.projectDir, {
    manifestOnly: o.manifestOnly,
    allowLocalRepos,
  });
  const fails = findings.filter((f) => f.severity === "fail");
  const warns = findings.filter((f) => f.severity === "warn");
  if (o.json) {
    console.log(
      JSON.stringify({ manifestPresent, manifestOnly: o.manifestOnly, ok: fails.length === 0, findings }, null, 2),
    );
    return fails.length > 0 ? 1 : 0;
  }
  for (const f of findings) {
    const tag = f.severity === "fail" ? "[FAIL]" : f.severity === "warn" ? "[WARN]" : "[PASS]";
    console.log(`${tag} ${f.check} ${f.message}`);
  }
  console.log(
    `external-deps verify${o.manifestOnly ? " --manifest-only" : ""}: ${fails.length} fail, ${warns.length} warn`,
  );
  return fails.length > 0 ? 1 : 0;
}

async function cmdCheckUpdates(o: CliOptions, deps: RunDeps): Promise<number> {
  const { manifest, present, error } = loadManifest(o.projectDir);
  if (error) {
    console.error(`❌ ${error}`);
    return 1;
  }
  const rows = [];
  for (const d of manifest?.dependencies ?? []) {
    const u = isImageDep(d) ? await checkImageUpdates(d, deps.fetchImpl) : checkUpstreamTags(d);
    rows.push({ id: d.id, pin: d.pin, ok: u.ok, newer: u.newer ?? null, error: u.error ?? null });
  }
  if (o.json) {
    console.log(JSON.stringify({ manifestPresent: present, updates: rows }, null, 2));
    return 0;
  }
  if (rows.length === 0) {
    console.log("No dependencies declared — nothing to check.");
    return 0;
  }
  for (const r of rows) {
    if (r.error === "no version comparison for this tag") console.log(`[WARN] ${r.id}: ${r.error}`);
    else if (!r.ok) console.log(`[WARN] ${r.id}: upstream check failed — ${r.error}`);
    else if (r.newer)
      console.log(
        `[UPDATE] ${r.id}: ${r.pin} → ${r.newer} available (pin moves only via the upgrade pass after compatibility_test)`,
      );
    else console.log(`[OK] ${r.id}: ${r.pin} is current`);
  }
  return 0;
}

/** Runs the entry's declared compatibility_test from the project folder. */
function cmdTest(o: CliOptions): number {
  const { manifest, error } = loadManifest(o.projectDir);
  if (error) {
    console.error(`❌ ${error}`);
    return 1;
  }
  const dep = manifest?.dependencies.find((d) => d.id === o.id);
  if (!dep) {
    console.error(`❌ no dependency with id '${o.id}' in external-deps.json`);
    return 1;
  }
  const r = runCompatibilityTest(dep, o.projectDir, { inheritOutput: true });
  if (!r.ok) console.error(`❌ ${dep.id}: compatibility test failed — ${r.error}`);
  return r.ok ? 0 : (r.status ?? 1);
}

export interface RunDeps {
  /** Test hook: stands in for the image registry. */
  fetchImpl?: typeof fetch;
}

export async function run(argv: string[], deps: RunDeps = {}): Promise<number> {
  const o = parseArgs(argv);
  switch (o.sub) {
    case "list":
      return cmdList(o);
    case "install":
      return cmdInstall(o);
    case "verify":
      return cmdVerify(o);
    case "check-updates":
      return cmdCheckUpdates(o, deps);
    case "test":
      return cmdTest(o);
  }
}

if (import.meta.main) {
  process.exit(await run(process.argv.slice(2)));
}
