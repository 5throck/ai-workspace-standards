import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dump } from 'js-yaml';
import {
  CURRENT_SCHEMA_VERSION,
  validateTicket,
  type Ticket,
} from '../../scripts/helpers/ticket-schema.ts';
import {
  createTicket,
  moveTicket,
  readTicket,
  setUpstreamResolution,
} from '../../scripts/helpers/ticket-store.ts';

// ── Schema: evidence?: string[] (design §3.1, test plan §7.11-13) ──────────────

const schemaBase = {
  schemaVersion: 1,
  id: 'T-20261206-001',
  kind: 'manual' as const,
  title: 'evidence shape',
  priority: 'normal' as const,
  status: 'review' as const,
  attempts: 0,
  created_at: '2026-12-06T09:00:00+09:00',
  history: [{ at: '2026-12-06T09:00:00+09:00', from: null, to: 'backlog' as const }],
  result: null,
  error: null,
};

describe('validateTicket evidence field (v1.15.0)', () => {
  test('accepts absence — the additive-optional contract', () => {
    const ticket = { ...schemaBase };
    expect('evidence' in ticket).toBe(false);
    expect(() => validateTicket(ticket)).not.toThrow();
  });

  test('accepts one entry', () => {
    const ticket = { ...schemaBase, evidence: ['bun test tests/unit/ticket-store.test.ts → 42 pass, 0 fail'] };
    expect(() => validateTicket(ticket)).not.toThrow();
  });

  test('accepts 20 entries at the 500-char boundary', () => {
    const ticket = { ...schemaBase, evidence: Array.from({ length: 20 }, (_, i) => `${i}:`.padEnd(500, 'x')) };
    expect(() => validateTicket(ticket)).not.toThrow();
  });

  test('rejects a non-array value', () => {
    const ticket = { ...schemaBase, evidence: 'not-an-array' };
    expect(() => validateTicket(ticket)).toThrow(/must be an array of 1-20 strings/);
  });

  test('rejects an empty array', () => {
    const ticket = { ...schemaBase, evidence: [] };
    expect(() => validateTicket(ticket)).toThrow(/1-20 entries/);
  });

  test('rejects 21 entries and the message names the 20-entry cap', () => {
    const ticket = { ...schemaBase, evidence: Array.from({ length: 21 }, (_, i) => `check ${i}`) };
    expect(() => validateTicket(ticket)).toThrow(/1-20 entries/);
  });

  test('rejects an empty-string entry', () => {
    const ticket = { ...schemaBase, evidence: [''] };
    expect(() => validateTicket(ticket)).toThrow(/evidence\[0\] must be a non-empty string/);
  });

  test('rejects a whitespace-only entry', () => {
    const ticket = { ...schemaBase, evidence: ['   '] };
    expect(() => validateTicket(ticket)).toThrow(/evidence\[0\] must be a non-empty string/);
  });

  test('rejects a 501-char entry and the message names the 500 cap', () => {
    const ticket = { ...schemaBase, evidence: ['x'.repeat(501)] };
    expect(() => validateTicket(ticket)).toThrow(/at most 500 chars/);
  });

  test('rejects a non-string entry', () => {
    const ticket = { ...schemaBase, evidence: [42] };
    expect(() => validateTicket(ticket)).toThrow(/evidence\[0\] must be a string/);
  });

  test('keeps CURRENT_SCHEMA_VERSION at 1 (no migration)', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
  });
});

// ── Store: MoveOptions.evidence (design §3.1, test plan §7.14-16) ─────────────

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ticket-evidence-store-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Drive a fresh ticket to `review` so a legal done transition is one call away. */
function ticketInReview(): Ticket {
  const created = createTicket(dir, { kind: 'manual', title: 'evidence target', priority: 'normal' });
  moveTicket(dir, created.id, 'waiting');
  moveTicket(dir, created.id, 'running');
  return moveTicket(dir, created.id, 'review');
}

