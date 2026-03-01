import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";

import { messageOf, readProduct } from "./api";
import { Banner, type BannerMessage } from "./components/Banner";
import { Onboarding } from "./components/Onboarding";
import { forgetOnboarding, onboardingDone } from "./onboarding";
import { pendingSaves, whenIdle } from "./pending";
import { GuideScreen } from "./screens/Guide";
import { List } from "./screens/List";
import { NewProduct } from "./screens/New";
import { ProductScreen } from "./screens/Product";
import { SettingsScreen } from "./screens/Settings";
import type { Product } from "./types";

type View =
  | { screen: "list" }
  | { screen: "new" }
  | { screen: "settings" }
  | { screen: "guide" }
  | { screen: "product"; id: string };

export function App() {
  const [view, setView] = useState<View>({ screen: "list" });
  const [product, setProduct] = useState<Product | null>(null);
  const [message, setMessage] = useState<BannerMessage>(null);
  const [walkthrough, setWalkthrough] = useState(() => !onboardingDone());

  useEffect(() => {
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      if (pendingSaves() === 0) return;
      event.preventDefault();
      setMessage({ kind: "ok", text: "Finishing a save before closing…" });
      await whenIdle();
      await getCurrentWindow().destroy();
    });
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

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
        <button className="brand" onClick={() => setView({ screen: "list" })}>
          Listly
        </button>
        <nav>
          <button className="link" onClick={() => setView({ screen: "list" })}>
            All products
          </button>
          <button className="link" onClick={() => setView({ screen: "guide" })}>
            How it works
          </button>
          <button className="link" onClick={() => setView({ screen: "settings" })}>
            Settings
          </button>
          <button className="cta" onClick={() => setView({ screen: "new" })}>
            New product
          </button>
        </nav>
      </header>

      <main className="container">
        <Banner message={message} onDismiss={() => setMessage(null)} />

        {view.screen === "list" && (
          <List onOpen={(id) => setView({ screen: "product", id })} />
        )}

        {view.screen === "new" && (
          <NewProduct
            onCreated={(id) => setView({ screen: "product", id })}
            onCancel={() => setView({ screen: "list" })}
          />
        )}

        {view.screen === "settings" && (
          <SettingsScreen onBack={() => setView({ screen: "list" })} />
        )}

        {view.screen === "guide" && (
          <GuideScreen
            onBack={() => setView({ screen: "list" })}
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
              onBack={() => setView({ screen: "list" })}
              onGone={() => setView({ screen: "list" })}
            />
          ) : (
            <p className="muted">Loading…</p>
          ))}
      </main>
    </>
  );
}
