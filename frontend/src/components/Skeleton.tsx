import type { ReactNode } from "react";

import { BackButton } from "./BackButton";

/** The shape of what is being loaded. A screen reader hears only that it is. */
function Loading({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <>
      <p className="visually-hidden">Loading…</p>
      <div className={className} aria-hidden="true">
        {children}
      </div>
    </>
  );
}

const Bone = ({ className = "" }: { className?: string }) => <div className={`bone ${className}`} />;

const times = (count: number, each: (index: number) => ReactNode) => Array.from({ length: count }, (_, i) => each(i));

export function GridSkeleton() {
  return (
    <Loading className="grid">
      {times(10, (i) => (
        <div key={i} className="card skeleton">
          <Bone className="thumb" />
          <div className="body">
            <Bone className="line" />
            <Bone className="line short" />
          </div>
        </div>
      ))}
    </Loading>
  );
}

/** With the way back, as reading may take long. */
export function ProductSkeleton({ onBack }: { onBack: () => void }) {
  return (
    <div className="product-page">
      <div className="product-head">
        <BackButton onClick={onBack} />
        <p className="visually-hidden">Loading…</p>
        <Bone className="title-line" />
      </div>
      <div className="gallery" aria-hidden="true">
        <Bone className="gallery-first" />
        <div className="gallery-rest">{times(6, (i) => <Bone key={i} className="gallery-tile" />)}</div>
      </div>
      <div className="product-side" aria-hidden="true">
        <Bone className="block" />
        <Bone className="block tall" />
      </div>
      <div className="product-text" aria-hidden="true">
        <Bone className="block tall" />
      </div>
    </div>
  );
}

export function SalesSkeleton() {
  return (
    <Loading>
      <div className="totals">
        <Bone className="total-line" />
        <Bone className="total-line small" />
      </div>
      <Bone className="block tall" />
      <ul className="sales-list">
        {times(5, (i) => (
          <li key={i} className="row">
            <Bone className="thumb" />
            <div className="about">
              <Bone className="line" />
              <Bone className="line short" />
            </div>
          </li>
        ))}
      </ul>
    </Loading>
  );
}

/** Stands where the years will be, so that the page does not move. */
export function YearsSkeleton() {
  return (
    <div className="filters" aria-hidden="true">
      <Bone className="chip" />
      <Bone className="chip" />
    </div>
  );
}

export function FormSkeleton() {
  return (
    <Loading>
      {times(3, (i) => <Bone key={i} className="block" />)}
    </Loading>
  );
}
