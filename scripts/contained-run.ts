#!/usr/bin/env bun
// @version 1.3.2
// v1.3.2 (2026-12-18, T-20261218-007): Windows/POSIX correctness — await the
//   scratch .gitconfig write; resolve node via Bun.which() and runtime dirs via
//   path.dirname(); join PATH with path.delimiter and platform-appropriate system
//   dirs; Windows timeout kills the process tree with taskkill /T /F (POSIX keeps
//   process-group SIGKILL). Exported containedPath() is unit-pinned.
// contained-run.ts — run project code without the runner's authority (meeting 2026-11-20, issue C)
//
// v1.3.1 (2026-12-01, T-20261201-007 — design docs/designs/2026-12-01-toolchain-upgrade-and-browser-consolidation-design.md):
//   default PLAYWRIGHT_BROWSERS_PATH gains the Windows case (%LOCALAPPDATA%\ms-playwright,
//   falling back to ~\AppData\Local\ms-playwright) alongside darwin and linux per ADR-0108
//   Decisions 1+4. Extracted pure helper defaultPlaywrightBrowsersPath() (import-safe; CLI
//   execution guarded behind import.meta.main) so all three platforms are unit-pinned.
//
// v1.3.0 (2026-11-30, design docs/designs/2026-11-30-fleet-browser-consolidation-design.md):
//   when the caller does not set PLAYWRIGHT_BROWSERS_PATH, the contained env now
//   defaults it to the canonical machine-global browser store (~/Library/Caches/
//   ms-playwright on darwin, ~/.cache/ms-playwright on linux) instead of leaving
//   it unset. Contained suites still redirect HOME to a scratch dir, so an unset
//   variable sends Playwright's homedir-derived cache lookup under the scratch
//   home and browser-gated suites fail; the default points them at the one
//   canonical chromium build (design §4.2). A caller-set value still wins — the
//   v1.2.0 pass-through semantics are unchanged. The variable remains a
//   filesystem path, not a credential; the DENIED list below is unchanged.
//
// v1.2.0 (2026-11-28, U-20261128-001 — protected-machinery defect fix; design
//   basis: the ticket's containment forensics from the co-deck VR real-run):
//   browser-gated suites (Playwright) could not run for real under containment:
//   (1) HOME is redirected to a scratch dir and Playwright derives its browser
//   cache from os.homedir(), so chromium.launch() looked under the scratch home
//   and failed — PLAYWRIGHT_BROWSERS_PATH is now forwarded when the caller sets
//   it (pass-through like BUN_INSTALL_CACHE_DIR; it is a cache-location path,
//   not a credential). (2) PATH assumed node sits next to the running runtime;
//   on hosts where bun is ~/.bun/bin and node is ~/.local/bin the suites'
//   spawnSync('node', ...) probe failed ENOENT. The node directory is now
//   resolved from the inherited PATH at startup (`command -v node`) and added
//   alongside the runtime dir. Every denial-list entry, the group-kill deadline,
//   the porcelain tree-mutation gate and all other refusals are unchanged.
//
// v1.1.0 (2026-11-25, PM finding 2 — design
//   docs/designs/2026-11-25-upgrade-runner-machinery-batch-design.md §4.9):
//   dependency location for a scripts-scoped manifest. `manifestDir` is the
//   project root when <project>/package.json exists; otherwise <project>/scripts
//   when <project>/scripts/package.json exists (design 2026-11-24-co-safety
//   scripts manifest). The node_modules check and the lifecycle-script refusal
//   both read from `manifestDir`, so a lifecycle script in scripts/package.json
//   is now refused (exit 3) instead of going unchecked. No install, every other
//   refusal and the dirty-tree assertion are unchanged.
//
// v1.0.0 (2026-11-20, meeting-2026-11-20-batch-runner-hardening): the v3 prompt made
//   STEP E/I run each project's own `bun scripts/audit.ts` and test suite directly in
//   the runner session — inheriting GH_TOKEN/GITHUB_TOKEN, reach to ../.. and
//   .pipeline-state, and the out-of-repo automation store. The security-expert called
//   this critical ("project-controlled code with runner authority"); the
//   automation-engineer supplied the implementable shape (env allowlist not bare
//   `env -i`, detached process-group kill for the deadline, node_modules required and
//   never installed, pre/post dirty-tree assertion instead of a hardlink mirror in v1).
//
// Containment provided here (v1):
//   · environment allowlist — only PATH/HOME(scratch)/TMPDIR/LANG/BUN_INSTALL_CACHE_DIR/PLAYWRIGHT_BROWSERS_PATH(v1.2.0 forward; v1.3.0 canonical default)/GIT_CONFIG_GLOBAL
//   · credential deny — no GITHUB_TOKEN/GH_TOKEN/ANTHROPIC*/ZAI*/AWS*/NPM_TOKEN/SSH_AUTH_SOCK
//   · lifecycle-script refusal — package.json with preinstall/postinstall/prepare is
//     fail-closed (they execute arbitrary code before any test could be reviewed)
//   · per-project wall timeout, enforced by killing the process GROUP
//   · pre/post `git status --porcelain` assertion — a review must not mutate the tree
//
// Residual risk (recorded, not closed — see meeting transcript PRESERVED DISSENT):
//   unrestricted filesystem reads, arbitrary egress, and a project-authored
//   `scripts/audit.ts` still decides its own verdict.
//
// Usage:
//   bun scripts/contained-run.ts --project Projects/<p> -- bun scripts/audit.ts
//   bun scripts/contained-run.ts --project Projects/<p> --timeout 600 -- bun run test
//
// Exit codes: 0 command passed · 1 command failed · 2 usage · 3 refused (lifecycle
//   script or node_modules missing) · 4 tree mutated or its status unavailable · 124 timeout
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, posix as posixPath, resolve, win32 as win32Path } from "node:path";

