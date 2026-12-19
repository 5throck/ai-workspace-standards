/* Pure UI helpers shared by app.js and unit tests — NO DOM access here, so the
   logic is testable with bun:test (QA round 4 items 3 and 6). Loaded before
   app.js via <script src="/ui-utils.js" defer>; app.js consumes window.UIUtils. */
(function (root) {
  "use strict";

  /**
   * Rewrite ONLY the snapshot param of a deep-link hash, preserving the tab
   * path and every other parameter (QA round 4 item 3): a bad pinned snapshot
   * must not silently turn #/history?snapshot=sg-bogus&scope=co-deck into
   * #/explore. Pass null to drop the param (pin cleared by recovery).
   */
  function rewriteSnapshotParam(rawHash, snapshotId) {
    const raw = String(rawHash == null ? "" : rawHash).replace(/^#\/?/, "");
    const qIndex = raw.indexOf("?");
    const path = qIndex === -1 ? raw : raw.slice(0, qIndex);
    const query = qIndex === -1 ? "" : raw.slice(qIndex + 1);
    const params = new URLSearchParams(query);
    if (snapshotId) {
      params.set("snapshot", String(snapshotId));
    } else {
      params.delete("snapshot");
    }
    const next = params.toString();
    return "#/" + path + (next ? "?" + next : "");
  }

  /**
   * Read a single query param from a hash string (QA round 5 item 6).
   */
  function getParam(rawHash, name) {
    const raw = String(rawHash == null ? "" : rawHash).replace(/^#\/?/, "");
    const qIndex = raw.indexOf("?");
    if (qIndex === -1) return null;
    return new URLSearchParams(raw.slice(qIndex + 1)).get(name);
  }

  /**
   * Set (or delete, when value is null) one param on a hash string, preserving
   * the tab path and every other param (QA round 5 item 6).
   */
  function setParam(rawHash, name, value) {
    const raw = String(rawHash == null ? "" : rawHash).replace(/^#\/?/, "");
    const qIndex = raw.indexOf("?");
    const path = qIndex === -1 ? raw : raw.slice(0, qIndex);
    const params = new URLSearchParams(qIndex === -1 ? "" : raw.slice(qIndex + 1));
    if (value === null || value === undefined) params.delete(name);
    else params.set(name, String(value));
    const next = params.toString();
    return "#/" + path + (next ? "?" + next : "");
  }

  /**
   * Node-list label: RAW concatenation. Escaping happens EXACTLY ONCE at the
   * render site (esc(label)) — QA round 4 item 6. Never pre-escape here.
   */
  function nodeListEntryLabel(n) {
    const label = (n && (n.label || n.id)) || "";
    const versionPart = n && n.version ? " · v" + n.version : " · version unknown";
    return label + versionPart;
  }

  const api = {
    rewriteSnapshotParam: rewriteSnapshotParam,
    nodeListEntryLabel: nodeListEntryLabel,
    getParam: getParam,
    setParam: setParam,
  };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.UIUtils = api;
})(typeof window !== "undefined" ? window : globalThis);
