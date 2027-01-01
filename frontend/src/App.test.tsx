import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DeletionState } from "./types";

const SETTINGS = { seller_postal_code: null, seller_city: null, stop_before_submit: false, direct_buy: false, private_seller: true };
const PRODUCT = { id: "p1", title: "Lamp", status: "draft", price_cents: null, claim: null, publishing: null, photos: [], listings: [] };

const api = {
  listProducts: vi.fn(async () => [PRODUCT]),
  readProduct: vi.fn(async () => PRODUCT),
  createProduct: vi.fn(),
  promptForProduct: async () => ({ prompt: "Du bist", photo_count: 0 }),
  readSettings: async () => ({ settings: SETTINGS, warning: null, damaged: false }),
  writeSettings: vi.fn(),
  patchProduct: vi.fn(),
  readSales: async () => ({ years: [], year: null, months: [], year_total_cents: 0, year_count: 0, sales: [], undated: [] }),
};
let deletionChanged: (state: DeletionState) => void;
vi.mock("./api", () => ({
  ...api,
  watchProducts: () => () => {},
  watchDeletion: (listener: typeof deletionChanged) => {
    deletionChanged = listener;
    return () => {};
  },
  messageOf: (error: unknown) => String(error),
}));

const { App } = await import("./App");
const { setUnsaved, track } = await import("./pending");
const { markOnboardingDone, onboardingDone } = await import("./onboarding");
const { guideSteps } = await import("./guide");
const GUIDE = guideSteps("notion");

/** Whether the browser would ask before closing the tab. */
const asksBeforeClosing = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  markOnboardingDone();
});
afterEach(() => setUnsaved(false));

describe("closing the tab", () => {
  it("asks only while a save is running or a text is not saved", async () => {
    render(<App />);
    expect(asksBeforeClosing()).toBe(false);

    let finish!: () => void;
    const save = track(new Promise<void>((resolve) => (finish = resolve)));
    expect(asksBeforeClosing()).toBe(true);
    finish();
    await save;
    expect(asksBeforeClosing()).toBe(false);

    setUnsaved(true);
    expect(asksBeforeClosing()).toBe(true);
  });
});

describe("the navigation", () => {
  it("leads to the sales", async () => {
    render(<App />);
    await userEvent.click(screen.getByRole("link", { name: "Sales" }));
    expect(await screen.findByRole("heading", { name: "Sales" })).toBeInTheDocument();
  });
});

