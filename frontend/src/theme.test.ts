import { beforeEach, describe, expect, it, vi } from "vitest";

import { STORAGE_KEY, applyTheme, currentTheme, otherTheme, storedTheme, toggleTheme } from "./theme";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});

describe("which theme to start in", () => {
  it("is dark when nothing has been chosen", () => {
    expect(storedTheme()).toBe("dark");
  });

  it("is whatever was chosen last", () => {
    localStorage.setItem(STORAGE_KEY, "light");
    expect(storedTheme()).toBe("light");
  });

  it("is dark when the stored value is not a theme", () => {
    localStorage.setItem(STORAGE_KEY, "neon");
    expect(storedTheme()).toBe("dark");
  });

  it("is dark when the browser refuses to hand over storage", () => {
    const getItem = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("access denied");
      });

    expect(storedTheme()).toBe("dark");

    getItem.mockRestore();
  });
});

describe("applying a theme", () => {
  it("marks the document so the stylesheet can follow", () => {
    applyTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");

    applyTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("remembers the choice for the next start", () => {
    applyTheme("light");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("light");
  });

  it("still applies the theme when storage cannot be written", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });

    expect(() => applyTheme("light")).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe("light");

    setItem.mockRestore();
  });

  it("reads back what is on the document", () => {
    applyTheme("light");
    expect(currentTheme()).toBe("light");
  });

  it("reports dark when the document carries no theme yet", () => {
    expect(currentTheme()).toBe("dark");
  });
});

describe("toggling", () => {
  it("goes from dark to light and back", () => {
    applyTheme("dark");

    expect(toggleTheme()).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");

    expect(toggleTheme()).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("survives a restart, because the choice was written down", () => {
    applyTheme("dark");
    toggleTheme();

    expect(storedTheme()).toBe("light");
  });

  it("names the theme it would switch to", () => {
    expect(otherTheme("dark")).toBe("light");
    expect(otherTheme("light")).toBe("dark");
  });
});
