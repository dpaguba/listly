import { useEffect, useRef, useState } from "react";

import {
  applyClaudeDraft,
  confirmListing,
  markTakenDown,
  messageOf,
  openPhotoFolder,
  patchProduct,
  photoUrl,
  promptForProduct,
  publishProduct,
  readProduct,
  readSettings,
  recordSale,
  releaseClaim,
  removeProduct,
  saveListing,
  watchProducts,
} from "../api";
import { Banner, type BannerMessage } from "../components/Banner";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Dropdown } from "../components/Dropdown";
import { TextArea, TextField } from "../components/Field";
import { PlatformBlock } from "../components/PlatformBlock";
import { SoldDialog } from "../components/SoldDialog";
import { ProductStatusPill } from "../components/StatusPill";
import { formatDay, saleDay } from "../dates";
import { formatEuros } from "../money";
import { pendingSaves, setUnsaved, track } from "../pending";
import {
  CONDITION_LABELS,
  PLATFORM_LABELS,
  SALE_PLATFORM_LABELS,
  type Claim,
  type Condition,
  type ListingPlatform,
  type Product,
  type Sale,
  type SaleInput,
} from "../types";

const CLAUDE_URL = "https://claude.ai/new";

const CONDITION_OPTIONS = (Object.keys(CONDITION_LABELS) as Condition[]).map((value) => ({
  value,
  label: CONDITION_LABELS[value],
}));

type Busy = "prompt" | "apply" | "delete" | "listing" | null;

interface Field {
  label: string;
  /** The saved value as text. */
  read: (product: Product) => string;
  save: (id: string, text: string) => Promise<Product>;
}

const FIELDS = {
  notes: {
    label: "Notes for Claude",
    read: (product) => product.notes ?? "",
    save: (id, text) => patchProduct(id, { notes: text || null }),
  },
  title: {
    label: "Title",
    read: (product) => product.title,
    save: (id, text) => patchProduct(id, { title: text }),
  },
  price: {
    label: "Price (€)",
    read: (product) => (product.price_cents === null ? "" : String(product.price_cents / 100)),
    save: async (id, text) => patchProduct(id, { price_cents: parseCents(text) }),
  },
  condition: {
    label: "Condition",
    read: (product) => product.condition ?? "",
    save: (id, text) => patchProduct(id, { condition: (text || null) as Condition | null }),
  },
  brand: {
    label: "Brand",
    read: (product) => product.brand ?? "",
    save: (id, text) => patchProduct(id, { brand: text || null }),
  },
  size: {
    label: "Size",
    read: (product) => product.size ?? "",
    save: (id, text) => patchProduct(id, { size: text || null }),
  },
  color: {
    label: "Colour",
    read: (product) => product.color ?? "",
    save: (id, text) => patchProduct(id, { color: text || null }),
  },
  description: {
    label: "Description (shared by Kleinanzeigen and Vinted)",
    read: (product) => product.listings.find((listing) => listing.description !== null)?.description ?? "",
    save: saveDescription,
  },
} satisfies Record<string, Field>;

type FieldName = keyof typeof FIELDS;

/** Text that differs from what is saved: being typed, being saved, or its save failed. */
type Edits = Partial<Record<FieldName, { text: string; error: string | null }>>;

interface ProductScreenProps {
  product: Product;
  onBack: () => void;
  onGone: () => void;
}

