import { useEffect, useState } from "react";

import { listProducts, messageOf, photoUrl, watchProducts } from "../api";
import { Banner, type BannerMessage } from "../components/Banner";
import { ProductStatusPill } from "../components/StatusPill";
import { STATUS_FILTERS, type Product, type ProductStatus } from "../types";

interface ListProps {
  onOpen: (id: string) => void;
}

export function List({ onOpen }: ListProps) {
  const [status, setStatus] = useState<ProductStatus | "">("");
  const [products, setProducts] = useState<Product[] | null>(null);
  const [message, setMessage] = useState<BannerMessage>(null);

  useEffect(() => {
    let latest = 0;
    const load = () => {
      const started = ++latest;
      listProducts(status || undefined)
        .then((loaded) => {
          if (started !== latest) return;
          setProducts(loaded);
          setMessage(null);
        })
        .catch((error) => {
          if (started === latest) setMessage({ kind: "err", text: messageOf(error) });
        });
    };
    load();
    const stop = watchProducts(load);
    return () => {
      latest = -1;
      stop();
    };
  }, [status]);

  return (
    <>
      <h1>Products</h1>

      <div className="toolbar">
        {STATUS_FILTERS.map((filter) => (
          <button
            key={filter.value || "all"}
            className={status === filter.value ? "selected" : undefined}
            aria-pressed={status === filter.value}
            onClick={() => setStatus(filter.value)}
          >
            {filter.label}
          </button>
        ))}
      </div>

      <Banner message={message} onDismiss={() => setMessage(null)} />

      {products === null ? (
        !message && <p className="muted">Loading…</p>
      ) : products.length === 0 ? (
        <p className="muted">Nothing here yet. Start with New product and drop some photos in.</p>
      ) : (
        <div className="grid">
          {products.map((product) => (
            <button key={product.id} className="card" onClick={() => onOpen(product.id)}>
              <div className="thumb">
                {product.photos[0] ? (
                  <img src={photoUrl(product.id, product.photos[0])} loading="lazy" alt="" />
                ) : (
                  <span>no photo</span>
                )}
              </div>
              <div className="body">
                <div className="title">{product.title || "Untitled"}</div>
                <div className="meta">
                  <ProductStatusPill status={product.status} />
                  <span>
                    {formatPrice(product.price_cents)}
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function formatPrice(cents: number | null): string {
  if (cents === null) return "no price";
  return `${cents % 100 === 0 ? cents / 100 : (cents / 100).toFixed(2)} €`;
}
