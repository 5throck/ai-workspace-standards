/**
 * ADR-0116 regression pin — Gemini/Antigravity shell deny-list baseline.
 *
 * The `.gemini/settings.json` deny list is data only; nothing stopped a
 * bare-only regression, a blanket `git push`, or a bare `security` from
 * shipping. This suite pins the ADR-0116 invariant over every base-carrying
 * settings file:
 *
 *   1. all 17 baseline commands exist in BOTH match forms — the bare token and
 *      `run_shell_command(<token>)` (the pair, not either half, is the unit of
 *      a deny);
 *   2. no bare-only (or twin-only) baseline entry;
 *   3. no blanket `git push` (it would block /sync's own push) while the
 *      destructive `git push --force` stays denied;
 *   4. no bare `security` / `"security "` (it would match the workspace's own
 *      security tooling) while the four targeted keychain subcommands stay
 *      denied;
 *   5. the root SSOT and templates/common are byte-identical at the base block.
 *
 * The validate-templates.ts VA-11 arm (v1.94.0) enforces the same invariant as
 * a template gate; this suite is the independent oracle (it restates the
 * baseline rather than importing the validator's list, so a silent edit to one
 * side is caught by the other).
 *
 * @version 1.0.0
 */
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const TEMPLATES_DIR = join(ROOT, "templates");

/** ADR-0116 Decision 2 baseline: 5 remote-execution + 5 exfiltration + 3
 *  supply-chain install + 4 targeted credential subcommands = 17 commands. */
const BASELINE_COMMANDS = [
  // Remote execution
  "bash -c",
  "sh -c",
  "zsh -c",
  "| sh",
  "| bash",
  // Exfiltration
  "curl",
  "wget",
  "osascript",
  "ssh",
  "scp",
  // Supply-chain install
  "bun add",
  "npm install",
  "pip install",
  // Targeted credential access (never a bare `security`)
  "security dump-keychain",
  "security find-generic-password",
  "security find-internet-password",
  "security unlock-keychain",
] as const;

const CREDENTIAL_COMMANDS = BASELINE_COMMANDS.filter((command) => command.startsWith("security "));

const twin = (command: string) => `run_shell_command(${command})`;

interface GeminiSettings {
  denyList: string[];
  exclude: string[];
  raw: Record<string, unknown>;
}

function loadSettings(relPath: string): GeminiSettings {
  const path = join(ROOT, relPath);
  const raw = JSON.parse(readFileSync(path, "utf-8")) as Record<string, unknown>;
  const denyList = Array.isArray(raw["terminal.denyList"]) ? (raw["terminal.denyList"] as string[]) : [];
  const tools = raw["tools"] as Record<string, unknown> | undefined;
  const exclude = Array.isArray(tools?.exclude) ? ((tools?.exclude as string[]) ?? []) : [];
  return { denyList, exclude, raw };
}

/** Every settings file in the tree that carries the base block (any baseline
 *  command in either deny surface). Root and templates/common are always
 *  included; a carrier-less file is reported so a new template cannot hide. */
function carrierPaths(): string[] {
  const paths = [".gemini/settings.json", "templates/common/.gemini/settings.json"];
  for (const entry of readdirSync(TEMPLATES_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === "common") continue;
    const candidate = join(TEMPLATES_DIR, entry.name, ".gemini", "settings.json");
    if (existsSync(candidate)) paths.push(`templates/${entry.name}/.gemini/settings.json`);
  }
  return paths;
}

function carriesBaseline(settings: GeminiSettings): boolean {
  const all = new Set([...settings.denyList, ...settings.exclude]);
  return BASELINE_COMMANDS.some((command) => all.has(command) || all.has(twin(command)));
}

/** Per-deny-surface rules: the paired baseline, no half-pairs, and the
 *  credential guard shape (a bare `security` breaks first-party tooling on
 *  every surface, so it is forbidden on each). */
