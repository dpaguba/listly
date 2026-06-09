import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Browser, Page } from "playwright";
import { kleinanzeigen } from "../src/browser/kleinanzeigen.js";
import { type Submission, waitForOutcome } from "../src/browser/outcome.js";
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

  it("waits for the rest of the page when the title arrives before the number of the ad", async () => {
    // A script that is still loading holds back what comes after it, as a slow answer does.
    await page.route("**/spaet.html", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<title>Deine Anzeige geht bald online</title><script src="/slow.js"></script><script>window.d = { adId: 3100000077 };</script>`,
      }),
    );
    let answer!: () => void;
    const slow = new Promise<void>((resolve) => (answer = resolve));
    await page.route("**/slow.js", async (route) => {
      await slow;
      await route.fulfill({ contentType: "text/javascript", body: "" }).catch(() => {});
    });
    const outcome = waitForOutcome(page, kleinanzeigen);
    await page.goto(`${HOME}/spaet.html`, { waitUntil: "commit" });
    expect(await soon(outcome)).toBe("waiting");
    answer();
    expect(await outcome).toEqual({ kind: "published", url: `${HOME}/s-anzeige/3100000077` });
  });

  it("still knows that the ad is online when the tab is closed before its number was there", async () => {
    await page.route("**/spaet.html", (route) =>
      route.fulfill({ contentType: "text/html", body: `<title>Deine Anzeige geht bald online</title><script src="/slow.js"></script>` }),
    );
    await page.route("**/slow.js", () => {});
    const outcome = waitForOutcome(page, kleinanzeigen);
    await page.goto(`${HOME}/spaet.html`, { waitUntil: "commit" });
    expect(await soon(outcome)).toBe("waiting");
    await page.close();
    expect(await outcome).toEqual({ kind: "published", url: null });
  });

  it("knows that the ad is online when the page never names its number", async () => {
    await page.route("**/ohne.html", (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>Deine Anzeige geht bald online</title>" }),
    );
    const outcome = waitForOutcome(page, kleinanzeigen);
    await page.goto(`${HOME}/ohne.html`);
    expect(await outcome).toEqual({ kind: "published", url: null });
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

  it("does not call a form rejected that may have arrived", async () => {
    await showError("Etwas ist schiefgelaufen");
    expect(await waitForOutcome(page, kleinanzeigen, { submission: () => "unsure" })).toEqual({ kind: "unknown" });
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
    let submission: Submission = "sending";
    const outcome = waitForOutcome(page, kleinanzeigen, { submission: () => submission });
    expect(await soon(outcome)).toBe("waiting");
    submission = "none";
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
