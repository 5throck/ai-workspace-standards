/**
 * Tests for sync-skills.ts — idempotent copy (M3), per-item error
 * collection/continuation (M2, already present but verified here as a
 * regression guard), atomic copy semantics and dynamic shortcut back-sync
 * (T-20260912-017).
 *
 * @version 1.4.0
 *
 * v1.4.0 (2026-12-14, T-20261214-001): argv strictness + the `--dry-run` write
 *         gate — parseArgs rejects every unrecognised token (the defect: an
 *         unknown flag fell through to the default workspace-root target, so
 *         `--all-variants --dry-run` performed a full apply), the CLI maps a
 *         usage error to exit 2, and a dry run creates no directory, overwrites
 *         no mirror, removes no retired mirror and writes no manifest.
 *
 * v1.3.0 (2026-10-01, ADR-0076 amendment): graft joins the skills/ SSOT — regression
 *         block pinning all-five-platform mirroring and survival of the Phase 1c sweep.
 *
 * v1.2.0 (2026-09-25, ADR-0088 W1): .hermes/skills joins freshDirs(), the Phase 2
 *         back-sync reach assertion, and a dedicated hermes describe block (mirror
 *         parity, B-03 exclusion, Phase 1b absence — Hermes invokes skills natively).
 */
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { syncSkills, dirsEqual, defaultCopyDir, resolveTargetRoots, parseArgs, UsageError } from '../../scripts/sync-skills.ts';

const scratchRoot = path.resolve(import.meta.dir, '..', '.temp', 'sync-skills-test');

function makeSkill(dir: string, name: string, content: string) {
    const skillDir = path.join(dir, name);
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), content, 'utf-8');
}

function freshDirs() {
    const ssotSkills = path.join(scratchRoot, 'skills');
    const claudeSkills = path.join(scratchRoot, '.claude', 'skills');
    const geminiSkills = path.join(scratchRoot, '.gemini', 'skills');
    const agentsSkills = path.join(scratchRoot, '.agents', 'skills');
    const codexSkills = path.join(scratchRoot, '.codex', 'skills');
    const hermesSkills = path.join(scratchRoot, '.hermes', 'skills');
    for (const d of [ssotSkills, claudeSkills, geminiSkills, agentsSkills, codexSkills, hermesSkills]) {
        fs.mkdirSync(d, { recursive: true });
    }
    return { ssotSkills, claudeSkills, geminiSkills, agentsSkills, codexSkills, hermesSkills };
}

describe('dirsEqual', () => {
    beforeEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));
    afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

    test('true for directories with identical file content', () => {
        const a = path.join(scratchRoot, 'a');
        const b = path.join(scratchRoot, 'b');
        makeSkill(scratchRoot, 'a', 'same content');
        makeSkill(scratchRoot, 'b', 'same content');
        expect(dirsEqual(a, b)).toBe(true);
    });

    test('false for directories with differing file content', () => {
        const a = path.join(scratchRoot, 'a');
        const b = path.join(scratchRoot, 'b');
        makeSkill(scratchRoot, 'a', 'content one');
        makeSkill(scratchRoot, 'b', 'content two');
        expect(dirsEqual(a, b)).toBe(false);
    });

    test('false when target does not exist', () => {
        const a = path.join(scratchRoot, 'a');
        const missing = path.join(scratchRoot, 'does-not-exist');
        makeSkill(scratchRoot, 'a', 'content');
        expect(dirsEqual(a, missing)).toBe(false);
    });
});

