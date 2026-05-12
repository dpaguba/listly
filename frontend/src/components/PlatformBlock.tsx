import { PLATFORM_LABELS, PUBLISHING_HINT, type Listing, type ListingPlatform } from "../types";
import { ListingStatusPill } from "./StatusPill";

interface PlatformBlockProps {
  platform: ListingPlatform;
  listing: Listing | undefined;
}

export function PlatformBlock({ platform, listing }: PlatformBlockProps) {
  const url = listing?.external_url;
  return (
    <div className="platform-block">
      <div className="row">
        <h3>{PLATFORM_LABELS[platform]}</h3>
        <ListingStatusPill status={listing?.status} />
        <div className="spacer" />
        <span className="muted">{PUBLISHING_HINT}</span>
        <button disabled>Open the form, filled in</button>
        <button className="primary" disabled>
          Publish automatically
        </button>
      </div>
      {listing?.error && <div className="error">{listing.error}</div>}
      {url && (
        <div className="muted listing-link">
          {/^https?:\/\//i.test(url) ? (
            <a className="link-out" href={url} target="_blank" rel="noreferrer">
              {url}
            </a>
          ) : (
            url
          )}
        </div>
      )}
    </div>
  );
}
