import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({
  listProducts: vi.fn().mockResolvedValue([]),
  readProduct: vi.fn().mockResolvedValue(null),
  watchProducts: () => () => {},
  messageOf: (error: unknown) => String(error),
}));

const { App } = await import("./App");
const { setUnsaved, track } = await import("./pending");
const { markOnboardingDone, onboardingDone } = await import("./onboarding");
const { GUIDE } = await import("./guide");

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

describe("leaving a screen", () => {
  const openGuide = () => userEvent.click(screen.getByRole("button", { name: "How it works" }));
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
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<App />);
    setUnsaved(true);
    await openGuide();
    expect(guide()).not.toBeInTheDocument();
    await openGuide();
    expect(guide()).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(2);
    confirm.mockRestore();
  });
});

describe("the first run", () => {
  it("opens with the walkthrough and nothing else", async () => {
    localStorage.clear();

    render(<App />);

    expect(await screen.findByRole("dialog", { name: /how listly works/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "All products" })).not.toBeInTheDocument();
  });

  it("does not open with it once it has been seen", async () => {
    render(<App />);

    await waitFor(() => expect(screen.getByRole("button", { name: "All products" })).toBeInTheDocument());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("hands over to the app when the walkthrough is finished", async () => {
    const user = userEvent.setup();
    localStorage.clear();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Skip" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "All products" })).toBeInTheDocument();
  });
});

describe("the guide page", () => {
  it("opens from the header and lists every step", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "How it works" }));

    for (const step of GUIDE) {
      expect(screen.getByRole("heading", { name: new RegExp(step.title, "i") })).toBeInTheDocument();
    }
  });

  it("can play the walkthrough again, and stops counting it as seen", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "How it works" }));
    await user.click(screen.getByRole("button", { name: /show the walkthrough again/i }));

    expect(screen.getByRole("dialog", { name: /how listly works/i })).toBeInTheDocument();
    expect(onboardingDone()).toBe(false);
  });
});
