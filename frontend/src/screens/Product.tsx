import { useEffect, useRef, useState } from "react";

import { hasAdToDelete } from "../ads";
import {
  applyClaudeDraft,
  confirmListing,
  deleteAd,
  markTakenDown,
  messageOf,
  openPhotoFolder,
  patchProduct,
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
import { useCache } from "../cache";
import { BackButton } from "../components/BackButton";
import { Banner, type BannerMessage } from "../components/Banner";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Dropdown } from "../components/Dropdown";
import { TextArea, TextField } from "../components/Field";
import { Freshness } from "../components/Freshness";
import { Gallery } from "../components/Gallery";
import { PlatformBlock } from "../components/PlatformBlock";
import { PriceTag } from "../components/PriceTag";
import { SoldDialog } from "../components/SoldDialog";
import { ProductStatusPill } from "../components/StatusPill";
import { formatDay, saleDay } from "../dates";
import { useOnReturn, useTitle, useUnsaved } from "../hooks";
import { currentPrice, formatEuros } from "../money";
import { nextStep, type Step } from "../next-step";
import { pendingSaves, track } from "../pending";
import { useStorage } from "../storage";
import {
  CONDITION_LABELS,
  PLATFORM_LABELS,
  PRICE_TYPE_LABELS,
  SALE_PLATFORM_LABELS,
  type Claim,
  type Condition,
  type ListingPlatform,
  type PriceType,
  type Product,
  type Sale,
  type SaleInput,
} from "../types";

const CLAUDE_URL = "https://claude.ai/new";

const CONDITION_OPTIONS = (Object.keys(CONDITION_LABELS) as Condition[]).map((value) => ({
  value,
  label: CONDITION_LABELS[value],
}));

