import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";

import { photoUrl, watchProducts } from "../api";
import { useCache, useProducts } from "../cache";
import { Icon } from "../components/Icon";
import { Link } from "../components/Link";
import { PriceTag } from "../components/PriceTag";
import { GridSkeleton } from "../components/Skeleton";
import { ListingStatusPill, ProductStatusPill } from "../components/StatusPill";
import { useOnReturn, useTitle } from "../hooks";
import { listPath, readQuery, search, sorted, SORTS, type ListQuery, type Sort } from "../list-query";
import { navigate, scrollOf, usePlace } from "../router";
import { productPath, routeOf } from "../routes";
import { STATUS_FILTERS, STATUS_LABELS, type Product } from "../types";

/** Photos that are on the screen at once. The others are loaded when they come near. */
const EAGER_PHOTOS = 8;

interface ListProps {
  onOpen: (id: string) => void;
}

export function List({ onOpen }: ListProps) {
  const place = usePlace();
  const cache = useCache();
  const { data: products, error, refreshing } = useProducts(cache);
  const query = readQuery(place.search);
  /** The product whose photo moves to its place on the other screen. */
  const [moving, setMoving] = useState(() => {
    const previous = routeOf(place.previous ?? "/");
    return previous.screen === "product" ? previous.id : null;
  });

  useTitle("Products");

  useEffect(() => {
    cache.visitProducts();
    return watchProducts((id) => (id === null ? cache.refreshProducts() : cache.reloadProducts()));
  }, [cache]);
  useOnReturn(cache.refreshProducts);

  // When nothing is known yet, the page is long enough only once the products are there.
  const ready = products !== null;
  useLayoutEffect(() => {
    if (ready) window.scrollTo(0, scrollOf(place));
  }, [ready]);

  const found = useMemo(() => search(products ?? [], query.text), [products, query.text]);
  const shown = useMemo(
    () => sorted(query.status ? found.filter(({ status }) => status === query.status) : found, query.sort),
    [found, query.status, query.sort],
  );

  const change = (next: Partial<ListQuery>, replace = false) => void navigate(listPath({ ...query, ...next }), { replace });

  const open = (id: string) => {
    flushSync(() => setMoving(id));
    onOpen(id);
  };

  return (
    <>
      <div className="page-head">
        <h1 tabIndex={-1}>Products</h1>
        {products && products.length > 0 && (
          <p className="muted count" aria-live="polite">
            {shown.length === products.length ? products.length : `${shown.length} of ${products.length}`}
          </p>
        )}
        <p className={refreshing && ready ? "updating on" : "updating"} aria-hidden="true">
          Updating
        </p>
      </div>

      {(!ready || products.length > 0) && (
        <div className="list-tools">
          <div className="filters" role="group" aria-label="Status">
            {STATUS_FILTERS.map(({ value, label }) => {
              const count = value ? found.filter(({ status }) => status === value).length : found.length;
              return (
                <button
                  key={value || "all"}
                  className={count === 0 && ready ? "filter none" : "filter"}
                  aria-pressed={query.status === value}
                  onClick={() => change({ status: value })}
                >
                  {label}
                  {ready && <span className="filter-count">{count}</span>}
                </button>
              );
            })}
          </div>
          <div className="search">
            <Icon name="search" />
            <input
              type="search"
              aria-label="Search by title or brand"
              placeholder="Title or brand"
              value={query.text}
              onChange={(event) => change({ text: event.target.value }, true)}
            />
          </div>
          <select
            className="sort"
            aria-label="Sort"
            value={query.sort}
            onChange={(event) => change({ sort: event.target.value as Sort }, true)}
          >
            {Object.entries(SORTS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      )}

      {error && (
        <div className={ready ? "banner error" : "empty failed"} role="alert">
          <span>{ready ? `This list may be out of date. ${error}` : error}</span>
          <button onClick={cache.refreshProducts} disabled={refreshing}>
            Try again
          </button>
        </div>
      )}

      {!ready ? (
        !error && <GridSkeleton />
      ) : shown.length === 0 ? (
        <Nothing query={query} total={products.length} onReset={() => change({ status: "", text: "" })} />
      ) : (
        <div className="grid" key={query.status}>
          {shown.map((product, i) => (
            <Card
              key={product.id}
              product={product}
              eager={i < EAGER_PHOTOS}
              moving={moving === product.id}
              onOpen={() => open(product.id)}
            />
          ))}
        </div>
      )}
    </>
  );
}

interface CardProps {
  product: Product;
  eager: boolean;
  moving: boolean;
  onOpen: () => void;
}

function Card({ product, eager, moving, onOpen }: CardProps) {
  const [failed, setFailed] = useState(false);
  const { id, title, status, price_cents, brand, size, claim, listings, photos } = product;
  const photo = photos[0];
  const details = [brand, size].filter(Boolean).join(" · ");
  const over = status === "sold" || status === "discarded" || status === "archived";

  return (
    <Link href={productPath(id)} className={over ? "card over" : "card"} data-product={id} onFollow={onOpen}>
      <div className="thumb" style={moving ? { viewTransitionName: "product-photo" } : undefined}>
        {photo && !failed ? (
          <img
            src={photoUrl(id, photo, "thumb")}
            width={560}
            height={560}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            alt=""
            onError={() => setFailed(true)}
          />
        ) : (
          <span className="no-photo">
            <Icon name="photo" />
            {photo ? "photo not available" : "no photo"}
          </span>
        )}
      </div>
      <PriceTag cents={price_cents} />
      <div className="body">
        <div className="title">{title || "Untitled"}</div>
        {details && <div className="details">{details}</div>}
        <div className="meta">
          <ProductStatusPill status={status} />
          {claim ? (
            <span className="pill check">being published</span>
          ) : (
            listings.some((listing) => listing.status === "check") && <ListingStatusPill status="check" />
          )}
        </div>
      </div>
    </Link>
  );
}

function Nothing({ query: { status, text }, total, onReset }: { query: ListQuery; total: number; onReset: () => void }) {
  if (total === 0) {
    return (
      <div className="empty">
        <Icon name="photo" />
        <h2>Nothing here yet</h2>
        <p className="muted">Start with New product and drop some photos in.</p>
        <Link className="btn primary" href="/new">
          Add the first product
        </Link>
      </div>
    );
  }
  const where = status ? ` in ${STATUS_LABELS[status]}` : "";
  return (
    <div className="empty">
      <Icon name="search" />
      <h2>{text ? `No match for "${text}"${where}` : `Nothing${where}`}</h2>
      <p className="muted">{total === 1 ? "There is 1 product" : `There are ${total} products`} in all.</p>
      <button onClick={onReset}>Show all products</button>
    </div>
  );
}
