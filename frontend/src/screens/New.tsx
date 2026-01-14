import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";

import { addPhotos, addProduct, messageOf, removeProduct } from "../api";
import { Banner, type BannerMessage } from "../components/Banner";
import { TextArea } from "../components/Field";

const MAX_PHOTOS = 20;
const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif", "heic", "heif"];

interface NewProductProps {
  onCreated: (id: string) => void;
  onCancel: () => void;
}

export function NewProduct({ onCreated, onCancel }: NewProductProps) {
  const [paths, setPaths] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<BannerMessage>(null);

  useEffect(() => {
    const unlisten = getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === "over") setDragOver(true);
      else if (event.payload.type === "leave") setDragOver(false);
      else if (event.payload.type === "drop") {
        setDragOver(false);
        add(event.payload.paths);
      }
    });
    return () => {
      unlisten.then((stop) => stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const add = (incoming: string[]) => {
    const images = incoming.filter(isImage);
    setPaths((current) => {
      const merged = [...current];
      for (const path of images) {
        if (!merged.includes(path)) merged.push(path);
      }
      if (merged.length > MAX_PHOTOS) {
        setMessage({
          kind: "err",
          text: `At most ${MAX_PHOTOS} photos. The rest were left out.`,
        });
        return merged.slice(0, MAX_PHOTOS);
      }
      return merged;
    });
  };

  const choose = async () => {
    const chosen = await open({
      multiple: true,
      filters: [{ name: "Photos", extensions: IMAGE_EXTENSIONS }],
    });
    if (Array.isArray(chosen)) add(chosen);
    else if (typeof chosen === "string") add([chosen]);
  };

  const submit = async () => {
    if (paths.length === 0) {
      setMessage({ kind: "err", text: "Add at least one photo." });
      return;
    }
    setBusy(true);
    setMessage(null);

    let created: string | null = null;
    try {
      created = (await addProduct(notes.trim() || null)).id;
      await addPhotos(created, paths);
      onCreated(created);
    } catch (error) {
      // Roll the empty product back so the list does not fill with husks.
      if (created) await removeProduct(created, false).catch(() => {});
      setMessage({ kind: "err", text: messageOf(error) });
      setBusy(false);
    }
  };

  return (
    <>
      <h1>New product</h1>

      <button
        type="button"
        className={`dropzone ${dragOver ? "over" : ""}`}
        onClick={choose}
        data-testid="dropzone"
      >
        {paths.length === 0 ? (
          <>
            <div style={{ fontSize: 19, marginBottom: 10 }}>Drop photos here</div>
            <div>or click to choose them</div>
          </>
        ) : (
          <div>
            <strong>{paths.length}</strong>{" "}
            {paths.length === 1 ? "photo" : "photos"} ready · click to add more
          </div>
        )}
      </button>

      {paths.length > 0 && (
        <div className="gallery" style={{ marginTop: 14 }}>
          {paths.map((path) => (
            <div key={path} className="ph">
              <img src={convertFileSrc(path)} alt="" />
            </div>
          ))}
        </div>
      )}

      <TextArea
        label="Notes for Claude"
        hint="(optional: anything the photos do not show, like the size, where a stain is, when you bought it)"
        rows={3}
        placeholder="For example: size L, bought in Berlin in 2022, small stain on the left sleeve, original"
        value={notes}
        onChange={setNotes}
      />

      <Banner message={message} onDismiss={() => setMessage(null)} />

      <div className="row" style={{ marginTop: 16 }}>
        <button className="primary" onClick={submit} disabled={busy}>
          {busy ? "Importing…" : "Create product"}
        </button>
        <button onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </>
  );
}

function isImage(path: string): boolean {
  const extension = path.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXTENSIONS.includes(extension);
}
