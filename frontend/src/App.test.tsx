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

function closeRequest() {
  const preventDefault = vi.fn();
  return { event: { preventDefault }, preventDefault };
}

beforeEach(() => {
  onClose = null;
  destroy.mockReset();
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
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

describe("switching theme", () => {
  it("offers to switch to the theme it is not in", async () => {
    document.documentElement.dataset.theme = "light";

    render(<App />);

    expect(
      await screen.findByRole("button", { name: /switch to the dark theme/i }),
    ).toBeInTheDocument();
  });

  it("marks the document and remembers the choice", async () => {
    const user = userEvent.setup();
    document.documentElement.dataset.theme = "dark";
    render(<App />);

    await user.click(screen.getByRole("button", { name: /switch to the light theme/i }));

    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("listly.theme")).toBe("light");
  });

  it("switches back again", async () => {
    const user = userEvent.setup();
    document.documentElement.dataset.theme = "dark";
    render(<App />);

    await user.click(screen.getByRole("button", { name: /switch to the light theme/i }));
    await user.click(screen.getByRole("button", { name: /switch to the dark theme/i }));

    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
