import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { isSetUp, messageOf, setUp } from "../api";
import { Banner } from "../components/Banner";
import { TextField } from "../components/Field";
import { Mark } from "../components/Icon";
import { useTitle } from "../hooks";
import type { Storage } from "../storage";
import type { SetupChoice } from "../types";

const PORTAL = "https://app.notion.com/developers/connections";

type Field = "user" | "token" | "link";

const MISSING: Record<Field, string> = {
  user: "Enter your name.",
  token: "Enter the API token.",
  link: "Enter the link.",
};

/** The first screen of a new installation: who is at this computer, and where the products are kept. */
export function Setup({ onDone }: { onDone: () => void }) {
  const [storage, setStorage] = useState<Storage>("local");
  const [exists, setExists] = useState(false);
  const [values, setValues] = useState<Record<Field, string>>({ user: "", token: "", link: "" });
  const [missing, setMissing] = useState<Field[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  useTitle("Welcome");

  /** Set by a try to continue, so that the focus does not move while the person types. */
  const leadToMissing = useRef(false);
  useEffect(() => {
    if (!leadToMissing.current) return;
    leadToMissing.current = false;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [missing]);

  const field = (name: Field) => ({
    value: values[name],
    error: missing.includes(name) ? MISSING[name] : null,
    onChange(value: string) {
      setValues((current) => ({ ...current, [name]: value }));
      setMissing((current) => current.filter((other) => other !== name));
    },
  });

  const choose = (where: Storage, existing: boolean) => {
    setStorage(where);
    setExists(existing);
    setMissing([]);
    setError(null);
    // The link to a page is none to a database.
    if (existing !== exists) setValues((current) => ({ ...current, link: "" }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const needed: Field[] = storage === "local" ? ["user"] : ["user", "token", "link"];
    const empty = needed.filter((name) => !values[name].trim());
    leadToMissing.current = empty.length > 0;
    setMissing(empty);
    setError(null);
    if (empty.length > 0) return;

    const [user, token, link] = [values.user.trim(), values.token.trim(), values.link.trim()];
    const choice: SetupChoice =
      storage === "local"
        ? { kind: "local", user }
        : { kind: "notion", user, token, ...(exists ? { dataSourceId: link } : { page: link }) };
    setBusy(true);
    try {
      await setUp(choice);
      onDone();
    } catch (failure) {
      // Another tab may have been faster.
      if (await isSetUp().catch(() => false)) onDone();
      else setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="setup">
      <form ref={form} onSubmit={submit} noValidate>
        <p className="brand">
          <Mark />
          Listly
        </p>
        <h1>Welcome to Listly</h1>
        <p className="muted">
          Listly helps you sell on Kleinanzeigen and Vinted: one product, its photos and its text for both. A
          few questions before you start.
        </p>

        <TextField label="Your name" hint="(Listly notes it with each sale)" {...field("user")} />

        <fieldset>
          <legend>Where should your products be kept?</legend>
          <Choice name="storage" title="On this computer" checked={storage === "local"} onChoose={() => choose("local", exists)}>
            Right for most people. Products and photos stay in a folder on this computer, and no account is needed.
          </Choice>
          <Choice name="storage" title="In Notion" checked={storage === "notion"} onChoose={() => choose("notion", exists)}>
            For two people who share one list, each on their own computer. Needs a Notion account and a few more steps.
          </Choice>
          <p className="muted setup-note">Listly cannot move products from one to the other later.</p>
        </fieldset>

        {storage === "notion" && (
          <>
            <fieldset>
              <legend>Is there a Listly database in Notion already?</legend>
              <Choice name="database" title="No, create one" checked={!exists} onChoose={() => choose("notion", false)} />
              <Choice name="database" title="Yes, it was set up already" checked={exists} onChoose={() => choose("notion", true)} />
            </fieldset>

            {exists ? (
              <p>
                Ask the person who set it up for the API token and the data source ID. Everyone uses the same two
                values, but each needs a different name above: Listly uses it to tell who is publishing.
              </p>
            ) : (
              <ol className="ai-steps setup-steps">
                <li>
                  <p>In Notion, create an empty page called Listly and copy its link.</p>
                </li>
                <li>
                  <p>
                    Open{" "}
                    <a href={PORTAL} target="_blank" rel="noreferrer">
                      Notion's Developer portal
                    </a>
                    . Press New connection, name it Listly, choose API token and create it.
                  </p>
                </li>
                <li>
                  <p>On the Configuration tab, copy the API token. The connection has to read, update and insert content.</p>
                </li>
                <li>
                  <p>On the Content access tab, press Edit access and select the Listly page.</p>
                </li>
              </ol>
            )}

            <TextField label="API token" type="password" {...field("token")} />
            <TextField
              label={exists ? "Data source ID or link of the database" : "Link to the Listly page"}
              {...field("link")}
            />
            <p className="muted setup-note">The token is saved on this computer only. Treat it like a password.</p>
          </>
        )}

        <Banner message={error ? { kind: "err", text: error } : null} />

        {/* Not `disabled`, which would take the focus away. */}
        <button className="primary" aria-disabled={busy}>
          {!busy ? "Continue" : storage === "notion" ? "Asking Notion…" : "One moment…"}
        </button>
      </form>
    </main>
  );
}

interface ChoiceProps {
  name: string;
  title: string;
  checked: boolean;
  onChoose: () => void;
  children?: ReactNode;
}

function Choice({ name, title, checked, onChoose, children }: ChoiceProps) {
  return (
    <label className="choice">
      <input type="radio" name={name} checked={checked} onChange={onChoose} />
      <span>
        <strong>{title}</strong>
        {children && <span className="muted"> {children}</span>}
      </span>
    </label>
  );
}
