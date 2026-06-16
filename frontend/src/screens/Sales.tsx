import { useEffect, useState } from "react";

import { messageOf, photoUrl, readSales, watchProducts } from "../api";
import { Banner, type BannerMessage } from "../components/Banner";
import { formatDay, monthName } from "../dates";
import { formatEuros } from "../money";
import { SALE_PLATFORM_LABELS, type SalesReport, type SoldItem } from "../types";

interface SalesProps {
  onOpen: (id: string) => void;
}

export function Sales({ onOpen }: SalesProps) {
  /** Null is the newest year with sales, which the server knows. */
  const [chosen, setChosen] = useState<number | null>(null);
  const [report, setReport] = useState<SalesReport | null>(null);
  const [message, setMessage] = useState<BannerMessage>(null);

  useEffect(() => {
    let latest = 0;
    const load = () => {
      const started = ++latest;
      readSales(chosen ?? undefined)
        .then((loaded) => {
          if (started !== latest) return;
          setReport(loaded);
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
  }, [chosen]);

  return (
    <>
      <h1>Sales</h1>
      <Banner message={message} onDismiss={() => setMessage(null)} />
      {report ? <Report report={report} onYear={setChosen} onOpen={onOpen} /> : !message && <p className="muted">Loading…</p>}
    </>
  );
}

function Report({ report, onYear, onOpen }: { report: SalesReport; onYear: (year: number) => void; onOpen: (id: string) => void }) {
  const { years, year, months, year_total_cents, year_count, sales, undated } = report;
  if (years.length === 0 && undated.length === 0) return <p className="muted">Nothing sold yet.</p>;

  const unpriced = [...sales, ...undated].filter(({ price_cents }) => price_cents === null).length;

  return (
    <>
      <div className="toolbar">
        {years.map((each) => (
          <button
            key={each}
            className={each === year ? "selected" : undefined}
            aria-pressed={each === year}
            onClick={() => onYear(each)}
          >
            {each}
          </button>
        ))}
      </div>

      {year !== null && (
        <p className="sales-total">
          <strong>{formatEuros(year_total_cents)}</strong>
          <span className="muted">{count(year_count, "item")} sold</span>
        </p>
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
        <table className="sales-table" aria-label="Per month">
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
                <td>{formatEuros(total_cents)}</td>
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
            <button onClick={() => onOpen(sale.id)}>
              <span className="thumb">{sale.photo && <img src={photoUrl(sale.id, sale.photo)} loading="lazy" alt="" />}</span>
              <span className="about">
                <span className="title">{sale.title || "Untitled"}</span>
                <span className="details">
                  <span>{sale.date ? formatDay(sale.date) : "Date: not recorded"}</span>
                  <span>{sale.platform ? SALE_PLATFORM_LABELS[sale.platform] : "Platform: not recorded"}</span>
                  <span>Sold by: {sale.sold_by ?? "not recorded"}</span>
                </span>
              </span>
              <span className="price">
                {sale.price_cents === null ? "Price: not recorded" : formatEuros(sale.price_cents)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function count(number: number, noun: string): string {
  return `${number} ${noun}${number === 1 ? "" : "s"}`;
}