describe('moveTicket evidence persistence (v1.23.0)', () => {
  test('round-trips evidence through readTicket on a done transition', () => {
    const t = ticketInReview();
    moveTicket(dir, t.id, 'done', {
      result: 'closed',
      evidence: ['bun test → 42 pass', 'bun scripts/ticket.ts doctor → 0 unresolved citations'],
    });
    const read = readTicket(dir, t.id);
    expect(read.evidence).toEqual([
      'bun test → 42 pass',
      'bun scripts/ticket.ts doctor → 0 unresolved citations',
    ]);
    expect(read.result).toBe('closed');
  });

  test('trims outer whitespace on write, preserving order and internal text', () => {
    const t = ticketInReview();
    moveTicket(dir, t.id, 'done', { result: 'closed', evidence: ['  check a → pass  ', 'check b → pass'] });
    expect(readTicket(dir, t.id).evidence).toEqual(['check a → pass', 'check b → pass']);
  });

  test('writes no evidence key when the option is omitted', () => {
    const t = ticketInReview();
    moveTicket(dir, t.id, 'done', { result: 'closed' });
    expect('evidence' in readTicket(dir, t.id)).toBe(false);
  });

  test('ignores evidence on a non-done transition (store-level forward compatibility)', () => {
    const created = createTicket(dir, { kind: 'manual', title: 'not done', priority: 'normal' });
    moveTicket(dir, created.id, 'waiting', { evidence: ['should not be written'] });
    expect('evidence' in readTicket(dir, created.id)).toBe(false);
  });
});

// ── Library closeout: setUpstreamResolution evidence (amendment §13.2-§13.3) ──

/** Hand-writes a valid upstream ticket parked at `review`, one hop from done. */
function upstreamTicketInReview(id: string): Ticket {
  const t: Ticket = {
    schemaVersion: 1,
    id,
    kind: 'manual',
    title: `Upstream report from ${id}`,
    priority: 'normal',
    status: 'review',
    attempts: 0,
    created_at: '2026-12-06T09:00:00+09:00',
    history: [
      { at: '2026-12-06T09:00:00+09:00', from: null, to: 'backlog' },
      { at: '2026-12-06T09:00:01+09:00', from: 'backlog', to: 'waiting' },
      { at: '2026-12-06T09:00:02+09:00', from: 'waiting', to: 'review' },
    ],
    result: null,
    error: null,
    upstream: {
      project: 'co-test',
      variant: 'co-test',
      template_version: '0.8.3',
      source: 'project/co-test',
      trust: 'untrusted',
      suspected_layer: 'L2',
      symptom: 'AGENTS.md skill table drifts from the SKILL.md frontmatter after every sync run.',
      affected_paths: ['skills/SKILLS.md'],
      triage: 'ready',
      flagged: false,
      triage_reasons: [],
      dedupe_key: 'b'.repeat(64),
      duplicates: [],
    },
  } as Ticket;
  writeFileSync(join(dir, `${id}.yaml`), dump(t), 'utf-8');
  return t;
}

