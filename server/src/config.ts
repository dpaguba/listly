import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Storage } from "./storage.js";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** Where everything of the person is kept. The packaged app puts it outside of its own folder, so that
 * a new version can replace that one. Read before .env, so it has to come from the environment. */
const HOME = path.resolve(process.env.LISTLY_HOME?.trim() || ROOT);
const DATA = path.join(HOME, "data");

export const DIRS = {
  data: DATA,
  /** Local storage. Not `data` itself, where the old app had a listly.db of its own. */
  products: path.join(DATA, "products"),
  photoCache: path.join(DATA, "photo-cache"),
  photoFolders: path.join(DATA, "photo-folders"),
  categories: path.join(DATA, "categories"),
  browserProfiles: path.join(HOME, "browser-profiles"),
  frontend: path.join(ROOT, "frontend", "dist"),
};
export const SETTINGS_FILE = path.join(DATA, "settings.json");
export const STORAGE_FILE = path.join(DATA, "storage.json");

const DEFAULT_PORT = 4310;

/** Where a person gets a value that is missing. */
const HINTS: Record<string, string> = {
  NOTION_TOKEN: " It is the secret of the Notion integration that has access to the Listly database.",
  NOTION_DATA_SOURCE_ID: " Take it from the person who set Listly up, or create a new database with npm run setup:notion.",
  LISTLY_USER: " It is your name, as the other person should see it.",
};

export interface Config {
  /** The storage given in .env. Null when nothing about it is there, so that the person can choose. */
  storage: Storage | null;
  port: number;
  /** Open the page in the browser once the server listens. */
  openPage: boolean;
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

/** All three values or none. One that is missing is an error, as it is more likely forgotten than meant. */
export function readEnvStorage(): Storage | null {
  const names = ["NOTION_TOKEN", "NOTION_DATA_SOURCE_ID", "LISTLY_USER"];
  if (names.every((name) => !process.env[name]?.trim())) return null;
  return {
    kind: "notion",
    notionToken: requireEnv("NOTION_TOKEN"),
    dataSourceId: requireEnv("NOTION_DATA_SOURCE_ID"),
    user: requireEnv("LISTLY_USER"),
  };
}

export function loadConfig(): Config {
  loadEnv();
  return { storage: readEnvStorage(), port: readPort(), openPage: process.env.LISTLY_OPEN?.trim() === "1" };
}
