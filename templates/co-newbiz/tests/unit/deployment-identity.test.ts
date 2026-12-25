/**
 * Deployment names (design 2026-12-23-co-newbiz-variant-template-design §7): this repository keeps its
 * container, image and port through docker-compose.override.yml; a checkout without it gets derived names.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  hostPort,
  instanceSlug,
  launchdLabelPrefix,
  webContainerName,
  webImage,
  webLocalImageRepo,
} from "../../scripts/co-newbiz/lib/deployment-identity.ts";

const ROOT = resolve(import.meta.dir, "../..");
const TMP = mkdtempSync(join(tmpdir(), "My.Deal-Review-"));
writeFileSync(join(TMP, "docker-compose.yml"), "services:\n  web:\n    restart: unless-stopped\n");
afterAll(() => rmSync(TMP, { recursive: true, force: true }));

// The override names the source repository's deployment and is not part of the variant template.
const HAS_OVERRIDE = existsSync(join(ROOT, "docker-compose.override.yml"));

describe("deployment identity", () => {
  test.skipIf(!HAS_OVERRIDE)("this repository resolves to the names production already uses, with no settings", () => {
    expect(webContainerName(ROOT, {})).toBe("co-newbiz-web");
    expect(webImage(ROOT, {})).toBe("ghcr.io/5throck/co-newbiz-web:latest");
    expect(webLocalImageRepo(ROOT, {})).toBe("co-newbiz-web");
    expect(hostPort({})).toBe(7749);
    expect(instanceSlug({})).toBe("co-newbiz");
  });

  test("without an override, names follow the Compose project name", () => {
    const project = webContainerName(TMP, {}).replace(/-web-1$/, "");
    expect(project).toMatch(/^mydeal-review-[a-z0-9_-]*$/);
    expect(webImage(TMP, {})).toBe(`${project}-web`);
    expect(webContainerName(TMP, { COMPOSE_PROJECT_NAME: "second" })).toBe("second-web-1");
  });

  test("port and slug can be set, and bad values are refused", () => {
    expect(hostPort({ CO_NEWBIZ_HOST_PORT: "7849" })).toBe(7849);
    expect(() => hostPort({ CO_NEWBIZ_HOST_PORT: "nope" })).toThrow("CO_NEWBIZ_HOST_PORT");
    expect(instanceSlug({ CO_NEWBIZ_INSTANCE_SLUG: "second-unit" })).toBe("second-unit");
    expect(() => instanceSlug({ CO_NEWBIZ_INSTANCE_SLUG: "../x" })).toThrow("CO_NEWBIZ_INSTANCE_SLUG");
  });
});

describe("launchd label prefix", () => {
  const homeWith = (name: string, plists: string[]) => {
    const home = join(TMP, name);
    mkdirSync(join(home, "Library", "LaunchAgents"), { recursive: true });
    for (const p of plists) writeFileSync(join(home, "Library", "LaunchAgents", p), "");
    return home;
  };

  test("a host with nothing installed gets the neutral default", () => {
    expect(launchdLabelPrefix({}, join(TMP, "no-such-home"))).toBe("local");
  });

  test("the prefix of installed agents of this slug is kept, so no second set appears", () => {
    const home = homeWith("installed", [
      "com.example.co-newbiz.prod.tick.plist",
      "com.example.co-newbiz.prod.portprobe.plist",
      "org.other.second-unit.prod.tick.plist",
    ]);
    expect(launchdLabelPrefix({}, home)).toBe("com.example");
    expect(launchdLabelPrefix({ CO_NEWBIZ_INSTANCE_SLUG: "second-unit" }, home)).toBe("org.other");
  });

  test("the setting wins; bad values and ambiguous installs are refused", () => {
    const home = homeWith("two", ["com.example.a.co-newbiz.dev.tick.plist", "com.example.b.co-newbiz.prod.tick.plist"]);
    expect(launchdLabelPrefix({ CO_NEWBIZ_LABEL_PREFIX: "com.example.b" }, home)).toBe("com.example.b");
    expect(() => launchdLabelPrefix({}, home)).toThrow("CO_NEWBIZ_LABEL_PREFIX");
    expect(() => launchdLabelPrefix({ CO_NEWBIZ_LABEL_PREFIX: "../x" }, home)).toThrow("CO_NEWBIZ_LABEL_PREFIX");
  });
});
