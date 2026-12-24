// @version 1.6.0
// User-manual screenshot capture. Boots the E2E harness (isolated production
// build, throwaway SQLite DB, free port; never 7748/7749), seeds BOTH S1-S12
// demo chains (Brown Field M&A + Green Field) into that one DB, plus finished turn-engine
// committee meetings on the Brown Field deal (seed-committee-turn-demo.ts), logs in through
// the UI as the harness-generated analyst (and admin for admin screens), then
// walks docs/wiki/ko/capture-manifest.json and writes PNGs to
// docs/wiki/<locale>/images/<id>.png.
// v1.5.0 pins the requested locale cookie for localized UI captures (en/ja)
// and applies manifest locale operation overrides (steps/waitFor/scrollTo/crop).
//
// Read-only by construction: after login every non-GET /api request is aborted
// at the browser, and click steps refuse labels that look like writes unless the
// manifest marks the step `openOnly` (open a dialog, never submit it).
// Personal data: the user id (topbar, and the drawer utility group on phones) is hidden and e-mail-looking text is masked by
// injected CSS/JS before each shot. Credentials are generated per run, never printed.
//
// Usage:
//   bun run manual:capture                  all feasible captures
//   bun run manual:capture -- --list        print the manifest (id, status, url)
//   bun run manual:capture -- --only s4     only ids starting with the prefix (repeatable, comma ok)
//   bun run manual:capture -- --scenario bf-s1-s12 --locale en --out-dir docs/wiki/en
//   bun run manual:capture -- --scenario bf-practice-s4 --locale ja --manifest <path> --metadata-out <path>
// Scenario/locale metadata, configurable output/manifest paths and the locale
// sidecar document are documented in scripts/co-newbiz/capture-training.ts.
// With no flags the legacy behavior is unchanged (docs/wiki/ko, ko-KR, both
// showcase chains seeded, docs/wiki/ko/capture-manifest.json).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { REPO_ROOT, startApp } from "../../tests/scenarios/_support/harness.ts";
import { grantProjectLead } from "../../tests/scenarios/_support/deals.ts";
import { launchBrowser } from "../../tests/scenarios/_support/browser.ts";
import type { BrowserContext, Page } from "../../tests/scenarios/_support/playwright.ts";
import { getDb } from "../../db/client.ts";
import { applyTrainingScenario } from "../../app/web-next/lib/training/engine.ts";
import { computeTrainingPlan } from "../../app/web-next/lib/training/plan.ts";
import { isLocaleRegistered } from "../../app/web-next/lib/training/runs.ts";
import { seedGreenfieldS1ToS12Demo, seedS1ToS12Demo } from "./seed-s1-s12-demo.ts";
import { seedCommitteeTurnDemo } from "./seed-committee-turn-demo.ts";
import {
  buildCaptureMetadataDocument,
  localStorageManifest,
  matchesOnly,
  parseCaptureArgs,
  resolveCaptureMetadata,
  resolveCaptureOperations,
  resolveCapturePaths,
  resolveTrainingCapturePersona,
  scenarioCaptureAccountId,
  scenarioCaptureSeedPlan,
  type CaptureActor as Actor,
  type CaptureEntry as Capture,
  type CaptureManifest as Manifest,
  type CaptureStep as Step,
  type TrainingCapturePersona,
} from "./capture-training.ts";

const VIEWPORT = { width: 1440, height: 900 };
const MAX_BYTES = 250 * 1024;

function loadManifest(path: string): Manifest {
  return JSON.parse(readFileSync(path, "utf8")) as Manifest;
}

const WRITE_LABEL =
  /(저장|기록|확정|삭제|제출|승인|재분석|생성|등록|전송|적용|취소|종료|\b(?:save|delete|submit|approve|apply|cancel|close|confirm|create|register|send|generate|rerun|re-run)\b|保存|削除|送信|承認|確定|適用|取消|登録|生成)/i;
const ERROR_TEXT =
  /Application error|This page could not be found|Internal Server Error|Failed to fetch|문제가 발생했습니다|오류가 발생했습니다|권한이 없습니다|An unexpected error occurred|Something went wrong/;

/** Injected before each shot: no personal identifiers, no animations. */
const REDACT_CSS = `
.topbar-user,.sidebar-utility .topbar-user{visibility:hidden !important}
*,*::before,*::after{animation:none !important;transition:none !important;caret-color:transparent !important}
nextjs-portal{display:none !important}
`;

