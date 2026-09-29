import { useEffect, useLayoutEffect, useRef, type HTMLAttributes, type RefObject } from "react";

/** Between the popup and what it belongs to, and the least distance to the edge of the window. */
const GAP = 6;

/** Opens upward when the popup would otherwise be cut off by the bottom of the window and there is more
 * room above than below. */
export function shouldDropUp(spaceBelow: number, spaceAbove: number, height: number): boolean {
  return spaceBelow < height + 2 * GAP && spaceAbove > spaceBelow;
}

/** Moves a stretch of this size into the window. */
function inside(start: number, size: number, space: number): number {
  return Math.max(GAP, Math.min(start, space - size - GAP));
}

interface PopupProps extends HTMLAttributes<HTMLDivElement> {
  open: boolean;
  /** What it opens beside. */
  anchor: RefObject<HTMLElement | null>;
  align?: "start" | "center";
  /** At least as wide as the anchor. */
  wide?: boolean;
  /** Pressed anywhere outside of the popup and its anchor. */
  onOutside?: () => void;
}

/** What opens over the page: lists, the calendar, hints. The browser draws it above everything, so no
 * dialog or panel cuts it off. It stays in the document while it is closed, to be able to fade out. */
export function Popup({ open, anchor, align = "start", wide = false, onOutside, className, ...rest }: PopupProps) {
  const popup = useRef<HTMLDivElement>(null);
  const outside = useRef(onOutside);
  useEffect(() => {
    outside.current = onOutside;
  });

  useLayoutEffect(() => {
    if (!open) return;
    const element = popup.current!;

    const place = () => {
      const box = anchor.current!.getBoundingClientRect();
      if (wide) element.style.minWidth = `${box.width}px`;
      const { offsetWidth: width, offsetHeight: height } = element;
      // The window without its scrollbars.
      const { clientWidth, clientHeight } = document.documentElement;
      const up = shouldDropUp(clientHeight - box.bottom, box.top, height);
      element.dataset.side = up ? "above" : "below";
      // Without room on either side it covers the anchor rather than being cut off.
      const top = up ? box.top - GAP - height : box.bottom + GAP;
      const left = align === "center" ? box.left + (box.width - width) / 2 : box.left;
      element.style.top = `${inside(top, height, clientHeight)}px`;
      element.style.left = `${inside(left, width, clientWidth)}px`;
    };
    const onScroll = (event: Event) => {
      if (event.target !== element) place();
    };
    const onPointerDown = ({ target }: PointerEvent) => {
      if (!element.contains(target as Node) && !anchor.current?.contains(target as Node)) outside.current?.();
    };

    element.showPopover();
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    // The dialog around the anchor may still be moving to its place.
    window.addEventListener("animationend", place);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("animationend", place);
      document.removeEventListener("pointerdown", onPointerDown);
      element.hidePopover();
    };
  }, [open, align, wide]);

  return <div ref={popup} popover="manual" className={`popup ${className ?? ""}`} {...rest} />;
}
