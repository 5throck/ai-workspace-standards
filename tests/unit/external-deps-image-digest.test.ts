/**
 * external-deps image digest safety: a recorded digest is what install pulls, a moved tag
 * stops install and fails verify, and only `--accept-digest` records a new one. A stub
 * `docker` on PATH stands in for the daemon and the registry.
 *
 * @version 1.0.0
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const CLI = resolve(import.meta.dir, "../../scripts/external-deps.ts");
const IMAGE = "registry.example.test/org/app";
const OLD = `sha256:${"a".repeat(64)}`;
const NEW = `sha256:${"b".repeat(64)}`;

const STUB = `#!/bin/sh
echo "$*" >> "$STUB_DIR/calls"
case "$1" in
  buildx) [ -n "$STUB_TAG_DIGEST" ] || exit 1; printf '%s\\n' "$STUB_TAG_DIGEST" ;;
  pull) touch "$STUB_DIR/pulled" ;;
  image) [ -f "$STUB_DIR/pulled" ] || exit 1; echo "${IMAGE}@$STUB_REPO_DIGEST" ;;
esac
`;

describe.skipIf(process.platform === "win32")("image digest", () => {
  let dir = "";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "extdeps-digest-"));
    mkdirSync(join(dir, "bin"));
    writeFileSync(join(dir, "bin", "docker"), STUB);
    chmodSync(join(dir, "bin", "docker"), 0o755);
    writeFileSync(join(dir, "a.ts"), "");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function manifest(extra: Record<string, unknown> = {}): void {
    writeFileSync(
      join(dir, "external-deps.json"),
      `${JSON.stringify(
        {
          schema_version: 2,
          dependencies: [
            {
              id: "app",
              type: "image",
              image: IMAGE,
              pin: "v1.2.3",
              propagation: "never",
              license: "MIT",
              usage: "as-is",
              adapter: "a.ts",
              ...extra,
            },
          ],
        },
        null,
        2,
      )}\n`,
    );
  }
  const recorded = (): string | undefined =>
    JSON.parse(readFileSync(join(dir, "external-deps.json"), "utf8")).dependencies[0].digest;
  const calls = (): string => {
    try {
      return readFileSync(join(dir, "calls"), "utf8");
    } catch {
      return "";
    }
  };
  function cli(args: string[], tagDigest: string, repoDigest = tagDigest): { code: number; out: string } {
    const r = Bun.spawnSync([process.execPath, CLI, ...args, "--project", dir], {
      env: {
        ...process.env,
        PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH}`,
        STUB_DIR: dir,
        STUB_TAG_DIGEST: tagDigest,
        STUB_REPO_DIGEST: repoDigest,
      },
    });
    return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
  }

  test("install pulls the recorded digest", () => {
    manifest({ digest: OLD });
    const r = cli(["install"], OLD);
    expect(r.code).toBe(0);
    expect(calls()).toContain(`pull ${IMAGE}@${OLD}`);
    expect(calls()).not.toContain(`pull ${IMAGE}:v1.2.3`);
    expect(recorded()).toBe(OLD);
  });

  test("install never writes a different digest", () => {
    manifest({ digest: OLD });
    const r = cli(["install"], "", NEW);
    expect(r.code).toBe(0);
    expect(calls()).toContain(`pull ${IMAGE}@${OLD}`);
    expect(recorded()).toBe(OLD);
  });

  test("a moved tag stops install and names both digests", () => {
    manifest({ digest: OLD });
    const r = cli(["install"], NEW);
    expect(r.code).toBe(1);
    expect(r.out).toContain(OLD);
    expect(r.out).toContain(NEW);
    expect(r.out).toContain("--accept-digest");
    expect(calls()).not.toContain("pull ");
    expect(recorded()).toBe(OLD);
  });

  test("a moved tag fails verify with the same message", () => {
    manifest({ digest: OLD });
    const r = cli(["verify"], NEW);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(new RegExp(`\\[FAIL\\] V12 .*${NEW}.*${OLD}`));
  });

  test("verify passes a matching tag", () => {
    manifest({ digest: OLD });
    const r = cli(["verify"], OLD);
    expect(r.code).toBe(0);
    expect(r.out).toContain("[PASS] V12");
  });

  test("verify warns when the tag digest cannot be read", () => {
    manifest({ digest: OLD });
    const r = cli(["verify"], "");
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/\[WARN\] V12 .*not compared/);
  });

  test("--accept-digest records the new digest on purpose", () => {
    manifest({ digest: OLD });
    const r = cli(["install", "--id", "app", "--accept-digest"], NEW);
    expect(r.code).toBe(0);
    expect(recorded()).toBe(NEW);
  });

  test("--accept-digest keeps the record when no digest can be read", () => {
    manifest({ digest: OLD });
    const r = cli(["install", "--id", "app", "--accept-digest"], "", "");
    expect(r.code).toBe(1);
    expect(recorded()).toBe(OLD);
  });

  test("--accept-digest needs --id", () => {
    manifest({ digest: OLD });
    const r = cli(["install", "--accept-digest"], NEW);
    expect(r.code).toBe(2);
    expect(recorded()).toBe(OLD);
  });

  test("--accept-digest applies to install only", () => {
    manifest({ digest: OLD });
    expect(cli(["verify", "--accept-digest"], NEW).code).toBe(2);
  });

  test("an entry without a digest installs by tag and records one", () => {
    manifest();
    const r = cli(["install"], OLD);
    expect(r.code).toBe(0);
    expect(calls()).toContain(`pull ${IMAGE}:v1.2.3`);
    expect(recorded()).toBe(OLD);
  });

  test("a tag without a full version warns, and is not an error", () => {
    manifest({ pin: "8-alpine", digest: OLD });
    const r = cli(["verify", "--manifest-only"], OLD);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/\[WARN\] V13 .*8-alpine/);
  });

  test("a full version has no floating-tag row", () => {
    manifest({ digest: OLD });
    expect(cli(["verify", "--manifest-only"], OLD).out).not.toContain("V13");
  });
});