const PRICE_TYPE_OPTIONS = (Object.keys(PRICE_TYPE_LABELS) as PriceType[]).map((value) => ({
  value,
  label: PRICE_TYPE_LABELS[value],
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
  priceType: {
    label: "Price type (Kleinanzeigen)",
    // Without one, the form gets "VB".
    read: (product) => product.listings.find(({ platform }) => platform === "kleinanzeigen")?.price_type ?? "vb",
    save: (id, text) => saveListing(id, "kleinanzeigen", { price_type: text as PriceType }),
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
  /** The product was remembered from another screen, so it is read again behind the scenes. */
  remembered?: boolean;
  /** Its ad is being deleted right now. */
  removingAd?: boolean;
  onBack: () => void;
  onGone: () => void;
}

export function ProductScreen({
  product: initial,
  remembered = false,
  removingAd = false,
  onBack,
  onGone,
}: ProductScreenProps) {
  const cache = useCache();
  const storage = useStorage();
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
  const panel = useRef<HTMLHeadingElement>(null);
  const id = initial.id;

  /** How many reads are running. */
  const [reading, setReading] = useState(0);
  const [readAt, setReadAt] = useState(() => (remembered ? null : Date.now()));
  /** Why the product may not be shown as it is stored. Stays until it was read or saved. */
  const [outdated, setOutdated] = useState<string | null>(null);
  const [deleted, setDeleted] = useState(false);

  useTitle(product.title || "Untitled");
  const setUnsaved = useUnsaved();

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
  const saveSale = (sale: SaleInput, withAd: boolean) =>
    inOrder(async () => {
      try {
        showSaved(await recordSale(id, sale));
      } catch (error) {
        // Somebody else may have sold or claimed it, and the page should say so.
        await readAgain();
        throw error;
      }
      closeSale();
      if (!withAd) return;
      try {
        await deleteAd(id);
      } catch (error) {
        setMessage({ kind: "err", text: `The sale is saved, but the ad was not deleted. ${messageOf(error)}` });
      }
    });

  const dropEdit = (name: FieldName) => {
    const { [name]: _dropped, ...rest } = latestEdits.current;
    changeEdits(rest);
  };

  useEffect(() => {
    // Without the settings only the hint is missing. The server has the last word when publishing.
    readSettings().then(
      ({ settings }) => setStopBeforeSubmit(settings.stop_before_submit),
      () => {},
    );
  }, []);

  const readAgain = async () => {
    if (deleting.current) return;
    const started = ++version.current;
    const began = cache.begin();
    const time = Date.now();
    setReading((count) => count + 1);
    try {
      const fresh = await readProduct(id);
      if (started !== version.current) return;
      if (fresh) {
        setProduct(fresh);
        cache.put(fresh, began);
        setReadAt(time);
      } else cache.drop(id);
      setDeleted(!fresh);
      setOutdated(null);
    } catch (error) {
      if (started === version.current) setOutdated(`This product may be out of date. ${messageOf(error)}`);
    } finally {
      setReading((count) => count - 1);
    }
  };

  useEffect(() => {
    if (remembered) void readAgain();
    return watchProducts((changed) => {
      if (changed === null || changed === id) void readAgain();
    });
  }, [id]);
  useOnReturn(readAgain);

  // The instructions open further down, below the photos.
  useEffect(() => {
    if (panelOpen) panel.current?.focus();
  }, [panelOpen]);

  const inOrder = <T,>(save: () => Promise<T>): Promise<T> => {
    const done = saves.current.then(save);
    saves.current = done.catch(() => {});
    return track(done);
  };

  /** The answer to a save is the whole product as it is stored now. */
  const showSaved = (saved: Product) => {
    version.current += 1;
    setProduct(saved);
    cache.put(saved);
    setReadAt(Date.now());
    setOutdated(null);
  };

  const type = (name: FieldName, text: string) => {
    const error = latestEdits.current[name]?.error ?? null;
    changeEdits({ ...latestEdits.current, [name]: { text, error } });
  };

  const commit = (name: FieldName) => {
    const edit = latestEdits.current[name];
    if (!edit) return;
    // After an error or during a save even the old text is sent: the storage may hold the newer one.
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
    error: edits[name]?.error,
  });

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
      cache.drop(id);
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
      await readAgain();
      return null;
    });

  const removeAd = () =>
    changeListing(async () => {
      await deleteAd(id);
      return null;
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

  const step = nextStep(product);
  const canPublish = product.status !== "sold" && product.status !== "discarded";
  const publishable =
    canPublish && !product.listings.every(({ status }) => status === "published" || status === "check");

  const prepare = (
    <button className={step === "text" ? "primary" : undefined} onClick={openPanel} disabled={isBusy}>
      {busy === "prompt"
        ? "Building the prompt…"
        : product.status === "draft"
          ? "Prepare for claude.ai"
          : "Rebuild the prompt"}
    </button>
  );

  return (
    <div className="product-page">
      <div className="product-head">
        <div className="product-bar">
          <BackButton onClick={onBack} />
          {!deleted && (
            <Freshness refreshing={reading > 0} error={outdated} readAt={readAt} onRefresh={readAgain} />
          )}
        </div>
        <h1 tabIndex={-1}>{product.title || "Untitled"}</h1>
        {deleted && (
          <div className="banner error" role="alert">
            <span>This product was deleted. What you see is how it was before.</span>
          </div>
        )}
        {outdated && !deleted && (
          <div className="banner error" role="alert">
            <span>{outdated}</span>
            <button onClick={readAgain}>Try again</button>
          </div>
        )}
      </div>

      <Gallery productId={id} photos={product.photos} />

      <div className="product-side">
        <section className="panel summary" aria-label="Status" tabIndex={-1}>
          <div className="summary-head">
            <PriceTag cents={currentPrice(product)} />
            <ProductStatusPill status={product.status} />
          </div>

          {product.claim && (
            <>
              <p>{describeClaim(product.claim)}</p>
              {!publishingHere && (
                <button onClick={() => setConfirmRelease(true)} disabled={isBusy}>
                  Release
                </button>
              )}
            </>
          )}
          {STEP_TEXTS[step] && (
            <div>
              <h2>{STEP_TEXTS[step].title}</h2>
              <p className="muted">{STEP_TEXTS[step].text}</p>
            </div>
          )}
          {step === "text" && prepare}

          {product.status === "discarded" && <p>Thrown away without a sale. It stays here as a record.</p>}
          {product.status === "sold" && <p>{describeSale(product.sale)}</p>}
          {product.status === "sold" && <TakeDownReminder product={product} removingAd={removingAd} />}

          <div className="actions">
            <button
              className={step === "sell" ? "primary" : undefined}
              onClick={() => setSelling(true)}
              disabled={isBusy || product.claim !== null}
            >
              {product.status === "sold" ? "Edit sale" : "Sold"}
            </button>
            {canDiscard(product) && (
              <button onClick={discard} disabled={isBusy}>
                Thrown away
              </button>
            )}
            {product.status === "discarded" && (
              <button onClick={bringBack} disabled={isBusy}>
                Bring back
              </button>
            )}
          </div>
        </section>

        <div className="panel platforms">
          {(["kleinanzeigen", "vinted"] as const).map((platform) => (
            <PlatformBlock
              key={platform}
              platform={platform}
              listing={product.listings.find((listing) => listing.platform === platform)}
              progress={product.publishing?.platform === platform ? product.publishing : null}
              canPublish={canPublish}
              disabled={isBusy || product.claim !== null || (removingAd && platform === "kleinanzeigen")}
              suggested={step === "publish" && platform === "kleinanzeigen"}
              onPublish={() => publish(platform)}
              onConfirm={(online) => changeListing(() => confirmListing(id, platform, online))}
              onTakenDown={() => changeListing(() => markTakenDown(id, platform))}
              onDeleteAd={
                platform === "kleinanzeigen" && product.status === "sold" && hasAdToDelete(product)
                  ? removeAd
                  : undefined
              }
            />
          ))}
          {publishable && stopBeforeSubmit !== null && (
            <p className="muted platforms-note">
              {stopBeforeSubmit
                ? "Listly fills in the form, you check it and submit it"
                : "Listly fills in the form and submits it"}
            </p>
          )}
        </div>
      </div>

      <div className="product-text">
        <section className="panel" aria-labelledby="claude-heading" tabIndex={-1}>
          <div className="panel-head">
            <h2 id="claude-heading">Text from Claude</h2>
            {step !== "text" && prepare}
          </div>
          <TextArea
            {...field("notes")}
            hint="(anything the photos do not show)"
            rows={2}
          />

          {panelOpen && (
            <div className="ai-panel">
              <div className="panel-head">
                <h3 ref={panel} tabIndex={-1}>
                  Free mode: through claude.ai
                </h3>
                <button onClick={() => setPanelOpen(false)}>Close</button>
              </div>
              <ol className="ai-steps">
                <li>
                  <p>Copy the prompt.</p>
                  <button onClick={copyPrompt}>Copy the prompt</button>
                </li>
                <li>
                  <p>Open claude.ai and paste it into a new chat.</p>
                  <a className="btn" href={CLAUDE_URL} target="_blank" rel="noreferrer">
                    Open claude.ai
                  </a>
                </li>
                <li>
                  <p>Drag the photos in. This opens the right folder for you.</p>
                  <button onClick={openFolder}>Open photo folder</button>
                </li>
                <li>
                  <p>Copy Claude&apos;s JSON answer into the field below and press Apply.</p>
                </li>
              </ol>
              <TextArea
                label="Claude's JSON answer"
                rows={7}
                className="code-area"
                placeholder={'Paste the JSON Claude answered with, for example:\n{\n  "title": "Levis 501 Jeans W32 L32 dunkelblau",\n  "brand": "Levis",\n  ...\n}'}
                value={answer}
                onChange={changeAnswer}
              />
              <button className="primary" onClick={applyAnswer} disabled={isBusy}>
                {busy === "apply" ? "Applying…" : "Apply the answer"}
              </button>
              <TextArea
                label={`Prompt (${product.photos.length} photos)`}
                rows={6}
                className="code-area"
                readOnly
                value={promptText}
                onChange={() => {}}
              />
            </div>
          )}
        </section>

        <section className="panel" aria-labelledby="fields-heading">
          <h2 id="fields-heading">Product fields</h2>
          <TextField {...field("title")} />
          <div className="field-grid">
            <TextField {...field("price")} inputMode="decimal" />
            <Dropdown
              label={FIELDS.priceType.label}
              value={field("priceType").value as PriceType}
              error={field("priceType").error}
              options={PRICE_TYPE_OPTIONS}
              emptyLabel={null}
              onChange={(value) => {
                type("priceType", value!);
                commit("priceType");
              }}
            />
            <Dropdown
              label={FIELDS.condition.label}
              value={field("condition").value as Condition | ""}
              error={field("condition").error}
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
          <TextArea {...field("description")} rows={8} />
        </section>

        {canDelete(product) && (
          <section className="delete-product" aria-label="Danger" tabIndex={-1}>
            <p className="muted">
              {storage === "notion"
                ? "A product you do not want to keep, not even as a record, can be moved to the Notion trash."
                : "A product you do not want to keep, not even as a record, can be deleted."}
            </p>
            <button className="danger" onClick={() => setConfirmDelete(true)} disabled={isBusy}>
              Delete
            </button>
          </section>
        )}
      </div>

      {selling && <SoldDialog product={product} onSave={saveSale} onCancel={closeSale} onDirty={enterSale} />}
      {product.claim && !publishingHere && confirmRelease && (
        <ConfirmDialog
          title="Release this product?"
          message={`${product.claim.by ?? "Somebody"} may still be publishing this product. If you release it now, it can end up online twice. Make sure first that nobody is. Listly will then want to know whether the listing is there.`}
          confirmLabel="Yes, release it"
          onConfirm={release}
          onCancel={() => setConfirmRelease(false)}
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          title="Delete this product?"
          message={
            storage === "notion"
              ? "Move this product with its photos to the Notion trash?"
              : "Listly cannot bring it back, neither its texts nor its photos."
          }
          confirmLabel="Yes, delete"
          busy={busy === "delete"}
          busyLabel="Deleting…"
          onConfirm={remove}
          onCancel={() => setConfirmDelete(false)}
        />
      )}

      <Banner floating message={message} onDismiss={() => setMessage(null)} />
    </div>
  );
}

const STEP_TEXTS: Partial<Record<Step, { title: string; text: string }>> = {
  text: {
    title: "Next: get the text from Claude",
    text: "Claude writes the title, the description and a price from the photos and your notes.",
  },
  answer: {
    title: "Next: look whether it is online",
    text: "Answer the question below before anything else, so that the product does not end up online twice.",
  },
  publish: { title: "Next: publish it", text: "Check the title, price and description first." },
  sell: { title: "Online", text: "When it is sold, record the price you really got." },
};

/** A sold product can still be online: Listly deletes only on Kleinanzeigen, and that can fail. */
function TakeDownReminder({ product, removingAd }: { product: Product; removingAd: boolean }) {
  const online = product.listings.filter(
    ({ platform, status }) =>
      (status === "published" || status === "check") && !(removingAd && platform === "kleinanzeigen"),
  );
  if (online.length === 0) return null;
  return (
    <div className="reminder" role="note" aria-label="Take the listing down">
      <strong>Take the listing down.</strong>{" "}
      {hasAdToDelete(product) && !removingAd
        ? "Press Delete the ad, or remove it on the platform and press Taken down."
        : "Remove it on the platform, then press Taken down."}
      <ul>
        {online.map(({ platform, status }) => (
          <li key={platform}>
            {PLATFORM_LABELS[platform]}
            {status === "check" && " (it may be online, look first)"}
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
