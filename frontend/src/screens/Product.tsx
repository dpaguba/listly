import { convertFileSrc } from "@tauri-apps/api/core";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
import { useState } from "react";

import {
  applyClaudeDraft,
  messageOf,
  patchProduct,
  photoFolder,
  promptForProduct,
  publish,
  readProduct,
  removeProduct,
  saveListing,
} from "../api";
import { Banner, type BannerMessage } from "../components/Banner";
import { track } from "../pending";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Dropdown } from "../components/Dropdown";
import { TextArea, TextField } from "../components/Field";
import { PlatformBlock } from "../components/PlatformBlock";
import { ProductStatusPill } from "../components/StatusPill";
import {
  CONDITION_LABELS,
  type Condition,
  type ListingPlatform,
  type Product,
  type ProductPatch,
} from "../types";

const CLAUDE_URL = "https://claude.ai/new";

const CONDITION_OPTIONS = (Object.keys(CONDITION_LABELS) as Condition[]).map((value) => ({
  value,
  label: CONDITION_LABELS[value],
}));

type Busy = "prompt" | "apply" | "delete" | "publish" | "save" | null;

interface ProductScreenProps {
  product: Product;
  onBack: () => void;
  onGone: () => void;
}

export function ProductScreen({ product: initial, onBack, onGone }: ProductScreenProps) {
  const [product, setProduct] = useState(initial);
  const [busy, setBusy] = useState<Busy>(null);
  const [message, setMessage] = useState<BannerMessage>(null);
  const [confirmDelete, setConfirmDelete] = useState<null | "photos" | "all">(null);

  const [panelOpen, setPanelOpen] = useState(false);
  const [promptText, setPromptText] = useState("");
  const [answer, setAnswer] = useState("");

  /** Kleinanzeigen holds the description both platforms publish. */
  const kleinanzeigen = product.listings.find((l) => l.platform === "kleinanzeigen");
  const vinted = product.listings.find((l) => l.platform === "vinted");
  const description = kleinanzeigen?.description ?? vinted?.description ?? "";

  const refresh = async () => {
    const fresh = await readProduct(product.id);
    if (fresh) setProduct(fresh);
  };

  const savePatch = async (patch: ProductPatch) => {
    await track(
      (async () => {
        try {
          await patchProduct(product.id, patch);
        } catch (error) {
          setMessage({ kind: "err", text: messageOf(error) });
        }
        await refresh();
      })(),
    );
  };

  const openPanel = async () => {
    setBusy("prompt");
    setMessage(null);
    try {
      const built = await promptForProduct(product.id);
      setPromptText(built.prompt);
      setPanelOpen(true);
    } catch (error) {
      setMessage({ kind: "err", text: messageOf(error) });
    } finally {
      setBusy(null);
    }
  };

  const copyPrompt = async () => {
    await navigator.clipboard.writeText(promptText);
    setMessage({ kind: "ok", text: "Prompt copied." });
  };

  const openFolder = async () => {
    try {
      const folder = await photoFolder(product.id);
      await openPath(folder);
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
    try {
      setProduct(await track(applyClaudeDraft(product.id, answer)));
      setPanelOpen(false);
      setAnswer("");
      setMessage({ kind: "ok", text: "Applied. Ready to publish." });
    } catch (error) {
      setMessage({ kind: "err", text: messageOf(error) });
    } finally {
      setBusy(null);
    }
  };

  const send = async (platform: ListingPlatform, autoSubmit: boolean) => {
    setBusy("publish");
    setMessage(null);
    try {
      const outcome = await publish(product.id, platform, autoSubmit);
      await refresh();
      setMessage({
        kind: "ok",
        text: autoSubmit
          ? `Published: ${outcome.url ?? "(see the browser)"}`
          : "The form is open with everything filled in. Check it and press Veröffentlichen yourself.",
      });
    } catch (error) {
      await refresh();
      setMessage({ kind: "err", text: messageOf(error) });
    } finally {
      setBusy(null);
    }
  };

  const saveDescription = async (text: string) => {
    await track(saveDescriptionOnBothPlatforms(text));
  };

  const saveDescriptionOnBothPlatforms = async (text: string) => {
    const results = await Promise.allSettled([
      saveListing(product.id, "kleinanzeigen", { description: text }),
      saveListing(product.id, "vinted", { description: text }),
    ]);
    const failed = results.filter((result) => result.status === "rejected").length;
    if (failed > 0) {
      setMessage({
        kind: "err",
        text: `The description did not save for ${failed} of the two platforms, so their texts may now differ.`,
      });
    }
    await refresh();
  };

  const remove = async (keepRecord: boolean) => {
    setBusy("delete");
    try {
      await removeProduct(product.id, keepRecord);
      onGone();
    } catch (error) {
      setMessage({ kind: "err", text: messageOf(error) });
      setConfirmDelete(null);
      setBusy(null);
    }
  };

  const isBusy = busy !== null;

  return (
    <>
      <div className="row editor-header">
        <h1 className="editor-title">{product.title || "Untitled"}</h1>
        <ProductStatusPill status={product.status} />
        <div className="spacer" />
        <button onClick={onBack}>Back</button>
      </div>

      <div className="gallery editor-gallery">
        {product.photos.map((photo) => (
          <div key={photo.id} className="ph">
            <img src={convertFileSrc(photo.path)} alt="" />
          </div>
        ))}
      </div>

      <TextArea
        label="Notes for Claude"
        hint="(they go into the prompt: size, marks, history, anything the photos do not show)"
        rows={3}
        value={product.notes ?? ""}
        onChange={(value) => setProduct({ ...product, notes: value })}
        onCommit={(value) => savePatch({ notes: value || null })}
      />

      <div className="row editor-actions">
        <button className="primary" onClick={openPanel} disabled={isBusy}>
          {busy === "prompt"
            ? "Building the prompt…"
            : product.status === "draft"
              ? "Prepare for claude.ai"
              : "Rebuild the prompt"}
        </button>
        {product.status !== "sold" && product.status !== "archived" && (
          <button onClick={() => savePatch({ status: "sold" })} disabled={isBusy}>
            Sold
          </button>
        )}
        <div className="spacer" />
        <button className="danger" onClick={() => setConfirmDelete("photos")} disabled={isBusy}>
          Delete photos, keep the record
        </button>
        <button className="danger" onClick={() => setConfirmDelete("all")} disabled={isBusy}>
          Delete everything
        </button>
      </div>

      {confirmDelete && (
        <ConfirmDialog
          message={
            confirmDelete === "photos"
              ? "Delete the photos and keep the record?"
              : "Delete this product for good? This cannot be undone."
          }
          confirmLabel="Yes, delete"
          busy={busy === "delete"}
          busyLabel="Deleting…"
          onConfirm={() => remove(confirmDelete === "photos")}
          onCancel={() => setConfirmDelete(null)}
        />
      )}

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
            <button onClick={() => openUrl(CLAUDE_URL)}>Open claude.ai</button>
            <div className="spacer" />
            <button onClick={() => setPanelOpen(false)}>Close</button>
          </div>

          <TextArea
            label="Claude's JSON answer"
            rows={10}
            className="code-area"
            placeholder={'Paste the JSON Claude answered with, for example:\n{\n  "title": "Levis 501 Jeans W32 L32 dunkelblau",\n  "brand": "Levis",\n  ...\n}'}
            value={answer}
            onChange={setAnswer}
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
        <TextField
          label="Title"
          value={product.title}
          onChange={(value) => setProduct({ ...product, title: value })}
          onCommit={(value) => savePatch({ title: value })}
        />
        <TextField
          label="Price (€)"
          type="number"
          value={product.price_cents === null ? "" : Math.round(product.price_cents / 100)}
          onChange={(value) =>
            setProduct({
              ...product,
              price_cents: value === "" ? null : Math.round(Number(value) * 100),
            })
          }
          onCommit={(value) =>
            savePatch({ price_cents: value === "" ? null : Math.round(Number(value) * 100) })
          }
        />
        <Dropdown
          label="Condition"
          value={product.condition ?? ""}
          options={CONDITION_OPTIONS}
          onChange={(value) => savePatch({ condition: value })}
        />
        <TextField
          label="Brand"
          value={product.brand ?? ""}
          onChange={(value) => setProduct({ ...product, brand: value })}
          onCommit={(value) => savePatch({ brand: value || null })}
        />
        <TextField
          label="Size"
          value={product.size ?? ""}
          onChange={(value) => setProduct({ ...product, size: value })}
          onCommit={(value) => savePatch({ size: value || null })}
        />
        <TextField
          label="Colour"
          value={product.color ?? ""}
          onChange={(value) => setProduct({ ...product, color: value })}
          onCommit={(value) => savePatch({ color: value || null })}
        />
      </div>

      <div className="platform-block description-block">
        <TextArea
          label="Description (shared by Kleinanzeigen and Vinted)"
          rows={10}
          value={description}
          onChange={(value) =>
            setProduct({
              ...product,
              listings: product.listings.map((listing) => ({
                ...listing,
                description: value,
              })),
            })
          }
          onCommit={saveDescription}
        />
      </div>

      <PlatformBlock
        platform="kleinanzeigen"
        listing={kleinanzeigen}
        canPublish={description.length > 0}
        busy={isBusy}
        onOpenForm={() => send("kleinanzeigen", false)}
        onAutoSubmit={() => send("kleinanzeigen", true)}
      />

      <PlatformBlock
        platform="vinted"
        listing={vinted}
        canPublish={description.length > 0}
        busy={isBusy}
        onOpenForm={() => send("vinted", false)}
        onAutoSubmit={() => send("vinted", true)}
      />
    </>
  );
}
