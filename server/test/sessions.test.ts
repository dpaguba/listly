import { beforeEach, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import type { ListlyBrowser } from "../src/browser/context.js";
import { createSessions, type Sessions } from "../src/browser/sessions.js";
import { OneAtATime } from "../src/one-at-a-time.js";

const goto = vi.fn(async (_url: string) => {});
const refresh = vi.fn(async () => 7);
let windowClosed: () => void;
let browser: { [K in keyof ListlyBrowser]: ReturnType<typeof vi.fn<ListlyBrowser[K]>> };
let work: OneAtATime;
let sessions: Sessions;

beforeEach(() => {
  vi.clearAllMocks();
  windowClosed = () => {};
  browser = {
    openPage: vi.fn(async () => ({ goto }) as unknown as Page),
    openForm: vi.fn(),
    whenClosed: vi.fn((_platform, listener) => void (windowClosed = listener)),
    close: vi.fn(async () => windowClosed()),
  };
  work = new OneAtATime();
  sessions = createSessions({ browser, work, refresh, categoriesDir: "/categories" });
});

it("opens the sign-in page and keeps everything else away until it is done", async () => {
  await sessions.openSignIn("kleinanzeigen");
  expect(goto).toHaveBeenCalledWith("https://www.kleinanzeigen.de/m-einloggen.html", expect.anything());
  expect(work.isBusy()).toBe(true);
  await expect(sessions.openSignIn("vinted")).rejects.toThrow(/signing in/);
  await expect(sessions.refreshCategories("vinted")).rejects.toThrow(/signing in/);

  await sessions.finishSignIn("kleinanzeigen");
  expect(browser.close).toHaveBeenCalled();
  expect(work.isBusy()).toBe(false);
});

it("is refused while something is being published", async () => {
  work.begin("publishing a product");
  await expect(sessions.openSignIn("vinted")).rejects.toThrow(/publishing/);
  await expect(sessions.finishSignIn("vinted")).rejects.toThrow();
  expect(browser.openPage).not.toHaveBeenCalled();
  expect(browser.close).not.toHaveBeenCalled();
});

it("counts closing the window as done", async () => {
  await sessions.openSignIn("vinted");
  windowClosed();
  expect(work.isBusy()).toBe(false);
  await expect(sessions.finishSignIn("vinted")).rejects.toThrow(/Open the sign-in page first/);
  await sessions.openSignIn("vinted");
  expect(work.isBusy()).toBe(true);
});

it("is free again when the browser does not open", async () => {
  browser.openPage.mockRejectedValueOnce(new Error("Close the Listly Chrome window and try again"));
  await expect(sessions.openSignIn("vinted")).rejects.toThrow("Close the Listly Chrome window");
  expect(work.isBusy()).toBe(false);
});

it("leaves the window open when the sign-in page loads slowly", async () => {
  goto.mockRejectedValueOnce(new Error("Timeout"));
  await sessions.openSignIn("vinted");
  expect(work.isBusy()).toBe(true);
});

it("reads the categories and closes the browser, also after an error", async () => {
  expect(await sessions.refreshCategories("vinted")).toBe(7);
  refresh.mockRejectedValueOnce(new Error("Boom"));
  await expect(sessions.refreshCategories("vinted")).rejects.toThrow("Boom");
  expect(browser.close).toHaveBeenCalledTimes(2);
  expect(work.isBusy()).toBe(false);
});
