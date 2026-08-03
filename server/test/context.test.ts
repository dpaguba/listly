import "./no-network.js";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createBrowser, type ListlyBrowser } from "../src/browser/context.js";

vi.setConfig({ testTimeout: 30_000 });

let dir: string;
let browser: ListlyBrowser;
const start = () => createBrowser({ profilesDir: dir, headless: true });
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "listly-profile-"));
  browser = start();
});
afterEach(async () => {
  await browser.close();
  await rm(dir, { recursive: true, maxRetries: 5 });
});

it("opens a tab in the profile of the platform, and closes everything", async () => {
  const page = await browser.openPage("vinted");
  expect(await readdir(dir)).toEqual(["vinted-profile"]);
  expect(await page.evaluate(() => navigator.userAgent)).toContain("Chrome/");
  await browser.close();
  expect(page.isClosed()).toBe(true);
});

it("reaches no host in the tests, however Vitest was started", async () => {
  const page = await browser.openPage("vinted");
  await expect(page.goto("http://localhost:4999/")).rejects.toThrow("ERR_NAME_NOT_RESOLVED");
});

it("asks to close the window when the profile is in use, and works again after that", async () => {
  const other = start();
  await other.openPage("kleinanzeigen");
  await expect(browser.openPage("kleinanzeigen")).rejects.toThrow("Close the Listly Chrome window and try again");
  await other.close();
  await expect(browser.openPage("kleinanzeigen")).resolves.toBeTruthy();
});

it("tells when the person closed the window", async () => {
  const page = await browser.openPage("vinted");
  const closed = vi.fn();
  browser.whenClosed("vinted", closed);
  await page.context().close();
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
});

it("also closes a window that is still opening", async () => {
  const opening = browser.openPage("vinted").then((page) => page.isClosed(), () => true);
  await browser.close();
  expect(await opening).toBe(true);
});
