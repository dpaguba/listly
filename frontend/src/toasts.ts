/** The dialogs that are open, the topmost last. */
const dialogs: HTMLElement[] = [];

/** Where all floating messages are stacked. It exists before the first message, because screen readers
 * announce only what changes in a region they know. */
export function toastRegion(): HTMLElement {
  let region = document.querySelector<HTMLElement>(".toasts");
  if (!region) {
    region = document.createElement("div");
    region.className = "toasts";
    region.setAttribute("aria-live", "polite");
    region.popover = "manual";
    document.body.append(region);
    region.showPopover();
  }
  return region;
}

/** An open dialog takes the messages in, as everything outside of it is out of reach. As a popover they
 * keep their place in the window, whatever the dialog around them does. Returns how to undo it. */
export function bringToasts(dialog: HTMLElement): () => void {
  dialogs.push(dialog);
  move();
  return () => {
    dialogs.splice(dialogs.indexOf(dialog), 1);
    move();
  };
}

function move(): void {
  const region = toastRegion();
  const home = dialogs.at(-1) ?? document.body;
  if (region.parentElement === home) return;
  // They are already there, so they do not come in a second time.
  for (const toast of region.children) toast.setAttribute("data-seen", "");
  home.append(region);
  region.showPopover();
}
