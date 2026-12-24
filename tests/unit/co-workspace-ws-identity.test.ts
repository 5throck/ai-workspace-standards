import { describe, expect, test } from "bun:test";
import { loadWorkspaceConfig } from "../../services/co-workspace/src/workspace/config";
import { identify } from "../../services/co-workspace/src/workspace/identity";

const TOKEN = "t".repeat(32);
const env = {
  WORKSPACE_SERVICE_TOKEN: TOKEN,
  WORKSPACE_LINK_KEY: "k".repeat(32),
  WORKSPACE_DATA_DIR: "/srv/cowdata",
  WORKSPACE_VARIANTS: "co-consult,co-work",
};
const cfg = loadWorkspaceConfig(env);
const USER = "0123456789abcdef01234567";
const CONV = "11111111-2222-4333-8444-555555555555";
const req = (headers: Record<string, string>, path = "/mcp/co-consult") =>
  new Request(`http://ws${path}`, { method: "POST", headers });

describe("boot configuration fails closed", () => {
  test("service token and link key hold 32 bytes and differ", () => {
    for (const bad of [
      { WORKSPACE_SERVICE_TOKEN: "short" },
      { WORKSPACE_SERVICE_TOKEN: undefined },
      { WORKSPACE_LINK_KEY: "short" },
      { WORKSPACE_LINK_KEY: TOKEN },
      { WORKSPACE_DATA_DIR: undefined },
      { WORKSPACE_DATA_DIR: "relative" },
      { WORKSPACE_DATA_DIR_HOST: "/srv/a:b" },
      { WORKSPACE_VARIANTS: "" },
      { WORKSPACE_VARIANTS: "co-consult,../x" },
      { WORKSPACE_DATA_VOLUME: "vol" },
    ]) {
      expect(() => loadWorkspaceConfig({ ...env, ...bad })).toThrow();
    }
  });
});

describe("identify", () => {
  test("a missing or wrong token gives 401", () => {
    for (const h of [{}, { "x-ws-token": "x".repeat(32) }, { "x-ws-token": TOKEN + "x" }]) {
      const r = identify(req(h as Record<string, string>), cfg);
      expect((r as Response).status).toBe(401);
    }
  });
  test("caller comes from the headers and the URL path", () => {
    expect(identify(req({ "x-ws-token": TOKEN, "x-user-id": USER, "x-conversation-id": CONV }), cfg)).toEqual({
      userId: USER, conversationId: CONV, variant: "co-consult",
    });
  });
  test("an unknown variant gives 404", () => {
    for (const path of ["/mcp/co-nope", "/mcp/", "/mcp/co-consult/x"]) {
      expect((identify(req({ "x-ws-token": TOKEN }, path), cfg) as Response).status).toBe(404);
    }
  });
  test("a malformed user or conversation id is dropped, never passed on", () => {
    const r = identify(req({ "x-ws-token": TOKEN, "x-user-id": "{{LIBRECHAT_USER_ID}}", "x-conversation-id": "new" }), cfg);
    expect(r).toEqual({ userId: "", conversationId: "", variant: "co-consult" });
    const up = identify(req({ "x-ws-token": TOKEN, "x-user-id": USER.toUpperCase(), "x-conversation-id": "../x" }), cfg);
    expect(up).toEqual({ userId: "", conversationId: "", variant: "co-consult" });
  });
});
