export const STORAGE_KEY = "listly.onboarding.done";

/**
 * Whether the walkthrough has already been through once. Kept beside the
 * theme in `localStorage` rather than on the server: it is a fact about this
 * browser, and reading it must not wait for the server.
 */
export function onboardingDone(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "yes";
  } catch {
    return true;
  }
}

export function markOnboardingDone(): void {
  try {
    localStorage.setItem(STORAGE_KEY, "yes");
  } catch {
    return;
  }
}

export function forgetOnboarding(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    return;
  }
}
