import { beforeEach, describe, expect, it, vi } from "vitest";

import { STORAGE_KEY, forgetOnboarding, markOnboardingDone, onboardingDone } from "./onboarding";

beforeEach(() => {
  localStorage.clear();
});

describe("whether the walkthrough has run", () => {
  it("has not, on a fresh install", () => {
    expect(onboardingDone()).toBe(false);
  });

  it("has, once it was finished", () => {
    markOnboardingDone();
    expect(onboardingDone()).toBe(true);
  });

  it("has not again, after it was reset from the guide", () => {
    markOnboardingDone();
    forgetOnboarding();
    expect(onboardingDone()).toBe(false);
  });

  it("ignores a value that is not the one it writes", () => {
    localStorage.setItem(STORAGE_KEY, "maybe");
    expect(onboardingDone()).toBe(false);
  });

  /**
   * A browser that refuses storage would show the walkthrough on every single
   * start, which is worse than never showing it.
   */
  it("counts as done when storage cannot be read", () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("access denied");
    });

    expect(onboardingDone()).toBe(true);

    getItem.mockRestore();
  });

  it("does not throw when storage cannot be written", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });

    expect(() => markOnboardingDone()).not.toThrow();

    setItem.mockRestore();
  });

  it("does not throw when storage cannot be cleared", () => {
    const removeItem = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("nope");
    });

    expect(() => forgetOnboarding()).not.toThrow();

    removeItem.mockRestore();
  });
});