describe('syncSkills idempotency (M3)', () => {
    beforeEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));
    afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

    test('second run with unchanged source does not rewrite identical targets', async () => {
        const dirs = freshDirs();
        makeSkill(dirs.ssotSkills, 'demo-skill', '---\nname: demo\n---\n');

        await syncSkills(dirs);
        const target = path.join(dirs.claudeSkills, 'demo-skill', 'SKILL.md');
        const mtimeAfterFirstRun = fs.statSync(target).mtimeMs;

        // Second run: source unchanged — target must be left untouched (idempotent skip).
        await new Promise(r => setTimeout(r, 10));
        const result = await syncSkills(dirs);
        const mtimeAfterSecondRun = fs.statSync(target).mtimeMs;

        expect(mtimeAfterSecondRun).toBe(mtimeAfterFirstRun);
        expect(result.errors).toEqual([]);
    });

    test('re-copies when source content changes', async () => {
        const dirs = freshDirs();
        makeSkill(dirs.ssotSkills, 'demo-skill', '---\nname: demo\nversion: 1.0.0\n---\n');
        await syncSkills(dirs);

        makeSkill(dirs.ssotSkills, 'demo-skill', '---\nname: demo\nversion: 1.0.1\n---\n');
        await syncSkills(dirs);

        const target = path.join(dirs.claudeSkills, 'demo-skill', 'SKILL.md');
        expect(fs.readFileSync(target, 'utf-8')).toContain('1.0.1');
    });
});

describe('syncSkills per-item error collection (M2 regression guard)', () => {
    beforeEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));
    afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

    test('one broken skill does not abort processing of remaining skills', async () => {
        const dirs = freshDirs();
        makeSkill(dirs.ssotSkills, 'good-skill-a', '---\nname: a\n---\n');
        makeSkill(dirs.ssotSkills, 'good-skill-b', '---\nname: b\n---\n');

        // Inject a copy function that deterministically throws for one skill,
        // simulating an OS-level copy failure without relying on a fragile
        // filesystem race to reproduce it.
        const result = await syncSkills(dirs, {
            copyDir: (src, dest) => {
                if (dest.includes('good-skill-a')) {
                    throw new Error('simulated copy failure');
                }
                if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
                fs.cpSync(src, dest, { recursive: true });
            },
        });

        expect(result.errors.length).toBeGreaterThan(0);
        expect(result.errors.some(e => e.includes('good-skill-a'))).toBe(true);
        // good-skill-b must still have synced successfully despite good-skill-a failing.
        expect(fs.existsSync(path.join(dirs.claudeSkills, 'good-skill-b', 'SKILL.md'))).toBe(true);
    });
});

describe('defaultCopyDir atomic staging (T-20260912-017)', () => {
    beforeEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));
    afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

    test('copies full tree and replaces an existing destination', () => {
        const src = path.join(scratchRoot, 'src');
        const dest = path.join(scratchRoot, 'dest');
        makeSkill(src, 'inner', '---\nname: inner\n---\n');
        fs.mkdirSync(dest, { recursive: true });
        fs.writeFileSync(path.join(dest, 'STALE.md'), 'old', 'utf-8');

        defaultCopyDir(src, dest);

        expect(fs.readFileSync(path.join(dest, 'inner', 'SKILL.md'), 'utf-8')).toContain('name: inner');
        expect(fs.existsSync(path.join(dest, 'STALE.md'))).toBe(false);
    });

    test('leaves no temp staging siblings behind on success', () => {
        const src = path.join(scratchRoot, 'src');
        const dest = path.join(scratchRoot, 'dest');
        makeSkill(src, 'demo', '---\nname: demo\n---\n');

        defaultCopyDir(src, dest);

        const siblings = fs.readdirSync(scratchRoot).filter(f => f.includes('.tmp-'));
        expect(siblings).toEqual([]);
    });

    test('leaves no temp staging siblings behind when the copy fails', () => {
        const dest = path.join(scratchRoot, 'dest');
        fs.mkdirSync(dest, { recursive: true });
        // Nonexistent source — cpSync into the temp sibling fails immediately,
        // exercising the cleanup path deterministically (no fragile fs race).
        expect(() => defaultCopyDir(path.join(scratchRoot, 'does-not-exist'), dest)).toThrow();
        const debris = fs.readdirSync(dest).filter(f => f.includes('.tmp-'));
        expect(debris).toEqual([]);
    });
});

