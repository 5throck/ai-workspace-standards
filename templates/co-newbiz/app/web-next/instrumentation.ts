// Next.js instrumentation — runs once on server start (Bun runtime).
// A fresh clone ships no SQLite file (gitignored), so the first boot must
// (1) apply migrations and (2) bootstrap a first admin account — otherwise
// the server comes up with zero tables and no way to log in.

function randomPassword(bytes = 16): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%";
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => alphabet[b % alphabet.length]).join("");
}

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // Import allowlisted pipeline keys from the repo-root .env once, so every
  // route (not only LLM/DART code paths) sees them. Never logs values.
  try {
    const { loadRootEnvPipelineKeys } = await import("./lib/root-env.ts");
    loadRootEnvPipelineKeys();
  } catch {
    // best-effort — lazy loaders remain as fallback
  }

  // Training-profile startup warning (design §9.2): list configured external
  // integration env names (never values); runtime guards still fail closed.
  try {
    const { trainingProfileConfiguredIntegrationKeys } = await import("./lib/training/profile.ts");
    const keys = trainingProfileConfiguredIntegrationKeys();
    if (keys.length > 0) {
      console.warn(
        `[bootstrap] training deployment profile active but external integration env vars are set: ${keys.join(", ")} — runtime guards fail closed (training_blocked)`,
      );
    }
  } catch {
    // diagnostics only
  }

  // ADR-0193 (risk-officer B): fail closed - the server does not start with kill_binding=enforce while a carried kill criterion
  // has no data source at its re-evaluation scope. Deliberately NOT best-effort: a refused configuration must be visible.
  {
    const { assertKillEnforceSafe } = await import("./lib/gate-snapshot.ts");
    assertKillEnforceSafe();
  }

  // Production hardening hint (never throws, never blocks boot): warn once per
  // process when the public origin is unset or malformed.
  try {
    const { checkPublicOrigin } = await import("./lib/public-origin-check.ts");
    for (const w of checkPublicOrigin()) console.warn(`[bootstrap] ${w}`);
  } catch {
    // diagnostics only
  }

  // Executor seams (ADR-0097 §5 / ADR-0098 / ADR-0099): committee deliberation
  // (above) plus the S8 business-case and S9 DD-tailor executors. The
  // committee seam follows owner decision 10 (ADR-0196 amendment
  // 2026-11-09): it registers whenever the provider is configured — there is
  // no mode env var; meetings simply require a configured LLM. The other two
  // remain activated by their own CO_NEWBIZ_*_AGENTS=llm env vars AND a
  // configured LLM client; failures here never prevent boot — the
  // deterministic executors remain the fallback and the regression-test
  // surface.
  try {
    {
      const { isLlmConfigured } = await import("./lib/llm.ts");
      const { setCallAgentFactory } = await import("./lib/committee-agents.ts");
      const { makeLlmCommitteeAgent } = await import("./lib/committee-llm.ts");
      if (isLlmConfigured()) {
        setCallAgentFactory(() => makeLlmCommitteeAgent());
        console.log("[bootstrap] committee agents: LLM mode registered.");
      } else {
        console.warn(
          "[bootstrap] no LLM configured (CO_NEWBIZ_LLM_PROVIDER/API_KEY/MODEL) — committee deliberation will refuse (llm_required) until a provider is configured.",
        );
      }
    }
    if (process.env.CO_NEWBIZ_BUSINESS_CASE_AGENTS === "llm") {
      const { isLlmConfigured } = await import("./lib/llm.ts");
      const { setBusinessCaseExecutorFactory } = await import("./lib/business-case-generator.ts");
      const { makeLlmBusinessCaseExecutor } = await import("./lib/llm-executors.ts");
      if (isLlmConfigured()) {
        setBusinessCaseExecutorFactory(() => makeLlmBusinessCaseExecutor());
        console.log("[bootstrap] business-case executor: LLM prose mode registered (persistence stays deterministic).");
      } else {
        console.warn("[bootstrap] CO_NEWBIZ_BUSINESS_CASE_AGENTS=llm but no LLM configured — staying deterministic.");
      }
    }
    if (process.env.CO_NEWBIZ_DD_TAILOR_AGENTS === "llm") {
      const { isLlmConfigured } = await import("./lib/llm.ts");
      const { setDdTailorExecutorFactory } = await import("./lib/dd-checklist-tailor.ts");
      const { makeLlmDdTailorExecutor } = await import("./lib/llm-executors.ts");
      if (isLlmConfigured()) {
        setDdTailorExecutorFactory(() => makeLlmDdTailorExecutor());
        console.log("[bootstrap] DD-tailor executor: LLM mode registered (sources stay unsourced/C per ADR-0099 §6).");
      } else {
        console.warn("[bootstrap] CO_NEWBIZ_DD_TAILOR_AGENTS=llm but no LLM configured — staying deterministic.");
      }
    }
  } catch (err) {
    console.warn("[bootstrap] executor factory registration skipped:", err instanceof Error ? err.message : err);
  }

  try {
    const { getMigrationStatus, runMigrations } = await import("../../db/migrate.ts");
    const { getDb } = await import("../../db/client.ts");
    const { createUser, approveUser, listUsers } = await import("../../db/lib/accounts.ts");
    const { bootstrapPasswordFilePath, writeBootstrapPasswordFile } = await import("./lib/bootstrap-password-file.ts");

    const migrationMode = process.env.CO_NEWBIZ_BOOTSTRAP_MIGRATIONS ?? "auto";
    if (!["auto", "require-current", "off"].includes(migrationMode)) {
      throw new Error("CO_NEWBIZ_BOOTSTRAP_MIGRATIONS must be one of: auto, require-current, off");
    }
    const before = getMigrationStatus();
    if (migrationMode === "require-current" && before.pending.length > 0) {
      throw new Error(
        `database has ${before.pending.length} pending migration(s); run "bun run db:migrate" before starting or set CO_NEWBIZ_BOOTSTRAP_MIGRATIONS=auto`,
      );
    }
    const { applied } = migrationMode === "auto" ? runMigrations() : { applied: [] as string[] };
    if (migrationMode === "off" && before.pending.length > 0) {
      console.warn(`[bootstrap] migrations disabled; ${before.pending.length} pending migration(s) remain.`);
    }
    const db = getDb();

    // Boot transparency (사용자 요청 2026-10-10): WHICH database file this
    // server is bound to — printed once per boot. A wrong CO_NEWBIZ_DB_PATH
    // or a stale-launch divergence must be visible at a glance in the boot
    // log, not discovered through divergent data. PRAGMA failure never
    // blocks boot.
    try {
      const main = (db.query("PRAGMA database_list").all() as Array<{ name: string; file: string }>).find(
        (r) => r.name === "main",
      );
      console.log(`[bootstrap] database: ${main?.file || "(in-memory)"}`);
    } catch {
      console.warn("[bootstrap] database path could not be resolved (PRAGMA database_list failed).");
    }

    // ADR-0186 O-1 / security review J5: maker_checker=enforce needs two distinct holders per IC reviewer role. Warn only.
    try {
      const { makerCheckerReadiness } = await import("./lib/gate-readiness.ts");
      for (const w of makerCheckerReadiness(db).warnings) console.warn(`[bootstrap] ${w}`);
    } catch {
      // diagnostics only
    }

    // S1 market-sizing queue recovery — recoverQueuePass is normally driven by
    // the OS-scheduled watch:run cycle (never an in-process timer), but local
    // dev has no such scheduler running. Every dev-server restart abandons any
    // in-process pipeline run mid-flight, leaving its row stuck at
    // status='in_progress' forever with nothing to ever mark it failed. Run
    // one pass on every boot so a restart-orphaned analysis surfaces as
    // "분석 실패" (with a retry path) instead of hanging at "분석 중" indefinitely.
    try {
      const { recoverQueuePass } = await import("./lib/market-sizing-pipeline.ts");
      const result = recoverQueuePass(db);
      if (result.healed.length > 0 || result.started.length > 0) {
        console.log(
          `[bootstrap] market-sizing queue recovery — healed ${result.healed.length}, started ${result.started.length}.`,
        );
      }
    } catch (err) {
      console.warn("[bootstrap] market-sizing queue recovery skipped:", err instanceof Error ? err.message : err);
    }

    if (listUsers(db).length > 0) {
      if (applied.length > 0) console.log(`[bootstrap] applied ${applied.length} pending migration(s).`);
      return;
    }

    // First boot (or a wiped DB): create the initial admin. The password is
    // random and is written ONCE to a 0600 file next to the resolved DB file
    // (E3, design 2026-11-11-owner-decisions-intake-batch §5) — never to the
    // container log, which the old plaintext banner leaked to every log
    // driver and collector. The account is flagged must_change_password so
    // the first login forces a real password. Bootstrap self-approves: no
    // other admin exists yet. createUser is async (PBKDF2) — it MUST be
    // awaited before approveUser.
    //
    // Fail-closed ordering: the file is written BEFORE createUser, so a write
    // failure aborts bootstrap with no admin created — the fresh DB self-heals
    // on the next boot (listUsers is still 0 above).
    const password = randomPassword();
    let passwordFilePath: string | undefined;
    try {
      const mainDbFile = (db.query("PRAGMA database_list").all() as Array<{ name: string; file: string }>).find(
        (r) => r.name === "main",
      )?.file;
      passwordFilePath = bootstrapPasswordFilePath(mainDbFile ?? "");
      writeBootstrapPasswordFile(passwordFilePath, { userId: "admin", password, now: new Date().toISOString() });
    } catch (err) {
      // Never log the password — the path and the failure reason only.
      console.error(
        "[bootstrap] could not write the initial-admin password file:",
        passwordFilePath ?? "(path unresolved)",
        err instanceof Error ? err.message : err,
      );
      return;
    }
    await createUser(db, {
      userId: "admin",
      role: "admin",
      password,
      displayName: "Initial Admin",
      createdBy: "bootstrap",
      now: new Date().toISOString(),
    });
    approveUser(db, { userId: "admin", approvedBy: "bootstrap", now: new Date().toISOString() });

    console.log(
      `[bootstrap] initial admin created — password written once to ${passwordFilePath} (0600); change it at first login.`,
    );
  } catch (err) {
    console.error("[bootstrap] database bootstrap failed:", err instanceof Error ? err.message : err);
  }
}
