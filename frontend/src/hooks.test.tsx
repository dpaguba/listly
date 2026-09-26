import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useOnReturn } from "./hooks";

afterEach(() => vi.restoreAllMocks());

it("counts one return to the window once, though the browser reports it twice", () => {
  const onReturn = vi.fn();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  renderHook(() => useOnReturn(onReturn));
  for (let times = 1; times <= 2; times += 1) {
    window.dispatchEvent(new Event("blur"));
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    expect(onReturn).toHaveBeenCalledTimes(times);
  }
});

it("counts the return after the page only became visible beside another window", () => {
  const onReturn = vi.fn();
  const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
  renderHook(() => useOnReturn(onReturn));
  window.dispatchEvent(new Event("blur"));
  document.dispatchEvent(new Event("visibilitychange"));
  expect(onReturn).toHaveBeenCalledTimes(1);
  // Something is changed in the other window, and then the person clicks into this one.
  hasFocus.mockReturnValue(true);
  window.dispatchEvent(new Event("focus"));
  expect(onReturn).toHaveBeenCalledTimes(2);
});