describe('resolveTargetRoots argument validation (T-20260912-017)', () => {
    test('--dir with a missing value is a hard error, not a silent workspace-root fallback', () => {
        expect(() => resolveTargetRoots(['--dir'])).toThrow(/--dir requires a path argument/);
    });

    test('--dir followed by another flag is a hard error', () => {
        expect(() => resolveTargetRoots(['--dir', '--all-variants'])).toThrow(/--dir requires a path argument/);
    });

    test('--dir with a value resolves to that single root', () => {
        const roots = resolveTargetRoots(['--dir', 'templates/co-consult']);
        expect(roots).toHaveLength(1);
        expect(roots[0]).toBe(path.resolve(path.resolve(import.meta.dir, '..', '..'), 'templates', 'co-consult'));
    });
});

describe('Phase 2 shortcut semantics (T-20260912-017 premise fix)', () => {
    beforeEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));
    afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

    test('an .agents dir diverging from its SSOT counterpart yields a WARN and SSOT wins', async () => {
        const dirs = freshDirs();
        // SSOT copy and a hand-edited .agents copy of the same skill.
        makeSkill(dirs.ssotSkills, 'sync', '---\nname: sync\n---\nSSOT BODY');
        makeSkill(dirs.agentsSkills, 'sync', '---\nname: sync\n---\nHAND-EDITED BODY');

        const result = await syncSkills(dirs);

        expect(result.errors).toEqual([]);
        expect(result.warnings.some(w => w.includes('sync'))).toBe(true);
        // SSOT wins: Phase 1 re-synced the SSOT content over the hand-edit...
        const agentsCopy = fs.readFileSync(path.join(dirs.agentsSkills, 'sync', 'SKILL.md'), 'utf-8');
        expect(agentsCopy).toContain('SSOT BODY');
        // ...and the divergent hand-edit was NOT propagated to .claude/.gemini.
        const claudeCopy = fs.readFileSync(path.join(dirs.claudeSkills, 'sync', 'SKILL.md'), 'utf-8');
        expect(claudeCopy).toContain('SSOT BODY');
    });

    test('a genuinely .agents-only shortcut is back-synced to all five mirrors', async () => {
        const dirs = freshDirs();
        makeSkill(dirs.agentsSkills, 'agents-only-skill', '---\nname: agents-only\n---\n');

        const result = await syncSkills(dirs);

        expect(result.errors).toEqual([]);
        expect(result.warnings).toEqual([]);
        expect(fs.existsSync(path.join(dirs.claudeSkills, 'agents-only-skill', 'SKILL.md'))).toBe(true);
        expect(fs.existsSync(path.join(dirs.geminiSkills, 'agents-only-skill', 'SKILL.md'))).toBe(true);
        // T-20260921-019/M-19 (ADR-0077 W1 four-mirror parity): .codex joined the
        // Phase 2 back-sync target list — shortcut skills reach every mirror.
        expect(fs.existsSync(path.join(dirs.codexSkills, 'agents-only-skill', 'SKILL.md'))).toBe(true);
        // ADR-0088 W1 five-mirror parity: .hermes joined the same target list.
        expect(fs.existsSync(path.join(dirs.hermesSkills, 'agents-only-skill', 'SKILL.md'))).toBe(true);
    });
});

describe('hermes platform target (ADR-0088 W1)', () => {
    beforeEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));
    afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

    test('skills mirror into .hermes/skills alongside the other platform targets', async () => {
        const dirs = freshDirs();
        makeSkill(dirs.ssotSkills, 'demo-skill', '---\nname: demo\n---\n');

        await syncSkills(dirs);

        expect(fs.existsSync(path.join(dirs.hermesSkills, 'demo-skill', 'SKILL.md'))).toBe(true);
    });

    test('security-gate skills stay out of .hermes/skills (B-03 parity)', async () => {
        const dirs = freshDirs();
        makeSkill(dirs.ssotSkills, 'gated-skill', '---\nname: gated\nsecurity-gate: true\n---\n');
        makeSkill(dirs.ssotSkills, 'open-skill', '---\nname: open\n---\n');

        await syncSkills(dirs);

        expect(fs.existsSync(path.join(dirs.hermesSkills, 'gated-skill'))).toBe(false);
        expect(fs.existsSync(path.join(dirs.hermesSkills, 'open-skill', 'SKILL.md'))).toBe(true);
    });

    test('no Phase 1b analog exists for hermes (native /skill-name invocation, D1)', async () => {
        const dirs = freshDirs();
        makeSkill(dirs.ssotSkills, 'plain-skill', '---\nname: plain\n---\n');
        const cmdDir = path.join(scratchRoot, '.claude', 'commands');
        fs.mkdirSync(cmdDir, { recursive: true });
        fs.writeFileSync(path.join(cmdDir, 'sync.md'), '# sync workflow\n', 'utf-8');

        await syncSkills(dirs);

        // codex gets the prompts mirror; hermes deliberately does not — its skill
        // invocation is native, so any .hermes/commands|prompts tree would be dead weight.
        expect(fs.existsSync(path.join(scratchRoot, '.hermes', 'prompts'))).toBe(false);
        expect(fs.existsSync(path.join(scratchRoot, '.hermes', 'commands'))).toBe(false);
        // ...while the codex Phase 1b mirror still works alongside.
        expect(fs.existsSync(path.join(scratchRoot, '.codex', 'prompts', 'sync.md'))).toBe(true);
    });
});

