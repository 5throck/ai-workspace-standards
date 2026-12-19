// Atlas safe downloads (2026-12-19 co-workspace UI design, §Artifact and access boundaries:
// "Provide a recoverable error or safe download when preview fails" / "Serve unsupported or
// active file formats as downloads with appropriate content headers").
//
// The helper fetches through the SAME authenticated request path (gateway headers, cookies)
// and hands the bytes to the browser as a one-shot object URL that is revoked after the
// click — no long-lived blob, no persistence, and on any error the caller gets a
// RequestError instead of a silent zero-byte file. Pure and injectable (fetch + document
// anchor factory) — unit-tested by tests/unit/co-workspace-ui-shell.test.ts.

import { gatewayHeaders, parseJsonSafe, RequestError } from "./request.js";

/**
 * Download a gateway resource as a file. `anchorFactory(createHref)` lets tests intercept
 * the click; the production factory appends a temporary anchor and clicks it.
 * Returns { objectUrl, revoked } — the caller may revoke() early; the default auto-revokes
 * after the click lands (a microtask later, so the navigation survives).
 */
export async function downloadAsFile({
  url,
  name = "download",
  method = "GET",
  body,
  fetchImpl = globalThis.fetch,
  anchorFactory = defaultAnchorFactory,
}) {
  let res;
  try {
    res = await fetchImpl(url, {
      method,
      headers: gatewayHeaders(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      credentials: "same-origin",
    });
  } catch {
    throw new RequestError(0, "network error", null, false);
  }
  if (!res.ok) {
    const data = parseJsonSafe(await res.text().catch(() => ""));
    throw new RequestError(res.status, data.error ?? `HTTP ${res.status}`, data.code ?? null, res.status === 401);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  anchorFactory(objectUrl, name);
  // Revoke on the next macrotask: the click must resolve the URL before it dies.
  setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  return { objectUrl, size: blob.size };
}

function defaultAnchorFactory(objectUrl, name) {
  if (typeof document === "undefined") return;
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Safe in-memory text download (artifact preview download path): builds a Blob object
 * URL, clicks a one-shot anchor and revokes the URL — never persists bytes. Injectable
 * (doc/urlImpl/anchorFactory) so the unit suite runs without a browser. */
export function downloadTextFile({ name = "download.txt", text = "", doc: docOpt = globalThis.document, urlImpl = globalThis.URL, anchorFactory } = {}) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const href = urlImpl.createObjectURL(blob);
  if (anchorFactory) {
    anchorFactory(href, name);
  } else if (docOpt) {
    const a = docOpt.createElement("a");
    a.href = href;
    a.download = name;
    docOpt.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => urlImpl.revokeObjectURL(href), 0);
  return { size: blob.size };
}
