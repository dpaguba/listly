import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Browser, Page } from "playwright";
import type { ListingDraft } from "../src/browser/form.js";
import { pace } from "../src/browser/page-actions.js";
import { kleinanzeigen } from "../src/browser/kleinanzeigen.js";
import { PageForm } from "../src/browser/page-form.js";
import { launchChrome, makeDraft, openTab } from "./browser.js";

const HOME = "https://www.kleinanzeigen.de";
const START = "/p-anzeige-aufgeben.html";
const FORM = "/p-anzeige-aufgeben-schritt2.html";
const FILES = {
  [START]: "ka-category.html",
  [FORM]: "ka-form.html",
  "/p-anzeige-aufgeben-bestaetigung.html": "ka-confirmation.html",
};

vi.setConfig({ testTimeout: 30_000 });

let browser: Browser;
let page: Page;
let form: PageForm;
const report = vi.fn();
beforeAll(async () => {
  pace.scale = 0;
  browser = await launchChrome();
});
afterAll(() => browser.close());
beforeEach(async () => {
  report.mockClear();
  page = await openTab(browser, FILES);
  form = new PageForm(page, kleinanzeigen);
});
afterEach(() => page.context().close());

/** Lets the site open the form at once, in one of the variants of the fixture. */
const skipCategory = (variant: string) =>
  page.route(`${HOME}${START}`, (route) =>
    route.fulfill({ contentType: "text/html", body: `<script>location.replace("${FORM}?${variant}")</script>` }),
  );

const fill = (changes?: Partial<ListingDraft>) => form.fill(makeDraft(changes), report);
const value = (selector: string) => page.locator(selector).inputValue();
const attribute = (name: string) => value(`input[type=hidden][name="attributeMap[schuhe_herren.${name}]"]`);
const clicks = () => page.evaluate(() => (window as unknown as { clicks: number }).clicks);

