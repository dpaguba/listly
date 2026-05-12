let inFlight = 0;
const listeners = new Set<(count: number) => void>();
const idle = new Set<() => void>();

let unsaved = false;

/**
 * Counts a save while it is in flight, so that closing the tab or leaving the
 * screen can wait for it. Edits here are fire-and-forget from the caller's side.
 */
export function track<T>(work: Promise<T>): Promise<T> {
  inFlight += 1;
  announce();
  return work.finally(() => {
    inFlight -= 1;
    announce();
    if (inFlight === 0) {
      for (const waiting of [...idle]) waiting();
      idle.clear();
    }
  });
}

export function pendingSaves(): number {
  return inFlight;
}

export function whenIdle(): Promise<void> {
  if (inFlight === 0) return Promise.resolve();
  return new Promise((resolve) => idle.add(resolve));
}

export function onPendingChange(listener: (count: number) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether the open screen holds text that is not saved: being typed, or its save failed. */
export function setUnsaved(value: boolean): void {
  unsaved = value;
}

export function hasUnsaved(): boolean {
  return unsaved;
}

function announce() {
  for (const listener of listeners) listener(inFlight);
}
