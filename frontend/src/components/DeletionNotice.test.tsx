import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DeletionState } from "../types";

const dismissDeletion = vi.fn(async () => {});
vi.mock("../api", () => ({ dismissDeletion }));

const { DeletionNotice } = await import("./DeletionNotice");

const product = { id: "p1", title: "Lamp" };
const removed = (outcome: "deleted" | null, error: string | null = null): DeletionState => ({
  phase: "removed",
  product,
  outcome,
  error,
});
const show = (state: DeletionState, onAds = false) => render(<DeletionNotice state={state} onAds={onAds} />);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("the ad of one product", () => {
  it.each([false, true])("is named while it is deleted, with the ads open: %s", (onAds) => {
    show({ phase: "removing", product }, onAds);
    expect(screen.getByRole("status")).toHaveTextContent('Deleting the ad for "Lamp"');
  });

  it("is reported as deleted, and that goes away by itself", () => {
    const state = removed("deleted");
    const { rerender } = show(state);
    expect(screen.getByRole("status")).toHaveTextContent('The ad for "Lamp" is deleted.');
    act(() => void vi.advanceTimersByTime(3000));
    // Another screen was opened, which does not start the time again.
    rerender(<DeletionNotice state={state} onAds />);
    act(() => void vi.advanceTimersByTime(1000));
    expect(dismissDeletion).toHaveBeenCalledOnce();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it.each([
    [removed(null, "Sign in first."), 'The ad for "Lamp" was not deleted. Sign in first.'],
    [
      removed(null, "Listly did not find it in the account signed in on this computer."),
      'The ad for "Lamp" was not deleted. Listly did not find it in the account signed in on this computer.',
    ],
    [removed("deleted", "Notion did not answer."), 'The ad for "Lamp" is deleted. Notion did not answer.'],
  ])("keeps an error until it is closed", (state, text) => {
    dismissDeletion.mockRejectedValueOnce(new Error("Listly is not running."));
    show(state);
    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(dismissDeletion).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(dismissDeletion).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("the deletion of many ads", () => {
  const states: [DeletionState, string][] = [
    [{ phase: "running", total: 12, deleted: 3, stopping: false }, "3 of 12 deleted"],
    [{ phase: "finished", total: 12, deleted: [], failed: null, stopped: false, error: null }, "0 of 12 deleted"],
    [{ phase: "listed", ads: [], changed: true }, "nothing was deleted"],
  ];

  it.each(states)("is told on other screens, with the way to it", (state, text) => {
    show(state);
    expect(screen.getByRole("status")).toHaveTextContent(text);
    expect(screen.getByRole("link", { name: "Show" })).toHaveAttribute("href", "/ads");
  });

  it.each(states)("is not told twice where the ads are", (state) => {
    expect(show(state, true).container).toBeEmptyDOMElement();
  });

  it("says nothing about a list that only waits", () => {
    expect(show({ phase: "listed", ads: [], changed: false }).container).toBeEmptyDOMElement();
  });
});
