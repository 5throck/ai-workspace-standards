/**
 * Tests for generate-version-manifest.ts — parseSkillFrontmatter() nested
 * metadata.triggers parsing, malformed-YAML handling, detectDrift()
 * severity/dedup behavior, and the deterministic render/write contract
 * (spec docs/designs/2026-12-14-version-manifest-determinism-design.md).
 *
 * @version 1.2.0
 */
import { afterAll, describe, test, expect } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    parseSkillFrontmatter,
    parseAgentFrontmatter,
    detectDrift,
    deriveSkillsPlatform,
    deriveCommandPlatform,
    extractScriptVersion,
    countGeneratedStamps,
    renderManifest,
    writeManifest,
    type SkillInfo,
    type AgentInfo,
    type CommandInfo,
} from '../../scripts/generate-version-manifest.ts';

function skillMd(frontmatter: string): string {
    return `---\n${frontmatter}\n---\n\n# Skill\n`;
}

describe('parseSkillFrontmatter', () => {
    test('parses triggers nested under metadata: (real skill shape)', () => {
        const content = skillMd(
            "name: sync\nversion: 1.1.0\nowner: lifecycle-manager\nmetadata:\n  type: process\n  triggers:\n    - sync\n    - /sync\n    - commit and push"
        );
        const { version, triggers, owner, parseError } = parseSkillFrontmatter(content);
        expect(parseError).toBeUndefined();
        expect(version).toBe('1.1.0');
        expect(owner).toBe('lifecycle-manager');
        expect(triggers).toEqual(['sync', '/sync', 'commit and push']);
    });

    test('falls back to top-level triggers: [a, b] inline array', () => {
        const content = skillMd("name: legacy\nversion: 1.0.0\ntriggers: [foo, bar]");
        const { triggers, parseError } = parseSkillFrontmatter(content);
        expect(parseError).toBeUndefined();
        expect(triggers).toEqual(['foo', 'bar']);
    });

    test('returns empty triggers array (not an error) when genuinely absent', () => {
        const content = skillMd("name: no-triggers\nversion: 1.0.0\nowner: pm");
        const { triggers, parseError } = parseSkillFrontmatter(content);
        expect(parseError).toBeUndefined();
        expect(triggers).toEqual([]);
    });

    test('reports parseError on malformed YAML without aborting', () => {
        const content = skillMd("name: broken\n  version: [unterminated");
        const { parseError, version, triggers } = parseSkillFrontmatter(content);
        expect(parseError).toBeDefined();
        expect(version).toBeUndefined();
        expect(triggers).toBeUndefined();
    });

    test('reports parseError when no frontmatter block exists', () => {
        const { parseError } = parseSkillFrontmatter('# Just a heading, no frontmatter');
        expect(parseError).toBe('No YAML frontmatter block found');
    });
});

