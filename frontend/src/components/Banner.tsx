import { useEffect } from "react";

export type BannerMessage = { kind: "ok" | "err"; text: string } | null;

interface BannerProps {
  message: BannerMessage;
  onDismiss?: () => void;
  /** Success fades on its own; an error stays until it is dismissed. */
  autoDismissMs?: number;
}

export function Banner({ message, onDismiss, autoDismissMs = 4000 }: BannerProps) {
  useEffect(() => {
    if (!message || message.kind !== "ok" || !onDismiss) return;
    const timer = setTimeout(onDismiss, autoDismissMs);
    return () => clearTimeout(timer);
  }, [message, autoDismissMs, onDismiss]);

  if (!message) return null;
  return (
    <div
      className={message.kind === "ok" ? "success-msg" : "error"}
      role={message.kind === "err" ? "alert" : "status"}
      aria-live={message.kind === "err" ? "assertive" : "polite"}
    >
      {message.text}
    </div>
  );
}
