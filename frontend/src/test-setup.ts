import "@testing-library/jest-dom/vitest";
import { beforeEach } from "vitest";

// jsdom has no layout and does not open dialogs.
window.scrollTo = () => {};
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
  this.querySelector<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled), textarea")?.focus();
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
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