async function redact(page: Page): Promise<void> {
  await page.addStyleTag({ content: REDACT_CSS });
  await page.evaluate(() => {
    const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.nodeValue ?? "";
      if (email.test(t)) n.nodeValue = t.replace(email, "user@example.com");
      email.lastIndex = 0;
    }
    for (const el of Array.from(
      document.querySelectorAll<HTMLInputElement>('input[type="email"], input[autocomplete="username"]'),
    )) {
      if (el.value) el.value = "user@example.com";
    }
  });
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
  // Skeletons / loading text must be gone.
  await page
    .waitForFunction(
      () =>
        !document.querySelector(".skeleton, [aria-busy='true']") &&
        !/불러오는 중|로딩 중|Loading\.\.\.|読み込み中/.test(document.body.innerText),
      undefined,
      {
        timeout: 20_000,
      },
    )
    .catch(() => undefined);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
}

/** Fail loudly on login redirects and error pages. */
async function assertHealthy(page: Page, c: Capture, expectLogin: boolean): Promise<void> {
  const path = new URL(page.url()).pathname;
  if (!expectLogin && path.startsWith("/login")) throw new Error(`${c.id}: redirected to /login (session lost)`);
  const text = await page.evaluate(() => document.body.innerText.slice(0, 4000));
  const bad = text.match(ERROR_TEXT);
  if (bad) throw new Error(`${c.id}: error page detected ("${bad[0]}") at ${path}`);
}

async function optimise(file: string): Promise<number> {
  const req = createRequire(join(REPO_ROOT, "app", "web-next", "package.json"));
  type PngOpts = { compressionLevel?: number; effort?: number; palette?: boolean; quality?: number; colours?: number };
  const sharp = req("sharp") as (input: Buffer) => { png(o: PngOpts): { toBuffer(): Promise<Buffer> } };
  const input = readFileSync(file);
  let best = await sharp(input).png({ compressionLevel: 9, effort: 10 }).toBuffer();
  if (best.length > MAX_BYTES)
    best = await sharp(input)
      .png({ palette: true, quality: 90, compressionLevel: 9, effort: 10, colours: 256 })
      .toBuffer();
  if (best.length > MAX_BYTES)
    best = await sharp(input)
      .png({ palette: true, quality: 70, compressionLevel: 9, effort: 10, colours: 128 })
      .toBuffer();
  writeFileSync(file, best);
  return best.length;
}

function resolveUrl(pattern: string, ids: Record<string, string>): string {
  return pattern.replace(/\{(\w+)\}/g, (_m, k: string) => {
    const v = ids[k];
    if (!v) throw new Error(`unknown token {${k}} in ${pattern}`);
    return v;
  });
}

async function runStep(page: Page, step: Step, c: Capture): Promise<void> {
  if (step.click) {
    const loc = page.locator(step.click).first();
    await loc.waitFor({ state: "visible", timeout: 15_000 });
    const label = ((await loc.innerText().catch(() => "")) || (await loc.getAttribute("aria-label")) || "").trim();
    if (!step.openOnly && WRITE_LABEL.test(label))
      throw new Error(`${c.id}: refusing to click write-looking label "${label}"`);
    await loc.click();
    await settle(page);
  }
  if (step.fill) {
    const loc = page.locator(step.fill.selector).first();
    await loc.waitFor({ state: "visible", timeout: 15_000 });
    await loc.fill(step.fill.text);
  }
  if (step.waitFor) await page.locator(step.waitFor).first().waitFor({ state: "visible", timeout: 20_000 });
  if (step.scrollTo) await page.locator(step.scrollTo).first().scrollIntoViewIfNeeded();
}

async function newSession(
  browser: Awaited<ReturnType<typeof launchBrowser>>,
  intlTag: string,
  locale: string,
  baseUrl: string,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    locale: intlTag,
    colorScheme: "light",
  });
  // Pin the UI locale for the whole capture session (page/API negotiation).
  await context.addCookies([{ name: "NEXT_LOCALE", value: locale, url: baseUrl }]);
  await context.addInitScript(() => {
    try {
      localStorage.setItem("cn-theme", "light");
    } catch {
      /* ignore */
    }
  });
  return context;
}

