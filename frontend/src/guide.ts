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
      "Start a product and drag its photos into the window, or click to choose them. HEIC photos from an iPhone work too.",
      "Each photo is turned upright, scaled to 2000 px on its longest side, freed from its location data and saved to Notion. A product can have up to twenty.",
    ],
  },
  {
    id: "prompt",
    illustration: "prompt",
    title: "Let Claude write the listing",
    body: [
      "Press Prepare for claude.ai. Listly builds a long German prompt and puts your notes inside it.",
      "Copy it, open a new chat, and drag the photos in from the folder Listly opens for you. No API key is needed: this runs in your own claude.ai account.",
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
      "Listly will post through a browser on your own computer. You sign in to Kleinanzeigen and Vinted there by hand once: password, two-factor, captcha, whatever they ask.",
      "Publishing comes in a later step, so the sign-in buttons in Settings are still switched off.",
    ],
  },
  {
    id: "publish",
    illustration: "publish",
    title: "Publish, your way",
    body: [
      "Publishing comes in a later step, and its buttons are switched off until then. For now, copy the title and the description into the form on the platform yourself.",
      "Leave two to five minutes between posts. Publishing in bulk is the surest way to get the account banned.",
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
      "Products, texts and photos are in the shared Notion database. Both of you see the same list, and you can also open and edit it in Notion.",
      "This computer keeps only a copy of the photos and your settings. If the copy is lost, Listly fetches the photos from Notion again.",
    ],
  },
  {
    title: "Two people, one list",
    body: [
      "Listly saves a field when you leave it, and only that field. If you both change the same field, the later save wins.",
      "A change made on the other computer shows up when you open the product or the list again.",
    ],
  },
  {
    title: "When a save fails",
    body: [
      "Listly needs the internet to reach Notion. If a save fails, your text stays in the field and the reason is shown. Click into the field and out again to retry.",
      "The columns of the Notion database must keep their names and types. If one was changed, the message names it.",
    ],
  },
  {
    title: "Deleting",
    body: [
      "Drafts and ready products can be deleted. They go to the Notion trash, where you can restore them for a while.",
      "Sold products stay as your record of sales, and a product that is or may be online has to be taken down first.",
    ],
  },
];
