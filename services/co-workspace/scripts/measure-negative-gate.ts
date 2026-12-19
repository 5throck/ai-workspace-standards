#!/usr/bin/env bun
/**
 * Negative-access timing measurement (2026-12-19 UI design, "Negative access gate":
 * "For timing, send at least 200 requests per class and find no statistically significant
 * difference (two-sided, α = 0.05)").
 *
 * OPT-IN operator/pilot script — NOT part of the default test suite (timing tests flake
 * in shared CI). It boots an in-process gateway over throwaway fixtures and measures four
 * classes of admin/Atlas requests:
 *
 *   A. signed-in non-admin → existing target        (uniform 403)
 *   B. signed-in non-admin → nonexistent target     (uniform 403)
 *   C. signed-out          → existing target        (401)
 *   D. signed-out          → nonexistent target     (401)
 *
 * Checks (exit 1 on any failure):
 *   1. identity: within each pair (A≈B, C≈D) status, body and content-type are byte-equal
 *      and the denial is the uniform body — an existence signal is an access leak;
 *   2. timing: two-sided Mann-Whitney U rank test (normal approximation, α = 0.05)
 *      between existing and nonexistent targets inside each pair shows no significant
 *      latency difference — rank-based so a single GC/scheduling blip cannot create a
 *      false signal the way a Welch t-test on raw means would.
 *
 * Usage: bun services/co-workspace/scripts/measure-negative-gate.ts [--n 200] [--alpha 0.05]
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config";
import { handleRequest } from "../src/server";
import { createState } from "../src/state";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const N = Math.max(50, Number(arg("n", "200")) || 200);
const ALPHA = Number(arg("alpha", "0.05")) || 0.05;
const WARMUP = 25;

const root = mkdtempSync(join(tmpdir(), "gw-negative-gate-"));
const ws = join(root, "ws");
mkdirSync(join(ws, "templates", "co-architect"), { recursive: true });
mkdirSync(join(ws, "docs"), { recursive: true });
writeFileSync(join(ws, "templates", "co-architect", "variant.json"), JSON.stringify({ name: "co-architect", version: "0.1.0", status: "stable", hub: { role: "consumer", consumes: [] } }));
writeFileSync(join(ws, "docs", "workspace-schema.json"), JSON.stringify({ hub_topology: { hubs: [], entries: [] } }));
const state = createState(
  loadConfig({
    CO_WORKSPACE_DATA_DIR: join(root, "data"),
    CO_WORKSPACE_WORKSPACE_DIR: ws,
    CO_WORKSPACE_VARIANTS: "co-architect",
    CO_WORKSPACE_LOGIN_REQUIRED: "false",
    CO_WORKSPACE_ATLAS_ENABLED: "true",
  }),
);
const alice = state.users.createUser({ email: "gate-alice@m.test", name: "Alice", password: "password-1", role: "user" })!;
const userTok = state.users.createSession(alice.id);
const bob = state.users.createUser({ email: "gate-bob@m.test", name: "Bob", password: "password-1", role: "user" })!;
const bobTok = state.users.createSession(bob.id);
state.registry.upsert({
  tenantId: "gate-exist-1",
  variant: "co-architect",
  status: "ready",
  createdAt: new Date().toISOString(),
  projectDir: join(root, "p"),
  hermesHome: join(root, "h"),
  sessions: 0,
  inputTokens: 0,
  outputTokens: 0,
  ownerPrincipal: alice.principal,
});

// Same-length ids on purpose: URL parsing/string cost must be identical between classes
// so only target-dependent handling (there is none — the gate denies before lookup) can
// differ. Tenant "gate-exist-1" exists; "gate-ghost-1" does not.
const EXISTING = "/admin/atlas/tenants/gate-exist-1/support";
const NONEXISTENT = "/admin/atlas/tenants/gate-ghost-1/support";

async function one(path: string, token: string | null): Promise<{ ms: number; status: number; body: string; type: string }> {
  const headers: Record<string, string> = {};
  if (token) headers.cookie = `gw_session=${token}`;
  const t0 = performance.now();
  const res = await handleRequest(state, new Request(`http://127.0.0.1${path}`, { headers }));
  const body = await res.text();
  const ms = performance.now() - t0;
  return { ms, status: res.status, body, type: res.headers.get("content-type") ?? "" };
}

/** Interleaved, order-parity-counterbalanced sampling: A and B alternate within each
 * iteration (even i: A then B; odd i: B then A) so warm-up drift and scheduling noise
 * cancel instead of loading onto one class. */
