import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { useOnReturn } from "./hooks";

it("counts one return to the window once, though the browser reports it twice", () => {
  const onReturn = vi.fn();
  renderHook(() => useOnReturn(onReturn));
  for (let times = 1; times <= 2; times += 1) {
    window.dispatchEvent(new Event("blur"));
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    expect(onReturn).toHaveBeenCalledTimes(times);
  }
});
