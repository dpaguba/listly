import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/** `fetch` for the photos of the local store. The real one cannot read files. */
export const fetchPhoto: typeof fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.protocol !== "file:") throw new Error("A photo on this computer must have a file address");
  try {
    return new Response(new Uint8Array(await readFile(fileURLToPath(url))));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Response(null, { status: 404 });
    throw error;
  }
};
