import { useEffect, useRef, useState } from "react";

import { photoUrl, watchProducts } from "../api";
import { useCache, useSales } from "../cache";
import { Freshness } from "../components/Freshness";
import { Icon } from "../components/Icon";
import { Link } from "../components/Link";
import { SalesSkeleton, YearsSkeleton } from "../components/Skeleton";
import { formatDay, monthName } from "../dates";
import { useOnReturn, useScrollWhenReady, useTitle } from "../hooks";
import { formatEuros } from "../money";
import { navigate, usePlace } from "../router";
import { productPath } from "../routes";
import { SALE_PLATFORM_LABELS, type SalesReport, type SoldItem } from "../types";

interface SalesProps {
  onOpen: (id: string) => void;
}

export function Sales({ onOpen }: SalesProps) {
  const { search } = usePlace();
  const cache = useCache();
  const asked = /^\d{4}$/.exec(new URLSearchParams(search).get("year") ?? "")?.[0];
  /** Null is the newest year with sales, which the server knows. */
  const chosen = asked ? Number(asked) : null;
  const { data, error, refreshing, readAt } = useSales(cache, chosen);
  /** Stays, greyed out, while another year is read. */
  const [last, setLast] = useState(data);
  if (data && data !== last) setLast(data);
  const report = data ?? last;
  const visited = useRef(false);

  useTitle("Sales");
  useScrollWhenReady(report !== null);

  useEffect(() => {
    if (visited.current) cache.chooseSales(chosen);
    else cache.visitSales(chosen);
    visited.current = true;
    return watchProducts((id) => (id === null ? cache.refreshSales(chosen) : cache.reloadSales(chosen)));
  }, [cache, chosen]);
  useOnReturn(() => cache.refreshSales(chosen));

  return (
    <div className="narrow sales-page">
      <div className="page-head">
        <h1 tabIndex={-1}>Sales</h1>
        {!report && !error && <YearsSkeleton />}
        {report && report.years.length > 0 && (
          <div className="filters" role="group" aria-label="Year">
            {report.years.map((each) => (
              <button
                key={each}
                className="filter"
                aria-pressed={each === (chosen ?? report.year)}
                onClick={() => void navigate(`/sales?year=${each}`)}
              >
                {each}
              </button>
            ))}
          </div>
        )}
        {report && (
          <Freshness
            refreshing={refreshing}
            error={error}
            readAt={readAt}
            onRefresh={() => cache.refreshSales(chosen)}
          />
        )}
      </div>

      {error && (
        <div className={report ? "banner error" : "empty failed"} role="alert">
          <span>{report ? `These numbers may be out of date. ${error}` : error}</span>
          <button onClick={() => cache.refreshSales(chosen)}>
            {refreshing ? "Trying again…" : "Try again"}
          </button>
        </div>
      )}

      {report ? (
        <div className={data ? "report" : "report old"} aria-busy={!data}>
          <Report report={report} onOpen={onOpen} />
        </div>
      ) : (
        !error && <SalesSkeleton />
      )}
    </div>
  );
}

function Report({ report, onOpen }: { report: SalesReport; onOpen: (id: string) => void }) {
  const { years, year, months, year_total_cents, year_count, sales, undated } = report;
  if (years.length === 0 && undated.length === 0) {
    return (
      <div className="empty">
        <Icon name="photo" />
        <h2>Nothing sold yet</h2>
        <p className="muted">When you sell something, press Sold on its page. It is counted here.</p>
      </div>
    );
  }

  const unpriced = [...sales, ...undated].filter(({ price_cents }) => price_cents === null).length;
  const priced = sales.filter(({ price_cents }) => price_cents !== null).length;
  const best = Math.max(...months.map(({ total_cents }) => total_cents));

  return (
    <>
      {year !== null && (
        <div className="totals">
          <p className="total">
            <strong>{formatEuros(year_total_cents)}</strong>
            <span>{count(year_count, "item")} sold</span>
          </p>
          {priced > 1 && (
            <p className="total small">
              <strong>{formatEuros(Math.round(year_total_cents / priced))}</strong>
              <span>on average</span>
            </p>
          )}
        </div>
      )}
      {unpriced > 0 && (
        <p className="muted" role="note">
          {count(unpriced, "sale")} {unpriced === 1 ? "has" : "have"} no price:{" "}
          {unpriced === 1 ? "it counts as an item and adds" : "they count as items and add"} nothing to the total.
        </p>
      )}
      {undated.length > 0 && (
        <p className="muted" role="note">
          {count(undated.length, "sale")} {undated.length === 1 ? "has no date: it is" : "have no date: they are"} in no
          year and no total.
        </p>
      )}

      {months.length > 0 && (
        <table className="months" aria-label="Per month">
          <thead>
            <tr>
              <th>Month</th>
              <th>Items</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {months.map(({ month, count, total_cents }) => (
              <tr key={month}>
                <td>{monthName(month)}</td>
                <td>{count}</td>
                <td>
                  <div className="month-total">
                    <span className="bar" aria-hidden="true">
                      <span style={{ width: `${best > 0 ? (total_cents / best) * 100 : 0}%` }} />
                    </span>
                    <span>{formatEuros(total_cents)}</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {sales.length > 0 && <SaleList title={`Sold in ${year}`} sales={sales} onOpen={onOpen} />}
      {undated.length > 0 && <SaleList title="No date" sales={undated} onOpen={onOpen} />}
    </>
  );
}

function SaleList({ title, sales, onOpen }: { title: string; sales: SoldItem[]; onOpen: (id: string) => void }) {
  return (
    <>
      <h2>{title}</h2>
      <ul className="sales-list">
        {sales.map((sale) => (
          <li key={sale.id}>
            <Link href={productPath(sale.id)} data-product={sale.id} onFollow={() => onOpen(sale.id)}>
              <span className="thumb">
                {sale.photo && (
                  <img src={photoUrl(sale.id, sale.photo, "thumb")} width={560} height={560} loading="lazy" alt="" />
                )}
              </span>
              <span className="about">
                <span className="title">{sale.title || "Untitled"}</span>
                <span className="details">
                  <span>{sale.date ? formatDay(sale.date) : "Date: not recorded"}</span>
                  <span>{sale.platform ? SALE_PLATFORM_LABELS[sale.platform] : "Platform: not recorded"}</span>
                  <span>Sold by: {sale.sold_by ?? "not recorded"}</span>
                </span>
              </span>
              <span className={sale.price_cents === null ? "price muted" : "price"}>
                {sale.price_cents === null ? "Price: not recorded" : formatEuros(sale.price_cents)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function count(number: number, noun: string): string {
  return `${number} ${noun}${number === 1 ? "" : "s"}`;
}
