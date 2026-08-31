import { useEffect, useRef } from "react";

/** Calls back when the person comes back to this window, as something may have changed elsewhere. */
export function useOnReturn(callback: () => void): void {
  const latest = useRef(callback);
  useEffect(() => {
    latest.current = callback;
  });
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === "visible") latest.current();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, []);
}

/** The name of the browser tab. */
export function useTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · Listly`;
  }, [title]);
}