describe("a running deletion", () => {
  const running = (deleted: number): DeletionState => ({ phase: "running", total: 12, deleted, stopping: false });

  it("is told on every screen, also after a reload, and shown once on its own", async () => {
    render(<App />);
    act(() => deletionChanged(running(3)));
    expect(screen.getByRole("status")).toHaveTextContent("3 of 12 deleted");
    await userEvent.click(screen.getByRole("link", { name: "Sales" }));
    act(() => deletionChanged(running(4)));
    expect(screen.getByRole("status")).toHaveTextContent("4 of 12 deleted");
    await userEvent.click(screen.getByRole("link", { name: "Show" }));
    expect(await screen.findByRole("heading", { name: "Ads" })).toBeInTheDocument();
    expect(location.pathname).toBe("/ads");
    expect(screen.getAllByText(/4 of 12 deleted/)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
  });
});

const question = () => screen.queryByRole("alertdialog", { name: "Leave this page?" });
const asked = () => waitFor(() => expect(question()).toBeInTheDocument());
const answer = (name: "Stay" | "Leave") => userEvent.click(screen.getByRole("button", { name }));

describe("leaving a screen", () => {
  const openGuide = () => userEvent.click(screen.getByRole("link", { name: "How it works" }));
  const guide = () => screen.queryByRole("heading", { name: "How it works" });

  it("waits for a save in flight", async () => {
    render(<App />);
    let finish!: () => void;
    void track(new Promise<void>((resolve) => (finish = resolve)));
    await openGuide();
    expect(guide()).not.toBeInTheDocument();
    await act(async () => finish());
    await waitFor(() => expect(guide()).toBeInTheDocument());
  });

  it("asks before dropping a text that is not saved", async () => {
    render(<App />);
    setUnsaved(true);
    await openGuide();
    expect(question()).toHaveTextContent("Something on this page is not saved. Leave anyway?");
    expect(screen.getByRole("button", { name: "Stay" })).toHaveFocus();
    await answer("Stay");
    expect(question()).not.toBeInTheDocument();
    expect(guide()).not.toBeInTheDocument();
    await openGuide();
    await answer("Leave");
    await waitFor(() => expect(guide()).toBeInTheDocument());
    expect(question()).not.toBeInTheDocument();
  });

  it("takes Escape as a no", async () => {
    render(<App />);
    setUnsaved(true);
    await openGuide();
    await userEvent.keyboard("{Escape}");
    expect(question()).not.toBeInTheDocument();
    expect(guide()).not.toBeInTheDocument();
    expect(location.pathname).toBe("/");
  });
});

describe("the browser's Back button", () => {
  const press = () => act(async () => history.back());
  /** Resolves once the address is that of the open screen again. */
  const pressAgain = async () => {
    const moved = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
    await press();
    await act(() => moved);
    await waitFor(() => expect(location.pathname).toBe("/products/p1"));
  };
  const openProduct = async () => {
    render(<App />);
    await userEvent.click(await screen.findByText("Lamp"));
    await screen.findByRole("heading", { name: "Lamp", level: 1 });
  };
  const list = () => screen.queryByRole("heading", { name: "Products" });

  it("leads from a product to the list, to the card it was opened from", async () => {
    await openProduct();
    expect(location.pathname).toBe("/products/p1");
    expect(screen.getByRole("heading", { name: "Lamp", level: 1 })).toHaveFocus();
    await press();
    await waitFor(() => expect(list()).toBeInTheDocument());
    expect(location.pathname).toBe("/");
    expect(screen.getByRole("link", { name: /Lamp/ })).toHaveFocus();
  });

  it("scrolls the list to where it was, also when it has to be read first", async () => {
    sessionStorage.setItem("listly.scroll", JSON.stringify({ list: 1400 }));
    history.replaceState({ key: "list", index: 0, from: null }, "", "/");
    history.pushState({ key: "product", index: 1, from: "/" }, "", "/products/p1");
    let answer!: (products: (typeof PRODUCT)[]) => void;
    api.listProducts.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<App />);
    await screen.findByRole("heading", { name: "Lamp", level: 1 });
    await press();
    await waitFor(() => expect(list()).toBeInTheDocument());
    const scrollTo = vi.spyOn(window, "scrollTo");
    await act(async () => answer([PRODUCT]));
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 1400));
    scrollTo.mockRestore();
    api.listProducts.mockImplementation(async () => [PRODUCT]);
  });

  it("is there while a product is read, and the product is scrolled to where it was", async () => {
    sessionStorage.setItem("listly.scroll", JSON.stringify({ product: 900 }));
    history.replaceState({ key: "product", index: 0, from: null }, "", "/products/p1");
    let answer!: (product: typeof PRODUCT) => void;
    api.readProduct.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    render(<App />);
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    const scrollTo = vi.spyOn(window, "scrollTo");
    await act(async () => answer(PRODUCT));
    expect(scrollTo).toHaveBeenCalledWith(0, 900);
    scrollTo.mockRestore();
  });

  it("asks before dropping a text that is not saved, and stays after a no", async () => {
    await openProduct();
    act(() => setUnsaved(true));
    await press();
    await asked();
    expect(location.pathname).toBe("/products/p1");
    await answer("Stay");
    expect(question()).not.toBeInTheDocument();
    expect(list()).not.toBeInTheDocument();
    expect(location.pathname).toBe("/products/p1");
    await press();
    await asked();
    await answer("Leave");
    await waitFor(() => expect(list()).toBeInTheDocument());
    expect(location.pathname).toBe("/");
  });

  it("keeps the text when it is pressed again while the question is open", async () => {
    await openProduct();
    await userEvent.type(screen.getByLabelText("Brand"), "Ikea");
    await press();
    await asked();
    await pressAgain();
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    await answer("Stay");
    expect(question()).not.toBeInTheDocument();
    expect(location.pathname).toBe("/products/p1");
    expect(screen.getByLabelText("Brand")).toHaveValue("Ikea");
    await press();
    await asked();
    await pressAgain();
    await answer("Leave");
    await waitFor(() => expect(list()).toBeInTheDocument());
    expect(location.pathname).toBe("/");
  });

  it("asks before Forward too", async () => {
    await openProduct();
    await press();
    await waitFor(() => expect(list()).toBeInTheDocument());
    act(() => setUnsaved(true));
    await act(async () => history.forward());
    await asked();
    expect(location.pathname).toBe("/");
    await answer("Leave");
    await waitFor(() => expect(location.pathname).toBe("/products/p1"));
    expect(await screen.findByRole("heading", { name: "Lamp", level: 1 })).toBeInTheDocument();
  });

  it("waits for a save in flight", async () => {
    await openProduct();
    let finish!: () => void;
    void track(new Promise<void>((resolve) => (finish = resolve)));
    await press();
    expect(await screen.findByText("Finishing a save…")).toBeInTheDocument();
    expect(list()).not.toBeInTheDocument();
    await act(async () => finish());
    await waitFor(() => expect(list()).toBeInTheDocument());
  });
});

