import { useEffect, useState } from "react";

import { messageOf, readProduct, watchDeletion } from "./api";
import { Banner, type BannerMessage } from "./components/Banner";
import { DeleteAllDialog } from "./components/DeleteAllDialog";
import { Onboarding } from "./components/Onboarding";
import { forgetOnboarding, onboardingDone } from "./onboarding";
import { hasUnsaved, leaveQuestion, pendingSaves, whenIdle } from "./pending";
import { GuideScreen } from "./screens/Guide";
import { List } from "./screens/List";
import { NewProduct } from "./screens/New";
import { ProductScreen } from "./screens/Product";
import { Sales } from "./screens/Sales";
import { SettingsScreen } from "./screens/Settings";
import type { DeletionState, Product } from "./types";

type View =
  | { screen: "list" }
  | { screen: "new" }
  | { screen: "sales" }
  | { screen: "settings" }
  | { screen: "guide" }
  | { screen: "product"; id: string };

export function App() {
  const [view, setView] = useState<View>({ screen: "list" });
  const [product, setProduct] = useState<Product | null>(null);
  const [message, setMessage] = useState<BannerMessage>(null);
  /** Shown on every screen, as it goes on whatever the person does meanwhile. */
  const [deletion, setDeletion] = useState<DeletionState>({ phase: "idle", error: null });
  const [walkthrough, setWalkthrough] = useState(() => !onboardingDone());

  useEffect(() => watchDeletion(setDeletion), []);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (pendingSaves() > 0 || hasUnsaved()) event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  /** Leaves the screen once its saves are through, so that a failed one is still seen there. */
  const go = async (next: View) => {
    if (pendingSaves() > 0) {
      setMessage({ kind: "ok", text: "Finishing a save…" });
      await whenIdle();
      setMessage(null);
    }
    if (hasUnsaved() && !window.confirm(leaveQuestion())) return;
    setView(next);
  };

  useEffect(() => {
    if (view.screen !== "product") {
      setProduct(null);
      return;
    }
    let cancelled = false;
    readProduct(view.id)
      .then((loaded) => {
        if (cancelled) return;
        if (loaded) setProduct(loaded);
        else {
          setMessage({ kind: "err", text: "That product is gone." });
          setView({ screen: "list" });
        }
      })
      .catch((error) => {
        if (!cancelled) setMessage({ kind: "err", text: messageOf(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [view]);

  if (walkthrough) {
    return <Onboarding onDone={() => setWalkthrough(false)} />;
  }

  return (
    <>
      <header className="topbar">
        <button className="brand" onClick={() => go({ screen: "list" })}>
          Listly
        </button>
        <nav>
          <button className="link" onClick={() => go({ screen: "list" })}>
            All products
          </button>
          <button className="link" onClick={() => go({ screen: "sales" })}>
            Sales
          </button>
          <button className="link" onClick={() => go({ screen: "guide" })}>
            How it works
          </button>
          <button className="link" onClick={() => go({ screen: "settings" })}>
            Settings
          </button>
          <button className="cta" onClick={() => go({ screen: "new" })}>
            New product
          </button>
        </nav>
      </header>

      <main className="container">
        <Banner message={message} onDismiss={() => setMessage(null)} />

        <DeleteAllDialog state={deletion} />

        {view.screen === "list" && (
          <List onOpen={(id) => go({ screen: "product", id })} />
        )}

        {view.screen === "sales" && <Sales onOpen={(id) => go({ screen: "product", id })} />}

        {view.screen === "new" && (
          <NewProduct
            onCreated={(id) => setView({ screen: "product", id })}
            onCancel={() => go({ screen: "list" })}
          />
        )}

        {view.screen === "settings" && (
          <SettingsScreen onBack={() => go({ screen: "list" })} />
        )}

        {view.screen === "guide" && (
          <GuideScreen
            onBack={() => go({ screen: "list" })}
            onReplay={() => {
              forgetOnboarding();
              setWalkthrough(true);
            }}
          />
        )}

        {view.screen === "product" &&
          (product ? (
            <ProductScreen
              key={product.id}
              product={product}
              onBack={() => go({ screen: "list" })}
              onGone={() => setView({ screen: "list" })}
            />
          ) : (
            <p className="muted">Loading…</p>
          ))}
      </main>
    </>
  );
}
