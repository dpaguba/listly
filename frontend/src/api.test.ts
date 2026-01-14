import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...args) }));

const api = await import("./api");

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue(undefined);
});

describe("the command layer", () => {
  it("asks for every product when no status is given", async () => {
    await api.listProducts();
    expect(invoke).toHaveBeenCalledWith("list_all_products", { status: null });
  });

  it("passes a status filter through", async () => {
    await api.listProducts("sold");
    expect(invoke).toHaveBeenCalledWith("list_all_products", { status: "sold" });
  });

  it("names each command the backend registered", async () => {
    await api.readProduct("p1");
    await api.addProduct("Größe L");
    await api.patchProduct("p1", { title: "Jacke" });
    await api.removeProduct("p1", true);
    await api.addPhotos("p1", ["/tmp/a.jpg"]);
    await api.deletePhoto("photo-1");
    await api.promptForProduct("p1");
    await api.applyClaudeDraft("p1", "{}");
    await api.saveListing("p1", "vinted", { description: "x" });
    await api.photoFolder("p1");
    await api.publish("p1", "kleinanzeigen", true);
    await api.openPlatformLogin("vinted");
    await api.finishPlatformLogin("vinted");
    await api.scrapeCategories("vinted");
    await api.readSettings();
    await api.writeSettings({
      seller_postal_code: null,
      seller_city: null,
      default_currency: "EUR",
    });

    expect(invoke.mock.calls.map((call) => call[0])).toEqual([
      "read_product",
      "add_product",
      "patch_product",
      "remove_product",
      "add_photos",
      "delete_photo",
      "prompt_for_product",
      "apply_claude_draft",
      "save_listing",
      "photo_folder",
      "publish",
      "open_platform_login",
      "finish_platform_login",
      "scrape_categories",
      "read_settings",
      "write_settings",
    ]);
  });

  it("sends the arguments each command expects", async () => {
    await api.removeProduct("p1", true);
    expect(invoke).toHaveBeenCalledWith("remove_product", { id: "p1", keepRecord: true });

    await api.publish("p1", "vinted", false);
    expect(invoke).toHaveBeenCalledWith("publish", {
      id: "p1",
      platform: "vinted",
      autoSubmit: false,
    });

    await api.saveListing("p1", "kleinanzeigen", { description: "Text" });
    expect(invoke).toHaveBeenCalledWith("save_listing", {
      productId: "p1",
      platform: "kleinanzeigen",
      patch: { description: "Text" },
    });
  });

  it("lets a backend failure reach the caller", async () => {
    invoke.mockRejectedValueOnce("product not found");
    await expect(api.readProduct("nope")).rejects.toBe("product not found");
  });
});

describe("messageOf", () => {
  it("shows the backend string as it arrived", () => {
    expect(api.messageOf("no kleinanzeigen draft, generate it first")).toBe(
      "no kleinanzeigen draft, generate it first",
    );
  });

  it("unwraps an Error", () => {
    expect(api.messageOf(new Error("boom"))).toBe("boom");
  });

  it("never returns an empty message", () => {
    expect(api.messageOf(undefined)).toBe("undefined");
    expect(api.messageOf({ code: 5 })).not.toBe("");
  });
});