describe('codex platform target (ADR-0077 W1)', () => {
    beforeEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));
    afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

    test('skills mirror into .codex/skills alongside the other platform targets', async () => {
        const dirs = freshDirs();
        makeSkill(dirs.ssotSkills, 'demo-skill', '---\nname: demo\n---\n');

        await syncSkills(dirs);

        expect(fs.existsSync(path.join(dirs.codexSkills, 'demo-skill', 'SKILL.md'))).toBe(true);
    });

    test('security-gate skills stay out of .codex/skills (B-03 parity)', async () => {
        const dirs = freshDirs();
        makeSkill(dirs.ssotSkills, 'gated-skill', '---\nname: gated\nsecurity-gate: true\n---\n');
        makeSkill(dirs.ssotSkills, 'open-skill', '---\nname: open\n---\n');

        await syncSkills(dirs);

        expect(fs.existsSync(path.join(dirs.codexSkills, 'gated-skill'))).toBe(false);
        expect(fs.existsSync(path.join(dirs.codexSkills, 'open-skill', 'SKILL.md'))).toBe(true);
    });

    test('.claude/commands are mirrored to .codex/prompts (Phase 1b)', async () => {
        const dirs = freshDirs();
        makeSkill(dirs.ssotSkills, 'plain-skill', '---\nname: plain\n---\n');
        const cmdDir = path.join(scratchRoot, '.claude', 'commands');
        fs.mkdirSync(cmdDir, { recursive: true });
        fs.writeFileSync(path.join(cmdDir, 'sync.md'), '# sync workflow\n', 'utf-8');

        await syncSkills(dirs);

        const mirrored = path.join(scratchRoot, '.codex', 'prompts', 'sync.md');
        expect(fs.existsSync(mirrored)).toBe(true);
        expect(fs.readFileSync(mirrored, 'utf-8')).toContain('sync workflow');
    });
});

describe('graft skill in the SSOT (ADR-0076 amendment)', () => {
    beforeEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));
    afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

    function projectDirsWithGraft() {
        const dirs = freshDirs();
        // Project context (Phase 1c active): the marker the ghost sweep gates on.
        fs.writeFileSync(path.join(scratchRoot, '.claude', 'template-version.txt'), '1.0.0\n', 'utf-8');
        makeSkill(dirs.ssotSkills, 'graft', '---\nname: graft\nversion: 1.0.0\n---\n# graft\n');
        return dirs;
    }

    test('graft mirrors to all five platform skill dirs and survives the ghost sweep', async () => {
        const dirs = projectDirsWithGraft();

        await syncSkills(dirs);
        await syncSkills(dirs); // a second run must not remove it (the original bug)

        for (const dir of [dirs.claudeSkills, dirs.geminiSkills, dirs.agentsSkills, dirs.codexSkills, dirs.hermesSkills]) {
            expect(fs.existsSync(path.join(dir, 'graft', 'SKILL.md'))).toBe(true);
        }
    });

    test('the SSOT copy overwrites a graft-rewritten .claude copy (mirror, not tool-owned)', async () => {
        const dirs = projectDirsWithGraft();
        makeSkill(dirs.claudeSkills, 'graft', '---\nname: graft\n---\n# rewritten by graft init\n');

        await syncSkills(dirs);

        expect(fs.readFileSync(path.join(dirs.claudeSkills, 'graft', 'SKILL.md'), 'utf-8')).toContain('version: 1.0.0');
    });
});

