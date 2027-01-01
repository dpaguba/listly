import { useState } from "react";

import { PLATFORM_LABELS, type Listing, type ListingPlatform, type Progress } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { Icon } from "./Icon";
import { ListingStatusPill } from "./StatusPill";

interface PlatformBlockProps {
  platform: ListingPlatform;
  listing: Listing | undefined;
  /** What the server is doing with the product on this platform. */
  progress: Progress | null;
  /** Whether publishing makes sense at all, which it does not for a sold product. */
  canPublish: boolean;
  /** While something else is going on with the product. */
  disabled: boolean;
  /** Whether publishing here is what most likely comes next. */
  suggested?: boolean;
  onPublish: () => void;
  onConfirm: (online: boolean) => void;
  onTakenDown: () => void;
  /** Only when Listly can delete the ad itself. */
  onDeleteAd?: () => void;
}

export function PlatformBlock({
  platform,
  listing,
  progress,
  canPublish,
  disabled,
  suggested = false,
  onPublish,
  onConfirm,
  onTakenDown,
  onDeleteAd,
}: PlatformBlockProps) {
  const [askTakenDown, setAskTakenDown] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const name = PLATFORM_LABELS[platform];
  const status = listing?.status;
  const url = listing?.external_url;
  const publishable = canPublish && (!status || status === "pending" || status === "failed");

  return (
    <section className={`platform-block ${status ?? ""}`} aria-label={name} tabIndex={-1}>
      <div className="platform-head">
        <h3>{name}</h3>
        <ListingStatusPill status={status} />
        {publishable && (
          <button className={suggested ? "primary" : undefined} onClick={onPublish} disabled={disabled}>
            Publish
          </button>
        )}
        {status === "published" && (
          <button onClick={() => setAskTakenDown(true)} disabled={disabled}>
            Taken down
          </button>
        )}
      </div>

      {!publishable && !progress && (!status || status === "pending" || status === "failed") && (
        <p className="muted">Not listed</p>
      )}

      {status === "check" && (
        <div className="platform-question">
          <p>Look on {name}: is the listing there?</p>
          <div className="actions">
            <button onClick={() => onConfirm(true)} disabled={disabled}>
              It is online
            </button>
            <button onClick={() => onConfirm(false)} disabled={disabled}>
              It is not online
            </button>
          </div>
        </div>
      )}

      {onDeleteAd && (
        <button className="danger" onClick={() => setAskDelete(true)} disabled={disabled}>
          Delete the ad
        </button>
      )}

      {onDeleteAd && askDelete && (
        <ConfirmDialog
          title="Delete the ad?"
          message={`Listly deletes the ad on ${name}, in the account signed in on this computer. It cannot be undone.`}
          confirmLabel="Yes, delete"
          onConfirm={() => {
            setAskDelete(false);
            onDeleteAd();
          }}
          onCancel={() => setAskDelete(false)}
        />
      )}

      {status === "published" && askTakenDown && (
        <ConfirmDialog
          title={`Taken down from ${name}?`}
          message={`Is the listing gone from ${name}? Listly does not remove it there. After this, the product can be published again.`}
          confirmLabel="Yes, it is gone"
          onConfirm={() => {
            setAskTakenDown(false);
            onTakenDown();
          }}
          onCancel={() => setAskTakenDown(false)}
        />
      )}

      {progress && (
        <div className={PROGRESS_CLASSES[progress.state]} role={progress.state === "error" ? "alert" : "status"}>
          {progress.text}
        </div>
      )}
      {listing?.error && <div className={status === "published" ? "muted" : "error"}>{listing.error}</div>}
      {url &&
        (/^https?:\/\//i.test(url) ? (
          <a className="listing-link" href={url} target="_blank" rel="noreferrer">
            <span>Open the listing</span>
            <Icon name="external" />
          </a>
        ) : (
          <span className="listing-link muted">{url}</span>
        ))}
    </section>
  );
}

const PROGRESS_CLASSES: Record<Progress["state"], string> = {
  working: "working",
  waiting: "success-msg",
  error: "error",
};
