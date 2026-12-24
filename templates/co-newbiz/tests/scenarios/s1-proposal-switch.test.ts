import { afterAll, beforeAll, expect, test } from "bun:test";
import { getDb } from "../../db/client.ts";
import { seedS1ToS12Demo } from "../../scripts/co-newbiz/seed-s1-s12-demo.ts";
import { startApp, type TestApp } from "./_support/harness.ts";
import { browserAvailable, launchBrowser, loginThroughUi } from "./_support/browser.ts";
let app: TestApp;
beforeAll(async () => {
  if (!browserAvailable()) return;
  app = await startApp("s1-switch", {
    seed: ({ dbPath }) => {
      seedS1ToS12Demo(dbPath);
      const db = getDb(dbPath);
      const now = new Date().toISOString();
      const seed = db
        .query("SELECT payload FROM market_sizing_version WHERE id = ?")
        .get("demo-s1-s12-analysis-v1") as { payload: string };
      const payload = JSON.parse(seed.payload);
      payload.matrix.chainDirection.relatedIndustries = [
        { name: "전방 검증 산업", relation: "전방", note: "검증 전방" },
      ];
      db.run("UPDATE market_sizing_version SET payload = ? WHERE id = ?", [
        JSON.stringify(payload),
        "demo-s1-s12-analysis-v1",
      ]);
      for (const [id, name] of [
        ["qa-up", "전방 검증 산업"],
        ["qa-down", "후방 검증 산업"],
        ["qa-second", "두번째 검증 산업"],
      ])
        db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?, ?, ?, ?, ?)", [
          id,
          id,
          name,
          id,
          now,
        ]);
      payload.matrix.chainDirection.relatedIndustries = [
        { name: "후방 검증 산업", relation: "후방", note: "검증 후방" },
      ];
      db.run(
        "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?, ?, 'completed', ?, ?, ?)",
        ["qa-analysis", "qa-second", "qa", now, now],
      );
      db.run(
        "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?, ?, 1, ?, ?, ?)",
        ["qa-v1", "qa-analysis", JSON.stringify(payload), "qa", now],
      );
    },
  });
}, 180000);
afterAll(async () => {
  await app?.stop();
}, 30000);
test("stale proposal response does not replace the selected industry", async () => {
  if (!browserAvailable()) return;
  const browser = await launchBrowser();
  const session = await loginThroughUi(browser, app, "analyst");
  const page = session.page;
  let release!: () => void;
  let seen!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const arrived = new Promise<void>((resolve) => {
    seen = resolve;
  });
  await page.route("**/api/market-overview/industry/demo-s1-s12-industry?analysisId=**", async (route) => {
    seen();
    await blocked;
    await route.continue();
  });
  try {
    await page.goto(`${app.baseUrl}/deals/demo-s1-s12-opportunity/s1`, { waitUntil: "networkidle" });
    await page.getByText("S1-S12 데모 산업", { exact: true }).first().click();
    await arrived;
    await page.getByText("산업 목록으로", { exact: false }).first().click();
    await page.getByText("두번째 검증 산업", { exact: true }).first().click();
    await page.getByText("시장 구조", { exact: true }).first().click();
    await page.getByText("후방 검증 산업", { exact: true }).first().waitFor();
    release();
    await page.waitForTimeout(500);
    const text = await page.locator("body").innerText();
    expect(text).toContain("후방 검증 산업");
    expect(text).not.toContain("전방 검증 산업");
  } finally {
    release();
    await session.context.close();
    await browser.close();
  }
}, 120000);
