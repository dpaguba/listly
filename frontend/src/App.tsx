import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { watchDeletion } from "./api";
import { CacheProvider, createCache } from "./cache";
import { Banner, type BannerMessage } from "./components/Banner";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { DeletionNotice } from "./components/DeletionNotice";
import { Icon, Mark, type IconName } from "./components/Icon";
import { Link } from "./components/Link";
import { Onboarding } from "./components/Onboarding";
import { forgetOnboarding, onboardingDone } from "./onboarding";
import { hasUnsaved, leaveQuestion, pendingSaves, setLeaving, whenIdle } from "./pending";
import { goBack, navigate, scrollOf, setGuard, usePlace, type Place } from "./router";
import { productPath, routeOf } from "./routes";
import { Ads } from "./screens/Ads";
import { GuideScreen } from "./screens/Guide";
import { List } from "./screens/List";
import { NewProduct } from "./screens/New";
import { ProductPage } from "./screens/ProductPage";
import { Sales } from "./screens/Sales";
import { SettingsScreen } from "./screens/Settings";
import type { DeletionState } from "./types";

/** `short` is shown where the full label does not fit. */
const NAVIGATION: { path: string; label: string; short?: string; icon: IconName }[] = [
  { path: "/", label: "Products", icon: "grid" },
  { path: "/sales", label: "Sales", icon: "chart" },
  { path: "/ads", label: "Ads", icon: "ads" },
  { path: "/guide", label: "How it works", short: "Guide", icon: "help" },
  { path: "/settings", label: "Settings", icon: "settings" },
];

export function App() {
  const place = usePlace();
  const route = routeOf(place.path);
  const [cache] = useState(createCache);
  const [message, setMessage] = useState<BannerMessage>(null);
  /** Shown on every screen, as it goes on whatever the person does meanwhile. */
  const [deletion, setDeletion] = useState<DeletionState>({ phase: "idle", error: null });
  /** Asked before a screen with input that is not saved is left. */
  const [question, setQuestion] = useState<string | null>(null);
  const answer = useRef<((leave: boolean) => void) | null>(null);
  const [walkthrough, setWalkthrough] = useState(() => !onboardingDone());

  useEffect(() => watchDeletion(setDeletion), []);

  useEffect(() => {
    const blocked = () => pendingSaves() > 0 || hasUnsaved();
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (blocked()) event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    const removeGuard = setGuard({
      blocked,
      /** Waits until the saves of the screen are through, so that a failed one is still seen there. */
      async ask(stillWanted) {
        if (pendingSaves() > 0) {
          setMessage({ kind: "ok", text: "Finishing a save…" });
          await whenIdle();
          setMessage(null);
        }
        if (!stillWanted()) return false;
        if (!hasUnsaved()) return true;
        // A newer wish takes the place of the one that was asked about, whose answer is then no.
        answer.current?.(false);
        setLeaving(true);
        setQuestion(leaveQuestion());
        return new Promise((resolve) => {
          answer.current = resolve;
        });
      },
    });
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      removeGuard();
    };
  }, []);

  const decide = (leave: boolean) => {
    setQuestion(null);
    if (!leave) setLeaving(false);
    answer.current?.(leave);
    answer.current = null;
  };
  // The screen may be gone without an answer, for example because its product was deleted.
  useEffect(() => decide(false), [place.path, place.key]);

  useArrival(place);

  if (walkthrough) {
    return <Onboarding onDone={() => setWalkthrough(false)} />;
  }

  const open = (id: string) => void navigate(productPath(id));
  const back = () => void goBack("/");

  return (
    <CacheProvider value={cache}>
      <a
        className="skip"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.querySelector("main")?.focus();
        }}
      >
        Skip to the content
      </a>
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Listly, to all products">
          <Mark />
          Listly
        </Link>
        <nav aria-label="Main">
          {NAVIGATION.map(({ path, label, short, icon }) => (
            <Link key={path} href={path} aria-current={path === place.path ? "page" : undefined}>
              <Icon name={icon} />
              <span className={short && "long"}>{label}</span>
              {short && (
                <span className="short" aria-hidden="true">
                  {short}
                </span>
              )}
            </Link>
          ))}
        </nav>
        <Link className="btn primary cta" href="/new" aria-current={route.screen === "new" ? "page" : undefined}>
          <Icon name="plus" />
          New product
        </Link>
      </header>

      <main id="main" className="container" tabIndex={-1}>
        <Banner floating message={message} onDismiss={() => setMessage(null)} />

        {question && (
          <ConfirmDialog
            title="Leave this page?"
            message={question}
            confirmLabel="Leave"
            cancelLabel="Stay"
            onConfirm={() => decide(true)}
            onCancel={() => decide(false)}
          />
        )}

        <DeletionNotice state={deletion} onAds={route.screen === "ads"} />

        {route.screen === "list" && <List onOpen={open} />}

        {route.screen === "sales" && <Sales onOpen={open} />}

        {route.screen === "ads" && <Ads state={deletion} />}

        {route.screen === "new" && (
          <NewProduct
            onCreated={(id) => void navigate(productPath(id), { replace: true, force: true })}
            onCancel={back}
          />
        )}

        {route.screen === "settings" && <SettingsScreen />}

        {route.screen === "guide" && (
          <GuideScreen
            onReplay={() => {
              forgetOnboarding();
              setWalkthrough(true);
            }}
          />
        )}

        {route.screen === "product" && (
          <ProductPage
            key={route.id}
            id={route.id}
            removingAd={deletion.phase === "removing" && deletion.product.id === route.id}
            onBack={back}
            onGone={() => void navigate("/", { replace: true, force: true })}
            onMissing={() => {
              setMessage({ kind: "err", text: "That product is gone." });
              void navigate("/", { replace: true, force: true });
            }}
          />
        )}
      </main>
    </CacheProvider>
  );
}

/** Scrolls to where the screen was left, and moves the focus into a new screen. */
function useArrival(place: Place): void {
  const last = useRef(place.path);
  useLayoutEffect(() => {
    window.scrollTo(0, scrollOf(place));
    if (last.current === place.path) return;
    last.current = place.path;
    const left = routeOf(place.previous ?? "/");
    const opened =
      place.how === "back" && left.screen === "product"
        ? document.querySelector<HTMLElement>(`[data-product="${left.id}"]`)
        : null;
    (opened ?? document.querySelector<HTMLElement>("main h1") ?? document.querySelector("main"))?.focus({
      preventScroll: true,
    });
  }, [place.path, place.key]);
}
