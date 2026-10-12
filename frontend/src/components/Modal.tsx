import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

import { bringToasts } from "../toasts";

/** What had the focus when each dialog opened. */
const openers = new WeakMap<Element, Element | null>();

/** Two dialogs can close at once, and what opened the upper one is gone with the lower one. */
function reachableOpener(dialog: HTMLElement): Element | null {
  let opener = openers.get(dialog) ?? null;
  for (;;) {
    const around = opener?.closest("dialog");
    if (!around || around.open) return opener;
    opener = openers.get(around) ?? null;
  }
}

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
    openers.set(element, document.activeElement);
    element.showModal();
    element.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const takeToastsBack = bringToasts(element);
    return () => {
      takeToastsBack();
      element.close();
      // The browser gives the focus back, but only to where it can go at this moment.
      if (document.activeElement === document.body || element.contains(document.activeElement)) {
        (reachableOpener(element) as HTMLElement | null)?.focus();
      }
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
