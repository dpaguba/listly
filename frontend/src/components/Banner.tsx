import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { Icon } from "./Icon";

export type BannerMessage = { kind: "ok" | "err"; text: string } | null;

interface BannerProps {
  message: BannerMessage;
  onDismiss?: () => void;
  /** Success fades on its own; an error stays until it is dismissed. */
  autoDismissMs?: number;
  /** An error is shown above the page too, because what caused it can be anywhere on it. */
  floating?: boolean;
}

export function Banner({ message, onDismiss, autoDismissMs = 4000, floating = false }: BannerProps) {
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  });

  useEffect(() => {
    if (message?.kind !== "ok") return;
    const timer = setTimeout(() => dismiss.current?.(), autoDismissMs);
    return () => clearTimeout(timer);
  }, [message, autoDismissMs]);

  if (!message) return null;
  const isError = message.kind === "err";
  const banner = (
    <div className={isError ? "banner error" : "banner success-msg"} role={isError ? "alert" : "status"}>
      <span>{message.text}</span>
      {isError && onDismiss && (
        <button className="icon-button" aria-label="Dismiss" onClick={onDismiss}>
          <Icon name="close" />
        </button>
      )}
    </div>
  );
  return isError && !floating ? banner : createPortal(banner, toasts());
}

/** Where all floating messages are stacked. */
function toasts(): HTMLElement {
  let element = document.querySelector<HTMLElement>(".toasts");
  if (!element) {
    element = document.createElement("div");
    element.className = "toasts";
    document.body.append(element);
  }
  return element;
}
