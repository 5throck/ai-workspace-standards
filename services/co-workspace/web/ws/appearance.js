import { getPref, setPref } from "./prefs.js";
import { el } from "./dom.js";

export const FONT_STACKS = Object.freeze({
  default: 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  modern: '"Avenir Next", "Segoe UI", system-ui, sans-serif',
  readable: 'Verdana, "Noto Sans", sans-serif',
});
export const TEXT_SIZES = Object.freeze(["100", "113", "127", "140"]);
// Visual-usability design: Korean UI keeps the selected workspace font first and adds
// explicit Korean-capable fallbacks (platform Korean fonts first, then a generic sans).
export const KOREAN_FALLBACKS = '"Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';

export function fontStackFor(font, doc) {
  const base = FONT_STACKS[font] ?? FONT_STACKS.default;
  const lang = String(doc?.documentElement?.lang ?? "").toLowerCase();
  return lang.startsWith("ko") ? `${base}, ${KOREAN_FALLBACKS}` : base;
}

export function appearanceValues(font, size) {
  return {
    font: Object.hasOwn(FONT_STACKS, font) ? font : "default",
    size: TEXT_SIZES.includes(size) ? size : "100",
  };
}

export function mountAppearance({ doc, storage, tr, onThemeChange }) {
  const details = el("details", { class: "ws-appearance" });
  const summary = el("summary");
  const panel = el("div", { class: "ws-appearance-panel" });
  const themeLabel = el("label"), fontLabel = el("label"), sizeLabel = el("label");
  const themeText = el("span"), fontText = el("span"), sizeText = el("span");
  const themeSelect = el("select", { "data-setting": "theme" });
  const fontSelect = el("select", { "data-setting": "font" });
  const sizeSelect = el("select", { "data-setting": "size" });
  const reset = el("button", { type: "button", class: "ws-btn" });
  themeLabel.append(themeText, themeSelect);
  fontLabel.append(fontText, fontSelect);
  sizeLabel.append(sizeText, sizeSelect);
  panel.append(themeLabel, fontLabel, sizeLabel, reset);
  details.append(summary, panel);
  let values = appearanceValues(getPref(storage, "font", "default"), getPref(storage, "text-size", "100"));
  let theme = getPref(storage, "theme", "system");
  if (!["system", "light", "dark"].includes(theme)) theme = "system";
  const media = doc.defaultView?.matchMedia?.("(prefers-color-scheme: light)");

  function apply() {
    doc.documentElement.style.setProperty("--font", fontStackFor(values.font, doc));
    doc.documentElement.style.fontSize = `${values.size}%`;
    const effective = theme === "system" ? (media?.matches ? "light" : "dark") : theme;
    doc.documentElement.dataset.theme = effective;
    themeSelect.value = theme;
    fontSelect.value = values.font;
    sizeSelect.value = values.size;
    // EVERY effective theme change is announced here — including changes that bypass
    // the shell wrapper: this module's own Appearance-panel selector, the OS
    // prefers-color-scheme media change while the theme is "system", and initial paint.
    onThemeChange?.(effective);
  }
  function persist() {
    setPref(storage, "font", values.font);
    setPref(storage, "text-size", values.size);
    apply();
  }
  function paint() {
    summary.textContent = tr("appearance.title");
    themeText.textContent = tr("appearance.theme");
    fontText.textContent = tr("appearance.font");
    sizeText.textContent = tr("appearance.size");
    reset.textContent = tr("appearance.reset");
    themeSelect.replaceChildren(...["system", "light", "dark"].map((name) => el("option", { value: name, text: tr(`appearance.theme${name[0].toUpperCase()}${name.slice(1)}`) })));
    fontSelect.replaceChildren(...Object.keys(FONT_STACKS).map((name) => el("option", { value: name, text: tr(`appearance.${name}`) })));
    sizeSelect.replaceChildren(...TEXT_SIZES.map((size) => el("option", { value: size, text: `${size}%` })));
    apply();
  }
  fontSelect.addEventListener("change", () => { values = appearanceValues(fontSelect.value, values.size); persist(); });
  function setTheme(value) {
    theme = ["system", "light", "dark"].includes(value) ? value : "system";
    setPref(storage, "theme", theme);
    apply();
  }
  themeSelect.addEventListener("change", () => setTheme(themeSelect.value));
  media?.addEventListener?.("change", () => { if (theme === "system") apply(); });
  sizeSelect.addEventListener("change", () => { values = appearanceValues(values.font, sizeSelect.value); persist(); });
  reset.addEventListener("click", () => { values = appearanceValues("default", "100"); persist(); });
  details.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && details.open) { event.stopPropagation(); details.open = false; summary.focus(); }
  });
  paint();
  // Settings-profile design: the dialog drives the same preferences as the topbar panel
  // (same storage keys, same apply) and the panel repaints from this module's state.
  return {
    element: details,
    paint,
    setTheme,
    state: () => ({ theme, font: values.font, size: values.size }),
    effectiveTheme: () => (theme === "system" ? (media?.matches ? "light" : "dark") : theme),
    setFont: (font) => { values = appearanceValues(font, values.size); persist(); },
    setSize: (size) => { values = appearanceValues(values.font, size); persist(); },
    reset: () => { values = appearanceValues("default", "100"); persist(); },
  };
}
