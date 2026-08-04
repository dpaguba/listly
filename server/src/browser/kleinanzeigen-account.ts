// "Meine Anzeigen" of Kleinanzeigen, as of December 2026. The page loads its ads as JSON and shows
// 25 of them at a time. It says "no ads" also while it is loading and after a failed load, and it
// does not say so at all when the address names a page. So only the JSON tells how many there are.
import type { Locator, Page, Request, Response } from "playwright";
import { z } from "zod";
import { NotDeletedError, whatWentWrong, type AccountAd, type OpenAccount } from "./delete-all.js";
import { KLEINANZEIGEN_COOKIES } from "./kleinanzeigen.js";
import { acceptCookies, jitter, unlessSignIn } from "./page-actions.js";

const ORIGIN = "https://www.kleinanzeigen.de";
const ACCOUNT = `${ORIGIN}/m-meine-anzeigen.html`;
const LIST = "/m-meine-anzeigen-verwalten.json";
const REMOVAL = "/m-anzeigen-loeschen.json";
/** With any of these the list would show only a part of the ads. */
const FILTERS = ["keyword", "orderId", "adId", "adToShow", "categoryIds"];

const CARD = 'li[data-testid="ad-card"]';
const CARDS = "#my-manageitems-adlist";
const DELETE = "Löschen";

/** The question after a click on "Löschen". Anything else on the page may mean something else. */
const QUESTION = {
  title: "Anzeige löschen",
  text: "Bist du sicher, dass du die Anzeige löschen möchtest?",
  buttons: ["Schließen", "Abbrechen", "Ja, Anzeige löschen"],
  confirm: "#delete-celebration-sbmt",
};

/** The site shows no buttons for an ad in this state. */
const SOLD = "sold";

/** The site calls a reserved ad "paused". Other states are shown as the site names them. */
const STATES: Record<string, string> = {
  active: "online",
  paused: "reserved or paused",
  pending: "not online yet",
  delayed: "not online yet",
  [SOLD]: "sold",
};

const ListSchema = z.object({
  error: z.array(z.unknown()).length(0).optional(),
  ads: z.array(
    z.object({
      id: z.union([z.number().int(), z.string().regex(/^\d+$/)]).transform(String),
      title: z.string(),
      state: z.string(),
    }),
  ),
  paging: z.object({
    pageNum: z.number().int(),
    pageSize: z.number().int().positive(),
    numFound: z.number().int().nonnegative(),
  }),
  /** A second count of the same ads. */
  adStateCounts: z.object({ TOTAL: z.number().int() }),
});
type ListPage = z.infer<typeof ListSchema>;

export function openAccountOn(page: Page): OpenAccount {
  return new KleinanzeigenAccount(page);
}

class KleinanzeigenAccount implements OpenAccount {
  /** The only ad that may be deleted right now. */
  private confirming: string | null = null;
  private used = false;

  constructor(private tab: Page) {}

  isOpen(): boolean {
    return !this.tab.isClosed();
  }

  async list(): Promise<AccountAd[]> {
    await this.freshTab();
    const first = await this.visit(1);
    const { numFound, pageSize } = first.paging;
    const ads = [...first.ads];
    for (let number = 2; number <= Math.ceil(numFound / pageSize); number += 1) {
      const next = await this.visit(number);
      if (next.paging.numFound !== numFound) throw new Error("The list of ads changed while Listly was reading it. Try again.");
      ads.push(...next.ads);
    }
    const different = new Set(ads.map(({ id }) => id)).size;
    if (different !== numFound || ads.length !== numFound) {
      throw new Error(`Kleinanzeigen counts ${numFound} ads, but Listly could read ${different}. The list is not complete.`);
    }
    return ads.map(({ id, title, state }) => ({
      adId: id,
      title: readable(title),
      state: STATES[state] ?? state,
      deletable: state !== SOLD,
    }));
  }

  /** The only place in Listly that deletes an ad. It stops without confirming when anything looks
   * different from what is expected. */
  async remove(adId: string): Promise<void> {
    const button = await this.deleteButton(adId).catch((error: unknown) => {
      throw new NotDeletedError(whatWentWrong(error));
    });
    await button.click();

    const dialogs = this.tab.getByRole("dialog");
    await dialogs.first().waitFor();
    await jitter(700, 1_800);
    const difference = await whyUnexpected(dialogs);
    if (difference) throw new Error(`Kleinanzeigen asks something else than expected (${difference}). Listly confirmed nothing.`);

    this.confirming = adId;
    try {
      const answered = this.tab.waitForResponse((response) => isRemovalOf(response.request(), adId));
      answered.catch(() => {});
      await dialogs.locator(QUESTION.confirm).click();
      const response = await answered;
      if (!response.ok()) throw new Error(`Kleinanzeigen answered with status ${response.status()}.`);
    } finally {
      this.confirming = null;
    }
  }

  /** Shows the ad and finds its button. Clicks nothing. */
  private async deleteButton(adId: string): Promise<Locator> {
    await this.showAd(adId);
    const button = this.card(adId).getByRole("button", { name: DELETE, exact: true });
    if ((await button.count()) !== 1) throw new Error("This ad has no delete button.");
    await jitter(800, 2_000);
    if ((await this.tab.getByRole("dialog").count()) > 0) throw new Error("Kleinanzeigen shows a window over the list.");
    return button;
  }

