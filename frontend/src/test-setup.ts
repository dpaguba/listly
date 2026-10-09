import "@testing-library/jest-dom/vitest";
import { beforeEach } from "vitest";

// jsdom has no layout and does not open dialogs.
window.scrollTo = () => {};
const focusedBefore = new WeakMap<HTMLDialogElement, Element | null>();
HTMLDialogElement.prototype.showModal = function () {
  focusedBefore.set(this, document.activeElement);
  this.open = true;
  this.querySelector<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled), textarea")?.focus();
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
  const before = focusedBefore.get(this);
  // In a browser nothing inside of a closed dialog, or outside of an open one, takes the focus.
  const modal = [...document.querySelectorAll("dialog[open]")].at(-1);
  if (before instanceof HTMLElement && !before.closest("dialog:not([open])") && (!modal || modal.contains(before))) {
    before.focus();
  }
};

// All tests of a file share one window, so its address has to be put back.
beforeEach(() => history.replaceState(null, "", "/"));

// It hides popovers, but cannot show them.
HTMLElement.prototype.showPopover = function () {
  this.style.display = "block";
};
HTMLElement.prototype.hidePopover = function () {
  this.style.display = "";
};
Element.prototype.scrollIntoView = () => {};
