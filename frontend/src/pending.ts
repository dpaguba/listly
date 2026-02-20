let inFlight = 0;
const listeners = new Set<(count: number) => void>();
const idle = new Set<() => void>();

/**
 * Counts a save while it is in flight, so the window can refuse to close on
 * top of one. Edits here are fire-and-forget from the caller's side, and the
 * archived app warned about exactly this before unloading the page.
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

function announce() {
  for (const listener of listeners) listener(inFlight);
}
