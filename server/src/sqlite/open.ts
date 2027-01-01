import path from "node:path";
import { SqliteStore } from "./store.js";

/** SQLITE_CORRUPT and SQLITE_NOTADB */
const DAMAGED = [11, 26];

/** Opens the local store. An error of the database itself gets a text that a person understands. */
export function openStore(dir: string): SqliteStore {
  try {
    return new SqliteStore({ dir });
  } catch (error) {
    const { code, errcode, message } = error as Error & { code?: string; errcode?: number };
    if (code !== "ERR_SQLITE_ERROR") throw error;
    const file = path.join(dir, "listly.db");
    if (errcode !== undefined && DAMAGED.includes(errcode & 0xff)) {
      throw new Error(
        `The file with your products is damaged: ${file}\n` +
          "Listly left it as it is. If you have a backup, stop Listly and put the backup of its whole data folder back.",
      );
    }
    throw new Error(`Listly cannot open the file with your products: ${file} (${message})`);
  }
}
