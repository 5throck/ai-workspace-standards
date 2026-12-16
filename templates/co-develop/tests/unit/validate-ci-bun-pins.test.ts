import { describe, expect, test } from 'bun:test';
import {
	SSOT_BUN_EXPRESSION,
	evaluateBunPin,
	parseLockfileVersion,
	readToolchainBunPin,
} from '../../scripts/validate-ci-bun-pins';

describe('parseLockfileVersion', () => {
	test('reads the lockfileVersion header from bun.lock text', () => {
		expect(parseLockfileVersion('{\n  "lockfileVersion": 2,\n  "workspaces": {}\n}')).toBe(2);
		expect(parseLockfileVersion('{\n  "lockfileVersion": 1,\n}')).toBe(1);
	});

	test('returns null when the field is absent', () => {
		expect(parseLockfileVersion('{}')).toBeNull();
	});
});

describe('evaluateBunPin (lockfileVersion 2)', () => {
	test('accepts bun >= 1.4 specs', () => {
		for (const v of ['1.4', '1.4.2', '1.4.x', '1.5', '1.5.x', '2', '2.x', '2.0.1', '"1.4.2"']) {
			expect(evaluateBunPin(v, 2)).toBe('ok');
		}
	});

	test('rejects bun < 1.4 specs and latest', () => {
		for (const v of ['1.3.x', '1.3.14', '1.2.0', '1.0', 'latest']) {
			expect(evaluateBunPin(v, 2)).toBe('fail');
		}
	});

	test('ambiguous or floating specs are unknown (WARN, not FAIL)', () => {
		for (const v of ['1', '1.x', 'canary', 'nightly']) {
			expect(evaluateBunPin(v, 2)).toBe('unknown');
		}
	});
	test('accepts ADR-0109 SSOT expression when toolchain.json bun key is >= 1.4 and fails closed otherwise (T-20261201-010)', () => {
		expect(evaluateBunPin(SSOT_BUN_EXPRESSION, 2, '1.4.5')).toBe('ok');
		expect(evaluateBunPin(`"${SSOT_BUN_EXPRESSION}"`, 2, '1.4.5')).toBe('ok');
		expect(evaluateBunPin(SSOT_BUN_EXPRESSION, 2)).toBe('ok');
		expect(evaluateBunPin(SSOT_BUN_EXPRESSION, 2, null)).toBe('fail');
		expect(evaluateBunPin(SSOT_BUN_EXPRESSION, 2, '1.3.14')).toBe('fail');
		expect(evaluateBunPin(SSOT_BUN_EXPRESSION, 2, 'latest')).toBe('fail');
		expect(readToolchainBunPin('.')).toMatch(/^\d+\.\d+\.\d+$/);
	});
});

describe('evaluateBunPin (lockfileVersion < 2)', () => {
	test('imposes no floor — any spec passes', () => {
		for (const v of ['1.3.x', 'latest', 'canary']) {
			expect(evaluateBunPin(v, 1)).toBe('ok');
		}
	});
});
