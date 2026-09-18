/** Where all floating messages are stacked. It exists before the first message, because screen readers
 * announce only what changes in a region they know. An open dialog takes it in, as everything outside
 * of it is out of reach. */
export function toastRegion(): HTMLElement {
  let region = document.querySelector<HTMLElement>(".toasts");
  if (!region) {
    region = document.createElement("div");
    region.className = "toasts";
    region.setAttribute("aria-live", "polite");
    document.body.append(region);
  }
  return region;
}
