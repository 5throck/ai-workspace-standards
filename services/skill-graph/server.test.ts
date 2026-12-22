import { expect, test } from "bun:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { authorize } from "./src/server";
import { healthPayload, HEALTH_PATH } from "./src/health";
import { isSupportedSchemaVersion, SCHEMA_VERSION } from "./src/migrations";

test("validates the Cloudflare signature, issuer, audience, expiration and operator", async () => {
  const pair = await generateKeyPair("RS256");
  const pub = await exportJWK(pair.publicKey);
  pub.kid = "test";
  const keys = createLocalJWKSet({ keys: [pub] });
  const issuer = "https://example.cloudflareaccess.com";
  async function sign(email: string, aud = "application", expires = "5m") {
    return new SignJWT({ email }).setProtectedHeader({ alg: "RS256", kid: "test" })
      .setIssuer(issuer).setAudience(aud).setIssuedAt().setExpirationTime(expires).sign(pair.privateKey);
  }
  expect(await authorize(await sign("techcross@gmail.com"), keys, issuer, "application", "techcross@gmail.com")).toBe(true);
  expect(await authorize(await sign("other@example.com"), keys, issuer, "application", "techcross@gmail.com")).toBe(false);
  expect(await authorize(await sign("techcross@gmail.com", "other"), keys, issuer, "application", "techcross@gmail.com")).toBe(false);
  expect(await authorize(await sign("techcross@gmail.com", "application", "-1s"), keys, issuer, "application", "techcross@gmail.com")).toBe(false);
  const wrongKey = await generateKeyPair("RS256");
  const forged = await new SignJWT({ email: "techcross@gmail.com" })
    .setProtectedHeader({ alg: "RS256", kid: "test" }).setIssuer(issuer)
    .setAudience("application").setIssuedAt().setExpirationTime("5m").sign(wrongKey.privateKey);
  expect(await authorize(forged, keys, issuer, "application", "techcross@gmail.com")).toBe(false);
  expect(await authorize(await sign("techcross@gmail.com"), keys, "https://other.cloudflareaccess.com", "application", "techcross@gmail.com")).toBe(false);
  expect(await authorize("invalid", keys, issuer, "application", "techcross@gmail.com")).toBe(false);
});

test("health payload reports the static liveness shape and schema version", () => {
  expect(HEALTH_PATH).toBe("/healthz");
  expect(healthPayload()).toEqual({ ok: true, service: "skill-graph", schemaVersion: SCHEMA_VERSION });
  expect(isSupportedSchemaVersion(SCHEMA_VERSION)).toBe(true);
  expect(isSupportedSchemaVersion(SCHEMA_VERSION + 1)).toBe(false);
});