describe("filling in the form", () => {
  it("picks the category and fills in every field", async () => {
    const filled = await fill();
    expect(filled).toEqual({ notes: [], missing: [], category: null });
    expect(new URL(page.url()).pathname).toBe(FORM);
    expect(await value("#ad-title")).toBe("Nike Air Jordan 1");
    expect(await value("#ad-description")).toBe("Ungetragen, mit Karton.\n\nVersand möglich.");
    expect(await value("#ad-price-amount")).toBe("112");
    expect(await value("#ad-zip-code")).toBe("10115");
    expect(await page.locator("#ad-price-type").innerText()).toBe("Festpreis");
    expect(await page.locator("#ad-buy-now-condensed").isChecked()).toBe(false);
    expect(await page.locator("#ad-shipping-enabled-yes").isChecked()).toBe(true);
    expect(await page.locator('img[alt="Bild zur Anzeige"]').count()).toBe(2);
    expect(await attribute("brand")).toBe("nike");
    expect(await attribute("size")).toBe("39");
    expect(await attribute("color")).toBe("rot");
    expect(await attribute("condition")).toBe("new");
    expect(await clicks()).toBe(0);
    expect(form.sent()).toBeNull();
  });

  it("offers no shipping when the description says pickup only", async () => {
    await fill({ description: "Zwei Gasflaschen.\n\nNur Abholung.\nPrivatverkauf." });
    expect(await page.locator("#ad-shipping-enabled-no").isChecked()).toBe(true);
    expect(await page.locator("#ad-shipping-enabled-yes").isChecked()).toBe(false);
  });

  it("keeps shipping when pickup is only mentioned", async () => {
    await fill({ description: "Tisch. Abholung bevorzugt.\n\nVersand möglich, nicht nur Abholung." });
    expect(await page.locator("#ad-shipping-enabled-yes").isChecked()).toBe(true);
  });

  it.each([
    "Guter Zustand. Nur Abholung in Berlin.",
    "Nur an Selbstabholer. Kein Versand.",
    "Guter Zustand, nur Abholung.",
    "Abholung in Berlin. Kein Versand.",
    "Nur Abholung, da Versand zu teuer.",
    "Nur Abholung, kein Versand möglich.",
    "Nur Abholung, Versand leider nicht möglich.",
    "Kein Versand, da zu sperrig.",
    "Kein Versand da zu sperrig.",
    "Versand nicht möglich.",
    "Versand ist leider nicht möglich.",
    "Abholung in Berlin, kein Versand.",
    "Bitte nur Abholung.",
  ])("offers no shipping for: %s", async (description) => {
    await fill({ description });
    expect(await page.locator("#ad-shipping-enabled-no").isChecked()).toBe(true);
  });

  it.each([
    "Abholung oder Versand.",
    "Nur Abholung oder Versand gegen Aufpreis.",
    "Nur Abholung in Berlin, Versand auch möglich.",
    "Versand möglich.",
    "Kein Versand ins Ausland.",
    "Versand ins Ausland nicht möglich.",
    "Internationaler Versand nicht möglich.",
    "Versand möglich, kein Versand ins Ausland.",
    "Nur Barzahlung bei Abholung.",
  ])("keeps shipping for: %s", async (description) => {
    await fill({ description });
    expect(await page.locator("#ad-shipping-enabled-yes").isChecked()).toBe(true);
  });

  it("sets the price type and Direkt kaufen to what was asked for", async () => {
    await fill({ priceType: "vb", directBuy: true });
    expect(await page.locator("#ad-price-type").innerText()).toBe("VB");
    expect(await page.locator("#ad-buy-now-condensed").isChecked()).toBe(true);
  });

  it.each([true, false])("sets Direkt kaufen to %s in the older form with two buttons", async (directBuy) => {
    await skipCategory("radiobuynow");
    await fill({ directBuy });
    expect(await page.locator(`#ad-buy-now-${directBuy}`).isChecked()).toBe(true);
  });

  it("needs no amount for something given away", async () => {
    await fill({ priceType: "zu_verschenken", priceCents: null });
    expect(await page.locator("#ad-price-type").innerText()).toBe("Zu verschenken");
  });

  it("types a long description completely", async () => {
    const description = "Sehr schöne Schuhe. ".repeat(40).trim();
    await fill({ description });
    expect(await value("#ad-description")).toBe(description);
  });

  it("keeps an emoji whole where a long description is cut for typing", async () => {
    const description = `${"x".repeat(99)}👟${"y".repeat(39)}`;
    await fill({ description });
    expect(await value("#ad-description")).toBe(description);
  });

  it("sets the photos again when the page was not ready for them", async () => {
    await skipCategory("late");
    await fill();
    expect(await page.locator('img[alt="Bild zur Anzeige"]').count()).toBe(2);
  });

  it.each<[string, Partial<ListingDraft>, string, string]>([
    ["a brand written differently", { brand: "levis" }, "brand", "levi's"],
    ["the first of several colours", { color: "Schwarz/Weiß" }, "color", "schwarz"],
    ["the colour inside a shade", { color: "dunkelblau" }, "color", "blau"],
    ["the colour of an Apple device", { color: "Space Gray" }, "color", "grau"],
    ["a size below the list", { size: "EU 37,5" }, "size", "< 38"],
    ["a size above the list", { size: "52" }, "size", "> 50"],
    ["a half size", { size: "39,5" }, "size", "39.5"],
    ["a condition the site calls differently", { condition: "neuwertig" }, "condition", "like_new"],
  ])("finds %s", async (_name, changes, name, expected) => {
    expect((await fill(changes)).notes).toEqual([]);
    expect(await attribute(name)).toBe(expected);
  });

  it("goes on without an optional value that is not on the list, and says so", async () => {
    const { notes, missing } = await fill({ color: "Lila" });
    expect(notes).toEqual([expect.stringMatching(/Farbe.*Lila/)]);
    expect(missing).toEqual([]);
  });

  it("chooses Sonstige when the brand is required and unknown", async () => {
    expect(await fill({ brand: null })).toMatchObject({ notes: [], missing: [] });
    expect(await attribute("brand")).toBe("sonstige");
  });

  it.each(["XS", "34"])("finds the size %s where letter and number are listed together", async (size) => {
    await skipCategory("lettersize");
    expect((await fill({ size })).missing).toEqual([]);
    expect(await attribute("size")).toBe("xs (34)");
  });

  it.each(["Größe M", "Gr. M", "Größe 38", "Gr. EU 38"])("finds the size written as %s", async (size) => {
    await skipCategory("lettersize");
    expect((await fill({ size })).missing).toEqual([]);
    expect(await attribute("size")).toBe("m (38)");
  });

  it("chooses only the exact material", async () => {
    await skipCategory("material");
    expect((await fill({ material: "Kunstleder" })).notes).toEqual([expect.stringMatching(/Material.*Kunstleder/)]);
    expect(await attribute("material")).toBe("");
    await fill({ material: "leder" });
    expect(await attribute("material")).toBe("leder");
  });

  it.each([
    ["90", "gut (85 – 94%)"],
    ["95", "sehr gut (95 – 99%)"],
    ["82", "in ordnung (80 – 84%)"],
    ["100", "neu (100%)"],
    ["79", "schwach (< 80%)"],
  ])("fills in what the ad says about an iPhone with a battery at %s%", async (percent, battery) => {
    await skipCategory("phone");
    const { notes, missing } = await fill({
      title: "Apple iPhone 12 128GB Rot mit OVP",
      description: `Funktioniert. Batterie hat ${percent}% maximale Kapazität. Das Foto mit 97% ist älter.`,
    });
    const phone = (name: string) => value(`input[type=hidden][name="attributeMap[${name}]"]`);
    expect(await phone("model")).toBe("iphone 12");
    expect(await phone("storage")).toBe("128 gb");
    expect(await phone("operating_system")).toBe("ios");
    expect(await phone("battery_condition")).toBe(battery);
    expect(await phone("ram")).toBe("");
    expect({ notes, missing }).toEqual({ notes: [], missing: [] });
  });

  it.each([
    ["Akkukapazität 87%", "gut (85 – 94%)"],
    ["Batteriezustand: 87 %", "gut (85 – 94%)"],
    ["Akku: 87%", "gut (85 – 94%)"],
    ["Akku 87 %\nPrivatverkauf", "gut (85 – 94%)"],
    ["Der Akku hat noch ca. 87% Kapazität.", "gut (85 – 94%)"],
    ["Die maximale Kapazität der Batterie liegt bei 87%.", "gut (85 – 94%)"],
    ["Der Akku hält noch gut. Gerät funktioniert zu 100 %.", ""],
    ["Akku lädt schnell, in 30 Minuten auf 50%", ""],
    ["Akku ist 100% geladen.", ""],
    ["Akku 100% funktionsfähig.", ""],
  ])("reads the battery from: %s", async (description, battery) => {
    await skipCategory("phone");
    await fill({ title: "Apple iPhone 12 128GB", description });
    expect(await value('input[type=hidden][name="attributeMap[battery_condition]"]')).toBe(battery);
  });

  it("names the required fields that are still empty", async () => {
    const { missing } = await fill({ size: "XL", condition: null });
    expect(missing).toEqual(["Größe", "Zustand"]);
  });

  it("chooses Sonstige for a brand that is not on the list, and says so", async () => {
    const { notes, missing } = await fill({ brand: "Hinterhof" });
    expect(await attribute("brand")).toBe("sonstige");
    expect(notes).toEqual([expect.stringMatching(/Marke.*Hinterhof.*Sonstige/)]);
    expect(missing).toEqual([]);
  });

  it.each(["brandlist", "branddialog"])("chooses Sonstige for an unknown brand in the form with %s", async (variant) => {
    await skipCategory(variant);
    const { notes, missing } = await fill({ brand: "Hinterhof" });
    expect(await attribute("brand")).toBe("sonstige");
    expect(notes).toEqual([expect.stringMatching(/Marke.*Hinterhof.*Sonstige/)]);
    expect(missing).toEqual([]);
  });
});

