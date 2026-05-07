import { copyFile, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";

/** Copies photos into the folder as 01.jpg, 02.jpg and so on. The folder itself stays: on Windows
 * it cannot be replaced while it is open in the Explorer. */
export async function fillPhotoFolder(folder: string, photos: string[]): Promise<void> {
  await mkdir(folder, { recursive: true });
  for (const name of await readdir(folder)) await rm(path.join(folder, name), { recursive: true });
  for (const [index, photo] of photos.entries()) {
    await copyFile(photo, path.join(folder, `${String(index + 1).padStart(2, "0")}.jpg`));
  }
}
