import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

import { toastRegion } from "../toasts";

interface ModalProps {
  label: string;
  /** "alertdialog" interrupts with a question. */
  role?: "dialog" | "alertdialog";
  className?: string;
  /** Escape, or the browser's own way to close a dialog. */
  onClose: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  children: ReactNode;
}

/** A native dialog: the rest of the page cannot be reached, and the focus returns when it closes.
 * It starts at the element marked with `data-autofocus`, else at the first one. */
export function Modal({ label, role = "dialog", className = "", onClose, onKeyDown, children }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current!;
    const around = document.activeElement?.closest<HTMLElement>("section[tabindex], main");
    element.showModal();
    element.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const toasts = toastRegion();
    const home = toasts.parentElement!;
    element.append(toasts);
    return () => {
      home.append(toasts);
      element.close();
      // The button that opened it may be gone or disabled by now.
      if (document.activeElement === document.body) around?.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className={`modal ${className}`}
      role={role}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        // A list that is open inside has used the key for itself.
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        onClose();
      }}
    >
      {children}
    </dialog>
  );
}