/**
 * Playwright's canonical machine-global default browser store per platform
 * (ADR-0108 Decisions 1 + 4; v1.3.1 adds win32 %LOCALAPPDATA%\ms-playwright).
 * Exported as a pure helper so darwin/linux/win32 arms are unit-testable on any OS.
 */
export function defaultPlaywrightBrowsersPath(
  platform: string = process.platform,
  home: string = homedir(),
  localAppData: string | null | undefined = process.env.LOCALAPPDATA,
): string {
  if (platform === "darwin") return posixPath.join(home, "Library", "Caches", "ms-playwright");
  if (platform === "win32") {
    const base =
      localAppData && localAppData.trim().length > 0 ? localAppData : win32Path.join(home, "AppData", "Local");
    return win32Path.join(base, "ms-playwright");
  }
  return posixPath.join(home, ".cache", "ms-playwright");
}

/** Join deduplicated non-empty PATH entries with the platform delimiter (pure/testable). */
export function containedPath(parts: Array<string | null | undefined>, sep: string = delimiter): string {
  return [...new Set(parts.filter((p): p is string => typeof p === "string" && p.length > 0))].join(sep);
}

/** Resolve node's directory without a shell; Bun.which searches the inherited PATH. */
export function resolveNodeDir(): string | undefined {
  try {
    const bin = Bun.which("node");
    return bin ? dirname(bin) : undefined;
  } catch {
    return undefined;
  }
}

/** Kill the child tree: POSIX process group on POSIX, `taskkill /T /F` on Windows. */
function killProcessTree(pid: number): void {
  try {
    if (process.platform === "win32") {
      const r = spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
      if (r.status !== 0) process.kill(pid, "SIGKILL");
    } else {
      process.kill(-pid, "SIGKILL");
    }
  } catch {
    /* already gone */
  }
}

