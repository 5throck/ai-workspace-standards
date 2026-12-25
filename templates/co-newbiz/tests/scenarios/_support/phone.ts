// Phone browser-context options (design 2026-12-10-mobile-phone-ui-design §7).
// A plain narrowed desktop window never matches `(pointer: coarse)` or `(hover: none)` and ignores the
// meta viewport, which is how the mobile audit gap went unnoticed. Every phone assertion uses this context.
export const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

export interface PhoneViewport {
  width: number;
  height: number;
}

/** Options for `browser.newContext(...)`; spread extra fields (storageState, locale) after the call. */
export function phoneContextOptions(viewport: PhoneViewport) {
  return {
    viewport,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    userAgent: IPHONE_UA,
  };
}
