import { useEffect, useState } from "react";

import { messageOf, readProduct } from "../api";
import { useCache } from "../cache";
import { ProductSkeleton } from "../components/Skeleton";
import { ProductScreen } from "./Product";

interface ProductPageProps {
  id: string;
  onBack: () => void;
  onGone: () => void;
  /** There is no such product, or not any more. */
  onMissing: () => void;
}

/** Opens a product at once when another screen has shown it already, else once it is read. */
export function ProductPage({ id, onBack, onGone, onMissing }: ProductPageProps) {
  const cache = useCache();
  const [remembered] = useState(() => cache.product(id));
  const [product, setProduct] = useState(remembered);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(1);

  useEffect(() => {
    if (product) return;
    let cancelled = false;
    readProduct(id)
      .then((read) => {
        if (cancelled) return;
        if (!read) return onMissing();
        cache.put(read);
        setProduct(read);
      })
      .catch((failure) => {
        if (!cancelled) setError(messageOf(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  if (product) {
    return <ProductScreen product={product} remembered={remembered !== null} onBack={onBack} onGone={onGone} />;
  }
  if (!error) return <ProductSkeleton />;
  return (
    <div className="empty failed" role="alert">
      <span>{error}</span>
      <div className="actions">
        <button onClick={onBack}>Back</button>
        <button
          onClick={() => {
            setError(null);
            setAttempt(attempt + 1);
          }}
        >
          Try again
        </button>
      </div>
    </div>
  );
}
