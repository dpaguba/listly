import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

const user = z.string().trim().regex(/^[^\r\n]+$/);
const notionValue = z.string().regex(/^[\w-]+$/);

const StorageSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("local"), user }),
  z.object({ kind: z.literal("notion"), user, notionToken: notionValue, dataSourceId: notionValue }),
]);

/** Where the products are kept, and the name of the person at this computer. */
export type Storage = z.infer<typeof StorageSchema>;

/** The choice made on the first screen. Null before it. */
export async function readStorage(file: string): Promise<Storage | null> {
  let content: string;
  try {
    content = await readFile(file, "utf8");
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === "ENOENT") return null;
    throw new Error(`Listly cannot read ${file} (${code}).`);
  }
  try {
    return StorageSchema.parse(JSON.parse(content));
  } catch {
    // The original error can quote the token.
    throw new Error(
      `The file that says where your products are kept is damaged: ${file}\n` +
        "Delete it and start Listly again to choose once more. Your products are not in it and stay as they are.",
    );
  }
}

/** Only the owner may read it, as it can hold the Notion token. */
export async function writeStorage(file: string, storage: Storage): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const partial = `${file}.${randomUUID()}.part`;
  try {
    await writeFile(partial, `${JSON.stringify(storage, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    await rename(partial, file);
  } finally {
    await rm(partial, { force: true });
  }
}
