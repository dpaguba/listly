const PRIVATE_NAMES = new Set(["data", "browser-profiles", "uploads", "storage.json"]);

/** The paths that could hold somebody's products, sign-ins or tokens. Such a zip must not exist. */
export function findPrivateFiles(files: string[]): string[] {
  return files.filter((file) => file.toLowerCase().split(/[\\/]/).some(isPrivate));
}

function isPrivate(name: string): boolean {
  return PRIVATE_NAMES.has(name) || name.startsWith(".env") || name.startsWith("listly.db");
}