/** Log in through the UI. Optionally capture the forced password-change page on the way. */
async function login(
  context: BrowserContext,
  baseUrl: string,
  userId: string,
  initial: string,
  onChangePage?: (page: Page) => Promise<void>,
): Promise<Page> {
  const page = await context.newPage();
  const idField = "#userId, input[name=userId], input[autocomplete=username]";
  await page.goto(`${baseUrl}/login`);
  await page.locator(idField).first().fill(userId);
  await page.locator("input[type=password]").first().fill(initial);
  await page.locator("form button[type=submit]").first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 });
  if (new URL(page.url()).pathname.startsWith("/password-change")) {
    if (onChangePage) await onChangePage(page);
    // Runtime-generated replacement; never printed.
    const next = `Zz9-${crypto.randomUUID().replace(/-/g, "").slice(0, 18)}!`;
    await page.locator("#currentPassword").fill(initial);
    await page.locator("#newPassword").fill(next);
    await page.locator("#confirmPassword").fill(next);
    await page.locator("form button[type=submit]").first().click();
    await page.waitForURL((u) => !u.pathname.startsWith("/password-change"), { timeout: 30_000 });
    if (new URL(page.url()).pathname.startsWith("/login")) {
      await page.locator(idField).first().fill(userId);
      await page.locator("input[type=password]").first().fill(next);
      await page.locator("form button[type=submit]").first().click();
      await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 });
    }
  }
  return page;
}

/** After login: abort every non-GET API call so a stray click can never write. */
async function lockReadOnly(context: BrowserContext): Promise<void> {
  await context.route("**/api/**", (route) => {
    const req = route.request();
    const method = req.method();
    if (method === "GET" || method === "HEAD") return route.continue();
    // Opening a stage materialises the deterministic AI 1st review (POST .../reviews); it only writes the throwaway DB.
    if (method === "POST" && /\/api\/(projects|opportunities)\/[^/]+\/reviews$/.test(new URL(req.url()).pathname))
      return route.continue();
    return route.abort("blockedbyclient");
  });
}

async function shoot(page: Page, c: Capture, imagesDir: string): Promise<number> {
  await redact(page);
  for (const sel of c.blur ?? []) {
    await page.addStyleTag({ content: `${sel}{filter:blur(6px) !important}` });
  }
  if (c.highlight) {
    await page.evaluate((sel) => {
      const el = document.querySelector<HTMLElement>(sel);
      if (el) el.style.outline = "3px solid #d92d20";
    }, c.highlight);
  }
  const file = join(imagesDir, c.file);
  if (c.crop) {
    const target = page.locator(c.crop).first();
    const box = await target.boundingBox();
    if (!box) throw new Error(`${c.id}: crop selector "${c.crop}" has no box`);
    // boundingBox() is viewport-relative. A fixed overlay (dialog) is clipped in viewport coordinates;
    // normal flow content is clipped in document coordinates (scroll offset added) on a full-page shot.
    const overlay = await target.evaluate((el) => {
      for (let n: Element | null = el; n; n = n.parentElement)
        if (getComputedStyle(n).position === "fixed") return true;
      return false;
    });
    const scroll = overlay ? { x: 0, y: 0 } : await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
    const pad = 16;
    const x = Math.max(0, box.x + scroll.x - pad);
    const y = Math.max(0, box.y + scroll.y - pad);
    const maxH = overlay ? VIEWPORT.height - y : 4000;
    await page.screenshot({
      path: file,
      clip: {
        x,
        y,
        width: Math.min(VIEWPORT.width - x, box.width + 2 * pad),
        height: Math.min(box.height + 2 * pad, maxH),
      },
      fullPage: !overlay,
    });
  } else {
    await page.screenshot({ path: file, fullPage: c.fullPage === true });
  }
  return optimise(file);
}

