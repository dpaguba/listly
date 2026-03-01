import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

type CloseHandler = (event: { preventDefault: () => void }) => void | Promise<void>;

let onClose: CloseHandler | null = null;
const destroy = vi.fn();

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onCloseRequested: (handler: CloseHandler) => {
      onClose = handler;
      return Promise.resolve(() => {});
    },
    destroy,
  }),
}));

vi.mock("./api", () => ({
  listProducts: vi.fn().mockResolvedValue([]),
  readProduct: vi.fn().mockResolvedValue(null),
  messageOf: (error: unknown) => String(error),
}));

vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (path: string) => path }));

const { App } = await import("./App");
const { track } = await import("./pending");
const { markOnboardingDone, onboardingDone } = await import("./onboarding");
const { GUIDE } = await import("./guide");

function closeRequest() {
  const preventDefault = vi.fn();
  return { event: { preventDefault }, preventDefault };
}

beforeEach(() => {
  onClose = null;
  destroy.mockReset();
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  markOnboardingDone();
});

describe("closing the window", () => {
  it("lets the window close when nothing is being saved", async () => {
    render(<App />);
    await waitFor(() => expect(onClose).not.toBeNull());

    const { event, preventDefault } = closeRequest();
    await onClose!(event);

    expect(preventDefault).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
  });

  it("holds the window open until a save in flight has finished", async () => {
    render(<App />);
    await waitFor(() => expect(onClose).not.toBeNull());

    let finish!: () => void;
    const save = track(new Promise<void>((resolve) => (finish = resolve)));

    const { event, preventDefault } = closeRequest();
    let closing!: void | Promise<void>;
    await act(async () => {
      closing = onClose!(event);
    });

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(destroy).not.toHaveBeenCalled();

    await act(async () => {
      finish();
      await save;
      await closing;
    });

    expect(destroy).toHaveBeenCalledOnce();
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
