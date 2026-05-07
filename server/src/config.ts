import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const DIRS = {
  data: path.join(ROOT, "data"),
  photoCache: path.join(ROOT, "data", "photo-cache"),
  photoFolders: path.join(ROOT, "data", "photo-folders"),
  categories: path.join(ROOT, "data", "categories"),
  browserProfiles: path.join(ROOT, "browser-profiles"),
  frontend: path.join(ROOT, "frontend", "dist"),
};
export const SETTINGS_FILE = path.join(DIRS.data, "settings.json");

const DEFAULT_PORT = 4310;

/** Where a person gets a value that is missing. */
const HINTS: Record<string, string> = {
  NOTION_TOKEN: " It is the secret of the Notion integration that has access to the Listly database.",
  NOTION_DATA_SOURCE_ID: " Take it from the person who set Listly up, or create a new database with npm run setup:notion.",
  LISTLY_USER: " It is your name, as the other person should see it.",
};

export interface Config {
  notionToken: string;
  dataSourceId: string;
  /** Name of the person at this computer, used for claims and sales. */
  user: string;
  port: number;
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
  if (!value) throw new Error(`${name} is not set. Add it to ${file}.${HINTS[name] ?? ""}`);
  const shape = name.startsWith("NOTION_") ? /^[\w-]+$/ : /^[^\r\n]+$/;
  if (!shape.test(value)) throw new Error(`${name} is malformed. Check its line in ${file}, for example for an unclosed quote`);
  return value;
}

export function readPort(): number {
  const value = process.env.LISTLY_PORT?.trim();
  if (!value) return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("LISTLY_PORT must be a number from 1 to 65535");
  }
  return port;
}

export function loadConfig(): Config {
  loadEnv();
  return {
    notionToken: requireEnv("NOTION_TOKEN"),
    dataSourceId: requireEnv("NOTION_DATA_SOURCE_ID"),
    user: requireEnv("LISTLY_USER"),
    port: readPort(),
  };
}