describe("a field that is being typed in when the screen is left", () => {
  type Way = "Back" | "Forward";
  const screens = [
    {
      name: "a product",
      path: "/products/p1",
      field: async () => screen.findByLabelText("Title"),
      typed: "Lamp typed",
      save: api.patchProduct,
      saved: { ...PRODUCT, title: "Lamp typed" } as unknown,
      error: "Not saved: Title.",
    },
    {
      name: "the settings",
      path: "/settings",
      field: async () => screen.findByLabelText(/^Postal code/),
      typed: " typed",
      save: api.writeSettings,
      saved: { settings: { ...SETTINGS, seller_postal_code: " typed" }, warning: null, damaged: false } as unknown,
      error: "Not saved.",
    },
  ];
  const cases = screens.flatMap((shown) => (["Back", "Forward"] as Way[]).map((way) => ({ ...shown, way })));
  const guide = () => screen.queryByRole("heading", { name: "How it works" });
  const press = (way: Way) => act(async () => (way === "Back" ? history.back() : history.forward()));
  /** The guide is behind it and before it in the history. */
  const openBetween = async (path: string) => {
    const state = (index: number) => ({ key: `k${index}`, index, from: null });
    history.replaceState(state(0), "", "/guide");
    history.pushState(state(1), "", path);
    history.pushState(state(2), "", "/guide");
    render(<App />);
    await press("Back");
    await waitFor(() => expect(location.pathname).toBe(path));
  };
  const asksLater = async () => {
    await userEvent.click(screen.getByRole("link", { name: "Sales" }));
    await screen.findByRole("heading", { name: "Sales" });
    return question() !== null || asksBeforeClosing();
  };

  beforeEach(() => {
    api.patchProduct.mockReset();
    api.writeSettings.mockReset();
  });

  it.each(cases)("saves nothing on $name when $way is answered with Leave", async ({ way, path, field, typed, save }) => {
    save.mockRejectedValue(new Error("offline"));
    await openBetween(path);
    await userEvent.type(await field(), " typed");
    await press(way);
    await asked();
    expect(save).not.toHaveBeenCalled();
    expect(await field()).toHaveValue(typed);
    await answer("Leave");
    await waitFor(() => expect(guide()).toBeInTheDocument());
    expect(save).not.toHaveBeenCalled();
    expect(await asksLater()).toBe(false);
  });

  it.each(cases)("goes on on $name when $way is answered with Stay", async ({ way, path, field, typed, save, saved }) => {
    save.mockResolvedValue(saved);
    await openBetween(path);
    await userEvent.type(await field(), " typed");
    await press(way);
    await asked();
    await answer("Stay");
    expect(await field()).toHaveFocus();
    expect(await field()).toHaveValue(typed);
    expect(save).not.toHaveBeenCalled();
    await userEvent.tab();
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
  });

  it.each(screens)("is saved on $name by the click on a link, which then waits", async ({ path, field, save, saved }) => {
    save.mockResolvedValue(saved);
    await openBetween(path);
    await userEvent.type(await field(), " typed");
    await userEvent.click(screen.getByRole("link", { name: "Sales" }));
    expect(await screen.findByRole("heading", { name: "Sales" })).toBeInTheDocument();
    expect(save).toHaveBeenCalledOnce();
    expect(question()).not.toBeInTheDocument();
  });

  it.each(screens)("is not lost on $name when the save of that click fails", async ({ path, field, typed, save, error }) => {
    save.mockRejectedValue(new Error("offline"));
    await openBetween(path);
    await userEvent.type(await field(), " typed");
    await userEvent.click(screen.getByRole("link", { name: "Sales" }));
    await asked();
    await answer("Stay");
    expect(screen.getByRole("alert")).toHaveTextContent(error);
    expect(await field()).toHaveValue(typed);
    await userEvent.click(screen.getByRole("link", { name: "How it works" }));
    await asked();
    await answer("Leave");
    await waitFor(() => expect(guide()).toBeInTheDocument());
    expect(await asksLater()).toBe(false);
  });

  it.each(screens)("tells on $name when a save fails that ran before Back", async ({ path, field, typed, save, error }) => {
    const running = pending<unknown>();
    save.mockReturnValueOnce(running.promise);
    await openBetween(path);
    await userEvent.type(await field(), " typed");
    await userEvent.tab();
    await press("Back");
    expect(await screen.findByText("Finishing a save…")).toBeInTheDocument();
    await act(async () => running.fail(new Error("offline")));
    await asked();
    expect(screen.getByText(new RegExp(error))).toBeInTheDocument();
    await answer("Stay");
    expect(await field()).toHaveValue(typed);
    expect(location.pathname).toBe(path);
  });
});