describe('user-added platform skills are never removed (Phase 1c provenance)', () => {
    beforeEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));
    afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

    const manifestOf = (dirs: ReturnType<typeof freshDirs>) =>
        path.join(dirs.ssotSkills, '.sync-skills-managed.json');

    function projectDirs() {
        const dirs = freshDirs();
        fs.writeFileSync(path.join(scratchRoot, 'template-version.txt'), '1.0.0\n', 'utf-8');
        return dirs;
    }

    const platformDirs = (d: ReturnType<typeof freshDirs>) =>
        [d.claudeSkills, d.geminiSkills, d.agentsSkills, d.codexSkills, d.hermesSkills];

    test('a skill the user added to a platform dir survives repeated syncs', async () => {
        const dirs = projectDirs();
        makeSkill(dirs.ssotSkills, 'workspace-skill', '---\nname: ws\n---\n');
        makeSkill(dirs.claudeSkills, 'my-own-skill', '---\nname: mine\n---\n');
        makeSkill(dirs.geminiSkills, 'another-own-skill', '---\nname: other\n---\n');

        await syncSkills(dirs);
        await syncSkills(dirs);

        expect(fs.existsSync(path.join(dirs.claudeSkills, 'my-own-skill', 'SKILL.md'))).toBe(true);
        expect(fs.existsSync(path.join(dirs.geminiSkills, 'another-own-skill', 'SKILL.md'))).toBe(true);
    });

    test('a user-added .agents-only skill is back-synced (Phase 2) instead of being swept', async () => {
        const dirs = projectDirs();
        makeSkill(dirs.ssotSkills, 'workspace-skill', '---\nname: ws\n---\n');
        makeSkill(dirs.agentsSkills, 'agents-only-skill', '---\nname: ao\n---\n');

        await syncSkills(dirs);

        for (const dir of platformDirs(dirs)) {
            expect(fs.existsSync(path.join(dir, 'agents-only-skill', 'SKILL.md'))).toBe(true);
        }
    });

    test('with no manifest yet, an unmatched mirror is kept and the manifest is created', async () => {
        const dirs = projectDirs();
        makeSkill(dirs.ssotSkills, 'workspace-skill', '---\nname: ws\n---\n');
        makeSkill(dirs.codexSkills, 'legacy-leftover', '---\nname: old\n---\n');

        await syncSkills(dirs);

        expect(fs.existsSync(path.join(dirs.codexSkills, 'legacy-leftover'))).toBe(true);
        expect(JSON.parse(fs.readFileSync(manifestOf(dirs), 'utf-8')).mirrored).toEqual(['workspace-skill']);
    });

    test('a mirror sync-skills created is removed once its SSOT skill is retired', async () => {
        const dirs = projectDirs();
        makeSkill(dirs.ssotSkills, 'retiring-skill', '---\nname: r\n---\n');
        makeSkill(dirs.claudeSkills, 'my-own-skill', '---\nname: mine\n---\n');
        await syncSkills(dirs);
        expect(fs.existsSync(path.join(dirs.geminiSkills, 'retiring-skill'))).toBe(true);

        fs.rmSync(path.join(dirs.ssotSkills, 'retiring-skill'), { recursive: true, force: true });
        await syncSkills(dirs);

        for (const dir of platformDirs(dirs)) {
            expect(fs.existsSync(path.join(dir, 'retiring-skill'))).toBe(false);
        }
        expect(fs.existsSync(path.join(dirs.claudeSkills, 'my-own-skill'))).toBe(true);
        expect(JSON.parse(fs.readFileSync(manifestOf(dirs), 'utf-8')).mirrored).toEqual([]);
    });

    test('a corrupt manifest warns and removes nothing', async () => {
        const dirs = projectDirs();
        makeSkill(dirs.claudeSkills, 'orphan-skill', '---\nname: o\n---\n');
        fs.writeFileSync(manifestOf(dirs), '{ not json', 'utf-8');

        const result = await syncSkills(dirs);

        expect(fs.existsSync(path.join(dirs.claudeSkills, 'orphan-skill'))).toBe(true);
        expect(result.warnings.some(w => w.includes('.sync-skills-managed.json unreadable'))).toBe(true);
    });

    test('the workspace root (no project marker) neither sweeps nor writes a manifest', async () => {
        const dirs = freshDirs();
        makeSkill(dirs.ssotSkills, 'workspace-skill', '---\nname: ws\n---\n');
        makeSkill(dirs.claudeSkills, 'platform-only', '---\nname: po\n---\n');

        await syncSkills(dirs);

        expect(fs.existsSync(path.join(dirs.claudeSkills, 'platform-only'))).toBe(true);
        expect(fs.existsSync(manifestOf(dirs))).toBe(false);
    });
});

