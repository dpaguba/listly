let inFlight = 0;
const listeners = new Set<(count: number) => void>();
const idle = new Set<() => void>();

const QUESTION = "Something on this page is not saved. Leave anyway?";

let unsaved = false;
let question = QUESTION;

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

/** Whether the open screen holds input that would be lost: being typed, not sent yet, or its save
 * failed. Set it inside the tracked save, so that it is right once `whenIdle` resolves. */
export function setUnsaved(value: boolean, leaveQuestion = QUESTION): void {
  unsaved = value;
  question = leaveQuestion;
}

/** What to ask before that input is dropped. */
export function leaveQuestion(): string {
  return question;
}

export function hasUnsaved(): boolean {
  return unsaved;
}

function announce() {
  for (const listener of listeners) listener(inFlight);
}
