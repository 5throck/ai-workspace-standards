// Tiny DOM helpers shared by the modular workspace modules (also used by shell.js).

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = String(v);
    else if (k === "html") node.innerHTML = String(v);
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, String(v));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** Modal dialog (dismissible by default; a non-dismissible one is the forced password
 * change). Returns the overlay element — `.remove()` closes it. */
export function showModal({ title, bodyHtml, dismissible = true }) {
  const wrap = el("div", { class: "ws-modal-wrap" });
  wrap.innerHTML = `<div class="ws-modal" role="dialog" aria-modal="true" aria-label="${String(title).replace(/"/g, "&quot;")}"><h3>${String(title).replace(/</g, "&lt;")}</h3>${bodyHtml}</div>`;
  document.body.appendChild(wrap);
  if (dismissible) wrap.addEventListener("click", (e) => { if (e.target === wrap) wrap.remove(); });
  return wrap;
}

export function esc(v) {
  return String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
