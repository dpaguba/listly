import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Listing, ListingPlatform, Product } from "../types";

const api = {
  readUser: vi.fn(async () => ({ user: "Ben" })),
  messageOf: (error: unknown) => (error as Error).message,
};
vi.mock("../api", () => api);

const { SoldDialog } = await import("./SoldDialog");

const listing = (platform: ListingPlatform, status: Listing["status"]) => ({ platform, status }) as Listing;

function product(changes: Partial<Product> = {}, statuses: [Listing["status"], Listing["status"]] = ["pending", "pending"]) {
  const listings = [listing("kleinanzeigen", statuses[0]), listing("vinted", statuses[1])];
  return { status: "ready", price_cents: 4500, sale: null, listings, ...changes } as Product;
}

const onSave = vi.fn(async () => {});
const onDirty = vi.fn();

const open = (shown: Product = product()) =>
  render(<SoldDialog product={shown} onSave={onSave} onCancel={vi.fn()} onDirty={onDirty} />);

const price = () => screen.getByLabelText(/^Price you got/);
const date = () => screen.getByLabelText("Date");
const platform = () => screen.getByRole("combobox", { name: "Platform" });
const seller = () => screen.getByLabelText("Sold by");
const save = () => userEvent.click(screen.getByRole("button", { name: "Save" }));

async function choose(name: string) {
  await userEvent.click(platform());
  await userEvent.click(screen.getByRole("option", { name }));
}

beforeEach(() => {
  vi.clearAllMocks();
  // 00:30 on 1 January in Berlin, still the old year in UTC.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-31T23:30:00.000Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a new sale", () => {
  it("leaves the price empty and shows the asking price as a hint", async () => {
    open();
    expect(price()).toHaveValue("");
    expect(screen.getByText(/asked 45,00 €/i)).toBeInTheDocument();
  });

  it("starts at the price", () => {
    open();
    expect(price()).toHaveFocus();
  });

  it("is prefilled with today in Berlin and the person at this computer", async () => {
    open();
    expect(date()).toHaveValue("2027-01-01");
    expect(date()).toHaveAttribute("max", "2027-01-01");
    await vi.waitFor(() => expect(seller()).toHaveValue("Ben"));
    expect(onDirty).not.toHaveBeenCalledWith(true);
  });

  it("keeps a name typed before the server answered", async () => {
    let answer!: (value: { user: string }) => void;
    api.readUser.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    open();
    await userEvent.type(seller(), "Mia");
    answer({ user: "Ben" });
    await vi.waitFor(() => expect(seller()).toHaveValue("Mia"));
  });

  it.each<[[Listing["status"], Listing["status"]], string]>([
    [["pending", "published"], "Vinted"],
    [["published", "failed"], "Kleinanzeigen"],
    [["published", "published"], "Choose"],
    [["check", "pending"], "Choose"],
  ])("with the listings %j shows the platform %s", (statuses, shown) => {
    open(product({}, statuses));
    expect(platform()).toHaveTextContent(shown);
  });

  it("saves what was entered, with the price in cents", async () => {
    open(product({}, ["pending", "published"]));
    await vi.waitFor(() => expect(seller()).toHaveValue("Ben"));
    await userEvent.type(price(), "12,50");
    expect(onDirty).toHaveBeenLastCalledWith(true);
    await save();
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      edit: false,
      price_cents: 1250,
      date: "2027-01-01",
      platform: "vinted",
      sold_by: "Ben",
    });
  });

  it.each([
    ["", /enter the price you really got/i],
    ["1.250,00", /without a thousands separator/i],
    ["-3", /12 or 12,50/],
  ])("says why the price %j is not taken", async (text, message) => {
    open(product({}, ["pending", "published"]));
    if (text) await userEvent.type(price(), text);
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(price()).toHaveValue(text);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("asks for the platform and the seller", async () => {
    api.readUser.mockRejectedValueOnce(new Error("Listly is not running."));
    open();
    await userEvent.type(price(), "5");
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(/where it was sold/i);
    await choose("Other");
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(/who sold it/i);
    await userEvent.type(seller(), "Mia");
    await save();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ platform: "other", sold_by: "Mia" }));
  });

  it.each(["0025-03-05", "1999-12-31"])("refuses the day %s, before 2000", async (day) => {
    open(product({}, ["pending", "published"]));
    expect(date()).toHaveAttribute("min", "2000-01-01");
    await userEvent.type(price(), "5");
    fireEvent.change(date(), { target: { value: day } });
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent("cannot be before 2000. Check the year.");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("refuses a day in the future", async () => {
    open(product({}, ["pending", "published"]));
    await userEvent.type(price(), "5");
    await userEvent.clear(date());
    await userEvent.type(date(), "2027-01-02");
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(/future/i);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("shows why the server refused and keeps the input", async () => {
    onSave.mockRejectedValueOnce(new Error("This product is being published by Mia."));
    open(product({}, ["pending", "published"]));
    await vi.waitFor(() => expect(seller()).toHaveValue("Ben"));
    await userEvent.type(price(), "5");
    await save();
    expect(await screen.findByRole("alert")).toHaveTextContent("published by Mia");
    expect(price()).toHaveValue("5");
  });
});

describe("a saved sale", () => {
  const sold = (sale: Product["sale"]) => product({ status: "sold", sale }, ["pending", "published"]);

  it("is shown with its values", () => {
    open(sold({ price_cents: 900, sold_at: "2025-12-31T22:30:00.000Z", platform: "other", sold_by: "Mia" }));
    expect(screen.getByRole("dialog", { name: "Edit sale" })).toBeInTheDocument();
    expect(price()).toHaveValue("9,00");
    expect(date()).toHaveValue("2025-12-31");
    expect(platform()).toHaveTextContent("Other");
    expect(seller()).toHaveValue("Mia");
  });

  it.each(["0025-03-05T12:00:00.000Z", "soon"])("starts without a date when the stored one is %s", async (sold_at) => {
    open(sold({ price_cents: 900, sold_at, platform: "other", sold_by: "Mia" }));
    expect(date()).toHaveValue("");
    await save();
    expect(onSave).toHaveBeenCalledWith({ edit: true });
  });

  const SALE = { price_cents: 900, sold_at: "2025-12-31T22:30:00.000Z", platform: "other", sold_by: "Mia" } as const;

  it("sends only what was changed, so that newer values in Notion stay", async () => {
    open(sold(SALE));
    await choose("Vinted");
    await save();
    expect(onSave).toHaveBeenCalledWith({ edit: true, platform: "vinted" });
  });

  it("does not count what was changed back", async () => {
    open(sold(SALE));
    await userEvent.clear(price());
    await userEvent.type(price(), "10");
    await choose("Vinted");
    await choose("Other");
    await save();
    expect(onSave).toHaveBeenCalledWith({ edit: true, price_cents: 1000 });
  });

  it("invents nothing that was never recorded", async () => {
    open(sold({ price_cents: 900, sold_at: null, platform: null, sold_by: null }));
    expect(date()).toHaveValue("");
    expect(platform()).toHaveTextContent("Not recorded");
    expect(seller()).toHaveValue("");
    await save();
    expect(onSave).toHaveBeenCalledWith({ edit: true });
    expect(api.readUser).not.toHaveBeenCalled();
  });
});
