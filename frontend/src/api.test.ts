import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as api from "./api";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const answer = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValueOnce(new Response(status === 204 ? null : JSON.stringify(body), { status }));

const lastRequest = () => {
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  return { url, method: init?.method ?? "GET", body: init?.body };
};

describe("the API layer", () => {
  it("lists the products as the server knows them, or fresh from Notion", async () => {
    answer([]);
    await api.listProducts();
    expect(lastRequest()).toMatchObject({ url: "/api/products", method: "GET" });

    answer([]);
    await api.listProducts({ fresh: true });
    expect(lastRequest().url).toBe("/api/products?fresh=1");
  });

  it("asks for the sales of a year, and for the small photo", async () => {
    answer({});
    await api.readSales(2025, { fresh: true });
    expect(lastRequest().url).toBe("/api/sales?year=2025&fresh=1");
    const photo = { key: "k1", name: "a.jpg" };
    expect(api.photoUrl("p1", photo)).toBe("/api/products/p1/photos/k1");
    expect(api.photoUrl("p1", photo, "thumb")).toBe("/api/products/p1/photos/k1/thumb");
  });

  it("reads a missing product as null", async () => {
    answer({ error: "This product no longer exists" }, 404);
    await expect(api.readProduct("p1")).resolves.toBeNull();
  });

  it("sends changes as JSON", async () => {
    answer({ id: "p1" });
    await api.patchProduct("p1", { title: "Jacke" });
    expect(lastRequest()).toEqual({ url: "/api/products/p1", method: "PATCH", body: '{"title":"Jacke"}' });

    answer({ id: "p1" });
    await api.saveListing("p1", "vinted", { description: "x" });
    expect(lastRequest()).toEqual({
      url: "/api/products/p1/listings/vinted",
      method: "PATCH",
      body: '{"description":"x"}',
    });

    answer({ id: "p1" });
    await api.applyClaudeDraft("p1", "{}");
    expect(lastRequest()).toEqual({ url: "/api/products/p1/draft", method: "POST", body: '{"json":"{}"}' });
  });

  it("deletes a product", async () => {
    answer(null, 204);
    await api.removeProduct("p1");
    expect(lastRequest()).toMatchObject({ url: "/api/products/p1", method: "DELETE" });
  });

  it("knows the addresses for publishing", async () => {
    const calls: [() => Promise<unknown>, string, string, string?][] = [
      [() => api.publishProduct("p1", "vinted"), "POST", "/api/products/p1/publish/vinted"],
      [() => api.confirmListing("p1", "vinted", false), "POST", "/api/products/p1/listings/vinted/resolve", '{"online":false}'],
      [() => api.markTakenDown("p1", "vinted"), "POST", "/api/products/p1/listings/vinted/taken-down"],
      [() => api.releaseClaim("p1"), "DELETE", "/api/products/p1/claim"],
      [() => api.openSignIn("vinted"), "POST", "/api/login/vinted/open"],
      [() => api.finishSignIn("vinted"), "POST", "/api/login/vinted/done"],
      [() => api.refreshCategories("vinted"), "POST", "/api/categories/vinted"],
      [() => api.loadAccountAds(), "POST", "/api/kleinanzeigen/deletion/list"],
      [
        () => api.deleteAccountAds(["11", "22"], ["22"]),
        "POST",
        "/api/kleinanzeigen/deletion/start",
        '{"count":1,"ad_ids":["11","22"],"chosen_ids":["22"]}',
      ],
      [() => api.deleteAd("p1"), "POST", "/api/products/p1/listings/kleinanzeigen/delete-ad"],
      [() => api.stopDeletion(), "POST", "/api/kleinanzeigen/deletion/stop"],
      [() => api.dismissDeletion(), "POST", "/api/kleinanzeigen/deletion/dismiss"],
    ];
    for (const [send, method, url, body] of calls) {
      answer({});
      await send();
      expect(lastRequest()).toEqual({ url, method, body });
    }
  });

  it("throws the text the server sent", async () => {
    answer({ error: 'The Notion column "KA Status" is missing.' }, 500);
    await expect(api.listProducts()).rejects.toThrow('The Notion column "KA Status" is missing.');
  });

  it("explains an answer that is not from Listly", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<h1>Bad gateway</h1>", { status: 502 }));
    await expect(api.listProducts()).rejects.toThrow("502");
  });

  it("says so when the server is not running", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(api.patchProduct("p1", {})).rejects.toThrow(/Listly is not running/);
  });
});

