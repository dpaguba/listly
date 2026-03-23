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

/** An unclosed quote in .env makes a value swallow the lines after it, the token included.
 * Such a value must stop here: later it would show up in an error message or in Notion. */
export function requireEnv(name: string): string {
  const file = path.join(ROOT, ".env");
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. Add it to ${file}`);
  const shape = name.startsWith("NOTION_") ? /^[\w-]+$/ : /^[^\r\n]+$/;
  if (!shape.test(value)) throw new Error(`${name} is malformed. Check its line in ${file}, for example for an unclosed quote`);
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