describe('detectDrift', () => {
    const noAgents: AgentInfo[] = [];
    const noCommands: CommandInfo[] = [];

    test('emits [ERROR] for parseError skills and skips version/trigger checks for them', () => {
        const skills: SkillInfo[] = [
            { name: 'broken-skill', version: 'N/A', location: 'x', platform: 'workspace', triggers: [], owner: 'N/A', parseError: 'bad yaml' },
        ];
        const issues = detectDrift(noAgents, skills, noCommands);
        expect(issues).toEqual(['[ERROR] Skill broken-skill frontmatter YAML parse error: bad yaml']);
    });

    test('emits [WARNING] for missing triggers on parseable skills', () => {
        const skills: SkillInfo[] = [
            { name: 'quiet-skill', version: '1.0.0', location: 'x', platform: 'workspace', triggers: [], owner: 'pm' },
        ];
        const issues = detectDrift(noAgents, skills, noCommands);
        expect(issues).toContain('[WARNING] quiet-skill'.replace('quiet-skill', 'Skill quiet-skill has no triggers defined') || issues[0]);
        expect(issues.some(i => i.includes('quiet-skill') && i.includes('no triggers defined'))).toBe(true);
    });

    test('deduplicates identical issues (one skill, one issue, not one per distribution copy)', () => {
        const skills: SkillInfo[] = [
            { name: 'dup-skill', version: 'N/A', location: 'x', platform: 'both', triggers: [], owner: 'N/A' },
        ];
        const issues = detectDrift(noAgents, skills, noCommands);
        // Both "missing version" and "no triggers" should appear exactly once each.
        const versionIssues = issues.filter(i => i.includes('dup-skill') && i.includes('missing version'));
        const triggerIssues = issues.filter(i => i.includes('dup-skill') && i.includes('no triggers defined'));
        expect(versionIssues.length).toBe(1);
        expect(triggerIssues.length).toBe(1);
    });

    test('command integration check matches by same-named skill, not a stale annotation', () => {
        const skills: SkillInfo[] = [
            { name: 'sync', version: '1.1.0', location: 'x', platform: 'both', triggers: ['sync'], owner: 'lifecycle-manager' },
        ];
        const commands: CommandInfo[] = [
            { name: 'sync', file: '.claude/commands/sync.md', platform: 'both', skill_integration: 'N/A' },
            { name: 'orphan-command', file: '.claude/commands/orphan-command.md', platform: 'both', skill_integration: 'N/A' },
        ];
        const issues = detectDrift(noAgents, skills, commands);
        expect(issues.some(i => i.includes('sync') && i.includes('no matching skill'))).toBe(false);
        expect(issues.some(i => i.includes('orphan-command') && i.includes('no matching skill'))).toBe(true);
    });

    test('exempts intentionally skill-less simple commands (changelog, memlog, new-task)', () => {
        const commands: CommandInfo[] = [
            { name: 'changelog', file: '.claude/commands/changelog.md', platform: 'both', skill_integration: 'N/A' },
            { name: 'memlog', file: '.claude/commands/memlog.md', platform: 'both', skill_integration: 'N/A' },
            { name: 'new-task', file: '.claude/commands/new-task.md', platform: 'both', skill_integration: 'N/A' },
        ];
        const issues = detectDrift(noAgents, [], commands);
        expect(issues.length).toBe(0);
    });

    test('command integration check also matches the source-command-<name> alias', () => {
        const skills: SkillInfo[] = [
            { name: 'source-command-commit-push-pr', version: '1.0.0', location: 'x', platform: 'both', triggers: ['commit and push'], owner: 'pm' },
        ];
        const commands: CommandInfo[] = [
            { name: 'commit-push-pr', file: '.claude/commands/commit-push-pr.md', platform: 'both', skill_integration: 'N/A' },
        ];
        const issues = detectDrift(noAgents, skills, commands);
        expect(issues.some(i => i.includes('commit-push-pr') && i.includes('no matching skill'))).toBe(false);
    });
});

describe('deriveSkillsPlatform (D10 vocabulary)', () => {
    const mirrors4 = { claude: true, gemini: true, agents: true, codex: true };

    test('workspace SSOT presence wins (unchanged)', () => {
        expect(deriveSkillsPlatform({ inWorkspace: true, inCommonTemplate: false, mirrors: mirrors4 })).toBe('workspace');
    });

    test('common-template scan context without SSOT copy stays common (unchanged)', () => {
        expect(deriveSkillsPlatform({ inWorkspace: false, inCommonTemplate: true, mirrors: { claude: false, gemini: false, agents: false, codex: false } })).toBe('common');
    });

    test("claude+gemini mirrors exactly → 'both' (LEGACY pin, must keep passing)", () => {
        expect(deriveSkillsPlatform({ inWorkspace: false, inCommonTemplate: false, mirrors: { claude: true, gemini: true, agents: false, codex: false } })).toBe('both');
    });

    test("all four mirrors → 'all'", () => {
        expect(deriveSkillsPlatform({ inWorkspace: false, inCommonTemplate: false, mirrors: mirrors4 })).toBe('all');
    });

    test("claude-only → 'claude' (unchanged)", () => {
        expect(deriveSkillsPlatform({ inWorkspace: false, inCommonTemplate: false, mirrors: { claude: true, gemini: false, agents: false, codex: false } })).toBe('claude');
    });

    test("codex-only → 'codex' (new vocabulary)", () => {
        expect(deriveSkillsPlatform({ inWorkspace: false, inCommonTemplate: false, mirrors: { claude: false, gemini: false, agents: false, codex: true } })).toBe('codex');
    });

    test("claude+codex partial combination → 'codex+claude' (descending, D10 example)", () => {
        expect(deriveSkillsPlatform({ inWorkspace: false, inCommonTemplate: false, mirrors: { claude: true, gemini: false, agents: false, codex: true } })).toBe('codex+claude');
    });

    test("claude+agents+gemini partial combination → 'gemini+claude+agents'", () => {
        expect(deriveSkillsPlatform({ inWorkspace: false, inCommonTemplate: false, mirrors: { claude: true, gemini: true, agents: true, codex: false } })).toBe('gemini+claude+agents');
    });
});

