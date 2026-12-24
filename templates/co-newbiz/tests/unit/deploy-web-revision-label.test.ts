// T-20261208-009: the deployed image must record the commit it was built from.
// The pull path is preferred when CI billing is healthy, but while it is
// blocked `bun scripts/deploy-web.ts --build` is the supported deploy path and
// `org.opencontainers.image.revision` is how "which commit is deployed?" is
// answered without a manual content diff. These pins keep the label wired on
// every supported local build path.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("deployed image records its source commit (T-20261208-009)", () => {
  test("Dockerfile runtime stage declares the revision ARG and label", () => {
    const df = read("docker/Dockerfile");
    const runtime = df.split(/^FROM .* AS runtime$/m)[1] ?? "";
    expect(runtime).toContain("ARG CO_NEWBIZ_REVISION=unknown");
    expect(runtime).toContain("LABEL org.opencontainers.image.revision=${CO_NEWBIZ_REVISION}");
  });

  test("compose forwards CO_NEWBIZ_REVISION as a build arg", () => {
    expect(read("docker-compose.yml")).toContain("CO_NEWBIZ_REVISION: ${CO_NEWBIZ_REVISION:-unknown}");
  });

  test("deploy-web.ts stamps git rev-parse HEAD on --build", () => {
    const src = read("scripts/deploy-web.ts");
    expect(src).toContain('spawnSync("git", ["rev-parse", "HEAD"]');
    expect(src).toContain("process.env.CO_NEWBIZ_REVISION = revision");
    expect(src).toContain('process.argv.includes("--build")');
  });

  test("CI stamps GITHUB_SHA on both the PR build and the publish job", () => {
    const ci = read(".github/workflows/docker.yml");
    expect(ci.match(/CO_NEWBIZ_REVISION=\$\{\{ github\.sha \}\}/g)?.length).toBe(2);
  });
});