describe('argv strictness (T-20261214-001)', () => {
    test('an unrecognised token is a usage error, never a default-target fall-through', () => {
        expect(() => parseArgs(['--bogus'])).toThrow(UsageError);
        expect(() => parseArgs(['--bogus'])).toThrow(/Unknown argument: --bogus/);
    });

    test('a misspelled dry-run flag is a usage error (the defect shape)', () => {
        expect(() => resolveTargetRoots(['--all-variants', '--dry-runn'])).toThrow(/Unknown argument: --dry-runn/);
        expect(() => parseArgs(['--dryrun'])).toThrow(UsageError);
    });

    test('--dry-run is recognised and resolves the default root', () => {
        const parsed = parseArgs(['--dry-run']);
        expect(parsed.dryRun).toBe(true);
        expect(parsed.help).toBe(false);
        expect(parsed.targetRoots).toHaveLength(1);
    });

    test('--help resolves no targets and asks for usage output', () => {
        const parsed = parseArgs(['--help']);
        expect(parsed.help).toBe(true);
        expect(parsed.targetRoots).toEqual([]);
    });

    test('--dir and --all-variants are mutually exclusive', () => {
        expect(() => parseArgs(['--dir', 'templates/common', '--all-variants'])).toThrow(/mutually exclusive/);
    });

    test('valid invocations keep their pre-1.12.0 target roots', () => {
        expect(parseArgs([]).targetRoots).toHaveLength(1);
        expect(parseArgs(['--dir', 'templates/co-consult']).targetRoots[0]).toContain(
            path.join('templates', 'co-consult'),
        );
        const all = parseArgs(['--all-variants']).targetRoots;
        expect(all.length).toBeGreaterThan(1);
        expect(all.some(r => r.endsWith(path.join('templates', 'common')))).toBe(true);
    });

    test('the CLI exits 2 with usage on an unknown flag', () => {
        const scriptPath = path.resolve(import.meta.dir, '..', '..', 'scripts', 'sync-skills.ts');
        const res = Bun.spawnSync({
            cmd: [process.execPath, scriptPath, '--definitely-not-a-flag'],
            cwd: path.resolve(import.meta.dir, '..', '..'),
            stdout: 'pipe',
            stderr: 'pipe',
        });
        expect(res.exitCode).toBe(2);
        const combined = `${res.stdout.toString()}${res.stderr.toString()}`;
        expect(combined).toContain('Unknown argument: --definitely-not-a-flag');
        expect(combined).toContain('Usage: bun scripts/sync-skills.ts');
    });
});

