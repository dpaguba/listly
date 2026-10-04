import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SalesReport, SoldItem } from "../types";

let productChanged: () => void = () => {};
const api = {
  readSales: vi.fn<(year?: number) => Promise<SalesReport>>(),
  photoUrl: (id: string, photo: { key: string }) => `/photos/${id}/${photo.key}`,
  watchProducts: (listener: () => void) => {
    productChanged = listener;
    return () => {};
  },
  messageOf: (error: unknown) => (error as Error).message,
};
vi.mock("../api", () => api);

const { Sales } = await import("./Sales");

const item = (changes: Partial<SoldItem> = {}): SoldItem => ({
  id: "p1",
  title: "Lamp",
  photo: { key: "k1", name: "a.jpg" },
  price_cents: 1250,
  date: "2026-03-05",
  platform: "vinted",
  sold_by: "Mia",
  ...changes,
});

const report = (changes: Partial<SalesReport> = {}): SalesReport => ({
  years: [2026, 2025],
  year: 2026,
  months: [
    { month: "2026-11", count: 1, total_cents: 700 },
    { month: "2026-03", count: 2, total_cents: 1250 },
  ],
  year_total_cents: 1950,
  year_count: 3,
  sales: [item()],
  undated: [],
  ...changes,
});

beforeEach(() => {
  api.readSales.mockReset().mockResolvedValue(report());
});

const open = () => {
  const onOpen = vi.fn();
  render(<Sales onOpen={onOpen} />);
  return onOpen;
};

const rows = (name: string) =>
  within(screen.getByRole("table", { name }))
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));

describe("the sales screen", () => {
  it("shows the total of the year and of each month", async () => {
    open();
    expect(await screen.findByText("19,50 €")).toBeInTheDocument();
    expect(screen.getByText("3 items sold")).toBeInTheDocument();
    expect(rows("Per month")).toEqual([
      ["November", "1", "7,00 €"],
      ["March", "2", "12,50 €"],
    ]);
    expect(screen.getByRole("button", { name: "2026" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("lists each sale and opens it", async () => {
    const onOpen = open();
    const sale = await screen.findByRole("link", { name: /Lamp/ });
    expect(sale).toHaveTextContent("12,50 €");
    expect(sale).toHaveTextContent("5 Mar 2026");
    expect(sale).toHaveTextContent("Vinted");
    expect(sale).toHaveTextContent("Mia");
    expect(sale.querySelector("img")).toHaveAttribute("src", "/photos/p1/k1");
    await userEvent.click(sale);
    expect(onOpen).toHaveBeenCalledWith("p1");
  });

  it("reads another year", async () => {
    open();
    await screen.findByText("19,50 €");
    api.readSales.mockResolvedValue(report({ year: 2025, year_total_cents: 100, year_count: 1, sales: [] }));
    await userEvent.click(screen.getByRole("button", { name: "2025" }));
    expect(api.readSales).toHaveBeenLastCalledWith(2025);
    expect(await screen.findByText("1 item sold")).toBeInTheDocument();
  });

  it("says what was not recorded and what the totals leave out", async () => {
    api.readSales.mockResolvedValue(
      report({
        sales: [item({ platform: null, sold_by: null, price_cents: null })],
        undated: [item({ id: "p2", title: "Chair", date: null, photo: null })],
      }),
    );
    open();
    const sale = await screen.findByRole("link", { name: /Lamp/ });
    expect(sale).toHaveTextContent("Platform: not recorded");
    expect(sale).toHaveTextContent("Sold by: not recorded");
    expect(sale).toHaveTextContent("Price: not recorded");
    expect(screen.getByRole("heading", { name: "No date" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Chair/ })).toBeInTheDocument();
    const notes = screen.getAllByRole("note").map((note) => note.textContent);
    expect(notes).toEqual([
      "1 sale has no price: it counts as an item and adds nothing to the total.",
      "1 sale has no date: it is in no year and no total.",
    ]);
  });

  it("shows sales without a date when no other sale exists", async () => {
    api.readSales.mockResolvedValue(
      report({ years: [], year: null, months: [], year_count: 0, year_total_cents: 0, sales: [], undated: [item({ date: null })] }),
    );
    open();
    expect(await screen.findByRole("heading", { name: "No date" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText(/nothing sold/i)).not.toBeInTheDocument();
  });

  it("says when nothing was sold", async () => {
    api.readSales.mockResolvedValue(
      report({ years: [], year: null, months: [], year_count: 0, year_total_cents: 0, sales: [] }),
    );
    open();
    expect(await screen.findByText(/nothing sold yet/i)).toBeInTheDocument();
  });

  it("keeps saying that the numbers may be old when only the server's memory answers after a failure", async () => {
    open();
    await screen.findByText("19,50 €");
    const age = () => document.querySelector(".freshness > span")!.textContent;
    await vi.waitFor(() => expect(age()).toMatch(/^Read at/));
    api.readSales.mockRejectedValueOnce(new Error("Could not reach Notion."));
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("may be out of date");
    await act(async () => productChanged());
    expect(screen.getByRole("alert")).toHaveTextContent("may be out of date");
    expect(age()).toBe("May be out of date");
  });

  it("reads again when a product changed", async () => {
    open();
    await screen.findByText("19,50 €");
    api.readSales.mockResolvedValue(report({ year_total_cents: 2000 }));
    act(() => productChanged());
    expect(await screen.findByText("20,00 €")).toBeInTheDocument();
  });

  it("shows why the sales could not be read", async () => {
    api.readSales.mockRejectedValue(new Error("Could not reach Notion."));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach Notion.");
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
  });
});
