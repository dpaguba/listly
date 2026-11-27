import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAll, idsOf, NotDeletedError, type OpenAccount } from "../src/browser/delete-all.js";
import { openAccountOn } from "../src/browser/kleinanzeigen-account.js";
import { pace } from "../src/browser/page-actions.js";
import { launchChrome } from "./browser.js";

vi.setConfig({ testTimeout: 30_000 });

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "browser");
const read = (name: string) => readFile(path.join(FIXTURES, name), "utf8");
interface SiteAd {
  id: number;
  title: string;
  state: string;
}

let browser: Browser;
let html: string;
let page: Page;
let account: OpenAccount;
/** The site: its ads, how it answers, and every deletion it got. */
let ads: SiteAd[];
let answer: (sent: Record<string, unknown>, pageNum: number) => unknown;
let onRemoval: (adId: number) => number;
let removals: string[];
let signedIn: boolean;

beforeAll(async () => {
  pace.scale = 0;
  browser = await launchChrome();
});
afterAll(() => browser.close());

beforeEach(async () => {
  html = await read("ka-account.html");
  ads = [
    { id: 1001, title: "Lampe &quot;Tisch&quot;", state: "active" },
    { id: 1002, title: "Stuhl", state: "paused" },
    { id: 1003, title: "Regal", state: "pending" },
  ];
  answer = (sent) => sent;
  onRemoval = (adId) => {
    ads = ads.filter(({ id }) => id !== adId);
    return 200;
  };
  removals = [];
  signedIn = true;

  const context = await browser.newContext();
  context.setDefaultTimeout(3_000);
  await context.route("**/*", async (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    const showHtml = (body: string) => route.fulfill({ contentType: "text/html; charset=utf-8", body });
    if (pathname === "/m-einloggen.html") return showHtml("<title>Einloggen</title>");
    if (pathname === "/m-meine-anzeigen.html") {
      return signedIn ? showHtml(html) : showHtml("<script>location.href = '/m-einloggen.html'</script>");
    }
    if (pathname === "/m-meine-anzeigen-verwalten.json") {
      const pageNum = Number(searchParams.get("pageNum"));
      const shown = ads.slice((pageNum - 1) * 25, pageNum * 25);
      const sent = { error: [], ads: shown, paging: { pageNum, pageSize: 25, numFound: ads.length }, adStateCounts: { TOTAL: ads.length } };
      return route.fulfill({ json: answer(sent, pageNum) });
    }
    if (pathname === "/m-anzeigen-loeschen.json") {
      const adId = searchParams.get("ids")!;
      removals.push(adId);
      return route.fulfill({ status: onRemoval(Number(adId)), json: { success: [adId], error: [] } });
    }
    return route.abort();
  });
  page = await context.newPage();
  account = openAccountOn(page);
});
afterEach(() => page.context().close());

const change = (from: string, to: string) => {
  expect(html).toContain(from);
  html = html.replace(from, to);
};
const counts = (TOTAL: number) => ({ adStateCounts: { TOTAL } });
const manyAds = (count: number) => Array.from({ length: count }, (_, i) => ({ id: 2000 + i, title: `Ad ${i}`, state: "active" }));