export function ProductScreen({ product: initial, onBack, onGone }: ProductScreenProps) {
  /** Always as saved. What the person types lives in `edits` until it is saved too, so that a
   * fresh read can replace the product at any moment. */
  const [product, setProduct] = useState(initial);
  const [edits, setEdits] = useState<Edits>({});
  const latestEdits = useRef<Edits>({});
  const [busy, setBusy] = useState<Busy>(null);
  const [message, setMessage] = useState<BannerMessage>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [stopBeforeSubmit, setStopBeforeSubmit] = useState<boolean | null>(null);
  const [selling, setSelling] = useState(false);
  const saleEntered = useRef(false);

  const [panelOpen, setPanelOpen] = useState(false);
  const [promptText, setPromptText] = useState("");
  const [answer, setAnswer] = useState("");
  const latestAnswer = useRef("");

  /** Saves run one after another, so that the last answer is also the newest. */
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  /** Grows with every read and save. A read that is no longer the newest is dropped. */
  const version = useRef(0);
  const deleting = useRef(false);
  const id = initial.id;

  const changeEdits = (next: Edits) => {
    latestEdits.current = next;
    setEdits(next);
    reportUnsaved();
  };

  const changeAnswer = (text: string) => {
    latestAnswer.current = text;
    setAnswer(text);
    reportUnsaved();
  };

  const reportUnsaved = () => {
    const hasEdits = Object.keys(latestEdits.current).length > 0 || saleEntered.current;
    const hasAnswer = latestAnswer.current.trim() !== "";
    if (!hasAnswer) setUnsaved(hasEdits);
    else {
      const more = hasEdits ? ", and other changes on this page are not saved" : "";
      setUnsaved(true, `Claude's answer was pasted but not applied${more}. Leave anyway?`);
    }
  };

  const enterSale = (entered: boolean) => {
    saleEntered.current = entered;
    reportUnsaved();
  };

  const closeSale = () => {
    enterSale(false);
    setSelling(false);
  };

  /** The dialog shows why it failed and keeps what was entered. */
  const saveSale = (sale: SaleInput) =>
    inOrder(async () => {
      try {
        showSaved(await recordSale(id, sale));
      } catch (error) {
        // Somebody else may have sold or claimed it, and the page should say so.
        const fresh = await readProduct(id).catch(() => null);
        if (fresh) showSaved(fresh);
        throw error;
      }
      closeSale();
    });

  const dropEdit = (name: FieldName) => {
    const { [name]: _dropped, ...rest } = latestEdits.current;
    changeEdits(rest);
  };

  useEffect(() => () => setUnsaved(false), []);

  useEffect(() => {
    // Without the settings only the hint is missing. The server has the last word when publishing.
    readSettings().then(
      ({ settings }) => setStopBeforeSubmit(settings.stop_before_submit),
      () => {},
    );
  }, []);

  useEffect(
    () =>
      watchProducts(async (changed) => {
        if ((changed !== null && changed !== id) || deleting.current) return;
        const started = ++version.current;
        try {
          const fresh = await readProduct(id);
          if (started !== version.current) return;
          if (fresh) setProduct(fresh);
          else setMessage({ kind: "err", text: "This product was deleted." });
        } catch (error) {
          setMessage({ kind: "err", text: messageOf(error) });
        }
      }),
    [id],
  );

  const inOrder = <T,>(save: () => Promise<T>): Promise<T> => {
    const done = saves.current.then(save);
    saves.current = done.catch(() => {});
    return track(done);
  };

  const showSaved = (saved: Product) => {
    version.current += 1;
    setProduct(saved);
  };

  const type = (name: FieldName, text: string) => {
    const error = latestEdits.current[name]?.error ?? null;
    changeEdits({ ...latestEdits.current, [name]: { text, error } });
  };

  const commit = (name: FieldName) => {
    const edit = latestEdits.current[name];
    if (!edit) return;
    // After an error or during a save even the old text is sent: Notion may hold the newer one.
    if (!edit.error && pendingSaves() === 0 && edit.text === FIELDS[name].read(product)) {
      dropEdit(name);
      return;
    }
    void inOrder(async () => {
      try {
        showSaved(await FIELDS[name].save(id, edit.text));
        if (latestEdits.current[name]?.text === edit.text) dropEdit(name);
        else if (latestEdits.current[name]) {
          changeEdits({ ...latestEdits.current, [name]: { ...latestEdits.current[name], error: null } });
        }
      } catch (error) {
        const text = latestEdits.current[name]?.text ?? edit.text;
        changeEdits({
          ...latestEdits.current,
          [name]: { text, error: `Not saved: ${FIELDS[name].label}. ${messageOf(error)}` },
        });
      }
    });
  };

  const field = (name: FieldName) => ({
    label: FIELDS[name].label,
    value: edits[name]?.text ?? FIELDS[name].read(product),
    onChange: (text: string) => type(name, text),
    onCommit: () => commit(name),
  });

  const saveErrors = Object.values(edits).flatMap((edit) => edit.error ?? []);

  const openPanel = async () => {
    setBusy("prompt");
    setMessage(null);
    try {
      // The notes may have been left just now, and the prompt contains them.
      await saves.current;
      if (latestEdits.current.notes?.error) {
        setMessage({ kind: "err", text: "The prompt was not built, because your notes could not be saved." });
        return;
      }
      const built = await promptForProduct(id);
      setPromptText(built.prompt);
      setPanelOpen(true);
    } catch (error) {
      setMessage({ kind: "err", text: messageOf(error) });
    } finally {
      setBusy(null);
    }
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(promptText);
      setMessage({ kind: "ok", text: "Prompt copied." });
    } catch {
      setMessage({ kind: "err", text: "The browser did not allow copying. Select the prompt and copy it by hand." });
    }
  };

  const openFolder = async () => {
    try {
      const { folder } = await openPhotoFolder(id);
      setMessage({ kind: "ok", text: `Opened ${folder}` });
    } catch (error) {
      setMessage({ kind: "err", text: messageOf(error) });
    }
  };

  const applyAnswer = async () => {
    if (!answer.trim()) {
      setMessage({ kind: "err", text: "Paste Claude's JSON answer first." });
      return;
    }
    setBusy("apply");
    setMessage(null);
    const before = latestEdits.current;
    try {
      await inOrder(async () => {
        showSaved(await applyClaudeDraft(id, answer));
        // The answer replaced every field but the notes. What was typed since then stays.
        const kept = Object.entries(latestEdits.current).filter(
          ([name, edit]) => name === "notes" || edit.text !== before[name as FieldName]?.text,
        );
        changeEdits(Object.fromEntries(kept));
        if (latestAnswer.current === answer) {
          changeAnswer("");
          setPanelOpen(false);
        }
      });
      setMessage({ kind: "ok", text: "Applied." });
    } catch (error) {
      setMessage({ kind: "err", text: messageOf(error) });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy("delete");
    await saves.current;
    deleting.current = true;
    try {
      await removeProduct(id);
      onGone();
    } catch (error) {
      setMessage({ kind: "err", text: messageOf(error) });
      deleting.current = false;
      setConfirmDelete(false);
      setBusy(null);
    }
  };

  /** Anything that changes a listing and answers with the product. */
  const changeListing = async (change: () => Promise<Product | null>) => {
    setBusy("listing");
    setMessage(null);
    try {
      const changed = await inOrder(change);
      if (changed) showSaved(changed);
    } catch (error) {
      setMessage({ kind: "err", text: messageOf(error) });
    } finally {
      setBusy(null);
    }
  };

  const publish = (platform: ListingPlatform) =>
    changeListing(async () => {
      if (Object.keys(latestEdits.current).length > 0) {
        throw new Error("The product was not published, because a change on this page is not saved.");
      }
      await publishProduct(id, platform);
      return readProduct(id);
    });

  const release = () => {
    setConfirmRelease(false);
    return changeListing(() => releaseClaim(id));
  };

  const discard = () => changeListing(() => patchProduct(id, { status: "discarded" }));
  const bringBack = () => changeListing(() => patchProduct(id, { status: product.title ? "ready" : "draft" }));

  const isBusy = busy !== null;
  /** This computer is at it. Closing the browser tab is the way to end that. */
  const publishingHere = product.publishing !== null && product.publishing.state !== "error";

  return (
    <>
      <div className="row editor-header">
        <h1 className="editor-title">{product.title || "Untitled"}</h1>
        <ProductStatusPill status={product.status} />
        <div className="spacer" />
        <button onClick={onBack}>Back</button>
      </div>

      {product.claim && (
        <div className="row">
          <p className="muted">{describeClaim(product.claim)}</p>
          <div className="spacer" />
          {!publishingHere && !confirmRelease && (
            <button onClick={() => setConfirmRelease(true)} disabled={isBusy}>
              Release
            </button>
          )}
        </div>
      )}
      {product.claim && !publishingHere && confirmRelease && (
        <ConfirmDialog
          message={`${product.claim.by ?? "Somebody"} may still be publishing this product. If you release it now, it can end up online twice. Ask first. Listly will then want to know whether the listing is there.`}
          confirmLabel="Yes, release it"
          onConfirm={release}
          onCancel={() => setConfirmRelease(false)}
        />
      )}

      <div className="gallery editor-gallery">
        {product.photos.map((photo) => (
          <div key={photo.key} className="ph">
            <img src={photoUrl(id, photo)} alt="" />
          </div>
        ))}
      </div>

      <TextArea
        {...field("notes")}
        hint="(they go into the prompt: size, marks, history, anything the photos do not show)"
        rows={3}
      />

      <div className="row editor-actions">
        <button className="primary" onClick={openPanel} disabled={isBusy}>
          {busy === "prompt"
            ? "Building the prompt…"
            : product.status === "draft"
              ? "Prepare for claude.ai"
              : "Rebuild the prompt"}
        </button>
        <button onClick={() => setSelling(true)} disabled={isBusy || product.claim !== null || selling}>
          {product.status === "sold" ? "Edit sale" : "Sold"}
        </button>
        {canDiscard(product) && (
          <button onClick={discard} disabled={isBusy || selling}>
            Thrown away
          </button>
        )}
        {product.status === "discarded" && (
          <button onClick={bringBack} disabled={isBusy || selling}>
            Bring back
          </button>
        )}
        <div className="spacer" />
        {canDelete(product) && (
          <button className="danger" onClick={() => setConfirmDelete(true)} disabled={isBusy}>
            Delete
          </button>
        )}
      </div>

      {product.status === "discarded" && <p>Thrown away without a sale. It stays here as a record.</p>}
      {product.status === "sold" && <p>{describeSale(product.sale)}</p>}

      {selling && <SoldDialog product={product} onSave={saveSale} onCancel={closeSale} onDirty={enterSale} />}

      {product.status === "sold" && <TakeDownReminder product={product} />}

      {confirmDelete && (
        <ConfirmDialog
          message="Move this product with its photos to the Notion trash?"
          confirmLabel="Yes, delete"
          busy={busy === "delete"}
          busyLabel="Deleting…"
          onConfirm={remove}
          onCancel={() => setConfirmDelete(false)}
        />
      )}

      <Banner message={saveErrors.length > 0 ? { kind: "err", text: saveErrors.join("\n") } : null} />
      <Banner message={message} onDismiss={() => setMessage(null)} />

      {panelOpen && (
        <div className="platform-block ai-panel">
          <h3>Free mode: through claude.ai</h3>
          <ol className="ai-instructions">
            <li>Copy the prompt below.</li>
            <li>Open claude.ai and paste it into a new chat.</li>
            <li>Drag the photos in. Open photo folder opens the right folder for you.</li>
            <li>Copy Claude&apos;s JSON answer into the field below and press Apply.</li>
          </ol>

          <TextArea
            label={`Prompt (${product.photos.length} photos)`}
            rows={8}
            className="code-area"
            readOnly
            value={promptText}
            onChange={() => {}}
          />
          <div className="row ai-row">
            <button onClick={copyPrompt}>Copy the prompt</button>
            <button onClick={openFolder}>Open photo folder</button>
            <a className="btn" href={CLAUDE_URL} target="_blank" rel="noreferrer">
              Open claude.ai
            </a>
            <div className="spacer" />
            <button onClick={() => setPanelOpen(false)}>Close</button>
          </div>

          <TextArea
            label="Claude's JSON answer"
            rows={10}
            className="code-area"
            placeholder={'Paste the JSON Claude answered with, for example:\n{\n  "title": "Levis 501 Jeans W32 L32 dunkelblau",\n  "brand": "Levis",\n  ...\n}'}
            value={answer}
            onChange={changeAnswer}
          />
          <div className="row ai-row">
            <button className="primary" onClick={applyAnswer} disabled={isBusy}>
              {busy === "apply" ? "Applying…" : "Apply the answer"}
            </button>
          </div>
        </div>
      )}

      <h2>Product fields</h2>
      <div className="cols-3">
        <TextField {...field("title")} />
        <TextField {...field("price")} />
        <Dropdown
          label={FIELDS.condition.label}
          value={field("condition").value as Condition | ""}
          options={CONDITION_OPTIONS}
          onChange={(value) => {
            type("condition", value ?? "");
            commit("condition");
          }}
        />
        <TextField {...field("brand")} />
        <TextField {...field("size")} />
        <TextField {...field("color")} />
      </div>

      <div className="platform-block description-block">
        <TextArea {...field("description")} rows={10} />
      </div>

      {(["kleinanzeigen", "vinted"] as const).map((platform) => (
        <PlatformBlock
          key={platform}
          platform={platform}
          listing={product.listings.find((listing) => listing.platform === platform)}
          progress={product.publishing?.platform === platform ? product.publishing : null}
          canPublish={product.status !== "sold" && product.status !== "discarded"}
          disabled={isBusy || product.claim !== null}
          stopBeforeSubmit={stopBeforeSubmit}
          onPublish={() => publish(platform)}
          onConfirm={(online) => changeListing(() => confirmListing(id, platform, online))}
          onTakenDown={() => changeListing(() => markTakenDown(id, platform))}
        />
      ))}
    </>
  );
}

