import type { Product } from "./types";

/** What a person most likely does next with a product. */
export type Step =
  /** Somebody is publishing it. */
  | "wait"
  /** Say whether a listing is online. */
  | "answer"
  /** Get the texts from Claude. */
  | "text"
  | "publish"
  | "sell"
  /** Remove the listing of a sold product. */
  | "takeDown"
  | "nothing";

export function nextStep({ claim, status, listings }: Pick<Product, "claim" | "status" | "listings">): Step {
  if (claim) return "wait";
  if (listings.some((listing) => listing.status === "check")) return "answer";
  switch (status) {
    case "draft":
      return "text";
    case "ready":
      return "publish";
    case "published":
      return "sell";
    case "sold":
      return listings.some((listing) => listing.status === "published") ? "takeDown" : "nothing";
    default:
      return "nothing";
  }
}