describe("reading the list", () => {
  it("reads every ad with its state and clicks nothing", async () => {
    expect(await account.list()).toEqual([
      { adId: "1001", title: 'Lampe "Tisch"', state: "online", deletable: true },
      { adId: "1002", title: "Stuhl", state: "reserved or paused", deletable: true },
      { adId: "1003", title: "Regal", state: "not online yet", deletable: true },
    ]);
    expect(removals).toEqual([]);
  });

  it("goes through all pages", async () => {
    ads = manyAds(60);
    expect((await account.list()).map(({ adId }) => adId)).toEqual(ads.map(({ id }) => String(id)));
  });

  it("shows a state it does not know as the site names it", async () => {
    ads[0]!.state = "expired";
    expect((await account.list())[0]!.state).toBe("expired");
  });

  it("knows that a sold ad cannot be deleted", async () => {
    ads[1]!.state = "sold";
    expect((await account.list()).map(({ state, deletable }) => [state, deletable])).toEqual([
      ["online", true],
      ["sold", false],
      ["not online yet", true],
    ]);
  });

  it("reads the empty account as the live page sent it", async () => {
    const live = JSON.parse(await read("ka-account-empty.json"));
    answer = () => live;
    expect(await account.list()).toEqual([]);
  });

  it.each<[string, (sent: any, pageNum: number) => unknown]>([
    ["an answer without the ads", () => ({ message: "error" })],
    ["an error next to an empty list", (sent) => ({ ...sent, ads: [], error: ["x"], paging: { ...sent.paging, numFound: 0 } })],
    ["an empty list without a count", (sent) => ({ ...sent, ads: [], paging: null })],
    ["no ads although it counts some", (sent) => ({ ...sent, ads: [] })],
    ["fewer ads than it counts", (sent) => ({ ...sent, ads: sent.ads.slice(1) })],
    ["fewer ads than there are in all states", (sent) => ({ ...sent, adStateCounts: { TOTAL: 4 } })],
    ["more ads than there are in all states", (sent) => ({ ...sent, adStateCounts: { TOTAL: 2 } })],
    ["an answer without the total of all states", ({ adStateCounts: _, ...sent }) => sent],
    ["an empty list although there are ads", (sent) => ({ ...sent, ads: [], paging: { ...sent.paging, numFound: 0 } })],
    ["the same page twice", (sent, pageNum) => ({ ...sent, ...counts(4), ads: ads.slice(0, 2), paging: { pageNum, pageSize: 2, numFound: 4 } })],
    ["another page than asked for", (sent) => ({ ...sent, paging: { ...sent.paging, pageNum: 7 } })],
    ["a count that changes between the pages", (sent, n) => ({ ...sent, ...counts(2 + n), paging: { pageNum: n, pageSize: 2, numFound: 2 + n } })],
  ])("refuses %s", async (_what, sent) => {
    answer = sent;
    await expect(account.list()).rejects.toThrow();
  });

  it("refuses a page that shows other ads than were sent", async () => {
    change("list.append(card);", "if (ad.id !== 1002) list.append(card);");
    await expect(account.list()).rejects.toThrow();
  });

  it("asks to sign in", async () => {
    signedIn = false;
    await expect(account.list()).rejects.toThrow("Sign in to Kleinanzeigen in Settings first");
  });

  it("notices that the tab was closed, and opens no other one", async () => {
    await account.list();
    expect(account.isOpen()).toBe(true);
    await page.close();
    expect(account.isOpen()).toBe(false);
    await expect(account.list()).rejects.toThrow("closed");
    expect(page.context().pages()).toEqual([]);
  });
});

