import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

/** An entry of the browser's history, as the page shows it. */
export interface Place {
  path: string;
  /** With the question mark, or empty. */
  search: string;
  /** Tells apart two visits of the same address. */
  key: string;
  /** Position in the history, to know how far a step of the browser went. */
  index: number;
  /** The address the person came from by a link. Null when there is none in the app. */
  from: string | null;
  /** The path of the screen shown before this one. */
  previous: string | null;
  /** "back" is any step through the history, forward too. */
  how: "load" | "link" | "back";
}

/** Asked before another screen replaces the one with input that is not saved. */
export interface Guard {
  blocked(): boolean;
  /** `stillWanted` turns false when the person has gone for something else meanwhile. */
  ask(stillWanted: () => boolean): Promise<boolean>;
}

const SCROLL_KEY = "listly.scroll";

type EntryState = Pick<Place, "key" | "index" | "from">;

let shown = read("load", null);
/** Already decided. It is shown a moment later when the change is animated. */
let current = shown;
let guard: Guard | null = null;
let turns = 0;
/** Set while a step of the history is the router's own. */
let ownStep: (() => void) | null = null;
const listeners = new Set<() => void>();

function read(how: Place["how"], previous: string | null): Place {
  const { key = "start", index = 0, from = null } = (history.state ?? {}) as Partial<EntryState>;
  return { path: location.pathname, search: location.search, key, index, from, previous, how };
}

function getPlace(): Place {
  // Nobody listens yet, so the address may have changed without the router.
  if (listeners.size === 0 && shown.path + shown.search !== location.pathname + location.search) {
    shown = current = read("load", null);
  }
  return shown;
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    history.scrollRestoration = "manual";
    history.replaceState({ key: current.key, index: current.index, from: current.from } satisfies EntryState, "");
    window.addEventListener("popstate", onPopState);
    window.addEventListener("pagehide", rememberScroll);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.removeEventListener("popstate", onPopState);
    window.removeEventListener("pagehide", rememberScroll);
  };
}

export function usePlace(): Place {
  return useSyncExternalStore(subscribe, getPlace);
}

/** Returns how to remove it. */
export function setGuard(next: Guard): () => void {
  guard = next;
  return () => {
    if (guard === next) guard = null;
  };
}

interface NavigateOptions {
  /** Takes the place of the current entry, so that Back does not lead to it. */
  replace?: boolean;
  /** Without the question, because there is nothing left to lose. */
  force?: boolean;
}

export async function navigate(href: string, { replace = false, force = false }: NavigateOptions = {}): Promise<void> {
  const turn = ++turns;
  const { pathname, search } = new URL(href, location.href);
  const leaves = pathname !== current.path;
  if (leaves && !force && !(await mayLeave(turn))) return;
  rememberScroll();
  const same = !leaves && search === current.search;
  const state: EntryState = {
    key: replace && !leaves ? current.key : crypto.randomUUID(),
    index: current.index + (replace || same ? 0 : 1),
    from: replace || same ? current.from : current.path + current.search,
  };
  history[replace || same ? "replaceState" : "pushState"](state, "", pathname + search);
  show(read("link", current.path));
}

/** To where the person came from. After a fresh start that is the given address. */
export async function goBack(fallback: string): Promise<void> {
  // A second fast click: the first step is still on its way.
  if (ownStep) return;
  if (current.from === null) return navigate(fallback);
  const turn = ++turns;
  if (!(await mayLeave(turn))) return;
  await step(-1);
  arrive();
}

async function mayLeave(turn: number): Promise<boolean> {
  if (!guard?.blocked()) return true;
  return (await guard.ask(() => turn === turns)) && turn === turns;
}

/** The browser has changed the address already, by its Back or Forward button. */
async function onPopState(): Promise<void> {
  if (ownStep) return ownStep();
  if (history.state === null) {
    // An entry the browser made by itself, for example for a typed "#".
    const state: EntryState = { key: crypto.randomUUID(), index: current.index + 1, from: current.path + current.search };
    history.replaceState(state, "");
  }
  const target = read("back", current.path);
  if (target.path === current.path || !guard?.blocked()) {
    turns += 1;
    return arrive();
  }
  const turn = ++turns;
  // The address goes back to the screen that is still shown while the question is open.
  await moveTo(current.index);
  if (!(await mayLeave(turn))) return;
  await moveTo(target.index);
  arrive();
}

function arrive(): void {
  rememberScroll();
  show(read("back", current.path));
}

async function moveTo(index: number): Promise<void> {
  for (;;) {
    const away = index - read("back", null).index;
    if (away === 0) return;
    await step(away);
  }
}

function step(by: number): Promise<void> {
  return new Promise((resolve) => {
    ownStep = () => {
      ownStep = null;
      resolve();
    };
    history.go(by);
  });
}

function show(place: Place): void {
  const moves = place.path !== current.path && canAnimate();
  current = place;
  const update = () => {
    shown = current;
    for (const listener of [...listeners]) listener();
  };
  if (moves) document.startViewTransition(() => flushSync(update));
  else update();
}

function canAnimate(): boolean {
  return "startViewTransition" in document && !matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** How far each entry was scrolled. In the session storage, so that it survives a reload. */
function scrolls(): Record<string, number> {
  try {
    return JSON.parse(sessionStorage.getItem(SCROLL_KEY) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}

function rememberScroll(): void {
  try {
    sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ ...scrolls(), [current.key]: window.scrollY }));
  } catch {
    // Without storage every screen starts at its top.
  }
}

/** Where the screen of this place has to be scrolled to. */
export function scrollOf({ key, how }: Place): number {
  return how === "link" ? 0 : (scrolls()[key] ?? 0);
}
