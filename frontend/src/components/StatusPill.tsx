import {
  LISTING_STATUS_LABELS,
  STATUS_LABELS,
  type ListingStatus,
  type ProductStatus,
} from "../types";

export function ProductStatusPill({ status }: { status: ProductStatus }) {
  return <span className={`pill ${status}`}>{STATUS_LABELS[status]}</span>;
}

export function ListingStatusPill({ status }: { status: ListingStatus | undefined }) {
  if (!status || status === "pending") return null;
  return <span className={`pill ${status}`}>{LISTING_STATUS_LABELS[status]}</span>;
}
