import { useEffect, useState } from "react";

import {
  finishPlatformLogin,
  messageOf,
  openPlatformLogin,
  readSettings,
  scrapeCategories,
  writeSettings,
} from "../api";
import { Banner, type BannerMessage } from "../components/Banner";
import { TextField } from "../components/Field";
import { applyTheme, currentTheme, type Theme } from "../theme";
import { PLATFORM_LABELS, type ListingPlatform, type Settings } from "../types";

const PLATFORMS: ListingPlatform[] = ["kleinanzeigen", "vinted"];
const THEMES: { value: Theme; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
];

export function SettingsScreen({ onBack }: { onBack: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [message, setMessage] = useState<BannerMessage>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(() => currentTheme());

  useEffect(() => {
    readSettings()
      .then(setSettings)
      .catch((error) => setMessage({ kind: "err", text: messageOf(error) }));
  }, []);

  const save = async (next: Settings) => {
    try {
      setSettings(await writeSettings(next));
      setMessage({ kind: "ok", text: "Saved." });
    } catch (error) {
      setMessage({ kind: "err", text: messageOf(error) });
    }
  };

  const run = async (key: string, work: () => Promise<void>, done: string) => {
    setBusy(key);
    setMessage(null);
    try {
      await work();
      setMessage({ kind: "ok", text: done });
    } catch (error) {
      setMessage({ kind: "err", text: messageOf(error) });
    } finally {
      setBusy(null);
    }
  };

  if (!settings) {
    return (
      <>
        <h1>Settings</h1>
        <Banner message={message} onDismiss={() => setMessage(null)} />
        <p className="muted">Loading…</p>
      </>
    );
  }

  return (
    <>
      <div className="row editor-header">
        <h1 className="editor-title">Settings</h1>
        <div className="spacer" />
        <button onClick={onBack}>Back</button>
      </div>

      <Banner message={message} onDismiss={() => setMessage(null)} />

      <h2>Appearance</h2>
      <div className="toolbar">
        {THEMES.map((option) => (
          <button
            key={option.value}
            className={theme === option.value ? "selected" : undefined}
            aria-pressed={theme === option.value}
            onClick={() => setTheme(applyTheme(option.value))}
          >
            {option.label}
          </button>
        ))}
      </div>

      <h2>Seller</h2>
      <div className="cols-3">
        <TextField
          label="Postal code"
          hint="(pre-fills the Kleinanzeigen form)"
          value={settings.seller_postal_code ?? ""}
          onChange={(value) => setSettings({ ...settings, seller_postal_code: value })}
          onCommit={(value) => save({ ...settings, seller_postal_code: value || null })}
        />
        <TextField
          label="City"
          value={settings.seller_city ?? ""}
          onChange={(value) => setSettings({ ...settings, seller_city: value })}
          onCommit={(value) => save({ ...settings, seller_city: value || null })}
        />
        <TextField
          label="Default currency"
          value={settings.default_currency}
          onChange={(value) => setSettings({ ...settings, default_currency: value })}
          onCommit={(value) => save({ ...settings, default_currency: value || "EUR" })}
        />
      </div>

      <h2>Platform sessions</h2>
      <p className="muted">
        Listly posts through your own browser profile. Sign in by hand once per platform: password,
        two-factor and captcha included. The profile is saved on this machine and reused.
      </p>

      {PLATFORMS.map((platform) => (
        <div className="platform-block" key={platform}>
          <div className="row">
            <h3>{PLATFORM_LABELS[platform]}</h3>
            <div className="spacer" />
            <button
              disabled={busy !== null}
              onClick={() =>
                run(
                  `open-${platform}`,
                  () => openPlatformLogin(platform),
                  "The browser is open. Sign in there, then press Done.",
                )
              }
            >
              {busy === `open-${platform}` ? "Opening…" : "Open the sign-in page"}
            </button>
            <button
              disabled={busy !== null}
              onClick={() =>
                run(
                  `close-${platform}`,
                  () => finishPlatformLogin(platform),
                  "Session saved.",
                )
              }
            >
              Done, save the session
            </button>
            <button
              disabled={busy !== null}
              onClick={() =>
                run(
                  `scrape-${platform}`,
                  async () => void (await scrapeCategories(platform)),
                  "Category tree refreshed. New prompts will offer real category paths.",
                )
              }
            >
              {busy === `scrape-${platform}` ? "Reading categories…" : "Refresh categories"}
            </button>
          </div>
        </div>
      ))}
    </>
  );
}
