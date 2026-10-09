import { useEffect, useLayoutEffect, useRef } from "react";

import { setUnsaved } from "./pending";
import { scrollOf, usePlace } from "./router";

/** Calls back when the person comes back to this window, as something may have changed elsewhere. */
export function useOnReturn(callback: () => void): void {
  const latest = useRef(callback);
  useEffect(() => {
    latest.current = callback;
  });
  useEffect(() => {
    // The browser may report one return twice: that the page is visible, and that it has the focus.
    let away = true;
    const onLeave = () => {
      away = true;
    };
    const onReturn = () => {
      if (!away) return;
      away = false;
      latest.current();
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return onLeave();
      onReturn();
      // The page can be seen beside another window, where the person may still be changing things.
      away = !document.hasFocus();
    };
    window.addEventListener("blur", onLeave);
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", onLeave);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
}

/** Scrolls to where this screen was left, once it is there: what stands in for it while it loads is
 * not long enough. */
export function useScrollWhenReady(ready: boolean): void {
  const place = usePlace();
  useLayoutEffect(() => {
    if (ready) window.scrollTo(0, scrollOf(place));
  }, [ready]);
}

/** `setUnsaved` for one screen. What still happens to the screen after it is gone counts no more. */
export function useUnsaved(): typeof setUnsaved {
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
      setUnsaved(false);
    };
  }, []);
  return (value, question) => {
    if (shown.current) setUnsaved(value, question);
  };
}

/** The name of the browser tab. */
export function useTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · Listly`;
  }, [title]);
}
