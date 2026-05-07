import type { ListingPlatform } from "./model.js";

/** Puts a product on a platform through the browser on this computer. */
export interface Publisher {
  publish(productId: string, platform: ListingPlatform): Promise<void>;
  isBusy(): boolean;
}
