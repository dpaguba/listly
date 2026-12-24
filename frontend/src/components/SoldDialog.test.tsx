import { render, screen, within } from "@testing-library/react";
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
    expect(date()).toHaveValue("01.01.2027");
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
    }, false);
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
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ platform: "other", sold_by: "Mia" }), false);
  });

  it.each(["05.03.0025", "31.12.1999"])("refuses the day %s, before 2000", async (day) => {
    open(product({}, ["pending", "published"]));
    await userEvent.type(price(), "5");
    await userEvent.clear(date());
    await userEvent.type(date(), day);
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent("cannot be before 2000. Check the year.");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("refuses a day in the future", async () => {
    open(product({}, ["pending", "published"]));
    await userEvent.type(price(), "5");
    await userEvent.clear(date());
    await userEvent.type(date(), "02.01.2027");
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(/future/i);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("says beside the field that a day does not exist, and saves nothing", async () => {
    open(product({}, ["pending", "published"]));
    await userEvent.type(price(), "5");
    await userEvent.clear(date());
    await userEvent.type(date(), "31.02.2026");
    await userEvent.tab();
    expect(date()).toHaveAccessibleDescription(/no such day/i);
    expect(date()).toBeInvalid();
    await save();
    expect(onSave).not.toHaveBeenCalled();
    expect(date()).toHaveValue("31.02.2026");
    await userEvent.clear(date());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says it only after a press has become a click, as the message moves the buttons", async () => {
    open(product({}, ["pending", "published"]));
    await userEvent.clear(date());
    await userEvent.type(date(), "31.02.2026");
    const button = screen.getByRole("button", { name: "Cancel" });
    const user = userEvent.setup();
    await user.pointer({ keys: "[MouseLeft>]", target: button });
    expect(date()).not.toHaveFocus();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.pointer({ keys: "[/MouseLeft]", target: button });
    expect(screen.getByRole("alert")).toHaveTextContent(/no such day/i);
  });

  it("sends the typed day as it is in the calendar", async () => {
    open(product({}, ["pending", "published"]));
    await vi.waitFor(() => expect(seller()).toHaveValue("Ben"));
    await userEvent.type(price(), "5");
    await userEvent.clear(date());
    await userEvent.type(date(), "5.3.2026");
    await userEvent.tab();
    expect(date()).toHaveValue("05.03.2026");
    await save();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-03-05" }), false);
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

describe("the ad of the sold product", () => {
  const withAd = (status: Listing["status"], external_url: string | null, changes: Partial<Product> = {}) =>
    product({ ...changes, listings: [{ ...listing("kleinanzeigen", status), external_url }, listing("vinted", "pending")] });
  const URL = "https://www.kleinanzeigen.de/s-anzeige/1";
  const box = () => screen.queryByRole("checkbox", { name: "Delete the ad on Kleinanzeigen" });

  it.each(["published", "check"] as const)("is deleted when it is %s, unless that is switched off", (status) => {
    open(withAd(status, URL));
    expect(box()).toBeChecked();
  });

  it.each([
    ["without a link", withAd("published", null)],
    ["that is not online", withAd("failed", URL)],
    ["of an earlier sale", withAd("published", URL, { status: "sold" })],
  ])("is not mentioned %s", (_name, shown) => {
    open(shown);
    expect(box()).not.toBeInTheDocument();
  });

  it.each([true, false])("is part of what is saved: %s", async (wanted) => {
    open(withAd("published", URL));
    await vi.waitFor(() => expect(seller()).toHaveValue("Ben"));
    await userEvent.type(price(), "5");
    if (!wanted) await userEvent.click(box()!);
    await save();
    expect(onSave).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ price_cents: 500 }), wanted);
  });
});

describe("the calendar", () => {
  const opener = () => screen.getByRole("button", { name: /^Choose a day/ });
  const calendar = () => screen.getByRole("dialog", { name: "Choose a day" });
  const day = (name: string) => within(calendar()).getByRole("button", { name });
  const press = (keys: string) => userEvent.keyboard(keys);
  const openCalendar = async (text?: string) => {
    open(product({}, ["pending", "published"]));
    if (text) {
      await userEvent.clear(date());
      await userEvent.type(date(), text);
    }
    await userEvent.click(opener());
  };

  it("starts at the day in the field, with Monday first", async () => {
    await openCalendar("05.03.2026");
    expect(within(calendar()).getByText("March 2026")).toBeInTheDocument();
    expect(day("5 March 2026")).toHaveFocus();
    expect(day("5 March 2026").parentElement).toHaveAttribute("aria-selected", "true");
    expect(within(calendar()).getAllByRole("columnheader")[0]).toHaveTextContent("Mo");
    // 1 March 2026 is a Sunday.
    expect(day("1 March 2026").closest("tr")!.children[6]).toContainElement(day("1 March 2026"));
  });

  it.each([
    ["{ArrowLeft}", "4 March 2026"],
    ["{ArrowRight}", "6 March 2026"],
    ["{ArrowUp}{ArrowUp}", "19 February 2026"],
    ["{ArrowDown}", "12 March 2026"],
    ["{Home}", "2 March 2026"],
    ["{End}", "8 March 2026"],
    ["{PageUp}", "5 February 2026"],
    ["{PageDown}", "5 April 2026"],
    ["{Shift>}{PageUp}{/Shift}", "5 March 2025"],
  ])("moves by %s to %s", async (keys, name) => {
    await openCalendar("05.03.2026");
    await press(keys);
    expect(day(name)).toHaveFocus();
  });

  it("takes the day with Enter, and gives the focus back", async () => {
    await openCalendar("05.03.2026");
    await press("{ArrowRight}{Enter}");
    expect(date()).toHaveValue("06.03.2026");
    expect(screen.queryByRole("dialog", { name: "Choose a day" })).not.toBeInTheDocument();
    expect(opener()).toHaveFocus();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("closes alone with Escape, and leaves the sale open", async () => {
    await openCalendar("05.03.2026");
    await press("{ArrowRight}{Escape}");
    expect(screen.queryByRole("dialog", { name: "Choose a day" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Sold" })).toBeInTheDocument();
    expect(date()).toHaveValue("05.03.2026");
    expect(opener()).toHaveFocus();
  });

  it("keeps the keys after a click beside the days", async () => {
    await openCalendar("05.03.2026");
    await userEvent.click(within(calendar()).getByText("March 2026"));
    expect(calendar()).toHaveFocus();
    await press("{ArrowRight}");
    expect(day("6 March 2026")).toHaveFocus();
    await userEvent.click(within(calendar()).getByText("Mo"));
    await press("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Choose a day" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Sold" })).toBeInTheDocument();
    expect(opener()).toHaveFocus();
  });

  it("offers no day in the future and none before 2000", async () => {
    await openCalendar();
    expect(day("1 January 2027")).toHaveFocus();
    expect(day("2 January 2027")).toBeDisabled();
    expect(day("Next month")).toHaveAttribute("aria-disabled", "true");
    await press("{ArrowRight}{PageDown}");
    expect(day("1 January 2027")).toHaveFocus();
    await press("{Escape}");
    await userEvent.clear(date());
    await userEvent.type(date(), "03.01.2000");
    await userEvent.click(opener());
    await press("{PageUp}");
    expect(day("1 January 2000")).toHaveFocus();
    expect(day("Previous month")).toHaveAttribute("aria-disabled", "true");
  });

  it("turns the months with the mouse, and has a button for today", async () => {
    await openCalendar("05.03.2026");
    await userEvent.click(day("Previous month"));
    expect(within(calendar()).getByText("February 2026")).toBeInTheDocument();
    expect(day("Previous month")).toHaveFocus();
    await userEvent.click(day("Today"));
    expect(date()).toHaveValue("01.01.2027");
  });

  it("keeps the Tab key inside", async () => {
    await openCalendar("05.03.2026");
    const stops = ["Today", "Previous month", "Next month", "5 March 2026"];
    for (const name of stops) {
      await userEvent.tab();
      expect(day(name)).toHaveFocus();
    }
    await userEvent.tab({ shift: true });
    expect(day("Next month")).toHaveFocus();
  });
});

describe("a saved sale", () => {
  const sold = (sale: Product["sale"]) => product({ status: "sold", sale }, ["pending", "published"]);

  it("is shown with its values", () => {
    open(sold({ price_cents: 900, sold_at: "2025-12-31T22:30:00.000Z", platform: "other", sold_by: "Mia" }));
    expect(screen.getByRole("dialog", { name: "Edit sale" })).toBeInTheDocument();
    expect(price()).toHaveValue("9,00");
    expect(date()).toHaveValue("31.12.2025");
    expect(platform()).toHaveTextContent("Other");
    expect(seller()).toHaveValue("Mia");
  });

  it.each(["0025-03-05T12:00:00.000Z", "soon"])("starts without a date when the stored one is %s", async (sold_at) => {
    open(sold({ price_cents: 900, sold_at, platform: "other", sold_by: "Mia" }));
    expect(date()).toHaveValue("");
    await save();
    expect(onSave).toHaveBeenCalledWith({ edit: true }, false);
  });

  const SALE = { price_cents: 900, sold_at: "2025-12-31T22:30:00.000Z", platform: "other", sold_by: "Mia" } as const;

  it("sends only what was changed, so that newer values in Notion stay", async () => {
    open(sold(SALE));
    await choose("Vinted");
    await save();
    expect(onSave).toHaveBeenCalledWith({ edit: true, platform: "vinted" }, false);
  });

  it("does not count what was changed back", async () => {
    open(sold(SALE));
    await userEvent.clear(price());
    await userEvent.type(price(), "10");
    await choose("Vinted");
    await choose("Other");
    await save();
    expect(onSave).toHaveBeenCalledWith({ edit: true, price_cents: 1000 }, false);
  });

  it("invents nothing that was never recorded", async () => {
    open(sold({ price_cents: 900, sold_at: null, platform: null, sold_by: null }));
    expect(date()).toHaveValue("");
    expect(platform()).toHaveTextContent("Not recorded");
    expect(seller()).toHaveValue("");
    await save();
    expect(onSave).toHaveBeenCalledWith({ edit: true }, false);
    expect(api.readUser).not.toHaveBeenCalled();
  });
});
