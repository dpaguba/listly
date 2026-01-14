import { invoke } from "@tauri-apps/api/core";

import type {
  ListingPatch,
  ListingPlatform,
  PostOutcome,
  Product,
  ProductPatch,
  ProductStatus,
  PromptForProduct,
  Settings,
} from "./types";

export function listProducts(status?: ProductStatus): Promise<Product[]> {
  return invoke("list_all_products", { status: status ?? null });
}

export function readProduct(id: string): Promise<Product | null> {
  return invoke("read_product", { id });
}

export function addProduct(notes: string | null): Promise<Product> {
  return invoke("add_product", { notes });
}

export function patchProduct(id: string, patch: ProductPatch): Promise<Product> {
  return invoke("patch_product", { id, patch });
}

export function removeProduct(id: string, keepRecord: boolean): Promise<void> {
  return invoke("remove_product", { id, keepRecord });
}

export function addPhotos(id: string, paths: string[]): Promise<{ id: string; filename: string }[]> {
  return invoke("add_photos", { id, paths });
}

export function deletePhoto(photoId: string): Promise<void> {
  return invoke("delete_photo", { photoId });
}

export function promptForProduct(id: string): Promise<PromptForProduct> {
  return invoke("prompt_for_product", { id });
}

export function applyClaudeDraft(id: string, json: string): Promise<Product> {
  return invoke("apply_claude_draft", { id, json });
}

export function saveListing(
  productId: string,
  platform: ListingPlatform,
  patch: ListingPatch,
): Promise<void> {
  return invoke("save_listing", { productId, platform, patch });
}

export function photoFolder(id: string): Promise<string> {
  return invoke("photo_folder", { id });
}

export function publish(
  id: string,
  platform: ListingPlatform,
  autoSubmit: boolean,
): Promise<PostOutcome> {
  return invoke("publish", { id, platform, autoSubmit });
}

export function openPlatformLogin(platform: ListingPlatform): Promise<void> {
  return invoke("open_platform_login", { platform });
}

export function finishPlatformLogin(platform: ListingPlatform): Promise<void> {
  return invoke("finish_platform_login", { platform });
}

export function scrapeCategories(platform: ListingPlatform): Promise<{ roots: unknown[] }> {
  return invoke("scrape_categories", { platform });
}

export function readSettings(): Promise<Settings> {
  return invoke("read_settings");
}

export function writeSettings(settings: Settings): Promise<Settings> {
  return invoke("write_settings", { settings });
}

/** The backend answers with a plain string, so an error is shown as it arrives. */
export function messageOf(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return String(error);
}
