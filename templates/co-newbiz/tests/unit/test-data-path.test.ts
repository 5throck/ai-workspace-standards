import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { testDataPath } from "../helpers/test-data-path.ts";

describe("test scratch data paths", () => {
  test("puts scratch data outside the application data directory", () => {
    const file = testDataPath("test-sample.sqlite");
    expect(isAbsolute(file)).toBe(true);
    const fromActive = relative(resolve("db/data"), file);
    expect(isAbsolute(fromActive) || fromActive === ".." || fromActive.startsWith(`..${sep}`)).toBe(true);
  });

  test("rejects path components that could escape the scratch directory", () => {
    for (const name of ["", ".", "..", "../prod.sqlite", "a\\b"]) {
      expect(() => testDataPath(name)).toThrow();
    }
  });

  test("rejects an application data directory as the test root", () => {
    const prior = process.env.TEST_TEMP_DIR;
    try {
      process.env.TEST_TEMP_DIR = resolve("db/data");
      expect(() => testDataPath("test.sqlite")).toThrow("outside db/data");
    } finally {
      if (prior === undefined) delete process.env.TEST_TEMP_DIR;
      else process.env.TEST_TEMP_DIR = prior;
    }
  });
  test("rejects symlinks into configured database directory", () => {
    const root = mkdtempSync(join(tmpdir(), "guard-test-"));
    const oldTemp = process.env.TEST_TEMP_DIR;
    const oldDb = process.env.CO_NEWBIZ_DB_PATH;
    try {
      const active = join(root, "active");
      mkdirSync(active);
      symlinkSync(active, join(root, "alias"));
      process.env.CO_NEWBIZ_DB_PATH = join(active, "new-child", `run-${process.ppid}`, "test.sqlite");
      process.env.TEST_TEMP_DIR = join(root, "alias", "new-child");
      expect(() => testDataPath("test.sqlite")).toThrow("configured database directory");
      process.env.CO_NEWBIZ_DB_PATH = join(active, "new-child", `run-${process.ppid}`, "scratch", "prod.sqlite");
      expect(() => testDataPath("scratch")).toThrow("configured database directory");
    } finally {
      if (oldTemp === undefined) delete process.env.TEST_TEMP_DIR;
      else process.env.TEST_TEMP_DIR = oldTemp;
      if (oldDb === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
      else process.env.CO_NEWBIZ_DB_PATH = oldDb;
      rmSync(root, { recursive: true, force: true });
    }
  });
  test("rejects symlinked target that is an ancestor of default data", () => {
    const root = mkdtempSync(join(tmpdir(), "guard-default-"));
    const prior = process.env.TEST_TEMP_DIR;
    try {
      symlinkSync(resolve("."), join(root, `run-${process.ppid}`));
      process.env.TEST_TEMP_DIR = root;
      expect(() => testDataPath("db")).toThrow("outside db/data");
    } finally {
      if (prior === undefined) delete process.env.TEST_TEMP_DIR;
      else process.env.TEST_TEMP_DIR = prior;
      rmSync(root, { recursive: true, force: true });
    }
  });
});