  /** After a deletion the old tab goes somewhere by itself, so the next list gets a new one. */
  private async freshTab(): Promise<void> {
    if (this.used) {
      if (this.tab.isClosed()) throw new Error("The browser window was closed.");
      const old = this.tab;
      this.tab = await old.context().newPage();
      await old.close();
    }
    this.used = true;
    await acceptCookies(this.tab, KLEINANZEIGEN_COOKIES);
    // Whatever is clicked by mistake, no other ad can be deleted from this tab.
    await this.tab.route(
      ({ pathname }) => /loeschen/i.test(pathname),
      (route) => (this.confirming && isRemovalOf(route.request(), this.confirming) ? route.fallback() : route.abort()),
    );
  }

  /** Loads one page of the list and makes sure that it is shown as it was sent. */
  private async visit(number: number): Promise<ListPage> {
    let response!: Response;
    const loaded = this.tab.waitForResponse((each) => isListPage(each.request(), number)).then((answer) => void (response = answer));
    loaded.catch(() => {});
    await this.tab.goto(`${ACCOUNT}?pageNumber=${number}&sort=DEFAULT`, { waitUntil: "commit" });
    await unlessSignIn(this.tab, "Kleinanzeigen", loaded).catch((error: Error) => {
      if (error.name !== "TimeoutError") throw error;
      throw new Error("The list of ads did not load. Kleinanzeigen may be asking for something: open its sign-in page in Settings and look.");
    });

    const page = ListSchema.safeParse(response.ok() ? await response.json().catch(() => null) : null);
    if (!page.success || page.data.paging.pageNum !== number) throw new Error("Kleinanzeigen did not send a list of ads that Listly can read.");
    const { ads } = page.data;
    await this.tab.locator(CARDS).waitFor({ state: "attached" });
    if (page.data.adStateCounts.TOTAL !== page.data.paging.numFound) {
      throw new Error(
        `Kleinanzeigen counts ${page.data.adStateCounts.TOTAL} ads in all states, but lists ${page.data.paging.numFound}. The list is not complete.`,
      );
    }
    await Promise.all(ads.map(({ id }) => this.card(id).waitFor()));
    if ((await this.tab.locator(CARD).count()) !== ads.length) throw new Error("Kleinanzeigen shows other ads than it sent.");
    return page.data;
  }

  private async showAd(adId: string): Promise<void> {
    for (let number = 1; ; number += 1) {
      const { ads, paging } = await this.visit(number);
      const ad = ads.find(({ id }) => id === adId);
      if (ad?.state === SOLD) throw new Error("This ad is marked as sold by now.");
      if (ad) return;
      if (number * paging.pageSize >= paging.numFound) throw new Error("This ad is no longer in the list.");
    }
  }

  private card(adId: string): Locator {
    return this.tab.locator(`${CARD}[data-adid="${adId}"]`);
  }
}

/** What differs from the known question, for example one about the reason or the buyer. */
async function whyUnexpected(dialogs: Locator): Promise<string | null> {
  if ((await dialogs.count()) !== 1) return "more than one window";
  const text = async (part: Locator) => (await part.allInnerTexts()).map((each) => each.replace(/\s+/g, " ").trim()).join(" | ");

  const title = await text(dialogs.getByRole("heading"));
  if (title !== QUESTION.title) return `title "${title}"`;
  const question = await text(dialogs.getByRole("region"));
  if (question !== QUESTION.text) return `text "${question}"`;
  if ((await dialogs.locator("input, select, textarea, a, [role=radio], [role=checkbox], [role=combobox]").count()) > 0) return "it has fields or links";
  const buttons = await dialogs
    .getByRole("button")
    .evaluateAll((all) => all.map((button) => (button.getAttribute("aria-label") ?? button.textContent ?? "").trim()));
  if (buttons.join(" | ") !== QUESTION.buttons.join(" | ")) return `buttons "${buttons.join(" | ")}"`;
  const confirm = await text(dialogs.locator(QUESTION.confirm));
  return confirm === QUESTION.buttons.at(-1) ? null : `button "${confirm}"`;
}

function isListPage(request: Request, number: number): boolean {
  const { origin, pathname, searchParams } = new URL(request.url());
  return (
    origin === ORIGIN &&
    pathname === LIST &&
    request.method() === "GET" &&
    searchParams.get("pageNum") === String(number) &&
    !FILTERS.some((name) => searchParams.get(name))
  );
}

function isRemovalOf(request: Request, adId: string): boolean {
  const { origin, pathname, searchParams } = new URL(request.url());
  return origin === ORIGIN && pathname === REMOVAL && request.method() === "POST" && searchParams.getAll("ids").join() === adId;
}

/** The site sends these characters escaped and turns them back itself. */
function readable(title: string): string {
  const escaped: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'", "&#x2F;": "/" };
  return title.replace(/&(?:lt|gt|quot|#x27|#x2F);/g, (found) => escaped[found]!);
}
