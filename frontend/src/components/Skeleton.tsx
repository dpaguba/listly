import type { ReactNode } from "react";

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

export function ProductSkeleton() {
  return (
    <Loading className="product-page">
      <div className="product-head">
        <Bone className="line title-line" />
      </div>
      <div className="gallery">
        <Bone className="gallery-first" />
        <div className="gallery-rest">{times(6, (i) => <Bone key={i} className="gallery-tile" />)}</div>
      </div>
      <div className="product-side">
        <Bone className="block" />
        <Bone className="block tall" />
      </div>
      <div className="product-text">
        <Bone className="block tall" />
      </div>
    </Loading>
  );
}

export function SalesSkeleton() {
  return (
    <Loading className="sales-page">
      <Bone className="block" />
      <Bone className="block tall" />
      {times(5, (i) => <Bone key={i} className="row-line" />)}
    </Loading>
  );
}

export function FormSkeleton() {
  return (
    <Loading>
      {times(3, (i) => <Bone key={i} className="block" />)}
    </Loading>
  );
}
