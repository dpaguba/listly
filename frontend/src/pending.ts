let inFlight = 0;
const listeners = new Set<(count: number) => void>();
const idle = new Set<() => void>();

const QUESTION = "Something on this page is not saved. Leave anyway?";

let leaving = false;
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

/** Set from the question before leaving until it is answered with no, or the screen is gone. The dialog
 * takes the focus out of the field that is being typed in, and that must not save it: nobody has decided
 * yet, and after a yes there is no screen left to show that the save failed. */
export function setLeaving(value: boolean): void {
  leaving = value;
}

export function isLeaving(): boolean {
  return leaving;
}

function announce() {
  for (const listener of listeners) listener(inFlight);
}
