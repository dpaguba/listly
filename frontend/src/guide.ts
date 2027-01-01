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
      "Once on each computer, before the first product: sign in to the platforms you use in Settings and press Refresh categories for each. Claude picks a category from that list, and without a category Listly does not publish.",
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
      "The session stays on this computer, so each of you does this once, even with a shared account.",
    ],
  },
  {
    id: "publish",
    illustration: "publish",
    title: "Publish, your way",
    body: [
      "Press Publish. Listly opens the form, fills it in, checks it and submits it. If you switch on Stop before submitting in Settings, you look at the form and press the last button yourself.",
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
      "A change made on the other computer shows up when you open the product or the list again, or come back to this window.",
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
    title: "While Listly fills in the form",
    body: [
      "Leave its browser window alone unless Listly asks you for something, for example to choose the category. One product at a time is published on each computer.",
      "Kleinanzeigen takes whole euros only. If a required field is not on its list, Listly submits nothing and names the field. On Vinted you choose the category, size and condition yourself, so switch on Stop before submitting for it.",
    ],
  },
  {
    title: "Never online twice",
    body: [
      "While one of you publishes a product, the other cannot. If the mark stays behind, Release removes it. Ask the other person before you use it.",
      "Failed means that nothing was submitted, so you can try again. Check by hand means that Listly cannot be sure: look on the platform and answer whether the listing is there.",
      "Listly does not notice when a listing is removed on the platform. Press Taken down, then you can publish the product again.",
    ],
  },
  {
    title: "Categories",
    body: [
      "Refresh categories in Settings reads the category list of a platform and keeps it on this computer. Prompts made after that contain it, and Claude picks a category that exists.",
      "A product without a category cannot be published. Refresh the categories, prepare a new prompt and paste the new answer.",
    ],
  },
  {
    title: "Deleting",
    body: [
      "Drafts and ready products can be deleted. They go to the Notion trash, where you can restore them for a while.",
      "If you threw a product away without selling it, press Thrown away. It keeps its photos and texts, is not counted as a sale, and Bring back undoes it. A product that is online has to be taken down first.",
      "Sold products stay as your record of sales, and a product that is or may be online has to be taken down first.",
    ],
  },
  {
    title: "Deleting Kleinanzeigen ads",
    body: [
      "When you record a sale, Listly can delete the ad on Kleinanzeigen too. If that did not work, press Delete the ad on the product page. Listly finds only ads of the account signed in on this computer. If the other person listed the product, ask them to delete the ad.",
      "Ads lists everything in the shared account. Choose some or all of them. Listly deletes them one by one and stops at the first problem. It cannot be undone, so tell the other person first.",
      "Ads marked as sold on Kleinanzeigen have no delete button there. Listly shows them apart, remove them yourself.",
      "The products stay in Listly. If Listly found no product for an ad, press Taken down on its page yourself.",
    ],
  },
];
