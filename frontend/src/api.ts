import type {
  DeletionState,
  ListingPatch,
  ListingPlatform,
  Me,
  Photo,
  Product,
  ProductPatch,
  PromptForProduct,
  SaleInput,
  SalesReport,
  Settings,
  SettingsAnswer,
  SetupChoice,
} from "./types";

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Nobody has chosen a storage yet. */
    readonly needsSetup = false,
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
    const message = answer?.error ?? `The server answered with status ${response.status}.`;
    throw new ApiError(message, response.status, answer?.setup === true);
  }
  return answer;
}

interface Freshness {
  /** Read from the storage now, and not from what the server still knows. */
  fresh?: boolean;
}

export function listProducts({ fresh }: Freshness = {}): Promise<Product[]> {
  return request("GET", withQuery("/products", { fresh }));
}

function withQuery(path: string, { year, fresh }: Freshness & { year?: number }): string {
  const query = new URLSearchParams();
  if (year) query.set("year", String(year));
  if (fresh) query.set("fresh", "1");
  return query.size > 0 ? `${path}?${query}` : path;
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

/** The photo itself, or a small square of it for lists. */
export function photoUrl(productId: string, photo: Photo, size?: "thumb"): string {
  return `/api/products/${productId}/photos/${photo.key}${size ? `/${size}` : ""}`;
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

export function readSales(year?: number, { fresh }: Freshness = {}): Promise<SalesReport> {
  return request("GET", withQuery("/sales", { year, fresh }));
}

/** The person at this computer. */
export function readUser(): Promise<Me> {
  return request("GET", "/me");
}

/** The same at the start of the page. Null when Listly has to be set up first. */
export async function readStart(): Promise<Me | null> {
  try {
    return await readUser();
  } catch (error) {
    if (error instanceof ApiError && error.needsSetup) return null;
    throw error;
  }
}

export function setUp(choice: SetupChoice): Promise<void> {
  return request("POST", "/setup", choice);
}

export async function isSetUp(): Promise<boolean> {
  return !(await request<{ needed: boolean }>("GET", "/setup")).needed;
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

/** Reads all ads of the Kleinanzeigen account. They come through `watchDeletion`. */
export function loadAccountAds(): Promise<unknown> {
  return request("POST", "/kleinanzeigen/deletion/list");
}

/** Deletes the chosen ads for good, if the account still has exactly the shown ones. */
export function deleteAccountAds(shownIds: string[], chosenIds: string[]): Promise<unknown> {
  return request("POST", "/kleinanzeigen/deletion/start", {
    count: chosenIds.length,
    ad_ids: shownIds,
    chosen_ids: chosenIds,
  });
}

/** Resolves once the deletion of the product's ad has begun. The rest comes through `watchDeletion`. */
export function deleteAd(id: string): Promise<unknown> {
  return request("POST", `/products/${id}/listings/kleinanzeigen/delete-ad`);
}

export function stopDeletion(): Promise<void> {
  return request("POST", "/kleinanzeigen/deletion/stop");
}

/** Closes the list or the result. */
export function dismissDeletion(): Promise<void> {
  return request("POST", "/kleinanzeigen/deletion/dismiss");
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

/** All watchers share one connection, because a browser allows only a few to one server. */
let connection: { source: EventSource; watchers: number } | null = null;

function connect(): { source: EventSource; disconnect: () => void } {
  const shared = (connection ??= { source: new EventSource("/api/events"), watchers: 0 });
  shared.watchers += 1;
  return {
    source: shared.source,
    disconnect() {
      shared.watchers -= 1;
      if (shared.watchers > 0) return;
      shared.source.close();
      if (connection === shared) connection = null;
    },
  };
}

/** Calls back whenever the server on this computer has changed a product, and with null when any
 * may have changed because the connection was lost for a while. Returns how to stop. */
export function watchProducts(onChange: (productId: string | null) => void): () => void {
  const { source, disconnect } = connect();
  let opened = source.readyState === source.OPEN;
  const onOpen = () => {
    if (opened) onChange(null);
    opened = true;
  };
  const onMessage = ({ data }: MessageEvent<string>) => onChange((JSON.parse(data) as { productId: string }).productId);
  source.addEventListener("open", onOpen);
  source.addEventListener("message", onMessage);
  return () => {
    source.removeEventListener("open", onOpen);
    source.removeEventListener("message", onMessage);
    disconnect();
  };
}

/** Calls back with the state of the deletion on every connection and on every step. Has to start
 * together with the page, as the server sends the first state only once. Returns how to stop. */
export function watchDeletion(onChange: (state: DeletionState) => void): () => void {
  const { source, disconnect } = connect();
  const onDeletion = ({ data }: MessageEvent<string>) => onChange(JSON.parse(data) as DeletionState);
  source.addEventListener("deletion", onDeletion);
  return () => {
    source.removeEventListener("deletion", onDeletion);
    disconnect();
  };
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