function die(msg: string, code = 2): never {
  console.error(`✗ contained-run: ${msg}`);
  process.exit(code);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (k: string): string | undefined => {
    const i = argv.indexOf(`--${k}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };

  const projectArg = flag("project");
  if (!projectArg) die("requires --project <dir>");
  const projectDir = resolve(projectArg);
  if (!existsSync(projectDir)) die(`project not found: ${projectDir}`);

  const sep = argv.indexOf("--");
  if (sep < 0 || sep === argv.length - 1) die("requires '-- <command...>'");
  const command = argv.slice(sep + 1);
  const timeoutSec = Number(flag("timeout") ?? "900");
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) die("bad --timeout");

  // ── Dependency location (v1.1.0): the root manifest wins; a scripts-scoped
  // manifest is accepted only when the project has no root package.json ─────────
  const rootManifestDir = join(projectDir, "package.json");
  const scriptsManifestDir = join(projectDir, "scripts", "package.json");
  const manifestDir: string | null = existsSync(rootManifestDir)
    ? projectDir
    : existsSync(scriptsManifestDir)
      ? join(projectDir, "scripts")
      : null;

  // ── Refuse lifecycle scripts: they run before any reviewable artifact ──────────
  const pkgPath = manifestDir === null ? "" : join(manifestDir, "package.json");
  if (manifestDir !== null) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
        scripts?: Record<string, string>;
        trustedDependencies?: string[];
      };
      const lifecycle = ["preinstall", "install", "postinstall", "prepare"].filter((k) => pkg.scripts?.[k]);
      if (lifecycle.length > 0) {
        die(
          `refused — ${pkgPath} declares lifecycle script(s) ${lifecycle.join(", ")}; ` +
            `these execute arbitrary code before anything can be reviewed. Adjudicate before running project code.`,
          3,
        );
      }
      if (Array.isArray(pkg.trustedDependencies) && pkg.trustedDependencies.length > 0) {
        console.warn(
          `⚠ package.json declares trustedDependencies (${pkg.trustedDependencies.length}) — not installed by this tool`,
        );
      }
    } catch (e) {
      die(`${pkgPath} unparsable (${(e as Error).message})`, 3);
    }
  }

  // ── Require node_modules; NEVER install (absence = SKIPPED, not FAIL) ─────────
  if (manifestDir === null || !existsSync(join(manifestDir, "node_modules"))) {
    die(
      `node_modules absent in ${manifestDir ?? `${projectDir} (no package.json at the project root or under scripts/)`} — this tool never installs. The caller must SKIP ` +
        `(not FAIL) the project's suite for tonight and record the skip in the run manifest.`,
      3,
    );
  }

  // ── Environment allowlist (not bare env -i: bun needs PATH and HOME) ─────────
  const scratchHome = mkdtempSync(join(tmpdir(), "contained-home-"));
  const gitConfig = join(scratchHome, ".gitconfig");
  await Bun.write(gitConfig, "[user]\n\tname = contained-run\n\temail = contained-run@localhost\n");
  // PATH: the standard system dirs plus ONLY the directory of the running runtime
  // and the directory of `node` resolved from the inherited PATH (v1.2.0,
  // U-20261128-001 — never assume node sits next to the runtime; never the full
  // inherited PATH).
  const runtimeDir = dirname(process.execPath) || (process.platform === "win32" ? "" : "/usr/bin");
  const nodeDir = resolveNodeDir();
  const systemRoot = process.env.SystemRoot || process.env.SYSTEMROOT;
  const pathParts =
    process.platform === "win32"
      ? [systemRoot ? join(systemRoot, "System32") : undefined, systemRoot, runtimeDir, nodeDir]
      : ["/usr/bin", "/bin", "/usr/sbin", "/sbin", runtimeDir, nodeDir];
  const env: Record<string, string> = {
    PATH: containedPath(pathParts),
    HOME: scratchHome,
    TMPDIR: scratchHome,
    LANG: process.env.LANG ?? "en_US.UTF-8",
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_TERMINAL_PROMPT: "0",
    CI: "1",
  };
  if (process.env.BUN_INSTALL_CACHE_DIR) env.BUN_INSTALL_CACHE_DIR = process.env.BUN_INSTALL_CACHE_DIR;
  // v1.2.0 (U-20261128-001): HOME is scratch, so Playwright's homedir-derived
  // browser cache is unreachable — forward the caller's explicit cache location.
  // v1.3.0 (design 2026-11-30-fleet-browser-consolidation §4.3): when the caller
  // does not set it, default to the canonical machine-global browser store so
  // browser-gated suites run without per-invocation plumbing; a caller-set value
  // still wins. A filesystem path, not a credential; the DENIED list is unchanged.
  // v1.3.1 (T-20261201-007): add Windows %LOCALAPPDATA%\ms-playwright alongside darwin/linux.
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) {
    env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH;
  } else {
    // Playwright's own machine-global default: ~/Library/Caches/ms-playwright on
    // darwin, %LOCALAPPDATA%\ms-playwright on win32, ~/.cache/ms-playwright on linux.
    env.PLAYWRIGHT_BROWSERS_PATH = defaultPlaywrightBrowsersPath();
  }
  // Denied by omission — listed explicitly so a future edit cannot "helpfully" forward them.
  const DENIED = [
    "GITHUB_TOKEN",
    "GH_TOKEN",
    "GITHUB_ENTERPRISE_TOKEN",
    "ACTIONS_TOKEN",
    "ANTHROPIC_API_KEY",
    "ZAI_API_KEY",
    "OPENAI_API_KEY",
    "AWS_ACCESS_KEY_ID",
    "AWS_SECRET_ACCESS_KEY",
    "NPM_TOKEN",
    "SSH_AUTH_SOCK",
  ];
  for (const k of DENIED) delete env[k];

  function porcelain(): string | null {
    try {
      return execFileSync("git", ["-C", projectDir, "status", "--porcelain"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      return null;
    }
  }

  const before = porcelain();
  if (before === null) {
    rmSync(scratchHome, { recursive: true, force: true });
    console.error("✗ contained-run: unable to read project Git status before the run; refusing to execute.");
    process.exit(4);
  }
  const started = Date.now();

  const child = spawn(command[0], command.slice(1), {
    cwd: projectDir,
    env,
    stdio: "inherit",
    detached: process.platform !== "win32", // POSIX process group reaches grandchildren; Windows uses taskkill /T
  });

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    if (child.pid) killProcessTree(child.pid);
  }, timeoutSec * 1000);

  const exitCode: number = await new Promise((resolveExit) => {
    child.on("error", (e) => {
      clearTimeout(timer);
      console.error(`✗ contained-run: spawn failed for '${command[0]}' — ${e.message}`);
      resolveExit(1);
    });
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      if (timedOut) resolveExit(124);
      else if (signal) resolveExit(1);
      else resolveExit(code ?? 1);
    });
  });

  const after = porcelain();
  const mutated = before !== after;

  rmSync(scratchHome, { recursive: true, force: true });

  if (after === null) {
    console.error("✗ contained-run: unable to read project Git status after the run; tree state cannot be verified.");
    process.exit(4);
  }

  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `· contained-run: ${command.join(" ")} → exit ${exitCode} in ${secs}s (env-scrubbed, group-killed on ${timeoutSec}s)`,
  );
  if (mutated) {
    console.error("✗ contained-run: the project tree changed during the run — a review must not mutate state.");
    process.exit(4);
  }
  if (timedOut) console.error(`✗ contained-run: timed out after ${timeoutSec}s`);
  process.exit(exitCode);
}

if (import.meta.main) {
  await main();
}
