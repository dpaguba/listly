import type {
  ListingPatch,
  ListingPlatform,
  Photo,
  Product,
  ProductPatch,
  ProductStatus,
  PromptForProduct,
  SaleInput,
  SalesReport,
  Settings,
  SettingsAnswer,
} from "./types";

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "Content-Type": "application/json" };
  }

  let response: Response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch {
    throw new Error("Listly is not running. Start it again on this computer, then retry.");
  }
  if (response.status === 204) return undefined as T;
  const answer = await response.json().catch(() => null);
  if (!response.ok || answer === null) {
    throw new ApiError(answer?.error ?? `The server answered with status ${response.status}.`, response.status);
  }
  return answer;
}

export function listProducts(status?: ProductStatus): Promise<Product[]> {
  return request("GET", status ? `/products?status=${status}` : "/products");
}

/** Null when the product was deleted. */
export async function readProduct(id: string): Promise<Product | null> {
  try {
    return await request<Product>("GET", `/products/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** Creates the product with all its photos, or nothing. */
export function createProduct(photos: File[], notes: string): Promise<Product> {
  const form = new FormData();
  form.append("notes", notes);
  for (const photo of photos) form.append("files", photo);
  return request("POST", "/products", form);
}

export function patchProduct(id: string, patch: ProductPatch): Promise<Product> {
  return request("PATCH", `/products/${id}`, patch);
}

export function removeProduct(id: string): Promise<void> {
  return request("DELETE", `/products/${id}`);
}

export function photoUrl(productId: string, photo: Photo): string {
  return `/api/products/${productId}/photos/${photo.key}`;
}

export function promptForProduct(id: string): Promise<PromptForProduct> {
  return request("GET", `/products/${id}/prompt`);
}

export function applyClaudeDraft(id: string, json: string): Promise<Product> {
  return request("POST", `/products/${id}/draft`, { json });
}

export function saveListing(id: string, platform: ListingPlatform, patch: ListingPatch): Promise<Product> {
  return request("PATCH", `/products/${id}/listings/${platform}`, patch);
}

/** Resolves once the product is claimed. How it goes on is in the product itself. */
export function publishProduct(id: string, platform: ListingPlatform): Promise<unknown> {
  return request("POST", `/products/${id}/publish/${platform}`);
}

/** Answers the question whether a listing that may be online really is. */
export function confirmListing(id: string, platform: ListingPlatform, online: boolean): Promise<Product> {
  return request("POST", `/products/${id}/listings/${platform}/resolve`, { online });
}

export function markTakenDown(id: string, platform: ListingPlatform): Promise<Product> {
  return request("POST", `/products/${id}/listings/${platform}/taken-down`);
}

export function releaseClaim(id: string): Promise<Product> {
  return request("DELETE", `/products/${id}/claim`);
}

export function recordSale(id: string, sale: SaleInput): Promise<Product> {
  return request("POST", `/products/${id}/sale`, sale);
}

export function readSales(year?: number): Promise<SalesReport> {
  return request("GET", year ? `/sales?year=${year}` : "/sales");
}

/** The person at this computer. */
export function readUser(): Promise<{ user: string }> {
  return request("GET", "/me");
}

export function openSignIn(platform: ListingPlatform): Promise<void> {
  return request("POST", `/login/${platform}/open`);
}

export function finishSignIn(platform: ListingPlatform): Promise<void> {
  return request("POST", `/login/${platform}/done`);
}

export function refreshCategories(platform: ListingPlatform): Promise<{ count: number }> {
  return request("POST", `/categories/${platform}`);
}

export function openPhotoFolder(id: string): Promise<{ folder: string }> {
  return request("POST", `/products/${id}/open-folder`);
}

export function readSettings(): Promise<SettingsAnswer> {
  return request("GET", "/settings");
}

export function writeSettings(settings: Settings): Promise<SettingsAnswer> {
  return request("PUT", "/settings", settings);
}

/** Calls back whenever the server on this computer has changed a product, and with null when any
 * may have changed because the connection was lost for a while. Returns how to stop. */
export function watchProducts(onChange: (productId: string | null) => void): () => void {
  const source = new EventSource("/api/events");
  let opened = false;
  source.onopen = () => {
    if (opened) onChange(null);
    opened = true;
  };
  source.onmessage = (event) => onChange((JSON.parse(event.data) as { productId: string }).productId);
  return () => source.close();
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
