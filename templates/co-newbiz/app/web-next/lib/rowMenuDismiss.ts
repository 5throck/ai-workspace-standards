/** Register the dismissal rules for a positioned row menu. */
export function listenForRowMenuDismissal(
  menu: () => HTMLElement | null,
  trigger: () => HTMLElement | null,
  close: () => void,
  reposition: () => void = () => {},
) {
  const initialWidth = window.innerWidth;
  const onDown = (event: PointerEvent) => {
    const target = event.target as Node;
    if (!menu()?.contains(target) && !trigger()?.contains(target)) close();
  };
  const onResize = () => {
    if (window.innerWidth !== initialWidth) close();
    else reposition();
  };
  const onScroll = (event: Event) => {
    if (!menu()?.contains(event.target as Node)) close();
  };
  document.addEventListener("pointerdown", onDown);
  window.addEventListener("resize", onResize);
  window.addEventListener("scroll", onScroll, true);
  return () => {
    document.removeEventListener("pointerdown", onDown);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("scroll", onScroll, true);
  };
}
