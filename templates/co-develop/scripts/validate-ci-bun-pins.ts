#!/usr/bin/env bun
// @version 1.1.0
// v1.1.0 (2026-12-01, T-20261201-010 — spec docs/designs/2026-12-01-test-alias-and-ssot-bun-pin-design.md):
//           accept the ADR-0109 toolchain-SSOT read-step expression
//           `${{ steps.toolchain.outputs.bun }}` without emitting false-positive
//           WARNs. Evaluates the resolved `toolchain.json` `bun` pin against the
//           same >= 1.4 floor (missing toolchain.json or missing/sub-1.4 bun key
//           fails closed). Legacy literal pins remain valid.
// v1.0.0 (2026-10-02, spec docs/designs/2026-10-02-ci-bun-pin-guard-design.md):
//           initial validator — fail-closed CI bun pin guard. The v0.8.3 template
//           sync reverted repo-local pins twice (co-design b91deef/719df64,
//           co-develop aa66d60/0af6738), turning main red with bun 1.3.14
//           "Unknown lockfile version" against lockfileVersion 2 bun.lock. This
//           makes the regression loud at audit time instead of cryptic at install
//           time.
// Provenance: adopted from Projects/co-design (original spec id
//           2026-10-02-ci-bun-pin-guard) by
//           docs/designs/2026-10-31-variant-asset-adoption-design.md (§3b).
//           Wiring here is the scripts/audit-variant.ts spawn (§3a), not a core
//           audit.ts patch — core scripts are standardized (COMMON-AGENTS).
// validate-ci-bun-pins.ts — CI workflow bun-version pins must parse the repo's bun.lock.
//
// Reads bun.lock's lockfileVersion. Under lockfileVersion >= 2, every
// non-comment `bun-version:` value in .github/workflows/*.yml (plus
// templates/common/.github/workflows when present) must resolve to bun >= 1.4 —
// the first release line that writes lockfileVersion 2 (verified: local bun
// 1.4.2 writes v2; CI bun 1.3.14 rejects it). `latest` fails unconditionally —
// on CI it has resolved to bun 1.3.14. Values that are not recognized
// semver/x-ranges (canary, nightly, "1.x") are WARN, not FAIL. lockfileVersion
// < 2 or a missing bun.lock is PASS-by-skip: there is no floor to enforce.
//
// Exit: 1 on any FAIL; 0 with WARNs. Repair: pin >= 1.4 and carry the
// LOCAL-PATCH marker (pm.md 1.3.0). Wired into the audit via
// scripts/audit-variant.ts (spawned as a variant hook section, spec §3a).
// Adjacent machinery: lib/ci-workflow-merge.ts (ADR-0094) guards the
// PROJECT-JOBS region at upgrade time in the workspace; this guards the pin
// lines at audit time.
// Design: docs/designs/2026-10-31-variant-asset-adoption-design.md (§3b).

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const MIN_BUN_FOR_LOCKFILE_V2 = { major: 1, minor: 4 } as const;
export const SSOT_BUN_EXPRESSION = '${{ steps.toolchain.outputs.bun }}';

/** Read the pinned `bun` string from `toolchain.json` at `root`, or null if absent/unreadable. */
export function readToolchainBunPin(root = '.'): string | null {
	const tcPath = join(root, 'toolchain.json');
	if (!existsSync(tcPath)) return null;
	try {
		const parsed = JSON.parse(readFileSync(tcPath, 'utf8')) as { bun?: unknown };
		return typeof parsed?.bun === 'string' && parsed.bun.trim().length > 0 ? parsed.bun.trim() : null;
	} catch {
		return null;
	}
}

/** Extract `lockfileVersion` from bun.lock text content; null when absent. */
export function parseLockfileVersion(content: string): number | null {
	const m = content.match(/"lockfileVersion"\s*:\s*(\d+)/);
	return m ? Number(m[1]) : null;
}

/**
 * Verdict for one `bun-version:` value against a bun.lock lockfileVersion.
 * 'ok' — the bun line parses the lockfile; 'fail' — it cannot (or is `latest`,
 * which has resolved to 1.3.x on CI); 'unknown' — unparseable/ambiguous spec,
 * report as WARN.
 *
 * When `rawValue` is the ADR-0109 SSOT expression (`${{ steps.toolchain.outputs.bun }}`),
 * `toolchainBunPin` (the `bun` value from `toolchain.json`) is evaluated against the
 * same floor — missing (`null`) fails closed, and omitting the 3rd arg treats the
 * expression form itself as valid for pure callers.
 */
