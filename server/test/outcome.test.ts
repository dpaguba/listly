import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Browser, Page } from "playwright";
import { kleinanzeigen } from "../src/browser/kleinanzeigen.js";
import { waitForOutcome } from "../src/browser/outcome.js";
import { launchChrome, openTab } from "./browser.js";

const HOME = "https://www.kleinanzeigen.de";
const FILES = {
  "/p-anzeige-aufgeben-schritt2.html": "ka-form.html",
  "/p-anzeige-aufgeben-bestaetigung.html": "ka-confirmation.html",
  "/neu.html": "ka-confirmation.html",
};

vi.setConfig({ testTimeout: 30_000 });

let browser: Browser;
let page: Page;
beforeAll(async () => void (browser = await launchChrome()));
afterAll(() => browser.close());
beforeEach(async () => {
  page = await openTab(browser, FILES);
  await page.goto(`${HOME}/p-anzeige-aufgeben-schritt2.html`);
});
afterEach(() => page.context().close());

const showError = (text: string) =>
  page.evaluate((message) => {
    document.querySelector("form")!.insertAdjacentHTML("beforeend", `<div class="text-critical">${message}</div>`);
  }, text);

/** Resolves to "waiting" when there is no outcome within a moment. */
const soon = <T>(outcome: Promise<T>) =>
  Promise.race([outcome, new Promise<"waiting">((resolve) => setTimeout(() => resolve("waiting"), 800))]);

describe("waitForOutcome", () => {
  it("knows the ad from the address of the confirmation page", async () => {
    const outcome = waitForOutcome(page, kleinanzeigen);
    await page.goto(`${HOME}/p-anzeige-aufgeben-bestaetigung.html?adId=3100000001&uuid=0`);
    expect(await outcome).toEqual({ kind: "published", url: `${HOME}/s-anzeige/3100000001` });
  });

  it("finds the number of the ad in the page when the address has none", async () => {
    const outcome = waitForOutcome(page, kleinanzeigen);
    await page.goto(`${HOME}/p-anzeige-aufgeben-bestaetigung.html`);
    expect(await outcome).toEqual({ kind: "published", url: `${HOME}/s-anzeige/3100000042` });
  });

  it("knows the confirmation page by its title under another address", async () => {
    const outcome = waitForOutcome(page, kleinanzeigen);
    await page.goto(`${HOME}/neu.html`);
    expect(await outcome).toMatchObject({ kind: "published" });
  });

  it("returns every visible error once", async () => {
    await showError("Bitte gib einen Wert ein.");
    await showError("Bitte gib einen Wert ein.");
    await showError("Bitte gib eine PLZ ein.");
    await showError("");
    expect(await waitForOutcome(page, kleinanzeigen)).toEqual({
      kind: "rejected",
      errors: ["Bitte gib einen Wert ein.", "Bitte gib eine PLZ ein."],
    });
  });

  it("keeps waiting on a form without errors, and on any other page", async () => {
    const outcome = waitForOutcome(page, kleinanzeigen);
    expect(await soon(outcome)).toBe("waiting");
    await page.goto("about:blank");
    expect(await soon(outcome)).toBe("waiting");
    await page.close();
    expect(await outcome).toEqual({ kind: "unknown" });
  });

  it("ignores errors while the form is still being sent, and while the person is at it", async () => {
    await showError("Bitte gib einen Wert ein.");
    let sending = true;
    const outcome = waitForOutcome(page, kleinanzeigen, { sending: () => sending });
    expect(await soon(outcome)).toBe("waiting");
    sending = false;
    expect(await outcome).toMatchObject({ kind: "rejected" });

    const byPerson = waitForOutcome(page, kleinanzeigen, { byPerson: true });
    expect(await soon(byPerson)).toBe("waiting");
    await page.close();
    expect(await byPerson).toEqual({ kind: "unknown" });
  });

  it("does not know the outcome of a tab that is already closed", async () => {
    await page.close();
    expect(await waitForOutcome(page, kleinanzeigen)).toEqual({ kind: "unknown" });
  });
});
