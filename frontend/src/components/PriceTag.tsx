import { formatEuros } from "../money";

export function PriceTag({ cents }: { cents: number | null }) {
  return (
    // The outer one casts the shadow, as the shape of the tag is cut out of the inner one.
    <span className="price-tag">
      <span className={cents === null ? "tag unpriced" : "tag"}>{cents === null ? "no price" : formatEuros(cents)}</span>
    </span>
  );
}
