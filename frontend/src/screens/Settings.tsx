import { useEffect, useRef, useState } from "react";

import { finishSignIn, loadAccountAds, messageOf, openSignIn, readSettings, refreshCategories, writeSettings } from "../api";
import { Banner, type BannerMessage } from "../components/Banner";
import { TextField } from "../components/Field";
import { FormSkeleton } from "../components/Skeleton";
import { useTitle } from "../hooks";
import { pendingSaves, setUnsaved, track } from "../pending";
import { applyTheme, currentTheme, type Theme } from "../theme";
import { PLATFORM_LABELS, type ListingPlatform, type Settings } from "../types";

const PLATFORMS: ListingPlatform[] = ["kleinanzeigen", "vinted"];
const THEMES: { value: Theme; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
];

export function SettingsScreen({ onBack }: { onBack: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  /** The same as `settings`, but readable while a save is running. */
  const shown = useRef<Settings | null>(null);
  const saved = useRef<Settings | null>(null);
  /** Saves run one after another, so that the last one is what the file keeps. */
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const [warning, setWarning] = useState<string | null>(null);
  const [message, setMessage] = useState<BannerMessage>(null);
  /** What is being done with a platform, one thing at a time as on the server. */
  const [atWork, setAtWork] = useState(false);
  const [theme, setTheme] = useState<Theme>(() => currentTheme());

  useTitle("Settings");

  const show = (next: Settings) => {
    shown.current = next;
    setSettings(next);
    setUnsaved(!isSame(next, saved.current));
  };

  useEffect(() => () => setUnsaved(false), []);

  const load = () => {
    setMessage(null);
    readSettings()
      .then((answer) => {
        saved.current = answer.settings;
        show(answer.settings);
        setWarning(answer.warning);
      })
      .catch((error) => setMessage({ kind: "err", text: messageOf(error) }));
  };
  useEffect(load, []);

  const save = async (next: Settings) => {
    show(next);
    // Leaving a field unchanged must not replace a damaged file with the defaults.
    if (isSame(next, saved.current) && pendingSaves() === 0) {
      setMessage((current) => (current?.kind === "err" ? null : current));
      return;
    }
    const done = saves.current.then(async () => {
      try {
        const answer = await writeSettings(next);
        saved.current = answer.settings;
        setWarning(answer.warning);
        show(takeOver(shown.current ?? next, next, answer.settings));
        setMessage({ kind: "ok", text: "Saved." });
      } catch (error) {
        setMessage({ kind: "err", text: `Not saved. ${messageOf(error)}` });
      }
    });
    saves.current = done;
    await track(done);
  };

  const withPlatform = async (work: () => Promise<string>) => {
    setAtWork(true);
    setMessage(null);
    try {
      setMessage({ kind: "ok", text: await work() });
    } catch (error) {
      setMessage({ kind: "err", text: messageOf(error) });
    } finally {
      setAtWork(false);
    }
  };

  const signIn = (platform: ListingPlatform) =>
    withPlatform(async () => {
      await openSignIn(platform);
      return `Sign in to ${PLATFORM_LABELS[platform]} in the browser window, then press Done here.`;
    });

  const signedIn = (platform: ListingPlatform) =>
    withPlatform(async () => {
      await finishSignIn(platform);
      return `The ${PLATFORM_LABELS[platform]} session is saved on this computer.`;
    });

  const refresh = (platform: ListingPlatform) =>
    withPlatform(async () => {
      const { count } = await refreshCategories(platform);
      return `Saved ${count} categories of ${PLATFORM_LABELS[platform]}. New prompts contain them.`;
    });

  const showAds = () =>
    withPlatform(async () => {
      await loadAccountAds();
      return "The ads are listed at the top of the page as soon as they are read.";
    });

  if (!settings) {
    return (
      <div className="narrow">
        <div className="page-head">
          <h1 tabIndex={-1}>Settings</h1>
        </div>
        {message ? (
          <div className="empty failed" role="alert">
            <span>{message.text}</span>
            <button onClick={load}>Try again</button>
          </div>
        ) : (
          <FormSkeleton />
        )}
      </div>
    );
  }

  return (
    <div className="narrow settings">
      <div className="page-head">
        <h1 tabIndex={-1}>Settings</h1>
        <button onClick={onBack}>Back</button>
      </div>

      <Banner floating message={message} onDismiss={() => setMessage(null)} />

      <Banner message={warning ? { kind: "err", text: warning } : null} />

      <section className="panel" aria-labelledby="appearance">
        <h2 id="appearance">Appearance</h2>
        <div className="filters">
          {THEMES.map((option) => (
            <button
              key={option.value}
              className="filter"
              aria-pressed={theme === option.value}
              onClick={() => setTheme(applyTheme(option.value))}
            >
              {option.label}
            </button>
          ))}
        </div>
      </section>

      <section className="panel" aria-labelledby="seller">
        <h2 id="seller">Seller</h2>
        <div className="field-grid">
          <TextField
            label="Postal code"
            hint="(pre-fills the Kleinanzeigen form)"
            value={settings.seller_postal_code ?? ""}
            onChange={(value) => show({ ...settings, seller_postal_code: value })}
            onCommit={(value) => save({ ...settings, seller_postal_code: value || null })}
          />
          <TextField
            label="City"
            value={settings.seller_city ?? ""}
            onChange={(value) => show({ ...settings, seller_city: value })}
            onCommit={(value) => save({ ...settings, seller_city: value || null })}
          />
        </div>
      </section>

      <section className="panel" aria-labelledby="publishing">
        <h2 id="publishing">Publishing</h2>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={settings.stop_before_submit}
            onChange={(event) => save({ ...settings, stop_before_submit: event.target.checked })}
          />
          Stop before submitting, so that I check the form and press the last button myself
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={settings.direct_buy}
            onChange={(event) => save({ ...settings, direct_buy: event.target.checked })}
          />
          Offer Direkt kaufen
        </label>
      </section>

      <section className="panel" aria-labelledby="sessions">
        <h2 id="sessions">Platform sessions</h2>
        <p className="muted">
          Listly posts through a Chrome window of its own. You sign in by hand once per platform,
          password, two-factor and captcha included, and the session stays on this computer. Refreshing
          the categories takes about a minute, and a browser window is open meanwhile.
        </p>

        {PLATFORMS.map((platform) => (
          <div className="platform-block" key={platform}>
            <h3>{PLATFORM_LABELS[platform]}</h3>
            <div className="actions">
              <button onClick={() => signIn(platform)} disabled={atWork}>
                Open the sign-in page
              </button>
              <button onClick={() => signedIn(platform)} disabled={atWork}>
                Done, save the session
              </button>
              <button onClick={() => refresh(platform)} disabled={atWork}>
                Refresh categories
              </button>
            </div>
          </div>
        ))}
      </section>

      <section className="panel danger-zone" aria-labelledby="delete-all">
        <h2 id="delete-all">Delete all Kleinanzeigen ads</h2>
        <p className="muted">
          Clears the whole shared account, also of ads that were not created with Listly. First you see the full list,
          and nothing is deleted before you type the number of ads. Products, texts and photos stay in Listly.
        </p>
        <button className="danger" onClick={showAds} disabled={atWork}>
          Show all ads
        </button>
      </section>
    </div>
  );
}

function isSame(a: Settings, b: Settings | null): boolean {
  return b !== null && (Object.keys(b) as (keyof Settings)[]).every((key) => a[key] === b[key]);
}

/** The saved values, except where the person has typed something else in the meantime. */
function takeOver(current: Settings, sent: Settings, stored: Settings): Settings {
  const keys = Object.keys(stored) as (keyof Settings)[];
  const newer = keys.filter((key) => current[key] !== sent[key]).map((key) => [key, current[key]]);
  return { ...stored, ...Object.fromEntries(newer) };
}
