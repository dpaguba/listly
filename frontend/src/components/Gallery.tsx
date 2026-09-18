import { useEffect, useState, type KeyboardEvent } from "react";

import { photoUrl } from "../api";
import type { Photo } from "../types";
import { Icon } from "./Icon";
import { Modal } from "./Modal";

/** Small photos beside the first one. The others are in the large view. */
const TILES = 9;
/** How the small photos are laid out, by their number. From five on there are three in a row. */
const LAYOUTS = ["single", "one", "two", "four", "four"];

/** All photos of a product. Each one opens the large view. */
export function Gallery({ productId, photos }: { productId: string; photos: Photo[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [first, ...rest] = photos;

  if (!first) {
    return (
      <div className="gallery none">
        <Icon name="photo" />
        <p>No photos</p>
      </div>
    );
  }

  const hidden = rest.length - TILES;
  const label = (index: number) => `Open photo ${index + 1} of ${photos.length}`;

  return (
    <div className={`gallery ${LAYOUTS[rest.length] ?? ""}`.trim()}>
      <button className="gallery-first" aria-label={label(0)} onClick={() => setOpen(0)}>
        <img
          src={photoUrl(productId, first)}
          // The small one is known from the list, so there is something to see at once.
          style={{ backgroundImage: `url("${photoUrl(productId, first, "thumb")}")` }}
          alt=""
          fetchPriority="high"
        />
        <span className="enlarge">
          <Icon name="enlarge" />
        </span>
      </button>
      {rest.length > 0 && (
        <div className="gallery-rest">
          {rest.slice(0, TILES).map((photo, i) => (
            <button key={photo.key} className="gallery-tile" aria-label={label(i + 1)} onClick={() => setOpen(i + 1)}>
              <img src={photoUrl(productId, photo, rest.length > 2 ? "thumb" : undefined)} width={560} height={560} alt="" decoding="async" />
              {hidden > 0 && i === TILES - 1 && <span className="more">+{hidden}</span>}
            </button>
          ))}
        </div>
      )}
      {open !== null && (
        <LargeView
          productId={productId}
          photos={photos}
          index={Math.min(open, photos.length - 1)}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

interface LargeViewProps {
  productId: string;
  photos: Photo[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
}

function LargeView({ productId, photos, index, onIndex, onClose }: LargeViewProps) {
  const last = photos.length - 1;

  useEffect(() => {
    for (const neighbour of [photos[index + 1], photos[index - 1]]) {
      if (neighbour) new Image().src = photoUrl(productId, neighbour);
    }
  }, [productId, photos, index]);

  /** The buttons at the ends are not `disabled`, because they would lose the focus, and with it the keys. */
  const show = (target: number) => {
    if (photos[target]) onIndex(target);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const targets: Record<string, number> = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: last };
    const target = targets[event.key];
    if (target === undefined) return;
    event.preventDefault();
    show(target);
  };

  return (
    <Modal label="Photos" className="large-view" onClose={onClose} onKeyDown={onKeyDown}>
      <div className="large-photo" onClick={(event) => event.target === event.currentTarget && onClose()}>
        <img key={photos[index]!.key} src={photoUrl(productId, photos[index]!)} alt={`Photo ${index + 1}`} />
      </div>
      <button className="icon-button previous" aria-label="Previous photo" aria-disabled={index === 0} onClick={() => show(index - 1)}>
        <Icon name="left" />
      </button>
      <button className="icon-button next" aria-label="Next photo" aria-disabled={index === last} onClick={() => show(index + 1)}>
        <Icon name="right" />
      </button>
      <p className="counter" aria-live="polite">
        {index + 1} / {photos.length}
      </p>
      <button className="icon-button close" aria-label="Close" onClick={onClose} data-autofocus>
        <Icon name="close" />
      </button>
    </Modal>
  );
}