describe("what is wrong in the form", () => {
  it.each<[string, Partial<ListingDraft>, RegExp]>([
    ["shorttitle", {}, /title/i],
    ["stuckbuynow", {}, /Direkt kaufen/],
    ["otherbuynow", {}, /Direkt kaufen/],
    ["paid", {}, /paid/],
  ])("stops at %s and names the field", async (variant, changes, reason) => {
    await skipCategory(variant);
    await expect(fill(changes)).rejects.toThrow(reason);
    expect(await clicks()).toBe(0);
  });

  it("goes on without Direkt kaufen where the site does not offer it, and says so", async () => {
    await skipCategory("nobuynow");
    const { notes } = await fill({ directBuy: true });
    expect(notes).toEqual([expect.stringContaining("Direkt kaufen is not offered")]);
  });

  it("accepts a form without Direkt kaufen when it is not wanted", async () => {
    await skipCategory("nobuynow");
    await expect(fill()).resolves.toBeTruthy();
  });

  it("stops when photos were there already", async () => {
    await page.addInitScript(() => {
      addEventListener("DOMContentLoaded", () => {
        document.querySelector("#images")?.insertAdjacentHTML("beforeend", '<img alt="Bild zur Anzeige">');
      });
    });
    await expect(fill()).rejects.toThrow(/photos/);
  });
});