describe("removing an ad", () => {
  it("deletes exactly this ad, also from a later page, and the next list is a new one", async () => {
    ads = manyAds(30);
    await account.list();
    await account.remove("2027");
    expect(removals).toEqual(["2027"]);
    const left = await account.list();
    expect(left).toHaveLength(29);
    expect(left.some(({ adId }) => adId === "2027")).toBe(false);
    expect(page.context().pages()).toHaveLength(1);
  });

  const refuses = async (reason: RegExp, adId = "1001") => {
    await account.list();
    const error: Error = await account.remove(adId).then(() => expect.fail("it was removed"), (failure) => failure);
    expect(error.message).toMatch(reason);
    expect(removals).toEqual([]);
    return error;
  };

  it.each([
    ["another title", "Anzeige löschen</h2>", "Warum löschst du die Anzeige?</h2>", /Warum/],
    ["another text", "Bist du sicher, dass du die Anzeige löschen möchtest?", "Hast du sie über Kleinanzeigen verkauft?", /verkauft/],
    ["a choice of reasons", "möchtest?</div>", 'möchtest?</div><input type="radio" aria-label="Verkauft" />', /fields/],
    ["one more button", "<span>Abbrechen</span></button>", "<span>Abbrechen</span></button><button>Reservieren</button>", /Reservieren/],
    ["another confirm button", "Ja, Anzeige löschen", "Weiter", /Weiter/],
    ["another id of the button", 'id="delete-celebration-sbmt"', 'id="other"', /button/],
    ["a second window", "</dialog>", "</dialog><dialog open>Neu</dialog>", /more than one/],
  ])("confirms nothing when the question has %s", async (_what, from, to, reason) => {
    if (from.startsWith('id="')) change('document.getElementById("delete-celebration-sbmt")', '(document.getElementById("other") ?? {})');
    change(from, to);
    await refuses(reason);
  });

  it("gives up when no question comes", async () => {
    change("place.replaceChildren(copy(\"question\"));", "return;");
    // Something was clicked, so nobody can be sure.
    expect(await refuses(/Timeout/)).not.toBeInstanceOf(NotDeletedError);
  });

  it("clicks nothing when the button is missing or a window is open already", async () => {
    change('ad.state === "sold"', "ad.id === 1003");
    expect(await refuses(/no delete button/, "1003")).toBeInstanceOf(NotDeletedError);
    change('<div id="delete-celebration">', "<dialog open>Neu bei uns</dialog><div id=\"delete-celebration\">");
    expect(await refuses(/window over the list/)).toBeInstanceOf(NotDeletedError);
  });

  it("does not go on with an ad that is not listed any more", async () => {
    expect(await refuses(/no longer in the list/, "9999")).toBeInstanceOf(NotDeletedError);
  });

  it("keeps the site from deleting another ad than the confirmed one", async () => {
    change("?ids=${adId}", "?ids=1002");
    await refuses(/Timeout/);
    expect(ads).toHaveLength(3);
  });

  it("keeps the site from deleting without the question", async () => {
    change("function ask(adId) {", 'function ask(adId) { fetch(`/m-anzeigen-loeschen.json?ids=${adId}`, { method: "POST" }); return;');
    await refuses(/Timeout/);
  });

  it("fails when the site refuses", async () => {
    onRemoval = () => 500;
    await account.list();
    await expect(account.remove("1001")).rejects.toThrow("500");
  });

  it("leaves it to the list whether the ad is gone", async () => {
    onRemoval = () => 200;
    await account.list();
    await account.remove("1001");
    expect(await account.list()).toHaveLength(3);
  });
});

describe("deleting everything on the page", () => {
  it("ends with the empty list after the last ad", async () => {
    ads = ads.slice(0, 1);
    const shown = await account.list();
    expect(await deleteAll(account, shown, idsOf(shown), 1)).toEqual({ deleted: shown, failed: null, changed: null, stopped: false });
    expect(removals).toEqual(["1001"]);
  });

  it("does not take a wrongly empty list for the proof that an ad is gone", async () => {
    const shown = await account.list();
    answer = (sent) => (removals.length === 0 ? sent : { ...sent, ...counts(0), ads: [], paging: { ...(sent.paging as object), numFound: 0 } });
    const { deleted, failed } = await deleteAll(account, shown, idsOf(shown), 3);
    expect(deleted).toEqual([]);
    expect(failed!.error).toMatch(/by hand/);
    expect(removals).toEqual(["1001"]);
  });

  it("does not delete an ad that is sold during the run, even if it has a delete button", async () => {
    change('if (ad.state === "sold") card.querySelector("footer").remove();\n            else card', "card");
    const shown = await account.list();
    const remove = onRemoval;
    onRemoval = (adId) => {
      ads[1]!.state = "sold";
      return remove(adId);
    };
    const { deleted, failed } = await deleteAll(account, shown, idsOf(shown), 3);
    expect(deleted).toEqual(shown.slice(0, 1));
    expect(failed).toEqual({ ad: shown[1], error: expect.stringMatching(/marked as sold.*Listly did not delete this ad/) });
    expect(removals).toEqual(["1001"]);
    expect(ads.map(({ id }) => id)).toEqual([1002, 1003]);
  });

  it("leaves a sold ad alone", async () => {
    ads[0]!.state = "sold";
    const shown = await account.list();
    expect(await deleteAll(account, shown, idsOf(shown.slice(1)), 2)).toMatchObject({ failed: null });
    expect(removals).toEqual(["1002", "1003"]);
    expect(ads).toHaveLength(1);
  });
});
