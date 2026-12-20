/** Which screen an address stands for. */
export type Route =
  | { screen: "list" }
  | { screen: "new" }
  | { screen: "sales" }
  | { screen: "ads" }
  | { screen: "settings" }
  | { screen: "guide" }
  | { screen: "product"; id: string };

const SCREENS = {
  "/": "list",
  "/new": "new",
  "/sales": "sales",
  "/ads": "ads",
  "/settings": "settings",
  "/guide": "guide",
} as const;

/** An address nobody knows shows the list. */
export function routeOf(path: string): Route {
  const id = /^\/products\/([\w-]+)$/.exec(path)?.[1];
  if (id) return { screen: "product", id };
  return { screen: SCREENS[path as keyof typeof SCREENS] ?? "list" };
}

export function productPath(id: string): string {
  return `/products/${id}`;
}
