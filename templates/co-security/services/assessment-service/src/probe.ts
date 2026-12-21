/**
 * Runnable probe entry point (`bun run probe`) — TEMPLATE STARTER.
 *
 * Reads the client env contract (see README "Client env contract"), calls
 * health() + probe(), prints the probe result as JSON, and exits 0 (probe ok,
 * with or without a non-failing warning) or 1 (probe failed). A warning is
 * printed to stderr as `probe: WARNING (<warning>)` and does NOT change the exit
 * code. This is what makes the skeleton runnable rather than merely compiling: no
 * panel or app code is needed to verify the sidecar is reachable, is ARTEX, and
 * answers its authenticated surface.
 *
 * Version note: the unauthenticated `GET /api/health` on the pinned v0.7.2 image
 * answers `{"ok":true}` only (unchanged from v0.7.1; a runtime version is included
 * only on the authenticated response, which this probe does not call), so the probe
 * passes with the warning `version_unverified` and no `version` field. The version
 * check for that image is the ARTEX_TAG pin / image label, not this probe.
 */
import { ArtexClient } from "./services/artex-client";

function fail(message: string): never {
  console.error(`probe: ${message}`);
  process.exit(1);
}

const baseUrl = process.env.ARTEX_BASE_URL || "http://127.0.0.1:8787";
const minVersion = process.env.ARTEX_MIN_VERSION || "0.7.1";
// Runtime credential, deliberately NOT a .env.sample row (that name is the retired
// upstream panel variable; the pinned panel ignores it). The probe reads it from the
// environment at invocation time — README "Client env contract".
const password = process.env.ARTEX_ADMIN_PASSWORD;
if (!password) fail("ARTEX_ADMIN_PASSWORD is not set — export the /setup credential and re-run.");
const enforceVersionFloor = process.env.ARTEX_ENFORCE_VERSION_FLOOR !== "false";

const client = new ArtexClient({ baseUrl, minVersion, enforceVersionFloor, password });

try {
  const health = await client.health();
  console.log(
    `health: ok=${health.ok} service=${health.service ?? "(not reported)"} version=${health.version ?? "(not reported)"}`,
  );
  const result = await client.probe(true);
  console.log(JSON.stringify(result, null, 2));
  if (result.warning) console.error(`probe: WARNING (${result.warning})`);
  if (!result.ok) {
    console.error(`probe: FAILED (${result.reason ?? "unknown"}) — see the JSON above.`);
    process.exit(1);
  }
  console.log("probe: OK");
} catch (err) {
  fail(String(err));
}
