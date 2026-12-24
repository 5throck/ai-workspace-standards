// Host development server (`bun run dev`). CO_NEWBIZ_DEV_PORT moves it off the default 7748, so a second
// installation can run on one host. A script file because Bun's own shell (Windows) does not expand
// ${VAR:-default} in package.json scripts.
const port = process.env.CO_NEWBIZ_DEV_PORT || "7748";
const child = Bun.spawn(["bun", "--bun", "next", "dev", "-H", "127.0.0.1", "-p", port], {
  stdio: ["inherit", "inherit", "inherit"],
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => child.kill(signal));
process.exit(await child.exited);

export {};
