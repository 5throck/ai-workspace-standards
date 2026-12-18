// @version 1.0.1
// Variant-specific audit hook for co-develop.
// Invoked by core scripts/audit.ts (§27 pluggable variant audit hook, ADR-0044).
// Spec: docs/designs/2026-10-31-variant-asset-adoption-design.md (§3a).
//
// Provenance: adopted from Projects/co-game scripts/audit-variant.ts (same
// spec) — sections 1 and 2 are the co-game hook verbatim (FAIL/WARN split
// preserved); section 3 was added here to spawn the CI bun-pins validator
// adopted from Projects/co-design (spec §3b), which is the sanctioned wiring
// point because core audit.ts is standardized and must not be modified
// (COMMON-AGENTS "Core Script Standardization").
//
// Guard: graft's upkeep rewrites .claude/helpers/graft-*.cjs and has twice baked
// machine-local absolute paths into these TRACKED files (upstream graft issue
// #1048; recurred 2026-09-28 via graft 0.19.0). The committed helpers resolve
// graft's dist dir dynamically and read the machine path only from the
// untracked sibling graft.local.json. This hook fails the audit when any
// tracked file carries a machine-local absolute path, so a re-bake can never
// be committed; machine-local values belong in untracked *.local.json files.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync, execFileSync } from 'node:child_process';

// The hook is spawned from the workspace root by audit.ts's section-28 sweep,
// while in a scaffolded project it runs with cwd = project root. Anchor cwd to
// this script's parent directory (the project/template root) so git ls-files
// and the scripts/validate-ci-bun-pins.ts spawn target the same tree either way.
process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));

const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const GREEN = '\x1b[32m';
const RESET = '\x1b[0m';

function fail(message: string): never {
    console.error(`${RED}✗ ${message}${RESET}`);
    process.exit(1);
}

// 1. No machine-local absolute paths in tracked files.
//    FAIL scope: code/config surfaces an upgrade or graft rewrite touches
//    (.claude/, .gemini/, .codex/, .agents/, root config files) — a hit there
//    is always a leak. Any other tracked file (docs, memory) only WARNs.
const MACHINE_PATH_RE = /(?:\/Users\/[A-Za-z0-9._-]+\/|\/home\/[A-Za-z0-9._-]+\/)/;
const RISK_PREFIXES = ['.claude/', '.gemini/', '.codex/', '.agents/', '.hermes/'];
const RISK_FILES = new Set(['.mcp.json', 'opencode.json', '.mcp.local.json']);

let tracked: string[];
try {
    tracked = execSync('git ls-files -z', { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
        .split('\0')
        .filter(Boolean);
} catch (e) {
    fail(`audit-variant: git ls-files failed: ${String(e)}`);
}

const riskHits: string[] = [];
const softHits: string[] = [];
for (const file of tracked) {
    let content: string;
    try {
        const stat = fs.statSync(file);
        if (!stat.isFile() || stat.size > 2 * 1024 * 1024) continue; // skip dirs and huge blobs
        content = fs.readFileSync(file, 'utf8');
    } catch {
        continue; // deleted in index, or binary — binary content won't match anyway on utf8 lossy read
    }
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
        if (!MACHINE_PATH_RE.test(lines[i])) continue;
        const loc = `${file}:${i + 1}`;
        const isRisk =
            RISK_FILES.has(file) || RISK_PREFIXES.some((p) => file.startsWith(p)) ||
            /\.(ts|js|mjs|cjs|json|toml|yaml|yml|cjs)$/.test(file);
        (isRisk ? riskHits : softHits).push(loc);
    }
}

if (riskHits.length > 0) {
    fail(
        `audit-variant: machine-local absolute paths found in ${riskHits.length} tracked location(s):\n` +
            riskHits.map((h) => `    ${h}`).join('\n') +
            `\n  Tracked files must stay machine-agnostic (graft issue #1048).` +
            `\n  Fix: restore the dynamic-resolution version and put the path in the untracked graft.local.json override.` +
            `\n  See docs/designs/2026-10-31-variant-asset-adoption-design.md (§3a).`
    );
}
console.log(`${GREEN}✓ audit-variant: no machine-local absolute paths in tracked code/config files${RESET}`);

if (softHits.length > 0) {
    console.log(
        `${YELLOW}⚠ audit-variant: machine-local paths referenced in ${softHits.length} non-config tracked file(s) (docs/memory — informational only):${RESET}\n` +
            softHits.slice(0, 10).map((h) => `    ${h}`).join('\n')
    );
}

// 2. graft.local.json presence — informational. The committed helpers work
//    without it (dynamic resolution), so missing is a WARN, not a FAIL.
if (!fs.existsSync('.claude/helpers/graft.local.json')) {
    console.log(
        `${YELLOW}⚠ audit-variant: .claude/helpers/graft.local.json missing on this machine — graft hooks fall back to dynamic resolution (slower first lookup). Create it with {"baked": "<path to @nanonets/graft/dist/claude>"} if desired.${RESET}`
    );
} else {
    console.log(`${GREEN}✓ audit-variant: graft.local.json override present (untracked)${RESET}`);
}

// 3. CI bun-version pin compatibility — spawn the validator adopted from
//    co-design (spec §3b). Its non-zero exit propagates and fails the audit;
//    core audit.ts stays standardized (no patch), this hook is the sanctioned
//    extension slot.
try {
    execFileSync('bun', ['scripts/validate-ci-bun-pins.ts'], { stdio: 'inherit' });
    console.log(`${GREEN}✓ audit-variant: CI bun-pin guard passed${RESET}`);
} catch (e) {
    fail(
        `audit-variant: scripts/validate-ci-bun-pins.ts failed — CI bun-version pin(s) cannot parse this repo's bun.lock (lockfileVersion >= 2).` +
            `\n  Fix: pin bun to >= 1.4 in .github/workflows/*.yml.` +
            `\n  See docs/designs/2026-10-31-variant-asset-adoption-design.md (§3b).`
    );
}
