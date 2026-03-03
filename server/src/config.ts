import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const DIRS = {
  data: path.join(ROOT, "data"),
  photoCache: path.join(ROOT, "data", "photo-cache"),
  categories: path.join(ROOT, "data", "categories"),
  browserProfiles: path.join(ROOT, "browser-profiles"),
};

export interface Config {
  notionToken: string;
  dataSourceId: string;
  /** Name of the person at this computer, used for claims and sales. */
  user: string;
}

/** Reads .env into process.env. Variables that are already set win. */
export function loadEnv(): void {
  try {
    process.loadEnvFile(path.join(ROOT, ".env"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. Add it to ${path.join(ROOT, ".env")}`);
  return value;
}

export function loadConfig(): Config {
  loadEnv();
  return {
    notionToken: requireEnv("NOTION_TOKEN"),
    dataSourceId: requireEnv("NOTION_DATA_SOURCE_ID"),
    user: requireEnv("LISTLY_USER"),
  };
}
