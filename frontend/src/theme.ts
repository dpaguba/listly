export type Theme = "dark" | "light";

export const STORAGE_KEY = "listly.theme";

const DEFAULT: Theme = "dark";

function isTheme(value: unknown): value is Theme {
  return value === "dark" || value === "light";
}

/**
 * The theme to start in. Read from `localStorage` rather than the database
 * because the answer is needed before the first render, and this is the only
 * store that answers synchronously at that point. A browser that refuses
 * storage at all gets the default rather than an exception.
 */
export function storedTheme(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isTheme(stored) ? stored : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

export function currentTheme(): Theme {
  const marked = document.documentElement.dataset.theme;
  return isTheme(marked) ? marked : DEFAULT;
}

export function applyTheme(theme: Theme): Theme {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    return theme;
  }
  return theme;
}

export function otherTheme(theme: Theme): Theme {
  return theme === "dark" ? "light" : "dark";
}

export function toggleTheme(): Theme {
  return applyTheme(otherTheme(currentTheme()));
}
