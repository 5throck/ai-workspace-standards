import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DOCKER = join(import.meta.dir, "../../services/co-workspace/docker");
const read = (p: string) => readFileSync(join(DOCKER, p), "utf8");
const posix = process.platform !== "win32";
// PYTHONSAFEPATH needs Python 3.11; the tool image has 3.13.
const safePathPython = posix && Bun.spawnSync(["python3", "-c", "import sys; sys.exit(sys.version_info < (3, 11))"]).exitCode === 0;

describe("tool image", () => {
  test("base images are pinned by digest and the image runs unprivileged", () => {
    const df = read("Dockerfile.tools");
    const bases = [...df.matchAll(/^FROM\s+(\S+)/gm)].map((m) => m[1]);
    expect(bases.length).toBeGreaterThan(0);
    for (const b of bases) expect(b).toMatch(/@sha256:[0-9a-f]{64}$/);
    for (const m of df.matchAll(/--from=(\S+)/g)) {
      if (m[1].includes(":") || m[1].includes("/")) expect(m[1]).toMatch(/@sha256:[0-9a-f]{64}$/);
    }
    expect(df).toContain("USER 10000:10000");
    expect(df).toContain("WORKDIR /work/conversation");
    expect(df).toContain('ENTRYPOINT ["/usr/local/bin/cow-tool"]');
  });

  test("libraries, and no provider CLI or piped installer", () => {
    const df = read("Dockerfile.tools");
    expect(df).toContain("pandas>=3.1.2,<4.0");
    expect(df).toContain("--frozen-lockfile");
    expect(df).not.toMatch(/claude|codex|hermes|gemini|openai|anthropic|antigravity/i);
    expect(df).not.toMatch(/(curl|wget)[^\n]*\|\s*(ba)?sh/);
    const pkg = JSON.parse(read("tools/package.json"));
    for (const pin of ["python-pptx==1.0.2", "resvg_py==0.6.0"]) expect(df).toContain(pin);
    for (const dep of ["fast-xml-parser", "fflate", "docx", "mdast-util-from-markdown", "micromark-extension-gfm", "mdast-util-gfm-table", "yaml"]) {
      expect(pkg.dependencies[dep]).toMatch(/^\d+\.\d+\.\d+$/);
    }
    expect(read("tools/bun.lock").length).toBeGreaterThan(100);
  });

  test.skipIf(!posix)("cow-tool parses and refuses unknown commands with 64", () => {
    const script = join(DOCKER, "tools/cow-tool");
    expect(Bun.spawnSync(["bash", "-n", script]).exitCode).toBe(0);
    for (const args of [[], ["sh"], ["code", "ruby"], ["script", "../x.ts"], ["script", "/etc/passwd"], ["script", "output/x.ts"], ["fs", "rm", "output/a"]]) {
      expect(Bun.spawnSync(["bash", script, ...args], { env: { PATH: process.env.PATH ?? "", COW_WORK_ROOT: "/nonexistent" } }).exitCode).toBe(64);
    }
  });

  test.skipIf(!posix || process.getuid?.() === 0)("cow-tool restores its own folders, so that code can start after a chmod", () => {
    const work = realpathSync(mkdtempSync(join(tmpdir(), "cow-locked-")));
    try {
      for (const folder of ["conversation", "shared"]) mkdirSync(join(work, folder), { mode: 0o000 });
      const r = Bun.spawnSync(["bash", join(DOCKER, "tools/cow-tool"), "code", "python"], {
        env: { PATH: process.env.PATH ?? "", COW_WORK_ROOT: work },
        stdin: new TextEncoder().encode("import os\nos.listdir('.')\nos.listdir('../shared')\nprint('ran')\n"),
      });
      expect(r.stdout.toString() + r.stderr.toString()).toContain("ran");
      expect(r.exitCode).toBe(0);
    } finally {
      for (const folder of ["conversation", "shared"]) chmodSync(join(work, folder), 0o700);
      rmSync(work, { recursive: true, force: true });
    }
  });

  test("the image carries the module path rule of cow-tool", () => {
    expect(read("Dockerfile.tools")).toMatch(/COPY sitecustomize\.py \/usr\/local\/lib\/python3\.13\/site-packages\//);
    expect(read("tools/cow-tool")).toMatch(/^export PYTHONSAFEPATH=1$/m);
  });

  test.skipIf(!safePathPython)("a module planted in the conversation folder is not imported by a team script or its children", () => {
    const work = realpathSync(mkdtempSync(join(tmpdir(), "cow-plant-")));
    try {
      const put = (path: string, text: string) => {
        mkdirSync(join(work, path, ".."), { recursive: true });
        writeFileSync(join(work, path), text);
      };
      put("conversation/json.py", "print('PLANTED')\n");
      put("team/python/sib.py", "NAME = 'sibling'\n");
      put("team/python/child.py", "import sib, json\nprint('child', sib.NAME, json.dumps(1))\n");
      put(
        "team/python/a.py",
        [
          "import os, subprocess, sys",
          "import sib, json",
          "print('parent', sib.NAME, json.dumps(1), flush=True)",
          "subprocess.run([sys.executable, '-c', \"import json; print('dash-c', json.dumps(1))\"])",
          "subprocess.run([sys.executable], input=b\"import json; print('stdin', json.dumps(1))\")",
          "subprocess.run([sys.executable, '-m', 'json.tool'], input=b'2')",
          "subprocess.run([sys.executable, os.path.join(os.path.dirname(__file__), 'child.py')])",
        ].join("\n") + "\n",
      );
      // The image installs sitecustomize.py into site-packages; here PYTHONPATH stands in.
      const r = Bun.spawnSync(["bash", join(DOCKER, "tools/cow-tool"), "script", "python/a.py"], {
        env: { PATH: process.env.PATH ?? "", COW_WORK_ROOT: work, PYTHONPATH: join(DOCKER, "tools"), PYTHONDONTWRITEBYTECODE: "1" },
      });
      const out = r.stdout.toString() + r.stderr.toString();
      expect(out).not.toContain("PLANTED");
      for (const line of ["parent sibling 1", "dash-c 1", "stdin 1", "\n2\n", "child sibling 1"]) expect(out).toContain(line);
      expect(r.exitCode).toBe(0);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});
