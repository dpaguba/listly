import { STATUS_FILTERS, type Product, type ProductStatus } from "./types";

export const SORTS = {
  newest: "Newest first",
  oldest: "Oldest first",
  cheapest: "Lowest price",
  dearest: "Highest price",
  title: "Title A to Z",
} as const;

export type Sort = keyof typeof SORTS;

/** What the list shows. It is a part of the address, so it survives a reload and the Back button. */
export interface ListQuery {
  status: ProductStatus | "";
  text: string;
  sort: Sort;
}

export function readQuery(search: string): ListQuery {
  const params = new URLSearchParams(search);
  const status = STATUS_FILTERS.find(({ value }) => value === params.get("status"))?.value ?? "";
  const sort = params.get("sort") ?? "";
  return { status, text: params.get("q") ?? "", sort: Object.hasOwn(SORTS, sort) ? (sort as Sort) : "newest" };
}

export function listPath({ status, text, sort }: ListQuery): string {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (text) params.set("q", text);
  if (sort !== "newest") params.set("sort", sort);
  return params.size > 0 ? `/?${params}` : "/";
}

/** Those that match the search, whatever their status. Every word has to be in the title or the brand. */
export function search(products: Product[], text: string): Product[] {
  const words = simplify(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return products;
  return products.filter(({ title, brand }) => {
    const known = simplify(`${title} ${brand ?? ""}`);
    return words.every((word) => known.includes(word));
  });
}

/** The list comes newest first. Products without a price are last in both directions. */
export function sorted(products: Product[], sort: Sort): Product[] {
  const byPrice = (direction: 1 | -1) => (a: Product, b: Product) => {
    if (a.price_cents === null || b.price_cents === null) return Number(a.price_cents === null) - Number(b.price_cents === null);
    return direction * (a.price_cents - b.price_cents);
  };
  switch (sort) {
    case "newest":
      return products;
    case "oldest":
      return products.toReversed();
    case "cheapest":
      return products.toSorted(byPrice(1));
    case "dearest":
      return products.toSorted(byPrice(-1));
    case "title":
      return products.toSorted((a, b) => a.title.localeCompare(b.title, "de"));
  }
}

/** Without case and accents, so that "kopfhorer" finds "Kopfhörer". */
function simplify(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "").replaceAll("ß", "ss");
}
