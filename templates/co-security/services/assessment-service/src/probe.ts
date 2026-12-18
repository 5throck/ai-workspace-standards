/**
 * Runnable probe entry point (`bun run probe`) — TEMPLATE STARTER.
 *
 * Reads the client env contract (see README "Client env contract"), calls
 * health() + probe(), prints the probe result as JSON, and exits 0 (probe ok)
 * or 1 (probe failed). This is what makes the skeleton runnable rather than
 * merely compiling: no panel or app code is needed to verify the sidecar is
 * reachable, is ARTEX, satisfies the version floor, and answers its
 * authenticated surface.
 */
import { ArtexClient } from "./services/artex-client";

function fail(message: string): never {
  console.error(`probe: ${message}`);
  process.exit(1);
}

const baseUrl = process.env.ARTEX_BASE_URL || "http://127.0.0.1:8787";
const minVersion = process.env.ARTEX_MIN_VERSION || "0.7.1";
// Runtime credential, deliberately NOT a .env.sample row (that name is the retired
// upstream panel variable; v0.7.1 panels ignore it). The probe reads it from the
// environment at invocation time — README "Client env contract".
const password = process.env.ARTEX_ADMIN_PASSWORD;
if (!password) fail("ARTEX_ADMIN_PASSWORD is not set — export the /setup credential and re-run.");
const enforceVersionFloor = process.env.ARTEX_ENFORCE_VERSION_FLOOR !== "false";

const client = new ArtexClient({ baseUrl, minVersion, enforceVersionFloor, password });

try {
  const health = await client.health();
  console.log(`health: service=${health.service} version=${health.version || "dev"}`);
  const result = await client.probe(true);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) {
    console.error(`probe: FAILED (${result.reason ?? "unknown"}) — see the JSON above.`);
    process.exit(1);
  }
  console.log("probe: OK");
} catch (err) {
  fail(String(err));
}