describe('setUpstreamResolution completion evidence (v1.25.0)', () => {
  test('records the resolution outcome and PR URL without a caller argument', () => {
    upstreamTicketInReview('U-20261206-301');
    const t = setUpstreamResolution(
      dir,
      'U-20261206-301',
      { outcome: 'fixed', summary: 'Landed.', pr_url: 'https://example.com/pr/7' },
      'Landed.',
    );
    expect(t.status).toBe('done');
    expect(t.evidence).toEqual([
      'upstream resolution --outcome fixed → resolution recorded',
      'upstream resolution pr_url → https://example.com/pr/7',
    ]);
  });

  test('omits the PR URL entry when the resolution carries none', () => {
    upstreamTicketInReview('U-20261206-302');
    const t = setUpstreamResolution(
      dir,
      'U-20261206-302',
      { outcome: 'rejected', summary: 'Works as designed.' },
      'Works as designed.',
    );
    expect(t.evidence).toEqual(['upstream resolution --outcome rejected → resolution recorded']);
  });

  test('preserves evidence already on the ticket (forced reopen) and caps at 20 entries', () => {
    const seeded = upstreamTicketInReview('U-20261206-303');
    const existing = Array.from({ length: 20 }, (_, i) => `prior check ${i} → pass`);
    writeFileSync(join(dir, `${seeded.id}.yaml`), dump({ ...seeded, evidence: existing }), 'utf-8');
    const t = setUpstreamResolution(
      dir,
      'U-20261206-303',
      { outcome: 'duplicate', summary: 'Same as U-20261206-001.' },
      'Same as U-20261206-001.',
    );
    expect(t.evidence).toHaveLength(20);
    expect(t.evidence?.at(-1)).toBe('upstream resolution --outcome duplicate → resolution recorded');
    expect(t.evidence).not.toContain('prior check 0 → pass');
    expect(t.evidence).toContain('prior check 19 → pass');
  });
});

// ── CLI: --evidence, TICKET_EVIDENCE_MODE, show, doctor (test plan §7.1-10) ──

const ticketCli = join(import.meta.dir, '..', '..', 'scripts', 'ticket.ts');

/** TICKET_EVIDENCE_MODE is deleted unless explicitly set, so the default-enforce
 * cases cannot inherit the runner's environment. */
function cliEnv(root: string, mode?: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  delete env.TICKET_EVIDENCE_MODE;
  if (mode !== undefined) env.TICKET_EVIDENCE_MODE = mode;
  env.TICKET_WORKSPACE_ROOT = root;
  return env;
}

