import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Product } from "../types";

const api = {
  addPhotos: vi.fn(),
  finishPlatformLogin: vi.fn(),
  openPlatformLogin: vi.fn(),
  readSettings: vi.fn(),
  scrapeCategories: vi.fn(),
  writeSettings: vi.fn(),
  addProduct: vi.fn(),
  applyClaudeDraft: vi.fn(),
  listProducts: vi.fn(),
  patchProduct: vi.fn(),
  photoFolder: vi.fn(),
  promptForProduct: vi.fn(),
  publish: vi.fn(),
  readProduct: vi.fn(),
  removeProduct: vi.fn(),
  saveListing: vi.fn(),
  messageOf: (error: unknown) => (typeof error === "string" ? error : String(error)),
};

vi.mock("../api", () => api);
vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (path: string) => `asset://${path}` }));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: () => Promise.resolve(() => {}) }),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openPath: vi.fn(), openUrl: vi.fn() }));

const { List } = await import("./List");
const { NewProduct } = await import("./New");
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

beforeEach(() => {
  for (const mock of Object.values(api)) {
    if (typeof mock === "function" && "mockReset" in mock) mock.mockReset();
  }
  api.listProducts.mockResolvedValue([]);
  api.readProduct.mockResolvedValue(product());
  api.patchProduct.mockResolvedValue(undefined);
  api.saveListing.mockResolvedValue(undefined);
  api.readSettings.mockResolvedValue({
    seller_postal_code: null,
    seller_city: null,
    default_currency: "EUR",
  });
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});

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

describe("the new product screen", () => {
  it("refuses to create a product with no photos", async () => {
    const user = userEvent.setup();
    render(<NewProduct onCreated={vi.fn()} onCancel={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Create product" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("at least one photo");
    expect(api.addProduct).not.toHaveBeenCalled();
  });
});

describe("the product screen", () => {
  it("sends the description to both platforms at once", async () => {
    const user = userEvent.setup();
    render(<ProductScreen product={product()} onBack={vi.fn()} onGone={vi.fn()} />);

    const field = screen.getByLabelText(/description/i);
    await user.clear(field);
    await user.type(field, "Neue Beschreibung");
    await user.tab();

    await waitFor(() => expect(api.saveListing).toHaveBeenCalledTimes(2));
    expect(api.saveListing.mock.calls.map((call) => call[1])).toEqual([
      "kleinanzeigen",
      "vinted",
    ]);
  });

  it("reads the product back after a field is saved, rather than trusting the answer", async () => {
    const user = userEvent.setup();
    const withPhoto = product({
      photos: [
        {
          id: "photo-1",
          product_id: "p1",
          filename: "a.jpg",
          position: 0,
          width: 2000,
          height: 1500,
          created_at: "",
          path: "/data/uploads/p1/a.jpg",
        },
      ],
    });
    api.readProduct.mockResolvedValue({ ...withPhoto, brand: "Levis" });
    const { container } = render(
      <ProductScreen product={withPhoto} onBack={vi.fn()} onGone={vi.fn()} />,
    );

    const brand = screen.getByLabelText("Brand");
    await user.clear(brand);
    await user.type(brand, "Levis");
    await user.tab();

    await waitFor(() => expect(api.readProduct).toHaveBeenCalledWith("p1"));
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /publish automatically/i })).toHaveLength(2);
  });

  it("warns when the description saved for only one platform", async () => {
    const user = userEvent.setup();
    api.saveListing.mockResolvedValueOnce(undefined).mockRejectedValueOnce("nope");
    render(<ProductScreen product={product()} onBack={vi.fn()} onGone={vi.fn()} />);

    const field = screen.getByLabelText(/description/i);
    await user.clear(field);
    await user.type(field, "x");
    await user.tab();

    expect(await screen.findByRole("alert")).toHaveTextContent("1 of the two platforms");
  });

  it("shows every issue the backend found in the draft", async () => {
    const user = userEvent.setup();
    api.promptForProduct.mockResolvedValue({ prompt: "Du bist…", photo_count: 2 });
    api.applyClaudeDraft.mockRejectedValue(
      "That JSON does not match the expected shape:\n• title: at least 3 characters",
    );
    render(<ProductScreen product={product()} onBack={vi.fn()} onGone={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /rebuild the prompt/i }));
    const answer = await screen.findByLabelText(/json answer/i);
    await user.type(answer, "{{}");
    await user.click(screen.getByRole("button", { name: "Apply the answer" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("at least 3 characters");
  });

  it("asks before deleting and only then deletes", async () => {
    const user = userEvent.setup();
    const onGone = vi.fn();
    api.removeProduct.mockResolvedValue(undefined);
    render(<ProductScreen product={product()} onBack={vi.fn()} onGone={onGone} />);

    await user.click(screen.getByRole("button", { name: /delete everything/i }));
    expect(api.removeProduct).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Yes, delete" }));

    await waitFor(() => expect(api.removeProduct).toHaveBeenCalledWith("p1", false));
    expect(onGone).toHaveBeenCalledOnce();
  });

  it("keeps the record when only the photos are deleted", async () => {
    const user = userEvent.setup();
    api.removeProduct.mockResolvedValue(undefined);
    render(<ProductScreen product={product()} onBack={vi.fn()} onGone={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /delete photos/i }));
    await user.click(screen.getByRole("button", { name: "Yes, delete" }));

    await waitFor(() => expect(api.removeProduct).toHaveBeenCalledWith("p1", true));
  });

  it("marks a product sold", async () => {
    const user = userEvent.setup();
    render(<ProductScreen product={product()} onBack={vi.fn()} onGone={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Sold" }));

    await waitFor(() =>
      expect(api.patchProduct).toHaveBeenCalledWith("p1", { status: "sold" }),
    );
  });

  it("offers no Sold button for something already sold", () => {
    render(
      <ProductScreen product={product({ status: "sold" })} onBack={vi.fn()} onGone={vi.fn()} />,
    );
    expect(screen.queryByRole("button", { name: "Sold" })).not.toBeInTheDocument();
  });

  it("refreshes the listing state after a failed publish so the error shows", async () => {
    const user = userEvent.setup();
    api.publish.mockRejectedValue("step \"fill title\" failed");
    render(<ProductScreen product={product()} onBack={vi.fn()} onGone={vi.fn()} />);

    await user.click(screen.getAllByRole("button", { name: /publish automatically/i })[0]!);

    await waitFor(() => expect(api.readProduct).toHaveBeenCalledWith("p1"));
    expect(await screen.findByRole("alert")).toHaveTextContent("fill title");
  });

  it("cannot publish a product with no description", () => {
    const empty = product({
      listings: product().listings.map((listing) => ({ ...listing, description: null })),
    });
    render(<ProductScreen product={empty} onBack={vi.fn()} onGone={vi.fn()} />);

    for (const button of screen.getAllByRole("button", { name: /publish automatically/i })) {
      expect(button).toBeDisabled();
    }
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
