export type Illustration = "photos" | "prompt" | "answer" | "signin" | "publish";

export interface GuideStep {
  id: string;
  illustration: Illustration;
  title: string;
  body: string[];
}

/**
 * The one copy of the walkthrough. The onboarding shows it a screen at a time
 * on the first run; the guide page shows all of it at once, whenever.
 */
export const GUIDE: GuideStep[] = [
  {
    id: "photos",
    illustration: "photos",
    title: "Drop the photos in",
    body: [
      "Start a product and drag its photos onto the drop zone, or click to pick them from disk.",
      "Each photo is turned upright, scaled to 2000 px on its longest side and kept on this machine. Twenty per product, which is what both platforms accept.",
    ],
  },
  {
    id: "prompt",
    illustration: "prompt",
    title: "Let Claude write the listing",
    body: [
      "Press Prepare for claude.ai. Listly builds a long German prompt and puts your notes inside it.",
      "Copy it, open a new chat, and drag the photos in from the folder Listly opens for you. No API key is involved: this goes through the claude.ai session you already pay for.",
    ],
  },
  {
    id: "answer",
    illustration: "answer",
    title: "Paste the answer back",
    body: [
      "Claude answers with one JSON object. Paste it whole into the field and press Apply.",
      "Title, brand, size, colour, material, condition, a price and the description fill themselves in. Change anything you disagree with. Nothing has been published yet.",
    ],
  },
  {
    id: "signin",
    illustration: "signin",
    title: "Sign in once per platform",
    body: [
      "Open Settings and sign in to Kleinanzeigen and Vinted by hand, the way you normally would: password, two-factor, captcha, whatever they ask.",
      "Listly keeps that browser profile and reuses it. Your listings go up as you, from your own machine and your own address.",
    ],
  },
  {
    id: "publish",
    illustration: "publish",
    title: "Publish, your way",
    body: [
      "Open the form, filled in types everything and leaves the last click to you. Publish automatically does that click as well.",
      "Use the first one until you have watched it work. And leave two to five minutes between posts: publishing in bulk is the surest way to get the account banned.",
    ],
  },
];

export interface GuideNote {
  title: string;
  body: string[];
}

/** Shown on the guide page only. Not something to meet on the first run. */
export const GUIDE_NOTES: GuideNote[] = [
  {
    title: "Where your things live",
    body: [
      "The database, the photos and the browser profiles all sit in one directory on this machine. Nothing is uploaded anywhere, and there is no account.",
      "That also means nothing else has a copy. Back that directory up the way you back up any other personal files.",
    ],
  },
  {
    title: "When the form filling stops working",
    body: [
      "Kleinanzeigen and Vinted change their forms from time to time, and a listing that used to fill itself will suddenly fail on one field.",
      "The failure names a screenshot and a copy of the page, both saved next to your data. That is what the selectors get updated against. It is the ordinary price of automating sites that have no public API.",
    ],
  },
  {
    title: "Categories are optional",
    body: [
      "Settings can read each platform's category tree and store it. When it is there, Claude is asked to pick a real category path and Listly clicks through it for you.",
      "Without it everything still works. You just choose the category by hand in the open form.",
    ],
  },
];
