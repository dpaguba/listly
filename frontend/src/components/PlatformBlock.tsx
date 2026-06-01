import { useState } from "react";

import { PLATFORM_LABELS, type Listing, type ListingPlatform, type Progress } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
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
  /** From the settings. Null until they are known. */
  stopBeforeSubmit: boolean | null;
  onPublish: () => void;
  onConfirm: (online: boolean) => void;
  onTakenDown: () => void;
}

export function PlatformBlock({
  platform,
  listing,
  progress,
  canPublish,
  disabled,
  stopBeforeSubmit,
  onPublish,
  onConfirm,
  onTakenDown,
}: PlatformBlockProps) {
  const [askTakenDown, setAskTakenDown] = useState(false);
  const name = PLATFORM_LABELS[platform];
  const status = listing?.status;
  const url = listing?.external_url;
  const publishable = canPublish && (!status || status === "pending" || status === "failed");

  return (
    <div className="platform-block">
      <div className="row">
        <h3>{name}</h3>
        <ListingStatusPill status={status} />
        <div className="spacer" />
        {publishable && (
          <>
            {stopBeforeSubmit !== null && (
              <span className="muted">
                {stopBeforeSubmit
                  ? "Listly fills in the form, you check it and submit it"
                  : "Listly fills in the form and submits it"}
              </span>
            )}
            <button className="primary" onClick={onPublish} disabled={disabled}>
              Publish
            </button>
          </>
        )}
        {status === "check" && (
          <>
            <span>Look on {name}: is the listing there?</span>
            <button onClick={() => onConfirm(true)} disabled={disabled}>
              It is online
            </button>
            <button onClick={() => onConfirm(false)} disabled={disabled}>
              It is not online
            </button>
          </>
        )}
        {status === "published" && !askTakenDown && (
          <button onClick={() => setAskTakenDown(true)} disabled={disabled}>
            Taken down
          </button>
        )}
      </div>

      {status === "published" && askTakenDown && (
        <ConfirmDialog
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

const PROGRESS_CLASSES: Record<Progress["state"], string> = {
  working: "muted",
  waiting: "success-msg",
  error: "error",
};