describe('deriveCommandPlatform (D10 vocabulary)', () => {
    test('no mirrors → claude (unchanged)', () => {
        expect(deriveCommandPlatform(false, false)).toBe('claude');
    });

    test('gemini mirror only → both (LEGACY pin, must keep passing)', () => {
        expect(deriveCommandPlatform(true, false)).toBe('both');
    });

    test('gemini mirror + codex prompt → all (prompt detection)', () => {
        expect(deriveCommandPlatform(true, true)).toBe('all');
    });

    test('codex prompt without gemini mirror is not all — the mapping still needs the 1:1 gemini leg', () => {
        expect(deriveCommandPlatform(false, true)).toBe('claude');
    });
});

describe('parseAgentFrontmatter', () => {
    const agentMd = (eol: string) =>
        ['---',
         'name: pm',
         'tier:',
         '  claude: medium        # claude-sonnet-5-5',
         '  gemini: medium',
         'model: inherit',
         '---',
         '',
         '# Agent'].join(eol);

    test('parses nested tier/model from LF content', () => {
        const { tier, model } = parseAgentFrontmatter(agentMd('\n'));
        expect(tier).toBe('medium');
        expect(model).toBe('inherit');
    });

    test('parses nested tier/model from CRLF content (Windows working trees, T-20260917-review)', () => {
        const { tier, model } = parseAgentFrontmatter(agentMd('\r\n'));
        expect(tier).toBe('medium');
        expect(model).toBe('inherit');
    });

    // v1.10.1 (spec 2026-10-26-model-registry-platform-coverage §7): the
    // normalized scalar form must parse with the same value the nested block
    // yields, so manifest regeneration is stable across the transition.
    test('parses the scalar tier form from LF content', () => {
        const { tier, model } = parseAgentFrontmatter(
            '---\nname: pm\ntier: medium\nmodel: inherit\n---\n\n# Agent',
        );
        expect(tier).toBe('medium');
        expect(model).toBe('inherit');
    });

    test('parses the scalar tier form from CRLF content', () => {
        const { tier, model } = parseAgentFrontmatter(
            '---\r\nname: pm\r\ntier: medium\r\nmodel: inherit\r\n---\r\n\r\n# Agent',
        );
        expect(tier).toBe('medium');
        expect(model).toBe('inherit');
    });

    test('scalar tier drops an inline comment (same rule as the nested block)', () => {
        const { tier } = parseAgentFrontmatter('---\nname: x\ntier: low  # glm-5.3-flash\n---\n');
        expect(tier).toBe('low');
    });

    test('returns N/A when no tier block exists', () => {
        const { tier } = parseAgentFrontmatter('---\nname: x\n---\n');
        expect(tier).toBe('N/A');
    });
});