describe("watching for changes", () => {
  /** An EventSource that the test sends events through. */
  class FakeSource extends EventTarget {
    static all: FakeSource[] = [];
    readonly OPEN = 1;
    readyState = 0;
    close = vi.fn();
    constructor(readonly url: string) {
      super();
      FakeSource.all.push(this);
    }
    open() {
      this.readyState = 1;
      this.dispatchEvent(new Event("open"));
    }
    send(type: string, data: unknown) {
      this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) }));
    }
  }

  beforeEach(() => {
    FakeSource.all = [];
    vi.stubGlobal("EventSource", FakeSource);
  });

  it("passes on the product that changed, until it is stopped", () => {
    const onChange = vi.fn();
    const stop = api.watchProducts(onChange);
    const source = FakeSource.all[0]!;
    expect(source.url).toBe("/api/events");
    source.send("message", { productId: "p1" });
    expect(onChange).toHaveBeenCalledExactlyOnceWith("p1");
    // Events sent while the connection was down are lost, so everything may have changed.
    source.open();
    expect(onChange).toHaveBeenCalledTimes(1);
    source.open();
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(onChange).toHaveBeenCalledTimes(2);
    stop();
    expect(source.close).toHaveBeenCalled();
    source.send("message", { productId: "p1" });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("shares one connection between the products and the deletion", () => {
    const onDeletion = vi.fn();
    const onChange = vi.fn();
    const stopDeletion = api.watchDeletion(onDeletion);
    const source = FakeSource.all[0]!;
    source.open();
    const stopProducts = api.watchProducts(onChange);
    expect(FakeSource.all).toHaveLength(1);

    source.send("deletion", { phase: "listing" });
    expect(onDeletion).toHaveBeenCalledExactlyOnceWith({ phase: "listing" });
    expect(onChange).not.toHaveBeenCalled();
    // It joined an open connection, so the next opening is already a new one.
    source.open();
    expect(onChange).toHaveBeenCalledExactlyOnceWith(null);

    stopProducts();
    expect(source.close).not.toHaveBeenCalled();
    stopDeletion();
    expect(source.close).toHaveBeenCalledOnce();
    api.watchProducts(onChange)();
    expect(FakeSource.all).toHaveLength(2);
  });
});

describe("messageOf", () => {
  it("unwraps an Error", () => {
    expect(api.messageOf(new Error("boom"))).toBe("boom");
  });

  it("never returns an empty message", () => {
    expect(api.messageOf(undefined)).toBe("undefined");
    expect(api.messageOf("text")).toBe("text");
  });
});

describe("the start", () => {
  it("tells who is at this computer and where the products are", async () => {
    answer({ user: "Alex", storage: "local" });
    expect(await api.readStart()).toEqual({ user: "Alex", storage: "local" });
    expect(lastRequest().url).toBe("/api/me");
  });

  it("is null before the setup, and an error when something else is wrong", async () => {
    answer({ error: "Listly is not set up yet.", setup: true }, 503);
    expect(await api.readStart()).toBeNull();
    answer({ error: "Overloaded" }, 503);
    await expect(api.readStart()).rejects.toThrow("Overloaded");
  });

  it("sends the choice and asks whether it was made", async () => {
    answer(null, 204);
    await api.setUp({ kind: "local", user: "Alex" });
    expect(lastRequest()).toEqual({ url: "/api/setup", method: "POST", body: '{"kind":"local","user":"Alex"}' });
    answer({ needed: false });
    expect(await api.isSetUp()).toBe(true);
  });
});
