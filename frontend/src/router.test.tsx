import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { goBack, navigate, scrollOf, setGuard, usePlace, type Guard, type Place } from "./router";
import { routeOf } from "./routes";

let place: Place;
function Shown() {
  place = usePlace();
  return <p>{place.path + place.search}</p>;
}

const shows = (address: string) => waitFor(() => expect(screen.getByText(address)).toBeInTheDocument());
const go = (href: string, options?: Parameters<typeof navigate>[1]) => act(() => navigate(href, options));
/** The browser's own buttons. */
const browser = (by: number) => act(async () => history.go(by));
const address = () => location.pathname + location.search;

let removeGuard = () => {};
function guardWith(guard: Partial<Guard>) {
  const full = { blocked: vi.fn(() => true), ask: vi.fn(async () => true), ...guard };
  removeGuard = setGuard(full);
  return full;
}

/** An answer the test gives later. */
function question() {
  let answer!: (leave: boolean) => void;
  const ask = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
  return { ask, answer: (leave: boolean) => act(async () => answer(leave)) };
}

beforeEach(() => {
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  render(<Shown />);
});
afterEach(() => {
  removeGuard();
  cleanup();
});

describe("the addresses", () => {
  it.each([
    ["/", { screen: "list" }],
    ["/new", { screen: "new" }],
    ["/sales", { screen: "sales" }],
    ["/settings", { screen: "settings" }],
    ["/guide", { screen: "guide" }],
    ["/products/abc-1", { screen: "product", id: "abc-1" }],
    ["/products/a/b", { screen: "list" }],
    ["/nonsense", { screen: "list" }],
  ])("%s", (path, route) => {
    expect(routeOf(path)).toEqual(route);
  });
});

describe("moving", () => {
  it("changes the address, and the browser's buttons work", async () => {
    await go("/?status=sold");
    await go("/products/p1");
    await shows("/products/p1");
    expect(address()).toBe("/products/p1");
    await browser(-1);
    await shows("/?status=sold");
    expect(place).toMatchObject({ how: "back", previous: "/products/p1" });
    await browser(1);
    await shows("/products/p1");
    await browser(-2);
    await shows("/");
  });

  it("starts at the address the page was opened with", () => {
    cleanup();
    history.replaceState(null, "", "/sales?year=2025");
    render(<Shown />);
    expect(screen.getByText("/sales?year=2025")).toBeInTheDocument();
    expect(place.how).toBe("load");
  });

  it("can take the place of an entry, so that Back skips it", async () => {
    await go("/new");
    await go("/products/p1", { replace: true });
    await browser(-1);
    await shows("/");
  });

  it("adds no entry for the address that is already shown", async () => {
    const { length } = history;
    await go("/");
    expect(history.length).toBe(length);
  });

  it("goes back to where the person came from, or to the given address after a fresh start", async () => {
    await go("/sales?year=2025");
    await go("/products/p1");
    await act(() => goBack("/"));
    await shows("/sales?year=2025");

    cleanup();
    history.replaceState(null, "", "/products/p2");
    render(<Shown />);
    await act(() => goBack("/"));
    await shows("/");
  });
});

it("goes back one screen for two fast clicks", async () => {
  await go("/sales");
  await go("/settings");
  await go("/products/p1");
  // jsdom ends up one page back either way, so the steps are counted.
  const step = vi.spyOn(history, "go");
  void goBack("/");
  await Promise.resolve().then(() => {}).then(() => {}).then(() => {});
  await act(() => goBack("/"));
  await shows("/settings");
  expect(step).toHaveBeenCalledOnce();
  step.mockRestore();
  await act(() => goBack("/"));
  await shows("/sales");
});

describe("the scroll position", () => {
  it("starts at the top of a new screen and comes back with the browser's buttons", async () => {
    window.scrollY = 700;
    await go("/products/p1");
    expect(scrollOf(place)).toBe(0);
    window.scrollY = 30;
    await browser(-1);
    await shows("/");
    expect(scrollOf(place)).toBe(700);
    await browser(1);
    await shows("/products/p1");
    expect(scrollOf(place)).toBe(30);
    window.scrollY = 0;
  });
});

describe("the question before leaving", () => {
  it("stops a link, and lets it go on after a yes", async () => {
    const { ask, answer } = question();
    guardWith({ ask });
    await go("/products/p1", { force: true });
    void navigate("/sales");
    await answer(false);
    expect(address()).toBe("/products/p1");
    void navigate("/sales");
    await answer(true);
    await shows("/sales");
  });

  it("is not asked for another filter of the same screen", async () => {
    const guard = guardWith({});
    await go("/?status=sold");
    await browser(-1);
    await shows("/");
    expect(guard.ask).not.toHaveBeenCalled();
  });

  it("keeps the screen and its address when Back is answered with no", async () => {
    await go("/products/p1");
    const { ask, answer } = question();
    guardWith({ ask });
    await browser(-1);
    await waitFor(() => expect(ask).toHaveBeenCalledOnce());
    expect(address()).toBe("/products/p1");
    expect(screen.getByText("/products/p1")).toBeInTheDocument();
    await answer(false);
    expect(address()).toBe("/products/p1");

    // The history is as it was: Back still leads to the list.
    removeGuard();
    await browser(-1);
    await shows("/");
  });

  it("goes back after a yes, also by more than one step", async () => {
    await go("/sales");
    await go("/products/p1");
    guardWith({});
    await browser(-2);
    await shows("/");
    expect(address()).toBe("/");
    removeGuard();
    await browser(2);
    await shows("/products/p1");
  });

  it("follows the last wish when there are two", async () => {
    await go("/products/p1");
    const asked: ((leave: boolean) => void)[] = [];
    guardWith({ ask: () => new Promise((resolve) => asked.push(resolve)) });
    await browser(-1);
    await waitFor(() => expect(asked).toHaveLength(1));
    void navigate("/sales");
    await act(async () => asked.forEach((answer) => answer(true)));
    await shows("/sales");
    await act(async () => {});
    expect(address()).toBe("/sales");
  });
});
