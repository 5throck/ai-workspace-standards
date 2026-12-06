import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseFrontmatter, validateAgentFrontmatter } from '../scripts/validators/schema-validator.ts';

const script = resolve('templates/co-safety/scripts/co-safety/new-domain.ts');
const auditScript = resolve('templates/co-safety/scripts/co-safety/safety-audit.ts');

function fixture() {
    const root = mkdtempSync(join(tmpdir(), 'safety-domain-backport-'));
    mkdirSync(join(root, 'agents/domains/industry'), { recursive: true });
    mkdirSync(join(root, 'industry-profiles'), { recursive: true });
    return root;
}

function run(root: string, ...args: string[]) {
    return Bun.spawnSync([process.execPath, script, ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
}

describe('co-safety domain scaffolding backport', () => {
    test('rejects invalid names before creating paths', () => {
        for (const args of [['../escape', 'industry'], ['Uppercase', 'industry'], ['safe', 'industry', '../profile'], ['safe', 'industry', 'Bad']]) {
            const root = fixture();
            expect(run(root, ...args).exitCode).toBe(1);
            expect(existsSync(join(root, 'docs'))).toBe(false);
            expect(existsSync(join(root, 'agents/domains/industry/safe'))).toBe(false);
        }
    });

    test('profile preflight blocks every write unless forced and preserves valid agent metadata', () => {
        const root = fixture();
        const profile = join(root, 'industry-profiles/existing.yaml');
        writeFileSync(profile, 'original\n');
        const blocked = run(root, 'safe', 'industry', 'existing');
        expect(blocked.exitCode).toBe(1);
        expect(readFileSync(profile, 'utf8')).toBe('original\n');
        expect(existsSync(join(root, 'agents/domains/industry/safe'))).toBe(false);
        expect(existsSync(join(root, 'docs'))).toBe(false);
        const forced = run(root, '--force', 'safe', 'industry', 'existing');
        expect(forced.exitCode).toBe(0);
        expect(readFileSync(profile, 'utf8')).not.toBe('original\n');
        const agentPath = join(root, 'agents/domains/industry/safe/safe-agent.md');
        const fm = parseFrontmatter(readFileSync(agentPath, 'utf8'));
        expect(fm.tier).toBe('medium');
        expect(fm.version).toBe('1.0.0');
        expect(fm.lifecycle.phase).toBe('production');
        expect(validateAgentFrontmatter(fm, agentPath).filter(issue => issue.severity === 'error')).toEqual([]);
        expect(existsSync(join(root, 'skills/domains/industry/safe'))).toBe(true);
    });

    test('supports explicit layout without changing other domain artifacts', () => {
        for (const layout of ['flat', 'nested'] as const) {
            const root = fixture();
            expect(run(root, 'safe', 'industry', '--skill-layout', layout).exitCode).toBe(0);
            expect(existsSync(join(root, 'skills/domains/industry/safe'))).toBe(layout === 'nested');
            expect(existsSync(join(root, 'agents/domains/industry/safe/safe-agent.md'))).toBe(true);
            expect(existsSync(join(root, 'industry-profiles/safe.yaml'))).toBe(true);
            expect(existsSync(join(root, 'workflows/domains/industry/safe/placeholder-workflow/schema.yaml'))).toBe(true);
        }
    });

    test('force overwrites a profile in flat layout without creating nested skills', () => {
        const root = fixture();
        const profile = join(root, 'industry-profiles/existing.yaml');
        writeFileSync(profile, 'original\n');
        expect(run(root, 'safe', 'industry', 'existing', '--skill-layout', 'flat').exitCode).toBe(1);
        expect(readFileSync(profile, 'utf8')).toBe('original\n');
        expect(run(root, 'safe', 'industry', 'existing', '--force', '--skill-layout', 'flat').exitCode).toBe(0);
        expect(readFileSync(profile, 'utf8')).not.toBe('original\n');
        expect(existsSync(join(root, 'skills/domains/industry/safe'))).toBe(false);
    });

    test('rejects invalid or repeated layout flags before writing, including with force', () => {
        for (const flags of [['--skill-layout'], ['--skill-layout', 'other'], ['--skill-layout', 'flat', '--skill-layout', 'nested']]) {
            const root = fixture();
            const profile = join(root, 'industry-profiles/existing.yaml');
            writeFileSync(profile, 'original\n');
            expect(run(root, 'safe', 'industry', 'existing', '--force', ...flags).exitCode).toBe(1);
            expect(readFileSync(profile, 'utf8')).toBe('original\n');
            expect(existsSync(join(root, 'agents/domains/industry/safe'))).toBe(false);
            expect(existsSync(join(root, 'docs'))).toBe(false);
        }
    });

    test('validates role separation for every existing QRM layout', () => {
        for (const invalid of ['skills/gmp-qrm/SKILL.md', 'skills/domains/industry/gmp/qrm/SKILL.md']) {
            const root = fixture();
            const paths = ['skills/gmp-qrm/SKILL.md', 'skills/domains/industry/gmp/qrm/SKILL.md'];
            for (const rel of paths) {
                const target = join(root, rel);
                mkdirSync(join(target, '..'), { recursive: true });
                writeFileSync(target, rel === invalid ? 'missing separation\n' : 'risk-assessment-agent\n');
            }
            const audit = Bun.spawnSync([process.execPath, auditScript], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
            const output = audit.stdout.toString() + audit.stderr.toString();
            expect(output).toContain(`${invalid}: missing risk-assessment-agent scope separation reference`);
            expect(output).not.toContain(`${paths.find(rel => rel !== invalid)}: missing risk-assessment-agent scope separation reference`);
        }
    });
});
