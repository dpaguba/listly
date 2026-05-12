import { useEffect, useRef, useState } from "react";

import { messageOf, readSettings, writeSettings } from "../api";
import { Banner, type BannerMessage } from "../components/Banner";
import { TextField } from "../components/Field";
import { track } from "../pending";
import { applyTheme, currentTheme, type Theme } from "../theme";
import { PLATFORM_LABELS, PUBLISHING_HINT, type ListingPlatform, type Settings } from "../types";

const PLATFORMS: ListingPlatform[] = ["kleinanzeigen", "vinted"];
const THEMES: { value: Theme; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
];

export function SettingsScreen({ onBack }: { onBack: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const saved = useRef<Settings | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [message, setMessage] = useState<BannerMessage>(null);
  const [theme, setTheme] = useState<Theme>(() => currentTheme());

  useEffect(() => {
    readSettings()
      .then((answer) => {
        saved.current = answer.settings;
        setSettings(answer.settings);
        setWarning(answer.warning);
      })
      .catch((error) => setMessage({ kind: "err", text: messageOf(error) }));
  }, []);

  const save = async (next: Settings) => {
    setSettings(next);
    // Leaving a field unchanged must not replace a damaged file with the defaults.
    if (JSON.stringify(next) === JSON.stringify(saved.current)) return;
    try {
      const answer = await track(writeSettings(next));
      saved.current = answer.settings;
      setWarning(answer.warning);
      setSettings((current) => current && takeOver(current, next, answer.settings));
      setMessage({ kind: "ok", text: "Saved." });
    } catch (error) {
      setMessage({ kind: "err", text: `Not saved. ${messageOf(error)}` });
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

      <Banner message={warning ? { kind: "err", text: warning } : null} />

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

      <h2>Publishing</h2>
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

      <h2>Platform sessions</h2>
      <p className="muted">
        Listly will post through a browser on this computer. You sign in by hand once per platform,
        password, two-factor and captcha included, and the session stays on this computer.{" "}
        {PUBLISHING_HINT}.
      </p>

      {PLATFORMS.map((platform) => (
        <div className="platform-block" key={platform}>
          <div className="row">
            <h3>{PLATFORM_LABELS[platform]}</h3>
            <div className="spacer" />
            <button disabled>Open the sign-in page</button>
            <button disabled>Done, save the session</button>
            <button disabled>Refresh categories</button>
          </div>
        </div>
      ))}
    </>
  );
}

/** The saved values, except where the person has typed something else in the meantime. */
function takeOver(current: Settings, sent: Settings, stored: Settings): Settings {
  const keys = Object.keys(stored) as (keyof Settings)[];
  const newer = keys.filter((key) => current[key] !== sent[key]).map((key) => [key, current[key]]);
  return { ...stored, ...Object.fromEntries(newer) };
}