describe("the category", () => {
  it.each([
    ["is not on the page", ["Mode & Beauty", "Herrenschuhe", "Turnschuhe"]],
    ["exists twice on its level", ["Mode & Beauty", "Doppelt"]],
    ["has further levels below it", ["Mode & Beauty", "Herrenschuhe"]],
  ])("is left to the person when it %s, and then goes on", async (_name, categoryPath) => {
    const filling = fill({ categoryPath });
    await vi.waitFor(() => expect(report).toHaveBeenCalledWith(expect.stringContaining(categoryPath.join(" > ")), true), 5_000);
    await page.getByRole("link", { name: "Herrenschuhe" }).click();
    await page.getByRole("link", { name: "Sandalen" }).click();
    await page.getByRole("button", { name: "Weiter" }).click();
    // The person has decided, so what the form shows is right.
    expect((await filling).category).toBeNull();
    expect(await value("#ad-title")).toBe("Nike Air Jordan 1");
  });

  it("ends the wait when the tab is closed, and nothing was sent", async () => {
    const filling = fill({ categoryPath: ["Gibt es nicht"] });
    filling.catch(() => {});
    await vi.waitFor(() => expect(report).toHaveBeenCalledWith(expect.anything(), true), 5_000);
    await page.close();
    await expect(filling).rejects.toThrow();
    expect(form.sent()).toBeNull();
  });
});

describe("the category the form shows", () => {
  it("is right when Listly or the site itself chose the one of the product", async () => {
    expect((await fill()).category).toBeNull();
    await skipCategory("");
    expect((await fill()).category).toBeNull();
  });

  it.each([
    ["another last level", "art=Sandalen", /Herrenschuhe > Sandalen.*instead of.*Sneaker & Sportschuhe/],
    ["another category", "category=Mode %26 Beauty > Damenschuhe", /Damenschuhe/],
    ["no last level", "noart", /instead of/],
    ["nothing Listly can read", "nocategory", /cannot read the category/],
  ])("is reported when the site opened the form with %s", async (_name, variant, reason) => {
    await skipCategory(variant);
    expect((await fill()).category).toMatch(reason);
  });

  it("is found when the field of the last level has another name", async () => {
    await skipCategory("otherlabel");
    expect((await fill()).category).toBeNull();
    await skipCategory("otherlabel&art=Sandalen");
    expect((await fill()).category).toMatch(/instead of/);
  });

  it("is reported when it is less exact than that of the form", async () => {
    await skipCategory("");
    expect((await fill({ categoryPath: ["Mode & Beauty", "Herrenschuhe"] })).category).toMatch(/instead of/);
  });
});

it("never repeats a postal code in an error", async () => {
  await skipCategory("shortzip");
  const error = await fill().catch((e: Error) => e);
  expect((error as Error).message).toMatch(/postal code/);
  expect((error as Error).message).not.toMatch(/10115|99999/);
});

it("asks to sign in when Kleinanzeigen shows its login page", async () => {
  await page.route(`${HOME}${START}`, (route) =>
    // The browser follows a real redirect without asking the test.
    route.fulfill({ contentType: "text/html", body: "<script>location.href = '/m-einloggen.html'</script>" }),
  );
  await page.route("**/m-einloggen.html", (route) => route.fulfill({ contentType: "text/html", body: "Anmelden" }));
  await expect(fill()).rejects.toThrow("Sign in to Kleinanzeigen in Settings first");
});

