import { formatEuros } from "../money";

export function PriceTag({ cents }: { cents: number | null }) {
  return <span className={cents === null ? "tag unpriced" : "tag"}>{cents === null ? "no price" : formatEuros(cents)}</span>;
}
