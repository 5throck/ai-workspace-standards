/** Fake docker CLI for the workspace server tests (not a test file). `run` records the exact
 * argv; an `fs` call runs the real in-container helper against the bind sources. */
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const COW_FS = join(import.meta.dir, "../../services/co-workspace/docker/tools/cow-fs.ts");

export interface Behavior {
  /** Bytes (hex) written to stdout. */
  stdoutHex?: string;
  stdout?: string;
  stderr?: string;
  stdoutRepeat?: number;
  exitCode?: number;
  sleepMs?: number;
  /** Bytes that the script or code writes to output/grown.bin. */
  writeBytes?: number;
  /** Empty files that the script or code creates in output/. */
  emptyFiles?: number;
  /** File under the conversation folder that the script or code deletes. */
  remove?: string;
  /** Folder under output/ that the script or code creates and makes unreadable. */
  lockDir?: string;
  /** Folder under output/ that the script or code makes readable again, after sleepMs. */
  unlockDir?: string;
  /** Container ids that `ps` lists, and its exit code. */
  psIds?: string;
  psExit?: number;
  /** A 100,000 byte file that appears while `ps` runs. */
  psWrite?: string;
}
export interface Call {
  argv: string[];
  envKeys: string[];
  stdin: string;
}

export function fakeDocker() {
  const state = mkdtempSync(join(tmpdir(), "cows-fake-"));
  const bin = join(state, "docker");
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${import.meta.path}" "${state}" "$@"\n`);
  chmodSync(bin, 0o755);
  const log = join(state, "calls.jsonl");
  const calls = (): Call[] => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  return {
    bin,
    calls,
    /** `docker run` calls whose cow-tool subcommand is one of `kinds`. */
    runs: (...kinds: string[]) =>
      calls().filter((c) => c.argv[0] === "run" && kinds.includes(c.argv[c.argv.indexOf("--entrypoint") + 3])),
    behave: (b: Behavior) => writeFileSync(join(state, "behavior.json"), JSON.stringify(b)),
    stop: () => rmSync(state, { recursive: true, force: true }),
  };
}

async function main() {
  const [state, ...argv] = process.argv.slice(2);
  const input = argv[0] === "run" ? new Uint8Array(await Bun.stdin.arrayBuffer()) : new Uint8Array();
  const stdin = Buffer.from(input).toString("utf8");
  appendFileSync(join(state, "calls.jsonl"), JSON.stringify({ argv, envKeys: Object.keys(process.env), stdin }) + "\n");
  if (argv[0] === "kill") {
    writeFileSync(join(state, `killed-${argv[1]}`), "");
    return 0;
  }
  if (argv[0] === "version") {
    process.stdout.write("0.0.0-fake\n");
    return 0;
  }
  const file = join(state, "behavior.json");
  const b: Behavior = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  if (argv[0] === "ps") {
    if (b.psWrite) writeFileSync(b.psWrite, new Uint8Array(100_000));
    process.stdout.write(b.psIds ?? "");
    return b.psExit ?? 0;
  }
  if (argv[0] !== "run") return 0;
  const name = argv[argv.indexOf("--name") + 1];
  const cmd = argv.slice(argv.indexOf("--entrypoint") + 3);
  if (cmd[0] === "fs") {
    const work = mkdtempSync(join(state, "work-"));
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] !== "-v") continue;
      const [src, target] = argv[i + 1].split(":");
      symlinkSync(src, join(work, target.slice("/work/".length)));
    }
    const p = Bun.spawn([process.execPath, "--no-env-file", COW_FS, ...cmd.slice(1)], {
      cwd: state,
      env: { COW_WORK_ROOT: work },
      stdin: input,
      stdout: "inherit",
      stderr: "inherit",
    });
    return await p.exited;
  }
  const mount = argv.find((a) => a.endsWith(":/work/conversation"))?.split(":")[0];
  if (mount && b.remove) rmSync(join(mount, b.remove));
  if (mount && b.writeBytes) writeFileSync(join(mount, "output/grown.bin"), new Uint8Array(b.writeBytes));
  if (mount && b.emptyFiles) for (let i = 0; i < b.emptyFiles; i++) writeFileSync(join(mount, `output/empty-${i}`), "");
  if (mount && b.lockDir) mkdirSync(join(mount, "output", b.lockDir), { mode: 0o000 });
  if (b.stdoutHex) process.stdout.write(Buffer.from(b.stdoutHex, "hex"));
  if (b.stdout) process.stdout.write(b.stdout.repeat(b.stdoutRepeat ?? 1));
  if (b.stderr) process.stderr.write(b.stderr);
  const until = Date.now() + (b.sleepMs ?? 0);
  while (Date.now() < until) {
    if (existsSync(join(state, `killed-${name}`))) return 137;
    await Bun.sleep(20);
  }
  if (mount && b.unlockDir) chmodSync(join(mount, "output", b.unlockDir), 0o700);
  return b.exitCode ?? 0;
}

if (import.meta.main) process.exitCode = await main();
