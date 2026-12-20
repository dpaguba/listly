import { useMemo, useState } from "react";

import { dismissDeletion } from "../api";
import type { DeletionState } from "../types";
import { Banner, type BannerMessage } from "./Banner";
import { Link } from "./Link";

/** Tells on every screen how a deletion goes on. The screen with the ads shows the deletion of many itself. */
export function DeletionNotice({ state, onAds }: { state: DeletionState; onAds: boolean }) {
  const [closed, setClosed] = useState<DeletionState | null>(null);
  // The same object while the state is the same, so that the time until it disappears goes on.
  const result = useMemo(() => resultOf(state), [state]);

  const close = () => {
    setClosed(state);
    // It is gone from this page also when the server cannot be told.
    dismissDeletion().catch(() => {});
  };

  if (state.phase === "removing") {
    return (
      <div className="notice" role="status">
        Deleting the ad for {nameOf(state.product)}…
      </div>
    );
  }

  const text = onAds ? null : manyAds(state);
  return (
    <>
      <Banner floating message={closed === state ? null : result} onDismiss={close} />
      {text && (
        <div className="notice" role="status">
          <span>{text}</span>
          <Link href="/ads">Show</Link>
        </div>
      )}
    </>
  );
}

function resultOf(state: DeletionState): BannerMessage {
  if (state.phase !== "removed") return null;
  const { product, outcome, error } = state;
  const text = `The ad for ${nameOf(product)} ${OUTCOMES[outcome ?? "failed"]}`;
  return outcome && !error ? { kind: "ok", text } : { kind: "err", text: error ? `${text} ${error}` : text };
}

const OUTCOMES = {
  deleted: "is deleted.",
  gone: "was not online any more.",
  failed: "was not deleted.",
};

function manyAds(state: DeletionState): string | null {
  switch (state.phase) {
    case "running":
      return `Deleting ads: ${state.deleted} of ${state.total} deleted`;
    case "finished":
      return `Deletion ended: ${state.deleted.length} of ${state.total} deleted`;
    case "listed":
      return state.changed ? "The ads changed, nothing was deleted" : null;
    default:
      return null;
  }
}

function nameOf({ title }: { title: string }): string {
  return `"${title || "Untitled"}"`;
}
