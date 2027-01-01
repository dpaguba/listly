import { useEffect, useRef, useState } from "react";

import { countAds } from "../ads";
import { deleteAccountAds, dismissDeletion, loadAccountAds, messageOf, stopDeletion } from "../api";
import { Banner, type BannerMessage } from "../components/Banner";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Checkbox } from "../components/Field";
import { Icon } from "../components/Icon";
import { ProgressBar } from "../components/ProgressBar";
import { ProductStatusPill } from "../components/StatusPill";
import { useTitle } from "../hooks";
import type { AccountAd, DeletionState } from "../types";

type Phase<Name extends DeletionState["phase"]> = Extract<DeletionState, { phase: Name }>;

/** The ads of the shared Kleinanzeigen account. It shows what the server says, so it survives a reload. */
export function Ads({ state }: { state: DeletionState }) {
  const content = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState<BannerMessage>(null);
  const [asking, setAsking] = useState(false);
  const { phase } = state;
  const lastPhase = useRef(phase);

  useTitle("Ads");

  // The button that was pressed is gone in the next phase.
  useEffect(() => {
    if (lastPhase.current === phase) return;
    lastPhase.current = phase;
    setMessage(null);
    window.scrollTo(0, 0);
    content.current?.focus({ preventScroll: true });
  }, [phase]);

  const tell = async (request: Promise<unknown>) => {
    setMessage(null);
    try {
      await request;
    } catch (failure) {
      setMessage({ kind: "err", text: messageOf(failure) });
    }
  };

  const read = async () => {
    setAsking(true);
    await tell(loadAccountAds());
    setAsking(false);
  };

  return (
    <div className="wide ads-page">
      <div className="page-head">
        <h1 tabIndex={-1}>Ads</h1>
        {(phase === "listed" || phase === "finished") && (
          <button onClick={read} disabled={asking}>
            Read again
          </button>
        )}
      </div>

      <Banner floating message={message} onDismiss={() => setMessage(null)} />

      <div ref={content} tabIndex={-1}>
        {state.phase === "idle" && state.error && (
          <div className="empty failed" role="alert">
            <span>The ads could not be read, and nothing was deleted. {state.error}</span>
            <button onClick={read} disabled={asking}>
              Try again
            </button>
          </div>
        )}
        {((state.phase === "idle" && !state.error) || phase === "removing" || phase === "removed") && (
          <div className="empty">
            <Icon name="ads" />
            <h2>Your ads on Kleinanzeigen</h2>
            <p className="muted">Listly reads them in a Chrome window. Then you choose which ones to delete.</p>
            <button className="primary" onClick={read} disabled={asking || phase === "removing"}>
              Read the ads
            </button>
          </div>
        )}
        {state.phase === "listing" && (
          <div className="empty" role="status">
            <Icon name="ads" />
            <h2>Reading the ads…</h2>
            <p className="muted">Leave the Chrome window alone. Nothing is deleted yet.</p>
          </div>
        )}
        {state.phase === "listed" && (
          <Choice
            // A new list has to be chosen from again.
            key={state.ads.map(({ adId }) => adId).join()}
            state={state}
            onDelete={(chosen) => tell(deleteAccountAds(state.ads.map(({ adId }) => adId), chosen))}
          />
        )}
        {state.phase === "running" && <Progress state={state} onStop={() => tell(stopDeletion())} />}
        {state.phase === "finished" && <Result state={state} onClose={() => tell(dismissDeletion())} />}
      </div>
    </div>
  );
}

