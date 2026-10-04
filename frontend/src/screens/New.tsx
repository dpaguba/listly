import { useCallback, useEffect, useRef, useState } from "react";

import { createProduct, messageOf } from "../api";
import { useCache } from "../cache";
import { Banner, type BannerMessage } from "../components/Banner";
import { TextArea } from "../components/Field";
import { Icon } from "../components/Icon";
import { Tooltip } from "../components/Tooltip";
import { useTitle } from "../hooks";
import { setUnsaved, track } from "../pending";

const MAX_PHOTOS = 20;
const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif", "heic", "heif"];
/** HEIC by extension too: outside of Apple devices its type is unknown. */
const ACCEPT = ["image/*", ...IMAGE_EXTENSIONS.map((extension) => `.${extension}`)].join(",");

interface NewProductProps {
  onCreated: (id: string) => void;
  onCancel: () => void;
}

export function NewProduct({ onCreated, onCancel }: NewProductProps) {
  const [photos, setPhotos] = useState<File[]>([]);
  const [notes, setNotes] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<BannerMessage>(null);
  const picker = useRef<HTMLInputElement>(null);
  const cache = useCache();

  useTitle("New product");

  const add = useCallback(
    (incoming: File[]) => {
      const merged = [...photos];
      for (const file of incoming.filter(isImage)) {
        if (!merged.some((known) => isSame(known, file))) merged.push(file);
      }
      const others = incoming.filter((file) => !isImage(file)).map((file) => file.name);
      const problems = [];
      if (others.length > 0) problems.push(`Not a photo, left out: ${others.join(", ")}`);
      if (merged.length > MAX_PHOTOS) problems.push(`At most ${MAX_PHOTOS} photos. The rest were left out.`);
      setPhotos(merged.slice(0, MAX_PHOTOS));
      setMessage(problems.length > 0 ? { kind: "err", text: problems.join("\n") } : null);
    },
    [photos],
  );

  useEffect(() => {
    setUnsaved(photos.length > 0 || notes.trim() !== "");
    return () => setUnsaved(false);
  }, [photos, notes]);

  /** On the whole window: a file dropped beside the drop zone would replace the page. */
  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      event.preventDefault();
      setDragOver(true);
    };
    const onDragLeave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragOver(false);
    };
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      setDragOver(false);
      if (!busy) add(Array.from(event.dataTransfer?.files ?? []));
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [add, busy]);

  const submit = async () => {
    if (photos.length === 0) {
      setMessage({ kind: "err", text: "Add at least one photo." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const { id } = await track(
        createProduct(photos, notes).then((created) => {
          setUnsaved(false);
          cache.put(created);
          return created;
        }),
      );
      onCreated(id);
    } catch (error) {
      setMessage({ kind: "err", text: messageOf(error) });
      setBusy(false);
    }
  };

  return (
    <div className="narrow">
      <div className="page-head">
        <h1 tabIndex={-1}>New product</h1>
      </div>

      <button
        type="button"
        className={`dropzone ${dragOver ? "over" : ""} ${photos.length > 0 ? "small" : ""}`}
        onClick={() => picker.current?.click()}
        disabled={busy}
        data-testid="dropzone"
      >
        <Icon name="photo" />
        {photos.length === 0 ? (
          <span>
            <strong>Drop photos here</strong>
            <span>or click to choose them, up to {MAX_PHOTOS}</span>
          </span>
        ) : (
          <span>
            <strong>
              {photos.length} {photos.length === 1 ? "photo" : "photos"} ready
            </strong>
            <span>Click or drop to add more</span>
          </span>
        )}
      </button>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        accept={ACCEPT}
        aria-label="Choose photos"
        onChange={(event) => {
          add(Array.from(event.target.files ?? []));
          // Otherwise choosing the same file again would do nothing.
          event.target.value = "";
        }}
      />

      {photos.length > 0 && (
        <div className="previews">
          {photos.map((photo) => (
            <Preview
              key={`${photo.name}:${photo.size}:${photo.lastModified}`}
              photo={photo}
              disabled={busy}
              onRemove={() => setPhotos(photos.filter((other) => other !== photo))}
            />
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
        readOnly={busy}
      />

      <Banner message={message} onDismiss={() => setMessage(null)} />

      <div className="actions">
        <button className="primary" onClick={submit} disabled={busy}>
          {busy ? "Uploading…" : "Create product"}
        </button>
        <button onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  );
}

interface PreviewProps {
  photo: File;
  disabled: boolean;
  onRemove: () => void;
}

/** Only Safari can show HEIC. Elsewhere the file name stands in for the picture. */
function Preview({ photo, disabled, onRemove }: PreviewProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const created = URL.createObjectURL(photo);
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [photo]);

  return (
    <div className="preview">
      {failed ? (
        <span className="photo-name">{photo.name}</span>
      ) : (
        url && <img src={url} alt={photo.name} onError={() => setFailed(true)} />
      )}
      <Tooltip text="Remove" className="photo-remove">
        <button className="icon-button" aria-label={`Remove ${photo.name}`} disabled={disabled} onClick={onRemove}>
          <Icon name="close" />
        </button>
      </Tooltip>
    </div>
  );
}

function isImage(file: File): boolean {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXTENSIONS.includes(extension);
}

function isSame(a: File, b: File): boolean {
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
}