describe('single Generated stamp invariant on regeneration (T-20261201-002)', () => {
    const tmpDirs: string[] = [];
    afterAll(() => {
        for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
    });

    const sampleData = {
        agents: [{ name: 'pm', file: 'agents/pm.md', tier: 'medium', model: 'claude-sonnet-5-5', last_modified: '2026-12-01' }],
        skills: [{ name: 'sync', version: '1.0.0', status: 'active', location: 'skills/sync/SKILL.md', platform: 'workspace', triggers: ['sync'], owner: 'pm' }],
        scripts: [{ name: 'audit.ts', version: '2.75.0', location: 'scripts/audit.ts', dependencies: ['fs'] }],
        commands: [{ name: 'sync', file: '.claude/commands/sync.md', platform: 'all', skill_integration: 'sync' }],
        driftIssues: [],
    };

    test('renderManifest emits exactly one **Generated** header line', () => {
        const rendered = renderManifest(sampleData);
        expect(countGeneratedStamps(rendered)).toBe(1);
    });

    test('renderManifest emits no wall-clock ISO stamp (deterministic provenance line instead)', () => {
        const rendered = renderManifest(sampleData);
        const stampLines = rendered.split('\n').filter((line) => /^\*\*Generated\*\*: /.test(line));
        expect(stampLines.length).toBe(1);
        // No `new Date().toISOString()` shape anywhere in the rendered output —
        // the header used to be the only such value.
        expect(rendered).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/);
        expect(stampLines[0]).toContain('deterministic');
    });

    test('renderManifest is byte-identical across two renders of the same data (determinism)', () => {
        expect(renderManifest(sampleData)).toBe(renderManifest(sampleData));
    });

    test('writeManifest replaces a pre-existing 7-stamp file in place with a single stamp and stays single on repeated runs', () => {
        const dir = mkdtempSync(join(tmpdir(), 'manifest-stamp-'));
        tmpDirs.push(dir);
        const manifestFile = join(dir, 'VERSION_MANIFEST.md');
        const sevenStamps = [
            '# VERSION_MANIFEST.md',
            '',
            '**Generated**: 2026-11-30T12:50:20.484Z',
            '**Generated**: 2026-11-30T17:09:44.681Z',
            '**Generated**: 2026-11-30T17:14:15.147Z',
            '**Generated**: 2026-11-30T17:14:38.444Z',
            '**Generated**: 2026-11-30T17:17:23.924Z',
            '**Generated**: 2026-11-30T17:29:17.592Z',
            '**Generated**: 2026-11-30T19:13:11.335Z',
            '**Manifest Version**: 1.0',
            '',
        ].join('\n');
        writeFileSync(manifestFile, sevenStamps, 'utf-8');
        expect(countGeneratedStamps(readFileSync(manifestFile, 'utf-8'))).toBe(7);

        writeManifest(sampleData, manifestFile);
        expect(countGeneratedStamps(readFileSync(manifestFile, 'utf-8'))).toBe(1);

        writeManifest(sampleData, manifestFile);
        expect(countGeneratedStamps(readFileSync(manifestFile, 'utf-8'))).toBe(1);
    });

    test('writeManifest collapses a legacy timestamped file to one deterministic stamp with no ISO value', () => {
        const dir = mkdtempSync(join(tmpdir(), 'manifest-legacy-'));
        tmpDirs.push(dir);
        const manifestFile = join(dir, 'VERSION_MANIFEST.md');
        writeFileSync(
            manifestFile,
            '# VERSION_MANIFEST.md\n\n**Generated**: 2026-12-01T09:00:00.000Z\n**Manifest Version**: 1.0\n',
            'utf-8',
        );

        writeManifest(sampleData, manifestFile);
        const written = readFileSync(manifestFile, 'utf-8');
        expect(countGeneratedStamps(written)).toBe(1);
        expect(written).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/);
        expect(written).toContain('**Generated**: deterministic');
    });

    test('a second writeManifest over an already-identical file does not touch the bytes or the mtime (idempotence)', () => {
        const dir = mkdtempSync(join(tmpdir(), 'manifest-idempotent-'));
        tmpDirs.push(dir);
        const manifestFile = join(dir, 'VERSION_MANIFEST.md');

        const first = writeManifest(sampleData, manifestFile);
        const bytesAfterFirst = readFileSync(manifestFile, 'utf-8');
        expect(bytesAfterFirst).toBe(first);

        // Pin an unmistakable past mtime: a rewrite would replace it with "now",
        // so an unchanged mtime proves the no-op branch returned before any write.
        const past = new Date('2020-01-02T03:04:05.000Z');
        utimesSync(manifestFile, past, past);
        const mtimeBefore = statSync(manifestFile).mtime.getTime();

        const second = writeManifest(sampleData, manifestFile);
        expect(second).toBe(first);
        expect(readFileSync(manifestFile, 'utf-8')).toBe(bytesAfterFirst);
        expect(statSync(manifestFile).mtime.getTime()).toBe(mtimeBefore);
    });
});

describe('platform parity counts and header-first script versions (T-20261218-002)', () => {
    test('workspace skills count their four mirrors in the all-mirrors parity numerator', () => {
        const rendered = renderManifest({
            agents: [],
            skills: [
                { name: 'mirrored', version: '1.0.0', status: 'active', location: 'skills/mirrored/SKILL.md', platform: 'workspace', triggers: ['x'], owner: 'pm', mirrors: { claude: true, gemini: true, agents: true, codex: true } },
                { name: 'claude-only', version: '1.0.0', status: 'active', location: 'skills/claude-only/SKILL.md', platform: 'workspace', triggers: ['y'], owner: 'pm', mirrors: { claude: true, gemini: false, agents: false, codex: false } },
                { name: 'common-exempt', version: '1.0.0', status: 'active', location: 'templates/common/skills/common-exempt/SKILL.md', platform: 'common', triggers: ['z'], owner: 'pm' },
            ],
            scripts: [],
            commands: [
                { name: 'sync', file: '.claude/commands/sync.md', platform: 'all', skill_integration: 'sync' },
            ],
            driftIssues: [],
        });
        expect(rendered).toContain('**Commands with parity (gemini mirror)**: 1 / 1');
        expect(rendered).toContain('**Skills in all four mirrors**: 1 / 2');
        expect(rendered).toContain('**Skills in claude+gemini only (both)**: 0 / 2');
    });

    test('extractScriptVersion reads the header first (detect-backport mid-file marker class)', () => {
        const content = `#!/usr/bin/env bun\n/**\n * detect-backport.ts\n * @version 1.0.1\n *\n * @version 1.0.0\n */\n`;
        expect(extractScriptVersion(content)).toBe('1.0.1');
    });
});