describe('--dry-run write gate (T-20261214-001)', () => {
    beforeEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));
    afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

    /** Roots under a temp dir WITHOUT creating any of the platform dirs. */
    function plannedDirs() {
        return {
            ssotSkills: path.join(scratchRoot, 'skills'),
            claudeSkills: path.join(scratchRoot, '.claude', 'skills'),
            geminiSkills: path.join(scratchRoot, '.gemini', 'skills'),
            agentsSkills: path.join(scratchRoot, '.agents', 'skills'),
            codexSkills: path.join(scratchRoot, '.codex', 'skills'),
            hermesSkills: path.join(scratchRoot, '.hermes', 'skills'),
        };
    }

    test('a fresh root gains no platform directory and no file', async () => {
        const dirs = plannedDirs();
        fs.mkdirSync(dirs.ssotSkills, { recursive: true });
        makeSkill(dirs.ssotSkills, 'demo-skill', '---\nname: demo\nversion: 1.0.0\n---\n');

        const result = await syncSkills(dirs, { dryRun: true });

        expect(result.errors).toEqual([]);
        // 5 platform mirrors would be written, and the report names them.
        expect(result.planned).toHaveLength(5);
        expect(result.planned.every(p => p.includes('sync demo-skill to'))).toBe(true);
        // Zero writes: the root still holds only the SSOT tree.
        expect(fs.readdirSync(scratchRoot)).toEqual(['skills']);
        for (const d of [dirs.claudeSkills, dirs.geminiSkills, dirs.agentsSkills, dirs.codexSkills, dirs.hermesSkills]) {
            expect(fs.existsSync(d)).toBe(false);
        }
    });

    test('an existing stale mirror is reported but left byte-identical', async () => {
        const dirs = plannedDirs();
        fs.mkdirSync(dirs.ssotSkills, { recursive: true });
        makeSkill(dirs.ssotSkills, 'demo-skill', '---\nname: demo\nversion: 2.0.0\n---\n');
        makeSkill(dirs.claudeSkills, 'demo-skill', '---\nname: demo\nversion: 1.0.0\n---\nSTALE\n');

        const before = fs.readFileSync(path.join(dirs.claudeSkills, 'demo-skill', 'SKILL.md'), 'utf-8');
        const result = await syncSkills(dirs, { dryRun: true });
        const after = fs.readFileSync(path.join(dirs.claudeSkills, 'demo-skill', 'SKILL.md'), 'utf-8');

        expect(after).toBe(before);
        expect(result.planned.some(p => p.includes(path.join('demo-skill')))).toBe(true);
        // The other four mirrors (absent) are still only planned.
        expect(fs.existsSync(dirs.geminiSkills)).toBe(false);
    });

    test('a retired mirror and the managed-mirror manifest are not written in project context', async () => {
        const dirs = plannedDirs();
        fs.mkdirSync(dirs.ssotSkills, { recursive: true });
        fs.writeFileSync(path.join(scratchRoot, 'template-version.txt'), '1.0.0\n', 'utf-8');
        makeSkill(dirs.ssotSkills, 'kept-skill', '---\nname: kept\n---\n');
        makeSkill(dirs.claudeSkills, 'retired-skill', '---\nname: retired\n---\n');
        const manifestPath = path.join(dirs.ssotSkills, '.sync-skills-managed.json');
        fs.writeFileSync(manifestPath, JSON.stringify({ version: 1, mirrored: ['retired-skill'] }, null, 2) + '\n', 'utf-8');
        const manifestBefore = fs.readFileSync(manifestPath, 'utf-8');

        const result = await syncSkills(dirs, { dryRun: true });

        expect(fs.existsSync(path.join(dirs.claudeSkills, 'retired-skill'))).toBe(true);
        expect(fs.readFileSync(manifestPath, 'utf-8')).toBe(manifestBefore);
        expect(result.planned.some(p => p.startsWith('remove retired platform mirror'))).toBe(true);
    });

    test('a real run after a dry run still applies (dry run has no side effects)', async () => {
        const dirs = plannedDirs();
        fs.mkdirSync(dirs.ssotSkills, { recursive: true });
        makeSkill(dirs.ssotSkills, 'demo-skill', '---\nname: demo\n---\n');

        await syncSkills(dirs, { dryRun: true });
        expect(fs.existsSync(path.join(dirs.claudeSkills, 'demo-skill'))).toBe(false);

        const real = await syncSkills(dirs);
        expect(real.planned).toEqual([]);
        expect(fs.existsSync(path.join(dirs.claudeSkills, 'demo-skill', 'SKILL.md'))).toBe(true);
    });
});
