import type { Locator, Page } from "playwright";

/** How long the pauses between actions are. They only pace the work and decide nothing.
 * The tests set this to 0. */
export const pace = { scale: 1 };

/** Pauses for a random time in this range. */
export function jitter(minMs: number, maxMs: number): Promise<void> {
  const ms = pace.scale * (minMs + Math.random() * (maxMs - minMs));
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Longest text that is typed key by key. */
const PER_CHAR_LIMIT = 120;
/** How much of a longer text still gets real key events, at the end. */
const TYPED_TAIL = 40;

/** Types into a field. A long text is filled in and only its end is typed, because typing all of it
 * would take longer than Playwright waits for one action. */
export async function humanType(field: Locator, text: string): Promise<void> {
  await field.click();
  await field.fill("");
  const delay = pace.scale * (25 + Math.random() * 35);
  let typed = text;
  if (text.length > PER_CHAR_LIMIT) {
    const cut = tailStart(text);
    await field.fill(text.slice(0, cut));
    await field.press("ControlOrMeta+End");
    typed = text.slice(cut);
  }
  await field.pressSequentially(typed, { delay, timeout: 60_000 });
}

/** Never lies between the two halves of an emoji. */
function tailStart(text: string): number {
  const start = text.length - TYPED_TAIL;
  return /[\uD800-\uDBFF]/.test(text[start - 1]!) ? start - 1 : start;
}

/** Accepts the cookie banner whenever it gets in the way. */
export async function acceptCookies(page: Page, button: string): Promise<void> {
  await page.addLocatorHandler(page.locator(button), (accept) => accept.click());
}

/** Waits for the form, but gives up at once when the site shows its sign-in page instead. */
export async function unlessSignIn(page: Page, platform: string, form: Promise<void>): Promise<void> {
  const isSignIn = ({ pathname }: URL) => /einloggen|login|sign-?in|sign-?up|register/i.test(pathname);
  let left = false;
  const signIn = page.waitForURL(isSignIn, { timeout: 0, waitUntil: "commit" }).then(
    () => {
      if (!left) throw new Error(`Sign in to ${platform} in Settings first`);
    },
    // The tab was closed. The wait for the form reports that.
    () => new Promise<void>(() => {}),
  );
  signIn.catch(() => {});
  form.catch(() => {});
  await Promise.race([form, signIn]);
  left = true;
}
