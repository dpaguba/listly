import type { Product } from "./types";

/** Whether Listly knows an ad of the product on Kleinanzeigen that it can delete. */
export function hasAdToDelete({ listings }: Pick<Product, "listings">): boolean {
  return listings.some(
    ({ platform, status, external_url }) =>
      platform === "kleinanzeigen" && (status === "published" || status === "check") && Boolean(external_url),
  );
}

export function countAds(count: number): string {
  return `${count} ${count === 1 ? "ad" : "ads"}`;
}
