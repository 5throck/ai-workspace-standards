"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

/** Keep an absolute popover in the viewport and dismiss it from anywhere. */
export function usePopover(open: boolean, dismiss: () => void) {
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const popoverRef = useRef<HTMLSpanElement>(null);
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  useLayoutEffect(() => {
    const popover = popoverRef.current;
    if (!open || !popover) return;
    const position = () => {
      popover.style.left = "0px";
      const rect = popover.getBoundingClientRect();
      const margin = 8;
      const shift = Math.min(0, document.documentElement.clientWidth - margin - rect.right);
      popover.style.left = `${Math.max(margin - rect.left, shift)}px`;
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(popover);
    window.addEventListener("resize", position);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) dismissRef.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissRef.current();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return { wrapperRef, popoverRef };
}