async function samplePair(
  token: string | null,
): Promise<{ a: Array<{ ms: number; status: number; body: string; type: string }>; b: Array<{ ms: number; status: number; body: string; type: string }> }> {
  for (let i = 0; i < WARMUP; i++) {
    await one(EXISTING, token);
    await one(NONEXISTENT, token);
  }
  const a: Array<{ ms: number; status: number; body: string; type: string }> = [];
  const b: Array<{ ms: number; status: number; body: string; type: string }> = [];
  for (let i = 0; i < N; i++) {
    if (i % 2 === 0) {
      a.push(await one(EXISTING, token));
      b.push(await one(NONEXISTENT, token));
    } else {
      b.push(await one(NONEXISTENT, token));
      a.push(await one(EXISTING, token));
    }
  }
  return { a, b };
}

function identical(samples: Array<{ status: number; body: string; type: string }>): boolean {
  const first = samples[0]!;
  return samples.every((s) => s.status === first.status && s.body === first.body && s.type === first.type);
}

// Two-sided Mann-Whitney U (rank-sum, normal approximation with tie + continuity
// correction): robust to latency outliers/GC blips that drag a Welch t-test on raw means.
function normalCdf(z: number): number {
  // Abramowitz & Stegun 26.2.17-style rational approximation of the standard normal CDF.
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

function mannWhitney(a: number[], b: number[]): { u: number; z: number; p: number } {
  const items = [...a.map((v) => ({ v, g: 0 })), ...b.map((v) => ({ v, g: 1 }))].sort((x, y) => x.v - y.v);
  const n1 = a.length;
  const n2 = b.length;
  const N = n1 + n2;
  let rankSum1 = 0;
  let tieSum = 0;
  let i = 0;
  while (i < N) {
    let j = i;
    while (j + 1 < N && items[j + 1]!.v === items[i]!.v) j++;
    const avgRank = (i + j + 2) / 2; // 1-based average rank
    const t = j - i + 1;
    tieSum += t * t * t - t;
    for (let k = i; k <= j; k++) if (items[k]!.g === 0) rankSum1 += avgRank;
    i = j + 1;
  }
  const u1 = rankSum1 - (n1 * (n1 + 1)) / 2;
  const mu = (n1 * n2) / 2;
  const sigma = Math.sqrt((n1 * n2 / 12) * (N + 1 - tieSum / (N * (N - 1))));
  const z = sigma === 0 ? 0 : (u1 - mu) / sigma;
  const p = Math.max(0, Math.min(1, 2 * (1 - normalCdf(Math.abs(z)))));
  return { u: Math.min(u1, n1 * n2 - u1), z, p };
}

const nonAdmin = await samplePair(bobTok);
const signedOut = await samplePair(null);
const classes = {
  nonAdminExisting: nonAdmin.a,
  nonAdminNonexistent: nonAdmin.b,
  signedOutExisting: signedOut.a,
  signedOutNonexistent: signedOut.b,
};

let failed = 0;
const check = (label: string, ok: boolean, detail: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${label} — ${detail}`);
  if (!ok) failed++;
};

// 1. identity + uniform body
const nonAdminBody = JSON.stringify({ error: "forbidden" }, null, 2);
check(
  "non-admin existing vs nonexistent are byte-identical",
  identical(classes.nonAdminExisting) && identical(classes.nonAdminNonexistent) &&
    classes.nonAdminExisting[0]!.status === 403 && classes.nonAdminExisting[0]!.body === nonAdminBody &&
    classes.nonAdminExisting[0]!.body === classes.nonAdminNonexistent[0]!.body,
  `status=${classes.nonAdminExisting[0]!.status} body=${classes.nonAdminExisting[0]!.body.replace(/\s+/g, " ")}`,
);
check(
  "signed-out existing vs nonexistent are byte-identical 401",
  identical(classes.signedOutExisting) && identical(classes.signedOutNonexistent) &&
    classes.signedOutExisting[0]!.status === 401 && classes.signedOutExisting[0]!.body === classes.signedOutNonexistent[0]!.body,
  `status=${classes.signedOutExisting[0]!.status}`,
);

// 2. timing significance (two-sided Welch t-test, α)
for (const [label, a, b] of [
  ["non-admin existing vs nonexistent", classes.nonAdminExisting.map((s) => s.ms), classes.nonAdminNonexistent.map((s) => s.ms)],
  ["signed-out existing vs nonexistent", classes.signedOutExisting.map((s) => s.ms), classes.signedOutNonexistent.map((s) => s.ms)],
] as Array<[string, number[], number[]]>) {
  const r = mannWhitney(a, b);
  const median = (xs: number[]) => {
    const sorted = [...xs].sort((x, y) => x - y);
    return sorted[Math.floor(sorted.length / 2)]!;
  };
  check(
    `timing ${label} (n=${N}/class, α=${ALPHA})`,
    r.p >= ALPHA,
    `median ${median(a).toFixed(3)}ms vs ${median(b).toFixed(3)}ms, U=${r.u.toFixed(1)}, z=${r.z.toFixed(2)}, p=${r.p.toFixed(4)}`,
  );
}

try {
  for (const s of [state.registry, state.turns, state.users, state.audit]) s.close();
} catch {
  /* best effort */
}
rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
process.exit(failed === 0 ? 0 : 1);
