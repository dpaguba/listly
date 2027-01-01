import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { hasUnsaved } from "../pending";
import { StorageProvider } from "../storage";
import type { Listing, Product, ProductPatch, Settings } from "../types";

let productChanged: (productId: string | null) => void = () => {};

const api = {
  applyClaudeDraft: vi.fn(),
  confirmListing: vi.fn(),
  deleteAd: vi.fn(),
  finishSignIn: vi.fn(),
  markTakenDown: vi.fn(),
  openSignIn: vi.fn(),
  readUser: vi.fn(),
  recordSale: vi.fn(),
  publishProduct: vi.fn(),
  refreshCategories: vi.fn(),
  releaseClaim: vi.fn(),
  listProducts: vi.fn(),
  openPhotoFolder: vi.fn(),
  patchProduct: vi.fn(),
  promptForProduct: vi.fn(),
  readProduct: vi.fn(),
  readSettings: vi.fn(),
  removeProduct: vi.fn(),
  saveListing: vi.fn(),
  writeSettings: vi.fn(),
  photoUrl: (productId: string, photo: { key: string }) => `/photos/${productId}/${photo.key}`,
  watchProducts: (listener: (productId: string | null) => void) => {
    productChanged = listener;
    return () => {};
  },
  messageOf: (error: unknown) => (typeof error === "string" ? error : (error as Error).message),
};

vi.mock("../api", () => api);

const { List } = await import("./List");
const { ProductScreen } = await import("./Product");
const { SettingsScreen } = await import("./Settings");

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: "p1",
    title: "Levis 501",
    status: "ready",
    price_cents: 4500,
    currency: "EUR",
    condition: "sehr_gut",
    brand: "Levis",
    category: null,
    color: null,
    size: null,
    material: null,
    notes: null,
    created_at: "",
    updated_at: "",
    sold_at: null,
    sale: null,
    claim: null,
    publishing: null,
    photos: [],
    listings: [
      {
        id: "l1",
        product_id: "p1",
        platform: "kleinanzeigen",
        title: "Levis 501",
        description: "Eine ausreichend lange Beschreibung.",
        category_path: null,
        price_type: "vb",
        status: "pending",
        external_url: null,
        error: null,
        posted_at: null,
        updated_at: "",
      },
      {
        id: "l2",
        product_id: "p1",
        platform: "vinted",
        title: "Levis 501",
        description: "Eine ausreichend lange Beschreibung.",
        category_path: null,
        price_type: null,
        status: "pending",
        external_url: null,
        error: null,
        posted_at: null,
        updated_at: "",
      },
    ],
    ...overrides,
  };
}

const withListing = (changes: Partial<Listing>) =>
  product({ listings: product().listings.map((listing, i) => (i === 0 ? { ...listing, ...changes } : listing)) });

const SETTINGS: Settings = {
  seller_postal_code: null,
  seller_city: null,
  stop_before_submit: false,
  direct_buy: false,
  private_seller: true,
};

/** The product as Notion has it. The fake saves write to it. */
let stored: Product;

beforeEach(() => {
  for (const mock of Object.values(api)) {
    if ("mockReset" in mock) mock.mockReset();
  }
  stored = product();
  api.listProducts.mockResolvedValue([]);
  api.readUser.mockResolvedValue({ user: "Ben" });
  api.readProduct.mockImplementation(async () => stored);
  api.patchProduct.mockImplementation(async (_id: string, patch: ProductPatch) => (stored = { ...stored, ...patch }));
  api.saveListing.mockImplementation(
    async (_id: string, platform: string, patch: object) =>
      (stored = {
        ...stored,
        listings: stored.listings.map((listing) =>
          listing.platform === platform ? { ...listing, ...patch } : listing,
        ),
      }),
  );
  api.readSettings.mockResolvedValue({ settings: SETTINGS, warning: null, damaged: false });
  api.writeSettings.mockImplementation(async (settings: Settings) => ({ settings, warning: null, damaged: false }));
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});

function openProduct(shown: Product = stored) {
  stored = shown;
  const onGone = vi.fn();
  const view = render(<ProductScreen product={shown} onBack={vi.fn()} onGone={onGone} />);
  return { onGone, ...view };
}

/** The server reports a change. */
function changeElsewhere(id: string | null): void {
  act(() => {
    productChanged(id);
  });
}

async function retype(label: string | RegExp, text: string) {
  const field = screen.getByLabelText(label);
  await userEvent.clear(field);
  await userEvent.type(field, text);
  return field;
}

