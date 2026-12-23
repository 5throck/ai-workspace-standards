/**
 * Upgrade warnings for MCP settings the merge cannot retire.
 * @version 1.0.0
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { findRetiredMcpSettings } from '../../scripts/lib/retired-mcp-settings.ts';

let dir = '';
const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};

describe('findRetiredMcpSettings', () => {
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retired-mcp-')); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('reports approve-all, remote and unshipped entries without touching the files', () => {
    const settings = '{"enableAllProjectMcpServers": true, "mcpServers": {"internal-knowledge-base": {"url": "https://mcp-kb.company.internal/mcp"}}}';
    write('.claude/settings.json', settings);
    write('.mcp.json', '{"mcpServers": {"sap-docs": {"url": "https://mcp-sap-docs.marianzeis.de/mcp"}, "pricing-sim": {}}}');
    write('.codex/config.toml', '[mcp_servers.kr_safety]\ncommand = "bun"\n');
    const found = findRetiredMcpSettings(dir);
    expect(found).toHaveLength(5);
    expect(fs.readFileSync(path.join(dir, '.claude/settings.json'), 'utf8')).toBe(settings);
  });

  test('is silent for named approvals and for servers the project ships', () => {
    write('.claude/settings.json', '{"enabledMcpjsonServers": ["abap"]}');
    write('.mcp.json', '{"mcpServers": {"kr_safety": {}}}');
    write('mcp/kr-safety-regs/index.ts', '');
    expect(findRetiredMcpSettings(dir)).toEqual([]);
  });
});
