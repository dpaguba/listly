export const STORAGE_KEY = "listly.onboarding.done";

/**
 * Whether the walkthrough has already been through once. Kept beside the
 * theme in `localStorage` rather than in the database: it is a fact about this
 * install's interface, and reading it must not wait on an IPC round trip.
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
