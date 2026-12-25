/**
 * external-deps image update detection: the registry tag list API (anonymous token
 * challenge, pages) and the newest stable tag. A fake fetch stands in for the
 * registry; no test uses the network or docker.
 *
 * @version 1.0.0
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../../scripts/external-deps.ts";
import { isNewerTag, listImageTags, newestStable } from "../../scripts/lib/external-deps.ts";

const IMAGE = "registry.example.test/org/app";
const TAGS = ["v0.8.8", "v0.8.9-rc1", "v0.8.9", "v0.9.0-rc1", "latest", "chart-2.0.3", "3f2a9c1d"];

type Handler = (url: URL, headers: Headers) => Response;

function fakeFetch(handler: Handler): { fetch: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const impl = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    calls.push(url.toString());
    return handler(url, new Headers(init?.headers));
  };
  return { fetch: impl as unknown as typeof fetch, calls };
}

const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init);

/** A registry that asks for an anonymous token first. */
function challenged(realm: string, tags: string[] = TAGS): Handler {
  return (url, headers) => {
    if (url.pathname === "/token") return json({ token: "anon" });
    if (headers.get("authorization") !== "Bearer anon")
      return new Response("", {
        status: 401,
        headers: { "www-authenticate": `Bearer realm="${realm}",service="reg",scope="repository:org/app:pull"` },
      });
    return json({ tags });
  };
}

describe("newestStable", () => {
  test("picks the newest stable release and skips candidates and other tags", () =>
    expect(newestStable(TAGS, "v0.8.8")).toBe("v0.8.9"));
  test("a current pin has nothing newer", () => expect(newestStable(TAGS, "v0.8.9")).toBeUndefined());
  test("never offers the short tags", () => expect(newestStable(["1", "1.1", "1.1.0", "2"], "1.0.0")).toBe("1.1.0"));
  test("compares numbers, not text", () => expect(newestStable(["8.1.9", "8.1.10"], "8.1.8")).toBe("8.1.10"));
  test("a suffixed tag is never offered", () => expect(newestStable(["8.2.0-alpine"], "8.1.0")).toBeUndefined());
});

describe("listImageTags", () => {
  test("answers the anonymous token challenge", async () => {
    const f = fakeFetch(challenged("https://registry.example.test/token"));
    expect(await listImageTags(IMAGE, f.fetch)).toEqual(TAGS);
    expect(f.calls[1]).toContain("/token?");
    expect(f.calls[1]).toContain("service=reg");
    expect(f.calls[1]).toContain("scope=repository%3Aorg%2Fapp%3Apull");
  });

  test("accepts a token realm on another host over HTTPS", async () => {
    const f = fakeFetch(challenged("https://auth.example.test/token"));
    expect(await listImageTags(IMAGE, f.fetch)).toContain("v0.8.9");
  });

  test("refuses a token realm over plain HTTP", async () => {
    const f = fakeFetch(challenged("http://auth.example.test/token"));
    await expect(listImageTags(IMAGE, f.fetch)).rejects.toThrow(/HTTPS/);
    expect(f.calls.some((c) => c.startsWith("http://"))).toBe(false);
  });

  test("reads a second page", async () => {
    const f = fakeFetch((url) =>
      url.searchParams.get("last")
        ? json({ tags: ["v0.8.9"] })
        : json({ tags: ["v0.8.8"] }, { headers: { link: '</v2/org/app/tags/list?last=v0.8.8&n=1000>; rel="next"' } }),
    );
    expect(await listImageTags(IMAGE, f.fetch)).toEqual(["v0.8.8", "v0.8.9"]);
  });

  test("does not follow a next page to another host", async () => {
    const f = fakeFetch(() =>
      json({ tags: ["v1.0.0"] }, { headers: { link: '<https://other.example.test/v2/x>; rel="next"' } }),
    );
    await expect(listImageTags(IMAGE, f.fetch)).rejects.toThrow(/another host/);
  });

  test("maps Docker Hub names to the Hub registry", async () => {
    const f = fakeFetch(() => json({ tags: [] }));
    await listImageTags("docker.io/library/mongo", f.fetch);
    await listImageTags("valkey/valkey", f.fetch);
    expect(f.calls[0]).toStartWith("https://registry-1.docker.io/v2/library/mongo/tags/list");
    expect(f.calls[1]).toStartWith("https://registry-1.docker.io/v2/valkey/valkey/tags/list");
  });
});

describe("check-updates on image entries", () => {
  async function check(handler: Handler, pin = "v0.8.8"): Promise<string> {
    const dir = mkdtempSync(join(tmpdir(), "extdeps-upd-"));
    writeFileSync(
      join(dir, "external-deps.json"),
      JSON.stringify({
        schema_version: 2,
        dependencies: [
          {
            id: "app",
            type: "image",
            image: IMAGE,
            pin,
            propagation: "never",
            license: "MIT",
            usage: "as-is",
            adapter: "a.ts",
          },
        ],
      }),
    );
    const lines: string[] = [];
    const log = console.log;
    console.log = (...a: unknown[]) => void lines.push(a.join(" "));
    try {
      expect(await run(["check-updates", "--project", dir], { fetchImpl: fakeFetch(handler).fetch })).toBe(0);
    } finally {
      console.log = log;
      rmSync(dir, { recursive: true, force: true });
    }
    return lines.join("\n");
  }

  test("reports a newer stable version", async () =>
    expect(await check(() => json({ tags: TAGS }))).toContain("[UPDATE] app: v0.8.8 → v0.8.9"));

  test("reports a current pin as OK", async () =>
    expect(await check(() => json({ tags: TAGS }), "v0.8.9")).toContain("[OK] app: v0.8.9 is current"));

  test("warns for a tag that cannot be compared", async () => {
    const out = await check(() => json({ tags: ["8-alpine", "9.0.0"] }), "8-alpine");
    expect(out).toContain("[WARN] app: no version comparison for this tag");
    expect(out).not.toContain("[OK]");
  });

  const failures: Array<[string, Handler]> = [
    ["a 401 without a usable challenge", () => new Response("", { status: 401 })],
    [
      "a timeout",
      () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      },
    ],
    ["an answer that is not JSON", () => new Response("<html>")],
    ["an answer without a tag list", () => json({ errors: [] })],
    ["a pin that the registry does not list", () => json({ tags: ["v0.1.0"] })],
  ];
  for (const [name, handler] of failures)
    test(`${name} prints WARN, never OK`, async () => {
      const out = await check(handler);
      expect(out).toContain("[WARN] app:");
      expect(out).not.toContain("[OK]");
    });
});

// Git entries compare tags with isNewerTag, which still offers a release candidate.
describe("git entries keep their behavior", () => {
  test("a newer release candidate still counts as newer", () => expect(isNewerTag("v0.9.0-rc1", "v0.8.9")).toBe(true));
});
