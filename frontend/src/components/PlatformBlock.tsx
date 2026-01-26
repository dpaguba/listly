import { openUrl } from "@tauri-apps/plugin-opener";

import { PLATFORM_LABELS, type Listing, type ListingPlatform } from "../types";
import { ListingStatusPill } from "./StatusPill";

interface PlatformBlockProps {
  platform: ListingPlatform;
  listing: Listing | undefined;
  canPublish: boolean;
  busy: boolean;
  onOpenForm: () => void;
  onAutoSubmit: () => void;
}

export function PlatformBlock({
  platform,
  listing,
  canPublish,
  busy,
  onOpenForm,
  onAutoSubmit,
}: PlatformBlockProps) {
  return (
    <div className="platform-block">
      <div className="row">
        <h3>{PLATFORM_LABELS[platform]}</h3>
        <ListingStatusPill status={listing?.status} />
        <div className="spacer" />
        <button onClick={onOpenForm} disabled={!canPublish || busy}>
          Open the form, filled in
        </button>
        <button className="primary" onClick={onAutoSubmit} disabled={!canPublish || busy}>
          Publish automatically
        </button>
      </div>
      {listing?.error && <div className="error">{listing.error}</div>}
      {listing?.external_url && (
        <div className="muted listing-link">
          <button className="link-out" onClick={() => openUrl(listing.external_url!)}>
            {listing.external_url}
          </button>
        </div>
      )}
    </div>
  );
}
