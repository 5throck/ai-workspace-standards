/**
 * Outbound HTTP for application code: the SSRF guard of scripts/lib/ssrf.ts behind the training-profile
 * preflight (design §9.2 - fail closed before DNS resolution or any network activity). Application code
 * imports `safeFetch` from here, never from scripts/lib/ssrf.ts; tests/unit/guarded-fetch.test.ts checks it.
 * scripts/lib/ssrf.ts is a delivered common file, so the guard lives here instead of in a local patch of it.
 */
import { safeFetch as ssrfSafeFetch, type SafeFetchInit } from "../../scripts/lib/ssrf.ts";
import { assertIntegrationAllowed } from "./deployment-profile.ts";

export async function safeFetch(targetUrl: string, init: SafeFetchInit = {}): Promise<Response> {
  assertIntegrationAllowed();
  return ssrfSafeFetch(targetUrl, init);
}
