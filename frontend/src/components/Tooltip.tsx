import { useEffect, useRef, useState, type ReactNode } from "react";

import { Popup } from "./Popup";

interface TooltipProps {
  /** Says in short what the button does. The button has a label of its own, so this is only for the eye. */
  text: string;
  className?: string;
  children: ReactNode;
}

/** A hint at a button that shows only an icon, when it is pointed at or has the focus by keyboard.
 * How long it waits is in the style sheet. */
export function Tooltip({ text, className = "", children }: TooltipProps) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <span
      ref={anchor}
      className={`has-tooltip ${className}`}
      onPointerEnter={({ pointerType }) => pointerType !== "touch" && setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onPointerDown={() => setOpen(false)}
      onFocus={({ target }) => target.matches(":focus-visible") && setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      <Popup open={open} anchor={anchor} align="center" className="tooltip" aria-hidden="true">
        {text}
      </Popup>
    </span>
  );
}