describe("the product list", () => {
  const LAMP = product({ id: "p1", title: "Lampe", brand: "Ikea", status: "sold", price_cents: 500 });
  const SHOE = product({ id: "p2", title: "Air Jordan", brand: "Nike", status: "ready", price_cents: 9000 });
  const shown = () => [...document.querySelectorAll(".card .title")].map((title) => title.textContent);
  const filter = (name: RegExp) => screen.getByRole("button", { name });

  it("filters what it has, without asking the server again, and counts per status", async () => {
    api.listProducts.mockResolvedValue([LAMP, SHOE]);
    render(<List onOpen={vi.fn()} />);
    await screen.findByText("Lampe");
    expect(["All2", "Draft0", "Ready1", "Published0", "Sold1", "Thrown away0"].map((text) => filter(new RegExp(`^${text.replace(/\d/, " ?$&")}$`)))).toHaveLength(6);
    api.listProducts.mockClear();

    await userEvent.click(filter(/^Sold/));
    expect(shown()).toEqual(["Lampe"]);
    expect(filter(/^Sold/)).toHaveAttribute("aria-pressed", "true");
    expect(location.search).toBe("?status=sold");
    await userEvent.click(filter(/^Published/));
    expect(shown()).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Show all products" }));
    expect(shown()).toEqual(["Air Jordan", "Lampe"]);
    expect(api.listProducts).not.toHaveBeenCalled();
  });

  it("starts with the filter in the address", async () => {
    history.replaceState(null, "", "/?status=ready&sort=dearest");
    api.listProducts.mockResolvedValue([LAMP, SHOE]);
    render(<List onOpen={vi.fn()} />);
    await screen.findByText("Air Jordan");
    expect(shown()).toEqual(["Air Jordan"]);
    expect(screen.getByRole("combobox", { name: "Sort" })).toHaveTextContent("Highest price");
  });

  it("searches the titles and brands, and sorts", async () => {
    api.listProducts.mockResolvedValue([LAMP, SHOE]);
    render(<List onOpen={vi.fn()} />);
    await screen.findByText("Lampe");
    await userEvent.click(screen.getByRole("combobox", { name: "Sort" }));
    await userEvent.click(screen.getByRole("option", { name: "Highest price" }));
    expect(shown()).toEqual(["Air Jordan", "Lampe"]);
    await userEvent.type(screen.getByRole("searchbox"), "nike");
    expect(shown()).toEqual(["Air Jordan"]);
    expect(filter(/^Sold/)).toHaveTextContent("0");
    await userEvent.type(screen.getByRole("searchbox"), "x");
    expect(screen.getByText('No match for "nikex"')).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear the search" }));
    expect(shown()).toEqual(["Air Jordan", "Lampe"]);
    expect(screen.getByRole("searchbox")).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Clear the search" })).not.toBeInTheDocument();
  });

  it("asks Notion again when the person comes back to the window", async () => {
    api.listProducts.mockResolvedValue([LAMP]);
    render(<List onOpen={vi.fn()} />);
    await screen.findByText("Lampe");
    api.listProducts.mockResolvedValue([LAMP, SHOE]);
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(await screen.findByText("Air Jordan")).toBeInTheDocument();
    expect(api.listProducts).toHaveBeenLastCalledWith({ fresh: true });
  });

  it("keeps the products on the screen when a refresh fails", async () => {
    api.listProducts.mockResolvedValue([LAMP]);
    render(<List onOpen={vi.fn()} />);
    await screen.findByText("Lampe");
    api.listProducts.mockRejectedValueOnce(new Error("Could not reach Notion."));
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach Notion.");
    expect(shown()).toEqual(["Lampe"]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("says so when there is nothing yet", async () => {
    render(<List onOpen={vi.fn()} />);
    expect(await screen.findByText(/nothing here yet/i)).toBeInTheDocument();
  });

  it("opens the product that was clicked", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    api.listProducts.mockResolvedValue([product()]);
    render(<List onOpen={onOpen} />);

    await user.click(await screen.findByText("Levis 501"));

    expect(onOpen).toHaveBeenCalledWith("p1");
  });

  it("shows a product with no price as having none", async () => {
    api.listProducts.mockResolvedValue([product({ price_cents: null })]);
    render(<List onOpen={vi.fn()} />);
    expect(await screen.findByText("no price")).toBeInTheDocument();
  });
});

describe("prices in the list", () => {
  it.each([
    [1250, "12,50 €"],
    [4500, "45,00 €"],
    [0, "0,00 €"],
  ])("shows %i cents as %s", async (price_cents, text) => {
    api.listProducts.mockResolvedValue([product({ price_cents })]);
    render(<List onOpen={vi.fn()} />);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});

describe("the product list and changes elsewhere", () => {
  it("reads the list again when a product changed", async () => {
    render(<List onOpen={vi.fn()} />);
    await screen.findByText(/nothing here yet/i);
    api.listProducts.mockResolvedValue([product({ photos: [{ key: "k1", name: "a.jpg" }] })]);
    changeElsewhere("p1");
    expect(await screen.findByText("Levis 501")).toBeInTheDocument();
    expect(document.querySelector("img")).toHaveAttribute("src", "/photos/p1/k1");
  });

  it("shows why the list could not be read", async () => {
    api.listProducts.mockRejectedValue(new Error('The Notion column "KA Status" is missing.'));
    render(<List onOpen={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent('"KA Status" is missing');
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
  });
});

describe("the product screen", () => {
  it("sends the description to both platforms", async () => {
    openProduct();
    await retype(/description/i, "Neue Beschreibung");
    await userEvent.tab();

    await waitFor(() => expect(api.saveListing).toHaveBeenCalledTimes(2));
    expect(api.saveListing.mock.calls).toEqual([
      ["p1", "kleinanzeigen", { description: "Neue Beschreibung" }],
      ["p1", "vinted", { description: "Neue Beschreibung" }],
    ]);
  });

  it("saves only the field that was changed, and nothing for a mere visit", async () => {
    openProduct();
    await userEvent.click(screen.getByLabelText("Title"));
    await userEvent.tab();
    await retype("Brand", "Lee");
    await userEvent.tab();
    await waitFor(() => expect(api.patchProduct).toHaveBeenCalledExactlyOnceWith("p1", { brand: "Lee" }));
  });

  it("shows and saves cents, with a comma too", async () => {
    openProduct(product({ price_cents: 1250 }));
    expect(screen.getByLabelText("Price (€)")).toHaveValue("12.5");
    await retype("Price (€)", "9,99");
    await userEvent.tab();
    await waitFor(() => expect(api.patchProduct).toHaveBeenCalledWith("p1", { price_cents: 999 }));
  });

  it("does not save a price that is not a number", async () => {
    openProduct();
    const field = await retype("Price (€)", "zwölf");
    await userEvent.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent(/price/i);
    expect(field).toHaveValue("zwölf");
    expect(api.patchProduct).not.toHaveBeenCalled();
  });

  it("shows the error of a failed save and keeps the text, also after a refetch", async () => {
    openProduct();
    api.patchProduct.mockRejectedValueOnce(new Error("Could not reach Notion."));
    const field = await retype("Brand", "Lee");
    await userEvent.tab();

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach Notion.");
    stored = { ...stored, brand: "Wrangler", size: "XL" };
    changeElsewhere("p1");
    await waitFor(() => expect(screen.getByLabelText("Size")).toHaveValue("XL"));
    expect(field).toHaveValue("Lee");
    expect(screen.getByRole("alert")).toHaveTextContent("Could not reach Notion.");
    expect(hasUnsaved()).toBe(true);

    await userEvent.click(field);
    await userEvent.tab();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(stored.brand).toBe("Lee");
    expect(hasUnsaved()).toBe(false);
  });

  it("does not overwrite the field being typed in when another change arrives", async () => {
    openProduct();
    const title = await retype("Title", "Levis 501 bl");
    stored = { ...stored, title: "From the other window", brand: "Lee" };
    changeElsewhere("p1");
    await waitFor(() => expect(screen.getByLabelText("Brand")).toHaveValue("Lee"));
    expect(title).toHaveValue("Levis 501 bl");
  });

  it("reads the product again after the connection was lost", async () => {
    openProduct();
    stored = { ...stored, brand: "Lee" };
    changeElsewhere(null);
    await waitFor(() => expect(screen.getByLabelText("Brand")).toHaveValue("Lee"));
  });

  it("keeps what was typed while Claude's answer was being applied", async () => {
    api.promptForProduct.mockResolvedValue({ prompt: "Du bist…", photo_count: 2 });
    let finish!: () => void;
    api.applyClaudeDraft.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve((stored = { ...stored, title: "From Claude", brand: "Claude", size: "M" }));
        }),
    );
    openProduct();
    api.patchProduct.mockRejectedValue(new Error("offline"));
    for (const label of ["Brand", "Size"]) {
      await retype(label, "before");
      await userEvent.tab();
    }
    await waitFor(() => expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
      expect.stringContaining("Brand"),
      expect.stringContaining("Size"),
    ]));
    await userEvent.click(screen.getByRole("button", { name: /rebuild the prompt/i }));
    await userEvent.type(await screen.findByLabelText(/json answer/i), "x");
    await userEvent.click(screen.getByRole("button", { name: "Apply the answer" }));
    await retype("Title", "Typed meanwhile");
    await retype("Brand", "after");
    await act(async () => finish());

    expect(screen.getByLabelText("Title")).toHaveValue("Typed meanwhile");
    expect(screen.getByLabelText("Brand")).toHaveValue("after");
    expect(screen.getByLabelText("Size")).toHaveValue("M");
    expect(hasUnsaved()).toBe(true);
  });

  it("does not build a prompt without the notes when these could not be saved", async () => {
    openProduct();
    api.patchProduct.mockRejectedValue(new Error("offline"));
    await retype(/notes for claude/i, "small stain");
    await userEvent.click(screen.getByRole("button", { name: /rebuild the prompt/i }));
    expect(await screen.findByText(/prompt was not built/i)).toBeInTheDocument();
    expect(api.promptForProduct).not.toHaveBeenCalled();
  });

  it("ignores changes of other products", async () => {
    openProduct();
    changeElsewhere("p2");
    expect(api.readProduct).not.toHaveBeenCalled();
  });

  it("keeps what was typed while the save before it was running", async () => {
    openProduct();
    let finish!: () => void;
    api.patchProduct.mockImplementationOnce(
      (_id, patch) => new Promise((resolve) => (finish = () => resolve((stored = { ...stored, ...patch })))),
    );
    const brand = await retype("Brand", "Lee");
    await userEvent.tab();
    await userEvent.type(brand, " Cooper");
    await act(async () => finish());
    expect(brand).toHaveValue("Lee Cooper");
  });

  it("saves the old text again when it is typed back while the new one is being saved", async () => {
    openProduct();
    let finish!: () => void;
    api.patchProduct.mockImplementationOnce(
      (_id, patch) => new Promise((resolve) => (finish = () => resolve((stored = { ...stored, ...patch })))),
    );
    await retype("Brand", "Lee");
    await userEvent.tab();
    await retype("Brand", "Levis");
    await userEvent.tab();
    await act(async () => finish());
    await waitFor(() => expect(hasUnsaved()).toBe(false));
    expect(stored.brand).toBe("Levis");
    expect(screen.getByLabelText("Brand")).toHaveValue("Levis");
  });

  it("ignores a refetch that started before a save ended", async () => {
    openProduct();
    let answer!: (product: Product) => void;
    api.readProduct.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    changeElsewhere("p1");
    const before = stored;
    const brand = await retype("Brand", "Lee");
    await userEvent.tab();
    await waitFor(() => expect(hasUnsaved()).toBe(false));
    await act(async () => answer(before));
    expect(brand).toHaveValue("Lee");
  });

  it("shows a remembered product at once and reads it again", async () => {
    stored = product({ brand: "From the other computer" });
    render(<ProductScreen product={product()} remembered onBack={vi.fn()} onGone={vi.fn()} />);
    expect(screen.getByLabelText("Brand")).toHaveValue("Levis");
    await waitFor(() => expect(screen.getByLabelText("Brand")).toHaveValue("From the other computer"));
  });

  it("keeps what is typed while the remembered product is read again", async () => {
    let answer!: () => void;
    api.readProduct.mockReturnValueOnce(new Promise((resolve) => (answer = () => resolve(product({ brand: "Lee", size: "M" })))));
    render(<ProductScreen product={product()} remembered onBack={vi.fn()} onGone={vi.fn()} />);
    const brand = await retype("Brand", "Wrangler");
    await act(async () => answer());
    expect(screen.getByLabelText("Size")).toHaveValue("M");
    expect(brand).toHaveValue("Wrangler");
  });

  it("names the platform whose description did not save, and keeps the text", async () => {
    openProduct();
    api.saveListing.mockResolvedValueOnce(stored).mockRejectedValueOnce(new Error("nope"));
    const field = await retype(/description/i, "x");
    await userEvent.tab();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Vinted");
    expect(alert).toHaveTextContent("nope");
    expect(field).toHaveValue("x");
  });

  it("shows its photos through the server", () => {
    const { container } = openProduct(product({ photos: [{ key: "k1", name: "a.jpg" }] }));
    expect(container.querySelector("img")).toHaveAttribute("src", "/photos/p1/k1");
  });

  it("shows every issue found in the draft and keeps the answer", async () => {
    api.promptForProduct.mockResolvedValue({ prompt: "Du bist…", photo_count: 2 });
    api.applyClaudeDraft.mockRejectedValue(
      new Error("That JSON does not match the expected shape:\n• title: at least 3 characters"),
    );
    openProduct();

    await userEvent.click(screen.getByRole("button", { name: /rebuild the prompt/i }));
    expect(screen.getByRole("link", { name: "Open claude.ai" })).toHaveAttribute("target", "_blank");
    const answer = await screen.findByLabelText(/json answer/i);
    await userEvent.type(answer, "{{}");
    await userEvent.click(screen.getByRole("button", { name: "Apply the answer" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("at least 3 characters");
    expect(answer).toHaveValue("{}");
  });

  it("opens the photo folder", async () => {
    api.promptForProduct.mockResolvedValue({ prompt: "Du bist…", photo_count: 2 });
    api.openPhotoFolder.mockResolvedValue({ folder: "/data/photo-folders/p1" });
    openProduct();
    await userEvent.click(screen.getByRole("button", { name: /rebuild the prompt/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Open photo folder" }));
    expect(await screen.findByRole("status")).toHaveTextContent("/data/photo-folders/p1");
  });

  it("asks before deleting and only then deletes", async () => {
    api.removeProduct.mockResolvedValue(undefined);
    const { onGone } = openProduct();

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(api.removeProduct).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Yes, delete" }));

    await waitFor(() => expect(onGone).toHaveBeenCalledOnce());
    expect(api.removeProduct).toHaveBeenCalledWith("p1");
    changeElsewhere("p1");
    expect(api.readProduct).not.toHaveBeenCalled();
  });

  it.each([
    ["sold", product({ status: "sold" })],
    ["published", product({ status: "published" })],
    ["archived", product({ status: "archived" })],
    ["online on one platform", withListing({ status: "published" })],
    ["possibly online", withListing({ status: "check" })],
    ["being published", product({ claim: { by: "Mia", since: null, platform: null } })],
  ])("offers no Delete for a product that is %s", (_name, shown) => {
    openProduct(shown);
    expect(screen.queryByRole("button", { name: /delete/i })).not.toBeInTheDocument();
  });

  it("no longer deletes only the photos", () => {
    openProduct();
    expect(screen.queryByRole("button", { name: /photos, keep/i })).not.toBeInTheDocument();
  });

  it("says who is publishing it, as far as that is known", () => {
    const { unmount } = openProduct(
      product({ claim: { by: "Mia", since: "2026-12-24T10:00:00.000Z", platform: "vinted" } }),
    );
    expect(screen.getByText(/being published on Vinted by Mia since .*2026/i)).toBeInTheDocument();
    unmount();
    openProduct(product({ claim: { by: null, since: null, platform: null } }));
    expect(screen.getByText("Being published by somebody.")).toBeInTheDocument();
  });

  it("waits for a save that is still running before it deletes", async () => {
    let finish!: () => void;
    api.patchProduct.mockReturnValueOnce(new Promise((resolve) => (finish = () => resolve(stored))));
    api.removeProduct.mockResolvedValue(undefined);
    const { onGone } = openProduct();
    await retype("Brand", "Nike");
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(api.removeProduct).not.toHaveBeenCalled();
    await act(async () => finish());
    await waitFor(() => expect(onGone).toHaveBeenCalledOnce());
  });

  it("shows a save that failed after Claude's answer was applied", async () => {
    api.promptForProduct.mockResolvedValue({ prompt: "Du bist…", photo_count: 2 });
    let apply!: () => void;
    api.applyClaudeDraft.mockReturnValueOnce(new Promise((resolve) => (apply = () => resolve({ ...stored, brand: "Levis" }))));
    openProduct();
    await userEvent.click(screen.getByRole("button", { name: /rebuild the prompt/i }));
    await userEvent.type(await screen.findByLabelText(/json answer/i), "x");
    await userEvent.click(screen.getByRole("button", { name: "Apply the answer" }));

    api.patchProduct.mockRejectedValueOnce(new Error("Could not reach Notion."));
    const brand = await retype("Brand", "Nike");
    await userEvent.tab();
    await act(async () => apply());

    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: Brand. Could not reach Notion.");
    expect(brand).toHaveAccessibleDescription("Not saved: Brand. Could not reach Notion.");
    expect(brand).toHaveValue("Nike");
    expect(hasUnsaved()).toBe(true);
  });

  it("says when the product was deleted elsewhere", async () => {
    openProduct();
    api.readProduct.mockResolvedValueOnce(null);
    changeElsewhere("p1");
    expect(await screen.findByRole("alert")).toHaveTextContent(/deleted/i);
    // There is nothing newer to read, so nothing is in doubt.
    expect(screen.queryByText("May be out of date")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh" })).not.toBeInTheDocument();
  });
});

describe("the price type", () => {
  const priceType = () => screen.getByRole("combobox", { name: "Price type (Kleinanzeigen)" });

  it("is shown and changed for Kleinanzeigen", async () => {
    stored = withListing({ price_type: "zu_verschenken" });
    openProduct();
    expect(priceType()).toHaveTextContent("Zu verschenken");
    await userEvent.click(priceType());
    expect(screen.getAllByRole("option").map(({ textContent }) => textContent)).toEqual(["VB", "Festpreis", "Zu verschenken"]);
    await userEvent.click(screen.getByRole("option", { name: "Festpreis" }));
    expect(api.saveListing).toHaveBeenCalledWith("p1", "kleinanzeigen", { price_type: "festpreis" });
    await waitFor(() => expect(priceType()).toHaveTextContent("Festpreis"));
  });

  it("is VB when none is stored, as in the form", () => {
    stored = withListing({ price_type: null });
    openProduct();
    expect(priceType()).toHaveTextContent("VB");
  });
});

describe("how old the product is", () => {
  const age = () => document.querySelector(".freshness > span")!.textContent;
  const openRemembered = () =>
    render(<ProductScreen product={product()} remembered onBack={vi.fn()} onGone={vi.fn()} />);

  it("is said beside it, and can be changed with a button", async () => {
    let answer!: () => void;
    api.readProduct.mockReturnValueOnce(new Promise((resolve) => (answer = () => resolve(product({ brand: "Lee" })))));
    openRemembered();
    expect(age()).toBe("Updating");
    await act(async () => answer());
    expect(age()).toBe("");
    expect(screen.getByText(/^Refresh, read at \d\d:\d\d$/)).toBeInTheDocument();
    stored = product({ brand: "Nike" });
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(screen.getByLabelText("Brand")).toHaveValue("Nike"));
  });

  it("is read out after the button was pressed, and not after an update behind the scenes", async () => {
    openRemembered();
    const result = () => document.querySelector(".freshness [aria-live]")!.textContent;
    await waitFor(() => expect(age()).toBe(""));
    expect(result()).toBe("");
    const refresh = () => userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await refresh();
    await waitFor(() => expect(result()).toBe("Up to date."));
    api.readProduct.mockRejectedValueOnce(new Error("Could not reach Notion."));
    await refresh();
    await waitFor(() => expect(result()).toBe("Could not refresh."));
    changeElsewhere("p1");
    await waitFor(() => expect(age()).toBe(""));
    expect(result()).toBe("");
  });

  it("stays in doubt until a read succeeds", async () => {
    api.readProduct.mockRejectedValueOnce(new Error("Could not reach Notion."));
    openRemembered();
    expect(await screen.findByRole("alert")).toHaveTextContent("This product may be out of date. Could not reach Notion.");
    expect(age()).toBe("May be out of date");
    expect(screen.queryByRole("button", { name: "Dismiss" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(age()).toBe(""));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not go back to a read that began before a newer one", async () => {
    openProduct();
    let publishRead!: (read: Product) => void;
    api.publishProduct.mockResolvedValue(undefined);
    api.readProduct.mockReturnValueOnce(new Promise((resolve) => (publishRead = resolve)));
    await userEvent.click(screen.getAllByRole("button", { name: "Publish" })[0]!);
    stored = product({ brand: "Newer" });
    changeElsewhere("p1");
    await waitFor(() => expect(screen.getByLabelText("Brand")).toHaveValue("Newer"));
    await act(async () => publishRead(product({ brand: "Older" })));
    expect(screen.getByLabelText("Brand")).toHaveValue("Newer");
  });
});

describe("publishing", () => {
  const block = (platform: string) =>
    within(screen.getByRole("heading", { name: platform }).closest<HTMLElement>(".platform-block")!);
  const press = (platform: string, name: string | RegExp) =>
    userEvent.click(block(platform).getByRole("button", { name }));

  it.each([
    [false, /submits it/],
    [true, /you check it and submit it/],
  ])("says which way it goes when stopping is %s", async (stop_before_submit, hint) => {
    api.readSettings.mockResolvedValue({ settings: { ...SETTINGS, stop_before_submit }, warning: null, damaged: false });
    openProduct();
    expect(await screen.findByText(hint)).toBeInTheDocument();
    expect(block("Vinted").getAllByRole("button")).toHaveLength(1);
  });

  it("starts on the platform that was chosen and shows what the server says", async () => {
    api.publishProduct.mockImplementation(async () => {
      stored = {
        ...stored,
        claim: { by: "Ben", since: null, platform: "vinted" },
        publishing: { platform: "vinted", state: "waiting", text: "Submit it there." },
      };
    });
    openProduct();
    await press("Vinted", "Publish");
    expect(api.publishProduct).toHaveBeenCalledWith("p1", "vinted");
    expect(await block("Vinted").findByText("Submit it there.")).toBeInTheDocument();
    expect(block("Kleinanzeigen").getByRole("button", { name: "Publish" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Release" })).not.toBeInTheDocument();
  });

  it("shows why it was refused", async () => {
    api.publishProduct.mockRejectedValue(new Error("Before publishing, this product needs: a price."));
    openProduct();
    await press("Kleinanzeigen", "Publish");
    expect(await screen.findByRole("alert")).toHaveTextContent("a price");
  });

  it("waits for a save and does not publish when it failed", async () => {
    let fail!: () => void;
    api.patchProduct.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = () => reject(new Error("offline")))));
    openProduct();
    await retype("Brand", "Nike");
    await press("Kleinanzeigen", "Publish");
    await act(async () => fail());
    expect(await screen.findByText(/not published/i)).toBeInTheDocument();
    expect(api.publishProduct).not.toHaveBeenCalled();
  });

  it.each([
    ["It is online", true],
    ["It is not online", false],
  ])("asks about a listing that may be online: %s", async (answer, online) => {
    api.confirmListing.mockImplementation(async () => (stored = product()));
    openProduct(withListing({ status: "check", error: "Look there." }));
    expect(block("Kleinanzeigen").queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
    await press("Kleinanzeigen", answer);
    expect(api.confirmListing).toHaveBeenCalledWith("p1", "kleinanzeigen", online);
    expect(await block("Kleinanzeigen").findByRole("button", { name: "Publish" })).toBeEnabled();
  });

  it("takes the word of the person that a listing is gone, after asking", async () => {
    api.markTakenDown.mockImplementation(async () => (stored = product()));
    openProduct(withListing({ status: "published" }));
    await press("Kleinanzeigen", "Taken down");
    expect(api.markTakenDown).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Yes, it is gone" }));
    expect(api.markTakenDown).toHaveBeenCalledWith("p1", "kleinanzeigen");
    expect(await block("Kleinanzeigen").findByRole("button", { name: "Publish" })).toBeInTheDocument();
  });

  it.each([
    ["notion", /to the Notion trash/],
    ["local", /cannot bring it back/],
  ] as const)("says what deleting means with the storage %s", async (storage, text) => {
    render(
      <StorageProvider value={storage}>
        <ProductScreen product={product()} onBack={vi.fn()} onGone={vi.fn()} />
      </StorageProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent(text);
    if (storage === "local") expect(document.body).not.toHaveTextContent("Notion");
  });

  it("releases a claim only after naming the person and the danger", async () => {
    api.releaseClaim.mockImplementation(async () => (stored = withListing({ status: "check" })));
    openProduct(product({ claim: { by: "Mia", since: null, platform: "kleinanzeigen" } }));
    await userEvent.click(screen.getByRole("button", { name: "Release" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent(/Mia may still be publishing/);
    expect(api.releaseClaim).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Yes, release it" }));
    expect(api.releaseClaim).toHaveBeenCalledWith("p1");
    expect(await screen.findByRole("button", { name: "It is online" })).toBeInTheDocument();
  });

  it("offers Release when this computer could not save the result", () => {
    openProduct(
      product({
        claim: { by: "Ben", since: null, platform: "kleinanzeigen" },
        publishing: { platform: "kleinanzeigen", state: "error", text: "This product is online, but that could not be saved." },
      }),
    );
    expect(block("Kleinanzeigen").getByRole("alert")).toHaveTextContent("could not be saved");
    expect(screen.getByRole("button", { name: "Release" })).toBeInTheDocument();
  });

  it("does not offer to publish a sold product", () => {
    openProduct(product({ status: "sold" }));
    expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
  });
});

describe("the settings", () => {
  const postalCode = () => screen.getByLabelText(/^Postal code/);

  it("shows the warning about a damaged file until something is saved", async () => {
    api.readSettings.mockResolvedValue({ settings: SETTINGS, warning: "The settings file is damaged", damaged: true });
    render(<SettingsScreen />);
    expect(await screen.findByRole("alert")).toHaveTextContent("The settings file is damaged");

    await userEvent.click(postalCode());
    await userEvent.tab();
    expect(api.writeSettings).not.toHaveBeenCalled();

    await userEvent.type(postalCode(), "10115");
    await userEvent.tab();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(api.writeSettings).toHaveBeenCalledWith({ ...SETTINGS, seller_postal_code: "10115" });
  });

  it("switches the two publishing options, both off at first", async () => {
    render(<SettingsScreen />);
    const stop = await screen.findByRole("checkbox", { name: /stop before submitting/i });
    const direct = screen.getByRole("checkbox", { name: /^Offer Direkt kaufen/ });
    expect(stop).not.toBeChecked();
    expect(direct).not.toBeChecked();
    await userEvent.click(direct);
    await waitFor(() => expect(direct).toBeChecked());
    await userEvent.click(stop);
    expect(api.writeSettings).toHaveBeenLastCalledWith({ ...SETTINGS, direct_buy: true, stop_before_submit: true });
  });

  it("lets a business leave out the sentence about a private sale", async () => {
    render(<SettingsScreen />);
    const isPrivate = await screen.findByRole("checkbox", { name: /^I sell privately/ });
    expect(isPrivate).toBeChecked();
    await userEvent.click(isPrivate);
    expect(api.writeSettings).toHaveBeenLastCalledWith({ ...SETTINGS, private_seller: false });
  });

  it("shows no warning on a first start and no currency", async () => {
    render(<SettingsScreen />);
    await screen.findByLabelText(/^Postal code/);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/currency/i)).not.toBeInTheDocument();
  });

  it("saves an option that is switched back while the first save is running", async () => {
    let finish!: () => void;
    api.writeSettings.mockImplementationOnce(
      (settings: Settings) =>
        new Promise((resolve) => (finish = () => resolve({ settings, warning: null, damaged: false }))),
    );
    render(<SettingsScreen />);
    const direct = await screen.findByRole("checkbox", { name: /^Offer Direkt kaufen/ });
    await userEvent.click(direct);
    await userEvent.click(direct);
    await act(async () => finish());
    await waitFor(() => expect(api.writeSettings).toHaveBeenLastCalledWith(SETTINGS));
    expect(direct).not.toBeChecked();
    await waitFor(() => expect(hasUnsaved()).toBe(false));
  });

  it("keeps the text after a failed save", async () => {
    api.writeSettings.mockRejectedValue(new Error("disk full"));
    render(<SettingsScreen />);
    const code = await screen.findByLabelText(/^Postal code/);
    await userEvent.type(code, "10115");
    await userEvent.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
    expect(code).toHaveValue("10115");
    expect(hasUnsaved()).toBe(true);

    await userEvent.clear(code);
    await userEvent.tab();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(hasUnsaved()).toBe(false);
  });

  it("keeps the later saves when one in the queue fails, and says so", async () => {
    let fail!: () => void;
    api.writeSettings.mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = () => reject(new Error("disk full")))));
    render(<SettingsScreen />);
    const direct = await screen.findByRole("checkbox", { name: /^Offer Direkt kaufen/ });
    const stop = screen.getByRole("checkbox", { name: /stop before submitting/i });
    await userEvent.click(direct);
    await userEvent.click(stop);
    await act(async () => fail());
    // The second save carries the first change too, so nothing is lost.
    await waitFor(() =>
      expect(api.writeSettings).toHaveBeenLastCalledWith({ ...SETTINGS, direct_buy: true, stop_before_submit: true }),
    );
    expect(direct).toBeChecked();
    expect(stop).toBeChecked();
    await waitFor(() => expect(hasUnsaved()).toBe(false));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("stays unsaved when the last save in the queue fails", async () => {
    let finish!: () => void;
    api.writeSettings
      .mockImplementationOnce(
        (settings: Settings) =>
          new Promise((resolve) => (finish = () => resolve({ settings, warning: null, damaged: false }))),
      )
      .mockRejectedValueOnce(new Error("disk full"));
    render(<SettingsScreen />);
    await userEvent.click(await screen.findByRole("checkbox", { name: /^Offer Direkt kaufen/ }));
    const stop = screen.getByRole("checkbox", { name: /stop before submitting/i });
    await userEvent.click(stop);
    await act(async () => finish());
    expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
    expect(stop).toBeChecked();
    expect(hasUnsaved()).toBe(true);
  });

  describe("platform sessions", () => {
    const block = async (platform: string) =>
      within((await screen.findByRole("heading", { name: platform })).closest<HTMLElement>(".platform-block")!);

    it("opens the sign-in page and saves the session", async () => {
      render(<SettingsScreen />);
      const vinted = await block("Vinted");
      await userEvent.click(vinted.getByRole("button", { name: "Open the sign-in page" }));
      expect(api.openSignIn).toHaveBeenCalledWith("vinted");
      expect(await screen.findByRole("status")).toHaveTextContent(/press Done/);
      await userEvent.click(vinted.getByRole("button", { name: /^Done/ }));
      expect(api.finishSignIn).toHaveBeenCalledWith("vinted");
      expect(await screen.findByRole("status")).toHaveTextContent(/saved/i);
    });

    it("says why that is not possible now", async () => {
      api.openSignIn.mockRejectedValue(new Error("Listly is still publishing a product."));
      render(<SettingsScreen />);
      await userEvent.click((await block("Kleinanzeigen")).getByRole("button", { name: "Open the sign-in page" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("still publishing");
    });

    it("refreshes the categories and says how many there are", async () => {
      let finish!: () => void;
      api.refreshCategories.mockReturnValue(new Promise((resolve) => (finish = () => resolve({ count: 3368 }))));
      render(<SettingsScreen />);
      const refresh = (await block("Kleinanzeigen")).getByRole("button", { name: "Refresh categories" });
      await userEvent.click(refresh);
      expect(refresh).toBeDisabled();
      await act(async () => finish());
      expect(await screen.findByRole("status")).toHaveTextContent("3368");
      expect(refresh).toBeEnabled();
    });
  });

  it("does not wipe a field typed in while something else is being saved", async () => {
    let finish!: () => void;
    api.writeSettings.mockImplementationOnce(
      (settings: Settings) => new Promise((resolve) => (finish = () => resolve({ settings, warning: null, damaged: false }))),
    );
    render(<SettingsScreen />);
    await userEvent.click(await screen.findByRole("checkbox", { name: /^Offer Direkt kaufen/ }));
    await userEvent.type(postalCode(), "441");
    await act(async () => finish());
    expect(postalCode()).toHaveValue("441");
  });

  it("no longer asks for the city, and sends the stored one along", async () => {
    const stored = { ...SETTINGS, seller_city: "Berlin" };
    api.readSettings.mockResolvedValue({ settings: stored, warning: null, damaged: false });
    render(<SettingsScreen />);
    await screen.findByLabelText(/^Postal code/);
    expect(screen.queryByLabelText("City")).not.toBeInTheDocument();
    await userEvent.type(postalCode(), "10115");
    await userEvent.tab();
    expect(api.writeSettings).toHaveBeenCalledWith({ ...stored, seller_postal_code: "10115" });
  });
});

describe("the appearance setting", () => {
  it("marks the theme the app is in", async () => {
    document.documentElement.dataset.theme = "dark";
    render(<SettingsScreen />);

    const dark = await screen.findByRole("button", { name: "Dark" });
    expect(dark).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Light" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("switches the document over and remembers the choice", async () => {
    const user = userEvent.setup();
    document.documentElement.dataset.theme = "dark";
    render(<SettingsScreen />);

    await user.click(await screen.findByRole("button", { name: "Light" }));

    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("listly.theme")).toBe("light");
    expect(screen.getByRole("button", { name: "Light" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("switches back again", async () => {
    const user = userEvent.setup();
    document.documentElement.dataset.theme = "dark";
    render(<SettingsScreen />);

    await user.click(await screen.findByRole("button", { name: "Light" }));
    await user.click(screen.getByRole("button", { name: "Dark" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});

describe("selling", () => {
  const SALE = { price_cents: 1250, sold_at: "2026-03-05T12:00:00.000Z", platform: "vinted", sold_by: "Mia" } as const;
  const online = (status: "published" | "check", changes: Partial<Product> = {}) => ({
    ...withListing({ status, external_url: "https://www.kleinanzeigen.de/s-anzeige/1" }),
    ...changes,
  });
  const reminder = () => screen.queryByRole("note", { name: "Take the listing down" });

  it.each(["draft", "ready", "published", "archived"] as const)("is offered for a %s product", (status) => {
    openProduct(product({ status }));
    expect(screen.getByRole("button", { name: "Sold" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Edit sale" })).not.toBeInTheDocument();
  });

  it("is not offered while the product is being published", () => {
    openProduct(product({ claim: { by: "Mia", since: null, platform: null } }));
    expect(screen.getByRole("button", { name: "Sold" })).toBeDisabled();
  });

  it.each(["published", "check"] as const)("records the sale and reminds of a %s listing", async (status) => {
    openProduct(online(status));
    api.recordSale.mockImplementation(async () => (stored = { ...stored, status: "sold", sale: SALE }));
    expect(reminder()).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Sold" }));
    await userEvent.type(screen.getByLabelText(/^Price you got/), "12,50");
    await userEvent.click(screen.getByRole("combobox", { name: "Platform" }));
    await userEvent.click(screen.getByRole("option", { name: "Vinted" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(api.recordSale).toHaveBeenCalledWith("p1", expect.objectContaining({ edit: false, price_cents: 1250, sold_by: "Ben" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(reminder()).toHaveTextContent("Kleinanzeigen");
    expect(reminder()).not.toHaveTextContent("Vinted");
    expect(screen.getByRole("link", { name: "Open the listing" })).toHaveAttribute(
      "href",
      "https://www.kleinanzeigen.de/s-anzeige/1",
    );
    expect(hasUnsaved()).toBe(false);
  });

  /** Sells a product with an ad on Kleinanzeigen. */
  const sell = async () => {
    openProduct(online("published"));
    api.recordSale.mockImplementation(async () => (stored = { ...stored, status: "sold", sale: SALE }));
    await userEvent.click(screen.getByRole("button", { name: "Sold" }));
    await userEvent.type(screen.getByLabelText(/^Price you got/), "12,50");
    return () => userEvent.click(screen.getByRole("button", { name: "Save" }));
  };

  it("deletes the ad after the sale is saved", async () => {
    const save = await sell();
    api.deleteAd.mockImplementation(async () => expect(stored.status).toBe("sold"));
    await save();
    expect(api.deleteAd).toHaveBeenCalledExactlyOnceWith("p1");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("leaves the ad alone when the person does not want that", async () => {
    const save = await sell();
    await userEvent.click(screen.getByRole("checkbox", { name: "Delete the ad on Kleinanzeigen" }));
    await save();
    expect(api.recordSale).toHaveBeenCalledOnce();
    expect(api.deleteAd).not.toHaveBeenCalled();
  });

  it("leaves the ad alone when the sale could not be saved", async () => {
    const save = await sell();
    api.recordSale.mockRejectedValue(new Error("Could not reach Notion."));
    await save();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach Notion.");
    expect(api.deleteAd).not.toHaveBeenCalled();
  });

  it("keeps the sale when the deletion is refused, and says why", async () => {
    const save = await sell();
    api.deleteAd.mockRejectedValue(new Error("Listly is still publishing a product."));
    await save();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The sale is saved, but the ad was not deleted. Listly is still publishing a product.",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText(/^Sold for 12,50 €/)).toBeInTheDocument();
    expect(hasUnsaved()).toBe(false);
  });

  it.each(["published", "check"] as const)("can delete the %s ad of a sold product later", async (status) => {
    openProduct(online(status, { status: "sold", sale: SALE }));
    api.deleteAd.mockRejectedValueOnce(new Error("Sign in to Kleinanzeigen first."));
    await userEvent.click(screen.getByRole("button", { name: "Delete the ad" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("in the account signed in on this computer");
    expect(api.deleteAd).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(api.deleteAd).toHaveBeenCalledExactlyOnceWith("p1");
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in to Kleinanzeigen first.");
    expect(screen.getByRole("button", { name: "Delete the ad" })).toBeEnabled();
  });

  it.each([
    ["is not sold", online("published")],
    ["has no link", online("published", { status: "sold", sale: SALE, listings: withListing({ status: "published" }).listings })],
    ["is not online", product({ status: "sold", sale: SALE })],
  ])("does not offer that for a product that %s", (_name, shown) => {
    openProduct(shown);
    expect(screen.queryByRole("button", { name: "Delete the ad" })).not.toBeInTheDocument();
  });

  it("waits and does not remind while the ad is being deleted", () => {
    stored = online("published", { status: "sold", sale: SALE });
    render(<ProductScreen product={stored} removingAd onBack={vi.fn()} onGone={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Delete the ad" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Taken down" })).toBeDisabled();
    expect(reminder()).not.toBeInTheDocument();
  });

  it("reminds again when the deletion ended and the listing is still there", () => {
    stored = online("published", { status: "sold", sale: SALE });
    const screenWith = (removingAd: boolean) => (
      <ProductScreen product={stored} removingAd={removingAd} onBack={vi.fn()} onGone={vi.fn()} />
    );
    const { rerender } = render(screenWith(true));
    rerender(screenWith(false));
    expect(reminder()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Taken down" })).toBeEnabled();
  });

  it("stops reminding once the listing is taken down", async () => {
    openProduct(online("published", { status: "sold", sale: SALE }));
    api.markTakenDown.mockImplementation(async () => (stored = { ...product(), status: "sold", sale: SALE }));
    await userEvent.click(screen.getByRole("button", { name: "Taken down" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, it is gone" }));
    await waitFor(() => expect(reminder()).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
  });

  it("shows the sale of a sold product, which can be edited", async () => {
    openProduct(product({ status: "sold", sale: SALE }));
    expect(screen.getByText("Sold for 12,50 € on 5 Mar 2026, Vinted, by Mia.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sold" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Edit sale" }));
    await retype(/^Price you got/, "10");
    api.recordSale.mockImplementation(async () => (stored = { ...stored, sale: { ...SALE, price_cents: 1000 } }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Sold for 10,00 €/)).toBeInTheDocument();
  });

  it("keeps what was typed when somebody else was faster, and shows their sale", async () => {
    openProduct();
    api.recordSale.mockImplementation(async () => {
      stored = { ...stored, status: "sold", sale: SALE };
      throw new Error("Mia has already recorded this product as sold.");
    });
    await userEvent.click(screen.getByRole("button", { name: "Sold" }));
    await userEvent.type(screen.getByLabelText(/^Price you got/), "7");
    await userEvent.click(screen.getByRole("combobox", { name: "Platform" }));
    await userEvent.click(screen.getByRole("option", { name: "Other" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Mia has already recorded");
    expect(screen.getByLabelText(/^Price you got/)).toHaveValue("7");
    expect(screen.getByText(/Sold for 12,50 €/)).toBeInTheDocument();
    // It is still a new sale, so saving again cannot replace theirs.
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(api.recordSale).toHaveBeenLastCalledWith("p1", expect.objectContaining({ edit: false }));
  });

  it("shows a product whose stored date is no date", () => {
    openProduct(product({ status: "sold", sale: { ...SALE, sold_at: "0025-03-05T12:00:00.000Z" } }));
    expect(screen.getByText("Sold for 12,50 € on date not recorded, Vinted, by Mia.")).toBeInTheDocument();
  });

  it("says what was not recorded", () => {
    openProduct(product({ status: "sold", sale: { price_cents: null, sold_at: null, platform: null, sold_by: null } }));
    expect(
      screen.getByText("Sold for price not recorded on date not recorded, platform not recorded, seller not recorded."),
    ).toBeInTheDocument();
  });

  it("does not lose an entered sale to the Escape key", async () => {
    openProduct();
    await userEvent.click(screen.getByRole("button", { name: "Sold" }));
    await userEvent.type(screen.getByLabelText(/^Price you got/), "5");
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog")).toHaveTextContent("The sale is not saved.");
    await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Price you got/)).toHaveValue("5");
    await userEvent.click(screen.getByLabelText(/^Price you got/));
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Close it" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sold" })).toHaveFocus();
    expect(hasUnsaved()).toBe(false);
  });

  it("warns before an entered sale is left, and not after cancelling", async () => {
    openProduct();
    await userEvent.click(screen.getByRole("button", { name: "Sold" }));
    await userEvent.type(screen.getByLabelText(/^Price you got/), "5");
    expect(hasUnsaved()).toBe(true);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(hasUnsaved()).toBe(false);
  });
});

describe("the photos", () => {
  const photos = (count: number) => Array.from({ length: count }, (_, i) => ({ key: `k${i + 1}`, name: `${i + 1}.jpg` }));
  const large = () => screen.queryByRole("dialog", { name: "Photos" });
  const press = (keys: string) => userEvent.keyboard(keys);

  it("open in a large view that the keyboard can use", async () => {
    openProduct(product({ photos: photos(3) }));
    await userEvent.click(screen.getByRole("button", { name: "Open photo 2 of 3" }));
    expect(large()).toHaveTextContent("2 / 3");
    await press("{ArrowRight}{ArrowRight}");
    expect(within(large()!).getByRole("img")).toHaveAttribute("src", "/photos/p1/k3");
    // At the end the button keeps the focus, so that the arrow keys go on working.
    const next = screen.getByRole("button", { name: "Next photo" });
    expect(next).toHaveAttribute("aria-disabled", "true");
    await press("{ArrowLeft}");
    await userEvent.click(next);
    await userEvent.click(next);
    expect(large()).toHaveTextContent("3 / 3");
    expect(next).toHaveFocus();
    await press("{ArrowLeft}");
    expect(large()).toHaveTextContent("2 / 3");
    await press("{Home}");
    expect(large()).toHaveTextContent("1 / 3");
    await press("{Escape}");
    expect(large()).not.toBeInTheDocument();
  });

  it("say how many more there are than fit beside the first", () => {
    openProduct(product({ photos: photos(15) }));
    expect(screen.getByRole("button", { name: "Open photo 10 of 15" })).toHaveTextContent("+5");
  });

  it("can be missing", () => {
    openProduct();
    expect(screen.getByText("No photos")).toBeInTheDocument();
  });
});

describe("what comes next", () => {
  const primary = () => [...document.querySelectorAll(".product-side .primary")].map((button) => button.textContent);

  it.each<[string, Product, string[]]>([
    ["a draft", product({ status: "draft" }), ["Prepare for claude.ai"]],
    ["a ready product", product(), ["Publish"]],
    ["a published one", { ...withListing({ status: "published" }), status: "published" }, ["Sold"]],
    ["one that may be online", withListing({ status: "check" }), []],
    ["a sold one", product({ status: "sold" }), []],
    ["one being published", product({ claim: { by: "Mia", since: null, platform: null } }), []],
  ])("is the main button of %s", (_name, shown, buttons) => {
    openProduct(shown);
    expect(primary()).toEqual(buttons);
  });
});

describe("throwing away", () => {
  const button = (name: string) => screen.queryByRole("button", { name });

  it("marks the product and can undo it", async () => {
    openProduct(product({ status: "ready" }));
    api.patchProduct.mockImplementation(async (_id: string, patch: Partial<Product>) => (stored = { ...stored, ...patch }));

    await userEvent.click(button("Thrown away")!);
    expect(api.patchProduct).toHaveBeenLastCalledWith("p1", { status: "discarded" });
    expect(await screen.findByText(/without a sale/)).toBeInTheDocument();
    expect(button("Delete")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Publish/ })).not.toBeInTheDocument();

    await userEvent.click(button("Bring back")!);
    expect(api.patchProduct).toHaveBeenLastCalledWith("p1", { status: "ready" });
    await waitFor(() => expect(button("Thrown away")).toBeInTheDocument());
  });

  it.each([
    ["sold", product({ status: "sold" })],
    ["published", product({ status: "published" })],
    ["possibly online", withListing({ status: "check" })],
    ["being published", product({ claim: { by: "Mia", since: null, platform: null } })],
  ])("is not offered for a product that is %s", (_name, shown) => {
    openProduct(shown);
    expect(button("Thrown away")).not.toBeInTheDocument();
  });
});