/** Listly never removes a listing itself, so a sold product stays online until a person does. */
function TakeDownReminder({ product }: { product: Product }) {
  const online = product.listings.filter(({ status }) => status === "published" || status === "check");
  if (online.length === 0) return null;
  return (
    <div className="platform-block reminder" role="note" aria-label="Take the listing down">
      <strong>Take the listing down.</strong> Listly does not do it. Remove it yourself, then say so below:
      <ul>
        {online.map(({ platform, status, external_url: url }) => (
          <li key={platform}>
            {PLATFORM_LABELS[platform]}
            {status === "check" && " (it may be online, look first)"}
            {url && /^https?:\/\//i.test(url) && (
              <>
                {": "}
                <a className="link-out" href={url} target="_blank" rel="noreferrer">
                  {url}
                </a>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function describeSale(sale: Sale | null): string {
  const { price_cents = null, sold_at = null, platform = null, sold_by = null } = sale ?? {};
  const day = saleDay(sold_at);
  return [
    `Sold for ${price_cents === null ? "price not recorded" : formatEuros(price_cents)} on ${
      day ? formatDay(day) : "date not recorded"
    }`,
    platform ? SALE_PLATFORM_LABELS[platform] : "platform not recorded",
    `${sold_by ? `by ${sold_by}` : "seller not recorded"}.`,
  ].join(", ");
}

/** Both platforms publish the same text. */
async function saveDescription(id: string, text: string): Promise<Product> {
  let saved: Product | null = null;
  const failed: string[] = [];
  for (const platform of ["kleinanzeigen", "vinted"] satisfies ListingPlatform[]) {
    try {
      saved = await saveListing(id, platform, { description: text });
    } catch (error) {
      failed.push(`${PLATFORM_LABELS[platform]}: ${messageOf(error)}`);
    }
  }
  if (!saved || failed.length > 0) throw new Error(failed.join("\n"));
  return saved;
}

/** Accepts "12.50" and "12,50". */
function parseCents(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (!/^\d+([.,]\d{1,2})?$/.test(trimmed)) throw new Error("The price must be a number such as 12 or 12.50.");
  return Math.round(Number(trimmed.replace(",", ".")) * 100);
}

/** The same rule as on the server, which has the last word. */
function canDelete(product: Product): boolean {
  return (product.status === "draft" || product.status === "ready") && !isInUse(product);
}

function canDiscard(product: Product): boolean {
  return !["sold", "published", "discarded"].includes(product.status) && !isInUse(product);
}

/** Being published, or perhaps visible to buyers. */
function isInUse(product: Product): boolean {
  return (
    product.claim !== null ||
    product.listings.some(({ status }) => status === "published" || status === "check")
  );
}

function describeClaim({ by, since, platform }: Claim): string {
  const where = platform ? ` on ${PLATFORM_LABELS[platform]}` : "";
  const when = since
    ? ` since ${new Date(since).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`
    : "";
  return `Being published${where} by ${by ?? "somebody"}${when}.`;
}
