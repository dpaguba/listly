import type { Storage } from "./storage";

export type Illustration = "photos" | "prompt" | "answer" | "signin" | "publish";

export interface GuideStep {
  id: string;
  illustration: Illustration;
  title: string;
  body: string[];
}

export function guideLede(storage: Storage): string {
  const kept = storage === "notion" ? "are kept in your Notion database" : "stay on this computer";
  return (
    "Listly turns a pile of photos into a listing for Kleinanzeigen and Vinted. Claude writes the text in your " +
    `own chat. Products and photos ${kept}, and Listly itself runs on your computer.`
  );
}

/**
 * The one copy of the walkthrough. The onboarding shows it a screen at a time
 * on the first run; the guide page shows all of it at once, whenever.
 */
export const guideSteps = (storage: Storage): GuideStep[] => [
  {
    id: "photos",
    illustration: "photos",
    title: "Drop the photos in",
    body: [
      "Start a product and drag its photos into the window, or click to choose them. HEIC photos from an iPhone work too.",
      `Each photo is turned upright, scaled to 2000 px on its longest side, freed from its location data and saved ${storage === "notion" ? "to Notion" : "on this computer"}. A product can have up to twenty.`,
    ],
  },
  {
    id: "prompt",
    illustration: "prompt",
    title: "Let Claude write the listing",
    body: [
      "Once, before the first product: sign in to the platforms you use in Settings and press Refresh categories for each. Claude picks a category from that list, and without a category Listly does not publish on Kleinanzeigen.",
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
      "Listly posts through a Chrome window of its own on your computer. In Settings, press Open the sign-in page and sign in there by hand: password, two-factor, captcha, whatever they ask. Then press Done.",
      "The session stays on this computer, so you do this once. If the platform signs you out some day, do it again.",
    ],
  },
  {
    id: "publish",
    illustration: "publish",
    title: "Publish, your way",
    body: [
      "Press Publish. Listly opens the form, fills it in and checks it. With Stop before submitting switched on in Settings, you look at the form and press the last button yourself. Without it, Listly submits the form too.",
      "Leave two to five minutes between posts. Publishing in bulk is the surest way to get the account banned.",
    ],
  },
];

export interface GuideNote {
  title: string;
  body: string[];
}

/** What is only true for one storage. */
const ABOUT_STORAGE: Record<Storage, GuideNote[]> = {
  local: [
    {
      title: "Where your things live",
      body: [
        "Products, texts, photos and sales are in one folder on this computer and nowhere else. The README of Listly says where it is.",
        "Copy that whole folder to another disk from time to time, while Listly is stopped. Keep the copy safe, as it contains your sign-ins too.",
      ],
    },
    {
      title: "When a save fails",
      body: [
        "Listly saves a field when you leave it. If that fails, your text stays in the field and the reason is shown. Click into the field and out again to retry.",
      ],
    },
  ],
  notion: [
    {
      title: "Where your things live",
      body: [
        "Products, texts and photos are in your Notion database. You can also open and edit them in Notion.",
        "This computer keeps only a copy of the photos and your settings. If the copy is lost, Listly fetches the photos from Notion again.",
      ],
    },
    {
      title: "Two people, one list",
      body: [
        "If you share the database, everyone sees the same list. Listly saves a field when you leave it, and only that field. If two people change the same field, the later save wins.",
        "A change made on another computer shows up when you open the product or the list again, or come back to this window.",
        "While one person publishes a product, the other cannot. Each needs a different name in Listly for that.",
      ],
    },
    {
      title: "When a save fails",
      body: [
        "Listly needs the internet to reach Notion. If a save fails, your text stays in the field and the reason is shown. Click into the field and out again to retry.",
        "The columns of the Notion database must keep their names and types. If one was changed, the message names it.",
      ],
    },
  ],
};

/** Shown on the guide page only. Not something to meet on the first run. */
export const guideNotes = (storage: Storage): GuideNote[] => [
  ...ABOUT_STORAGE[storage],
  {
    title: "While Listly fills in the form",
    body: [
      "Leave its browser window alone unless Listly asks you for something, for example to choose the category. Listly publishes one product at a time.",
      "Kleinanzeigen takes whole euros only. If a required field is not on its list, Listly submits nothing and names the field. On Vinted you choose the category, size and condition yourself, so keep Stop before submitting switched on for it.",
    ],
  },
  {
    title: "Never online twice",
    body: [
      "While a product is being published, nobody can publish it a second time. If that mark stays behind, Release removes it. Make sure first that nobody is publishing it any more.",
      "Failed means that nothing was submitted, so you can try again. Check by hand means that Listly cannot be sure: look on the platform and answer whether the listing is there.",
      "Listly does not notice when a listing is removed on the platform. Press Taken down, then you can publish the product again.",
    ],
  },
  {
    title: "Categories",
    body: [
      "Refresh categories in Settings reads the category list of a platform and keeps it on this computer. Prompts made after that contain it, and Claude picks a category that exists.",
      "A product without a category cannot be published on Kleinanzeigen; on Vinted you choose it in the form. Refresh the categories, prepare a new prompt and paste the new answer.",
    ],
  },
  {
    title: "Deleting",
    body: [
      storage === "notion"
        ? "Drafts and ready products can be deleted. They go to the Notion trash, where you can restore them for a while."
        : "Drafts and ready products can be deleted. Listly cannot bring them back.",
      "If you threw a product away without selling it, press Thrown away. It keeps its photos and texts, is not counted as a sale, and Bring back undoes it. A product that is online has to be taken down first.",
      "Sold products stay as your record of sales, and a product that is or may be online has to be taken down first.",
    ],
  },
  {
    title: "Deleting Kleinanzeigen ads",
    body: [
      "When you record a sale, Listly can delete the ad on Kleinanzeigen too. If that did not work, press Delete the ad on the product page. Listly finds only ads of the account signed in on this computer. If somebody else listed the product from their own account, ask them to delete the ad.",
      "Ads lists everything in the Kleinanzeigen account that is signed in on this computer. Choose some or all of them. Listly deletes them one by one and stops at the first problem. It cannot be undone. If somebody else uses the account too, tell them first.",
      "Ads marked as sold on Kleinanzeigen have no delete button there. Listly shows them apart, remove them yourself.",
      "The products stay in Listly. If Listly found no product for an ad, press Taken down on its page yourself.",
    ],
  },
];