function Choice({
  state: { ads, changed },
  onDelete,
}: {
  state: Phase<"listed">;
  onDelete: (chosen: string[]) => Promise<void>;
}) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [starting, setStarting] = useState(false);

  const deletable = ads.filter((ad) => ad.deletable);
  const others = ads.filter((ad) => !ad.deletable);
  const sold = deletable.filter(({ product }) => product?.status === "sold");
  const choose = (some: AccountAd[]) => setChosen(new Set(some.map(({ adId }) => adId)));

  const toggle = (adId: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(adId);
    else next.delete(adId);
    setChosen(next);
  };

  const start = async () => {
    setStarting(true);
    await onDelete(deletable.map(({ adId }) => adId).filter((adId) => chosen.has(adId)));
    setStarting(false);
    setConfirming(false);
  };

  return (
    <>
      {changed && (
        <p className="banner error" role="alert">
          The ads in the account changed in the meantime, so nothing was deleted. This is the new list.
        </p>
      )}
      {deletable.length === 0 ? (
        <div className="empty">
          <Icon name="ads" />
          <h2>Nothing to delete</h2>
          <p className="muted">
            {others.length > 0
              ? "The account has no ads that Listly can delete."
              : "There are no ads in the Kleinanzeigen account."}
          </p>
        </div>
      ) : (
        <>
          <div className="ads-tools">
            <Checkbox
              checked={chosen.size === deletable.length}
              onChange={(all) => choose(all ? deletable : [])}
            >
              Select all
            </Checkbox>
            {sold.length > 0 && <button onClick={() => choose(sold)}>Select sold</button>}
            <button className="danger" onClick={() => setConfirming(true)} disabled={chosen.size === 0}>
              {chosen.size === 0 ? "Delete ads" : `Delete ${countAds(chosen.size)}`}
            </button>
          </div>
          <ul className="sales-list ad-list" aria-label="Ads">
            {deletable.map((ad) => (
              <li key={ad.adId}>
                <Checkbox className="ad-row" checked={chosen.has(ad.adId)} onChange={(on) => toggle(ad.adId, on)}>
                  <AdText ad={ad} />
                </Checkbox>
              </li>
            ))}
          </ul>
        </>
      )}
      {others.length > 0 && (
        <AdList title="Listly cannot delete these, remove them on Kleinanzeigen" ads={others} />
      )}
      {confirming && (
        <ConfirmDialog
          title={`Delete ${countAds(chosen.size)}?`}
          message={`This deletes ${countAds(chosen.size)} from your Kleinanzeigen account. It cannot be undone. If somebody else uses it too, tell them first.`}
          confirmLabel={`Delete ${countAds(chosen.size)}`}
          busy={starting}
          busyLabel="Starting…"
          onConfirm={start}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}

function Progress({ state: { total, deleted, stopping }, onStop }: { state: Phase<"running">; onStop: () => void }) {
  return (
    <div className="panel">
      <h2 role="status">
        {deleted} of {total} deleted
      </h2>
      <ProgressBar label="Deleted ads" value={deleted} max={total} />
      <p className="muted">
        Leave the Chrome window alone. If you close it, you have to check the current ad by hand.
      </p>
      <button onClick={onStop} disabled={stopping}>
        {stopping ? "Stopping after this ad…" : "Stop"}
      </button>
    </div>
  );
}

function Result({ state, onClose }: { state: Phase<"finished">; onClose: () => void }) {
  const { total, deleted, failed, stopped, error } = state;
  const unknown = deleted.filter(({ product }) => !product).length;
  return (
    <>
      <div className="panel">
        <h2 role="status">
          {deleted.length} of {total} deleted
          {stopped && ". Stopped before the next ad."}
        </h2>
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
        {unknown > 0 && (
          <p>
            No product was found for {unknown} of them. If one is in Listly, press Taken down on its page.
          </p>
        )}
        <button onClick={onClose}>Close</button>
      </div>
      {deleted.length > 0 && <AdList title="Deleted" ads={deleted} deleted />}
    </>
  );
}

function AdList({ title, ads, deleted }: { title: string; ads: AccountAd[]; deleted?: boolean }) {
  return (
    <section className="ad-section" aria-label={title}>
      <h2>{title}</h2>
      <ul className="sales-list ad-list">
        {ads.map((ad) => (
          <li key={ad.adId}>
            <div className="ad-row">
              <AdText ad={ad} deleted={deleted} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AdText({ ad: { title, state, product }, deleted = false }: { ad: AccountAd; deleted?: boolean }) {
  return (
    <>
      <span className="title">{title}</span>{" "}
      <span className="details">
        {!deleted && <span>{state}</span>}{" "}
        <span>{product ? `Product: ${product.title || "Untitled"}` : "No product found"}</span>
      </span>{" "}
      {product?.status === "sold" && <ProductStatusPill status="sold" />}
    </>
  );
}