describe("submitting", () => {
  it("clicks once and finds the new ad", async () => {
    await fill();
    await form.ready();
    expect(await clicks()).toBe(0);
    await form.submit();
    expect(await form.outcome({ byPerson: false })).toEqual({ kind: "published", url: `${HOME}/s-anzeige/3100000042` });
  });

  it("returns the errors of the form", async () => {
    await fill({ condition: null });
    await form.submit();
    expect(await form.outcome({ byPerson: false })).toEqual({ kind: "rejected", errors: ["Bitte gib einen Wert ein."] });
    expect(form.sent()).toBeNull();
  });

  it("follows the person through an error to the new ad", async () => {
    await fill({ condition: null });
    const outcome = form.outcome({ byPerson: true });
    const send = page.getByRole("button", { name: "Anzeige aufgeben" });
    await send.click();
    await page.getByRole("button", { name: "Zustand auswählen" }).click();
    await page.getByText("Gut", { exact: true }).click();
    await page.getByRole("button", { name: "Bestätigen" }).click();
    await send.click();
    expect(await outcome).toMatchObject({ kind: "published" });
  });

  it("notices a form the person sent before Listly was done", async () => {
    await fill();
    await page.getByRole("button", { name: "Anzeige aufgeben" }).click();
    await page.waitForURL("**/p-anzeige-aufgeben-bestaetigung.html*");
    expect(form.sent()).toEqual({ kind: "published", url: `${HOME}/s-anzeige/3100000042` });
  });

  it("is in doubt when the form was sent and the tab closed before an answer", async () => {
    await fill();
    await page.route("**/_actions/postListingWeb.submitListing/", () => {});
    await form.submit();
    await vi.waitFor(() => expect(form.sent()).toEqual({ kind: "unknown" }));
    await page.close();
    expect(await form.outcome({ byPerson: false })).toEqual({ kind: "unknown" });
  });

  const ERROR = "Etwas ist schiefgelaufen";
  const SEND = "**/_actions/postListingWeb.submitListing/";
  /** The site answers the submission like this and then shows an error instead of the new ad. */
  const answerWith = async (answer: number | "reset") => {
    await page.route(SEND, (route) =>
      answer === "reset" ? route.abort("connectionreset") : route.fulfill({ status: answer, body: "" }),
    );
    await page.evaluate((text) => {
      const button = document.querySelector<HTMLButtonElement>("#send")!;
      button.onclick = async () => {
        document.querySelector(".text-critical")?.remove();
        await fetch("/_actions/postListingWeb.submitListing/", { method: "POST" }).catch(() => {});
        button.insertAdjacentHTML("afterend", `<div class="text-critical">${text}</div>`);
      };
    }, ERROR);
  };

  it.each([504, 500, 200, 302, 408, 409, 429, "reset"] as const)(
    "is in doubt when the answer to the submission was %s, whatever error the page shows",
    async (answer) => {
      await fill();
      await answerWith(answer);
      await form.submit();
      expect(await form.outcome({ byPerson: false })).toEqual({ kind: "unknown" });
      expect(form.sent()).toEqual({ kind: "unknown" });
    },
  );

  it("was not accepted when the submission was refused as invalid", async () => {
    await fill();
    await answerWith(400);
    await form.submit();
    expect(await form.outcome({ byPerson: false })).toEqual({ kind: "rejected", errors: [ERROR] });
    expect(form.sent()).toBeNull();
  });

  it("is in doubt again when a second submission after a refused one gets no clear answer", async () => {
    await fill();
    await answerWith(400);
    await form.submit();
    expect(await form.outcome({ byPerson: false })).toMatchObject({ kind: "rejected" });
    await page.unroute(SEND);
    await answerWith(504);
    await form.submit();
    expect(await form.outcome({ byPerson: false })).toEqual({ kind: "unknown" });
    expect(form.sent()).toEqual({ kind: "unknown" });
  });

  it("stays in doubt when a refused submission follows an unclear one", async () => {
    await fill();
    await answerWith(504);
    await form.submit();
    expect(await form.outcome({ byPerson: false })).toEqual({ kind: "unknown" });
    await page.unroute(SEND);
    await answerWith(400);
    await form.submit();
    expect(await form.outcome({ byPerson: false })).toEqual({ kind: "unknown" });
  });

  it("is not ready while something covers the button", async () => {
    await fill();
    await page.evaluate(() => {
      document.body.insertAdjacentHTML("beforeend", '<div style="position:fixed;inset:0;z-index:9">Hinweis</div>');
    });
    page.setDefaultTimeout(500);
    await expect(form.ready()).rejects.toThrow();
    expect(await clicks()).toBe(0);
  });
});