function assertDenySurface(label: string, entries: string[]): void {
  const present = new Set(entries);

  for (const command of BASELINE_COMMANDS) {
    expect({ label, command, twin: present.has(twin(command)) }).toEqual({ label, command, twin: true });
    expect({ label, command, bare: present.has(command) }).toEqual({ label, command, bare: true });
  }

  // No bare-only or twin-only baseline entry: a half-pair is a silent hole.
  for (const command of BASELINE_COMMANDS) {
    const bare = present.has(command);
    const paired = present.has(twin(command));
    expect({ label, command, pairedEntry: bare === paired }).toEqual({ label, command, pairedEntry: true });
  }

  // Decision 3: no bare security (or the trailing-space defect); targeted only.
  expect({ label, bareSecurity: present.has("security") }).toEqual({ label, bareSecurity: false });
  expect({ label, bareSecuritySpace: present.has("security ") }).toEqual({ label, bareSecuritySpace: false });
  for (const command of CREDENTIAL_COMMANDS) {
    expect({ label, command, guard: present.has(command) }).toEqual({ label, command, guard: true });
  }
}

/** File-level push rule (Decision 4), evaluated over the union of both deny
 *  surfaces — the same shape the VA-11 validator arm enforces: a blanket
 *  `git push` may not appear anywhere, and the destructive `git push --force`
 *  must be denied somewhere. */
function assertPushRule(label: string, entries: string[]): void {
  const present = new Set(entries);
  expect({ label, blanketPush: present.has("git push") }).toEqual({ label, blanketPush: false });
  expect({ label, blanketPushTwin: present.has(twin("git push")) }).toEqual({ label, blanketPushTwin: false });
  expect({ label, forcePush: present.has("git push --force") }).toEqual({ label, forcePush: true });
}

describe("ADR-0116 — Gemini shell deny-list baseline", () => {
  const paths = carrierPaths();
  const carriers = paths.filter((relPath) => carriesBaseline(loadSettings(relPath)));

  test("the root SSOT, templates/common, and every template settings file are carriers", () => {
    expect(paths).toContain(".gemini/settings.json");
    expect(paths).toContain("templates/common/.gemini/settings.json");
    expect(carriers).toEqual(paths);
    expect(carriers.length).toBeGreaterThanOrEqual(17); // root + common + 15 variants
  });

  test("the baseline is exactly 17 commands, all paired (84 entries = 50 + 17 × 2)", () => {
    expect(BASELINE_COMMANDS.length).toBe(17);
    expect(CREDENTIAL_COMMANDS.length).toBe(4);
    const { denyList } = loadSettings(".gemini/settings.json");
    expect(denyList.length).toBe(84);
    for (const command of BASELINE_COMMANDS) {
      expect(denyList).toContain(command);
      expect(denyList).toContain(twin(command));
    }
  });

  for (const relPath of carriers) {
    const settings = loadSettings(relPath);

    test(`${relPath} — terminal.denyList carries the paired baseline`, () => {
      assertDenySurface(`${relPath}#terminal.denyList`, settings.denyList);
      assertPushRule(`${relPath}#union`, [...settings.denyList, ...settings.exclude]);
    });

    if (settings.exclude.length > 0) {
      test(`${relPath} — tools.exclude carries the paired baseline`, () => {
        assertDenySurface(`${relPath}#tools.exclude`, settings.exclude);
      });
    }
  }

  test("co-abap declares the baseline in BOTH tools.exclude and terminal.denyList", () => {
    const settings = loadSettings("templates/co-abap/.gemini/settings.json");
    expect(settings.exclude.length).toBeGreaterThan(0);
    for (const command of BASELINE_COMMANDS) {
      expect(settings.exclude).toContain(command);
      expect(settings.exclude).toContain(twin(command));
      expect(settings.denyList).toContain(command);
      expect(settings.denyList).toContain(twin(command));
    }
  });

  test("root and templates/common are byte-identical at the base block", () => {
    const root = loadSettings(".gemini/settings.json");
    const common = loadSettings("templates/common/.gemini/settings.json");
    expect(JSON.stringify(root.denyList)).toBe(JSON.stringify(common.denyList));
    expect(root.denyList.length).toBe(common.denyList.length);
  });

  test("no carrier ships a bare or trailing-space security deny", () => {
    for (const relPath of carriers) {
      const settings = loadSettings(relPath);
      for (const surface of [settings.denyList, settings.exclude]) {
        expect(surface).not.toContain("security");
        expect(surface).not.toContain("security ");
      }
    }
  });
});