async function main(): Promise<void> {
  const args = parseCaptureArgs(process.argv.slice(2));
  const paths = resolveCapturePaths(REPO_ROOT, args);
  const manifest = loadManifest(paths.manifestPath);
  if (paths.manifestFallback) {
    console.warn(
      `manifest fallback: ${paths.manifestPath} (no docs/wiki/${paths.locale}/capture-manifest.json; locale metadata overrides still apply)`,
    );
  }
  const selected = manifest.captures
    .filter((c) => matchesOnly(c.id, args.only))
    .map((c) => resolveCaptureOperations(c, paths.locale, manifest));

  if (args.list) {
    for (const c of selected) {
      const meta = resolveCaptureMetadata(c, paths.locale, manifest);
      console.log(
        `${c.skip ? "SKIP" : "    "} ${c.id.padEnd(26)} ${c.as.padEnd(8)} ${c.url}${c.skip ? `  -- ${c.skip}` : ""}  [${paths.locale}] ${meta.caption}`,
      );
    }
    console.log(`${selected.length} captures, ${selected.filter((c) => c.skip).length} skipped`);
    return;
  }
  const todo = selected.filter((c) => !c.skip);
  if (todo.length === 0) throw new Error("nothing to capture (check --only)");
  mkdirSync(paths.imagesDir, { recursive: true });

  const scenarioPlan = args.scenario === "legacy" ? null : scenarioCaptureSeedPlan(args.scenario);
  if (args.scenario !== "legacy" && !scenarioPlan) {
    throw new Error(`Unknown training scenario '${args.scenario}'.`);
  }
  console.log(
    `capture: scenario=${paths.scenario} locale=${paths.locale} (${paths.intlTag}) manifest=${paths.manifestPath} out=${paths.outDir}`,
  );

  const ids: Record<string, string> = {};
  const trainingPasswords = new Map<string, string>();
  const app = await startApp("manual-capture", {
    seed: async ({ dbPath, analystId }) => {
      if (scenarioPlan) {
        // Scenario captures seed through the training engine so persona accounts,
        // scoped memberships and verification match a real /admin/training apply.
        const savedProfile = process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;
        process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE = "training";
        let applied: Awaited<ReturnType<typeof applyTrainingScenario>> | null = null;
        try {
          const db = getDb(dbPath);
          const applyLocale = isLocaleRegistered(db, paths.locale) ? paths.locale : "ko";
          const plan = computeTrainingPlan(db, {
            scenarioId: scenarioPlan.scenarioId,
            learners: 1,
            locale: applyLocale,
          });
          applied = await applyTrainingScenario({
            scenarioId: scenarioPlan.scenarioId,
            actor: "manual-capture",
            learners: 1,
            locale: applyLocale,
            planHash: plan.plan_hash,
            dbPath,
          });
          for (const cred of applied.credentials) {
            trainingPasswords.set(cred.user_id, cred.temporary_password);
          }
        } finally {
          if (savedProfile === undefined) delete process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;
          else process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE = savedProfile;
        }
        Object.assign(ids, scenarioPlan.tokens);
        const appliedCopy = applied?.verification.deal_copies[0];
        if (appliedCopy) {
          const prefix = appliedCopy.opportunity_id.replace(/-opportunity$/, "");
          Object.assign(ids, {
            bfOpp: appliedCopy.opportunity_id,
            bfProj: appliedCopy.project_id,
            bfTarget: `${prefix}-target-1`,
            bfCompany: `${prefix}-company`,
            gfOpp: appliedCopy.opportunity_id,
            gfProj: appliedCopy.project_id,
          });
        }
        return;
      }
      const bf = seedS1ToS12Demo(dbPath, { humanDecisions: true, subTrackDd: true });
      grantProjectLead(dbPath, bf.projectId, analystId);
      // Finished turn-engine committee meetings (ADR-0204): S4 route steering x2 (one resumed) + S7 shortlist, minutes v2 stored.
      await seedCommitteeTurnDemo(dbPath, { opportunityId: bf.opportunityId });
      const gf = await seedGreenfieldS1ToS12Demo(dbPath, { humanDecisions: true });
      grantProjectLead(dbPath, gf.projectId, analystId);
      Object.assign(ids, {
        bfOpp: bf.opportunityId,
        bfProj: bf.projectId,
        bfTarget: "demo-s1-s12-target-1",
        bfCompany: "demo-s1-s12-company",
        gfOpp: gf.opportunityId,
        gfProj: gf.projectId,
      });
    },
  });
  const browser = await launchBrowser();
  const made: Array<{ id: string; bytes: number }> = [];
  const failed: string[] = [];
  const record = (id: string, bytes: number): void => {
    made.push({ id, bytes });
    console.log(`ok   ${id} (${(bytes / 1024).toFixed(0)} KB)`);
  };
  const fail = (id: string, err: unknown): void => {
    failed.push(id);
    console.error(`FAIL ${id}: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`);
  };
  try {
    const guarded = async (page: Page, c: Capture, expectLogin = false): Promise<void> => {
      try {
        await page.goto(`${app.baseUrl}${resolveUrl(c.url, ids)}`, { waitUntil: "domcontentloaded" });
        await settle(page);
        await assertHealthy(page, c, expectLogin);
        if (c.waitFor) await page.locator(c.waitFor).first().waitFor({ state: "visible", timeout: 20_000 });
        for (const s of c.steps ?? []) await runStep(page, s, c);
        await settle(page);
        record(c.id, await shoot(page, c, paths.imagesDir));
      } catch (err) {
        fail(c.id, err);
      }
    };

    const credentialFor = (
      actor: Actor,
    ): { userId: string; password: string; persona: TrainingCapturePersona | null } => {
      if (scenarioPlan) {
        const persona = resolveTrainingCapturePersona(actor, args.actorMap);
        if (!persona) throw new Error(`capture actor '${actor}' has no training persona mapping`);
        const userId = scenarioCaptureAccountId(scenarioPlan.scenarioId, persona);
        if (!userId) throw new Error(`no training account for scenario '${scenarioPlan.scenarioId}'`);
        const password = trainingPasswords.get(userId);
        if (!password) throw new Error(`no temporary password captured for training account '${userId}'`);
        return { userId, password, persona };
      }
      const isAdmin = actor === "admin";
      return {
        userId: isAdmin ? app.adminId : app.analystId,
        password: isAdmin ? app.adminPassword : app.analystPassword,
        persona: null,
      };
    };

    const pagesByUser = new Map<string, Page>();
    const loginAs = async (actor: Actor, onPasswordChange?: (page: Page) => Promise<void>): Promise<Page> => {
      const { userId, password } = credentialFor(actor);
      const existing = pagesByUser.get(userId);
      if (existing) return existing;
      const context = await newSession(browser, paths.intlTag, paths.locale, app.baseUrl);
      const page = await login(context, app.baseUrl, userId, password, onPasswordChange);
      await lockReadOnly(context);
      pagesByUser.set(userId, page);
      return page;
    };

    // 1) anonymous: login page
    const anonCaptures = todo.filter((x) => x.as === "anon");
    if (anonCaptures.length > 0) {
      const anonCtx = await newSession(browser, paths.intlTag, paths.locale, app.baseUrl);
      const anonPage = await anonCtx.newPage();
      for (const c of anonCaptures) await guarded(anonPage, c, true);
    }

    // 2) forced password-change page captured on the mapped persona's first login.
    const pwCaptures = todo.filter((x) => x.as === "password-change");
    if (pwCaptures.length > 0) {
      await loginAs("password-change", async (page) => {
        await settle(page);
        for (const c of pwCaptures) {
          try {
            await assertHealthy(page, c, false);
            record(c.id, await shoot(page, c, paths.imagesDir));
          } catch (err) {
            fail(c.id, err);
          }
        }
      });
    }

    // 3) remaining logged-in captures grouped by manifest actor (scenario personas or legacy harness).
    const loginActors = [
      ...new Set(todo.map((x) => x.as).filter((a): a is Actor => a !== "anon" && a !== "password-change")),
    ];
    for (const actor of loginActors) {
      const page = await loginAs(actor);
      for (const c of todo.filter((x) => x.as === actor)) await guarded(page, c);
    }
  } finally {
    await browser.close();
    await app.stop();
  }

  const total = made.reduce((a, m) => a + m.bytes, 0);
  const over = made.filter((m) => m.bytes > MAX_BYTES);
  console.log(
    `\nmade ${made.length}, failed ${failed.length}, skipped ${selected.length - todo.length}; total ${(total / 1024).toFixed(0)} KB`,
  );
  if (over.length)
    console.log(
      `over ${MAX_BYTES / 1024} KB: ${over.map((m) => `${m.id}=${(m.bytes / 1024).toFixed(0)}KB`).join(", ")}`,
    );
  if (failed.length) {
    console.error(`failed: ${failed.join(", ")}`);
    process.exit(1);
  }
  if (paths.metadataOut) {
    const doc = buildCaptureMetadataDocument({
      scenario: paths.scenario,
      locale: paths.locale,
      manifestPath: paths.manifestPath,
      manifest: localStorageManifest(manifest, paths.locale),
    });
    mkdirSync(dirname(paths.metadataOut), { recursive: true });
    writeFileSync(paths.metadataOut, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
    console.log(`metadata: ${paths.metadataOut}`);
  }
  for (const m of made) {
    const f = join(paths.imagesDir, `${m.id}.png`);
    if (!existsSync(f) || statSync(f).size === 0) throw new Error(`missing output for ${m.id}`);
  }
}

if (import.meta.main) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