function runCli(args: string[], root: string, mode?: string) {
  const proc = Bun.spawnSync(['bun', ticketCli, ...args], {
    env: cliEnv(root, mode),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
}

function seedTicket(root: string, id: string, overrides: Partial<Ticket> = {}): void {
  const gov = join(root, 'tickets', 'governance');
  mkdirSync(gov, { recursive: true });
  const ticket: Ticket = {
    schemaVersion: 1,
    id,
    kind: 'manual',
    title: 'seeded ticket',
    priority: 'normal',
    status: 'review',
    attempts: 0,
    created_at: '2026-12-06T09:00:00+09:00',
    history: [
      { at: '2026-12-06T09:00:00+09:00', from: null, to: 'backlog' },
      { at: '2026-12-06T09:00:01+09:00', from: 'backlog', to: 'waiting' },
      { at: '2026-12-06T09:00:02+09:00', from: 'waiting', to: 'running' },
      { at: '2026-12-06T09:00:03+09:00', from: 'running', to: 'review' },
    ],
    result: null,
    error: null,
    ...overrides,
  };
  writeFileSync(join(gov, `${id}.yaml`), dump(ticket), 'utf-8');
}

function seedDoneTicket(root: string, id: string, extra: Partial<Ticket> = {}): void {
  seedTicket(root, id, {
    status: 'done',
    history: [{ at: '2026-12-06T09:00:04+09:00', from: 'review', to: 'done' }],
    result: 'closed',
    ...extra,
  });
}

function ticketFile(root: string, id: string): string {
  return join(root, 'tickets', 'governance', `${id}.yaml`);
}

describe('ticket.ts move --evidence (CLI)', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ticket-evidence-cli-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test('enforce (default, T-20261214-004): a done transition without evidence is refused', () => {
    seedTicket(root, 'T-20261206-100');
    const before = readFileSync(ticketFile(root, 'T-20261206-100'), 'utf-8');
    const r = runCli(['move', 'T-20261206-100', 'done', '--result', 'closed'], root);
    expect(r.code).toBe(1);
    expect(r.err).toContain('TICKET_EVIDENCE_MODE=enforce');
    expect(r.err).toContain('--force does not bypass this');
    expect(readFileSync(ticketFile(root, 'T-20261206-100'), 'utf-8')).toBe(before);
    expect(readTicket(join(root, 'tickets', 'governance'), 'T-20261206-100').status).toBe('review');
  });

  test('shadow (explicit override): a done transition without evidence proceeds with one advisory line', () => {
    seedTicket(root, 'T-20261206-101');
    const r = runCli(['move', 'T-20261206-101', 'done', '--result', 'closed'], root, 'shadow');
    expect(r.code).toBe(0);
    expect(r.err).toContain('[ticket] done without evidence: T-20261206-101');
    expect(r.err).toContain('would be refused under TICKET_EVIDENCE_MODE=enforce');
    expect(readFileSync(ticketFile(root, 'T-20261206-101'), 'utf-8')).not.toContain('evidence:');
    expect(readTicket(join(root, 'tickets', 'governance'), 'T-20261206-101').status).toBe('done');
  });

  test('shadow with two --evidence flags: persists in order and show renders the block', () => {
    seedTicket(root, 'T-20261206-102');
    const moved = runCli(
      ['move', 'T-20261206-102', 'done', '--result', 'closed', '--evidence', 'check one → pass', '--evidence', 'check two → pass'],
      root,
      'shadow',
    );
    expect(moved.code).toBe(0);
    expect(moved.err).not.toContain('done without evidence');
    expect(readTicket(join(root, 'tickets', 'governance'), 'T-20261206-102').evidence).toEqual([
      'check one → pass',
      'check two → pass',
    ]);
    const shown = runCli(['show', 'T-20261206-102'], root);
    expect(shown.code).toBe(0);
    expect(shown.out).toContain('Evidence:');
    expect(shown.out).toContain('- check one → pass');
    expect(shown.out).toContain('- check two → pass');
    expect(shown.out.indexOf('- check one → pass')).toBeLessThan(shown.out.indexOf('- check two → pass'));
  });

  test('enforce: refuses a done transition without evidence and leaves the ticket untouched', () => {
    seedTicket(root, 'T-20261206-103');
    const before = readFileSync(ticketFile(root, 'T-20261206-103'), 'utf-8');
    const r = runCli(['move', 'T-20261206-103', 'done', '--result', 'closed'], root, 'enforce');
    expect(r.code).toBe(1);
    expect(r.err).toContain('TICKET_EVIDENCE_MODE=enforce');
    expect(r.err).toContain('--force does not bypass this');
    expect(readFileSync(ticketFile(root, 'T-20261206-103'), 'utf-8')).toBe(before);
  });

  test('enforce: --force does not bypass the missing-evidence refusal', () => {
    seedTicket(root, 'T-20261206-104');
    const r = runCli(['move', 'T-20261206-104', 'done', '--result', 'closed', '--force'], root, 'enforce');
    expect(r.code).toBe(1);
    expect(r.err).toContain('TICKET_EVIDENCE_MODE=enforce');
    expect(readTicket(join(root, 'tickets', 'governance'), 'T-20261206-104').status).toBe('review');
  });

  test('enforce with evidence: succeeds and show renders the block', () => {
    seedTicket(root, 'T-20261206-105');
    const r = runCli(
      ['move', 'T-20261206-105', 'done', '--result', 'closed', '--evidence', 'bun test → 3 pass'],
      root,
      'enforce',
    );
    expect(r.code).toBe(0);
    const shown = runCli(['show', 'T-20261206-105'], root);
    expect(shown.out).toContain('- bun test → 3 pass');
  });

  test('a bare --evidence is a usage error', () => {
    seedTicket(root, 'T-20261206-106');
    const r = runCli(['move', 'T-20261206-106', 'done', '--result', 'closed', '--evidence'], root);
    expect(r.code).toBe(1);
    expect(r.err).toContain('--evidence requires a value');
  });

  test('a bare --evidence is refused under enforce mode too', () => {
    seedTicket(root, 'T-20261206-113');
    const r = runCli(['move', 'T-20261206-113', 'done', '--result', 'closed', '--evidence'], root, 'enforce');
    expect(r.code).toBe(1);
    expect(r.err).toContain('--evidence requires a value');
    expect(readTicket(join(root, 'tickets', 'governance'), 'T-20261206-113').status).toBe('review');
  });

  test('inline --evidence=<text> is a loud usage error in both modes (never silently dropped)', () => {
    seedTicket(root, 'T-20261206-114');
    seedTicket(root, 'T-20261206-115');
    for (const [mode, id] of [['shadow', 'T-20261206-114'], ['enforce', 'T-20261206-115']] as const) {
      const r = runCli(['move', id, 'done', '--result', 'closed', '--evidence=check → pass'], root, mode);
      expect(r.code).toBe(1);
      expect(r.err).toContain('--evidence does not take an inline value');
      expect(readTicket(join(root, 'tickets', 'governance'), id).status).toBe('review');
    }
  });

  test('a whitespace-only entry is a usage error', () => {
    seedTicket(root, 'T-20261206-107');
    const r = runCli(['move', 'T-20261206-107', 'done', '--result', 'closed', '--evidence', '   '], root);
    expect(r.code).toBe(1);
    expect(r.err).toContain('--evidence[1] must be a non-empty string');
  });

  test('an entry over 500 chars is a usage error', () => {
    seedTicket(root, 'T-20261206-108');
    const r = runCli(['move', 'T-20261206-108', 'done', '--result', 'closed', '--evidence', 'x'.repeat(501)], root);
    expect(r.code).toBe(1);
    expect(r.err).toContain('at most 500 chars');
  });

  test('more than 20 entries is a usage error', () => {
    seedTicket(root, 'T-20261206-109');
    const args = ['move', 'T-20261206-109', 'done', '--result', 'closed'];
    for (let i = 0; i < 21; i++) args.push('--evidence', `check ${i} → pass`);
    const r = runCli(args, root);
    expect(r.code).toBe(1);
    expect(r.err).toContain('at most 20 entries');
  });

  test('--evidence on a non-done transition is a usage error in both modes', () => {
    seedTicket(root, 'T-20261206-110');
    seedTicket(root, 'T-20261206-111');
    for (const mode of ['shadow', 'enforce']) {
      const id = mode === 'shadow' ? 'T-20261206-110' : 'T-20261206-111';
      const r = runCli(['move', id, 'waiting', '--evidence', 'check → pass'], root, mode);
      expect(r.code).toBe(1);
      expect(r.err).toContain('--evidence is only valid on a done transition');
    }
  });

  test('an unrecognised TICKET_EVIDENCE_MODE fails loudly, naming shadow|enforce', () => {
    seedTicket(root, 'T-20261206-112');
    const r = runCli(['move', 'T-20261206-112', 'done', '--result', 'closed'], root, 'bogus');
    expect(r.code).toBe(1);
    expect(r.err).toContain('shadow|enforce');
    expect(readTicket(join(root, 'tickets', 'governance'), 'T-20261206-112').status).toBe('review');
  });
});

describe('ticket.ts doctor completion-evidence arm', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ticket-evidence-doctor-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test('reports an evidence-less done ticket, skips one with evidence and an upstream-resolved one', () => {
    seedDoneTicket(root, 'T-20261206-201');
    seedDoneTicket(root, 'T-20261206-202', { evidence: ['bun test → 1 pass'] });
    seedDoneTicket(root, 'U-20261206-001', {
      upstream: {
        project: 'co-test',
        variant: 'co-test',
        template_version: '0.8.3',
        source: 'project/co-test',
        trust: 'untrusted',
        suspected_layer: 'L2',
        symptom: 'The resolved closeout carries its own structured evidence block.',
        affected_paths: ['scripts/ticket.ts'],
        triage: 'inbox',
        flagged: false,
        triage_reasons: [],
        dedupe_key: 'd'.repeat(64),
        duplicates: [],
        resolution: { outcome: 'fixed', summary: 'Landed.', pr_url: 'https://example.com/pr/1' },
      },
    });
    const gov = join(root, 'tickets', 'governance');
    const before = Object.fromEntries(
      readdirSync(gov).map((f) => [f, readFileSync(join(gov, f), 'utf-8')]),
    );

    const r = runCli(['doctor'], root);
    expect(r.code).toBe(0);
    expect(r.out).toContain('Done tickets without completion evidence (1 of 3 done)');
    expect(r.out).toContain('T-20261206-201');
    expect(r.out).not.toContain('T-20261206-202');
    expect(r.out).not.toContain('U-20261206-001');
    expect(r.out).toContain('move <id> done --result');

    // Report-only: doctor never mutates the store.
    const after = Object.fromEntries(
      readdirSync(gov).map((f) => [f, readFileSync(join(gov, f), 'utf-8')]),
    );
    expect(after).toEqual(before);
  });

  test('a ticket closed through ticket.ts resolve carries evidence and doctor does not report it', () => {
    seedTicket(root, 'U-20261206-301', {
      status: 'review',
      upstream: {
        project: 'co-test',
        variant: 'co-test',
        template_version: '0.8.3',
        source: 'project/co-test',
        trust: 'untrusted',
        suspected_layer: 'L2',
        symptom: 'The upstream closeout must carry its own completion evidence.',
        affected_paths: ['scripts/ticket.ts'],
        triage: 'ready',
        flagged: false,
        triage_reasons: [],
        dedupe_key: 'c'.repeat(64),
        duplicates: [],
      },
    });
    const resolved = runCli(
      [
        'resolve',
        'U-20261206-301',
        '--outcome',
        'fixed',
        '--summary',
        'Landed in PR #9.',
        '--pr-url',
        'https://example.com/pr/9',
      ],
      root,
    );
    expect(resolved.code).toBe(0);
    const closed = readTicket(join(root, 'tickets', 'governance'), 'U-20261206-301');
    expect(closed.status).toBe('done');
    expect(closed.evidence).toEqual([
      'upstream resolution --outcome fixed → resolution recorded',
      'upstream resolution pr_url → https://example.com/pr/9',
    ]);

    const doc = runCli(['doctor'], root);
    expect(doc.code).toBe(0);
    expect(doc.out).not.toContain('U-20261206-301');
    expect(doc.out).toContain('No done tickets without completion evidence.');
  });

  test('prints the clean-arm line when every done ticket carries evidence', () => {
    seedDoneTicket(root, 'T-20261206-203', { evidence: ['bun test → 1 pass'] });
    const r = runCli(['doctor'], root);
    expect(r.code).toBe(0);
    expect(r.out).toContain('No done tickets without completion evidence.');
  });

  test('show resolves an ARCHIVED ticket and still renders its evidence block', () => {
    seedDoneTicket(root, 'T-20261206-204', { evidence: ['bun test → 7 pass', 'bun scripts/audit.ts → pass'] });
    const archived = runCli(['archive', '--apply', '--days', '0'], root);
    expect(archived.code).toBe(0);
    expect(existsSync(join(root, 'tickets', 'governance', 'T-20261206-204.yaml'))).toBe(false);
    expect(existsSync(join(root, 'tickets', 'governance', 'archive', 'T-20261206-204.yaml'))).toBe(true);

    const shown = runCli(['show', 'T-20261206-204'], root);
    expect(shown.code).toBe(0);
    expect(shown.out).toContain('Status: done');
    expect(shown.out).toContain('Evidence:');
    expect(shown.out).toContain('- bun test → 7 pass');
    expect(shown.out).toContain('- bun scripts/audit.ts → pass');
  });
});