export function evaluateBunPin(
	rawValue: string,
	lockfileVersion: number,
	toolchainBunPin?: string | null,
): 'ok' | 'fail' | 'unknown' {
	if (lockfileVersion < 2) return 'ok';
	const value = rawValue.trim().replace(/^["']|["']$/g, '');
	if (value === SSOT_BUN_EXPRESSION) {
		if (toolchainBunPin === undefined) return 'ok';
		if (toolchainBunPin === null) return 'fail';
		return evaluateBunPin(toolchainBunPin, lockfileVersion);
	}
	if (value === 'latest') return 'fail';
	const m = value.match(/^(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?$/);
	if (!m) return 'unknown';
	const major = Number(m[1]);
	if (major > MIN_BUN_FOR_LOCKFILE_V2.major) return 'ok';
	if (major < MIN_BUN_FOR_LOCKFILE_V2.major) return 'fail';
	// major === 1: a bare "1" or "1.x" cannot prove minor >= 1.4.
	if (m[2] === undefined || m[2] === 'x' || m[2] === '*') return 'unknown';
	const minor = Number(m[2]);
	if (minor > MIN_BUN_FOR_LOCKFILE_V2.minor) return 'ok';
	if (minor < MIN_BUN_FOR_LOCKFILE_V2.minor) return 'fail';
	return 'ok';
}

function scanWorkflows(
	dirs: readonly string[],
	lockfileVersion: number,
	toolchainBunPin: string | null,
): number {
	let checked = 0;
	let failures = 0;
	for (const dir of dirs) {
		if (!existsSync(dir)) continue;
		for (const item of readdirSync(dir)) {
			if (!item.endsWith('.yml') && !item.endsWith('.yaml')) continue;
			const wfPath = join(dir, item);
			const lines = readFileSync(wfPath, 'utf8').split('\n');
			for (let i = 0; i < lines.length; i++) {
				const line = lines[i];
				if (line.trimStart().startsWith('#')) continue;
				const m = line.match(/^\s*bun-version:\s*(.+?)\s*$/);
				if (!m) continue;
				checked++;
				const verdict = evaluateBunPin(m[1], lockfileVersion, toolchainBunPin);
				if (verdict === 'fail') {
					failures++;
					console.error(
						`FAIL: ${wfPath}:${i + 1}: bun-version "${m[1]}" cannot parse lockfileVersion ${lockfileVersion} — pin to >= ${MIN_BUN_FOR_LOCKFILE_V2.major}.${MIN_BUN_FOR_LOCKFILE_V2.minor} (in toolchain.json when using the SSOT expression) and carry the LOCAL-PATCH marker`,
					);
				} else if (verdict === 'unknown') {
					console.error(
						`WARN: ${wfPath}:${i + 1}: bun-version "${m[1]}" is not a recognized semver/x-range — review manually`,
					);
				}
			}
		}
	}
	if (failures > 0) {
		console.error(`❌ ${failures} incompatible CI bun pin(s) under lockfileVersion ${lockfileVersion}`);
		return 1;
	}
	console.log(
		`PASS: ${checked} bun pin(s) across workflow files are compatible with lockfileVersion ${lockfileVersion}`,
	);
	return 0;
}

function main(): number {
	const lockPath = 'bun.lock';
	if (!existsSync(lockPath)) {
		console.log('PASS: no bun.lock — no lockfile floor to enforce');
		return 0;
	}
	const lockfileVersion = parseLockfileVersion(readFileSync(lockPath, 'utf8'));
	if (lockfileVersion === null) {
		console.error('WARN: bun.lock present but lockfileVersion is unreadable — nothing enforced');
		return 0;
	}
	if (lockfileVersion < 2) {
		console.log(
			`PASS: bun.lock lockfileVersion ${lockfileVersion} is parseable by bun 1.3.x — no pin floor to enforce`,
		);
		return 0;
	}
	const toolchainBunPin = readToolchainBunPin('.');
	const dirs = ['.github/workflows'];
	if (existsSync(join('templates', 'common', '.github', 'workflows'))) {
		dirs.push(join('templates', 'common', '.github', 'workflows'));
	}
	return scanWorkflows(dirs, lockfileVersion, toolchainBunPin);
}

if (import.meta.main) {
	process.exit(main());
}
