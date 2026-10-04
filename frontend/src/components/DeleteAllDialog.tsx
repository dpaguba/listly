import { useEffect, useRef, useState } from "react";

import { deleteAccountAds, dismissDeletion, messageOf, stopDeletion } from "../api";
import type { AccountAd, DeletionState } from "../types";
import { TextField } from "./Field";
import { ProgressBar } from "./ProgressBar";

type Phase<Name extends DeletionState["phase"]> = Extract<DeletionState, { phase: Name }>;

/** Deletes all ads of the shared Kleinanzeigen account: the list, the typed number, the progress
 * and the result. It shows what the server says, so it survives a reload. */
export function DeleteAllDialog({ state }: { state: DeletionState }) {
  const panel = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const { phase } = state;

  // It opens at the top of the page, while the button is at the bottom of the settings.
  useEffect(() => {
    setError(null);
    if (phase !== "idle") panel.current?.focus();
  }, [phase]);

  const tell = async (request: Promise<unknown>) => {
    setError(null);
    try {
      await request;
    } catch (failure) {
      setError(messageOf(failure));
    }
  };
  const close = () => tell(dismissDeletion());

  if (state.phase === "idle" && !state.error) return null;
  return (
    <div
      ref={panel}
      className="panel delete-all"
      role="dialog"
      aria-label="Delete all Kleinanzeigen ads"
      tabIndex={-1}
    >
      <h2>Delete all Kleinanzeigen ads</h2>
      {state.phase === "idle" && (
        <>
          <p>The ads could not be read, and nothing was deleted. {state.error}</p>
          <button onClick={close}>Close</button>
        </>
      )}
      {state.phase === "listing" && (
        <p role="status">Reading the ads in the browser window. Nothing is deleted yet.</p>
      )}
      {state.phase === "listed" && (
        <Confirmation
          // A new list has to be confirmed again.
          key={state.ads.map(({ adId }) => adId).join()}
          state={state}
          onDelete={(count) => tell(deleteAccountAds(count, state.ads.map(({ adId }) => adId)))}
          onCancel={close}
        />
      )}
      {state.phase === "running" && <Progress state={state} onStop={() => tell(stopDeletion())} />}
      {state.phase === "finished" && <Result state={state} onClose={close} />}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

function Confirmation({
  state: { ads, changed },
  onDelete,
  onCancel,
}: {
  state: Phase<"listed">;
  onDelete: (count: number) => Promise<void>;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [starting, setStarting] = useState(false);

  const deletable = ads.filter((ad) => ad.deletable);
  const others = ads.filter((ad) => !ad.deletable);

  if (deletable.length === 0) {
    return (
      <>
        <p>
          There are no ads {others.length > 0 && "that Listly can delete "}in the Kleinanzeigen account, so there is
          nothing to delete.
        </p>
        <Undeletable ads={others} />
        <button onClick={onCancel}>Close</button>
      </>
    );
  }

  const right = typed.trim() === String(deletable.length);
  const start = async () => {
    setStarting(true);
    await onDelete(deletable.length);
    setStarting(false);
  };

  return (
    <>
      {changed && (
        <p className="error" role="alert">
          The ads in the account changed in the meantime, so nothing was deleted. This is the new list.
        </p>
      )}
      <p>
        This deletes every ad of the whole shared account, also those that were not created with Listly. It cannot be
        undone. Tell the other person before you start.
      </p>
      <p className="muted">
        Products, texts and photos stay in Listly. The products found below are marked as not listed on Kleinanzeigen. If
        one was not found, press Taken down on its page yourself after the deletion.
      </p>
      <AdList ads={deletable} />
      <Undeletable ads={others} />
      <TextField
        label={`To delete all ${deletable.length}, type their number`}
        inputMode="numeric"
        value={typed}
        onChange={setTyped}
      />
      {typed.trim() && !right && <p className="muted">That is not the number of ads in the list.</p>}
      <div className="actions">
        <button className="danger solid" onClick={start} disabled={!right || starting}>
          Delete all ads
        </button>
        <button onClick={onCancel} disabled={starting}>
          Cancel
        </button>
      </div>
    </>
  );
}

function Undeletable({ ads }: { ads: AccountAd[] }) {
  if (ads.length === 0) return null;
  const heading = "Listly cannot delete these, remove them on Kleinanzeigen";
  return (
    <section aria-label={heading}>
      <p>{heading}:</p>
      <ul>
        {ads.map(({ adId, title, state }) => (
          <li key={adId}>
            {title} <span className="muted">({state})</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Progress({ state: { total, deleted, stopping }, onStop }: { state: Phase<"running">; onStop: () => void }) {
  return (
    <>
      <p role="status">
        <strong>
          {deleted} of {total} deleted
        </strong>
      </p>
      <ProgressBar label="Deleted ads" value={deleted} max={total} />
      <p className="muted">
        Leave the browser window alone. Closing it stops the deletion too, but then the current ad has to be checked by
        hand.
      </p>
      <button onClick={onStop} disabled={stopping}>
        {stopping ? "Stopping after this ad…" : "Stop"}
      </button>
    </>
  );
}

function Result({ state, onClose }: { state: Phase<"finished">; onClose: () => void }) {
  const { total, deleted, failed, stopped, error } = state;
  const unknown = deleted.filter(({ product }) => !product);
  return (
    <>
      <p role="status">
        <strong>
          {deleted.length} of {total} deleted
        </strong>
        {stopped && ". Stopped before the next ad."}
      </p>
      {error && (
        <p className="error" role="alert">
          {error} Nothing was deleted.
        </p>
      )}
      {failed && (
        <p className="error" role="alert">
          Stopped at &quot;{failed.ad.title}&quot;. {failed.error}
        </p>
      )}
      {unknown.length > 0 && (
        <p>No product was found for {unknown.length} of them. If one is in Listly, press Taken down on its page.</p>
      )}
      {deleted.length > 0 && <AdList ads={deleted} deleted />}
      <button onClick={onClose}>Close</button>
    </>
  );
}

function AdList({ ads, deleted = false }: { ads: AccountAd[]; deleted?: boolean }) {
  return (
    <div className="ad-list">
      <table>
        <thead>
          <tr>
            <th>{deleted ? "Deleted ad" : "Ad"}</th>
            {!deleted && <th>State</th>}
            <th>Product in Listly</th>
          </tr>
        </thead>
        <tbody>
          {ads.map(({ adId, title, state, product }) => (
            <tr key={adId}>
              <td>{title}</td>
              {!deleted && <td>{state}</td>}
              <td className={product ? undefined : "muted"}>
                {product ? product.title || "Untitled" : "Not found"}
                {product?.status === "sold" && <span className="muted"> (sold, stays as it is)</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
