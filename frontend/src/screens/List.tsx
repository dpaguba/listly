import { convertFileSrc } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

import { listProducts, messageOf } from "../api";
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
    let cancelled = false;
    listProducts(status || undefined)
      .then((loaded) => {
        if (!cancelled) setProducts(loaded);
      })
      .catch((error) => {
        if (!cancelled) setMessage({ kind: "err", text: messageOf(error) });
      });
    return () => {
      cancelled = true;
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
        <p className="muted">Loading…</p>
      ) : products.length === 0 ? (
        <p className="muted">Nothing here yet. Start with New product and drop some photos in.</p>
      ) : (
        <div className="grid">
          {products.map((product) => (
            <button key={product.id} className="card" onClick={() => onOpen(product.id)}>
              <div className="thumb">
                {product.photos[0] ? (
                  <img src={convertFileSrc(product.photos[0].path)} alt="" />
                ) : (
                  <span>no photo</span>
                )}
              </div>
              <div className="body">
                <div className="title">{product.title || "Untitled"}</div>
                <div className="meta">
                  <ProductStatusPill status={product.status} />
                  <span>
                    {product.price_cents === null
                      ? "no price"
                      : `${Math.round(product.price_cents / 100)} €`}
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
