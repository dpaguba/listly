import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { hasUnsaved } from "../pending";
import type { Listing, Product, ProductPatch, Settings } from "../types";

let productChanged: (productId: string | null) => void = () => {};

const api = {
  applyClaudeDraft: vi.fn(),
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
    claim: null,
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
};

/** The product as Notion has it. The fake saves write to it. */
let stored: Product;

beforeEach(() => {
  for (const mock of Object.values(api)) {
    if ("mockReset" in mock) mock.mockReset();
  }
  stored = product();
  api.listProducts.mockResolvedValue([]);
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
  it("asks the backend for the status the user picked", async () => {
    const user = userEvent.setup();
    render(<List onOpen={vi.fn()} />);
    await waitFor(() => expect(api.listProducts).toHaveBeenCalledWith(undefined));

    await user.click(screen.getByRole("button", { name: "Sold" }));

    await waitFor(() => expect(api.listProducts).toHaveBeenLastCalledWith("sold"));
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
    [1250, "12.50 €"],
    [4500, "45 €"],
    [0, "0 €"],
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
    expect(screen.getByLabelText(/price/i)).toHaveValue("12.5");
    await retype(/price/i, "9,99");
    await userEvent.tab();
    await waitFor(() => expect(api.patchProduct).toHaveBeenCalledWith("p1", { price_cents: 999 }));
  });

  it("does not save a price that is not a number", async () => {
    openProduct();
    const field = await retype(/price/i, "zwölf");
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
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/Brand.*Size/s));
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

  it("no longer deletes only the photos, and has no Sold button yet", () => {
    openProduct();
    expect(screen.queryByRole("button", { name: /photos, keep/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sold" })).not.toBeInTheDocument();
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

  it("says when the product was deleted elsewhere", async () => {
    openProduct();
    api.readProduct.mockResolvedValueOnce(null);
    changeElsewhere("p1");
    expect(await screen.findByRole("alert")).toHaveTextContent(/deleted/i);
  });
});

describe("the settings", () => {
  it("shows the warning about a damaged file until something is saved", async () => {
    api.readSettings.mockResolvedValue({ settings: SETTINGS, warning: "The settings file is damaged", damaged: true });
    render(<SettingsScreen onBack={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("The settings file is damaged");

    await userEvent.click(screen.getByLabelText("City"));
    await userEvent.tab();
    expect(api.writeSettings).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText("City"), "Berlin");
    await userEvent.tab();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(api.writeSettings).toHaveBeenCalledWith({ ...SETTINGS, seller_city: "Berlin" });
  });

  it("switches the two publishing options, both off at first", async () => {
    render(<SettingsScreen onBack={vi.fn()} />);
    const stop = await screen.findByRole("checkbox", { name: /stop before submitting/i });
    const direct = screen.getByRole("checkbox", { name: "Offer Direkt kaufen" });
    expect(stop).not.toBeChecked();
    expect(direct).not.toBeChecked();
    await userEvent.click(direct);
    await waitFor(() => expect(direct).toBeChecked());
    await userEvent.click(stop);
    expect(api.writeSettings).toHaveBeenLastCalledWith({ ...SETTINGS, direct_buy: true, stop_before_submit: true });
  });

  it("shows no warning on a first start and no currency", async () => {
    render(<SettingsScreen onBack={vi.fn()} />);
    await screen.findByLabelText("City");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/currency/i)).not.toBeInTheDocument();
  });

  it("saves an option that is switched back while the first save is running", async () => {
    let finish!: () => void;
    api.writeSettings.mockImplementationOnce(
      (settings: Settings) =>
        new Promise((resolve) => (finish = () => resolve({ settings, warning: null, damaged: false }))),
    );
    render(<SettingsScreen onBack={vi.fn()} />);
    const direct = await screen.findByRole("checkbox", { name: "Offer Direkt kaufen" });
    await userEvent.click(direct);
    await userEvent.click(direct);
    await act(async () => finish());
    await waitFor(() => expect(api.writeSettings).toHaveBeenLastCalledWith(SETTINGS));
    expect(direct).not.toBeChecked();
    await waitFor(() => expect(hasUnsaved()).toBe(false));
  });

  it("keeps the text after a failed save", async () => {
    api.writeSettings.mockRejectedValue(new Error("disk full"));
    render(<SettingsScreen onBack={vi.fn()} />);
    const city = await screen.findByLabelText("City");
    await userEvent.type(city, "Berlin");
    await userEvent.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
    expect(city).toHaveValue("Berlin");
    expect(hasUnsaved()).toBe(true);

    await userEvent.clear(city);
    await userEvent.tab();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(hasUnsaved()).toBe(false);
  });

  it("does not wipe a field typed in while another one is being saved", async () => {
    let finish!: () => void;
    api.writeSettings.mockImplementationOnce(
      (settings: Settings) => new Promise((resolve) => (finish = () => resolve({ settings, warning: null, damaged: false }))),
    );
    render(<SettingsScreen onBack={vi.fn()} />);
    await userEvent.type(await screen.findByLabelText(/postal code/i), "10115");
    await userEvent.tab();
    await userEvent.type(screen.getByLabelText("City"), "Dort");
    await act(async () => finish());
    expect(screen.getByLabelText("City")).toHaveValue("Dort");
  });
});

describe("the appearance setting", () => {
  it("marks the theme the app is in", async () => {
    document.documentElement.dataset.theme = "dark";
    render(<SettingsScreen onBack={vi.fn()} />);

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
    render(<SettingsScreen onBack={vi.fn()} />);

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
    render(<SettingsScreen onBack={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Light" }));
    await user.click(screen.getByRole("button", { name: "Dark" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