describe("opening an address", () => {
  it("shows the product it names", async () => {
    history.replaceState(null, "", "/products/p1");
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Lamp", level: 1 })).toBeInTheDocument();
    expect(api.readProduct).toHaveBeenCalledWith("p1");
  });

  it("says when the product is gone, and shows the list", async () => {
    api.readProduct.mockResolvedValueOnce(null as never);
    history.replaceState(null, "", "/products/p9");
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Products" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("That product is gone.");
    expect(location.pathname).toBe("/");
  });

  it("offers to try again when the product could not be read", async () => {
    api.readProduct.mockRejectedValueOnce(new Error("Could not reach Notion."));
    history.replaceState(null, "", "/products/p1");
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach Notion.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Lamp", level: 1 })).toBeInTheDocument();
  });
});

describe("what was read before", () => {
  it("is shown at once and then brought up to date", async () => {
    render(<App />);
    let answer!: (product: typeof PRODUCT) => void;
    api.readProduct.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await userEvent.click(await screen.findByText("Lamp"));
    expect(screen.getByLabelText("Title")).toHaveValue("Lamp");
    await act(async () => answer({ ...PRODUCT, title: "Lampe" }));
    expect(screen.getByLabelText("Title")).toHaveValue("Lampe");

    api.listProducts.mockReturnValueOnce(new Promise(() => {}));
    await userEvent.click(screen.getByRole("link", { name: "Products" }));
    expect(screen.getByText("Lampe")).toBeInTheDocument();
  });

  it("marks the screen that is open in the navigation", async () => {
    render(<App />);
    expect(screen.getByRole("link", { name: "Products" })).toHaveAttribute("aria-current", "page");
    await userEvent.click(screen.getByRole("link", { name: "Sales" }));
    expect(screen.getByRole("link", { name: "Sales" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Products" })).not.toHaveAttribute("aria-current");
  });
});

/** A request that is still running until the test lets it succeed or fail. */
function pending<T>() {
  let succeed!: (value: T) => void;
  let fail!: (error: Error) => void;
  const promise = new Promise<T>((resolve, reject) => {
    succeed = resolve;
    fail = reject;
  });
  return { promise, succeed, fail };
}

describe("input that is not saved", () => {
  const click = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
  const follow = async (name: string) => userEvent.click(await screen.findByRole("link", { name }));
  const listShown = () => screen.queryByRole("heading", { name: "Products" }) !== null;

  beforeEach(() => {
    URL.createObjectURL = () => "blob:photo";
    URL.revokeObjectURL = () => {};
  });

  const choosePhoto = () =>
    userEvent.upload(screen.getByLabelText("Choose photos"), new File(["x"], "a.jpg", { type: "image/jpeg" }));

  it("stays on the settings when the save fails while leaving", async () => {
    const save = pending<unknown>();
    api.writeSettings.mockReturnValueOnce(save.promise);
    render(<App />);
    await follow("Settings");
    await userEvent.type(await screen.findByLabelText(/^Postal code/), "10115");
    await follow("Products");
    await act(async () => save.fail(new Error("disk full")));

    await asked();
    await answer("Stay");
    expect(screen.getByLabelText(/^Postal code/)).toHaveValue("10115");
    expect(screen.getByRole("alert")).toHaveTextContent("disk full");
  });

  it("leaves the settings without a question when the save succeeds", async () => {
    const save = pending<unknown>();
    api.writeSettings.mockReturnValueOnce(save.promise);
    render(<App />);
    await follow("Settings");
    await userEvent.type(await screen.findByLabelText(/^Postal code/), "10115");
    await follow("Products");
    await act(async () =>
      save.succeed({ settings: { ...SETTINGS, seller_postal_code: "10115" }, warning: null, damaged: false }),
    );
    await waitFor(() => expect(listShown()).toBe(true));
    expect(question()).not.toBeInTheDocument();
  });

  it("stays on a new product when creating it fails while leaving", async () => {
    const creation = pending<unknown>();
    api.createProduct.mockReturnValueOnce(creation.promise);
    render(<App />);
    await follow("New product");
    await choosePhoto();
    await click("Create product");
    await follow("Products");
    await act(async () => creation.fail(new Error("Could not reach Notion.")));

    await asked();
    await answer("Stay");
    expect(screen.getByAltText("a.jpg")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Could not reach Notion.");
  });

  it("does not ask after a product was created", async () => {
    api.createProduct.mockResolvedValueOnce(PRODUCT);
    render(<App />);
    await follow("New product");
    await choosePhoto();
    await click("Create product");
    await screen.findByRole("heading", { name: "Lamp" });
    expect(asksBeforeClosing()).toBe(false);
    await follow("Products");
    expect(listShown()).toBe(true);
    expect(question()).not.toBeInTheDocument();
  });

  it("asks about photos and notes that were never sent", async () => {
    render(<App />);
    await follow("New product");
    expect(asksBeforeClosing()).toBe(false);
    await userEvent.type(screen.getByLabelText(/notes for claude/i), "size L");
    expect(asksBeforeClosing()).toBe(true);
    await userEvent.clear(screen.getByLabelText(/notes for claude/i));
    expect(asksBeforeClosing()).toBe(false);
    await choosePhoto();
    expect(asksBeforeClosing()).toBe(true);

    await follow("Products");
    await answer("Stay");
    expect(listShown()).toBe(false);
    expect(screen.getByAltText("a.jpg")).toBeInTheDocument();
    await click("Cancel");
    await answer("Leave");
    await waitFor(() => expect(listShown()).toBe(true));
    expect(asksBeforeClosing()).toBe(false);
  });

  it("asks about a pasted answer that was not applied", async () => {
    render(<App />);
    await userEvent.click(await screen.findByText("Lamp"));
    await click("Prepare for claude.ai");
    await userEvent.type(await screen.findByLabelText(/json answer/i), "x");
    expect(asksBeforeClosing()).toBe(true);
    await click("Back");
    expect(question()).toHaveTextContent(/Claude's answer .*not applied/);
    await answer("Stay");
    expect(screen.getByLabelText(/json answer/i)).toHaveValue("x");
  });
});

describe("the first run", () => {
  it("opens with the walkthrough and nothing else", async () => {
    localStorage.clear();

    render(<App />);

    expect(await screen.findByRole("dialog", { name: /how listly works/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Products" })).not.toBeInTheDocument();
  });

  it("does not open with it once it has been seen", async () => {
    render(<App />);

    await waitFor(() => expect(screen.getByRole("link", { name: "Products" })).toBeInTheDocument());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("hands over to the app when the walkthrough is finished", async () => {
    const user = userEvent.setup();
    localStorage.clear();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Skip" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Products" })).toBeInTheDocument();
  });
});

describe("the guide page", () => {
  it("opens from the header and lists every step", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("link", { name: "How it works" }));

    for (const step of GUIDE) {
      expect(screen.getByRole("heading", { name: new RegExp(step.title, "i") })).toBeInTheDocument();
    }
  });

  it("says that the categories have to be loaded before publishing", () => {
    const step = GUIDE.findIndex(({ body }) => /Refresh categories/.test(body.join(" ")));
    expect(step).toBeGreaterThanOrEqual(0);
    expect(step).toBeLessThanOrEqual(GUIDE.findIndex(({ id }) => id === "prompt"));
  });

  it("can play the walkthrough again, and stops counting it as seen", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("link", { name: "How it works" }));
    await user.click(screen.getByRole("button", { name: /show the walkthrough again/i }));

    expect(screen.getByRole("dialog", { name: /how listly works/i })).toBeInTheDocument();
    expect(onboardingDone()).toBe(false);
  });
});
